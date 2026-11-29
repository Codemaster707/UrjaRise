// UrjaRise — 3D "energy core" behind the hero (Three.js, WebGL).
// Morphing glowing orb + orbit rings + drifting ember particles.
// Follows the mouse, fades out as you scroll, pauses when hidden.
// If WebGL isn't available the page simply shows its CSS background.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const canvas = document.getElementById("energyCanvas");
const heroStage = document.getElementById("heroStage");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

let renderer;
try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
} catch (err) {
    console.warn("WebGL unavailable — skipping 3D hero.", err);
}

if (renderer) init();

function init() {
    const isSmall = () => innerWidth < 980;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100);
    camera.position.set(0, 0, 9);

    const group = new THREE.Group();
    scene.add(group);

    /* ---------- Morphing energy core ---------- */
    const noiseGLSL = `
        vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x,289.0);}
        vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
        float snoise(vec3 v){
            const vec2 C=vec2(1.0/6.0,1.0/3.0);const vec4 D=vec4(0.0,0.5,1.0,2.0);
            vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
            vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.0-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
            vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+2.0*C.xxx;vec3 x3=x0-1.0+3.0*C.xxx;
            i=mod(i,289.0);
            vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
            float n_=1.0/7.0;vec3 ns=n_*D.wyz-D.xzx;
            vec4 j=p-49.0*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.0*x_);
            vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.0-abs(x)-abs(y);
            vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
            vec4 s0=floor(b0)*2.0+1.0;vec4 s1=floor(b1)*2.0+1.0;vec4 sh=-step(h,vec4(0.0));
            vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
            vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
            vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
            p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
            vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);m=m*m;
            return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
        }`;

    const coreMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
        transparent: true,
        vertexShader: `
            uniform float uTime; uniform float uPulse;
            varying vec3 vNormal; varying vec3 vView; varying float vNoise;
            ${noiseGLSL}
            void main(){
                float n = snoise(normal * 1.4 + uTime * 0.35) * 0.22 + snoise(normal * 3.2 - uTime * 0.5) * 0.06;
                vNoise = n;
                vec3 pos = position + normal * (n + uPulse * 0.08);
                vec4 mv = modelViewMatrix * vec4(pos, 1.0);
                vNormal = normalize(normalMatrix * normal);
                vView = normalize(-mv.xyz);
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: `
            varying vec3 vNormal; varying vec3 vView; varying float vNoise;
            void main(){
                float fres = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.2);
                vec3 deep = vec3(0.32, 0.05, 0.01);
                vec3 hot  = vec3(1.0, 0.36, 0.08);
                vec3 gold = vec3(1.0, 0.78, 0.30);
                vec3 col = mix(deep, hot, smoothstep(-0.25, 0.3, vNoise));
                col = mix(col, gold, fres);
                col += gold * fres * 0.9;
                gl_FragColor = vec4(col, 0.92);
            }`
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, isSmall() ? 24 : 48), coreMat);
    group.add(core);

    /* ---------- Soft glow halo (sprite) ---------- */
    const glowTex = (() => {
        const c = document.createElement("canvas");
        c.width = c.height = 256;
        const g = c.getContext("2d");
        const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
        grd.addColorStop(0, "rgba(255,140,50,0.85)");
        grd.addColorStop(0.35, "rgba(255,90,30,0.35)");
        grd.addColorStop(1, "rgba(255,90,30,0)");
        g.fillStyle = grd;
        g.fillRect(0, 0, 256, 256);
        return new THREE.CanvasTexture(c);
    })();
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
    halo.scale.set(6.5, 6.5, 1);
    group.add(halo);

    /* ---------- Orbit rings with "electrons" ---------- */
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const rings = [];
    [[2.15, 1.15, 0.3], [2.6, -0.9, 0.9], [3.05, 0.4, -0.6]].forEach(([r, rx, rz], i) => {
        const pivot = new THREE.Group();
        pivot.rotation.set(rx, 0, rz);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008 + i * 0.002, 8, 220), ringMat);
        pivot.add(ring);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 16), new THREE.MeshBasicMaterial({ color: 0xffd08a }));
        const dotGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        dotGlow.scale.set(0.7, 0.7, 1);
        dot.add(dotGlow);
        pivot.add(dot);
        group.add(pivot);
        rings.push({ pivot, dot, r, speed: 0.5 + i * 0.22, phase: i * 2.1 });
    });

    /* ---------- Ember particles ---------- */
    const COUNT = isSmall() ? 700 : 1600;
    const pos = new Float32Array(COUNT * 3);
    const seed = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
        const rad = 3 + Math.random() * 9;
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(2 * Math.random() - 1);
        pos[i * 3] = rad * Math.sin(ph) * Math.cos(th);
        pos[i * 3 + 1] = rad * Math.sin(ph) * Math.sin(th) * 0.7;
        pos[i * 3 + 2] = rad * Math.cos(ph) - 2;
        seed[i] = Math.random();
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    pGeo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const pMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `
            uniform float uTime; uniform float uPR; attribute float aSeed; varying float vA; varying float vS;
            void main(){
                vec3 p = position;
                p.y = mod(position.y + 6.0 + uTime * (0.08 + aSeed * 0.18), 12.0) - 6.0;
                p.x += sin(uTime * 0.3 + aSeed * 40.0) * 0.25;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_PointSize = (1.5 + aSeed * 3.5) * uPR * (8.0 / -mv.z);
                vA = 0.35 + 0.65 * abs(sin(uTime * (0.6 + aSeed) + aSeed * 20.0));
                vS = aSeed;
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: `
            varying float vA; varying float vS;
            void main(){
                float d = length(gl_PointCoord - 0.5);
                float a = smoothstep(0.5, 0.0, d) * vA;
                vec3 c = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.82, 0.45), vS);
                gl_FragColor = vec4(c, a);
            }`
    });
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    /* ---------- Layout: keep the core behind the hero stage ---------- */
    function placeCore() {
        const w = innerWidth, h = innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        const visH = 2 * Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
        const visW = visH * camera.aspect;
        let cx = w * 0.72, cy = h * 0.5;
        if (heroStage) {
            const r = heroStage.getBoundingClientRect();
            cx = r.left + r.width / 2;
            cy = r.top + window.scrollY + r.height / 2;
        }
        group.userData.baseX = (cx / w - 0.5) * visW;
        group.userData.baseY = -(cy / h - 0.5) * visH;
        group.userData.visH = visH;
        const s = isSmall() ? 0.78 : 1;
        group.scale.setScalar(s);
    }
    placeCore();
    addEventListener("resize", placeCore);

    /* ---------- Interaction ---------- */
    let mx = 0, my = 0, tx = 0, ty = 0, pulse = 0;
    addEventListener("pointermove", (e) => {
        tx = (e.clientX / innerWidth) * 2 - 1;
        ty = (e.clientY / innerHeight) * 2 - 1;
    }, { passive: true });
    addEventListener("pointerdown", () => { pulse = 1; }, { passive: true });

    let visible = true;
    let scrollFade = 1;
    const onScroll = () => {
        scrollFade = Math.max(0, 1 - scrollY / (innerHeight * 1.05));
        canvas.style.opacity = scrollFade.toFixed(3);
    };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    document.addEventListener("visibilitychange", () => { visible = document.visibilityState === "visible"; if (visible) loop(); });

    /* ---------- Render loop ---------- */
    const clock = new THREE.Clock();
    let raf = 0;
    function frame() {
        const t = clock.getElapsedTime();
        mx += (tx - mx) * 0.04;
        my += (ty - my) * 0.04;
        pulse *= 0.94;

        coreMat.uniforms.uTime.value = t;
        coreMat.uniforms.uPulse.value = pulse;
        pMat.uniforms.uTime.value = t;

        core.rotation.y = t * 0.15 + mx * 0.6;
        core.rotation.x = my * 0.4;
        halo.material.opacity = 0.7 + Math.sin(t * 1.6) * 0.12 + pulse * 0.3;

        rings.forEach((r, i) => {
            const a = t * r.speed + r.phase;
            r.dot.position.set(Math.cos(a) * r.r, Math.sin(a) * r.r, 0);
            r.pivot.rotation.y = t * (0.08 + i * 0.03);
        });

        particles.rotation.y = t * 0.02 + mx * 0.08;
        particles.rotation.x = my * 0.05;

        // Float slightly and drift with the scroll
        group.position.x = (group.userData.baseX || 0) + mx * 0.25;
        group.position.y = (group.userData.baseY || 0) + Math.sin(t * 0.8) * 0.08 - my * 0.2 + (scrollY / innerHeight) * (group.userData.visH || 0);
        const sc = (isSmall() ? 0.78 : 1) * (1 + (1 - scrollFade) * 0.35);
        group.scale.setScalar(sc);

        camera.position.x = mx * 0.35;
        camera.position.y = -my * 0.25;
        camera.lookAt(0, 0, 0);

        renderer.render(scene, camera);
    }
    function loop() {
        cancelAnimationFrame(raf);
        const tick = () => {
            if (!visible) return;
            if (scrollFade > 0.01) frame();
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
    }

    if (reduceMotion) frame();
    else loop();
    canvas.classList.add("is-ready");
}
