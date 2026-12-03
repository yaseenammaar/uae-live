/* UAE Live — MVP
 * Map: MapLibre + OpenFreeMap. Layers: RainViewer radar, Open-Meteo grid
 * (heat / clouds / storm risk), adsb.lol flights, optional TomTom traffic.
 */
(() => {
  "use strict";

  // ---------- Config ----------
  const UAE_BOUNDS = [[51.5, 22.6], [56.45, 26.1]];
  const TZ = "Asia/Dubai";
  // With server.py (local dev) we proxy flights/radar/routes; on a static host (GitHub Pages)
  // we call the sources that allow it directly, and flights/traffic are switched off.
  const SERVER = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(location.hostname) || location.hostname.endsWith(".local");
  const OSRM = "https://routing.openstreetmap.de";

  // ---------- Feature flags (edited from admin.html, stored in config/features.json) ----------
  const FEAT = {
    radar: true, heat: true, storm: true, clouds: true, flights: true, traffic: true, secrets: true, sights: true,
    trails: true, offroad: true, directions: true, tripPlanner: true, manualStart: true, cities: true, rightNow: true, themeToggle: true,
  };
  let BANNER = "";
  const featuresReady = fetch(`config/features.json?t=${Date.now()}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
    .then((cfg) => {
      Object.assign(FEAT, cfg.flags || {});
      BANNER = cfg.banner || "";
      // Admin preview: ?flags=<json> overrides for this tab only.
      try {
        const q = new URLSearchParams(location.search).get("flags");
        if (q) { const o = JSON.parse(q); Object.assign(FEAT, o.flags || {}); if ("banner" in o) BANNER = o.banner; }
      } catch (_) {}
      for (const k of ["radar", "heat", "storm", "clouds", "flights", "traffic", "secrets", "sights", "offroad"]) if (!FEAT[k]) state.on[k] = false;
      if (!FEAT.trails) state.on.hikes = false;
      document.querySelectorAll("[data-feature]").forEach((el) => {
        const off = el.dataset.feature.split(" ").some((k) => FEAT[k] === false);
        el.toggleAttribute("data-off", off);
      });
      if (BANNER) { $("#notice-text").textContent = BANNER; $("#notice").hidden = false; document.body.classList.add("has-notice"); }
      if (typeof applyLayers === "function" && map.getLayer && map.getLayer("flights")) applyLayers();
    });
  function routeURL(pts, { mode = "car", steps = false } = {}) {
    const coords = pts.map((p) => p.map((v) => (+v).toFixed(5)).join(",")).join(";");
    if (SERVER) return pts.length === 2 && steps
      ? `/api/route?from=${coords.split(";")[0]}&to=${coords.split(";")[1]}&mode=${mode}`
      : `/api/route?points=${coords}&mode=${mode}`;
    return `${OSRM}/routed-${mode === "foot" ? "foot" : "car"}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=${steps}`;
  }
  // Each city: its emirate's colour, a doodle and a nickname.
  const CITIES = [
    { name: "Dubai", lat: 25.2048, lon: 55.2708, tag: "City of gold", c1: "#E8577E", z: 0 },
    { name: "Abu Dhabi", lat: 24.4539, lon: 54.3773, tag: "The capital", c1: "#D9952B", z: 0 },
    { name: "Sharjah", lat: 25.3463, lon: 55.4209, tag: "Culture capital", c1: "#13A394", z: 2.1 },
    { name: "Al Ain", lat: 24.2075, lon: 55.7447, tag: "Garden city", c1: "#3FA45B", z: 0 },
    { name: "Ajman", lat: 25.4052, lon: 55.5136, tag: "Little gem", c1: "#EE7436", z: 2.7 },
    { name: "Ras Al Khaimah", lat: 25.8007, lon: 55.9762, tag: "Mountain escape", c1: "#9467CC", z: 0.7 },
    { name: "Fujairah", lat: 25.1288, lon: 56.3265, tag: "East coast beaches", c1: "#2E86D4", z: 0.7 },
    { name: "Umm Al Quwain", lat: 25.5647, lon: 55.5552, tag: "Lagoons & mangroves", c1: "#8DA236", z: 1.5 },
  ];

  // Each emirate is painted on the map by what it's known for: a colour plus a doodle pattern.
  const EMIRATES = {
    abudhabi: { name: "Abu Dhabi", spec: "Dunes & desert", color: "#D9952B", pattern: "dunes", label: [53.75, 23.45] },
    dubai: { name: "Dubai", spec: "Skyline & gold", color: "#E8577E", pattern: "sparkle", label: [55.42, 24.86] },
    sharjah: { name: "Sharjah", spec: "Culture & heritage", color: "#13A394", pattern: "arches", label: [55.8, 25.13] },
    ajman: { name: "Ajman", spec: "Beaches & dhows", color: "#EE7436", pattern: "boats", label: [55.47, 25.43] },
    uaq: { name: "Umm Al Quwain", spec: "Mangroves & lagoons", color: "#8DA236", pattern: "leaves", label: [55.7, 25.5] },
    rak: { name: "Ras Al Khaimah", spec: "Hajar mountains", color: "#9467CC", pattern: "peaks", label: [56.05, 25.62] },
    fujairah: { name: "Fujairah", spec: "East coast sea", color: "#2E86D4", pattern: "waves", label: [56.22, 25.42] },
    alain: { name: "Al Ain", spec: "Garden oasis", color: "#3FA45B", pattern: "palms", label: [55.72, 23.98] },
  };
  // Al Ain is part of Abu Dhabi, but it's the green "garden city", so it gets its own oasis patch.
  const ALAIN_OASIS = { lat: 24.2, lon: 55.72, km: 28 };

  const THEMES = {
    dark: {
      style: "https://tiles.openfreemap.org/styles/dark",
      bg: "#1b1e28", water: "#0f2337", land: "#20232e", boundary: "#6b7089",
      fog: "#07080c", fill: 0.42, ink: "rgba(255,255,255,0.32)",
      label: (c) => mix(c, "#ffffff", 0.45), halo: "rgba(10,12,18,0.85)",
      planeText: "#d6dbe4", planeHalo: "rgba(0,0,0,0.8)", selected: "#ffffff", outline: "rgba(255,255,255,0.55)",
    },
    light: {
      style: "https://tiles.openfreemap.org/styles/positron",
      bg: "#f2eee6", water: "#b9d9f0", land: "#ece7dc", boundary: "#9a9fae",
      fog: "#3b3f4a", fill: 0.5, ink: "rgba(0,0,0,0.16)",
      label: (c) => mix(c, "#000000", 0.4), halo: "rgba(255,255,255,0.9)",
      planeText: "#2a2d36", planeHalo: "rgba(255,255,255,0.9)", selected: "#111111", outline: "rgba(255,255,255,0.9)",
    },
  };

  function mix(a, b, t) {
    const A = hexToRgbStr(a), B = hexToRgbStr(b);
    return "#" + A.map((x, i) => Math.round(x + (B[i] - x) * t).toString(16).padStart(2, "0")).join("");
  }
  function hexToRgbStr(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

  // Hand-drawn doodles (stroke only, wobbly on purpose). 48×48.
  const DOODLES = {
    "Dubai": '<path d="M24 3.5v5.5M22.4 9h3.3l1 9 1.4 1.1.6 11 1.4 1.1.5 13.3M22.4 9l-1 9-1.4 1.1-.6 11-1.4 1.1-.5 13.3"/><path d="M7.5 44.5V28.5q2.2-3.4 4.6-.2v16.2M34 44.5V24.2l6.3-2.4v22.7"/><path d="M36.5 27.5h1.6M36.5 32h1.6M36.5 36.5h1.6"/><path d="M3.5 44.7q20.5-1.6 41 0"/>',
    "Abu Dhabi": '<path d="M13.5 44.5V31q1-8.8 10.5-12.4Q33.6 22.2 34.5 31v13.5"/><path d="M24 18.6V14.4M24 14.4q-1.7-2.1.1-4.4 1.6 2.3-.1 4.4"/><path d="M6.8 44.5V23M6.8 23q-2.2-3 .1-6.4 2.1 3.4-.1 6.4M41.2 44.5V23M41.2 23q-2.2-3 .1-6.4 2.1 3.4-.1 6.4"/><path d="M20.2 44.5v-6.3q3.8-5 7.6 0v6.3"/><path d="M3 44.7q21-1.5 42 0"/>',
    "Sharjah": '<path d="M24 14.2Q15.2 8.8 6 11.8v26.4q9.4-2.9 18 2.1 8.6-5 18-2.1V11.8q-9.2-3-18 2.4z"/><path d="M24 14.4v25.6"/><path d="M10.2 18.3q5-1.6 10 .6M10.2 24q5-1.6 10 .6M10.2 29.7q5-1.6 10 .6M27.8 18.9q5-2.2 10-.6M27.8 24.6q5-2.2 10-.6"/><path d="M40 3v5.4M37.3 5.7h5.4"/>',
    "Al Ain": '<path d="M24.5 44.5q-2.6-12.6.6-24.6"/><path d="M25.1 19.9Q16.4 11.6 7 16.8M25.1 19.9q-2.6-11-12.3-13.3M25.1 19.9q5.2-11 14.4-10.8M25.1 19.9q10-5.7 17.2 1.4M25.1 19.9q-6.1-.5-10.2 6.5"/><circle cx="23.2" cy="23.4" r="1.6"/><circle cx="26.6" cy="23.9" r="1.6"/><path d="M7.5 44.7q16.5-3.6 33 0"/>',
    "Ajman": '<path d="M7.6 32.2h32.8q-3 7-10.2 8.1H17.4q-6.8-1-9.8-8.1z"/><path d="M24 32V5.8"/><path d="M24 8q12.3 7.6 13.2 21.2H24M24 12.2q-9.4 7.8-10.3 17H24"/><path d="M3.5 44.4q4-3.2 8 0t8 0 8 0 8 0 8 0"/>',
    "Ras Al Khaimah": '<path d="M3 42.5 16.8 18.2l7 11 7.4-14.6L45 42.5z"/><path d="M12.6 25.3l4.2 3 3-3.1M27.2 22.2l4 3 3.2-4"/><circle cx="38.5" cy="8.8" r="4.2"/><path d="M38.5 1.8v1.4M45.4 8.8H44M43.4 3.9l-1 1"/>',
    "Fujairah": '<path d="M7.6 22.2Q21.6 3.8 38.4 18.3z"/><path d="M7.6 22.2q6.2-7.6 9.6-3.2 4.9-7 10-.8 4.8-5.1 11.2.1"/><path d="M23.2 12.8l5 27.6"/><path d="M3.5 43.4q4-3.2 8 0t8 0 8 0 8 0 8 0"/><path d="M33.2 38.6q4.2-4.4 9.2-1.2"/>',
    "Umm Al Quwain": '<path d="M30.2 22q-8.4-2-10.3 5.3-1.2 7 8 7 8-.5 7.4-8.7-1.3-5.4-5.1-3.6z"/><path d="M19.9 27.3Q13.6 18 18 10q3.3-5 8.2-1.8 1.8 2.3-1.1 4.8"/><path d="M26.2 8.2l4 1.1-3 2.9"/><path d="M27 34.3 26 44.5M30.6 34.2l1.6 4-3.1 2.8"/><path d="M4 44.7q20-1.6 40 0"/>',
  };
  const doodle = (name, cls = "doodle") =>
    `<svg class="${cls}" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DOODLES[name] || ""}</svg>`;

  // Little doodles for the "Right now" cards.
  const MINI = {
    hot: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.3 5.3l1.9 1.9M16.8 16.8l1.9 1.9M5.3 18.7l1.9-1.9M16.8 7.2l1.9-1.9"/>',
    cool: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.6 4.2 12 6.4l2.4-2.2M9.6 19.8l2.4-2.2 2.4 2.2"/>',
    rain: '<path d="M3 12.5Q12 2 21 12.5 16.5 10 12 12.5 7.5 10 3 12.5z"/><path d="M12 12.5v6.7q0 2.3-2.3 2.3-1.8 0-2.1-1.8"/>',
    storm: '<path d="M13.4 2.6 5.8 13.2h5.6l-1.6 8.2 8.4-11.2h-5.8z"/>',
    plane: '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/>',
    up: '<path d="M12 21V4M5.5 10.2 12 3.6l6.5 6.6"/><path d="M8 21h8"/>',
  };
  // Secret categories, each with a doodle (24×24, stroke).
  const TAGS = {
    spooky: { label: "Spooky", d: "M6 20V10a6 6 0 0 1 12 0v10l-2-1.6-2 1.6-2-1.6-2 1.6-2-1.6z M9.5 10.5h.01 M14.5 10.5h.01" },
    nature: { label: "Nature", d: "M5 19C5 10 11 5 19 5c0 8-5 14-14 14z M5 19l8-8" },
    local: { label: "Local tips", d: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" },
    history: { label: "History", d: "M4 9l8-5 8 5z M6.5 10.5v7 M10 10.5v7 M14 10.5v7 M17.5 10.5v7 M4 20h16" },
    view: { label: "Views", d: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z" },
    trail: { label: "Trails", d: "M8.5 3.5c1.6 0 2.4 1.9 2.4 3.8S10 11 8.5 11 6 9.2 6 7.3s.9-3.8 2.5-3.8z M7 14h3 M15.5 9.5c1.6 0 2.4 1.9 2.4 3.8S17 17 15.5 17 13 15.2 13 13.3s.9-3.8 2.5-3.8z M14 20h3" },
    fact: { label: "Did you know", d: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" },
    sight: { label: "Must-see", d: "M12 2v4 M10 6h4l1.2 15H8.8z M6.5 21h11" },
  };
  // Monuments and tourist attractions (data/sights.json), each with its own doodle.
  const SIGHT_KINDS = {
    landmark: { label: "Landmark", d: "M12 2v4 M10 6h4l1.2 15H8.8z M6.5 21h11" },
    mosque: { label: "Mosque", d: "M6.5 20v-6a5.5 5.5 0 0 1 11 0v6z M12 5.5v3 M3.5 20V10 M20.5 20V10 M2 20h20" },
    museum: { label: "Museum", d: "M4 9l8-5 8 5z M6.5 10.5v7 M10 10.5v7 M14 10.5v7 M17.5 10.5v7 M4 20h16" },
    palace: { label: "Palace", d: "M3.5 20v-9l2.5-2 2.5 2v9 M15.5 20v-9l2.5-2 2.5 2v9 M9 20v-5a3 3 0 0 1 6 0v5 M8.5 13h7 M2 20h20" },
    fort: { label: "Fort", d: "M4 20V8h3v2h2V8h6v2h2V8h3v12z M10 20v-4a2 2 0 0 1 4 0v4" },
    heritage: { label: "Heritage", d: "M6 20V10h12v10 M8.5 10V4h7v6 M11 4v6 M13 4v6 M4 20h16" },
    souk: { label: "Souk", d: "M5 8.5h14l-1.2 11.5H6.2z M9 8.5V6.5a3 3 0 0 1 6 0v2" },
    park: { label: "Fun & parks", d: "M5 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0 M8 21l4-10 4 10 M5 11h14 M12 4v7" },
    nature: { label: "Nature", d: "M2.5 19l6.5-11 4 6.5 2.5-3.5 6 8z" },
  };
  const svgIcon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${(d || "").split(" M").map((p, i) => `<path d="${i ? "M" + p : p}"/>`).join("")}</svg>`;
  const tagIcon = (tag) => svgIcon(TAGS[tag]?.d);
  const placeIcon = (x) => svgIcon(x.kind ? SIGHT_KINDS[x.kind].d : TAGS[x.tag]?.d);
  const placeLabel = (x) => (x.kind ? SIGHT_KINDS[x.kind].label : TAGS[x.tag].label);

  const mini = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${MINI[k]}</svg>`;

  // Model grid covering the UAE (row 0 = north).
  const GRID = { lon0: 51.5, lon1: 56.4, lat0: 22.6, lat1: 26.1, step: 0.35 };
  GRID.cols = Math.round((GRID.lon1 - GRID.lon0) / GRID.step) + 1;
  GRID.rows = Math.round((GRID.lat1 - GRID.lat0) / GRID.step) + 1;

  const FLIGHT_POLL_MS = 10000;
  const WEATHER_POLL_MS = 15 * 60 * 1000;
  const RADAR_POLL_MS = 5 * 60 * 1000;

  const LAYERS = [
    { id: "radar", label: "Radar", icon: '<path d="M4 14a8 8 0 0 1 16 0"/><path d="M8 18l-1 3M12 18v3M16 18l1 3"/>' },
    { id: "flights", label: "Flights", icon: '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/>' },
    { id: "heat", label: "Heat", grid: true, icon: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/>' },
    { id: "storm", label: "Storm risk", grid: true, icon: '<path d="M7 16a4 4 0 0 1-.9-7.9A6 6 0 0 1 17.7 9 3.5 3.5 0 0 1 17.5 16"/><path d="M13 12l-2 4h3l-2 4"/>' },
    { id: "clouds", label: "Clouds", grid: true, icon: '<path d="M7 18a4.5 4.5 0 0 1-.9-8.9A6 6 0 0 1 17.7 10 4 4 0 0 1 17 18z"/>' },
    { id: "hikes", flag: "trails", label: "Trails", icon: '<path d="M8.5 3.5c1.6 0 2.4 1.9 2.4 3.8S10 11 8.5 11 6 9.2 6 7.3s.9-3.8 2.5-3.8z"/><path d="M7 14h3"/><path d="M15.5 9.5c1.6 0 2.4 1.9 2.4 3.8S17 17 15.5 17 13 15.2 13 13.3s.9-3.8 2.5-3.8z"/><path d="M14 20h3"/>' },
    { id: "offroad", label: "4x4", icon: '<path d="M3 15v-4l2.5-4.5h8L16 11h4.5l.5 4"/><circle cx="7" cy="16" r="2.2"/><circle cx="17" cy="16" r="2.2"/><path d="M9.2 16h5.6M5.5 11H16"/>' },
    { id: "sights", label: "Sights", icon: '<path d="M12 2v4M10 6h4l1.2 15H8.8zM6.5 21h11"/>' },
    { id: "secrets", label: "Secrets", icon: '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"/>' },
    { id: "traffic", label: "Traffic", icon: '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="7" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="17" r="1.5"/>' },
  ];

  const RAMPS = {
    heat: {
      title: "Temperature", unit: "°", min: 10, max: 45,
      stops: [[10, "#3b82f6"], [18, "#22d3ee"], [25, "#4ade80"], [31, "#facc15"], [37, "#fb923c"], [42, "#ef4444"], [45, "#be185d"]],
      alpha: () => 0.55,
    },
    storm: {
      title: "Storm risk", unit: "", min: 0, max: 2500,
      stops: [[0, "#facc15"], [500, "#facc15"], [1000, "#fb923c"], [1800, "#ef4444"], [2500, "#d946ef"]],
      alpha: (v) => Math.min(0.75, Math.max(0, (v - 100) / 900) * 0.75),
    },
    clouds: {
      title: "Cloud cover %", unit: "%", min: 0, max: 100,
      stops: [[0, "#ffffff"], [100, "#ffffff"]],
      alpha: (v) => (v / 100) * 0.6,
    },
  };

  const state = {
    on: { hikes: true, offroad: true, radar: true, flights: SERVER, heat: false, storm: false, clouds: false, secrets: true, sights: true, traffic: false },
    secrets: [], secretTag: null, secret: null, sights: [], sightKind: null,
    trafficAvailable: false,
    grid: null, // { temp:[], cape:[], cloud:[] }
    radar: { frames: [], idx: 0, playing: false, timer: null, host: "" },
    flights: new Map(), // hex -> flight
    selected: null,
    me: null,
    route: null, // { id, mode, geojson }
    start: null, // manual start point { ll, label, kind }
    trip: null, tripDay: -1,
  };

  // ---------- Helpers ----------
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmtTime = (d) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(d);

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rampColor(stops, v) {
    if (v <= stops[0][0]) return hexToRgb(stops[0][1]);
    for (let i = 1; i < stops.length; i++) {
      if (v <= stops[i][0]) {
        const [v0, c0] = stops[i - 1], [v1, c1] = stops[i];
        const t = (v - v0) / (v1 - v0 || 1);
        const a = hexToRgb(c0), b = hexToRgb(c1);
        return a.map((x, k) => Math.round(x + (b[k] - x) * t));
      }
    }
    return hexToRgb(stops[stops.length - 1][1]);
  }

  async function getJSON(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
  }

  // ---------- Clock ----------
  function tickClock() { $("#bar-clock").textContent = fmtTime(new Date()) + " GST"; }
  tickClock();
  setInterval(tickClock, 15000);

  // ---------- Map ----------
  // ---------- Theme ----------
  function storedTheme() { try { return localStorage.getItem("uae-live-theme"); } catch (_) { return null; } }
  state.theme = storedTheme() || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  document.documentElement.dataset.theme = state.theme;
  const T = () => THEMES[state.theme];

  function setTheme(name) {
    if (name === state.theme) return;
    state.theme = name;
    document.documentElement.dataset.theme = name;
    document.querySelector('meta[name="theme-color"]').setAttribute("content", name === "dark" ? "#14161d" : "#f6f4ef");
    try { localStorage.setItem("uae-live-theme", name); } catch (_) {}
    map.setStyle(T().style, { diff: false }); // our layers are re-added on "style.load"
  }
  $("#btn-theme").addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));

  const map = new maplibregl.Map({
    container: "map",
    style: THEMES[state.theme].style,
    bounds: UAE_BOUNDS,
    fitBoundsOptions: { padding: initialPadding() },
    attributionControl: false,
    maxPitch: 60,
    minZoom: 5,
    maxBounds: [[46.8, 18.8], [61.2, 30.0]],
    dragRotate: true,
    pitchWithRotate: false,
    fadeDuration: 150,
  });
  map.touchZoomRotate.enableRotation();
  if (location.hostname === "localhost") window.__map = map; // handy for debugging in devtools
  map.addControl(new maplibregl.AttributionControl({
    compact: true,
    customAttribution: '3D Museum of the Future: <a href="https://sketchfab.com/3d-models/dubai-museum-of-the-future-33e4c147f2a64cfe8815fac185a6c089" target="_blank" rel="noopener">model</a> by <a href="https://sketchfab.com/mdsamiurr05" target="_blank" rel="noopener">mdsamiurr05</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> (resized and fitted)',
  }), "top-left");
  // Start the compact attribution collapsed (just the ⓘ) so it doesn't cover the map.
  // MapLibre re-expands it whenever sources change; keep it shut unless the user opened it.
  map.once("load", () => {
    const el = document.querySelector(".maplibregl-ctrl-attrib");
    if (!el) return;
    let userOpen = false;
    el.querySelector(".maplibregl-ctrl-attrib-button")?.addEventListener("click", () => {
      userOpen = !userOpen;
      setTimeout(() => el.classList.toggle("maplibregl-compact-show", userOpen));
    });
    const shut = () => { if (!userOpen && el.classList.contains("maplibregl-compact-show")) el.classList.remove("maplibregl-compact-show"); };
    new MutationObserver(shut).observe(el, { attributes: true, attributeFilter: ["class"] });
    shut();
  });

  function initialPadding() {
    const h = window.innerHeight;
    return { top: 120, bottom: Math.min(h * 0.32, 260), left: 24, right: 24 };
  }

  function firstSymbolLayer() {
    const layers = map.getStyle().layers;
    const l = layers.find((x) => x.type === "symbol");
    return l ? l.id : undefined;
  }

  function tintBaseMap() {
    const t = T();
    for (const l of map.getStyle().layers) {
      try {
        if (l.type === "background") map.setPaintProperty(l.id, "background-color", t.bg);
        else if (l.type === "fill" && /water/.test(l.id)) map.setPaintProperty(l.id, "fill-color", t.water);
        else if (l.type === "fill" && /landcover|landuse|park|wood|grass|sand/.test(l.id)) map.setPaintProperty(l.id, "fill-color", t.land);
        else if (l.type === "line" && /waterway/.test(l.id)) map.setPaintProperty(l.id, "line-color", t.water);
        else if (l.type === "line" && /boundary/.test(l.id)) map.setPaintProperty(l.id, "line-color", t.boundary);
      } catch (_) { /* property not settable on this layer; skip */ }
    }
  }

  // ---------- Emirate patterns (tiny doodles tiled across each emirate) ----------
  function makePattern(kind, ink) {
    const S = 64; // 32px @2x
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d");
    g.strokeStyle = g.fillStyle = ink;
    g.lineWidth = 2.2;
    g.lineCap = g.lineJoin = "round";
    const P = (d, fill) => { const p = new Path2D(d); fill ? g.fill(p) : g.stroke(p); };
    switch (kind) {
      case "dunes": P("M2 22 Q12 12 22 20 T42 18 M30 50 Q40 40 50 48 T62 46"); break;
      case "sparkle": P("M16 8 L18 16 L26 18 L18 20 L16 28 L14 20 L6 18 L14 16 Z", true); P("M46 40 l1.2 5 5 1.2 -5 1.2 -1.2 5 -1.2 -5 -5 -1.2 5 -1.2z", true); break;
      case "arches": P("M8 28 V18 Q14 8 20 18 V28 M40 58 V48 Q46 38 52 48 V58"); break;
      case "boats": P("M6 24 H26 L22 29 H10 Z M16 24 V10 L24 21"); P("M38 56 q4-3 8 0 t8 0"); break;
      case "leaves": P("M8 24 Q14 10 24 12 Q20 24 8 24 Z M8 24 L18 16 M40 54 Q46 40 56 42 Q52 54 40 54 Z"); break;
      case "peaks": P("M4 28 L14 12 L19 20 L24 14 L32 28 M36 60 L46 44 L56 60"); break;
      case "waves": P("M2 16 q6-6 12 0 t12 0 t12 0 t12 0 t12 0 M2 48 q6-6 12 0 t12 0 t12 0 t12 0 t12 0"); break;
      case "palms": P("M16 30 Q15 22 17 14 M17 14 Q11 9 6 13 M17 14 Q16 7 10 5 M17 14 Q21 7 27 8 M17 14 Q24 11 28 16 M46 62 Q45 54 47 46 M47 46 Q41 41 36 45 M47 46 Q53 41 58 46"); break;
    }
    const img = g.getImageData(0, 0, S, S);
    return { width: S, height: S, data: new Uint8Array(img.data.buffer) };
  }

  // Map badge for a secret: emirate-coloured disc, white ring, white doodle for its category.
  function makeSecretBadge(tag, color) {
    const S = 64; // 32px @2x
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d");
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 3, 0, Math.PI * 2);
    g.fillStyle = color; g.fill();
    g.lineWidth = 4; g.strokeStyle = "#ffffff"; g.stroke();
    g.save();
    g.translate(S / 2, S / 2); g.scale(1.3, 1.3); g.translate(-12, -12);
    g.strokeStyle = "#ffffff"; g.lineWidth = 2.1; g.lineCap = g.lineJoin = "round";
    g.stroke(new Path2D(TAGS[tag].d));
    g.restore();
    const img = g.getImageData(0, 0, S, S);
    return { width: S, height: S, data: new Uint8Array(img.data.buffer) };
  }

  // Map pin for a sight: emirate-coloured teardrop with a white ring and the sight's doodle.
  function makeSightPin(kind, color) {
    const W = 60, H = 76, r = 26, cx = W / 2, cy = r + 3;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    g.beginPath();
    g.arc(cx, cy, r, Math.PI * 0.8, Math.PI * 0.2);
    g.quadraticCurveTo(cx + r * 0.45, cy + r * 1.05, cx, H - 3);
    g.quadraticCurveTo(cx - r * 0.45, cy + r * 1.05, cx + r * Math.cos(Math.PI * 0.8), cy + r * Math.sin(Math.PI * 0.8));
    g.closePath();
    g.shadowColor = "rgba(0,0,0,0.35)"; g.shadowBlur = 4; g.shadowOffsetY = 1;
    g.fillStyle = color; g.fill();
    g.shadowColor = "transparent";
    g.lineWidth = 4; g.strokeStyle = "#ffffff"; g.stroke();
    g.save();
    g.translate(cx, cy); g.scale(1.25, 1.25); g.translate(-12, -12);
    g.strokeStyle = "#ffffff"; g.lineWidth = 2.1; g.lineCap = g.lineJoin = "round";
    g.stroke(new Path2D(SIGHT_KINDS[kind].d));
    g.restore();
    const img = g.getImageData(0, 0, W, H);
    return { width: W, height: H, data: new Uint8Array(img.data.buffer) };
  }

  const sightsReady = Promise.all([fetch("data/sights.json").then((r) => r.json()), featuresReady]).then(([list]) => {
    state.sights = FEAT.sights ? list.map((x) => ({ ...x, tag: "sight" })) : [];
    if (map.getSource("sights")) map.getSource("sights").setData(sightsFC());
    renderSightList();
    maybeModels();
  }).catch(() => toast("Couldn't load sights"));

  // ---------- Real 3D landmark models (models.js loads three.js + the glTF on demand) ----------
  let modelsMod = null;
  const withModel = () => state.sights.filter((x) => x.model);
  function maybeModels() {
    if (modelsMod || !state.on.sights || map.getZoom() < 12.5) return;
    const b = map.getBounds();
    if (withModel().some((x) => b.contains([x.model.lon, x.model.lat]))) addModelLayers();
  }
  async function addModelLayers() {
    if (!modelsMod) modelsMod = import("./models.js");
    try {
      const mod = await modelsMod;
      for (const x of withModel()) {
        const id = "model-" + x.id;
        if (!map.getLayer(id)) map.addLayer(mod.modelLayer(map, id, x.model), map.getLayer("sights") ? "sights" : undefined);
        map.setLayoutProperty(id, "visibility", state.on.sights ? "visible" : "none");
      }
    } catch (err) {
      modelsMod = null;
      console.warn("3D models unavailable", err);
    }
  }
  map.on("moveend", maybeModels);
  // Tapping the building itself opens its card.
  function modelAt(ll) {
    if (!modelsMod || map.getZoom() < 14) return null;
    return withModel().find((x) => hav([ll.lng, ll.lat], [x.model.lon, x.model.lat]) * 1000 < x.model.length * 0.55) || null;
  }
  function sightsFC() {
    return { type: "FeatureCollection", features: state.sights.map((x) => ({
      type: "Feature",
      properties: { id: x.id, kind: x.kind, emirate: x.emirate, name: x.name },
      geometry: { type: "Point", coordinates: [x.lon, x.lat] },
    })) };
  }
  const findPlace = (id) => state.secrets.find((s) => s.id === id) || state.sights.find((s) => s.id === id) || null;

  const secretsReady = Promise.all([fetch("data/secrets.json").then((r) => r.json()), featuresReady]).then(([list]) => {
    state.secrets = FEAT.trails ? list : list.filter((x) => x.tag !== "trail");
    if (map.getSource("secrets")) map.getSource("secrets").setData(secretsFC());
    renderSecretList();
  }).catch(() => toast("Couldn't load secrets"));

  function secretsFC() {
    return { type: "FeatureCollection", features: state.secrets.map((x) => ({
      type: "Feature",
      properties: { id: x.id, tag: x.tag, emirate: x.emirate, name: x.name },
      geometry: { type: "Point", coordinates: [x.lon, x.lat] },
    })) };
  }

  // Fog of war: everything beyond the UAE is unexplored. Clear inside the real border, then the fog
  // thickens smoothly and is fully opaque ~300 km out (drawn once on a canvas in mercator space).
  const FOG_BOX = [47.6, 19.4, 60.3, 29.4]; // w, s, e, n
  const FOG_KM = 300;
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const fogCache = {};
  function fogImage(color) {
    const key = color + (emiratesData ? ":full" : ":empty");
    if (fogCache[key]) return fogCache[key];
    const [w, s, e, n] = FOG_BOX;
    const W = 1600;
    const pxPerRad = W / (((e - w) * Math.PI) / 180);
    const H = Math.round((mercY(n) - mercY(s)) * pxPerRad);
    const kmPerPx = ((e - w) * 111.32 * Math.cos((24.3 * Math.PI) / 180)) / W;
    const canvas = () => Object.assign(document.createElement("canvas"), { width: W, height: H });
    const cv = canvas(), ctx = cv.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    if (emiratesData) {
      const path = new Path2D();
      const ring = (r) => r.forEach(([x, y], i) => {
        const px = ((x - w) / (e - w)) * W, py = (mercY(n) - mercY(y)) * pxPerRad;
        i ? path.lineTo(px, py) : path.moveTo(px, py);
      });
      for (const f of emiratesData.features) {
        const g = f.geometry;
        const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
        polys.forEach((p) => p.forEach(ring));
      }
      // "Explored" mask: solid inside the border, then concentric strokes that each add a little,
      // so what's left of the fog follows a smoothstep out to the edge.
      const blurKm = 30, reach = FOG_KM - blurKm;
      const mv = canvas(), m = mv.getContext("2d");
      m.fillStyle = m.strokeStyle = "#000";
      m.lineJoin = m.lineCap = "round";
      m.fill(path);
      const N = 40, ease = (u) => u * u * (3 - 2 * u);
      const left = (j) => (j > N ? 1 : ease((j - 1) / N)); // fog left at the inner edge of band j
      for (let j = N; j >= 1; j--) {
        const a = 1 - left(j) / left(j + 1);
        if (a <= 0) continue;
        m.globalAlpha = a;
        m.lineWidth = (2 * reach * j) / N / kmPerPx;
        m.stroke(path);
      }
      // Soften the scalloped halos around islands into one glow (where the browser supports it).
      ctx.globalCompositeOperation = "destination-out";
      if ("filter" in ctx) ctx.filter = `blur(${(blurKm / kmPerPx).toFixed(1)}px)`;
      ctx.drawImage(mv, 0, 0);
      ctx.filter = "none";
      ctx.globalCompositeOperation = "source-over";
    }
    return (fogCache[key] = cv.toDataURL());
  }
  const FOG_CORNERS = [[FOG_BOX[0], FOG_BOX[3]], [FOG_BOX[2], FOG_BOX[3]], [FOG_BOX[2], FOG_BOX[1]], [FOG_BOX[0], FOG_BOX[1]]];
  function fogOutside() {
    const [w, s, e, n] = FOG_BOX;
    return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [
      [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]],
      [[w, s], [w, n], [e, n], [e, s], [w, s]],
    ] } };
  }
  function addFog(t) {
    map.addSource("fog-out", { type: "geojson", data: fogOutside() });
    map.addLayer({ id: "fog-out", type: "fill", source: "fog-out", paint: { "fill-color": t.fog, "fill-antialias": false } });
    map.addSource("fog", { type: "image", url: fogImage(t.fog), coordinates: FOG_CORNERS });
    map.addLayer({ id: "fog", type: "raster", source: "fog", paint: { "raster-fade-duration": 0, "raster-resampling": "linear" } });
  }
  function refreshFog() {
    const src = map.getSource("fog");
    if (!src) return;
    const url = fogImage(T().fog);
    if (src.url === url) return;
    // Swapping the image mid-load aborts the first fetch, so wait for it to settle.
    // (The map rarely goes idle while routes animate, so just retry shortly.)
    if (!map.isSourceLoaded("fog")) return void setTimeout(refreshFog, 250);
    src.updateImage({ url, coordinates: FOG_CORNERS });
  }

  function circlePoly(lon, lat, km, n = 64) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([lon + (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a), lat + (km / 110.57) * Math.sin(a)]);
    }
    return { type: "Feature", properties: { id: "alain" }, geometry: { type: "Polygon", coordinates: [pts] } };
  }

  let emiratesData = null;
  const emiratesReady = fetch("data/emirates.geojson").then((r) => r.json()).then((d) => {
    d.features.push(circlePoly(ALAIN_OASIS.lon, ALAIN_OASIS.lat, ALAIN_OASIS.km));
    emiratesData = d;
    if (map.getSource("emirates")) map.getSource("emirates").setData(d);
    refreshFog();
  }).catch(() => toast("Couldn't load emirate shapes"));

  const byId = (fn) => ["match", ["get", "id"], ...Object.entries(EMIRATES).flatMap(([k, e]) => [k, fn(e, k)]), "#888888"];

  // Everything we draw on top of the base map. Runs on first load and again after a theme switch
  // (setStyle wipes custom sources, layers and images).
  function setupLayers() {
    const t = T();
    tintBaseMap();
    const beforeLabels = firstSymbolLayer();

    // Pattern images
    for (const [k, e] of Object.entries(EMIRATES)) {
      const id = "pat-" + e.pattern;
      if (!map.hasImage(id)) map.addImage(id, makePattern(e.pattern, t.ink), { pixelRatio: 2 });
    }
    if (!map.hasImage("plane")) map.addImage("plane", makePlaneIcon(), { sdf: true, pixelRatio: 2 });


    // Emirates: colour fill + doodle pattern + outline
    map.addSource("emirates", { type: "geojson", data: emiratesData || emptyFC() });
    map.addLayer({
      id: "emirates-fill", type: "fill", source: "emirates",
      paint: {
        "fill-color": byId((e) => e.color),
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, t.fill, 10, t.fill * 0.55, 13, t.fill * 0.25],
      },
    }, beforeLabels);
    map.addLayer({
      id: "emirates-pattern", type: "fill", source: "emirates",
      paint: {
        "fill-pattern": byId((e) => "pat-" + e.pattern),
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 7, 1, 11, 0.4, 13, 0],
      },
    }, beforeLabels);
    map.addLayer({
      id: "emirates-line", type: "line", source: "emirates",
      paint: {
        "line-color": t.outline,
        "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1, 10, 2],
        "line-opacity": 0.9,
      },
    }, beforeLabels);

    // Emirate names + what they're known for
    map.addSource("emirate-labels", {
      type: "geojson",
      data: { type: "FeatureCollection", features: Object.entries(EMIRATES).map(([k, e], i) => ({
        type: "Feature", properties: { id: k, name: e.name.toUpperCase(), spec: e.spec, rank: i },
        geometry: { type: "Point", coordinates: e.label },
      })) },
    });

    // Weather grid overlay (canvas → image source; bilinear resampling smooths it)
    const half = GRID.step / 2;
    map.addSource("grid", {
      type: "image",
      url: makeGridCanvas().toDataURL(),
      coordinates: [
        [GRID.lon0 - half, GRID.lat1 + half], [GRID.lon1 + half, GRID.lat1 + half],
        [GRID.lon1 + half, GRID.lat0 - half], [GRID.lon0 - half, GRID.lat0 - half],
      ],
    });
    map.addLayer({
      id: "grid", type: "raster", source: "grid",
      layout: { visibility: "none" },
      // Fade out as you zoom into a city so streets stay readable.
      paint: { "raster-resampling": "linear", "raster-fade-duration": 0, "raster-opacity": ["interpolate", ["linear"], ["zoom"], 7, 1, 11, 0.35] },
    }, beforeLabels);

    // Traffic (proxied through server.py when TOMTOM_KEY is set)
    map.addSource("traffic", { type: "raster", tiles: [location.origin + "/api/traffic/{z}/{x}/{y}.png"], tileSize: 256, minzoom: 6, maxzoom: 18 });
    map.addLayer({ id: "traffic", type: "raster", source: "traffic", layout: { visibility: "none" }, paint: { "raster-opacity": 0.9 } }, beforeLabels);

    // Radar frames go just under traffic
    addRadarLayers();

    map.addLayer({
      id: "emirate-labels", type: "symbol", source: "emirate-labels",
      layout: {
        "text-field": ["format", ["get", "name"], { "font-scale": 1, "text-font": ["literal", ["Noto Sans Bold"]] },
          "\n", {}, ["get", "spec"], { "font-scale": 0.78, "text-font": ["literal", ["Noto Sans Italic"]] }],
        "text-font": ["Noto Sans Bold"], // OpenFreeMap only serves Noto Sans; the default font would fail
        "text-size": ["interpolate", ["linear"], ["zoom"], 5, 10, 8, 14, 11, 16],
        "text-letter-spacing": 0.06,
        "text-max-width": 12,
        "symbol-sort-key": ["get", "rank"],
        "text-padding": 6,
      },
      paint: {
        "text-color": byId((e) => t.label(e.color)),
        "text-halo-color": t.halo,
        "text-halo-width": 1.6,
        "text-opacity": ["interpolate", ["linear"], ["zoom"], 10, 1, 12, 0],
      },
    });

    // Secrets & easter eggs
    for (const tag of Object.keys(TAGS)) for (const [k, e] of Object.entries(EMIRATES)) {
      const id = `sec-${tag}-${k}`;
      if (!map.hasImage(id)) map.addImage(id, makeSecretBadge(tag, e.color), { pixelRatio: 2 });
    }
    for (const kind of Object.keys(SIGHT_KINDS)) for (const [k, e] of Object.entries(EMIRATES)) {
      const id = `sight-${kind}-${k}`;
      if (!map.hasImage(id)) map.addImage(id, makeSightPin(kind, e.color), { pixelRatio: 2 });
    }
    // In-app route (line + start dot), kept under the secret pins
    map.addSource("route", { type: "geojson", data: state.route?.geojson || emptyFC() });
    map.addLayer({
      id: "route-casing", type: "line", source: "route", filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": state.theme === "dark" ? "#0b0c10" : "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 6, 14, 14] },
    });
    map.addLayer({
      id: "route-line", type: "line", source: "route", filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["coalesce", ["get", "color"], "#4f7cff"], "line-width": ["interpolate", ["linear"], ["zoom"], 6, 3.5, 14, 8] },
    });
    map.addLayer({
      id: "route-start", type: "circle", source: "route", filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-radius": 7, "circle-color": "#ffffff", "circle-stroke-width": 4, "circle-stroke-color": ["coalesce", ["get", "color"], "#4f7cff"] },
    });

    addRouteLayers(t);

    // Trip itinerary: one coloured line per day, numbered stops
    map.addSource("trip", { type: "geojson", data: state.trip?.fc || emptyFC() });
    map.addLayer({
      id: "trip-casing", type: "line", source: "trip", filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": state.theme === "dark" ? "#0b0c10" : "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 6, 14, 12] },
    });
    map.addLayer({
      id: "trip-line", type: "line", source: "trip", filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 6, 3, 14, 7] },
    });
    map.addLayer({
      id: "trip-stops", type: "circle", source: "trip", filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 9, 12, 13], "circle-color": ["get", "color"], "circle-stroke-width": 2.5, "circle-stroke-color": "#ffffff" },
    });
    map.addLayer({
      id: "trip-nums", type: "symbol", source: "trip", filter: ["==", ["geometry-type"], "Point"],
      layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 6, 11, 12, 14], "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "text-color": "#ffffff" },
    });

    map.addSource("secrets", { type: "geojson", data: secretsFC() });
    map.addLayer({
      id: "secrets", type: "symbol", source: "secrets",
      layout: {
        "icon-image": ["concat", "sec-", ["get", "tag"], "-", ["get", "emirate"]],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.7, 9, 0.95, 12, 1.15],
        "icon-padding": 1,
        "text-field": ["step", ["zoom"], "", 9, ["get", "name"]],
        "text-font": ["Noto Sans Bold"],
        "text-size": 12,
        "text-offset": [0, 1.4],
        "text-anchor": "top",
        "text-optional": true,
        "text-max-width": 9,
      },
      paint: {
        "text-color": ["match", ["get", "emirate"], ...Object.entries(EMIRATES).flatMap(([k, e]) => [k, t.label(e.color)]), t.planeText],
        "text-halo-color": t.halo,
        "text-halo-width": 1.5,
      },
    });

    // Monuments & attractions: bigger teardrop pins, named from mid zoom
    map.addSource("sights", { type: "geojson", data: sightsFC() });
    map.addLayer({
      id: "sights", type: "symbol", source: "sights",
      layout: {
        "icon-image": ["concat", "sight-", ["get", "kind"], "-", ["get", "emirate"]],
        "icon-anchor": "bottom",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.75, 9, 1, 12, 1.2],
        "icon-padding": 1,
        "symbol-sort-key": 1,
        "text-field": ["step", ["zoom"], "", 8.5, ["get", "name"]],
        "text-font": ["Noto Sans Bold"],
        "text-size": 12.5,
        "text-offset": [0, 0.3],
        "text-anchor": "top",
        "text-optional": true,
        "text-max-width": 9,
      },
      paint: {
        "text-color": ["match", ["get", "emirate"], ...Object.entries(EMIRATES).flatMap(([k, e]) => [k, t.label(e.color)]), t.planeText],
        "text-halo-color": t.halo,
        "text-halo-width": 1.5,
      },
    });
    applySecretFilter();

    // Flights (always on top)
    map.addSource("flights", { type: "geojson", data: emptyFC() });
    map.addLayer({
      id: "flights", type: "symbol", source: "flights",
      layout: {
        "icon-image": "plane",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.55, 9, 0.85, 12, 1.1],
        "icon-rotate": ["get", "track"],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "text-field": ["step", ["zoom"], "", 8.5, ["get", "callsign"]],
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
        "text-offset": [0, 1.5],
        "text-anchor": "top",
        "text-optional": true,
      },
      paint: {
        "icon-color": [
          "case", ["get", "selected"], t.selected,
          ["get", "ground"], "#8a96a3",
          ["interpolate", ["linear"], ["get", "alt"], 0, "#f59e0b", 10000, "#65a30d", 25000, "#0ea5e9", 40000, "#7c3aed"],
        ],
        "icon-halo-color": t.planeHalo,
        "icon-halo-width": 1,
        "text-color": t.planeText,
        "text-halo-color": t.planeHalo,
        "text-halo-width": 1.2,
      },
    });

    // Fog of war over everything, so nothing outside the UAE shows through (labels, planes, routes).
    addFog(t);
    if (modelsMod) addModelLayers();
    applyLayers();
  }

  map.on("style.load", setupLayers);

  map.once("load", () => {
    map.on("click", "flights", (e) => {
      if (picking) return;
      const f = e.features && e.features[0];
      if (f) selectFlight(f.properties.hex);
    });
    map.on("click", "sights", (e) => {
      if (picking) return;
      const f = e.features && e.features[0];
      if (f) selectSecret(f.properties.id);
    });
    map.on("mouseenter", "sights", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "sights", () => (map.getCanvas().style.cursor = ""));
    map.on("click", "secrets", (e) => {
      if (picking) return;
      const f = e.features && e.features[0];
      if (f) selectSecret(f.properties.id);
    });
    for (const l of ["route-hit", "route-heads"]) {
      map.on("click", l, (e) => {
        if (picking || state.playing) return;
        const f = e.features && e.features[0];
        if (f) selectTrail(f.properties.id);
      });
      map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", l, () => (map.getCanvas().style.cursor = ""));
    }
    map.on("click", "trip-stops", (e) => {
      if (picking) return;
      const f = e.features && e.features[0];
      if (f && f.properties.id) selectSecret(f.properties.id);
    });
    map.on("mouseenter", "trip-stops", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "trip-stops", () => (map.getCanvas().style.cursor = ""));
    map.on("mouseenter", "secrets", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "secrets", () => (map.getCanvas().style.cursor = ""));
    map.on("mouseenter", "flights", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "flights", () => (map.getCanvas().style.cursor = ""));
    map.on("click", (e) => {
      if (picking) return;
      const hits = map.queryRenderedFeatures(e.point, { layers: ["flights", "sights", "secrets", "trip-stops", "route-hit", "route-heads"].filter((l) => map.getLayer(l)) });
      if (hits.length || state.playing) return;
      const mx = modelAt(e.lngLat);
      if (mx) { selectSecret(mx.id); return; }
      if (state.trail) { selectTrail(null); return; }
      if (state.selected) selectFlight(null);
      else if (state.city) selectCity(null);
      else if (state.secret) selectSecret(null);
    });

    featuresReady.then(() => { if (FEAT.cities) createCityMarkers(); });
    loadRadar();
    loadWeather();
    pollFlights();

    setInterval(loadRadar, RADAR_POLL_MS);
    setInterval(loadWeather, WEATHER_POLL_MS);
    setInterval(pollFlights, FLIGHT_POLL_MS);
    requestAnimationFrame(animateFlights);
  });

  const emptyFC = () => ({ type: "FeatureCollection", features: [] });

  function makePlaneIcon() {
    const s = 56; // 28px @2x
    const cv = document.createElement("canvas");
    cv.width = cv.height = s;
    const ctx = cv.getContext("2d");
    const p = new Path2D("M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z");
    ctx.translate(s / 2, s / 2);
    ctx.scale(s / 26, s / 26);
    ctx.translate(-11.5, -12.5);
    ctx.fillStyle = "#fff";
    ctx.fill(p);
    const img = ctx.getImageData(0, 0, s, s);
    return { width: s, height: s, data: new Uint8Array(img.data.buffer) };
  }

  // ---------- Layer chips ----------
  function renderChips() {
    const wrap = $("#chips");
    wrap.innerHTML = "";
    const tb = document.createElement("button");
    tb.className = "chip trip-chip";
    tb.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3z"/><path d="M9 4v13M15 7v13"/></svg><span>Plan a trip</span>`;
    tb.addEventListener("click", openPlanner);
    wrap.appendChild(tb);
    tb.toggleAttribute("data-off", !FEAT.tripPlanner);
    for (const l of LAYERS) {
      if (FEAT[l.flag || l.id] === false) continue;
      const b = document.createElement("button");
      b.className = "chip";
      b.dataset.id = l.id;
      b.setAttribute("aria-pressed", String(!!state.on[l.id]));
      if ((l.id === "traffic" && !state.trafficAvailable) || (l.id === "flights" && !SERVER)) b.classList.add("locked");
      b.innerHTML = `<svg viewBox="0 0 24 24">${l.icon}</svg><span>${l.label}</span>`;
      b.addEventListener("click", () => toggleLayer(l.id));
      wrap.appendChild(b);
    }
  }

  function toggleLayer(id) {
    if (id === "flights" && !SERVER) {
      toast("Live flights need the local server (python3 server.py). The web version can't reach them.");
      return;
    }
    if (id === "traffic" && !state.trafficAvailable) {
      toast("Traffic needs a TomTom key. Start the server with TOMTOM_KEY=…");
      return;
    }
    const layer = LAYERS.find((l) => l.id === id);
    const next = !state.on[id];
    if (layer.grid && next) for (const l of LAYERS) if (l.grid) state.on[l.id] = false;
    state.on[id] = next;
    if (navigator.vibrate) navigator.vibrate(8);
    document.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(!!state.on[c.dataset.id])));
    applyLayers();
  }

  function activeGrid() { return LAYERS.find((l) => l.grid && state.on[l.id])?.id || null; }

  function applyLayers() {
    if (!map.getLayer("flights")) return;
    map.setLayoutProperty("flights", "visibility", state.on.flights ? "visible" : "none");
    map.setLayoutProperty("traffic", "visibility", state.on.traffic ? "visible" : "none");
    if (map.getLayer("secrets")) map.setLayoutProperty("secrets", "visibility", state.on.secrets ? "visible" : "none");
    applySecretFilter();
    applyTripDay();
    applyRouteLayers();
    if (map.getLayer("sights")) map.setLayoutProperty("sights", "visibility", state.on.sights ? "visible" : "none");
    for (const x of state.sights) if (x.model && map.getLayer("model-" + x.id)) map.setLayoutProperty("model-" + x.id, "visibility", state.on.sights ? "visible" : "none");
    if (state.on.sights) maybeModels();
    const sel = state.secret && findPlace(state.secret);
    if (sel && !state.on[sel.kind ? "sights" : "secrets"]) selectSecret(null);
    showRadarFrame(state.radar.idx);
    $("#radar-player").classList.toggle("disabled", !state.on.radar);
    if (!state.on.radar) stopRadar();

    const g = activeGrid();
    map.setLayoutProperty("grid", "visibility", g && state.grid ? "visible" : "none");
    if (g) drawGrid(g);
    renderLegend(g);
    if (!state.on.flights && state.selected) selectFlight(null);
  }

  // Heat uses today's own min..max so hotspots stand out whatever the season.
  function heatRamp(vals) {
    const v = vals.filter((x) => x != null);
    let min = Math.floor(Math.min(...v)), max = Math.ceil(Math.max(...v));
    if (max - min < 6) { const mid = (max + min) / 2; min = Math.floor(mid - 3); max = Math.ceil(mid + 3); }
    const cols = ["#2563eb", "#22d3ee", "#4ade80", "#facc15", "#fb923c", "#ef4444"];
    return {
      ...RAMPS.heat, min, max,
      stops: cols.map((c, i) => [min + ((max - min) * i) / (cols.length - 1), c]),
      alpha: () => 0.5,
    };
  }

  function renderLegend(id) {
    const el = $("#legend");
    if (!id) { el.hidden = true; return; }
    const r = id === "heat" && state.legend?.title === RAMPS.heat.title ? state.legend : RAMPS[id];
    el.hidden = false;
    $("#legend-title").textContent = r.title;
    const span = r.max - r.min;
    const stops = r.stops.map(([v, c]) => `${c} ${(((v - r.min) / span) * 100).toFixed(0)}%`).join(",");
    $("#legend-ramp").style.background = id === "clouds"
      ? "linear-gradient(90deg, rgba(255,255,255,0.05), rgba(255,255,255,0.7))"
      : `linear-gradient(90deg, ${stops})`;
    $("#legend-min").textContent = r.min + r.unit;
    $("#legend-max").textContent = r.max + r.unit;
  }

  // ---------- Weather grid ----------
  function makeGridCanvas() {
    const c = document.createElement("canvas");
    c.width = GRID.cols;
    c.height = GRID.rows;
    return c;
  }

  function drawGrid(id) {
    if (!state.grid) return;
    const key = { heat: "temp", storm: "storm", clouds: "cloud" }[id];
    const vals = state.grid[key];
    let r = RAMPS[id];
    if (id === "heat") r = heatRamp(vals);
    state.legend = r;
    const c = makeGridCanvas();
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(GRID.cols, GRID.rows);
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i] ?? r.min;
      const [R, G, B] = rampColor(r.stops, v);
      // Feather the outer two rings so the overlay melts into the map instead of ending in a hard box.
      const row = Math.floor(i / GRID.cols), col = i % GRID.cols;
      const edge = Math.min(row, col, GRID.rows - 1 - row, GRID.cols - 1 - col);
      const feather = edge === 0 ? 0 : edge === 1 ? 0.55 : 1;
      img.data[i * 4] = R;
      img.data[i * 4 + 1] = G;
      img.data[i * 4 + 2] = B;
      img.data[i * 4 + 3] = Math.round(clamp(r.alpha(v), 0, 1) * feather * 255);
    }
    ctx.putImageData(img, 0, 0);
    map.getSource("grid").updateImage({ url: c.toDataURL() });
  }

  async function loadWeather() {
    // Grid
    const lats = [], lons = [];
    for (let r = 0; r < GRID.rows; r++) {
      for (let c = 0; c < GRID.cols; c++) {
        lats.push((GRID.lat1 - r * GRID.step).toFixed(2));
        lons.push((GRID.lon0 + c * GRID.step).toFixed(2));
      }
    }
    const gridUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lats.join(",")}&longitude=${lons.join(",")}&current=temperature_2m,cape,cloud_cover`;
    const cityUrl = `https://api.open-meteo.com/v1/forecast?latitude=${CITIES.map((c) => c.lat).join(",")}&longitude=${CITIES.map((c) => c.lon).join(",")}` +
      `&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation,cape,relative_humidity_2m&hourly=precipitation_probability&forecast_hours=6&timezone=${encodeURIComponent(TZ)}`;

    const [grid, cities] = await Promise.allSettled([getJSON(gridUrl), getJSON(cityUrl)]);

    if (grid.status === "fulfilled") {
      const arr = Array.isArray(grid.value) ? grid.value : [grid.value];
      state.grid = {
        temp: arr.map((d) => d.current?.temperature_2m),
        cape: arr.map((d) => d.current?.cape),
        cloud: arr.map((d) => d.current?.cloud_cover),
      };
      // Storm risk: CAPE (fuel for thunderstorms) scaled down under clear skies,
      // since big CAPE with no cloud rarely turns into rain or hail.
      state.grid.storm = state.grid.cape.map((cape, i) => {
        const cloud = state.grid.cloud[i] ?? 0;
        return cape == null ? null : cape * clamp((cloud + 20) / 80, 0.25, 1);
      });
      applyLayers();
    }
    if (cities.status === "fulfilled") {
      const arr = Array.isArray(cities.value) ? cities.value : [cities.value];
      CITIES.forEach((c, i) => {
        const d = arr[i];
        if (!d) return;
        c.now = d.current;
        c.rain6h = Math.max(0, ...(d.hourly?.precipitation_probability || []).filter((x) => x != null));
      });
      renderCities();
    }
    if (grid.status === "rejected" && cities.status === "rejected") toast("Couldn't load weather. Will retry.");
    renderStats();
  }

  // WMO weather codes → simple icon
  function wxKind(code) {
    if (code == null) return "sun";
    if (code >= 95) return "storm";
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
    if (code === 45 || code === 48) return "fog";
    if (code >= 2) return "cloud";
    return "sun";
  }
  const WX_ICONS = {
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5" fill="#fbbf24"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    cloud: '<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="3.5" fill="#fbbf24"/><path d="M7 19a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17 11.5 3.75 3.75 0 0 1 17 19z" fill="#cbd5e1"/></svg>',
    rain: '<svg viewBox="0 0 24 24" stroke-linecap="round"><path d="M7 15a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17 7.5 3.75 3.75 0 0 1 17 15z" fill="#94a3b8"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3" stroke="#4cc2ff" stroke-width="2"/></svg>',
    storm: '<svg viewBox="0 0 24 24"><path d="M7 15a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17 7.5 3.75 3.75 0 0 1 17 15z" fill="#64748b"/><path d="M13 13l-3 5h3l-2 4" stroke="#facc15" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    fog: '<svg viewBox="0 0 24 24" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"><path d="M4 9h16M6 13h12M4 17h16"/></svg>',
  };

  const WX_TEXT = { sun: "Sunny", cloud: "Some cloud", rain: "Rain", storm: "Thunderstorm", fog: "Foggy" };

  function renderCities() {
    const wrap = $("#cities");
    wrap.innerHTML = "";
    for (const c of CITIES) {
      const b = document.createElement("button");
      b.className = "city" + (c.now ? "" : " skeleton") + (state.city === c ? " active" : "");
      b.style.setProperty("--c", c.c1);
      const t = c.now ? Math.round(c.now.temperature_2m) + "°" : "––";
      const wet = c.rain6h >= 30;
      const meta = c.now
        ? (wet ? `rain ${c.rain6h}%` : WX_TEXT[wxKind(c.now.weather_code)]) + ` · ${Math.round(c.now.wind_speed_10m)} km/h`
        : "loading…";
      b.innerHTML = `${doodle(c.name, "city-doodle")}
        <div class="city-name">${c.name}</div>
        <div class="city-temp">${t}</div>
        <div class="city-meta">${meta}</div>`;
      b.addEventListener("click", () => selectCity(c));
      wrap.appendChild(b);
    }
    const dubai = CITIES[0].now;
    if (dubai) $("#bar-temp").textContent = `Dubai ${Math.round(dubai.temperature_2m)}°`;
    updateCityMarkers();
    if (state.city) renderCityPeek();
  }

  // ---------- City markers ----------
  function createCityMarkers() {
    for (const c of CITIES) {
      const el = document.createElement("button");
      el.className = "pin";
      el.setAttribute("aria-label", c.name);
      el.style.setProperty("--c", c.c1);
      el.innerHTML = `<span class="pin-bubble">${doodle(c.name, "pin-doodle")}<b class="pin-temp">––</b></span><span class="pin-name">${c.name}</span>`;
      el.addEventListener("click", (e) => { e.stopPropagation(); selectCity(c); });
      // MapLibre owns the wrapper's transform for positioning, so animations go on the inner button.
      const wrap = document.createElement("div");
      wrap.className = "pin-wrap";
      wrap.appendChild(el);
      c.marker = new maplibregl.Marker({ element: wrap, anchor: "bottom" }).setLngLat([c.lon, c.lat]).addTo(map);
      c.wrap = wrap;
      c.el = el;
    }
    // c.z is how far past the "whole UAE" zoom you must be before a city's pin appears,
    // so close neighbours (Sharjah, Ajman) don't pile on top of Dubai.
    const base = map.getZoom() - 0.05;
    const onZoom = () => {
      const z = map.getZoom() - base;
      for (const c of CITIES) {
        c.el.classList.toggle("hidden", z < c.z && state.city !== c);
        c.el.classList.toggle("named", z >= 2.4);
      }
    };
    map.on("zoom", onZoom);
    onZoom();
  }

  function updateCityMarkers() {
    for (const c of CITIES) {
      if (!c.el) continue;
      c.el.querySelector(".pin-temp").textContent = c.now ? Math.round(c.now.temperature_2m) + "°" : "––";
      c.el.classList.toggle("active", state.city === c);
      c.wrap.style.zIndex = state.city === c ? 5 : "";
    }
  }

  function selectCity(c) {
    if (c && state.route) clearRoute(false);
    if (state.selected) selectFlight(null);
    if (c && state.secret) clearSecret();
    state.city = c;
    showPeek(c ? "city" : "main");
    if (c) {
      renderCityPeek();
      if (sheet.state !== "peek") setSheet("peek"); else measurePeek();
      map.flyTo({ center: [c.lon, c.lat], zoom: 10.2, speed: 1.4, curve: 1.3, padding: sheetPadding(), essential: true });
      c.el?.classList.remove("boing");
      void c.el?.offsetWidth;
      c.el?.classList.add("boing");
      if (navigator.vibrate) navigator.vibrate(8);
    }
    document.querySelectorAll(".city").forEach((el, i) => el.classList.toggle("active", CITIES[i] === c));
    updateCityMarkers();
  }

  function renderCityPeek() {
    const c = state.city;
    if (!c) return;
    const box = $("#peek-city");
    box.style.setProperty("--c", c.c1);
    $("#cp-doodle").innerHTML = doodle(c.name, "cp-svg");
    $("#cp-name").textContent = c.name;
    $("#cp-tag").textContent = c.tag;
    const n = c.now;
    $("#cp-temp").textContent = n ? Math.round(n.temperature_2m) + "°" : "––";
    $("#cp-cond").textContent = n ? WX_TEXT[wxKind(n.weather_code)] : "";
    $("#cp-feels").textContent = n ? Math.round(n.apparent_temperature) + "°" : "–";
    $("#cp-wind").textContent = n ? Math.round(n.wind_speed_10m) + " km/h" : "–";
    $("#cp-hum").textContent = n ? Math.round(n.relative_humidity_2m) + "%" : "–";
    $("#cp-rain").textContent = c.rain6h != null ? c.rain6h + "%" : "–";
  }

  function showPeek(which) {
    if (which === "main" && state.trip) which = "trip";
    $("#peek-trip").hidden = which !== "trip";
    $("#peek-main").hidden = which !== "main";
    $("#peek-flight").hidden = which !== "flight";
    $("#peek-city").hidden = which !== "city";
    $("#peek-secret").hidden = which !== "secret";
    $("#peek-route").hidden = which !== "route";
    $("#peek-trail").hidden = which !== "trail";
    if (which !== "trail" && which !== "route" && state.trail) { stopPlay(); state.trail = null; applyRouteLayers(); renderTrailList(); }
    measurePeek();
  }
  $("#cp-close").addEventListener("click", (e) => { e.stopPropagation(); selectCity(null); });

  function stormLabel(cape) {
    if (cape == null) return "–";
    if (cape >= 1500) return "High";
    if (cape >= 700) return "Moderate";
    if (cape >= 250) return "Low";
    return "Minimal";
  }

  function renderStats() {
    const flightsInUAE = [...state.flights.values()].filter((f) => f.lon >= 51 && f.lon <= 57 && f.lat >= 22 && f.lat <= 26.6).length;
    $("#st-flights").textContent = state.flights.size ? flightsInUAE : "–";

    let hottest = null;
    for (const c of CITIES) if (c.now && (!hottest || c.now.temperature_2m > hottest.now.temperature_2m)) hottest = c;
    $("#st-hot").textContent = hottest ? Math.round(hottest.now.temperature_2m) + "°" : "–";

    const rainMax = Math.max(-1, ...CITIES.map((c) => c.rain6h ?? -1));
    $("#st-rain").textContent = rainMax < 0 ? "–" : rainMax + "%";

    const capeMax = state.grid ? Math.max(...state.grid.cape.filter((x) => x != null)) : null;
    const stormMax = state.grid ? Math.max(...state.grid.storm.filter((x) => x != null)) : null;
    $("#st-storm").textContent = stormLabel(stormMax);

    // Cards
    const cards = [];
    if (hottest) cards.push(card("Hottest city", `${Math.round(hottest.now.temperature_2m)}°`, hottest.name, "hot", "#ff7a3c"));
    const coolest = CITIES.filter((c) => c.now).sort((a, b) => a.now.temperature_2m - b.now.temperature_2m)[0];
    if (coolest) cards.push(card("Coolest city", `${Math.round(coolest.now.temperature_2m)}°`, coolest.name, "cool", "#3ec5ff"));
    const wettest = CITIES.filter((c) => c.rain6h != null).sort((a, b) => b.rain6h - a.rain6h)[0];
    if (wettest) cards.push(card("Rain chance, next 6h", `${wettest.rain6h}%`, wettest.rain6h > 0 ? wettest.name : "Dry everywhere", "rain", "#7b8cff"));
    if (capeMax != null) cards.push(card("Storm energy (CAPE)", `${Math.round(capeMax)}`, `J/kg peak · risk ${stormLabel(stormMax).toLowerCase()}`, "storm", "#ffd400"));
    if (state.flights.size) {
      const air = [...state.flights.values()].filter((f) => !f.ground);
      cards.push(card("Aircraft tracked", `${air.length}`, "within 250 nm", "plane", "#b86dff"));
      const highest = air.sort((a, b) => (b.alt || 0) - (a.alt || 0))[0];
      if (highest) cards.push(card("Highest flight", `${Math.round((highest.alt || 0) / 100) * 100} ft`, highest.callsign || highest.hex, "up", "#00e0c6"));
    }
    $("#now-cards").innerHTML = cards.join("");
  }
  const card = (label, value, note, icon, color) =>
    `<div class="card" style="--accent:${color}"><div class="card-icon">${mini(icon)}</div><div class="card-label">${label}</div><div class="card-value">${value}</div><div class="card-note">${note}</div></div>`;

  // ---------- Radar ----------
  async function loadRadar() {
    try {
      const d = await getJSON("https://api.rainviewer.com/public/weather-maps.json");
      const frames = [...(d.radar?.past || []), ...(d.radar?.nowcast || [])];
      if (!frames.length) throw new Error("no frames");
      const nowSec = Date.now() / 1000;
      // Remove old layers, add new ones (shown one at a time by swapping opacity)
      for (const f of state.radar.frames) {
        if (map.getLayer(f.layer)) map.removeLayer(f.layer);
        if (map.getSource(f.layer)) map.removeSource(f.layer);
      }
      state.radar.host = d.host;
      state.radar.frames = frames.map((f) => ({
        time: f.time, layer: `radar-${f.time}`, tile: f.path.split("/").pop(), future: f.time > nowSec,
      }));
      addRadarLayers();
      const lastPast = state.radar.frames.filter((f) => !f.future).length - 1;
      const range = $("#radar-range");
      range.max = String(state.radar.frames.length - 1);
      if (!state.radar.playing) state.radar.idx = Math.max(0, lastPast);
      showRadarFrame(state.radar.idx);
    } catch (e) {
      console.warn("radar", e);
      if (!state.radar.frames.length) $("#radar-time").textContent = "Radar unavailable, retrying…";
      clearTimeout(state.radar.retry);
      state.radar.retry = setTimeout(loadRadar, 20000);
    }
  }

  function addRadarLayers() {
    const before = map.getLayer("traffic") ? "traffic" : firstSymbolLayer();
    for (const f of state.radar.frames) {
      if (map.getLayer(f.layer)) continue;
      map.addSource(f.layer, {
        type: "raster",
        tiles: [SERVER ? `${location.origin}/api/radar/${f.tile}/256/{z}/{x}/{y}/2/1_1.png`
          : `${state.radar.host || "https://tilecache.rainviewer.com"}/v2/radar/${f.tile}/256/{z}/{x}/{y}/2/1_1.png`],
        tileSize: 256,
        maxzoom: 7,
        attribution: '<a href="https://www.rainviewer.com/" target="_blank">RainViewer</a>',
      });
      map.addLayer({
        id: f.layer, type: "raster", source: f.layer,
        layout: { visibility: "none" },
        paint: { "raster-opacity": 0, "raster-opacity-transition": { duration: 250 }, "raster-fade-duration": 0, "raster-resampling": "linear" },
      }, before);
    }
    showRadarFrame(state.radar.idx);
  }

  function showRadarFrame(i) {
    const fr = state.radar.frames;
    if (!fr.length) return;
    i = clamp(i, 0, fr.length - 1);
    state.radar.idx = i;
    // Only the shown frame loads tiles until the user plays the loop; then all frames
    // stay "visible" at opacity 0 so they're preloaded and frame swaps are instant.
    const preload = state.radar.preload && state.on.radar;
    fr.forEach((f, k) => {
      if (!map.getLayer(f.layer)) return;
      const show = state.on.radar && k === i;
      map.setLayoutProperty(f.layer, "visibility", show || preload ? "visible" : "none");
      map.setPaintProperty(f.layer, "raster-opacity", show ? 0.8 : 0);
    });
    const f = fr[i];
    const mins = Math.round((f.time * 1000 - Date.now()) / 60000);
    const rel = Math.abs(mins) < 5 ? "now" : mins < 0 ? `${-mins} min ago` : `in ${mins} min`;
    $("#radar-time").textContent = `${fmtTime(new Date(f.time * 1000))} · ${rel}`;
    const range = $("#radar-range");
    range.value = String(i);
    range.style.setProperty("--pct", `${(i / Math.max(1, fr.length - 1)) * 100}%`);
  }

  function playRadar() {
    if (!state.radar.frames.length) return;
    state.radar.playing = true;
    state.radar.preload = true;
    $("#radar-play").classList.add("playing");
    const step = () => {
      const n = state.radar.frames.length;
      const next = (state.radar.idx + 1) % n;
      showRadarFrame(next);
      state.radar.timer = setTimeout(step, next === n - 1 ? 1400 : 550);
    };
    if (state.radar.idx >= state.radar.frames.length - 1) showRadarFrame(0);
    state.radar.timer = setTimeout(step, 550);
  }
  function stopRadar() {
    state.radar.playing = false;
    clearTimeout(state.radar.timer);
    $("#radar-play").classList.remove("playing");
  }
  $("#radar-play").addEventListener("click", () => (state.radar.playing ? stopRadar() : playRadar()));
  $("#radar-range").addEventListener("input", (e) => { stopRadar(); state.radar.preload = true; showRadarFrame(+e.target.value); });

  // ---------- Flights ----------
  async function pollFlights() {
    if (document.hidden || !state.on.flights || !SERVER) return;
    try {
      const d = await getJSON("/api/flights");
      const now = performance.now();
      const seen = new Set();
      for (const a of d.ac || []) {
        if (a.lat == null || a.lon == null) continue;
        const hex = a.hex;
        seen.add(hex);
        const ground = a.alt_baro === "ground";
        const ageMs = (a.seen_pos ?? a.seen ?? 0) * 1000;
        const prev = state.flights.get(hex);
        const f = prev || { hex };
        // Start the new fix from where we're currently drawing it, so updates glide instead of jumping.
        if (prev && prev.drawLat != null) { f.fromLat = prev.drawLat; f.fromLon = prev.drawLon; f.blendStart = now; }
        else { f.fromLat = null; }
        Object.assign(f, {
          lat: a.lat, lon: a.lon, t0: now - ageMs,
          gs: ground ? (a.gs || 0) : (a.gs || 0),
          track: a.track ?? a.true_heading ?? prev?.track ?? 0,
          alt: ground ? 0 : (typeof a.alt_baro === "number" ? a.alt_baro : a.alt_geom || 0),
          ground,
          vs: a.baro_rate ?? a.geom_rate ?? null,
          callsign: (a.flight || "").trim(),
          reg: a.r || "", type: a.t || "", desc: a.desc || "", squawk: a.squawk || "",
        });
        state.flights.set(hex, f);
      }
      for (const hex of state.flights.keys()) if (!seen.has(hex)) state.flights.delete(hex);
      if (state.selected && !state.flights.has(state.selected)) selectFlight(null);
      if (state.selected) renderFlight();
      renderStats();
    } catch (e) {
      /* keep last data; retry next tick */
    }
  }

  const KT_TO_MS = 0.514444;
  let lastFlightDraw = 0;
  function animateFlights(ts) {
    requestAnimationFrame(animateFlights);
    if (!state.on.flights || document.hidden || ts - lastFlightDraw < 33) return; // ~30fps is plenty
    lastFlightDraw = ts;
    const src = map.getSource("flights");
    if (!src) return;
    const features = [];
    for (const f of state.flights.values()) {
      const dt = clamp((ts - f.t0) / 1000, 0, 45);
      const dist = f.ground ? 0 : f.gs * KT_TO_MS * dt;
      const rad = (f.track * Math.PI) / 180;
      let lat = f.lat + (dist * Math.cos(rad)) / 111320;
      let lon = f.lon + (dist * Math.sin(rad)) / (111320 * Math.cos((f.lat * Math.PI) / 180));
      if (f.fromLat != null) {
        const k = clamp((ts - f.blendStart) / 1200, 0, 1);
        const e = 1 - Math.pow(1 - k, 3);
        lat = f.fromLat + (lat - f.fromLat) * e;
        lon = f.fromLon + (lon - f.fromLon) * e;
        if (k >= 1) f.fromLat = null;
      }
      f.drawLat = lat; f.drawLon = lon;
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties: { hex: f.hex, track: f.track, alt: f.alt, ground: f.ground, callsign: f.callsign, selected: f.hex === state.selected },
      });
    }
    src.setData({ type: "FeatureCollection", features });
  }

  function selectFlight(hex) {
    if (hex && state.route) clearRoute(false);
    state.selected = hex;
    if (hex && state.secret) clearSecret();
    if (hex && state.city) { state.city = null; updateCityMarkers(); document.querySelectorAll(".city.active").forEach((el) => el.classList.remove("active")); }
    showPeek(hex ? "flight" : "main");
    if (hex) {
      renderFlight();
      if (sheet.state !== "peek") setSheet("peek");
      else measurePeek();
      const f = state.flights.get(hex);
      if (f) map.easeTo({ center: [f.drawLon ?? f.lon, f.drawLat ?? f.lat], padding: sheetPadding(), duration: 600 });
      if (navigator.vibrate) navigator.vibrate(10);
    } else {
      measurePeek();
    }
  }
  function renderFlight() {
    const f = state.flights.get(state.selected);
    if (!f) return;
    $("#fl-callsign").textContent = f.callsign || f.reg || f.hex.toUpperCase();
    $("#fl-sub").textContent = [f.desc || f.type, f.reg].filter(Boolean).join(" · ") || "Unknown aircraft";
    $("#fl-alt").textContent = f.ground ? "Ground" : `${Math.round(f.alt).toLocaleString()} ft`;
    $("#fl-spd").textContent = `${Math.round(f.gs)} kt`;
    $("#fl-hdg").textContent = `${Math.round(f.track)}°`;
    $("#fl-vs").textContent = f.vs == null ? "—" : `${f.vs > 0 ? "+" : ""}${Math.round(f.vs).toLocaleString()} fpm`;
  }
  $("#fl-close").addEventListener("click", (e) => { e.stopPropagation(); selectFlight(null); });

  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollFlights(); });

  // ---------- Bottom sheet ----------
  const sheetEl = $("#sheet");
  const grab = $("#sheet-grab");
  const content = $("#sheet-content");
  const sheet = { state: "peek", y: window.innerHeight, peekH: 170 };

  function snaps() {
    const h = window.innerHeight;
    const topGap = Math.max(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-top")) || 0, 0) + 56;
    return {
      peek: h - sheet.peekH,
      half: Math.round(h * 0.45),
      full: topGap,
    };
  }

  function measurePeek() {
    const safeBottom = parseFloat(getComputedStyle(content).paddingBottom) - 24 || 0;
    sheet.peekH = grab.offsetHeight + Math.max(safeBottom, 0) + 2;
    if (sheet.state === "peek") setSheet("peek", false);
  }

  function setY(y) {
    sheet.y = y;
    sheetEl.style.transform = `translate3d(0, ${y}px, 0)`;
    document.documentElement.style.setProperty("--sheet-top", `${y}px`);
    document.body.classList.toggle("sheet-high", y < window.innerHeight * 0.6);
  }

  function setSheet(name, animate = true) {
    sheet.state = name;
    sheetEl.dataset.state = name;
    if (name !== "full") content.scrollTop = 0;
    sheetEl.classList.toggle("animating", animate);
    setY(snaps()[name]);
    if (animate) {
      // Keep floating legend in sync during the CSS transition.
      const start = performance.now();
      const follow = (t) => {
        const m = new DOMMatrixReadOnly(getComputedStyle(sheetEl).transform);
        document.documentElement.style.setProperty("--sheet-top", `${m.m42}px`);
        if (t - start < 450) requestAnimationFrame(follow);
        else document.documentElement.style.setProperty("--sheet-top", `${sheet.y}px`);
      };
      requestAnimationFrame(follow);
    }
  }

  function sheetPadding() {
    const visible = window.innerHeight - snaps().peek;
    return { top: 110, bottom: visible + 20, left: 30, right: 30 };
  }

  // Drag: from the header always; from the content unless it's scrolled into its list.
  let drag = null;
  function onDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    const fromContent = content.contains(e.target);
    if (fromContent && sheet.state === "full" && content.scrollTop > 0) return;
    if (e.target.closest("input[type=range], .cities, .secret-tags, .trail-list")) return;
    drag = { startY: e.clientY, y0: sheet.y, startState: sheet.state, moved: false, fromContent, samples: [{ y: e.clientY, t: e.timeStamp }], id: e.pointerId };
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(dy) < 6) return;
      // In full state, an upward drag on the content means "scroll", not "move the sheet".
      if (drag.fromContent && sheet.state === "full" && dy < 0) { drag = null; return; }
      drag.moved = true;
      sheetEl.classList.remove("animating");
      try { sheetEl.setPointerCapture(e.pointerId); } catch (_) {}
    }
    const s = snaps();
    let y = drag.y0 + dy;
    if (y < s.full) y = s.full - Math.sqrt(s.full - y) * 2; // rubber band
    if (y > s.peek) y = s.peek + Math.sqrt(y - s.peek) * 3;
    setY(y);
    drag.samples.push({ y: e.clientY, t: e.timeStamp });
    if (drag.samples.length > 6) drag.samples.shift();
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    const a = d.samples[0], b = d.samples[d.samples.length - 1];
    const v = (b.y - a.y) / Math.max(1, b.t - a.t); // px/ms, + = down
    const s = snaps();
    const projected = sheet.y + v * 220;
    const order = ["full", "half", "peek"];
    let best = order.reduce((acc, k) => (Math.abs(s[k] - projected) < Math.abs(s[acc] - projected) ? k : acc), "peek");
    const moved = sheet.y - d.y0;
    // A flick, or a deliberate drag, moves one stop in that direction (like iOS sheets).
    if (Math.abs(v) > 0.5 || (Math.abs(moved) > 60 && best === d.startState)) {
      const dir = Math.abs(v) > 0.5 ? Math.sign(v) : Math.sign(moved);
      best = order[clamp(order.indexOf(d.startState) + dir, 0, 2)];
    }
    setSheet(best);
    // Swallow the click that follows a drag
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    sheetEl.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => sheetEl.removeEventListener("click", swallow, { capture: true }), 50);
  }

  sheetEl.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  $(".handle").addEventListener("click", () => setSheet(sheet.state === "peek" ? "half" : "peek"));
  // Tapping the map collapses an open sheet
  map.on("movestart", (e) => { if (e.originalEvent && sheet.state !== "peek") setSheet("peek"); });

  window.addEventListener("resize", () => setSheet(sheet.state, false));

  // ---------- Buttons ----------
  $("#btn-reset").addEventListener("click", () => {
    map.fitBounds(UAE_BOUNDS, { padding: sheetPadding(), bearing: 0, pitch: 0, duration: 900 });
  });

  let meMarker = null, watchId = null;
  function showMe(ll) {
    if (!meMarker) {
      const el = document.createElement("div");
      el.className = "me-dot";
      meMarker = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map);
    } else meMarker.setLngLat(ll);
    return ll;
  }
  $("#btn-locate").addEventListener("click", () => {
    if (!navigator.geolocation) return chooseStart();
    const go = (pos) => showMe([pos.coords.longitude, pos.coords.latitude]);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const ll = go(pos);
        $("#btn-locate").classList.add("active");
        map.flyTo({ center: ll, zoom: 12, padding: sheetPadding(), speed: 1.4 });
        if (watchId == null) watchId = navigator.geolocation.watchPosition(go, () => {}, { enableHighAccuracy: true });
      },
      () => { toast("Couldn't get your location. Set it by hand instead."); chooseStart(); },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  // ---------- Secrets ----------
  function clearSecret() {
    state.secret = null;
    document.querySelectorAll(".secret-item.active").forEach((el) => el.classList.remove("active"));
  }

  function selectSecret(id) {
    if (state.route) clearRoute(false);
    const x = id ? findPlace(id) : null;
    if (x) {
      if (state.selected) { state.selected = null; }
      if (state.city) { state.city = null; updateCityMarkers(); document.querySelectorAll(".city.active").forEach((el) => el.classList.remove("active")); }
    }
    state.secret = x ? x.id : null;
    showPeek(x ? "secret" : "main");
    document.querySelectorAll(".secret-item").forEach((el) => el.classList.toggle("active", el.dataset.id === state.secret));
    if (!x) return;
    if (x.kind && !state.on.sights) toggleLayer("sights");
    const e = EMIRATES[x.emirate];
    const box = $("#peek-secret");
    box.style.setProperty("--c", e.color);
    $("#sp-badge").innerHTML = placeIcon(x);
    $("#sp-tag").textContent = `${placeLabel(x)} · ${e.name}` + (x.km ? ` · ${x.km} km · ${x.level}` : "");
    $("#sp-name").textContent = x.name;
    $("#sp-blurb").textContent = x.blurb;
    $("#sp-tip").textContent = x.tip;
    $("#sp-approx").hidden = !x.approx;
    if (sheet.state !== "peek") setSheet("peek"); else measurePeek();
    if (x.model) {
      // Swing round and tilt so the building is seen side-on in 3D.
      map.flyTo({ center: [x.model.lon, x.model.lat], zoom: 16.6, pitch: 48, bearing: x.model.view ?? 0, speed: 1.2, curve: 1.4, padding: sheetPadding(), essential: true });
    } else {
      map.flyTo({ center: [x.lon, x.lat], zoom: Math.max(map.getZoom(), 10.5), speed: 1.4, curve: 1.3, padding: sheetPadding(), essential: true });
    }
    if (navigator.vibrate) navigator.vibrate(8);
  }

  $("#sp-close").addEventListener("click", (e) => { e.stopPropagation(); selectSecret(null); });

  function applySecretFilter() {
    if (!map.getLayer("secrets")) return;
    const f = [];
    if (state.secretTag) f.push(["==", ["get", "tag"], state.secretTag]);
    if (state.trip) f.push(["!", ["in", ["get", "id"], ["literal", state.trip.ids]]]);
    map.setFilter("secrets", f.length ? ["all", ...f] : null);
    if (map.getLayer("sights")) {
      const g = [];
      if (state.sightKind) g.push(["==", ["get", "kind"], state.sightKind]);
      if (state.trip) g.push(["!", ["in", ["get", "id"], ["literal", state.trip.ids]]]);
      map.setFilter("sights", g.length ? ["all", ...g] : null);
    }
  }

  function renderSightList() {
    $("#sight-section").hidden = !state.sights.length;
    const have = new Set(state.sights.map((x) => x.kind));
    const kinds = $("#sight-kinds");
    kinds.innerHTML = [["", "All"], ...Object.entries(SIGHT_KINDS).filter(([k]) => have.has(k)).map(([k, v]) => [k, v.label])]
      .map(([k, label]) => `<button class="stag" data-kind="${k}" aria-pressed="${(state.sightKind || "") === k}">${k ? svgIcon(SIGHT_KINDS[k].d) : ""}<span>${label}</span></button>`).join("");
    kinds.querySelectorAll(".stag").forEach((b) => b.addEventListener("click", () => {
      state.sightKind = b.dataset.kind || null;
      if (!state.on.sights) toggleLayer("sights");
      applySecretFilter();
      renderSightList();
    }));
    const list = state.sights.filter((x) => !state.sightKind || x.kind === state.sightKind);
    $("#sight-list").innerHTML = list.map((x) => {
      const e = EMIRATES[x.emirate];
      return `<button class="secret-item sight-item${state.secret === x.id ? " active" : ""}" data-id="${x.id}" style="--c:${e.color}">
        <span class="si-badge">${placeIcon(x)}</span>
        <span class="si-text"><b>${x.name}</b><span>${e.name} · ${placeLabel(x)}</span></span>
      </button>`;
    }).join("");
    $("#sight-list").querySelectorAll(".secret-item").forEach((b) => b.addEventListener("click", () => selectSecret(b.dataset.id)));
  }

  function renderSecretList() {
    const tags = $("#secret-tags");
    tags.innerHTML = [["", "All"], ...Object.entries(TAGS).filter(([k]) => k !== "sight" && (k !== "trail" || FEAT.trails)).map(([k, v]) => [k, v.label])]
      .map(([k, label]) => `<button class="stag" data-tag="${k}" aria-pressed="${(state.secretTag || "") === k}">${k ? tagIcon(k) : ""}<span>${label}</span></button>`).join("");
    tags.querySelectorAll(".stag").forEach((b) => b.addEventListener("click", () => {
      state.secretTag = b.dataset.tag || null;
      if (state.secretTag && !state.on.secrets) toggleLayer("secrets");
      applySecretFilter();
      renderSecretList();
    }));
    const list = state.secrets.filter((x) => !state.secretTag || x.tag === state.secretTag);
    $("#secret-list").innerHTML = list.map((x) => {
      const e = EMIRATES[x.emirate];
      return `<button class="secret-item${state.secret === x.id ? " active" : ""}" data-id="${x.id}" style="--c:${e.color}">
        <span class="si-badge">${tagIcon(x.tag)}</span>
        <span class="si-text"><b>${x.name}</b><span>${e.name} · ${TAGS[x.tag].label}</span></span>
      </button>`;
    }).join("");
    $("#secret-list").querySelectorAll(".secret-item").forEach((b) => b.addEventListener("click", () => {
      if (!state.on.secrets) toggleLayer("secrets");
      selectSecret(b.dataset.id);
    }));
  }

  // ---------- In-app directions ----------
  const UAE_BOX = [51, 22, 57, 26.6];
  const inUAE = ([lon, lat]) => lon >= UAE_BOX[0] && lon <= UAE_BOX[2] && lat >= UAE_BOX[1] && lat <= UAE_BOX[3];

  function getOrigin() {
    if (state.start) return Promise.resolve({ ll: state.start.ll, label: `From ${state.start.label}` });
    if (meMarker) {
      const ll = meMarker.getLngLat();
      if (inUAE([ll.lng, ll.lat])) return Promise.resolve({ ll: [ll.lng, ll.lat], label: "From your location" });
    }
    const fallback = { ll: [CITIES[0].lon, CITIES[0].lat], label: "From Dubai (location off)" };
    if (!navigator.geolocation) return Promise.resolve(fallback);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const ll = [pos.coords.longitude, pos.coords.latitude];
          showMe(ll);
          resolve(inUAE(ll) ? { ll, label: "From your location" } : { ...fallback, label: "From Dubai (you're outside the UAE)" });
        },
        () => resolve(fallback),
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
      );
    });
  }

  const fmtDur = (sec) => {
    const m = Math.max(1, Math.round(sec / 60));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + " min" : ""}`.trim();
  };
  const fmtDist = (m) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 20000 ? 1 : 0)} km`);

  async function startDirections(target, mode = "car") {
    const x = typeof target === "object" ? target : findPlace(target);
    if (!x) return;
    const color = x.color || EMIRATES[x.emirate].color;
    state.route = { id: x.id, mode, geojson: null, target: x };
    $("#peek-route").style.setProperty("--c", color);
    $("#rt-to").textContent = x.name;
    $("#rt-from").textContent = "Finding your location…";
    $("#rt-time").textContent = "…";
    $("#rt-dist").textContent = "Finding a route";
    document.querySelectorAll("#rt-modes .stag").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    showPeek("route");

    const origin = await getOrigin();
    if (state.route?.id !== x.id || state.route.mode !== mode) return; // user moved on
    $("#rt-from").textContent = origin.label;
    let data;
    try {
      data = await getJSON(routeURL([origin.ll, [x.lon, x.lat]], { mode, steps: true }));
      if (!data.routes?.length) throw new Error(data.message || "no route");
    } catch (e) {
      $("#rt-time").textContent = "No route";
      $("#rt-dist").textContent = "Couldn't find a road route there. Try the other mode.";
      return;
    }
    if (state.route?.id !== x.id || state.route.mode !== mode) return;
    const r = data.routes[0];
    const eta = fmtTime(new Date(Date.now() + r.duration * 1000));
    $("#rt-time").textContent = fmtDur(r.duration);
    $("#rt-dist").textContent = `${fmtDist(r.distance)} · arrive ${eta}${x.approx ? " · pin approximate" : ""}`;

    state.route.geojson = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { color }, geometry: r.geometry },
        { type: "Feature", properties: { color }, geometry: { type: "Point", coordinates: origin.ll } },
      ],
    };
    map.getSource("route")?.setData(state.route.geojson);
    renderSteps(r.legs[0].steps, x.name);

    const b = new maplibregl.LngLatBounds();
    r.geometry.coordinates.forEach((c) => b.extend(c));
    map.fitBounds(b, { padding: { ...sheetPadding(), top: 130, left: 40, right: 40 }, duration: 900, maxZoom: 15 });
  }

  function clearRoute(backToSecret = true) {
    const tgt = state.route?.target;
    state.route = null;
    map.getSource("route")?.setData(emptyFC());
    $("#route-steps-wrap").hidden = true;
    if (backToSecret && tgt) tgt.isTrail ? selectTrail(tgt.trailId) : selectSecret(tgt.id);
  }

  const TURN_ICONS = {
    straight: "M12 20V4M6 10l6-6 6 6",
    right: "M6 20v-7a4 4 0 0 1 4-4h9M15 5l4 4-4 4",
    left: "M18 20v-7a4 4 0 0 0-4-4H5M9 5 5 9l4 4",
    "slight right": "M8 20v-6l8-8M10 6h6v6",
    "slight left": "M16 20v-6L8 6M14 6H8v6",
    "sharp right": "M7 4v10l10 4M17 13v5h-5",
    "sharp left": "M17 4v10L7 18M7 13v5h5",
    uturn: "M8 20V9a4 4 0 0 1 8 0v4M12 10l4 4 4-4",
    arrive: "M12 21s-6.5-5.4-6.5-11a6.5 6.5 0 0 1 13 0c0 5.6-6.5 11-6.5 11z M12 10.01h.01",
    depart: "M12 2.5 21.5 12 12 21.5 2.5 12z",
    roundabout: "M12 20v-5M12 15a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M15 5l1.5 3.5L20 7",
  };
  const turnSvg = (k) => `<svg viewBox="0 0 24 24">${(TURN_ICONS[k] || TURN_ICONS.straight).split(" M").map((d, i) => `<path d="${i ? "M" + d : d}"/>`).join("")}</svg>`;

  function stepText(st, dest) {
    const m = st.maneuver || {};
    const roadName = [st.ref, st.name].filter(Boolean).join(" · ");
    const road = roadName || "the road";
    const onto = roadName ? ` onto ${roadName}` : "";
    const mod = m.modifier || "";
    switch (m.type) {
      case "depart": return { t: `Head out on ${road}`, i: "depart" };
      case "arrive": return { t: `Arrive at ${dest}`, i: "arrive" };
      case "turn": case "end of road":
        return { t: mod === "straight" ? `Go straight${onto}` : mod.startsWith("slight") ? `Bear ${mod.slice(7)}${onto}` : mod === "uturn" ? `Make a U-turn${onto}` : `Turn ${mod}${onto}`, i: mod || "straight" };
      case "new name": case "continue": return { t: `Continue onto ${road}`, i: "straight" };
      case "merge": return { t: `Merge ${mod}${onto}`, i: mod || "straight" };
      case "on ramp": return { t: `Take the ramp ${mod}${roadName ? " toward " + roadName : ""}`, i: mod || "straight" };
      case "off ramp": return { t: `Take the exit ${mod}${onto}`, i: mod || "straight" };
      case "fork": return { t: `Keep ${mod.replace("slight ", "")} at the fork${onto}`, i: mod || "straight" };
      case "roundabout": case "rotary": case "roundabout turn":
        return { t: `At the roundabout, take exit ${m.exit || 1}${onto}`, i: "roundabout" };
      default: return { t: `${m.type ? m.type[0].toUpperCase() + m.type.slice(1) : "Continue"} ${mod} on ${road}`.replace(/\s+/g, " "), i: mod || "straight" };
    }
  }

  function renderSteps(steps, dest) {
    $("#route-steps").innerHTML = steps.map((st) => {
      const { t, i } = stepText(st, dest);
      return `<li><span class="rs-icon">${turnSvg(i)}</span><span class="rs-text">${escapeHtml(t)}</span><span class="rs-dist">${st.distance ? fmtDist(st.distance) : ""}</span></li>`;
    }).join("");
    $("#route-steps-wrap").hidden = false;
  }
  const escapeHtml = (str) => String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  $("#sp-go").addEventListener("click", (e) => { e.stopPropagation(); if (state.secret) startDirections(state.secret, "car"); });
  $("#rt-from-btn").addEventListener("click", async (e) => {
    e.stopPropagation();
    const r = state.route;
    if (r && (await chooseStart())) startDirections(r.target, r.mode);
  });
  $("#rt-close").addEventListener("click", (e) => { e.stopPropagation(); clearRoute(true); });
  document.querySelectorAll("#rt-modes .stag").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    if (state.route && state.route.mode !== b.dataset.mode) startDirections(state.route.target, b.dataset.mode);
  }));

  function renderEmirateKey() {
    $("#emirate-key").innerHTML = Object.values(EMIRATES).map((e) =>
      `<div class="ekey" style="--c:${e.color}"><i></i><div><b>${e.name}</b><span>${e.spec}</span></div></div>`).join("");
  }

  // ---------- Trails & 4x4 routes ----------
  const LEVEL_COLORS = { Easy: "#3FA45B", Moderate: "#2E86D4", Medium: "#D9952B", Challenging: "#EE7436", Hard: "#E8577E" };
  const LEVEL_N = { Easy: 1, Moderate: 2, Medium: 2, Challenging: 3, Hard: 4 };
  const SAND = "#C77D2E";
  const KINDS = {
    hike: { label: "Hike", verb: "Walk it", d: "M8.5 3.5c1.6 0 2.4 1.9 2.4 3.8S10 11 8.5 11 6 9.2 6 7.3s.9-3.8 2.5-3.8z M7 14h3 M15.5 9.5c1.6 0 2.4 1.9 2.4 3.8S17 17 15.5 17 13 15.2 13 13.3s.9-3.8 2.5-3.8z M14 20h3" },
    bike: { label: "Bike", verb: "Ride it", d: "M6 17.5a3.5 3.5 0 1 0 0-.01z M18 17.5a3.5 3.5 0 1 0 0-.01z M6 17.5l4-7h5l3 7 M10 10.5 8.5 7H7 M15 10.5l-1.5-3H16" },
    "4x4": { label: "4x4", verb: "Drive it", d: "M3 15v-4l2.5-4.5h8L16 11h4.5l.5 4 M7 13.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z M17 13.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z M5.5 11H16" },
  };
  const kindIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${KINDS[k].d.split(" M").map((d, i) => `<path d="${i ? "M" + d : d}"/>`).join("")}</svg>`;
  const trailColor = (p) => (p.kind === "4x4" ? SAND : LEVEL_COLORS[p.level] || "#2E86D4");
  state.trails = []; state.trail = null; state.playing = null; state.trailTag = "";

  const routesReady = Promise.all([fetch("data/routes.geojson").then((r) => r.json()), featuresReady]).then(([fc]) => {
    state.trails = fc.features.filter((f) => (f.properties.kind === "4x4" ? FEAT.offroad : FEAT.trails));
    map.getSource("routes")?.setData(routesFC());
    map.getSource("route-heads")?.setData(headsFC());
    renderTrailList();
  }).catch(() => {});

  function routesFC() {
    const out = [];
    for (const f of state.trails) {
      const p = f.properties, color = trailColor(p);
      out.push({ type: "Feature", properties: { id: p.id, kind: p.kind, color, main: true }, geometry: f.geometry });
      for (const l of p.extra || []) out.push({ type: "Feature", properties: { id: p.id, kind: p.kind, color, main: false }, geometry: { type: "LineString", coordinates: l } });
    }
    return { type: "FeatureCollection", features: out };
  }
  function headsFC() {
    return { type: "FeatureCollection", features: state.trails.map((f) => {
      const p = f.properties;
      return { type: "Feature", properties: { id: p.id, kind: p.kind, name: p.name, icon: `rt-${p.kind}-${trailColor(p).slice(1)}` }, geometry: { type: "Point", coordinates: f.geometry.coordinates[0] } };
    }) };
  }
  function makePathBadge(d, color) {
    const S = 64, cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d");
    // rounded-square "trail sign" so it reads differently from round secret pins
    const r = 16, m = 4;
    g.beginPath(); g.moveTo(m + r, m); g.arcTo(S - m, m, S - m, S - m, r); g.arcTo(S - m, S - m, m, S - m, r); g.arcTo(m, S - m, m, m, r); g.arcTo(m, m, S - m, m, r); g.closePath();
    g.fillStyle = color; g.fill(); g.lineWidth = 4; g.strokeStyle = "#ffffff"; g.stroke();
    g.save(); g.translate(S / 2, S / 2); g.scale(1.25, 1.25); g.translate(-12, -12);
    g.strokeStyle = "#ffffff"; g.lineWidth = 2.2; g.lineCap = g.lineJoin = "round";
    for (const part of d.split(" M")) g.stroke(new Path2D(part.startsWith("M") ? part : "M" + part));
    g.restore();
    const img = g.getImageData(0, 0, S, S);
    return { width: S, height: S, data: new Uint8Array(img.data.buffer) };
  }

  function addRouteLayers(t) {
    const dark = state.theme === "dark";
    for (const k of Object.keys(KINDS)) for (const c of [...Object.values(LEVEL_COLORS), SAND]) {
      const id = `rt-${k}-${c.slice(1)}`;
      if (!map.hasImage(id)) map.addImage(id, makePathBadge(KINDS[k].d, c), { pixelRatio: 2 });
    }
    map.addSource("routes", { type: "geojson", data: routesFC(), lineMetrics: true });
    map.addSource("route-heads", { type: "geojson", data: headsFC() });
    const round = { "line-cap": "round", "line-join": "round" };
    const z = (a, b) => ["interpolate", ["linear"], ["zoom"], 8, a, 15, b];
    const isRoad = ["==", ["get", "kind"], "4x4"], isPath = ["!=", ["get", "kind"], "4x4"];
    map.addLayer({ id: "route-glow", type: "line", source: "routes", filter: ["==", ["get", "id"], ""], layout: round,
      paint: { "line-color": ["get", "color"], "line-width": z(10, 26), "line-blur": z(6, 14), "line-opacity": 0.55 } });
    // 4x4: a sandy band with two tyre tracks on it
    map.addLayer({ id: "offroad-band", type: "line", source: "routes", filter: isRoad, layout: round,
      paint: { "line-color": "#E9BE72", "line-opacity": 0.75, "line-width": z(4, 18) } });
    for (const side of [-1, 1]) map.addLayer({ id: `offroad-tyre-${side < 0 ? "l" : "r"}`, type: "line", source: "routes", filter: isRoad,
      paint: { "line-color": "#6b4423", "line-width": z(0.8, 2.6), "line-offset": z(side * 0.9, side * 4.5), "line-dasharray": [1.4, 0.7] } });
    // Hikes & bike trails: soft base + bright "marching ants" on top
    map.addLayer({ id: "hike-casing", type: "line", source: "routes", filter: isPath, layout: round,
      paint: { "line-color": dark ? "#0b0c10" : "#ffffff", "line-width": z(3.5, 10), "line-opacity": 0.9 } });
    map.addLayer({ id: "hike-base", type: "line", source: "routes", filter: isPath, layout: round,
      paint: { "line-color": ["get", "color"], "line-width": z(2, 6), "line-opacity": 0.4 } });
    map.addLayer({ id: "hike-line", type: "line", source: "routes", filter: isPath,
      paint: { "line-color": ["get", "color"], "line-width": z(2, 6), "line-dasharray": ANTS[0] } });
    // Selected route draws itself in; also used for the fly-along progress
    map.addLayer({ id: "route-progress", type: "line", source: "routes", filter: ["==", ["get", "id"], ""], layout: round,
      paint: { "line-width": z(3, 8), "line-gradient": ["step", ["line-progress"], "#ffffff", 0, "rgba(0,0,0,0)"] } });
    map.addLayer({ id: "route-hit", type: "line", source: "routes", paint: { "line-color": "#000", "line-width": 22, "line-opacity": 0 } });
    map.addLayer({ id: "route-heads", type: "symbol", source: "route-heads",
      layout: { "icon-image": ["get", "icon"], "icon-size": ["interpolate", ["linear"], ["zoom"], 6, 0.55, 10, 0.85, 14, 1.1], "icon-allow-overlap": true,
        "text-field": ["step", ["zoom"], "", 10.5, ["get", "name"]], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.5], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": t.planeText, "text-halo-color": t.planeHalo, "text-halo-width": 1.4 } });
  }

  function applyRouteLayers() {
    if (!map.getLayer("hike-line")) return;
    const v = (on) => (on ? "visible" : "none");
    for (const id of ["hike-casing", "hike-base", "hike-line"]) map.setLayoutProperty(id, "visibility", v(state.on.hikes));
    for (const id of ["offroad-band", "offroad-tyre-l", "offroad-tyre-r"]) map.setLayoutProperty(id, "visibility", v(state.on.offroad));
    const kinds = [...(state.on.hikes ? ["hike", "bike"] : []), ...(state.on.offroad ? ["4x4"] : [])];
    const kf = ["in", ["get", "kind"], ["literal", kinds]];
    map.setFilter("route-heads", kf);
    map.setFilter("route-hit", kf);
    const sel = state.trail || "";
    map.setFilter("route-glow", ["==", ["get", "id"], sel]);
    map.setFilter("route-progress", ["all", ["==", ["get", "id"], sel], ["get", "main"]]);
    // Fade the other routes while one is picked
    const dim = (a, b) => (sel ? ["case", ["==", ["get", "id"], sel], a, b] : a);
    map.setPaintProperty("hike-line", "line-opacity", dim(1, 0.3));
    map.setPaintProperty("offroad-band", "line-opacity", dim(0.75, 0.3));
    map.setPaintProperty("route-heads", "icon-opacity", dim(1, 0.45));
    if (!state.playing) setProgress(sel ? 1 : 0);
  }

  // Marching ants along hiking trails
  const ANTS = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
    [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];
  let antStep = 0;
  setInterval(() => {
    if (document.hidden || !state.on.hikes || !map.getLayer?.("hike-line") || map.getZoom() < 8.5) return;
    antStep = (antStep + 1) % ANTS.length;
    map.setPaintProperty("hike-line", "line-dasharray", ANTS[antStep]);
  }, 110);

  function setProgress(p, color) {
    if (!map.getLayer("route-progress")) return;
    const f = state.trails.find((x) => x.properties.id === state.trail);
    const c = color || (f ? (f.properties.kind === "4x4" ? "#8a4f12" : trailColor(f.properties)) : "#fff");
    map.setPaintProperty("route-progress", "line-gradient",
      p >= 1 ? ["step", ["line-progress"], c, 1, c] : ["step", ["line-progress"], c, Math.max(p, 0.0001), "rgba(0,0,0,0)"]);
  }
  function drawIn(ms = 900) {
    const t0 = performance.now(), id = state.trail;
    const step = (t) => {
      if (state.trail !== id || state.playing) return;
      const p = Math.min(1, (t - t0) / ms);
      setProgress(1 - Math.pow(1 - p, 3));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  const fmtHours = (h) => (h < 1 ? `${Math.max(10, Math.round((h * 60) / 5) * 5)} min` : `${Math.floor(h)} h${h % 1 >= 0.25 ? ` ${Math.round(((h % 1) * 60) / 5) * 5} min` : ""}`);
  const levelDots = (lv) => `<span class="lv-dots">${[1, 2, 3, 4].map((i) => `<i class="${i <= (LEVEL_N[lv] || 1) ? "on" : ""}"></i>`).join("")}</span>`;

  function selectTrail(id) {
    const f = id ? state.trails.find((x) => x.properties.id === id) : null;
    stopPlay(false);
    if (!f) {
      state.trail = null; applyRouteLayers(); renderTrailList();
      if (!$("#peek-trail").hidden) showPeek("main");
      return;
    }
    if (state.route) clearRoute(false);
    if (state.secret) clearSecret();
    if (state.selected) selectFlight(null);
    if (state.city) selectCity(null);
    const p = f.properties, color = trailColor(p);
    const layer = p.kind === "4x4" ? "offroad" : "hikes";
    if (!state.on[layer]) toggleLayer(layer);
    state.trail = id;
    applyRouteLayers();
    setProgress(0); drawIn();
    const box = $("#peek-trail");
    box.style.setProperty("--c", color);
    $("#tr-badge").innerHTML = kindIcon(p.kind);
    $("#tr-tag").textContent = `${KINDS[p.kind].label} · ${EMIRATES[p.emirate]?.name || ""}`;
    $("#tr-name").textContent = p.name;
    $("#tr-km").textContent = `${p.km} km`;
    $("#tr-time").textContent = `~${fmtHours(p.hours)}`;
    $("#tr-level").innerHTML = `${p.level} ${levelDots(p.level)}`;
    $("#tr-blurb").textContent = p.blurb;
    $("#tr-play span").textContent = `Fly the route`;
    $("#tr-progress").hidden = true;
    showPeek("trail");
    renderTrailList();
    if (sheet.state !== "peek") setSheet("peek"); else measurePeek();
    const b = new maplibregl.LngLatBounds();
    f.geometry.coordinates.forEach((c) => b.extend(c));
    (p.extra || []).flat().forEach((c) => b.extend(c));
    map.fitBounds(b, { padding: { ...sheetPadding(), top: 140, left: 50, right: 60 }, maxZoom: 15, duration: 1000, pitch: 0, bearing: 0 });
    if (navigator.vibrate) navigator.vibrate(8);
  }
  $("#tr-close").addEventListener("click", (e) => { e.stopPropagation(); selectTrail(null); });
  $("#tr-go").addEventListener("click", (e) => {
    e.stopPropagation();
    const f = state.trails.find((x) => x.properties.id === state.trail);
    if (!f) return;
    const [lon, lat] = f.geometry.coordinates[0], p = f.properties;
    stopPlay(false);
    startDirections({ id: `trail-${p.id}`, trailId: p.id, isTrail: true, name: `${p.name} (start)`, lon, lat, emirate: p.emirate, color: trailColor(p), approx: false });
  });

  // ---- Fly along the route ----
  let rider = null;
  const toRad = Math.PI / 180;
  const hkm = (a, b) => hav(a, b);
  function bearingOf(a, b) {
    const y = Math.sin((b[0] - a[0]) * toRad) * Math.cos(b[1] * toRad);
    const x = Math.cos(a[1] * toRad) * Math.sin(b[1] * toRad) - Math.sin(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.cos((b[0] - a[0]) * toRad);
    return (Math.atan2(y, x) / toRad + 360) % 360;
  }
  function pointAt(coords, cum, d) {
    let i = cum.findIndex((c) => c >= d);
    if (i <= 0) return coords[Math.max(0, i)];
    const t = (d - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
    return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t];
  }

  function playTrail() {
    const f = state.trails.find((x) => x.properties.id === state.trail);
    if (!f) return;
    if (state.playing) { stopPlay(true); return; }
    const coords = f.geometry.coordinates, p = f.properties;
    const cum = [0];
    for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + hkm(coords[i - 1], coords[i]));
    const total = cum.at(-1);
    const dur = Math.min(24000, Math.max(9000, total * 2600));
    const el = document.createElement("div");
    el.className = `rider rider-${p.kind === "4x4" ? "car" : "walk"}`;
    el.style.setProperty("--c", trailColor(p));
    el.innerHTML = `<span>${kindIcon(p.kind)}</span>`;
    rider?.remove();
    rider = new maplibregl.Marker({ element: el }).setLngLat(coords[0]).addTo(map);
    const play = { id: p.id, raf: 0, bearing: bearingOf(coords[0], pointAt(coords, cum, Math.min(total, 0.2))) };
    state.playing = play;
    $("#tr-play span").textContent = "Stop";
    $("#tr-play").classList.add("on");
    $("#tr-progress").hidden = false;
    measurePeek();
    setProgress(0);
    map.flyTo({ center: coords[0], zoom: 15.2, pitch: 62, bearing: play.bearing, duration: 1600, essential: true, padding: { ...sheetPadding(), top: 80 } });
    map.once("moveend", () => {
      if (state.playing !== play) return;
      const t0 = performance.now();
      const frame = (t) => {
        if (state.playing !== play) return;
        const k = Math.min(1, (t - t0) / dur);
        const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const d = ease * total;
        const pt = pointAt(coords, cum, d);
        const ahead = pointAt(coords, cum, Math.min(total, d + Math.max(0.12, total * 0.04)));
        const target = bearingOf(pt, ahead);
        const diff = ((target - play.bearing + 540) % 360) - 180;
        play.bearing = (play.bearing + diff * 0.04 + 360) % 360;
        rider.setLngLat(pt);
        el.style.setProperty("--rot", `${((target - play.bearing + 540) % 360) - 180}deg`);
        map.jumpTo({ center: pt, bearing: play.bearing });
        setProgress(ease);
        $("#tr-bar").style.width = `${ease * 100}%`;
        $("#tr-progress-km").textContent = `${(ease * total).toFixed(1)} / ${total.toFixed(1)} km`;
        if (k < 1) play.raf = requestAnimationFrame(frame);
        else { el.classList.add("done"); setTimeout(() => state.playing === play && stopPlay(true), 900); }
      };
      play.raf = requestAnimationFrame(frame);
    });
  }
  function stopPlay(reframe = true) {
    const play = state.playing;
    if (!play) return;
    cancelAnimationFrame(play.raf);
    state.playing = null;
    rider?.remove(); rider = null;
    $("#tr-play span").textContent = "Fly the route";
    $("#tr-play").classList.remove("on");
    $("#tr-progress").hidden = true;
    measurePeek();
    setProgress(state.trail ? 1 : 0);
    if (reframe) {
      const f = state.trails.find((x) => x.properties.id === play.id);
      if (f) {
        const b = new maplibregl.LngLatBounds();
        f.geometry.coordinates.forEach((c) => b.extend(c));
        map.fitBounds(b, { padding: { ...sheetPadding(), top: 140, left: 50, right: 60 }, maxZoom: 15, pitch: 0, bearing: 0, duration: 1200 });
      }
    }
  }
  $("#tr-play").addEventListener("click", (e) => { e.stopPropagation(); playTrail(); });
  map.on("dragstart", () => state.playing && stopPlay(false));

  // ---- List in the sheet ----
  function miniShape(f) {
    const c = f.geometry.coordinates;
    const k = Math.cos(c[0][1] * toRad);
    const xs = c.map((p) => p[0] * k), ys = c.map((p) => -p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const s = 46 / Math.max(x1 - x0, y1 - y0, 1e-6);
    const ox = (56 - (x1 - x0) * s) / 2, oy = (56 - (y1 - y0) * s) / 2;
    const d = xs.map((x, i) => `${i ? "L" : "M"}${(ox + (x - x0) * s).toFixed(1)} ${(oy + (ys[i] - y0) * s).toFixed(1)}`).join("");
    const end = [ox + (xs.at(-1) - x0) * s, oy + (ys.at(-1) - y0) * s], start = [ox + (xs[0] - x0) * s, oy + (ys[0] - y0) * s];
    return `<svg viewBox="0 0 56 56" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="${d}" stroke="var(--c)" stroke-width="3.2" ${f.properties.kind === "4x4" ? "" : 'stroke-dasharray="0.1 5.2"'} class="ms-path"/>
      <circle cx="${start[0].toFixed(1)}" cy="${start[1].toFixed(1)}" r="3.2" fill="var(--c)"/>
      <circle cx="${end[0].toFixed(1)}" cy="${end[1].toFixed(1)}" r="2.6" fill="var(--surface)" stroke="var(--c)" stroke-width="2"/></svg>`;
  }
  const TRAIL_TAGS = [["", "All"], ["hike", "Hikes"], ["bike", "Bike"], ["4x4", "4x4"], ["easy", "Easy ones"]];
  function renderTrailList() {
    const wrap = $("#trail-section");
    if (!wrap) return;
    wrap.hidden = !state.trails.length;
    if (!state.trails.length) return;
    const present = new Set(state.trails.map((f) => f.properties.kind));
    $("#trail-tags").innerHTML = TRAIL_TAGS.filter(([k]) => !k || k === "easy" || present.has(k)).map(([k, label]) =>
      `<button class="stag" data-k="${k}" aria-pressed="${state.trailTag === k}">${KINDS[k] ? kindIcon(k) : ""}<span>${label}</span></button>`).join("");
    $("#trail-tags").querySelectorAll(".stag").forEach((b) => b.addEventListener("click", () => { state.trailTag = b.dataset.k; renderTrailList(); }));
    const list = state.trails.filter((f) => {
      const p = f.properties, t = state.trailTag;
      return !t || (t === "easy" ? LEVEL_N[p.level] === 1 : p.kind === t);
    }).sort((a, b) => (LEVEL_N[a.properties.level] - LEVEL_N[b.properties.level]) || a.properties.km - b.properties.km);
    $("#trail-list").innerHTML = list.map((f) => {
      const p = f.properties;
      return `<button class="trail-card${state.trail === p.id ? " active" : ""}" data-id="${p.id}" style="--c:${trailColor(p)}">
        <span class="tc-shape">${miniShape(f)}</span>
        <span class="tc-kind">${kindIcon(p.kind)}</span>
        <b>${escapeHtml(p.name)}</b>
        <span class="tc-meta">${p.km} km · ~${fmtHours(p.hours)}</span>
        <span class="tc-level">${levelDots(p.level)}<span>${p.level}</span></span>
      </button>`;
    }).join("");
    $("#trail-list").querySelectorAll(".trail-card").forEach((b) => b.addEventListener("click", () => selectTrail(b.dataset.id)));
  }

  // ---------- Manual start point ----------
  let startMarker = null;
  let picking = false;
  const hav = (a, b) => {
    const R = 6371, r = Math.PI / 180;
    const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const nearestCity = (ll) => CITIES.reduce((best, c) => (hav(ll, [c.lon, c.lat]) < hav(ll, [best.lon, best.lat]) ? c : best), CITIES[0]);

  function setStart(s) {
    state.start = s;
    try { s ? localStorage.setItem("uae-live-start", JSON.stringify(s)) : localStorage.removeItem("uae-live-start"); } catch (_) {}
    if (s) {
      if (!startMarker) {
        const el = document.createElement("div");
        el.className = "me-dot manual";
        el.title = "Your start point";
        startMarker = new maplibregl.Marker({ element: el, anchor: "bottom-left", offset: [-2, 2] }).setLngLat(s.ll).addTo(map);
      } else startMarker.setLngLat(s.ll);
    } else if (startMarker) { startMarker.remove(); startMarker = null; }
    renderStartLabel();
  }
  function startLabel() {
    if (state.start) return state.start.label;
    if (meMarker) return "My location (GPS)";
    return "Dubai (until you set a start)";
  }
  function renderStartLabel() { $("#pl-start-label").textContent = startLabel(); }

  let menuResolve = null;
  function chooseStart() {
    return new Promise((resolve) => {
      if (menuResolve) menuResolve(false);
      menuResolve = resolve;
      $("#menu-cities").innerHTML = CITIES.map((c, i) =>
        `<button class="stag" data-i="${i}" style="--c:${c.c1}"><i></i><span>${c.name}</span></button>`).join("");
      $("#menu-cities").querySelectorAll(".stag").forEach((b) => b.addEventListener("click", () => {
        const c = CITIES[+b.dataset.i];
        setStart({ ll: [c.lon, c.lat], label: c.name, kind: "city" });
        closeMenu(true);
      }));
      $("#start-menu").hidden = false;
    });
  }
  function closeMenu(val) {
    $("#start-menu").hidden = true;
    const r = menuResolve; menuResolve = null;
    if (r) r(val);
  }
  $("#menu-cancel").addEventListener("click", () => closeMenu(false));
  $("#start-menu").addEventListener("click", (e) => { if (e.target.id === "start-menu") closeMenu(false); });
  $('#start-menu [data-start="gps"]').addEventListener("click", (e) => {
    const sub = e.currentTarget.querySelector("span span");
    if (!navigator.geolocation) { toast("Location isn't available here. Pick a spot instead."); return; }
    sub.textContent = "Finding you…";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        sub.textContent = "From your phone's GPS";
        const ll = [pos.coords.longitude, pos.coords.latitude];
        if (!inUAE(ll)) { toast("You seem to be outside the UAE. Pick a spot instead."); return; }
        showMe(ll);
        setStart(null);
        closeMenu(true);
      },
      () => { sub.textContent = "From your phone's GPS"; toast("Couldn't get your location. Pick a spot instead."); },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
  $('#start-menu [data-start="pick"]').addEventListener("click", async () => {
    $("#start-menu").hidden = true;
    const ll = await pickOnMap();
    if (!ll) { $("#start-menu").hidden = false; return; }
    setStart({ ll, label: `Pinned spot near ${nearestCity(ll).name}`, kind: "pin" });
    closeMenu(true);
  });

  // Fixed pin in the middle of the screen; the user moves the map under it.
  function pickOnMap() {
    return new Promise((resolve) => {
      const plannerOpen = !$("#planner").hidden;
      $("#planner").hidden = true;
      picking = true;
      document.body.classList.add("picking");
      $("#picker").hidden = false;
      const from = state.start?.ll || (meMarker && [meMarker.getLngLat().lng, meMarker.getLngLat().lat]);
      if (from) map.easeTo({ center: from, zoom: Math.max(map.getZoom(), 12), padding: 0, duration: 600 });
      else if (map.getZoom() < 9) map.easeTo({ zoom: 10, padding: 0, duration: 600 });
      else map.easeTo({ padding: 0, duration: 300 });
      const done = (val) => {
        picking = false;
        document.body.classList.remove("picking");
        $("#picker").hidden = true;
        $("#picker-ok").onclick = $("#picker-cancel").onclick = null;
        if (plannerOpen) $("#planner").hidden = false;
        resolve(val);
      };
      $("#picker-ok").onclick = () => { const c = map.getCenter(); done([c.lng, c.lat]); };
      $("#picker-cancel").onclick = () => done(null);
    });
  }

  try {
    const saved = JSON.parse(localStorage.getItem("uae-live-start") || "null");
    if (saved && Array.isArray(saved.ll)) map.once("load", () => setStart(saved));
  } catch (_) {}

  // ---------- Trip planner ----------
  const TRIP_TYPES = [
    { id: "sight", label: "Must-see sights", sub: "Landmarks, museums, mosques", c: "#E8577E" },
    { id: "spooky", label: "Spooky & abandoned", sub: "Ghost villages, empty palaces", c: "#9467CC" },
    { id: "nature", label: "Wild nature", sub: "Wadis, mangroves, reefs", c: "#3FA45B" },
    { id: "trail", label: "Trails & hikes", sub: "Mountain and desert paths", c: "#D9952B" },
    { id: "history", label: "Old UAE", sub: "Forts, oases, tombs", c: "#13A394" },
    { id: "local", label: "Like a local", sub: "Where residents really go", c: "#E8577E" },
    { id: "view", label: "Big views", sub: "Sunsets and lookouts", c: "#2E86D4" },
    { id: "all", label: "Surprise me", sub: "A bit of everything, our pick", c: "#EE7436", wide: true },
  ];
  const TRIP_DAYS = [[1, "Day trip"], [2, "2 days"], [3, "3 days"], [5, "5 days"], [7, "A week"]];
  const TRIP_PACE = [[2, "Easy", "2 stops a day"], [3, "Balanced", "3 a day"], [4, "Packed", "4 a day"]];
  const DAY_COLORS = ["#E8577E", "#2E86D4", "#3FA45B", "#D9952B", "#9467CC", "#13A394", "#EE7436"];
  const REGIONS = [
    { id: "abudhabi", name: "Abu Dhabi", c: [54.4, 24.46] },
    { id: "liwa", name: "Liwa & the Empty Quarter", c: [53.9, 23.1] },
    { id: "alain", name: "Al Ain", c: [55.75, 24.2] },
    { id: "dubai", name: "Dubai", c: [55.25, 25.12] },
    { id: "north", name: "Sharjah, Ajman & UAQ", c: [55.55, 25.4] },
    { id: "rak", name: "Ras Al Khaimah", c: [56.0, 25.8] },
    { id: "hajar", name: "Hatta & the Hajar", c: [56.0, 24.95] },
    { id: "east", name: "The east coast", c: [56.32, 25.35] },
  ];
  const DWELL_H = { sight: 1.5, spooky: 1, nature: 1.5, history: 1.25, local: 1.5, view: 1, fact: 0.75, trail: 2 };
  const regionOf = (x) => REGIONS.reduce((b, r) => (hav([x.lon, x.lat], r.c) < hav([x.lon, x.lat], b.c) ? r : b), REGIONS[0]);

  let plan = { types: ["nature", "trail"], days: 3, pace: 3 };
  try { plan = { ...plan, ...JSON.parse(localStorage.getItem("uae-live-plan") || "{}") }; } catch (_) {}
  const savePlan = () => { try { localStorage.setItem("uae-live-plan", JSON.stringify(plan)); } catch (_) {} };

  const PLAN_DOODLE = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 13.5 16.5 8.6l14.8 5 12.2-4.9v27.8l-12.2 4.9-14.8-5-12 4.9z"/><path d="M16.5 8.6v27.8M31.3 13.6v27.8" stroke-width="1.6" opacity=".55"/><circle cx="10" cy="31.5" r="2"/><path d="M12.5 30q5.5-2.2 7-7.4t8.6-4.5 6.6-3.6" stroke-dasharray="1 4.2"/><path d="M34.6 9.4l5 5M39.6 9.4l-5 5"/></svg>';
  $("#pl-doodle").innerHTML = PLAN_DOODLE;
  $("#th-doodle").innerHTML = PLAN_DOODLE;

  function renderPlanner() {
    if (!FEAT.trails) plan.types = plan.types.filter((t) => t !== "trail");
    $("#pl-types").innerHTML = TRIP_TYPES.filter((t) => (t.id !== "trail" || FEAT.trails) && (t.id !== "sight" || FEAT.sights)).map((t) =>
      `<button class="pl-type${t.wide ? " wide" : ""}" data-id="${t.id}" style="--c:${t.c}" aria-pressed="${plan.types.includes(t.id)}">
        <i>${tagIcon(t.id === "all" ? "fact" : t.id)}</i><span><b>${t.label}</b><span>${t.sub}</span></span></button>`).join("");
    $("#pl-types").querySelectorAll(".pl-type").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.id;
      if (id === "all") plan.types = ["all"];
      else {
        const set = new Set(plan.types.filter((x) => x !== "all"));
        set.has(id) ? set.delete(id) : set.add(id);
        plan.types = [...set];
      }
      if (navigator.vibrate) navigator.vibrate(6);
      savePlan(); renderPlanner();
    }));
    const seg = (el, opts, key) => {
      el.innerHTML = opts.map(([v, label, small]) =>
        `<button data-v="${v}" aria-pressed="${plan[key] === v}">${label}${small ? `<small>${small}</small>` : ""}</button>`).join("");
      el.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { plan[key] = +b.dataset.v; savePlan(); renderPlanner(); }));
    };
    seg($("#pl-days"), TRIP_DAYS, "days");
    seg($("#pl-pace"), TRIP_PACE, "pace");
    renderStartLabel();
    $("#pl-go").disabled = !plan.types.length;
    $("#pl-go").textContent = plan.types.length ? `Build my ${plan.days === 1 ? "day trip" : plan.days + "-day trip"}` : "Pick at least one type";
  }
  function openPlanner() {
    renderPlanner();
    $("#planner").hidden = false;
  }
  $("#trip-hero").addEventListener("click", openPlanner);
  $("#notice-close").addEventListener("click", () => { $("#notice").hidden = true; document.body.classList.remove("has-notice"); });
  $("#pl-close").addEventListener("click", () => ($("#planner").hidden = true));
  $("#pl-start").addEventListener("click", async () => { await chooseStart(); renderStartLabel(); });
  $("#pl-go").addEventListener("click", async () => {
    const btn = $("#pl-go");
    btn.disabled = true; btn.textContent = "Mapping it out…";
    await Promise.all([secretsReady, sightsReady]);
    const origin = await getOrigin();
    const trip = buildTrip(plan, origin);
    btn.disabled = false; renderPlanner();
    if (!trip.days.length) { toast("Couldn't find stops for that. Try another type."); return; }
    $("#planner").hidden = true;
    startTrip(trip);
  });

  function orderStops(from, list) {
    // Nearest neighbour, then sunset spots last and early-morning spots first.
    const out = [], left = [...list];
    let cur = from;
    while (left.length) {
      left.sort((a, b) => hav(cur, [a.lon, a.lat]) - hav(cur, [b.lon, b.lat]));
      const x = left.shift(); out.push(x); cur = [x.lon, x.lat];
    }
    const late = (x) => /sunset|golden hour|after dark|evening/i.test(x.tip + x.blurb);
    const early = (x) => /sunrise|early|morning/i.test(x.tip);
    return [...out.filter((x) => early(x) && !late(x)), ...out.filter((x) => !early(x) && !late(x)), ...out.filter(late)];
  }

  function buildTrip(p, origin) {
    const all = p.types.includes("all");
    const want = (x) => (all ? true : p.types.includes(x.tag));
    const places = [...state.secrets, ...state.sights];
    const pool = places.filter(want);
    const extra = places.filter((x) => !want(x) && x.tag !== "fact");
    const used = new Set();
    const left = (list, rid) => list.filter((x) => !used.has(x.id) && (!rid || regionOf(x).id === rid));
    const days = [];
    let cur = origin.ll, curLabel = origin.label.replace(/^From /, "").replace(/\s*\(.*\)$/, "");
    let mixed = false;

    for (let d = 0; d < p.days; d++) {
      // Pick the region with the most matching stops left, weighed against the drive to get there.
      const distW = p.days === 1 ? 1.4 : 0.55;
      let best = null, bestScore = -Infinity;
      for (const src of [pool, extra]) {
        for (const r of REGIONS) {
          const n = left(src, r.id).length;
          if (!n) continue;
          const visited = days.filter((d) => d.region.id === r.id).length;
          const score = Math.min(n, p.pace) * 100 - hav(cur, r.c) * distW - visited * 260;
          if (score > bestScore) { bestScore = score; best = r; }
        }
        if (best) break;
      }
      if (!best) break;
      let picks = orderStops(cur, left(pool, best.id)).slice(0, p.pace);
      if (picks.length < p.pace) {
        const fill = orderStops(picks.length ? [picks.at(-1).lon, picks.at(-1).lat] : cur, left(extra, best.id))
          .filter((x) => !picks.includes(x)).slice(0, p.pace - picks.length);
        if (fill.length) mixed = true;
        fill.forEach((x) => (x._bonus = true));
        picks = picks.concat(fill);
      }
      picks = orderStops(cur, picks);
      // Keep each day to roughly 08:30–18:30: drop the longest extra stop until it fits.
      while (picks.length > 1 && schedule({ from: cur, stops: picks }).end > 18) {
        const drop = picks.slice(1).reduce((a, b) => (dwellH(b) > dwellH(a) ? b : a));
        picks = picks.filter((x) => x !== drop);
      }
      picks.forEach((x) => used.add(x.id));
      days.push({ region: best, from: cur, fromLabel: curLabel, stops: picks, color: DAY_COLORS[d % DAY_COLORS.length], legs: null, geom: null });
      const last = picks.at(-1);
      cur = [last.lon, last.lat];
      curLabel = `your stay near ${nearestCity(cur).name}`;
    }
    // Visit the chosen regions in a sensible loop (nearest next), then re-time each day from where it starts.
    if (days.length > 2) {
      const left2 = [...days], tour = [];
      let at = origin.ll;
      while (left2.length) {
        left2.sort((x, y) => hav(at, x.region.c) - hav(at, y.region.c));
        const d = left2.shift(); tour.push(d); at = d.region.c;
      }
      let from = origin.ll, fromLabel = days[0].fromLabel;
      tour.forEach((d, i) => {
        d.from = from; d.fromLabel = fromLabel; d.color = DAY_COLORS[i % DAY_COLORS.length];
        d.stops = orderStops(from, d.stops);
        const last = d.stops.at(-1);
        from = [last.lon, last.lat]; fromLabel = `your stay near ${nearestCity(from).name}`;
      });
      days.splice(0, days.length, ...tour);
    }
    const typeNames = all ? ["Surprise me"] : p.types.map((t) => TRIP_TYPES.find((x) => x.id === t).label);
    return { plan: { ...p }, days, origin, mixed, ids: days.flatMap((d) => d.stops.map((x) => x.id)), title: typeNames.join(" + ") };
  }

  const DRIVE_SVG = '<svg viewBox="0 0 24 24"><path d="M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2"/></svg>';
  const SLEEP_SVG = '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
  const START_SVG = '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-5.4-6.5-11a6.5 6.5 0 0 1 13 0c0 5.6-6.5 11-6.5 11z"/></svg>';
  const fmtClock = (h) => { const m = Math.round(h * 60 / 5) * 5; return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
  const dwellH = (x) => (x.tag === "trail" && x.hours ? x.hours : DWELL_H[x.tag] || 1);

  // Times for one day: real legs from the router when we have them, an estimate until then.
  function schedule(day) {
    let t = 8.5, driveS = 0, km = 0;
    let prev = day.from;
    const rows = day.stops.map((x, i) => {
      const leg = day.legs?.[i];
      const legKm = leg ? leg.distance / 1000 : hav(prev, [x.lon, x.lat]) * 1.35;
      const legS = leg ? leg.duration : (legKm / 62) * 3600 + 300;
      driveS += legS; km += legKm;
      t += legS / 3600;
      const arrive = t;
      t += dwellH(x);
      prev = [x.lon, x.lat];
      return { x, arrive, legS, legKm };
    });
    return { rows, end: t, driveS, km, estimate: !day.legs };
  }

  function tripFC() {
    const t = state.trip, feats = [];
    t.days.forEach((d, di) => {
      const coords = d.geom || [d.from, ...d.stops.map((x) => [x.lon, x.lat])];
      feats.push({ type: "Feature", properties: { day: di, color: d.color }, geometry: { type: "LineString", coordinates: coords } });
      d.stops.forEach((x, i) => feats.push({ type: "Feature", properties: { day: di, color: d.color, n: String(i + 1), id: x.id }, geometry: { type: "Point", coordinates: [x.lon, x.lat] } }));
    });
    return { type: "FeatureCollection", features: feats };
  }

  function applyTripDay() {
    if (!map.getLayer("trip-line")) return;
    const sel = state.tripDay;
    const on = sel < 0 ? true : ["==", ["get", "day"], sel];
    const op = (a, b) => (sel < 0 ? a : ["case", on, a, b]);
    map.setPaintProperty("trip-line", "line-opacity", op(1, 0.22));
    map.setPaintProperty("trip-casing", "line-opacity", op(0.9, 0));
    map.setPaintProperty("trip-stops", "circle-opacity", op(1, 0.3));
    map.setPaintProperty("trip-stops", "circle-stroke-opacity", op(1, 0.3));
    map.setPaintProperty("trip-nums", "text-opacity", op(1, 0.4));
  }

  function startTrip(trip) {
    if (state.route) clearRoute(false);
    if (state.secret) clearSecret();
    if (state.selected) selectFlight(null);
    if (state.city) selectCity(null);
    state.trip = trip;
    state.tripDay = trip.days.length > 1 ? -1 : 0;
    trip.fc = tripFC();
    map.getSource("trip")?.setData(trip.fc);
    applySecretFilter(); applyTripDay();
    renderTrip();
    showPeek("trip");
    setSheet("half");
    fitTrip();
    // Real road routes for each day, in the background.
    trip.days.forEach(async (d) => {
      try {
        const r = await getJSON(routeURL([d.from, ...d.stops.map((x) => [x.lon, x.lat])]));
        if (state.trip !== trip || !r.routes?.length) return;
        d.legs = r.routes[0].legs; d.geom = r.routes[0].geometry.coordinates;
        trip.fc = tripFC();
        map.getSource("trip")?.setData(trip.fc);
        renderTrip();
      } catch (_) { /* keep the estimate */ }
    });
  }

  function endTrip() {
    state.trip = null; state.tripDay = -1;
    map.getSource("trip")?.setData(emptyFC());
    $("#trip-wrap").hidden = true;
    applySecretFilter();
    showPeek("main");
    setSheet("peek");
  }
  $("#tp-close").addEventListener("click", (e) => { e.stopPropagation(); endTrip(); });
  $("#tp-edit").addEventListener("click", (e) => { e.stopPropagation(); openPlanner(); });

  function fitTrip() {
    const t = state.trip; if (!t) return;
    const days = state.tripDay < 0 ? t.days : [t.days[state.tripDay]];
    const b = new maplibregl.LngLatBounds();
    days.forEach((d) => { b.extend(d.from); d.stops.forEach((x) => b.extend([x.lon, x.lat])); });
    const h = window.innerHeight;
    map.fitBounds(b, { padding: { top: 130, bottom: Math.max(h - snaps().half, h - snaps().peek) + 30, left: 40, right: 60 }, duration: 900, maxZoom: 12 });
  }

  function renderTrip() {
    const t = state.trip; if (!t) return;
    const n = t.days.length;
    $("#tp-tag").textContent = n === 1 ? "Your day trip" : `Your ${n}-day trip`;
    $("#tp-title").textContent = t.title;
    const stops = t.days.reduce((a, d) => a + d.stops.length, 0);
    const km = t.days.reduce((a, d) => a + schedule(d).km, 0);
    $("#tp-sum").textContent = `${stops} stops · about ${Math.round(km / 10) * 10} km · from ${t.days[0].fromLabel}`;
    $("#peek-trip").style.setProperty("--c", t.days[Math.max(0, state.tripDay)].color);
    const tabs = (n > 1 ? [[-1, "Overview", "var(--text)"]] : []).concat(t.days.map((d, i) => [i, `Day ${i + 1}`, d.color]));
    $("#tp-days").innerHTML = tabs.map(([i, label, c]) =>
      `<button class="tp-day" data-i="${i}" style="--c:${c}" aria-pressed="${state.tripDay === i}">${i >= 0 ? "<i></i>" : ""}${label}</button>`).join("");
    $("#tp-days").querySelectorAll(".tp-day").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      state.tripDay = +b.dataset.i;
      applyTripDay(); renderTrip(); fitTrip();
    }));

    const show = state.tripDay < 0 ? t.days.map((d, i) => [d, i]) : [[t.days[state.tripDay], state.tripDay]];
    $("#trip-day").innerHTML = (t.mixed ? `<div class="day-note" style="margin-top:14px">Not enough spots of that type for every day, so a few favourites are mixed in.</div>` : "") +
      show.map(([d, i]) => {
        const s = schedule(d);
        const last = i === t.days.length - 1;
        const sleep = nearestCity([d.stops.at(-1).lon, d.stops.at(-1).lat]);
        return `<div class="day" style="--c:${d.color}">
          <div class="day-head"><b>Day ${i + 1} · ${d.region.name}</b>
            <span>${d.stops.length} stops · ${fmtDur(s.driveS)} driving · done around ${fmtClock(s.end)}${s.estimate ? " (estimate)" : ""}</span></div>
          <ol class="tl">
            <li class="tl-stop"><span class="tl-time">${fmtClock(8.5)}</span><span class="tl-num start">${START_SVG}</span>
              <span class="tl-body"><b>Leave ${escapeHtml(d.fromLabel)}</b></span></li>
            ${s.rows.map((r, k) => `
              <li class="tl-drive"><i></i>${DRIVE_SVG}&nbsp;${fmtDur(r.legS)} · ${fmtDist(r.legKm * 1000)}</li>
              <li><button class="tl-stop" data-id="${r.x.id}"><span class="tl-time">${fmtClock(r.arrive)}</span><span class="tl-num">${k + 1}</span>
                <span class="tl-body"><b>${escapeHtml(r.x.name)}</b><span>${placeLabel(r.x)}${r.x._bonus ? " · bonus" : ""} · about ${dwellH(r.x)} h${r.x.km ? ` · ${r.x.km} km ${r.x.level.toLowerCase()}` : ""}</span>
                <span class="tl-tip">${escapeHtml(r.x.tip)}</span></span></button></li>`).join("")}
          </ol>
          ${last && n > 1 ? "" : `<div class="tl-sleep">${SLEEP_SVG}${last ? "Head home, or" : "Sleep"} near ${sleep.name}</div>`}
        </div>`;
      }).join("");
    $("#trip-day").querySelectorAll("button.tl-stop").forEach((b) => b.addEventListener("click", () => selectSecret(b.dataset.id)));
    $("#trip-wrap").hidden = false;
    measurePeek();
  }

  // ---------- Boot ----------
  async function boot() {
    await featuresReady;
    renderEmirateKey();
    if (SERVER) try { state.trafficAvailable = !!(await getJSON("/api/config")).traffic; } catch (_) {}
    renderChips();
    renderCities();
    measurePeek();
    setSheet("peek", false);
    requestAnimationFrame(() => setSheet("peek"));
  }
  // Start the sheet off-screen, then slide up.
  setY(window.innerHeight);
  boot();
})();
