// UrjaRise Institution hub: sign in, see my institutions, join as student /
// teacher with the matching code, or create an institution as owner.
import {
    GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword, createUserWithEmailAndPassword,
    sendPasswordResetEmail, sendEmailVerification, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    doc, getDoc, collection, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
    auth, db, ROLE, ROLE_LABEL, ROLE_ICON, CODE_LENGTH, generateCode, normalizeCode, formatCode,
    onUser, isVerified, getMembership, listMyInstitutions, rememberInstitution
} from "./institution-core.js";
import { escapeHTML, toast, openSheet, closeSheet, bindSheet } from "./urja-core.js";
import { createMascot } from "./institution-mascot.js";
import { confetti, enableTilt, spawnEmbers, followSpot } from "./institution-fx.js";

const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };

let user = null;
let signUpMode = false;
let joinRole = ROLE.STUDENT;
let found = null; // { code, instId, name }

["joinSheet", "ownerSheet", "doneSheet"].forEach((id) => bindSheet($(id)));

// ------------------------------------------------------------------
// Atmosphere: embers, pointer spotlight, 3D tilt, Urja
// ------------------------------------------------------------------
spawnEmbers($("embers"));
followSpot($("spot"));
enableTilt();

const LINES_OUT = [
    "Hi! I'm Urja 🔥 Sign in and I'll walk you to the right door.",
    "Already use UrjaRise? Same login works here.",
    "Owners create, teachers guide, students rise. Everyone has their own door!"
];
const LINES_IN = [
    "Which door is yours? Tap a card below 👇",
    "Students get in instantly with the student code.",
    "Teachers use the longer teacher code, and the owner approves them.",
    "Owners create the institution and get two secret codes. 👑",
    "Your individual UrjaRise stays separate and safe."
];
let lines = LINES_OUT, lineIdx = 0;
let urja = null;
function say(text) { urja?.say(text, { hold: 0 }); }
function nextLine() { if (urja) say(lines[lineIdx++ % lines.length]); }
function mountUrja(host) {
    if (!host || host.dataset.mounted) return;
    host.dataset.mounted = "1";
    urja = createMascot(host, { onTap: nextLine });
    urja.setMood("happy");
}

// Hovering a door makes Urja describe it
const DOOR_LINES = {
    student: "Students log daily progress, build streaks and climb the class leaderboard 🔥",
    teacher: "Teachers see every student's momentum and can nudge or praise in one tap 🎓",
    owner: "Owners create the institution, approve teachers and control both codes 👑"
};
document.querySelectorAll(".hb-door").forEach((d) => d.addEventListener("pointerenter", () => {
    if (urja && matchMedia("(hover: hover)").matches) { urja.setMood(d.dataset.role === "owner" ? "proud" : "excited"); say(DOOR_LINES[d.dataset.role]); }
}));

// ------------------------------------------------------------------
// Auth state
// ------------------------------------------------------------------
onUser(async (u) => {
    user = u;
    show("bootView", false);
    show("signInView", !u);
    show("hubView", !!u);
    show("signOutBtn", !!u);
    show("individualLink", !!u);
    if (!u) {
        lines = LINES_OUT; lineIdx = 0;
        mountUrja($("heroMascot"));
        setTimeout(nextLine, 900);
        return;
    }
    urja = null;
    lines = LINES_IN; lineIdx = 0;
    mountUrja($("hubMascot"));
    setTimeout(nextLine, 700);

    const first = (u.displayName || u.email || "there").split(/[ @]/)[0];
    $("helloText").textContent = `Hi ${first} 👋`;
    renderVerify();
    await renderMine();

    // Sent back from the workspace?
    const why = new URLSearchParams(location.search).get("msg");
    const WHY = {
        removed: "You no longer have access to that institution.",
        suspended: "Your access to that institution is suspended. Contact the owner.",
        pending: "Your teacher request is still waiting for the owner's approval.",
        denied: "You don't have access to that institution."
    };
    if (WHY[why]) toast(WHY[why], { type: why === "pending" ? "info" : "error", duration: 5200 });

    // institution.html?role=student opens that path directly
    const want = new URLSearchParams(location.search).get("role");
    if (want && Object.values(ROLE).includes(want)) startRole(want);
});

function renderVerify() {
    const need = !isVerified(user);
    show("verifyBox", need);
    if (need) $("verifyEmail").textContent = user.email || "your email";
}

$("verifiedBtn").addEventListener("click", async () => {
    await user.reload();
    user = auth.currentUser;
    await user.getIdToken(true); // refresh so security rules see email_verified
    renderVerify();
    toast(isVerified(user) ? "Email verified ✓" : "Not verified yet. Open the link in your inbox first.", { type: isVerified(user) ? "success" : "info" });
});
$("resendBtn").addEventListener("click", async () => {
    try { await sendEmailVerification(user); toast("Verification link sent", { type: "success" }); }
    catch (e) { toast(friendly(e), { type: "error" }); }
});

$("signOutBtn").addEventListener("click", async () => {
    await signOut(auth);
    location.reload();
});

// ------------------------------------------------------------------
// Sign in / create account (same account as the Individual app)
// ------------------------------------------------------------------
function friendly(e) {
    const m = {
        "auth/invalid-credential": "Email or password is incorrect.",
        "auth/wrong-password": "Email or password is incorrect.",
        "auth/user-not-found": "No account with this email. Choose “Create account”.",
        "auth/email-already-in-use": "This email already has an UrjaRise account. Choose “Sign in”.",
        "auth/weak-password": "Use at least 8 characters.",
        "auth/invalid-email": "That email address doesn't look right.",
        "auth/popup-closed-by-user": "Google sign-in was closed.",
        "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
        "permission-denied": "Access denied by security rules."
    };
    return m[e?.code] || e?.message || "Something went wrong.";
}
function msg(id, text, type = "error") {
    const el = $(id);
    el.textContent = text || "";
    el.className = `form-msg ${text ? type : ""}`;
}

function setMode(up) {
    signUpMode = up;
    $("modeSignIn").classList.toggle("active", !up);
    $("modeSignUp").classList.toggle("active", up);
    $("emailSubmit").innerHTML = `<span>${up ? "Create account" : "Sign in"}</span>`;
    document.querySelector(".hb-seg")?.classList.toggle("up", up);
    $("authPassword").autocomplete = up ? "new-password" : "current-password";
    msg("authMsg", "");
}
$("eyeBtn").addEventListener("click", () => {
    const pw = $("authPassword");
    const show = pw.type === "password";
    pw.type = show ? "text" : "password";
    $("eyeBtn").innerHTML = `<i class="fas ${show ? "fa-eye-slash" : "fa-eye"}"></i>`;
});
$("modeSignIn").addEventListener("click", () => setMode(false));
$("modeSignUp").addEventListener("click", () => setMode(true));

$("googleBtn").addEventListener("click", async () => {
    try {
        const p = new GoogleAuthProvider();
        p.setCustomParameters({ prompt: "select_account" });
        await signInWithPopup(auth, p);
    } catch (e) { msg("authMsg", friendly(e)); }
});

$("emailForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("authEmail").value.trim();
    const pass = $("authPassword").value;
    if (!email || !pass) return msg("authMsg", "Enter your email and password.");
    if (signUpMode && pass.length < 8) return msg("authMsg", "Use at least 8 characters for your password.");
    $("emailSubmit").disabled = true;
    try {
        if (signUpMode) {
            const cred = await createUserWithEmailAndPassword(auth, email, pass);
            await sendEmailVerification(cred.user).catch(() => {});
        } else {
            await signInWithEmailAndPassword(auth, email, pass);
        }
    } catch (err) {
        msg("authMsg", friendly(err));
    } finally {
        $("emailSubmit").disabled = false;
    }
});

$("forgotBtn").addEventListener("click", async () => {
    const email = $("authEmail").value.trim();
    if (!email) return msg("authMsg", "Type your email above first.");
    try { await sendPasswordResetEmail(auth, email); msg("authMsg", `Reset link sent to ${email}.`, "success"); }
    catch (err) { msg("authMsg", friendly(err)); }
});

// ------------------------------------------------------------------
// My institutions
// ------------------------------------------------------------------
let mine = [];
async function renderMine() {
    try { mine = await listMyInstitutions(user.uid); } catch (e) { console.error(e); mine = []; }
    show("mineSection", mine.length > 0);
    $("mineList").innerHTML = mine.map((m) => {
        const status = m.status === "active" ? "" :
            m.status === "pending" ? `<span class="chip chip-warn"><i class="fas fa-hourglass-half"></i> Awaiting approval</span>` :
            m.status === "suspended" ? `<span class="chip chip-danger">Suspended</span>` :
            `<span class="chip chip-danger">Access removed</span>`;
        const open = m.status === "active";
        const tag = open ? "a" : "div";
        return `
        <${tag} class="hb-inst r-${escapeHTML(m.role)} ${open ? "" : "locked"}" ${open ? `href="institution-app.html?i=${encodeURIComponent(m.instId)}" data-open="${escapeHTML(m.instId)}"` : ""}>
            <span class="inst-avatar role-${escapeHTML(m.role)}"><i class="fas ${ROLE_ICON[m.role] || "fa-building"}"></i></span>
            <div class="hb-inst-main"><b>${escapeHTML(m.name)}</b><small>${escapeHTML(ROLE_LABEL[m.role] || "Member")}</small></div>
            ${status || `<span class="hb-inst-go"><i class="fas fa-arrow-right"></i></span>`}
        </${tag}>`;
    }).join("");
}
$("mineList").addEventListener("click", (e) => {
    const a = e.target.closest("[data-open]");
    if (a) rememberInstitution(a.dataset.open);
});

// ------------------------------------------------------------------
// Role picker
// ------------------------------------------------------------------
document.querySelectorAll(".role-card").forEach((c) => c.addEventListener("click", () => startRole(c.dataset.role)));

function needsVerification(role) {
    if (role === ROLE.STUDENT || isVerified(user)) return false;
    $("verifyBox").scrollIntoView({ behavior: "smooth", block: "center" });
    $("verifyBox").classList.remove("shake"); void $("verifyBox").offsetWidth; $("verifyBox").classList.add("shake");
    toast(`Verify your email before joining as ${role === ROLE.OWNER ? "an owner" : "a teacher"}.`, { type: "error" });
    return true;
}

function startRole(role) {
    if (needsVerification(role)) return;
    if (role === ROLE.OWNER) {
        $("ownerName").value = $("ownerName").value || user.displayName || "";
        msg("ownerMsg", "");
        updatePreview();
        openSheet($("ownerSheet"));
        setTimeout(() => $("instName").focus(), 300);
        return;
    }
    joinRole = role;
    found = null;
    const teacher = role === ROLE.TEACHER;
    $("joinTitle").textContent = teacher ? "Join as teacher" : "Join as student";
    $("joinSubtitle").textContent = teacher ? "Use the teacher code from your institution's owner" : "Use the student code from your teacher or institution";
    $("codeLabel").textContent = teacher ? "Teacher join code" : "Student join code";
    $("codeInput").value = "";
    $("codeInput").maxLength = CODE_LENGTH[role] + 4;
    $("joinIco").className = `hb-sheet-ico ${teacher ? "indigo" : ""}`;
    $("joinIco").innerHTML = `<i class="fas ${teacher ? "fa-chalkboard-user" : "fa-user-graduate"}"></i>`;
    $("codeSubmit").innerHTML = `<span><i class="fas fa-key"></i> Check code</span>`;
    renderOtp();
    msg("codeMsg", "");
    show("codeForm", true);
    show("detailsForm", false);
    document.querySelectorAll("#detailsForm [data-for]").forEach((f) => { f.hidden = f.dataset.for !== role; });
    openSheet($("joinSheet"));
    setTimeout(() => $("codeInput").focus(), 300);
}

// One glowing box per character (the real input sits invisibly on top)
function renderOtp(state = "") {
    const n = CODE_LENGTH[joinRole];
    const val = normalizeCode($("codeInput").value).slice(0, n);
    const otp = $("otp");
    otp.classList.toggle("teacher", joinRole === ROLE.TEACHER);
    otp.classList.remove("bad", "good");
    if (state) { void otp.offsetWidth; otp.classList.add(state); }
    const half = Math.ceil(n / 2);
    let html = "";
    for (let i = 0; i < n; i++) {
        if (i === half) html += `<span class="sep"></span>`;
        const ch = val[i] || "";
        html += `<span class="otp-box ${ch ? "filled" : ""} ${i === Math.min(val.length, n - 1) && val.length < n ? "cursor" : ""}">${escapeHTML(ch)}</span>`;
    }
    $("otpBoxes").innerHTML = html;
}
$("codeInput").addEventListener("input", () => {
    $("codeInput").value = normalizeCode($("codeInput").value).slice(0, CODE_LENGTH[joinRole]);
    msg("codeMsg", "");
    renderOtp();
});
$("codeInput").addEventListener("focus", () => $("otp").classList.add("focus"));
$("codeInput").addEventListener("blur", () => $("otp").classList.remove("focus"));

// ------------------------------------------------------------------
// Step 1: check the code
// ------------------------------------------------------------------
$("codeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = normalizeCode($("codeInput").value);
    if (code.length !== CODE_LENGTH[joinRole]) {
        renderOtp("bad");
        return msg("codeMsg", `A ${joinRole} code has ${CODE_LENGTH[joinRole]} characters.`);
    }
    $("codeSubmit").disabled = true;
    try {
        const snap = await getDoc(doc(db, "joinCodes", code));
        const c = snap.exists() ? snap.data() : null;
        if (!c || !c.active) renderOtp("bad");
        if (!c || !c.active) return msg("codeMsg", "This code isn't valid or has been turned off. Ask your institution for the current code.");
        if (c.role !== joinRole) {
            renderOtp("bad");
            return msg("codeMsg", c.role === ROLE.TEACHER
                ? "That's a teacher code. Teachers should choose “I'm a Teacher”."
                : "That's a student code. Students should choose “I'm a Student”.");
        }
        const existing = await getMembership(c.institutionId, user.uid);
        if (existing) {
            const what = existing.status === "pending" ? "Your request is already waiting for approval." : `You're already in this institution as ${ROLE_LABEL[existing.role]}.`;
            return msg("codeMsg", what, "info");
        }
        found = { code, instId: c.institutionId, name: c.institutionName || "Institution" };
        renderOtp("good");
        await new Promise((r) => setTimeout(r, 450));
        $("foundName").textContent = found.name;
        $("foundRole").textContent = ROLE_LABEL[joinRole];
        $("foundRole").className = `chip ${joinRole === ROLE.TEACHER ? "chip-info" : "chip-brand"}`;
        $("detName").value = $("detName").value || user.displayName || "";
        $("detailsSubmit").innerHTML = `<span>${joinRole === ROLE.TEACHER ? `<i class="fas fa-paper-plane"></i> Request teacher access` : `<i class="fas fa-fire"></i> Join institution`}</span>`;
        msg("detailsMsg", "");
        show("codeForm", false);
        show("detailsForm", true);
        setTimeout(() => $("detName").focus(), 50);
    } catch (err) {
        console.error(err);
        msg("codeMsg", friendly(err));
    } finally {
        $("codeSubmit").disabled = false;
    }
});
$("detailsBack").addEventListener("click", () => { show("detailsForm", false); show("codeForm", true); });

// ------------------------------------------------------------------
// Step 2: join (one atomic write; rules re-check the code server-side)
// ------------------------------------------------------------------
$("detailsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!found) return;
    const name = $("detName").value.trim();
    if (name.length < 2) return msg("detailsMsg", "Please enter your full name.");
    const teacher = joinRole === ROLE.TEACHER;
    const classGrade = $("detClass").value.trim();
    if (!teacher && !classGrade) return msg("detailsMsg", "Please enter your class or batch.");

    $("detailsSubmit").disabled = true;
    try {
        const batch = writeBatch(db);
        const member = {
            uid: user.uid,
            role: joinRole,
            status: teacher ? "pending" : "active",
            name,
            email: user.email || "",
            photoURL: user.photoURL || "",
            joinCode: found.code,
            joinedAt: serverTimestamp()
        };
        if (teacher) member.subject = $("detSubject").value.trim();
        else { member.classGrade = classGrade; member.rollNo = $("detRoll").value.trim(); }

        batch.set(doc(db, "institutions", found.instId, "members", user.uid), member);
        batch.set(doc(db, "users", user.uid, "memberships", found.instId), {
            institutionId: found.instId, institutionName: found.name, role: joinRole, joinedAt: serverTimestamp()
        });
        if (!teacher) {
            batch.set(doc(db, "institutions", found.instId, "board", user.uid), {
                name, photoURL: user.photoURL || "", classGrade,
                currentStreak: 0, bestStreak: 0, totalLogs: 0, lastActiveDate: "", updatedAt: serverTimestamp()
            });
        }
        await batch.commit();
        closeSheet($("joinSheet"));
        await renderMine();
        if (teacher) {
            urja?.setMood("proud");
            say("Request sent! I'll keep your seat warm until the owner approves 🎓");
            showDone(`
                <div class="done-icon pending"><i class="fas fa-hourglass-half"></i></div>
                <h3>Request sent</h3>
                <p>The owner of <b>${escapeHTML(found.name)}</b> must approve you before you get teacher access. You'll see it under <b>My institutions</b> once approved.</p>
                <button class="hb-btn3d" data-close-sheet><span>Got it</span></button>`);
        } else {
            rememberInstitution(found.instId);
            confetti();
            urja?.celebrate();
            say(`Welcome to ${found.name}! Taking you in… 🔥`);
            setTimeout(() => { location.href = `institution-app.html?i=${encodeURIComponent(found.instId)}`; }, 1300);
        }
    } catch (err) {
        console.error(err);
        msg("detailsMsg", err?.code === "permission-denied"
            ? "The institution didn't accept this code. It may have just been changed. Ask for the latest code."
            : friendly(err));
    } finally {
        $("detailsSubmit").disabled = false;
    }
});

// ------------------------------------------------------------------
// Owner: create an institution + its two separate codes
// ------------------------------------------------------------------
$("ownerForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("instName").value.trim();
    const type = $("instType").value;
    const city = $("instCity").value.trim();
    const ownerName = $("ownerName").value.trim();
    if (!name || !type || !city || !ownerName) return msg("ownerMsg", "Please fill in every field.");
    if (!$("ownerConfirm").checked) return msg("ownerMsg", "Please confirm you're authorised to register this institution.");
    if (needsVerification(ROLE.OWNER)) return;

    $("ownerSubmit").disabled = true;
    const instRef = doc(collection(db, "institutions"));
    const instId = instRef.id;
    try {
        let studentCode, teacherCode;
        for (let tries = 0; ; tries++) {
            studentCode = generateCode(ROLE.STUDENT);
            teacherCode = generateCode(ROLE.TEACHER);
            try {
                const batch = writeBatch(db);
                batch.set(instRef, { name, type, city, campus: "", ownerUid: user.uid, ownerName, createdAt: serverTimestamp() });
                batch.set(doc(db, "institutions", instId, "members", user.uid), {
                    uid: user.uid, role: ROLE.OWNER, status: "active", name: ownerName,
                    email: user.email || "", photoURL: user.photoURL || "", joinedAt: serverTimestamp()
                });
                batch.set(doc(db, "institutions", instId, "private", "studentCode"), { code: studentCode, rotatedAt: serverTimestamp() });
                batch.set(doc(db, "institutions", instId, "private", "teacherCode"), { code: teacherCode, rotatedAt: serverTimestamp() });
                batch.set(doc(db, "joinCodes", studentCode), { institutionId: instId, institutionName: name, role: ROLE.STUDENT, active: true, createdAt: serverTimestamp() });
                batch.set(doc(db, "joinCodes", teacherCode), { institutionId: instId, institutionName: name, role: ROLE.TEACHER, active: true, createdAt: serverTimestamp() });
                batch.set(doc(db, "users", user.uid, "memberships", instId), { institutionId: instId, institutionName: name, role: ROLE.OWNER, joinedAt: serverTimestamp() });
                await batch.commit();
                break;
            } catch (err) {
                // a code collision makes the joinCodes write fail; try fresh codes
                if (err?.code === "permission-denied" && tries < 2) continue;
                throw err;
            }
        }
        rememberInstitution(instId);
        closeSheet($("ownerSheet"));
        await renderMine();
        setTimeout(() => { confetti({ count: 180 }); urja?.celebrate(); say(`${name} is live! Share the codes wisely 👑`); }, 350);
        showDone(`
            <div class="done-icon"><i class="fas fa-crown"></i></div>
            <h3>${escapeHTML(name)} is live 🎉</h3>
            <p>Share each code only with the right people. You can change or turn off codes anytime in <b>Manage</b>.</p>
            <div class="code-pair">
                <div class="code-box student"><small><i class="fas fa-user-graduate"></i> Student code</small><b>${formatCode(studentCode)}</b><button class="btn btn-sm btn-soft" data-copy="${studentCode}"><i class="far fa-copy"></i> Copy</button></div>
                <div class="code-box teacher"><small><i class="fas fa-chalkboard-user"></i> Teacher code</small><b>${formatCode(teacherCode)}</b><button class="btn btn-sm btn-soft" data-copy="${teacherCode}"><i class="far fa-copy"></i> Copy</button></div>
            </div>
            <a class="hb-btn3d gold" href="institution-app.html?i=${encodeURIComponent(instId)}"><span><i class="fas fa-crown"></i> Open my institution <i class="fas fa-arrow-right"></i></span></a>`);
    } catch (err) {
        console.error(err);
        msg("ownerMsg", err?.code === "permission-denied"
            ? "Firestore blocked this. Check that the institution security rules are published and your email is verified."
            : friendly(err));
    } finally {
        $("ownerSubmit").disabled = false;
    }
});

function showDone(html) {
    $("doneBody").innerHTML = html;
    openSheet($("doneSheet"));
}
document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    try { await navigator.clipboard.writeText(formatCode(b.dataset.copy)); toast("Code copied", { type: "success" }); }
    catch { toast(formatCode(b.dataset.copy)); }
});

// ------------------------------------------------------------------
// Owner: live 3D ID card preview
// ------------------------------------------------------------------
function updatePreview() {
    const name = $("instName").value.trim();
    $("pvName").textContent = name || "Your institution";
    $("pvMeta").textContent = [$("instType").value || "Type", $("instCity").value.trim() || "City"].join(" · ");
    $("pvOwner").textContent = $("ownerName").value.trim() || "—";
}
["instName", "instType", "instCity", "ownerName"].forEach((id) => $(id).addEventListener("input", () => {
    updatePreview();
    const n = $("pvName");
    n.classList.remove("bump"); void n.offsetWidth; n.classList.add("bump");
}));
$("instType").addEventListener("change", updatePreview);
