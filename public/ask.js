// The Ask screen: one question box, used for the first question and for every follow-up in the same chat.
// Chats are kept in this browser only (localStorage "la-chats", the same format since 1.2.0). A turn stores the
// question as the server masked it, and the checked answer. A follow-up sends the last few questions of its chat;
// the server uses them only to widen the search, and still checks every point against the cited sources.
import { $, $$, CFG, announce, api, calm, day, el, errorCard, icon, plural, rid, store, time, touch, wide } from "./ui.js";
import { answerNode, hint, showFirstSource, spoken } from "./answer.js";

const box = $("#q"), form = $("#ask-form"), askBtn = $("#ask-btn"), mic = $("#mic"), note = $("#q-note"), thread = $("#thread"), dialog = $("#chats"), rail = $("#rail");
const KEY = "la-chats", DRAFT = "la-draft";
const MAX_BYTES = 1_500_000; // well under the browser's ~5 MB
const FIRST = box.placeholder, NEXT = "Ask a follow-up, or something new";
const limits = () => ({ maxChats: CFG.chat?.maxChats ?? 20, maxTurns: CFG.chat?.maxTurns ?? 30, contextTurns: CFG.chat?.contextTurns ?? 3 });

let chats = load();
let chat = null; // the open chat, or null on the opening screen
let drawn = null;
let busy = false;
let quota = null;

// ---------- saved chats ----------
function load() {
  const v = store.get(KEY, null);
  if (!v || v.v !== 1 || !Array.isArray(v.chats)) return { v: 1, active: null, chats: [] };
  const ok = (t) => t && t.a && Array.isArray(t.a.sections) && t.a.sections.every((s) => s && Array.isArray(s.bullets)) && Array.isArray(t.a.citations);
  // Empty chats that were never named were only placeholders in earlier versions.
  v.chats = v.chats.filter((c) => c && typeof c.id === "string" && Array.isArray(c.turns)).map((c) => ({ ...c, title: String(c.title || "Chat").slice(0, 60), turns: c.turns.filter(ok) })).filter((c) => c.turns.length || c.named);
  return v;
}
function save() {
  const { maxChats, maxTurns } = limits();
  chats.chats.sort((a, b) => b.updated - a.updated);
  chats.chats = chats.chats.slice(0, maxChats);
  for (const c of chats.chats) c.turns = c.turns.slice(-maxTurns);
  // Drop the oldest chats, never the open one, until they fit.
  while (JSON.stringify(chats).length > MAX_BYTES && chats.chats.length > 1) chats.chats.splice(chats.chats.findLastIndex((c) => c.id !== chats.active), 1);
  store.set(KEY, chats);
}
const find = (id) => chats.chats.find((c) => c.id === id) || null;

/** Shows the Ask screen: the open chat, or the opening screen when `fresh`. */
export function show(fresh) {
  if (!busy) chat = fresh ? null : find(chats.active) || chats.chats[0] || null;
  draw();
}
function openChat(c) {
  if (busy) return;
  chats.active = c.id;
  save();
  chat = c;
  dialog.close();
  if (location.hash !== "#ask") location.hash = "ask"; else { draw(); scrollTo(0, 0); }
  setTimeout(() => $(".asked", thread)?.focus({ preventScroll: true })); // after the screen has changed
}
function newChat() {
  if (busy) return;
  dialog.close();
  if (location.hash !== "#home") location.hash = "home"; else show(true);
  box.focus();
}

function draw() {
  const talking = Boolean(chat?.turns.length) || busy;
  $("#view-ask").classList.toggle("talking", talking);
  $("#ask-h").classList.toggle("sr", talking);
  $("#ask-h").textContent = talking && chat ? chat.title : "Ask the rulebook.";
  for (const id of ["#ask-lede", "#tries"]) $(id).hidden = talking;
  box.placeholder = talking ? NEXT : FIRST;
  // Redraw the thread only when the chat changed, so open sources and focus survive.
  const key = chat ? `${chat.id}:${chat.turns.length}` : "";
  if (drawn !== key && !busy) {
    drawn = key;
    thread.replaceChildren(...(chat?.turns || []).map((t) => turn(t.q, answerNode(t.a))));
    if (talking) showFirstSource(thread.lastElementChild, chat.turns.at(-1).a);
  }
  thread.hidden = !talking;
  $("#resume").hidden = talking || !chats.chats.some((c) => c.turns.length);
  showReader();
  drawChats();
}
/** The source panel is there while an answer is coming, and after it only if there is a source to read. */
function showReader() { $("#reader").hidden = !(busy || chat?.turns.some((t) => t.a.citations.length)); }
const turn = (q, ...body) => el("li", { class: "turn" }, el("h2", { class: "asked", tabindex: "-1" }, el("span", { class: "sr", text: "You asked: " }), q), ...body);

function chatList() {
  const row = (c) => {
    const here = c === chat;
    const li = el("li", {}, el("button", { type: "button", class: "chat", "aria-current": here ? "true" : null, onclick: () => openChat(c) }, c.title));
    if (here) {
      const rename = el("button", { type: "button", class: "btn", text: "Rename", onclick: () => {
        const name = el("input", { value: c.title, maxlength: 60, "aria-label": "Chat name", autocomplete: "off" });
        const back = () => { drawChats(); (dialog.open ? dialog : rail).querySelector("[data-rename]")?.focus(); };
        const f = el("form", { class: "rename", onsubmit: (e) => { e.preventDefault(); const v = name.value.replace(/\s+/g, " ").trim(); if (v) { c.title = v; c.named = true; save(); draw(); } back(); } },
          name, el("button", { type: "submit", class: "btn", text: "Save" }), el("button", { type: "button", class: "btn", text: "Cancel", onclick: back }));
        name.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); back(); } });
        li.replaceChildren(f);
        name.select();
      } });
      rename.dataset.rename = "";
      li.append(el("div", { class: "row" }, rename, el("button", { type: "button", class: "btn", text: "Delete", onclick: () => remove(c) })));
    }
    return li;
  };
  return [
    el("div", { class: "row head" }, el("h2", { text: "Chats" }), el("button", { type: "button", class: "btn", onclick: newChat }, icon("plus"), "New chat")),
    chats.chats.length ? el("ul", {}, ...chats.chats.map(row)) : el("p", { text: "Your questions and answers are saved here." }),
    el("p", { class: "muted small", text: `The latest ${limits().maxChats} chats are kept, in this browser only, with personal details removed.` }),
  ];
}
function drawChats() {
  rail.hidden = !chats.chats.length;
  document.body.classList.toggle("has-rail", !rail.hidden);
  rail.replaceChildren(...chatList());
  if (dialog.open) $("#chats-body").replaceChildren(...chatList());
}
function remove(c) {
  if (busy || !confirm(`Delete “${c.title}”? This removes it from this browser.`)) return;
  chats.chats = chats.chats.filter((x) => x !== c);
  chats.active = chats.chats[0]?.id || null;
  chat = find(chats.active);
  drawn = null;
  save();
  draw();
  const list = dialog.open ? dialog : rail; // the button that was pressed is gone
  (list.querySelector("[aria-current=true]") || (chats.chats.length && list.querySelector(".head .btn")) || box).focus();
  announce("Chat deleted.");
}
$("#chats-open").addEventListener("click", () => { $("#chats-body").replaceChildren(...chatList()); dialog.showModal(); });
$("#chats-close").addEventListener("click", () => dialog.close());
$("#resume").addEventListener("click", () => openChat(find(chats.active) || chats.chats[0]));
addEventListener("hashchange", () => dialog.close()); // Back leaves the list as well as the screen
dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
// Another tab changed the chats: use its version.
window.addEventListener("storage", (e) => { if (e.key === KEY && !busy) { const id = chat?.id; chats = load(); chat = id ? find(id) : null; drawn = null; draw(); } });

// ---------- asking ----------
const blocked = () => quota?.state === "used";
async function send(q, key = rid(), retry = null) {
  if (busy || blocked()) return;
  busy = true;
  setBtn();
  const into = chat || { id: rid(), title: "", named: false, created: Date.now(), updated: Date.now(), turns: [] };
  chat = into;
  if (location.hash === "#home") history.pushState(null, "", "#ask"); // so Back returns to the opening screen
  const steps = el("p", { role: "status", text: "Searching the sources, then checking every point. This usually takes a few seconds." });
  const li = turn(q, el("div", { class: "working" }, steps, el("span", { class: "bar", "aria-hidden": "true" })));
  if (retry) retry.replaceWith(li);
  else { if (!into.turns.length) thread.replaceChildren(); thread.append(li); }
  // The box empties for the next question; this one is on screen and comes back if it fails.
  if (box.value.trim() === q) setBox("");
  try { sessionStorage.setItem(DRAFT, q); } catch { /* storage blocked */ }
  draw();
  if (touch.matches) box.blur(); // closes the keyboard, so the answer is visible
  li.scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" });
  const slow = setTimeout(() => { steps.textContent = "Still checking. This is taking longer than usual."; }, 7000);
  // Each turn carries the full question it stood for, so a chain of follow-ups keeps its topic.
  const context = into.turns.slice(-limits().contextTurns).map((t) => ({ q: t.cq || t.q }));
  try {
    const { usage, ...a } = await api("/api/ask", { method: "POST", body: { q, turnstileToken, context }, headers: { "idempotency-key": key } });
    if (usage?.state === "used") a.noneLeft = true;
    const t = { q: a.query || q, cq: a.contextQuery || a.query || q, a, at: Date.now() };
    into.turns.push(t);
    into.updated = Date.now();
    if (!into.named && into.turns.length === 1) into.title = t.q.length > 60 ? `${t.q.slice(0, 59)}…` : t.q;
    if (!chats.chats.includes(into)) chats.chats.unshift(into);
    chats.active = into.id;
    save();
    drawn = `${into.id}:${into.turns.length}`;
    const node = turn(t.q, answerNode(a));
    li.replaceWith(node);
    busy = false;
    if (usage) setQuota(usage);
    draw();
    showFirstSource(node, a);
    node.scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" });
    keepDraft();
    announce(spoken(a));
    // Typing goes straight on in the box; on touch screens reading comes first.
    if (!touch.matches && document.activeElement === document.body) box.focus({ preventScroll: true });
  } catch (err) {
    busy = false;
    li.lastElementChild.replaceWith(errorCard(err, () => send(q, key, li)));
    showReader();
    if (!box.value.trim()) setBox(q);
    if (err.extra?.usage) setQuota(err.extra.usage); else if (err.code === "weekly_limit") loadQuota();
    if (!into.turns.length) drawn = "failed"; // the next visit to this screen starts clean, with the question still in the box
  } finally {
    clearTimeout(slow);
    setBtn();
    if (window.turnstile && turnstileToken) { try { window.turnstile.reset(); } catch { /* ignore */ } turnstileToken = null; }
  }
}
form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (listening) stopVoice("");
  const q = box.value.trim();
  if (q && !busy && !blocked()) return void send(q);
  // Enter never does nothing: it says why.
  const why = busy ? "Still working on your last question." : blocked() ? left() : "Type your question first.";
  if (!blocked()) { voiceNote = why; say(); }
  announce(why);
  box.focus();
});
box.addEventListener("input", () => { keepDraft(); say(); });
box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
$("#tries").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { setBox(b.textContent); box.focus(); } });
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || dialog.open || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  e.preventDefault();
  if (!/^#?(ask|home)?$/.test(location.hash)) location.hash = "ask";
  setTimeout(() => box.focus()); // after the screen has changed
});
function setBox(text) { box.value = text.slice(0, CFG.maxQueryChars); keepDraft(); say(); }
function keepDraft() { try { if (box.value) sessionStorage.setItem(DRAFT, box.value); else if (!busy) sessionStorage.removeItem(DRAFT); } catch { /* storage blocked */ } }
function setBtn() { askBtn.disabled = busy || blocked(); }

// ---------- the one line under the box: voice, offline, length or what's left ----------
let voiceNote = "";
const talkingLimit = () => Boolean($(".failed", thread)); // the card above already says it
function left() {
  if (!quota?.enabled) return "";
  if (quota.state === "used") return `${talkingLimit() ? "" : `You've used this week's free ${quota.questionsPerSession === 1 ? "question" : "questions"}. `}Your next free question opens on ${day(quota.nextSessionAt)}`;
  if (quota.state === "unknown") return "Your free questions can't be checked right now";
  const n = quota.questionsLeft ?? quota.questionsPerSession;
  return quota.state === "in_session" && quota.sessionEndsAt ? `${plural(n, "free question")} left, until ${time(quota.sessionEndsAt)}` : `${plural(n, "free question")} left this week`;
}
function say() {
  const room = CFG.maxQueryChars - box.value.length;
  const text = voiceNote || (navigator.onLine === false ? "You're offline. Your question is kept here until you're back." : room <= CFG.maxQueryChars / 5 ? `${plural(room, "character")} left` : left());
  if (note.textContent !== text) note.textContent = text;
}
function setQuota(q) {
  quota = q;
  setBtn();
  say();
  form.classList.toggle("spent", blocked());
  for (const b of $$("#tries button")) b.disabled = blocked();
}
// A slow reply must not overwrite a newer figure that came with an answer or a limit notice.
async function loadQuota() { const known = quota; try { const q = await api("/api/quota"); if (quota === known) setQuota(q); } catch { /* the line stays empty; asking still works */ } note.dataset.ready = "1"; }
for (const e of ["online", "offline"]) window.addEventListener(e, say);

// ---------- voice (the browser's own speech recognition) ----------
// A second press stops at once: abort() discards the session, because Safari never reports the end after stop().
let listening = null;
function stopVoice(message) {
  const r = listening;
  listening = null;
  if (r) { r.onresult = r.onerror = r.onend = null; try { r.abort(); } catch { /* already stopped */ } }
  mic.setAttribute("aria-pressed", "false");
  mic.setAttribute("aria-label", "Ask by voice");
  mic.replaceChildren(icon("mic"));
  voiceNote = message;
  say();
}
function startVoice(Recogniser) {
  const NO = "Voice isn't available right now. Please type your question.";
  const r = listening = new Recogniser(), before = box.value.trim() ? `${box.value.trim()} ` : "";
  r.lang = CFG.voice.lang || "en-IN";
  r.interimResults = true;
  r.maxAlternatives = 1;
  mic.setAttribute("aria-pressed", "true");
  mic.setAttribute("aria-label", "Stop listening");
  mic.replaceChildren(icon("stop"));
  voiceNote = "Listening. Say your question, then press stop.";
  say();
  r.onresult = (e) => setBox(before + [...e.results].map((x) => x[0].transcript).join(""));
  r.onerror = (e) => stopVoice({ "not-allowed": "The microphone is blocked. Allow it in your browser settings, or type.", "no-speech": "Nothing was heard. Try again, or type.", aborted: "" }[e.error] ?? NO);
  r.onend = () => { if (listening === r) stopVoice(box.value ? "Check the text, then press Ask." : ""); };
  try { r.start(); } catch { stopVoice(NO); }
}
box.addEventListener("input", () => { if (voiceNote && !listening) { voiceNote = ""; say(); } });
document.addEventListener("visibilitychange", () => { if (document.hidden && listening) stopVoice(""); });

// ---------- bot check (only when the operator turns it on) ----------
let turnstileToken = null;
function setupTurnstile() {
  const slot = $("#turnstile");
  slot.hidden = false;
  window.onTurnstileLoad = () => window.turnstile.render(slot, { sitekey: CFG.turnstileSiteKey, callback: (t) => { turnstileToken = t; } });
  document.head.append(el("script", { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad", async: true, defer: true }));
}

/** Runs once, after /api/config. */
export function setup() {
  box.maxLength = CFG.maxQueryChars;
  const now = $$("#tries button"), want = CFG.examples.slice(0, now.length);
  if (want.length && want.some((q, i) => now[i].textContent !== q)) $("#tries").replaceChildren(...want.map((q) => el("button", { type: "button", class: "btn", text: q })));
  const Recogniser = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (CFG.voice?.enabled && Recogniser) {
    mic.hidden = false;
    mic.addEventListener("click", () => (listening ? stopVoice(box.value ? "Check the text, then press Ask." : "") : startVoice(Recogniser)));
  }
  if (CFG.turnstileSiteKey) setupTurnstile();
  loadQuota();
}
try { box.value ||= sessionStorage.getItem(DRAFT) || ""; } catch { /* storage blocked */ }
hint();
setBtn(); // the button is off in the page until this line, so a question can never be sent before it works
