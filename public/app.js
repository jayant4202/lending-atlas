// Lending Atlas client. Plain ES modules, no framework, no third-party code. Untrusted text (answers,
// sources, errors) is only ever inserted with textContent / DOM APIs, never innerHTML.

import { renderChart } from "./charts.js";

const $ = (s, r = document) => r.querySelector(s);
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

let CFG = { maxQueryChars: 400, client: { timeoutMs: 15000 }, examples: [], voice: { enabled: false } };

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
async function api(path, { method = "GET", body, headers = {}, timeoutMs = CFG.client.timeoutMs } = {}) {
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

// ---------- tabs (hash routing, roving tabindex, arrow keys) ----------
const TABS = ["ask", "dashboard", "sources", "status", "guide", "about"];
const loaded = new Set();
function showTab(name, focus = false) {
  if (!TABS.includes(name)) name = "ask";
  for (const t of TABS) {
    const tab = $(`#tab-${t}`);
    const on = t === name;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`#panel-${t}`).hidden = !on;
    if (on && focus) tab.focus();
  }
  if (location.hash.slice(1) !== name) history.replaceState(null, "", `#${name}`);
  if (!loaded.has(name)) { loaded.add(name); ({ dashboard: loadDashboard, sources: loadSources, status: loadStatus })[name]?.(); }
}
$(".tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });
$(".tabs").addEventListener("keydown", (e) => {
  const i = TABS.indexOf(document.activeElement?.dataset?.tab);
  if (i < 0) return;
  const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
  if (next >= 0) { e.preventDefault(); showTab(TABS[next], true); }
});
document.addEventListener("click", (e) => { const a = e.target.closest("[data-tab-link]"); if (a) { e.preventDefault(); showTab(a.dataset.tabLink); window.scrollTo(0, 0); } });
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));

// ---------- theme ----------
const THEMES = ["system", "light", "dark"];
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  const btn = $("#theme-toggle");
  btn.textContent = `Theme: ${t}`;
  btn.setAttribute("aria-label", `Colour theme: ${t}. Activate to change.`);
}
$("#theme-toggle").addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme") || "system";
  const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
  try { localStorage.setItem("la-theme", next); } catch { /* ignore */ }
  applyTheme(next);
});

// ---------- config + quota ----------
async function loadConfig() {
  try {
    const { data } = await api("/api/config");
    CFG = data;
  } catch (e) {
    banner("Lending Atlas is having trouble starting. Some features may be unavailable; please refresh in a minute.", true);
    return;
  }
  document.title = `${CFG.appName}: ${CFG.tagline}`;
  $("#app-name").textContent = CFG.appName;
  $("#app-tagline").textContent = CFG.tagline;
  $("#q").maxLength = CFG.maxQueryChars;
  $("#q-count").textContent = `0 / ${CFG.maxQueryChars}`;
  if (CFG.links?.repo) $("#repo-link").href = CFG.links.repo;
  if (CFG.links?.portfolio) $("#portfolio-link").href = CFG.links.portfolio;
  const u = CFG.usage;
  if (u?.enabled) {
    $("#guide-limits").textContent = `To keep the demo available for everyone, each visitor gets ${u.sessionsPerWindow === 1 ? "one session" : `${u.sessionsPerWindow} sessions`} every ${u.windowDays} days. A session starts with your first question and lasts ${u.sessionMinutes} minutes or ${u.questionsPerSession} questions, whichever comes first. Browsing the dashboard, sources, status and this guide is always free.`;
  }
  const ex = $("#examples");
  ex.replaceChildren(el("span", { class: "sr", text: "Examples:" }), ...CFG.examples.map((q) => el("button", { type: "button", text: q, onclick: () => { $("#q").value = q; updateCount(); $("#q").focus(); } })));
  setupVoice();
  if (CFG.turnstileSiteKey) setupTurnstile();
  if (CFG.environment && CFG.environment !== "production") $("#build-info").textContent = `Environment: ${CFG.environment}`;
}

let quotaState = null;
function renderQuota(q) {
  quotaState = q;
  const box = $("#quota");
  if (!q || !q.enabled) { box.replaceChildren(); return; }
  let text, cls = "pill";
  if (q.state === "in_session") text = `${q.questionsLeft} of ${q.questionsPerSession} questions left · session ends ${new Date(q.sessionEndsAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
  else if (q.state === "available") text = `Your weekly session is ready: ${q.questionsPerSession} questions once you start`;
  else if (q.state === "used") { text = `Weekly session used · next session ${when(q.nextSessionAt)}`; cls += " used"; }
  else text = "Usage limits are being checked…";
  box.replaceChildren(el("span", { class: cls, text }));
  const blocked = q.state === "used";
  $("#ask-btn").disabled = blocked;
  $("#q").disabled = blocked;
}
async function loadQuota() {
  try { renderQuota((await api("/api/quota")).data); } catch { /* shown on ask */ }
}

// ---------- voice input (Web Speech API, browser-native) ----------
let recog = null;
function setupVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = $("#mic");
  if (!CFG.voice?.enabled || !SR) { mic.hidden = true; return; }
  mic.hidden = false;
  mic.addEventListener("click", () => {
    if (recog) { recog.stop(); return; }
    recog = new SR();
    recog.lang = CFG.voice.lang || "en-IN";
    recog.interimResults = true;
    recog.maxAlternatives = 1;
    const base = $("#q").value ? `${$("#q").value.trim()} ` : "";
    mic.setAttribute("aria-pressed", "true");
    mic.setAttribute("aria-label", "Stop listening");
    $("#voice-status").textContent = "Listening… speak your question.";
    recog.onresult = (e) => {
      let text = "";
      for (const r of e.results) text += r[0].transcript;
      $("#q").value = (base + text).slice(0, CFG.maxQueryChars);
      updateCount();
    };
    recog.onerror = (e) => {
      $("#voice-status").textContent = e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "Microphone access was blocked. Allow it in your browser settings, or type instead."
        : e.error === "no-speech" ? "Didn't catch that. Try again, or type your question." : "Voice input isn't available right now. Please type your question.";
    };
    recog.onend = () => {
      recog = null;
      mic.setAttribute("aria-pressed", "false");
      mic.setAttribute("aria-label", "Ask by voice");
      if ($("#voice-status").textContent.startsWith("Listening")) $("#voice-status").textContent = $("#q").value ? "Got it. Check the text, then press Ask." : "";
    };
    try { recog.start(); } catch { recog = null; }
  });
}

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
qEl.addEventListener("input", updateCount);
qEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("#ask-form").requestSubmit(); } });
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { e.preventDefault(); showTab("ask"); qEl.focus(); }
  if (e.key === "Escape") hidePopover();
});

let inFlight = false;
$("#ask-form").addEventListener("submit", (e) => { e.preventDefault(); const q = qEl.value.trim(); if (q) ask(q, rid()); });

async function ask(q, key) {
  if (inFlight) return;
  inFlight = true;
  const btn = $("#ask-btn");
  btn.disabled = true;
  const out = $("#answer");
  out.replaceChildren(el("div", { class: "loading", role: "status" }, el("span", { class: "spinner", "aria-hidden": "true" }), "Searching the knowledge base and checking the answer…"));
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
  const card = el("div", { class: "error-card", role: "alert" },
    el("strong", { text: err.code === "weekly_limit" ? "Weekly limit reached" : err.code === "daily_capacity" ? "Demo capacity reached" : err.status === 0 ? "Connection problem" : err.status >= 500 ? "Service temporarily unavailable" : "Couldn't answer that" }),
    el("p", { text: err.message }));
  if (err.extra?.retryAt) card.append(el("p", { text: `You can ask again from ${when(err.extra.retryAt)}. Meanwhile, the Dashboard, Sources and How to use tabs stay available.` }));
  if (err.retryable && err.code !== "weekly_limit" && err.code !== "daily_capacity") card.append(el("button", { type: "button", text: "Try again", onclick: retry }));
  if (err.traceId) card.append(el("p", { class: "ref", text: `Reference: ${err.traceId}` }));
  return card;
}

function renderAnswer(a) {
  const cites = new Map(a.citations.map((c) => [c.n, c]));
  const card = el("article", { class: `answer${a.status === "no_answer" ? " no-answer" : ""}`, tabindex: "-1", "aria-label": "Answer" });
  const tags = el("div", { class: "answer-tags" });
  if (a.evidence) tags.append(el("span", { class: `badge ev-${a.evidence}`, title: "Evidence level of the weakest point shown", text: a.evidence }));
  tags.append(el("span", { class: "badge mode", title: a.mode === "generative" ? "Written by the model from cited sources, then checked" : "Assembled from verbatim source sentences, then checked", text: a.mode === "generative" ? "AI-written, checked" : "from sources, checked" }));
  if (a.cached) tags.append(el("span", { class: "badge mode", text: "cached" }));
  card.append(el("div", { class: "answer-top" }, el("p", { class: "answer-q", text: a.query }), tags));

  if (a.status === "no_answer") card.append(el("p", { class: "msg", text: a.message }));
  const multi = a.sections.length > 1;
  for (const s of a.sections) {
    if (multi) card.append(el("h3", { class: "section-q", text: s.question }));
    if (s.status !== "answered") {
      if (multi) card.append(el("p", { class: "msg", text: s.reason === "low_confidence" ? "Not enough in the knowledge base to answer this part reliably, so it isn't answered." : "This part isn't covered by the knowledge base, so it isn't answered." }));
      continue;
    }
    const conf = el("span", { class: `badge conf-${s.confidence.label}`, title: `Retrieval confidence ${s.confidence.score}`, text: `${s.confidence.label} confidence` });
    if (!multi) tags.prepend(conf); else card.lastChild.append(" ", conf);
    const ul = el("ul", { class: "bullets" });
    for (const b of s.bullets) {
      const li = el("li", { class: b.evidence === "uncertain" ? "uncertain" : null }, b.text);
      for (const n of b.cite) li.append(citeChip(cites.get(n)));
      if (b.evidence === "uncertain") li.append(" ", el("span", { class: "badge ev-uncertain", text: "uncertain" }));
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
    card.append(el("div", { class: "related" }, el("span", { text: a.status === "no_answer" ? "Closest sources: " : "Related: " }),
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

// ---------- citations: hover / focus popover ----------
function citeChip(c) {
  if (!c) return null;
  const a = el("a", { class: "cite", href: c.url, target: "_blank", rel: "noopener noreferrer", "aria-label": `Source ${c.n}: ${c.title}, ${c.section}` , text: String(c.n) });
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
    el("div", { class: "p-meta" }, el("span", { class: `badge ev-${c.evidence}`, text: c.evidence }), ` ${c.issuer} · ${c.docRef || ""} · issued ${c.issued} · verified ${c.lastVerified}${c.status === "superseded" ? " · superseded" : ""}`),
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

// ---------- dashboard ----------
let metrics = null;
const KPI_DEFS = {
  questions: { label: "Questions asked", get: (m) => m.usage?.questions, fmt: String },
  visitors: { label: "Visitors (daily pseudonyms)", get: (m) => m.usage?.visitors, fmt: String },
  answerRate: { label: "Answer rate", get: (m) => m.usage?.answerRate, fmt: pct, sub: "answered or partly answered" },
  noAnswerRate: { label: "Not in knowledge base", get: (m) => m.usage?.noAnswerRate, fmt: pct, sub: "said “not in KB” instead of guessing" },
  helpfulRate: { label: "Helpful rating", get: (m) => m.usage?.helpfulRate, fmt: pct, sub: (m) => `${m.usage?.feedbackCount ?? 0} ratings` },
  p95LatencyMs: { label: "p95 answer latency", get: (m) => m.usage?.p95LatencyMs, fmt: (v) => `${v} ms` },
  avgLatencyMs: { label: "Average latency", get: (m) => m.usage?.avgLatencyMs, fmt: (v) => `${v} ms` },
  cacheHitRate: { label: "Cache hit rate", get: (m) => m.usage?.cacheHitRate, fmt: pct },
  errorRate: { label: "Server error rate", get: (m) => m.usage?.errorRate, fmt: pct },
  rateLimited: { label: "Rate-limited requests", get: (m) => m.usage?.rateLimited, fmt: String },
  avgConfidence: { label: "Average confidence", get: (m) => m.usage?.avgConfidence, fmt: (v) => v.toFixed(2) },
  evalPass: { label: "Eval pass rate (offline)", get: (m) => m.eval?.passRate, fmt: pct, sub: (m) => `${m.eval?.cases} golden questions` },
  evalRecall: { label: "Retrieval recall@k (offline)", get: (m) => m.eval?.retrievalRecallAtK, fmt: pct },
  evalMrr: { label: "Retrieval MRR (offline)", get: (m) => m.eval?.mrr, fmt: (v) => v.toFixed(3) },
  evalFaithfulness: { label: "Faithfulness (offline)", get: (m) => m.eval?.faithfulness, fmt: pct, sub: "answer points traceable to a source" },
  evalLeaks: { label: "Access-control leaks", get: (m) => m.eval?.accessLeaks, fmt: String, sub: "restricted docs shown to public" },
  kbDocs: { label: "Knowledge base documents", get: (m) => m.kb?.docs, fmt: String, sub: (m) => `${m.kb?.chunks} sections` },
};
const DEFAULT_KPIS = ["questions", "answerRate", "noAnswerRate", "helpfulRate", "p95LatencyMs", "evalPass", "evalFaithfulness", "kbDocs"];
const DEFAULT_CHARTS = ["questions_by_day", "answered_by_day", "no_answer_reasons", "feedback", "eval_quality", "top_cited_docs", "kb_docs_by_product", "kb_sections_by_evidence"];

async function loadDashboard() {
  const days = $("#range").value;
  $("#kpis").replaceChildren(el("div", { class: "loading" }, el("span", { class: "spinner" }), "Loading metrics…"));
  $("#charts").replaceChildren();
  try {
    metrics = (await api(`/api/metrics?days=${days}`)).data;
  } catch (e) {
    $("#kpis").replaceChildren(renderError(e, loadDashboard));
    return;
  }
  renderDashboard();
}
$("#range").addEventListener("change", loadDashboard);

function renderDashboard() {
  const m = metrics;
  const custom = store.get("la-dashboard", { kpis: [], charts: [] });
  const tiles = [...DEFAULT_KPIS.map((id) => ({ id })), ...custom.kpis.map((k, i) => ({ ...k, custom: i }))];
  $("#kpis").replaceChildren(...tiles.map((t) => {
    const def = KPI_DEFS[t.id];
    if (!def) return null;
    const v = def.get(m);
    const sub = typeof def.sub === "function" ? def.sub(m) : def.sub;
    const tile = el("div", { class: "kpi" }, el("div", { class: "k-label", text: t.label || def.label }), el("div", { class: "k-value", text: v == null ? "–" : def.fmt(v) }), sub ? el("div", { class: "k-sub", text: sub }) : null);
    if (t.custom != null) tile.append(el("button", { type: "button", class: "remove", "aria-label": `Remove KPI ${t.label || def.label}`, text: "×", onclick: () => { custom.kpis.splice(t.custom, 1); store.set("la-dashboard", custom); renderDashboard(); } }));
    return tile;
  }));
  if (m.usage?.unavailable) $("#kpis").prepend(el("p", { class: "hint", text: "Live usage data is temporarily unavailable. Offline evaluation and knowledge-base figures are shown." }));
  const byId = new Map(m.datasets.map((d) => [d.id, d]));
  const charts = [...DEFAULT_CHARTS.filter((id) => byId.has(id)).map((id) => ({ id })), ...custom.charts.map((c, i) => ({ ...c, custom: i }))];
  $("#charts").replaceChildren(...charts.map((c) => {
    const ds = byId.get(c.id);
    if (!ds) return null;
    return renderChart(ds, { type: c.type, title: c.title, onRemove: c.custom != null ? () => { custom.charts.splice(c.custom, 1); store.set("la-dashboard", custom); renderDashboard(); } : null });
  }));
  // builder options
  const groups = {};
  for (const d of m.datasets) (groups[d.group] ||= []).push(d);
  $("#cb-dataset").replaceChildren(...Object.entries(groups).map(([g, list]) => el("optgroup", { label: g }, ...list.map((d) => el("option", { value: d.id, text: d.label })))));
  $("#kb-metric").replaceChildren(...Object.entries(KPI_DEFS).map(([id, d]) => el("option", { value: id, text: d.label })));
  $("#print-head").textContent = `${CFG.appName || "Lending Atlas"} dashboard · ${$("#range").selectedOptions[0].text} · exported ${when(new Date().toISOString())} · KB ${m.kb.version}`;
}
$("#chart-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const custom = store.get("la-dashboard", { kpis: [], charts: [] });
  if (custom.charts.length >= 12) { alert("You can add up to 12 custom charts."); return; }
  custom.charts.push({ id: $("#cb-dataset").value, type: $("#cb-type").value, title: $("#cb-title").value.trim().slice(0, 80) || undefined });
  store.set("la-dashboard", custom);
  $("#cb-title").value = "";
  renderDashboard();
  $("#charts").lastElementChild?.scrollIntoView({ behavior: "smooth", block: "nearest" });
});
$("#kpi-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const custom = store.get("la-dashboard", { kpis: [], charts: [] });
  if (custom.kpis.length >= 12) { alert("You can add up to 12 custom KPIs."); return; }
  custom.kpis.push({ id: $("#kb-metric").value, label: $("#kb-label").value.trim().slice(0, 40) || undefined });
  store.set("la-dashboard", custom);
  $("#kb-label").value = "";
  renderDashboard();
});
$("#reset-custom").addEventListener("click", () => { store.set("la-dashboard", { kpis: [], charts: [] }); renderDashboard(); });
$("#export-pdf").addEventListener("click", () => {
  document.body.classList.add("printing-dashboard");
  for (const d of document.querySelectorAll("#charts details")) d.open = false;
  window.print();
});
window.addEventListener("afterprint", () => document.body.classList.remove("printing-dashboard"));

// ---------- sources ----------
let kbDocs = [];
async function loadSources() {
  const list = $("#kb-list");
  list.replaceChildren(el("div", { class: "loading" }, el("span", { class: "spinner" }), "Loading sources…"));
  try {
    const { data } = await api("/api/kb");
    kbDocs = data.docs;
    $("#kb-summary").textContent = `${data.docs.length} public documents, ${data.stats.chunks} sections, knowledge base version ${data.version}.`;
    renderSources();
  } catch (e) { list.replaceChildren(renderError(e, loadSources)); }
}
function renderSources() {
  const f = $("#kb-filter").value.trim().toLowerCase();
  const docs = kbDocs.filter((d) => !f || [d.title, d.short, d.ref, ...d.products, ...d.topics].join(" ").toLowerCase().includes(f));
  $("#kb-list").replaceChildren(...(docs.length ? docs.map((d) => el("article", { class: "kb-doc" },
    el("div", { class: "d-top" }, el("h3", {}, el("a", { href: d.url, target: "_blank", rel: "noopener noreferrer", text: d.title })), el("span", { class: `badge ev-${d.evidence}`, text: d.evidence })),
    el("div", { class: "d-meta", text: `${d.issuer} · ${d.docType}${d.ref ? ` · ${d.ref}` : ""} · issued ${d.issued}${d.updated && d.updated !== d.issued ? ` · updated ${d.updated}` : ""} · verified ${d.lastVerified} · ${d.sections ?? d.chunks} sections${d.status === "superseded" ? " · superseded" : ""}` }),
    el("div", { class: "chips" }, ...d.products.map((p) => el("span", { class: "chip", text: p })), ...d.topics.slice(0, 6).map((t) => el("span", { class: "chip", text: t })))))
    : [el("p", { class: "hint", text: "No sources match that filter." })]));
}
$("#kb-filter").addEventListener("input", renderSources);

// ---------- status ----------
const ICON = { operational: "✓", degraded: "!", down: "×", disabled: "–" };
async function loadStatus() {
  const overall = $("#status-overall");
  overall.className = "status-overall";
  overall.textContent = "Running checks…";
  $("#status-list").replaceChildren();
  let h;
  try {
    const res = await fetch("/api/health", { headers: { accept: "application/json" } });
    h = await res.json();
  } catch {
    overall.className = "status-overall down";
    overall.textContent = "Couldn't reach the service. It may be down or your connection may be offline.";
    return;
  }
  overall.className = `status-overall ${h.status}`;
  overall.textContent = h.status === "operational" ? "All systems operational" : h.status === "degraded" ? "Some services are degraded. Answers may be slower or limited." : "Lending Atlas is currently unavailable. We're on it; please try again later.";
  $("#status-list").replaceChildren(...h.services.map((s) => el("li", {},
    el("span", { class: `s-icon ${s.status}`, "aria-hidden": "true", text: ICON[s.status] || "?" }),
    el("div", {}, el("div", { class: "s-name" }, s.name, el("span", { class: "sr", text: `: ${s.status}` })), el("div", { class: "s-detail", text: s.detail })),
    el("span", { class: "s-ms", text: s.status === "disabled" ? "off" : `${s.ms} ms` }))));
  const l = h.last24h;
  $("#status-meta").textContent = `Version ${h.version} · commit ${String(h.commit).slice(0, 7)} · KB ${h.kbVersion} · checked ${when(h.checkedAt)}${l ? ` · last 24h: ${l.requests} API requests, ${l.errors} errors, avg ${l.avgMs ?? "–"} ms` : ""}`;
  $("#build-info").textContent = `Version ${h.version} · commit ${String(h.commit).slice(0, 7)} · knowledge base ${h.kbVersion} · built ${when(h.builtAt)}`;
}
$("#status-refresh").addEventListener("click", loadStatus);

// ---------- boot ----------
applyTheme(document.documentElement.getAttribute("data-theme") || "system");
showTab(location.hash.slice(1) || "ask");
await loadConfig();
loadQuota();
