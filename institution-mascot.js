// =====================================================================
// URJA: the UrjaRise flame buddy (original SVG character, no images)
//   const urja = createMascot(hostEl, { gear: "cap" | "glasses" | "crown", onTap })
//   urja.setMood("happy" | "excited" | "sleepy" | "worried" | "proud")
//   urja.say("Hello!")       speech bubble with a typing effect
//   urja.celebrate()         jump + sparkle burst
// Eyes follow the pointer, it blinks, floats, and reacts when tapped.
// =====================================================================
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
let uid = 0;

const MOUTHS = {
    happy:   { d: "M66 127 Q80 141 94 127", fill: "none" },
    proud:   { d: "M64 125 Q80 143 96 125", fill: "none" },
    excited: { d: "M65 124 Q80 150 95 124 Z", fill: "#7a1d0a" },
    sleepy:  { d: "M72 132 Q80 128 88 132", fill: "none" },
    worried: { d: "M69 135 Q80 125 91 135", fill: "none" }
};

function gearSVG(gear, id) {
    if (gear === "cap") return `
        <g class="m-gear m-cap">
            <path d="M80 16 L122 31 L80 46 L38 31 Z" fill="#2a1d4f"/>
            <path d="M58 37 L58 49 Q80 60 102 49 L102 37 L80 46 Z" fill="#3b2a6b"/>
            <line x1="118" y1="32" x2="118" y2="50" stroke="url(#gold${id})" stroke-width="2.4"/>
            <circle cx="118" cy="53" r="4.2" fill="url(#gold${id})" class="m-tassel"/>
        </g>`;
    if (gear === "glasses") return `
        <g class="m-gear m-glasses" fill="none" stroke="#2a1d4f" stroke-width="3.4">
            <circle cx="62" cy="106" r="15"/><circle cx="98" cy="106" r="15"/>
            <path d="M77 104 Q80 100 83 104"/>
            <path d="M47 102 L36 96"/><path d="M113 102 L124 96"/>
        </g>`;
    if (gear === "crown") return `
        <g class="m-gear m-crown">
            <path d="M54 44 L58 18 L70 34 L80 12 L90 34 L102 18 L106 44 Z" fill="url(#gold${id})" stroke="#c98500" stroke-width="2" stroke-linejoin="round"/>
            <circle cx="80" cy="30" r="3.4" fill="#ff3d6e"/><circle cx="64" cy="35" r="2.6" fill="#3bd1ff"/><circle cx="96" cy="35" r="2.6" fill="#3bd1ff"/>
        </g>`;
    return "";
}

export function createMascot(host, { gear = "", onTap = null, label = "Urja, your UrjaRise buddy" } = {}) {
    const id = ++uid;
    host.classList.add("urja");
    host.innerHTML = `
        <div class="urja-bubble" role="status" aria-live="polite"><span class="urja-text"></span></div>
        <button class="urja-stage" type="button" aria-label="${label}. Tap me!">
            <svg viewBox="0 0 160 180" class="urja-svg" aria-hidden="true">
                <defs>
                    <linearGradient id="body${id}" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stop-color="#ffc93c"/><stop offset=".45" stop-color="#ff8a1f"/><stop offset="1" stop-color="#ff3d1c"/>
                    </linearGradient>
                    <linearGradient id="core${id}" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stop-color="#fff6c7"/><stop offset="1" stop-color="#ffb347"/>
                    </linearGradient>
                    <linearGradient id="gold${id}" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" stop-color="#fff0a8"/><stop offset=".5" stop-color="#ffcc33"/><stop offset="1" stop-color="#e29400"/>
                    </linearGradient>
                    <radialGradient id="glow${id}" cx=".5" cy=".55" r=".5">
                        <stop offset="0" stop-color="#ff8a1f" stop-opacity=".55"/><stop offset="1" stop-color="#ff8a1f" stop-opacity="0"/>
                    </radialGradient>
                </defs>
                <circle cx="80" cy="100" r="78" fill="url(#glow${id})" class="m-glow"/>
                <ellipse cx="80" cy="172" rx="38" ry="6" class="m-shadow"/>
                <g class="m-float">
                    <g class="m-arm m-arm-l"><path d="M34 118 Q16 112 14 94" stroke="#ff6a1f" stroke-width="9" stroke-linecap="round" fill="none"/><circle cx="14" cy="92" r="7" fill="#ffb347"/></g>
                    <g class="m-arm m-arm-r"><path d="M126 118 Q144 112 146 94" stroke="#ff6a1f" stroke-width="9" stroke-linecap="round" fill="none"/><circle cx="146" cy="92" r="7" fill="#ffb347"/></g>
                    <path class="m-flame" fill="url(#body${id})" d="M80 22 C96 50 138 66 134 114 C131 150 106 168 80 168 C54 168 29 150 26 114 C24 86 44 74 52 52 C60 66 66 70 70 62 C72 46 74 34 80 22 Z"/>
                    <path class="m-core" fill="url(#core${id})" opacity=".9" d="M80 92 C90 108 108 116 106 136 C104 152 94 160 80 160 C66 160 56 152 54 136 C52 120 66 116 70 104 C74 112 78 108 80 92 Z"/>
                    <g class="m-face">
                        <ellipse cx="62" cy="106" rx="11" ry="13" fill="#fff"/>
                        <ellipse cx="98" cy="106" rx="11" ry="13" fill="#fff"/>
                        <g class="m-pupils">
                            <circle cx="62" cy="108" r="6.5" fill="#2a1406"/><circle cx="98" cy="108" r="6.5" fill="#2a1406"/>
                            <circle cx="64.5" cy="105" r="2.2" fill="#fff"/><circle cx="100.5" cy="105" r="2.2" fill="#fff"/>
                        </g>
                        <g class="m-lids" fill="#ff8a1f">
                            <rect x="49" y="91" width="26" height="28" rx="12"/><rect x="85" y="91" width="26" height="28" rx="12"/>
                        </g>
                        <g class="m-brows" stroke="#7a2a0a" stroke-width="3" stroke-linecap="round">
                            <path d="M52 94 Q60 89 70 86"/><path d="M108 94 Q100 89 90 86"/>
                        </g>
                        <ellipse cx="50" cy="124" rx="7" ry="4.5" fill="#ff4f6d" opacity=".45"/>
                        <ellipse cx="110" cy="124" rx="7" ry="4.5" fill="#ff4f6d" opacity=".45"/>
                        <path class="m-mouth" d="${MOUTHS.happy.d}" stroke="#7a1d0a" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
                    </g>
                    ${gearSVG(gear, id)}
                    <g class="m-zzz" fill="#8a7cff" font-weight="800" font-family="Plus Jakarta Sans, sans-serif">
                        <text x="122" y="70" font-size="14">z</text><text x="132" y="54" font-size="18">z</text><text x="144" y="34" font-size="22">Z</text>
                    </g>
                </g>
            </svg>
            <span class="urja-sparks" aria-hidden="true"></span>
        </button>`;

    const stage = host.querySelector(".urja-stage");
    const svg = host.querySelector(".urja-svg");
    const pupils = host.querySelector(".m-pupils");
    const mouth = host.querySelector(".m-mouth");
    const bubble = host.querySelector(".urja-bubble");
    const text = host.querySelector(".urja-text");
    let mood = "happy";
    let typing = 0, hideTimer = 0;

    // Eyes follow the pointer
    if (!reduce) {
        addEventListener("pointermove", (e) => {
            const r = svg.getBoundingClientRect();
            if (!r.width) return;
            const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height * 0.6);
            const d = Math.hypot(dx, dy) || 1;
            const k = Math.min(1, d / 260) * 4.5;
            pupils.style.transform = `translate(${(dx / d) * k}px, ${(dy / d) * k}px)`;
        }, { passive: true });
    }

    // Natural blinking
    (function blink() {
        setTimeout(() => {
            if (mood !== "sleepy") {
                host.classList.add("blink");
                setTimeout(() => host.classList.remove("blink"), 150);
            }
            blink();
        }, 2400 + Math.random() * 3200);
    })();

    function setMood(m) {
        if (!MOUTHS[m]) m = "happy";
        mood = m;
        host.dataset.mood = m;
        mouth.setAttribute("d", MOUTHS[m].d);
        mouth.setAttribute("fill", MOUTHS[m].fill);
    }

    function say(msg, { hold = 6500 } = {}) {
        clearInterval(typing); clearTimeout(hideTimer);
        bubble.classList.add("show");
        if (reduce) { text.textContent = msg; }
        else {
            let i = 0;
            text.textContent = "";
            typing = setInterval(() => {
                text.textContent = msg.slice(0, ++i);
                if (i >= msg.length) clearInterval(typing);
            }, 16);
        }
        if (hold) hideTimer = setTimeout(() => bubble.classList.remove("show"), hold + msg.length * 16);
    }

    function sparks(n = 14) {
        const box = host.querySelector(".urja-sparks");
        for (let i = 0; i < n; i++) {
            const s = document.createElement("i");
            const a = (Math.PI * 2 * i) / n + Math.random() * .4;
            const dist = 60 + Math.random() * 50;
            s.textContent = ["✨", "🔥", "⚡", "⭐"][i % 4];
            s.style.setProperty("--dx", `${Math.cos(a) * dist}px`);
            s.style.setProperty("--dy", `${Math.sin(a) * dist - 20}px`);
            box.appendChild(s);
            setTimeout(() => s.remove(), 900);
        }
    }

    function bounce(cls = "jump") {
        host.classList.remove("jump", "wiggle"); void host.offsetWidth; host.classList.add(cls);
        setTimeout(() => host.classList.remove(cls), 900);
    }

    function celebrate() {
        const prev = mood;
        setMood("excited");
        bounce("jump");
        if (!reduce) sparks(18);
        setTimeout(() => setMood(prev === "sleepy" || prev === "worried" ? "happy" : prev), 2200);
    }

    stage.addEventListener("click", () => {
        bounce(mood === "sleepy" ? "wiggle" : "jump");
        if (!reduce && mood !== "sleepy") sparks(8);
        onTap?.();
    });

    setMood("happy");
    return { setMood, say, celebrate, bounce, get mood() { return mood; } };
}
