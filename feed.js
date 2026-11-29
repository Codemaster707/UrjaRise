// UrjaRise — Feed
import {
    collection, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot,
    query, where, orderBy, limit, serverTimestamp, runTransaction, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    auth, db, requireAuth, startPresence, escapeHTML, safeUrl, displayName, handle,
    avatarImg, setAvatar, timeAgo, formatDate, greeting, todayKey, yesterdayKey,
    effectiveStreak, hasLoggedToday, formatNumber, categoryKey, categoryTag, CATEGORIES,
    getProfiles, toast, confirmDialog, celebrate, openSheet, closeSheet, bindSheet,
    reconcile, whenVisible, stopWatching
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const POINTS_PER_DAY = 8;

const state = {
    user: null,
    me: null,
    category: "all",
    editingPostId: null,
    unread: [],
    popupItems: []
};
const cards = new Map();
const feedEl = $("feedPostsContainer");

/* ---------------- Boot ---------------- */
$("greetingText").textContent = `${greeting()} 👋`;
window.addEventListener("scroll", () => $("topbar").classList.toggle("is-scrolled", scrollY > 4), { passive: true });
bindSheet($("postModal"));
bindSheet($("friendsDrawerOverlay"));

requireAuth((user) => {
    state.user = user;
    let booted = false;
    onSnapshot(doc(db, "users", user.uid), (snap) => {
        if (!snap.exists()) { location.replace("profile.html"); return; }
        state.me = snap.data();
        renderHeader();
        if (!booted) {
            booted = true;
            startPresence(user.uid);
            watchFriends();
            watchRequests();
            watchNotifications();
            watchFeed();
            if (new URLSearchParams(location.search).has("compose")) {
                history.replaceState(null, "", location.pathname);
                openComposer();
            }
        }
    }, (err) => {
        console.error("Account load failed:", err);
        toast("Couldn't load your account. Check your connection.", { type: "error" });
    });
});

/* ---------------- Header ---------------- */
function renderHeader() {
    const me = state.me;
    setAvatar($("headerProfilePhoto"), me.photoURL || state.user.photoURL, displayName(me));
    $("headerName").textContent = displayName(me);
    $("headerUrjaPoints").textContent = formatNumber(me.urjaPoints);
    const streak = effectiveStreak(me);
    $("headerStreak").textContent = streak;

    const done = hasLoggedToday(me);
    const card = $("todayCard");
    card.hidden = false;
    card.classList.toggle("is-done", done);
    $("todayCta").hidden = done;
    if (done) {
        $("todayIcon").textContent = "✅";
        $("todayTitle").textContent = `Logged today · ${streak}-day streak`;
        $("todaySub").textContent = "Your streak is safe. See you tomorrow!";
    } else if (streak > 0) {
        $("todayIcon").textContent = "🔥";
        $("todayTitle").textContent = `Keep your ${streak}-day streak alive`;
        $("todaySub").textContent = "Log today's progress before midnight.";
    } else {
        $("todayIcon").textContent = "🌱";
        $("todayTitle").textContent = "Start a streak today";
        $("todaySub").textContent = "One small log is all it takes.";
    }
}

/* ---------------- Notifications ---------------- */
const notifBtn = $("notificationBtn");
const notifPopup = $("notificationPopup");

function watchNotifications() {
    const q = query(
        collection(db, "users", state.user.uid, "notifications"),
        where("seen", "==", false),
        orderBy("createdAt", "desc")
    );
    onSnapshot(q, (snap) => {
        state.unread = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
        const n = state.unread.length;
        const badge = $("notificationBadge");
        badge.textContent = n > 99 ? "99+" : n;
        badge.classList.toggle("hidden", n === 0);
        // While the popup is open, add newly-arrived messages without wiping the list.
        if (!notifPopup.classList.contains("hidden")) {
            const known = new Set(state.popupItems.map((x) => x.id));
            const fresh = state.unread.filter((x) => !known.has(x.id));
            if (fresh.length) {
                state.popupItems = [...fresh, ...state.popupItems];
                renderPopup();
                markSeen(fresh);
            }
        }
    }, (err) => console.error("Notifications listener:", err));
}

notifBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const opening = notifPopup.classList.contains("hidden");
    notifPopup.classList.toggle("hidden", !opening);
    notifBtn.setAttribute("aria-expanded", String(opening));
    if (opening) {
        // Before: marking as seen emptied the list while you were reading it.
        state.popupItems = [...state.unread];
        renderPopup();
        markSeen(state.popupItems);
    }
});
document.addEventListener("click", (e) => {
    if (!notifPopup.classList.contains("hidden") && !notifPopup.contains(e.target) && !notifBtn.contains(e.target)) {
        notifPopup.classList.add("hidden");
    }
});

async function markSeen(items) {
    if (!items.length) return;
    const batch = writeBatch(db);
    items.forEach((n) => batch.update(doc(db, "users", state.user.uid, "notifications", n.id), { seen: true }));
    try { await batch.commit(); } catch (err) { console.error("Mark seen failed:", err); }
}

async function renderPopup() {
    const box = $("popupContainer");
    const items = state.popupItems;
    $("notifCountChip").textContent = `${items.length} new`;
    if (!items.length) {
        box.innerHTML = `<div class="notif-empty"><div>✨</div>You're all caught up</div>`;
        return;
    }
    const bySender = new Map();
    for (const n of items) {
        const g = bySender.get(n.senderId);
        if (g) g.count++;
        else bySender.set(n.senderId, { latest: n, count: 1 });
    }
    const senders = [...bySender.keys()];
    const profiles = await getProfiles(senders);
    box.innerHTML = senders.map((uid, i) => {
        const p = profiles[i];
        const { latest, count } = bySender.get(uid);
        const isCard = /^sent you/i.test(latest.text || "");
        return `
            <div class="notif-item" data-uid="${escapeHTML(uid)}" role="button" tabindex="0">
                ${avatarImg(p?.photoURL, displayName(p), "avatar", 40)}
                <div class="notif-text">
                    <strong>${escapeHTML(displayName(p))}</strong>
                    <span>${isCard ? "🎴" : "💬"} ${escapeHTML(latest.text || "")}</span>
                </div>
                <div class="notif-meta">
                    <span>${escapeHTML(timeAgo(latest.createdAt))}</span>
                    ${count > 1 ? `<span class="count-pill">${count}</span>` : ""}
                </div>
            </div>`;
    }).join("");
}
$("popupContainer").addEventListener("click", (e) => {
    const row = e.target.closest(".notif-item");
    if (row) location.href = `chat.html?uid=${encodeURIComponent(row.dataset.uid)}`;
});

/* ---------------- Friends ---------------- */
function energyOf(u) {
    let e = 25 + Math.min(25, (u.totalLogs || 0) * 2) + Math.min(30, effectiveStreak(u) * 3);
    if (u.lastActiveDate) {
        const days = Math.round((Date.parse(todayKey()) - Date.parse(u.lastActiveDate)) / 86400000);
        if (days > 2) e -= Math.min(20, (days - 2) * 4);
    }
    return Math.max(0, Math.min(100, e));
}

let friendsToken = 0;
function watchFriends() {
    const list = $("activeFriendsContainerList");
    onSnapshot(collection(db, "users", state.user.uid, "growthFriends"), async (snap) => {
        const token = ++friendsToken;
        $("headerFriendsCount").textContent = snap.size;
        if (snap.empty) {
            list.innerHTML = `<div class="empty"><div class="empty-icon">🤝</div><h4>No growth friends yet</h4><p>Find people on the leaderboard or search and send a request.</p></div>`;
            return;
        }
        const profiles = await getProfiles(snap.docs.map((d) => d.id));
        if (token !== friendsToken) return; // a newer update arrived meanwhile
        list.innerHTML = profiles.filter(Boolean).map((p) => {
            const en = energyOf(p);
            const lvl = en >= 70 ? "high" : en >= 40 ? "mid" : "low";
            return `
                <div class="row friend-row">
                    ${avatarImg(p.photoURL, displayName(p), "avatar", 44)}
                    <div class="row-main" data-act="profile" data-uid="${escapeHTML(p.uid)}">
                        <div class="row-title">${escapeHTML(displayName(p))}<span class="energy ${lvl}">⚡ ${en}%</span></div>
                        <div class="row-sub">${escapeHTML(handle(p))} · 🔥 ${effectiveStreak(p)}</div>
                    </div>
                    <div class="friend-actions">
                        <button class="icon-btn" data-act="chat" data-uid="${escapeHTML(p.uid)}" aria-label="Message"><i class="fas fa-comment"></i></button>
                        <button class="icon-btn icon-btn-danger" data-act="remove" data-uid="${escapeHTML(p.uid)}" data-name="${escapeHTML(displayName(p))}" aria-label="Remove friend"><i class="fas fa-user-minus"></i></button>
                    </div>
                </div>`;
        }).join("");
    }, (err) => console.error("Friends listener:", err));
}

let requestsToken = 0;
function watchRequests() {
    const section = $("incomingRequestsSection");
    const list = $("incomingRequestsContainerList");
    onSnapshot(collection(db, "users", state.user.uid, "friendRequests"), async (snap) => {
        const token = ++requestsToken;
        section.hidden = snap.empty;
        $("requestsCount").textContent = snap.size;
        $("viewFriendsTrigger").classList.toggle("has-requests", !snap.empty);
        if (snap.empty) { list.innerHTML = ""; return; }
        const profiles = await getProfiles(snap.docs.map((d) => d.id));
        if (token !== requestsToken) return;
        list.innerHTML = profiles.filter(Boolean).map((p) => `
            <div class="row friend-row">
                ${avatarImg(p.photoURL, displayName(p), "avatar", 44)}
                <div class="row-main" data-act="profile" data-uid="${escapeHTML(p.uid)}">
                    <div class="row-title">${escapeHTML(displayName(p))}</div>
                    <div class="row-sub">${escapeHTML(handle(p))} wants to grow with you</div>
                </div>
                <div class="friend-actions">
                    <button class="icon-btn icon-btn-brand" data-act="accept" data-uid="${escapeHTML(p.uid)}" data-name="${escapeHTML(displayName(p))}" aria-label="Accept"><i class="fas fa-check"></i></button>
                    <button class="icon-btn" data-act="decline" data-uid="${escapeHTML(p.uid)}" aria-label="Decline"><i class="fas fa-xmark"></i></button>
                </div>
            </div>`).join("");
    }, (err) => console.error("Requests listener:", err));
}

$("viewFriendsTrigger").addEventListener("click", () => openSheet($("friendsDrawerOverlay")));

$("friendsDrawerOverlay").addEventListener("click", async (e) => {
    const t = e.target.closest("[data-act]");
    if (!t) return;
    const uid = t.dataset.uid;
    const me = state.user.uid;
    const act = t.dataset.act;
    if (act === "profile") location.href = `user-profile.html?uid=${encodeURIComponent(uid)}`;
    else if (act === "chat") location.href = `chat.html?uid=${encodeURIComponent(uid)}`;
    else if (act === "accept") {
        t.disabled = true;
        try {
            const b = writeBatch(db);
            b.set(doc(db, "users", me, "growthFriends", uid), { connectedAt: serverTimestamp() });
            b.set(doc(db, "users", uid, "growthFriends", me), { connectedAt: serverTimestamp() });
            b.delete(doc(db, "users", me, "friendRequests", uid));
            await b.commit();
            toast(`You and ${t.dataset.name} are now growth friends 🎉`, { type: "success" });
        } catch (err) { console.error(err); t.disabled = false; toast("Couldn't accept the request.", { type: "error" }); }
    } else if (act === "decline") {
        t.disabled = true;
        try { await deleteDoc(doc(db, "users", me, "friendRequests", uid)); }
        catch (err) { console.error(err); t.disabled = false; toast("Couldn't decline the request.", { type: "error" }); }
    } else if (act === "remove") {
        const ok = await confirmDialog({ title: `Remove ${t.dataset.name}?`, message: "You'll stop being growth friends. You can send a new request later.", confirmText: "Remove", danger: true });
        if (!ok) return;
        try {
            const b = writeBatch(db);
            b.delete(doc(db, "users", me, "growthFriends", uid));
            b.delete(doc(db, "users", uid, "growthFriends", me));
            await b.commit();
            toast("Friend removed.");
        } catch (err) { console.error(err); toast("Couldn't remove friend.", { type: "error" }); }
    }
});

/* ---------------- Feed ---------------- */
function watchFeed() {
    let first = true;
    const q = query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(60));
    onSnapshot(q, (snap) => {
        if (first) { feedEl.replaceChildren(); first = false; }
        reconcile(feedEl, snap.docs, cards, createPostCard);
        applyFilter();
    }, (err) => {
        console.error("Feed listener:", err);
        feedEl.innerHTML = `<div class="empty"><div class="empty-icon">📡</div><h4>Couldn't load the feed</h4><p>Check your connection and refresh.</p></div>`;
    });
}

function applyFilter() {
    let visible = 0;
    for (const c of cards.values()) {
        const show = state.category === "all" || c.el.dataset.category === state.category;
        c.el.hidden = !show;
        if (show) visible++;
    }
    const empty = $("feedEmpty");
    empty.hidden = visible > 0;
    if (!visible) {
        const cat = CATEGORIES[state.category];
        $("feedEmptyTitle").textContent = cat ? `No ${cat.label.toLowerCase()} logs yet` : "The feed is quiet";
        $("feedEmptyText").textContent = "Be the first to share progress and inspire others.";
    }
}

document.querySelectorAll(".filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
        document.querySelectorAll(".filter-pill").forEach((p) => p.classList.toggle("active", p === pill));
        state.category = pill.dataset.category;
        applyFilter();
    });
});

let respectHintShown = false;
const AUTO_TITLE = /^[a-z]+ update$/i;

function createPostCard(id, initial) {
    const uid = state.user.uid;
    const isOwner = initial.uid === uid;
    let data = initial;
    const subs = [];
    let comments = null;
    let holdTimer = null;

    const el = document.createElement("article");
    el.className = "post";
    el.innerHTML = `
        <header class="post-head">
            <button class="post-author" data-act="author">
                ${avatarImg(initial.authorPhoto, initial.authorName || "Urja Member", "avatar", 42)}
                <span class="post-author-text"><strong></strong><span class="post-when"></span></span>
            </button>
            ${isOwner ? `<div class="post-menu">
                <button class="icon-btn" data-act="edit" aria-label="Edit post"><i class="fas fa-pen"></i></button>
                <button class="icon-btn danger" data-act="delete" aria-label="Delete post"><i class="fas fa-trash-can"></i></button>
            </div>` : ""}
        </header>
        <div class="post-body">
            <div class="post-tag"></div>
            <h4 class="post-title" hidden></h4>
            <p class="post-text"></p>
            <button class="read-more" hidden>Read more</button>
            <a class="post-proof" target="_blank" rel="noopener noreferrer" hidden><i class="fas fa-paperclip"></i> View progress proof</a>
        </div>
        <div class="post-meta" hidden></div>
        <footer class="post-actions">
            <div class="respect">
                <button class="respect-hold-btn" aria-label="Press and hold to give respect">
                    <svg viewBox="0 0 42 42" aria-hidden="true"><circle class="progress-track" cx="21" cy="21" r="19"></circle></svg>
                    <span aria-hidden="true">🔥</span>
                </button>
                <span class="respect-count">0 respect</span>
            </div>
            <button class="comment-toggle" aria-expanded="false"><i class="far fa-comment"></i> <span class="comment-count">0</span></button>
        </footer>
        <section class="comments" hidden>
            <div class="comments-list"></div>
            <div class="compose">
                <input class="input" maxlength="300" placeholder="Write something encouraging…" aria-label="Write a comment">
                <button class="icon-btn icon-btn-brand" aria-label="Send comment"><i class="fas fa-paper-plane"></i></button>
            </div>
        </section>`;

    const q = (s) => el.querySelector(s);
    const respectBtn = q(".respect-hold-btn");
    const respectCount = q(".respect-count");
    const toggleBtn = q(".comment-toggle");
    const commentCount = q(".comment-count");
    const section = q(".comments");
    const list = q(".comments-list");
    const input = q(".compose .input");
    const textEl = q(".post-text");
    const moreBtn = q(".read-more");

    function update(p) {
        data = p;
        el.dataset.category = categoryKey(p.category);
        q(".post-author-text strong").innerHTML = escapeHTML(p.authorName || "Urja Member") + (isOwner ? `<span class="post-you">YOU</span>` : "");
        const when = q(".post-when");
        when.textContent = timeAgo(p.createdAt);
        when.title = formatDate(p.createdAt);
        q(".post-tag").innerHTML = categoryTag(p.category);

        const title = q(".post-title");
        const t = (p.goalTitle || "").trim();
        title.hidden = !t || AUTO_TITLE.test(t);
        title.textContent = t;

        textEl.textContent = p.description || "";
        const long = (p.description || "").length > 340;
        textEl.classList.toggle("is-clamped", long);
        moreBtn.hidden = !long;

        const proof = q(".post-proof");
        const url = safeUrl(p.imageUrl);
        proof.hidden = !url;
        if (url) proof.href = url;

        const meta = q(".post-meta");
        meta.hidden = !p.win && !p.difficulty;
        meta.innerHTML = (p.win ? `<div><b>🏆 Today's win:</b> ${escapeHTML(p.win)}</div>` : "") +
                         (p.difficulty ? `<div><b>🔥 Challenge:</b> ${escapeHTML(p.difficulty)}</div>` : "");
    }
    update(initial);

    moreBtn.addEventListener("click", () => { textEl.classList.remove("is-clamped"); moreBtn.hidden = true; });

    q('[data-act="author"]').addEventListener("click", () => {
        if (!data.uid) return;
        location.href = data.uid === uid ? "profile.html" : `user-profile.html?uid=${encodeURIComponent(data.uid)}`;
    });
    if (isOwner) {
        q('[data-act="edit"]').addEventListener("click", () => openComposer({ id, ...data }));
        q('[data-act="delete"]').addEventListener("click", () => deletePost(id, data));
    }

    // Live counts start only when the post scrolls into view.
    whenVisible(el, () => {
        subs.push(onSnapshot(collection(db, "posts", id, "respects"), (s) => {
            respectCount.textContent = `${s.size} respect`;
            const mine = s.docs.some((d) => d.id === uid || d.data().uid === uid);
            respectBtn.classList.toggle("has-respected", mine);
        }, () => {}));
        subs.push(onSnapshot(collection(db, "posts", id, "comments"), (s) => {
            const legacy = Array.isArray(data.comments) ? data.comments.length : 0;
            commentCount.textContent = Math.max(s.size, legacy);
        }, () => {}));
    });

    // Hold-to-respect (pointer events: before, touch fired twice on phones).
    respectBtn.addEventListener("contextmenu", (e) => e.preventDefault());
    respectBtn.addEventListener("pointerdown", (e) => {
        if (respectBtn.classList.contains("has-respected")) { toast("You've already respected this post 🔥"); return; }
        e.preventDefault();
        respectBtn.classList.add("holding");
        holdTimer = setTimeout(async () => {
            holdTimer = null;
            respectBtn.classList.remove("holding");
            respectBtn.classList.add("has-respected", "pop");
            setTimeout(() => respectBtn.classList.remove("pop"), 500);
            navigator.vibrate?.(25);
            try {
                await setDoc(doc(db, "posts", id, "respects", uid), { uid, respectedAt: serverTimestamp() });
            } catch (err) {
                console.error(err);
                respectBtn.classList.remove("has-respected");
                toast("Couldn't send respect.", { type: "error" });
            }
        }, 1000);
    });
    const cancelHold = () => {
        if (!holdTimer) return;
        clearTimeout(holdTimer);
        holdTimer = null;
        respectBtn.classList.remove("holding");
        if (!respectHintShown) { respectHintShown = true; toast("Press and hold 🔥 for a second to give respect"); }
    };
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => respectBtn.addEventListener(ev, cancelHold));

    // Comments
    toggleBtn.addEventListener("click", () => (comments ? closeComments() : openComments()));

    function openComments() {
        section.hidden = false;
        toggleBtn.classList.add("is-open");
        toggleBtn.setAttribute("aria-expanded", "true");
        const map = new Map();
        list.innerHTML = `<div class="comments-empty">Loading comments…</div>`;
        const unsub = onSnapshot(query(collection(db, "posts", id, "comments"), orderBy("createdAt", "asc")), (s) => {
            list.querySelectorAll(":scope > .comments-empty, :scope > .legacy").forEach((n) => n.remove());
            if (s.empty) {
                map.forEach((c) => c.destroy());
                map.clear();
                list.replaceChildren();
                renderLegacyOrEmpty();
                return;
            }
            reconcile(list, s.docs, map, (cid, c) => createComment(id, cid, c));
        }, (err) => {
            console.error(err);
            list.innerHTML = `<div class="comments-empty">Couldn't load comments.</div>`;
        });
        comments = { unsub, map };
    }
    function closeComments() {
        comments.unsub();
        comments.map.forEach((c) => c.destroy());
        comments = null;
        section.hidden = true;
        list.replaceChildren();
        toggleBtn.classList.remove("is-open");
        toggleBtn.setAttribute("aria-expanded", "false");
    }
    function renderLegacyOrEmpty() {
        const legacy = Array.isArray(data.comments) ? data.comments : [];
        if (!legacy.length) {
            list.innerHTML = `<div class="comments-empty">Be the first to cheer them on ✨</div>`;
            return;
        }
        list.innerHTML = legacy.map((c) => `
            <div class="comment legacy">
                ${avatarImg(c.authorPhoto, c.authorName || "Urja Member", "avatar", 30)}
                <div class="comment-main">
                    <div class="comment-bubble"><h6>${escapeHTML(c.authorName || "Urja Member")}</h6><p>${escapeHTML(c.text || "")}</p></div>
                    <div class="comment-row"><span>Earlier</span></div>
                </div>
            </div>`).join("");
    }

    async function sendComment() {
        const text = input.value.trim();
        if (text.length < 2) return;
        input.value = "";
        try {
            await addDoc(collection(db, "posts", id, "comments"), {
                authorName: displayName(state.me),
                authorPhoto: state.me.photoURL || "",
                uid,
                text,
                createdAt: serverTimestamp()
            });
        } catch (err) {
            console.error(err);
            input.value = text;
            toast("Comment failed to send.", { type: "error" });
        }
    }
    q(".compose .icon-btn").addEventListener("click", sendComment);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") sendComment(); });

    function destroy() {
        subs.forEach((u) => u());
        subs.length = 0;
        if (comments) closeComments();
        clearTimeout(holdTimer);
        stopWatching(el);
    }

    return { el, update, destroy };
}

function createComment(postId, cid, initial) {
    const uid = state.user.uid;
    const own = initial.uid === uid;
    const subs = [];
    const el = document.createElement("div");
    el.className = "comment";
    el.innerHTML = `
        ${avatarImg(initial.authorPhoto, initial.authorName || "Urja Member", "avatar", 30)}
        <div class="comment-main">
            <div class="comment-bubble">
                <h6><span class="c-name"></span>${own ? `<button class="comment-delete" aria-label="Delete comment"><i class="fas fa-trash-can"></i></button>` : ""}</h6>
                <p class="c-text"></p>
            </div>
            <div class="comment-row">
                <span class="c-time"></span>
                <button class="c-like" aria-label="Like"><i class="far fa-heart"></i> <span>0</span></button>
                <button class="c-reply">Reply</button>
            </div>
            <div class="replies"></div>
        </div>`;
    const q = (s) => el.querySelector(s);
    const likeBtn = q(".c-like");
    const repliesEl = q(".replies");
    let liked = false;

    function update(c) {
        q(".c-name").textContent = c.authorName || "Urja Member";
        q(".c-text").textContent = c.text || "";
        q(".c-time").textContent = timeAgo(c.createdAt);
    }
    update(initial);

    q(".c-name").addEventListener("click", () => {
        if (initial.uid) location.href = initial.uid === uid ? "profile.html" : `user-profile.html?uid=${encodeURIComponent(initial.uid)}`;
    });

    if (own) {
        q(".comment-delete").addEventListener("click", async () => {
            if (!(await confirmDialog({ title: "Delete comment?", confirmText: "Delete", danger: true }))) return;
            try { await deleteDoc(doc(db, "posts", postId, "comments", cid)); }
            catch (err) { console.error(err); toast("Couldn't delete comment.", { type: "error" }); }
        });
    }

    subs.push(onSnapshot(collection(db, "posts", postId, "comments", cid, "likes"), (s) => {
        liked = s.docs.some((d) => d.id === uid);
        likeBtn.classList.toggle("liked", liked);
        likeBtn.innerHTML = `<i class="${liked ? "fas" : "far"} fa-heart"></i> <span>${s.size}</span>`;
    }, () => {}));
    likeBtn.addEventListener("click", async () => {
        const ref = doc(db, "posts", postId, "comments", cid, "likes", uid);
        try {
            if (liked) await deleteDoc(ref);
            else await setDoc(ref, { likedAt: serverTimestamp() });
        } catch (err) { console.error(err); }
    });

    const repliesRef = collection(db, "posts", postId, "comments", cid, "replies");
    subs.push(onSnapshot(query(repliesRef, orderBy("createdAt", "asc")), (s) => {
        repliesEl.innerHTML = s.docs.map((d) => {
            const r = d.data({ serverTimestamps: "estimate" });
            return `
                <div class="reply">
                    ${avatarImg(r.authorPhoto, r.authorName || "Urja Member", "avatar", 22)}
                    <div class="comment-main">
                        <div class="comment-bubble">
                            <h6><span>${escapeHTML(r.authorName || "Urja Member")}</span>${r.uid === uid ? `<button class="comment-delete" data-rid="${escapeHTML(d.id)}" aria-label="Delete reply"><i class="fas fa-trash-can"></i></button>` : ""}</h6>
                            <p>${escapeHTML(r.text || "")}</p>
                        </div>
                    </div>
                </div>`;
        }).join("");
    }, () => {}));
    repliesEl.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-rid]");
        if (!b) return;
        if (!(await confirmDialog({ title: "Delete reply?", confirmText: "Delete", danger: true }))) return;
        try { await deleteDoc(doc(db, "posts", postId, "comments", cid, "replies", b.dataset.rid)); }
        catch (err) { console.error(err); toast("Couldn't delete reply.", { type: "error" }); }
    });

    q(".c-reply").addEventListener("click", () => {
        const existing = el.querySelector(".reply-compose");
        if (existing) { existing.remove(); return; }
        document.querySelectorAll(".reply-compose").forEach((n) => n.remove());
        const box = document.createElement("div");
        box.className = "compose reply-compose";
        box.innerHTML = `<input class="input" maxlength="300" placeholder="Reply to ${escapeHTML(initial.authorName || "them")}…" aria-label="Write a reply"><button class="icon-btn icon-btn-brand" aria-label="Send reply"><i class="fas fa-paper-plane"></i></button>`;
        const field = box.querySelector("input");
        const send = async () => {
            const text = field.value.trim();
            if (text.length < 2) return;
            field.disabled = true;
            try {
                await addDoc(repliesRef, {
                    authorName: displayName(state.me),
                    authorPhoto: state.me.photoURL || "",
                    uid,
                    text,
                    createdAt: serverTimestamp()
                });
                box.remove();
            } catch (err) {
                console.error(err);
                field.disabled = false;
                toast("Reply failed to send.", { type: "error" });
            }
        };
        box.querySelector("button").addEventListener("click", send);
        field.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
        q(".comment-row").after(box);
        field.focus();
    });

    return { el, update, destroy: () => subs.forEach((u) => u()) };
}

/* ---------------- Composer ---------------- */
const composer = $("postModal");
const descEl = $("postDescription");
const submitBtn = $("submitPost");

function openComposer(post = null) {
    state.editingPostId = post?.id || null;
    $("composerTitle").textContent = post ? "Edit your progress" : "Log today's progress";
    $("composerSub").textContent = post
        ? "Update what you shared"
        : hasLoggedToday(state.me)
            ? "Today's points are already earned — keep sharing!"
            : `Your first log each day earns ⚡ ${POINTS_PER_DAY} points`;
    descEl.value = post?.description || "";
    const cat = categoryKey(post?.category || "study");
    const radio = composer.querySelector(`input[name="postCategory"][value="${cat}"]`) || composer.querySelector('input[name="postCategory"]');
    radio.checked = true;
    submitBtn.textContent = post ? "Save changes" : "Post progress";
    updateCharCount();
    openSheet(composer);
    setTimeout(() => descEl.focus(), 320);
}

function updateCharCount() { $("charCount").textContent = `${descEl.value.length} / 1000`; }
descEl.addEventListener("input", updateCharCount);

$("openPostModalBtn").addEventListener("click", () => openComposer());
$("todayCta").addEventListener("click", () => openComposer());
document.querySelectorAll("[data-compose]").forEach((b) => b.addEventListener("click", () => openComposer()));

submitBtn.addEventListener("click", async () => {
    const description = descEl.value.trim();
    const category = composer.querySelector('input[name="postCategory"]:checked')?.value || "study";
    if (description.length < 3) { toast("Write a little more about your progress.", { type: "error" }); descEl.focus(); return; }

    const label = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="spinner"></span> Saving…`;
    try {
        if (state.editingPostId) {
            await updateDoc(doc(db, "posts", state.editingPostId), {
                description, category, goalTitle: `${category.toUpperCase()} Update`, editedAt: serverTimestamp()
            });
            closeSheet(composer);
            toast("Post updated.", { type: "success" });
        } else {
            const result = await createPost(description, category);
            closeSheet(composer);
            descEl.value = "";
            if (result.points > 0) {
                celebrate({ emoji: "🔥", title: `Day ${result.streak} streak!`, subtitle: `+${result.points} Urja points earned` });
            } else {
                toast("Progress shared ✨ (today's points already earned)", { type: "success" });
            }
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    } catch (err) {
        console.error(err);
        toast("Something went wrong while saving. Please try again.", { type: "error" });
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = label;
    }
});

// One transaction = points & streak can't be double-counted (before: two
// quick taps or two open tabs could award points twice).
async function createPost(description, category) {
    const uid = state.user.uid;
    const userRef = doc(db, "users", uid);
    const postRef = doc(collection(db, "posts"));
    return runTransaction(db, async (tx) => {
        const snap = await tx.get(userRef);
        const u = snap.data() || {};
        const today = todayKey();
        const last = u.lastActiveDate || "";
        const firstToday = last !== today;
        let points = 0;
        let streak = u.currentStreak || 0;

        if (firstToday) {
            points = POINTS_PER_DAY;
            streak = last === yesterdayKey() ? (u.currentStreak || 0) + 1 : 1;
            tx.update(userRef, {
                urjaPoints: (u.urjaPoints || 0) + points,
                currentStreak: streak,
                bestStreak: Math.max(u.bestStreak || 0, streak),
                totalLogs: (u.totalLogs || 0) + 1,
                lastActiveDate: today
            });
        }
        tx.set(postRef, {
            uid,
            authorName: displayName(u),
            authorPhoto: u.photoURL || "",
            description,
            category,
            goalTitle: `${category.toUpperCase()} Update`,
            createdAt: serverTimestamp(),
            dateCreatedString: today,
            pointsAwarded: points,
            respectCount: 0
        });
        return { points, streak };
    });
}

// Before: deleting ANY post took away 8 points, even posts that never earned any.
async function deletePost(id, p) {
    const pts = typeof p.pointsAwarded === "number" ? p.pointsAwarded : (p.imageUrl ? 5 : 8);
    const ok = await confirmDialog({
        title: "Delete this post?",
        message: pts > 0 ? `You'll lose the ⚡ ${pts} points it earned. This can't be undone.` : "This can't be undone.",
        confirmText: "Delete",
        danger: true
    });
    if (!ok) return;
    const userRef = doc(db, "users", state.user.uid);
    try {
        await runTransaction(db, async (tx) => {
            const snap = await tx.get(userRef);
            tx.delete(doc(db, "posts", id));
            if (pts > 0) tx.update(userRef, { urjaPoints: Math.max(0, (snap.data()?.urjaPoints || 0) - pts) });
        });
        toast("Post deleted.");
    } catch (err) {
        console.error(err);
        toast("Couldn't delete the post.", { type: "error" });
    }
}

/* ---------------- Logout ---------------- */
$("logoutBtn").addEventListener("click", async () => {
    const ok = await confirmDialog({ title: "Log out of UrjaRise?", message: "Your streak keeps counting — come back tomorrow!", confirmText: "Log out", danger: true });
    if (!ok) return;
    try { await updateDoc(doc(db, "users", state.user.uid), { isOnline: false }); } catch { /* ignore */ }
    await signOut(auth);
});
