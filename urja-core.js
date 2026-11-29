// UrjaRise — shared helpers used by every app page.
import { app, auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    doc, getDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export { app, auth, db };

/* ------------------------------------------------------------------ */
/* Dates — ONE timezone everywhere (before: some pages used local      */
/* time and others IST, so streaks disagreed between screens).         */
/* ------------------------------------------------------------------ */
export const TZ = "Asia/Kolkata";
const keyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export function dateKey(date = new Date()) { return keyFmt.format(date); }
export function todayKey() { return dateKey(new Date()); }
export function yesterdayKey() { return dateKey(new Date(Date.now() - 86400000)); }
export function daysAgoKey(n) { return dateKey(new Date(Date.now() - n * 86400000)); }

/** The streak that is actually alive right now (stored value can be stale). */
export function effectiveStreak(u) {
    if (!u) return 0;
    const last = u.lastActiveDate || "";
    return (last === todayKey() || last === yesterdayKey()) ? (u.currentStreak || 0) : 0;
}
export function hasLoggedToday(u) { return (u?.lastActiveDate || "") === todayKey(); }

export function toDate(ts) {
    if (!ts) return null;
    if (typeof ts.toDate === "function") return ts.toDate();
    const d = new Date(ts);
    return isNaN(d) ? null : d;
}

export function timeAgo(ts) {
    const d = toDate(ts);
    if (!d) return "Just now";
    const s = Math.floor((Date.now() - d.getTime()) / 1000);
    if (s < 45) return "Just now";
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
    return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function formatTime(ts) {
    const d = toDate(ts);
    return d ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
}

export function formatDate(ts) {
    const d = toDate(ts);
    return d ? d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "";
}

export function greeting() {
    const h = new Date().getHours();
    if (h < 5) return "Burning the midnight oil";
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
}

/* ------------------------------------------------------------------ */
/* Safety — every piece of user text goes through escapeHTML before    */
/* it touches innerHTML (before: names, bios and posts were injected   */
/* raw on several pages, which allowed script injection).              */
/* ------------------------------------------------------------------ */
export function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));
}

/** Only allow http(s) links — blocks javascript: URLs in "proof" links. */
export function safeUrl(url) {
    if (!url || !/^https?:\/\//i.test(String(url).trim())) return "";
    try {
        const u = new URL(String(url), location.href);
        return (u.protocol === "https:" || u.protocol === "http:") ? u.href : "";
    } catch { return ""; }
}

export function displayName(u) { return (u && (u.displayName || u.username)) || "Urja Member"; }
export function handle(u) { return u?.username ? `@${u.username}` : "@member"; }
export function formatNumber(n) { return Number(n || 0).toLocaleString("en-IN"); }

/* ------------------------------------------------------------------ */
/* Avatars — via.placeholder.com is shut down, so every fallback        */
/* avatar in the old code was a broken image. We now draw initials.    */
/* ------------------------------------------------------------------ */
const AVATAR_HUES = [16, 28, 342, 262, 204, 158, 46];
export function initialsAvatar(name = "U") {
    const clean = String(name).trim() || "U";
    const initials = clean.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
    let h = 0;
    for (const ch of clean) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const hue = AVATAR_HUES[h % AVATAR_HUES.length];
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${hue},92%,64%)'/><stop offset='1' stop-color='hsl(${(hue + 28) % 360},86%,50%)'/></linearGradient></defs><rect width='96' height='96' fill='url(#g)'/><text x='48' y='48' dy='.36em' text-anchor='middle' font-family='Plus Jakarta Sans,Segoe UI,Arial,sans-serif' font-size='36' font-weight='800' fill='white'>${escapeHTML(initials)}</text></svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export function avatarSrc(photoURL, name) {
    return (photoURL && /^https?:\/\//i.test(photoURL)) ? photoURL : initialsAvatar(name);
}

/** <img> markup with an automatic initials fallback if the photo fails. */
export function avatarImg(photoURL, name, cls = "avatar", size = 40) {
    const fb = initialsAvatar(name);
    return `<img class="${cls}" style="--size:${size}px" src="${escapeHTML(avatarSrc(photoURL, name))}" data-fallback="${escapeHTML(fb)}" alt="${escapeHTML(name)}" loading="lazy" referrerpolicy="no-referrer">`;
}

export function setAvatar(img, photoURL, name) {
    if (!img) return;
    img.dataset.fallback = initialsAvatar(name);
    img.referrerPolicy = "no-referrer";
    img.src = avatarSrc(photoURL, name);
    img.alt = name || "";
}

// One global listener swaps any broken image for its fallback.
document.addEventListener("error", (e) => {
    const img = e.target;
    if (img?.tagName === "IMG" && img.dataset.fallback && img.src !== img.dataset.fallback) {
        img.src = img.dataset.fallback;
    }
}, true);

/* ------------------------------------------------------------------ */
/* Growth cards — before: profile used card/card12A.jpg but chat used  */
/* card/12.jpg, and rarity was spelled both "Mythic" and "Mythical".   */
/* ------------------------------------------------------------------ */
export const RARITIES = ["mythic", "legendary", "epic", "rare", "uncommon", "common"];
export function rarityKey(r) {
    const k = String(r || "common").toLowerCase().trim();
    if (k === "mythical") return "mythic";
    return RARITIES.includes(k) ? k : "common";
}
export function rarityLabel(r) { const k = rarityKey(r); return k[0].toUpperCase() + k.slice(1); }
export function rarityRank(r) { return RARITIES.indexOf(rarityKey(r)); }
export function cardNumber(id) { return String(id ?? "").replace(/\D/g, "") || String(id ?? ""); }
export function cardImage(id) { return `card/card${cardNumber(id)}A.jpg`; }
export const CARD_FALLBACK = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 160'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#2b241f'/><stop offset='1' stop-color='#120f0d'/></linearGradient><radialGradient id='r' cx='.5' cy='.45' r='.5'><stop offset='0' stop-color='#ff7a18' stop-opacity='.45'/><stop offset='1' stop-color='#ff7a18' stop-opacity='0'/></radialGradient><linearGradient id='f' x1='0' y1='1' x2='0' y2='0'><stop offset='0' stop-color='#ff4d1c'/><stop offset='1' stop-color='#ffb41b'/></linearGradient></defs><rect width='120' height='160' fill='url(#g)'/><circle cx='60' cy='72' r='54' fill='url(#r)'/><path d='M60 40c4 14 20 22 20 40a20 20 0 0 1-40 0c0-9 5-15 9-19 1 6 4 9 7 10-2-12 0-22 4-31z' fill='url(#f)'/><text x='60' y='136' text-anchor='middle' font-family='Arial,sans-serif' font-size='10' font-weight='700' letter-spacing='2' fill='rgba(255,255,255,.45)'>URJARISE</text></svg>");

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */
export const CATEGORIES = {
    study: { label: "Study", emoji: "📚" },
    fitness: { label: "Fitness", emoji: "💪" },
    coding: { label: "Coding", emoji: "💻" },
    goals: { label: "Goals", emoji: "🎯" },
    reading: { label: "Reading", emoji: "📖" },
    creative: { label: "Creative", emoji: "🎨" },
    mindfulness: { label: "Mindfulness", emoji: "🧘" },
    others: { label: "Other", emoji: "✨" }
};
export function categoryKey(c) { const k = String(c || "others").toLowerCase(); return CATEGORIES[k] ? k : "others"; }
export function categoryTag(c) {
    const k = categoryKey(c);
    return `<span class="tag tag-${k}">${CATEGORIES[k].emoji} ${CATEGORIES[k].label}</span>`;
}

/* ------------------------------------------------------------------ */
/* Profiles cache — avoids fetching the same user again and again.     */
/* ------------------------------------------------------------------ */
const profileCache = new Map();
export function getProfile(uid) {
    if (!uid) return Promise.resolve(null);
    if (!profileCache.has(uid)) {
        profileCache.set(uid, getDoc(doc(db, "users", uid))
            .then((s) => (s.exists() ? { uid, ...s.data() } : null))
            .catch(() => { profileCache.delete(uid); return null; }));
    }
    return profileCache.get(uid);
}
export function getProfiles(uids) { return Promise.all(uids.map(getProfile)); }

/* ------------------------------------------------------------------ */
/* Auth + presence. Before: isOnline was set to true but never back to */
/* false, so everyone looked "online" forever.                         */
/* ------------------------------------------------------------------ */
export function requireAuth(onUser) {
    onAuthStateChanged(auth, (user) => {
        if (!user) { location.replace("index.html"); return; }
        onUser(user);
    });
}

let presenceStarted = false;
export function startPresence(uid) {
    if (presenceStarted || !uid) return;
    presenceStarted = true;
    const ref = doc(db, "users", uid);
    const set = (online) => updateDoc(ref, { isOnline: online, lastSeen: serverTimestamp() }).catch(() => {});
    set(true);
    document.addEventListener("visibilitychange", () => set(document.visibilityState === "visible"));
    window.addEventListener("pagehide", () => set(false));
    setInterval(() => { if (document.visibilityState === "visible") set(true); }, 120000);
}

export function isOnline(u) {
    if (!u?.isOnline) return false;
    const seen = toDate(u.lastSeen);
    return !!seen && Date.now() - seen.getTime() < 5 * 60 * 1000;
}
export function presenceText(u) {
    if (isOnline(u)) return "Online now";
    const seen = toDate(u?.lastSeen);
    return seen ? `Active ${timeAgo(seen)}` : "Offline";
}

/* ------------------------------------------------------------------ */
/* UI: toast, confirm dialog, image viewer, celebration                */
/* ------------------------------------------------------------------ */
let toastHost = null;
export function toast(message, { type = "info", action = null, onAction = null, duration = 3600 } = {}) {
    if (!toastHost) {
        toastHost = document.createElement("div");
        toastHost.className = "toast-host";
        toastHost.setAttribute("aria-live", "polite");
        document.body.appendChild(toastHost);
    }
    const icons = { info: "fa-circle-info", success: "fa-circle-check", error: "fa-circle-exclamation" };
    const t = document.createElement("div");
    t.className = `toast toast-${type}`;
    t.innerHTML = `<i class="fas ${icons[type] || icons.info}"></i><span>${escapeHTML(message)}</span>`;
    if (action && onAction) {
        const b = document.createElement("button");
        b.className = "toast-action";
        b.textContent = action;
        b.onclick = () => { dismiss(); onAction(); };
        t.appendChild(b);
    }
    toastHost.appendChild(t);
    requestAnimationFrame(() => t.classList.add("is-in"));
    const timer = setTimeout(dismiss, duration);
    function dismiss() {
        clearTimeout(timer);
        t.classList.remove("is-in");
        setTimeout(() => t.remove(), 250);
    }
}

export function confirmDialog({ title, message = "", confirmText = "Confirm", cancelText = "Cancel", danger = false }) {
    return new Promise((resolve) => {
        const wrap = document.createElement("div");
        wrap.className = "dialog-backdrop";
        wrap.innerHTML = `
            <div class="dialog" role="alertdialog" aria-modal="true">
                <h3>${escapeHTML(title)}</h3>
                ${message ? `<p>${escapeHTML(message)}</p>` : ""}
                <div class="dialog-actions">
                    <button class="btn btn-soft" data-v="0">${escapeHTML(cancelText)}</button>
                    <button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-v="1">${escapeHTML(confirmText)}</button>
                </div>
            </div>`;
        const close = (v) => { wrap.classList.remove("is-open"); setTimeout(() => wrap.remove(), 200); resolve(v); };
        wrap.addEventListener("click", (e) => {
            if (e.target === wrap) return close(false);
            const b = e.target.closest("[data-v]");
            if (b) close(b.dataset.v === "1");
        });
        document.body.appendChild(wrap);
        requestAnimationFrame(() => wrap.classList.add("is-open"));
        wrap.querySelector('[data-v="1"]').focus();
    });
}

export function openImageViewer(src, caption = "") {
    const wrap = document.createElement("div");
    wrap.className = "viewer-backdrop";
    wrap.innerHTML = `
        <button class="viewer-close" aria-label="Close"><i class="fas fa-xmark"></i></button>
        <figure class="viewer-figure">
            <img src="${escapeHTML(src)}" data-fallback="${CARD_FALLBACK}" alt="${escapeHTML(caption)}">
            ${caption ? `<figcaption>${caption}</figcaption>` : ""}
        </figure>`;
    const close = () => { wrap.classList.remove("is-open"); setTimeout(() => wrap.remove(), 200); };
    wrap.addEventListener("click", (e) => { if (e.target === wrap || e.target.closest(".viewer-close")) close(); });
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add("is-open"));
}

export function celebrate({ emoji = "🔥", title, subtitle = "" }) {
    const el = document.createElement("div");
    el.className = "celebrate";
    el.innerHTML = `<div class="celebrate-card"><div class="celebrate-emoji">${emoji}</div><h3>${escapeHTML(title)}</h3>${subtitle ? `<p>${escapeHTML(subtitle)}</p>` : ""}</div>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("is-in"));
    setTimeout(() => { el.classList.remove("is-in"); setTimeout(() => el.remove(), 350); }, 2200);
}

/* Bottom sheets: <div class="sheet-backdrop" id="x"><div class="sheet">… */
export function openSheet(el) {
    if (!el) return;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add("is-open"));
    document.body.classList.add("no-scroll");
}
export function closeSheet(el) {
    if (!el) return;
    el.classList.remove("is-open");
    document.body.classList.remove("no-scroll");
    setTimeout(() => { el.hidden = true; }, 260);
}
export function bindSheet(el) {
    if (!el) return;
    el.addEventListener("click", (e) => {
        if (e.target === el || e.target.closest("[data-close-sheet]")) closeSheet(el);
    });
}
document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    document.querySelectorAll(".sheet-backdrop.is-open").forEach(closeSheet);
});

/* ------------------------------------------------------------------ */
/* List reconciliation — updates lists in place instead of wiping and  */
/* rebuilding them (which used to close open comment boxes and leak    */
/* Firestore listeners on every update).                               */
/* create(id, data) must return { el, update(data), destroy() }        */
/* ------------------------------------------------------------------ */
export function reconcile(container, docs, map, create) {
    const seen = new Set();
    let prevEl = null;
    for (const d of docs) {
        seen.add(d.id);
        let item = map.get(d.id);
        const data = d.data({ serverTimestamps: "estimate" });
        if (!item) { item = create(d.id, data); map.set(d.id, item); }
        else item.update(data);
        const expected = prevEl ? prevEl.nextSibling : container.firstChild;
        if (item.el !== expected) container.insertBefore(item.el, expected);
        prevEl = item.el;
    }
    for (const [id, item] of map) {
        if (!seen.has(id)) { item.destroy(); item.el.remove(); map.delete(id); }
    }
}

/** Run fn once when el scrolls near the screen (saves Firestore reads). */
const lazyObserver = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
        for (const e of entries) {
            if (e.isIntersecting) { lazyObserver.unobserve(e.target); e.target._onVisible?.(); }
        }
    }, { rootMargin: "300px" })
    : null;
export function whenVisible(el, fn) {
    if (!lazyObserver) return fn();
    el._onVisible = fn;
    lazyObserver.observe(el);
}
export function stopWatching(el) { lazyObserver?.unobserve(el); }

/* ------------------------------------------------------------------ */
/* Pack reveal: face-down card that flips to show the pulled card.     */
/* ------------------------------------------------------------------ */
export function flipCard({ id, rarity, tag = null }) {
    const r = rarityKey(rarity);
    const el = document.createElement("div");
    el.className = `flip rarity-${r}`;
    el.innerHTML = `
        <div class="flip-inner">
            <div class="flip-face flip-back">⚡</div>
            <div class="flip-face flip-front">
                ${tag ? `<span class="flip-tag ${tag.cls}">${escapeHTML(tag.text)}</span>` : ""}
                <img src="${escapeHTML(cardImage(id))}" data-fallback="${CARD_FALLBACK}" alt="Card #${escapeHTML(cardNumber(id))}">
                <span class="gcard-id">#${escapeHTML(cardNumber(id))}</span>
                <span class="rarity-pill">${rarityLabel(r)}</span>
            </div>
        </div>`;
    el.addEventListener("click", () => el.classList.add("is-flipped"));
    return el;
}

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** Full-screen dark overlay used for pack openings. Returns the element. */
export function openRevealOverlay(html) {
    let el = document.getElementById("revealOverlay");
    if (!el) {
        el = document.createElement("div");
        el.id = "revealOverlay";
        el.className = "reveal-overlay";
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-modal", "true");
        document.body.appendChild(el);
    }
    el.innerHTML = html;
    document.body.classList.add("no-scroll");
    requestAnimationFrame(() => el.classList.add("is-open"));
    return el;
}
export function closeRevealOverlay() {
    const el = document.getElementById("revealOverlay");
    if (!el) return;
    el.classList.remove("is-open");
    document.body.classList.remove("no-scroll");
    setTimeout(() => el.remove(), 300);
}
