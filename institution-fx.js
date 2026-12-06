// =====================================================================
// UrjaRise Institution: shared visual effects
//   confetti()                    fire-coloured confetti burst (canvas)
//   enableTilt()                  3D tilt for any [data-tilt] element
//   spawnEmbers(el, n)            rising embers in a background layer
//   followSpot(el)                soft light that follows the pointer
// Everything respects "reduce motion".
// =====================================================================
export const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;

const COLORS = ["#ff4d1c", "#ff7a18", "#ffb21b", "#ffe17a", "#ffffff", "#6b8cff", "#ff2d6f"];

export function confetti({ count = 140, origin = { x: 0.5, y: 0.35 } } = {}) {
    if (reduceMotion) return;
    const c = document.createElement("canvas");
    c.className = "fx-confetti";
    Object.assign(c.style, { position: "fixed", inset: "0", width: "100%", height: "100%", pointerEvents: "none", zIndex: "999" });
    document.body.appendChild(c);
    const ctx = c.getContext("2d");
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    ctx.scale(dpr, dpr);
    const ox = innerWidth * origin.x, oy = innerHeight * origin.y;
    const parts = Array.from({ length: count }, () => {
        const a = Math.random() * Math.PI * 2, v = 6 + Math.random() * 9;
        return {
            x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 6,
            w: 6 + Math.random() * 6, h: 8 + Math.random() * 10,
            r: Math.random() * Math.PI, vr: (Math.random() - .5) * .35,
            c: COLORS[(Math.random() * COLORS.length) | 0], shape: Math.random() < .25 ? "circle" : "rect"
        };
    });
    const start = performance.now();
    (function frame(t) {
        const age = t - start;
        ctx.clearRect(0, 0, innerWidth, innerHeight);
        parts.forEach((p) => {
            p.vy += 0.28; p.vx *= 0.985; p.vy *= 0.985;
            p.x += p.vx; p.y += p.vy; p.r += p.vr;
            ctx.save();
            ctx.globalAlpha = Math.max(0, 1 - age / 2600);
            ctx.translate(p.x, p.y); ctx.rotate(p.r);
            ctx.fillStyle = p.c;
            if (p.shape === "circle") { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
            else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 2);
            ctx.restore();
        });
        if (age < 2700) requestAnimationFrame(frame); else c.remove();
    })(start);
}

export function enableTilt(root = document) {
    if (!finePointer || reduceMotion) return;
    let active = null;
    root.addEventListener("pointermove", (e) => {
        const el = e.target.closest?.("[data-tilt]");
        if (active && active !== el) { active.style.transform = ""; active.classList.remove("tilting"); }
        active = el;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        const k = el.dataset.tilt === "soft" ? 4 : 9;
        el.classList.add("tilting");
        el.style.transform = `perspective(1000px) rotateX(${-y * k}deg) rotateY(${x * k}deg) translateY(-4px)`;
        el.style.setProperty("--mx", `${(x + 0.5) * 100}%`);
        el.style.setProperty("--my", `${(y + 0.5) * 100}%`);
    }, { passive: true });
    document.addEventListener("pointerleave", () => { if (active) { active.style.transform = ""; active.classList.remove("tilting"); } });
}

export function spawnEmbers(box, n) {
    if (!box || reduceMotion) return;
    const count = n ?? (innerWidth < 700 ? 14 : 28);
    for (let i = 0; i < count; i++) {
        const e = document.createElement("i");
        e.style.left = `${Math.random() * 100}%`;
        e.style.setProperty("--s", `${3 + Math.random() * 5}px`);
        e.style.setProperty("--d", `${9 + Math.random() * 12}s`);
        e.style.setProperty("--x", `${(Math.random() - 0.5) * 140}px`);
        e.style.animationDelay = `-${Math.random() * 20}s`;
        box.appendChild(e);
    }
}

export function followSpot(el) {
    if (!el || !finePointer || reduceMotion) return;
    addEventListener("pointermove", (e) => {
        el.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
        el.style.opacity = "1";
    }, { passive: true });
}
