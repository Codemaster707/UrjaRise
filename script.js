// UrjaRise — Landing page interactions
import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { createMascot } from "./institution-mascot.js";

// Signed in? Keep the landing page, but make every entry point one tap away.
// (Before, signed-in users were sent straight to feed.html, so they could never
// reach the Institution side from here.)
let signedIn = false;
onAuthStateChanged(auth, (user) => {
    signedIn = !!user;
    const login = document.getElementById("navLogin");
    if (user && login) { login.textContent = "Open app"; login.href = "feed.html"; }
    const ind = document.getElementById("joinIndividual");
    if (ind) {
        ind.href = user ? "feed.html" : "auth.html";
        document.getElementById("joinIndividualLabel").innerHTML = user
            ? `Open my UrjaRise <i class="fas fa-arrow-right"></i>`
            : `Continue as Individual <i class="fas fa-arrow-right"></i>`;
    }
});

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
const esc = (v) => String(v ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));

$("#year").textContent = new Date().getFullYear();

/* ---------- Card image fallback (flame art if a card image is missing) ---------- */
const CARD_FALLBACK = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 160'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#2b241f'/><stop offset='1' stop-color='#120f0d'/></linearGradient><radialGradient id='r' cx='.5' cy='.45' r='.5'><stop offset='0' stop-color='#ff7a18' stop-opacity='.45'/><stop offset='1' stop-color='#ff7a18' stop-opacity='0'/></radialGradient><linearGradient id='f' x1='0' y1='1' x2='0' y2='0'><stop offset='0' stop-color='#ff4d1c'/><stop offset='1' stop-color='#ffb41b'/></linearGradient></defs><rect width='120' height='160' fill='url(#g)'/><circle cx='60' cy='72' r='54' fill='url(#r)'/><path d='M60 40c4 14 20 22 20 40a20 20 0 0 1-40 0c0-9 5-15 9-19 1 6 4 9 7 10-2-12 0-22 4-31z' fill='url(#f)'/><text x='60' y='136' text-anchor='middle' font-family='Arial,sans-serif' font-size='10' font-weight='700' letter-spacing='2' fill='rgba(255,255,255,.45)'>URJARISE</text></svg>");
document.addEventListener("error", (e) => {
    const img = e.target;
    if (img?.tagName === "IMG" && img.hasAttribute("data-fallback") && img.src !== CARD_FALLBACK) img.src = CARD_FALLBACK;
}, true);
// Images that already failed before this script loaded
$$("img[data-fallback]").forEach((img) => { if (img.complete && img.naturalWidth === 0) img.src = CARD_FALLBACK; });

/* ---------- Header & mobile menu ---------- */
const header = $("#siteHeader");
const onScroll = () => header.classList.toggle("is-scrolled", scrollY > 10);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

const menuBtn = $("#menuBtn");
const navLinks = $("#navLinks");
menuBtn.addEventListener("click", () => {
    const open = !navLinks.classList.contains("open");
    navLinks.classList.toggle("open", open);
    menuBtn.setAttribute("aria-expanded", String(open));
});
navLinks.addEventListener("click", (e) => {
    if (e.target.closest("a")) { navLinks.classList.remove("open"); menuBtn.setAttribute("aria-expanded", "false"); }
});

/* ---------- Scroll reveal ---------- */
const revealObs = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const el = en.target;
        const siblings = $$(".reveal", el.parentElement);
        el.style.transitionDelay = `${Math.min(siblings.indexOf(el), 4) * 90}ms`;
        el.classList.add("in");
        revealObs.unobserve(el);
    });
}, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
$$(".reveal").forEach((el) => revealObs.observe(el));

/* ---------- Cursor glow ---------- */
const glow = $("#cursorGlow");
if (finePointer && !reduceMotion) {
    addEventListener("pointermove", (e) => {
        glow.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    }, { passive: true });
}

/* ---------- Hero 3D parallax ---------- */
const stage = $("#stage");
$$(".layer", stage).forEach((l) => { l.style.transform = `translateZ(${l.dataset.depth || 0}px)`; });

let targetX = 0, targetY = 0, curX = 0, curY = 0;
if (finePointer) {
    addEventListener("pointermove", (e) => {
        targetX = (e.clientX / innerWidth) * 2 - 1;
        targetY = (e.clientY / innerHeight) * 2 - 1;
    }, { passive: true });
}
function animateStage(t) {
    if (!finePointer) { // phones: gentle automatic sway
        targetX = Math.sin(t / 2400) * 0.6;
        targetY = Math.cos(t / 3100) * 0.4;
    }
    curX += (targetX - curX) * 0.06;
    curY += (targetY - curY) * 0.06;
    stage.style.setProperty("--ry", `${-14 + curX * 18}deg`);
    stage.style.setProperty("--rx", `${6 - curY * 10}deg`);
    requestAnimationFrame(animateStage);
}
if (!reduceMotion) { stage.style.transition = "none"; requestAnimationFrame(animateStage); }

/* ---------- Live phone feed ---------- */
const PHONE_POSTS = [
    { i: "MI", c: "a3", n: "Meera", tag: "t-study", tl: "📚 Study", text: "Revised 3 chapters of Operations Management. Flashcards done ✅" },
    { i: "AR", c: "a1", n: "Ananya", tag: "t-coding", tl: "💻 Coding", text: "Shipped login + profile pages for my side project 🚀" },
    { i: "RK", c: "a2", n: "Rohit", tag: "t-fitness", tl: "💪 Fitness", text: "100 push-ups, split through the day. Day 30!" },
    { i: "DJ", c: "a3", n: "Dev", tag: "t-study", tl: "📚 Study", text: "2 hours of deep work, phone in another room 📵" }
];
let phoneIdx = 0;
let phonePoints = 248;
const phFeed = $("#phFeed");
function pushPhonePost() {
    const p = PHONE_POSTS[phoneIdx++ % PHONE_POSTS.length];
    const el = document.createElement("div");
    el.className = "ph-post";
    el.innerHTML = `
        <div class="ph-post-head"><span class="ph-av ${p.c}">${p.i}</span><div><b>${esc(p.n)}</b><small>Just now</small></div></div>
        <span class="ph-tag ${p.tag}">${p.tl}</span>
        <p>${esc(p.text)}</p>
        <div class="ph-post-foot"><span class="ph-fire">🔥</span> ${Math.floor(Math.random() * 30) + 3} respect <span class="ph-c"><i class="far fa-comment"></i> ${Math.floor(Math.random() * 9)}</span></div>`;
    phFeed.prepend(el);
    while (phFeed.children.length > 3) phFeed.lastElementChild.remove();
    phonePoints += 8;
    $("#phPoints").textContent = phonePoints;
}
if (!reduceMotion) setInterval(pushPhonePost, 4200);

/* ---------- Tilt cards ---------- */
if (finePointer && !reduceMotion) {
    $$(".tilt").forEach((el) => {
        el.addEventListener("pointermove", (e) => {
            const r = el.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width;
            const y = (e.clientY - r.top) / r.height;
            el.classList.add("is-tilting");
            el.style.setProperty("--ty", `${(x - 0.5) * 10}deg`);
            el.style.setProperty("--tx", `${(0.5 - y) * 10}deg`);
            el.style.setProperty("--gx", `${x * 100}%`);
            el.style.setProperty("--gy", `${y * 100}%`);
        });
        el.addEventListener("pointerleave", () => {
            el.classList.remove("is-tilting");
            el.style.setProperty("--tx", "0deg");
            el.style.setProperty("--ty", "0deg");
        });
    });
}

/* ---------- Mini heatmap (streak tile) ---------- */
const heat = $("#miniHeat");
const pattern = [1,1,0,1,1,1,1, 1,1,1,1,0,1,1, 1,1,1,1,1,1,1, 1,1,1,1,1,0,0];
heat.innerHTML = pattern.map(() => "<i></i>").join("");
const heatCells = $$("i", heat);
let heatStep = 0;
function stepHeat() {
    heatCells.forEach((c, i) => c.classList.toggle("on", pattern[i] === 1 && i <= heatStep));
    heatStep = heatStep >= pattern.length + 6 ? 0 : heatStep + 1;
}
stepHeat();
if (!reduceMotion) setInterval(stepHeat, 260); else heatCells.forEach((c, i) => c.classList.toggle("on", pattern[i] === 1));

/* ---------- Hold-to-respect demo ---------- */
const holdBtn = $("#holdBtn");
let holdTimer = null;
let respected = false;
holdBtn.addEventListener("contextmenu", (e) => e.preventDefault());
holdBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (respected) { $("#holdHint").textContent = "Respect given 🔥 — that's how it works!"; return; }
    holdBtn.classList.add("holding");
    $("#holdHint").textContent = "Keep holding…";
    holdTimer = setTimeout(() => {
        holdTimer = null;
        respected = true;
        holdBtn.classList.remove("holding");
        holdBtn.classList.add("done");
        $("#holdCount").textContent = "24";
        $("#holdHint").textContent = "Respect given! 🎉";
        navigator.vibrate?.(30);
        burst(holdBtn);
    }, 1000);
});
const cancelHold = () => {
    if (!holdTimer) return;
    clearTimeout(holdTimer);
    holdTimer = null;
    holdBtn.classList.remove("holding");
    $("#holdHint").textContent = "Hold a little longer — 1 second";
};
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => holdBtn.addEventListener(ev, cancelHold));

function burst(anchor) {
    const r = anchor.getBoundingClientRect();
    for (let i = 0; i < 12; i++) {
        const s = document.createElement("span");
        s.className = "burst";
        s.textContent = ["🔥", "✨", "⚡"][i % 3];
        const a = (Math.PI * 2 * i) / 12;
        s.style.left = `${r.left + r.width / 2 - 10}px`;
        s.style.top = `${r.top + r.height / 2 - 12}px`;
        s.style.position = "fixed";
        s.style.zIndex = "400";
        s.style.setProperty("--dx", `${Math.cos(a) * 90}px`);
        s.style.setProperty("--dy", `${Math.sin(a) * 90}px`);
        document.body.appendChild(s);
        setTimeout(() => s.remove(), 900);
    }
}

/* ---------- Sample pack ---------- */
const ODDS = [["common", 0.45], ["uncommon", 0.25], ["rare", 0.16], ["epic", 0.09], ["legendary", 0.04], ["mythic", 0.01]];
const RANGES = { common: [1, 30], uncommon: [31, 50], rare: [51, 70], epic: [71, 80], legendary: [81, 86], mythic: [87, 90] };
let catalogByRarity = null;
import("./cards-catalog.js").then((m) => {
    const list = Array.isArray(m.FULL_CARD_CATALOG) ? m.FULL_CARD_CATALOG : [];
    if (!list.length) return;
    catalogByRarity = {};
    for (const c of list) {
        const k = String(c.rarity || "common").toLowerCase().replace("mythical", "mythic");
        (catalogByRarity[k] ||= []).push(Number(String(c.id).replace(/\D/g, "")));
    }
}).catch(() => { /* catalog is optional on the landing page */ });

function rollCard() {
    let x = Math.random();
    let rarity = "common";
    for (const [k, p] of ODDS) { if (x < p) { rarity = k; break; } x -= p; }
    const pool = catalogByRarity?.[rarity];
    const [a, b] = RANGES[rarity];
    const id = pool?.length ? pool[Math.floor(Math.random() * pool.length)] : a + Math.floor(Math.random() * (b - a + 1));
    return { id, rarity };
}

const packOverlay = $("#packOverlay");
$("#samplePackBtn").addEventListener("click", () => {
    const cards = [rollCard(), rollCard(), rollCard()];
    $("#packCards").innerHTML = cards.map((c, i) => `
        <div class="flip rar-${c.rarity}" style="animation-delay:${i * 120}ms" role="button" tabindex="0" aria-label="Flip card">
            <div class="flip-inner">
                <div class="flip-face flip-back">⚡</div>
                <div class="flip-face flip-front">
                    <img src="card/card${c.id}A.jpg" alt="Card #${c.id}" data-fallback>
                    <b>#${c.id}</b>
                    <span>${c.rarity.toUpperCase()}</span>
                </div>
            </div>
        </div>`).join("");
    packOverlay.hidden = false;
    document.body.style.overflow = "hidden";
});
$("#packCards").addEventListener("click", (e) => {
    const f = e.target.closest(".flip");
    if (f && !f.classList.contains("is-flipped")) {
        f.classList.add("is-flipped");
        if (["epic", "legendary", "mythic"].some((r) => f.classList.contains(`rar-${r}`))) setTimeout(() => burst(f), 350);
    }
});
$("#packCards").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") e.target.closest(".flip")?.click(); });
const closePack = () => { packOverlay.hidden = true; document.body.style.overflow = ""; };
$("#packClose").addEventListener("click", closePack);
packOverlay.addEventListener("click", (e) => { if (e.target === packOverlay) closePack(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !packOverlay.hidden) closePack(); });

/* ---------- Try it: streak simulator ---------- */
let simDay = 0;
const MSGS = [
    "Day 0 — every streak starts here.",
    "Day 1 — the hardest one is done. 🌱",
    "Day 2 — showing up again. That's the habit forming.",
    "Day 3 — 3 in a row! Your first milestone. 🎯",
    "Day 4 — momentum is building.",
    "Day 5 — your friends are noticing. 👀",
    "Day 6 — one more for a full week…",
    "Day 7 — a full week! 🏆 Imagine where 30 days takes you."
];
const logBtn = $("#logDemoBtn");
logBtn.addEventListener("click", () => {
    if (simDay >= 7) {
        simDay = 0;
        $$("#tryWeek span").forEach((s) => s.classList.remove("on"));
        $$("#tower .tblock").forEach((b) => b.remove());
        $("#tryPoints").textContent = "0";
        update();
        logBtn.querySelector("span").innerHTML = `<i class="fas fa-plus"></i> Log today's progress`;
        return;
    }
    simDay++;
    $$("#tryWeek span")[simDay - 1].classList.add("on");
    addBlock(simDay - 1);
    countTo($("#tryPoints"), (simDay - 1) * 8, simDay * 8);
    update();
    if (simDay === 7) {
        burst($("#tryFlame"));
        logBtn.querySelector("span").innerHTML = `<i class="fas fa-rotate-left"></i> Start over`;
    }
});
function update() {
    $("#tryStreak").textContent = simDay;
    const cnt = $(".tower-count");
    cnt.classList.remove("bump"); void cnt.offsetWidth; cnt.classList.add("bump");
    $("#towerFlame").style.setProperty("--n", simDay);
    $("#tryMsg").innerHTML = simDay === 7
        ? `${MSGS[7]} <a href="auth.html" style="color:#ffb347;text-decoration:underline">Make it real →</a>`
        : MSGS[simDay];
}
function addBlock(n) {
    const el = document.createElement("div");
    el.className = "tblock";
    el.style.setProperty("--n", n);
    const c1 = `hsl(${20 + n * 4} 95% 56%)`, c2 = `hsl(${14 + n * 3} 90% 42%)`, c3 = `hsl(${34 + n * 3} 100% 72%)`;
    el.innerHTML = `<div class="box3d" style="--c1:${c1};--c2:${c2};--c3:${c3}"><i class="bf"></i><i class="bk"></i><i class="br"></i><i class="bl"></i><i class="bt"></i><i class="bb"></i></div>`;
    $("#tower").appendChild(el);
}
function countTo(el, from, to) {
    const start = performance.now();
    const tick = (t) => {
        const k = Math.min(1, (t - start) / 500);
        el.textContent = Math.round(from + (to - from) * k);
        if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

/* ---------- Example feed (clearly labelled examples, not real users) ---------- */
const EXAMPLES = [
    { n: "Ananya", h: "@ananya.codes", g: "linear-gradient(135deg,#60a5fa,#2563eb)", tag: "💻 Coding", streak: 34, text: "Finally understood recursion by drawing the call stack on paper. 34 days of DSA and it's clicking.", r: 41, c: 6 },
    { n: "Rohit", h: "@rohit.runs", g: "linear-gradient(135deg,#a3e635,#16a34a)", tag: "💪 Fitness", streak: 89, text: "5 km before college. Didn't feel like it at all — went anyway. That's the whole secret.", r: 63, c: 9 },
    { n: "Meera", h: "@meera.reads", g: "linear-gradient(135deg,#f472b6,#db2777)", tag: "📖 Reading", streak: 21, text: "Finished 'Atomic Habits'. Habit stacking: reading right after my morning chai ☕", r: 28, c: 4 },
    { n: "Kabir", h: "@kabir.builds", g: "linear-gradient(135deg,#fbbf24,#ea580c)", tag: "🎯 Goals", streak: 104, text: "Launched my first website today. Not perfect, but shipped. Day 104 of showing up.", r: 87, c: 15 },
    { n: "Priya", h: "@priya.studies", g: "linear-gradient(135deg,#c084fc,#7c3aed)", tag: "📚 Study", streak: 56, text: "3 hours of focused study, no phone. Consistency beats motivation every single time.", r: 52, c: 7 },
    { n: "Sneha", h: "@sneha.sketches", g: "linear-gradient(135deg,#2dd4bf,#0f766e)", tag: "🎨 Creative", streak: 61, text: "61 days of sketching. Everything now looks like a shape, a texture, a composition.", r: 35, c: 3 }
];
$("#exampleFeed").innerHTML = EXAMPLES.map((p) => `
    <article class="ex-post tilt reveal">
        <div class="ex-head">
            <span class="ex-av" style="background:${p.g}">${esc(p.n.slice(0, 2).toUpperCase())}</span>
            <div><b>${esc(p.n)}</b><small>${esc(p.h)} · 🔥 ${p.streak} days</small></div>
        </div>
        <span class="ex-tag">${p.tag}</span>
        <p>${esc(p.text)}</p>
        <div class="ex-foot"><span>🔥 ${p.r} respect</span><span><i class="far fa-comment"></i> ${p.c}</span></div>
    </article>`).join("");
$$("#exampleFeed .reveal").forEach((el) => revealObs.observe(el));
if (finePointer && !reduceMotion) {
    $$("#exampleFeed .tilt").forEach((el) => {
        el.addEventListener("pointermove", (e) => {
            const r = el.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
            el.classList.add("is-tilting");
            el.style.setProperty("--ty", `${(x - 0.5) * 8}deg`);
            el.style.setProperty("--tx", `${(0.5 - y) * 8}deg`);
            el.style.setProperty("--gx", `${x * 100}%`);
            el.style.setProperty("--gy", `${y * 100}%`);
        });
        el.addEventListener("pointerleave", () => { el.classList.remove("is-tilting"); el.style.setProperty("--tx", "0deg"); el.style.setProperty("--ty", "0deg"); });
    });
}

/* ---------- Pulse the hero CTA after a moment ---------- */
setTimeout(() => $("#startBtn").classList.add("pulse"), 2500);


/* =====================================================================
   3D COMPONENTS (round 2)
   ===================================================================== */

/* ---------- Intro ---------- */
const intro = $("#intro");
let introSeen = false;
try { introSeen = sessionStorage.getItem("urjaIntro") === "1"; } catch { /* private mode */ }
if (reduceMotion || introSeen) {
    intro.classList.add("skip");
} else {
    try { sessionStorage.setItem("urjaIntro", "1"); } catch { /* ignore */ }
    document.documentElement.style.setProperty("--base", "1.15s");
    setTimeout(() => intro.classList.add("done"), 1150);
    setTimeout(() => intro.remove(), 1900);
}

/* ---------- 3D word-by-word title ---------- */
(() => {
    const title = $(".hero-title");
    const parts = [];
    title.childNodes.forEach((n) => {
        if (n.nodeType === 3) n.textContent.split(/\s+/).filter(Boolean).forEach((w) => parts.push({ w }));
        else if (n.tagName === "BR") parts.push({ br: true });
        else n.textContent.split(/\s+/).filter(Boolean).forEach((w) => parts.push({ w, grad: true }));
    });
    let i = 0;
    title.innerHTML = parts.map((p) => p.br ? "<br>" :
        `<span class="w"><span class="wi${p.grad ? " grad" : ""}" style="--i:${i++}">${esc(p.w)}</span></span>`).join(" ");
})();

/* ---------- Scroll progress ---------- */
const progress = $("#scrollProgress");
const setProgress = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    progress.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
};
addEventListener("scroll", setProgress, { passive: true });
setProgress();

/* ---------- Magnetic CTA buttons ---------- */
if (finePointer && !reduceMotion) {
    $$(".magnetic").forEach((b) => {
        b.addEventListener("pointermove", (e) => {
            const r = b.getBoundingClientRect();
            const x = e.clientX - r.left - r.width / 2;
            const y = e.clientY - r.top - r.height / 2;
            b.style.transform = `translate(${x * 0.22}px, ${y * 0.32}px) rotateX(${-y * 0.12}deg) rotateY(${x * 0.06}deg)`;
        });
        b.addEventListener("pointerleave", () => { b.style.transform = ""; });
    });
}

/* Run an animation loop only while its element is on screen */
function whileVisible(el, fn) {
    let on = false, raf = 0;
    const tick = () => { fn(); raf = requestAnimationFrame(tick); };
    new IntersectionObserver(([en]) => {
        if (en.isIntersecting && !on) { on = true; raf = requestAnimationFrame(tick); }
        else if (!en.isIntersecting && on) { on = false; cancelAnimationFrame(raf); }
    }, { rootMargin: "100px" }).observe(el);
}

/* ---------- Draggable category cube ---------- */
(() => {
    const scene = $("#cubeScene");
    const cube = $("#cube");
    const chips = $$("#buildChips button");
    const FACES = { front: [0, 0], right: [0, -90], back: [0, -180], left: [0, 90], top: [-90, 0], bottom: [90, 0] };
    const AUTO = reduceMotion ? 0 : 0.22;
    let rx = -20, ry = -28, vx = 0, vy = AUTO;
    let dragging = false, lx = 0, ly = 0, target = null, holdUntil = 0;

    scene.addEventListener("pointerdown", (e) => {
        dragging = true; target = null;
        lx = e.clientX; ly = e.clientY;
        scene.setPointerCapture(e.pointerId);
    });
    scene.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        ry += dx * 0.45; rx -= dy * 0.45;
        rx = Math.max(-100, Math.min(100, rx));
        vy = dx * 0.45; vx = -dy * 0.45;
    });
    const end = () => { dragging = false; };
    scene.addEventListener("pointerup", end);
    scene.addEventListener("pointercancel", end);

    chips.forEach((c) => c.addEventListener("click", () => {
        const [tx, tyBase] = FACES[c.dataset.face];
        const ty = tyBase + 360 * Math.round((ry - tyBase) / 360);
        target = [tx, ty];
        holdUntil = performance.now() + 2600;
        chips.forEach((x) => x.classList.toggle("on", x === c));
    }));

    function facing() {
        if (rx < -45) return "top";
        if (rx > 45) return "bottom";
        const n = (((-ry) % 360) + 360) % 360;
        return ["front", "right", "back", "left"][Math.round(n / 90) % 4];
    }

    let lastFace = "front";
    const render = () => {
        if (target) {
            rx += (target[0] - rx) * 0.09;
            ry += (target[1] - ry) * 0.09;
            if (performance.now() > holdUntil) { target = null; vx = 0; vy = 0; }
        } else if (!dragging) {
            ry += vy; rx += vx;
            vy += (AUTO - vy) * 0.02;
            vx *= 0.94;
            rx += (-20 - rx) * 0.012;
        }
        cube.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
        if (!target) {
            const f = facing();
            if (f !== lastFace) { lastFace = f; chips.forEach((x) => x.classList.toggle("on", x.dataset.face === f)); }
        }
    };
    render();
    whileVisible(scene, render);
})();

/* ---------- 3D card vault carousel ---------- */
(() => {
    const carousel = $("#carousel");
    const ring = $("#ring");
    const CARDS = [
        [84, "mythic"], [75, "epic"], [42, "rare"], [12, "common"], [83, "legendary"],
        [55, "uncommon"], [77, "epic"], [88, "mythic"], [38, "rare"], [7, "common"]
    ];
    const step = 360 / CARDS.length;
    ring.innerHTML = CARDS.map(([id, r], i) => `
        <div class="vcard rar-${r}" style="transform: rotateY(${i * step}deg) translateZ(var(--rad))">
            <div class="vcard-face vcard-front">
                <img src="card/card${id}A.jpg" alt="" data-fallback draggable="false">
                <span>${r.toUpperCase()}</span>
            </div>
            <div class="vcard-face vcard-back">⚡</div>
        </div>`).join("");

    const AUTO = reduceMotion ? 0 : 0.16;
    let ang = 0, vel = AUTO, dragging = false, lx = 0;
    carousel.addEventListener("pointerdown", (e) => { dragging = true; lx = e.clientX; carousel.setPointerCapture(e.pointerId); });
    carousel.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - lx; lx = e.clientX;
        ang += dx * 0.35; vel = dx * 0.35;
    });
    const end = () => { dragging = false; };
    carousel.addEventListener("pointerup", end);
    carousel.addEventListener("pointercancel", end);

    let tiltX = 0, tTiltX = 0;
    if (finePointer) carousel.addEventListener("pointermove", (e) => {
        const r = carousel.getBoundingClientRect();
        tTiltX = ((e.clientY - r.top) / r.height - 0.5) * -10;
    });
    const render = () => {
        if (!dragging) { ang += vel; vel += (AUTO - vel) * 0.03; }
        tiltX += (tTiltX - tiltX) * 0.06;
        ring.style.transform = `translateZ(calc(var(--rad) * -0.55)) rotateX(${-8 + tiltX}deg) rotateY(${ang}deg)`;
    };
    render();
    whileVisible(carousel, render);
})();


/* =====================================================================
   JOIN CHOOSER: Individual or Institution
   Every "Start Rising" / "Get started" button opens it.
   ===================================================================== */
(() => {
    const overlay = $("#joinOverlay");
    if (!overlay) return;
    const open = () => {
        overlay.hidden = false;
        document.body.style.overflow = "hidden";
        requestAnimationFrame(() => overlay.classList.add("is-open"));
        setTimeout(() => $(".join-card", overlay)?.focus(), 50);
    };
    const close = () => {
        overlay.classList.remove("is-open");
        document.body.style.overflow = "";
        setTimeout(() => { overlay.hidden = true; }, 280);
    };
    document.addEventListener("click", (e) => {
        const a = e.target.closest('a[href="auth.html"]');
        if (!a || a.id === "navLogin" || overlay.contains(a)) return;
        e.preventDefault();
        if (!packOverlay.hidden) closePack();
        open();
    });
    $("#joinClose").addEventListener("click", close);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && !overlay.hidden) close(); });
    if (location.hash === "#join") open();

    // 3D tilt on the two choices
    if (finePointer && !reduceMotion) {
        $$(".join-card", overlay).forEach((c) => {
            c.addEventListener("pointermove", (e) => {
                const r = c.getBoundingClientRect();
                const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
                c.style.transform = `perspective(900px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg) translateY(-6px)`;
            });
            c.addEventListener("pointerleave", () => { c.style.transform = ""; });
        });
    }
})();


/* =====================================================================
   INSTITUTIONAL MODEL: 3D campus tower, role explorer, Urja the guide
   ===================================================================== */
(() => {
    const section = $("#institutions");
    if (!section) return;

    const ROLES = {
        owner: {
            icon: "fa-crown", grad: "var(--gold)", title: "Owner", tag: "Creates & controls the institution",
            join: "<b>Creates the institution</b> (verified email) and gets both join codes.",
            can: [
                "Sees the full live dashboard: every student, streak and log",
                "Approves or declines teacher requests",
                "Changes or switches off the student and teacher codes",
                "Suspends or removes any member",
                "Posts announcements, nudges and praise",
                "Downloads CSV reports"
            ],
            cant: ["Can't be removed by anyone", "Can't see members' private individual UrjaRise"],
            say: "Owners build the campus! You create it, get two secret codes, and decide who's in. 👑"
        },
        teacher: {
            icon: "fa-chalkboard-user", grad: "var(--indigo)", title: "Teacher", tag: "Guides & motivates students",
            join: "Enters the <b>10-character teacher code</b>, then waits for the <b>owner's approval</b>.",
            can: [
                "Sees every student's streak, logs and last activity",
                "Gets a “needs a nudge” list of inactive students",
                "Sends nudges and praise in one tap",
                "Posts announcements to everyone or one class",
                "Shares the student code with their classes"
            ],
            cant: ["Can't see the teacher code", "Can't approve, suspend or remove people"],
            say: "Teachers are the coaches. They spot who's slipping and cheer who's rising. 🎓"
        },
        student: {
            icon: "fa-user-graduate", grad: "var(--grad)", title: "Student", tag: "Logs daily & rises",
            join: "Enters the <b>8-character student code</b> and gets in <b>instantly</b>.",
            can: [
                "Logs daily progress and builds a streak",
                "Unlocks streak badges: Spark, On Fire, Rocket…",
                "Climbs the institution and class leaderboard",
                "Cheers classmates' progress",
                "Gets announcements, nudges and shout-outs from teachers"
            ],
            cant: ["Can't change their own role or anyone's stats", "Can't see classmates' emails"],
            say: "Students like you log one small win a day, and watch the streak grow! 🔥"
        }
    };

    // Little "people" on the students floor
    const dots = section.querySelector(".im-dots");
    if (dots) dots.innerHTML = Array.from({ length: 24 }, (_, i) => `<em style="--d:${(i * 0.37) % 3}"></em>`).join("");

    const scene = $("#imScene");
    const roleBox = $("#imRole");
    let current = null, auto = true, timer = 0;

    // Urja explains the model
    let guide = null;
    try {
        guide = createMascot($("#imGuide"), { gear: "crown", onTap: () => { auto = false; select(next(current)); } });
        guide.setMood("happy");
    } catch (e) { console.warn("Mascot unavailable", e); }

    const order = ["owner", "teacher", "student"];
    const next = (r) => order[(order.indexOf(r) + 1) % order.length];

    function select(role, { speak = true } = {}) {
        current = role;
        const r = ROLES[role];
        scene.classList.add("has-active");
        $$(".im-floor", section).forEach((f) => f.classList.toggle("on", f.dataset.role === role));
        $$(".im-tag, .im-tab", section).forEach((t) => {
            t.classList.toggle("on", t.dataset.role === role);
            if (t.classList.contains("im-tab")) t.setAttribute("aria-selected", String(t.dataset.role === role));
        });
        roleBox.innerHTML = `
            <div class="im-role">
                <div class="im-role-head">
                    <span class="im-role-ico" style="background:${r.grad}"><i class="fas ${r.icon}"></i></span>
                    <div><h4>${r.title}</h4><small>${r.tag}</small></div>
                </div>
                <div class="im-join"><i class="fas fa-door-open"></i><span>${r.join}</span></div>
                <div class="im-lists">
                    <div class="im-can"><h5>Can do</h5><ul>${r.can.map((c) => `<li><i class="fas fa-check"></i>${esc(c)}</li>`).join("")}</ul></div>
                    <div class="im-cant"><h5>Protected</h5><ul>${r.cant.map((c) => `<li><i class="fas fa-lock"></i>${esc(c)}</li>`).join("")}</ul></div>
                </div>
            </div>`;
        if (guide) {
            guide.setMood(role === "student" ? "excited" : role === "owner" ? "proud" : "happy");
            if (speak) guide.say(r.say, { hold: 0 });
            guide.bounce?.("jump");
        }
    }

    const pick = (e) => {
        const b = e.target.closest("[data-role]");
        if (!b || !section.contains(b)) return;
        auto = false;
        clearInterval(timer);
        select(b.dataset.role);
    };
    section.addEventListener("click", pick);

    // Gentle sway of the tower with the pointer
    if (finePointer && !reduceMotion) {
        const stage = section.querySelector(".im-stage");
        stage.addEventListener("pointermove", (e) => {
            const r = stage.getBoundingClientRect();
            scene.style.setProperty("--tilt", `${((e.clientX - r.left) / r.width - 0.5) * 18}deg`);
        });
        stage.addEventListener("pointerleave", () => scene.style.setProperty("--tilt", "0deg"));
    }

    // Start when the section comes into view; auto-tour until the user taps
    let started = false;
    new IntersectionObserver(([en]) => {
        if (!en.isIntersecting || started) return;
        started = true;
        guide?.say("Hi! I'm Urja. Let me show you how an institution works on UrjaRise. 🏫", { hold: 0 });
        setTimeout(() => {
            if (!current) select("owner");
            if (!reduceMotion) timer = setInterval(() => { if (auto) select(next(current)); else clearInterval(timer); }, 6000);
        }, 2600);
    }, { threshold: 0.35 }).observe(section.querySelector(".im-explorer"));
    select("owner", { speak: false });

    // Journey line fills as it scrolls in
    const journey = $("#imJourney");
    new IntersectionObserver(([en]) => { if (en.isIntersecting) journey.classList.add("go"); }, { threshold: 0.4 }).observe(journey);

    // Only one FAQ open at a time
    $$(".im-faq details", section).forEach((d) => d.addEventListener("toggle", () => {
        if (d.open) $$(".im-faq details", section).forEach((o) => { if (o !== d) o.open = false; });
    }));
})();
