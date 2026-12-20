// Lending Atlas client. Plain ES modules, no framework, no third-party code. Untrusted text (answers,
// sources, errors) is only ever inserted with textContent / DOM APIs, never innerHTML.

import { renderChart } from "./charts.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k);
  return n;
};
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
const when = (iso) => { try { return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }); } catch { return iso; } };
const pct = (v) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const plural = (n, one, many = `${one}s`) => `${n === 1 ? "one" : n} ${n === 1 ? one : many}`;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

let CFG = { appName: "Lending Atlas", maxQueryChars: 400, client: { timeoutMs: 15000 }, examples: [], voice: { enabled: false } };

// ---------- API client: timeouts, error envelope, offline ----------
class ApiError extends Error {
  constructor(status, body, fallback) {
    const e = body?.error || {};
    super(e.message || fallback);
    this.status = status;
    this.code = e.code || (status === 0 ? "network" : "http_" + status);
    this.retryable = e.retryable ?? (status === 0 || status >= 500);
    this.extra = e;
    this.traceId = e.traceId || null;
  }
}
// While an answer is being worked out the background rails speed up (body.busy, CSS only).
let busyCount = 0;
const setBusy = (d) => { busyCount = Math.max(0, busyCount + d); document.body.classList.toggle("busy", busyCount > 0); };

async function api(path, opts = {}) {
  const asking = path === "/api/ask";
  if (asking) setBusy(1);
  try { return await request(path, opts); } finally { if (asking) setBusy(-1); }
}

async function request(path, { method = "GET", body, headers = {}, timeoutMs = CFG.client.timeoutMs } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(path, {
      method, signal: ctrl.signal, credentials: "same-origin",
      headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    clearTimeout(timer);
    if (e.name === "AbortError") throw new ApiError(0, { error: { code: "timeout", message: "The service took too long to respond. Please try again.", retryable: true } });
    throw new ApiError(0, { error: { code: "network", message: navigator.onLine === false ? "You appear to be offline. Check your connection and try again." : "Couldn't reach Lending Atlas. It may be briefly unavailable; please try again.", retryable: true } });
  }
  clearTimeout(timer);
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw new ApiError(res.status, data, res.status >= 500 ? "The service is temporarily unavailable. Please try again shortly." : "The request couldn't be completed.");
  return { data, headers: res.headers };
}

function banner(text, bad = false) {
  const b = $("#banner");
  if (!text) { b.hidden = true; return; }
  b.textContent = text;
  b.classList.toggle("bad", bad);
  b.hidden = false;
}
window.addEventListener("offline", () => banner("You're offline. Questions will work again when your connection returns.", true));
window.addEventListener("online", () => banner(""));

// ---------- background: SMIL keeps running under CSS reduced-motion, so pause it explicitly ----------
const bgSvg = $("#bg-svg");
function syncBackground() {
  if (!bgSvg?.pauseAnimations) return;
  if (reducedMotion.matches || document.hidden) bgSvg.pauseAnimations(); else bgSvg.unpauseAnimations();
}
reducedMotion.addEventListener?.("change", syncBackground);
document.addEventListener("visibilitychange", syncBackground);

// ---------- routing: tabs + footer pages, hash based ----------
const TABS = ["home", "ask", "dashboard", "sources", "status", "how", "guide"];
const PAGES = ["about", "disclaimer", "privacy", "licence", "versions"];
// First-visit loaders per tab. A fixed Map, so a name from the URL hash can only reach these functions.
const TAB_LOADERS = new Map([["home", loadGlance], ["dashboard", loadDashboard], ["sources", loadSources], ["status", loadStatus], ["how", setupHow], ["guide", setupGuide]]);
const TITLES = { home: "", ask: "Ask", dashboard: "Dashboard", sources: "Sources", status: "Status", how: "How it works", guide: "How to use", about: "About", disclaimer: "Disclaimer", privacy: "Privacy", licence: "Licence", versions: "Version history" };
const loaded = new Set();
let current = null;

function route(name, { focus = false, scroll = true } = {}) {
  if (!TABS.includes(name) && !PAGES.includes(name)) name = "home";
  const prev = current;
  current = name;
  for (const t of TABS) {
    const on = t === name;
    const tab = $(`#tab-${t}`);
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on || (PAGES.includes(name) && t === "home") ? 0 : -1;
    $(`#panel-${t}`).hidden = !on;
    if (on && focus) tab.focus();
  }
  for (const p of PAGES) $(`#page-${p}`).hidden = p !== name;
  for (const a of $$(".foot a[data-route]")) { if (a.dataset.route === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
  document.title = TITLES[name] ? `${TITLES[name]} · ${CFG.appName}` : `${CFG.appName}: ${CFG.tagline || "AI assistant for lending and payments teams"}`;
  if (location.hash.slice(1) !== name) history.replaceState(null, "", `#${name}`);
  if (scroll && prev && prev !== name) window.scrollTo(0, 0);
  if (name === "ask") { chatOpen(); if (prev && prev !== "ask" && !$("#chat-q").disabled) $("#chat-q").focus({ preventScroll: true }); }
  if (!loaded.has(name)) {
    loaded.add(name);
    const load = TAB_LOADERS.get(name); // a Map, not an object lookup: no inherited keys such as "constructor"
    if (typeof load === "function") load();
  }
}
$(".tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) route(b.dataset.tab); });
$(".tabs").addEventListener("keydown", (e) => {
  const i = TABS.indexOf(document.activeElement?.dataset?.tab);
  if (i < 0) return;
  const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
  if (next >= 0) { e.preventDefault(); route(TABS[next], { focus: true }); }
});
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-route]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  route(a.dataset.route);
  if (PAGES.includes(a.dataset.route)) $(`#page-${a.dataset.route} h1`)?.focus?.();
});
window.addEventListener("hashchange", () => route(location.hash.slice(1)));
for (const p of PAGES) $(`#page-${p} h1`)?.setAttribute("tabindex", "-1");

// ---------- theme menu (Dark / Light / System, saved in this browser) ----------
const THEME_ICON = { dark: "☾", light: "☀", system: "◐" };
const themeBtn = $("#theme-toggle"), themeMenu = $("#theme-menu");
function applyTheme(t) {
  if (!THEME_ICON[t]) t = "system";
  document.documentElement.setAttribute("data-theme", t);
  $("#theme-icon").textContent = THEME_ICON[t];
  themeBtn.setAttribute("aria-label", `Change theme (current: ${t[0].toUpperCase()}${t.slice(1)})`);
  for (const b of $$("[data-theme-option]", themeMenu)) b.setAttribute("aria-checked", String(b.dataset.themeOption === t));
}
function openThemeMenu(open) {
  themeMenu.hidden = !open;
  themeBtn.setAttribute("aria-expanded", String(open));
  if (open) ($("[aria-checked='true']", themeMenu) || $("button", themeMenu)).focus();
}
themeBtn.addEventListener("click", () => openThemeMenu(themeMenu.hidden));
themeMenu.addEventListener("click", (e) => {
  const b = e.target.closest("[data-theme-option]");
  if (!b) return;
  try { localStorage.setItem("la-theme", b.dataset.themeOption); } catch { /* ignore */ }
  applyTheme(b.dataset.themeOption);
  openThemeMenu(false);
  themeBtn.focus();
});
themeMenu.addEventListener("keydown", (e) => {
  const items = $$("button", themeMenu);
  const i = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus(); }
  else if (e.key === "Escape") { openThemeMenu(false); themeBtn.focus(); }
  else if (e.key === "Tab") openThemeMenu(false);
});
document.addEventListener("click", (e) => { if (!themeMenu.hidden && !e.target.closest("#theme-picker")) openThemeMenu(false); });

// ---------- config + quota ----------
async function loadConfig() {
  try {
    const { data } = await api("/api/config");
    CFG = { ...CFG, ...data };
  } catch {
    banner("Lending Atlas is having trouble starting. Some features may be unavailable; please refresh in a minute.", true);
    return;
  }
  $("#app-name").textContent = CFG.appName;
  route(current, { scroll: false }); // refresh the title with the configured name
  $("#q").maxLength = CFG.maxQueryChars;
  $("#chat-q").maxLength = CFG.maxQueryChars;
  updateCount();
  chatCount();
  $("#chat-examples").replaceChildren(el("span", { class: "sr", text: "Examples:" }), ...CFG.examples.slice(0, 4).map((q) => el("button", { type: "button", text: q, onclick: () => fillQuestion(q) })));
  if (CFG.links?.repo) $("#repo-link").href = CFG.links.repo;
  if (CFG.version) $("#version-current").textContent = `You're using version ${CFG.version}. The latest release is listed first.`;
  const ex = $("#examples");
  ex.replaceChildren(el("span", { class: "sr", text: "Examples:" }), ...CFG.examples.map((q) => el("button", { type: "button", text: q, onclick: () => fillQuestion(q) })));
  setupVoice();
  if (CFG.turnstileSiteKey) setupTurnstile();
  if (loaded.has("guide")) $("#guide-limits").textContent = `Five steps, about a minute. ${limitsText()}`;
  // A fixed corner chip, not the banner: inserting a banner here would shift the whole page (CLS).
  if (CFG.environment && CFG.environment !== "production") document.body.append(el("div", { class: "env-chip", role: "note", text: `Test environment: ${CFG.environment}` }));
}

function limitsText(u = CFG.usage) {
  if (!u?.enabled) return "Ask as many questions as you like.";
  const total = u.questionsPerSession * (u.sessionsPerWindow || 1);
  return `To keep the demo free for everyone, each visitor can ask ${plural(total, "question")} every ${u.windowDays} days. Browsing the dashboard, sources, status and guides is always free.`;
}

let quotaState = null;
function renderQuota(q) {
  quotaState = q;
  const box = $("#quota");
  if (!q || !q.enabled) { box.replaceChildren(); return; }
  const one = q.questionsPerSession === 1;
  let text, cls = "pill";
  if (q.state === "in_session") text = one ? "Your free question is ready" : `${q.questionsLeft} of ${q.questionsPerSession} questions left · ends ${new Date(q.sessionEndsAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
  else if (q.state === "available") text = one ? "Your free question this week is ready" : `${q.questionsPerSession} free questions this week`;
  else if (q.state === "used") { text = `You've used this week's free ${one ? "question" : "questions"} · next from ${when(q.nextSessionAt)}`; cls += " used"; }
  else text = "Checking your free question…";
  box.replaceChildren(el("span", { class: cls, text }));
  const blocked = q.state === "used";
  for (const id of ["#ask-btn", "#q", "#chat-send", "#chat-q"]) $(id).disabled = blocked;
  renderMeters(q);
}
// "Questions asked X · Y left": shown below both question boxes.
function renderMeters(q) {
  const total = q.questionsPerSession * (CFG.usage?.sessionsPerWindow || 1);
  const left = q.state === "used" ? 0 : q.state === "available" ? q.questionsPerSession : Math.max(0, q.questionsLeft ?? 0);
  const asked = Math.max(0, Math.min(total, q.questionsUsed ?? (q.state === "used" ? total : q.questionsPerSession - left)));
  const period = (CFG.usage?.windowDays || 7) === 7 ? "this week" : `in ${CFG.usage.windowDays} days`;
  for (const m of $$("[data-meter]")) {
    m.hidden = false;
    const fill = el("span", { class: "q-fill" });
    fill.style.width = `${total ? Math.round((asked / total) * 100) : 0}%`; // CSSOM, allowed by the style-src CSP
    const bar = el("span", { class: "q-bar", "aria-hidden": "true" }, fill);
    m.replaceChildren(el("span", { class: "q-text", role: "status" },
      el("span", {}, "Questions asked ", el("strong", { text: String(asked) })), " · ",
      el("span", {}, el("strong", { text: String(left) }), ` left ${period}`)), bar);
    m.classList.toggle("empty", left === 0);
  }
}
async function loadQuota() {
  try { renderQuota((await api("/api/quota")).data); } catch { for (const m of $$("[data-meter]")) m.hidden = true; }
}

// ---------- voice input (Web Speech API, browser-native) ----------
// One controller per question box (Home and Ask), and only one listens at a time. A second press
// stops at once: the UI resets immediately and abort() discards the session, because some browsers
// (Safari) never fire onend after stop(). While listening, the button pulses; it animates faster
// while speech is heard. Reduced-motion users get a steady ring instead.
let activeVoice = null;
const voices = [];
function makeVoice({ mic, input, status, onText }) {
  let recog = null;
  const ctl = {
    get active() { return Boolean(recog); },
    reset(message) {
      const r = recog;
      recog = null;
      if (activeVoice === ctl) activeVoice = null;
      if (r) { r.onresult = r.onerror = r.onend = r.onspeechstart = r.onspeechend = null; try { r.abort(); } catch { /* already stopped */ } }
      mic.setAttribute("aria-pressed", "false");
      mic.classList.remove("hearing");
      mic.setAttribute("aria-label", "Ask by voice");
      if (message !== undefined) status.textContent = message;
    },
    start(SR) {
      if (activeVoice && activeVoice !== ctl) activeVoice.reset("");
      const r = new SR();
      recog = r;
      activeVoice = ctl;
      r.lang = CFG.voice.lang || "en-IN";
      r.interimResults = true;
      r.maxAlternatives = 1;
      const base = input.value ? `${input.value.trim()} ` : "";
      mic.setAttribute("aria-pressed", "true");
      mic.setAttribute("aria-label", "Stop listening");
      status.textContent = "Listening… speak your question. Press the microphone again to stop.";
      r.onspeechstart = () => mic.classList.add("hearing");
      r.onspeechend = () => mic.classList.remove("hearing");
      r.onresult = (e) => {
        let text = "";
        for (const res of e.results) text += res[0].transcript;
        input.value = (base + text).slice(0, CFG.maxQueryChars);
        onText();
      };
      r.onerror = (e) => ctl.reset(e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "Microphone access was blocked. Allow it in your browser settings, or type instead."
        : e.error === "no-speech" ? "Didn't catch that. Try again, or type your question." : e.error === "aborted" ? "" : "Voice input isn't available right now. Please type your question.");
      r.onend = () => { if (recog === r) ctl.reset(input.value ? "Got it. Check the text, then press Ask." : ""); };
      try { r.start(); } catch { ctl.reset("Voice input isn't available right now. Please type your question."); }
    },
  };
  voices.push({ mic, ctl });
  return ctl;
}
const homeVoice = makeVoice({ mic: $("#mic"), input: $("#q"), status: $("#voice-status"), onText: () => updateCount() });
const chatVoice = makeVoice({ mic: $("#chat-mic"), input: $("#chat-q"), status: $("#chat-voice-status"), onText: () => chatCount() });
function setupVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  for (const { mic, ctl } of voices) {
    if (!CFG.voice?.enabled || !SR) { mic.hidden = true; continue; }
    mic.hidden = false;
    if (mic.dataset.bound) continue;
    mic.dataset.bound = "1";
    mic.addEventListener("click", () => { if (ctl.active) ctl.reset(mic.closest("form").querySelector("textarea").value ? "Stopped. Check the text, then press Ask." : ""); else ctl.start(SR); });
  }
}
document.addEventListener("visibilitychange", () => { if (document.hidden && activeVoice) activeVoice.reset(""); });

// ---------- Turnstile (only when enabled) ----------
let turnstileToken = null;
function setupTurnstile() {
  const box = $("#turnstile");
  box.hidden = false;
  window.onTurnstileLoad = () => window.turnstile.render(box, { sitekey: CFG.turnstileSiteKey, callback: (t) => { turnstileToken = t; } });
  document.head.append(el("script", { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad", async: true, defer: true }));
}

// ---------- ask ----------
const qEl = $("#q");
function updateCount() { $("#q-count").textContent = `${qEl.value.length} / ${CFG.maxQueryChars}`; }
function fillQuestion(q) {
  const box = current === "ask" ? $("#chat-q") : qEl;
  if (box.disabled) return;
  box.value = q.slice(0, CFG.maxQueryChars);
  if (box === qEl) updateCount(); else chatCount();
  box.focus();
}
qEl.addEventListener("input", updateCount);
qEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("#ask-form").requestSubmit(); } });
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { e.preventDefault(); route("ask"); $("#chat-q").focus(); }
  if (e.key === "Escape") hidePopover();
});

let inFlight = false;
$("#ask-form").addEventListener("submit", (e) => { e.preventDefault(); if (homeVoice.active) homeVoice.reset(""); const q = qEl.value.trim(); if (q) ask(q, rid()); });
$("#ask-btn").disabled = false; // enabled only once the handler above is attached

async function ask(q, key) {
  if (inFlight) return;
  inFlight = true;
  const btn = $("#ask-btn");
  btn.disabled = true;
  const out = $("#answer");
  out.replaceChildren(el("div", { class: "loading", role: "status" }, el("span", { class: "spinner", "aria-hidden": "true" }), "Searching verified sources and checking the answer…"));
  try {
    const { data } = await api("/api/ask", { method: "POST", body: { q, turnstileToken }, headers: { "idempotency-key": key } });
    out.replaceChildren(renderAnswer(data));
    if (data.usage) renderQuota(data.usage);
    out.firstElementChild?.focus?.();
  } catch (err) {
    out.replaceChildren(renderError(err, () => ask(q, key)));
    if (err.extra?.usage) renderQuota(err.extra.usage);
  } finally {
    inFlight = false;
    btn.disabled = quotaState?.state === "used";
    if (window.turnstile && turnstileToken) { try { window.turnstile.reset(); } catch { /* ignore */ } turnstileToken = null; }
  }
}

function renderError(err, retry) {
  const card = el("div", { class: "error-card", role: "alert", "data-code": err.code || "error" },
    el("strong", { text: err.code === "weekly_limit" ? "You've used this week's free question" : err.code === "daily_capacity" ? "Demo capacity reached" : err.status === 0 ? "Connection problem" : err.status >= 500 ? "Service temporarily unavailable" : "Couldn't answer that" }),
    el("p", { text: err.message }));
  if (err.extra?.retryAt) card.append(el("p", { text: `You can ask again from ${when(err.extra.retryAt)}. Meanwhile, the Dashboard, Sources, How it works and How to use tabs stay available.` }));
  if (err.retryable && err.code !== "weekly_limit" && err.code !== "daily_capacity") card.append(el("button", { type: "button", text: "Try again", onclick: retry }));
  if (err.traceId) card.append(el("p", { class: "ref", text: `Reference: ${err.traceId}` }));
  return card;
}

function renderAnswer(a, { chat = false } = {}) {
  const cites = new Map(a.citations.map((c) => [c.n, c]));
  const card = el("article", { class: `answer${a.status === "no_answer" ? " no-answer" : ""}`, tabindex: "-1", "aria-label": "Answer" });
  const tags = el("div", { class: "answer-tags" });
  tags.append(el("span", { class: "badge mode", title: a.mode === "generative" ? "Written by the model from cited sources, then checked" : "Assembled from the sources' own sentences, then checked", text: a.mode === "generative" ? "AI-written, checked" : "From verified sources" }));
  if (a.cached) tags.append(el("span", { class: "badge mode", text: "cached" }));
  if (a.contextUsed) tags.append(el("span", { class: "badge mode", title: a.resolvedQuery || "", text: "follow-up" }));
  card.append(el("div", { class: "answer-top" }, chat ? el("span", { class: "answer-q sr", text: a.query }) : el("p", { class: "answer-q", text: a.query }), tags));

  if (a.status === "no_answer") card.append(el("p", { class: "msg", text: a.message }));
  const multi = a.sections.length > 1;
  for (const s of a.sections) {
    if (multi) card.append(el("h3", { class: "section-q", text: s.question }));
    if (s.status !== "answered") {
      if (multi) card.append(el("p", { class: "msg", text: s.reason === "low_confidence" ? "Not enough in the verified sources to answer this part reliably, so it isn't answered." : "This part isn't covered by the verified sources, so it isn't answered." }));
      continue;
    }
    const conf = el("span", { class: `badge conf-${s.confidence.label}`, title: `How closely the sources match your question (${s.confidence.score})`, text: `${s.confidence.label} match` });
    if (!multi) tags.prepend(conf); else card.lastChild.append(" ", conf);
    const ul = el("ul", { class: "bullets" });
    for (const b of s.bullets) {
      const li = el("li", {}, b.text);
      for (const n of b.cite) li.append(citeChip(cites.get(n)));
      ul.append(li);
    }
    card.append(ul);
  }
  if (a.notices?.length) card.append(el("div", { class: "notices", role: "note" }, ...a.notices.map((n) => el("p", { text: n }))));
  if (a.citations.length) {
    card.append(el("div", { class: "sources" }, el("h3", { text: "Sources" }), el("ol", {}, ...a.citations.map((c) => el("li", { id: `src-${a.traceId}-${c.n}` },
      el("a", { href: c.url, target: "_blank", rel: "noopener noreferrer", text: c.title }),
      el("div", { class: "src-meta", text: `${c.section}${c.paras ? ` · ${c.paras}` : ""} · ${c.docRef || c.issuer} · verified ${c.lastVerified}` }))))));
  }
  if (a.related?.length) {
    card.append(el("div", { class: "related" }, el("span", { text: a.status === "no_answer" ? "Closest sources:" : "Related:" }),
      ...a.related.map((r) => el("a", { href: r.url, target: "_blank", rel: "noopener noreferrer", class: "chip", text: `${r.short}: ${r.section}` }))));
  }
  const foot = el("div", { class: "answer-foot" }, feedbackWidget(a.traceId));
  if (a.steps?.length) {
    foot.append(el("details", { class: "workflow" }, el("summary", { text: `How this answer was made · ${a.latencyMs} ms` }),
      el("ol", {}, ...a.steps.map((s) => el("li", { text: `${s.agent}.${s.step} · ${s.ms} ms${s.ok ? "" : " · failed"}` })))));
  }
  card.append(foot);
  return card;
}

// ---------- Ask tab: chats ----------
// Several named chats, kept in this browser only (localStorage), each a list of turns. A turn
// stores the question as the server masked it (personal details removed) and the checked answer.
// Follow-ups send the last few questions of the same chat as context; the server uses them to
// widen retrieval only, and every point is still checked against the cited sources.
const CHAT_KEY = "la-chats";
const chatCfg = () => ({ maxChats: CFG.chat?.maxChats ?? 20, maxTurns: CFG.chat?.maxTurns ?? 30, contextTurns: CFG.chat?.contextTurns ?? 3 });
const CHAT_BYTES = 1_500_000; // stay well under the ~5 MB localStorage quota
const chatQ = $("#chat-q");
let chats = loadChats();
let chatBusy = false;
let chatRendered = null;

function loadChats() {
  const v = store.get(CHAT_KEY, null);
  if (!v || v.v !== 1 || !Array.isArray(v.chats)) return { v: 1, active: null, chats: [] };
  v.chats = v.chats.filter((c) => c && typeof c.id === "string" && Array.isArray(c.turns)).map((c) => ({ ...c, title: String(c.title || "Chat").slice(0, 60) }));
  return v;
}
function saveChats() {
  const { maxChats, maxTurns } = chatCfg();
  chats.chats.sort((a, b) => b.updated - a.updated);
  chats.chats = chats.chats.slice(0, maxChats);
  for (const c of chats.chats) c.turns = c.turns.slice(-maxTurns);
  // Drop the oldest chats (never the open one) until the store fits.
  while (JSON.stringify(chats).length > CHAT_BYTES && chats.chats.length > 1) {
    const i = chats.chats.findLastIndex((c) => c.id !== chats.active);
    chats.chats.splice(i, 1);
  }
  store.set(CHAT_KEY, chats);
}
const activeChat = () => chats.chats.find((c) => c.id === chats.active) || null;
function newChat({ focus = true } = {}) {
  const cur = activeChat();
  if (cur && !cur.turns.length) { if (focus) chatQ.focus(); return cur; } // reuse an empty chat
  const c = { id: rid(), title: "New chat", named: false, created: Date.now(), updated: Date.now(), turns: [] };
  chats.chats.unshift(c);
  chats.active = c.id;
  saveChats();
  renderChat();
  if (focus) chatQ.focus();
  return c;
}
function chatOpen() {
  if (!activeChat()) { if (chats.chats.length) chats.active = chats.chats[0].id; else newChat({ focus: false }); }
  renderChat();
}
function chatCount() { $("#chat-q-count").textContent = `${chatQ.value.length} / ${CFG.maxQueryChars}`; }
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };

function renderChatList() {
  $("#chat-list").replaceChildren(...chats.chats.map((c) => el("li", {},
    el("button", { type: "button", class: "chat-item", "aria-current": c.id === chats.active ? "true" : null, onclick: () => { if (chatBusy) return; chats.active = c.id; saveChats(); renderChat(); chatQ.focus(); } },
      el("span", { class: "ci-title", text: c.title }),
      el("span", { class: "ci-meta", text: `${c.turns.length} question${c.turns.length === 1 ? "" : "s"} · ${ago(c.updated)}` })))));
}
function turnNode(t, i) {
  return el("li", { class: "turn", "data-turn": String(i) },
    el("div", { class: "bubble user" }, el("span", { class: "sr", text: "You asked: " }), t.q),
    el("div", { class: "bubble bot" }, renderAnswer(t.a, { chat: true })));
}
function renderChat() {
  const c = activeChat();
  if (!c) return;
  $("#chat-title").textContent = c.title;
  $("#chat-title").hidden = false;
  $("#chat-rename-form").hidden = true;
  $("#chat-delete").disabled = chatBusy;
  renderChatList();
  // Re-render the thread only when the chat changed, so open popovers and focus survive.
  const key = `${c.id}:${c.turns.length}`;
  if (chatRendered !== key) {
    $("#chat-thread").replaceChildren(...c.turns.map(turnNode));
    chatRendered = key;
  }
  $("#chat-empty").hidden = c.turns.length > 0;
}
async function chatSend(q, key = rid(), retryNode = null) {
  if (chatBusy) return;
  const c = activeChat() || newChat({ focus: false });
  chatBusy = true;
  $("#chat-send").disabled = true;
  $("#chat-delete").disabled = true;
  $("#chat-empty").hidden = true;
  const pending = el("li", { class: "turn pending" },
    el("div", { class: "bubble user", text: q }),
    el("div", { class: "bubble bot" }, el("div", { class: "loading", role: "status" }, el("span", { class: "spinner", "aria-hidden": "true" }), "Searching the sources and checking the answer…")));
  if (retryNode) retryNode.replaceWith(pending); else $("#chat-thread").append(pending);
  pending.scrollIntoView({ block: "nearest", behavior: reducedMotion.matches ? "auto" : "smooth" });
  // Each turn carries the standalone question it resolved to, so chained follow-ups keep the topic.
  const context = c.turns.slice(-chatCfg().contextTurns).map((t) => ({ q: t.cq || t.q }));
  try {
    const { data } = await api("/api/ask", { method: "POST", body: { q, turnstileToken, context }, headers: { "idempotency-key": key } });
    const { steps, usage, ...answer } = data;
    const turn = { q: data.query || q, cq: data.contextQuery || data.query || q, a: { ...answer, steps }, at: Date.now() };
    c.turns.push(turn);
    c.updated = Date.now();
    if (!c.named && c.turns.length === 1) c.title = turn.q.length > 60 ? `${turn.q.slice(0, 59)}…` : turn.q;
    saveChats();
    pending.replaceWith(turnNode(turn, c.turns.length - 1));
    chatRendered = `${c.id}:${c.turns.length}`;
    if (usage) renderQuota(usage);
    chatQ.value = "";
    chatCount();
    $("#chat-thread").lastElementChild?.querySelector(".answer")?.focus({ preventScroll: true });
  } catch (err) {
    // Failed turns are shown with a retry but never stored.
    pending.classList.remove("pending");
    pending.lastElementChild.replaceChildren(renderError(err, () => chatSend(q, key, pending)));
    if (err.extra?.usage) renderQuota(err.extra.usage);
  } finally {
    chatBusy = false;
    $("#chat-send").disabled = quotaState?.state === "used";
    renderChat();
    if (window.turnstile && turnstileToken) { try { window.turnstile.reset(); } catch { /* ignore */ } turnstileToken = null; }
  }
}
$("#chat-form").addEventListener("submit", (e) => { e.preventDefault(); if (chatVoice.active) chatVoice.reset(""); const q = chatQ.value.trim(); if (q) chatSend(q); });
chatQ.addEventListener("input", chatCount);
chatQ.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#chat-form").requestSubmit(); } });
$("#chat-new").addEventListener("click", () => { if (!chatBusy) newChat(); });
$("#chat-rename").addEventListener("click", () => {
  const c = activeChat();
  if (!c) return;
  $("#chat-title").hidden = true;
  $("#chat-rename-form").hidden = false;
  const inp = $("#chat-rename-input");
  inp.value = c.title;
  inp.select();
  inp.focus();
});
$("#chat-rename-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const c = activeChat();
  const name = $("#chat-rename-input").value.replace(/\s+/g, " ").trim().slice(0, 60);
  if (c && name) { c.title = name; c.named = true; saveChats(); }
  renderChat();
  $("#chat-rename").focus();
});
$("#chat-rename-cancel").addEventListener("click", () => { renderChat(); $("#chat-rename").focus(); });
$("#chat-rename-input").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); renderChat(); $("#chat-rename").focus(); } });
$("#chat-delete").addEventListener("click", () => {
  const c = activeChat();
  if (!c || chatBusy) return;
  if (c.turns.length && !confirm(`Delete “${c.title}”? This removes it from this browser.`)) return;
  chats.chats = chats.chats.filter((x) => x.id !== c.id);
  chats.active = chats.chats[0]?.id || null;
  saveChats();
  chatRendered = null;
  chatOpen();
  $("#chat-new").focus();
});
$("#chat-send").disabled = false; // enabled only once the handler above is attached
// Another tab changed the chats: pick up its version.
window.addEventListener("storage", (e) => { if (e.key === CHAT_KEY && !chatBusy) { chats = loadChats(); chatRendered = null; if (current === "ask") chatOpen(); } });

// ---------- citations: hover / focus popover ----------
function citeChip(c) {
  if (!c) return null;
  const a = el("a", { class: "cite", href: c.url, target: "_blank", rel: "noopener noreferrer", "aria-label": `Source ${c.n}: ${c.title}, ${c.section}`, text: String(c.n) });
  a.addEventListener("mouseenter", () => showPopover(a, c));
  a.addEventListener("focus", () => showPopover(a, c));
  a.addEventListener("mouseleave", hidePopover);
  a.addEventListener("blur", hidePopover);
  return a;
}
function showPopover(anchor, c) {
  const p = $("#popover");
  let host = c.url;
  try { host = new URL(c.url).host; } catch { /* keep */ }
  p.replaceChildren(
    el("div", { class: "p-title", text: c.title }),
    el("div", { class: "p-meta", text: `${c.section}${c.paras ? ` · ${c.paras}` : ""}` }),
    el("div", { class: "p-meta", text: `${c.issuer}${c.docRef ? ` · ${c.docRef}` : ""} · issued ${c.issued} · verified ${c.lastVerified}${c.status === "superseded" ? " · superseded" : c.status === "withdrawn" ? " · withdrawn by the publisher" : ""}` }),
    el("div", { class: "p-snippet", text: c.snippet.length > 220 ? `${c.snippet.slice(0, 219)}…` : c.snippet }),
    el("div", { class: "p-url", text: `Opens ${host}` }));
  p.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = p.offsetWidth, h = p.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const top = r.bottom + 8 + h > window.innerHeight ? r.top - h - 8 : r.bottom + 8;
  p.style.left = `${left}px`;
  p.style.top = `${Math.max(8, top)}px`;
}
function hidePopover() { $("#popover").hidden = true; }
window.addEventListener("scroll", hidePopover, { passive: true });

// ---------- feedback ----------
function feedbackWidget(traceId) {
  const box = el("div", { class: "feedback", role: "group", "aria-label": "Was this helpful?" }, el("span", { text: "Helpful?" }));
  const msg = el("span", { "aria-live": "polite" });
  const up = el("button", { type: "button", "aria-pressed": "false", "aria-label": "Helpful", text: "👍" });
  const down = el("button", { type: "button", "aria-pressed": "false", "aria-label": "Not helpful", text: "👎" });
  const reason = el("select", { "aria-label": "What was wrong?", hidden: true },
    el("option", { value: "", text: "What was wrong?" }),
    ...[["wrong", "Wrong"], ["incomplete", "Incomplete"], ["outdated", "Out of date"], ["irrelevant", "Not relevant"], ["unclear", "Unclear"], ["other", "Other"]].map(([v, t]) => el("option", { value: v, text: t })));
  async function send(rating, why) {
    up.setAttribute("aria-pressed", String(rating === "up"));
    down.setAttribute("aria-pressed", String(rating === "down"));
    try {
      await api("/api/feedback", { method: "POST", body: { traceId, rating, reason: why || null } });
      msg.textContent = rating === "up" ? "Thanks!" : why ? "Thanks, logged for review." : "Thanks. Tell us what was wrong?";
    } catch (e) { msg.textContent = e.message; }
  }
  up.addEventListener("click", () => { reason.hidden = true; send("up"); });
  down.addEventListener("click", () => { reason.hidden = false; send("down"); reason.focus(); });
  reason.addEventListener("change", () => { if (reason.value) send("down", reason.value); });
  box.append(up, down, reason, msg);
  return box;
}

// ---------- dashboard (and the Home glance, which reuses the same metrics) ----------
const KPI_DEFS = {
  questions: { label: "Questions asked", get: (m) => m.usage?.questions, fmt: String, sub: "in the selected period", series: "questions_by_day", sum: true },
  visitors: { label: "Visitors", get: (m) => m.usage?.visitors, fmt: String, sub: "distinct daily pseudonyms" },
  answerRate: { label: "Answered", get: (m) => m.usage?.answerRate, fmt: pct, sub: "questions answered from sources", series: "answer_rate_by_day" },
  noAnswerRate: { label: "Honest “not covered”", get: (m) => m.usage?.noAnswerRate, fmt: pct, sub: "said so instead of guessing" },
  helpfulRate: { label: "Rated helpful", get: (m) => m.usage?.helpfulRate, fmt: pct, sub: (m) => `${m.usage?.feedbackCount ?? 0} ratings` },
  p95LatencyMs: { label: "Answer time (p95)", get: (m) => m.usage?.p95LatencyMs, fmt: (v) => `${v} ms`, sub: "95% of answers were faster", series: "latency_by_day", lowerIsBetter: true },
  avgLatencyMs: { label: "Average answer time", get: (m) => m.usage?.avgLatencyMs, fmt: (v) => `${v} ms`, series: "latency_by_day", lowerIsBetter: true },
  cacheHitRate: { label: "Served from cache", get: (m) => m.usage?.cacheHitRate, fmt: pct },
  errorRate: { label: "Server error rate", get: (m) => m.usage?.errorRate, fmt: pct },
  rateLimited: { label: "Rate-limited requests", get: (m) => m.usage?.rateLimited, fmt: String },
  avgConfidence: { label: "Average source match", get: (m) => m.usage?.avgConfidence, fmt: (v) => v.toFixed(2) },
  evalPass: { label: "Test questions passed", get: (m) => m.eval?.passRate, fmt: pct, sub: (m) => `${m.eval?.cases} golden questions, offline` },
  evalRecall: { label: "Right source found", get: (m) => m.eval?.retrievalRecallAtK, fmt: pct, sub: "offline recall@k" },
  evalMrr: { label: "Retrieval MRR (offline)", get: (m) => m.eval?.mrr, fmt: (v) => v.toFixed(3) },
  evalFaithfulness: { label: "Points traceable to source", get: (m) => m.eval?.faithfulness, fmt: pct, sub: "offline faithfulness" },
  evalLeaks: { label: "Restricted-content leaks", get: (m) => m.eval?.accessLeaks, fmt: String, sub: "offline access-control test" },
  kbDocs: { label: "Curated sources", get: (m) => m.kb?.docs, fmt: String, sub: (m) => `${m.kb?.chunks} checked sections` },
  corpusDocs: { label: "Full-text sources", get: (m) => m.datasets?.find((d) => d.id === "corpus_docs_by_issuer")?.rows.reduce((a, r) => a + r.value, 0) ?? null, fmt: (v) => v.toLocaleString("en-IN"), sub: "quoted word for word" },
};
const DEFAULT_KPIS = ["questions", "answerRate", "noAnswerRate", "helpfulRate", "p95LatencyMs", "evalPass", "kbDocs", "corpusDocs"];
const DEFAULT_CHARTS = ["questions_by_day", "answer_rate_by_day", "answered_by_day", "no_answer_reasons", "feedback", "eval_quality", "top_cited_docs", "latency_by_day", "corpus_docs_by_year", "corpus_docs_by_entity", "corpus_docs_by_type", "kb_docs_by_product"];
const HOME_KPIS = ["questions", "answerRate", "p95LatencyMs", "corpusDocs"];
// Home shows two charts: the first two of these that have data (the corpus chart needs the corpus loaded).
const HOME_CHARTS = ["questions_by_day", "corpus_docs_by_entity", "kb_docs_by_product"];
// Plain-language captions: what each chart shows and how to read it.
const CAPTIONS = {
  questions_by_day: "How many questions were asked each day.",
  answered_by_day: "Each day's questions split into answered from sources and honestly marked as not covered.",
  latency_by_day: "Average time to a checked answer, per day. Lower is better.",
  status_breakdown: "How every question ended.",
  no_answer_reasons: "When the assistant declined, why: not covered, too weak a match, or out of scope.",
  feedback: "What visitors said about the answers they got.",
  eval_quality: "Results on the fixed set of test questions run with every release.",
  top_cited_docs: "The publications that answers relied on most.",
  kb_docs_by_product: "How many verified sources cover each product area.",
  kb_docs_by_type: "Verified sources by kind of publication.",
  kb_docs_by_evidence: "Verified sources by how they were checked.",
  kb_sections_by_evidence: "Indexed sections by how they were checked.",
  kb_docs_by_access: "Sources by who may see them.",
  answer_rate_by_day: "Share of each day's questions answered from sources. The dashed line is the 7-day average.",
  corpus_docs_by_year: "Documents in the full-text source corpus, by the year they were issued.",
  corpus_docs_by_entity: "How many source documents apply to each type of institution.",
  corpus_docs_by_type: "Source documents by kind: directions, circulars, amendments, drafts.",
  corpus_docs_by_issuer: "Source documents per publishing organisation.",
};

let metrics = null;
async function fetchMetrics(days) { metrics = (await api(`/api/metrics?days=${days}`)).data; return metrics; }

// KPI trend: the latest half of the period against the half before it, plus a sparkline.
function kpiTrend(def, m) {
  const ds = def.series && m.datasets?.find((d) => d.id === def.series);
  const v = (ds?.rows || []).map((r) => r.value).filter((x) => x != null).map(Number);
  if (v.length < 4) return null;
  const k = Math.floor(v.length / 2);
  const agg = (a) => (def.sum ? a.reduce((x, y) => x + y, 0) : a.reduce((x, y) => x + y, 0) / a.length);
  const cur = agg(v.slice(-k)), prev = agg(v.slice(-2 * k, -k));
  const change = prev ? Math.round(((cur - prev) / prev) * 100) : null;
  const dir = change == null || change === 0 ? "flat" : change > 0 ? "up" : "down";
  const good = dir === "flat" ? "flat" : (dir === "up") !== Boolean(def.lowerIsBetter) ? "up" : "down";
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 100 28");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "k-spark");
  svg.setAttribute("aria-hidden", "true");
  const max = Math.max(...v), min = Math.min(...v), span = max - min || 1;
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", v.map((x, i) => `${i ? "L" : "M"}${(i / (v.length - 1)) * 100},${26 - ((x - min) / span) * 24}`).join(""));
  svg.append(path);
  const arrow = dir === "up" ? "▲" : dir === "down" ? "▼" : "■";
  return { svg, delta: el("div", { class: `k-delta ${good}`, text: change == null ? `${arrow} new activity vs prior ${k} days` : `${arrow} ${Math.abs(change)}% vs prior ${k} days` }) };
}
function kpiTile(def, label, m, onRemove) {
  const v = def.get(m);
  const sub = typeof def.sub === "function" ? def.sub(m) : def.sub;
  const trend = kpiTrend(def, m);
  const tile = el("div", { class: "kpi" }, el("div", { class: "k-label", text: label || def.label }), el("div", { class: "k-value", text: v == null ? "–" : def.fmt(v) }), trend?.delta, sub ? el("div", { class: "k-sub", text: sub }) : null, trend?.svg);
  if (onRemove) tile.append(el("button", { type: "button", class: "remove", "aria-label": `Remove KPI ${label || def.label}`, text: "×", onclick: onRemove }));
  return tile;
}

async function loadGlance() {
  const k = $("#home-kpis");
  k.replaceChildren(el("div", { class: "loading" }, el("span", { class: "spinner" }), "Loading…"));
  let m;
  try { m = await fetchMetrics(7); } catch { k.replaceChildren(el("p", { class: "hint", text: "Usage figures are unavailable right now. The assistant still works." })); return; }
  k.replaceChildren(...HOME_KPIS.map((id) => kpiTile(KPI_DEFS[id], null, m)));
  const byId = new Map(m.datasets.map((d) => [d.id, d]));
  $("#home-charts").replaceChildren(...HOME_CHARTS.filter((id, i) => byId.has(id) && (i === 0 || byId.get(id).rows?.length)).slice(0, 2).map((id) => renderChart(byId.get(id), { caption: CAPTIONS[id] })));
}

async function loadDashboard() {
  $("#kpis").replaceChildren(el("div", { class: "loading" }, el("span", { class: "spinner" }), "Loading metrics…"));
  $("#charts").replaceChildren();
  try { await fetchMetrics($("#range").value); } catch (e) { $("#kpis").replaceChildren(renderError(e, loadDashboard)); return; }
  renderDashboard();
}
$("#range").addEventListener("change", loadDashboard);

function renderDashboard() {
  const m = metrics;
  const custom = store.get("la-dashboard", { kpis: [], charts: [] });
  const save = () => { store.set("la-dashboard", custom); renderDashboard(); };
  const tiles = [...DEFAULT_KPIS.map((id) => ({ id })), ...custom.kpis.map((k, i) => ({ ...k, custom: i }))];
  $("#kpis").replaceChildren(...tiles.filter((t) => KPI_DEFS[t.id]).map((t) => kpiTile(KPI_DEFS[t.id], t.label, m, t.custom != null ? () => { custom.kpis.splice(t.custom, 1); save(); } : null)));
  if (m.usage?.unavailable) $("#kpis").prepend(el("p", { class: "hint", text: "Live usage data is temporarily unavailable. Offline evaluation and knowledge-base figures are shown." }));
  const byId = new Map(m.datasets.map((d) => [d.id, d]));
  const charts = [...DEFAULT_CHARTS.filter((id) => byId.has(id)).map((id) => ({ id })), ...custom.charts.map((c, i) => ({ ...c, custom: i }))];
  $("#charts").replaceChildren(...charts.filter((c) => byId.has(c.id)).map((c) => renderChart(byId.get(c.id), {
    type: c.type, title: c.title, caption: CAPTIONS[c.id],
    onRemove: c.custom != null ? () => { custom.charts.splice(c.custom, 1); save(); } : null,
  })));
  const groups = {};
  for (const d of m.datasets) (groups[d.group] ||= []).push(d);
  $("#cb-dataset").replaceChildren(...Object.entries(groups).map(([g, list]) => el("optgroup", { label: g }, ...list.map((d) => el("option", { value: d.id, text: d.label })))));
  $("#kb-metric").replaceChildren(...Object.entries(KPI_DEFS).map(([id, d]) => el("option", { value: id, text: d.label })));
  $("#print-head").textContent = `${CFG.appName} dashboard · ${$("#range").selectedOptions[0].text} · exported ${when(new Date().toISOString())}`;
}
function addCustom(kind, item) {
  const custom = store.get("la-dashboard", { kpis: [], charts: [] });
  if (custom[kind].length >= 12) { $("#builder .hint").firstChild.textContent = `You can add up to 12 custom ${kind === "kpis" ? "KPIs" : "charts"}. `; return false; }
  custom[kind].push(item);
  store.set("la-dashboard", custom);
  renderDashboard();
  return true;
}
$("#chart-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (addCustom("charts", { id: $("#cb-dataset").value, type: $("#cb-type").value, title: $("#cb-title").value.trim().slice(0, 80) || undefined })) {
    $("#cb-title").value = "";
    $("#charts").lastElementChild?.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "nearest" });
  }
});
$("#kpi-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (addCustom("kpis", { id: $("#kb-metric").value, label: $("#kb-label").value.trim().slice(0, 40) || undefined })) $("#kb-label").value = "";
});
$("#reset-custom").addEventListener("click", () => { store.set("la-dashboard", { kpis: [], charts: [] }); renderDashboard(); });
$("#export-pdf").addEventListener("click", () => {
  document.body.classList.add("printing-dashboard");
  for (const d of $$("#charts details")) d.open = false;
  window.print();
});
window.addEventListener("afterprint", () => document.body.classList.remove("printing-dashboard"));

// ---------- sources: every card opens the publication on the regulator's site ----------
// Sources: server-side search and facets over the curated index and the full source corpus.
const FACET_LABEL = {
  type: { "master-direction": "Master Direction", "master-circular": "Master Circular", amendment: "Amendment", draft: "Draft", circular: "Circular", notification: "Notification", publication: "Publication", guideline: "Guideline", playbook: "Playbook", "industry-practice": "Industry practice" },
  status: { "in-force": "In force", withdrawn: "Withdrawn", superseded: "Superseded", draft: "Draft" },
};
const facetText = (f, v) => FACET_LABEL[f]?.[v] || (f === "product" ? v.replace(/-/g, " ") : v);
let sourcesPage = 1;
let sourcesTimer = 0;
let sourcesSeq = 0;
function sourcesParams() {
  const p = new URLSearchParams();
  for (const [k, v] of new FormData($("#kb-filters"))) if (String(v).trim()) p.set(k, String(v).trim());
  if (sourcesPage > 1) p.set("page", String(sourcesPage));
  return p;
}
async function loadSources() {
  const list = $("#kb-list");
  const seq = ++sourcesSeq;
  if (!list.children.length) list.replaceChildren(el("div", { class: "loading" }, el("span", { class: "spinner" }), "Loading sources…"));
  list.setAttribute("aria-busy", "true");
  try {
    const r = (await api("/api/sources?" + sourcesParams())).data;
    if (seq === sourcesSeq) renderSources(r);
  } catch (e) { if (seq === sourcesSeq) list.replaceChildren(renderError(e, loadSources)); }
  finally { list.removeAttribute("aria-busy"); }
}
function renderSources(r) {
  for (const sel of $("#kb-filters").querySelectorAll("select")) {
    const f = sel.name, cur = r.filters[f] || "";
    const opts = (r.facets[f] || []).map((o) => el("option", { value: o.value, text: `${facetText(f, o.value)} (${o.count})` }));
    if (cur && !(r.facets[f] || []).some((o) => o.value === cur)) opts.unshift(el("option", { value: cur, text: `${facetText(f, cur)} (0)` }));
    sel.replaceChildren(el("option", { value: "", text: "All" }), ...opts);
    sel.value = cur;
  }
  $("#kb-count").textContent = r.total ? `${r.total.toLocaleString("en-IN")} source${r.total === 1 ? "" : "s"}${r.pages > 1 ? ` · page ${r.page} of ${r.pages}` : ""}` : "";
  const host = (u) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return "source"; } };
  const status = (d) => d.status === "withdrawn" ? ` · withdrawn${d.withdrawnOn ? ` ${d.withdrawnOn}` : ""}` : d.status === "superseded" ? " · superseded" : d.status === "draft" ? " · draft" : "";
  $("#kb-list").replaceChildren(...(r.docs.length ? r.docs.map((d) => el("a", { class: `kb-doc${d.status === "withdrawn" ? " is-withdrawn" : ""}`, href: d.url, target: "_blank", rel: "noopener noreferrer" },
    el("span", { class: "d-type", text: `${d.issuer} · ${facetText("type", d.docType)}${d.collection === "corpus" ? " · full text" : " · curated"}` }),
    el("span", { class: "d-title", text: d.title }),
    el("span", { class: "d-meta", text: `${d.ref ? `${d.ref} · ` : ""}${d.issued ? `issued ${d.issued}` : "date not stated"}${d.updated && d.updated !== d.issued ? ` · updated ${d.updated}` : ""} · checked ${d.lastVerified}${status(d)}` }),
    el("span", { class: "chips" }, ...[...d.entities.slice(0, 2), ...d.products.slice(0, 4)].map((p) => el("span", { class: "chip", text: facetText("product", p) }))),
    el("span", { class: "d-open" }, `Open on ${host(d.url)} ↗`, el("span", { class: "sr", text: " (opens in a new tab)" }))))
    : [el("p", { class: "hint", text: "No sources match. Try fewer words or clear a filter." })]));
  $("#kb-pager").hidden = r.pages <= 1;
  $("#kb-page").textContent = `${r.page} / ${r.pages}`;
  $("#kb-prev").disabled = r.page <= 1;
  $("#kb-next").disabled = r.page >= r.pages;
}
const resetPageAndLoad = () => { sourcesPage = 1; loadSources(); };
$("#kb-filter").addEventListener("input", () => { clearTimeout(sourcesTimer); sourcesTimer = setTimeout(resetPageAndLoad, 250); });
$("#kb-filters").addEventListener("change", (e) => { if (e.target.matches("select")) resetPageAndLoad(); });
$("#kb-filters").addEventListener("submit", (e) => { e.preventDefault(); resetPageAndLoad(); });
$("#kb-filters").addEventListener("reset", () => setTimeout(resetPageAndLoad, 0));
$("#kb-prev").addEventListener("click", () => { sourcesPage = Math.max(1, sourcesPage - 1); loadSources(); $("#panel-sources").scrollIntoView({ block: "start" }); });
$("#kb-next").addEventListener("click", () => { sourcesPage += 1; loadSources(); $("#panel-sources").scrollIntoView({ block: "start" }); });

// ---------- status matrix ----------
const STATUS_LABEL = { operational: "✓ Operational", degraded: "! Degraded", down: "× Down", disabled: "– Off" };
const SERVICE_INFO = {
  gateway: { group: "Platform", what: "Receives every request, assigns a trace id and applies rate limits." },
  database: { group: "Platform", what: "Stores masked questions, feedback and usage counts." },
  knowledge: { group: "Answering", what: "The index of verified sections built at release time." },
  retrieval: { group: "Answering", what: "Finds the best-matching sections for a test question." },
  agents: { group: "Answering", what: "Drafts an answer and has the checker verify every point." },
  generation: { group: "Answering", what: "Optional model-written answers. Off by design." },
  quota: { group: "Visitor features", what: "Enforces the free weekly question. Fails closed." },
  feedback: { group: "Visitor features", what: "Records helpful / not helpful ratings and dashboard metrics." },
  voice: { group: "Visitor features", what: "Speech-to-text in your browser for asking by voice." },
};
async function loadStatus() {
  const sum = $("#status-summary");
  sum.replaceChildren(el("div", { class: "s-card overall" }, el("div", { class: "s-k", text: "Overall" }), el("div", { class: "s-v", text: "Running checks…" })));
  $("#status-matrix").hidden = true;
  let h;
  try { h = await (await fetch("/api/health", { headers: { accept: "application/json" } })).json(); }
  catch {
    sum.replaceChildren(el("div", { class: "s-card overall down" }, el("div", { class: "s-k", text: "Overall" }), el("div", { class: "s-v", text: "Couldn't reach the service" })));
    return;
  }
  const live = h.services.filter((s) => s.status !== "disabled");
  const ok = live.filter((s) => s.status === "operational").length;
  const l = h.last24h || {};
  const card = (k, v, cls = "") => el("div", { class: `s-card ${cls}` }, el("div", { class: "s-k", text: k }), el("div", { class: "s-v", text: v }));
  sum.replaceChildren(
    card("Overall", h.status === "operational" ? "All systems operational" : h.status === "degraded" ? "Partly degraded" : "Unavailable", `overall ${h.status}`),
    card("Services up", `${ok} of ${live.length}`),
    card("API requests, 24 h", l.requests ?? "–"),
    card("Errors, 24 h", l.errors ?? "–"),
    card("Avg response, 24 h", l.avgMs != null ? `${l.avgMs} ms` : "–"),
    card("Checked", new Date(h.checkedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })));
  const maxMs = Math.max(50, ...h.services.map((s) => s.ms || 0));
  const rows = [];
  let group = null;
  const order = Object.keys(SERVICE_INFO);
  for (const s of [...h.services].sort((a, b) => (order.indexOf(a.id) + 99) % 99 - (order.indexOf(b.id) + 99) % 99)) {
    const info = SERVICE_INFO[s.id] || { group: "Other", what: "" };
    if (info.group !== group) { group = info.group; rows.push(el("tr", { class: "group" }, el("th", { scope: "colgroup", colspan: "5", text: group }))); }
    const meter = el("span", { class: "meter", "aria-hidden": "true" }, el("span"));
    meter.firstChild.style.width = `${Math.min(100, Math.round(((s.ms || 0) / maxMs) * 100))}%`;
    rows.push(el("tr", {},
      el("th", { scope: "row", text: s.name }),
      el("td", {}, el("span", { class: `st ${s.status}`, text: STATUS_LABEL[s.status] || s.status })),
      el("td", {}, s.status === "disabled" ? el("span", { class: "ms", text: "–" }) : el("span", { class: "ms" }, meter, `${s.ms} ms`)),
      el("td", { class: "what", text: info.what }),
      el("td", { class: "detail", text: s.detail })));
  }
  $("#status-rows").replaceChildren(...rows);
  $("#status-matrix").hidden = false;
}
$("#status-refresh").addEventListener("click", loadStatus);

// ---------- how it works: selectable pipeline with an optional walkthrough ----------
const STAGES = [
  ["Privacy guard", "Personal details such as phone numbers, PAN, Aadhaar, card and account numbers are masked before anything else sees the question. The original is stored only encrypted."],
  ["Understand", "The planner splits multi-part questions, expands acronyms such as LTV, KFS and PA, and maps everyday words to regulatory terms."],
  ["Retrieve", "Two searches run side by side, keyword (BM25) and meaning (vectors), over verified sections only. Their results are fused into one ranked list."],
  ["Rerank and gate", "The best matches are re-scored. If even the best one isn't close enough, the assistant stops here and says the question isn't covered, instead of guessing."],
  ["Maker", "The maker drafts the answer from the sources' own sentences, each tied to the paragraph it came from."],
  ["Checker", "A separate checker verifies every point: it must be traceable to its source, relevant to the question, from a verified source and allowed for public view. Failing points are dropped or redrafted."],
  ["Deliver", "You get the checked points with numbered citations that open the source text. Every step is traced, so any answer can be audited later."],
];
function setupHow() {
  const ol = $("#pipeline");
  const detail = $("#stage-detail");
  const select = (i) => {
    $$("button", ol).forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
    detail.replaceChildren(el("h2", { text: `${i + 1}. ${STAGES[i][0]}` }), el("p", { text: STAGES[i][1] }));
  };
  ol.replaceChildren(...STAGES.map(([t], i) => el("li", {}, el("button", { type: "button", "aria-pressed": "false", onclick: () => { stop(); select(i); } }, el("span", { class: "n", text: String(i + 1) }), el("span", { class: "t", text: t })))));
  let timer = null;
  const play = el("button", { type: "button", class: "primary", text: "▶ Play the flow" });
  function stop() { if (timer) { clearInterval(timer); timer = null; play.textContent = "▶ Play the flow"; } }
  play.addEventListener("click", () => {
    if (timer) { stop(); return; }
    let i = 0;
    select(i);
    play.textContent = "■ Stop";
    timer = setInterval(() => { i += 1; if (i >= STAGES.length) { stop(); return; } select(i); }, reducedMotion.matches ? 4000 : 2400);
  });
  $("#panel-how .panel-head").append(el("div", { class: "toolbar" }, play));
  select(0);
}

// ---------- how to use: interactive five-step walkthrough ----------
function setupGuide() {
  $("#guide-limits").textContent = `Five steps, about a minute. ${limitsText()}`;
  const goAsk = (q) => { route("ask"); if (q) fillQuestion(q); };
  const steps = [
    { t: "Ask a question", body: () => [
      el("p", { text: "Type a question about the rules behind lending, cards or payments, or press the microphone and speak. Plain English is fine." }),
      el("div", { class: "demo" }, el("div", { class: "fake-input", text: "What is the maximum LTV for a gold loan?" })),
      el("p", {}, el("button", { type: "button", class: "primary", text: "Try this question", onclick: () => goAsk("What is the maximum LTV for a gold loan?") }), " ", el("span", { class: "kbd-list", text: "It fills the box for you. Nothing is sent until you press Ask." })),
      el("p", { class: "kbd-list" }, "Shortcuts: ", el("kbd", { text: "/" }), " jumps to the chat box, where ", el("kbd", { text: "Enter" }), " asks and ", el("kbd", { text: "Shift" }), " + ", el("kbd", { text: "Enter" }), " starts a new line. On Home, ", el("kbd", { text: "Ctrl" }), " + ", el("kbd", { text: "Enter" }), " asks."),
    ] },
    { t: "Read the checked answer", body: () => [
      el("p", { text: "The answer comes as short points. Each point ends with a numbered citation. Hover over or focus a number to preview the exact paragraph." }),
      el("div", { class: "demo" }, el("ul", { class: "bullets" }, el("li", {}, "The loan-to-value ratio for consumption gold loans is capped by size of loan ", el("span", { class: "cite", text: "1" })))),
      el("p", { class: "kbd-list", text: "The match label tells you how closely the sources fit your question." }),
    ] },
    { t: "Open the source", body: () => [
      el("p", { text: "Select a citation or a title under Sources to open the publication itself in a new tab. Always confirm the current text there before you rely on it." }),
      el("p", {}, el("a", { href: "#sources", "data-route": "sources", text: "Browse all verified sources →" })),
    ] },
    { t: "When it says “not covered”", body: () => [
      el("p", { text: "If the verified sources don't cover your question well enough, Lending Atlas says so and lists the closest sources instead of guessing. That's by design." }),
      el("div", { class: "demo" }, el("p", { class: "msg", text: "This isn't covered by the verified sources in the knowledge base." })),
      el("p", { class: "kbd-list", text: "Try rephrasing with the product name (for example, credit card, PPI or digital lending)." }),
    ] },
    { t: "Explore and rate", body: () => [
      el("p", { text: "Rate the answer with 👍 or 👎 to help improve it. The Dashboard shows usage and quality, and Status shows live checks of every service." }),
      el("p", {}, el("a", { href: "#dashboard", "data-route": "dashboard", text: "Open the dashboard →" }), "  ", el("a", { href: "#how", "data-route": "how", text: "See how it works →" })),
      el("p", { class: "kbd-list", text: limitsText() }),
    ] },
  ];
  const list = $("#guide-steps"), pane = $("#guide-pane");
  pane.setAttribute("role", "tabpanel");
  pane.id = "guide-pane";
  let at = 0;
  const show = (i, focus = false) => {
    at = i;
    $$("[role=tab]", list).forEach((b, j) => { b.setAttribute("aria-selected", String(j === i)); b.tabIndex = j === i ? 0 : -1; b.classList.toggle("done", j < i); if (j === i && focus) b.focus(); });
    pane.setAttribute("aria-labelledby", `gs-${i}`);
    const prev = el("button", { type: "button", text: "← Back", disabled: i === 0, onclick: () => show(at - 1) });
    const next = i === steps.length - 1
      ? el("button", { type: "button", class: "primary", text: "Ask your question", onclick: () => goAsk() })
      : el("button", { type: "button", class: "primary", text: "Next →", onclick: () => show(at + 1) });
    pane.replaceChildren(el("h2", { text: steps[i].t }), ...steps[i].body(), el("div", { class: "nav" }, prev, el("span", { class: "progress", text: `Step ${i + 1} of ${steps.length}` }), next));
  };
  list.replaceChildren(...steps.map((s, i) => el("button", { type: "button", role: "tab", id: `gs-${i}`, "aria-controls": "guide-pane", onclick: () => show(i) }, el("span", { class: "n", text: String(i + 1) }), s.t)));
  list.addEventListener("keydown", (e) => {
    const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (d) { e.preventDefault(); show((at + d + steps.length) % steps.length, true); }
  });
  show(0);
}

// ---------- boot ----------
applyTheme(document.documentElement.getAttribute("data-theme") || "system");
syncBackground();
route(location.hash.slice(1) || "home", { scroll: false });
try { await loadConfig(); } finally { document.documentElement.dataset.ready = "1"; } // tests and probes wait for this
loadQuota();
