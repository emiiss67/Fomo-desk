/* Grok Bot desk app. Plan B: polls public JSON files written by api.py. No framework, no build. */
(function () {
  "use strict";
  function nat(v) { return v == null ? "n/a" : Number(v).toPrecision(4); }
  const SUPA = "https://arbqqmxcmzkfvksapiaw.supabase.co/storage/v1/object/public/desk/d/";
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const QS = new URLSearchParams(location.search);
  const FIXTURE = LOCAL ? QS.get("fixture") : null;          // local screenshots only
  const SHOT = !!QS.get("shot");                             // one-shot render, no poll loop
  if (LOCAL) { const b = QS.get("book"); if (b) try { window.__seedBook = b; } catch (e) {} }
  const POLL_VISIBLE_S = 3, POLL_HIDDEN_S = 15, POLL_S = POLL_VISIBLE_S, MAX_BACKOFF = 60;
  const APP_VERSION = "v86";   // bump with every app release (also index.html ?v= and sw.js CACHE)
  const AGENTS = ["scanner", "auditor", "analyst", "executor", "risk"];
  const TITLE = { scanner: "Scanner", auditor: "Auditor", analyst: "Analyst", executor: "Executor", risk: "Risk", autobot: "Auto bot" };
  const agentTitle = a => (a && TITLE[a.name]) || (a && a.name) || "—";
  const numOrDash = v => (v == null || v === "" || (typeof v === "number" && !isFinite(v))) ? "—" : v;
  const COLOR = { scanner: "cyan", auditor: "", analyst: "yellow", executor: "green", risk: "pink" };
  const RM = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- data path: kept in the URL fragment (never sent to the server) + localStorage ----------
  const hashParam = (key) => { const m = location.hash.match(new RegExp("[#?&]" + key + "=([^&]+)")); return m ? decodeURIComponent(m[1]).trim() : null; };
  const hashD = () => hashParam("d");
  const t0 = hashParam("t");
  if (t0) {
    try { localStorage.setItem("desk.t", t0); } catch (e) {}
    // Strip t= so the token is not kept in the address bar, history, or the Home Screen start_url.
    const stripped = location.hash.replace(/([#?&])t=[^&]*&?/, "$1").replace(/[?&]$/, "").replace(/#$/, "#/home");
    history.replaceState({ desk: 1, deskIdx: 0 }, "", location.pathname + location.search + stripped);
  }
  const dp0 = hashD();
  if (dp0) localStorage.setItem("desk.d", dp0);
  if (location.hash.startsWith("#d=") && dp0) history.replaceState({ desk: 1, deskIdx: 0 }, "", location.pathname + location.search + "#/home?d=" + encodeURIComponent(dp0));
  const DP = dp0 || localStorage.getItem("desk.d");
  // keep ?d= in the fragment on every route, so "Open in Safari" and Add to Home Screen carry it
  const keepD = () => { if (!DP || FIXTURE || hashD()) return; const h = location.hash || "#/home";
    const url = location.pathname + location.search + h + (h.includes("?") ? "&" : "?") + "d=" + encodeURIComponent(DP);
    history.replaceState(history.state && history.state.desk ? history.state : { desk: 1, deskIdx: (history.state && history.state.deskIdx) || 0 }, "", url); };
  keepD();
  if (!history.state || !history.state.desk) history.replaceState({ desk: 1, deskIdx: 0 }, "", location.pathname + location.search + (location.hash || "#/home"));
  // Home Screen apps on iPhone open the manifest start_url and have their own storage, so the start_url must carry d
  if (DP && !FIXTURE) { try {
    const root = new URL("./", location.href).href;
    const m = { name: "MoonDesk", short_name: "MoonDesk", start_url: root + "#/home?d=" + encodeURIComponent(DP), scope: root,
      display: "standalone", background_color: "#0a0620", theme_color: "#0a0620",
      icons: [{ src: root + "icons/icon-192.png?v=84", sizes: "192x192", type: "image/png" }, { src: root + "icons/icon-512.png?v=84", sizes: "512x512", type: "image/png" },
              { src: root + "icons/apple-touch-icon.png?v=84", sizes: "180x180", type: "image/png" }] };
    const mf = document.getElementById("mf");
    if (mf) mf.href = "data:application/manifest+json," + encodeURIComponent(JSON.stringify(m));
  } catch (e) {} }
  const BASE = FIXTURE ? "/" + FIXTURE.replace(/[^\w-]/g, "") + "/" : (DP ? SUPA + encodeURIComponent(DP) + "/" : null);

  const S = { tf: {}, chartOff: {}, chartSlot: 9, state: null, chart: null, account: null, activity: [], coin: {}, audit: {}, scan: {}, research: {}, researchIdx: null, decisions: {},
              reports: null, report: {}, missing: {}, err: false, lastGood: null, next: 0, range: "LIVE", search: "", showSearch: false,
              tpDraft: {}, tpPart: {}, slDraft: {}, slPart: {}, lineDraft: {}, book: null, strategies: null, stratMissing: false, stratBusy: null };
  const view = document.getElementById("view"), offline = document.getElementById("offline");
  let chartPrev = null, odoPrev = null, beam = {}, execAnim = null;

  // ---------- appearance (device-only; theme + candle colors + chart zoom) ----------
  try { S.deskTab = localStorage.getItem("desk.deskTab") || null; } catch (e) {}
  try { S.histTab = localStorage.getItem("desk.histTab") || "trades"; } catch (e) { S.histTab = "trades"; }
  const THEMES = {
    midnight: { label: "Midnight", bg: "#05070a", text: "#f4f6f8", sec: "rgba(226,232,240,.62)", ter: "rgba(226,232,240,.34)",
      sep: "rgba(255,255,255,.07)", card: "rgba(22,26,32,.82)", card2: "rgba(255,255,255,.10)",
      green: "#00e38c", red: "#ff5c7a", orange: "#ffb02e", cyan: "#5ad8ff", blue: "#4c9dff", yellow: "#ffd84d", pink: "#ff7ab6",
      accent: "#00e38c", wash: "rgba(0,227,140,.10)", wash2: "rgba(90,216,255,.07)", hair: "rgba(255,255,255,.08)",
      ctaText: "#00140b", tabbar: "rgba(10,12,16,.72)", themeColor: "#05070a" },
    ocean: { label: "Ocean", bg: "#06141c", text: "#e8f4fa", sec: "rgba(220,236,245,.62)", ter: "rgba(220,236,245,.34)",
      sep: "rgba(160,210,230,.10)", card: "rgba(10,28,40,.82)", card2: "rgba(90,216,255,.10)",
      green: "#3ee0b0", red: "#ff6b7d", orange: "#ffb02e", cyan: "#5ad8ff", blue: "#4cc9ff", yellow: "#ffd84d", pink: "#ff7ab6",
      accent: "#5ad8ff", wash: "rgba(90,216,255,.14)", wash2: "rgba(62,224,176,.07)", hair: "rgba(160,210,230,.12)",
      ctaText: "#021018", tabbar: "rgba(6,20,28,.78)", themeColor: "#06141c" },
    navy: { label: "Navy", bg: "#0a1328", text: "#e8eef8", sec: "rgba(220,230,245,.62)", ter: "rgba(220,230,245,.34)",
      sep: "rgba(140,170,220,.12)", card: "rgba(16,28,54,.88)", card2: "rgba(122,168,255,.10)",
      green: "#3ee0b0", red: "#ff6b7d", orange: "#ffb02e", cyan: "#7ec8ff", blue: "#7aa8ff", yellow: "#ffd84d", pink: "#ff7ab6",
      accent: "#7aa8ff", wash: "rgba(122,168,255,.16)", wash2: "rgba(62,224,176,.07)", hair: "rgba(140,170,220,.14)",
      ctaText: "#071018", tabbar: "rgba(10,19,40,.82)", themeColor: "#0a1328" },
    ember: { label: "Ember", bg: "#140c08", text: "#fbf3ea", sec: "rgba(251,243,234,.62)", ter: "rgba(251,243,234,.34)",
      sep: "rgba(255,200,140,.10)", card: "rgba(36,22,14,.84)", card2: "rgba(255,176,46,.10)",
      green: "#3dd68c", red: "#ff5c5c", orange: "#ffb02e", cyan: "#ffd19a", blue: "#ff9f4a", yellow: "#ffd84d", pink: "#ff8a6a",
      accent: "#ffb02e", wash: "rgba(255,176,46,.14)", wash2: "rgba(255,92,80,.06)", hair: "rgba(255,200,140,.12)",
      ctaText: "#1a0c02", tabbar: "rgba(20,12,8,.78)", themeColor: "#140c08" },
    violet: { label: "Violet", bg: "#0c0816", text: "#f2eefe", sec: "rgba(242,238,254,.62)", ter: "rgba(242,238,254,.34)",
      sep: "rgba(180,140,255,.12)", card: "rgba(24,18,40,.84)", card2: "rgba(180,140,255,.12)",
      green: "#5ef0c0", red: "#ff6b9a", orange: "#ffb02e", cyan: "#9ad4ff", blue: "#8aa4ff", yellow: "#ffd84d", pink: "#ff7ab6",
      accent: "#b48cff", wash: "rgba(180,140,255,.16)", wash2: "rgba(94,240,192,.06)", hair: "rgba(180,140,255,.14)",
      ctaText: "#14081c", tabbar: "rgba(12,8,22,.78)", themeColor: "#0c0816" },
    contrast: { label: "Contrast", bg: "#000000", text: "#ffffff", sec: "rgba(255,255,255,.70)", ter: "rgba(255,255,255,.42)",
      sep: "rgba(255,255,255,.16)", card: "rgba(22,22,22,.92)", card2: "rgba(255,255,255,.14)",
      green: "#00ff9a", red: "#ff3355", orange: "#ffb020", cyan: "#5ad8ff", blue: "#4c9dff", yellow: "#ffe14d", pink: "#ff7ab6",
      accent: "#00ff9a", wash: "rgba(0,255,154,.14)", wash2: "rgba(255,51,85,.06)", hair: "rgba(255,255,255,.16)",
      ctaText: "#00140b", tabbar: "rgba(0,0,0,.82)", themeColor: "#000000" },
    daylight: { label: "Daylight", bg: "#eef0f4", text: "#111318", sec: "rgba(17,19,24,.62)", ter: "rgba(17,19,24,.40)",
      sep: "rgba(17,19,24,.10)", card: "rgba(255,255,255,.90)", card2: "rgba(17,19,24,.08)",
      green: "#007a4d", red: "#d0163c", orange: "#c47a00", cyan: "#007a9c", blue: "#0b5fff", yellow: "#b88600", pink: "#c43a7a",
      accent: "#007a4d", wash: "rgba(0,122,77,.12)", wash2: "rgba(11,95,255,.06)", hair: "rgba(17,19,24,.10)",
      ctaText: "#ffffff", tabbar: "rgba(255,255,255,.82)", themeColor: "#eef0f4" },
    graphite: { label: "Graphite", bg: "#0c0e11", text: "#eef0f3", sec: "rgba(238,240,243,.62)", ter: "rgba(238,240,243,.34)",
      sep: "rgba(197,201,208,.10)", card: "rgba(28,32,38,.88)", card2: "rgba(197,201,208,.10)",
      green: "#3ee0a0", red: "#ff5c7a", orange: "#ffb02e", cyan: "#8ec8ff", blue: "#7aa2ff", yellow: "#ffd84d", pink: "#ff7ab6",
      accent: "#c5c9d0", wash: "rgba(197,201,208,.10)", wash2: "rgba(62,224,160,.06)", hair: "rgba(197,201,208,.12)",
      ctaText: "#0c0e11", tabbar: "rgba(12,14,17,.80)", themeColor: "#0c0e11" },
    forest: { label: "Forest", bg: "#07110c", text: "#e8f6ee", sec: "rgba(232,246,238,.62)", ter: "rgba(232,246,238,.34)",
      sep: "rgba(143,219,110,.10)", card: "rgba(14,32,22,.86)", card2: "rgba(143,219,110,.10)",
      green: "#3ee08c", red: "#ff6b7d", orange: "#ffb02e", cyan: "#7ad4c0", blue: "#5aa88a", yellow: "#ffd84d", pink: "#ff8aa0",
      accent: "#8fdb6e", wash: "rgba(143,219,110,.14)", wash2: "rgba(62,224,140,.06)", hair: "rgba(143,219,110,.14)",
      ctaText: "#061208", tabbar: "rgba(7,17,12,.80)", themeColor: "#07110c" },
    rose: { label: "Rose", bg: "#14080c", text: "#fdeef2", sec: "rgba(253,238,242,.62)", ter: "rgba(253,238,242,.34)",
      sep: "rgba(255,122,162,.10)", card: "rgba(36,16,22,.86)", card2: "rgba(255,122,162,.10)",
      green: "#3dd68c", red: "#ff4d6d", orange: "#ffb02e", cyan: "#ffb3c8", blue: "#ff8aa8", yellow: "#ffd84d", pink: "#ff7aa2",
      accent: "#ff7aa2", wash: "rgba(255,122,162,.14)", wash2: "rgba(61,214,140,.06)", hair: "rgba(255,122,162,.14)",
      ctaText: "#1a0408", tabbar: "rgba(20,8,12,.80)", themeColor: "#14080c" }
  };
  const CANDLES = {
    classic: { label: "Green / red", up: null, down: null },
    asian:   { label: "Red / green", up: "#e63946", down: "#2a9d8f" },
    cyan:    { label: "Cyan / orange", up: "#5ad8ff", down: "#ff9f0a" },
    gold:    { label: "Gold / red", up: "#ffd60a", down: "#ff453a" },
    blue:    { label: "Blue / pink", up: "#4c9dff", down: "#ff7ab6" },
    mono:    { label: "Solid / red", up: "text", down: "#ff5c7a" }
  };
  const UIS = {
    nova: { label: "Nova", blurb: "The current design — a floating tab bar and rounded cards." },
    classic: { label: "Classic", blurb: "The previous look, if you want to go back." },
    terminal: { label: "Terminal", blurb: "A tighter trading desk — mono numbers and a flush tab bar." },
    studio: { label: "Studio", blurb: "Airy and large, with a soft pill tab bar." },
    pulse: { label: "Pulse", blurb: "Bolder accents and a stronger color wash." },
    editorial: { label: "Editorial", blurb: "A financial journal — serif type, hairlines, and almost no chrome." },
    block: { label: "Block", blurb: "Brutal and boxed, with heavy type and hard edges." },
    halo: { label: "Halo", blurb: "A soft consumer app — rounded type and a circular balance." },
    blotter: { label: "Blotter", blurb: "A market blotter — mono type, dense rows, and a ticker header." }
  };
  const UI_IDS = Object.keys(UIS);
  const COLOR_KEYS = [
    { key: "bg", label: "Background" },
    { key: "text", label: "Text" },
    { key: "card", label: "Cards" },
    { key: "accent", label: "Accent" },
    { key: "green", label: "Profit" },
    { key: "red", label: "Loss" },
    { key: "blue", label: "Links" },
    { key: "orange", label: "Warning" }
  ];
  const CANDLE_COLOR_KEYS = [
    { key: "up", label: "Candle up" },
    { key: "down", label: "Candle down" }
  ];
  const COLOR_PALETTES = {
    ice:    { label: "Ice",    bg: "#071018", text: "#e8f4ff", card: "#0e1a24", accent: "#7ad7ff", green: "#3ee0b0", red: "#ff6b8a", blue: "#7ad7ff", orange: "#ffc86b", up: "#3ee0b0", down: "#ff6b8a" },
    solar:  { label: "Solar",  bg: "#140e08", text: "#ffeccc", card: "#1c140c", accent: "#ffb020", green: "#c6d44a", red: "#ff6a3d", blue: "#ffc46b", orange: "#ff8a3d", up: "#e6c35c", down: "#ff6a3d" },
    neon:   { label: "Neon",   bg: "#05050a", text: "#f4f4ff", card: "#101018", accent: "#d94cff", green: "#00ff9c", red: "#ff2d6a", blue: "#3df0ff", orange: "#ffb020", up: "#00ff9c", down: "#ff2d6a" },
    sage:   { label: "Sage",   bg: "#0c1210", text: "#e6eee8", card: "#141c18", accent: "#8fbfa0", green: "#6fbf8a", red: "#e07a6a", blue: "#7aa8a0", orange: "#d4a574", up: "#6fbf8a", down: "#e07a6a" },
    paper:  { label: "Paper",  bg: "#f4efe6", text: "#1a1714", card: "#fffaf3", accent: "#b5451a", green: "#2a7a4a", red: "#c43c2e", blue: "#2a5fa8", orange: "#c67a16", up: "#2a7a4a", down: "#c43c2e" },
    royal:  { label: "Royal",  bg: "#0b1020", text: "#f0e6c8", card: "#141a30", accent: "#d4b15a", green: "#6bcf9a", red: "#e06b6b", blue: "#8aa4ff", orange: "#e0a04a", up: "#d4b15a", down: "#e06b6b" },
    candy:  { label: "Candy",  bg: "#140814", text: "#ffe8f4", card: "#1c101c", accent: "#ff5aa5", green: "#5ee0c0", red: "#ff4d6d", blue: "#c9a0ff", orange: "#ffb347", up: "#5ee0c0", down: "#ff4d6d" },
    mono:   { label: "Mono",   bg: "#0a0a0a", text: "#f2f2f2", card: "#161616", accent: "#f2f2f2", green: "#d0d0d0", red: "#888888", blue: "#c0c0c0", orange: "#a0a0a0", up: "#ffffff", down: "#666666" }
  };
  const CHIP_COLORS = ["#000000","#1c1c1e","#3a3a3c","#8e8e93","#e5e5ea","#f5f5f7","#ffffff","#0a84ff","#5e5ce6","#bf5af2","#ff2d55","#ff453a","#ff9f0a","#ffd60a","#30d158","#00c7be","#64d2ff","#ac8e68"];
  let colorTarget = { key: "accent", group: "ui" };
  const pref = (key, allowed, fallback) => { try { const v = localStorage.getItem(key); return allowed.includes(v) ? v : fallback; } catch (e) { return fallback; } };
  if (!S.book) {
    try {
      const saved = localStorage.getItem("desk.book");
      if (["misses", "LIVE", "PAPER", "live_auto", "paper_bot"].includes(saved)) S.book = (saved === "LIVE") ? "PAPER" : saved;
    } catch (e) {}
  }
  const themeId = () => { try { return THEMES[localStorage.getItem("desk.theme")] ? localStorage.getItem("desk.theme") : "midnight"; } catch (e) { return "midnight"; } };
  const candleId = () => { try { const v = localStorage.getItem("desk.candles"); if (v === "custom") return "custom"; return CANDLES[v] ? v : "classic"; } catch (e) { return "classic"; } };
  const uiId = () => pref("desk.ui", UI_IDS, "nova");
  const typeId = () => pref("desk.type", ["default", "large"], "default");
  const densId = () => pref("desk.density", ["comfortable", "compact"], "comfortable");
  const fxId = () => pref("desk.fx", ["full", "calm"], "full");
  const radId = () => pref("desk.radius", ["soft", "sharp"], "soft");
  const fontId = () => pref("desk.font", ["default", "rounded"], "default");
  const volOn = () => { try { return localStorage.getItem("desk.vol") !== "0"; } catch (e) { return true; } };
  function parseHex(v) {
    if (typeof v !== "string") return null;
    const m = v.trim().match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return "#" + h.toLowerCase();
  }
  function hexRgb(h) {
    h = (parseHex(h) || "").slice(1);
    if (h.length !== 6) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function rgbaHex(h, a) {
    const rgb = hexRgb(h);
    return rgb ? "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a + ")" : h;
  }
  function isLightHex(h) {
    const rgb = hexRgb(h);
    return rgb ? (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 160 : false;
  }
  function onHex(h) { return isLightHex(h) ? "#111111" : "#ffffff"; }
  function toInputHex(v, fallback) {
    const h = parseHex(v);
    if (h) return h;
    const m = String(v || "").match(/^rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) return "#" + [m[1], m[2], m[3]].map(n => ("0" + Number(n).toString(16)).slice(-2)).join("");
    return parseHex(fallback) || "#000000";
  }
  function loadCustom() {
    try {
      const o = JSON.parse(localStorage.getItem("desk.custom") || "{}");
      if (!o || typeof o !== "object") return {};
      const out = {};
      COLOR_KEYS.forEach(k => { const h = parseHex(o[k.key]); if (h) out[k.key] = h; });
      return out;
    } catch (e) { return {}; }
  }
  function loadCandleCustom() {
    try {
      const o = JSON.parse(localStorage.getItem("desk.candleCustom") || "{}");
      return { up: parseHex(o && o.up), down: parseHex(o && o.down) };
    } catch (e) { return { up: null, down: null }; }
  }
  function hasCustomColors() {
    const c = loadCustom(), k = loadCandleCustom();
    return Object.keys(c).length > 0 || !!(k.up || k.down);
  }
  function withCustom(t) {
    const c = loadCustom();
    const out = Object.assign({}, t, c);
    if (c.text) { out.sec = rgbaHex(c.text, 0.62); out.ter = rgbaHex(c.text, 0.34); }
    if (c.bg) {
      const ink = isLightHex(c.bg) ? "#111111" : "#ffffff";
      out.themeColor = c.bg;
      out.tabbar = rgbaHex(c.bg, 0.80);
      out.sep = rgbaHex(ink, 0.10);
      out.hair = rgbaHex(ink, 0.10);
    }
    if (c.card) out.card2 = rgbaHex(c.text || t.text, isLightHex(out.bg) ? 0.08 : 0.10);
    if (c.accent) out.wash = rgbaHex(c.accent, 0.14);
    if (c.blue) out.wash2 = rgbaHex(c.blue, 0.08);
    out.ctaText = onHex(out.accent);
    out.ctaSellText = onHex(out.red);
    out.ctaWarnText = onHex(out.orange);
    return out;
  }
  function candlePair(th) {
    const t = th || THEMES[themeId()] || THEMES.midnight;
    const cc = loadCandleCustom();
    if (candleId() === "custom") return { up: cc.up || t.green, down: cc.down || t.red };
    const c = CANDLES[candleId()] || CANDLES.classic;
    return { up: c.up == null ? t.green : c.up === "text" ? t.text : c.up, down: c.down == null ? t.red : c.down };
  }
  function applyAppearance() {
    const id = themeId(), t = withCustom(THEMES[id] || THEMES.midnight), c = candlePair(t);
    const r = document.documentElement;
    r.setAttribute("data-theme", id);
    r.setAttribute("data-ui", uiId());
    r.setAttribute("data-type", typeId());
    r.setAttribute("data-density", densId());
    r.setAttribute("data-fx", fxId());
    r.setAttribute("data-radius", radId());
    r.setAttribute("data-vol", volOn() ? "on" : "off");
    r.setAttribute("data-font", fontId());
    const set = (k, v) => r.style.setProperty(k, v);
    ["bg","text","sec","ter","sep","card","card2","green","red","orange","cyan","blue","yellow","pink","accent","wash","wash2","hair"].forEach(k => set("--" + k, t[k]));
    set("--cta-text", t.ctaText);
    set("--cta-sell-text", t.ctaSellText || onHex(t.red));
    set("--cta-warn-text", t.ctaWarnText || onHex(t.orange));
    set("--tabbar", t.tabbar);
    set("--candle-up", c.up);
    set("--candle-down", c.down);
    if (fontId() === "rounded") {
      const f = 'ui-rounded,"SF Pro Rounded","Hiragino Maru Gothic ProN","Arial Rounded MT Bold",sans-serif';
      set("--textf", f); set("--display", f);
    } else {
      r.style.removeProperty("--textf");
      r.style.removeProperty("--display");
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t.themeColor || t.bg);
    const sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (sb) sb.setAttribute("content", isLightHex(t.bg) ? "default" : "black");
    document.body && (document.body.style.backgroundColor = t.bg);
    try {
      const slot = parseFloat(localStorage.getItem("desk.slot"));
      if (slot >= 3 && slot <= 24) S.chartSlot = slot;
    } catch (e) {}
  }
  function setCustom(key, hex, group) {
    const h = parseHex(hex);
    if (!h) return;
    try {
      if (group === "candle") {
        const o = loadCandleCustom();
        o[key] = h;
        localStorage.setItem("desk.candleCustom", JSON.stringify({ up: o.up, down: o.down }));
        localStorage.setItem("desk.candles", "custom");
      } else {
        const o = loadCustom();
        o[key] = h;
        localStorage.setItem("desk.custom", JSON.stringify(o));
      }
      localStorage.removeItem("desk.palette");
    } catch (e) {}
    applyAppearance();
    const cvs = document.getElementById("candles"); if (cvs) cvs._lastC = null;
    const picker = document.querySelector('.picker input[data-ckey="' + key + '"][data-cgroup="' + (group || "ui") + '"]');
    const row = picker && picker.closest(".picker");
    if (row) {
      const sw = row.querySelector(".sw"); if (sw) sw.style.background = h;
      const col = row.querySelector('input[type=color]'); if (col && col.value !== h) col.value = h;
      const hx = row.querySelector("input.phex"); if (hx && hx !== document.activeElement) hx.value = h;
    }
    const reset = document.getElementById("resetcolors");
    if (reset) reset.hidden = false;
    if (group === "candle") {
      document.querySelectorAll("#candlesel [data-candle]").forEach(b => {
        const on = b.dataset.candle === "custom";
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", String(on));
      });
    }
  }
  function resetCustomColors() {
    try { localStorage.removeItem("desk.custom"); localStorage.removeItem("desk.candleCustom"); localStorage.removeItem("desk.palette"); } catch (e) {}
    if (candleId() === "custom") { try { localStorage.setItem("desk.candles", "classic"); } catch (e) {} }
    applyAppearance();
    const cvs = document.getElementById("candles"); if (cvs) cvs._lastC = null;
    render();
  }
  function applyPalette(id) {
    const p = COLOR_PALETTES[id];
    if (!p) return;
    const custom = {};
    COLOR_KEYS.forEach(k => { if (p[k.key]) custom[k.key] = p[k.key]; });
    try {
      localStorage.setItem("desk.custom", JSON.stringify(custom));
      localStorage.setItem("desk.candleCustom", JSON.stringify({ up: p.up, down: p.down }));
      localStorage.setItem("desk.candles", "custom");
      localStorage.setItem("desk.palette", id);
    } catch (e) {}
    applyAppearance();
    const cvs = document.getElementById("candles"); if (cvs) cvs._lastC = null;
    render();
  }
  function paletteId() {
    try { const id = localStorage.getItem("desk.palette"); return COLOR_PALETTES[id] ? id : ""; } catch (e) { return ""; }
  }
  function setTheme(id) { try { localStorage.setItem("desk.theme", THEMES[id] ? id : "midnight"); } catch (e) {} applyAppearance(); const cvs = document.getElementById("candles"); if (cvs) cvs._lastC = null; render(); }
  function setCandles(id) { try { localStorage.setItem("desk.candles", (id === "custom" || CANDLES[id]) ? id : "classic"); } catch (e) {} applyAppearance(); const cvs = document.getElementById("candles"); if (cvs) cvs._lastC = null; render(); }
  function setPref(key, val, allowed) {
    if (!allowed.includes(val)) return;
    try { localStorage.setItem(key, val); } catch (e) {}
    applyAppearance();
    const cvs = document.getElementById("candles"); if (cvs) cvs._lastC = null;
    render();
  }
  function saveSlot(cv) {
    if (!cv || !cv._st) return;
    S.chartSlot = cv._st.slot;
    try { localStorage.setItem("desk.slot", String(cv._st.slot)); } catch (e) {}
  }
  applyAppearance();

  // ---------- FX: live EUR/USD, cached fallback, never invented ----------
  const EURFX = { eurUsd: null, at: 0, src: null, pending: null };
  try {
    const o = JSON.parse(localStorage.getItem("desk.eurUsd") || "null");
    if (o && +o.eurUsd > 0 && isFinite(+o.eurUsd)) { EURFX.eurUsd = +o.eurUsd; EURFX.at = o.at || 0; EURFX.src = o.src || "cache"; }
  } catch (e) {}
  const hasEur = () => EURFX.eurUsd != null && EURFX.eurUsd > 0 && isFinite(EURFX.eurUsd);
  const usdToEur = usd => (!hasEur() || usd == null || !isFinite(usd)) ? null : usd / EURFX.eurUsd;
  const solUsdNow = () => {
    const a = S.bot && S.bot.chart && S.bot.chart.sol_usd;
    if (a != null && +a > 0) return +a;
    const b = S.state && (S.state.sol_usd || (S.state.chart && S.state.chart.sol_usd));
    return (b != null && +b > 0) ? +b : null;
  };
  const solToEur = (sol, rate) => {
    const px = (rate != null && +rate > 0) ? +rate : solUsdNow();
    if (!hasEur() || sol == null || !isFinite(sol) || !px) return null;
    return sol * px / EURFX.eurUsd;
  };
  const fxSym = () => hasEur() ? "€" : "US$";
  function fmtMoney(usd, signed) {
    if (usd == null || !isFinite(usd)) return "—";
    const v = hasEur() ? usdToEur(usd) : usd;
    if (v == null || !isFinite(v)) return "—";
    const body = (hasEur() ? "€" : "US$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (signed) return (v > 0 ? "+" : v < 0 ? "-" : "") + body;
    return (v < 0 ? "-" : "") + body;
  }
  async function refreshFx() {
    if (EURFX.pending) return EURFX.pending;
    const specs = [
      ["https://api.frankfurter.app/latest?from=EUR&to=USD", d => d && d.rates && d.rates.USD],
      ["https://open.er-api.com/v6/latest/EUR", d => d && d.rates && d.rates.USD]
    ];
    EURFX.pending = (async () => {
      for (const [url, pick] of specs) {
        try {
          const r = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
          if (!r.ok) continue;
          const v = +pick(await r.json());
          if (v > 0 && isFinite(v)) {
            const prev = EURFX.eurUsd;
            EURFX.eurUsd = v; EURFX.at = Date.now(); EURFX.src = new URL(url).host;
            try { localStorage.setItem("desk.eurUsd", JSON.stringify({ eurUsd: v, at: EURFX.at, src: EURFX.src })); } catch (e) {}
            if (prev !== v && typeof render === "function") render();
            return;
          }
        } catch (e) {}
      }
    })();
    try { await EURFX.pending; } finally { EURFX.pending = null; }
  }
  refreshFx();
  setInterval(refreshFx, 15 * 60 * 1000);

  // ---------- helpers ----------
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => { try { const x = new URL(u); return x.protocol === "https:" ? u : null; } catch (e) { return null; } };
  const ext = (u, inner, cls) => { const s = safeUrl(u); return s ? `<a class="${cls || ""}" href="${esc(s)}" target="_blank" rel="noopener">${inner}</a>` : inner; };
  /* === coin links === */
  const SOL_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,48}$/;
  const EVM_MINT_RE = /^0x[0-9a-fA-F]{40}$/;
  const DEX_SLUG = { solana: "solana", robinhood: "solana", base: "base", bnb: "bsc" };
  function splitMint(mint) {
    const s = String(mint || "");
    const m = s.match(/^(base|bnb|robinhood):(.+)$/i);
    return m ? [m[1].toLowerCase(), m[2]] : ["solana", s];
  }
  function coinAddr(c, mint) {
    const [fromKey, keyAddr] = splitMint((c && c.mint) || mint || "");
    const declared = String((c && c.chain) || "").toLowerCase();
    const chain = fromKey !== "solana" ? fromKey : (DEX_SLUG[declared] ? declared : "solana");
    let address = (c && c.address) ? String(c.address) : keyAddr;
    if (/^(base|bnb|robinhood):/i.test(address)) address = splitMint(address)[1];
    return [chain, address];
  }
  function pumpFunUrl(c, mint) {
    const [chain, address] = coinAddr(c, mint);
    if (chain !== "solana" || !SOL_MINT_RE.test(address) || EVM_MINT_RE.test(address)) return null;
    return "https://pump.fun/coin/" + encodeURIComponent(address);
  }
  function dexScreenerUrl(c, mint) {
    const [chain, address] = coinAddr(c, mint);
    const slug = DEX_SLUG[chain];
    if (!slug || !address) return null;
    return "https://dexscreener.com/" + slug + "/" + encodeURIComponent(address);
  }
  function coinLinkBar(c, mint) {
    const bits = [];
    const pump = pumpFunUrl(c, mint), dex = dexScreenerUrl(c, mint);
    if (safeUrl(pump)) bits.push(ext(pump, "pump.fun", "cta"));
    if (safeUrl(dex)) bits.push(ext(dex, "DexScreener", bits.length ? "cta sec" : "cta"));
    return bits.length ? `<div class="ctabar"><div class="coinlinks">${bits.join("")}</div></div>` : "";
  }
  /* === end coin links === */
  const money = v => fmtMoney(v, false);
  // Format a value already in display fiat (EUR when FX is on, else USD). Do not pass USD through this.
  function fmtFiat(v, signed) {
    if (v == null || !isFinite(v)) return "—";
    const body = fxSym() + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (signed) return (v > 0 ? "+" : v < 0 ? "-" : "") + body;
    return (v < 0 ? "-" : "") + body;
  }
  function usdFromSol(sol, px) {
    if (sol == null || !isFinite(sol) || px == null || !(+px > 0)) return null;
    return +sol * +px;
  }
  const shortAddr = a => { a = a == null ? "" : String(a); return a.length <= 12 ? a : a.slice(0, 4) + "…" + a.slice(-4); };
  function activeBook() {
    if (route().name === "misses") return "misses";
    if (S.book === "LIVE") return "PAPER";
    if (["misses", "PAPER", "live_auto", "paper_bot"].includes(S.book)) return S.book;
    return "PAPER";
  }
  function bookSnap() {
    const book = activeBook();
    if (book === "misses") return null;
    if (book === "live_auto" || book === "paper_bot") {
      const ch = botBookChart(book) || {};
      const snap = (S.state && S.state.books && S.state.books[book]) || {};
      const sol = ch.value_sol != null ? ch.value_sol : snap.value_sol != null ? snap.value_sol : snap.balance;
      const usd = ch.value_usd != null ? ch.value_usd : snap.value_usd;
      const px = ch.sol_usd != null ? ch.sol_usd : snap.sol_usd;
      const todayPct = ch.today_pct_sol != null ? ch.today_pct_sol : snap.today_pct_sol;
      const todayPnlSol = ch.today_pnl_sol != null ? ch.today_pnl_sol : snap.today_pnl_sol;
      const todayPnlUsd = ch.today_pnl_usd != null ? ch.today_pnl_usd : snap.today_pnl_usd;
      const todayPnlEur = todayPnlUsd != null && hasEur() ? usdToEur(todayPnlUsd) : null;
      const mult = ch.multiplier_sol != null ? ch.multiplier_sol : snap.multiplier_sol;
      // Never fall back to the desk PAPER stack. Copy/LIVE auto are SOL books.
      return {
        balance: sol,
        today_pct: todayPct,
        today_pnl: todayPnlEur != null ? todayPnlEur : todayPnlUsd,
        today_pnl_sol: todayPnlSol,
        today_pnl_usd: todayPnlUsd,
        multiplier: mult,
        _unit: "sol",
        sol_usd: px,
        value_usd: usd,
        value_sol: sol
      };
    }
    const st = S.state || {};
    if (st.books && st.books[book]) return st.books[book];
    if (book === (st.paper ? "PAPER" : "LIVE")) return st;
    return null;
  }
  function botBookChart(id) {
    const books = S.bot && S.bot.chart && S.bot.chart.books;
    if (books && books[id]) return books[id];
    if (id === "live_auto" && S.bot && S.bot.chart) return S.bot.chart;
    return null;
  }
  function rangePoints(ch, name, unit) {
    const ranges = (ch && ch.ranges) || {};
    const r = (name && ranges[name]) || {};
    const hinted = r.fallback && ranges[r.fallback];
    const src = ((r.points_sol && r.points_sol.length) || (r.points_usd && r.points_usd.length) || (r.points && r.points.length)) ? r : (hinted || r);
    const solPx = (ch && +ch.sol_usd > 0) ? +ch.sol_usd : (typeof solUsdNow === "function" ? solUsdNow() : null);
    const marks = src.marks || r.marks || [];
    if (unit === "sol") {
      const pts = src.points_sol || src.points || [];
      return { points: pts, marks, empty: !pts.length, start: ch && ch.start_sol, unit: "SOL" };
    }
    if (unit === "usd") {
      const pts = src.points_usd || src.points || [];
      return { points: pts, marks, empty: !pts.length, start: ch && ch.start_usd, unit: "USD" };
    }
    const usd = src.points_usd || [];
    if (usd.length && typeof usdToEur === "function")
      return { points: usd.map(q => [q[0], usdToEur(q[1])]), marks, empty: false,
               start: ch && ch.start_usd != null ? usdToEur(ch.start_usd) : null, unit: "EUR" };
    const sol = src.points_sol || [];
    if (sol.length && solPx && typeof solToEur === "function")
      return { points: sol.map(q => [q[0], solToEur(q[1], solPx)]), marks, empty: false,
               start: ch && ch.start_sol != null ? solToEur(ch.start_sol, solPx) : null, unit: "EUR" };
    const pts = src.points || [];
    if (pts.length && hasEur && hasEur())
      return { points: pts.map(q => [q[0], usdToEur(q[1])]), marks, empty: false,
               start: ch && ch.start_value != null ? usdToEur(ch.start_value) : null, unit: "EUR" };
    return { points: pts, marks, empty: !pts.length, start: ch && (ch.start_value != null ? ch.start_value : ch.start_usd), unit: hasEur && hasEur() ? "EUR" : "USD" };
  }
  function bookChart() {
    const book = activeBook(), ch = S.chart || {};
    if (book === "live_auto" || book === "paper_bot") return botBookChart(book) || { ranges: {}, start_value: null };
    if (ch.books && ch.books[book]) return ch.books[book];
    if (book === ((S.state && S.state.paper) ? "PAPER" : "LIVE")) return ch;
    return { ranges: {}, start_value: null };
  }
  // 2026-11-11 half-manual desk: Sell / Take profit open the desk bot in Telegram with a /start payload.
  // The app holds no key or token: the bot only obeys the owner's own chat, and a full sell needs a Confirm tap there.
  const DESK_BOT = "https://t.me/Tradingaibotgrok_bot?start=";
  const posId = id => Number.isInteger(id) && id > 0 ? id : null;
  const tgLink = payload => /^[A-Za-z0-9_-]{1,64}$/.test(payload) ? DESK_BOT + payload : null;
  const TOPUP_BOOK = { paper_bot: "paperbot", PAPER: "paper", live_auto: "liveauto", LIVE: "livefomo" };
  function topupIsPaper(book) { return book === "paper_bot" || book === "PAPER"; }
  function topupAddr(book) {
    if (book === "live_auto") return (S.bot && S.bot.address) || "";
    if (book === "LIVE") {
      const w = S.state && S.state.books && S.state.books.LIVE && S.state.books.LIVE.wallet;
      return (w && w.address) || "";
    }
    return "";
  }
  function topupPayload(book, eur) {
    const id = TOPUP_BOOK[book];
    if (!id) return null;
    const v = Math.round(+eur * 100) / 100;
    if (!isFinite(v) || v < 1 || v > 10000) return null;
    const whole = Math.trunc(v), dec = Math.round((v - whole) * 100);
    const tok = dec <= 0 ? String(whole) : (dec % 10 === 0 ? whole + "p" + (dec / 10) : whole + "p" + dec);
    return "topup_" + id + "_" + tok;
  }
  function topupBar(book) {
    if (!book || book === "misses") return "";
    const paper = topupIsPaper(book);
    const amt = (S.topupAmt && S.topupAmt[book] != null) ? S.topupAmt[book] : 30;
    if (paper) {
      const href = tgLink(topupPayload(book, amt) || "");
      const btns = [10, 30, 50].map(n => `<button type="button" class="topup-amt${+n === +amt ? " on" : ""}" data-topup-amt="${n}">€${n}</button>`).join("");
      return `<div class="topup" data-topup-book="${esc(book)}">
        <div class="topup-row"><span class="topup-label">Top up</span>
          <div class="seg topup-seg">${btns}</div>
          <label class="topup-in">€<input id="topupin" type="number" inputmode="decimal" min="1" max="10000" step="1" value="${esc(String(amt))}" aria-label="Top up euros"></label>
          ${href ? `<a class="mbtn" id="topupgo" href="${esc(href)}" target="_blank" rel="noopener">Top up in Telegram</a>` : `<span class="mbtn ghost">Enter a euro amount</span>`}
        </div>
        <div class="s wrap ter">${book === "paper_bot" ? "Credits the Copy bot DRY book in euro, converted to SOL at the current rate. Shown as a top-up marker, not as profit." : "Credits the Desk PAPER stack in euro, converted to SOL at the current rate. Shown as a top-up marker, not as profit."}</div>
      </div>`;
    }
    const addr = topupAddr(book);
    const note = book === "LIVE"
      ? "That book was removed. Fund the LIVE auto wallet to trade on-chain."
      : "Send SOL (default) or USDC on Solana to this auto-bot wallet. The desk will not move funds for you. Only send what you can lose.";
    return `<div class="topup live">
      <div class="topup-row"><span class="topup-label">Top up</span></div>
      <div class="addr" id="topupaddr" title="${esc(addr)}">${esc(addr || "not set")}</div>
      ${addr ? '<div class="botbtns"><button type="button" class="mbtn" id="topupcopy">Copy address</button></div>' : ""}
      <div class="s wrap ter">${esc(note)}</div>
    </div>`;
  }
  function bindTopup(root) {
    root = root || document;
    const box = root.querySelector(".topup");
    const book = box && box.getAttribute("data-topup-book");
    const inp = root.querySelector("#topupin");
    const go = root.querySelector("#topupgo");
    const sync = () => {
      if (!inp || !book) return;
      const v = +inp.value;
      S.topupAmt = S.topupAmt || {};
      if (isFinite(v)) S.topupAmt[book] = v;
      const href = tgLink(topupPayload(book, S.topupAmt[book]) || "");
      if (go && href) { go.href = href; go.removeAttribute("aria-disabled"); }
      root.querySelectorAll("[data-topup-amt]").forEach(b => b.classList.toggle("on", +b.dataset.topupAmt === +inp.value));
    };
    if (inp) inp.addEventListener("input", sync);
    root.querySelectorAll("[data-topup-amt]").forEach(b => { b.onclick = () => { if (inp) { inp.value = b.dataset.topupAmt; sync(); } }; });
    const c = root.querySelector("#topupcopy");
    const addrEl = root.querySelector("#topupaddr");
    const addr = (addrEl && (addrEl.getAttribute("title") || addrEl.textContent)) || "";
    if (c && addr && addr !== "not set") c.onclick = async () => { try { await navigator.clipboard.writeText(addr); toast("Address copied"); } catch (e) { toast(addr); } };
  }
  function trailBookId(book) { return TOPUP_BOOK[book] || null; }
  function trailOn(book) {
    const id = trailBookId(book);
    const t = (S.state && S.state.trail) || (S.bot && S.bot.trail) || {};
    if (!id) return true;
    const row = t[id];
    if (row && typeof row === "object" && "on" in row) return !!row.on;
    if (typeof row === "boolean") return row;
    return true; // missing = ON, never invent off
  }
  function trailBar(book) {
    if (!book || book === "misses") return "";
    const id = trailBookId(book);
    if (!id) return "";
    const on = trailOn(book);
    const hrefOn = tgLink("trail_" + id + "_on");
    const hrefOff = tgLink("trail_" + id + "_off");
    if (!hrefOn || !hrefOff) return "";
    const copyNote = id === "paperbot"
      ? " Copy trades stay on leader-exit only and are not affected."
      : "";
    const hint = on
      ? "Trailing stop is on (current behavior)."
      : "Trailing is off. The bot holds while volume, buyers and attention stay strong, then sells 100% of a profitable lot when attention drops. Hard stop and the daily stop stay on.";
    return `<div class="topup trailbar" data-trail-book="${esc(book)}">
      <div class="topup-row"><span class="topup-label">Trailing</span>
        <div class="seg topup-seg trail-seg">
          <a class="mbtn${on ? " on" : ""}" href="${esc(hrefOn)}" target="_blank" rel="noopener">On</a>
          <a class="mbtn${!on ? " on" : ""}" href="${esc(hrefOff)}" target="_blank" rel="noopener">Off</a>
        </div>
        <span class="pill ${on ? "greenp" : ""}">${on ? "ON" : "OFF"}</span>
      </div>
      <div class="s wrap ter">${esc(hint)}${esc(copyNote)}</div>
    </div>`;
  }
  const tpText = (pct, part) => pct == null ? null : "+" + (+pct).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "% · sell " + (part === "half" ? "half" : "all");
  function tpPayload(id, pct, part, prefix) {
    const v = Math.round(+pct * 10) / 10;
    if (!posId(id) || !isFinite(v) || v <= 0 || v > 100000) return null;
    const whole = Math.trunc(v), dec = Math.round((v - whole) * 10);
    return `${prefix || "tp_"}${id}_${whole}${dec ? "p" + dec : ""}_${part === "half" ? "half" : "all"}`;
  }
  function slPayload(id, pct, part, prefix) {
    const v = Math.round(+pct * 10) / 10;
    if (!posId(id) || !isFinite(v) || v <= 0 || v >= 100) return null;
    const whole = Math.trunc(v), dec = Math.round((v - whole) * 10);
    return `${prefix || "sl_"}${id}_${whole}${dec ? "p" + dec : ""}_${part === "half" ? "half" : "all"}`;
  }
  const cssVar = (n, fb) => { try { const v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return v || fb; } catch (e) { return fb; } };
  function linePctTxt(kind, source, pct, level, fmt) {
    const who = source === "you" ? "you" : "risk";
    const n = pct == null || !isFinite(+pct) ? null : +pct;
    const dec = v => Math.abs(v) >= 10 ? 0 : 1;
    if (kind === "tp") return "TP (" + who + ")" + (n == null ? "" : " +" + n.toFixed(dec(n)) + "%");
    if (kind === "sl") {
      const px = (level != null && isFinite(+level) && fmt) ? fmt(level) : null;
      const head = px ? "Stop " + px : "Stop";
      if (n == null) return head;
      // pct is 100 * (stop / entry - 1): above entry locks a win; below entry is risk.
      if (n >= 0) return head + " · locks +" + n.toFixed(dec(n)) + "%";
      return head + " · risk −" + Math.abs(n).toFixed(dec(n)) + "%";
    }
    return kind;
  }
  function athFrom(c, list) {
    const launchT = c && c.launched_at ? Date.parse(c.launched_at) / 1000 : null;
    const first = list && list.length ? list[0].t : null;
    let hi = null;
    if (launchT && first != null && isFinite(first) && first <= launchT + 1800) {
      const mx = Math.max(...list.map(x => x.h).filter(v => v != null && isFinite(v)));
      if (isFinite(mx)) hi = mx;
    }
    if (c && c.ath != null && isFinite(+c.ath)) hi = hi == null ? +c.ath : Math.max(hi, +c.ath);
    return hi;
  }
  function posChartLines(entry, snap, draft, ath, sc, extra) {
    const sx = v => (v == null || !isFinite(v)) ? null : (sc ? sc(v) : v);
    const out = [];
    extra = extra || {};
    if (entry != null && isFinite(entry)) out.push({ id: "entry", kind: "entry", price: sx(entry), label: "Entry", color: cssVar("--cyan", "#64d2ff"), drag: false });
    if (ath != null && isFinite(ath)) out.push({ id: "ath", kind: "ath", price: sx(ath), label: "ATH", color: cssVar("--yellow", "#ffd60a"), drag: false, dash: true });
    if (extra.exit != null && isFinite(extra.exit)) out.push({ id: "exit", kind: "exit", price: sx(extra.exit), label: "Exit", color: cssVar("--orange", "#ffb340"), drag: false, dash: true });
    const riskSl = snap && snap.sl_risk_price;
    const userSl = draft && draft.slPrice != null ? draft.slPrice : (snap && snap.sl_price);
    const riskPct = (entry && riskSl != null && isFinite(riskSl)) ? 100 * (riskSl / entry - 1) : (snap && snap.sl_risk_pct);
    const slFmt = extra.fmt || (v => String(v));
    if (userSl != null && isFinite(userSl)) {
      if (riskSl != null && isFinite(riskSl) && Math.abs(riskSl - userSl) / Math.max(Math.abs(riskSl), 1e-18) > 0.002)
        out.push({ id: "sl-risk", kind: "sl", price: sx(riskSl), label: linePctTxt("sl", "risk", riskPct, sx(riskSl), slFmt), color: cssVar("--red", "#ff453a"), drag: false, source: "risk", dash: true });
      const pct = entry ? 100 * (userSl / entry - 1) : null;
      out.push({ id: "sl", kind: "sl", price: sx(userSl), label: linePctTxt("sl", "you", pct, sx(userSl), slFmt), color: cssVar("--red", "#ff453a"), drag: true, source: "you" });
    } else if (riskSl != null && isFinite(riskSl)) {
      out.push({ id: "sl", kind: "sl", price: sx(riskSl), label: linePctTxt("sl", "risk", riskPct, sx(riskSl), slFmt), color: cssVar("--red", "#ff453a"), drag: true, source: "risk", dash: true });
    }
    const userTp = draft && draft.tpPrice != null ? draft.tpPrice : (snap && snap.tp_price);
    const userTpPct = draft && draft.tpPct != null ? draft.tpPct : (snap && snap.tp_pct);
    if (userTp != null && isFinite(userTp)) {
      out.push({ id: "tp", kind: "tp", price: sx(userTp), label: linePctTxt("tp", "you", userTpPct, sx(userTp), slFmt), color: cssVar("--green", "#00d35a"), drag: true, source: "you" });
    }
    return out.filter(L => L.price != null && isFinite(L.price));
  }
  function heldFor(iso, endIso) {
    if (!iso) return "—";
    const end = endIso ? new Date(endIso) : new Date();
    const s = Math.max(0, (end - new Date(iso)) / 1000);
    if (s < 60) return "<1m";
    if (s < 3600) return Math.round(s / 60) + "m";
    if (s < 86400) return Math.floor(s / 3600) + "h " + Math.round((s % 3600) / 60) + "m";
    return Math.floor(s / 86400) + "d " + Math.floor((s % 86400) / 3600) + "h";
  }
  function soldAt(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Europe/Vilnius", hour: "2-digit", minute: "2-digit", hour12: false });
    } catch (e) { return ""; }
  }
  const moneyS = v => fmtMoney(v, true);
  const solFmt = v => (v == null || !isFinite(v)) ? null : (Number(v).toFixed(4).replace(/0+$/, "").replace(/\.$/, "") + " SOL");
  const solSigned = v => (v == null || !isFinite(v)) ? null : ((v >= 0 ? "+" : "") + Number(v).toFixed(4) + " SOL");
  const kfmt = v => {
    if (v == null || !isFinite(v)) return "—";
    const x = hasEur() ? usdToEur(v) : v;
    if (x == null || !isFinite(x)) return "—";
    const s = fxSym();
    const a = Math.abs(x);
    const body = a >= 1e6 ? s + (a / 1e6).toFixed(2) + "M" : a >= 1e3 ? s + (a / 1e3).toFixed(1) + "K" : s + a.toFixed(0);
    return x < 0 ? "-" + body : body;
  };
  // same subscript-zero format as the chart axis: 0.000000001458 -> "€0.0₈1458" (never "e-" notation)
  const price = v => {
    if (v == null || !isFinite(v)) return "—";
    const x = hasEur() ? usdToEur(v) : v;
    if (x == null || !isFinite(x)) return "—";
    const body = (x >= 1 && x < 1000) ? Math.abs(x).toFixed(4) : window.DeskChart.fmtP(Math.abs(x));
    return (x < 0 ? "-" : "") + fxSym() + body;
  };
  const sgn = (v, d = 2) => v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(d) + "%";
  // Mark-to-market: size * price / entry. Missing price or entry → null, never a made-up number.
  function markValue(size, entry, px) {
    if (size == null || entry == null || !(entry > 0) || px == null || !isFinite(size) || !isFinite(px)) return null;
    return size * px / entry;
  }
  function markPct(entry, px) {
    if (entry == null || !(entry > 0) || px == null || !isFinite(px)) return null;
    return 100 * (px / entry - 1);
  }
  function posMark(p, mint, c) {
    if (!p) return { now: null, pnl: null, pct: null, afterFees: false };
    if (p.open) {
      const px = c ? livePrice(mint, c) : null;
      const now = markValue(p.sizeUsd, p.entryPrice, px);
      const pnl = now == null || p.sizeUsd == null ? null : now - p.sizeUsd;
      return { now, pnl, pct: markPct(p.entryPrice, px), afterFees: false };
    }
    const now = p.exitValueUsd != null ? p.exitValueUsd : markValue(p.sizeUsd, p.entryPrice, p.exitPrice);
    const afterFees = p.pnlUsd != null;
    const pnl = afterFees ? p.pnlUsd : (now == null || p.sizeUsd == null ? null : now - p.sizeUsd);
    const pct = afterFees && p.sizeUsd ? 100 * p.pnlUsd / p.sizeUsd : markPct(p.entryPrice, p.exitPrice);
    return { now, pnl, pct, afterFees };
  }
  function posPnlBlock(p, mint, c) {
    const m = posMark(p, mint, c);
    const cls = m.pct == null && m.pnl == null ? "ter" : (m.pct != null ? m.pct : m.pnl) >= 0 ? "green" : "red";
    const feeLab = m.afterFees ? "after fees" : "before fees";
    const key = (mint || "pos") + (p.open ? "o" : "x");
    return `<div class="pospnl">
      <div class="posnow"><div class="posbig">${tick("pv" + key, m.now, money)}</div><div class="s">${p.open ? "now" : "got back"}</div></div>
      <div class="poschg"><div class="posbig ${cls}">${tick("pp" + key, m.pct, v => sgn(v, 2))}</div><div class="s">${feeLab}</div></div>
    </div>
    <div class="kv"><span class="sec">Put in</span><span>${money(p.sizeUsd)}</span></div>
    <div class="kv"><span class="sec">P&amp;L · ${feeLab}</span><span class="${cls}">${moneyS(m.pnl)}</span></div>`;
  }
  const hm = iso => iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
  const card = n => S.state && S.state.agents.find(a => a.name === n);
  const route = () => { const h = location.hash.replace(/^#\/?/, "").split("?")[0].split("/"); return { name: h[0] || "home", arg: h[1] || null }; };
  function routeUrl(hash) {
    let h = hash || "#/home";
    if (h.charAt(0) !== "#") h = "#/" + h.replace(/^\/?/, "");
    if (DP && !FIXTURE && !/[?&]d=/.test(h)) h += (h.includes("?") ? "&" : "?") + "d=" + encodeURIComponent(DP);
    return location.pathname + location.search + h;
  }
  let navLock = false;
  function go(hash, replace) {
    const url = routeUrl(hash);
    const prev = (history.state && history.state.deskIdx) || 0;
    const st = { desk: 1, deskIdx: replace ? prev : prev + 1 };
    navLock = true;
    if (replace) history.replaceState(st, "", url);
    else history.pushState(st, "", url);
    navLock = false;
    navAnim = !replace;
    window.scrollTo(0, 0);
    render();
    if (S.state) loadRoute(null).then(() => render()).catch(() => {});
  }
  function canGoBack() { return !!(history.state && history.state.desk && (history.state.deskIdx || 0) > 0); }
  const sk = (h, w, extra) => `<div class="sk" style="height:${h}px;${w ? "width:" + w + ";" : ""}${extra || ""}"></div>`;
  // coin logo: DexScreener info.imageUrl (server checks it is on DexScreener's CDN); no logo / load error -> letter
  const HUES = [200, 145, 48, 330, 270, 20, 180, 0];
  const small = u => u.replace(/width=\d+&height=\d+/, "width=128&height=128");
  function logo(name, url, size, extraCls) {
    const n = String(name || "?").replace(/[^\p{L}\p{N}]/gu, "") || "?";
    let h = 0; for (const ch of n) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    const u = url && safeUrl(url);
    return `<span class="lg ${extraCls || ""}" style="--s:${size || 36}px;--h:${HUES[h % HUES.length]}">${esc(n[0].toUpperCase())}` +
      (u ? `<img src="${esc(small(u))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : "") + "</span>";
  }
  const coinHref = m => "#/coin/" + encodeURIComponent(m);
  // pump.fun-style pop-in: a coin that shows up after the first load pops in once (only in the render it first appears)
  const seenAt = new Map(); let seenReady = false;
  function pop(key) {
    if (!key) return "";
    const now = Date.now();
    if (!seenAt.has(key)) seenAt.set(key, seenReady ? now : 0);
    return seenReady && now - seenAt.get(key) < 1500 ? " pop" : "";
  }
  const ago = iso => { if (!iso) return ""; const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? m + "m" : Math.floor(m / 60) + "h"; };

  // ================= effects (all off under prefers-reduced-motion) =================
  // ticker: a number that changed since the last render rolls in and glows green/red
  const lastVal = new Map();
  function tick(key, v, fmt) {
    const prev = lastVal.get(key); lastVal.set(key, v);
    const dir = prev == null || v == null || prev === v || RM() ? "" : v > prev ? " up" : " down";
    return `<span class="tick${dir}">${esc(fmt(v))}</span>`;
  }
  function breathe(lc) {
    const b = document.getElementById("breath"); if (!b) return;
    if (!lc || RM()) { b.hidden = true; return; }
    b.hidden = false; b.className = "breath " + (lc.up ? "up" : "down");
    b.style.transform = `translate(${lc.x - lc.w / 2 + 16}px, ${lc.y}px)`; b.style.width = lc.w + "px"; b.style.height = lc.h + "px";
  }
  // one shared overlay canvas for bursts, confetti and coin rain; rAF only while something is alive
  const FX = { parts: [], cv: null, run: false };
  function fxCanvas() {
    if (!FX.cv) { FX.cv = document.createElement("canvas"); FX.cv.className = "confetti"; document.body.appendChild(FX.cv); }
    const dpr = window.devicePixelRatio || 1;
    if (FX.cv.width !== innerWidth * dpr) { FX.cv.width = innerWidth * dpr; FX.cv.height = innerHeight * dpr; }
    return FX.cv;
  }
  function fxLoop() {
    if (FX.run) return; FX.run = true;
    const cv = fxCanvas(), x = cv.getContext("2d"), dpr = window.devicePixelRatio || 1;
    const step = () => {
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, innerWidth, innerHeight);
      FX.parts = FX.parts.filter(p => p.life > 0);
      FX.parts.forEach(p => {
        p.vy += p.g; p.vx *= p.drag; p.vy *= p.drag; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= 1;
        x.save(); x.globalAlpha = Math.min(1, p.life / 30) * p.a; x.translate(p.x, p.y); x.rotate(p.r);
        if (p.kind === "coin") { const sx = Math.abs(Math.cos(p.r * 2)); x.scale(Math.max(.15, sx), 1);
          x.fillStyle = "#ffd60a"; x.beginPath(); x.arc(0, 0, p.s, 0, Math.PI * 2); x.fill();
          x.strokeStyle = "#b8860b"; x.lineWidth = 2; x.stroke(); x.fillStyle = "#8a6400"; x.font = `700 ${p.s}px -apple-system,sans-serif`;
          x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("$", 0, 1); }
        else if (p.kind === "dot") { x.fillStyle = p.c; x.shadowColor = p.c; x.shadowBlur = 8; x.beginPath(); x.arc(0, 0, p.s, 0, Math.PI * 2); x.fill(); }
        else { x.fillStyle = p.c; x.fillRect(-p.s, -p.s * .6, p.s * 2, p.s * 1.2); }
        x.restore();
      });
      if (FX.parts.length) requestAnimationFrame(step); else { x.clearRect(0, 0, innerWidth, innerHeight); FX.run = false; }
    };
    requestAnimationFrame(step);
  }
  const COLS = ["#00d35a", "#ffd60a", "#64d2ff", "#ff6b9a", "#ffffff", "#ff9f0a"];
  function burst(cx, cy, col, n) {            // a coin passed the Auditor / a new signal
    if (RM()) return;
    for (let i = 0; i < (n || 28); i++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 5;
      FX.parts.push({ kind: "dot", x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: .04, drag: .96, r: 0, vr: 0, s: 1.5 + Math.random() * 2.5, c: col || COLS[i % 4], a: 1, life: 50 + Math.random() * 30 }); }
    fxLoop();
  }
  function confetti() {                        // bigger confetti + coin rain on a profitable Sold
    if (RM()) return;
    const W = innerWidth, H = innerHeight;
    for (let i = 0; i < 160; i++) FX.parts.push({ kind: "rect", x: W / 2 + (Math.random() - .5) * 120, y: H * .38, vx: (Math.random() - .5) * 15, vy: -Math.random() * 14 - 4,
      g: .32, drag: .99, r: Math.random() * 3, vr: (Math.random() - .5) * .35, s: 3 + Math.random() * 3.5, c: COLS[i % COLS.length], a: 1, life: 150 + Math.random() * 40 });
    for (let i = 0; i < 26; i++) FX.parts.push({ kind: "coin", x: Math.random() * W, y: -20 - Math.random() * H * .6, vx: (Math.random() - .5) * 1.2, vy: 2 + Math.random() * 3,
      g: .08, drag: .995, r: Math.random() * 3, vr: .05 + Math.random() * .08, s: 9 + Math.random() * 5, a: 1, life: 190 });
    fxLoop();
    if (navigator.vibrate) try { navigator.vibrate([20, 40, 20]); } catch (e) {}
  }
  function stopShake() {                       // red shake on a stop-loss
    if (RM()) return;
    document.body.classList.remove("shake"); void document.body.offsetWidth; document.body.classList.add("shake");
    setTimeout(() => document.body.classList.remove("shake"), 700);
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {}
  }
  // new events since the last poll (never on the first load)
  const evSeen = { ready: false, rows: new Set(), aud: null, sig: null };
  function checkEvents() {
    const rows = (S.activity[0] && S.activity[0].rows) || [];
    const fresh = rows.filter(r => !evSeen.rows.has(r.id)); rows.forEach(r => evSeen.rows.add(r.id));
    const au = card("auditor"), ac = au && au.current, audKey = ac && /^\d+\/\d+ → Executor$/.test(ac.text || "") ? ac.mint : null;
    const ex = card("executor"), sigKey = ex && ex.last ? ex.last.mint + ex.last.status : null;
    if (evSeen.ready) {
      if (fresh.some(r => r.kind === "sold" && /^\+/.test(String(r.value || "")))) confetti();
      if (fresh.some(r => r.kind === "stopped")) stopShake();
      const W = innerWidth;
      if (audKey && audKey !== evSeen.aud) burst(W / 2, innerHeight * .45, "#00d35a", 34);
      if (sigKey && sigKey !== evSeen.sig) burst(W / 2, innerHeight * .45, "#64d2ff", 28);
    }
    evSeen.aud = audKey; evSeen.sig = sigKey; evSeen.ready = true;
  }
  // subtle drifting particle background: ~40 low-alpha dots, one rAF loop, paused while the tab is hidden
  (function particleBg() {
    if (RM()) return;
    const cv = document.createElement("canvas"); cv.className = "bgfx"; document.body.prepend(cv);
    const x = cv.getContext("2d"); let W, H, dpr, ps, raf = null;
    const size = () => { dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; };
    size(); addEventListener("resize", size);
    ps = Array.from({ length: 40 }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .15, vy: -.05 - Math.random() * .2,
      s: .6 + Math.random() * 1.6, a: .05 + Math.random() * .12, c: Math.random() < .5 ? "100,210,255" : Math.random() < .5 ? "0,211,90" : "255,255,255" }));
    const step = () => { x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      ps.forEach(p => { p.x += p.vx; p.y += p.vy; if (p.y < -5) { p.y = H + 5; p.x = Math.random() * W; } if (p.x < -5) p.x = W + 5; if (p.x > W + 5) p.x = -5;
        x.fillStyle = `rgba(${p.c},${p.a})`; x.beginPath(); x.arc(p.x, p.y, p.s, 0, 6.283); x.fill(); });
      raf = requestAnimationFrame(step); };
    const go = () => { if (raf == null && !document.hidden) raf = requestAnimationFrame(step); };
    document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = null; } else go(); });
    go();
  })();
  // ripple on taps (rows, cards, buttons, tabs)
  document.addEventListener("pointerdown", e => {
    if (RM()) return;
    const el = e.target.closest && e.target.closest("a.row, .acard, button, .cta, .tab, .feed .fr, .chip");
    if (!el) return;
    const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2, sp = document.createElement("span");
    sp.className = "ripple"; sp.style.width = sp.style.height = d + "px";
    sp.style.left = (e.clientX - r.left - d / 2) + "px"; sp.style.top = (e.clientY - r.top - d / 2) + "px";
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    el.style.overflow = "hidden"; el.appendChild(sp); setTimeout(() => sp.remove(), 600);
  }, { passive: true });

  function toast(t) { const el = document.getElementById("toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 1800); }

  // ---------- fetch ----------
  async function get(rel) {
    const sep = rel.includes("?") ? "&" : "?";
    const r = await fetch(BASE + rel + sep + "v=" + Date.now(), {
      cache: "no-store", headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
      signal: SHOT ? AbortSignal.timeout(8000) : undefined
    });
    if (r.status !== 200) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
    return r.json();
  }
  async function getOpt(rel, store, key) {           // per-coin files: a missing one is "not on the desk", not offline
    try { store[key] = await get(rel); delete S.missing[rel]; }
    catch (e) { if (e.status) S.missing[rel] = true; else throw e; }
  }
  async function loadRoute(changed) {
    const r = route(), ch = f => !changed || changed.includes(f);
    if (r.name === "coin" && r.arg && (ch(`coin/${r.arg}.json`) || !S.coin[r.arg] || S.coin[r.arg]._stub))
      await getOpt(`coin/${r.arg}.json`, S.coin, r.arg);
    if (r.name === "coin" && r.arg && S.coin[r.arg] && S.coin[r.arg].audit_chip && (ch(`audit/${r.arg}.json`) || !S.audit[r.arg])) await getOpt(`audit/${r.arg}.json`, S.audit, r.arg);
    if (r.name === "home") for (const o of openPositions()) if (ch(`coin/${o.row.mint}.json`) || !S.coin[o.row.mint]) await getOpt(`coin/${o.row.mint}.json`, S.coin, o.row.mint);
    if (r.name === "bot" && r.arg && S.bot) {
      const bp = (S.bot.book || S.bot.positions || []).find(x => String(x.id) === String(decodeURIComponent(r.arg)));
      if (bp && bp.mint && (ch(`coin/${bp.mint}.json`) || !S.coin[bp.mint])) await getOpt(`coin/${bp.mint}.json`, S.coin, bp.mint);
    }
    const am = r.name === "audit" ? (r.arg || auditMint()) : null;
    if (am && (ch(`audit/${am}.json`) || !S.audit[am])) await getOpt(`audit/${am}.json`, S.audit, am);
    if (r.name === "agents") for (const a of AGENTS) if (ch(`decisions/${a}.json`) || !S.decisions[a]) await getOpt(`decisions/${a}.json`, S.decisions, a);
    if (r.name === "report" && r.arg && /^\d{4}-\d{2}-\d{2}$/.test(r.arg) && (ch(`reports/${r.arg}.json`) || !S.report[r.arg]))
      await getOpt(`reports/${r.arg}.json`, S.report, r.arg);
    if (r.name === "scan" && r.arg && (ch(`scan/${r.arg}.json`) || !S.scan[r.arg]))
      await getOpt(`scan/${r.arg}.json`, S.scan, r.arg);
    if (r.name === "research" && !r.arg && (ch("research/_index.json") || !S.researchIdx)) {
      try { S.researchIdx = await get("research/_index.json"); } catch (e) { if (e.status) S.researchIdx = []; else throw e; }
    }
    if (r.name === "research" && r.arg && !S.research[r.arg] && !S.missing[`research/${r.arg}.json`])
      await getOpt(`research/${r.arg}.json`, S.research, r.arg);
    if ((r.name === "strategies" || r.name === "home" || r.name === "desk") && (ch("strategies.json") || !S.strategies)) {
      try { S.strategies = await get("strategies.json"); S.stratMissing = false; } catch (e) { if (e.status) S.stratMissing = true; else throw e; }
    }
    if (r.name === "desk" && (ch("desk.json") || !S.desk)) {
      try { S.desk = await get("desk.json"); S.deskMissing = false; } catch (e) { if (e.status) S.deskMissing = true; else throw e; }
    }
    if ((r.name === "bot" || S.book === "live_auto" || S.book === "paper_bot") && (ch("bot.json") || !S.bot)) {
      try { S.bot = await get("bot.json"); S.botMissing = false; } catch (e) { if (e.status) S.botMissing = true; else throw e; }
    }
  }
  function pollDelayS() { return document.hidden ? POLL_HIDDEN_S : POLL_VISIBLE_S; }
  let pollTimer = null, pollInFlight = false, pollAgain = false;
  function schedulePoll(ms) {
    clearTimeout(pollTimer);
    const delay = ms != null ? ms : pollDelayS() * 1000;
    S.next = Date.now() + delay;
    pollTimer = setTimeout(poll, delay);
  }
  function pollNow() { schedulePoll(0); }
  async function poll() {
    if (pollInFlight) { pollAgain = true; return; }
    pollInFlight = true;
    let changedSomething = false;
    try {
      const st = await get("state.json");
      const first = !S.state;
      const changed = first ? null : (st.seq !== S.state.seq ? (st.changed || []) : []);
      if (first || changed.length || st.seq !== S.state.seq) {
        const need = f => first || changed.includes(f);
        const [chart, account, act, reps] = await Promise.all([
          need("chart.json") || !S.chart ? get("chart.json") : S.chart,
          need("account.json") || !S.account ? get("account.json") : S.account,
          need("activity.json") || !S.activity.length ? get("activity.json") : S.activity[0],
          need("reports/index.json") || S.reports == null
            ? get("reports/index.json").catch(e => { if (e.status) return S.reports || { reports: [] }; throw e; })
            : S.reports]);
        const rt = route();
        const wantBot = !!(S.bot) || rt.name === "bot" || S.book === "live_auto" || S.book === "paper_bot";
        const wantDesk = !!(S.desk) || rt.name === "desk";
        const wantStrat = !!(S.strategies) || rt.name === "strategies" || rt.name === "home" || rt.name === "desk";
        if (wantBot && (first || need("bot.json") || !S.bot)) {
          try { S.bot = await get("bot.json"); S.botMissing = false; } catch (e) { if (e.status) S.botMissing = true; else throw e; }
        }
        if (first || need("attention.json") || S.attention === undefined) {
          try { S.attention = await get("attention.json"); } catch (e) { if (e.status) S.attention = null; else throw e; }
        }
        if (first || need("watch.json") || S.watch === undefined) {   // v84: coins smart entry is watching
          try { S.watch = await get("watch.json"); } catch (e) { if (e.status) S.watch = null; else throw e; }
        }
        if (wantDesk && (first || need("desk.json") || !S.desk)) {
          try { S.desk = await get("desk.json"); S.deskMissing = false; } catch (e) { if (e.status) S.deskMissing = true; else throw e; }
        }
        if (wantStrat && (first || need("strategies.json") || !S.strategies)) {
          try { S.strategies = await get("strategies.json"); S.stratMissing = false; } catch (e) { if (e.status) S.stratMissing = true; else throw e; }
        }
        S.chart = chart; S.account = account;
        if (S.activity[0] !== act) S.activity = [act];
        S.reports = reps;
        S.state = st; changedSomething = true;
        checkEvents();
        await loadRoute(first ? null : changed);
      }
      if (!S.bot && !S.botMissing && (route().name === "bot" || S.book === "live_auto" || S.book === "paper_bot")) {
        try { S.bot = await get("bot.json"); S.botMissing = false; changedSomething = true; }
        catch (e) { if (e.status) S.botMissing = true; else throw e; }
      }
      if (S.err) changedSomething = true;
      S.err = false; S.lastGood = new Date(); S.backoff = pollDelayS();
    } catch (e) {
      if (!S.err) changedSomething = true;
      S.err = true; S.backoff = Math.min((S.backoff || pollDelayS()) * 2, MAX_BACKOFF);
    }
    try { if (changedSomething) render(); }
    catch (e) { console.error("render failed", e); S.err = true; document.documentElement.dataset.shotErr = String(e && e.message || e); }
    pollInFlight = false;
    if (SHOT) {
      document.documentElement.dataset.shot = S.err ? "err" : "ready";
      return;
    }
    if (pollAgain) { pollAgain = false; schedulePoll(0); }
    else schedulePoll(S.err ? S.backoff * 1000 : pollDelayS() * 1000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollNow(); });
  window.addEventListener("focus", () => pollNow());
  function tickOffline() {
    if (!S.err) { offline.hidden = true; return; }
    const n = Math.max(0, Math.ceil((S.next - Date.now()) / 1000));
    offline.hidden = false;
    offline.textContent = `Desk offline · retrying in ${n}s · last update ${S.lastGood ? S.lastGood.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "never"}`;
  }
  if (!SHOT) setInterval(tickOffline, 1000);

  // ---------- odometer: each changed digit rolls 600ms ease-out, 30ms stagger right to left ----------
  function odometer(text) {
    const prev = odoPrev; odoPrev = text;
    const chars = text.split(""), pchars = (prev || text).padStart(text.length, " ").slice(-text.length).split("");
    const roll = !RM() && prev && prev !== text;
    let html = "", k = 0;
    for (let i = chars.length - 1; i >= 0; i--) {
      const c = chars[i];
      if (!/\d/.test(c)) { html = `<span class="fixed">${esc(c)}</span>` + html; continue; }
      const from = /\d/.test(pchars[i]) ? +pchars[i] : 0, to = +c, changed = roll && from !== to;
      const delay = changed ? (k++) * 30 : 0;
      html = `<span class="col"><span class="strip" data-to="${to}" style="transform:translateY(-${(changed ? from : to) * 1.05}em);transition-delay:${delay}ms">` +
        "0123456789".split("").map(d => `<span>${d}</span>`).join("") + "</span></span>" + html;
    }
    return { html, roll };
  }
  function runOdometer() {
    requestAnimationFrame(() => requestAnimationFrame(() =>
      view.querySelectorAll(".odo .strip").forEach(s => s.style.transform = `translateY(-${(+s.dataset.to) * 1.05}em)`)));
  }

  // ---------- shared pieces ----------
  function navbar(extra) {
    const handle = null;
    const unread = unreadCount() > 0;
    return `<div class="navbar">
      <a class="iconbtn" href="#/account" aria-label="Account"><span class="avatar">${esc((handle || "G")[0].toUpperCase())}</span></a>
      <a class="title" href="#/agents">MoonDesk&nbsp;<span class="ter">›</span></a>
      <button class="iconbtn" id="searchbtn" aria-label="Search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></button>
      <a class="iconbtn" href="#/activity" aria-label="Notifications"><svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>${unread ? '<i class="dot"></i>' : ""}</a>
    </div>${extra || ""}`;
  }
  function backbar(label, href) {
    const fallback = href || "#/home";
    return `<div class="navbar"><a class="back" href="${esc(fallback)}" data-back="1">‹ ${esc(label || "Back")}</a><span class="title"></span>
      ${S.state && S.state.paper ? '<span class="pill paper">PAPER</span>' : ""}</div>`;
  }
  function unreadCount() {
    const rows = (S.activity[0] && S.activity[0].rows) || [];
    const seen = localStorage.getItem("desk.seen") || "";
    return rows.filter(r => ["bought", "sold", "stopped"].includes(r.kind) && r.ts > seen).length;
  }
  function actRow(r) {
    const ic = { bought: "B", sold: "S", stopped: "!", rejected: "×" }[r.kind] || "•";
    const href = r.mint ? (r.opens === "coin" ? `#/coin/${encodeURIComponent(r.mint)}` : `#/audit/${encodeURIComponent(r.mint)}`) : null;
    const v = esc(r.value || "");
    const vcls = r.kind === "sold" ? (String(r.value).startsWith("-") ? "red" : "green") : r.kind === "stopped" ? "red" : r.kind === "rejected" ? "ter" : "";
    const name = (r.title || "").replace(/^(Bought|Sold|Stopped|Rejected) /, "");
    const icon = r.mint ? `<span class="lgw">${logo(name, r.logo, 36)}<span class="badge ${r.kind}">${ic}</span></span>` : `<span class="ic ${r.kind}">${ic}</span>`;
    const inner = `${icon}<span class="main"><div class="t">${esc(r.title)}</div><div class="s">${esc(r.subtitle)}</div></span><span class="v ${vcls}">${v}</span>`;
    const pc = pop("a" + r.id);
    return href ? `<a class="row${pc}" href="${href}">${inner}</a>` : `<div class="row${pc}">${inner}</div>`;
  }
  function statusDot(a) { return `<i class="sd ${esc(a.status)}"></i>`; }

  // ---------- agent cards ----------
  function agentCard(a) {
    const head = `<div class="ah">${statusDot(a)}<span class="${COLOR[a.name] || ""}">${esc(agentTitle(a))}</span><span class="ter" style="margin-left:auto;font-weight:400">${a.paused ? "paused" : esc(a.status)}</span></div>`;
    if (a.name === "scanner") {
      const feed = (a.feed || []).slice(0, 5).map(f => f.verdict === "kill"
        ? `<a class="fr killed${pop("f" + f.mint)}" href="${coinHref(f.mint)}">${logo(f.name, f.logo, 20)}<span class="n">${esc(f.name)}</span><span class="r">${esc(f.reason)}</span></a>`
        : `<a class="fr${pop("f" + f.mint)}" href="${coinHref(f.mint)}">${logo(f.name, f.logo, 20)}<span class="n">${esc(f.name)} · liq ${kfmt(f.liquidityUsd)}</span><span class="cyan">→ auditor</span></a>`).join("");
      return `<div class="acard">${head}<div class="stat">${numOrDash(a.pools)} pools</div>
        ${feed ? `<div class="feed">${feed}</div>` : `<div class="sub">Listening for graduations</div>`}</div>`;
    }
    if (a.name === "auditor") {
      const c = a.current;
      const strips = (c ? c.strips : Array(8).fill(null)).map(p => `<i class="${p === true ? "ok" : p === false ? "bad" : ""}"></i>`).join("");
      const txt = c ? (/^\d+\/\d+ → Executor$/.test(c.text || "") ? `<span class="green">${esc(c.text)}</span>` : c.text === "taking apart..." ? `<span class="cyan">taking apart...</span>` : `<span class="red">${esc(c.text)}</span>`) : `<span class="sec">No coin taken apart yet</span>`;
      return `<a class="acard" href="#/audit${c ? "/" + encodeURIComponent(c.mint) : ""}">${head}<div class="stat">${numOrDash(a.taken_apart)} taken apart</div>
        <div class="sub cl">${c ? logo(c.name, c.logo, 18) + " " + esc(c.name) : ""}</div><div class="strips">${strips}</div>
        <div class="foot"><span>${txt}</span><span class="sec" style="margin-left:auto">${numOrDash(a.rejected)} rejected</span></div></a>`;
    }
    if (a.name === "analyst") {
      const l = a.last;
      return `<div class="acard">${head}<div class="stat">Scoring</div>
        <div class="ringwrap"><canvas class="ring" data-score="${l && l.score != null ? l.score : ""}" data-th="${a.min_score}"></canvas>
        <div><div>${l ? `<a href="${coinHref(l.mint)}" class="cl">${logo(l.name, l.logo, 20)} ${esc(l.name)}</a>` : "—"}</div><div class="sub">${l ? (l.passed ? '<span class="green">passed</span>' : esc(l.reason || "rejected")) : "No coin scored yet"}</div>
        <div class="sub">${numOrDash(a.scored)} scored · ${a.mode === "rules" ? "rules" : (a.mode ? esc(a.mode) : "—")}</div></div></div></div>`;
    }
    if (a.name === "executor") {
      const l = a.last;
      const filled = l && l.filled;
      return `<div class="acard">${head}<div class="stat">${numOrDash(a.trades)} trades</div>
        <div class="sub">${l && l.sizeUsd != null ? money(l.sizeUsd) : "—"} · ${a.stack_pct == null ? "—" : a.stack_pct + "% of stack"}</div>
        <div class="bar"><i id="execbar" style="width:${filled ? 100 : 0}%"></i></div>
        <div class="foot"><span id="exectxt" class="${filled ? "green" : "sec"}">${l ? (filled ? "✓ Filled " + money(l.sizeUsd) : (l.status === "sent" ? "Ticket " + money(l.sizeUsd) : esc(l.status))) : "No signal yet"}</span>
        <span class="sec" style="margin-left:auto">${l ? `<a href="${coinHref(l.mint)}" class="cl">${logo(l.name, l.logo, 18)} ${esc(l.name)}</a>` : ""}</span></div></div>`;
    }
    if (a.name !== "risk" && !a.pills) {
      return `<div class="acard">${head}</div>`;
    }
    const pills = (a.pills && (a.pills.stop || a.pills.trail))
      ? `<span class="pill mono redp">${esc(a.pills.stop || "")}</span><span class="pill mono greenp">${esc(a.pills.trail || "")}</span>`
      : "";
    return `<div class="acard">${head}<div class="stat">${a.guarding ? "Guarding" : "Idle"}</div>
      <div class="sub">${a.guarding ? a.guarding + " open" : "Nothing open"}${a.last_exit ? " · last exit " + esc(a.last_exit) : ""}</div>
      ${pills ? `<div class="foot">${pills}</div>` : ""}</div>`;
  }
  function afterCards() {
    if (window.DeskChart) view.querySelectorAll("canvas.ring").forEach(c => DeskChart.ring(c, c.dataset.score === "" ? null : +c.dataset.score, +c.dataset.th));
    const ex = card("executor"), l = ex && ex.last;
    const key = l ? l.mint + l.status : null;
    if (l && l.filled && execAnim !== null && execAnim !== key && !RM()) {   // a new fill: bar runs 1.2s
      const bar = document.getElementById("execbar"), txt = document.getElementById("exectxt");
      if (bar) { bar.style.transition = "none"; bar.style.width = "0%"; txt.textContent = "Executing... 0%"; txt.className = "sec";
        requestAnimationFrame(() => { bar.style.transition = ""; bar.style.width = "100%"; });
        const t0 = performance.now(); const step = t => { const p = Math.min(1, (t - t0) / 1200);
          txt.textContent = p < 1 ? `Executing... ${Math.round(p * 100)}%` : ("✓ Filled" + (l.sizeUsd != null ? " " + money(l.sizeUsd) : "")); if (p >= 1) txt.className = "green"; else requestAnimationFrame(step); };
        requestAnimationFrame(step); }
    }
    execAnim = key;
  }

  // ---------- screens ----------
  function loadingHome() {
    return navbar() + `<div class="gut">${sk(70, "70%", "margin-top:8px")}${sk(20, "40%", "margin-top:10px")}</div>
      <div class="gut" style="margin-top:16px">${sk(220)}</div><div class="gut" style="margin-top:28px">${sk(24, "50%")}</div>
      <div class="carousel" style="margin-top:12px"><div class="acard sk"></div></div>
      <div class="gut" style="margin-top:28px">${sk(300)}</div>`;
  }

  function logoFor(mint) {
    if (!mint) return null;
    const c = S.coin[mint];
    if (c && c.logo) return c.logo;
    if (DS_INFO[mint] && DS_INFO[mint].logo) return DS_INFO[mint].logo;
    if (S.bot) {
      for (const p of (S.bot.book || S.bot.positions || [])) if (p.mint === mint && p.logo) return p.logo;
      for (const tr of S.bot.trades || []) if (tr.mint === mint && tr.logo) return tr.logo;
    }
    for (const page of S.activity || []) {
      for (const r of page.rows || []) if (r.mint === mint && r.logo) return r.logo;
    }
    for (const n of (S.state && S.state.new_coins) || []) if (n.mint === mint && n.logo) return n.logo;
    // owner-t478u: do not fall back to dd.dexscreener.com/ds-data/tokens/...png — most
    // new pump coins have no Dex profile, the 404 just flashes a letter.
    const hit = DS_INFO[mint];
    if (hit && hit.logo) return hit.logo;
    return null;
  }
  function markName(m) {
    const c = m.mint && S.coin[m.mint];
    if (c && c.name) return c.name;
    if (m.kind === "bought" && m.text) return String(m.text).replace(/^Bought /, "");
    for (const page of S.activity || []) {
      for (const r of page.rows || []) {
        if (r.mint === m.mint && r.title) return String(r.title).replace(/^(Bought|Sold|Stopped|Rejected) /, "");
      }
    }
    return m.mint ? String(m.mint).slice(0, 2) : "?";
  }
  function trimSol(n) {
    return Number(n).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  }
  function markBuyLabel(m) {
    const size = (m.sizeSol != null && isFinite(m.sizeSol) && Math.abs(m.sizeSol) >= 5e-7) ? Number(m.sizeSol) : null;
    const eur = (m.sizeUsd != null && isFinite(m.sizeUsd) && hasEur()) ? usdToEur(m.sizeUsd)
      : solToEur(size, m.solUsd);
    if (eur != null && isFinite(eur)) return "Buy €" + Math.abs(eur).toFixed(2);
    if (m.sizeUsd != null && isFinite(m.sizeUsd)) return "Buy US$" + Number(m.sizeUsd).toFixed(2);
    if (size != null) return "Buy " + trimSol(size) + " SOL";
    return "Buy";
  }
  function markSellLabel(m) {
    const pnlEur = (m.pnlUsd != null && isFinite(m.pnlUsd) && hasEur()) ? usdToEur(m.pnlUsd)
      : solToEur(m.pnlSol, m.solUsd);
    if (pnlEur != null && isFinite(pnlEur)) return (pnlEur >= 0 ? "+" : "-") + "€" + Math.abs(pnlEur).toFixed(2);
    if (m.pnlUsd != null && isFinite(m.pnlUsd)) return (m.pnlUsd >= 0 ? "+" : "-") + "US$" + Math.abs(m.pnlUsd).toFixed(2);
    if (m.pnlSol != null && isFinite(m.pnlSol)) return (m.pnlSol >= 0 ? "+" : "") + trimSol(m.pnlSol) + " SOL";
    return m.text || (m.kind === "stopped" ? "Stop" : "Sell");
  }
  function enrichMarks(list) {
    return (list || []).map(m => {
      if ((m.kind || "") === "topup") {
        const eur = (m.eur != null && isFinite(m.eur)) ? Number(m.eur) : null;
        const label = m.label || (eur != null ? "€" + eur.toFixed(2) : "Top up");
        return { ...m, kind: "topup", color: m.color || "gold", label, name: "Top up", logo: null };
      }
      const kind = m.kind || (/^Bought /i.test(m.text || "") ? "bought" : (m.color === "red" ? "stopped" : "sold"));
      const label = m.label || (kind === "bought" ? markBuyLabel(m) : markSellLabel({ ...m, kind }));
      return { ...m, kind, label, name: markName({ ...m, kind }), logo: logoFor(m.mint) };
    });
  }
  function paintChartMarks(canvas, items) {
    const wrap = canvas && canvas.parentNode;
    if (!wrap) return;
    let layer = wrap.querySelector(".chartmarks");
    if (!layer) { layer = document.createElement("div"); layer.className = "chartmarks"; wrap.appendChild(layer); }
    layer.innerHTML = (items || []).map(it => {
      const href = it.mint ? coinHref(it.mint) : "";
      const title = it.text || it.label || "";
      const col = it.color || (it.kind === "topup" ? "gold" : it.kind === "bought" ? "blue" : it.kind === "stopped" ? "red" : "green");
      const inner = `${it.kind === "topup" ? "" : logo(it.name, it.logo, 16)}<span>${esc(it.label)}</span>`;
      const st = `style="left:${it.x}px;top:${it.y}px;width:${it.w}px" title="${esc(title)}" aria-label="${esc(title)}"`;
      return href
        ? `<a class="cmark ${esc(col)}" href="${href}" ${st}>${inner}</a>`
        : `<span class="cmark ${esc(col)}" ${st}>${inner}</span>`;
    }).join("");
  }

  function mixBookKey(book) {
    if (book === "misses") return (S.state && S.state.paper) ? "PAPER" : "LIVE";
    if (book === "live_auto" || book === "paper_bot" || book === "PAPER" || book === "LIVE") return book;
    return "PAPER";
  }
  function mixCards(book) {
    const mix = (S.state && S.state.mix) || {};
    book = mixBookKey(book || activeBook());
    const snap = (mix.books && mix.books[book]) || {};
    return snap.cards || [];
  }
  const STRAT_LABEL = {sniper:"Sniper", whale:"Whale", momentum:"Momentum", dip:"Dip",
    snipe:"Snipe", early:"Early", brain:"Brain", copy:"Copy", scan:"Scan", manual:"Scan", "manual pick":"Scan"};
  function stratLabel(s) {
    if (s == null) return "";
    const k = String(s).trim();
    if (!k) return "";
    return STRAT_LABEL[k] || STRAT_LABEL[k.toLowerCase()] || k;
  }
  function stratPill(s) {
    const lab = stratLabel(s);
    return lab ? ` <span class="pill stratp">${esc(lab)}</span>` : "";
  }
  function bookStratId(book) {
    if (book === "live_auto") return "live_auto";
    if (book === "paper_bot") return "paper_bot";
    if (book === "PAPER") return "desk_paper";
    return null;
  }
  function activeStratChips(book) {
    const id = bookStratId(book);
    const books = (S.strategies && S.strategies.books) || [];
    const b = id && books.find(x => x.id === id);
    const on = b ? (b.strategies || []).filter(s => s && s.enabled) : [];
    if (!on.length) return "";
    const chips = on.map(s => `<span class="pill stratp">${esc(s.label || stratLabel(s.id) || s.id)}</span>`).join("");
    return `<div class="buylines"><span class="s ter">Buying with</span>${chips}</div>`;
  }
  const MIX_ICON = {
    sniper: '<svg viewBox="0 0 24 24" class="mixico"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
    whale: '<svg viewBox="0 0 24 24" class="mixico"><path d="M3 14c2-6 7-8 11-7 3 .6 5 3 6 5 2 0 3 2 2 3h-3c-1 3-4 5-8 5-4 0-7-2-8-6z"/><circle cx="8" cy="12" r="1.2"/></svg>',
    momentum: '<svg viewBox="0 0 24 24" class="mixico"><path d="M4 16l5-5 4 3 7-8"/><path d="M14 6h6v6"/></svg>',
    dip: '<svg viewBox="0 0 24 24" class="mixico"><path d="M3 8c4 0 5 10 9 10s5-10 9-10"/><path d="M12 18v4M9 20h6"/></svg>'
  };
  function mixSpark(pts, w, h) {
    if (!pts || pts.length < 2) return "";
    const vs = pts.map(p => Number(p.v)).filter(v => isFinite(v));
    if (vs.length < 2) return "";
    const mn = Math.min(...vs), mx = Math.max(...vs), span = mx - mn || 1;
    const step = (w - 2) / (vs.length - 1);
    const d = vs.map((v, i) => `${i === 0 ? "M" : "L"}${(1 + i * step).toFixed(1)},${(h - 1 - (v - mn) / span * (h - 2)).toFixed(1)}`).join(" ");
    const up = vs[vs.length - 1] >= vs[0];
    return `<svg class="mixspark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="${up ? "var(--green)" : "var(--red)"}" stroke-width="1.5"/></svg>`;
  }
  function mixCard(c, opts) {
    opts = opts || {};
    const href = c.coin && opts.bot && c.coin.id ? ("#/bot/" + encodeURIComponent(c.coin.id))
      : (c.coin && c.coin.mint ? coinHref(c.coin.mint) : null);
    const open = !!(c.coin && c.coin.open && c.coin.status !== "closed");
    const pill = (open && c.pnl_pct != null) ? `<span class="cpill ${c.pnl_pct >= 0 ? "up" : "down"}">${sgn(c.pnl_pct, 1)}</span>` : "";
    const sold = (!open && c.coin) ? `<span class="mixsold ${(c.pnl_usd || 0) >= 0 ? "green" : "red"}">sold${c.pnl_pct != null ? " · " + sgn(c.pnl_pct, 2) : ""}${c.pnl_usd != null ? " · " + moneyS(c.pnl_usd) : ""}</span>` : "";
    const coin = c.coin
      ? `${logo(c.coin.name || c.coin.mint, c.coin.logo, 22)}<span class="mixticker">${esc(c.coin.name)}</span>${pill}${sold}`
      : `<span class="ter">no fill yet</span>`;
    const st = c.status === "feed_down" ? "feed_down" : c.status === "unavailable" ? "unavailable" : c.status === "active" ? "active" : "idle";
    const scan = st === "feed_down" ? (c.note || "Feed down")
      : c.available ? `Scanning ${c.scanning || 0} pair${c.scanning === 1 ? "" : "s"}`
      : (c.note || "Unavailable");
    const pnl = c.pnl_usd == null ? "—" : money(c.pnl_usd);
    const inner = `<div class="mixhead">${MIX_ICON[c.id] || ""}<div class="mixtit"><div class="t">${esc(c.name)}</div><div class="s wrap">${esc(c.subtitle)}</div></div></div>
      <div class="mixscan"><i class="live ${st === "active" ? "running" : (st === "unavailable" || st === "feed_down") ? "paused" : ""}"></i><span class="s wrap">${esc(scan)}</span><span class="mixst ${st}">${esc(st === "feed_down" ? "feed down" : st)}</span></div>
      <div class="mixcoin">${coin}</div>
      <div class="mixchart">${mixSpark(c.chart, 140, 36) || '<span class="ter">—</span>'}</div>
      <div class="mixfoot"><span>${c.wins || 0}W · ${c.losses || 0}L</span><span class="${(c.pnl_usd || 0) >= 0 ? "green" : "red"}">${esc(pnl)}</span></div>`;
    return href ? `<a class="mixcard glass" href="${href}">${inner}</a>` : `<div class="mixcard glass">${inner}</div>`;
  }

  const SOL_CA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const EVM_CA = /^0x[0-9a-fA-F]{40}$/;
  function parseCa(raw) {
    const s = (raw || "").trim();
    if (!s) return null;
    const m = s.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/) || s.match(/0x[0-9a-fA-F]{40}/);
    if (!m) return null;
    const ca = m[0];
    return (SOL_CA.test(ca) || EVM_CA.test(ca)) ? ca : null;
  }
  // Buy size for a scan, as % of balance (1-100). Empty = the bot's normal size (executor.stack_pct).
  function parsePct(raw) {
    const s = String(raw == null ? "" : raw).trim().replace(/\s+/g, "").replace(/%$/, "").replace(",", ".");
    if (!s) return { pct: null };
    if (!/^\d+(\.\d+)?$/.test(s)) return { err: "Size must be a number like 10 or 10%" };
    const v = Math.round(+s * 10) / 10;
    if (!(v >= 1 && v <= 100)) return { err: "Size must be between 1% and 100% of balance" };
    return { pct: v };
  }
  const pctTxt = v => (+v).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%";
  const pctPayload = v => { const w = Math.trunc(v), d = Math.round((v - w) * 10); return w + (d ? "p" + d : ""); };
  function scanTargetBook() {
    const b = S.scanBook || activeBook();
    if (b === "PAPER" || b === "misses") return "paper";
    return "live";
  }
  function setScanBook(book) {
    S.scanBook = book;
    try { sessionStorage.setItem("desk.scanbook", book); } catch (e) {}
  }
  function scanStartPayload(mint, sizePct) {
    const bookBit = scanTargetBook() === "paper" ? "_paper" : "";
    const sizeBit = sizePct != null ? "_" + pctPayload(sizePct) : "";
    return "scan_" + mint + bookBit + sizeBit;
  }
  function scanPctFor(mint) {
    S.scanPct = S.scanPct || {};
    if (S.scanPct[mint] === undefined) { try { const v = sessionStorage.getItem("desk.scanpct." + mint); S.scanPct[mint] = v ? +v : null; } catch (e) { S.scanPct[mint] = null; } }
    return S.scanPct[mint];
  }
  function setScanPct(mint, v) {
    S.scanPct = S.scanPct || {}; S.scanPct[mint] = v;
    try { if (v == null) sessionStorage.removeItem("desk.scanpct." + mint); else sessionStorage.setItem("desk.scanpct." + mint, String(v)); } catch (e) {}
  }
  function scanSizeLine(mint) {
    const v = scanPctFor(mint);
    const of = scanTargetBook() === "paper" ? " of the paper stack" : " of the bot wallet";
    return `<div class="s scansize ${v != null ? "green" : "sec"}">Buy size: ${v != null ? esc(pctTxt(v)) + of : "bot default"}</div>`;
  }
  function scanFormHtml(mint) {
    const pv = mint ? scanPctFor(mint) : null;
    return `<form id="scanform" class="scanform" action="#/scan" method="get">
          <input id="scanin" name="ca" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste mint or CA" value="${esc(mint || "")}">
          <input id="scanpct" name="pct" type="text" inputmode="decimal" autocomplete="off" maxlength="6" placeholder="% bal" aria-label="Buy size, % of balance" value="${pv == null ? "" : esc(String(pv))}">
          <button type="submit" class="mbtn" id="scanbtn">Scan</button>
        </form>`;
  }
  function bindScanForm() {
    const form = document.getElementById("scanform");
    if (!form) return;
    form.onsubmit = e => {
      e.preventDefault();
      const ca = parseCa((document.getElementById("scanin") || {}).value);
      if (!ca) { toast("Paste a mint or contract address"); return; }
      const pp = parsePct((document.getElementById("scanpct") || {}).value);
      if (pp.err) { toast(pp.err); return; }
      setScanPct(ca, pp.pct);
      setScanBook(activeBook());
      const target = "#/scan/" + encodeURIComponent(ca);
      if (route().name === "scan" && decodeURIComponent(route().arg || "") === ca) { render(); startScanPoll(ca); }
      else go(target);
    };
  }
  function scanScreen(arg) {
    const mint = arg || "";
    const form = `<div class="scanbox glass" style="margin:16px var(--g,16px)">
        <div class="sh" style="margin:0 0 8px;padding:0"><h2>Scan a coin</h2></div>
        ${scanFormHtml(mint)}
        <div class="s sec" style="margin-top:8px">${scanTargetBook() === "paper"
          ? "Full audit + score. If green it watches the coin and buys a dip, or skips after a timeout (manual pick). Optional size: % of the paper stack (1-100)."
          : "Full audit + score. If green it watches the coin and buys a dip from the LIVE bot wallet, or skips after a timeout (manual pick). Optional size: % of the bot wallet (1-100)."}</div>
        ${mint ? scanSizeLine(mint) : ""}
      </div>`;
    if (!mint) {
      return { html: backbar("Scan", "#/home") + form, after() { bindScanForm(); const i = document.getElementById("scanin"); if (i) i.focus(); } };
    }
    const a = S.scan[mint];
    const missing = S.missing[`scan/${mint}.json`];
    const link = a && safeUrl(a.link);
    const sizePct = scanPctFor(mint);
    const start = tgLink(scanStartPayload(mint, sizePct)) || tgLink(scanStartPayload(mint, null));
    if (!a && missing) {
      const html = backbar("Scan", "#/home") + form +
        `<div class="card gut" style="margin-top:16px"><div class="vt">Waiting for the desk</div>
         <div class="vs">${scanTargetBook() === "paper"
           ? "Scanning on the desk. If every hard check passes, the paper desk buys it with the paper stack (manual pick)."
           : "Scanning on the desk. If every hard check passes, the LIVE auto bot buys it from the bot wallet (manual pick)."}</div>
         ${start ? `<a class="cta" href="${esc(start)}" target="_blank" rel="noopener">Scan now in Telegram</a>` : ""}
         ${link ? `<a class="cta" style="margin-top:8px" href="${esc(link)}" target="_blank" rel="noopener">Open</a>` : ""}
        </div>`;
      return { html, after() { bindScanForm(); startScanPoll(mint); } };
    }
    if (!a) {
      return { html: backbar("Scan", "#/home") + form + `<div class="gut">${sk(34, "60%")}${sk(180, null, "margin-top:12px")}</div>`,
        after() { bindScanForm(); startScanPoll(mint); } };
    }
    const mark = { true: "✓", false: "✗", null: "·" };
    const layers = a.layers || [];
    const rows = layers.map(l => {
      const ok = l.pass;
      const cls = ok === true ? "" : (ok === false ? "red" : "nc");
      return `<div class="lrow"><span>${esc(String(l.n))} · ${esc(l.name || "")}</span><span class="lv ${cls}">${esc(mark[ok] + " " + (l.value || "—"))}</span></div>`;
    }).join("");
    const n = layers.length, reds = layers.filter(l => l.pass === false).length;
    const head = a.passed
      ? `<div class="vt green">Auditor ${n - reds}/${n} passed</div>`
      : `<div class="vt red">Auditor red: ${esc(a.reason || "red")}</div>`;
    const sc = a.score || {};
    let scoreLine = "Score unavailable";
    if (sc.score != null) {
      scoreLine = "Score " + sc.score + " · " + (sc.passed ? "pass" : "fail") + (sc.failed && sc.failed.length ? " · " + sc.failed.join(", ") : "");
    } else if (sc.failed && sc.failed.length) {
      scoreLine = "Score unavailable · " + sc.failed.join(", ");
    }
    const buy = a.buy || {};
    const buyText = buy.line || (buy.status === "pending" ? "Buy pending…" : (buy.ok ? "Bought" : ("Not bought: " + (buy.reason || (S.scanErr && S.scanErr[mint]) || "waiting"))));
    const html = backbar("Scan", "#/home") + form +
      `<div class="coinhead"><div class="cname">${logo(a.name || mint, null, 36)}<span>${esc(a.name || shortAddr(mint))}</span></div></div>
       <div class="verdict">${head}<div class="vs">${esc(scoreLine)}</div>
         <div class="s sec">${esc(buyText)}</div></div>
       <div class="list" id="lrows">${rows}</div>
       <div class="spacer"></div>
       ${link ? `<a class="cta" href="${esc(link)}" target="_blank" rel="noopener">Open</a>` : ""}
       ${link ? `<a class="cta" style="margin-top:8px;opacity:.9" href="${esc(link)}" target="_blank" rel="noopener">Open</a>` : ""}`;
    return { html, after() { bindScanForm(); startScanPoll(mint); } };
  }
  // 2026-11-19 owner Hold: the same signed-upload request path as the Scan box, with an action.
  async function deskRequest(body) {
    let tok = null;
    try { tok = localStorage.getItem("desk.t"); } catch (e) { tok = null; }
    if (!tok || !BASE) throw new Error("token");
    const hex = await scanAuthHex(tok);
    const r = await fetch(BASE + "_auth/" + hex + ".json", { cache: "no-store" });
    if (!r.ok) throw new Error("auth");
    const j = await r.json();
    if (!j || !j.put) throw new Error("auth");
    const put = await fetch(j.put, { method: "PUT", headers: { "Content-Type": "application/json", "x-upsert": "true" },
      body: JSON.stringify(Object.assign({ ts: Date.now() }, body)) });
    if (!put.ok) throw new Error("put");
  }
  const HOLD_BUSY = {};
  const holdBusy = id => HOLD_BUSY[id] && Date.now() - HOLD_BUSY[id] < 15000;
  async function toggleHold(id, on) {
    if (holdBusy(id)) return;
    HOLD_BUSY[id] = Date.now(); render();
    try {
      await deskRequest({ action: on ? "hold" : "release", id: +id });
      toast(on ? "Hold sent · the bot stops automatic sells" : "Release sent · exits back on");
      setTimeout(pollNow, 2500); setTimeout(pollNow, 5000);
    } catch (e) {
      delete HOLD_BUSY[id];
      const l = tgLink((on ? "bothold_" : "botrelease_") + id);
      toast("Opening Telegram to " + (on ? "hold" : "release"));
      if (l) window.open(l, "_blank", "noopener");
    }
    setTimeout(() => { delete HOLD_BUSY[id]; render(); }, 15000);
    render();
  }
  function exitPlanText(x) {
    if (!x || !x.v2) return "";
    return `Exit plan: sell ${x.tp_sell_pct}% at ${x.tp_multiple}x, then the rest trails ${x.runner_trail_pct}% below its peak (stop moves to entry) and everything sells at ${x.moon_multiple}x. Stop -${x.stop_pct}%.` +
      (x.exhaust_enabled ? " Sells all early if buyers dry up and the price keeps bleeding." : "");
  }
  async function scanAuthHex(tok) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(tok), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, enc.encode("scan-api"));
    return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  const requestedScan = {};
  async function requestScan(mint) {
    const pct = scanPctFor(mint);
    const book = scanTargetBook();
    const rk = mint + "|" + (pct == null ? "" : pct) + "|" + book;
    if (!mint || requestedScan[rk] === "ok" || requestedScan[rk] === "ing") return;
    requestedScan[rk] = "ing";
    let tok = null;
    try { tok = localStorage.getItem("desk.t"); } catch (e) { tok = null; }
    if (!tok || !BASE) {
      requestedScan[rk] = 0;
      S.scanErr = S.scanErr || {};
      S.scanErr[mint] = "Open the latest Status link from Telegram so this app can buy.";
      return;
    }
    try {
      const hex = await scanAuthHex(tok);
      const r = await fetch(BASE + "_auth/" + hex + ".json", { cache: "no-store" });
      if (!r.ok) throw new Error("auth");
      const j = await r.json();
      if (!j || !j.put) throw new Error("auth");
      const put = await fetch(j.put, { method: "PUT", headers: { "Content-Type": "application/json", "x-upsert": "true" },
        body: JSON.stringify(pct == null
          ? { mint: mint, ts: Date.now(), book: book }
          : { mint: mint, ts: Date.now(), pct_of_balance: pct, book: book }) });
      if (!put.ok) throw new Error("put");
      requestedScan[rk] = "ok";
      if (S.scanErr) delete S.scanErr[mint];
    } catch (e) {
      requestedScan[rk] = 0;
      S.scanErr = S.scanErr || {};
      S.scanErr[mint] = "Could not reach the desk buy path. You can Scan now in Telegram.";
    }
  }
  function scanDone(a) {
    if (!a) return false;
    const b = a.buy;
    if (!b || b.status === "pending" || b.watching) return false;   // v84: a watched coin is not done yet
    return b.ok === true || b.ok === false || !!b.line || !!b.reason;
  }
  let scanPollTimer = null;
  function startScanPoll(mint) {
    clearTimeout(scanPollTimer);
    let n = 0;
    requestScan(mint);
    const tick = async () => {
      if (route().name !== "scan" || decodeURIComponent(route().arg || "") !== mint) return;
      await requestScan(mint);
      try { await getOpt(`scan/${mint}.json`, S.scan, mint); render(); } catch (e) {}
      const watching = !!(S.scan[mint] && S.scan[mint].buy && S.scan[mint].buy.watching);
      if (scanDone(S.scan[mint]) || n++ > (watching ? 900 : 60)) return;
      scanPollTimer = setTimeout(tick, watching ? 6000 : 2000);
    };
    scanPollTimer = setTimeout(tick, 1500);
  }

  // ---------- v56 Getting attention (pump.fun callouts are behind Cloudflare; DEX boosts / takeovers / GT trending / buys) ----------
  const ATT_SRC = { top_boost: "Top boosted", boost: "DEX boost", cto: "Takeover", profile: "New profile", gt: "Trending", rising: "Buys rising" };
  const usdC = v => v == null ? "—" : v >= 1e6 ? "$" + (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "K" : "$" + Math.round(v);

  function pumpTone(v) {
    v = String(v || "insufficient").toLowerCase();
    return v === "red" ? "bad" : v === "green" ? "ok" : v === "yellow" ? "warn" : "nc";
  }
  function pumpChip(pi) {
    if (!pi) return "";
    const v = String(pi.verdict || "insufficient");
    const sc = pi.score != null ? " · " + pi.score : "";
    const lab = v.toLowerCase() === "insufficient" ? "no data" : v.toUpperCase() + sc;
    return `<div class="pumpchip ${pumpTone(v)}" title="${esc(pi.summary || "Pump Indicator")}">Pump ${esc(lab)}</div>`;
  }
  function pumpCard(pi) {
    if (!pi) return "";
    const v = String(pi.verdict || "insufficient");
    const sc = pi.score != null ? String(pi.score) : "—";
    const reasons = (pi.reasons || []).slice(0, 4).map(r => `<div class="s wrap">${esc(r)}</div>`).join("");
    return `<div class="card pumpcard">
      <div class="kv"><span>Pump Indicator</span><span class="pill ${pumpTone(v)}">${esc(v.toLowerCase() === "insufficient" ? "no data" : v.toUpperCase() + " · " + sc)}</span></div>
      ${reasons || `<div class="s wrap">${esc(pi.summary || "no data")}</div>`}
    </div>`;
  }

  function attRow(c) {
    const nm = c.symbol || c.name || (c.mint || "").slice(0, 6);
    const why = (c.why || []).slice(0, 2).join(" · ") || (c.sources || []).map(x => ATT_SRC[x] || x).join(" · ");
    const tx = c.b5 != null ? ` · 5m ${c.b5}/${c.s5 != null ? c.s5 : "?"}` : "";
    return `<a class="row" href="#/scan/${encodeURIComponent(c.mint)}">${logo(nm, c.image || logoFor(c.mint), 40)}
      <span class="main"><div class="t">${esc(nm)} ${(c.sources || []).filter(x => !(x === "boost" && (c.sources || []).includes("top_boost"))).slice(0, 2).map(x => `<span class="attsrc">${esc(ATT_SRC[x] || x)}</span>`).join("")}</div>
      <div class="s wrap">${esc(why)}${esc(" · MC " + usdC(c.mcap) + tx)}</div></span>
      <span class="v"><span class="attscore" title="attention score">${esc(String(Math.round(c.score || 0)))}</span>
      ${pumpChip(c.pump_indicator)}
      ${c.p5 != null ? `<div class="pnl ${c.p5 >= 0 ? "green" : "red"}">${esc(sgn(c.p5, 1))} 5m</div>` : ""}</span></a>`;
  }
  function watchSection() {   // v84: manual scans the desk is watching for a dip
    const w = S.watch;
    if (!w || !(w.watching || []).length) return "";
    const now = Date.now() / 1000;
    const rows = w.watching.map(c => {
      const left = Math.max(0, Math.round((c.ends - now) / 60));
      const dd = c.drop_pct != null ? c.drop_pct + "% below the high" : "just started";
      return `<a class="row" href="#/scan/${encodeURIComponent(c.mint)}"><span class="main"><div class="t">👀 ${esc(c.ticker || (c.mint || "").slice(0, 6))}</div>
        <div class="s wrap">${esc((c.book || "").toUpperCase() + " · " + dd + " · " + left + " min left")}</div></span></a>`;
    }).join("");
    return `<div class="sh"><h2>Watching for a dip</h2><span class="ter sm">${w.watching.length}</span></div><div class="list glass">${rows}</div>`;
  }
  function attentionSection(n) {
    const a = S.attention;
    if (!a || !(a.coins || []).length) return "";
    const coins = a.coins.slice(0, n);
    return `<div class="sh"><h2>Getting attention</h2><a class="ter sm" href="#/hot">See all ${a.coins.length}</a></div>
      <div class="list glass">${coins.map(attRow).join("")}</div>`;
  }
  function hotScreen() {
    const a = S.attention;
    const body = !a ? '<div class="empty">The desk hasn’t published the attention list yet</div>'
      : (a.coins || []).length ? a.coins.map(attRow).join("") : '<div class="empty">Nothing getting attention right now</div>';
    return backbar("Getting attention", "#/home") + `<div class="gut s sec wrap" style="margin:10px 0">Coins people are pushing now: DEX boosts, community takeovers, GeckoTerminal trending and fast-rising buys (pump.fun callouts are behind a Cloudflare check). Tap one to scan it. Pump Indicator scores each coin from data the desk already has (no data stays no data). The bot only gives these a small attention-score bump when its own scanner finds them; it never buys on attention alone.</div>
      <div class="list glass">${body}</div>${a && a.updated ? `<div class="gut ter sm" style="margin-top:8px">Updated ${esc(String(a.updated).slice(11, 16))} UTC</div>` : ""}`;
  }
  // owner-t393u: copy-leader feed health (OK / DEGRADED / DOWN); orange or red when a source is lost.
  function feedChip(st) {
    const f = st && st.copy_feed;
    if (!f || !f.line) return "";
    const cls = f.status === "ok" ? "running" : (f.status === "degraded" ? "paused" : "down");
    return `<div class="achips"><span class="achip" style="white-space:normal;height:auto;min-height:28px;padding:5px 10px"><i class="live ${cls}"></i>${esc(f.line)}</span></div>`;
  }


  function bookHistory() {
    const book = activeBook();
    const snap = S.state && S.state.books && S.state.books[book];
    return (snap && snap.history) || { days: [], coins: [], trades: [] };
  }
  function histHref(it) {
    const book = activeBook();
    if ((book === "paper_bot" || book === "live_auto") && it && it.id != null)
      return "#/bot/" + encodeURIComponent(it.id);
    return (it && it.mint) ? coinHref(it.mint) : "";
  }
  function histAmt(usd, signed) {
    if (usd == null || !isFinite(Number(usd))) return "—";
    return signed ? moneyS(usd) : money(usd);
  }
  function histCls(v) {
    return v == null || !isFinite(Number(v)) ? "ter" : (Number(v) >= 0 ? "green" : "red");
  }
  function histWhen(iso) {
    if (!iso) return "";
    const s = vilnius(iso);
    return s && s !== "—" ? s : "";
  }
  function histTradeRow(it) {
    const href = histHref(it);
    const tag = href ? "a" : "div";
    const extra = href ? ` href="${esc(href)}"` : "";
    const open = !!(it && (it.open || it.status === "open"));
    const pnl = it && it.pnl_usd;
    const cls = histCls(pnl);
    const when = open ? histWhen(it.opened_at) : histWhen(it.closed_at);
    const bits = [open ? "open" : "closed"];
    if (when) bits.push(when);
    if (!open && it && it.exit_reason) bits.push(it.exit_reason);
    const hold = (it && it.opened_at && (open || it.closed_at)) ? heldFor(it.opened_at, open ? null : it.closed_at) : "";
    const inv = it && it.size_usd != null ? "in " + histAmt(it.size_usd, false) : "";
    const sub2 = [inv, hold && hold !== "—" ? hold : ""].filter(Boolean).join(" · ");
    return `<${tag} class="row"${extra}>${logo((it && it.name) || (it && it.mint) || "—", it && it.logo, 40)}<span class="main"><div class="t">${esc((it && it.name) || "—")}${open ? ' <span class="pill">open</span>' : ""}${stratPill(it && it.strategy)}</div>
      <div class="s wrap">${esc(bits.join(" · "))}${sub2 ? "<br>" + esc(sub2) : ""}</div></span>
      <span class="v ${cls}">${histAmt(pnl, true)}${it && it.pnl_pct != null ? `<div class="s ${cls}" style="text-align:right">${pctS(it.pnl_pct)}</div>` : ""}</span></${tag}>`;
  }
  function histCoinRow(c) {
    const href = c && c.mint ? coinHref(c.mint) : "";
    const tag = href ? "a" : "div";
    const extra = href ? ` href="${esc(href)}"` : "";
    const pnl = c && c.pnl_usd;
    const cls = histCls(pnl);
    const n = c && c.trades || 0;
    const openN = c && c.open || 0;
    const bits = [];
    if (n) bits.push(n + " trade" + (n === 1 ? "" : "s") + (c.wins != null ? " · " + c.wins + "W / " + c.losses + "L" : ""));
    if (openN) bits.push(openN === 1 ? "open" : (openN + " open"));
    else if (c && c.status) bits.push(c.status);
    if (c && c.invested_usd) bits.push("in " + histAmt(c.invested_usd, false));
    return `<${tag} class="row"${extra}>${logo((c && c.name) || (c && c.mint) || "—", c && c.logo, 40)}<span class="main"><div class="t">${esc((c && c.name) || "—")}</div>
      <div class="s wrap">${esc(bits.join(" · ") || "—")}</div></span>
      <span class="v ${cls}">${histAmt(pnl, true)}${c && c.pnl_pct != null ? `<div class="s ${cls}" style="text-align:right">${pctS(c.pnl_pct)}</div>` : ""}</span></${tag}>`;
  }
  function histDayRow(d) {
    const pnl = d && d.pnl_usd;
    const cls = histCls(pnl);
    const n = d && d.trades || 0;
    const bits = [n + " trade" + (n === 1 ? "" : "s")];
    if (d && (d.wins || d.losses)) bits.push(d.wins + "W / " + d.losses + "L");
    const sel = S.histDay && d && S.histDay === d.date;
    return `<button type="button" class="row hist-day${sel ? " on" : ""}" data-hday="${esc(d.date)}"><span class="main"><div class="t">${esc(reportDate(d.date))}</div>
      <div class="s">${esc(bits.join(" · "))}</div></span>
      <span class="v ${cls}">${histAmt(pnl, true)}${d && d.pct != null ? `<div class="s ${cls}" style="text-align:right">${pctS(d.pct)}</div>` : ""}</span></button>`;
  }
  function bookHistorySection() {
    const h = bookHistory();
    const tab = (S.histTab === "coins" || S.histTab === "days") ? S.histTab : "trades";
    const trades = h.trades || [], coins = h.coins || [], days = h.days || [];
    const tabs = [["trades", "Trades"], ["coins", "Coins"], ["days", "Days"]].map(([id, lab]) =>
      `<button type="button" data-ht="${id}" role="tab" aria-selected="${id === tab ? "true" : "false"}" class="${id === tab ? "on" : ""}">${lab}</button>`).join("");
    let title = "Trades", count = trades.length, body = "";
    if (tab === "coins") {
      title = "Coins";
      count = coins.length;
      body = coins.length ? coins.map(histCoinRow).join("") : '<div class="empty">No coin P&amp;L yet</div>';
    } else if (tab === "days") {
      title = "Days";
      count = days.length;
      const sel = S.histDay ? days.find(d => d.date === S.histDay) : null;
      const dayTrades = sel ? trades.filter(t => !t.open && t.date === sel.date) : [];
      const dayList = days.length ? days.map(histDayRow).join("") : '<div class="empty">No closed trades yet</div>';
      let detail = "";
      if (sel) {
        const closedOnly = dayTrades.filter(t => !t.open);
        const missing = sel.trades && closedOnly.length < sel.trades;
        detail = `<div class="sh histsub"><h2 style="font-size:17px">${esc(reportDate(sel.date))}</h2>
          <span class="sec">${sel.trades || 0} trade${sel.trades === 1 ? "" : "s"} · ${(sel.wins || 0)}W / ${(sel.losses || 0)}L</span>
          <span class="v ${histCls(sel.pnl_usd)}" style="margin-left:auto">${histAmt(sel.pnl_usd, true)}</span></div>
          <div class="list glass">${closedOnly.length ? closedOnly.map(histTradeRow).join("") : '<div class="empty">' + (sel.trades ? "Older trades for this day aren’t in the recent list" : "No trades") + "</div>"}</div>
          ${missing && closedOnly.length ? '<div class="gut s wrap ter" style="margin-top:6px">Showing recent trades for this day.</div>' : ""}`;
      }
      body = null;
      const html = `<div class="sh histhead"><h2>${title}</h2><span class="ter sm">${count || ""}</span></div>
        <div class="gut" style="padding-top:0"><div class="seg wide histseg" role="tablist" aria-label="Book history">${tabs}</div></div>
        <div class="list glass hist-days">${dayList}</div>${detail}
        <div class="gut s wrap ter" style="margin-top:8px">Closed trades only on Days, by Europe/Vilnius day. Refunded rugs are left out.</div>`;
      return html;
    } else {
      body = trades.length ? trades.map(histTradeRow).join("") : '<div class="empty">No trades yet</div>';
    }
    return `<div class="sh histhead"><h2>${title}</h2><span class="ter sm">${count || ""}</span></div>
      <div class="gut" style="padding-top:0"><div class="seg wide histseg" role="tablist" aria-label="Book history">${tabs}</div></div>
      <div class="list glass">${body}</div>
      <div class="gut s wrap ter" style="margin-top:8px">P&amp;L in euro. Days are Europe/Vilnius. Refunded rugs are left out.</div>`;
  }
  function bindBookHistory(root) {
    const el = root || view;
    if (!el) return;
    el.querySelectorAll("[data-ht]").forEach(b => b.onclick = () => {
      const id = b.dataset.ht;
      S.histTab = id;
      if (id !== "days") S.histDay = null;
      try { localStorage.setItem("desk.histTab", S.histTab); } catch (e) {}
      render();
    });
    el.querySelectorAll("[data-hday]").forEach(b => b.onclick = () => {
      const d = b.dataset.hday;
      S.histDay = (S.histDay === d) ? null : d;
      S.histTab = "days";
      render();
    });
  }

    function home() {
    if (LOCAL && QS.get("book")) S.book = QS.get("book");
    if (LOCAL && QS.get("range")) S.range = QS.get("range");
    if (!S.state) return loadingHome();
    const st = S.state, book = activeBook(), missesOn = book === "misses", autoBook = book === "live_auto" || book === "paper_bot", copyBot = book === "paper_bot", bk = bookSnap() || {};
    const bal = missesOn ? (st.misses || []).length : (bk.balance != null ? bk.balance : (autoBook ? null : st.balance));
    const balEur = autoBook && hasEur()
      ? (solToEur(bal, bk.sol_usd) != null ? solToEur(bal, bk.sol_usd)
        : (bk.value_usd != null && isFinite(bk.value_usd) ? usdToEur(+bk.value_usd) : null))
      : null;
    const balUsd = autoBook
      ? (bk.value_usd != null && isFinite(bk.value_usd) ? +bk.value_usd : usdFromSol(bal, bk.sol_usd))
      : null;
    const balTxt = missesOn ? String(bal)
      : (balEur != null) ? fmtFiat(balEur)
      : (autoBook && balUsd != null) ? money(balUsd)
      : (autoBook || bk._unit === "sol") ? (bal != null ? Number(bal).toFixed(4) + " SOL" : "—")
      : money(bal);
    const odo = missesOn ? { html: esc(String(bal)), roll: false } : odometer(balTxt);
    const today = missesOn ? null : (autoBook ? bk.today_pct : (bk.today_pct != null || (bk.balance != null) ? bk.today_pct : st.today_pct));
    const todayPnlSol = autoBook ? bk.today_pnl_sol : null;
    const todayPnlUsdRaw = missesOn ? null : (autoBook
      ? ((bk.today_pnl_usd != null && isFinite(bk.today_pnl_usd) && !(Math.abs(+bk.today_pnl_usd) < 1e-9 && todayPnlSol != null && Math.abs(+todayPnlSol) > 0))
          ? +bk.today_pnl_usd
          : usdFromSol(bk.today_pnl_sol, bk.sol_usd))
      : (bk.today_pnl != null || (bk.balance != null) ? bk.today_pnl : st.today_pnl));
    const todayPnlEur = autoBook && hasEur()
      ? (solToEur(todayPnlSol, bk.sol_usd) != null ? solToEur(todayPnlSol, bk.sol_usd) : usdToEur(todayPnlUsdRaw))
      : null;
    let todayCls = "sec", todayTxt = "—";
    if (!missesOn) {
      const signSrc = today != null ? today : (todayPnlEur != null ? todayPnlEur : todayPnlUsdRaw);
      if (signSrc != null) todayCls = signSrc >= 0 ? "green" : "red";
      const bits = [];
      if (todayPnlEur != null) bits.push(fmtFiat(todayPnlEur, true));
      else if (todayPnlUsdRaw != null) bits.push(fmtMoney(todayPnlUsdRaw, true));
      if (today != null) bits.push(sgn(today));
      if (bits.length) todayTxt = bits.join(" ").trim();
    }
    const mult = missesOn ? null : (autoBook ? bk.multiplier : (bk.multiplier != null || (bk.balance != null) ? bk.multiplier : st.multiplier));
    const unpriced = missesOn ? 0 : (bk.balance_unpriced_positions != null ? bk.balance_unpriced_positions : st.balance_unpriced_positions);
    const ch = missesOn ? null : bookChart();
    const wantUnit = autoBook ? (hasEur() ? "eur" : "sol") : (hasEur() ? "eur" : "usd");
    const rng = missesOn ? { points: [], empty: true, unit: "", start: null, marks: [] } : rangePoints(ch, S.range, wantUnit);
    const paperLabel = st.mode === "LIVE" ? "PAPER shadow" : "PAPER";
    const heroLabel = missesOn ? "Misses tonight"
      : book === "live_auto" ? "LIVE auto bot"
      : book === "paper_bot" ? "Copy bot"
      : (st.mode === "LIVE" ? "PAPER shadow stack" : "Desk PAPER stack");
    const missN = (st.misses || []).length;
    const missLabel = missN ? ("Misses · " + missN) : "Misses";
    const bookseg = `<div class="ranges bookseg" role="tablist" aria-label="Book">${[["live_auto","LIVE auto"],["paper_bot","Copy bot"],["PAPER",paperLabel],["misses",missLabel]].map(([id, label]) =>
      `<button type="button" data-book="${id}" class="${id === book ? "on" : ""}">${esc(label)}</button>`).join("")}</div>`;
    const missRows = (st.misses || []).map(missRow).join("");
    const rows = ((S.activity[0] && S.activity[0].rows) || []).slice(0, 5);
    const results = S.showSearch ? searchResults() : "";
    const heroBody = missesOn
      ? `<div class="bigrow"><span class="big glow" aria-label="${esc(String(bal))}">${odo.html}</span></div>
         <div class="today"><span class="sec">coins the executor passed on tonight</span></div>
         <div class="list misslist">${missRows || '<div class="empty">no data yet</div>'}</div>`
      : `<div class="bigrow"><span class="big odo glow" aria-label="${esc(balTxt)}">${odo.html}</span></div>
         <div class="today"><span class="${todayCls}">${todayTxt}</span><span class="sec">today</span>
         ${mult != null ? `<span class="pill mult">${Number(mult).toFixed(2)}×</span>` : ""}${unpriced ? `<span class="ter">${unpriced} position${unpriced > 1 ? "s" : ""} not priced yet</span>` : ""}</div>
        <div class="chartwrap"><canvas id="line"></canvas></div>
        <div class="ranges">${["LIVE", "1H", "4H", "1D", "1W", "ALL"].map(r => `<button data-range="${r}" class="${r === S.range ? "on" : ""}">${r}</button>`).join("")}</div>
        ${topupBar(book)}${trailBar(book)}`;
    const mixList = missesOn ? [] : (mixCards(book) || []);
    const mixOn = mixList.length > 0;
    const mixBoard = mixOn ? `<div class="mixgrid">${mixList.map(c => mixCard(c, { bot: book === "live_auto" || book === "paper_bot" })).join("")}</div>` : "";
    const stratChips = missesOn ? "" : activeStratChips(book);
    const html = navbar(S.showSearch ? `<div class="search"><input id="q" type="search" placeholder="Name, symbol or mint" value="${esc(S.search)}" autocomplete="off" autocapitalize="off"></div><div class="results">${results}</div>` : "") +
      `<section class="hero glass"><div class="herotop"><span class="ter">${esc(heroLabel)}</span>${book === "PAPER" ? '<span class="pill paper">PAPER</span>' : book === "LIVE" ? '<span class="pill redp">LIVE</span>' : ""}${mixOn ? '<span class="pill">Mix</span>' : ""}${book === "LIVE" && (bk.wallet && bk.wallet.stale) ? '<span class="pill stale">sync stale</span>' : ""}</div>
       ${bookseg}
       ${heroBody}${stratChips}${(!missesOn && mixOn) ? mixBoard : ""}
      <div class="achips">${st.agents.map(a => `<a class="achip" href="#/agents"><i class="live ${esc(a.paused ? "paused" : a.status)}"></i>${esc(agentTitle(a))}</a>`).join("")}</div>${feedChip(st)}</section>
      <div class="scanbox glass">
        <div class="sh" style="margin:0 0 8px;padding:0"><h2>Scan a coin</h2></div>
        ${scanFormHtml("")}
        <div class="s sec" style="margin-top:8px">${book === "PAPER" || book === "misses"
          ? "Full audit + score. If green it watches the coin and buys a dip, or skips after a timeout (manual pick). Optional size: % of the paper stack (1-100)."
          : book === "live_auto"
          ? "Full audit + score. If green it watches the coin and buys a dip from the LIVE bot wallet, or skips after a timeout (manual pick). Optional size: % of the bot wallet (1-100)."
          : "Full audit + score. Auto-buys if green (manual pick). Optional size: % of balance (1-100)."}</div>
      </div>
      ${missesOn ? "" : (book === "LIVE" ? `<div class="sh"><h2>Holdings</h2><span class="ter sm">${((bk.wallet && bk.wallet.holdings) || []).length || ""}</span></div>
      <div class="list glass">${((bk.wallet && bk.wallet.holdings) || []).length ? (bk.wallet.holdings).map(holdRow).join("") : `<div class="empty">${bk.wallet && bk.wallet.stale ? "Wallet sync stale" : "No holdings over $1"}</div>`}</div>`
        : `<div class="sh"><h2>Open positions</h2><span class="ter sm">${openPositions().length || ""}</span></div>
      <div class="list glass">${openPositions().length ? openPositions().map(posRow).join("") : '<div class="empty">No open positions</div>'}</div>`)}
      ${missesOn ? "" : bookHistorySection()}
      ${missesOn ? "" : watchSection()}
      ${missesOn ? "" : attentionSection(5)}
      <div class="sh"><h2>Agents · ${st.running} running</h2></div>
      <div class="carousel">${st.agents.map(agentCard).join("")}</div>
      <div class="sh"><h2>New coins</h2><span class="ter sm">${(st.new_coins || []).length ? "live" : ""}${(st.new_coins || []).length ? '<i class="live running" style="margin-left:6px"></i>' : ""}</span></div>
      <div class="list glass">${(st.new_coins || []).length ? st.new_coins.slice(0, 8).map(newCoinRow).join("") : '<div class="empty">Listening for graduations</div>'}</div>
      ${latestReports().length ? `<div class="sh"><h2>Morning report</h2><a href="#/activity">See all</a></div>
      <div class="list glass">${reportRow(latestReports()[0])}</div>` : ""}
      <div class="sh"><h2>Activity</h2><a href="#/activity">See all</a></div>
      <div class="list glass">${rows.length ? rows.map(actRow).join("") : '<div class="empty">Nothing yet tonight</div>'}</div>`;
    return { html, after() {
      bindScanForm();
      bindBookHistory(view);
      if (odo.roll) runOdometer();
      const line = document.getElementById("line");
      if (line && window.DeskChart) {
        const start = rng.start != null ? rng.start : null;
        const fmtBal = rng.unit === "SOL" ? (v => v == null || !isFinite(v) ? "—" : Number(v).toFixed(4) + " SOL")
          : rng.unit === "EUR" ? (v => fmtFiat(v)) : money;
        const empty = rng.empty || !(rng.points || []).length
          ? (book === "live_auto" ? "No LIVE auto-bot balance history for this range" :
             book === "paper_bot" ? "No Copy bot balance history for this range" :
             book === "PAPER" ? "No PAPER balance history for this range" :
             "No balance history for this range")
          : "";
        chartPrev = DeskChart.line(line, {
          points: rng.points, marks: enrichMarks(rng.marks || []), start,
          fmt: fmtBal, unit: rng.unit || "", emptyText: empty,
          onMarks: items => paintChartMarks(line, items)
        }, chartPrev);
      }
      afterCards();
      bindTopup(view);
    } };
  }
  function holdAmt(v) {
    if (v == null || !isFinite(Number(v))) return "—";
    const n = Number(v);
    if (Math.abs(n) >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    if (Math.abs(n) >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
    return String(Number(n.toPrecision(4)));
  }
  function holdRow(h) {
    const name = h.name || h.symbol || h.mint || "—";
    const amt = holdAmt(h.amount) + (h.symbol ? " " + h.symbol : "");
    const usd = h.usd == null ? "—" : money(h.usd);
    const sub = amt + " · " + usd + (h.usd == null ? " · no price" : "");
    const pnl = h.pnl_pct;
    const inner = `${logo(name, h.logo, 40)}<span class="main"><div class="t">${esc(name)}</div>
      <div class="s wrap">${esc(sub)}</div></span>
      <span class="v">${pnl == null ? '<span class="ter">—</span>' : `<span class="cpill ${pnl >= 0 ? "up" : "down"}">${sgn(pnl, 1)}</span>`}</span>`;
    return (h.mint && h.mint !== "SOL") ? `<a class="row" href="${coinHref(h.mint)}">${inner}</a>` : `<div class="row">${inner}</div>`;
  }
  function missRow(m) {

    const after = m.afterwardsPct, paper = m.paper;
    let paperTxt = "no PAPER fill";
    if (paper) {
      const pnl = paper.pnlUsd;
      paperTxt = "PAPER " + (paper.status || (paper.closed ? "closed" : "open"))
        + (paper.sizeUsd != null ? " " + money(paper.sizeUsd) : "")
        + (pnl == null ? "" : " · " + money(pnl));
    }
    const reason = m.reason || m.status || "missed";
    const book = m.mode ? String(m.mode) + " · " : "";
    return `<a class="row" href="${coinHref(m.mint)}">${logo(m.name || m.mint, m.logo, 40)}<span class="main"><div class="t">${esc(m.name || m.mint)}</div>
      <div class="s wrap">${esc(book + reason)} · signal ${m.signalPrice == null ? "—" : nat(m.signalPrice)} → now ${m.priceNow == null ? "—" : nat(m.priceNow)} · ${esc(paperTxt)}</div></span>
      <span class="v">${after == null ? '<span class="ter">—</span>' : `<span class="cpill ${after >= 0 ? "up" : "down"}">${sgn(after, 1)}</span>`}</span></a>`;
  }
  function pickNum(obj, keys) {
    if (!obj) return null;
    for (const k of keys) {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
      const v = obj[k];
      if (v == null || v === "") continue;
      const n = typeof v === "number" ? v : Number(v);
      if (isFinite(n)) return n;
    }
    return null;
  }
  function fmtTok(n) {
    if (n == null || !isFinite(n)) return null;
    const a = Math.abs(n);
    const trim = s => String(s).replace(/\.0+$/, "").replace(/(\.[1-9]*)0+$/, "$1");
    if (a >= 1e6) return trim((n / 1e6).toFixed(2)) + "M";
    if (a >= 1000) return trim((n / 1000).toFixed(a >= 10000 ? 1 : 2)) + "k";
    if (a >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return n.toLocaleString("en-US", { maximumFractionDigits: 6 });
  }
  function amtPair(solV, usdV) {
    const fiatOnly = activeBook() === "paper_bot" || activeBook() === "live_auto";
    const usdTxt = usdV != null ? money(usdV)
      : (fiatOnly ? (solToEur(solV) != null ? fmtFiat(solToEur(solV)) : null) : null);
    const solTxt = solV != null ? solFmt(solV) : null;
    if (fiatOnly) return usdTxt ? esc(usdTxt) : (solTxt ? esc(solTxt) : null);
    if (solTxt && usdTxt) return esc(solTxt) + " (" + esc(usdTxt) + ")";
    if (solTxt) return esc(solTxt);
    if (usdTxt) return esc(usdTxt);
    return null;
  }
  function openPositions() {
    // Prefer the selected book's positions (state.books[book].open_positions). The activity feed
    // only keeps the newest ~30 rows on Home, so a hold from an earlier night would otherwise vanish.
    const book = activeBook();
    if (book === "paper_bot" || book === "live_auto") {
      const want = book === "paper_bot" ? "DRY" : "LIVE";
      let cards = S.state && S.state.books && S.state.books[book] && Array.isArray(S.state.books[book].open_positions)
        ? S.state.books[book].open_positions : null;
      if (!cards && S.bot) {
        cards = (S.bot.positions || []).filter(p => p && p.status !== "closed" && !p.closed_at && (!p.mode || p.mode === want));
      }
      return (cards || []).filter(p => p && p.status !== "closed" && !p.closed_at).map(r => ({
        row: { mint: r.mint, title: "Bought " + (r.name || r.mint), logo: r.logo, hold: !!r.hold,
               tpPct: r.tpPct != null ? r.tpPct : r.tp_pct, tpPart: r.tpPart != null ? r.tpPart : r.tp_part,
               halfSold: !!(r.halfSold || r.half_sold), id: r.id, mode: r.mode || want },
        coin: S.coin[r.mint],
        card: r,
        href: r.id != null ? "#/bot/" + encodeURIComponent(r.id) : coinHref(r.mint)
      }));
    }
    const fromBook = S.state && S.state.books && S.state.books[book] && Array.isArray(S.state.books[book].open_positions)
      ? S.state.books[book].open_positions
      : (S.state && Array.isArray(S.state.open_positions) && book === ((S.state.paper) ? "PAPER" : "LIVE") ? S.state.open_positions : null);
    if (fromBook) {
      return fromBook.map(r => ({
        row: { mint: r.mint, title: "Bought " + (r.name || r.mint), logo: r.logo,
               value: r.sizeUsd != null ? money(r.sizeUsd) : "", hold: !!r.hold, tpPct: r.tpPct, tpPart: r.tpPart,
               halfSold: !!r.halfSold, halfPnlUsd: r.halfPnlUsd, id: r.id, mode: r.mode },
        coin: S.coin[r.mint],
        card: r,
        href: coinHref(r.mint)
      }));
    }
    const rows = S.activity.flatMap(p => p.rows || []), latest = new Map();
    rows.forEach(r => { if (r.mint && ["bought", "sold", "stopped"].includes(r.kind) && !latest.has(r.mint)) latest.set(r.mint, r); });
    return [...latest.values()].filter(r => r.kind === "bought").map(r => ({ row: r, coin: S.coin[r.mint], href: coinHref(r.mint) }));
  }
  function posFacts(o) {
    const r = o.row || {}, c = o.coin, card = o.card || r, p = c && c.position;
    const m = p ? posMark(p, r.mint || card.mint, c) : null;
    const investedSol = pickNum(card, ["investedSol", "cost_sol"]);
    const investedUsd = pickNum(card, ["investedUsd", "cost_usd"]);
    const valueSol = pickNum(card, ["valueSol", "value_sol"]);
    const valueUsd = pickNum(card, ["valueUsd", "value_usd"]);
    const heldSol = pickNum(card, ["heldSol", "size_sol"]);
    const heldUsd = pickNum(card, ["heldUsd"]);
    const heldTokens = pickNum(card, ["heldTokens", "held_tokens"]);
    const soldSol = pickNum(card, ["soldSol", "sold_sol"]);
    const soldUsd = pickNum(card, ["soldUsd", "sold_usd"]);
    const realizedSol = pickNum(card, ["realizedSol", "realized_sol", "halfPnlSol", "half_pnl_sol"]);
    const realizedUsd = pickNum(card, ["realizedUsd", "realized_usd", "halfPnlUsd", "half_pnl_usd"]);
    let pct = pickNum(card, ["pnlPct", "pnl_pct"]);
    let nowUsd = valueUsd, nowSol = valueSol;
    let invUsd = investedUsd, invSol = investedSol;
    if (invUsd == null && p && p.sizeUsd != null) {
      const half = !!(p.halfSold || card.halfSold || card.half_sold);
      invUsd = half ? p.sizeUsd * 2 : p.sizeUsd;
    }
    if (nowUsd == null && m && m.now != null) nowUsd = m.now;
    if (pct == null && m && m.pct != null) pct = m.pct;
    const half = !!(p && p.halfSold) || !!(r.halfSold) || !!(card.halfSold || card.half_sold);
    return { investedSol: invSol, investedUsd: invUsd, valueSol: nowSol, valueUsd: nowUsd,
             heldSol, heldUsd, heldTokens, soldSol, soldUsd, realizedSol, realizedUsd, pct, half,
             markFromCoin: m };
  }
  function posRow(o) {
    const r = o.row, c = o.coin, f = posFacts(o);
    const name = (r.title || "").replace(/^Bought /, "") || (o.card && o.card.name) || "";
    const held = (c && c.position && c.position.hold) || r.hold || (o.card && o.card.hold);
    const tpPct = r.tpPct != null ? r.tpPct : (c && c.position && c.position.open ? c.position.tpPct : null);
    const tpPart = r.tpPct != null ? r.tpPart : (c && c.position && c.position.tpPart);
    const tp = tpText(tpPct, tpPart);
    const inv = amtPair(f.investedSol, f.investedUsd);
    const now = amtPair(f.valueSol, f.valueUsd);
    const tok = fmtTok(f.heldTokens);
    const lines = [];
    lines.push(inv ? ("Invested " + inv) : '<span class="red">Invested n/a</span>');
    if (now) {
      let hold = "Now " + now;
      if (tok) hold += " · holding " + esc(tok);
      else if (f.heldSol != null || f.heldUsd != null) {
        const h = amtPair(f.heldSol, f.heldUsd);
        if (h) hold += " · holding " + h;
      }
      lines.push(hold);
    } else {
      lines.push('<span class="red">Now n/a</span>' + (tok ? " · holding " + esc(tok) : ""));
    }
    if (f.half || f.soldSol != null || f.soldUsd != null || f.realizedSol != null || f.realizedUsd != null) {
      const sold = amtPair(f.soldSol, f.soldUsd);
      const real = amtPair(f.realizedSol, f.realizedUsd);
      const bits = [];
      if (sold) bits.push("sold " + sold);
      if (real) bits.push("realized " + (f.realizedUsd != null ? esc(moneyS(f.realizedUsd))
        : ((activeBook() === "paper_bot" || activeBook() === "live_auto") && solToEur(f.realizedSol) != null ? esc(fmtFiat(solToEur(f.realizedSol), true)) : esc(solSigned(f.realizedSol)))));
      if (!bits.length) bits.push("partial sale");
      lines.push(bits.join(" · "));
    }
    if (tp) lines[lines.length - 1] += ` · <span class="green">TP ${esc(tp)}</span>`;
    const href = o.href || coinHref(r.mint);
    const pct = f.pct;
    const strat = (o.card && o.card.strategy) || r.strategy || (c && c.position && c.position.strategy);
    return `<a class="row" href="${href}">${logo(name, r.logo || (c && c.logo) || (o.card && o.card.logo), 40)}<span class="main"><div class="t">${esc(name)}${stratPill(strat)}${held ? ' <span class="pill paper">HOLD</span>' : ""}${f.half ? ' <span class="pill greenp">Half sold</span>' : ""}</div>
      <div class="s wrap">${lines.join("<br>")}</div></span>
      <span class="v">${pct == null ? '<span class="red">n/a</span>' : `<span class="cpill ${pct >= 0 ? "up" : "down"}">${sgn(pct, 1)}</span>`}</span></a>`;
  }
  function manualBlock(p, mint) {
    const id = posId(p.id);
    if (!id) return `<div class="kv"><span class="sec">Take profit</span><span class="red">n/a</span></div>`;
    const tp = tpText(p.tpPct, p.tpPart), live = p.mode === "LIVE";
    const draft = S.tpDraft[mint] != null ? S.tpDraft[mint] : p.tpPct != null ? String(p.tpPct) : "";
    const part = S.tpPart[mint] || p.tpPart || "all";
    const slSaved = p.slPct != null ? p.slPct : (S.lineDraft[mint] && S.lineDraft[mint].slPct);
    const slDraft = S.slDraft[mint] != null ? S.slDraft[mint] : (slSaved != null ? String(Math.round(Math.abs(slSaved) * 10) / 10) : "");
    const slPart = S.slPart[mint] || p.slPart || "all";
    const slRisk = p.lines && p.lines.sl_risk_pct;
    const slLabel = p.slPct != null ? ("-" + Number(p.slPct).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "% · sell " + (p.slPart === "half" ? "half" : "all") + " (you)")
      : (slRisk != null ? (Number(slRisk).toFixed(Math.abs(slRisk) >= 10 ? 0 : 1) + "% · risk") : "risk stop");
    const sell = tgLink("sell_" + id), go = tgLink(tpPayload(id, draft, part) || ""), off = tgLink("tpoff_" + id);
    const slGo = tgLink(slPayload(id, slDraft, slPart) || ""), slOff = tgLink("sloff_" + id);
    return `<div class="kv"><span class="sec">Take profit</span><span class="${tp ? "green" : "ter"}">${tp ? esc(tp) : "off"}</span></div>
      <div class="kv"><span class="sec">Stop loss</span><span class="${p.slPct != null ? "red" : "ter"}">${esc(slLabel)}</span></div>
      <div class="manual">
        <div class="tprow"><label class="tpin"><span>+</span><input id="tpin" type="number" inputmode="decimal" min="0.1" max="100000" step="any" placeholder="50" value="${esc(draft)}" aria-label="Take profit percent"><span>%</span></label>
          <div class="seg" id="tpseg" role="group" aria-label="Sell when it hits"><button type="button" data-part="all" class="${part === "all" ? "on" : ""}">All</button><button type="button" data-part="half" class="${part === "half" ? "on" : ""}">Half</button></div></div>
        <div class="mbtns"><a class="mbtn${go ? "" : " off"}" id="tpgo" ${go ? `href="${esc(go)}"` : ""} target="_blank" rel="noopener">Set TP</a>
          ${tp && off ? `<a class="mbtn ghost" href="${esc(off)}" target="_blank" rel="noopener">Clear TP</a>` : ""}</div>
        <div class="tprow"><label class="tpin"><span>−</span><input id="slin" type="number" inputmode="decimal" min="0.1" max="99" step="any" placeholder="6" value="${esc(slDraft)}" aria-label="Stop loss percent"><span>%</span></label>
          <div class="seg" id="slseg" role="group" aria-label="Sell when it hits the stop"><button type="button" data-part="all" class="${slPart === "all" ? "on" : ""}">All</button><button type="button" data-part="half" class="${slPart === "half" ? "on" : ""}">Half</button></div></div>
        <div class="mbtns"><a class="mbtn${slGo ? "" : " off"}" id="slgo" ${slGo ? `href="${esc(slGo)}"` : ""} target="_blank" rel="noopener">Set SL</a>
          ${p.slPct != null && slOff ? `<a class="mbtn ghost" href="${esc(slOff)}" target="_blank" rel="noopener">Clear SL</a>` : ""}
          ${sell ? `<a class="mbtn sell" href="${esc(sell)}" target="_blank" rel="noopener">Sell now</a>` : ""}</div>
        <div class="s wrap">Drag the SL handle on the chart, or type a percent. Opens Telegram to save it. ${"PAPER: a hit fills at the current price. LIVE auto (on-chain bot) uses the same exits."} The risk agent's stop / trail stay on; whichever fires first wins.</div>
      </div>`;
  }
  function bindManual(p, mint) {
    const inp = document.getElementById("tpin"), seg = document.getElementById("tpseg"), go = document.getElementById("tpgo");
    const sl = document.getElementById("slin"), slseg = document.getElementById("slseg"), slgo = document.getElementById("slgo");
    if (!p) return;
    const upd = () => {
      if (inp && go) {
        const url = tgLink(tpPayload(p.id, S.tpDraft[mint] != null ? S.tpDraft[mint] : inp.value, S.tpPart[mint] || p.tpPart || "all") || "");
        if (url) { go.href = url; go.classList.remove("off"); } else { go.removeAttribute("href"); go.classList.add("off"); }
      }
      if (sl && slgo) {
        const url = tgLink(slPayload(p.id, S.slDraft[mint] != null ? S.slDraft[mint] : sl.value, S.slPart[mint] || p.slPart || "all") || "");
        if (url) { slgo.href = url; slgo.classList.remove("off"); } else { slgo.removeAttribute("href"); slgo.classList.add("off"); }
      }
    };
    if (inp) inp.oninput = () => { S.tpDraft[mint] = inp.value; upd(); };
    if (seg) seg.querySelectorAll("button").forEach(b => b.onclick = () => {
      S.tpPart[mint] = b.dataset.part; seg.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); upd();
    });
    if (sl) sl.oninput = () => { S.slDraft[mint] = sl.value; upd(); };
    if (slseg) slseg.querySelectorAll("button").forEach(b => b.onclick = () => {
      S.slPart[mint] = b.dataset.part; slseg.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); upd();
    });
    upd();
  }
  const STAGE = { watching: ["Watching", "cyan"], killed: ["Skipped", "ter"], passed: ["→ Auditor", "cyan"], auditing: ["Auditing", "cyan"],
                  rejected: ["Rejected", "red"], cleared: ["Cleared", "green"], holding: ["Holding", "green"], traded: ["Traded", "sec"] };
  function newCoinRow(c) {
    const [lab, cls] = STAGE[c.stage] || [c.stage, "sec"];
    const ch = c.p5 == null ? "" : `<span class="cpill ${c.p5 >= 0 ? "up" : "down"}">${sgn(c.p5, 1)}</span>`;
    return `<a class="row coinrow${pop("n" + c.mint)}" href="${coinHref(c.mint)}">${logo(c.name, c.logo, 40)}
      <span class="main"><div class="t">${esc(c.name)} <span class="ter" style="font-size:14px">${esc(c.symbol || "")}</span></div>
      <div class="s">${ago(c.migrated_at)} · MC ${kfmt(c.marketCap)} · Liq ${kfmt(c.liquidityUsd)}</div></span>
      <span class="v">${ch}<span class="stage ${cls}">${esc(lab)}</span>${c.reason ? `<div class="s ter" style="font-size:12px">${esc(c.reason)}</div>` : ""}</span></a>`;
  }
  function knownCoins() {
    const m = new Map();
    const add = (mint, name) => { if (mint && !m.has(mint)) m.set(mint, name || mint); else if (mint && name && m.get(mint) === mint) m.set(mint, name); };
    (S.state ? S.state.coins : []).forEach(x => add(x));
    (S.state && S.state.open_positions || []).forEach(p => add(p.mint, p.name));
    S.activity.forEach(p => (p.rows || []).forEach(r => add(r.mint, (r.title || "").replace(/^(Bought|Sold|Stopped|Rejected) /, ""))));
    const sc = card("scanner"); (sc && sc.feed || []).forEach(f => add(f.mint, f.name));
    return m;
  }
  function searchResults() {
    const q = S.search.trim().toLowerCase();
    if (!q) return "";
    const hits = [...knownCoins()].filter(([mint, name]) => mint.toLowerCase().includes(q) || String(name).toLowerCase().includes(q)).slice(0, 8);
    if (!hits.length) return `<div class="note">${q.length >= 32 ? `<a class="link" href="#/coin/${encodeURIComponent(S.search.trim())}">Open ${esc(S.search.trim())}</a>` : "Not seen by the desk tonight"}</div>`;
    const lg = new Map(); (S.state && S.state.new_coins || []).forEach(c => lg.set(c.mint, c.logo));
    return `<div class="list">${hits.map(([mint, name]) => `<a class="row" href="#/coin/${encodeURIComponent(mint)}">${logo(name, lg.get(mint), 32)}<span class="main"><div class="t">${esc(name)}</div><div class="s">${esc(mint)}</div></span></a>`).join("")}</div>`;
  }

  function agentsTab() {
    if (!S.state) return navbar() + `<div class="sh"><h2>Agents</h2></div>` + AGENTS.map(() => `<div class="gut" style="margin-bottom:14px">${sk(260, null, "border-radius:20px")}</div>`).join("");
    const count = a => ({ scanner: `${numOrDash(a.pools)} pools`, auditor: `${numOrDash(a.taken_apart)} taken apart`, analyst: `${numOrDash(a.scored)} scored`,
                          executor: `${numOrDash(a.trades)} trades`, risk: a.guarding ? `Guarding ${a.guarding}` : "Nothing open" })[a.name] || "—";
    const html = navbar() + `<div class="sh"><h2>Agents · ${S.state.running} running</h2></div>` + S.state.agents.map(a => {
      const d = S.decisions[a.name];
      const locked = a.name === "risk" && a.pause_locked;
      const decs = d ? (d.decisions.length ? d.decisions.map(x => `<div class="d"><span class="sec">${hm(x.ts)}</span>
          <span class="cn"><a class="cl" href="${coinHref(x.mint)}">${logo(x.name, x.logo, 20)} ${esc(x.name)}</a></span>
          <span class="${/kill|red|reject|skipped|missed/.test(x.verdict) ? "red" : /pass|bought|closed/.test(x.verdict) ? "green" : "sec"}">${esc(x.verdict)}${x.reason ? " · " + esc(x.reason) : ""}</span></div>`).join("")
          : '<div class="empty">No decisions yet tonight</div>') : sk(120, null, "margin-top:10px");
      return `<div class="agentfull"><div class="top">${statusDot(a)}<span class="name ${COLOR[a.name] || ""}">${esc(agentTitle(a))}</span>
          <span class="sec">${esc(count(a))}</span>
          <span class="swwrap" title="${locked ? "Locked while a position is open" : "Pause or resume by Telegram"}"><span class="switch ${a.paused ? "" : "on"} ${locked ? "locked" : ""}"></span></span></div>
        <div class="note" style="padding:6px 0 0">${a.paused ? "Paused" : a.status === "running" ? "Running" : esc(a.status)} · ${locked ? "Risk can't be paused while a position is open." : `Type “${a.paused ? "resume" : "pause"} ${esc(agentTitle(a))}” in Telegram.`}</div>
        <div class="dec">${decs}</div>
        <a class="link" href="#/account?sec=${a.name}">Settings</a></div>`;
    }).join("");
    return { html, after() {} };
  }

  function missesTeaser(cls) {
    const list = (S.state && S.state.misses) || [];
    const n = list.length;
    const listCls = cls ? ("list " + cls) : "list";
    return `<div class="sh"><h2>Misses tonight</h2><a href="#/misses">${n ? n + " · See all" : "See all"}</a></div>
      <div class="${listCls}">${n ? list.slice(0, 5).map(missRow).join("") : '<div class="empty">No misses tonight</div>'}</div>`;
  }
  function activityTab() {
    if (!S.state) return navbar() + `<div class="sh"><h2>Activity</h2></div><div class="gut">${sk(480, null, "border-radius:14px")}</div>`;
    const rows = S.activity.flatMap(p => p.rows || []);
    const last = S.activity[S.activity.length - 1];
    if (rows.length) localStorage.setItem("desk.seen", rows[0].ts);
    const reps = latestReports();
    const html = navbar() + missesTeaser()
      + (reps.length ? `<div class="sh"><h2>Morning reports</h2></div><div class="list">${reps.map(reportRow).join("")}</div>` : "")
      + `<div class="sh"><h2>Activity</h2></div>
      <div class="list">${rows.length ? rows.map(actRow).join("") : '<div class="empty">Nothing yet tonight</div>'}</div>
      ${last && last.next ? `<div class="gut" style="text-align:center"><button class="link" id="older">Load older</button></div>` : ""}`;
    return { html, after() {
      const b = document.getElementById("older");
      if (b) b.onclick = async () => { try { S.activity.push(await get(last.next)); render(); } catch (e) { toast("Couldn't load older rows"); } };
    } };
  }

  const nqty = v => v == null || !isFinite(Number(v)) ? "—" : String(Number(v));
  function reportLabel(c) {
    return (c && (c.name || c.symbol)) || (c && c.mint ? c.mint.slice(0, 4) + "…" + c.mint.slice(-4) : "—");
  }
  function reportDate(d) {
    const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return d || "";
    return Number(m[3]) + " " + ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(m[2]) - 1] + " " + m[1];
  }
  function latestReports() { return (S.reports && S.reports.reports) || []; }
  function reportCoinLink(c) {
    const name = reportLabel(c);
    const page = c && c.mint ? `<a class="cl" href="${coinHref(c.mint)}">${esc(name)}</a>` : esc(name);
    return page + (c && c.link ? ext(c.link, `<span class="ter"> Open ›</span>`, "") : "");
  }
  function reportRow(r) {
    const pnl = r.pnl_usd, cls = pnl == null ? "ter" : pnl >= 0 ? "green" : "red";
    const when = [r.from, r.to].filter(Boolean).join(" → ");
    const trades = r.trades_closed == null ? "" : `${r.trades_closed} trade${r.trades_closed === 1 ? "" : "s"}`;
    return `<a class="row" href="#/report/${esc(r.date)}"><span class="main"><div class="t">Morning report · ${esc(reportDate(r.date))}</div>
      <div class="s">${esc([r.mode, when, trades].filter(Boolean).join(" · "))}</div></span>
      <span class="v ${cls}">${moneyS(pnl)}</span></a>`;
  }
  function reportTrade(t) {
    const pnl = t.pnl_usd, cls = pnl == null ? "ter" : pnl >= 0 ? "green" : "red";
    const sym = t.native_symbol ? " " + t.native_symbol : "";
    const io = (t.native_in != null || t.native_out != null) ? ` · ${nqty(t.native_in)} → ${nqty(t.native_out)}${esc(sym)}` : "";
    const hold = t.hold ? " · HOLD" : "";
    const rule = t.rule ? " · " + esc(t.rule) : (t.status && t.status !== "closed" ? " · " + esc(t.status) : "");
    return `<div class="row"><span class="main"><div class="t">${reportCoinLink(t)}</div>
      <div class="s wrap">${esc(t.chain || "solana")} · ${money(t.size_usd)} in${io}${rule}${hold}
      · ${esc(t.opened || "")}–${esc(t.closed || "open")} · fees ${money(t.fees_usd)}</div></span>
      <span class="v ${cls}">${pnl == null ? "open" : moneyS(pnl)}${t.pnl_pct == null ? "" : `<div class="s ${cls}">${sgn(t.pnl_pct, 1)}</div>`}</span></div>`;
  }
  function reportScreen(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return backbar("Activity", "#/activity") + `<div class="empty" style="padding-top:120px">No morning report for that day</div>`;
    if (S.missing[`reports/${date}.json`]) return backbar("Activity", "#/activity") + `<div class="empty" style="padding-top:120px">No morning report for ${esc(reportDate(date))}</div>`;
    const r = S.report[date];
    if (!r) return backbar("Activity", "#/activity") + `<div class="sh"><h2>Morning report</h2></div><div class="gut">${sk(120, null, "border-radius:14px")}${sk(280, null, "border-radius:14px;margin-top:16px")}${sk(400, null, "border-radius:14px;margin-top:16px")}</div>`;
    const pnl = r.pnl_usd, pcls = pnl == null ? "sec" : pnl >= 0 ? "green" : "red";
    const up = r.uptime || {};
    const down = (up.downtime || []).map(g => `${g.from}–${g.to} (${g.min} min)`).join(", ") || "none";
    const fees = "Fees paid " + money(r.fees_paid_usd) + " on closed trades (already in P&L)"
      + (r.fees_paid_open_entry_usd ? " + " + money(r.fees_paid_open_entry_usd) + " entry on open" : "");
    const native = Object.entries(r.native_totals || {}).map(([sym, v]) => {
      const miss = (v.in_missing ? ` (${v.in_missing} in n/a)` : "") + (v.out_missing ? ` (${v.out_missing} out n/a)` : "");
      return `<div class="kv"><span>${esc(sym)} in → out</span><span>${nqty(v.in)} → ${nqty(v.out)} ${esc(sym)}${esc(miss)}</span></div>`;
    }).join("");
    const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
    const sc = r.scanner || {};
    const by = sc.by_source ? Object.entries(sc.by_source).map(([k, v]) => `${k} ${v.passes} passed / ${v.kills} killed`).join(", ") : "";
    const kills = Object.entries(sc.kills_by_reason || {}).map(([reason, g]) => {
      const more = (g.count || 0) - ((g.coins || []).length);
      const names = (g.coins || []).map(reportCoinLink).join(", ");
      return `<div class="rptline"><div class="t">${esc(reason)} · ${g.count || 0}</div><div class="s wrap">${names}${more > 0 ? ` <span class="ter">… +${more} more</span>` : ""}</div></div>`;
    }).join("") || `<div class="empty">No kills.</div>`;
    const lines = (arr, fn, empty) => arr && arr.length ? arr.map(fn).join("") : `<div class="empty">${empty}</div>`;
    const refLine = x => `<div class="row"><span class="main"><div class="t">${reportCoinLink(x)}</div>
      <div class="s wrap">${esc([x.time, x.layer != null ? "layer " + x.layer + " " + (x.layer_name || "") : "", x.value || x.failed_rule || x.reason || ""].filter(Boolean).join(" · "))}${x.score != null ? " (score " + esc(x.score) + ")" : ""}</div></span></div>`;
    const skipLine = x => `<div class="row"><span class="main"><div class="t">${reportCoinLink(x)}</div>
      <div class="s wrap">pushed ${esc(x.pushed || "")} at ${price(x.signal_price)} · last ${price(x.last_price)} (${x.move_pct == null ? "—" : sgn(x.move_pct, 1)}) · high after ${price(x.high_after)}</div></span></div>`;
    const jev = r.jev || {}, xc = r.x_cost || {};
    const html = backbar("Activity", "#/activity") + `<div class="sh"><h2>Morning report · ${esc(reportDate(r.date))}</h2></div>
      <div class="note">${esc(r.mode || "")} · ${esc((r.night && r.night.from) || "")} → ${esc((r.night && r.night.to) || "")} (${esc((r.night && r.night.tz) || "Europe/Vilnius")})</div>
      ${r.layer8_down_kills ? `<div class="note red">Layer 8 was down: ${r.layer8_down_kills} coins went red on it.</div>` : ""}
      <div class="card rptsum"><div class="rptpnl ${pcls}">${moneyS(pnl)}</div><div class="s">P&L${r.pnl_includes_fees ? " after fees" : ""}</div>
        ${kv("Balance", `${money(r.balance_start)} → ${money(r.balance_end)}`)}
        ${kv("Trades closed", r.trades_closed == null ? "—" : String(r.trades_closed))}
        ${kv("Fees", fees)}
        ${native}
        ${kv("Coins seen", r.coins_seen == null ? "—" : String(r.coins_seen))}
        ${kv("Uptime", (up.pct == null ? "—" : up.pct + "%") + (up.up_minutes != null ? ` (${up.up_minutes}/${up.total_minutes} min)` : ""))}
        ${kv("Downtime", esc(down))}
        ${kv("Full PAPER night", r.full_paper_night ? "yes" : "no" + (r.full_paper_night_why ? " · " + esc(r.full_paper_night_why) : ""))}
      </div>
      ${r.open_at_end && r.open_at_end.length ? `<div class="sh"><h2>Still open at report time</h2></div><div class="list">${r.open_at_end.map(t => `<div class="row"><span class="main"><div class="t">${reportCoinLink(t)}${t.hold ? ' <span class="pill paper">HOLD</span>' : ""}</div>
        <div class="s wrap">${money(t.size_usd)} · ${nqty(t.native_in)} ${esc(t.native_symbol || "")} in · entry fee ${money(t.entry_fee_usd)} · entry ${price(t.entry_price)} · opened ${esc(t.opened || "")}</div></span></div>`).join("")}</div>` : ""}
      <div class="sh"><h2>Red trades</h2></div><div class="list">${lines(r.red_trades, reportTrade, "None.")}</div>
      <div class="sh"><h2>Green trades</h2></div><div class="list">${lines(r.green_trades, reportTrade, "None.")}</div>
      <div class="sh"><h2>Scanner · ${sc.passes == null ? "—" : sc.passes} passed, ${sc.kills == null ? "—" : sc.kills} killed</h2></div>
      ${by ? `<div class="note">${esc(by)}</div>` : ""}
      <div class="card">${kills}</div>
      <div class="sh"><h2>Auditor refusals</h2></div><div class="list">${lines(r.auditor_refusals, refLine, "None.")}</div>
      <div class="sh"><h2>Analyst rejects</h2></div><div class="list">${lines(r.analyst_rejects, refLine, "None.")}</div>
      ${r.executor_skips && r.executor_skips.length ? `<div class="sh"><h2>Executor skips</h2></div><div class="list">${r.executor_skips.map(refLine).join("")}</div>` : ""}
      <div class="sh"><h2>Coins you skipped</h2></div><div class="list">${lines(r.skipped_by_you, skipLine, "None.")}</div>
      <div class="sh"><h2>Jev</h2></div>
      <div class="note">Mode ${esc(jev.analyst_mode || "—")} · tokens ${jev.input_tokens == null ? "—" : esc(jev.input_tokens)} · cost ${money(jev.cost_usd)}${jev.note ? " · " + esc(jev.note) : ""}</div>
      <div class="sh"><h2>X buzz API</h2></div>
      <div class="note">Coins ${xc.coins == null ? "—" : xc.coins} · counts ${xc.counts == null ? "—" : xc.counts} · posts ${xc.posts == null ? "—" : xc.posts} · cost ${money(xc.cost_usd)}</div>
      `;
    return { html, after() {} };
  }

  function auditMint() { const a = card("auditor"); return a && a.current ? a.current.mint : null; }
  function auditScreen(arg) {
    if (!S.state) return backbar("Back", "#/home") + `<div style="width:220px;margin:16px auto">${sk(236)}</div><div class="gut">${sk(360, null, "border-radius:14px")}</div>`;
    const mint = arg || auditMint();
    const a = mint && S.audit[mint];
    if (!mint || (a && a.state === "none") || S.missing[`audit/${mint}.json`])
      return { html: backbar("Back", "#/home") + `<div class="empty" style="padding-top:120px">No coin taken apart yet</div>`, after() {} };
    if (!a) return backbar("Back", "#/home") + `<div style="width:220px;margin:16px auto">${sk(236)}</div><div class="gut">${sk(360, null, "border-radius:14px")}</div>`;
    const present = a.layers.filter(l => l.pass !== null).length;     // only layers the server sent
    const b = beam[mint] || (beam[mint] = { shown: RM() ? present : 0, running: false });
    if (RM()) b.shown = present;
    const discs = a.layers.map((l, i) => `<div class="disc ${i < b.shown ? (l.pass ? "ok" : "bad") : ""}" data-i="${i}" style="top:${i * 29}px">${i < b.shown ? `<span class="ck ${l.pass ? "green" : "red"}">${l.pass ? "✓" : "✕"}</span>` : ""}</div>`).join("");
    const head = a.header && b.shown >= present && a.state !== "running"
      ? `<div class="vt ${a.state === "rejected" ? "red" : "green"}">${esc(a.header.title)}</div><div class="vs">${esc(a.header.subtitle)}</div>`
      : `<div class="vt cyan">Taking apart...</div><div class="vs">${esc(a.name)}</div>`;
    const rows = a.layers.map((l, i) => `<div class="lrow"><span>${l.n} · ${esc(l.name)}</span><span class="lv ${i < b.shown ? (l.pass ? "" : "red") : "nc"}">${i < b.shown ? esc(l.value) : "not checked"}</span></div>`).join("");
    const html = backbar("Back", "#/home") + `<div class="coinhead"><a class="cname" href="${coinHref(mint)}">${logo(a.name, a.logo, 36)}${esc(a.name)}<span class="ter" style="font-size:17px;font-weight:400">Coin page ›</span></a></div>
      <div class="discs" id="discs">${discs}<div class="beam" id="beam"></div></div>
      <div class="verdict" id="verdict">${head}</div>
      <div class="list" id="lrows">${rows}</div>
      ${pumpCard(a.pump_indicator)}
      <div class="card"><div class="kv"><span>Take apart before buying</span><span class="switch ${a.auditor_enabled ? "on" : ""} locked"></span></div>
        <div class="note" style="padding:4px 0 0">Change it in Telegram: “set auditor enabled off” (asks twice).</div></div>
      <div class="spacer"></div>${coinLinkBar(a, mint)}`;
    return { html, after() { runBeam(mint, a, present); } };
  }
  function runBeam(mint, a, present) {
    const b = beam[mint];
    const beamEl = document.getElementById("beam");
    if (!beamEl) return;
    const waiting = a.state === "running" && present < 8;
    const place = i => { beamEl.style.top = (i * 29 + 11) + "px"; beamEl.style.opacity = 1; };
    if (b.running) return;
    if (b.shown >= present) {
      if (waiting && !RM()) place(present); else beamEl.style.opacity = 0;    // beam waits on the layer the server hasn't sent
      return;
    }
    b.running = true;
    const step = () => {
      const i = b.shown;
      if (!document.getElementById("beam")) { b.running = false; return; }
      place(i);
      setTimeout(() => {                                   // 350ms on the layer, then 150ms to green/red
        setTimeout(() => {
          b.shown = i + 1;
          const l = a.layers[i], d = view.querySelector(`.disc[data-i="${i}"]`);
          if (d) { d.className = "disc " + (l.pass ? "ok" : "bad"); d.innerHTML = `<span class="ck ${l.pass ? "green" : "red"}">${l.pass ? "✓" : "✕"}</span>`; }
          const r = view.querySelectorAll("#lrows .lrow .lv")[i];
          if (r) { r.className = "lv " + (l.pass ? "" : "red"); r.textContent = l.value; }
          if (b.shown < present) step();
          else { b.running = false; if (waiting) place(present); else { beamEl.style.opacity = 0; render(); } }
        }, 150);
      }, 350);
    };
    step();
  }

  // ---------- real OHLCV: GeckoTerminal public API (no key, CORS *), fetched by the phone; ~30 calls/min/IP limit ----------
  // One request per coin per 30s, at most one in flight, 60s back-off after a 429/error. Desk prices are the fallback.
  // Try the coin's pool first; on 404 (bonding-curve ids often miss), look up the token's pools on the right network
  // (solana / bsc / base) and use the highest-liquidity pool. Merge with desk prices and extend flat candles to now.
  const OHLC = {}; let gtBusy = false, gtPauseUntil = 0, gtQueue = [];
  const GT_POOL = {};   // mint -> resolved GT pool address
  // timeframe -> [GeckoTerminal endpoint, aggregate, seconds per candle]
  const TFS = { "1s": ["second", 1, 1], "1m": ["minute", 1, 60], "5m": ["minute", 5, 300], "15m": ["minute", 15, 900], "1h": ["hour", 1, 3600], "4h": ["hour", 4, 14400], "1d": ["day", 1, 86400] };
  const tfFor = (mint, ageH) => (QS.get("tf") && TFS[QS.get("tf")] ? QS.get("tf") : null) || S.tf[mint] || (ageH != null && ageH > 36 ? "1h" : ageH != null && ageH > 12 ? "15m" : ageH != null && ageH > 3 ? "5m" : "1m");
  const ohlcKey = (mint, ageH) => mint + "|" + tfFor(mint, ageH);
  function gtNet(c) {
    const ch = String((c && c.chain) || "solana").toLowerCase();
    if (ch.indexOf("bnb") >= 0 || ch === "bsc") return "bsc";
    if (ch.indexOf("base") >= 0) return "base";
    return "solana";
  }
  function gtFetch(url) {
    return fetch(url, { headers: { Accept: "application/json" }, referrerPolicy: "no-referrer", cache: "no-store" })
      .then(r => { if (r.status !== 200) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; } return r.json(); });
  }
  function gtParseOhlcv(j, step) {
    const l = (((j || {}).data || {}).attributes || {}).ohlcv_list || [];
    return l.map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], vol: +x[5] }))
      .filter(c => [c.t, c.o, c.h, c.l, c.c].every(isFinite)).sort((a, b) => a.t - b.t);
  }
  function gtPickPool(j, minLiq) {
    const arr = (j && j.data) || [];
    let best = null, bestLiq = -1;
    const floor = minLiq == null ? 0 : minLiq;
    arr.forEach(p => {
      const a = (p && p.attributes) || {};
      const id = (p && p.id) || "";
      const addr = a.address || (id.indexOf("_") >= 0 ? id.slice(id.indexOf("_") + 1) : id);
      const liq = +a.reserve_in_usd || 0;
      if (addr && liq >= floor && liq >= bestLiq) { best = addr; bestLiq = liq; }
    });
    return best ? { addr: best, liq: bestLiq } : null;
  }
  const DS_INFO = {};
  const LIVE_TICKS = {};  // mint -> [{t, c}] DexScreener prints while the page is open
  function dsCdn(mint) {
    return mint ? ("https://dd.dexscreener.com/ds-data/tokens/solana/" + encodeURIComponent(mint) + ".png") : null;
  }
  function dsFetch(mint, maxAgeMs) {
    if (!mint) return Promise.resolve(null);
    const hit = DS_INFO[mint];
    if (hit && !hit.failed && Date.now() - hit.at < (maxAgeMs != null ? maxAgeMs : 30000)) return Promise.resolve(hit);
    const url = "https://api.dexscreener.com/latest/dex/tokens/" + encodeURIComponent(mint);
    return fetch(url, { headers: { Accept: "application/json" }, referrerPolicy: "no-referrer", cache: "no-store" })
      .then(r => r.status === 200 ? r.json() : null)
      .then(j => {
        const pairs = ((j && j.pairs) || []).filter(p => p && p.pairAddress);
        pairs.sort((a, b) => (+((b.liquidity || {}).usd) || 0) - (+((a.liquidity || {}).usd) || 0));
        const top = pairs[0];
        const liq = top ? +((top.liquidity || {}).usd) || 0 : 0;
        const mcap = top && top.marketCap != null ? +top.marketCap : (top && top.fdv != null ? +top.fdv : null);
        const price = top && top.priceUsd != null ? +top.priceUsd : null;
        const logo = (top && ((top.info && top.info.imageUrl) || (top.baseToken && top.baseToken.logoURI))) || null;
        const info = { at: Date.now(), pair: top && top.pairAddress, liq, mcap: isFinite(mcap) ? mcap : null, price: isFinite(price) ? price : null, logo, failed: !top };
        DS_INFO[mint] = info;
        if (info.price != null) pushLiveTick(mint, info.price);
        return info;
      })
      .catch(() => { const info = { at: Date.now(), failed: true }; if (!DS_INFO[mint]) DS_INFO[mint] = info; return DS_INFO[mint]; });
  }
  function dsWanted(mint, cb) {
    if (!mint) return;
    const hit = DS_INFO[mint];
    if (hit && Date.now() - hit.at < 30000) return;
    dsFetch(mint).then(info => { if (cb && info && !info.failed) cb(info); });
  }
  function pushLiveTick(mint, px) {
    if (!mint || px == null || !isFinite(+px) || +px <= 0) return;
    const t = Date.now() / 1000;
    const arr = LIVE_TICKS[mint] || (LIVE_TICKS[mint] = []);
    const last = arr[arr.length - 1];
    if (last && t - last.t < 2 && last.c === +px) { last.t = t; return; }
    arr.push({ t, c: +px });
    if (arr.length > 400) arr.splice(0, arr.length - 400);
  }
  function ticksToCandles(mint, step) {
    step = step || 60;
    const arr = LIVE_TICKS[mint] || [];
    const by = new Map();
    arr.forEach(p => {
      const t = Math.floor(p.t / step) * step;
      const prev = by.get(t);
      if (!prev) by.set(t, { t, o: p.c, h: p.c, l: p.c, c: p.c, vol: 0 });
      else { prev.h = Math.max(prev.h, p.c); prev.l = Math.min(prev.l, p.c); prev.c = p.c; }
    });
    return [...by.values()].sort((a, b) => a.t - b.t);
  }
  function mergeDeskLive(mint, desk, step) {
    return mergeCandles(desk, ticksToCandles(mint, step), step || 60);
  }
  // Live prices: 1 request per second while the page is visible (DexScreener allows 300/min), one batched call for up
  // to 30 mints. Only re-renders when a price actually moved, and never while the user is dragging or inspecting a chart.
  const LIVE_VISIBLE_MS = 1000, LIVE_HIDDEN_MS = 30000;
  let liveTimer = null, liveBusy = false;
  function scheduleLive(ms) {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(liveTick, ms != null ? ms : (document.hidden ? LIVE_HIDDEN_MS : LIVE_VISIBLE_MS));
  }
  function liveMints() {
    const m = routeMint();
    if (m) return [m];
    const r = route(), out = [];
    const add = x => { if (x && SOL_CA.test(x) && out.indexOf(x) < 0 && out.length < 30) out.push(x); };
    if (r.name === "home") { try { openPositions().forEach(o => add(o.row && o.row.mint)); } catch (e) {} }
    if (r.name === "bot" && S.bot) (S.bot.book || S.bot.positions || []).forEach(p => { if (p && p.status !== "closed" && !p.closed_at) add(p.mint); });
    return out;
  }
  function dsFetchMany(mints) {
    if (mints.length === 1) return dsFetch(mints[0], LIVE_VISIBLE_MS - 100).then(i => { const o = {}; if (i && i.price != null) o[mints[0]] = i.price; return o; });
    const url = "https://api.dexscreener.com/latest/dex/tokens/" + mints.map(encodeURIComponent).join(",");
    return fetch(url, { headers: { Accept: "application/json" }, referrerPolicy: "no-referrer", cache: "no-store" })
      .then(r => r.status === 200 ? r.json() : null)
      .then(j => {
        const best = {};
        ((j && j.pairs) || []).forEach(p => {
          const m = p && p.baseToken && p.baseToken.address, liq = +((p.liquidity || {}).usd) || 0, px = p && p.priceUsd != null ? +p.priceUsd : NaN;
          if (!m || mints.indexOf(m) < 0 || !isFinite(px) || px <= 0) return;
          if (!best[m] || liq > best[m].liq) best[m] = { liq, px, pair: p.pairAddress, mcap: p.marketCap != null ? +p.marketCap : (p.fdv != null ? +p.fdv : null) };
        });
        const out = {};
        Object.keys(best).forEach(m => {
          const b = best[m], prev = DS_INFO[m] || {};
          DS_INFO[m] = Object.assign({}, prev, { at: Date.now(), price: b.px, liq: b.liq, pair: b.pair || prev.pair, mcap: isFinite(b.mcap) ? b.mcap : prev.mcap, failed: false });
          pushLiveTick(m, b.px); out[m] = b.px;
        });
        return out;
      });
  }
  function liveTick() {
    if (liveBusy) { scheduleLive(); return; }
    if (document.hidden) { scheduleLive(); return; }
    const mints = liveMints();
    if (!mints.length) { scheduleLive(); return; }
    liveBusy = true;
    const prev = {}; mints.forEach(m => { prev[m] = DS_INFO[m] && DS_INFO[m].price; });
    dsFetchMany(mints).then(px => {
      Object.keys(px).forEach(m => pushLiveTick(m, px[m]));
      const moved = Object.keys(px).some(m => px[m] !== prev[m]);
      if (!moved) return;
      if (document.querySelector("canvas.inspecting, canvas.linedrag, canvas.holding")) return;
      render();
    }).catch(() => {}).finally(() => { liveBusy = false; scheduleLive(); });
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { scheduleLive(0); } });
  scheduleLive(1500);

  function routeMint() {
    const r = route();
    if (r.name === "coin" && r.arg) return decodeURIComponent(r.arg);
    if (r.name === "bot" && r.arg && S.bot) {
      const bp = (S.bot.book || S.bot.positions || []).find(x => String(x.id) === String(decodeURIComponent(r.arg)));
      return (bp && bp.mint) || null;
    }
    return null;
  }
  function gtEnqueue(c) {
    const key = ohlcKey(c.mint, c.age_h);
    if (!gtQueue.some(q => q[0] === key)) gtQueue.push([key, c]);
  }
  function gtWanted(c) {
    if (!c || !c.mint) return;
    if (SHOT && FIXTURE) return;  // fixture only: use desk/coin.json, skip GT
    const mint = c.mint, tf = tfFor(mint, c.age_h), key = mint + "|" + tf, o = OHLC[key];
    const pool = GT_POOL[mint] || c.pool;
    const canLookup = !!(c.address || mint);
    if ((!pool && !canLookup) || (o && (o.loading || Date.now() - o.at < 30000))) return;
    if (gtBusy || Date.now() < gtPauseUntil) {
      gtEnqueue(c);
      OHLC[key] = Object.assign(o || { cs: [] }, { loading: true, waitUntil: gtPauseUntil });
      if (!gtBusy) setTimeout(gtNext, Math.max(0, gtPauseUntil - Date.now()) + 50);
      return;
    }
    gtBusy = true;
    const [ep, agg, step] = TFS[tf] || TFS["5m"];
    const net = gtNet(c);
    OHLC[key] = Object.assign(o || { cs: [] }, { loading: true });
    const token = c.address || mint;
    const hinted = pool && !GT_POOL[mint + ":miss:" + (c.pool || "")] ? pool : null;
    const lookupUrl = `https://api.geckoterminal.com/api/v2/networks/${net}/tokens/${encodeURIComponent(token)}/pools?page=1`;
    // Public GeckoTerminal pool OHLCV is minute|hour|day only; `second` is paid-plan and 401s.
    const pubEp = ep === "second" ? "minute" : ep;
    const pubAgg = ep === "second" ? 1 : agg;
    const parseStep = ep === "second" ? 60 : step;
    const ohlcvUrl = p => `https://api.geckoterminal.com/api/v2/networks/${net}/pools/${encodeURIComponent(p)}/ohlcv/${pubEp}?aggregate=${pubAgg}&limit=1000&currency=usd&include_empty_intervals=true`;
    const failSoft = e => {
      const msg = !e || !e.status || e.status === 429
        ? "GeckoTerminal busy · retry in 15s"
        : e.status === 401 ? "This timeframe isn’t on the public GeckoTerminal plan"
        : e.status === 404 ? "No GeckoTerminal candles for this pool"
        : "Couldn’t load GeckoTerminal candles";
      if (!e || !e.status || e.status === 429) {
        gtPauseUntil = Date.now() + 15000;
        OHLC[key] = Object.assign(OHLC[key] || { cs: [] }, { at: 0, loading: true, waitUntil: gtPauseUntil, error: msg });
        gtEnqueue(c);
      } else OHLC[key] = Object.assign(OHLC[key] || { cs: [] }, { at: Date.now(), loading: false, failed: true, error: msg });
    };
    const loadOhlcv = p => gtFetch(ohlcvUrl(p)).then(j => {
      const cs = gtParseOhlcv(j, parseStep);
      // A handful of dust-pool prints is worse than the desk series — keep looking.
      const minCs = step >= 3600 ? 1 : 5;
      if (!cs.length || cs.length < minCs) { const e = new Error("HTTP 404"); e.status = 404; throw e; }
      GT_POOL[mint] = p;
      OHLC[key] = { at: Date.now(), cs, label: tf, step, loading: false, pool: p };
    });
    const tryCands = cands => {
      const uniq = [];
      cands.forEach(p => { if (p && uniq.indexOf(p) < 0) uniq.push(p); });
      const next = i => {
        if (i >= uniq.length) { const e = new Error("HTTP 404"); e.status = 404; throw e; }
        return loadOhlcv(uniq[i]).catch(e => (e && e.status === 404) ? next(i + 1) : Promise.reject(e));
      };
      return next(0);
    };
    const resolvePools = () => Promise.all([
      gtFetch(lookupUrl).catch(() => null),
      dsFetch(token)
    ]).then(([gtj, ds]) => {
      const gtBest = gtPickPool(gtj, 50) || gtPickPool(gtj, 0);
      const dsPair = ds && ds.pair, dsLiq = (ds && ds.liq) || 0, gtLiq = (gtBest && gtBest.liq) || 0;
      const order = [];
      if (hinted) order.push(hinted);
      if (dsPair && dsLiq >= gtLiq) { order.push(dsPair); if (gtBest) order.push(gtBest.addr); }
      else { if (gtBest) order.push(gtBest.addr); if (dsPair) order.push(dsPair); }
      return tryCands(order);
    });
    const start = hinted
      ? loadOhlcv(hinted).catch(e => {
          if (e && e.status === 404 && canLookup) {
            GT_POOL[mint + ":miss:" + hinted] = true;
            return resolvePools();
          }
          throw e;
        })
      : resolvePools();
    start.catch(failSoft).finally(() => { gtBusy = false; setTimeout(gtNext, Math.max(0, gtPauseUntil - Date.now()) + 50);
      if (routeMint() === mint) render(); });
  }
  function gtNext() {
    if (gtBusy || Date.now() < gtPauseUntil || !gtQueue.length) return;
    const cur = routeMint();
    if (cur) {
      const idx = gtQueue.findIndex(q => q[1] && q[1].mint === cur);
      if (idx > 0) gtQueue.unshift(gtQueue.splice(idx, 1)[0]);
    }
    const q = gtQueue.shift(); if (!q) return;
    if (OHLC[q[0]]) { OHLC[q[0]].loading = false; OHLC[q[0]].at = 0; }
    gtWanted(q[1]);
  }
  // Desk fallback: db.prices 1-minute OHLC. A minute with one sample has o=c; open it at the previous close so the
  // body shows the move (both are real prices). Minutes with no sample are filled as flat dashes out to now.
  function deskCandles(list, step) {
    const one = []; let prev = null;
    const buck = (step && step > 0) ? step : 60;
    (list || []).forEach(c => { if (c.c == null) return; const raw = typeof c.t === "number" ? c.t : Date.parse(c.t) / 1000;
      if (!isFinite(raw)) return;
      const t = Math.floor(raw / Math.min(buck, 60)) * Math.min(buck, 60);
      const o = prev != null && c.o === c.c ? prev : c.o;
      const last = one.length ? one[one.length - 1] : null;
      if (last && last.t === t) {
        last.h = Math.max(last.h, c.h, o, c.c);
        last.l = Math.min(last.l, c.l, o, c.c);
        last.c = c.c;
        if (c.vol > 0) last.vol = (last.vol || 0) + c.vol;
      } else {
        one.push({ t, o, h: Math.max(c.h, o), l: Math.min(c.l, o), c: c.c, vol: c.vol });
      }
      prev = c.c; });
    if (!step || step <= 60) return one;
    const out = [];                                                    // aggregate 1m desk candles into the chosen timeframe
    one.forEach(c => { const b = Math.floor(c.t / step) * step, last = out[out.length - 1];
      if (last && last.t === b) { last.h = Math.max(last.h, c.h); last.l = Math.min(last.l, c.l); last.c = c.c;
        last.vol = (last.vol || 0) + (c.vol > 0 ? c.vol : 0); }
      else out.push({ t: b, o: c.o, h: c.h, l: c.l, c: c.c, vol: c.vol > 0 ? c.vol : 0 }); });
    return out;
  }
  function mergeCandles(gt, desk, step) {
    step = step || 60;
    const bucket = t => Math.floor(Number(t) / step) * step;
    const map = new Map();
    const ingest = (c, fromDesk) => {
      if (!c || c.t == null || !isFinite(c.t) || c.c == null) return;
      const t = bucket(c.t);
      const prev = map.get(t);
      if (!prev) { map.set(t, Object.assign({}, c, { t, desk: !!fromDesk })); return; }
      prev.h = Math.max(prev.h, c.h, c.c);
      prev.l = Math.min(prev.l, c.l, c.c);
      if (c.vol > 0) prev.vol = (prev.vol || 0) + c.vol;
      if (fromDesk) prev.desk = true;
    };
    (gt || []).forEach(c => ingest(c, false));
    (desk || []).forEach(c => ingest(c, true));
    // Latest desk tick updates the close of the current (partial) minute only.
    if (desk && desk.length) {
      const last = [...desk].reverse().find(c => c && c.c != null && isFinite(c.t));
      if (last) {
        const t = bucket(last.t);
        const prev = map.get(t) || Object.assign({}, last, { t });
        prev.c = last.c;
        prev.h = Math.max(prev.h, last.c);
        prev.l = Math.min(prev.l, last.c);
        if (last.px != null) prev.px = last.px;
        map.set(t, prev);
      }
    }
    return [...map.values()].sort((a, b) => a.t - b.t);
  }
  const dash = v => v == null ? "—" : v;
  const mcMode = () => { try { return localStorage.getItem("desk.mcmode") === "1"; } catch (e) { return false; } };
  const setMcMode = on => { try { localStorage.setItem("desk.mcmode", on ? "1" : "0"); } catch (e) { /* private mode */ } };
  const applyMcMode = on => { setMcMode(!!on); ["candles", "botcandles"].forEach(id => { const cvs = document.getElementById(id); if (cvs) cvs._lastC = null; }); render(); };
  function mcFactor(coin, px, extra) {
    extra = extra || {};
    const stats = (coin && coin.stats) || {};
    // Only pair a market cap with the price from the same source — never mix a live print with a stale cap.
    if (extra.mcap != null && extra.mcapPrice != null && +extra.mcapPrice > 0 && isFinite(+extra.mcap / +extra.mcapPrice))
      return +extra.mcap / +extra.mcapPrice;
    const cprice = coin && coin.price;
    if (stats.marketCap != null && cprice != null && +cprice > 0 && isFinite(+stats.marketCap / +cprice))
      return +stats.marketCap / +cprice;
    const price = (px != null && +px > 0) ? +px : cprice;
    const mcap = stats.marketCap != null ? +stats.marketCap : (extra.mcap != null ? +extra.mcap : null);
    if (mcap != null && price != null && price > 0 && isFinite(mcap / price)) return mcap / price;
    const supply = stats.supply != null ? +stats.supply : (coin && coin.supply != null ? +coin.supply : null);
    if (supply != null && supply > 0 && isFinite(supply)) return supply;
    if (extra.entryMcap != null && extra.entryPrice != null && +extra.entryPrice > 0 && isFinite(+extra.entryMcap / +extra.entryPrice))
      return +extra.entryMcap / +extra.entryPrice;
    return null;
  }

  function coinAgeLabel(c) {
    const t = c.launched_at ? Date.parse(c.launched_at) : NaN;
    const min = isFinite(t) ? (Date.now() - t) / 60000 : (c.age_h != null ? c.age_h * 60 : NaN);
    if (!isFinite(min) || min < 0) return "age —";
    if (min < 60) return Math.round(min) + "m old";
    if (min < 48 * 60) return Math.floor(min / 60) + "h old";
    return Math.floor(min / 1440) + "d old";
  }
  function chipCleared(chip) {
    const m = /^(\d+)\/(\d+)$/.exec(chip || "");
    return !!(m && m[1] === m[2] && +m[1] > 0);
  }

  // Live price: DexScreener (refreshed ~1s while this coin is on screen) wins over a lagged
  // GeckoTerminal candle close. GT / desk prints are fallbacks only when DexScreener has no print.
  function livePrice(mint, c, fallbackT) {
    const ticks = LIVE_TICKS[mint];
    const tick = ticks && ticks.length ? ticks[ticks.length - 1] : null;
    const ds = DS_INFO[mint] && !DS_INFO[mint].failed ? DS_INFO[mint] : null;
    const dsPx = tick ? tick.c : (ds && ds.price);
    if (dsPx != null && isFinite(+dsPx) && +dsPx > 0) return +dsPx;
    const g = OHLC[ohlcKey(mint, c && c.age_h)], last = g && g.cs && g.cs.length ? g.cs[g.cs.length - 1] : null;
    const deskT = c && c.price_ts ? Date.parse(c.price_ts) / 1000 : (fallbackT || 0);
    const cand = [];
    if (last && last.c != null && isFinite(+last.c) && +last.c > 0) cand.push({ t: last.t || 0, c: +last.c });
    if (c && c.price != null && isFinite(+c.price) && +c.price > 0) cand.push({ t: deskT || 0, c: +c.price });
    if (!cand.length) return null;
    cand.sort((a, b) => b.t - a.t);
    return cand[0].c;
  }
  // Pin the forming candle to a live DexScreener (or fallback) print. Missing live price → leave candles as-is.
  function applyLiveCandle(list, livePx, step, now) {
    if (!list || !list.length || livePx == null || !isFinite(+livePx) || +livePx <= 0) return list;
    const px = +livePx, stepS = (step > 0) ? step : 60;
    const nowT = (now != null && isFinite(+now)) ? +now : Date.now() / 1000;
    const t = Math.floor(nowT / stepS) * stepS;
    const out = list.map(c => Object.assign({}, c));
    const last = out[out.length - 1];
    if (last.t >= t) {
      last.c = px;
      last.h = Math.max(last.h == null ? px : last.h, px);
      last.l = Math.min(last.l == null ? px : last.l, px);
      return out;
    }
    const o = last.c;
    out.push({ t, o, h: Math.max(o, px), l: Math.min(o, px), c: px, vol: 0 });
    return out;
  }
  function tfZoomKeys(mint) {
    const keys = [mint];
    const r = route();
    if (r.name === "bot" && r.arg) keys.push("bot:" + decodeURIComponent(r.arg));
    return keys;
  }
  function applyTf(mint, tf) {
    if (!mint || !TFS[tf] || S.tf[mint] === tf) return false;
    S.tf[mint] = tf;
    tfZoomKeys(mint).forEach(k => {
      S.chartOff[k] = 0;
      if (S.chartSlotBy) S.chartSlotBy[k] = null;
      if (S.chartSlotBot) S.chartSlotBot[k] = null;
      if (S.chartZoomUser) S.chartZoomUser[k] = false;
    });
    ["candles", "botcandles"].forEach(id => {
      const cvs = document.getElementById(id);
      if (cvs) { cvs._st = Object.assign(cvs._st || {}, { off: 0, slot: undefined }); cvs._lastC = null; }
    });
    render();
    return true;
  }
  function bindTfButtons(mint) {
    if (!mint) return;
    view.querySelectorAll("[data-tf]").forEach(b => {
      b.onclick = e => { e.preventDefault(); applyTf(mint || b.dataset.mint, b.dataset.tf); };
    });
  }
  function drawCoinChart(cv, rawList, opts) {
    if (!cv || !window.DeskChart) return null;
    try {
      return DeskChart.candles(cv, rawList, null, opts);
    } catch (e) {
      try {
        const ctx = cv.getContext && cv.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, cv.width, cv.height);
        }
      } catch (e2) {}
      const wrap = cv.parentNode;
      if (wrap && !wrap.querySelector(".chartempty")) {
        const d = document.createElement("div");
        d.className = "chartempty";
        d.textContent = "Couldn’t draw this chart";
        wrap.appendChild(d);
      }
      return null;
    }
  }
  function chartSrc(mint, c) {

    const cur = tfFor(mint, c.age_h), g = OHLC[mint + "|" + cur];
    const wait = g && g.waitUntil && g.waitUntil > Date.now() ? Math.ceil((g.waitUntil - Date.now()) / 1000) : 0;
    const named = (c && c.candle_source) ? String(c.candle_source) : "";
    const liveN = (LIVE_TICKS[mint] || []).length;
    const src = g && g.cs && g.cs.length ? `${cur} · GeckoTerminal` + (cur === "1s" ? " (1m + live)" : "")
      : named && named !== "desk prices" && ((c.candles || []).length || liveN) ? `${cur} · ${named}`
      : ((c.candles || []).length || liveN) ? `${cur} · ${named || (liveN ? "DexScreener" : "desk prices")}`
      : (g && g.failed) ? (g.error || "Couldn’t load this chart")
      : (g ? g.loading : !!(c.pool || c.address)) ? (wait ? `GeckoTerminal busy · retry in ${wait}s` : `Loading ${cur}…`)
      : "";
    return `<span class="tfs" role="group" aria-label="Chart timeframe">${Object.keys(TFS).map(k => `<button type="button" data-tf="${k}" data-mint="${esc(mint)}" class="${k === cur ? "on" : ""}" aria-pressed="${k === cur}">${k}</button>`).join("")}</span><span class="srcl">${esc(src)}</span>`;
  }
  function hintCoin(mint) {
    if (!mint) return null;
    const newc = ((S.state && S.state.new_coins) || []).find(c => c && c.mint === mint);
    const bk = bookSnap() || {};
    const hold = (((bk.wallet && bk.wallet.holdings) || []).find(h => h && h.mint === mint))
      || (((S.state && S.state.wallet && S.state.wallet.holdings) || []).find(h => h && h.mint === mint));
    const bot = ((S.bot && (S.bot.book || S.bot.positions)) || []).find(p => p && p.mint === mint);
    const sc = card("scanner");
    const feed = ((sc && sc.feed) || []).find(f => f && f.mint === mint);
    const open = ((S.state && S.state.open_positions) || []).find(p => p && p.mint === mint);
    const miss = ((S.state && S.state.misses) || []).find(m => m && m.mint === mint);
    if (newc || hold || bot || feed || open || miss) return { newc, hold, bot, feed, open, miss };
    return null;
  }
  function stubCoin(mint) {
    const hint = hintCoin(mint);
    const ds = DS_INFO[mint] && !DS_INFO[mint].failed ? DS_INFO[mint] : null;
    if (!hint && !ds) return null;
    const newc = hint && hint.newc, hold = hint && hint.hold, bot = hint && hint.bot;
    const feed = hint && hint.feed, open = hint && hint.open, miss = hint && hint.miss;
    const launched = (newc && (newc.migrated_at || newc.launched_at)) || (feed && feed.migrated_at) || null;
    let ageH = (bot && bot.age_h) || (newc && newc.age_h) || null;
    if (ageH == null && launched) {
      const t = Date.parse(launched);
      if (isFinite(t)) ageH = Math.max(0, (Date.now() - t) / 3600000);
    }
    const price = (ds && ds.price) || (newc && newc.price) || (bot && bot.price) || (open && open.price) || null;
    const mcap = (ds && ds.mcap) || (newc && (newc.marketCap != null ? newc.marketCap : newc.mcap)) || (bot && bot.mcap) || null;
    const liq = (ds && ds.liq) || (newc && newc.liquidityUsd) || (feed && feed.liquidityUsd) || null;
    return {
      _stub: true, mint, address: mint, chain: "solana",
      name: (newc && newc.name) || (hold && (hold.name || hold.symbol)) || (bot && bot.name)
        || (feed && feed.name) || (open && open.name) || (miss && miss.name) || null,
      symbol: (newc && newc.symbol) || (hold && hold.symbol) || (bot && bot.symbol) || (feed && feed.symbol) || "",
      logo: (newc && newc.logo) || (hold && hold.logo) || (bot && bot.logo) || (feed && feed.logo) || (ds && ds.logo) || null,
      price, price_ts: ds && ds.at ? new Date(ds.at).toISOString() : null,
      pool: (ds && ds.pair) || (newc && newc.pool) || (bot && bot.pool) || null,
      candles: (bot && bot.candles) || [],
      candle_source: (bot && bot.candle_source) || (ds && ds.price ? "DexScreener" : null),
      launched_at: launched, age_h: ageH,
      stats: {
        marketCap: mcap, liquidityUsd: liq,
        volume24h: newc && newc.volume24h, volume1h: newc && newc.volume1h,
        holders: newc && newc.holders, change24h: newc && (newc.change24h != null ? newc.change24h : newc.p24),
        change1h: newc && (newc.change1h != null ? newc.change1h : newc.p1),
        buys1h: newc && newc.buys1h, sells1h: newc && newc.sells1h
      }
    };
  }
  function coinScreen(mint) {
    const loading = backbar("Back", "#/home") + `<div class="gut">${sk(34, "60%")}${sk(18, "40%", "margin-top:8px")}${sk(56, "50%", "margin-top:14px")}</div>
      <div class="gut" style="margin-top:14px">${sk(260)}</div><div class="gut" style="margin-top:16px">${sk(130, null, "border-radius:14px")}</div>`;
    if (!S.state) return loading;
    const real = S.coin[mint] && !S.coin[mint]._stub ? S.coin[mint] : S.coin[mint];
    const c = (real && !real._stub) ? real : (real || stubCoin(mint));
    if (!c) {
      dsWanted(mint, () => render());
      if (!S.missing[`coin/${mint}.json`]) return loading;
      if (!DS_INFO[mint]) return loading;
      return { html: backbar("Back", "#/home") + `<div class="empty" style="padding-top:120px">Not on the desk tonight</div>`, after() {} };
    }
    if (!c.stats) c.stats = {};
    const p = c.position, x = c.exit;
    const chipOk = chipCleared(c.audit_chip);
    const open = !!(p && p.open);
    const left = x ? `${Math.floor(x.timeout_left_s / 3600)}h ${Math.floor(x.timeout_left_s % 3600 / 60)}m` : null;
    const sold = p && !open ? soldAt(p.closed_at) : "";
    const reason = p && !open ? (p.exitReason || "").trim() : "";
    const closedMark = p && !open ? posMark(p, mint, c) : null;
    const chg = (open && p.since_entry_pct != null) ? [p.since_entry_pct, "since entry"]
      : (p && !open && closedMark && closedMark.pct != null) ? [closedMark.pct, "sold"]
      : c.stats.change24h != null ? [c.stats.change24h, "24h"] : c.stats.change1h != null ? [c.stats.change1h, "1h"] : null;
    const closedPill = (p && !open)
      ? `<span class="pill closedp">Closed${sold ? " · sold " + esc(sold) : ""}${reason ? " · " + esc(reason) : ""}</span>`
      : (p && open && p.halfSold ? `<span class="pill greenp">Half sold${p.halfPnlUsd != null ? " · " + moneyS(p.halfPnlUsd) : ""}</span>` : "");
    const botHeld = ((S.bot && (S.bot.book || S.bot.positions)) || []).find(b => b && b.mint === mint && b.status !== "closed" && b.hold);
    const holdPill = botHeld ? `<a class="pill holdp" href="#/bot/${esc(botHeld.id)}">HOLD · bot #${esc(botHeld.id)}</a>` : "";
    const chgLabel = chg ? (chg[1] === "sold" ? "sold" : chg[1]) : "";
    const IC = { mc: '<path d="M4 19V9m5 10V5m5 14v-7m5 7V3"/>', liq: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
      vol: '<path d="M3 17l5-5 4 4 8-9"/><path d="M15 7h5v5"/>', hold: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4a3 3 0 0 1 0 6m2 4c2 .7 3 2.6 3 6"/>',
      v1: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>', bs: '<path d="M7 17V7l-3 3m3-3 3 3M17 7v10l-3-3m3 3 3-3"/>' };
    const tile = (ic, k, v) => `<div class="tile"><svg viewBox="0 0 24 24">${IC[ic]}</svg><div class="k">${k}</div><div class="vv">${v}</div></div>`;
    // Market cap toggle: price readouts switch to implied market cap = currentMC * (thatPrice / currentPrice), constant
    // supply. No current MC or price = n/a, never a made-up number. Saved in localStorage.
    const dsLive = DS_INFO[mint] && !DS_INFO[mint].failed ? DS_INFO[mint] : null;
    const curP = livePrice(mint, c) ?? c.price;
    const fac = mcFactor(c, curP, {
      mcap: dsLive && dsLive.mcap, mcapPrice: dsLive && dsLive.price,
      entryMcap: p && (p.entryMcap != null ? p.entryMcap : p.entry_mcap),
      entryPrice: p && (p.entryPrice != null ? p.entryPrice : p.entry_price)
    });
    const curMC = (fac != null && curP != null && curP > 0) ? curP * fac : ((dsLive && dsLive.mcap) || c.stats.marketCap || null);
    const mcOn = mcMode();
    const disp = v => !mcOn ? price(v) : v == null || fac == null ? "n/a" : kfmt(v * fac);
    const mcTile = `<button type="button" class="tile tog${mcOn ? " on" : ""}" id="mctog" aria-pressed="${mcOn}"><svg viewBox="0 0 24 24">${IC.mc}</svg>
      <div class="k">Market cap <span class="tgl">${mcOn ? "showing MC · tap for price" : "tap to show MC"}</span></div><div class="vv">${kfmt(curMC)}</div></button>`;
    const au = S.audit[mint];
    const audit = au && au.layers ? `<div class="sh"><h2>Audit</h2><a href="#/audit/${encodeURIComponent(mint)}">${esc(c.audit_chip || "")} ›</a></div>
      <div class="list glass checklist">${au.layers.map(l => `<div class="ck"><span class="tk ${l.pass === true ? "ok" : l.pass === false ? "bad" : "nc"}">${l.pass === true ? "✓" : l.pass === false ? "✕" : "–"}</span>
        <span class="cn">${l.n} · ${esc(l.name)}</span><span class="cv ${l.pass === false ? "red" : l.pass == null ? "ter" : ""}">${esc(l.value == null ? "—" : l.value)}</span></div>`).join("")}</div>` : "";
    const html = backbar("Back", "#/home") + `<div class="coinhead">
        <div class="cname">${logo(c.name || mint, c.logo, 48)}<span class="cnm"><span>${esc(c.name || mint.slice(0, 4) + "…" + mint.slice(-3))}</span>
          <span class="sec sm">${esc(c.symbol || "")} · ${esc(c.chain)} · ${coinAgeLabel(c)}</span></span>
          ${c.audit_chip ? `<a href="#/audit/${encodeURIComponent(mint)}" class="chip ${chipOk ? "ok" : "bad"}">🛡 ${esc(c.audit_chip)}</a>` : ""}</div>
        <button type="button" class="pricerow" id="pricetog" aria-pressed="${mcOn}" aria-label="${mcOn ? "Show token price" : "Show market cap"}"><span class="big pricebig glow">${mcOn ? tick("m" + mint, fac == null ? null : (livePrice(mint, c) == null ? null : livePrice(mint, c) * fac), v => v == null ? "n/a" : kfmt(v)) : tick("p" + mint, livePrice(mint, c), price)}</span>${mcOn ? `<span class="ter sm mclbl">MC</span>` : ""}
          ${chg ? `<span class="cpill lg2 ${chg[0] >= 0 ? "up" : "down"}">${chg[0] >= 0 ? "▲" : "▼"} ${Math.abs(chg[0]).toFixed((chg[1] === "since entry" || chg[1] === "sold") ? 2 : 1)}% <span class="ter">${esc(chgLabel)}</span></span>` : ""}
          ${closedPill}${holdPill}
          <span class="mctip">${mcOn ? "tap to show price" : "tap to show market cap"}</span></button>
      </div>
      <div class="chartcard glass" id="chartcard"><div class="chsrc">${chartSrc(mint, c)}</div>
        <div class="zoomrow"><span class="zoomctl" role="group" aria-label="Chart zoom"><button type="button" id="zout" aria-label="Zoom out">−</button><button type="button" id="zfit" aria-label="Show all candles">All</button><button type="button" id="zin" aria-label="Zoom in">+</button></span><span class="zoomhint">pinch or drag</span></div>
        <div class="chartwrap" style="position:relative"><canvas id="candles"></canvas><i id="breath" class="breath" hidden></i><div class="chshim"></div></div></div>
      <div class="tiles">${mcTile}${tile("liq", "Liquidity", kfmt(c.stats.liquidityUsd))}
        ${tile("vol", "24h volume", kfmt(c.stats.volume24h))}${tile("hold", "Holders", c.stats.holders == null ? "—" : c.stats.holders.toLocaleString())}
        ${tile("v1", "1h volume", kfmt(c.stats.volume1h))}${tile("bs", "1h buys / sells", c.stats.buys1h == null ? "—" : c.stats.buys1h + " / " + dash(c.stats.sells1h))}</div>
      <div class="chg glass">${[["5m", c.stats.change5m], ["1h", c.stats.change1h], ["24h", c.stats.change24h]].map(([k, v]) =>
        `<div><span class="k">${k}</span><span class="${v == null ? "ter" : v >= 0 ? "green" : "red"}">${v == null ? "—" : sgn(v, 1)}</span></div>`).join("")}</div>
      ${c.pendingBuy && (!p || c.pendingBuy.add) ? `<div class="card glass"><h3>${c.pendingBuy.add ? "Add" : "Ticket"} · ${money(c.pendingBuy.sizeUsd)}</h3>
          ${c.pendingBuy.sizeNative != null ? `<div class="kv"><span class="sec">${esc(c.pendingBuy.nativeSymbol || "SOL")}</span><span>${nqty(c.pendingBuy.sizeNative)} ${esc(c.pendingBuy.nativeSymbol || "")}</span></div>` : ""}
          <div class="kv"><span class="sec">Share of stack</span><span>${c.pendingBuy.stackPct == null ? "—" : c.pendingBuy.stackPct + "%"}</span></div>
          <div class="s wrap">${c.pendingBuy.add ? "This is how much the desk wants to add on this dip." : "This is how much the desk sized for this coin."}</div></div>` : ""}
      ${p ? `<div class="card glass poscard"><h3>Your position · ${esc(p.agent)}</h3>
          ${posPnlBlock(p, mint, c)}
          <div class="kv"><span class="sec">Entry${mcOn ? " MC" : ""}</span><span>${disp(p.entryPrice)}</span></div>
          ${p.hold ? `<div class="kv"><span class="sec">Hold</span><span>owner hold · no stop / trail / timeout (rug still exits)</span></div>` : ""}
          ${p.halfSold ? `<div class="kv"><span class="sec">Half sold</span><span class="${p.halfPnlUsd == null ? "" : p.halfPnlUsd >= 0 ? "green" : "red"}">${p.halfPnlUsd == null ? "yes · rest trailing" : moneyS(p.halfPnlUsd) + " realized · rest trailing"}</span></div>` : ""}
          <div class="kv"><span class="sec">${esc(p.nativeSymbol || "SOL")} in</span><span>${nat(p.nativeIn)}</span></div>
          <div class="kv"><span class="sec">Entry fee</span><span>${p.entryFeeUsd == null ? "n/a" : money(p.entryFeeUsd)}</span></div>
          ${p.open ? manualBlock(p, mint) : ""}
          ${p.open ? "" : `<div class="kv"><span class="sec">Exit${mcOn ? " MC" : ""} · ${esc(p.exitReason)}</span><span>${disp(p.exitPrice)}</span></div>
          <div class="kv"><span class="sec">${esc(p.nativeSymbol || "SOL")} out</span><span>${nat(p.nativeOut)}</span></div>
          <div class="kv"><span class="sec">Fees (in + out)</span><span>${p.feesUsd == null ? "n/a" : money(p.feesUsd)}</span></div>`}</div>` : ""}
      ${x ? `<div class="card glass"><h3>Exit</h3>
          <div class="kv"><span class="sec">Stop line · -${x.stop_pct}%</span><span class="red">${disp(x.stop_line)}</span></div>
          <div class="kv"><span class="sec">Trail line · ${x.trail_pct}%</span><span class="${x.trail_active ? "green" : "ter"}">${x.trail_active ? disp(x.trail_line) : "not active yet"}</span></div>
          <div class="kv"><span class="sec">Time left to timeout</span><span>${p && p.hold ? "on hold · no auto-sell (rug still exits)" : left}</span></div></div>` : ""}
      ${audit}
      <div class="note mono">${esc(mint)}</div>
      <div class="spacer"></div>${coinLinkBar(c, mint)}`;
    return { html, after() {
      bindManual(p, mint);
      dsWanted(mint, () => render());
      gtWanted(c);
      const tf = tfFor(mint, c.age_h), step = (TFS[tf] || TFS["5m"])[2], g = OHLC[mint + "|" + tf], gt = g && g.cs && g.cs.length ? g.cs : null;
      const cv = document.getElementById("candles");
      S.chartSlotBy = S.chartSlotBy || {};
      S.chartZoomUser = S.chartZoomUser || {};
      const userZ = !!S.chartZoomUser[mint];
      const saved = S.chartOff[mint] != null || S.chartSlotBy[mint] != null;
      if (cv && saved) {
        cv._st = Object.assign(cv._st || {}, {
          off: S.chartOff[mint] || 0,
          slot: S.chartSlotBy[mint] || (cv._st && cv._st.slot)
        });
      }
      const wrap = document.getElementById("chartcard");
      if (wrap) wrap.classList.toggle("loading", !!(g && g.loading && !gt));
      const desk = mergeDeskLive(mint, deskCandles(c.candles, step), step);
      const livePx = livePrice(mint, c);
      const base = applyLiveCandle(mergeCandles(gt, desk, step), livePx, step), k = mcOn ? fac : 1;
      const list = k == null ? [] : k === 1 ? base : base.map(q => ({ ...q, o: q.o * k, h: q.h * k, l: q.l * k, c: q.c * k }));
      const sc = v => v == null || k == null ? null : v * k;
      const rawList = k == null ? [] : list.map(q => {
        const px = k === 1 ? q.c : (q.c / k);
        return { ...q, px, mc: (fac != null && px != null && isFinite(px)) ? px * fac : null };
      });
      const ath = athFrom(c, base);
      const draft = S.lineDraft[mint] || {};
      const lines = (k == null) ? [] : posChartLines(p && p.entryPrice, p && p.open ? p.lines : null, p && p.open ? draft : {}, ath, sc, { exit: p && !p.open ? p.exitPrice : null, fmt: mcOn ? kfmt : price });
      const lastC = drawCoinChart(cv, rawList,
                        { loading: !!(c.pool || c.address) && (!g || g.loading) && !base.length, step, min: 1, fmt: mcOn ? kfmt : undefined,
                          lines, entryLine: null,
                          fit: !userZ && !saved,
                          until: Date.now() / 1000,
                          live: livePx == null || k == null ? null : (k === 1 ? livePx : livePx * k),
                          livePx, liveMc: fac != null && livePx != null ? livePx * fac : null,
                          emptyText: mcOn && k == null ? "Market cap n/a" : undefined,
                          volume: volOn(),
                          mcFmt: kfmt,
                          tip: (candle, info) => {
                            const when = info && info.time ? info.time : "";
                            const px = candle.px != null ? candle.px : candle.c;
                            const mc = candle.mc;
                            return `<div class="t">${esc(when)}</div><div><span class="k">Price</span> ${esc(price(px))}</div>` +
                              (mc != null ? `<div><span class="k">MC</span> ${esc(kfmt(mc))}</div>` : "");
                          },
                          onDragEnd: (id, px, kind) => {
                            if (!p || !p.open || !p.entryPrice) return;
                            const raw = (k && k !== 1) ? px / k : px;
                            const entry = p.entryPrice;
                            S.lineDraft[mint] = S.lineDraft[mint] || {};
                            if (kind === "sl" || id === "sl") {
                              const pct = 100 * (1 - raw / entry);
                              S.lineDraft[mint].slPrice = raw; S.lineDraft[mint].slPct = pct;
                              S.slDraft[mint] = String(Math.round(Math.abs(pct) * 10) / 10);
                            } else if (kind === "tp" || id === "tp") {
                              const pct = 100 * (raw / entry - 1);
                              S.lineDraft[mint].tpPrice = raw; S.lineDraft[mint].tpPct = pct;
                              S.tpDraft[mint] = String(Math.round(pct * 10) / 10);
                            }
                            render();
                          }
                        });
      const flipMc = e => { e.preventDefault(); applyMcMode(!mcMode()); };
      const tg = document.getElementById("mctog");
      if (tg) tg.onclick = flipMc;
      const pg = document.getElementById("pricetog");
      if (pg) pg.onclick = flipMc;
      if (cv) {
        const persistZoom = () => { if (cv._st) { S.chartOff[mint] = cv._st.off; S.chartSlotBy[mint] = cv._st.slot; saveSlot(cv); } };
        cv.addEventListener("pointerup", () => { persistZoom(); });
        const doZoom = (dir, fromUser) => {
          if (!window.DeskChart) return;
          DeskChart.zoom(cv, dir);
          if (fromUser) S.chartZoomUser[mint] = dir !== "fit";
          persistZoom();
        };
        const zout = document.getElementById("zout"), zin = document.getElementById("zin"), zfit = document.getElementById("zfit");
        if (zout) zout.onclick = e => { e.preventDefault(); doZoom("out", true); };
        if (zin) zin.onclick = e => { e.preventDefault(); doZoom("in", true); };
        if (zfit) zfit.onclick = e => { e.preventDefault(); doZoom("fit", false); };
        const ensureFit = () => {
          if (userZ || !cv._st || !cv._info) return;
          const pw = Math.max(1, (cv.clientWidth || 0) - 64);
          const used = (cv._info.slots || 0) * (cv._st.slot || 0);
          if (cv._info.slots && (used < pw - 8 || used > pw + 0.5)) doZoom("fit");
        };
        ensureFit();
        requestAnimationFrame(ensureFit);
      }
      breathe(lastC);
      bindTfButtons(mint);
    } };
  }

  function pickerRow(key, label, value, group) {
    const hex = toInputHex(value);
    const on = colorTarget.key === key && colorTarget.group === (group || "ui");
    return `<label class="picker${on ? " on" : ""}"><span class="sw" style="background:${hex}"><input type="color" data-ckey="${esc(key)}" data-cgroup="${esc(group || "ui")}" value="${hex}" aria-label="${esc(label)}"></span><span class="plab">${esc(label)}</span><input class="phex" type="text" value="${hex}" maxlength="7" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="${esc(label)} hex" data-ckey="${esc(key)}" data-cgroup="${esc(group || "ui")}"></label>`;
  }
  function accountTab() {
    if (!S.state || !S.account) return navbar() + `<div class="sh"><h2>Account</h2></div><div class="gut">${sk(120, null, "border-radius:14px")}${sk(220, null, "border-radius:14px;margin-top:16px")}${sk(400, null, "border-radius:14px;margin-top:16px")}</div>`;
    const a = S.account;
    const grp = (S.state && new URLSearchParams(location.hash.split("?")[1] || "").get("sec")) || null;
    const order = [...AGENTS, "desk"];
    const groups = Object.entries(a.settings).sort((x, y) => order.indexOf(x[0]) - order.indexOf(y[0])).map(([sec, list]) => `<div class="grp" id="sec-${esc(sec)}">${esc(sec === "desk" ? "Desk" : TITLE[sec] || sec)}</div>
      <div class="list">${list.map(s => {
        const num = typeof s.value === "number" && s.min != null;
        return `<div class="setrow"><div class="sl"><span>${esc(s.name.replace(/_/g, " "))}</span><span class="val">${esc(s.value)}</span></div>
          ${num ? `<input type="range" disabled min="${s.min}" max="${s.max}" step="any" value="${s.value}" aria-label="${esc(s.name)}">` : ""}</div>`;
      }).join("")}</div>`).join("");
    const tc = a.ticket_check && a.ticket_check.message;
    const html = navbar() + `<div class="sh"><h2>Account</h2></div>
      <div class="list">
        <div class="row"><span class="main"><div class="t">Mode</div><div class="s wrap">Type “paper” or “live” in Telegram. LIVE asks you to type LIVE and needs 1 full PAPER night.</div></span>
          <span class="seg"><span class="${a.mode === "PAPER" ? "on" : ""}">PAPER</span><span class="${a.mode === "LIVE" ? "on" : ""}">LIVE</span></span></div>
        <div class="row"><span class="main"><div class="t">Stack</div><div class="s wrap">${a.mode === "LIVE" ? "Set in Telegram: “stack 20”" : "PAPER balance, starts at " + money(a.paper_start_stack)}</div></span><span class="v">${money(a.stack)}</span></div>
        ${tc ? `<div class="row"><span class="main"><div class="s orange">${esc(tc)}</div></span></div>` : ""}
        <div class="row"><span class="main"><div class="t">Trading</div><div class="s wrap">Desk fills are paper. On-chain spending is only the LIVE auto wallet once it is funded.</div></span></div>
      </div>
      <div class="grp">App</div>
      <div class="list">
        <div class="setrow" id="uipref">
          <div class="sl"><span>Layout</span></div>
          <div class="s wrap">${esc(UIS[uiId()].blurb)} Editorial, Block, Halo, and Blotter are full redesigns. The first five stay as they are. Your colors work on every look.</div>
          <div class="dswatches" id="uiseg" role="group" aria-label="Layout">${UI_IDS.map(id =>
            `<button type="button" class="dswatch${uiId() === id ? " on" : ""}" data-ui="${id}" aria-pressed="${uiId() === id}" aria-label="${esc(UIS[id].label)}"><i class="dprev ${id}"></i><span>${esc(UIS[id].label)}</span></button>`).join("")}</div>
        </div>
        <div class="setrow" id="typepref">
          <div class="sl"><span>Text size</span></div>
          <div class="seg wide" id="typeseg" role="group" aria-label="Text size">
            <button type="button" data-type="default" class="${typeId() === "default" ? "on" : ""}" aria-pressed="${typeId() === "default"}">Default</button>
            <button type="button" data-type="large" class="${typeId() === "large" ? "on" : ""}" aria-pressed="${typeId() === "large"}">Large</button>
          </div>
        </div>
        <div class="setrow" id="denspref">
          <div class="sl"><span>Spacing</span></div>
          <div class="seg wide" id="densseg" role="group" aria-label="Spacing">
            <button type="button" data-density="comfortable" class="${densId() === "comfortable" ? "on" : ""}" aria-pressed="${densId() === "comfortable"}">Comfortable</button>
            <button type="button" data-density="compact" class="${densId() === "compact" ? "on" : ""}" aria-pressed="${densId() === "compact"}">Compact</button>
          </div>
        </div>
        <div class="setrow" id="radpref">
          <div class="sl"><span>Corners</span></div>
          <div class="seg wide" id="radseg" role="group" aria-label="Corners">
            <button type="button" data-radius="soft" class="${radId() === "soft" ? "on" : ""}" aria-pressed="${radId() === "soft"}">Soft</button>
            <button type="button" data-radius="sharp" class="${radId() === "sharp" ? "on" : ""}" aria-pressed="${radId() === "sharp"}">Sharp</button>
          </div>
        </div>
        <div class="setrow" id="fontpref">
          <div class="sl"><span>Font</span></div>
          <div class="seg wide" id="fontseg" role="group" aria-label="Font">
            <button type="button" data-font="default" class="${fontId() === "default" ? "on" : ""}" aria-pressed="${fontId() === "default"}">Default</button>
            <button type="button" data-font="rounded" class="${fontId() === "rounded" ? "on" : ""}" aria-pressed="${fontId() === "rounded"}">Rounded</button>
          </div>
        </div>
        <div class="setrow" id="fxpref">
          <div class="sl"><span>Effects</span></div>
          <div class="s wrap">Calm turns off glows, shadows, and pulsing status dots.</div>
          <div class="seg wide" id="fxseg" role="group" aria-label="Effects">
            <button type="button" data-fx="full" class="${fxId() === "full" ? "on" : ""}" aria-pressed="${fxId() === "full"}">Full</button>
            <button type="button" data-fx="calm" class="${fxId() === "calm" ? "on" : ""}" aria-pressed="${fxId() === "calm"}">Calm</button>
          </div>
        </div>
        <div class="setrow" id="volpref">
          <div class="sl"><span>Chart volume</span></div>
          <div class="s wrap">Volume bars under the candlesticks. Off gives the price more room.</div>
          <div class="seg wide" id="volseg" role="group" aria-label="Chart volume">
            <button type="button" data-vol="1" class="${volOn() ? "on" : ""}" aria-pressed="${volOn()}">On</button>
            <button type="button" data-vol="0" class="${volOn() ? "" : "on"}" aria-pressed="${!volOn()}">Off</button>
          </div>
        </div>
        <div class="setrow" id="mcpref">
          <div class="sl"><span>Price readouts</span></div>
          <div class="s wrap">Token price or implied market cap, on the coin price, chart, entry, and stop. You can also tap the price or the Market cap tile.</div>
          <div class="seg wide" id="mcseg" role="group" aria-label="Price readouts">
            <button type="button" data-mc="0" class="${mcMode() ? "" : "on"}" aria-pressed="${!mcMode()}">Price</button>
            <button type="button" data-mc="1" class="${mcMode() ? "on" : ""}" aria-pressed="${mcMode()}">Market cap</button>
          </div>
        </div>
        <div class="setrow" id="themepref">
          <div class="sl"><span>App colors</span></div>
          <div class="s wrap">A starting palette for the whole app. Pick your own colors just below.</div>
          <div class="swatches" id="themes" role="group" aria-label="App colors">${Object.entries(THEMES).map(([id, th]) =>
            `<button type="button" class="swatch${themeId() === id ? " on" : ""}" data-theme="${id}" aria-pressed="${themeId() === id}" aria-label="${esc(th.label)}"><i class="swbg" style="background:${th.bg}"><b style="background:${th.accent}"></b></i><span>${esc(th.label)}</span></button>`).join("")}</div>
        </div>
        <div class="setrow" id="custompref">
          <div class="sl"><span>Your colors</span></div>
          <div class="s wrap">Tap a palette to color the whole app, or pick a row below and use a chip — or the color picker — to set that part yourself. These sit on top of the starting palette. Reset clears them.</div>
          <div class="pswatches" id="palettes" role="group" aria-label="Color palettes">${Object.entries(COLOR_PALETTES).map(([id, p]) =>
            `<button type="button" class="pswatch${paletteId() === id ? " on" : ""}" data-palette="${id}" aria-pressed="${paletteId() === id}" aria-label="${esc(p.label)}"><i class="pstripes"><b style="background:${p.bg}"></b><b style="background:${p.card}"></b><b style="background:${p.accent}"></b><b style="background:${p.green}"></b><b style="background:${p.red}"></b></i><span>${esc(p.label)}</span></button>`).join("")}</div>
          <div class="chips" id="colorchips" role="group" aria-label="Color chips">${CHIP_COLORS.map(h =>
            `<button type="button" class="chipc" data-hex="${h}" style="background:${h}" aria-label="${h}"></button>`).join("")}</div>
          <div class="pickers" id="colorpick">${(() => {
            const base = THEMES[themeId()] || THEMES.midnight, t = withCustom(base), c = candlePair(t);
            return COLOR_KEYS.map(k => pickerRow(k.key, k.label, t[k.key], "ui")).join("") +
              CANDLE_COLOR_KEYS.map(k => pickerRow(k.key, k.label, c[k.key], "candle")).join("");
          })()}</div>
          <button type="button" class="link" id="resetcolors"${hasCustomColors() ? "" : " hidden"}>Reset custom colors</button>
        </div>
        <div class="setrow" id="candlepref">
          <div class="sl"><span>Candlestick colors</span></div>
          <div class="s wrap">Presets, or Custom to use the candle colors you picked above.</div>
          <div class="swatches" id="candlesel" role="group" aria-label="Candlestick colors">${Object.entries(CANDLES).map(([id, ch]) => {
            const up = id === "classic" ? THEMES[themeId()].green : (ch.up === "text" ? THEMES[themeId()].text : ch.up);
            const down = id === "classic" ? THEMES[themeId()].red : ch.down;
            return `<button type="button" class="swatch${candleId() === id ? " on" : ""}" data-candle="${id}" aria-pressed="${candleId() === id}" aria-label="${esc(ch.label)}"><i class="csticks"><b style="background:${up}"></b><b style="background:${down}"></b></i><span>${esc(ch.label)}</span></button>`;
          }).join("")}${(() => {
            const c = candlePair(withCustom(THEMES[themeId()] || THEMES.midnight));
            return `<button type="button" class="swatch${candleId() === "custom" ? " on" : ""}" data-candle="custom" aria-pressed="${candleId() === "custom"}" aria-label="Custom"><i class="csticks"><b style="background:${c.up}"></b><b style="background:${c.down}"></b></i><span>Custom</span></button>`;
          })()}</div>
        </div>
        <div class="setrow" id="appver">
          <div class="sl"><span>App version</span><span class="val">${APP_VERSION}</span></div>
          <div class="s wrap">If this isn’t ${APP_VERSION}, the phone is still on an old copy. Close the app from the app switcher and reopen it.</div>
        </div>
      </div>
      <div class="grp">Notifications</div>
      <div class="list">
        <div class="row"><span class="main"><div class="t">Telegram</div><div class="s">${a.telegram.connected ? "Connected · pushes come here" : "Not connected"}</div></span><span class="${a.telegram.connected ? "green" : "red"}">${a.telegram.connected ? "●" : "○"}</span></div>
        <div class="row"><span class="main"><div class="t">Send test push</div><div class="s">Type “status” in Telegram to get one.</div></span></div>
        <div class="row"><span class="main"><div class="t">Web push</div><div class="s wrap">${esc(a.web_push.note)}</div></span></div>
      </div>
      <div class="note">${esc(a.settings_note)}</div>
      ${groups}`;
    return { html: html.replace('class="row-in"', 'style="display:flex;flex:1;align-items:center;gap:12px"'), after() {
      document.querySelectorAll("#mcseg [data-mc]").forEach(b => b.onclick = e => { e.preventDefault(); applyMcMode(b.dataset.mc === "1"); });
      document.querySelectorAll("#uiseg [data-ui]").forEach(b => b.onclick = e => { e.preventDefault(); setPref("desk.ui", b.dataset.ui, UI_IDS); });
      document.querySelectorAll("#typeseg [data-type]").forEach(b => b.onclick = e => { e.preventDefault(); setPref("desk.type", b.dataset.type, ["default", "large"]); });
      document.querySelectorAll("#densseg [data-density]").forEach(b => b.onclick = e => { e.preventDefault(); setPref("desk.density", b.dataset.density, ["comfortable", "compact"]); });
      document.querySelectorAll("#radseg [data-radius]").forEach(b => b.onclick = e => { e.preventDefault(); setPref("desk.radius", b.dataset.radius, ["soft", "sharp"]); });
      document.querySelectorAll("#fontseg [data-font]").forEach(b => b.onclick = e => { e.preventDefault(); setPref("desk.font", b.dataset.font, ["default", "rounded"]); });
      document.querySelectorAll("#fxseg [data-fx]").forEach(b => b.onclick = e => { e.preventDefault(); setPref("desk.fx", b.dataset.fx, ["full", "calm"]); });
      document.querySelectorAll("#volseg [data-vol]").forEach(b => b.onclick = e => { e.preventDefault(); setPref("desk.vol", b.dataset.vol, ["1", "0"]); });
      document.querySelectorAll("#themes [data-theme]").forEach(b => b.onclick = e => { e.preventDefault(); setTheme(b.dataset.theme); });
      document.querySelectorAll("#candlesel [data-candle]").forEach(b => b.onclick = e => { e.preventDefault(); setCandles(b.dataset.candle); });
      const onPick = ev => {
        const el = ev.target, key = el.dataset.ckey, group = el.dataset.cgroup;
        if (!key) return;
        const h = parseHex(el.value);
        if (!h) {
          if (ev.type === "change" || ev.type === "blur") {
            const base = withCustom(THEMES[themeId()] || THEMES.midnight);
            const v = group === "candle" ? candlePair(base)[key] : base[key];
            el.value = toInputHex(v);
          }
          return;
        }
        setCustom(key, h, group);
      };
      document.querySelectorAll("#colorpick input").forEach(el => {
        el.addEventListener("input", onPick);
        el.addEventListener("change", onPick);
        if (el.classList.contains("phex")) el.addEventListener("blur", onPick);
      });
      const setTarget = (key, group) => {
        colorTarget = { key, group: group || "ui" };
        document.querySelectorAll("#colorpick .picker").forEach(row => {
          const inp = row.querySelector("input[data-ckey]");
          const on = inp && inp.dataset.ckey === key && inp.dataset.cgroup === colorTarget.group;
          row.classList.toggle("on", !!on);
        });
      };
      document.querySelectorAll("#colorpick .picker").forEach(row => {
        const inp = row.querySelector("input[data-ckey]");
        if (!inp) return;
        row.addEventListener("click", () => setTarget(inp.dataset.ckey, inp.dataset.cgroup));
        row.querySelectorAll("input").forEach(el => el.addEventListener("focus", () => setTarget(inp.dataset.ckey, inp.dataset.cgroup)));
      });
      document.querySelectorAll("#colorchips [data-hex]").forEach(b => b.onclick = ev => { ev.preventDefault(); setCustom(colorTarget.key, b.dataset.hex, colorTarget.group); });
      document.querySelectorAll("#palettes [data-palette]").forEach(b => b.onclick = ev => { ev.preventDefault(); applyPalette(b.dataset.palette); });
      const rst = document.getElementById("resetcolors");
      if (rst) rst.onclick = ev => { ev.preventDefault(); resetCustomColors(); };
      const inv = document.getElementById("invite");
      if (inv) inv.onclick = async () => {
        toast("Invites were removed");
      };
      if (grp) { const el = document.getElementById("sec-" + grp); if (el) el.scrollIntoView(); }
    } };
  }

  function gate() {
    return `<div class="gate"><h1>Open the desk link</h1><p>Type “status” to your Grok Bot in Telegram, copy the desk link it sends, and paste it here.</p>
      <input id="gl" class="gin" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the desk link">
      <button id="gb" class="gbtn">Open desk</button><p id="ge" class="gerr" hidden>That isn't a desk link. Copy the whole link from Telegram.</p></div>`;
  }
  function bindGate() {
    const b = document.getElementById("gb"); if (!b) return;
    b.onclick = () => { const v = (document.getElementById("gl").value || "").trim();
      const m = v.match(/[#?&]d=([^&\s]+)/); const dp = m ? decodeURIComponent(m[1]).trim() : "";
      if (dp.length < 32) { document.getElementById("ge").hidden = false; return; }
      localStorage.setItem("desk.d", dp); location.replace(location.pathname + location.search + "#/home?d=" + encodeURIComponent(dp)); location.reload(); };
  }

  // ---------- render / routing ----------
  // ---------- v28 Desk tab: Strategy · PnL calendar · Journal · Settings (desk.json, read-only) ----------
  const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const pctS = v => v == null ? "—" : (v >= 0 ? "+" : "") + Number(v).toFixed(1) + "%";
  const agoS = iso => { if (!iso) return "never"; const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    return s < 120 ? Math.round(s) + "s ago" : s < 7200 ? Math.round(s / 60) + " min ago" : Math.floor(s / 3600) + "h " + Math.round(s % 3600 / 60) + "m ago"; };
  const vilnius = iso => { if (!iso) return "—"; try { return new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/Vilnius", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }); } catch (e) { return iso; } };
  function deskSeg() {
    const cur = S.deskTab || "strategy";
    return `<div class="gut"><div class="seg wide dseg" id="dseg" role="tablist">${[["strategy","Strategy"],["pnl","PnL"],["journal","Journal"],["settings","Settings"]]
      .map(([k, l]) => `<button type="button" data-dt="${k}" class="${cur === k ? "on" : ""}">${l}</button>`).join("")}</div></div>`;
  }

  const PRESET_LABEL = {normal:"Normal", loose:"Loose", sniping:"Sniping", mix:"Mix"};
  const LEG_LABEL = {sniper:"Sniper", whale:"Whale Tail", momentum:"Momentum", dip:"Dip Hunter", snipe:"Snipe"};
  const WEIGHT_LABEL = {alive:"still-alive coins", organic:"organic activity", flush:"sell-pressure (flush)", chase:"chase / FOMO risk"};
  function dashNum(s) { return String(s == null ? "" : s).replace(/-/g, "–"); }
  function wrPct(v) { return v == null || !isFinite(Number(v)) ? "—" : Math.round(Number(v)) + "%"; }
  function expPct(v) {
    if (v == null || !isFinite(Number(v))) return "—";
    const n = Number(v), a = Math.abs(n);
    const body = (a >= 10 ? a.toFixed(0) : a.toFixed(1)) + "%";
    return (n > 0 ? "+" : n < 0 ? "−" : "") + body;
  }
  function bucketLabel(dim, key) {
    if (!key || key === "unknown") return null;
    const k = String(key);
    if (dim === "score_band") return "Coins scored " + dashNum(k);
    if (dim === "age") return ({
      "<5m": "Coins under 5 min old", "5-15m": "Coins 5–15 min old", "15-60m": "Coins 15–60 min old",
      "1-3h": "Coins 1–3 hours old", ">3h": "Coins over 3 hours old"
    })[k] || ("Coins aged " + k);
    if (dim === "mc") return "Market cap " + dashNum(k);
    if (dim === "holders") return dashNum(k) + " holders";
    if (dim === "vol") return "1h volume " + dashNum(k);
    if (dim === "bs") return ({"buys>sells": "More buys than sells", "sells>buys": "More sells than buys", even: "Buys and sells roughly even"})[k] || k;
    if (dim === "liq") return "Liquidity " + dashNum(k);
    if (dim === "leg") return (LEG_LABEL[k] || k) + " leg";
    if (dim === "tod") return "Trades in the " + k + " (Europe/Vilnius)";
    if (dim === "exit") return "Exits by " + k;
    if (dim === "book") return ({PAPER: "PAPER trades", LIVE: "LIVE trades", bot: "Bot trades", BOT: "Bot trades"})[k] || (k + " trades");
    return dim + " " + k;
  }
  function bucketSentence(b) {
    const label = bucketLabel(b.dim, b.key);
    if (!label) return "";
    const n = b.n, won = wrPct(b.win_rate), avg = expPct(b.expectancy);
    return label + ": " + n + " trade" + (n === 1 ? "" : "s") + ", won " + won + ", average " + avg + " per trade";
  }
  function plainWhy(why) {
    const w = String(why || "").trim();
    if (!w) return "";
    let m = w.match(/score (\d+\s*-\s*\d+) expectancy (-?[\d.]+)% over (\d+) trades/i);
    if (m) {
      const exp = Number(m[2]);
      return "coins scored " + dashNum(m[1].replace(/\s+/g, "")) + " " + (exp < 0 ? "lose" : "win") + " on average";
    }
    m = w.match(/(\d+) pumped misses scored just under ([\d.]+)/i);
    if (m) return m[1] + " missed coins that later pumped scored just under " + m[2];
    m = w.match(/^(\w+): expectancy (-?[\d.]+)%[^→]*→\s*(size up|size down|disable|enable)/i);
    if (m) {
      const leg = LEG_LABEL[m[1]] || m[1];
      const exp = Number(m[2]);
      return "the " + leg + " leg " + (exp < 0 ? "loses" : "wins") + " on average";
    }
    m = w.match(/^(\w+): winners avg /i);
    if (m) return "winners and losers differ on that signal";
    if (/owner reset to defaults/i.test(w)) return "you reset this setting to its default";
    return w.replace(/→/g, "—").replace(/\bn=(\d+)/g, "from $1 trades");
  }
  function changeSentence(a) {
    const key = a && a.key != null ? String(a.key) : "";
    const oldV = a && a.old, newV = a && a.new;
    const because = plainWhy(a && a.why);
    const tail = because ? " because " + because : "";
    const verb = (oldN, newN) => Number(newN) > Number(oldN) ? "raised" : Number(newN) < Number(oldN) ? "lowered" : "kept";
    if (key === "analyst.min_score")
      return verb(oldV, newV) + " the minimum score from " + oldV + " to " + newV + tail;
    const wm = key.match(/^analyst\.w_(\w+)$/);
    if (wm)
      return verb(oldV, newV) + " the weight for " + (WEIGHT_LABEL[wm[1]] || wm[1]) + " from " + oldV + " to " + newV + tail;
    const mm = key.match(/^mix\.(\w+)\.size_mult$/);
    if (mm)
      return verb(oldV, newV) + " the " + (LEG_LABEL[mm[1]] || mm[1]) + " ticket size from " + oldV + "× to " + newV + "×" + tail;
    const em = key.match(/^mix\.(\w+)\.enabled$/);
    if (em) {
      const on = String(newV) === "true" || newV === 1 || newV === true;
      return "turned the " + (LEG_LABEL[em[1]] || em[1]) + " leg " + (on ? "on" : "off") + tail;
    }
    const tm = key.match(/^risk\.(.+_trail_pct)$/);
    if (tm)
      return verb(oldV, newV) + " the " + tm[1].replace(/_/g, " ") + " from " + oldV + "% to " + newV + "%" + tail;
    if (!key) return (oldV != null ? oldV + " → " + newV : "") + tail;
    return key.replace(/[._]/g, " ") + ": " + oldV + " → " + newV + tail;
  }
  function calAmt(usd) {
    if (usd == null || !isFinite(Number(usd))) return "";
    const v = hasEur() ? usdToEur(usd) : Number(usd);
    if (v == null || !isFinite(v)) return "";
    const sym = hasEur() ? "€" : "$";
    const abs = Math.abs(v);
    const n = abs >= 10 ? String(Math.round(abs)) : abs.toFixed(1);
    return (v > 0 ? "+" : v < 0 ? "−" : "") + sym + n;
  }
  function learningCard(d) {
    const L = d.learning || {};
    const on = L.enabled !== false;
    const c = L.counts || {};
    const last = L.last_run;
    const closed = c.n_closed || 0;
    const parts = [];
    if (c.n_paper) parts.push(c.n_paper + " PAPER");
    if (c.n_live) parts.push(c.n_live + " LIVE");
    if (c.n_bot) parts.push(c.n_bot + " bot");
    const data = closed + " closed" + (parts.length ? " (" + parts.join(", ") + ")" : "")
      + " · " + (c.n_pumped || 0) + " pumped misses / " + (c.n_misses || 0) + " with a later price";
    const applied = L.applied || [];
    const hist = L.history || [];
    const need = L.min_sample || 20;
    const buckets = (L.buckets || []).filter(b => b.n >= 5).slice(0, 5);
    const changes = (applied.length ? applied : hist.slice(0, 4)).map(a =>
      `<div class="row"><span class="main"><div class="t">${esc(changeSentence(a))}</div></span></div>`
    ).join("");
    const btxt = buckets.map(b => { const s = bucketSentence(b); return s ? `<div class="learnline${b.expectancy < 0 ? " dn" : b.expectancy > 0 ? " up" : ""}">${esc(s)}</div>` : ""; }).join("");
    const when = last && last.ts ? vilnius(last.ts) + " Europe/Vilnius" : "no run yet";
    const btn = (pl, label) => { const l = tgLink(pl); return l ? `<a class="mbtn${pl === "learn_off" ? " ghost" : ""}" href="${esc(l)}" target="_blank" rel="noopener">${esc(label)}</a>` : ""; };
    return `<div class="sh"><h2>Learning</h2><span class="pill ${on ? "greenp" : ""}">${on ? "ON" : "OFF"}</span></div>
      <div class="card learncard">
        <div class="s wrap">${esc(data)}. A group needs at least ${esc(need)} closed trades before a setting can change, and only soft settings move, by a small step. Scam checks, the $1M cap, bot limits and withdraw rules never change this way.</div>
        <div class="s wrap ter" style="margin-top:6px">Last run: ${esc(when)}${last && last.reason ? " · " + esc(last.reason) : ""}${last && last.error ? " · error, last good settings kept" : ""}</div>
        <div class="s" style="margin-top:10px;font-weight:650">${applied.length ? "What changed" : (hist.length ? "Recent changes" : "What changed")}</div>
        <div class="list" style="margin-top:6px">${changes || '<div class="row"><span class="main"><div class="s">No automatic changes yet.</div></span></div>'}</div>
        ${btxt ? `<div class="learnlines">${btxt}</div>` : `<div class="s wrap" style="margin-top:8px">Not enough trades in any group yet to show a pattern (Mix fills are not tagged in the older book).</div>`}
        <div class="botbtns" style="margin-top:10px">${on ? btn("learn_off", "Turn off") : btn("learn_on", "Turn on")}${btn("learn", "Status")}${btn("learn_reset", "Reset defaults")}</div>
      </div>`;
  }
  function strategyView(d) {
    const st = d.strategy || {}, v = st.values || {};
    const fmtV = (k, x) => x == null ? "—" : k === "scanner.min_volume_h1_usd" ? "$" + Number(x).toLocaleString("en-US") + " 1h vol"
      : k === "scanner.feed_max_room" ? x + " in room" : k === "executor.stack_pct" ? x + "% per coin"
      : k === "scanner.newpairs_poll_s" ? "poll " + x + "s" : (x ? "pairs < " + x + " min" : "any pair age");
    const card = p => {
      const on = st.active === p.name, link = tgLink("strategy_" + p.name);
      return `<div class="stcard${on ? " on" : ""}"><div class="sth"><span class="stn">${esc(p.label)}</span>${on ? '<span class="pill greenp">Active</span>' : ""}</div>
        <div class="s wrap">${esc(p.blurb)}</div>
        <div class="stv">${Object.entries(p.values).map(([k, x]) => `<span class="chipv">${esc(fmtV(k, x))}</span>`).join("")}</div>
        ${on ? "" : link ? `<a class="mbtn" href="${esc(link)}" target="_blank" rel="noopener">Switch to ${esc(p.label)}</a>` : ""}</div>`;
    };
    const ls = st.last_switch;
    const deskBoards = [["live_auto","LIVE auto"],["paper_bot","Copy bot"],["PAPER","PAPER"]].map(([id, label]) => {
      const cards = mixCards(id) || [];
      const chips = activeStratChips(id);
      const grid = cards.length ? `<div class="mixgrid">${cards.map(c => mixCard(c, { bot: id !== "PAPER" })).join("")}</div>` : "";
      if (!chips && !grid) return "";
      return `<div class="mixbook"><div class="sh"><h2>${esc(label)}</h2></div>${chips}${grid}</div>`;
    }).join("");
    const mixBlock = deskBoards ? `<div class="sh"><h2>What each bot buys with</h2></div>${deskBoards}` : "";
    return learningCard(d) + `<div class="sh"><h2>Strategy</h2><span class="sec">${esc(st.label || "—")}</span></div>
      <div class="gut stlist">${(st.presets || []).map(card).join("")}</div>
      <div class="list"><div class="row"><span class="main"><div class="t">Now</div><div class="s wrap">${Object.entries(v).map(([k, x]) => esc(fmtV(k, x))).join(" · ")}</div></span></div>
      ${ls ? `<div class="row"><span class="main"><div class="t">Last switch</div><div class="s">${esc(PRESET_LABEL[ls.old] || ls.old || "?")} → ${esc(PRESET_LABEL[ls.new] || ls.new)} · ${esc(vilnius(ls.ts))} (Europe/Vilnius)</div></span></div>` : ""}</div>
      ${mixBlock}
      <div class="gut s wrap" style="margin-top:10px">A switch opens the desk bot in Telegram: tap Start. Hard scam checks, the name blocklist, X check, socials and PAPER/LIVE never change with a strategy.</div>`;
  }
  function pnlView(d) {
    const MODE_ORDER = ["LIVE", "BOT", "COPY", "PAPER"];
    const daysBy = d.pnl_days || {};
    const mode = S.pnlMode && MODE_ORDER.includes(S.pnlMode) ? S.pnlMode
      : (d.mode === "LIVE" ? "LIVE" : "PAPER");
    const days = daysBy[mode] || [], by = {};
    days.forEach(x => by[x.date] = x);
    const today = new Date(), tz = new Date(today.toLocaleString("en-US", { timeZone: "Europe/Vilnius" }));
    const ym = S.pnlMonth || `${tz.getFullYear()}-${String(tz.getMonth() + 1).padStart(2, "0")}`;
    const [Y, M] = ym.split("-").map(Number);
    const first = new Date(Date.UTC(Y, M - 1, 1)), nd = new Date(Date.UTC(Y, M, 0)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7;
    const monthRows = days.filter(x => x.date.startsWith(ym));
    const mt = monthRows.reduce((a, x) => ({ pnl: a.pnl + x.pnl_usd, n: a.n + x.trades, w: a.w + x.wins, l: a.l + x.losses, inv: a.inv + (x.invested_usd || 0) }), { pnl: 0, n: 0, w: 0, l: 0, inv: 0 });
    const maxAbs = Math.max(0.01, ...monthRows.map(x => Math.abs(x.pnl_usd)));
    const todayKey = `${tz.getFullYear()}-${String(tz.getMonth() + 1).padStart(2, "0")}-${String(tz.getDate()).padStart(2, "0")}`;
    let cells = "";
    for (let i = 0; i < lead; i++) cells += `<div class="cd empty"></div>`;
    for (let dd = 1; dd <= nd; dd++) {
      const key = `${ym}-${String(dd).padStart(2, "0")}`, x = by[key];
      const a = x ? Math.min(1, 0.38 + 0.62 * Math.abs(x.pnl_usd) / maxAbs) : 0;
      const col = x ? (x.pnl_usd >= 0 ? `rgba(0,200,90,${0.28 + a * 0.42})` : `rgba(255,69,58,${0.28 + a * 0.42})`) : "";
      cells += `<button type="button" class="cd${x ? (x.pnl_usd >= 0 ? " up" : " dn") : ""}${key === todayKey ? " today" : ""}${S.pnlDay === key ? " sel" : ""}" data-day="${key}" ${col ? `style="background:${col}"` : ""}>
        <span class="dn1">${dd}</span>${x ? `<span class="dv">${esc(calAmt(x.pnl_usd))}</span>` : ""}</button>`;
    }
    const prev = M === 1 ? `${Y - 1}-12` : `${Y}-${String(M - 1).padStart(2, "0")}`, next = M === 12 ? `${Y + 1}-01` : `${Y}-${String(M + 1).padStart(2, "0")}`;
    const sel = S.pnlDay && by[S.pnlDay];
    const dayRow = x => `<div class="row"><span class="main"><div class="t">${esc(reportDate(x.date))}</div>
        <div class="s">${x.trades} trade${x.trades === 1 ? "" : "s"} · ${x.wins}W / ${x.losses}L${x.fees_usd ? " · fees " + money(x.fees_usd) : ""}</div></span>
        <span class="v ${x.pnl_usd >= 0 ? "green" : "red"}">${moneyS(x.pnl_usd)}<div class="s ${x.pnl_usd >= 0 ? "green" : "red"}" style="text-align:right">${pctS(x.pct)}</div></span></div>`;
    const tradeRow = it => {
      const href = it.mint ? coinHref(it.mint) : "";
      const tag = href ? "a" : "div";
      const extra = href ? ` href="${esc(href)}"` : "";
      const when = it.closed_at ? vilnius(it.closed_at) : "";
      const why = [it.exit_reason, when].filter(Boolean).join(" · ");
      const cls = it.pnl_usd == null ? "ter" : it.pnl_usd >= 0 ? "green" : "red";
      return `<${tag} class="row"${extra}><span class="main"><div class="t">${esc(it.name || "—")}${stratPill(it.strategy)}</div>
        <div class="s wrap">${esc(why)}</div></span>
        <span class="v ${cls}">${it.pnl_usd != null ? moneyS(it.pnl_usd) : (it.pnl_sol != null ? ((it.pnl_sol >= 0 ? "+" : "−") + Math.abs(it.pnl_sol).toFixed(3) + " SOL") : "—")}${it.pnl_pct != null ? `<div class="s ${cls}" style="text-align:right">${pctS(it.pnl_pct)}</div>` : ""}</span></${tag}>`;
    };
    const dayDetail = sel ? `<div class="sh"><h2 style="font-size:17px">${esc(reportDate(sel.date))}</h2>
        <span class="sec">${sel.trades} trade${sel.trades === 1 ? "" : "s"} · ${sel.wins}W / ${sel.losses}L</span>
        <span class="v ${sel.pnl_usd >= 0 ? "green" : "red"}" style="margin-left:auto">${moneyS(sel.pnl_usd)}</span></div>
        <div class="list pnltrades">${(sel.items && sel.items.length) ? sel.items.map(tradeRow).join("") : dayRow(sel)}</div>` : "";
    const MODE_LABEL = {LIVE: "Live", BOT: "Auto", COPY: "Copy", PAPER: "Paper"};
    const modeBtns = MODE_ORDER.map(m => `<button type="button" data-pm="${m}" role="tab" aria-selected="${m === mode ? "true" : "false"}" class="${m === mode ? "on" : ""}">${MODE_LABEL[m]}</button>`).join("");
    return `<div class="sh"><h2>PnL calendar</h2></div>
      <div class="gut"><div class="seg wide pmodes" id="pmode" role="tablist" aria-label="PnL book">${modeBtns}</div>
      <div class="calcard">
        <div class="calh"><button type="button" class="calnav" data-month="${prev}" aria-label="Previous month">‹</button>
          <div class="calt"><div class="t">${MON[M - 1]} ${Y} · ${mode}</div><div class="calsum ${mt.pnl >= 0 ? "green" : "red"}">${mt.n ? moneyS(Math.round(mt.pnl * 100) / 100) : '<span class="ter">no closed trades</span>'}</div>
          <div class="s">${mt.n ? mt.n + " trades · " + mt.w + "W / " + mt.l + "L" + (mt.inv ? " · " + pctS(100 * mt.pnl / mt.inv) : "") : "No closed trades this month"}</div></div>
          <button type="button" class="calnav" data-month="${next}" aria-label="Next month">›</button></div>
        <div class="calw">${["M","T","W","T","F","S","S"].map(x => `<span>${x}</span>`).join("")}</div>
        <div class="calg">${cells}</div></div></div>
      ${dayDetail}
      <div class="sh"><h2>Daily PnL</h2><span class="sec">realized · ${mode}</span></div>
      <div class="list">${days.length ? days.slice().reverse().slice(0, 31).map(dayRow).join("") : '<div class="empty">No closed trades yet</div>'}</div>
      <div class="gut s wrap" style="margin-top:10px">Closed trades only, by Europe/Vilnius day, fees included. Live, LIVE auto, Copy and Paper are kept apart. Refunded rugs are left out. Tap a day to see that day’s trades. Telegram: pnl today · pnl week · pnl month.</div>`;
  }
  function journalView(d) {
    const ls = d.lessons, jr = d.journal || [];
    const tagCls = t => /rugged|dumped|stop|gave back|quiet|loss|too early/.test(t) ? "redp" : "greenp";
    const lesson = ls ? `<div class="list"><div class="row"><span class="main"><div class="t">Lessons · ${esc(ls.night || "")}</div><div class="s wrap">${esc(ls.summary || "")}</div>
        ${ls.findings && ls.findings.tags ? `<div class="stv">${Object.entries(ls.findings.tags).slice(0, 6).map(([k, n]) => `<span class="pill ${tagCls(k)}">${esc(k)} ${n}</span>`).join("")}</div>` : ""}</span></div>
        ${(ls.applied || []).map(a => `<div class="row"><span class="main"><div class="t">${esc(changeSentence(a))}</div></span></div>`).join("")}
        ${(ls.proposals || []).map(p => `<div class="row"><span class="main"><div class="s wrap">💡 ${esc(p)}</div></span></div>`).join("")}
        ${!(ls.applied || []).length ? `<div class="row"><span class="main"><div class="s">No automatic changes in the last run.</div></span></div>` : ""}</div>`
      : `<div class="list"><div class="empty">First lessons after the next 08:00 night report</div></div>`;
    const row = r => `<div class="row jrow"><span class="main"><div class="t">${r.mint ? `<a class="cl" href="${coinHref(r.mint)}">${esc(r.name || r.mint.slice(0, 4) + "…")}</a>` : esc(r.name || "—")} <span class="ter">· ${esc(r.mode)}</span></div>
        <div class="s wrap">${esc(vilnius(r.closed_at))} · held ${r.hold_min == null ? "—" : Math.round(r.hold_min) + " min"} · ${esc(r.exit_reason || "")}${r.peak_pct != null ? " · peak " + pctS(r.peak_pct) : ""}</div>
        <div class="s wrap ter">${esc(r.entry_reason || "")}${r.source ? " · " + esc(r.source) : ""}${r.chain ? " · " + esc(r.chain) : ""}</div>
        <div class="stv">${(r.tags || []).map(t => `<span class="pill ${tagCls(t)}">${esc(t)}</span>`).join("")}</div></span>
        <span class="v ${r.pnl_usd >= 0 ? "green" : "red"}">${moneyS(r.pnl_usd)}<div class="s ${r.pnl_usd >= 0 ? "green" : "red"}" style="text-align:right">${pctS(r.pnl_pct)}</div></span></div>`;
    return learningCard(d) + `<div class="sh"><h2>What the desk learned</h2></div>${lesson}
      <div class="sh"><h2>Journal</h2><span class="sec">${jr.length} trades</span></div>
      <div class="list">${jr.length ? jr.map(row).join("") : '<div class="empty">No closed trades yet</div>'}</div>
      <div class="gut s wrap" style="margin-top:10px">The Learning card above is the live loop (every 6h and at the morning report). Only soft knobs move, in small steps, with ≥20 trades in a bucket, and they decay toward the defaults. Scam checks, the $1M cap, ticket size, bot limits and PAPER/LIVE are never touched. Telegram: learn · learn off · learn reset · journal · lessons.</div>`;
  }
  function settingsView(d) {
    const h = d.health || {}, st = d.settings || {}, g = d.live_gate || {}, wd = h.watchdog;
    const kv2 = (k, v, cls) => `<div class="kv"><span class="sec">${k}</span><span class="${cls || ""}">${v}</span></div>`;
    const hb = h.heartbeat_age_s || {};
    const hbOk = h.heartbeats_fresh;
    const w = st.weights || {};
    return `<div class="sh"><h2>Desk</h2><span class="pill ${d.mode === "PAPER" ? "paper" : "greenp"}">${esc(d.mode)}</span></div>
      <div class="gut"><div class="setcard">
        ${kv2("Mode", esc(d.mode))}
        ${kv2("Strategy", esc((d.strategy && d.strategy.label) || "—"))}
        ${kv2("Buying", h.buying_paused ? "paused" : "on", h.buying_paused ? "red" : "green")}
        ${kv2("Stack", money(st.stack) + " · " + esc(st.stack_pct) + "% per coin")}
        ${kv2("Min ticket · LIVE stack", money(st.min_ticket_usd) + " · " + money(st.live_stack))}
        ${kv2("LIVE gate", g.met ? `met · ${g.full_paper_nights} full PAPER night${g.full_paper_nights === 1 ? "" : "s"}` : "not met", g.met ? "green" : "red")}
      </div></div>
      <div class="sh"><h2>Health</h2><span class="${hbOk && h.service !== "inactive" ? "green" : "red"}">${hbOk ? "OK" : "check"}</span></div>
      <div class="gut"><div class="setcard">
        ${kv2("Service", esc(h.service || "n/a"))}
        ${kv2("Up since", esc(h.service_since || "—"))}
        ${kv2("Heartbeats", Object.entries(hb).map(([a, s]) => `<span class="${s != null && s <= 300 ? "green" : "red"}">${esc(a.slice(0, 3))} ${s == null ? "—" : s + "s"}</span>`).join(" "))}
        ${kv2("Last scanner decision", esc(agoS(h.last_scan_ts)))}
        ${kv2("Last executor signal", esc(agoS(h.last_signal_ts)) + (h.last_signal_status ? " · " + esc(h.last_signal_status) : ""))}
        ${kv2("Last fill", esc(agoS(h.last_fill_ts)))}
        ${kv2("WS reconnects · crashes (1h)", `${h.ws_reconnects_1h == null ? "n/a" : h.ws_reconnects_1h} · ${h.crashes_1h == null ? "n/a" : h.crashes_1h}`)}
        ${kv2("Watchdog", wd ? (wd.ok ? "ok" : esc(wd.problem)) + " · " + esc(agoS(wd.last_check)) : "no check yet", wd && wd.ok ? "green" : "red")}
        ${wd && wd.last_restart ? kv2("Last watchdog restart", esc(vilnius(wd.last_restart.ts)) + " · " + esc(wd.last_restart.reason)) : ""}
        ${kv2("Last health check", esc(vilnius(h.time)))}
      </div>
      <div class="mbtns" style="margin-top:10px">${["health", "settings"].map(x => `<a class="mbtn ghost" href="${esc(tgLink(x))}" target="_blank" rel="noopener">${x === "health" ? "Health in Telegram" : "Settings in Telegram"}</a>`).join("")}</div></div>
      <div class="sh"><h2>Key thresholds</h2></div>
      <div class="gut"><div class="setcard">
        ${kv2("1h volume ≥", money(st.min_volume_h1_usd))}
        ${kv2("Liquidity ≥", money(st.min_liquidity_usd))}
        ${kv2("Holders ≥ · MC ≥", esc(st.min_holders) + " · " + money(st.min_market_cap_usd))}
        ${kv2("Feed room · new pairs", esc(st.feed_max_room) + " · " + esc(st.newpairs_poll_s) + "s" + (st.newpairs_max_age_min ? " · < " + esc(st.newpairs_max_age_min) + " min" : ""))}
        ${kv2("Dev ≤ · top10 ≤ · LP locked ≥", `${esc(st.max_dev_pct)}% · ${esc(st.max_top10_pct)}% · ${esc(st.min_lp_locked_pct)}%`)}
        ${kv2("X check · socials", (st.x_check ? "on" : "off") + " · " + (st.require_socials ? "required" : "optional"))}
        ${kv2("Analyst score ≥", esc(st.min_score))}
        ${kv2("Score weights", `alive ${esc(w.alive)} · organic ${esc(w.organic)} · flush ${esc(w.flush)} · chase ${esc(w.chase)}`)}
        ${kv2("Stop · trail", `-${esc(st.stop_pct)}% · ${esc(st.trail_pct)}% from +${esc(st.trail_start_pct)}%`)}
        ${st.tp_multiple != null ? kv2("Take profit · runner", `sell ${esc(Math.round((st.tp_fraction != null ? st.tp_fraction : 0.5) * 100))}% at ${esc(st.tp_multiple)}x · trail rest ${esc(st.runner_trail_pct != null ? st.runner_trail_pct : st.trail_pct)}% · all out at ${esc(st.moon_multiple != null ? st.moon_multiple : 10)}x`) : ""}
        ${st.exhaust_enabled != null ? kv2("Momentum exit", st.exhaust_enabled ? `sell all when buys fade (vol < ${esc(st.exhaust_vol_drop_pct)}% of peak, buy share < ${esc(st.exhaust_buy_ratio_max)}) and price bleeds ${esc(st.exhaust_bleed_pct)}% / ${esc(st.exhaust_lower_highs)} lower highs` : "off") : ""}
        ${kv2("Timeout", esc(st.timeout_h) + "h")}
        ${st.sniper_max_trade_pct != null ? kv2("Snipe", `pullback ${esc(st.snipe_pullback_pct)}% below ${esc(st.snipe_high_window_min)}m high · wait ${esc(st.snipe_max_wait_min)}m · sniper cap ${esc(st.sniper_max_trade_pct)}% · ${esc(st.snipe_grace_min)}m grace, rug -${esc(st.snipe_rug_pct)}% / liq -${esc(st.snipe_liq_pull_pct)}%`) : ""}
      </div></div>
      <div class="gut s wrap" style="margin-top:10px">Read-only. Change by Telegram (set …, strategy …, pause, resume). Desk fills are paper. On-chain spending is only the LIVE auto wallet.</div>`;
  }
  function deskTab() {
    const d = S.desk;
    const missBit = S.state ? missesTeaser("glass") : "";
    if (!d) return navbar() + missBit + deskSeg() + `<div class="gut" style="margin-top:12px">${S.deskMissing ? '<div class="list"><div class="empty">The desk hasn’t published desk.json yet</div></div>' : sk(420, null, "border-radius:14px")}</div>`;
    const t = S.deskTab || "strategy";
    const body = t === "pnl" ? pnlView(d) : t === "journal" ? journalView(d) : t === "settings" ? settingsView(d) : strategyView(d);
    return { html: navbar() + missBit + deskSeg() + body + `<div class="gut s ter" style="margin:14px 0 8px">Updated ${esc(agoS(d.updated_at))}</div>`, after() {
      view.querySelectorAll("[data-dt]").forEach(b => b.onclick = () => { S.deskTab = b.dataset.dt; try { localStorage.setItem("desk.deskTab", S.deskTab); } catch (e) {} render(); });
      view.querySelectorAll("[data-month]").forEach(b => b.onclick = () => { S.pnlMonth = b.dataset.month; S.pnlDay = null; render(); });
      view.querySelectorAll("[data-day]").forEach(b => b.onclick = () => { S.pnlDay = S.pnlDay === b.dataset.day ? null : b.dataset.day; render(); });
      view.querySelectorAll("[data-pm]").forEach(b => b.onclick = () => { S.pnlMode = b.dataset.pm; render(); });
    } };
  }

  // ---------- v33 Bot tab: the auto-trading bot's own book (bot.json, read-only; actions = Telegram deep links) ----------
  let botChartPrev = null;
  function botTab() {
    if (LOCAL && QS.get("botrange")) S.botRange = QS.get("botrange");
    const b = S.bot;
    if (!b) return navbar() + `<div class="gut" style="margin-top:12px">${S.botMissing ? '<div class="list"><div class="empty">The desk hasn’t published bot.json yet</div></div>' : sk(420, null, "border-radius:14px")}</div>`;
    const sol = v => v == null ? "—" : Number(v).toFixed(4) + " SOL";
    const solS = v => v == null ? "—" : (v >= 0 ? "+" : "") + Number(v).toFixed(4) + " SOL";
    const cls = v => v == null ? "" : v >= 0 ? "green" : "red";
    const ch = b.chart || {};
    const RANGE_ORDER = ["LIVE","1H","4H","1D","1W","ALL"];
    const usdPts = (name) => ((ch.ranges && ch.ranges[name]) || {}).points_usd || [];
    const solPts = (name) => ((ch.ranges && ch.ranges[name]) || {}).points_sol || [];
    const hasUsd = RANGE_ORDER.some(n => usdPts(n).length);
    const hasSol = RANGE_ORDER.some(n => solPts(n).length);
    const solPx = (ch.sol_usd != null && +ch.sol_usd > 0) ? +ch.sol_usd : solUsdNow();
    const canEur = hasEur() && (hasUsd || (hasSol && solPx));
    if (!S.botUnit) S.botUnit = canEur ? "eur" : ((usdPts("ALL").length >= 2 && usdPts("ALL").length >= solPts("ALL").length) ? "usd" : "sol");
    if (S.botUnit === "eur" && !canEur) S.botUnit = hasUsd ? "usd" : "sol";
    if (S.botUnit === "usd" && !hasUsd && hasSol) S.botUnit = canEur ? "eur" : "sol";
    const unit = S.botUnit === "sol" ? "sol" : (S.botUnit === "usd" ? "usd" : "eur");
    const botRange = S.botRange || "LIVE";
    const pickRange = (want) => {
      const start = Math.max(0, RANGE_ORDER.indexOf(want));
      const tryName = (n) => {
        const r = (ch.ranges && ch.ranges[n]) || { points_sol: [], points_usd: [], marks: [] };
        const pts = unit === "sol" ? (r.points_sol || [])
          : unit === "usd" ? (r.points_usd || [])
          : (r.points_usd || []).length ? (r.points_usd || []).map(p => [p[0], usdToEur(p[1])])
          : (solPx ? (r.points_sol || []).map(p => [p[0], solToEur(p[1], solPx)]) : []);
        return pts.length ? { name: n, rng: r, points: pts } : null;
      };
      const own = tryName(want);
      if (own) return { ...own, shown: want, fallback: false };
      const hinted = ((ch.ranges && ch.ranges[want]) || {}).fallback;
      const hit = hinted && tryName(hinted);
      if (hit) return { ...hit, shown: hinted, fallback: true };
      for (const n of RANGE_ORDER.slice(start + 1)) {
        const hit2 = tryName(n);
        if (hit2) return { ...hit2, shown: n, fallback: true };
      }
      const empty = (ch.ranges && ch.ranges[want]) || { points_sol: [], points_usd: [], marks: [] };
      return { name: want, rng: empty, points: [], shown: want, fallback: false };
    };
    const viewed = pickRange(botRange);
    const rng = viewed.rng;
    const points = viewed.points;
    const solZ = v => {
      if (v == null) return "—";
      const n = Number(v);
      if (!Number.isFinite(n) || Math.abs(n) < 5e-7) return "0 SOL";
      return (n > 0 ? "+" : "") + n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "") + " SOL";
    };
    const start = unit === "sol" ? ch.start_sol : unit === "usd" ? ch.start_usd
      : (ch.start_usd != null ? usdToEur(ch.start_usd) : solToEur(ch.start_sol, solPx));
    const today = unit === "sol" ? ch.today_pct_sol : (ch.today_pct_usd != null ? ch.today_pct_usd : ch.today_pct_sol);
    const mult = unit === "sol" ? ch.multiplier_sol : (ch.multiplier_usd != null ? ch.multiplier_usd : ch.multiplier_sol);
    const eurVal = ch.value_usd != null ? usdToEur(ch.value_usd) : solToEur(ch.value_sol, solPx);
    const headline = unit === "sol" ? (ch.value_sol != null ? sol(ch.value_sol) : null)
      : unit === "usd" ? (ch.value_usd != null ? money(ch.value_usd) : null)
      : (eurVal != null ? (eurVal < 0 ? "-" : "") + "€" + Math.abs(eurVal).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null);
    const unitBtns = `<div class="ranges" style="margin-top:8px">${(canEur || hasUsd || hasSol) ? (canEur ? ["eur","sol"] : ["usd","sol"]).map(u => {
      const on = (u === "eur" && unit === "eur") || (u === unit);
      const empty = u === "sol" ? !hasSol : (u === "usd" ? !hasUsd : !canEur);
      return `<button type="button" data-botunit="${u}" class="${on ? "on" : ""}" ${empty && !on ? "disabled" : ""}>${u.toUpperCase()}</button>`;
    }).join("") : ""}</div>`;
    const kv = (k, v, c) => `<div class="kv"><span class="sec">${k}</span><span class="${c || ""}">${v}</span></div>`;
    const btn = (pl, label, extra) => { const l = tgLink(pl); return l ? `<a class="mbtn${extra ? " " + extra : ""}" href="${esc(l)}" target="_blank" rel="noopener">${esc(label)}</a>` : ""; };
    const d = b.day || {}, lim = b.limits || {};
    const mode = b.mode === "LIVE" ? '<span class="pill redp">LIVE · real SOL</span>' : '<span class="pill paper">DRY · quotes only</span>';
    const onp = b.enabled ? '<span class="pill greenp">ON</span>' : '<span class="pill">OFF</span>';
    const putIn = p => {
      const usd = p.cost_usd != null ? money(p.cost_usd) : "—";
      const s = p.cost_sol != null ? sol(p.cost_sol) : (p.size_sol != null ? sol(p.size_sol) : "—");
      return usd + " · " + s;
    };
    const bookById = new Map((b.book || []).map(p => [String(p.id), p]));
    const txIcon = u => {
      const s = safeUrl(u);
      return s ? `<span class="txic" data-tx="${esc(s)}" role="link" tabindex="0" aria-label="View transaction on Solscan"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-7 7"/><path d="M19 13v5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg></span>` : "";
    };
    const vilniusShort = iso => {
      if (!iso) return "";
      const d = new Date(typeof iso === "number" && iso < 1e12 ? iso * 1000 : iso);
      if (!isFinite(d.getTime())) return "";
      const opt = { timeZone: "Europe/Vilnius", hour: "2-digit", minute: "2-digit", hour12: false };
      try {
        const same = d.toLocaleDateString("en-GB", { timeZone: "Europe/Vilnius" }) === new Date().toLocaleDateString("en-GB", { timeZone: "Europe/Vilnius" });
        return same ? d.toLocaleTimeString("en-GB", opt) : vilnius(d.toISOString());
      } catch (e) { return vilnius(d.toISOString()); }
    };
    const tradeAmt = t => t.usd != null ? money(t.usd) : (t.sol != null ? sol(t.sol) : "—");
    const pos = (b.positions || []).filter(p => p && p.status !== "closed" && !p.closed_at).map(p => {
      const nm = p.name || (p.mint || "").slice(0, 6);
      const sub = [p.strategy || p.status, p.half_sold ? "half sold" : null, p.tp_pct != null ? "TP +" + p.tp_pct + "%" : null].filter(Boolean).join(" · ");
      const pnlV = p.pnl_usd != null ? p.pnl_usd : p.pnl_sol;
      return `<a class="row posrow" href="#/bot/${esc(p.id)}">${logo(nm, p.logo || logoFor(p.mint), 40)}
        <span class="main"><div class="t">${esc(nm)} <span class="ter">#${esc(p.id)}</span>${p.hold && p.status !== "closed" ? ' <span class="pill holdp">HOLD</span>' : ""}</div>
        <div class="s">${esc(sub)}</div></span>
        <span class="v"><div class="amt ${cls(pnlV)}">${p.pnl_usd != null ? esc(moneyS(p.pnl_usd)) : esc(solS(p.pnl_sol))}</div>
        <div class="pnl ${cls(p.pnl_pct)}">${esc(sgn(p.pnl_pct))}</div></span></a>`;
    }).join("");
    const trades = (b.trades || []).map(t => {
      const pos = t.position_id != null ? bookById.get(String(t.position_id)) : null;
      const nm = t.name || (pos && pos.name) || (t.mint || "").slice(0, 6);
      const buy = t.side === "buy", sell = t.side === "sell", fail = t.status === "failed" || t.status === "skipped";
      const pill = fail ? '<span class="sidepill fail">Failed</span>' : buy ? '<span class="sidepill buy">Bought</span>' : sell ? '<span class="sidepill sell">Sold</span>' : "";
      const shortWhy = r => {
        const s = (r || "").trim();
        if (!s || /^score\b/i.test(s) || /^ok\b/i.test(s)) return "";
        const cut = s.split(" · ")[0].trim();
        return cut.length > 22 ? cut.slice(0, 20) + "…" : cut;
      };
      const why = shortWhy(sell ? (t.reason || (pos && pos.exit_reason)) : ((pos && pos.strategy) || t.reason));
      const when = vilniusShort(t.ts);
      const sub = [when, why, fail && t.error].filter(Boolean).join(" · ");
      const pnlUsd = sell && !fail && pos ? (pos.half_sold && pos.status !== "closed" && pos.half_pnl_usd != null ? pos.half_pnl_usd : pos.pnl_usd) : null;
      const pnlPct = sell && !fail && pos ? pos.pnl_pct : null;
      const pnlV = pnlUsd != null ? pnlUsd : null;
      const body = `${logo(nm, t.logo || (pos && pos.logo) || logoFor(t.mint), 40)}
        <span class="main"><div class="t">${esc(nm)}${pill}</div>
        <div class="s">${esc(sub)}</div></span>
        <span class="v"><div class="amt">${esc(tradeAmt(t))}</div>
        ${sell && !fail && (pnlV != null || pnlPct != null) ? `<div class="pnl ${cls(pnlV != null ? pnlV : pnlPct)}">${pnlV != null ? esc(moneyS(pnlV)) : ""}${pnlV != null && pnlPct != null ? " · " : ""}${pnlPct != null ? esc(sgn(pnlPct)) : ""}</div>` : (fail ? '<div class="pnl red">failed</div>' : "")}</span>
        ${txIcon(t.link)}`;
      return t.position_id ? `<a class="row traderow" href="#/bot/${esc(t.position_id)}">${body}</a>` : `<div class="row traderow">${body}</div>`;
    }).join("");
    const todayLine = today == null
      ? `<span class="sec">Wallet — today</span>`
      : `<span class="${today >= 0 ? "green" : "red"}">Wallet ${esc(sgn(today))} today</span>`;
    const chartHint = viewed.fallback
      ? `<div class="charthint">Showing ${esc(viewed.shown)} · no new ${esc(botRange)} samples</div>`
      : "";
    const usdcN = Number(b.usdc_balance), usdcSolN = Number(b.usdc_sol);
    const usdcLine = isFinite(usdcN) ? kv("Wallet USDC", esc(usdcN.toFixed(2) + " USDC" + (isFinite(usdcSolN) ? " · " + sol(usdcSolN) : ""))) : "";
    const html = navbar() + `<section class="hero glass"><div class="herotop"><span class="botlabel">${b.mode === "DRY" ? "Copy bot" : "LIVE auto bot"}</span><span class="heropills">${b.mode === "DRY" ? '<span class="pill paper">DRY</span>' : '<span class="pill redp">LIVE</span>'}${b.enabled ? '<span class="pill greenp">ON</span>' : '<span class="pill">OFF</span>'}</span></div>
       <div class="bigrow"><span class="big glow">${headline != null ? esc(headline) : "—"}</span></div>
       <div class="today">${todayLine}
       ${mult != null ? `<span class="pill mult">${esc(String(mult))}×</span>` : ""}
       <span class="sec">· realized ${esc((() => { const e = unit === "sol" ? null : solToEur(b.realized_today_sol, solPx); return e == null ? solZ(b.realized_today_sol) : ((e > 0 ? "+" : e < 0 ? "-" : "") + "€" + Math.abs(e).toFixed(2)); })())}</span></div>
      <div class="chartwrap"><canvas id="botline"></canvas>${viewed.fallback ? "" : (points.length ? "" : '<div class="chartempty">no data yet</div>')}</div>
      <div class="ranges">${RANGE_ORDER.map(r => `<button type="button" data-botrange="${r}" class="${r === botRange ? "on" : ""}">${r}</button>`).join("")}</div>
      ${chartHint}${unitBtns}</section>
      ${(b.mix && b.mix.cards && b.mix.cards.length) ? `<div class="mixgrid botmix">${b.mix.cards.map(c => mixCard(c, { bot: true })).join("")}</div>` : ""}
      <div class="card"><h3>Auto-trading bot</h3>
        <div class="kv"><span>${onp} ${mode}</span><span class="ter">${b.killing ? "killing…" : ""}</span></div>
        ${kv("Wallet SOL", esc(sol(b.sol_balance)))}
        ${usdcLine}
        ${b.mode === "DRY" ? kv("DRY book start", esc(sol(b.dry_start_sol))) : ""}
        ${kv("Wallet today", esc(pctS(d.loss_pct == null ? null : -d.loss_pct)), cls(d.loss_pct == null ? null : -d.loss_pct))}
        ${kv("Realized today", esc(solZ(b.realized_today_sol)), cls(b.realized_today_sol))}
        ${kv("Daily stop", b.mode === "DRY" ? "off · copy bot has no daily stop" : (d.stopped ? '<span class="red">HIT · no scanned buys until 00:00 · copy still on</span>' : "ok · at -" + esc(lim.daily_stop_pct) + "%"))}
        ${kv("Total realized", `${esc(solS(b.total_pnl_sol))} · ${esc(b.wins)}/${esc(b.closed)} wins`, cls(b.total_pnl_sol))}
        ${kv("Per trade", "up to " + esc(lim.max_trade_pct) + "%" + (lim.sniper_max_trade_pct != null ? " · sniper cap " + esc(lim.sniper_max_trade_pct) + "%" : "") + " · " + esc(lim.reserve_sol) + " SOL kept for fees")}
        <div class="botbtns">${b.enabled ? btn("bot_off", "Turn off") : btn("bot_on", "Turn on")}${b.mode === "LIVE" ? btn("bot_dry", "Back to DRY") : ""}${btn("bot", "Status")}${btn("bot_pnl", "PnL")}${btn("bot_withdraw", "Withdraw")}${btn("bot_kill", "Kill · sell all", "danger")}</div>
        ${b.mode === "DRY" ? '<div class="s wrap ter" style="margin-top:8px">Real trades: type BOT LIVE (capitals) in the desk bot.</div>' : ""}</div>
      ${topupBar("paper_bot")}
      ${trailBar("paper_bot")}
      <div class="card"><h3>Top up · LIVE wallet</h3><div class="addr" id="botaddr" title="${esc(b.address || "")}">${esc(b.address || "not created")}</div>
        ${b.address ? '<div class="botbtns"><button type="button" class="mbtn" id="botcopy">Copy address</button>' + ext("https://solscan.io/account/" + b.address, "Solscan", "mbtn") + "</div>" : ""}
        <div class="s wrap ter" style="margin-top:8px">Send SOL (default) or USDC on Solana to this address to fund the live auto bot. Only send what you can lose. The desk will not move funds for you. Withdraw opens Telegram and sends only to your Phantom${b.owner_address ? " <span class=\"addr inline\">" + esc(shortAddr(b.owner_address)) + "</span>" : ""}; the destination cannot be changed.</div></div>
      ${trailBar("live_auto")}
      <div class="sh"><h2>Open positions</h2></div><div class="list">${pos || '<div class="empty">No open bot coins</div>'}</div>
      <div class="sh"><h2>Trades</h2></div><div class="list">${trades || '<div class="empty">No bot trades yet</div>'}</div>
      <div class="gut s ter" style="margin:14px 0 8px">Updated ${esc(agoS(b.updated_at))}</div>`;
    return { html, after() {
      const c = document.getElementById("botcopy");
      if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(b.address); toast("Address copied"); } catch (e) { toast(b.address); } };
      bindTopup(view);
      const line = document.getElementById("botline");
      if (line && window.DeskChart) {
        const fmtBot = unit === "sol" ? (v => v == null || !isFinite(v) ? "—" : Number(v).toFixed(4) + " SOL")
          : unit === "usd" ? (v => v == null || !isFinite(v) ? "—" : money(v)) : fmtFiat;
        botChartPrev = DeskChart.line(line, {
          points, marks: enrichMarks(rng.marks || []), start,
          fmt: fmtBot, unit: unit === "sol" ? "SOL" : (unit === "usd" ? "USD" : "EUR"),
          emptyText: points && points.length ? "" : "No balance history for this range",
          onMarks: items => paintChartMarks(line, items)
        }, botChartPrev);
      }
      view.querySelectorAll("[data-botrange]").forEach(b => b.onclick = () => { S.botRange = b.dataset.botrange; botChartPrev = null; render(); });
      view.querySelectorAll("[data-botunit]").forEach(b => b.onclick = () => { S.botUnit = b.dataset.botunit; botChartPrev = null; render(); });
      view.querySelectorAll("[data-tx]").forEach(el => {
        const open = ev => { ev.preventDefault(); ev.stopPropagation(); const u = safeUrl(el.getAttribute("data-tx")); if (u) window.open(u, "_blank", "noopener"); };
        el.addEventListener("click", open);
        el.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") open(ev); });
      });
    } };
  }

  function botPosScreen(id) {
    const b = S.bot;
    if (!b) return backbar("Bot", "#/bot") + `<div class="gut" style="margin-top:12px">${S.botMissing ? '<div class="list"><div class="empty">The desk hasn’t published bot.json yet</div></div>' : sk(420, null, "border-radius:14px")}</div>`;
    const p = (b.book || b.positions || []).find(x => String(x.id) === String(id));
    if (!p) return { html: backbar("Bot", "#/bot") + '<div class="empty" style="padding-top:120px">Not on the bot book</div>', after() {} };
    const sol = v => v == null ? "—" : Number(v).toFixed(4) + " SOL";
    const solS = v => v == null ? "—" : (v >= 0 ? "+" : "") + Number(v).toFixed(4) + " SOL";
    const cls = v => v == null ? "" : v >= 0 ? "green" : "red";
    const px = v => v == null || !isFinite(v) ? "—" : (v >= 1 ? Number(v).toPrecision(6) : Number(v).toPrecision(4));
    const btn = (pl, label, extra) => { const l = tgLink(pl); return l ? `<a class="mbtn${extra ? " " + extra : ""}" href="${esc(l)}" target="_blank" rel="noopener">${esc(label)}</a>` : ""; };
    const open = p.status !== "closed";
    const pnlCls = cls(p.pnl_usd != null ? p.pnl_usd : (p.pnl_pct != null ? p.pnl_pct : p.pnl_sol));
    const coin = S.coin[p.mint] || {};
    const ds = DS_INFO[p.mint] && !DS_INFO[p.mint].failed ? DS_INFO[p.mint] : null;
    const key = "bot:" + p.id;
    const draft = S.lineDraft[key] || {};
    const snap = p.lines || (open ? { sl_risk_price: p.stop_price, sl_risk_kind: p.trail_active ? "trail" : "stop",
      sl_risk_pct: (p.entry_price && p.stop_price) ? 100 * (p.stop_price / p.entry_price - 1) : null,
      tp_price: p.tp_pct != null && p.entry_price ? p.entry_price * (1 + p.tp_pct / 100) : null,
      tp_pct: p.tp_pct, sl_price: p.sl_pct != null && p.entry_price ? p.entry_price * (1 - p.sl_pct / 100) : null,
      sl_pct: p.sl_pct } : null);
    const liveP = livePrice(p.mint, coin) || (ds && ds.price) || coin.price || p.price;
    const fac = mcFactor(coin, liveP, {
      mcap: ds && ds.mcap, mcapPrice: ds && ds.price,
      entryMcap: p.entry_mcap, entryPrice: p.entry_price
    });
    const mcPref = (() => { try { const v = localStorage.getItem("desk.mcmode"); return v === "1" ? true : v === "0" ? false : null; } catch (e) { return null; } })();
    const mcOn = !!(fac && (mcPref === null ? true : mcPref));
    const tpDraft = S.tpDraft[key] != null ? S.tpDraft[key] : (p.tp_pct != null ? String(p.tp_pct) : "");
    const slDraft = S.slDraft[key] != null ? S.slDraft[key] : (p.sl_pct != null ? String(p.sl_pct) : "");
    const tpPart = S.tpPart[key] || p.tp_part || "all";
    const slPart = S.slPart[key] || p.sl_part || "all";
    const tpGo = tgLink(tpPayload(p.id, tpDraft, tpPart, "bottp_") || "");
    const slGo = tgLink(slPayload(p.id, slDraft, slPart, "botsl_") || "");
    const solscan = p.mint ? "https://solscan.io/token/" + encodeURIComponent(p.mint) : (p.buy_link && safeUrl(p.buy_link) ? p.buy_link : "");
    const sold = soldAt(p.closed_at);
    const reason = (p.exit_reason || "").trim();
    const halfPill = (open && p.half_sold)
      ? `<span class="pill greenp">Half sold${p.half_pnl_sol != null ? " · " + solS(p.half_pnl_sol) : (p.half_pnl_usd != null ? " · " + moneyS(p.half_pnl_usd) : "")}</span>`
      : "";
    const closedPill = !open
      ? `<span class="pill closedp">Closed${sold ? " · sold " + esc(sold) : ""}${reason ? " · " + esc(reason) : ""}</span>`
      : (p.mode === "LIVE" ? '<span class="pill redp">LIVE</span>' : '<span class="pill paper">DRY</span>') + halfPill
        + (p.hold ? '<span class="pill holdp">HOLD</span>' : "");
    const sub = !open
      ? `${esc(p.mode || "")}${p.strategy ? " · " + esc(p.strategy) : ""}`
      : `${esc(p.mode || "")} · ${esc(p.status || "")}${reason ? " · " + esc(reason) : ""}`;
    const holdH = (!open && p.opened_at && p.closed_at)
      ? Math.max(0, (new Date(p.closed_at) - new Date(p.opened_at)) / 3600000) : coin.age_h;
    const fromOpen = p.opened_at ? (Date.now() - Date.parse(p.opened_at)) / 3600000 : 0;
    const fromLaunch = coin.launched_at ? (Date.now() - Date.parse(coin.launched_at)) / 3600000 : 0;
    const ageH = Math.max(coin.age_h || 0, fromOpen, fromLaunch, holdH || 0);
    const html = backbar("Bot", "#/bot") + `<div class="coinhead">
        <div class="cname">${logo(p.name || p.mint, p.logo || coin.logo || logoFor(p.mint), 48)}<span class="cnm"><span>${esc(p.name || (p.mint || "").slice(0, 4) + "…" + (p.mint || "").slice(-3))}</span>
          <span class="sec sm">${sub}</span></span>
          ${p.pnl_pct != null ? `<span class="cpill lg2 ${p.pnl_pct >= 0 ? "up" : "down"}">${esc(sgn(p.pnl_pct, 2))}</span>` : ""}
          ${open ? closedPill : ""}</div>
          ${!open ? `<div class="closedrow">${closedPill}</div>` : ""}
      </div>
      <div class="chartcard glass" id="botposchart"><div class="chsrc">${chartSrc(p.mint, Object.assign({}, coin, { age_h: ageH, candles: coin.candles || p.candles, candle_source: coin.candle_source || p.candle_source }))}</div>
        <div class="zoomrow"><span class="zoomctl" role="group" aria-label="Chart zoom"><button type="button" id="zout" aria-label="Zoom out">−</button><button type="button" id="zfit" aria-label="Show all candles">All</button><button type="button" id="zin" aria-label="Zoom in">+</button></span><span class="zoomhint">${open ? "pinch or drag · drag SL/TP handles" : "pinch or drag"}</span></div>
        <div class="chartwrap" style="position:relative"><canvas id="botcandles"></canvas></div></div>
      <div class="tiles"><button type="button" class="tile tog${mcOn ? " on" : ""}" id="mctog" aria-pressed="${mcOn}" ${fac ? "" : "disabled "}>
        <svg viewBox="0 0 24 24"><path d="M4 19V9m5 10V5m5 14v-7m5 7V3"/></svg>
        <div class="k">Market cap <span class="tgl">${fac ? (mcOn ? "showing MC · tap for price" : "tap to show MC") : "n/a · showing price"}</span></div>
        <div class="vv">${fac && liveP ? kfmt(liveP * fac) : (ds && ds.mcap != null ? kfmt(ds.mcap) : (coin.stats && coin.stats.marketCap != null ? kfmt(coin.stats.marketCap) : "n/a"))}</div></button></div>
      <div class="statgrid">
        <div class="cell"><div class="k">Invested</div><div class="v">${p.cost_usd != null ? esc(money(p.cost_usd)) : "—"}<span class="ter"> · ${esc(sol(p.cost_sol))}</span></div></div>
        <div class="cell"><div class="k">${open ? "Value" : "Got back"}</div><div class="v">${p.value_usd != null ? esc(money(p.value_usd)) : "—"}<span class="ter"> · ${esc(sol(p.value_sol))}</span></div></div>
        <div class="cell"><div class="k">${open ? "PnL" : "Realized PnL"}</div><div class="v ${pnlCls}">${p.pnl_usd != null ? esc(moneyS(p.pnl_usd)) : "—"}<span class="ter"> · ${esc(solS(p.pnl_sol))}</span></div></div>
        ${p.half_sold ? `<div class="cell"><div class="k">Half sold</div><div class="v ${cls(p.half_pnl_usd != null ? p.half_pnl_usd : p.half_pnl_sol)}">${p.half_pnl_usd != null ? esc(moneyS(p.half_pnl_usd)) : "—"}<span class="ter"> · ${esc(solS(p.half_pnl_sol))}</span></div></div>` : ""}
        <div class="cell"><div class="k">Entry</div><div class="v">${esc(px(p.entry_price))}</div></div>
        <div class="cell"><div class="k">${open ? "Now" : "Exit"}</div><div class="v">${esc(px(open ? p.price : p.exit_price))}</div></div>
        <div class="cell"><div class="k">${open ? "Held for" : "Held"}</div><div class="v">${esc(heldFor(p.opened_at, open ? null : p.closed_at))}</div></div>
      </div>
      ${open ? `<div class="manual gutbot">
        <div class="tprow"><label class="tpin"><span>+</span><input id="bottpin" type="number" inputmode="decimal" min="0.1" max="100000" step="any" placeholder="50" value="${esc(tpDraft)}" aria-label="Take profit percent"><span>%</span></label>
          <div class="seg" id="bottpseg"><button type="button" data-part="all" class="${tpPart === "all" ? "on" : ""}">All</button><button type="button" data-part="half" class="${tpPart === "half" ? "on" : ""}">Half</button></div></div>
        <div class="mbtns"><a class="mbtn${tpGo ? "" : " off"}" id="bottpgo" ${tpGo ? `href="${esc(tpGo)}"` : ""} target="_blank" rel="noopener">Set TP</a>
          ${p.tp_pct != null ? `<a class="mbtn ghost" href="${esc(tgLink("bottpoff_" + p.id) || "")}" target="_blank" rel="noopener">Clear TP</a>` : ""}</div>
        <div class="tprow"><label class="tpin"><span>−</span><input id="botslin" type="number" inputmode="decimal" min="0.1" max="99" step="any" placeholder="6" value="${esc(slDraft)}" aria-label="Stop loss percent"><span>%</span></label>
          <div class="seg" id="botslseg"><button type="button" data-part="all" class="${slPart === "all" ? "on" : ""}">All</button><button type="button" data-part="half" class="${slPart === "half" ? "on" : ""}">Half</button></div></div>
        <div class="mbtns"><a class="mbtn${slGo ? "" : " off"}" id="botslgo" ${slGo ? `href="${esc(slGo)}"` : ""} target="_blank" rel="noopener">Set SL</a>
          ${p.sl_pct != null ? `<a class="mbtn ghost" href="${esc(tgLink("botsloff_" + p.id) || "")}" target="_blank" rel="noopener">Clear SL</a>` : ""}</div>
      </div>
      <div class="botacts">${btn("botsell_" + p.id, "Sell")}${btn("botsellhalf_" + p.id, "Half")}
        <button type="button" class="mbtn${p.hold ? " holdon" : " ghost"}" id="bothold" data-id="${esc(p.id)}" data-on="${p.hold ? "0" : "1"}">${holdBusy(p.id) ? "Sending…" : (p.hold ? "Release hold" : "Hold")}</button></div>
      <div class="s wrap gutbot ${p.hold ? "orange" : "ter"}">${p.hold
        ? "HOLD is on: the bot’s own exits are paused (stop loss, trail, 2x / 10x take profit, momentum exit) and your Set SL is paused too. Your own Set TP still sells (All or Half). Sell yourself, or Release hold to turn exits back on (the trail restarts from the price then)."
        : esc(exitPlanText(b.exit_plan))}</div>
      <div class="s wrap ter gutbot">Sell / TP / SL save in Telegram. A hit sells through the bot’s usual path. This does not turn the bot on.</div>` : ""}
      ${(() => { const pump = pumpFunUrl({ mint: p.mint, address: p.mint, chain: (coin && coin.chain) || "solana" }, p.mint);
        const bits = [];
        if (safeUrl(pump)) bits.push(ext(pump, "pump.fun", "link"));
        if (solscan && safeUrl(solscan)) bits.push(ext(solscan, "Solscan", "link"));
        return bits.length ? `<div class="solmini">${bits.join(" · ")}</div>` : "";
      })()}
      <div class="note mono">${esc(p.mint || "")}</div>
      <div class="spacer"></div>`;
    return { html, after() {
      const bindLine = (inpId, goId, segId, draftKey, partKey, kind) => {
        const inp = document.getElementById(inpId), go = document.getElementById(goId), seg = document.getElementById(segId);
        const upd = () => {
          if (!inp || !go) return;
          const fn = kind === "tp" ? tpPayload : slPayload;
          const prefix = kind === "tp" ? "bottp_" : "botsl_";
          const url = tgLink(fn(p.id, S[draftKey][key] != null ? S[draftKey][key] : inp.value, S[partKey][key] || (kind === "tp" ? p.tp_part : p.sl_part) || "all", prefix) || "");
          if (url) { go.href = url; go.classList.remove("off"); } else { go.removeAttribute("href"); go.classList.add("off"); }
        };
        if (inp) inp.oninput = () => { S[draftKey][key] = inp.value; upd(); };
        if (seg) seg.querySelectorAll("button").forEach(b => b.onclick = () => {
          S[partKey][key] = b.dataset.part; seg.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); upd();
        });
        upd();
      };
      bindLine("bottpin", "bottpgo", "bottpseg", "tpDraft", "tpPart", "tp");
      bindLine("botslin", "botslgo", "botslseg", "slDraft", "slPart", "sl");
      const hb = document.getElementById("bothold");
      if (hb) hb.onclick = e => { e.preventDefault(); toggleHold(hb.dataset.id, hb.dataset.on === "1"); };
      const mct = document.getElementById("mctog");
      if (mct && fac) mct.onclick = e => { e.preventDefault(); applyMcMode(!mcOn); };
      const cv = document.getElementById("botcandles");
      if (cv && window.DeskChart) {
        const coint = Object.assign({ mint: p.mint, address: p.mint, chain: coin.chain || "solana" }, coin, {
          age_h: ageH, pool: coin.pool, candles: (coin.candles && coin.candles.length) ? coin.candles : (p.candles || []),
          candle_source: coin.candle_source || p.candle_source
        });
        dsWanted(p.mint, () => render());
        gtWanted(coint);
        const tf = tfFor(p.mint, coint.age_h), step = (TFS[tf] || TFS["5m"])[2], g = OHLC[p.mint + "|" + tf], gt = g && g.cs && g.cs.length ? g.cs : null;
        const desk = mergeDeskLive(p.mint, deskCandles(coint.candles || [], step), step);
        const livePx = livePrice(p.mint, coint, desk.length ? desk[desk.length - 1].t : 0) || p.price;
        const base = applyLiveCandle(mergeCandles(gt, desk, step), livePx, step);
        const k = mcOn ? fac : 1;
        const list = (k == null) ? [] : base.map(q => {
          const px = q.c, mc = (fac != null && px != null && isFinite(px)) ? px * fac : null;
          const c = k === 1 ? q.c : q.c * k, o = k === 1 ? q.o : q.o * k, h = k === 1 ? q.h : q.h * k, l = k === 1 ? q.l : q.l * k;
          return { ...q, o, h, l, c, px, mc };
        });
        const ath = athFrom(coint, base);
        const sc = v => (v == null || k == null) ? null : v * k;
        const lines = posChartLines(p.entry_price, open ? snap : null, open ? draft : {}, ath, sc, { exit: open ? null : p.exit_price, fmt: mcOn ? kfmt : price });
        const zkey = "bot:" + p.id;
        S.chartSlotBot = S.chartSlotBot || {};
        S.chartZoomUser = S.chartZoomUser || {};
        const userZ = !!S.chartZoomUser[zkey];
        const saved = S.chartOff[zkey] != null || S.chartSlotBot[zkey] != null;
        if (saved) cv._st = Object.assign(cv._st || {}, { off: S.chartOff[zkey] || 0, slot: S.chartSlotBot[zkey] || cv._st && cv._st.slot });
        const lastC = drawCoinChart(cv, list, {
          loading: !!(coint.pool || coint.address || coint.mint) && (!g || g.loading) && !base.length,
          step, min: 1, lines, entryLine: null,
          until: Date.now() / 1000,
          live: livePx == null || k == null ? null : (k === 1 ? livePx : livePx * k),
          livePx, liveMc: fac != null && livePx != null ? livePx * fac : null,
          fmt: mcOn ? kfmt : undefined,
          emptyText: mcOn && k == null ? "Market cap n/a" : (base.length ? undefined : "no price data yet"),
          volume: volOn(), mcFmt: kfmt,
          fit: !userZ && !saved,
          tip: (candle, info) => {
            const when = info && info.time ? info.time : "";
            const px = candle.px != null ? candle.px : candle.c;
            const mc = candle.mc;
            return `<div class="t">${esc(when)}</div><div><span class="k">Price</span> ${esc(price(px))}</div>` +
              (mc != null ? `<div><span class="k">MC</span> ${esc(kfmt(mc))}</div>` : "");
          },
          focus: (function () {
            const openT = p.opened_at ? Date.parse(p.opened_at) / 1000 : null;
            const closeT = p.closed_at ? Date.parse(p.closed_at) / 1000 : null;
            if (!openT) return null;
            const from = openT - 30 * 60;
            const hasMkt = !!(gt && gt.length >= 5) || (desk && desk.length >= 5) || (p.candle_source && p.candle_source !== "desk prices");
            const lastDesk = desk.length ? desk[desk.length - 1].t : null;
            let to = Date.now() / 1000;
            if (!hasMkt && closeT) to = Math.max(closeT + 2 * 3600, lastDesk || closeT);
            if (to - from < 15 * 60) to = from + 15 * 60;
            return [from, to];
          })(),
          tip: (candle, info) => {
            const when = info && info.time ? info.time : "";
            const pr = candle.px != null ? candle.px : candle.c;
            const mc = candle.mc;
            return `<div class="t">${esc(when)}</div><div><span class="k">Price</span> ${esc(price(pr))}</div>` +
              (mc != null ? `<div><span class="k">MC</span> ${esc(kfmt(mc))}</div>` : "");
          },
          onDragEnd: (id, px, kind) => {
            if (!open || !p.entry_price) return;
            const raw = (k && k !== 1) ? px / k : px;
            S.lineDraft[key] = S.lineDraft[key] || {};
            if (kind === "sl" || id === "sl") {
              const pct = 100 * (1 - raw / p.entry_price);
              S.lineDraft[key].slPrice = raw; S.lineDraft[key].slPct = pct;
              S.slDraft[key] = String(Math.round(Math.abs(pct) * 10) / 10);
            } else if (kind === "tp" || id === "tp") {
              const pct = 100 * (raw / p.entry_price - 1);
              S.lineDraft[key].tpPrice = raw; S.lineDraft[key].tpPct = pct;
              S.tpDraft[key] = String(Math.round(pct * 10) / 10);
            }
            render();
          }
        });
        const persistZoom = () => { if (cv._st) { S.chartOff[zkey] = cv._st.off; S.chartSlotBot[zkey] = cv._st.slot; } };
        cv.addEventListener("pointerup", () => {
          if (cv._st && saved) { /* already zoomed */ }
          if (cv._st && (S.chartSlotBot[zkey] != null || S.chartOff[zkey])) S.chartZoomUser[zkey] = true;
          persistZoom();
        });
        const doZoom = (dir, fromUser) => {
          DeskChart.zoom(cv, dir);
          if (fromUser) S.chartZoomUser[zkey] = dir !== "fit";
          persistZoom();
        };
        const zout = document.getElementById("zout"), zin = document.getElementById("zin"), zfit = document.getElementById("zfit");
        if (zout) zout.onclick = e => { e.preventDefault(); doZoom("out", true); };
        if (zin) zin.onclick = e => { e.preventDefault(); doZoom("in", true); };
        if (zfit) zfit.onclick = e => { e.preventDefault(); doZoom("fit", false); S.chartZoomUser[zkey] = false; };
        const ensureClosedFit = () => {
          if (S.chartZoomUser[zkey] || saved || !cv._st || !cv._info) return;
          const pw = Math.max(1, (cv.clientWidth || 0) - 64);
          if (cv._info.slots && cv._st.slot * cv._info.slots > pw + 0.5) doZoom("fit");
        };
        if (!userZ && !saved) { ensureClosedFit(); requestAnimationFrame(ensureClosedFit); }
        persistZoom();
      }
      bindTfButtons(p.mint);
    } };
  }


  // ---------- v58 Strategies tab: per-bot legs with on/off, W/L, P&L and trade count ----------
  function fmtSol(v, signed) {
    if (v == null || !isFinite(v)) return "—";
    const n = Number(v);
    const body = n.toFixed(4) + " SOL";
    return signed && n > 0 ? "+" + body : body;
  }
  function stratPnl(s) {
    if (!s) return { txt: "—", cls: "" };
    if (s.unit === "USD" || s.pnl_usd != null && s.pnl_sol == null) {
      const v = s.pnl_usd;
      return { txt: moneyS(v), cls: v == null ? "" : v >= 0 ? "green" : "red" };
    }
    const v = s.pnl_sol;
    return { txt: fmtSol(v, true), cls: v == null ? "" : v >= 0 ? "green" : "red" };
  }
  async function toggleStrategy(bot, id, on) {
    const key = bot + ":" + id;
    if (S.stratBusy) return;
    S.stratBusy = key;
    const books = (S.strategies && S.strategies.books) || [];
    let prev = null;
    for (const b of books) for (const s of (b.strategies || [])) if (b.id === bot && s.id === id) { prev = s.enabled; s.enabled = on; }
    render();
    try {
      await deskRequest({ action: "strategy_toggle", bot, strategy: id, enabled: on, ts: Date.now() });
    } catch (e) {
      for (const b of books) for (const s of (b.strategies || [])) if (b.id === bot && s.id === id) s.enabled = prev;
      toast(e && e.message === "token" ? "Sign in from Telegram to change strategies" : "Couldn’t change that strategy");
    }
    try { S.strategies = await get("strategies.json"); S.stratMissing = false; } catch (e) {}
    S.stratBusy = null;
    render();
  }
  // ---------- v85 Research tab: paste a CA, the desk gathers free data and a free AI writes a verdict ----------
  // Research only: nothing here buys or sells. Same signed request path as Scan / Hold.
  const resNum = v => v == null || !isFinite(v) ? "—" : v >= 1e9 ? (v / 1e9).toFixed(1) + "B" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + "K" : String(Math.round(v));
  const resUsd = v => v == null || !isFinite(v) ? "—" : "$" + resNum(v);
  const resPct = v => v == null || !isFinite(v) ? "—" : (v > 0 ? "+" : "") + Math.round(v) + "%";
  const resAgo = ts => { if (!ts) return ""; const s = Math.max(0, Date.now() / 1000 - ts); return s < 90 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " d ago"; };
  // v86: Home Screen apps have their own storage and never see the Telegram link's t= code. Let the owner paste it.
  function hasDeskToken() { try { return !!localStorage.getItem("desk.t"); } catch (e) { return false; } }
  function tokenPasteHtml() {
    return `<div class="card"><div style="font-weight:700">Connect this app to the desk</div>
      <div class="s sec wrap" style="margin-top:4px">In Telegram send <b>/status</b> to the bot. Long-press the <b>Desk app</b> link under it, tap <b>Copy</b>, and paste it here. You only do this once. It also makes Scan and Hold work in this app.</div>
      <form id="tokform" class="scanform" style="margin-top:10px">
        <input id="tokin" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the Desk app link">
        <button type="submit" class="mbtn" id="tokbtn">Save</button>
      </form></div>`;
  }
  function bindTokenPaste(onDone) {
    const f = document.getElementById("tokform");
    if (!f) return;
    f.onsubmit = e => {
      e.preventDefault();
      const raw = ((document.getElementById("tokin") || {}).value || "").trim();
      const tm = raw.match(/[#?&]t=([^&\s#]+)/), dm = raw.match(/[#?&]d=([^&\s#]+)/);
      if (!tm) { toast("That link has no access code. Copy the Desk app link from /status"); return; }
      const d = dm ? decodeURIComponent(dm[1]).trim() : null;
      if (d && DP && d !== DP) { toast("That link is for a different desk"); return; }
      try { localStorage.setItem("desk.t", decodeURIComponent(tm[1]).trim()); } catch (err) { toast("Could not save on this phone"); return; }
      const i = document.getElementById("tokin"); if (i) { i.value = ""; i.blur(); }
      toast("Connected to the desk");
      if (onDone) onDone(); else render();
    };
  }
  const RES_SENT = {};
  async function requestResearch(mint, force) {
    if (!force && RES_SENT[mint] && Date.now() - RES_SENT[mint] < 20000) return true;
    RES_SENT[mint] = Date.now();
    try { await deskRequest({ action: "research", mint }); return true; }
    catch (e) { delete RES_SENT[mint]; S.resErr = S.resErr || {}; S.resErr[mint] = e && e.message === "token" ? "Open the latest Status link from Telegram so this app can talk to the desk." : "Could not reach the desk. Try again."; return false; }
  }
  let resPollTimer = null;
  function startResearchPoll(mint, sentAt) {
    clearTimeout(resPollTimer);
    let n = 0;
    const tick = async () => {
      if (route().name !== "research" || decodeURIComponent(route().arg || "") !== mint) return;
      try { await getOpt(`research/${mint}.json`, S.research, mint); } catch (e) {}
      const a = S.research[mint];
      const fresh = a && a.ts && a.ts * 1000 >= sentAt - 5000;
      render();
      if (fresh && (a.status === "done" || a.status === "error")) {
        try { S.researchIdx = await get("research/_index.json"); } catch (e) {}
        render();
        return;
      }
      if (n++ > 75) { S.resErr = S.resErr || {}; S.resErr[mint] = "The desk did not answer in time. Is the bot running?"; render(); return; }
      resPollTimer = setTimeout(tick, 2000);
    };
    resPollTimer = setTimeout(tick, 1500);
  }
  function researchFormHtml(mint) {
    return `<div class="scanbox glass">
        <div class="sh" style="margin:0 0 8px;padding:0"><h2>Research a coin</h2></div>
        <form id="resform" class="scanform" action="#/research" method="get">
          <input id="resin" name="ca" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste a Solana CA" value="${esc(mint || "")}">
          <button type="submit" class="mbtn" id="resbtn">Research</button>
        </form>
        <div class="s sec wrap" style="margin-top:8px">The desk checks the chart, holders, the dev wallet, the coin's X posts, X mentions, news and Telegram, then a free AI gives its opinion. Takes about a minute. Never buys or sells.</div>
      </div>`;
  }
  function bindResearchForm() {
    const form = document.getElementById("resform");
    if (!form) return;
    form.onsubmit = e => {
      e.preventDefault();
      const ca = parseCa((document.getElementById("resin") || {}).value);
      if (!ca) { toast("Paste a coin contract address"); return; }
      if (/^0x/i.test(ca)) { toast("Research works for Solana coins only"); return; }
      const inp = document.getElementById("resin"); if (inp) inp.blur();
      runResearch(ca, true);
    };
  }
  async function runResearch(mint, force) {
    if (S.resErr) delete S.resErr[mint];
    const sentAt = Date.now();
    S.resSent = S.resSent || {};
    S.resSent[mint] = sentAt;
    if (route().name !== "research" || decodeURIComponent(route().arg || "") !== mint) go("#/research/" + encodeURIComponent(mint));
    else render();
    const ok = await requestResearch(mint, force);
    render();
    if (ok) startResearchPoll(mint, sentAt);
  }
  function resVerdictHtml(ai) {
    if (!ai || !ai.ok) return `<div class="card"><div class="vt" style="font-size:18px;font-weight:700">AI opinion unavailable</div><div class="s sec wrap" style="margin-top:4px">${esc((ai && ai.why) || "The free AI did not answer.")} The checks below are still real data.</div></div>`;
    const col = { good: "var(--green)", mixed: "#f5a623", avoid: "var(--red)" }[ai.verdict] || "var(--sec)";
    const word = { good: "Looks good", mixed: "Mixed", avoid: "Avoid" }[ai.verdict] || ai.verdict;
    const bar = (lab, v, inv) => {
      const c = v == null ? "var(--ter)" : (inv ? (v >= 7 ? "var(--red)" : v >= 4 ? "#f5a623" : "var(--green)") : (v >= 7 ? "var(--green)" : v >= 4 ? "#f5a623" : "var(--red)"));
      return `<div class="resbar"><span class="sec">${lab}</span><span class="restrack"><i style="width:${v == null ? 0 : v * 10}%;background:${c}"></i></span><b>${v == null ? "—" : v}/10</b></div>`;
    };
    const li = (arr, cls) => (arr || []).map(x => `<li class="${cls}">${esc(x)}</li>`).join("");
    return `<div class="card resverdict" style="border:1px solid color-mix(in srgb, ${col} 45%, transparent)">
        <div class="resvhead"><span class="resdot" style="background:${col}"></span><span class="vt" style="color:${col}">${esc(word)}</span><span class="s ter" style="margin-left:auto">AI · free model</span></div>
        ${ai.story ? `<div class="s wrap" style="margin-top:6px;font-weight:600">${esc(ai.story)}</div>` : ""}
        ${ai.summary ? `<div class="s sec wrap" style="margin-top:6px">${esc(ai.summary)}</div>` : ""}
        <div style="margin-top:10px">${bar("Viral", ai.viral)}${bar("Risk", ai.risk, true)}</div>
        ${(ai.good && ai.good.length) || (ai.bad && ai.bad.length) ? `<ul class="reslist">${li(ai.good, "g")}${li(ai.bad, "b")}</ul>` : ""}
        ${ai.buzz ? `<div class="s sec wrap" style="margin-top:8px"><b>Buzz:</b> ${esc(ai.buzz)}</div>` : ""}
      </div>`;
  }
  function resTweetHtml(t) {
    if (!t) return "";
    if (!t.ok) return `<div class="restw"><div class="s sec wrap">${ext(t.url, esc(t.kind === "community" ? "X community" : "X link"), "")} · ${esc(t.why || "not readable")}</div></div>`;
    if (t.kind === "profile") return `<div class="restw"><div class="s"><b>${ext(t.url, "@" + esc(t.author || "?"), "")}</b> <span class="sec">${esc(t.author_name || "")}</span></div>
        <div class="s sec">${resNum(t.followers)} followers · ${resNum(t.posts)} posts${t.joined ? " · joined " + esc(String(t.joined).slice(4, 16)) : ""}</div>
        ${t.bio ? `<div class="s wrap" style="margin-top:4px">${esc(t.bio)}</div>` : ""}</div>`;
    const q = t.quoted ? `<div class="restq"><div class="s"><b>@${esc(t.quoted.author || "?")}</b> <span class="sec">${resNum(t.quoted.followers)} followers</span></div>
        <div class="s wrap">${esc((t.quoted.text || "").slice(0, 220))}</div>
        <div class="s sec">${resNum(t.quoted.views)} views · ${resNum(t.quoted.likes)} likes · ${resNum(t.quoted.reposts)} reposts</div></div>` : "";
    return `<div class="restw"><div class="s"><b>${ext(t.url, "@" + esc(t.author || "?"), "")}</b> <span class="sec">${resNum(t.followers)} followers${t.ts ? " · " + resAgo(t.ts) : ""}</span></div>
        <div class="s wrap" style="margin-top:4px">${esc((t.text || "").slice(0, 280))}</div>
        <div class="s sec" style="margin-top:4px">${resNum(t.views)} views · ${resNum(t.likes)} likes · ${resNum(t.reposts)} reposts · ${resNum(t.replies)} replies</div>${q}</div>`;
  }
  function resKv(label, val, cls) { return `<div class="kv"><span class="sec">${esc(label)}</span><span class="${cls || ""}">${val}</span></div>`; }
  function researchResultHtml(a) {
    const m = a.market || {}, h = a.holders || {}, ck = a.checks || {}, own = a.own || {};
    const L = a.links || {};
    const linkBtn = (u, t) => safeUrl(u) ? `<a class="chip" href="${esc(safeUrl(u))}" target="_blank" rel="noopener">${esc(t)}</a>` : "";
    const head = `<div class="coinhead" style="margin:14px var(--g) 0"><div class="cname">${logo(a.symbol || a.name || a.mint, a.image, 40)}<span>${esc(a.name || shortAddr(a.mint))}${a.symbol ? ` <span class="sec">$${esc(a.symbol)}</span>` : ""}</span></div>
        <div class="s ter" style="margin-top:4px">${esc(shortAddr(a.mint))} · researched ${resAgo(a.ts)}${a.took_s ? " in " + Math.round(a.took_s) + "s" : ""}</div></div>`;
    const links = `<div class="reslinks">${linkBtn(L.dexscreener, "Chart")}${linkBtn(L.pump, "pump.fun")}${linkBtn(L.twitter, "X")}${linkBtn(L.x_search, "Search X")}${linkBtn(L.telegram, "Telegram")}${linkBtn(L.website, "Website")}${linkBtn(L.rugcheck, "RugCheck")}</div>`;
    const checks = (ck.good && ck.good.length) || (ck.bad && ck.bad.length) ? `<div class="sh"><h2>Quick checks</h2></div><div class="card"><ul class="reslist" style="margin:0">${(ck.good || []).map(x => `<li class="g">${esc(x)}</li>`).join("")}${(ck.bad || []).map(x => `<li class="b">${esc(x)}</li>`).join("")}</ul></div>` : "";
    const chg = m.chg || {};
    const market = m.ok ? `<div class="sh"><h2>Market</h2></div><div class="card">
        ${resKv("Market cap", resUsd(m.mcap_usd))}
        ${resKv("Liquidity", m.dex === "pumpfun" ? "pump.fun curve" : resUsd(m.liq_usd))}
        ${resKv("Volume 1h / 24h", resUsd(m.vol_h1) + " / " + resUsd(m.vol_h24))}
        ${resKv("Buys / sells 1h", (m.buys_h1 == null ? "—" : m.buys_h1) + " / " + (m.sells_h1 == null ? "—" : m.sells_h1))}
        ${resKv("Price 5m · 1h · 24h", `<span class="${chg.m5 == null ? "ter" : chg.m5 >= 0 ? "green" : "red"}">${resPct(chg.m5)}</span> · <span class="${chg.h1 == null ? "ter" : chg.h1 >= 0 ? "green" : "red"}">${resPct(chg.h1)}</span> · <span class="${chg.h24 == null ? "ter" : chg.h24 >= 0 ? "green" : "red"}">${resPct(chg.h24)}</span>`)}
        ${resKv("Age", m.age_min == null ? "—" : m.age_min < 90 ? Math.round(m.age_min) + " min" : m.age_min < 2880 ? Math.round(m.age_min / 60) + " h" : Math.round(m.age_min / 1440) + " days")}
        ${m.boosts ? resKv("DexScreener boosts", String(m.boosts)) : ""}
      </div>` : `<div class="card"><div class="s sec">Market: ${esc(m.why || "unavailable")}</div></div>`;
    const holders = h.ok ? `<div class="sh"><h2>Holders &amp; dev</h2></div><div class="card">
        ${resKv("Holders", h.holders == null ? "—" : Number(h.holders).toLocaleString())}
        ${resKv("Top 10 own", h.top10_pct == null ? "—" : h.top10_pct + "%", (h.top10_pct || 0) >= 35 ? "red" : "")}
        ${resKv("Dev holds", (h.dev_pct || 0) + "%" + (h.dev_sold_all ? " (sold all)" : ""), (h.dev_pct || 0) >= 5 ? "red" : "")}
        ${h.dev_other_coins != null ? resKv("Dev's other coins", String(h.dev_other_coins), h.dev_other_coins >= 5 ? "red" : "") : ""}
        ${resKv("Insider wallets", String(h.insiders || 0), h.insiders ? "red" : "")}
        ${resKv("Mint / freeze power", (h.mint_authority ? "mint ON" : "mint off") + " · " + (h.freeze_authority ? "freeze ON" : "freeze off"), h.mint_authority || h.freeze_authority ? "red" : "green")}
        ${(h.risks || []).map(r => `<div class="s wrap ${r.level === "danger" ? "red" : "sec"}" style="margin-top:4px">• ${esc(r.name)}${r.text ? " — " + esc(r.text) : ""}</div>`).join("")}
      </div>` : `<div class="card"><div class="s sec">Holders: ${esc(h.why || "unavailable")}</div></div>`;
    const tw = (a.tweets || []);
    const xs = a.x_search || {};
    const xTop = xs.ok && xs.top && xs.top.length ? xs.top.map(t => resTweetHtml(Object.assign({ ok: true, kind: "post" }, t))).join("") : "";
    const xblock = `<div class="sh"><h2>X / Twitter</h2></div><div class="card">
        ${tw.length ? tw.map(resTweetHtml).join("") : `<div class="s sec">The coin links no X post or profile.</div>`}
        <div class="s ${xs.ok ? "" : "sec"} wrap" style="margin-top:8px">${xs.ok ? `<b>${xs.posts_1h}</b> X posts mention the CA in the last hour` : "CA mentions on X: " + esc(xs.why || "unavailable")}</div>
        ${xTop}
      </div>`;
    const nw = a.news || {}, tg = a.telegram;
    const news = `<div class="sh"><h2>News &amp; Telegram</h2></div><div class="card">
        ${nw.ok ? (nw.items && nw.items.length ? nw.items.map(n => `<div class="resnews">${ext(n.url, esc(n.title), "")}<div class="s ter">${esc(n.source || "")}${n.when ? " · " + esc(String(n.when).slice(5, 16)) : ""}</div></div>`).join("") : `<div class="s sec">No news this week about “${esc(nw.query)}”.</div>`) : `<div class="s sec">News: ${esc(nw.why || "unavailable")}</div>`}
        <div class="s ${tg && tg.ok ? "" : "sec"}" style="margin-top:8px">Telegram: ${tg ? (tg.ok ? resNum(tg.members) + " members" : esc(tg.why || "not readable")) : "no link"}</div>
      </div>`;
    const ownTr = (own.our_trades || []);
    const ownb = `<div class="sh"><h2>Our desk</h2></div><div class="card">
        ${resKv("Copy leader bought it", own.leader_buys ? "Yes (" + own.leader_buys + "x)" : "No", own.leader_buys ? "green" : "")}
        ${resKv("Our bots traded it", ownTr.length ? ownTr.map(t => esc(t.mode + " " + (t.strategy || "") + " " + (t.status || ""))).join(", ") : "No")}
        ${own.rec_trades ? resKv("Recorder saw", own.rec_trades + " trades · " + own.rec_traders + " wallets") : ""}
      </div>`;
    const desc = a.description ? `<div class="card"><div class="s sec">Description</div><div class="s wrap" style="margin-top:4px">${esc(a.description)}</div></div>` : "";
    return head + links + resVerdictHtml(a.ai) + checks + market + holders + xblock + news + ownb + desc +
      `<div class="gut" style="margin:14px var(--g) 0"><div class="s ter wrap">${esc(a.note || "")}</div>
       <button class="mbtn ghost" id="resagain" style="margin-top:12px;width:100%">Research again</button></div><div class="spacer"></div>`;
  }
  function researchTab(arg) {
    const mint = arg && parseCa(arg) && !/^0x/i.test(arg) ? arg : "";
    const after = () => {
      bindResearchForm();
      bindTokenPaste();
      // load on our own too: the main poll only calls loadRoute once state.json is in
      if (!mint && S.researchIdx == null && !researchTab.idxBusy) {
        researchTab.idxBusy = true;
        get("research/_index.json").then(j => { S.researchIdx = j; }, e => { if (e.status) S.researchIdx = []; })
          .finally(() => { researchTab.idxBusy = false; if (route().name === "research") render(); });
      }
      if (mint && !S.research[mint] && !S.missing[`research/${mint}.json`] && !(S.resSent && S.resSent[mint]) && researchTab.busy !== mint) {
        researchTab.busy = mint;
        getOpt(`research/${mint}.json`, S.research, mint).catch(() => {})
          .finally(() => { researchTab.busy = null; if (route().name === "research") render(); });
      }
      const again = document.getElementById("resagain");
      if (again) again.onclick = () => runResearch(mint, true);
      view.querySelectorAll("[data-resmint]").forEach(b => b.onclick = e => { e.preventDefault(); go("#/research/" + encodeURIComponent(b.dataset.resmint)); });
    };
    const top = navbar() + `<div style="margin:16px var(--g) 0">${researchFormHtml(mint)}</div>` + (!mint && !hasDeskToken() ? tokenPasteHtml() : "");
    if (!mint) {
      const idx = Array.isArray(S.researchIdx) ? S.researchIdx : [];
      const col = { good: "green", avoid: "red" };
      const rows = idx.map(r => `<a class="row" href="#/research/${esc(encodeURIComponent(r.mint))}" data-resmint="${esc(r.mint)}">
          ${logo(r.symbol || r.name || r.mint, r.image, 32)}
          <span class="main"><div class="t">${esc(r.name || shortAddr(r.mint))}${r.symbol ? ` <span class="sec">$${esc(r.symbol)}</span>` : ""}</div><div class="s">${resAgo(r.ts)}</div></span>
          <span class="v"><div class="${col[r.verdict] || "sec"}" style="font-weight:700">${esc(r.verdict ? ({ good: "Good", mixed: "Mixed", avoid: "Avoid" }[r.verdict] || r.verdict) : "—")}</div><div class="s">${r.viral == null ? "" : "viral " + r.viral + "/10"}</div></span></a>`).join("");
      return { html: top + (rows ? `<div class="sh"><h2>Recent research</h2></div><div class="list">${rows}</div>` : `<div class="gut" style="margin-top:16px"><div class="s sec wrap">Paste a coin's contract address above. Results stay here for later.</div></div>`), after };
    }
    const a = S.research[mint];
    const sentAt = (S.resSent && S.resSent[mint]) || 0;
    const err = S.resErr && S.resErr[mint];
    const working = sentAt && !err && !(a && a.ts && a.ts * 1000 >= sentAt - 5000 && (a.status === "done" || a.status === "error"));
    if (err && !hasDeskToken()) return { html: top + tokenPasteHtml(), after() { after(); bindTokenPaste(() => runResearch(mint, true)); } };
    if (err) return { html: top + `<div class="card"><div class="vt red" style="font-size:18px">Not sent</div><div class="s sec wrap" style="margin-top:4px">${esc(err)}</div><button class="mbtn ghost" id="resagain" style="margin-top:12px;width:100%">Try again</button></div>`, after };
    if (working) {
      const step = a && a.status === "working" && a.ts * 1000 >= sentAt - 5000 ? a.step : "Sending to the desk";
      const secs = Math.round((Date.now() - sentAt) / 1000);
      return { html: top + `<div class="card resworking"><div class="resspin"></div><div><div style="font-weight:700">${esc(step)}…</div><div class="s sec">${secs}s · usually 30-60s</div></div></div>` +
        (a && a.status === "done" ? `<div class="s ter" style="margin:14px var(--g) 0">Last result:</div>` + researchResultHtml(a) : ""), after };
    }
    if (a && a.status === "error") return { html: top + `<div class="card"><div class="vt red" style="font-size:18px">Research failed</div><div class="s sec wrap" style="margin-top:4px">${esc(a.error || "")}</div><button class="mbtn ghost" id="resagain" style="margin-top:12px;width:100%">Try again</button></div>`, after };
    if (a && a.status === "done") return { html: top + researchResultHtml(a), after };
    if (S.missing[`research/${mint}.json`]) return { html: top + `<div class="card"><div class="s sec wrap">Not researched yet.</div><button class="mbtn" id="resagain" style="margin-top:12px;width:100%">Research this coin</button></div>`, after };
    return { html: top + `<div class="gut">${sk(34, "60%")}${sk(180, null, "margin-top:12px")}</div>`, after };
  }

  function strategiesTab() {
    const body = S.strategies;
    if (!body) return navbar() + `<div class="gut" style="margin-top:12px">${S.stratMissing ? '<div class="list"><div class="empty">The desk hasn’t published strategies.json yet</div></div>' : sk(420, null, "border-radius:14px")}</div>`;
    const books = body.books || [];
    const blocks = books.map(book => {
      const rows = (book.strategies || []).map(s => {
        const pnl = stratPnl(s);
        const wr = s.trades ? Math.round(100 * (s.wins || 0) / s.trades) + "%" : "—";
        const on = !!s.enabled;
        const busy = S.stratBusy === book.id + ":" + s.id;
        return `<div class="stratrow">
          <div class="stratmain">
            <div class="t">${esc(s.label)}</div>
            ${s.blurb ? `<div class="s">${esc(s.blurb)}</div>` : ""}
            <div class="stratstats">
              <span>W/L <b>${esc((s.wins || 0) + "/" + (s.losses || 0))}</b>${s.trades ? " · " + esc(wr) : ""}</span>
              <span>P&amp;L <b class="${pnl.cls}">${esc(pnl.txt)}</b></span>
              <span>${esc(String(s.trades || 0))} trades</span>
            </div>
            ${book.id === "live_auto" && s.paper ? `<div class="stratpaper">Paper ${esc((s.paper.wins || 0) + "/" + (s.paper.losses || 0))} · <b class="${stratPnl(s.paper).cls}">${esc(stratPnl(s.paper).txt)}</b> · ${esc(String(s.paper.trades || 0))} trades</div>` : ""}
            ${s.promo && s.promo.reason ? `<div class="stratpromo">${esc(s.promo.state ? s.promo.state.replace(/_/g, " ") + " · " : "")}${esc(s.promo.reason)}</div>` : ""}
            ${s.id === "copy" && s.copy_latency && s.copy_latency.n ? `<div class="copylat">Avg copy latency <b>${esc(s.copy_latency.avg_ms == null ? "—" : Math.round(s.copy_latency.avg_ms) + " ms")}</b> · ${esc(String(s.copy_latency.n))} timed fill${s.copy_latency.n === 1 ? "" : "s"}</div>` : (s.id === "copy" ? `<div class="copylat">Avg copy latency — · no timed fills yet</div>` : "")}
          </div>
          <span class="swwrap" data-bot="${esc(book.id)}" data-id="${esc(s.id)}" data-on="${on ? "0" : "1"}" role="switch" aria-checked="${on ? "true" : "false"}" aria-label="${esc(s.label)}">
            <span class="switch ${on ? "on" : ""} ${busy ? "locked" : ""}"></span>
          </span>
        </div>`;
      }).join("");
      return `<div class="stratbook"><h2>${esc(book.label)}</h2><div class="list">${rows || '<div class="empty">No strategies</div>'}</div></div>`;
    }).join("");
    const after = () => {
      view.querySelectorAll(".swwrap[data-bot]").forEach(el => {
        el.onclick = () => toggleStrategy(el.dataset.bot, el.dataset.id, el.dataset.on === "1");
      });
    };
    return { html: navbar() + `<div class="gut" style="margin-top:4px"><div class="s wrap">Every strategy can be turned on for each bot. Toggles only enable or disable a leg — hard checks, the 18% stop and the 50% daily stop stay as they are. Copy trade on Paper never spends SOL. Turning it on for the LIVE bot is an owner action and will spend SOL after the hard checks. Paper stats are shown under each LIVE row.</div></div>` + blocks, after };
  }

  function render() {

    tickOffline();
    if (document.querySelector("canvas.inspecting, canvas.linedrag, canvas.holding")) return;
    if (document.activeElement && ["tpin", "slin", "bottpin", "botslin", "scanin", "scanpct", "resin", "tokin"].includes(document.activeElement.id)) return;
    const r = route();
    view.classList.toggle("bottab", r.name === "bot");
    document.querySelectorAll(".tab").forEach(t => t.classList.toggle("on", t.dataset.tab === r.name || ((r.name === "coin" || r.name === "audit" || r.name === "scan" || r.name === "hot" || r.name === "misses") && t.dataset.tab === "home") || (r.name === "report" && t.dataset.tab === "activity")));
    const tabs = [...document.querySelectorAll(".tab")], on = tabs.findIndex(t => t.classList.contains("on")), ind = document.getElementById("tabind");
    if (ind && on >= 0) {
      const tab = tabs[on];
      const bar = document.getElementById("tabbar");
      if (tab && bar && bar.scrollWidth > bar.clientWidth + 1) {
        ind.style.width = tab.offsetWidth + "px";
        ind.style.transform = `translateX(${tab.offsetLeft - bar.scrollLeft}px)`;
      } else {
        ind.style.width = "";
        ind.style.transform = `translateX(${on * 100}%)`;
      }
    }
    if (!BASE) { if (!document.getElementById("gb")) { view.innerHTML = gate(); bindGate(); } document.getElementById("tabbar").hidden = true; return; }
    const y = navAnim ? 0 : window.scrollY;
    try {
    const out = r.name === "bot" && r.arg ? botPosScreen(decodeURIComponent(r.arg)) : r.name === "bot" ? botTab()
      : r.name === "strategies" ? strategiesTab()
      : r.name === "research" ? researchTab(r.arg && decodeURIComponent(r.arg))
      : r.name === "desk" ? deskTab() : r.name === "agents" ? agentsTab() : r.name === "activity" ? activityTab() : r.name === "account" ? accountTab()
      : r.name === "coin" && r.arg ? coinScreen(decodeURIComponent(r.arg)) : r.name === "audit" ? auditScreen(r.arg && decodeURIComponent(r.arg))
      : r.name === "scan" ? scanScreen(r.arg && decodeURIComponent(r.arg))
      : r.name === "hot" ? hotScreen()
      : r.name === "report" && r.arg ? reportScreen(decodeURIComponent(r.arg))
      : r.name === "misses" ? home() : home();
    const o = typeof out === "string" ? { html: out } : out;
    const ae = document.activeElement && document.activeElement.id === "q";
    view.innerHTML = o.html;
    if (navAnim && !RM()) { view.classList.remove("enter"); void view.offsetWidth; view.classList.add("enter");
      view.querySelectorAll(".list > .row, .acard, .agentfull, .stats > div").forEach((el, i) => el.style.setProperty("--i", Math.min(i, 12))); }
    navAnim = false;
    if (S.state) seenReady = true;
    if (o.after) o.after();
    bind(ae);
    if (y) window.scrollTo(0, y);
    } catch (e) {
      console.error("render failed", e);
      navAnim = false;
      S.err = true;
    }
  }
  function bind(refocus) {
    const sb = document.getElementById("searchbtn");
    if (sb) sb.onclick = () => { S.showSearch = !S.showSearch; render(); const q = document.getElementById("q"); if (q) q.focus(); };
    const q = document.getElementById("q");
    if (q) { q.oninput = () => { S.search = q.value; const pos = q.selectionStart; render(); const n = document.getElementById("q"); n.focus(); n.setSelectionRange(pos, pos); };
      if (refocus) q.focus(); }
    view.querySelectorAll("[data-range]").forEach(b => b.onclick = () => { S.range = b.dataset.range; chartPrev = null; render(); });
    view.querySelectorAll("[data-book]").forEach(b => b.onclick = async () => {
      const id = b.dataset.book === "LIVE" ? "PAPER" : b.dataset.book;
      S.book = id;
      S.histDay = null;
      try { localStorage.setItem("desk.book", id === "misses" ? "misses" : id); } catch (e) {}
      chartPrev = null;
      if ((id === "live_auto" || id === "paper_bot") && !S.bot && !S.botMissing) {
        try { S.bot = await get("bot.json"); S.botMissing = false; } catch (e) { if (e.status) S.botMissing = true; }
      }
      if (id === "misses" && route().name !== "misses") go("#/misses");
      else if (id !== "misses" && route().name === "misses") go("#/home");
      else render();
      if (id === "live_auto" || id === "paper_bot") pollNow();
    });
    bindTfButtons(routeMint());
  }
  let navAnim = false;
  document.addEventListener("click", e => {
    const tfBtn = e.target.closest && e.target.closest("[data-tf]");
    if (tfBtn && view.contains(tfBtn)) {
      e.preventDefault();
      applyTf(tfBtn.dataset.mint || routeMint(), tfBtn.dataset.tf);
      return;
    }
    const a = e.target.closest && e.target.closest("a");
    if (!a || a.target === "_blank" || a.hasAttribute("download") || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute("href") || "";
    if (a.getAttribute("data-back") === "1") {
      e.preventDefault();
      if (canGoBack()) history.back();
      else go(href || "#/home", true);
      return;
    }
    if (href.charAt(0) === "#" && href.charAt(1) === "/") {
      if (routeUrl(href) === location.pathname + location.search + location.hash) return;
      e.preventDefault();
      go(href);
    }
  }, true);
  window.addEventListener("popstate", async () => {
    keepD(); navAnim = true;
    window.scrollTo(0, 0); render();
    if (S.state) { try { await loadRoute(null); } catch (e) {} render(); }
  });
  window.addEventListener("hashchange", async () => {
    if (navLock) return;
    keepD(); navAnim = true;
    if (!history.state || !history.state.desk) history.replaceState({ desk: 1, deskIdx: (history.state && history.state.deskIdx) || 0 }, "", location.pathname + location.search + location.hash);
    window.scrollTo(0, 0); render();
    if (S.state) { try { await loadRoute(null); } catch (e) {} render(); }
  });
  let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(render, 150); });

  if ("serviceWorker" in navigator && !LOCAL) {
    let swReload = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || swReload) return;
      swReload = true;
      location.reload();
    });
    navigator.serviceWorker.register("sw.js?v=86", { updateViaCache: "none" }).then(reg => { try { reg.update(); } catch (e) {} }).catch(() => {});
  }
  render();
  if (BASE) poll();
  window.desk = { S, render };
})();
