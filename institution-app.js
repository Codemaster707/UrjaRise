// UrjaRise Institution workspace: one page, three levels of access.
//   student → Home · Class feed · Ranks · People
//   teacher → Overview · Students · Class feed · People
//   owner   → Overview · Students · Class feed · People · Manage (codes, teachers, settings)
// The screen only shows what the role allows. Firestore Security Rules
// enforce the same limits on the server, so hiding a button is never the
// only protection.
import {
    doc, collection, query, where, orderBy, limit, onSnapshot, addDoc, setDoc, updateDoc, deleteDoc,
    writeBatch, serverTimestamp, increment, arrayUnion
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
    db, ROLE, ROLE_LABEL, ROLE_ICON, generateCode, formatCode, onUser, rememberInstitution
} from "./institution-core.js";
import {
    escapeHTML as esc, avatarImg, timeAgo, toDate, dateKey, todayKey, yesterdayKey, daysAgoKey,
    categoryTag, formatNumber, toast, confirmDialog, celebrate, openSheet, closeSheet, bindSheet
} from "./urja-core.js";
import { createMascot } from "./institution-mascot.js";
import { confetti } from "./institution-fx.js";

const $ = (id) => document.getElementById(id);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const instId = new URLSearchParams(location.search).get("i");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;

let me = null;           // auth user
let member = null;       // my member record here
let inst = {};           // institution doc
let members = [];        // staff only: everyone
let board = [];          // student stats
let posts = [];
let myPosts = [];        // student: my own logs (for the week strip)
let announcements = [];
let notes = [];
let people = [];        // public directory cards (everyone)
let peopleLoaded = false;
let codes = { student: null, teacher: null };
let booted = false;
let chartRange = 7;
let boardScope = "all";
let logCategory = "study";
let mascot = null;
let mascotLines = [];
let mascotIdx = 0;

const isStaff = () => member && (member.role === ROLE.OWNER || member.role === ROLE.TEACHER);
const isOwner = () => member?.role === ROLE.OWNER;
const MILESTONES = [3, 7, 14, 30, 60, 100];
const BADGE = { 3: ["🌱", "Spark"], 7: ["🔥", "On Fire"], 14: ["⚡", "Charged"], 30: ["🚀", "Rocket"], 60: ["💎", "Diamond"], 100: ["👑", "Legend"] };

["logSheet", "annSheet", "stuSheet", "noteSheet", "meSheet", "personSheet"].forEach((id) => bindSheet($(id)));

function leave(reason) {
    location.replace(`institution.html${reason ? `?msg=${encodeURIComponent(reason)}` : ""}`);
}

// ------------------------------------------------------------------
// Background embers
// ------------------------------------------------------------------
if (!reduceMotion) {
    const box = $("embers");
    const n = innerWidth < 700 ? 14 : 26;
    for (let i = 0; i < n; i++) {
        const e = document.createElement("i");
        e.style.left = `${Math.random() * 100}%`;
        e.style.setProperty("--s", `${3 + Math.random() * 5}px`);
        e.style.setProperty("--d", `${9 + Math.random() * 12}s`);
        e.style.setProperty("--x", `${(Math.random() - 0.5) * 120}px`);
        e.style.animationDelay = `-${Math.random() * 20}s`;
        box.appendChild(e);
    }
}

// ------------------------------------------------------------------
// Boot: signed in → my member record must exist and be active
// ------------------------------------------------------------------
if (!instId) leave();
onUser((u) => {
    if (!u) { location.replace("institution.html"); return; }
    if (me) return;
    me = u;
    onSnapshot(doc(db, "institutions", instId, "members", u.uid), (snap) => {
        if (!snap.exists()) return leave("removed");
        const m = { id: snap.id, ...snap.data() };
        if (m.status !== "active") return leave(m.status);
        const roleChanged = member && member.role !== m.role;
        member = m;
        if (!booted || roleChanged) boot();
        renderMe();
        syncMyCard();
    }, (err) => { console.error(err); leave("denied"); });
});

function boot() {
    booted = true;
    rememberInstitution(instId);
    $("bootView").hidden = true;
    $("leaveBtn").hidden = isOwner();
    document.body.classList.toggle("staff", isStaff());
    document.body.classList.toggle("student", !isStaff());
    $$(".staff-only").forEach((el) => { el.hidden = !isStaff(); });
    $$(".student-only").forEach((el) => { el.hidden = isStaff(); });
    $$("[data-me]").forEach((f) => { f.hidden = f.dataset.me !== member.role; });
    $("side").hidden = !isStaff();

    onSnapshot(doc(db, "institutions", instId), (s) => {
        inst = s.exists() ? s.data() : {};
        $("instTitle").textContent = inst.name || "Institution";
        $("sideInst").textContent = inst.name || "Institution";
        document.title = `${inst.name || "Institution"} · UrjaRise`;
        const place = [inst.campus, inst.city].filter(Boolean).join(" · ");
        $("instPlace").hidden = !place || !isStaff();
        $("instPlace").querySelector("span").textContent = place;
        renderMe();
        renderCodes();
        renderPeople();
        if (isOwner()) fillSettings();
    });

    onSnapshot(collection(db, "institutions", instId, "board"), (s) => {
        board = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderAll();
    }, (e) => console.error("board", e));

    onSnapshot(query(collection(db, "institutions", instId, "posts"), orderBy("createdAt", "desc"), limit(isStaff() ? 400 : 80)), (s) => {
        posts = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderFeed(); renderOverview();
    }, (e) => console.error("posts", e));

    onSnapshot(collection(db, "institutions", instId, "people"), (s) => {
        people = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        peopleLoaded = true;
        renderPeople();
        syncMyCard();
    }, (e) => console.error("people", e));

    onSnapshot(query(collection(db, "institutions", instId, "announcements"), orderBy("createdAt", "desc"), limit(30)), (s) => {
        announcements = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderAnnouncements();
    }, (e) => console.error("announcements", e));

    if (isStaff()) {
        onSnapshot(collection(db, "institutions", instId, "members"), (s) => {
            members = s.docs.map((d) => ({ id: d.id, ...d.data() }));
            renderAll();
        }, (e) => console.error("members", e));
        onSnapshot(doc(db, "institutions", instId, "private", "studentCode"), (s) => {
            codes.student = s.exists() ? s.data() : null; renderCodes();
        }, (e) => console.error("studentCode", e));
    }
    if (isOwner()) {
        onSnapshot(doc(db, "institutions", instId, "private", "teacherCode"), (s) => {
            codes.teacher = s.exists() ? s.data() : null; renderCodes();
        }, (e) => console.error("teacherCode", e));
    }
    if (member.role === ROLE.STUDENT) {
        onSnapshot(query(collection(db, "institutions", instId, "members", me.uid, "notes"), orderBy("createdAt", "desc"), limit(10)), (s) => {
            notes = s.docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }));
            renderNotes();
        }, (e) => console.error("notes", e));
        onSnapshot(query(collection(db, "institutions", instId, "posts"), where("uid", "==", me.uid)), (s) => {
            myPosts = s.docs.map((d) => d.data());
            renderMe();
        }, (e) => console.error("myPosts", e));
    }

    // The buddy: graduation cap for students, glasses for teachers, crown for owners
    const slot = isStaff() ? $("staffMascot") : $("studentMascot");
    mascot = createMascot(slot, {
        gear: member.role === ROLE.OWNER ? "crown" : member.role === ROLE.TEACHER ? "glasses" : "cap",
        onTap: () => nextLine()
    });
    setTimeout(() => nextLine(true), 700);

    buildNav();
}

// ------------------------------------------------------------------
// Navigation: bottom tabs on phones, sidebar for staff on wide screens
// ------------------------------------------------------------------
const TABS = {
    student: [["s-home", "fa-house", "Home"], ["feed", "fa-fire-flame-curved", "Feed"], ["s-board", "fa-trophy", "Ranks"], ["people", "fa-people-group", "People"]],
    teacher: [["t-overview", "fa-chart-pie", "Overview"], ["t-students", "fa-user-graduate", "Students"], ["feed", "fa-fire-flame-curved", "Feed"], ["people", "fa-people-group", "People"]],
    owner: [["t-overview", "fa-chart-pie", "Overview"], ["t-students", "fa-user-graduate", "Students"], ["feed", "fa-fire-flame-curved", "Feed"], ["people", "fa-people-group", "People"], ["o-manage", "fa-shield-halved", "Manage"]]
};
function buildNav() {
    const tabs = TABS[member.role];
    const bar = $("tabbar");
    bar.style.gridTemplateColumns = `repeat(${tabs.length}, 1fr)`;
    bar.innerHTML = tabs.map(([v, i, l]) => `<button class="tab" data-goto="${v}"><i class="fas ${i}"></i><span>${l}</span></button>`).join("");
    bar.hidden = false;
    $("sideNav").innerHTML = tabs.map(([v, i, l]) => `<button class="side-link" data-goto="${v}"><span class="sl-ico"><i class="fas ${i}"></i></span><span>${l}</span>${v === "o-manage" ? `<span class="sl-badge" id="sideBadge" hidden>0</span>` : v === "t-students" ? `<span class="sl-count" id="sideCount">0</span>` : ""}</button>`).join("");
    $("fab").hidden = false;
    $("fab").setAttribute("aria-label", member.role === ROLE.STUDENT ? "Log progress" : "New announcement");
    $("fab").innerHTML = `<i class="fas ${member.role === ROLE.STUDENT ? "fa-plus" : "fa-bullhorn"}"></i>`;
    const want = location.hash.slice(1);
    go(tabs.some(([v]) => v === want) ? want : tabs[0][0]);
}
function go(view) {
    if (!TABS[member.role].some(([v]) => v === view)) return;
    $$(".view").forEach((s) => { s.hidden = s.dataset.view !== view; });
    $$("#tabbar .tab, #sideNav .side-link").forEach((t) => t.classList.toggle("active", t.dataset.goto === view));
    document.body.classList.toggle("on-home", view === "s-home");
    history.replaceState(null, "", `#${view}`);
    scrollTo({ top: 0 });
    revealIn(document.querySelector(`[data-view="${view}"]`));
}
document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-goto]");
    if (g) go(g.dataset.goto);
});
$("fab").addEventListener("click", () => member.role === ROLE.STUDENT ? openLog() : openAnnounce());

// ------------------------------------------------------------------
// Motion helpers: reveal, 3D tilt, count-up
// ------------------------------------------------------------------
function revealIn(root) {
    if (!root) return;
    $$(".reveal", root).forEach((el, i) => {
        el.classList.remove("in");
        el.style.transitionDelay = reduceMotion ? "0ms" : `${Math.min(i, 6) * 70}ms`;
        requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("in")));
    });
}

if (finePointer && !reduceMotion) {
    let active = null;
    document.addEventListener("pointermove", (e) => {
        const el = e.target.closest("[data-tilt]");
        if (active && active !== el) { active.style.transform = ""; active.classList.remove("tilting"); }
        active = el;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        const k = el.dataset.tilt === "soft" ? 4 : 10;
        el.classList.add("tilting");
        el.style.transform = `perspective(900px) rotateX(${-y * k}deg) rotateY(${x * k}deg) translateY(-3px)`;
        el.style.setProperty("--mx", `${(x + 0.5) * 100}%`);
        el.style.setProperty("--my", `${(y + 0.5) * 100}%`);
    }, { passive: true });
    document.addEventListener("pointerleave", () => { if (active) { active.style.transform = ""; active.classList.remove("tilting"); } });
}

const counted = new WeakMap();
function countTo(el, to, { decimals = 0, suffix = "" } = {}) {
    const from = counted.get(el) ?? 0;
    counted.set(el, to);
    if (reduceMotion || from === to) { el.textContent = (decimals ? to.toFixed(decimals) : formatNumber(to)) + suffix; return; }
    const start = performance.now(), dur = 700;
    const tick = (t) => {
        const k = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - k, 3);
        const v = from + (to - from) * e;
        el.textContent = (decimals ? v.toFixed(decimals) : formatNumber(Math.round(v))) + suffix;
        if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

function burst(anchor, items = ["🔥", "✨", "⚡"]) {
    if (reduceMotion) return;
    const r = anchor.getBoundingClientRect();
    for (let i = 0; i < 12; i++) {
        const s = document.createElement("span");
        s.className = "fx-burst";
        s.textContent = items[i % items.length];
        const a = (Math.PI * 2 * i) / 12;
        s.style.left = `${r.left + r.width / 2}px`;
        s.style.top = `${r.top + r.height / 2}px`;
        s.style.setProperty("--dx", `${Math.cos(a) * 70}px`);
        s.style.setProperty("--dy", `${Math.sin(a) * 70}px`);
        document.body.appendChild(s);
        setTimeout(() => s.remove(), 800);
    }
}

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------
const liveStreak = (b) => (b && b.lastActiveDate && b.lastActiveDate >= yesterdayKey()) ? (b.currentStreak || 0) : 0;
const boardOf = (uid) => board.find((b) => b.id === uid) || {};
function lastActive(b) {
    const d = b?.lastActiveDate;
    if (!d) return { t: "Never", c: "muted" };
    if (d === todayKey()) return { t: "Today", c: "good" };
    if (d === yesterdayKey()) return { t: "Yesterday", c: "warn" };
    const days = Math.round((new Date(todayKey()) - new Date(d)) / 864e5);
    return { t: `${days}d ago`, c: days >= 3 ? "bad" : "muted" };
}
function students() {
    if (isStaff()) {
        return members.filter((m) => m.role === ROLE.STUDENT).map((m) => ({ ...boardOf(m.id), ...m, stats: boardOf(m.id) }));
    }
    return board.map((b) => ({ ...b, stats: b }));
}
// Share of the last 14 days with at least one log
function consistency(uid) {
    const keys = new Set(Array.from({ length: 14 }, (_, i) => daysAgoKey(i)));
    const days = new Set(posts.filter((p) => p.uid === uid).map((p) => { const d = toDate(p.createdAt); return d ? dateKey(d) : ""; }).filter((k) => keys.has(k)));
    return Math.round(days.size / 14 * 100);
}
function empty(icon, title, text = "") {
    return `<div class="empty"><div class="empty-icon"><i class="fas ${icon}"></i></div><h4>${title}</h4>${text ? `<p>${text}</p>` : ""}</div>`;
}
const rankSort = (a, b) => liveStreak(b) - liveStreak(a) || (b.totalLogs || 0) - (a.totalLogs || 0) || String(a.name).localeCompare(b.name);
function greeting() {
    const h = new Date().getHours();
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
function renderAll() { renderMe(); renderOverview(); renderStudents(); renderBoard(); renderManage(); renderPeople(); }

// ------------------------------------------------------------------
// The buddy talks: lines depend on role and live data
// ------------------------------------------------------------------
function nextLine(first = false) {
    if (!mascot || !mascotLines.length) return;
    if (first) mascotIdx = 0;
    const line = mascotLines[mascotIdx % mascotLines.length];
    mascotIdx++;
    mascot.say(line);
}

// ------------------------------------------------------------------
// Student home
// ------------------------------------------------------------------
function renderMe() {
    if (!member) return;
    $("roleLine").innerHTML = `<i class="fas ${ROLE_ICON[member.role]}"></i> ${ROLE_LABEL[member.role]}${member.role === ROLE.STUDENT && member.classGrade ? ` · ${esc(member.classGrade)}` : ""}`;
    $("sideAvatar").innerHTML = avatarImg(member.photoURL, member.name, "avatar", 40);
    $("sideName").textContent = member.name;
    $("sideRole").textContent = ROLE_LABEL[member.role] + (member.subject ? ` · ${member.subject}` : "");
    if (member.role !== ROLE.STUDENT) return;

    const b = boardOf(me.uid);
    const streak = liveStreak(b);
    const best = b.bestStreak || 0;
    const loggedToday = b.lastActiveDate === todayKey();
    const first = (member.name || "").split(" ")[0];

    $("sGreeting").textContent = `${greeting()}, ${first} 👋`;
    $("sName").textContent = member.name;
    $("sClass").textContent = [member.classGrade, member.rollNo && `Roll ${member.rollNo}`].filter(Boolean).join(" · ") || "Student";
    const ranked = [...board].sort(rankSort);
    const r = ranked.findIndex((x) => x.id === me.uid) + 1;
    $("sRank").textContent = r ? `#${r} of ${ranked.length}` : "#—";
    $("sBest").textContent = best;
    countTo($("sStreak"), streak);
    countTo($("sLogs"), b.totalLogs || 0);

    // Streak orb heat
    const orb = $("streakOrb");
    orb.dataset.heat = streak >= 14 ? "3" : streak >= 7 ? "2" : streak >= 1 ? "1" : "0";
    orb.classList.toggle("done", loggedToday);

    // Next milestone
    const next = MILESTONES.find((m) => m > streak) || MILESTONES.at(-1);
    const prev = [...MILESTONES].reverse().find((m) => m <= streak) || 0;
    const pct = streak >= 100 ? 100 : Math.round((streak - prev) / (next - prev) * 100);
    $("nmText").textContent = streak >= 100 ? "Every badge unlocked 👑" : `Next badge: ${BADGE[next][1]} at ${next} days`;
    $("nmPct").textContent = `${pct}%`;
    $("nmFill").style.width = `${pct}%`;

    // This week strip
    const logged = new Set(myPosts.map((p) => { const d = toDate(p.createdAt); return d ? dateKey(d) : ""; }));
    if (b.lastActiveDate) logged.add(b.lastActiveDate);
    const week = Array.from({ length: 7 }, (_, i) => daysAgoKey(6 - i));
    const doneDays = week.filter((k) => logged.has(k)).length;
    $("sWeek").textContent = `${doneDays}/7`;
    $("weekDots").innerHTML = `<div class="wd-head"><b>Your last 7 days</b><small>${doneDays === 7 ? "Perfect week! 🏆" : `${doneDays} day${doneDays === 1 ? "" : "s"} logged`}</small></div><div class="wd-row">${week.map((k) => {
        const d = new Date(k + "T00:00:00");
        const on = logged.has(k), today = k === todayKey();
        return `<div class="wd ${on ? "on" : ""} ${today ? "today" : ""}"><span class="wd-cube"><i class="fas ${on ? "fa-fire" : today ? "fa-plus" : "fa-minus"}"></i></span><small>${d.toLocaleDateString("en-IN", { weekday: "narrow" })}</small></div>`;
    }).join("")}</div>`;

    // Badges (flip coins)
    $("badgeRow").innerHTML = MILESTONES.map((m) => {
        const got = best >= m;
        return `<button class="coin ${got ? "got" : "locked"}" data-coin="${m}" aria-label="${BADGE[m][1]} badge: ${m}-day streak ${got ? "unlocked" : "locked"}">
            <span class="coin-inner"><span class="coin-face coin-front">${got ? BADGE[m][0] : `<i class="fas fa-lock"></i>`}</span><span class="coin-face coin-back"><b>${m}</b><small>days</small></span></span>
            <small class="coin-name">${BADGE[m][1]}</small></button>`;
    }).join("");

    // Log button + mood
    $("logTodayText").textContent = loggedToday ? "Logged today ✓ Add more" : "Log today's progress";
    $("logTodayBtn").classList.toggle("done", loggedToday);

    if (mascot) {
        const yStreak = b.lastActiveDate === yesterdayKey() ? (b.currentStreak || 0) : 0;
        const mood = loggedToday ? (streak >= 7 ? "excited" : "happy") : yStreak > 0 ? "worried" : "sleepy";
        mascot.setMood(mood);
        const need = MILESTONES.find((m) => m > streak);
        mascotLines = [
            loggedToday ? `You logged today, ${first}! Your ${streak}-day streak is safe 🔥`
                : yStreak > 0 ? `Your ${yStreak}-day streak ends tonight! One small log keeps it alive.`
                : `Zzz… wake me up with today's first log, ${first}!`,
            r ? `You're #${r} of ${ranked.length} in ${inst.name || "your institution"}. ${r > 1 ? "Climb one more spot today!" : "Top of the board. Legend!"}` : "Log progress to get on the leaderboard!",
            need ? `${need - streak} more day${need - streak === 1 ? "" : "s"} for the ${BADGE[need][0]} ${BADGE[need][1]} badge.` : "You unlocked every badge. Incredible! 👑",
            doneDays >= 5 ? `${doneDays} of the last 7 days. That's real discipline 💪` : "Tip: log right after your study session so you never forget.",
            notes.some((n) => !n.seen) ? "Psst… your teacher sent you a message below 👇" : "Tap the class feed and cheer a friend's progress 🔥"
        ];
    }
}

// ------------------------------------------------------------------
// Student: log progress
// ------------------------------------------------------------------
$("logTodayBtn").addEventListener("click", openLog);
$("feedLogBtn").addEventListener("click", openLog);
function openLog() {
    $("logText").value = "";
    $("logCount").textContent = "0/600";
    openSheet($("logSheet"));
    setTimeout(() => $("logText").focus(), 300);
}
$("catPills").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    logCategory = b.dataset.cat;
    $$("#catPills button").forEach((x) => x.classList.toggle("on", x === b));
});
$("logText").addEventListener("input", () => { $("logCount").textContent = `${$("logText").value.length}/600`; });
$("logForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("logText").value.trim();
    if (text.length < 3) return toast("Write a little about what you did.", { type: "error" });
    $("logSubmit").disabled = true;
    try {
        const b = boardOf(me.uid);
        const today = todayKey();
        const first = b.lastActiveDate !== today;
        const streak = !first ? (b.currentStreak || 1) : (b.lastActiveDate === yesterdayKey() ? (b.currentStreak || 0) + 1 : 1);
        const batch = writeBatch(db);
        batch.set(doc(collection(db, "institutions", instId, "posts")), {
            uid: me.uid, name: member.name, photoURL: member.photoURL || "", classGrade: member.classGrade || "",
            text, category: logCategory, cheers: 0, cheeredBy: [], createdAt: serverTimestamp()
        });
        batch.set(doc(db, "institutions", instId, "board", me.uid), {
            name: member.name, photoURL: member.photoURL || "", classGrade: member.classGrade || "",
            currentStreak: streak, bestStreak: Math.max(b.bestStreak || 0, streak),
            totalLogs: (b.totalLogs || 0) + 1, lastActiveDate: today, updatedAt: serverTimestamp()
        });
        await batch.commit();
        closeSheet($("logSheet"));
        if (first) {
            celebrate({ emoji: "🔥", title: `${streak}-day streak!`, subtitle: "Logged for today. See you tomorrow." });
            confetti({ count: MILESTONES.includes(streak) ? 200 : 110 });
            setTimeout(() => {
                mascot?.celebrate();
                mascot?.say(MILESTONES.includes(streak) ? `NEW BADGE! ${BADGE[streak][0]} ${BADGE[streak][1]} unlocked!` : `Yesss! ${streak} day${streak === 1 ? "" : "s"} in a row 🔥`);
            }, 900);
        } else toast("Posted", { type: "success" });
    } catch (err) {
        console.error(err);
        toast("Couldn't post. Try again.", { type: "error" });
    } finally {
        $("logSubmit").disabled = false;
    }
});

$("badgeRow").addEventListener("click", (e) => {
    const c = e.target.closest("[data-coin]");
    if (!c) return;
    c.classList.toggle("flipped");
    const m = +c.dataset.coin;
    if (c.classList.contains("got")) { burst(c, [BADGE[m][0], "✨"]); mascot?.say(`${BADGE[m][1]}: you hit a ${m}-day streak. Proud of you!`); }
    else mascot?.say(`Reach a ${m}-day streak to unlock ${BADGE[m][1]} ${BADGE[m][0]}`);
});

// Notes (nudges & praise) for the student
function renderNotes() {
    $("notesSection").hidden = !notes.length;
    $("notesList").innerHTML = notes.map((n) => `
        <div class="card note-card ${n.type === "praise" ? "praise" : ""} ${n.seen ? "" : "unseen"}">
            <span class="note-icon"><i class="fas ${n.type === "praise" ? "fa-medal" : "fa-hand-holding-heart"}"></i></span>
            <div class="note-main">
                <b>${n.type === "praise" ? "Shout-out" : "Nudge"} from ${esc(n.byName || "your teacher")}</b>
                <p>${esc(n.text)}</p>
                <small>${timeAgo(n.createdAt)}</small>
            </div>
            <button class="icon-btn icon-btn-ghost" data-dismiss-note="${esc(n.id)}" aria-label="Dismiss"><i class="fas fa-xmark"></i></button>
        </div>`).join("");
    if (notes.some((n) => !n.seen && n.type === "praise")) setTimeout(() => mascot?.celebrate(), 1200);
    notes.filter((n) => !n.seen).forEach((n) => updateDoc(n.ref, { seen: true }).catch(() => {}));
}
document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dismiss-note]");
    if (!b) return;
    const n = notes.find((x) => x.id === b.dataset.dismissNote);
    if (n) deleteDoc(n.ref).catch(() => toast("Couldn't dismiss", { type: "error" }));
});

// ------------------------------------------------------------------
// Announcements
// ------------------------------------------------------------------
function annCard(a, canDelete) {
    return `
    <article class="card ann-card">
        <div class="ann-head">
            <span class="ann-icon"><i class="fas fa-bullhorn"></i></span>
            <div class="ann-meta"><b>${esc(a.title)}</b><small>${esc(a.byName || "")} · ${esc(ROLE_LABEL[a.byRole] || "")} · ${timeAgo(a.createdAt)}</small></div>
            ${a.audience && a.audience !== "all" ? `<span class="chip">${esc(a.audience)}</span>` : ""}
            ${canDelete ? `<button class="icon-btn icon-btn-ghost" data-del-ann="${esc(a.id)}" aria-label="Delete announcement"><i class="fas fa-trash-can"></i></button>` : ""}
        </div>
        <p>${esc(a.text)}</p>
    </article>`;
}
function renderAnnouncements() {
    if (isStaff()) {
        $("annListStaff").innerHTML = announcements.length ? announcements.slice(0, 6).map((a) => annCard(a, true)).join("")
            : `<div class="card">${empty("fa-bullhorn", "No announcements yet", "Share news, tests or challenges with your students.")}</div>`;
    } else {
        const mine = announcements.filter((a) => !a.audience || a.audience === "all" || a.audience === member.classGrade);
        $("annListStudent").innerHTML = mine.length ? mine.map((a) => annCard(a, false)).join("")
            : `<div class="card">${empty("fa-bullhorn", "No announcements yet", "News from your teachers will show up here.")}</div>`;
    }
}
document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-del-ann]");
    if (!b) return;
    if (!(await confirmDialog({ title: "Delete announcement?", confirmText: "Delete", danger: true }))) return;
    deleteDoc(doc(db, "institutions", instId, "announcements", b.dataset.delAnn)).catch(() => toast("Couldn't delete", { type: "error" }));
});

function openAnnounce() {
    const classes = [...new Set(students().map((s) => s.classGrade).filter(Boolean))].sort();
    $("annAudience").innerHTML = `<option value="all">Everyone</option>` + classes.map((c) => `<option value="${esc(c)}">${esc(c)} only</option>`).join("");
    $("annHead").value = ""; $("annBody").value = "";
    openSheet($("annSheet"));
    setTimeout(() => $("annHead").focus(), 300);
}
document.addEventListener("click", (e) => { if (e.target.closest('[data-action="announce"]')) openAnnounce(); });
$("annForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("annHead").value.trim(), text = $("annBody").value.trim();
    if (!title || !text) return toast("Add a title and a message.", { type: "error" });
    $("annSubmit").disabled = true;
    try {
        await addDoc(collection(db, "institutions", instId, "announcements"), {
            title, text, audience: $("annAudience").value, byUid: me.uid, byName: member.name, byRole: member.role, createdAt: serverTimestamp()
        });
        closeSheet($("annSheet"));
        toast("Announcement published", { type: "success" });
        mascot?.celebrate(); mascot?.say("Announcement is live! Students will see it on their home screen 📣");
    } catch (err) { console.error(err); toast("Couldn't publish", { type: "error" }); }
    finally { $("annSubmit").disabled = false; }
});

// ------------------------------------------------------------------
// Feed (everyone)
// ------------------------------------------------------------------
function renderFeed() {
    const box = $("feedList");
    if (!posts.length) {
        box.innerHTML = `<div class="card">${empty("fa-seedling", "No progress yet", member.role === ROLE.STUDENT ? "Be the first to log today!" : "Student logs will appear here.")}</div>`;
        return;
    }
    box.innerHTML = posts.slice(0, 80).map((p) => {
        const cheered = (p.cheeredBy || []).includes(me.uid);
        const canDelete = p.uid === me.uid || isStaff();
        const s = boardOf(p.uid);
        return `
        <article class="card post-card cat-${esc(p.category || "study")}">
            <div class="post-head">
                <span class="post-av">${avatarImg(p.photoURL, p.name, "avatar", 44)}${liveStreak(s) >= 3 ? `<span class="av-flame">🔥${liveStreak(s)}</span>` : ""}</span>
                <div class="row-main"><div class="row-title">${esc(p.name)}${p.uid === me.uid ? ` <span class="you-tag">You</span>` : ""}</div><div class="row-sub">${esc(p.classGrade || "")}${p.classGrade ? " · " : ""}${timeAgo(p.createdAt)}</div></div>
                ${canDelete ? `<button class="icon-btn icon-btn-ghost" data-del-post="${esc(p.id)}" aria-label="Delete post"><i class="fas fa-trash-can"></i></button>` : ""}
            </div>
            ${categoryTag(p.category)}
            <p class="post-text">${esc(p.text)}</p>
            <div class="post-foot">
                <button class="cheer-btn ${cheered ? "on" : ""}" data-cheer="${esc(p.id)}" ${cheered ? "disabled" : ""} aria-label="Cheer"><span class="cheer-ico">🔥</span> <b>${p.cheers || 0}</b> <span>${cheered ? "Cheered" : "Cheer"}</span></button>
            </div>
        </article>`;
    }).join("");
}
document.addEventListener("click", async (e) => {
    const c = e.target.closest("[data-cheer]");
    if (c) {
        c.disabled = true;
        c.classList.add("pop", "on");
        burst(c);
        try {
            await updateDoc(doc(db, "institutions", instId, "posts", c.dataset.cheer), { cheers: increment(1), cheeredBy: arrayUnion(me.uid) });
        } catch (err) { console.error(err); c.disabled = false; c.classList.remove("on"); }
        return;
    }
    const d = e.target.closest("[data-del-post]");
    if (d) {
        if (!(await confirmDialog({ title: "Delete this post?", confirmText: "Delete", danger: true }))) return;
        deleteDoc(doc(db, "institutions", instId, "posts", d.dataset.delPost)).catch(() => toast("Couldn't delete", { type: "error" }));
    }
});

// ------------------------------------------------------------------
// Leaderboard (students): 3D podium
// ------------------------------------------------------------------
$("boardSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-scope]");
    if (!b) return;
    boardScope = b.dataset.scope;
    $$("#boardSeg .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderBoard();
});
function renderBoard() {
    if (!member || member.role !== ROLE.STUDENT) return;
    let list = [...board];
    if (boardScope === "class") list = list.filter((b) => b.classGrade === member.classGrade);
    list.sort(rankSort);
    const top = list.slice(0, 3);
    const slots = [[top[1], 2], [top[0], 1], [top[2], 3]];
    $("podium").innerHTML = top.length ? slots.map(([b, place]) => b ? `
        <div class="pod p${place}">
            <div class="pod-person">
                ${place === 1 ? `<i class="fas fa-crown pod-crown"></i>` : ""}
                ${avatarImg(b.photoURL, b.name, "avatar", place === 1 ? 64 : 52)}
                <b>${esc(b.name.split(" ")[0])}${b.id === me.uid ? " (you)" : ""}</b>
                <small>🔥 ${liveStreak(b)} · ${formatNumber(b.totalLogs)} logs</small>
            </div>
            <div class="pod-box"><i class="pf"><span>${place}</span></i><i class="pt"></i><i class="pr"></i></div>
        </div>` : `<div class="pod p${place} empty-pod"></div>`).join("") : "";
    $("boardList").innerHTML = list.length ? list.map((b, i) => `
        <div class="row board-row ${b.id === me.uid ? "is-me" : ""}">
            <span class="rank-num ${i < 3 ? `top${i + 1}` : ""}">${i + 1}</span>
            ${avatarImg(b.photoURL, b.name, "avatar", 40)}
            <div class="row-main"><div class="row-title">${esc(b.name)}${b.id === me.uid ? ` <span class="you-tag">You</span>` : ""}</div><div class="row-sub">${esc(b.classGrade || "")} · ${formatNumber(b.totalLogs)} logs</div></div>
            <span class="streak-pill">🔥 ${liveStreak(b)}</span>
        </div>`).join("") : empty("fa-trophy", "No one here yet");
}

// ------------------------------------------------------------------
// Staff: overview
// ------------------------------------------------------------------
function personRow(s, right) {
    return `
    <button class="row row-click person-row" data-student="${esc(s.id)}">
        ${avatarImg(s.photoURL, s.name, "avatar", 40)}
        <div class="row-main"><div class="row-title">${esc(s.name)}</div><div class="row-sub">${esc(s.classGrade || "—")}${s.rollNo ? ` · Roll ${esc(s.rollNo)}` : ""}</div></div>
        ${right}
    </button>`;
}
function idleStudents() {
    return students().filter((s) => s.status === "active" && (!s.stats.lastActiveDate || s.stats.lastActiveDate < yesterdayKey()))
        .sort((a, b) => String(a.stats.lastActiveDate || "").localeCompare(String(b.stats.lastActiveDate || "")));
}
function renderOverview() {
    if (!isStaff()) return;
    const list = students().filter((s) => s.status === "active");
    const n = list.length;
    const active = list.filter((s) => s.stats.lastActiveDate === todayKey()).length;
    const avg = n ? list.reduce((a, s) => a + liveStreak(s.stats), 0) / n : 0;
    const weekKeys = Array.from({ length: 7 }, (_, i) => daysAgoKey(6 - i));
    const week = posts.filter((p) => { const d = toDate(p.createdAt); return d && weekKeys.includes(dateKey(d)); }).length;
    const pct = n ? Math.round(active / n * 100) : 0;

    $("tGreeting").textContent = `${greeting()}, ${(member.name || "").split(" ")[0]} 👋`;
    countTo($("kStudents"), n);
    const newWeek = list.filter((s) => { const d = toDate(s.joinedAt); return d && Date.now() - d.getTime() < 7 * 864e5; }).length;
    $("kStudentsSub").innerHTML = newWeek ? `<span class="trend up"><i class="fas fa-arrow-up"></i> +${newWeek}</span> joined this week` : `${members.filter((m) => m.role === ROLE.TEACHER && m.status === "active").length} teachers`;
    countTo($("kActive"), active);
    $("kActiveSub").innerHTML = n ? `<span class="trend ${pct >= 50 ? "up" : "down"}">${pct}%</span> participation` : "—";
    countTo($("kStreak"), avg, { decimals: 1 });
    $("kStreakSub").textContent = `days · best ${Math.max(0, ...list.map((s) => s.stats.bestStreak || 0))}`;
    countTo($("kWeek"), week);
    $("kWeekSub").textContent = n ? `${(week / n).toFixed(1)} per student` : "—";

    $("momentumPill").querySelector("span").textContent = !n ? "Getting started" : pct >= 60 ? "Strong momentum today" : pct >= 30 ? "Steady momentum" : "Momentum needs a push";
    $("momentumPill").dataset.level = !n ? "0" : pct >= 60 ? "3" : pct >= 30 ? "2" : "1";

    // Sidebar ring
    const C = 2 * Math.PI * 50;
    $("sideRing").style.strokeDasharray = `${C}`;
    $("sideRing").style.strokeDashoffset = `${C * (1 - pct / 100)}`;
    $("sideActivePct").textContent = `${pct}%`;
    $("sideActiveText").textContent = n ? `${active} of ${n} students logged today` : "Invite students to begin";
    if ($("sideCount")) $("sideCount").textContent = n;

    const pending = members.filter((m) => m.status === "pending").length;
    $("pendingAlert").hidden = !(isOwner() && pending);
    $("pendingText").textContent = `${pending} teacher${pending === 1 ? "" : "s"} waiting for approval`;
    if ($("sideBadge")) { $("sideBadge").hidden = !pending; $("sideBadge").textContent = pending; }

    renderChart();

    // Top students table
    const ranked = [...list].sort((a, b) => rankSort(a.stats, b.stats));
    $("topTable").innerHTML = ranked.length ? ranked.slice(0, 6).map((s, i) => {
        const c = consistency(s.id);
        return `<tr data-student="${esc(s.id)}">
            <td><div class="tcell"><span class="rank-num ${i < 3 ? `top${i + 1}` : ""}">${i + 1}</span>${avatarImg(s.photoURL, s.name, "avatar", 36)}<div><b>${esc(s.name)}</b><small>${s.rollNo ? `Roll ${esc(s.rollNo)}` : esc(s.email || "")}</small></div></div></td>
            <td>${esc(s.classGrade || "—")}</td>
            <td><span class="streak-pill">🔥 ${liveStreak(s.stats)}</span></td>
            <td><b>${formatNumber(s.stats.totalLogs)}</b></td>
            <td><div class="cons"><div class="cons-bar"><i style="width:${c}%"></i></div><b>${c}%</b></div></td>
        </tr>`;
    }).join("") : `<tr><td colspan="5">${empty("fa-user-graduate", "No students yet", "Share the student code to get started.")}</td></tr>`;

    // Timeline
    const byId = new Map(list.map((s) => [s.id, s]));
    $("timeline").innerHTML = posts.length ? posts.slice(0, 7).map((p) => {
        const s = byId.get(p.uid) || p;
        return `<div class="tl-item">
            <span class="tl-dot cat-${esc(p.category || "study")}"></span>
            ${avatarImg(s.photoURL || p.photoURL, p.name, "avatar", 34)}
            <div class="tl-main"><b>${esc(p.name)}</b><p>${esc(p.text)}</p><small>${timeAgo(p.createdAt)} · 🔥 ${p.cheers || 0}</small></div>
        </div>`;
    }).join("") : empty("fa-seedling", "No activity yet");

    // Needs a nudge / champions / classes
    const idle = idleStudents();
    $("nudgeCount").textContent = idle.length;
    $("nudgeList").innerHTML = idle.length ? idle.slice(0, 5).map((s) => {
        const la = lastActive(s.stats);
        return personRow(s, `<span class="la ${la.c}">${la.t}</span><span class="mini-act" data-note="nudge" data-uid="${esc(s.id)}" role="button" tabindex="0" title="Nudge"><i class="fas fa-paper-plane"></i></span>`);
    }).join("") : empty("fa-face-smile", n ? "Everyone is on track" : "No students yet");

    const champs = list.filter((s) => liveStreak(s.stats) > 0).sort((a, b) => liveStreak(b.stats) - liveStreak(a.stats)).slice(0, 5);
    $("champList").innerHTML = champs.length ? champs.map((s) => personRow(s, `<span class="streak-pill">🔥 ${liveStreak(s.stats)}</span><span class="mini-act good" data-note="praise" data-uid="${esc(s.id)}" role="button" tabindex="0" title="Praise"><i class="fas fa-medal"></i></span>`)).join("")
        : empty("fa-fire", "No active streaks yet");

    const groups = new Map();
    list.forEach((s) => { const k = s.classGrade || "No class"; const g = groups.get(k) || { t: 0, a: 0 }; g.t++; if (s.stats.lastActiveDate === todayKey()) g.a++; groups.set(k, g); });
    const rows = [...groups.entries()].sort((a, b) => b[1].a / b[1].t - a[1].a / a[1].t || b[1].t - a[1].t);
    $("classCount").textContent = groups.size;
    $("classList").innerHTML = rows.length ? rows.slice(0, 6).map(([k, g]) => {
        const p = Math.round(g.a / g.t * 100);
        return `<div class="class-row"><div class="cr-top"><b>${esc(k)}</b><span>${g.a}/${g.t} · <em>${p}%</em></span></div><div class="cons-bar big"><i style="width:${p}%"></i></div></div>`;
    }).join("") : empty("fa-chalkboard-user", "No classes yet");

    // Coach lines
    if (mascot) {
        const first = (member.name || "").split(" ")[0];
        mascot.setMood(!n ? "happy" : pct >= 60 ? "excited" : pct >= 30 ? "proud" : "worried");
        const top = champs[0];
        mascotLines = [
            !n ? `Welcome, ${first}! Share the student code and I'll track everyone's momentum for you.`
                : `${active} of ${n} students logged today (${pct}%). ${pct >= 60 ? "Amazing energy!" : pct >= 30 ? "Good, let's push higher!" : "Let's wake them up!"}`,
            idle.length ? `${idle.length} student${idle.length === 1 ? " hasn't" : "s haven't"} logged in 2+ days. Tap “Nudge inactive” and I'll remind them.` : "Nobody is slipping. Everyone has logged recently 💪",
            top ? `${top.name.split(" ")[0]} is on a ${liveStreak(top.stats)}-day streak! A quick “Praise” goes a long way 🏅` : "No streaks yet. An announcement can kick things off!",
            `${week} progress logs this week across your institution.`,
            isOwner() && pending ? `${pending} teacher request${pending === 1 ? " is" : "s are"} waiting in Manage.` : "Tip: change a join code anytime from Manage if it gets shared too widely."
        ];
    }
}

// 3D bar chart
$("rangeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-range]");
    if (!b) return;
    chartRange = +b.dataset.range;
    $$("#rangeSeg .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderChart();
});
function renderChart() {
    if (!isStaff()) return;
    const keys = Array.from({ length: chartRange }, (_, i) => daysAgoKey(chartRange - 1 - i));
    const logs = Object.fromEntries(keys.map((k) => [k, 0]));
    const act = Object.fromEntries(keys.map((k) => [k, new Set()]));
    posts.forEach((p) => { const d = toDate(p.createdAt); if (!d) return; const k = dateKey(d); if (k in logs) { logs[k]++; act[k].add(p.uid); } });
    const max = Math.max(1, ...Object.values(logs));
    const n = students().filter((s) => s.status === "active").length;
    $("chart3d").classList.toggle("dense", chartRange > 7);
    $("chart3d").innerHTML = `<div class="c3-grid"><span></span><span></span><span></span><span></span></div><div class="c3-bars">${keys.map((k, i) => {
        const v = logs[k], h = Math.max(3, v / max * 100);
        const d = new Date(k + "T00:00:00");
        const lbl = chartRange === 7 ? d.toLocaleDateString("en-IN", { weekday: "short" }) : (i % 5 === 0 || i === keys.length - 1 ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");
        return `<div class="c3-col ${k === todayKey() ? "today" : ""}" style="--h:${h.toFixed(1)};--i:${i}" tabindex="0" aria-label="${d.toDateString()}: ${v} logs, ${act[k].size} students">
            <div class="c3-tip"><b>${v} log${v === 1 ? "" : "s"}</b><small>${act[k].size} student${act[k].size === 1 ? "" : "s"} · ${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small></div>
            <div class="c3-bar"><i class="f"></i><i class="t"></i><i class="s"></i></div>
            <small>${lbl}</small>
        </div>`;
    }).join("")}</div>`;
    const totalLogs = Object.values(logs).reduce((a, b) => a + b, 0);
    const avgActive = Object.values(act).reduce((a, s) => a + s.size, 0) / keys.length;
    $("sumAvg").textContent = `${avgActive.toFixed(1)} / day`;
    $("sumLogs").textContent = formatNumber(totalLogs);
    $("sumCons").textContent = n ? `${Math.round(avgActive / n * 100)}%` : "0%";
}

// Student code sharing (owner + teachers)
function renderCodes() {
    if (!isStaff()) return;
    const sc = codes.student;
    $("shareCode").textContent = sc ? formatCode(sc.code) : "—";
    $("shareCodeBox").classList.toggle("off", !!sc && sc.active === false);
    const link = new URL("institution.html?role=student", location.href).href;
    $("waShare").href = `https://wa.me/?text=${encodeURIComponent(`Join ${inst.name || "our institution"} on UrjaRise! 🔥\n1. Open ${link}\n2. Choose “I'm a Student”\n3. Enter code ${sc ? formatCode(sc.code) : ""}`)}`;
    renderManageCodes();
}
document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy-student], [data-copy-code]");
    if (!b) return;
    const code = b.dataset.copyCode || codes.student?.code;
    if (!code) return;
    burst(b, ["🔑", "✨"]);
    try { await navigator.clipboard.writeText(formatCode(code)); toast("Code copied", { type: "success" }); }
    catch { toast(formatCode(code)); }
});

// Export CSV (staff)
document.addEventListener("click", (e) => {
    if (!e.target.closest('[data-action="export"]') || !isStaff()) return;
    const list = students();
    if (!list.length) return toast("No students to export yet.", { type: "info" });
    const head = ["Name", "Email", "Class", "Roll no", "Status", "Current streak", "Best streak", "Total logs", "Last active", "Consistency (14d)"];
    const rows = list.map((s) => [s.name, s.email || "", s.classGrade || "", s.rollNo || "", s.status, liveStreak(s.stats), s.stats.bestStreak || 0, s.stats.totalLogs || 0, s.stats.lastActiveDate || "never", `${consistency(s.id)}%`]);
    const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${(inst.name || "students").replace(/[^\p{L}\p{N}_-]+/gu, "_")}_${todayKey()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast("Report downloaded", { type: "success" });
});

// Nudge every inactive student at once
document.addEventListener("click", async (e) => {
    if (!e.target.closest('[data-action="nudge-idle"]') || !isStaff()) return;
    const idle = idleStudents();
    if (!idle.length) { mascot?.celebrate(); return toast("Everyone has logged recently 🎉", { type: "success" }); }
    if (!(await confirmDialog({ title: `Nudge ${idle.length} student${idle.length === 1 ? "" : "s"}?`, message: "Each gets a friendly reminder on their home screen.", confirmText: "Send nudges" }))) return;
    try {
        for (let i = 0; i < idle.length; i += 400) {
            const b = writeBatch(db);
            idle.slice(i, i + 400).forEach((s) => b.set(doc(collection(db, "institutions", instId, "members", s.id, "notes")), {
                type: "nudge", text: `Hi ${s.name.split(" ")[0]}, we miss your progress! Log one small win today to restart your streak 🔥`,
                byUid: me.uid, byName: member.name, byRole: member.role, seen: false, createdAt: serverTimestamp()
            }));
            await b.commit();
        }
        toast(`Nudged ${idle.length} student${idle.length === 1 ? "" : "s"}`, { type: "success" });
        mascot?.celebrate(); mascot?.say("Nudges sent! I'll keep an eye on who comes back 👀");
    } catch (err) { console.error(err); toast("Couldn't send nudges", { type: "error" }); }
});

// ------------------------------------------------------------------
// Staff: students grid
// ------------------------------------------------------------------
["stuSearch", "stuClass", "stuSort"].forEach((id) => $(id).addEventListener("input", renderStudents));
$("topSearch").addEventListener("input", () => {
    $("stuSearch").value = $("topSearch").value;
    if (location.hash !== "#t-students") go("t-students");
    renderStudents();
});
function renderStudents() {
    if (!isStaff()) return;
    const all = students();
    const sel = $("stuClass");
    const cur = sel.value;
    const classes = [...new Set(all.map((s) => s.classGrade).filter(Boolean))].sort();
    sel.innerHTML = `<option value="">All classes</option>` + classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    sel.value = classes.includes(cur) ? cur : "";

    const q = $("stuSearch").value.trim().toLowerCase();
    const list = all.filter((s) => (!sel.value || s.classGrade === sel.value) && (!q || `${s.name} ${s.rollNo || ""} ${s.email || ""}`.toLowerCase().includes(q)));
    const sorts = {
        streak: (a, b) => liveStreak(b.stats) - liveStreak(a.stats),
        logs: (a, b) => (b.stats.totalLogs || 0) - (a.stats.totalLogs || 0),
        recent: (a, b) => String(b.stats.lastActiveDate || "").localeCompare(String(a.stats.lastActiveDate || "")),
        name: (a, b) => String(a.name).localeCompare(b.name)
    };
    list.sort(sorts[$("stuSort").value]);
    $("studentList").innerHTML = list.length ? list.map((s) => {
        const la = lastActive(s.stats);
        const st = liveStreak(s.stats);
        return `<button class="stu-card ${s.status === "suspended" ? "suspended" : ""}" data-student="${esc(s.id)}" data-tilt>
            <span class="stu-heat" data-heat="${st >= 14 ? 3 : st >= 7 ? 2 : st >= 1 ? 1 : 0}"></span>
            ${avatarImg(s.photoURL, s.name, "avatar", 48)}
            <b>${esc(s.name)}</b>
            <small>${esc(s.classGrade || "—")}${s.rollNo ? ` · Roll ${esc(s.rollNo)}` : ""}</small>
            ${s.status === "suspended" ? `<span class="chip chip-danger">Suspended</span>` : `<div class="stu-stats"><span class="streak-pill">🔥 ${st}</span><span class="la ${la.c}">${la.t}</span></div>`}
        </button>`;
    }).join("") : `<div class="grid-empty">${empty("fa-user-graduate", all.length ? "No matches" : "No students yet", all.length ? "" : "Share the student code from Overview.")}</div>`;
    $("studentFoot").textContent = all.length ? `${list.length} of ${all.length} students` : "Nobody has joined yet";
}

document.addEventListener("click", (e) => {
    if (e.target.closest("[data-note]")) return;
    const r = e.target.closest("[data-student]");
    if (r && isStaff()) openStudent(r.dataset.student);
});
function openStudent(uid) {
    const s = students().find((x) => x.id === uid);
    if (!s) return;
    const st = s.stats;
    const la = lastActive(st);
    const theirPosts = posts.filter((p) => p.uid === uid).slice(0, 3);
    const c = consistency(uid);
    $("stuBody").innerHTML = `
        <div class="stu-hero">
            ${avatarImg(s.photoURL, s.name, "avatar", 72)}
            <div><h3>${esc(s.name)}</h3><p>${esc(s.classGrade || "—")}${s.rollNo ? ` · Roll ${esc(s.rollNo)}` : ""}</p>${s.email ? `<small>${esc(s.email)}</small>` : ""}</div>
        </div>
        <div class="mini-stats">
            <div><small>Streak</small><b>🔥 ${liveStreak(st)}</b></div>
            <div><small>Best</small><b>${st.bestStreak || 0}</b></div>
            <div><small>Logs</small><b>${formatNumber(st.totalLogs)}</b></div>
            <div><small>Last active</small><b class="la ${la.c}">${la.t}</b></div>
        </div>
        <div class="cons cons-wide"><small>Consistency · last 14 days</small><div class="cons-bar big"><i style="width:${c}%"></i></div><b>${c}%</b></div>
        ${theirPosts.length ? `<h4 class="mini-title">Latest progress</h4>${theirPosts.map((p) => `<div class="mini-post">${categoryTag(p.category)}<p>${esc(p.text)}</p><small>${timeAgo(p.createdAt)}</small></div>`).join("")}` : ""}
        <div class="two-btns even">
            <button class="btn btn-success btn-lg" data-note="praise" data-uid="${esc(uid)}"><i class="fas fa-medal"></i> Praise</button>
            <button class="btn btn-primary btn-lg" data-note="nudge" data-uid="${esc(uid)}"><i class="fas fa-paper-plane"></i> Nudge</button>
        </div>
        ${isOwner() ? `<div class="owner-actions">
            <button class="btn btn-sm btn-soft" data-member-status="${s.status === "suspended" ? "active" : "suspended"}" data-uid="${esc(uid)}">${s.status === "suspended" ? "Restore access" : "Suspend access"}</button>
            <button class="btn btn-sm btn-danger-soft" data-remove="${esc(uid)}">Remove from institution</button>
        </div>` : ""}`;
    openSheet($("stuSheet"));
}

// Nudge / praise
let noteTarget = null, noteType = "nudge";
document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-note]");
    if (!b) return;
    e.stopPropagation();
    noteType = b.dataset.note;
    noteTarget = students().find((s) => s.id === b.dataset.uid);
    if (!noteTarget) return;
    const wasOpen = !$("stuSheet").hidden;
    closeSheet($("stuSheet"));
    const first = noteTarget.name.split(" ")[0];
    $("noteTitle").textContent = noteType === "praise" ? "Send praise 🏅" : "Send a nudge";
    $("noteTo").textContent = `To ${noteTarget.name}`;
    $("noteText").value = noteType === "praise"
        ? `Great consistency, ${first}! Your ${liveStreak(noteTarget.stats) || ""}-day effort is inspiring. Keep rising 🔥`
        : `Hi ${first}, we haven't seen your progress lately. Log one small win today to restart your streak!`;
    setTimeout(() => openSheet($("noteSheet")), wasOpen ? 260 : 0);
});
$("noteForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("noteText").value.trim();
    if (!text || !noteTarget) return;
    $("noteSubmit").disabled = true;
    try {
        await addDoc(collection(db, "institutions", instId, "members", noteTarget.id, "notes"), {
            type: noteType, text, byUid: me.uid, byName: member.name, byRole: member.role, seen: false, createdAt: serverTimestamp()
        });
        closeSheet($("noteSheet"));
        toast(`${noteType === "praise" ? "Praise" : "Nudge"} sent to ${noteTarget.name}`, { type: "success" });
        if (noteType === "praise") { mascot?.celebrate(); confetti({ count: 80 }); }
    } catch (err) { console.error(err); toast("Couldn't send", { type: "error" }); }
    finally { $("noteSubmit").disabled = false; }
});

// ------------------------------------------------------------------
// Owner: manage
// ------------------------------------------------------------------
function memberRow(m, actions) {
    return `<div class="row member-row">
        ${avatarImg(m.photoURL, m.name, "avatar", 42)}
        <div class="row-main"><div class="row-title">${esc(m.name)}${m.status === "suspended" ? ` <span class="chip chip-danger">Suspended</span>` : ""}</div><div class="row-sub">${esc(m.email || "")}${m.subject ? ` · ${esc(m.subject)}` : ""}</div></div>
        <div class="row-actions">${actions}</div>
    </div>`;
}
function renderManage() {
    if (!isOwner()) return;
    const pending = members.filter((m) => m.status === "pending");
    $("pendingCount").textContent = pending.length;
    $("pendingList").innerHTML = pending.length ? pending.map((m) => memberRow(m, `
        <button class="btn btn-sm btn-danger-soft" data-remove="${esc(m.id)}" aria-label="Decline ${esc(m.name)}"><i class="fas fa-xmark"></i></button>
        <button class="btn btn-sm btn-primary" data-member-status="active" data-uid="${esc(m.id)}"><i class="fas fa-check"></i> Approve</button>`)).join("")
        : empty("fa-user-check", "No pending requests", "Teachers who use the teacher code show up here.");

    const teachers = members.filter((m) => m.role === ROLE.TEACHER && m.status !== "pending");
    $("teacherCount").textContent = teachers.length;
    $("teacherList").innerHTML = teachers.length ? teachers.map((m) => memberRow(m, `
        <button class="btn btn-sm btn-soft" data-member-status="${m.status === "suspended" ? "active" : "suspended"}" data-uid="${esc(m.id)}">${m.status === "suspended" ? "Restore" : "Suspend"}</button>
        <button class="btn btn-sm btn-danger-soft" data-remove="${esc(m.id)}" aria-label="Remove ${esc(m.name)}"><i class="fas fa-user-minus"></i></button>`)).join("")
        : empty("fa-chalkboard-user", "No teachers yet", "Share the teacher code privately.");
}

function renderManageCodes() {
    if (!isOwner()) return;
    const block = (role, c) => {
        const on = c && c.active !== false;
        return `
        <div class="cp-head"><span class="cp-ico"><i class="fas ${ROLE_ICON[role]}"></i></span><div><b>${ROLE_LABEL[role]} code</b><small>${role === ROLE.TEACHER ? "Give only to teachers. Owner approval needed." : "Share with students and parents."}</small></div>
            <span class="chip ${on ? "chip-success" : "chip-danger"}">${on ? "Active" : "Turned off"}</span></div>
        <div class="holo-ticket big ${on ? "" : "off"}"><b>${c ? formatCode(c.code) : "—"}</b><span class="holo-shine"></span></div>
        <div class="code-actions">
            <button class="btn btn-sm btn-soft" data-copy-code="${esc(c?.code || "")}" ${c ? "" : "disabled"}><i class="far fa-copy"></i> Copy</button>
            <button class="btn btn-sm btn-soft" data-rotate="${role}"><i class="fas fa-rotate"></i> New code</button>
            <button class="btn btn-sm ${on ? "btn-danger-soft" : "btn-success"}" data-toggle-code="${role}" ${c ? "" : "disabled"}><i class="fas ${on ? "fa-power-off" : "fa-bolt"}"></i> ${on ? "Turn off" : "Turn on"}</button>
        </div>`;
    };
    $("codeStudent").innerHTML = block(ROLE.STUDENT, codes.student);
    $("codeTeacher").innerHTML = block(ROLE.TEACHER, codes.teacher);
}

document.addEventListener("click", async (e) => {
    const rot = e.target.closest("[data-rotate]");
    const tog = e.target.closest("[data-toggle-code]");
    const st = e.target.closest("[data-member-status]");
    const rm = e.target.closest("[data-remove]");
    if (!isOwner() || !(rot || tog || st || rm)) return;

    try {
        if (rot) {
            const role = rot.dataset.rotate;
            if (!(await confirmDialog({ title: `Create a new ${role} code?`, message: "The current code stops working right away. Everyone who already joined keeps access.", confirmText: "Create new code" }))) return;
            const old = codes[role];
            const code = generateCode(role);
            const b = writeBatch(db);
            b.set(doc(db, "joinCodes", code), { institutionId: instId, institutionName: inst.name || "", role, active: true, createdAt: serverTimestamp() });
            if (old?.code) b.update(doc(db, "joinCodes", old.code), { active: false });
            b.set(doc(db, "institutions", instId, "private", `${role}Code`), { code, active: true, rotatedAt: serverTimestamp() });
            await b.commit();
            toast(`New ${role} code: ${formatCode(code)}`, { type: "success" });
        } else if (tog) {
            const role = tog.dataset.toggleCode;
            const c = codes[role];
            if (!c) return;
            const next = c.active === false;
            const b = writeBatch(db);
            b.update(doc(db, "joinCodes", c.code), { active: next });
            b.set(doc(db, "institutions", instId, "private", `${role}Code`), { active: next }, { merge: true });
            await b.commit();
            toast(next ? `${ROLE_LABEL[role]} code turned on` : `${ROLE_LABEL[role]} code turned off. Nobody can join with it`, { type: "success" });
        } else if (st) {
            const uid = st.dataset.uid, status = st.dataset.memberStatus;
            const m = members.find((x) => x.id === uid);
            if (!m || m.role === ROLE.OWNER) return;
            if (status === "suspended" && !(await confirmDialog({ title: `Suspend ${m.name}?`, message: "They lose access until you restore it.", confirmText: "Suspend", danger: true }))) return;
            const patch = { status };
            if (m.status === "pending" && status === "active") { patch.approvedAt = serverTimestamp(); patch.approvedBy = me.uid; }
            await updateDoc(doc(db, "institutions", instId, "members", uid), patch);
            // A suspended person disappears from the directory straight away
            if (status === "suspended") await dropCard(uid);
            closeSheet($("stuSheet"));
            toast(m.status === "pending" ? `${m.name} approved as teacher` : status === "active" ? "Access restored" : "Access suspended", { type: "success" });
            if (m.status === "pending") { confetti(); mascot?.celebrate(); mascot?.say(`Welcome aboard, ${m.name.split(" ")[0]}! 🎉`); }
        } else if (rm) {
            const uid = rm.dataset.remove;
            const m = members.find((x) => x.id === uid);
            if (!m || m.role === ROLE.OWNER) return;
            const declining = m.status === "pending";
            if (!(await confirmDialog({ title: declining ? `Decline ${m.name}?` : `Remove ${m.name}?`, message: declining ? "They won't get teacher access." : "They lose access now. If they still have the join code they could join again, so use Suspend to block someone, or change the code.", confirmText: declining ? "Decline" : "Remove", danger: true }))) return;
            const b = writeBatch(db);
            b.delete(doc(db, "institutions", instId, "members", uid));
            if (m.role === ROLE.STUDENT) b.delete(doc(db, "institutions", instId, "board", uid));
            await dropCard(uid);
            await b.commit();
            closeSheet($("stuSheet"));
            toast(declining ? "Request declined" : `${m.name} removed`, { type: "success" });
        }
    } catch (err) {
        console.error(err);
        toast(err?.code === "permission-denied" ? "Blocked by security rules" : "Something went wrong", { type: "error" });
    }
});

function fillSettings() {
    if (document.activeElement?.closest("#settingsForm")) return;
    $("setName").value = inst.name || "";
    $("setCity").value = inst.city || "";
    $("setCampus").value = inst.campus || "";
}
$("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("setName").value.trim();
    if (!name) return toast("Name can't be empty", { type: "error" });
    $("settingsSave").disabled = true;
    try {
        await updateDoc(doc(db, "institutions", instId), { name, city: $("setCity").value.trim(), campus: $("setCampus").value.trim(), updatedAt: serverTimestamp() });
        toast("Saved", { type: "success" });
    } catch (err) { console.error(err); toast("Couldn't save", { type: "error" }); }
    finally { $("settingsSave").disabled = false; }
});

// ------------------------------------------------------------------
// Menu: edit my details / leave
// ------------------------------------------------------------------
$("menuBtn").addEventListener("click", (e) => { e.stopPropagation(); $("menuPop").classList.toggle("hidden"); });
document.addEventListener("click", (e) => { if (!e.target.closest(".menu-wrap")) $("menuPop").classList.add("hidden"); });

$("editMeBtn").addEventListener("click", () => {
    $("menuPop").classList.add("hidden");
    $("meNameIn").value = member.name || "";
    $("meClassIn").value = member.classGrade || "";
    $("meSubjectIn").value = member.subject || "";
    openSheet($("meSheet"));
});
$("meForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("meNameIn").value.trim();
    if (name.length < 2) return toast("Enter your name", { type: "error" });
    try {
        const b = writeBatch(db);
        const patch = { name, updatedAt: serverTimestamp() };
        if (member.role === ROLE.STUDENT) patch.classGrade = $("meClassIn").value.trim();
        if (member.role === ROLE.TEACHER) patch.subject = $("meSubjectIn").value.trim();
        b.update(doc(db, "institutions", instId, "members", me.uid), patch);
        if (member.role === ROLE.STUDENT) b.set(doc(db, "institutions", instId, "board", me.uid), { name, classGrade: patch.classGrade, updatedAt: serverTimestamp() }, { merge: true });
        await b.commit();
        closeSheet($("meSheet"));
        toast("Saved", { type: "success" });
    } catch (err) { console.error(err); toast("Couldn't save", { type: "error" }); }
});

$("leaveBtn").addEventListener("click", async () => {
    $("menuPop").classList.add("hidden");
    if (!(await confirmDialog({ title: `Leave ${inst.name || "this institution"}?`, message: "You'll need a new join code to come back. Your individual UrjaRise is not affected.", confirmText: "Leave", danger: true }))) return;
    try {
        const b = writeBatch(db);
        await dropCard(me.uid);
        b.delete(doc(db, "institutions", instId, "members", me.uid));
        if (member.role === ROLE.STUDENT) b.delete(doc(db, "institutions", instId, "board", me.uid));
        b.delete(doc(db, "users", me.uid, "memberships", instId));
        await b.commit();
        location.replace("institution.html");
    } catch (err) { console.error(err); toast("Couldn't leave", { type: "error" }); }
});

// ------------------------------------------------------------------
// People directory: everyone sees everyone, only public details.
// Each person keeps their own public card in sync with their member
// record. Emails, roll numbers, join codes and status are never copied.
// ------------------------------------------------------------------
let syncingCard = false;
// Removing a directory card is best-effort: it never blocks removing / suspending / leaving
function dropCard(uid) {
    return deleteDoc(doc(db, "institutions", instId, "people", uid)).catch((e) => console.warn("people card not removed", e?.code || e));
}
function myCard() {
    const c = {
        uid: me.uid,
        name: String(member.name || me.displayName || "Member").slice(0, 60),
        photoURL: String(member.photoURL || me.photoURL || "").slice(0, 1000),
        role: member.role
    };
    if (member.role === ROLE.STUDENT) c.classGrade = String(member.classGrade || "").slice(0, 30);
    if (member.role === ROLE.TEACHER) c.subject = String(member.subject || "").slice(0, 60);
    return c;
}
async function syncMyCard() {
    if (!peopleLoaded || !member || syncingCard || member.status !== "active") return;
    const want = myCard();
    const have = people.find((p) => p.id === me.uid);
    const same = have
        && Object.keys(want).every((k) => (have[k] ?? "") === want[k])
        && ["classGrade", "subject"].every((k) => k in want || !(k in have));
    if (same) return;
    syncingCard = true;
    try {
        await setDoc(doc(db, "institutions", instId, "people", me.uid), {
            ...want, joinedAt: member.joinedAt || serverTimestamp(), updatedAt: serverTimestamp()
        });
    } catch (err) { console.error("people card", err); }
    finally { syncingCard = false; }
}

const ROLE_ORDER = { owner: 0, teacher: 1, student: 2 };
let ppFilter = "all";
const topBadge = (best) => { const m = [...MILESTONES].reverse().find((x) => best >= x); return m ? BADGE[m] : null; };
const joinedText = (t) => { const d = toDate(t); return d ? d.toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : ""; };

function directory() {
    // Staff can also hide anyone whose access was paused (they can read member records)
    const blocked = new Set(isStaff() ? members.filter((m) => m.status !== "active").map((m) => m.id) : []);
    return people.filter((p) => p.name && ROLE_ORDER[p.role] !== undefined && !blocked.has(p.id));
}

function renderPeople() {
    if (!member || !$("ppLead")) return;
    $("ppInst").textContent = inst.name || "your institution";
    const all = directory();
    const staff = all.filter((p) => p.role !== ROLE.STUDENT);
    const studs = all.filter((p) => p.role === ROLE.STUDENT);
    const nT = staff.filter((p) => p.role === ROLE.TEACHER).length;

    $("ppCounts").innerHTML = `
        <span class="pp-count c-all"><b>${all.length}</b> people</span>
        <span class="pp-count c-t"><i class="fas fa-chalkboard-user"></i> <b>${nT}</b> teacher${nT === 1 ? "" : "s"}</span>
        <span class="pp-count c-s"><i class="fas fa-user-graduate"></i> <b>${studs.length}</b> student${studs.length === 1 ? "" : "s"}</span>`;

    // Floating 3D orbit of faces
    const faces = [...staff, ...[...studs].sort(rankSort)].slice(0, 8);
    const sig = faces.map((f) => f.id + f.name + f.photoURL).join("|");
    if ($("ppOrbit").dataset.sig !== sig) {
        $("ppOrbit").dataset.sig = sig;
        $("ppOrbit").innerHTML = `
            <div class="pp-plane"><i class="pp-ring r1"></i><i class="pp-ring r2"></i>
                <div class="pp-spin">${faces.map((f, i) => `
                    <span class="pp-o" style="--a:${(360 / faces.length) * i}deg"><span class="pp-o-in"><span class="pp-o-face r-${esc(f.role)}">${avatarImg(f.photoURL, f.name, "avatar", 44)}</span></span></span>`).join("")}
                </div>
            </div>
            <div class="pp-core"><i class="fas fa-fire-flame-curved"></i></div>`;
    }

    // Class filter
    const sel = $("ppClass");
    const cur = sel.value;
    const classes = [...new Set(studs.map((s) => s.classGrade).filter(Boolean))].sort();
    sel.innerHTML = `<option value="">All classes</option>` + classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    sel.value = classes.includes(cur) ? cur : "";
    sel.hidden = ppFilter === "staff" || !classes.length;

    const q = $("ppSearch").value.trim().toLowerCase();
    const match = (p) => !q || `${p.name} ${p.classGrade || ""} ${p.subject || ""} ${ROLE_LABEL[p.role] || ""}`.toLowerCase().includes(q);

    const leads = staff.filter(match).sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || String(a.name).localeCompare(b.name));
    $("ppLeadBlock").hidden = ppFilter === "students" || (!leads.length && !!q);
    $("ppLead").innerHTML = leads.length ? leads.map((p) => {
        const owner = p.role === ROLE.OWNER;
        return `<button class="pp-lead-card r-${esc(p.role)}" data-person="${esc(p.id)}" data-tilt="soft">
            <span class="pp-lead-glow"></span>
            <span class="pp-role-tag"><i class="fas ${owner ? "fa-crown" : "fa-chalkboard-user"}"></i> ${owner ? "Owner" : "Teacher"}</span>
            <span class="pp-ava3d">${avatarImg(p.photoURL, p.name, "avatar", 64)}</span>
            <b>${esc(p.name)}${p.id === me.uid ? ` <span class="you-tag">You</span>` : ""}</b>
            <small>${owner ? "Runs the institution" : esc(p.subject || "Teacher")}</small>
        </button>`;
    }).join("") : empty("fa-chalkboard-user", "No teachers yet", "Teachers appear here once the owner approves them.");

    let list = studs.filter((p) => match(p) && (!sel.value || p.classGrade === sel.value));
    list.sort((a, b) => (a.id === me.uid ? -1 : b.id === me.uid ? 1 : 0) || rankSort({ ...boardOf(a.id), name: a.name }, { ...boardOf(b.id), name: b.name }));
    $("ppStuBlock").hidden = ppFilter === "staff";
    $("ppStuCount").textContent = list.length !== studs.length ? `· ${list.length} of ${studs.length}` : studs.length ? `· ${studs.length}` : "";
    $("ppStudents").innerHTML = list.length ? list.map((p, i) => {
        const b = boardOf(p.id);
        const st = liveStreak(b);
        const badge = topBadge(b.bestStreak || 0);
        return `<button class="pp-card ${p.id === me.uid ? "is-me" : ""}" data-person="${esc(p.id)}" data-tilt style="--d:${Math.min(i, 16) * 30}ms">
            <span class="pp-heat" data-heat="${st >= 14 ? 3 : st >= 7 ? 2 : st >= 1 ? 1 : 0}"></span>
            ${badge ? `<span class="pp-medal" title="${esc(badge[1])}">${badge[0]}</span>` : ""}
            <span class="pp-ava">${avatarImg(p.photoURL, p.name, "avatar", 56)}</span>
            <b>${esc(p.name)}</b>
            <small>${esc(p.classGrade || "Student")}${p.id === me.uid ? ` · <span class="t-brand">You</span>` : ""}</small>
            <span class="streak-pill ${st ? "" : "cold"}">🔥 ${st}</span>
        </button>`;
    }).join("") : `<div class="grid-empty">${empty("fa-user-graduate", studs.length ? "No matches" : "No students yet", studs.length ? "Try another name or class." : "")}</div>`;
}

$("ppSeg").addEventListener("click", (e) => {
    const b = e.target.closest(".seg-btn");
    if (!b) return;
    ppFilter = b.dataset.f;
    $$("#ppSeg .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderPeople();
});
$("ppSearch").addEventListener("input", renderPeople);
$("ppClass").addEventListener("change", renderPeople);

document.addEventListener("click", (e) => {
    const p = e.target.closest("[data-person]");
    if (p) return openPerson(p.dataset.person);
    const t = e.target.closest("[data-staff-view]");
    if (t) { closeSheet($("personSheet")); setTimeout(() => openStudent(t.dataset.staffView), 260); }
});

function openPerson(uid) {
    const p = directory().find((x) => x.id === uid);
    if (!p) return;
    const stu = p.role === ROLE.STUDENT;
    const owner = p.role === ROLE.OWNER;
    const b = boardOf(uid);
    const best = b.bestStreak || 0;
    const joined = joinedText(p.joinedAt);
    const theirPosts = stu ? posts.filter((x) => x.uid === uid).slice(0, 3) : [];
    const theirAnns = stu ? [] : announcements.filter((a) => a.byUid === uid).slice(0, 2);
    const canStaffView = isStaff() && stu && uid !== me.uid && students().some((s) => s.id === uid);
    $("personBody").innerHTML = `
        <div class="pp-prof r-${esc(p.role)}">
            <div class="pp-banner"><span class="pp-banner-glow"></span><span class="pp-banner-grid"></span>
                <button class="icon-btn pp-close" data-close-sheet aria-label="Close"><i class="fas fa-xmark"></i></button></div>
            <div class="pp-prof-ava">${avatarImg(p.photoURL, p.name, "avatar", 92)}${owner ? `<i class="fas fa-crown pp-crown"></i>` : ""}</div>
            <h3>${esc(p.name)}${uid === me.uid ? ` <span class="you-tag">You</span>` : ""}</h3>
            <div class="pp-chips">
                <span class="chip pp-rolechip"><i class="fas ${ROLE_ICON[p.role] || "fa-user"}"></i> ${esc(ROLE_LABEL[p.role] || "Member")}</span>
                ${stu && p.classGrade ? `<span class="chip"><i class="fas fa-layer-group"></i> ${esc(p.classGrade)}</span>` : ""}
                ${!stu && p.subject ? `<span class="chip"><i class="fas fa-book-open"></i> ${esc(p.subject)}</span>` : ""}
                ${joined ? `<span class="chip"><i class="fas fa-calendar"></i> Joined ${esc(joined)}</span>` : ""}
            </div>
            ${stu ? `
            <div class="pp-stats">
                <div class="pp-stat s-fire"><b>🔥 ${liveStreak(b)}</b><small>Streak</small></div>
                <div class="pp-stat"><b>${best}</b><small>Best</small></div>
                <div class="pp-stat"><b>${formatNumber(b.totalLogs || 0)}</b><small>Logs</small></div>
            </div>
            <h4 class="mini-title">Badges</h4>
            <div class="pp-badges">${MILESTONES.map((m) => `<span class="pp-coin ${best >= m ? "on" : ""}" title="${esc(BADGE[m][1])} · ${m} days"><i>${BADGE[m][0]}</i><small>${m}d</small></span>`).join("")}</div>
            ${theirPosts.length ? `<h4 class="mini-title">Recent progress</h4>${theirPosts.map((x) => `<div class="mini-post">${categoryTag(x.category)}<p>${esc(x.text)}</p><small>${timeAgo(x.createdAt)}</small></div>`).join("")}` : ""}` : `
            <p class="pp-about">${owner ? `Owner of <b>${esc(inst.name || "this institution")}</b>. Approves teachers and manages the join codes.` : `Teacher${p.subject ? ` for <b>${esc(p.subject)}</b>` : ""} at <b>${esc(inst.name || "this institution")}</b>.`}</p>
            ${theirAnns.length ? `<h4 class="mini-title">Latest announcements</h4>${theirAnns.map((a) => `<div class="mini-post"><p><b>${esc(a.title || "")}</b> ${esc(a.text || "")}</p><small>${timeAgo(a.createdAt)}</small></div>`).join("")}` : ""}`}
            ${canStaffView ? `<button class="btn btn-primary btn-block btn-lg" data-staff-view="${esc(uid)}"><i class="fas fa-chart-line"></i> Open teacher view</button>` : ""}
            <p class="pp-private"><i class="fas fa-lock"></i> Email, phone, roll number and join code are private and never shown here.</p>
        </div>`;
    openSheet($("personSheet"));
}
