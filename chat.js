/**
 * UrjaRise — Chat (chat.html?uid=…)
 *
 * Firestore layout (unchanged):
 *   chats/{chatId}                      { participants[], lastMessage, lastSenderId, timestamp }
 *   chats/{chatId}/messages/{autoId}    { senderId, receiverId, type: "text"|"card", text | cardId,rarity,quantity, timestamp }
 *   users/{uid}/cards/{cardId}          { id, rarity, quantity, ownerHistory[], acquiredAt, lastTransferredAt }
 *   users/{uid}/notifications/{id}      { senderId, text, seen, createdAt }
 *   chatId = [uidA, uidB].sort().join("_")
 */
import {
    doc, collection, getDoc, getDocs, onSnapshot, query, where, orderBy, limitToLast,
    runTransaction, serverTimestamp, arrayUnion, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
    db, requireAuth, startPresence, escapeHTML, displayName, setAvatar, avatarImg,
    isOnline, presenceText, formatTime, toDate, dateKey, todayKey, yesterdayKey,
    cardImage, cardNumber, rarityKey, rarityLabel, rarityRank, CARD_FALLBACK,
    toast, openSheet, closeSheet, bindSheet, openImageViewer
} from "./urja-core.js";

const $ = (id) => document.getElementById(id);
const otherUid = new URLSearchParams(location.search).get("uid");

const state = {
    me: null,
    myProfile: null,
    other: null,
    chatId: null,
    inventory: [],
    selected: null,
    qty: 1,
    transferring: false
};
const nodes = new Map();
const box = $("messagesContainer");
const input = $("messageInput");
const sendBtn = $("sendBtn");
const sheet = $("cardSelectorModal");
bindSheet(sheet);

if (!otherUid) location.replace("feed.html");

$("backBtn").addEventListener("click", () => (history.length > 1 ? history.back() : (location.href = "feed.html")));
const profileHref = `user-profile.html?uid=${encodeURIComponent(otherUid || "")}`;
$("chatUserInfo").href = profileHref;
$("profileBtn").href = profileHref;

requireAuth(async (user) => {
    if (user.uid === otherUid) { location.replace("feed.html"); return; }
    state.me = user;
    state.chatId = [user.uid, otherUid].sort().join("_");
    startPresence(user.uid);
    getDoc(doc(db, "users", user.uid)).then((s) => { state.myProfile = s.data() || {}; });
    watchOther();
    watchMessages();
});

window.addEventListener("offline", () => toast("You're offline. Messages will send when you reconnect.", { type: "error" }));
window.addEventListener("online", () => toast("Back online", { type: "success" }));

/* ---------------- Header ---------------- */
function watchOther() {
    onSnapshot(doc(db, "users", otherUid), (snap) => {
        if (!snap.exists()) {
            $("chatDisplayName").textContent = "Unknown member";
            $("chatStatus").textContent = "Account unavailable";
            input.disabled = true;
            return;
        }
        state.other = snap.data();
        const name = displayName(state.other);
        document.title = `${name} · Chat · UrjaRise`;
        $("chatDisplayName").textContent = name;
        setAvatar($("chatAvatar"), state.other.photoURL, name);
        const on = isOnline(state.other);
        $("chatOnlineDot").hidden = !on;
        const st = $("chatStatus");
        st.textContent = presenceText(state.other);
        st.classList.toggle("on", on);
        if (!nodes.size) renderEmptyIfNeeded();
    }, (err) => console.error("Profile listener:", err));
}

/* ---------------- Messages ---------------- */
let lastSnapshot = null;

function watchMessages() {
    const q = query(collection(db, "chats", state.chatId, "messages"), orderBy("timestamp", "asc"), limitToLast(300));
    onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
        lastSnapshot = snap;
        render(snap);
        markSeen();
    }, (err) => {
        console.error("Messages listener:", err);
        box.innerHTML = `<div class="chat-empty"><h4>Couldn't load messages</h4><p>Check your connection and try again.</p><button class="btn btn-primary" onclick="location.reload()">Retry</button></div>`;
    });
}

function render(snap) {
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    const docs = snap.docs;
    const seen = new Set();
    const out = [];
    let prev = null;

    if (!docs.length) { nodes.clear(); renderEmptyIfNeeded(true); return; }

    docs.forEach((d, i) => {
        const m = d.data({ serverTimestamps: "estimate" });
        const ts = toDate(m.timestamp) || new Date();
        const next = docs[i + 1]?.data({ serverTimestamps: "estimate" });
        const nextTs = next ? (toDate(next.timestamp) || new Date()) : null;
        const day = dateKey(ts);

        if (!prev || prev.day !== day) out.push(daySeparator(day));

        const groupStart = !prev || prev.senderId !== m.senderId || prev.day !== day || ts - prev.ts > 5 * 60000;
        const groupEnd = !next || next.senderId !== m.senderId || dateKey(nextTs) !== day || nextTs - ts > 5 * 60000;

        let node = nodes.get(d.id);
        if (!node) { node = buildMessage(m); nodes.set(d.id, node); }
        else node.classList.add("settled"); // don't replay the entry animation
        node.classList.toggle("group-start", groupStart);
        node.classList.toggle("group-end", groupEnd);
        node.classList.toggle("is-pending", d.metadata.hasPendingWrites);
        const t = node.querySelector(".msg-time");
        if (t) t.innerHTML = `${escapeHTML(formatTime(ts))}${m.senderId === state.me.uid ? (d.metadata.hasPendingWrites ? ` <i class="far fa-clock"></i>` : ` <i class="fas fa-check"></i>`) : ""}`;

        out.push(node);
        seen.add(d.id);
        prev = { senderId: m.senderId, day, ts };
    });
    for (const id of nodes.keys()) if (!seen.has(id)) nodes.delete(id);

    box.replaceChildren(...out);
    if (nearBottom || !render.didFirst) box.scrollTop = box.scrollHeight;
    render.didFirst = true;
}

function daySeparator(day) {
    const el = document.createElement("div");
    el.className = "day-sep";
    el.textContent = day === todayKey() ? "Today" : day === yesterdayKey() ? "Yesterday"
        : new Date(day + "T12:00:00").toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
    return el;
}

function buildMessage(m) {
    const mine = m.senderId === state.me.uid;
    const el = document.createElement("div");
    el.className = `message ${mine ? "message-sent" : "message-received"}`;
    if (m.type === "card") {
        const r = rarityKey(m.rarity);
        const qty = m.quantity || 1;
        el.innerHTML = `
            <div class="card-message rarity-${r}" role="button" tabindex="0">
                <img class="chat-card-img" src="${escapeHTML(cardImage(m.cardId))}" data-fallback="${CARD_FALLBACK}" alt="">
                <div class="card-msg-info">
                    <small>${mine ? "You sent a card" : "Sent you a card"}</small>
                    <strong>#${escapeHTML(cardNumber(m.cardId))} <span class="rarity-pill">${rarityLabel(r)}</span></strong>
                    <span>Quantity ×${qty}</span>
                </div>
            </div>
            <span class="msg-time"></span>`;
        el.querySelector(".card-message").addEventListener("click", () =>
            openImageViewer(cardImage(m.cardId), `#${escapeHTML(cardNumber(m.cardId))} · ${rarityLabel(r)}`));
    } else {
        el.innerHTML = `<div class="message-bubble"></div><span class="msg-time"></span>`;
        el.querySelector(".message-bubble").textContent = m.text || "";
    }
    return el;
}

function renderEmptyIfNeeded(force = false) {
    if (!force && (nodes.size || !lastSnapshot)) return;
    if (lastSnapshot && !lastSnapshot.empty) return;
    const name = displayName(state.other);
    const first = name.split(" ")[0];
    box.innerHTML = `
        <div class="chat-empty">
            ${avatarImg(state.other?.photoURL, name, "avatar", 76)}
            <h4>Start a conversation with ${escapeHTML(first)}</h4>
            <p>A little encouragement goes a long way.</p>
            <div class="suggestions">
                <button class="suggestion">Keep going! 🔥</button>
                <button class="suggestion">Proud of your progress 💪</button>
                <button class="suggestion">What are you working on today?</button>
            </div>
        </div>`;
    box.querySelectorAll(".suggestion").forEach((b) => b.addEventListener("click", () => sendText(b.textContent)));
}

// Opening the chat clears that person's unread messages in the feed badge.
let markingSeen = false;
async function markSeen() {
    if (markingSeen || document.visibilityState !== "visible") return;
    markingSeen = true;
    try {
        const snap = await getDocs(query(
            collection(db, "users", state.me.uid, "notifications"),
            where("senderId", "==", otherUid),
            where("seen", "==", false)
        ));
        if (!snap.empty) {
            const b = writeBatch(db);
            snap.forEach((d) => b.update(d.ref, { seen: true }));
            await b.commit();
        }
    } catch (err) { console.error("Mark seen:", err); }
    markingSeen = false;
}

/* ---------------- Sending ---------------- */
input.addEventListener("input", () => { sendBtn.disabled = !input.value.trim(); });
$("chatForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    sendBtn.disabled = true;
    sendText(text);
    input.focus();
});

// One batched write: message + chat summary + notification (before: three
// separate writes, so a failure could leave them out of sync).
async function sendText(text) {
    const b = writeBatch(db);
    b.set(doc(collection(db, "chats", state.chatId, "messages")), {
        senderId: state.me.uid, receiverId: otherUid, text, type: "text", timestamp: serverTimestamp()
    });
    b.set(doc(db, "chats", state.chatId), {
        lastMessage: text, lastSenderId: state.me.uid, timestamp: serverTimestamp(), participants: [state.me.uid, otherUid]
    }, { merge: true });
    b.set(doc(collection(db, "users", otherUid, "notifications")), {
        senderId: state.me.uid, text, seen: false, createdAt: serverTimestamp()
    });
    try {
        await b.commit();
    } catch (err) {
        console.error("Send failed:", err);
        toast("Message failed to send.", { type: "error", action: "Retry", onAction: () => sendText(text) });
    }
}

/* ---------------- Growth cards ---------------- */
let inventoryUnsub = null;

$("growthCardBtn").addEventListener("click", openCardSelector);

async function openCardSelector() {
    try {
        const f = await getDoc(doc(db, "users", state.me.uid, "growthFriends", otherUid));
        if (!f.exists()) {
            toast(`You can only send cards to growth friends. Add ${displayName(state.other)} first.`, {
                type: "error", action: "View profile", onAction: () => (location.href = profileHref), duration: 5000
            });
            return;
        }
    } catch (err) {
        console.error(err);
        toast("Couldn't check friendship status.", { type: "error" });
        return;
    }
    showInventoryView();
    openSheet(sheet);
    if (!inventoryUnsub) startInventory();
}

function startInventory() {
    const grid = $("cardGrid");
    grid.innerHTML = `<div class="chat-loading inventory-empty" style="padding:30px"><span class="spinner"></span> Loading your cards…</div>`;
    inventoryUnsub = onSnapshot(collection(db, "users", state.me.uid, "cards"), (snap) => {
        state.inventory = snap.docs
            .map((d) => ({ docId: d.id, ...d.data() }))
            .filter((c) => (c.quantity ?? 0) > 0)
            .sort((a, b) => rarityRank(a.rarity) - rarityRank(b.rarity) || Number(cardNumber(a.id)) - Number(cardNumber(b.id)));
        $("inventorySubtitle").textContent = state.inventory.length
            ? `Pick a card for ${displayName(state.other)}`
            : "Your collection is empty";
        if (!state.inventory.length) {
            grid.innerHTML = `<div class="empty inventory-empty"><div class="empty-icon">🎴</div><h4>No cards yet</h4><p>Open growth packs with your Urja points to collect cards.</p></div>`;
            return;
        }
        grid.innerHTML = state.inventory.map((c, i) => {
            const r = rarityKey(c.rarity);
            return `
                <button class="gcard rarity-${r}" data-i="${i}">
                    ${c.quantity > 1 ? `<span class="gcard-qty">×${c.quantity}</span>` : ""}
                    <img class="gcard-img" src="${escapeHTML(cardImage(c.id))}" data-fallback="${CARD_FALLBACK}" alt="Card #${escapeHTML(cardNumber(c.id))}" loading="lazy">
                    <span class="gcard-meta">
                        <span class="gcard-id">#${escapeHTML(cardNumber(c.id))}</span>
                        <span class="rarity-pill">${rarityLabel(r)}</span>
                    </span>
                </button>`;
        }).join("");
    }, (err) => {
        console.error("Inventory:", err);
        grid.innerHTML = `<div class="empty inventory-empty"><h4>Couldn't load your cards</h4></div>`;
        inventoryUnsub = null;
    });
}

$("cardGrid").addEventListener("click", (e) => {
    const b = e.target.closest(".gcard");
    if (b) openQuantity(state.inventory[Number(b.dataset.i)]);
});

function showInventoryView() {
    $("inventoryView").hidden = false;
    $("quantityModal").hidden = true;
}

function openQuantity(card) {
    if (!card) return;
    state.selected = card;
    state.qty = 1;
    const r = rarityKey(card.rarity);
    $("qtyCardFrame").className = `qty-card rarity-${r}`;
    $("quantityCardTitle").textContent = `#${cardNumber(card.id)} · ${rarityLabel(r)}`;
    const img = $("quantityCardImage");
    img.dataset.fallback = CARD_FALLBACK;
    img.src = cardImage(card.id);
    $("qtyOwned").textContent = `You own ${card.quantity}`;
    updateQty();
    $("inventoryView").hidden = true;
    $("quantityModal").hidden = false;
}

function updateQty() {
    $("quantityValue").textContent = state.qty;
    $("minusQty").disabled = state.qty <= 1;
    $("plusQty").disabled = state.qty >= (state.selected?.quantity || 1);
    $("confirmTransfer").textContent = `Send ${state.qty} card${state.qty > 1 ? "s" : ""}`;
}
$("minusQty").addEventListener("click", () => { if (state.qty > 1) { state.qty--; updateQty(); } });
$("plusQty").addEventListener("click", () => { if (state.qty < state.selected.quantity) { state.qty++; updateQty(); } });
$("cancelTransfer").addEventListener("click", showInventoryView);

$("confirmTransfer").addEventListener("click", async () => {
    if (state.transferring || !state.selected) return;
    const btn = $("confirmTransfer");
    state.transferring = true;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> Sending…`;
    try {
        await transferCard(state.selected, state.qty);
        closeSheet(sheet);
        toast(`Card sent to ${displayName(state.other)} 🎴`, { type: "success" });
    } catch (err) {
        console.error("Transfer failed:", err);
        toast(err.message || "Transfer failed. Please try again.", { type: "error" });
    } finally {
        state.transferring = false;
        btn.disabled = false;
        updateQty();
    }
});

async function transferCard(card, qty) {
    const me = state.me.uid;
    if (!Number.isInteger(qty) || qty < 1) throw new Error("Choose at least one card.");
    const cardKey = String(card.docId ?? card.id);
    const senderRef = doc(db, "users", me, "cards", cardKey);
    const receiverRef = doc(db, "users", otherUid, "cards", cardKey);
    const receiverUserRef = doc(db, "users", otherUid);
    const msgRef = doc(collection(db, "chats", state.chatId, "messages"));
    const chatRef = doc(db, "chats", state.chatId);
    const notifRef = doc(collection(db, "users", otherUid, "notifications"));

    await runTransaction(db, async (tx) => {
        const [recvUser, sendSnap, recvSnap] = await Promise.all([
            tx.get(receiverUserRef), tx.get(senderRef), tx.get(receiverRef)
        ]);
        if (!recvUser.exists()) throw new Error("This member's account no longer exists.");
        if (!sendSnap.exists()) throw new Error("You no longer own this card.");
        const s = sendSnap.data();
        if (s.id === undefined || !s.rarity) throw new Error("This card's record is damaged.");
        if ((s.quantity ?? 0) < qty) throw new Error("You don't have enough of this card.");

        const left = s.quantity - qty;
        if (left <= 0) tx.delete(senderRef);
        else tx.update(senderRef, { quantity: left });

        if (recvSnap.exists()) {
            tx.update(receiverRef, {
                quantity: (recvSnap.data().quantity || 0) + qty,
                lastTransferredAt: serverTimestamp(),
                ownerHistory: arrayUnion(otherUid)
            });
        } else {
            tx.set(receiverRef, {
                id: s.id, rarity: s.rarity, quantity: qty,
                ownerHistory: [me, otherUid],
                acquiredAt: serverTimestamp(), lastTransferredAt: serverTimestamp()
            });
        }
        tx.set(msgRef, {
            senderId: me, receiverId: otherUid, type: "card",
            cardId: s.id, rarity: s.rarity, quantity: qty, timestamp: serverTimestamp()
        });
        tx.set(chatRef, {
            lastMessage: `Sent ${qty}× Card #${cardNumber(s.id)}`, lastSenderId: me,
            timestamp: serverTimestamp(), participants: [me, otherUid]
        }, { merge: true });
        tx.set(notifRef, {
            senderId: me, text: `Sent you ${qty}× ${rarityLabel(s.rarity)} Card #${cardNumber(s.id)}`,
            seen: false, createdAt: serverTimestamp()
        });
    });
}
