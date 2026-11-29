// UrjaRise — Inventory (card collection)
import {
    collection, doc, getDoc, getDocs, setDoc, onSnapshot, runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { STARTER_PACK_CARDS, FULL_CARD_CATALOG } from "./cards-catalog.js";
import {
    db, requireAuth, startPresence, escapeHTML, displayName, setAvatar, toDate, formatNumber,
    cardImage, cardNumber, rarityKey, rarityLabel, rarityRank, RARITIES, CARD_FALLBACK,
    toast, openImageViewer, flipCard, sleep, openRevealOverlay, closeRevealOverlay
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const CATALOG = Array.isArray(FULL_CARD_CATALOG) ? FULL_CARD_CATALOG : [];
const CATALOG_SIZE = new Set(CATALOG.map((c) => cardNumber(c.id))).size || 90;

let me = null;
let cards = [];
let filter = "all";
let unsub = null;

window.addEventListener("scroll", () => $("topbar").classList.toggle("is-scrolled", scrollY > 4), { passive: true });

/* ---------------- Boot ---------------- */
requireAuth(async (user) => {
    me = user;
    startPresence(user.uid);
    try {
        const s = await getDoc(doc(db, "users", user.uid));
        const u = s.data() || {};
        setAvatar($("userAvatar"), u.photoURL || user.photoURL, displayName(u));
        const shown = await checkStarterPack(u);
        if (!shown) loadInventory();
    } catch (err) {
        console.error(err);
        setAvatar($("userAvatar"), user.photoURL, user.displayName || "U");
        loadInventory();
    }
});

/* ---------------- Inventory ---------------- */
function loadInventory() {
    if (unsub) return;
    unsub = onSnapshot(collection(db, "users", me.uid, "cards"), (snap) => {
        cards = snap.docs.map((d) => {
            const c = d.data();
            return {
                key: d.id,
                id: c.id ?? d.id,
                num: Number(cardNumber(c.id ?? d.id)) || 0,
                rarity: rarityKey(c.rarity),
                quantity: c.quantity ?? 1,
                time: (toDate(c.lastTransferredAt) || toDate(c.acquiredAt))?.getTime() || 0
            };
        }).filter((c) => c.quantity > 0);
        renderStats();
        renderChips();
        renderGrid();
    }, (err) => {
        console.error("Inventory:", err);
        $("cardGrid").innerHTML = `<div class="no-match">Couldn't load your vault. Check your connection.</div>`;
    });
}

function renderStats() {
    const unique = new Set(cards.map((c) => c.num)).size;
    const total = cards.reduce((n, c) => n + c.quantity, 0);
    const pct = Math.min(100, Math.round((unique / CATALOG_SIZE) * 100));
    $("uniqueCardsOwned").textContent = formatNumber(unique);
    $("totalCardsOwned").textContent = formatNumber(total);
    $("collectionProgress").textContent = `${unique} / ${CATALOG_SIZE}`;
    $("progressPct").textContent = `${pct}%`;
    $("ringFill").style.strokeDashoffset = String(314.16 * (1 - pct / 100));
    $("topSub").textContent = `${unique} of ${CATALOG_SIZE} cards collected`;
}

function renderChips() {
    // Rarities that exist in the catalog (fallback: all), rarest last.
    const fromCatalog = [...new Set(CATALOG.map((c) => rarityKey(c.rarity)))];
    const list = (fromCatalog.length ? fromCatalog : RARITIES).sort((a, b) => rarityRank(b) - rarityRank(a));
    const owned = (r) => cards.filter((c) => c.rarity === r).length;
    $("filterChips").innerHTML =
        `<button class="rarity-chip ${filter === "all" ? "active" : ""}" data-r="all">All <span class="n">${cards.length}</span></button>` +
        list.map((r) => `
            <button class="rarity-chip rarity-${r} ${filter === r ? "active" : ""}" data-r="${r}">
                <span class="dot"></span>${rarityLabel(r)} <span class="n">${owned(r)}</span>
            </button>`).join("");
}
$("filterChips").addEventListener("click", (e) => {
    const b = e.target.closest(".rarity-chip");
    if (!b) return;
    filter = b.dataset.r;
    renderChips();
    renderGrid();
});

function processed() {
    const q = $("searchInput").value.replace(/\D/g, "");
    let list = cards.filter((c) => (filter === "all" || c.rarity === filter) && (!q || String(c.num).includes(q)));
    const sort = $("sortSelect").value;
    list.sort((a, b) => {
        if (sort === "number") return a.num - b.num;
        if (sort === "rarity") return rarityRank(a.rarity) - rarityRank(b.rarity) || a.num - b.num;
        if (sort === "quantity") return b.quantity - a.quantity || a.num - b.num;
        return b.time - a.time || a.num - b.num;
    });
    return list;
}

function renderGrid() {
    const grid = $("cardGrid");
    const empty = $("emptyState");
    if (!cards.length) {
        grid.replaceChildren();
        empty.hidden = false;
        return;
    }
    empty.hidden = true;
    const list = processed();
    if (!list.length) {
        grid.innerHTML = `<div class="no-match">No cards match this filter.</div>`;
        return;
    }
    const dayAgo = Date.now() - 86400000;
    grid.innerHTML = list.map((c, i) => `
        <button class="gcard rarity-${c.rarity}" data-img="${escapeHTML(cardImage(c.id))}" data-cap="#${c.num} · ${rarityLabel(c.rarity)} · ×${c.quantity}" style="animation-delay:${Math.min(i, 12) * 25}ms">
            ${c.time > dayAgo ? `<span class="gcard-new">NEW</span>` : ""}
            ${c.quantity > 1 ? `<span class="gcard-qty">×${c.quantity}</span>` : ""}
            <img class="gcard-img" src="${escapeHTML(cardImage(c.id))}" data-fallback="${CARD_FALLBACK}" alt="Card #${c.num}" loading="lazy">
            <span class="gcard-meta"><span class="gcard-id">#${c.num}</span><span class="rarity-pill">${rarityLabel(c.rarity)}</span></span>
        </button>`).join("");
}
$("cardGrid").addEventListener("click", (e) => {
    const c = e.target.closest(".gcard");
    if (c) openImageViewer(c.dataset.img, escapeHTML(c.dataset.cap));
});
$("searchInput").addEventListener("input", renderGrid);
$("sortSelect").addEventListener("change", renderGrid);

/* ---------------- Starter pack ---------------- */
async function checkStarterPack(u) {
    if (u.starterPackOpened === true || !Array.isArray(STARTER_PACK_CARDS) || !STARTER_PACK_CARDS.length) return false;
    try {
        const owned = await getDocs(collection(db, "users", me.uid, "cards"));
        if (!owned.empty) {
            await setDoc(doc(db, "users", me.uid), { starterPackOpened: true }, { merge: true });
            return false;
        }
        showStarter();
        return true;
    } catch (err) {
        console.error("Starter pack check:", err);
        return false;
    }
}

function showStarter() {
    const n = STARTER_PACK_CARDS.length;
    const el = openRevealOverlay(`
        <div class="starter">
            <div class="starter-gift" id="starterGift">
                <span class="orb"></span><span class="orb"></span>
                <span class="gift">🎁</span>
            </div>
            <h2>Your starter pack</h2>
            <p class="reveal-sub">Your collection begins here. ${n} cards are waiting to be revealed.</p>
            <button class="btn btn-primary btn-lg" id="openPackBtn"><i class="fas fa-gift"></i> Open starter pack</button>
        </div>`);
    el.querySelector("#openPackBtn").addEventListener("click", openStarter, { once: true });
}

async function openStarter(e) {
    e.currentTarget.disabled = true;
    document.querySelector("#starterGift .gift")?.classList.add("pack-burst");
    navigator.vibrate?.(40);
    await sleep(600);

    const n = STARTER_PACK_CARDS.length;
    const el = openRevealOverlay(`
        <h2>✨ Your starter pack</h2>
        <p class="reveal-count" id="revealCount">Tap a card to reveal it</p>
        <div class="reveal-grid" id="revealGrid"></div>
        <div class="reveal-actions">
            <button class="btn btn-soft" id="revealAllBtn">Reveal all</button>
            <button class="btn btn-primary" id="collectAllBtn" hidden><i class="fas fa-layer-group"></i> Add to my collection</button>
        </div>`);
    const grid = el.querySelector("#revealGrid");
    const flips = STARTER_PACK_CARDS.map((c) => {
        const f = flipCard({ id: c.id, rarity: c.rarity, tag: { cls: "new", text: "NEW" } });
        grid.appendChild(f);
        return f;
    });

    const update = () => {
        const done = flips.filter((f) => f.classList.contains("is-flipped")).length;
        el.querySelector("#revealCount").textContent = done < n ? `${done} of ${n} revealed` : `All ${n} cards revealed!`;
        if (done === n) {
            el.querySelector("#revealAllBtn").hidden = true;
            el.querySelector("#collectAllBtn").hidden = false;
        }
    };
    flips.forEach((f) => f.addEventListener("click", () => setTimeout(update, 10)));

    el.querySelector("#revealAllBtn").addEventListener("click", async (ev) => {
        ev.currentTarget.disabled = true;
        for (const f of flips) {
            if (!f.classList.contains("is-flipped")) { f.classList.add("is-flipped"); update(); await sleep(140); }
        }
    });
    el.querySelector("#collectAllBtn").addEventListener("click", (ev) => saveStarter(ev.currentTarget));
}

async function saveStarter(btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> Saving…`;
    try {
        await runTransaction(db, async (tx) => {
            const userRef = doc(db, "users", me.uid);
            const snap = await tx.get(userRef);
            if (snap.exists() && snap.data().starterPackOpened === true) throw new Error("ALREADY_OPENED");
            for (const card of STARTER_PACK_CARDS) {
                const num = Number(cardNumber(card.id));
                tx.set(doc(db, "users", me.uid, "cards", String(num)), {
                    id: num,
                    rarity: card.rarity,
                    quantity: 1,
                    acquiredAt: serverTimestamp(),
                    source: "starter_pack",
                    originalOwner: me.uid
                });
            }
            tx.set(userRef, { starterPackOpened: true }, { merge: true });
        });
        closeRevealOverlay();
        toast("Starter pack added to your collection 🎉", { type: "success" });
        loadInventory();
    } catch (err) {
        if (err.message === "ALREADY_OPENED") { closeRevealOverlay(); loadInventory(); return; }
        console.error("Starter pack save:", err);
        btn.disabled = false;
        btn.innerHTML = `<i class="fas fa-rotate-right"></i> Try again`;
        toast("Couldn't save your cards. Please try again.", { type: "error" });
    }
}
