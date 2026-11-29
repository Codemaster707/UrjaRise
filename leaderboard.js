// UrjaRise — Leaderboard
import {
    collection, doc, query, where, orderBy, limit, onSnapshot, getCountFromServer
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
    db, requireAuth, startPresence, escapeHTML, displayName, handle, avatarImg, setAvatar,
    formatNumber, effectiveStreak, toast
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const TOP_N = 25;

let me = null;
let myData = null;
let top = [];

window.addEventListener("scroll", () => $("topbar").classList.toggle("is-scrolled", scrollY > 4), { passive: true });

requireAuth((user) => {
    me = user;
    startPresence(user.uid); // before: set isOnline=true and never cleared it
    onSnapshot(doc(db, "users", user.uid), (s) => { myData = s.data() || {}; renderMyRank(); });
    onSnapshot(query(collection(db, "users"), orderBy("urjaPoints", "desc"), limit(TOP_N)), (snap) => {
        top = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
        render();
        renderMyRank();
    }, (err) => {
        console.error("Leaderboard:", err);
        $("rankingsList").innerHTML = `<div class="empty"><div class="empty-icon">📡</div><h4>Couldn't load rankings</h4><p>Check your connection and refresh.</p></div>`;
        toast("Leaderboard failed to sync.", { type: "error" });
    });
});

function profileHref(uid) { return uid === me.uid ? "profile.html" : `user-profile.html?uid=${encodeURIComponent(uid)}`; }

function render() {
    const podium = $("podiumContainer");
    const list = $("rankingsList");
    if (!top.length) {
        podium.hidden = true;
        list.innerHTML = `<div class="empty"><div class="empty-icon">🏆</div><h4>No rankings yet</h4><p>Log progress to earn points and claim the top spot.</p><a class="btn btn-primary" href="feed.html?compose=1">Log progress</a></div>`;
        return;
    }

    podium.hidden = false;
    const order = [1, 0, 2]; // 2nd, 1st, 3rd
    podium.innerHTML = order.map((i) => {
        const u = top[i];
        const rank = i + 1;
        if (!u) return `<div class="podium-spot rank-${rank}" aria-hidden="true"><div class="pedestal" style="opacity:.35">${rank}</div></div>`;
        const size = rank === 1 ? 84 : 64;
        return `
            <a class="podium-spot rank-${rank} ${u.uid === me.uid ? "is-me" : ""}" href="${profileHref(u.uid)}">
                <div class="podium-avatar">
                    ${rank === 1 ? `<i class="fas fa-crown crown"></i>` : ""}
                    ${avatarImg(u.photoURL, displayName(u), "avatar", size)}
                    <span class="podium-medal">${rank}</span>
                </div>
                <div class="podium-name">${escapeHTML(displayName(u))}</div>
                <div class="podium-pts">⚡ ${formatNumber(u.urjaPoints)}</div>
                <div class="pedestal">${rank === 1 ? "🥇" : rank === 2 ? "🥈" : "🥉"}</div>
            </a>`;
    }).join("");

    const rest = top.slice(3);
    list.innerHTML = rest.length ? rest.map((u, i) => {
        const rank = i + 4;
        const mine = u.uid === me.uid;
        return `
            <a class="rank-row ${mine ? "is-me" : ""}" href="${profileHref(u.uid)}" style="animation-delay:${Math.min(i, 10) * 30}ms">
                <span class="rank-pos">${rank}</span>
                ${avatarImg(u.photoURL, displayName(u), "avatar", 42)}
                <div class="row-main">
                    <div class="row-title">${escapeHTML(displayName(u))}${mine ? `<span class="you-chip">YOU</span>` : ""}</div>
                    <div class="row-sub">${escapeHTML(handle(u))} · 🔥 ${effectiveStreak(u)}</div>
                </div>
                <span class="rank-pts"><small>⚡</small> ${formatNumber(u.urjaPoints)}</span>
            </a>`;
    }).join("") : `<p class="muted" style="text-align:center;padding:20px;font-size:.85rem">Only ${top.length} member${top.length > 1 ? "s" : ""} so far — invite friends to compete!</p>`;
}

let rankToken = 0;
async function renderMyRank() {
    const bar = $("myRank");
    if (!myData || !top.length) return;
    const inTop = top.some((u) => u.uid === me.uid);
    if (inTop) { bar.hidden = true; document.body.classList.remove("has-my-rank"); return; }

    const token = ++rankToken;
    const pts = myData.urjaPoints || 0;
    setAvatar($("myRankAvatar"), myData.photoURL, displayName(myData));
    $("myRankPts").textContent = `⚡ ${formatNumber(pts)}`;
    let rankText = "—";
    try {
        const c = await getCountFromServer(query(collection(db, "users"), where("urjaPoints", ">", pts)));
        if (token !== rankToken) return;
        rankText = `#${formatNumber(c.data().count + 1)}`;
    } catch (err) { console.error(err); }
    $("myRankPos").textContent = rankText;
    const cutoff = top[top.length - 1]?.urjaPoints || 0;
    const gap = Math.max(1, cutoff - pts + 1);
    $("myRankGap").textContent = top.length < TOP_N ? "Log progress to climb!" : `${formatNumber(gap)} pts to reach the top ${TOP_N}`;
    bar.hidden = false;
    document.body.classList.add("has-my-rank");
}
