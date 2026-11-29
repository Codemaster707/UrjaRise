// UrjaRise — Member profile (user-profile.html?uid=…)
import {
    doc, getDoc, getDocs, setDoc, deleteDoc, collection, query, where,
    getCountFromServer, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
    db, requireAuth, startPresence, escapeHTML, displayName, handle, setAvatar, avatarImg,
    effectiveStreak, formatNumber, formatDate, timeAgo, categoryTag, isOnline, presenceText,
    cardImage, cardNumber, rarityKey, rarityLabel, rarityRank, CARD_FALLBACK,
    getProfiles, toast, confirmDialog, openImageViewer
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const targetUid = new URLSearchParams(location.search).get("uid");
if (!targetUid) location.replace("feed.html");

let me = null;
let target = null;
let friendState = "default"; // default | sent | incoming | friends

window.addEventListener("scroll", () => $("topbar").classList.toggle("is-scrolled", scrollY > 4), { passive: true });
$("backBtn").addEventListener("click", () => (history.length > 1 ? history.back() : (location.href = "feed.html")));
$("shareBtn").addEventListener("click", async () => {
    const url = location.href;
    try {
        if (navigator.share) await navigator.share({ title: `${displayName(target)} on UrjaRise`, url });
        else { await navigator.clipboard.writeText(url); toast("Profile link copied", { type: "success" }); }
    } catch { /* user cancelled */ }
});

requireAuth(async (user) => {
    me = user;
    if (user.uid === targetUid) { location.replace("profile.html"); return; }
    startPresence(user.uid);
    await loadProfile();
    if (!target) return;
    checkFriendState();
    loadRank();
    loadCards();
    loadFriends();
    loadPosts();
});

async function loadProfile() {
    try {
        const snap = await getDoc(doc(db, "users", targetUid));
        if (!snap.exists()) { renderNotFound(); return; }
        target = snap.data();
    } catch (err) {
        console.error(err);
        renderNotFound("Couldn't load this profile", "Check your connection and try again.");
        return;
    }
    const name = displayName(target);
    document.title = `${name} · UrjaRise`;
    $("headerHandleText").textContent = handle(target);
    setAvatar($("profileAvatar"), target.photoURL, name);
    $("displayNameEl").textContent = name;
    $("usernameEl").textContent = handle(target);
    const online = isOnline(target);
    $("onlineBadge").hidden = !online;
    const pres = $("presenceText");
    pres.textContent = `· ${presenceText(target)}`;
    pres.classList.toggle("on", online);

    if (target.bio) { $("bioEl").textContent = target.bio; $("bioEl").hidden = false; }
    if (target.goal) { $("goalText").textContent = target.goal; $("goalEl").hidden = false; }

    $("statPoints").textContent = formatNumber(target.urjaPoints);
    $("statStreak").textContent = effectiveStreak(target);
}

function renderNotFound(title = "Member not found", text = "This account may have been removed.") {
    document.querySelector(".app").innerHTML = `
        <div class="empty not-found card">
            <div class="empty-icon">🔍</div>
            <h4>${escapeHTML(title)}</h4>
            <p>${escapeHTML(text)}</p>
            <a class="btn btn-primary" href="feed.html">Back to feed</a>
        </div>`;
}

// Exact rank: count everyone with more points (before: only checked the top 50).
async function loadRank() {
    const pts = target.urjaPoints || 0;
    const el = $("statRank");
    if (!pts) { el.textContent = "—"; return; }
    try {
        const snap = await getCountFromServer(query(collection(db, "users"), where("urjaPoints", ">", pts)));
        const rank = snap.data().count + 1;
        el.innerHTML = rank <= 3 ? `<span class="medal-${rank}">${["🥇", "🥈", "🥉"][rank - 1]} #${rank}</span>` : `#${formatNumber(rank)}`;
    } catch (err) {
        console.error(err);
        el.textContent = "—";
    }
}

async function loadCards() {
    const box = $("cardsContainer");
    try {
        const snap = await getDocs(collection(db, "users", targetUid, "cards"));
        const cards = snap.docs.map((d) => ({ docId: d.id, ...d.data() })).filter((c) => (c.quantity ?? 1) > 0);
        if (!cards.length) {
            box.replaceChildren();
            $("cardsCountBadge").textContent = "0";
            $("emptyCardsMsg").hidden = false;
            return;
        }
        cards.sort((a, b) => rarityRank(a.rarity) - rarityRank(b.rarity) || Number(cardNumber(a.id ?? a.docId)) - Number(cardNumber(b.id ?? b.docId)));
        $("cardsCountBadge").textContent = cards.reduce((n, c) => n + (c.quantity || 1), 0);
        box.innerHTML = cards.map((c) => {
            const id = c.id ?? c.docId;
            const r = rarityKey(c.rarity);
            return `
                <button class="gcard rarity-${r}" data-img="${escapeHTML(cardImage(id))}" data-cap="#${escapeHTML(cardNumber(id))} · ${rarityLabel(r)}">
                    ${(c.quantity || 1) > 1 ? `<span class="gcard-qty">×${c.quantity}</span>` : ""}
                    <img class="gcard-img" src="${escapeHTML(cardImage(id))}" data-fallback="${CARD_FALLBACK}" alt="Card #${escapeHTML(cardNumber(id))}" loading="lazy">
                    <span class="gcard-meta"><span class="gcard-id">#${escapeHTML(cardNumber(id))}</span><span class="rarity-pill">${rarityLabel(r)}</span></span>
                </button>`;
        }).join("");
    } catch (err) {
        console.error(err);
        box.innerHTML = `<p class="muted">Couldn't load the card collection.</p>`;
    }
}
$("cardsContainer").addEventListener("click", (e) => {
    const c = e.target.closest(".gcard");
    if (c) openImageViewer(c.dataset.img, escapeHTML(c.dataset.cap));
});

async function loadFriends() {
    try {
        const snap = await getDocs(collection(db, "users", targetUid, "growthFriends"));
        $("statFriends").textContent = snap.size;
        $("friendsBadge").textContent = snap.size;
        if (snap.empty) return;
        const profiles = (await getProfiles(snap.docs.map((d) => d.id))).filter(Boolean);
        $("friendsSection").hidden = false;
        $("friendsScrollRow").innerHTML = profiles.map((p) => `
            <a class="friend-bubble" href="${p.uid === me.uid ? "profile.html" : `user-profile.html?uid=${encodeURIComponent(p.uid)}`}">
                ${avatarImg(p.photoURL, displayName(p), "avatar", 56)}
                <span>${escapeHTML(p.uid === me.uid ? "You" : displayName(p))}</span>
            </a>`).join("");
    } catch (err) {
        console.error(err);
        $("statFriends").textContent = "—";
    }
}

async function loadPosts() {
    const box = $("postsContainer");
    try {
        const snap = await getDocs(query(collection(db, "posts"), where("uid", "==", targetUid)));
        const posts = snap.docs.map((d) => d.data())
            .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        $("postsCountBadge").textContent = posts.length;
        if (!posts.length) { box.replaceChildren(); $("emptyPostsMsg").hidden = false; return; }
        box.innerHTML = posts.map((p, i) => `
            <article class="mini-post" style="animation-delay:${Math.min(i, 8) * 40}ms">
                ${categoryTag(p.category)}
                <p>${escapeHTML(p.description || "")}</p>
                <div class="mini-post-foot">
                    <span title="${escapeHTML(formatDate(p.createdAt))}">${escapeHTML(timeAgo(p.createdAt))}</span>
                    ${p.pointsAwarded > 0 || p.pointsAwarded === undefined ? `<span class="chip chip-brand">⚡ +${p.pointsAwarded ?? 8}</span>` : ""}
                </div>
            </article>`).join("");
    } catch (err) {
        console.error(err);
        box.innerHTML = `<p class="muted">Couldn't load posts.</p>`;
    }
}

/* ---------------- Friendship ---------------- */
const addBtn = $("addFriendBtn");

async function checkFriendState() {
    $("heroCta").hidden = false;
    try {
        const [friend, sent, incoming] = await Promise.all([
            getDoc(doc(db, "users", me.uid, "growthFriends", targetUid)),
            getDoc(doc(db, "users", targetUid, "friendRequests", me.uid)),
            getDoc(doc(db, "users", me.uid, "friendRequests", targetUid))
        ]);
        friendState = friend.exists() ? "friends" : incoming.exists() ? "incoming" : sent.exists() ? "sent" : "default";
    } catch (err) {
        console.error(err);
        friendState = "default";
    }
    renderFriendBtn();
}

function renderFriendBtn() {
    const states = {
        default: ["btn btn-primary btn-sm", `<i class="fas fa-user-plus"></i> Add friend`],
        sent: ["btn btn-soft btn-sm", `<i class="fas fa-clock"></i> Requested`],
        incoming: ["btn btn-primary btn-sm", `<i class="fas fa-user-check"></i> Accept request`],
        friends: ["btn btn-success btn-sm", `<i class="fas fa-user-check"></i> Friends`]
    };
    const [cls, html] = states[friendState];
    addBtn.className = cls;
    addBtn.innerHTML = html;
}

addBtn.addEventListener("click", async () => {
    const name = displayName(target);
    addBtn.disabled = true;
    try {
        if (friendState === "default") {
            await setDoc(doc(db, "users", targetUid, "friendRequests", me.uid), { from: me.uid, sentAt: serverTimestamp() });
            friendState = "sent";
            toast(`Request sent to ${name}`, { type: "success" });
        } else if (friendState === "sent") {
            if (await confirmDialog({ title: "Cancel friend request?", confirmText: "Cancel request", cancelText: "Keep", danger: true })) {
                await deleteDoc(doc(db, "users", targetUid, "friendRequests", me.uid));
                friendState = "default";
            }
        } else if (friendState === "incoming") {
            const b = writeBatch(db);
            b.set(doc(db, "users", me.uid, "growthFriends", targetUid), { connectedAt: serverTimestamp() });
            b.set(doc(db, "users", targetUid, "growthFriends", me.uid), { connectedAt: serverTimestamp() });
            b.delete(doc(db, "users", me.uid, "friendRequests", targetUid));
            await b.commit();
            friendState = "friends";
            toast(`You and ${name} are now growth friends 🎉`, { type: "success" });
            loadFriends();
        } else {
            toast(`You're growth friends with ${name} 🤝`);
        }
    } catch (err) {
        console.error(err);
        toast("Something went wrong. Please try again.", { type: "error" });
    } finally {
        addBtn.disabled = false;
        renderFriendBtn();
    }
});

$("directChatBtn").addEventListener("click", () => {
    location.href = `chat.html?uid=${encodeURIComponent(targetUid)}`;
});
