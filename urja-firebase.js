// =====================================================================
// URJARISE — FIREBASE CORE (shared by the Individual app AND the
// Institution portal). One project, one auth, one database.
//
//   accounts/{uid}          { role: "student" | "institution", createdAt }
//   profiles/{uid}          student profile (+ institutionId if joined)
//   institutions/{uid}      institution profile (uid = owner account)
//   institutionCodes/{code} { institutionId, name }  -> join-code lookup
// =====================================================================
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyAtwvpnY1s1TykfB2hgYFlmD9JMj56EeI0",
    authDomain: "urjarise-x-pylearn.firebaseapp.com",
    projectId: "urjarise-x-pylearn",
    storageBucket: "urjarise-x-pylearn.firebasestorage.app",
    messagingSenderId: "179521402640",
    appId: "1:179521402640:web:0814154bf3f3fb64a99795",
    measurementId: "G-V2ZJ7FSPNH"
};

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export const ROLES = { STUDENT: "student", INSTITUTION: "institution" };

// Where each branch's front door is
export const AUTH_PAGE = {
    student: "auth.html",
    institution: "institution-auth.html"
};

// ---------- Date helpers (local calendar day, YYYY-MM-DD) ----------
export function dateKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function dateKeyOffset(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return dateKey(d);
}

export function escapeHtml(v) {
    return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// ---------- Role resolution ----------
// 1. accounts/{uid}.role is the source of truth.
// 2. Accounts created before the institutional model have no accounts doc:
//    an institutions/{uid} doc means institution, a profiles/{uid} doc means
//    student. The role is then written so the check is fast next time.
export async function getRole(uid) {
    const acc = await getDoc(doc(db, "accounts", uid));
    if (acc.exists() && acc.data().role) return acc.data().role;

    const [inst, prof] = await Promise.all([
        getDoc(doc(db, "institutions", uid)).catch(() => null),
        getDoc(doc(db, "profiles", uid)).catch(() => null)
    ]);
    let legacy = null;
    if (inst && inst.exists()) legacy = ROLES.INSTITUTION;
    else if (prof && prof.exists()) legacy = ROLES.STUDENT;
    if (legacy) await claimRole(uid, legacy).catch(() => {});
    return legacy;
}

// Role is written once and never changed by the client (enforced by rules).
export async function claimRole(uid, role) {
    if (!Object.values(ROLES).includes(role)) throw new Error("Unknown role " + role);
    await setDoc(doc(db, "accounts", uid), { role, createdAt: serverTimestamp() });
    return role;
}

// Which page should this user land on right now?
export async function homeFor(uid, role) {
    if (role === ROLES.INSTITUTION) {
        const inst = await getDoc(doc(db, "institutions", uid));
        return inst.exists() && inst.data().setupComplete ? "dashboard.html" : "institution-setup.html";
    }
    const prof = await getDoc(doc(db, "profiles", uid));
    return prof.exists() ? "institution-feed.html" : "institution-profile.html";
}

// ---------- Page guard ----------
// Use on every protected page:
//   guardPage("student",     { claimIfMissing: true }).then(({ user }) => ...)
//   guardPage("institution", { allowIncomplete: true }) ...
// - Not signed in        -> that branch's auth page
// - Wrong branch         -> sent to their own app
// - Institution not set up yet -> institution-setup.html (unless allowIncomplete)
export function guardPage(requiredRole, opts = {}) {
    return new Promise((resolve) => {
        let done = false;
        onAuthStateChanged(auth, async (user) => {
            if (done) return;
            if (!user) {
                done = true;
                window.location.replace(AUTH_PAGE[requiredRole] || "institution-index.html");
                return;
            }
            try {
                let role = await getRole(user.uid);
                if (!role && opts.claimIfMissing) role = await claimRole(user.uid, requiredRole);
                if (!role) { done = true; window.location.replace("institution-index.html#gateway"); return; }

                if (role !== requiredRole) {
                    done = true;
                    window.location.replace(await homeFor(user.uid, role));
                    return;
                }
                if (role === ROLES.INSTITUTION && !opts.allowIncomplete) {
                    const target = await homeFor(user.uid, role);
                    if (target !== "dashboard.html") { done = true; window.location.replace(target); return; }
                }
                done = true;
                resolve({ user, role });
            } catch (err) {
                console.error("Role check failed:", err);
                done = true;
                resolve({ user, role: requiredRole, error: err });
            }
        });
    });
}
