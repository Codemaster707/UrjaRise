// UrjaRise — Urja Store
import {
    doc, collection, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { FULL_CARD_CATALOG } from "./cards-catalog.js";
import {
    auth, db, requireAuth, startPresence, escapeHTML, formatNumber,
    cardImage, cardNumber, rarityKey, rarityLabel, rarityRank, CARD_FALLBACK,
    toast, confirmDialog, flipCard, sleep, openRevealOverlay, closeRevealOverlay
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const BACKEND_URL = "https://urjarise-backend.vercel.app/buyPack";
const CATALOG = Array.isArray(FULL_CARD_CATALOG) ? FULL_CARD_CATALOG : [];
const DEAL_PRICE = 120;
const DEAL_ORIGINAL = 500;
const DUST_VALUES = { common: 5, uncommon: 12, rare: 30, epic: 75, legendary: 200, mythic: 500 };
const IST_OFFSET = 5.5 * 3600000;
const DAY = 86400000;

const PACKS = {
    basic: { id: "basic", name: "Basic Pack", emoji: "🎁", price: 20, size: 2, text: "2 random collection cards.",
        chances: { Common: 0.65, Uncommon: 0.25, Rare: 0.08, Epic: 0.02 } },
    growth: { id: "growth", name: "Growth Pack", emoji: "⭐", price: 60, size: 3, text: "3 cards with better mid-tier odds.",
        chances: { Common: 0.40, Uncommon: 0.35, Rare: 0.20, Epic: 0.05 } },
    discipline: { id: "discipline", name: "Discipline Pack", emoji: "🔥", price: 150, size: 4, text: "4 cards. No Commons at all.",
        chances: { Uncommon: 0.50, Rare: 0.35, Epic: 0.13, Legendary: 0.02 } },
    legendary: { id: "legendary", name: "Legendary Pack", emoji: "👑", price: 450, size: 5, text: "5 cards. At least 1 Epic or better.",
        chances: { Rare: 0.45, Epic: 0.35, Legendary: 0.18, Mythical: 0.02 } }
};

let me = null;
let points = 0;
let dust = 0;
let owned = new Set();
let buying = false;

window.addEventListener("scroll", () => $("topbar").classList.toggle("is-scrolled", scrollY > 4), { passive: true });
$("backBtn").addEventListener("click", () => (history.length > 1 ? history.back() : (location.href = "inventory.html")));

renderPacks();
renderCodex();
renderDeal();

/* ---------------- Auth & live wallet ---------------- */
// Before: the page logged your secret ID token to the console, exposed
// window.urjaAuth, and stayed on the page when logged out.
requireAuth((user) => {
    me = user;
    startPresence(user.uid);
    onSnapshot(doc(db, "users", user.uid), (snap) => {
        const d = snap.data() || {};
        setWallet(d.urjaPoints || 0, d.cardDust || 0);
    }, (err) => console.error("Wallet:", err));
    onSnapshot(collection(db, "users", user.uid, "cards"), (snap) => {
        owned = new Set(snap.docs.filter((d) => (d.data().quantity ?? 1) > 0).map((d) => cardNumber(d.data().id ?? d.id)));
        renderDeal();
    }, () => {});
});

function setWallet(p, d) {
    const changed = p !== points;
    points = p;
    dust = d;
    $("userPointsBalance").textContent = formatNumber(p);
    $("userDustBalance").textContent = formatNumber(d);
    if (changed) {
        const chip = $("userPointsBalance").parentElement;
        chip.classList.remove("bump"); void chip.offsetWidth; chip.classList.add("bump");
    }
    renderPackButtons();
}

/* ---------------- Packs ---------------- */
function renderPacks() {
    $("packsGrid").innerHTML = Object.values(PACKS).map((p) => {
        const entries = Object.entries(p.chances);
        return `
            <article class="pack pack-${p.id}">
                <div class="pack-art">
                    <span class="pack-size">${p.size} cards</span>
                    <span class="pack-emoji">${p.emoji}</span>
                </div>
                <div class="pack-body">
                    <h4>${p.name}</h4>
                    <p>${p.text}</p>
                    <div class="odds-bar">${entries.map(([r, c]) => `<span class="rarity-${rarityKey(r)}" style="width:${c * 100}%"></span>`).join("")}</div>
                    <div class="odds-list">${entries.map(([r, c]) => `<div class="odds-row rarity-${rarityKey(r)}"><i></i>${rarityLabel(r)}<b>${Math.round(c * 100)}%</b></div>`).join("")}</div>
                    <button class="btn btn-primary" data-pack="${p.id}" disabled>⚡ ${p.price}</button>
                </div>
            </article>`;
    }).join("");
}

function renderPackButtons() {
    document.querySelectorAll("[data-pack]").forEach((b) => {
        const p = PACKS[b.dataset.pack];
        const ok = points >= p.price;
        b.disabled = !ok || buying;
        b.classList.toggle("need", !ok);
        b.innerHTML = ok ? `Open · ⚡ ${p.price}` : `Need ⚡ ${formatNumber(p.price - points)} more`;
    });
}

$("packsGrid").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-pack]");
    if (!b || buying) return;
    const p = PACKS[b.dataset.pack];
    const ok = await confirmDialog({
        title: `Open ${p.name}?`,
        message: `This spends ⚡ ${p.price} Urja points. You'll have ⚡ ${formatNumber(points - p.price)} left.`,
        confirmText: `Open for ⚡ ${p.price}`
    });
    if (ok) buyPack(p);
});

async function buyPack(pack) {
    buying = true;
    renderPackButtons();
    openRevealOverlay(`
        <div class="opening">
            <div class="pack-shake" id="shakingPack">${pack.emoji}</div>
            <h2>Opening ${escapeHTML(pack.name)}…</h2>
            <p class="reveal-sub">Securing your cards</p>
            <span class="spinner"></span>
        </div>`);
    try {
        const token = await auth.currentUser.getIdToken(true);
        const res = await fetch(BACKEND_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ packId: pack.id })
        });
        const isJson = (res.headers.get("content-type") || "").includes("application/json");
        const data = isJson ? await res.json() : null;
        if (!res.ok || !data?.success) {
            throw new Error(data?.error || (res.ok ? "The store couldn't complete this purchase." : `Store server error (${res.status}). Please try again later.`));
        }
        if (typeof data.remainingUP === "number") setWallet(data.remainingUP, data.remainingDust ?? dust);
        $("shakingPack")?.classList.add("pack-burst");
        navigator.vibrate?.(40);
        await sleep(550);
        showReveal(pack, Array.isArray(data.cardsPulled) ? data.cardsPulled : []);
    } catch (err) {
        console.error("Purchase failed:", err);
        const msg = err instanceof TypeError ? "Couldn't reach the store server. Check your connection." : err.message;
        const el = openRevealOverlay(`
            <div class="opening">
                <div class="error-icon">😕</div>
                <h2>Purchase didn't go through</h2>
                <p class="reveal-sub">${escapeHTML(msg)}</p>
                <p class="reveal-sub">No points were taken unless the store confirmed it.</p>
                <div class="reveal-actions" style="margin-top:18px"><button class="btn btn-primary" id="closeErr">Back to store</button></div>
            </div>`);
        el.querySelector("#closeErr").addEventListener("click", closeRevealOverlay);
    } finally {
        buying = false;
        renderPackButtons();
    }
}

function showReveal(pack, cards) {
    let dustTotal = 0;
    const el = openRevealOverlay(`
        <h2>🎉 ${escapeHTML(pack.name)} opened!</h2>
        <p class="reveal-count" id="revealCount">Tap the cards to reveal them</p>
        <div class="reveal-grid" id="revealGrid" style="grid-template-columns:repeat(${Math.min(cards.length, 3) || 1}, minmax(0, 130px));justify-content:center"></div>
        <p class="dust-total" id="dustTotal" hidden></p>
        <div class="reveal-actions">
            <button class="btn btn-soft" id="revealAll">Reveal all</button>
            <button class="btn btn-soft" id="openAgain" hidden>Open another</button>
            <button class="btn btn-primary" id="collectBtn" hidden><i class="fas fa-check"></i> Collect</button>
        </div>`);
    const grid = el.querySelector("#revealGrid");
    const flips = cards.map((c) => {
        const r = rarityKey(c.rarity);
        const dupe = !!c.isDuplicate;
        const d = c.dustEarned ?? DUST_VALUES[r] ?? 5;
        if (dupe) dustTotal += d;
        const f = flipCard({ id: c.id, rarity: c.rarity, tag: dupe ? { cls: "dupe", text: `+${d} ✨` } : { cls: "new", text: "NEW" } });
        grid.appendChild(f);
        return f;
    });
    const done = () => {
        const n = flips.filter((f) => f.classList.contains("is-flipped")).length;
        el.querySelector("#revealCount").textContent = n < flips.length ? `${n} of ${flips.length} revealed` : "All cards revealed!";
        if (n === flips.length) {
            el.querySelector("#revealAll").hidden = true;
            el.querySelector("#collectBtn").hidden = false;
            el.querySelector("#openAgain").hidden = points < pack.price;
            if (dustTotal) { const t = el.querySelector("#dustTotal"); t.hidden = false; t.textContent = `Duplicates converted: +${dustTotal} ✨ dust`; }
        }
    };
    flips.forEach((f) => f.addEventListener("click", () => setTimeout(done, 10)));
    if (!flips.length) done();
    el.querySelector("#revealAll").addEventListener("click", async (ev) => {
        ev.currentTarget.disabled = true;
        for (const f of flips) if (!f.classList.contains("is-flipped")) { f.classList.add("is-flipped"); done(); await sleep(220); }
    });
    el.querySelector("#collectBtn").addEventListener("click", () => {
        closeRevealOverlay();
        toast(`${cards.length} card${cards.length === 1 ? "" : "s"} added to your collection`, { type: "success", action: "View", onAction: () => (location.href = "inventory.html") });
    });
    el.querySelector("#openAgain").addEventListener("click", () => buyPack(pack));
}

/* ---------------- Daily deal ---------------- */
// Before: the deal changed at 5:30 AM IST (UTC day) while the timer counted
// to local midnight, and "owned" was never detected.
function renderDeal() {
    const box = $("dailyDealContainer");
    const pool = CATALOG.filter((c) => ["rare", "epic", "legendary", "mythic"].includes(rarityKey(c.rarity)));
    const list = pool.length ? pool : CATALOG;
    if (!list.length) { box.hidden = true; return; }
    const istDay = Math.floor((Date.now() + IST_OFFSET) / DAY);
    const card = list[istDay % list.length];
    const r = rarityKey(card.rarity);
    const num = cardNumber(card.id);
    box.innerHTML = `
        <article class="deal-card rarity-${r}">
            <div class="deal-art"><img src="${escapeHTML(cardImage(card.id))}" data-fallback="${CARD_FALLBACK}" alt="Card #${escapeHTML(num)}"></div>
            <div class="deal-info">
                <span class="deal-eyebrow">⭐ Today's featured card</span>
                <h3>Card #${escapeHTML(num)} <span class="rarity-pill">${rarityLabel(r)}</span></h3>
                <div class="deal-price">⚡ ${DEAL_PRICE} <s>⚡ ${DEAL_ORIGINAL}</s></div>
                <div class="deal-meta"><span id="dealCountdown"><i class="far fa-clock"></i> --</span>${owned.has(num) ? `<span class="owned-pill">In your vault</span>` : ""}</div>
                <button class="btn btn-sm" disabled><i class="fas fa-lock"></i> Direct buy coming soon</button>
            </div>
        </article>`;
    updateClock();
}

function updateClock() {
    const el = $("dealCountdown");
    if (!el) return;
    const left = DAY - ((Date.now() + IST_OFFSET) % DAY);
    const h = Math.floor(left / 3600000);
    const m = Math.floor((left % 3600000) / 60000);
    el.innerHTML = `<i class="far fa-clock"></i> New deal in ${h}h ${m}m`;
}
setInterval(() => {
    // Roll over to the new deal right at IST midnight.
    if ((Date.now() + IST_OFFSET) % DAY < 60000) renderDeal(); else updateClock();
}, 30000);

/* ---------------- Codex ---------------- */
function renderCodex() {
    const groups = new Map();
    for (const c of CATALOG) {
        const r = rarityKey(c.rarity);
        const n = Number(cardNumber(c.id));
        const g = groups.get(r) || { count: 0, min: Infinity, max: -Infinity };
        g.count++; g.min = Math.min(g.min, n); g.max = Math.max(g.max, n);
        groups.set(r, g);
    }
    const order = [...groups.keys()].sort((a, b) => rarityRank(b) - rarityRank(a));
    const icons = { common: "fa-circle", uncommon: "fa-leaf", rare: "fa-gem", epic: "fa-bolt", legendary: "fa-crown", mythic: "fa-dragon" };
    $("rarityGuideContainer").innerHTML = order.length ? order.map((r) => {
        const g = groups.get(r);
        return `
            <div class="codex-row rarity-${r}">
                <span class="codex-gem"><i class="fas ${icons[r]}"></i></span>
                <div><strong>${rarityLabel(r)}</strong><span>Cards #${g.min}–#${g.max}</span></div>
                <span class="chip">${g.count} cards</span>
            </div>`;
    }).join("") : `<p class="muted" style="padding:14px">Card catalog not available.</p>`;
}
