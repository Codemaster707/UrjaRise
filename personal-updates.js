/**
 * UrjaRise — Personal Updates (private journal + Discipline Mode)
 * ---------------------------------------------------------------------------
 * Everything here is stored ONLY under the signed-in user's own account:
 *
 *   users/{uid}/private/vision       { dream, vision, ambitions[], goals[], updatedAt }
 *   users/{uid}/private/discipline   { status, startDate, targetDays, why, rules[], updatedAt }
 *   users/{uid}/journal/{entryId}    { dateKey, progress, wins, challenges, mood,
 *                                      consistency, hours, keptRules, createdAt, updatedAt }
 *
 * Paths are always built from auth.currentUser.uid — never from the URL — so
 * this page can only ever read or write the logged-in user's own data.
 * Server-side privacy is enforced by the Firestore Security Rules that ship
 * with this feature (see CHANGES.md): only request.auth.uid == uid may read
 * or write these paths.
 */
import {
    doc, collection, onSnapshot, setDoc, addDoc, updateDoc, deleteDoc,
    query, orderBy, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
    db, requireAuth, startPresence, escapeHTML, displayName, getProfile, greeting,
    todayKey, toDate, TZ, timeAgo, toast, confirmDialog, celebrate,
    openSheet, closeSheet, bindSheet
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const DAY = 86400000;
const MOODS = { 1: "😣", 2: "😕", 3: "😐", 4: "🙂", 5: "🤩" };
const CONSISTENCY_LABELS = { 0: "Tap to rate", 1: "Struggled", 2: "Some effort", 3: "Solid", 4: "Strong", 5: "Unstoppable 🔥" };

const state = {
    uid: null,
    vision: {},
    discipline: { status: "off", rules: [], targetDays: 30 },
    entries: [],
    editingId: null,
    mood: 0,
    consistency: 0,
    search: "",
    month: "all"
};

// Firestore references — always scoped to the signed-in user.
const refs = {
    vision: () => doc(db, "users", state.uid, "private", "vision"),
    discipline: () => doc(db, "users", state.uid, "private", "discipline"),
    journal: () => collection(db, "users", state.uid, "journal"),
    entry: (id) => doc(db, "users", state.uid, "journal", id)
};

/* ---------------- Date helpers (IST, "YYYY-MM-DD") ---------------- */
const keyToUTC = (k) => Date.parse(`${k}T00:00:00Z`);
const daysBetween = (a, b) => Math.round((keyToUTC(b) - keyToUTC(a)) / DAY); // b - a
const addDays = (k, n) => new Date(keyToUTC(k) + n * DAY).toISOString().slice(0, 10);
const prettyDate = (k, opts) => new Date(`${k}T12:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", ...opts });
const uid = () => Math.random().toString(36).slice(2, 10);

/* ---------------- Boot ---------------- */
window.addEventListener("scroll", () => $("topbar").classList.toggle("is-scrolled", scrollY > 4), { passive: true });
$("backBtn").addEventListener("click", () => (history.length > 1 ? history.back() : (location.href = "profile.html")));
$("todayLabel").textContent = new Date().toLocaleDateString("en-IN", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
bindSheet($("updateSheet"));

requireAuth(async (user) => {
    state.uid = user.uid;
    startPresence(user.uid);
    watchVision();
    watchDiscipline();
    watchJournal();
    const p = await getProfile(user.uid);
    const first = (displayName(p || { displayName: user.displayName }) || "").split(" ")[0];
    $("helloText").innerHTML = `${escapeHTML(greeting())}, <em>${escapeHTML(first)}</em>.<br>This is your private space to grow.`;
});

function onError(what) {
    return (err) => {
        console.error(`${what}:`, err);
        if (err?.code === "permission-denied") {
            toast("Access denied — check the Firestore rules for Personal Updates.", { type: "error", duration: 6000 });
        } else {
            toast(`Couldn't load ${what}. Check your connection.`, { type: "error" });
        }
    };
}

/* =====================================================================
   DREAM & VISION
   ===================================================================== */
function watchVision() {
    onSnapshot(refs.vision(), (snap) => {
        state.vision = snap.data() || {};
        if ($("visionForm").hidden) renderVision();
        else renderGoals();
    }, onError("your vision"));
}

function renderVision() {
    const v = state.vision;
    const dream = $("dreamText");
    dream.textContent = v.dream || "What is the dream you'd chase even if no one was watching?";
    dream.classList.toggle("placeholder", !v.dream);
    $("visionText").hidden = !v.vision;
    $("visionText").textContent = v.vision || "";
    const amb = Array.isArray(v.ambitions) ? v.ambitions : [];
    $("ambitionsBlock").hidden = !amb.length;
    $("ambitionsList").innerHTML = amb.map((a) => `<span class="ambition">${escapeHTML(a)}</span>`).join("");
    $("editVisionBtn").innerHTML = v.dream || v.vision ? `<i class="fas fa-pen"></i> Edit` : `<i class="fas fa-wand-magic-sparkles"></i> Write it`;
    const updated = toDate(v.updatedAt);
    $("visionUpdated").textContent = updated ? `Last updated ${timeAgo(updated)}` : "";
    renderGoals();
}

function renderGoals() {
    const goals = Array.isArray(state.vision.goals) ? state.vision.goals : [];
    const list = $("goalsList");
    if (!goals.length) {
        list.innerHTML = `<li class="goals-empty">No goals yet — add the milestones that lead to your dream.</li>`;
    } else {
        // Open goals first, then completed.
        const sorted = [...goals].sort((a, b) => Number(!!a.done) - Number(!!b.done));
        list.innerHTML = sorted.map((g) => `
            <li class="goal ${g.done ? "done" : ""}" data-id="${escapeHTML(g.id)}">
                <button class="goal-check" data-act="toggle" aria-label="${g.done ? "Mark as not done" : "Mark as done"}"><i class="fas fa-check"></i></button>
                <span class="goal-text">${escapeHTML(g.text)}</span>
                <button class="goal-del" data-act="delete" aria-label="Delete goal"><i class="fas fa-xmark"></i></button>
            </li>`).join("");
    }
    const done = goals.filter((g) => g.done).length;
    const pct = goals.length ? Math.round((done / goals.length) * 100) : 0;
    $("goalPct").textContent = `${pct}%`;
    $("goalRingFill").style.strokeDashoffset = String(100.5 * (1 - pct / 100));
}

async function saveGoals(goals, { quiet = true } = {}) {
    state.vision.goals = goals;
    renderGoals();
    try {
        await setDoc(refs.vision(), { goals, updatedAt: serverTimestamp() }, { merge: true });
        if (!quiet) toast("Goals saved", { type: "success" });
    } catch (err) {
        console.error(err);
        toast("Couldn't save your goals.", { type: "error" });
    }
}

$("goalAddForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("goalInput");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    const goals = [...(state.vision.goals || []), { id: uid(), text, done: false, createdAt: Date.now() }];
    saveGoals(goals);
});

$("goalsList").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const id = btn.closest(".goal").dataset.id;
    const goals = [...(state.vision.goals || [])];
    const i = goals.findIndex((g) => g.id === id);
    if (i < 0) return;
    if (btn.dataset.act === "toggle") {
        goals[i] = { ...goals[i], done: !goals[i].done, doneAt: !goals[i].done ? Date.now() : null };
        if (goals[i].done) {
            const left = goals.filter((g) => !g.done).length;
            celebrate({ emoji: left === 0 ? "🏆" : "✅", title: left === 0 ? "Every goal complete!" : "Goal achieved!", subtitle: left === 0 ? "Time to dream bigger." : `${left} to go — keep rising.` });
        }
        saveGoals(goals);
    } else {
        if (!(await confirmDialog({ title: "Delete this goal?", message: goals[i].text, confirmText: "Delete", danger: true }))) return;
        goals.splice(i, 1);
        saveGoals(goals);
    }
});

/* Edit dream / vision / ambitions */
let draftAmbitions = [];

function openVisionEditor() {
    const v = state.vision;
    $("dreamInput").value = v.dream || "";
    $("visionInput").value = v.vision || "";
    draftAmbitions = Array.isArray(v.ambitions) ? [...v.ambitions] : [];
    renderAmbitionChips();
    $("visionView").hidden = true;
    $("visionForm").hidden = false;
    $("editVisionBtn").hidden = true;
    setTimeout(() => $("dreamInput").focus(), 50);
}
function closeVisionEditor() {
    $("visionForm").hidden = true;
    $("visionView").hidden = false;
    $("editVisionBtn").hidden = false;
    renderVision();
}
function renderAmbitionChips() {
    const box = $("ambitionChips");
    box.querySelectorAll(".chip-x").forEach((c) => c.remove());
    const input = $("ambitionInput");
    draftAmbitions.forEach((a, i) => {
        const chip = document.createElement("span");
        chip.className = "chip-x";
        chip.innerHTML = `${escapeHTML(a)}<button type="button" data-i="${i}" aria-label="Remove ${escapeHTML(a)}"><i class="fas fa-xmark"></i></button>`;
        box.insertBefore(chip, input);
    });
}
$("ambitionChips").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-i]");
    if (b) { draftAmbitions.splice(Number(b.dataset.i), 1); renderAmbitionChips(); return; }
    $("ambitionInput").focus();
});
$("ambitionInput").addEventListener("keydown", (e) => {
    const input = e.currentTarget;
    if ((e.key === "Enter" || e.key === ",") && input.value.trim()) {
        e.preventDefault();
        if (draftAmbitions.length >= 12) { toast("That's plenty of ambitions — focus wins! (max 12)"); return; }
        draftAmbitions.push(input.value.trim().replace(/,$/, ""));
        input.value = "";
        renderAmbitionChips();
    } else if (e.key === "Backspace" && !input.value && draftAmbitions.length) {
        draftAmbitions.pop();
        renderAmbitionChips();
    }
});

$("editVisionBtn").addEventListener("click", openVisionEditor);
$("cancelVisionBtn").addEventListener("click", closeVisionEditor);
$("visionForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pending = $("ambitionInput").value.trim();
    if (pending) { draftAmbitions.push(pending); $("ambitionInput").value = ""; }
    const btn = $("saveVisionBtn");
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> Saving…`;
    const data = {
        dream: $("dreamInput").value.trim(),
        vision: $("visionInput").value.trim(),
        ambitions: draftAmbitions.slice(0, 12),
        updatedAt: serverTimestamp()
    };
    try {
        await setDoc(refs.vision(), data, { merge: true });
        Object.assign(state.vision, data, { updatedAt: new Date() });
        closeVisionEditor();
        toast("Your vision is saved ✨", { type: "success" });
    } catch (err) {
        console.error(err);
        toast("Couldn't save your vision. Please try again.", { type: "error" });
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="fas fa-check"></i> Save vision`;
    }
});

/* =====================================================================
   DISCIPLINE MODE
   ===================================================================== */
let disciplineDirty = false;

function watchDiscipline() {
    onSnapshot(refs.discipline(), (snap) => {
        const d = snap.data() || {};
        state.discipline = {
            status: ["active", "planning", "off"].includes(d.status) ? d.status : "off",
            startDate: d.startDate || "",
            targetDays: d.targetDays || 30,
            why: d.why || "",
            rules: Array.isArray(d.rules) ? d.rules : []
        };
        if (!disciplineDirty) fillDisciplineForm();
        renderDiscipline();
        renderTodayPrompt();
    }, onError("Discipline Mode"));
}

function fillDisciplineForm() {
    const d = state.discipline;
    $("dmDate").value = d.startDate || (d.status === "planning" ? addDays(todayKey(), 1) : todayKey());
    $("dmTarget").value = d.targetDays || 30;
    $("dmWhy").value = d.why || "";
}

function renderDiscipline() {
    const d = state.discipline;
    const card = $("disciplineCard");
    card.dataset.status = d.status;
    document.querySelectorAll(".dm-switch button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.status === d.status)));

    const today = todayKey();
    const start = d.startDate || today;
    const target = Math.max(1, Number(d.targetDays) || 30);
    const progress = $("dmProgress");
    $("dmDateLabel").textContent = d.status === "planning" ? "Planned start" : "Started on";
    $("dmDate").max = d.status === "active" ? today : "";
    $("dmDate").min = d.status === "planning" ? today : "";

    if (d.status === "active") {
        const day = Math.max(1, daysBetween(start, today) + 1);
        $("dmTitle").textContent = `Day ${day} of Discipline`;
        $("dmSub").textContent = day >= target ? `Target of ${target} days reached — legendary. 🏆` : `${target - day} day${target - day === 1 ? "" : "s"} to your ${target}-day target. Stay locked in.`;
        progress.hidden = false;
        $("dmProgressLabel").textContent = `Day ${day}`;
        $("dmProgressGoal").textContent = `Target ${target} days`;
        $("dmBarFill").style.width = `${Math.min(100, (day / target) * 100)}%`;
    } else if (d.status === "planning") {
        const until = daysBetween(today, start);
        $("dmTitle").textContent = until > 0 ? `Starting in ${until} day${until === 1 ? "" : "s"}` : until === 0 ? "Starting today" : "Ready when you are";
        $("dmSub").textContent = until > 0
            ? `Planned start: ${prettyDate(start, { weekday: "short", day: "numeric", month: "short" })}. Prepare your rules.`
            : until === 0 ? "Today's the day — switch to “In it now” when you begin." : `Your planned start was ${prettyDate(start, { day: "numeric", month: "short" })}. Pick a new date or begin now.`;
        progress.hidden = true;
    } else {
        $("dmTitle").textContent = "Not active";
        $("dmSub").textContent = "Decide when you'll go all-in.";
        progress.hidden = true;
    }
    renderRules();
}

function renderRules() {
    const rules = state.discipline.rules;
    $("dmRules").innerHTML = rules.length
        ? rules.map((r) => `<li class="dm-rule" data-id="${escapeHTML(r.id)}"><i class="fas fa-check"></i><span>${escapeHTML(r.text)}</span><button type="button" aria-label="Remove rule"><i class="fas fa-xmark"></i></button></li>`).join("")
        : `<li class="dm-rules-empty">Add the rules you won't break — no phone before 9 AM, gym daily, 2 hours of deep work…</li>`;
}

async function saveDiscipline(patch, message) {
    Object.assign(state.discipline, patch);
    renderDiscipline();
    renderTodayPrompt();
    try {
        await setDoc(refs.discipline(), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
        if (message) toast(message, { type: "success" });
    } catch (err) {
        console.error(err);
        toast("Couldn't save Discipline Mode.", { type: "error" });
    }
}

document.querySelector(".dm-switch").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-status]");
    if (!b || b.dataset.status === state.discipline.status) return;
    const status = b.dataset.status;
    const today = todayKey();
    let startDate = state.discipline.startDate;
    if (status === "active") startDate = today;                                   // starting now
    if (status === "planning" && (!startDate || startDate <= today)) startDate = addDays(today, 1);
    $("dmDate").value = startDate || today;
    disciplineDirty = false;
    saveDiscipline({ status, startDate: status === "off" ? state.discipline.startDate || "" : startDate },
        status === "active" ? "Discipline Mode activated. Day 1 starts now 🛡️" : status === "planning" ? "Discipline Mode planned 📅" : "Discipline Mode paused");
    if (status === "active") celebrate({ emoji: "🛡️", title: "Discipline Mode: ON", subtitle: "Day 1 starts now." });
});

["dmDate", "dmTarget", "dmWhy"].forEach((id) => $(id).addEventListener("input", () => { disciplineDirty = true; }));

$("saveDisciplineBtn").addEventListener("click", () => {
    const status = state.discipline.status;
    const today = todayKey();
    let startDate = $("dmDate").value || today;
    if (status === "active" && startDate > today) { toast("An active start date can't be in the future.", { type: "error" }); return; }
    const targetDays = Math.min(365, Math.max(1, parseInt($("dmTarget").value, 10) || 30));
    disciplineDirty = false;
    saveDiscipline({ startDate, targetDays, why: $("dmWhy").value.trim() }, "Discipline details saved");
});

$("ruleAddForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("ruleInput");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    saveDiscipline({ rules: [...state.discipline.rules, { id: uid(), text }] });
});
$("dmRules").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const id = b.closest(".dm-rule").dataset.id;
    saveDiscipline({ rules: state.discipline.rules.filter((r) => r.id !== id) });
});

/* =====================================================================
   JOURNAL (daily updates + date-wise timeline)
   ===================================================================== */
let firstJournalLoad = true;

function watchJournal() {
    onSnapshot(query(refs.journal(), orderBy("dateKey", "desc")), (snap) => {
        state.entries = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
            .sort((a, b) => (b.dateKey || "").localeCompare(a.dateKey || "") || (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));
        renderMonthFilter();
        renderTimeline();
        renderStats();
        renderHeat();
        renderTodayPrompt();
        firstJournalLoad = false;
    }, (err) => {
        onError("your journal")(err);
        $("timeline").innerHTML = `<div class="tl-noresults">Couldn't load your updates.</div>`;
    });
}

function renderStats() {
    const e = state.entries;
    $("statEntries").textContent = e.length;
    const rated = e.filter((x) => x.consistency > 0);
    $("statConsistency").textContent = rated.length ? `${(rated.reduce((s, x) => s + x.consistency, 0) / rated.length).toFixed(1)}/5` : "—";
    const hours = e.reduce((s, x) => s + (Number(x.hours) || 0), 0);
    $("statHours").textContent = Number.isInteger(hours) ? hours : hours.toFixed(1);

    // Journal streak: consecutive days with an entry, ending today (or yesterday).
    const days = new Set(e.map((x) => x.dateKey));
    let cursor = days.has(todayKey()) ? todayKey() : addDays(todayKey(), -1);
    let streak = 0;
    while (days.has(cursor)) { streak++; cursor = addDays(cursor, -1); }
    $("statStreak").textContent = streak;
}

function renderTodayPrompt() {
    const btn = $("todayPrompt");
    const today = state.entries.find((x) => x.dateKey === todayKey());
    btn.classList.toggle("done", !!today);
    btn.querySelector(".tp-icon").textContent = today ? "✅" : "✍️";
    $("tpTitle").textContent = today ? "Today's update is saved" : "How did today go?";
    $("tpSub").textContent = today
        ? "Tap to add more or edit it."
        : state.discipline.status === "active" ? "Discipline Mode is on — log how you held the line today." : "Write today's update — it takes 2 minutes.";
}

function renderMonthFilter() {
    const sel = $("monthFilter");
    const months = [...new Set(state.entries.map((x) => (x.dateKey || "").slice(0, 7)).filter(Boolean))];
    const current = state.month;
    sel.innerHTML = `<option value="all">All months</option>` + months.map((m) =>
        `<option value="${m}">${prettyDate(`${m}-01`, { month: "short", year: "numeric" })}</option>`).join("");
    sel.value = months.includes(current) ? current : "all";
    state.month = sel.value;
}

function filteredEntries() {
    const q = state.search.toLowerCase();
    return state.entries.filter((x) =>
        (state.month === "all" || (x.dateKey || "").startsWith(state.month)) &&
        (!q || [x.progress, x.wins, x.challenges].some((t) => (t || "").toLowerCase().includes(q))));
}

function renderTimeline() {
    const box = $("timeline");
    const empty = $("timelineEmpty");
    if (!state.entries.length) {
        box.replaceChildren();
        empty.hidden = false;
        return;
    }
    empty.hidden = true;
    const list = filteredEntries();
    if (!list.length) {
        box.innerHTML = `<div class="tl-noresults">No updates match your search.</div>`;
        return;
    }
    const today = todayKey();
    let lastMonth = "";
    let html = "";
    list.forEach((x, i) => {
        const k = x.dateKey || today;
        const month = k.slice(0, 7);
        if (month !== lastMonth) {
            lastMonth = month;
            const count = list.filter((y) => (y.dateKey || "").startsWith(month)).length;
            html += `<div class="tl-month"><b>${prettyDate(`${month}-01`, { month: "long", year: "numeric" })}</b> · ${count} update${count === 1 ? "" : "s"}</div>`;
        }
        const ago = daysBetween(k, today);
        const when = ago === 0 ? "Today" : ago === 1 ? "Yesterday" : prettyDate(k, { weekday: "long" });
        const long = (x.progress || "").length > 320;
        const flames = x.consistency > 0 ? `<span class="tl-flames" title="Consistency ${x.consistency}/5">${[1, 2, 3, 4, 5].map((n) => `<i class="fas fa-fire ${n <= x.consistency ? "on" : ""}"></i>`).join("")}</span>` : "";
        html += `
            <article class="tl-item ${k === today ? "is-today" : ""}" data-id="${escapeHTML(x.id)}" data-date="${k}" style="animation-delay:${firstJournalLoad ? Math.min(i, 8) * 50 : 0}ms">
                <div class="tl-date"><b>${Number(k.slice(8))}</b><small>${prettyDate(k, { month: "short" })}</small></div>
                <div class="tl-entry">
                    <div class="tl-entry-top">
                        ${x.mood ? `<span class="tl-mood" title="Mood">${MOODS[x.mood] || ""}</span>` : ""}
                        <span class="tl-when">${when}</span>
                        ${flames}
                        ${x.hours ? `<span class="tl-chip">⏱️ ${escapeHTML(String(x.hours))}h</span>` : ""}
                        ${x.keptRules ? `<span class="tl-chip dm"><i class="fas fa-shield-halved"></i> Rules kept</span>` : ""}
                        <div class="tl-menu">
                            <button data-act="edit" aria-label="Edit update"><i class="fas fa-pen"></i></button>
                            <button data-act="delete" class="del" aria-label="Delete update"><i class="fas fa-trash-can"></i></button>
                        </div>
                    </div>
                    <p class="tl-text ${long ? "clamp" : ""}">${escapeHTML(x.progress || "")}</p>
                    ${long ? `<button class="tl-more" data-act="more">Read more</button>` : ""}
                    ${x.wins || x.challenges ? `<div class="tl-notes">
                        ${x.wins ? `<div class="tl-note win"><b>🏆 Wins</b>${escapeHTML(x.wins)}</div>` : ""}
                        ${x.challenges ? `<div class="tl-note challenge"><b>🧗 Challenges</b>${escapeHTML(x.challenges)}</div>` : ""}
                    </div>` : ""}
                </div>
            </article>`;
    });
    box.innerHTML = html;
}

$("timeline").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const item = b.closest(".tl-item");
    const entry = state.entries.find((x) => x.id === item.dataset.id);
    if (!entry) return;
    if (b.dataset.act === "more") {
        item.querySelector(".tl-text").classList.remove("clamp");
        b.remove();
    } else if (b.dataset.act === "edit") {
        openComposer(entry);
    } else if (b.dataset.act === "delete") {
        const ok = await confirmDialog({
            title: "Delete this update?",
            message: `Your entry from ${prettyDate(entry.dateKey, { day: "numeric", month: "long" })} will be permanently removed.`,
            confirmText: "Delete", danger: true
        });
        if (!ok) return;
        try { await deleteDoc(refs.entry(entry.id)); toast("Update deleted"); }
        catch (err) { console.error(err); toast("Couldn't delete the update.", { type: "error" }); }
    }
});

$("searchInput").addEventListener("input", (e) => { state.search = e.target.value.trim(); renderTimeline(); });
$("monthFilter").addEventListener("change", (e) => { state.month = e.target.value; renderTimeline(); });

/* 5-week consistency map (Monday-aligned) */
function renderHeat() {
    const byDay = new Map();
    for (const x of state.entries) {
        const lvl = x.consistency >= 5 ? 3 : x.consistency >= 3 ? 2 : x.consistency >= 1 ? 1 : 2;
        byDay.set(x.dateKey, Math.max(byDay.get(x.dateKey) || 0, lvl));
    }
    const today = todayKey();
    const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date()));
    const start = addDays(today, -(wd + 28));
    let cells = "";
    for (let i = 0; i < 35; i++) {
        const k = addDays(start, i);
        if (k > today) { cells += `<span class="hc future"></span>`; continue; }
        const lvl = byDay.get(k) || 0;
        const label = `${prettyDate(k, { weekday: "short", day: "numeric", month: "short" })}${lvl ? "" : " · no update"}`;
        cells += `<span class="hc l${lvl} ${k === today ? "today" : ""}" data-date="${k}" title="${label}" role="button" tabindex="0" aria-label="${label}"></span>`;
    }
    $("heatGrid").innerHTML = cells;
}
$("heatGrid").addEventListener("click", (e) => {
    const c = e.target.closest(".hc[data-date]");
    if (!c) return;
    const k = c.dataset.date;
    const item = document.querySelector(`.tl-item[data-date="${k}"]`);
    if (item) {
        if (state.month !== "all" || state.search) { /* make sure it's visible */ }
        item.scrollIntoView({ behavior: "smooth", block: "center" });
        item.classList.remove("flash"); void item.offsetWidth; item.classList.add("flash");
    } else {
        openComposer(null, k);
    }
});
$("heatGrid").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.click(); });

/* =====================================================================
   COMPOSER
   ===================================================================== */
const sheet = $("updateSheet");

function setMood(v) {
    state.mood = v;
    document.querySelectorAll("#moodPick button").forEach((b) => b.classList.toggle("on", Number(b.dataset.mood) === v));
}
function setConsistency(v) {
    state.consistency = v;
    document.querySelectorAll("#consistencyPick button").forEach((b) => b.classList.toggle("on", Number(b.dataset.val) <= v));
    $("consistencyLabel").textContent = CONSISTENCY_LABELS[v];
}
$("moodPick").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setMood(state.mood === Number(b.dataset.mood) ? 0 : Number(b.dataset.mood)); });
$("consistencyPick").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setConsistency(state.consistency === Number(b.dataset.val) ? 0 : Number(b.dataset.val)); });

function openComposer(entry = null, forDate = null) {
    state.editingId = entry?.id || null;
    const k = entry?.dateKey || forDate || todayKey();
    $("updateSheetTitle").textContent = entry ? "Edit update" : k === todayKey() ? "Today's update" : `Update for ${prettyDate(k, { day: "numeric", month: "short" })}`;
    $("uDate").value = k;
    $("uDate").max = todayKey();
    $("uProgress").value = entry?.progress || "";
    $("uWins").value = entry?.wins || "";
    $("uChallenges").value = entry?.challenges || "";
    $("uHours").value = entry?.hours ?? "";
    setMood(entry?.mood || 0);
    setConsistency(entry?.consistency || 0);
    const showRules = state.discipline.status === "active" || entry?.keptRules != null;
    $("uDisciplineRow").hidden = !showRules;
    $("uKeptRules").checked = !!entry?.keptRules;
    $("saveUpdateBtn").innerHTML = entry ? `<i class="fas fa-check"></i> Save changes` : `<i class="fas fa-check"></i> Save update`;
    openSheet(sheet);
    setTimeout(() => $("uProgress").focus(), 320);
}

$("todayPrompt").addEventListener("click", () => {
    const today = state.entries.find((x) => x.dateKey === todayKey());
    openComposer(today || null);
});
[$("newUpdateBtn"), $("newUpdateTopBtn")].forEach((b) => b.addEventListener("click", () => openComposer()));
document.querySelectorAll("[data-new-update]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); openComposer(); }));

$("updateForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const progress = $("uProgress").value.trim();
    const k = $("uDate").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) { toast("Please pick a valid date.", { type: "error" }); return; }
    if (k > todayKey()) { toast("You can't write an update for a future date.", { type: "error" }); return; }
    if (progress.length < 3) { toast("Write a little about what you did.", { type: "error" }); $("uProgress").focus(); return; }
    const hoursRaw = $("uHours").value;
    const hours = hoursRaw === "" ? null : Math.min(24, Math.max(0, Math.round(parseFloat(hoursRaw) * 2) / 2));

    const data = {
        dateKey: k,
        progress,
        wins: $("uWins").value.trim(),
        challenges: $("uChallenges").value.trim(),
        mood: state.mood || 0,
        consistency: state.consistency || 0,
        hours: Number.isFinite(hours) ? hours : null,
        keptRules: $("uDisciplineRow").hidden ? null : $("uKeptRules").checked,
        updatedAt: serverTimestamp()
    };

    const btn = $("saveUpdateBtn");
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> Saving…`;
    const wasFirstToday = !state.editingId && k === todayKey() && !state.entries.some((x) => x.dateKey === k);
    try {
        if (state.editingId) {
            await updateDoc(refs.entry(state.editingId), data);
            toast("Update saved", { type: "success" });
        } else {
            await addDoc(refs.journal(), { ...data, createdAt: serverTimestamp() });
            if (wasFirstToday) {
                const streak = Number($("statStreak").textContent) || 1;
                celebrate({ emoji: "📓", title: "Today is written.", subtitle: streak > 1 ? `${streak}-day journal streak` : "Future you will thank you." });
            } else {
                toast(`Update saved for ${prettyDate(k, { day: "numeric", month: "short" })}`, { type: "success" });
            }
        }
        closeSheet(sheet);
        state.editingId = null;
    } catch (err) {
        console.error(err);
        toast(err?.code === "permission-denied" ? "Access denied — check the Firestore rules for Personal Updates." : "Couldn't save your update. Please try again.", { type: "error" });
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="fas fa-check"></i> Save update`;
    }
});
