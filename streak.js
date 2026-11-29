// UrjaRise — Streak
import {
    collection, doc, getDocs, updateDoc, query, where, orderBy, limit, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
    db, TZ, requireAuth, startPresence, escapeHTML, displayName, handle, avatarImg, setAvatar,
    effectiveStreak, hasLoggedToday, daysAgoKey, todayKey, dateKey, toDate, formatNumber
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 365];
let me = null;

window.addEventListener("scroll", () => $("topbar").classList.toggle("is-scrolled", scrollY > 4), { passive: true });

requireAuth((user) => {
    me = user;
    startPresence(user.uid);
    let fixedStale = false;
    onSnapshot(doc(db, "users", user.uid), (snap) => {
        if (!snap.exists()) { location.replace("profile.html"); return; }
        const u = snap.data();
        renderMine(u);
        // Reset a stale stored streak so rankings stay honest. Only writes
        // when needed (before: wrote on every visit and could race the feed).
        if (!fixedStale && (u.currentStreak || 0) > 0 && effectiveStreak(u) === 0) {
            fixedStale = true;
            updateDoc(snap.ref, { currentStreak: 0 }).catch(() => {});
        }
    });
    loadHeatmap(user.uid);
    watchCommunity();
});

function renderMine(u) {
    setAvatar($("headerProfilePhoto"), u.photoURL || me.photoURL, displayName(u));
    $("headerUsername").textContent = handle(u);
    const streak = effectiveStreak(u);
    $("userCurrentStreak").textContent = streak;
    $("userBestStreak").textContent = Math.max(u.bestStreak || 0, streak);
    $("userTotalLogs").textContent = formatNumber(u.totalLogs);
    $("userPoints").textContent = formatNumber(u.urjaPoints);

    const done = hasLoggedToday(u);
    $("flameCard").classList.toggle("is-cold", streak === 0);
    $("logTodayBtn").hidden = done;
    $("streakStatus").innerHTML = done
        ? `✅ Logged today — your streak is safe`
        : streak > 0
            ? `⏳ Log before midnight to keep it alive`
            : `🌱 Start a new streak today`;

    const next = MILESTONES.find((m) => m > streak);
    if (!next) {
        $("milestoneTitle").textContent = "Legend status unlocked 👑";
        $("milestoneSub").textContent = `${streak} days of pure consistency`;
        $("milestoneBadge").textContent = "👑";
        $("milestoneFill").style.width = "100%";
    } else {
        const prev = [...MILESTONES].reverse().find((m) => m <= streak) || 0;
        const left = next - streak;
        $("milestoneTitle").textContent = `${next}-day milestone`;
        $("milestoneSub").textContent = streak === 0 ? "Log today to begin your journey" : `${left} more day${left > 1 ? "s" : ""} to go`;
        $("milestoneBadge").textContent = next >= 100 ? "💎" : next >= 30 ? "🏆" : next >= 7 ? "🥇" : "🎯";
        $("milestoneFill").style.width = `${Math.round(((streak - prev) / (next - prev)) * 100)}%`;
    }
}

async function loadHeatmap(uid) {
    const days = new Set();
    try {
        const snap = await getDocs(query(collection(db, "posts"), where("uid", "==", uid)));
        snap.forEach((d) => {
            const p = d.data();
            const k = p.dateCreatedString || (toDate(p.createdAt) ? dateKey(toDate(p.createdAt)) : null);
            if (k) days.add(k);
        });
    } catch (err) { console.error("Heatmap:", err); }

    const wd = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date());
    const idx = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd);
    const startOffset = idx + 21; // Monday, three weeks ago
    const today = todayKey();
    let active = 0;
    const cells = [];
    for (let i = 0; i < 28; i++) {
        const offset = startOffset - i;
        if (offset < 0) { cells.push(`<div class="heat future"></div>`); continue; }
        const key = daysAgoKey(offset);
        const on = days.has(key);
        if (on) active++;
        cells.push(`<div class="heat ${on ? "on" : ""} ${key === today ? "today" : ""}" title="${key}${on ? " · logged" : ""}">${Number(key.slice(8))}</div>`);
    }
    $("heatmap").innerHTML = cells.join("");
    $("activeDaysText").textContent = `${active} active day${active === 1 ? "" : "s"}`;
}

function watchCommunity() {
    const box = $("global-streaks-container");
    onSnapshot(query(collection(db, "users"), orderBy("currentStreak", "desc"), limit(25)), (snap) => {
        const users = snap.docs
            .map((d) => ({ uid: d.id, ...d.data() }))
            .map((u) => ({ ...u, live: effectiveStreak(u) }))
            .filter((u) => u.live > 0)
            .sort((a, b) => b.live - a.live);
        if (!users.length) {
            box.innerHTML = `<div class="empty"><div class="empty-icon">🔥</div><h4>No active streaks right now</h4><p>Log today and you'll be at the top.</p></div>`;
            return;
        }
        box.innerHTML = users.map((u, i) => {
            const mine = u.uid === me.uid;
            const href = mine ? "profile.html" : `user-profile.html?uid=${encodeURIComponent(u.uid)}`;
            return `
                <a class="streak-row ${mine ? "is-me" : ""}" href="${href}" style="animation-delay:${Math.min(i, 10) * 30}ms">
                    <span class="streak-pos">${i + 1}</span>
                    ${avatarImg(u.photoURL, displayName(u), "avatar", 42)}
                    <div class="row-main">
                        <div class="row-title">${escapeHTML(displayName(u))}${mine ? " · You" : ""}</div>
                        <div class="row-sub">${escapeHTML(handle(u))}</div>
                    </div>
                    <span class="streak-badge">${u.live} <i class="fas fa-fire"></i></span>
                </a>`;
        }).join("");
    }, (err) => {
        console.error("Community streaks:", err);
        box.innerHTML = `<p class="muted">Couldn't load community streaks.</p>`;
    });
}
