// UrjaRise — My profile + edit profile
import {
    doc, getDocs, setDoc, updateDoc, collection, query, where, limit, onSnapshot,
    getCountFromServer, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    auth, db, requireAuth, startPresence, escapeHTML, displayName, handle, setAvatar, avatarImg,
    effectiveStreak, formatNumber, formatDate, timeAgo, categoryTag,
    cardImage, cardNumber, rarityKey, rarityLabel, rarityRank, CARD_FALLBACK,
    getProfiles, toast, confirmDialog, celebrate, openSheet, closeSheet, openImageViewer
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const USERNAME_RE = /^[a-zA-Z0-9_.]{3,20}$/;

let me = null;
let data = null;
let authPhoto = null;
let setupMode = false;
let lastRankPoints = null;

window.addEventListener("scroll", () => $("topbar").classList.toggle("is-scrolled", scrollY > 4), { passive: true });

/* ---------------- Boot ---------------- */
requireAuth(async (user) => {
    me = user;
    // Reload so the Google photo is available right after first sign-in.
    try { await user.reload(); } catch { /* offline is fine */ }
    const fresh = auth.currentUser || user;
    authPhoto = fresh.photoURL || fresh.providerData?.find((p) => p.providerId === "google.com")?.photoURL || null;

    startPresence(user.uid);
    let first = true;
    onSnapshot(doc(db, "users", user.uid), (snap) => {
        data = snap.exists() ? snap.data() : null;
        render();
        if (first) {
            first = false;
            // Keep the stored photo in sync with Google (used on posts/leaderboard).
            if (data && authPhoto && data.photoURL !== authPhoto) {
                updateDoc(snap.ref, { photoURL: authPhoto }).catch(() => {});
            }
            loadCards();
            loadFriends();
            loadPosts();
            if (!data || !data.username) openEditor(true);
        }
    }, (err) => {
        console.error("Profile load failed:", err);
        toast("Couldn't load your profile. Check your connection.", { type: "error" });
    });
});

/* ---------------- Render ---------------- */
function render() {
    const d = data || {};
    const name = displayName({ displayName: d.displayName || me.displayName, username: d.username });
    const photo = d.photoURL || authPhoto;
    setAvatar($("profile-avatar"), photo, name);
    setAvatar($("editAvatar"), photo, name);
    $("nameEl").textContent = name;
    $("handleEl").textContent = d.username ? handle(d) : "Pick a username to get started";
    $("topHandle").textContent = d.username ? handle(d) : "New member";

    $("bioEl").hidden = !d.bio;
    $("bioEl").textContent = d.bio || "";
    $("goalEl").hidden = !d.goal;
    $("goalText").textContent = d.goal || "";
    $("completeHint").hidden = !!(d.bio && d.goal) || !d.username;

    $("display-points").textContent = formatNumber(d.urjaPoints);
    $("display-streak").textContent = effectiveStreak(d);
    loadRank(d.urjaPoints || 0);
}

async function loadRank(pts) {
    if (pts === lastRankPoints) return;
    lastRankPoints = pts;
    const el = $("display-rank");
    if (!pts) { el.textContent = "—"; return; }
    try {
        const c = await getCountFromServer(query(collection(db, "users"), where("urjaPoints", ">", pts)));
        const rank = c.data().count + 1;
        el.innerHTML = rank <= 3 ? `<span class="medal-${rank}">${["🥇", "🥈", "🥉"][rank - 1]} #${rank}</span>` : `#${formatNumber(rank)}`;
    } catch (err) { console.error(err); el.textContent = "—"; }
}

async function loadCards() {
    const row = $("cardsRow");
    try {
        const snap = await getDocs(collection(db, "users", me.uid, "cards"));
        const cards = snap.docs.map((d) => ({ docId: d.id, ...d.data() })).filter((c) => (c.quantity ?? 1) > 0);
        $("cardsCount").textContent = cards.reduce((n, c) => n + (c.quantity || 1), 0);
        if (!cards.length) { row.replaceChildren(); $("cardsEmpty").hidden = false; return; }
        cards.sort((a, b) => rarityRank(a.rarity) - rarityRank(b.rarity) || Number(cardNumber(a.id ?? a.docId)) - Number(cardNumber(b.id ?? b.docId)));
        row.innerHTML = cards.slice(0, 12).map((c) => {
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
        row.innerHTML = `<p class="muted">Couldn't load your cards.</p>`;
    }
}
$("cardsRow").addEventListener("click", (e) => {
    const c = e.target.closest(".gcard");
    if (c) openImageViewer(c.dataset.img, escapeHTML(c.dataset.cap));
});

async function loadFriends() {
    try {
        const snap = await getDocs(collection(db, "users", me.uid, "growthFriends"));
        $("friendsCount").textContent = snap.size;
        if (snap.empty) return;
        const profiles = (await getProfiles(snap.docs.map((d) => d.id))).filter(Boolean);
        $("friendsSection").hidden = false;
        $("friendsRow").innerHTML = profiles.map((p) => `
            <a class="friend-bubble" href="user-profile.html?uid=${encodeURIComponent(p.uid)}">
                ${avatarImg(p.photoURL, displayName(p), "avatar", 56)}
                <span>${escapeHTML(displayName(p))}</span>
            </a>`).join("");
    } catch (err) { console.error(err); }
}

async function loadPosts() {
    const list = $("postsList");
    try {
        const snap = await getDocs(query(collection(db, "posts"), where("uid", "==", me.uid)));
        const posts = snap.docs.map((d) => d.data())
            .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        $("postsCount").textContent = posts.length;
        $("display-posts").textContent = posts.length;
        if (!posts.length) { list.replaceChildren(); $("postsEmpty").hidden = false; return; }
        list.innerHTML = posts.slice(0, 30).map((p, i) => `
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
        list.innerHTML = `<p class="muted">Couldn't load your posts.</p>`;
        $("display-posts").textContent = "—";
    }
}

/* ---------------- Edit sheet ---------------- */
const sheet = $("editSheet");
const uIn = $("username-input");
const nameIn = $("display-name-input");
const bioIn = $("bio-input");
const goalIn = $("goal-input");
const hint = $("usernameHint");
const saveBtn = $("saveBtn");
let usernameOk = true;
let checkTimer = null;
let checkToken = 0;

function openEditor(isSetup = false) {
    setupMode = isSetup;
    const d = data || {};
    $("editTitle").textContent = isSetup ? "Welcome to UrjaRise 👋" : "Edit profile";
    $("editSub").textContent = isSetup ? "Set up your profile to join the community" : "This is how the community sees you";
    $("editClose").hidden = isSetup;
    saveBtn.innerHTML = isSetup ? `<i class="fas fa-rocket"></i> Start my journey` : `<i class="fas fa-check"></i> Save profile`;
    uIn.value = d.username || "";
    nameIn.value = d.displayName || me.displayName || "";
    bioIn.value = d.bio || "";
    goalIn.value = d.goal || "";
    updateCounters();
    validateUsername(true);
    openSheet(sheet);
}

$("editProfileBtn").addEventListener("click", () => openEditor(false));
$("completeHint").addEventListener("click", () => openEditor(false));
sheet.addEventListener("click", (e) => {
    if (setupMode) return; // first-time setup can't be dismissed
    if (e.target === sheet || e.target.closest("[data-close-sheet]")) closeSheet(sheet);
});

function updateCounters() {
    $("bio-counter").textContent = `${bioIn.value.length}/300`;
    $("goal-counter").textContent = `${goalIn.value.length}/250`;
}
bioIn.addEventListener("input", updateCounters);
goalIn.addEventListener("input", updateCounters);

function setHint(text, cls = "") {
    hint.className = `field-hint ${cls}`;
    hint.innerHTML = text;
    uIn.classList.toggle("is-bad", cls === "bad");
}

// Before: any username was accepted — empty, duplicates, spaces, anything.
function validateUsername(immediate = false) {
    clearTimeout(checkTimer);
    const v = uIn.value.trim();
    const current = (data?.username || "").toLowerCase();
    usernameOk = false;
    if (!v) { setHint("3–20 characters: letters, numbers, _ and ."); return; }
    if (!USERNAME_RE.test(v)) { setHint(`<i class="fas fa-circle-xmark"></i> Use 3–20 letters, numbers, _ or . (no spaces)`, "bad"); return; }
    if (v.toLowerCase() === current) { usernameOk = true; setHint(`<i class="fas fa-circle-check"></i> This is your username`, "ok"); return; }
    setHint(`<span class="spinner" style="width:12px;height:12px"></span> Checking availability…`);
    const token = ++checkToken;
    checkTimer = setTimeout(async () => {
        try {
            const s = await getDocs(query(collection(db, "users"), where("username", "==", v.toLowerCase()), limit(1)));
            if (token !== checkToken) return;
            const taken = s.docs.some((d) => d.id !== me.uid);
            usernameOk = !taken;
            setHint(taken ? `<i class="fas fa-circle-xmark"></i> @${escapeHTML(v.toLowerCase())} is taken` : `<i class="fas fa-circle-check"></i> @${escapeHTML(v.toLowerCase())} is available`, taken ? "bad" : "ok");
        } catch (err) {
            console.error(err);
            usernameOk = true; // don't block saving if the check itself fails
            setHint("Couldn't check availability right now");
        }
    }, immediate ? 0 : 400);
}
uIn.addEventListener("input", () => validateUsername());

saveBtn.addEventListener("click", async () => {
    const username = uIn.value.trim().toLowerCase();
    const displayNameV = nameIn.value.trim();
    if (!USERNAME_RE.test(username)) { validateUsername(true); uIn.focus(); toast("Please choose a valid username.", { type: "error" }); return; }
    if (!usernameOk) { uIn.focus(); toast("That username isn't available.", { type: "error" }); return; }
    if (!displayNameV) { nameIn.focus(); toast("Please add your display name.", { type: "error" }); return; }

    const label = saveBtn.innerHTML;
    saveBtn.disabled = true;
    saveBtn.innerHTML = `<span class="spinner"></span> Saving…`;
    const isNew = !data;
    try {
        await setDoc(doc(db, "users", me.uid), {
            username,
            displayName: displayNameV,
            bio: bioIn.value.trim(),
            goal: goalIn.value.trim(),
            email: me.email || "",
            lastUpdated: serverTimestamp(),
            ...(authPhoto ? { photoURL: authPhoto } : {}),
            // Brand-new accounts get clean starting stats.
            ...(isNew ? { urjaPoints: 0, currentStreak: 0, bestStreak: 0, totalLogs: 0, createdAt: serverTimestamp() } : {})
        }, { merge: true });

        if (setupMode) {
            setupMode = false;
            closeSheet(sheet);
            celebrate({ emoji: "🚀", title: `Welcome, ${displayNameV.split(" ")[0]}!`, subtitle: "Log your first progress to start a streak" });
            setTimeout(() => (location.href = "feed.html"), 1800);
        } else {
            closeSheet(sheet);
            toast("Profile saved", { type: "success" });
        }
    } catch (err) {
        console.error(err);
        toast("Couldn't save your profile. Please try again.", { type: "error" });
    } finally {
        saveBtn.disabled = false;
        saveBtn.innerHTML = label;
    }
});

/* ---------------- Share & logout ---------------- */
$("shareBtn").addEventListener("click", async () => {
    const url = new URL(`user-profile.html?uid=${encodeURIComponent(me.uid)}`, location.href).href;
    try {
        if (navigator.share) await navigator.share({ title: "My UrjaRise profile", url });
        else { await navigator.clipboard.writeText(url); toast("Profile link copied", { type: "success" }); }
    } catch { /* cancelled */ }
});

$("logoutBtn").addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Log out of UrjaRise?", message: "Your streak keeps counting — come back tomorrow!", confirmText: "Log out", danger: true }))) return;
    try { await updateDoc(doc(db, "users", me.uid), { isOnline: false }); } catch { /* ignore */ }
    await signOut(auth);
});
