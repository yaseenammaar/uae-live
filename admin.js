(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const PATH = "config/features.json";

  // What each switch does in the app. Keys match FEAT in app.js.
  const GROUPS = [
    { title: "Map layers", help: "Each turns a layer chip (and its data) on or off.", items: [
      { k: "radar", label: "Rain radar", desc: "Radar chip and the play/scrub timeline", icon: '<path d="M4 14a8 8 0 0 1 16 0"/><path d="M8 18l-1 3M12 18v3M16 18l1 3"/>' },
      { k: "heat", label: "Heat", desc: "Temperature hotspots", icon: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/>' },
      { k: "storm", label: "Storm risk", desc: "Storm layer and the storm-risk stat", icon: '<path d="M13.4 2.6 5.8 13.2h5.6l-1.6 8.2 8.4-11.2h-5.8z"/>' },
      { k: "clouds", label: "Clouds", desc: "Cloud cover", icon: '<path d="M7 18a4.5 4.5 0 0 1-.9-8.9A6 6 0 0 1 17.7 10 4 4 0 0 1 17 18z"/>' },
      { k: "flights", label: "Live flights", desc: "Planes on the map and the flights stat", note: "Local server only", icon: '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/>' },
      { k: "traffic", label: "Traffic", desc: "TomTom traffic flow", note: "Needs a TomTom key", icon: '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="7" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="17" r="1.5"/>' },
      { k: "sights", label: "Sights", desc: "Monument and attraction pins, the list in the sheet and the trip type", icon: '<path d="M12 2v4M10 6h4l1.2 15H8.8zM6.5 21h11"/>' },
      { k: "secrets", label: "Secrets", desc: "Secret pins, filters and the list in the sheet", icon: '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"/>' },
      { k: "trails", label: "Trails & hikes", desc: "Trail routes, trail pins, the Trails filter and trip type", icon: '<path d="M8.5 3.5c1.6 0 2.4 1.9 2.4 3.8S10 11 8.5 11 6 9.2 6 7.3s.9-3.8 2.5-3.8z"/><path d="M7 14h3"/><path d="M15.5 9.5c1.6 0 2.4 1.9 2.4 3.8S17 17 15.5 17 13 15.2 13 13.3s.9-3.8 2.5-3.8z"/><path d="M14 20h3"/>' },
      { k: "offroad", label: "4x4 routes", desc: "Off-road drive lines (tyre tracks) and the 4x4 chip", icon: '<path d="M3 15v-4l2.5-4.5h8L16 11h4.5l.5 4"/><circle cx="7" cy="16" r="2.2"/><circle cx="17" cy="16" r="2.2"/>' },
    ] },
    { title: "Tools", items: [
      { k: "tripPlanner", label: "Trip planner", desc: "“Plan a trip” chip and card, itineraries", icon: '<path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3z"/><path d="M9 4v13M15 7v13"/>' },
      { k: "directions", label: "In-app directions", desc: "Directions button on secret and stop cards", icon: '<path d="M12 2.5 21.5 12 12 21.5 2.5 12z"/><path d="M9 14v-2.5a1.5 1.5 0 0 1 1.5-1.5H15M13 8l2 2-2 2"/>' },
      { k: "manualStart", label: "Set start by hand", desc: "Pick a spot on the map or a city as the start point", icon: '<path d="M12 21s-6.5-5.4-6.5-11a6.5 6.5 0 0 1 13 0c0 5.6-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>' },
    ] },
    { title: "Interface", items: [
      { k: "cities", label: "City weather", desc: "City pins on the map and the city cards", icon: '<path d="M4 20V10l4-3 4 3v10M12 20V5l4-2 4 2v15M2 20h20"/>' },
      { k: "rightNow", label: "“Right now” cards", desc: "Hottest, coolest, rain and storm summary", icon: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6"/>' },
      { k: "themeToggle", label: "Light/dark switch", desc: "Theme button in the top bar", icon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>' },
    ] },
  ];
  const KEYS = GROUPS.flatMap((g) => g.items.map((i) => i.k));
  const LABEL = Object.fromEntries(GROUPS.flatMap((g) => g.items.map((i) => [i.k, i.label])));

  let live = null;   // what's published
  let draft = null;  // what's on screen
  let sha = null;

  const toast = (msg) => {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 3200);
  };
  const normalize = (cfg) => ({
    flags: Object.fromEntries(KEYS.map((k) => [k, cfg?.flags?.[k] !== false])),
    banner: (cfg?.banner || "").trim(),
    updated: cfg?.updated || null,
  });
  const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) {} };
  const read = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };

  // Default repo: <user>.github.io/<repo>/ on Pages, else this project's repo.
  function defaultRepo() {
    const h = location.hostname;
    if (h.endsWith(".github.io")) {
      const repo = location.pathname.split("/").filter(Boolean)[0];
      return `${h.split(".")[0]}/${repo || h}`;
    }
    return "yaseenammaar/uae-live";
  }
  $("#ad-repo").value = read("uae-admin-repo") || defaultRepo();
  const savedToken = read("uae-admin-token");
  if (savedToken) { $("#ad-token").value = savedToken; $("#ad-remember").checked = true; }
  $("#ad-repo").addEventListener("change", () => { store("uae-admin-repo", $("#ad-repo").value.trim()); load(); });
  $("#ad-token").addEventListener("input", () => { if ($("#ad-remember").checked) store("uae-admin-token", $("#ad-token").value.trim()); renderFoot(); });
  $("#ad-remember").addEventListener("change", (e) => store("uae-admin-token", e.target.checked ? $("#ad-token").value.trim() : null));

  const b64decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
  const b64encode = (s) => { let bin = ""; new TextEncoder().encode(s).forEach((b) => (bin += String.fromCharCode(b))); return btoa(bin); };

  async function gh(path, opts = {}) {
    const token = $("#ad-token").value.trim();
    const r = await fetch(`https://api.github.com/repos/${$("#ad-repo").value.trim()}/${path}`, {
      cache: "no-store",
      ...opts,
      headers: { Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) },
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(body.message || `GitHub said ${r.status}`), { status: r.status });
    return body;
  }

  function setStatus(kind, title, sub = "") {
    $("#ad-dot").className = `ad-dot ${kind}`;
    $("#ad-state").textContent = title;
    $("#ad-sub").innerHTML = sub;
  }
  const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "never");

  async function load() {
    setStatus("", "Loading live settings…");
    // Read both GitHub's copy and the one the site serves; use whichever was published last.
    const [api, site] = await Promise.allSettled([
      gh(`contents/${PATH}`).then((f) => { sha = f.sha; return JSON.parse(b64decode(f.content)); }),
      fetch(`${PATH}?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.json()),
    ]);
    const copies = [api, site].filter((r) => r.status === "fulfilled").map((r) => r.value);
    if (!copies.length) { setStatus("error", "Couldn't load settings", api.reason?.message || ""); return; }
    const cfg = copies.sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || "")))[0];
    live = normalize(cfg);
    draft = structuredClone(live);
    const off = KEYS.filter((k) => !live.flags[k]);
    setStatus("live", off.length ? `Live · ${off.length} feature${off.length > 1 ? "s" : ""} switched off` : "Live · everything is on",
      `Last published ${when(live.updated)}`);
    render();
  }

  function render() {
    $("#ad-groups").innerHTML = GROUPS.map((g) => `
      <section class="ad-card"><h2>${g.title}</h2>${g.help ? `<p class="ad-help">${g.help}</p>` : ""}
        ${g.items.map((i) => `
          <div class="ad-row">
            <span class="ad-row-icon"><svg viewBox="0 0 24 24">${i.icon}</svg></span>
            <span class="ad-row-text"><b>${i.label}${draft.flags[i.k] !== live.flags[i.k] ? '<span class="ad-badge">changed</span>' : ""}</b>
              <span>${i.desc}${i.note ? ` · ${i.note}` : ""}</span></span>
            <button class="sw" role="switch" aria-checked="${draft.flags[i.k]}" aria-label="${i.label}" data-k="${i.k}"></button>
          </div>`).join("")}
      </section>`).join("");
    $("#ad-groups").querySelectorAll(".sw").forEach((b) => b.addEventListener("click", () => {
      draft.flags[b.dataset.k] = !draft.flags[b.dataset.k];
      render();
    }));
    if (document.activeElement !== $("#ad-banner")) $("#ad-banner").value = draft.banner;
    $("#ad-banner-count").textContent = draft.banner.length;
    renderFoot();
  }

  function changes() {
    if (!live) return [];
    const out = KEYS.filter((k) => draft.flags[k] !== live.flags[k]).map((k) => `${draft.flags[k] ? "turn on" : "turn off"} ${LABEL[k]}`);
    if (draft.banner !== live.banner) out.push(draft.banner ? "update banner" : "remove banner");
    return out;
  }
  function renderFoot() {
    const c = changes();
    $("#ad-changes").textContent = c.length ? `${c.length} unpublished change${c.length > 1 ? "s" : ""}` : "No changes";
    $("#ad-changes").classList.toggle("has", c.length > 0);
    $("#ad-publish").disabled = !c.length;
  }

  $("#ad-banner").addEventListener("input", (e) => {
    draft.banner = e.target.value.trim();
    $("#ad-banner-count").textContent = e.target.value.length;
    renderFoot();
  });

  $("#ad-preview").addEventListener("click", () => {
    if (!draft) return;
    window.open(`./?flags=${encodeURIComponent(JSON.stringify({ flags: draft.flags, banner: draft.banner }))}`, "_blank", "noopener");
  });

  $("#ad-publish").addEventListener("click", async () => {
    const c = changes();
    if (!c.length) return;
    if (!$("#ad-token").value.trim()) { toast("Add a GitHub token below to publish."); $("#ad-token").focus(); return; }
    const btn = $("#ad-publish");
    btn.disabled = true; btn.textContent = "Publishing…";
    try {
      // Re-read to get the latest sha, so we never overwrite someone else's publish blindly.
      const cur = await gh(`contents/${PATH}`);
      const curCfg = normalize(JSON.parse(b64decode(cur.content)));
      if (JSON.stringify(curCfg.flags) !== JSON.stringify(live.flags) || curCfg.banner !== live.banner) {
        live = curCfg; sha = cur.sha; render();
        toast("Someone published in the meantime. Settings reloaded; check your changes and publish again.");
        return;
      }
      const next = { flags: draft.flags, banner: draft.banner, updated: new Date().toISOString() };
      const msg = `Admin: ${c.join(", ")}`.slice(0, 120);
      const res = await gh(`contents/${PATH}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, content: b64encode(JSON.stringify(next, null, 2) + "\n"), sha: cur.sha }),
      });
      sha = res.content.sha;
      live = normalize(next); draft = structuredClone(live);
      render();
      setStatus("pending", "Published · going live…", `Saved to GitHub (<a href="${res.commit.html_url}" target="_blank" rel="noopener">see commit</a>). The site usually updates within a minute.`);
      waitForLive(next.updated);
    } catch (e) {
      const hint = e.status === 401 ? "The token was rejected." : e.status === 403 || e.status === 404 ? "This token can't write to that repo. It needs Contents: Read and write." : e.message;
      setStatus("error", "Couldn't publish", hint);
    } finally {
      btn.textContent = "Publish"; renderFoot();
    }
  });

  // Watch the site itself until it serves the new file.
  async function waitForLive(stamp) {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 6000));
      try {
        const cfg = await fetch(`${PATH}?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.json());
        if (cfg.updated === stamp) {
          const off = KEYS.filter((k) => !live.flags[k]);
          setStatus("live", `Live · ${off.length ? `${off.length} feature${off.length > 1 ? "s" : ""} switched off` : "everything is on"}`, `Last published ${when(stamp)}`);
          toast("Your changes are live.");
          return;
        }
      } catch (_) {}
    }
    setStatus("pending", "Published · still waiting for the site", "GitHub Pages can take a few minutes. Refresh this page later to check.");
  }

  load();
})();
