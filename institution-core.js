// =====================================================================
// URJARISE INSTITUTION — shared core
// Uses the SAME Firebase project + login as the Individual app
// (firebase-config.js), so one person can be an individual AND a
// student / teacher / owner in one or more institutions.
//
// Firestore layout
//   institutions/{instId}                         name, type, city, ownerUid …
//   institutions/{instId}/members/{uid}           role: owner|teacher|student, status: active|pending|suspended
//   institutions/{instId}/private/studentCode     { code }  owner + teachers can read
//   institutions/{instId}/private/teacherCode     { code }  owner only
//   institutions/{instId}/board/{uid}             student streak stats (members can read)
//   institutions/{instId}/posts/{id}              student progress logs
//   institutions/{instId}/announcements/{id}      from owner / teachers
//   institutions/{instId}/members/{uid}/notes/{id} nudges & praise to one member
//   joinCodes/{CODE}                              { institutionId, role, active } (get by exact code only)
//   users/{uid}/memberships/{instId}              "my institutions" index
// Every rule is enforced server-side by Firestore Security Rules.
// =====================================================================
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, collection, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export { auth, db };

export const ROLE = { OWNER: "owner", TEACHER: "teacher", STUDENT: "student" };
export const ROLE_LABEL = { owner: "Owner", teacher: "Teacher", student: "Student" };
export const ROLE_ICON = { owner: "fa-crown", teacher: "fa-chalkboard-user", student: "fa-user-graduate" };

// ---------- Join codes ----------
// No 0/O/1/I/L, so codes are easy to read out loud.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
// Teacher codes are longer: they unlock more access.
export const CODE_LENGTH = { student: 8, teacher: 10 };

export function generateCode(role) {
    const n = CODE_LENGTH[role] || 8;
    const buf = new Uint32Array(n);
    crypto.getRandomValues(buf);
    return Array.from(buf, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join("");
}
// What people type: "abcd-efgh", " ABCD EFGH " → "ABCDEFGH"
export function normalizeCode(v) {
    return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}
// How codes are shown: ABCD-EFGH / ABCDE-FGHIJ
export function formatCode(code) {
    const c = normalizeCode(code);
    if (!c) return "";
    const half = Math.ceil(c.length / 2);
    return `${c.slice(0, half)}-${c.slice(half)}`;
}

// ---------- Auth ----------
export function onUser(cb) {
    return onAuthStateChanged(auth, cb);
}
// Owners and teachers must prove they own their email address.
// Google sign-ins are verified automatically.
export function isVerified(user) {
    return !!user && (user.emailVerified || user.providerData?.some((p) => p.providerId === "google.com"));
}

// ---------- Membership ----------
export async function getMembership(instId, uid) {
    const snap = await getDoc(doc(db, "institutions", instId, "members", uid));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function getInstitution(instId) {
    const snap = await getDoc(doc(db, "institutions", instId));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// "My institutions": the index under users/{uid}/memberships, checked
// against the real member record (the source of truth for access).
export async function listMyInstitutions(uid) {
    const snap = await getDocs(collection(db, "users", uid, "memberships"));
    const rows = await Promise.all(snap.docs.map(async (d) => {
        const idx = d.data();
        let member = null;
        try { member = await getMembership(d.id, uid); } catch { /* removed / no access */ }
        return {
            instId: d.id,
            name: idx.institutionName || "Institution",
            role: member?.role || idx.role,
            status: member ? member.status : "removed",
            member
        };
    }));
    return rows.sort((a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1) || a.name.localeCompare(b.name));
}

// Remember which institution was opened last
export function rememberInstitution(instId) {
    try { localStorage.setItem("urjaInstLast", instId); } catch { /* private mode */ }
}
export function lastInstitution() {
    try { return localStorage.getItem("urjaInstLast"); } catch { return null; }
}
