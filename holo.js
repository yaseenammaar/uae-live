// Full-screen 3D "hologram" viewer for landmarks, drawn with three.js.
// Loaded on demand by app.js (dynamic import), so the map never pays for it up front.
import * as THREE from "https://unpkg.com/three@0.160.0/build/three.module.js";

const CYAN = new THREE.Color("#62e8ff");
const TAU = Math.PI * 2;

// ---------- Models (1 unit = 10 m) ----------
const MODELS = {
  burj: {
    name: "Burj Khalifa",
    kicker: "Hologram · Downtown Dubai",
    height: 82.8,
    stats: [["828 m", "Height"], ["163", "Floors"], ["2010", "Opened"], ["27", "Setbacks"]],
    labels: [
      { y: 82.8, title: "Spire tip", sub: "828 m" },
      { y: 58.5, title: "Highest floor", sub: "585 m" },
      { y: 55.5, title: "At the Top Sky", sub: "Level 148 · 555 m" },
      { y: 45.2, title: "At the Top", sub: "Levels 124–125 · 452 m" },
      { y: 0.6, title: "Burj Lake & Dubai Fountain", sub: "Ground level" },
    ],
    build: buildBurj,
  },
};

// Burj Khalifa: a Y-shaped plan (three wings around a hexagonal core, inspired by the desert
// Hymenocallis flower). The wings step back one at a time, spiralling up the tower in 27 setbacks,
// until only the core is left; above it sit the crown fins and the spire.
function buildBurj({ solid, lines }) {
  const shape = (L, w) => {
    const h = w / 2, inner = h / Math.sin(Math.PI / 3);
    const s = new THREE.Shape();
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * TAU) / 3;
      const c0 = [Math.cos(a - Math.PI / 3) * inner, Math.sin(a - Math.PI / 3) * inner];
      i === 0 ? s.moveTo(...c0) : s.lineTo(...c0);
      if (L[i] > inner * 1.08) {
        const ux = Math.cos(a), uy = Math.sin(a);
        s.lineTo(ux * L[i] + uy * h, uy * L[i] - ux * h);
        s.absarc(ux * L[i], uy * L[i], h, a - Math.PI / 2, a + Math.PI / 2, false);
      }
      s.lineTo(Math.cos(a + Math.PI / 3) * inner, Math.sin(a + Math.PI / 3) * inner);
    }
    return s;
  };
  // Vertical fins down each rounded wing nose (the stainless steel fins of the real facade).
  const fins = [];
  const tier = (L, w, y0, y1) => {
    const g = new THREE.ExtrudeGeometry(shape(L, w), { depth: y1 - y0, bevelEnabled: false, curveSegments: 14 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, y0, 0);
    solid(g);
    const h = w / 2, inner = h / Math.sin(Math.PI / 3);
    for (let i = 0; i < 3; i++) {
      if (L[i] <= inner * 1.08) continue;
      const a = Math.PI / 2 + (i * TAU) / 3;
      for (let k = 1; k < 6; k++) {
        const b = a - Math.PI / 2 + (k * Math.PI) / 6;
        // Shape (x, y) becomes world (x, -z) after rotateX(-90°).
        const x = Math.cos(a) * L[i] + Math.cos(b) * h, z = -(Math.sin(a) * L[i] + Math.sin(b) * h);
        fins.push(x, y0, z, x, y1, z);
      }
    }
  };
  const W = 3.4, inner = W / 2 / Math.sin(Math.PI / 3);
  const widths = [];
  // Podium
  tier([7.4, 7.4, 7.4], 5.2, 0, 1.1);
  widths.push([0, 1.1, 7.4 + 2.6]);
  // Tower tiers
  const L = [6.2, 6.2, 6.2];
  const first = 8, last = 58, events = 27, step = (6.2 - inner * 0.95) / 9;
  tier(L, W, 1.1, first);
  widths.push([1.1, first, 6.2 + W / 2]);
  let y = first;
  for (let j = 0; j < events; j++) {
    const y1 = first + ((last - first) * (j + 1)) / events;
    L[j % 3] -= step;
    tier([...L], W, y, y1);
    widths.push([y, y1, Math.max(inner, Math.max(...L) + W / 2)]);
    y = y1;
  }
  // Core, crown and spire
  const cyl = (r0, r1, y0, y1, seg = 6) => {
    const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, 1);
    g.translate(0, (y0 + y1) / 2, 0);
    solid(g);
  };
  cyl(1.95, 1.75, last, 61.5);
  cyl(1.6, 1.4, 61.5, 64.5);
  cyl(1.2, 1.05, 64.5, 70.5, 8);
  widths.push([last, 70.5, 1.95]);
  for (let i = 0; i < 12; i++) {
    const g = new THREE.BoxGeometry(0.1, 5.6, 0.55);
    g.translate(1.32, 0, 0);
    g.rotateY((i / 12) * TAU);
    g.translate(0, 67.6, 0);
    solid(g);
  }
  cyl(0.62, 0.42, 70.5, 75, 8);
  cyl(0.4, 0.2, 75, 80, 8);
  cyl(0.18, 0.03, 80, 82.8, 8);
  widths.push([70.5, 82.8, 0.62]);
  // Bands round the spire
  for (let yb = 71.5; yb < 81; yb += 1.4) {
    const r = (yb < 75 ? 0.62 - ((yb - 70.5) / 4.5) * 0.2 : 0.4 - ((yb - 75) / 5) * 0.2) + 0.05;
    for (let k = 0; k < 16; k++) {
      const a0 = (k / 16) * TAU, a1 = ((k + 1) / 16) * TAU;
      fins.push(Math.cos(a0) * r, yb, Math.sin(a0) * r, Math.cos(a1) * r, yb, Math.sin(a1) * r);
    }
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.Float32BufferAttribute(fins, 3));
  lines(fg);
  return {
    halfWidth: (yy) => (widths.find(([a, b]) => yy >= a && yy <= b) || [0, 0, 0.5])[2],
  };
}

// ---------- Shaders ----------
const GLITCH = `
  uniform float uGlitchY; uniform float uGlitchH; uniform float uGlitchX;
  vec4 glitch(vec4 w) { if (abs(w.y - uGlitchY) < uGlitchH) w.x += uGlitchX; return w; }`;
const GRID = `
  float gridLine(float v, float width) {
    float d = abs(fract(v + 0.5) - 0.5);
    float fw = fwidth(v);
    return (1.0 - smoothstep(0.0, fw * width, d)) * (1.0 - smoothstep(0.2, 0.5, fw));
  }`;
const FACE_VERT = GLITCH + `
  varying vec3 vN; varying vec3 vW; varying vec3 vV; varying vec2 vUv;
  void main() {
    vec4 w = glitch(modelMatrix * vec4(position, 1.0));
    vW = w.xyz; vUv = uv;
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FACE_FRAG = GRID + `
  uniform vec3 uColor; uniform float uTime; uniform float uReveal; uniform float uAlpha; uniform float uScanY;
  varying vec3 vN; varying vec3 vW; varying vec3 vV; varying vec2 vUv;
  void main() {
    if (vW.y > uReveal) discard;
    vec3 N = normalize(vN), V = normalize(vV);
    float fres = pow(1.0 - abs(dot(N, V)), 2.0);
    float wall = 1.0 - step(0.6, abs(N.y));
    float floors = gridLine(vW.y / 0.42, 1.2);
    float mull = gridLine(vUv.x * 1.7, 1.0);
    float scan = smoothstep(2.2, 0.0, abs(vW.y - uScanY));
    float front = smoothstep(uReveal - 1.4, uReveal, vW.y);
    float flick = 0.93 + 0.07 * sin(uTime * 41.0 + vW.y * 2.7);
    float a = (0.045 + 0.4 * fres + wall * (floors * 0.24 + mull * 0.1) + scan * 0.45 + front * 0.9) * flick;
    float o = clamp(a * uAlpha, 0.0, 1.0);
    gl_FragColor = vec4(uColor * (1.0 + front * 1.6 + scan * 0.9) * o, o);
  }`;
const LINE_VERT = GLITCH + `
  varying vec3 vW;
  void main() {
    vec4 w = glitch(modelMatrix * vec4(position, 1.0));
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const LINE_FRAG = `
  uniform vec3 uColor; uniform float uTime; uniform float uReveal; uniform float uAlpha; uniform float uScanY; uniform float uLine;
  varying vec3 vW;
  void main() {
    if (vW.y > uReveal) discard;
    float scan = smoothstep(2.2, 0.0, abs(vW.y - uScanY));
    float front = smoothstep(uReveal - 1.4, uReveal, vW.y);
    float o = clamp((uLine + scan * 0.6 + front) * uAlpha, 0.0, 1.0);
    gl_FragColor = vec4(uColor * (1.25 + front + scan) * o, o);
  }`;
const PAD_VERT = `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const PAD_FRAG = GRID + `
  uniform vec3 uColor; uniform float uTime; uniform float uAlpha;
  varying vec3 vW;
  void main() {
    float r = length(vW.xz);
    if (r > 17.0) discard;
    float ang = atan(vW.z, vW.x);
    float rings = gridLine(r / 1.6, 1.2);
    float spokes = gridLine(ang / (3.14159 / 18.0), 1.0) * step(3.5, r) * (1.0 - step(15.0, r));
    float sweep = pow(fract((ang + uTime * 0.9) / 6.28318), 8.0) * step(r, 15.0);
    float glow = smoothstep(11.0, 0.0, r) * 0.18;
    float fade = 1.0 - smoothstep(12.0, 17.0, r);
    float o = clamp((rings * 0.32 + spokes * 0.12 + sweep * 0.35 + glow) * fade * uAlpha, 0.0, 1.0);
    gl_FragColor = vec4(uColor * o, o);
  }`;
const BEAM_FRAG = `
  uniform vec3 uColor; uniform float uTime; uniform float uAlpha;
  varying vec3 vW;
  void main() {
    float t = clamp(vW.y / 92.0, 0.0, 1.0);
    float ang = atan(vW.z, vW.x);
    float streak = 0.6 + 0.4 * sin(ang * 36.0 + uTime * 0.7) * sin(ang * 13.0 - uTime * 0.4);
    float o = (1.0 - t) * (1.0 - t) * 0.075 * streak * uAlpha;
    gl_FragColor = vec4(uColor * o, o);
  }`;

export function openHologram({ model = "burj", onClose } = {}) {
  const M = MODELS[model] || MODELS.burj;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- DOM ----------
  const root = document.createElement("div");
  root.className = "hv";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", `${M.name} hologram`);
  root.innerHTML = `
    <canvas class="hv-gl"></canvas>
    <svg class="hv-lines"></svg>
    <div class="hv-ruler"></div>
    <div class="hv-labels"></div>
    <header class="hv-head"><span class="hv-kicker">${M.kicker}</span><h2>${M.name}</h2></header>
    <button class="hv-close" aria-label="Close hologram"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <div class="hv-hint">Drag to spin</div>
    <footer class="hv-stats">${M.stats.map(([v, k]) => `<div><b>${v}</b><span>${k}</span></div>`).join("")}</footer>`;
  document.body.appendChild(root);
  const canvas = root.querySelector(".hv-gl");
  const svg = root.querySelector(".hv-lines");
  const NS = "http://www.w3.org/2000/svg";

  // Height ruler (every 100 m) and callout labels.
  const ticks = [];
  for (let m = 0; m <= M.height * 10; m += 100) {
    const el = document.createElement("span");
    el.className = "hv-tick";
    el.textContent = `${m} m`;
    root.querySelector(".hv-ruler").appendChild(el);
    ticks.push({ y: m / 10, el });
  }
  const rulerLine = svg.appendChild(document.createElementNS(NS, "line"));
  rulerLine.setAttribute("class", "hv-rl");
  const labels = M.labels.map((l) => {
    const el = document.createElement("div");
    el.className = "hv-label";
    el.innerHTML = `<b>${l.title}</b><span>${l.sub}</span>`;
    root.querySelector(".hv-labels").appendChild(el);
    const path = svg.appendChild(document.createElementNS(NS, "polyline"));
    const dot = svg.appendChild(document.createElementNS(NS, "circle"));
    dot.setAttribute("r", "2.6");
    return { ...l, el, path, dot };
  });

  // ---------- Three.js scene ----------
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 1, 1000);

  const uniforms = {
    uColor: { value: CYAN }, uTime: { value: 0 }, uReveal: { value: -2 }, uAlpha: { value: 0 }, uScanY: { value: -10 },
    uGlitchY: { value: -100 }, uGlitchH: { value: 0 }, uGlitchX: { value: 0 }, uLine: { value: 0.7 },
  };
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true };
  const mat = (opts, u = uniforms) => new THREE.ShaderMaterial({ uniforms: u, ...additive, ...opts });
  const faceMat = mat({ vertexShader: FACE_VERT, fragmentShader: FACE_FRAG, side: THREE.DoubleSide });
  const lineMat = mat({ vertexShader: LINE_VERT, fragmentShader: LINE_FRAG });
  // Same uniforms (shared objects), but fainter lines for the facade fins.
  const finMat = mat({ vertexShader: LINE_VERT, fragmentShader: LINE_FRAG }, { ...uniforms, uLine: { value: 0.38 } });
  const padMat = mat({ vertexShader: PAD_VERT, fragmentShader: PAD_FRAG, side: THREE.DoubleSide });
  const beamMat = mat({ vertexShader: PAD_VERT, fragmentShader: BEAM_FRAG, side: THREE.DoubleSide });
  const mats = [faceMat, lineMat, finMat, padMat, beamMat];
  const basic = (o) => { const m = new THREE.MeshBasicMaterial({ color: CYAN, opacity: o, side: THREE.DoubleSide, ...additive }); mats.push(m); return m; };
  const geos = [];
  const keep = (g) => (geos.push(g), g);

  const spin = new THREE.Group();
  scene.add(spin);
  const tower = new THREE.Group();
  spin.add(tower);
  const info = M.build({
    solid(g) {
      keep(g);
      tower.add(new THREE.Mesh(g, faceMat));
      tower.add(new THREE.LineSegments(keep(new THREE.EdgesGeometry(g, 24)), lineMat));
    },
    lines(g) { tower.add(new THREE.LineSegments(keep(g), finMat)); },
  });
  tower.position.y = 0.6;

  // Projector pad: grid disc with a radar sweep, plus rings turning both ways.
  const pad = new THREE.Group();
  const disc = new THREE.Mesh(keep(new THREE.CircleGeometry(17, 96)), padMat);
  disc.rotation.x = -Math.PI / 2;
  pad.add(disc);
  const ring = (r0, r1, o, theta = TAU) => {
    const m = new THREE.Mesh(keep(new THREE.RingGeometry(r0, r1, 128, 1, 0, theta)), basic(o));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.05;
    pad.add(m);
    return m;
  };
  ring(12.0, 12.25, 0.85);
  const ringA = ring(13.2, 13.6, 0.45, TAU * 0.7);
  const ringB = ring(14.6, 14.75, 0.6, TAU * 0.35);
  const ringC = ring(9.4, 9.55, 0.5, TAU * 0.82);
  // Tick marks round the pad edge
  const tk = [];
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * TAU, r0 = 15.4, r1 = i % 10 === 0 ? 16.6 : 15.9;
    tk.push(Math.cos(a) * r0, 0.05, Math.sin(a) * r0, Math.cos(a) * r1, 0.05, Math.sin(a) * r1);
  }
  const tickGeo = keep(new THREE.BufferGeometry());
  tickGeo.setAttribute("position", new THREE.Float32BufferAttribute(tk, 3));
  const tickMat = new THREE.LineBasicMaterial({ color: CYAN, opacity: 0.55, ...additive });
  mats.push(tickMat);
  const tickRing = new THREE.LineSegments(tickGeo, tickMat);
  pad.add(tickRing);
  scene.add(pad);

  // Light cone rising from the pad.
  const beamGeo = keep(new THREE.CylinderGeometry(16, 11.5, 92, 96, 1, true));
  beamGeo.translate(0, 46, 0);
  scene.add(new THREE.Mesh(beamGeo, beamMat));

  // A scan ring that climbs the tower.
  const scanRing = new THREE.Mesh(keep(new THREE.RingGeometry(9.6, 9.75, 96)), basic(0.5));
  scanRing.rotation.x = -Math.PI / 2;
  scene.add(scanRing);

  // Motes drifting up through the beam.
  const N = 320, pos = new Float32Array(N * 3), speed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 12;
    pos.set([Math.cos(a) * r, Math.random() * 90, Math.sin(a) * r], i * 3);
    speed[i] = 1.5 + Math.random() * 4;
  }
  const ptsGeo = keep(new THREE.BufferGeometry());
  ptsGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const ptsMat = new THREE.PointsMaterial({ color: CYAN, size: 0.32, opacity: 0.75, ...additive });
  mats.push(ptsMat);
  scene.add(new THREE.Points(ptsGeo, ptsMat));

  // Beacon at the spire tip.
  const beaconGeo = keep(new THREE.BufferGeometry());
  beaconGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, M.height + 0.8, 0], 3));
  const beaconMat = new THREE.PointsMaterial({ color: new THREE.Color("#d9fbff"), size: 2.2, opacity: 0, ...additive });
  mats.push(beaconMat);
  scene.add(new THREE.Points(beaconGeo, beaconMat));

  // ---------- Layout ----------
  let W = 1, H = 1;
  const target = new THREE.Vector3();
  function resize() {
    W = root.clientWidth; H = root.clientHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    // Fit the model plus the pad between the title (top) and the stats (bottom).
    const top = 100, bottom = 130;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const span = (M.height + 14) * (H / Math.max(200, H - top - bottom));
    const D = Math.max(span / (2 * tan), 44 / (2 * tan * camera.aspect));
    const visible = 2 * tan * D;
    // Aim so the tower sits in the middle of the free band between the header and the stats.
    const shift = ((bottom - top) / 2 / H) * visible;
    target.set(0, M.height * 0.46 - shift, 0);
    // A little above the middle, looking slightly down, so the projector pad reads as a disc.
    camera.position.set(0, target.y + D * 0.09, D);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  }
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(root);

  const v = new THREE.Vector3();
  const toScreen = (x, y, z) => {
    v.set(x, y, z).project(camera);
    return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H];
  };

  function layoutHud(reveal) {
    // Ruler on the left
    const [, y0] = toScreen(0, 0.6, 0), [, y1] = toScreen(0, M.height + 0.6, 0);
    const grow = Math.min(1, Math.max(0, reveal / M.height));
    rulerLine.setAttribute("x1", 58); rulerLine.setAttribute("x2", 58);
    rulerLine.setAttribute("y1", y0); rulerLine.setAttribute("y2", y0 - (y0 - y1) * grow);
    for (const t of ticks) {
      const [, ty] = toScreen(0, t.y + 0.6, 0);
      t.el.style.transform = `translate(0, ${ty}px) translateY(-50%)`;
      t.el.classList.toggle("on", reveal > t.y);
    }
    // Callouts on the right, kept from overlapping.
    const [cx] = toScreen(0, 0, 0);
    const colX = Math.min(W - 140, cx + Math.max(64, W * 0.14));
    let lastY = -Infinity;
    for (const l of labels) {
      const [px, py] = toScreen(info.halfWidth(l.y) * 0.8, l.y + 0.6, 0);
      const ly = Math.max(py, lastY + 42);
      lastY = ly;
      l.el.style.transform = `translate(${colX}px, ${ly}px) translateY(-50%)`;
      const on = reveal > l.y + 0.5;
      l.el.classList.toggle("on", on);
      l.path.setAttribute("points", `${px + 4},${py} ${colX - 20},${ly} ${colX - 6},${ly}`);
      l.path.setAttribute("class", on ? "hv-lead on" : "hv-lead");
      l.dot.setAttribute("cx", px + 4); l.dot.setAttribute("cy", py);
      l.dot.setAttribute("class", on ? "hv-dot on" : "hv-dot");
    }
  }

  // ---------- Drag to spin ----------
  const AUTO = 0.32;
  let angle = 0.4, vel = AUTO, dragging = null;
  root.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    dragging = { x: e.clientX, t: performance.now() };
    root.setPointerCapture(e.pointerId);
    root.classList.add("dragging");
  });
  root.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const now = performance.now(), d = (e.clientX - dragging.x) * 0.012;
    angle += d;
    vel = d / Math.max(0.008, (now - dragging.t) / 1000);
    dragging = { x: e.clientX, t: now };
  });
  const endDrag = () => { dragging = null; root.classList.remove("dragging"); };
  root.addEventListener("pointerup", endDrag);
  root.addEventListener("pointercancel", endDrag);

  // ---------- Animation ----------
  let raf = 0, last = performance.now(), t = 0, glitch = 0, alive = true;
  const born = performance.now();
  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  function frame(now) {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; t += dt;
    const age = (now - born) / 1000;
    const reveal = -1.5 + ease((age - 0.25) / 2.4) * (M.height + 3);
    uniforms.uTime.value = t;
    uniforms.uReveal.value = reveal;
    uniforms.uScanY.value = age < 3 ? -10 : ((t * 9) % (M.height + 30)) - 10;
    scanRing.position.y = uniforms.uScanY.value + 0.6;
    scanRing.visible = uniforms.uScanY.value > 0 && uniforms.uScanY.value < M.height;

    if (!dragging) { vel += (AUTO - vel) * Math.min(1, dt * 1.6); angle += vel * dt; }
    spin.rotation.y = angle;
    pad.rotation.y = -t * 0.08;
    ringA.rotation.z = t * 0.5;
    ringB.rotation.z = -t * 0.8;
    ringC.rotation.z = t * 1.1;
    tickRing.rotation.y = t * 0.15;

    // Glitch: a brief sideways slice, like a projector catching dust.
    if (glitch > 0) glitch -= dt;
    else if (!reduce && age > 3 && Math.random() < dt * 0.25) {
      glitch = 0.06 + Math.random() * 0.12;
      uniforms.uGlitchY.value = Math.random() * M.height;
      uniforms.uGlitchH.value = 1 + Math.random() * 4;
      uniforms.uGlitchX.value = (Math.random() - 0.5) * 2.4;
    }
    if (glitch <= 0) uniforms.uGlitchH.value = 0;
    uniforms.uAlpha.value = Math.min(1, age * 2.5) * (glitch > 0 ? 0.7 : 1);
    beaconMat.opacity = reveal > M.height ? 0.55 + 0.45 * Math.abs(Math.sin(t * 2.2)) : 0;

    for (let i = 0; i < N; i++) {
      let y = pos[i * 3 + 1] + speed[i] * dt;
      if (y > 90) y = 0;
      pos[i * 3 + 1] = y;
    }
    ptsGeo.attributes.position.needsUpdate = true;
    renderer.render(scene, camera);
    layoutHud(reveal);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // ---------- Close ----------
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    root.classList.add("out");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      renderer.dispose();
      root.remove();
    }, 280);
    if (onClose) onClose();
  }
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  root.querySelector(".hv-close").addEventListener("click", close);
  return { close };
}
