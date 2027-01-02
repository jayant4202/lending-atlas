// Dashboard: the key figures, then the charts. Visitor figures count visitors only; the rest comes from the release
// tests and the source library, and says so, so the page is useful before many people have asked. Visitors can add their
// own figures and charts; those are kept in this browser under "la-dashboard", in the same format since 1.0.0.
import { $, announce, api, CFG, day, el, errorCard, plural, seconds, store } from "./ui.js";
import { chart } from "./charts.js";

const spell = (v) => { const s = seconds(v); return s[0].toUpperCase() + s.slice(1); };
const pct = (v) => `${Math.round(v * 100)}%`, num = (v) => v.toLocaleString("en-IN");
const rowsOf = (m, id) => m.datasets.find((d) => d.id === id)?.rows || [];
const FEW = 10; // a share of fewer ratings than this says nothing
// Every id a saved figure may use must stay here.
const FIGURES = new Map(Object.entries({
  questions: ["Questions asked", (m) => m.usage?.questions, num],
  answerRate: ["Answered from sources", (m) => m.usage?.answerRate, pct],
  avgLatencyMs: ["Average answer time", (m) => m.usage?.avgLatencyMs, spell],
  noAnswerRate: ["Not covered", (m) => m.usage?.noAnswerRate, pct],
  visitors: ["Visitors, counted once a day", (m) => m.usage?.visitors, num],
  helpfulRate: ["Rated helpful", (m) => ((m.usage?.feedbackCount || 0) >= FEW ? m.usage.helpfulRate : null), pct],
  p95LatencyMs: ["95% of answers took less than", (m) => m.usage?.p95LatencyMs, spell],
  cacheHitRate: ["Reused a checked answer", (m) => m.usage?.cacheHitRate, pct],
  errorRate: ["Requests that failed", (m) => m.usage?.errorRate, pct],
  rateLimited: ["Requests over a limit", (m) => m.usage?.rateLimited, num],
  avgConfidence: ["Average source match, 0 to 1", (m) => m.usage?.avgConfidence, (v) => v.toFixed(2)],
  evalPass: ["Release test questions passed", (m) => m.eval?.passRate, pct],
  evalRecall: ["Release tests: right source found", (m) => m.eval?.retrievalRecallAtK, pct],
  evalMrr: ["Release tests: how high the right source ranks, 0 to 1", (m) => m.eval?.mrr, (v) => v.toFixed(2)],
  evalFaithfulness: ["Release tests: points found in their source", (m) => m.eval?.faithfulness, pct],
  evalExact: ["Exactly the right answer", (m) => m.eval?.exactRate, pct],
  evalPrecision: ["Points that answer the question", (m) => m.eval?.pointPrecision, pct],
  evalRefusal: ["Refused when not covered", (m) => m.eval?.refusalAccuracy, pct],
  kbPassages: ["Checked passages", (m) => m.kb?.chunks, num],
  evalLeaks: ["Release tests: restricted text shown", (m) => m.eval?.accessLeaks, num],
  kbDocs: ["Checked sources", (m) => m.kb?.docs, num],
  corpusDocs: ["Full-text sources", (m) => rowsOf(m, "corpus_docs_by_issuer").reduce((n, r) => n + r.value, 0) || null, num],
}));
// The tiles, by where the figure comes from. The last word of each says what it is measured on.
const GROUPS = [
  ["Answer quality, from the release tests", [["evalExact", (m) => `Of ${num(m.eval.exactCases)} prepared test questions`], ["evalPrecision", () => "The rest were beside the point"], ["evalRefusal", () => "Test questions the sources don't cover"], ["evalFaithfulness", () => "Shown as the passage states them", "Points found in their source"]]],
  ["Visitors, in this period", [["questions", () => "From visitors only"], ["answerRate", () => "The rest weren't covered"], ["avgLatencyMs", () => "From question to answer"], ["helpfulRate", (m) => plural(m.usage.feedbackCount || 0, "rating")]]],
];
const PERCENT = new Set(["evalExact", "evalPrecision", "evalRefusal", "evalFaithfulness", "answerRate", "helpfulRate", "evalPass", "evalRecall"]);
const CHARTS = new Map(Object.entries({
  answered_by_day: ["Questions each day", "Answered from the sources in full or in part, or not covered by them.", { size: "big" }],
  status_breakdown: ["How questions ended", "", { type: "ring" }],
  eval_by_topic: ["Release tests by source", "How many test questions got exactly the right points, and nothing else.", { size: "big" }],
  eval_quality: ["Release tests by skill", "Run before every release. These aren't visitors' questions."],
  kb_docs_by_product: ["Sources for each product", "A source can cover several products.", { size: "half" }],
  kb_sections_by_doc: ["Passages in each source", "The checked text that answers are built from.", { size: "half" }],
  kb_docs_by_type: ["Sources by type", "", { type: "ring" }],
  kb_docs_by_year: ["Sources by year of issue", "", { type: "column" }],
  latency_by_day: ["Average answer time each day", "Lower is better."],
  top_cited_docs: ["Most cited sources", ""],
  no_answer_reasons: ["Why questions weren't answered", ""],
  feedback: ["What visitors said", "Ratings on the answers they got."],
  corpus_docs_by_year: ["Full-text sources by year of issue", ""],
  corpus_docs_by_entity: ["Full-text sources by institution", ""],
  corpus_docs_by_type: ["Full-text sources by type", ""],
  questions_by_day: ["Total questions each day", ""],
  answer_rate_by_day: ["Share answered each day", ""],
  kb_docs_by_evidence: ["Sources by how they were checked", ""],
  kb_sections_by_evidence: ["Passages by how they were checked", ""],
  kb_docs_by_access: ["Sources by who may see them", ""],
  corpus_docs_by_issuer: ["Full-text sources by publisher", ""],
}));
const SHOWN = [...CHARTS.keys()].slice(0, 15);
// The API's rows use codes and test-lab names. They are said in plain words here.
const ROW = { "Retrieval MRR": "How high the right source ranks", "Answer accuracy": "Answered when covered", "No-answer accuracy": "Right to say “not covered”", Faithfulness: "Points found in their source", "master-direction": "Master Directions", circular: "Circulars", "Not in verified sources": "Not in the sources", "msme-loan": "MSME loan", upi: "UPI", hfc: "HFC", sourced: "Checked against the source", tested: "Tested", uncertain: "Not checked line by line", public: "Everyone", internal: "Staff only", restricted: "Staff only", helpful: "Helpful" };
const plain = (l) => (Object.hasOwn(ROW, l) ? ROW[l] : /^Retrieval recall/.test(l) ? "Right source found" : /^not helpful: /.test(l) ? `Not helpful, ${l.slice(13) === "-" ? "no reason given" : l.slice(13)}` : /^[a-z]/.test(l) ? (l[0].toUpperCase() + l.slice(1)).replace(/[-_]/g, " ") : l);
const tidy = (d) => (d.kind === "category" ? { ...d, rows: d.rows.map((r) => ({ ...r, label: plain(String(r.label)) })) } : { ...d, rows: d.rows.filter((r) => d.series || r.value != null) });
const worth = (d) => (d.kind === "category" ? d.rows.some((r) => r.value) : d.rows.length > 1);
/** Days without a question are left out by the API. They are shown as zero, from when counting began. */
function everyDay(d, m) {
  if (d.id !== "answered_by_day" || !d.rows.length) return d;
  const iso = (t) => new Date(t).toISOString().slice(0, 10), have = new Map(d.rows.map((r) => [r.label, r])), rows = [];
  const from = [iso(m.range?.since || Date.now()), m.usage?.countingSince ? iso(m.usage.countingSince) : ""].sort().at(-1), first = [from, d.rows[0].label].sort()[0], last = [iso(Date.now()), d.rows.at(-1).label].sort().at(-1);
  for (let t = Date.parse(first); iso(t) <= last && rows.length < 100; t += 86400000) rows.push(have.get(iso(t)) || { label: iso(t), values: { answered: 0, no_answer: 0 } });
  return { ...d, rows };
}

const root = $("#view-dashboard [data-out]");
const range = el("select", { id: "range", "aria-label": "Period", onchange: () => load().then(() => m && announce(`Showing the ${range.selectedOptions[0].text.toLowerCase()}.`)) }, ...[[1, "Last 24 hours"], [7, "Last 7 days"], [30, "Last 30 days"]].map(([v, t]) => el("option", { value: v, text: t })));
range.value = "7";
const pdf = el("button", { type: "button", class: "btn", id: "export-pdf", text: "Export as PDF", onclick: () => { for (const d of root.querySelectorAll("details")) d.open = false; document.body.classList.add("printing"); window.print(); } });
window.addEventListener("afterprint", () => document.body.classList.remove("printing"));
const stamp = el("p", { class: "print-only small", id: "print-head" }), body = el("div");
let m = null;

const mine = () => { const c = store.get("la-dashboard", {}); return { kpis: Array.isArray(c?.kpis) ? c.kpis : [], charts: Array.isArray(c?.charts) ? c.charts : [] }; };
/** Saves and redraws. The button that was pressed is gone, so focus moves to the section it belongs to, and the change is said. */
const keep = (c, said) => { store.set("la-dashboard", c); draw(); $("#builder summary").focus(); announce(said); };

export function show() {
  if (!root.children.length) root.append(el("div", { class: "row tools-row" }, range, pdf), stamp, body);
  return load();
}
async function load() {
  if (!m) body.replaceChildren(el("p", { role: "status", text: "Loading the figures" }));
  try { m = await api(`/api/metrics?days=${range.value}`); m.datasets = m.datasets.map((d) => everyDay(tidy(d), m)); } catch (e) { m = null; body.replaceChildren(errorCard(e, load)); return; }
  draw();
}
function counting(u) {
  if (!u || u.unavailable) return "Visitor figures aren't available right now. The rest is up to date.";
  const { test = 0, unlabelled = 0 } = u.leftOut || {}, out = [test && `${plural(test, "question")} from our own checks`, unlabelled && `${num(unlabelled)} from before visitors were counted separately`].filter(Boolean).join(" and ");
  return `${u.questions ? "Visitors' questions only." : "No visitor questions counted in this period yet."}${u.countingSince ? ` Counted since ${day(u.countingSince)}.` : ""}${out ? ` Left out: ${out}.` : ""}`;
}
const meter = (v) => { const i = el("i"); i.style.width = `${Math.round(v * 100)}%`; return el("span", { class: "meter" }, i); };
function draw(message = "") {
  const c = mine(), byId = new Map(m.datasets.map((d) => [d.id, d])), open = $("#builder")?.open;
  const figure = (id, { name, sub, remove } = {}) => {
    const [label, get, say] = FIGURES.get(id), v = get(m);
    return el("div", { class: "figure", "data-figure": id }, el("dt", { text: name || label }), el("dd", { class: "num", text: v != null ? say(v) : id === "helpfulRate" && m.usage?.feedbackCount ? "Too few yet" : "None yet" }), sub && (v != null || id === "helpfulRate") && el("dd", { class: "sub", text: sub(m) }),
      PERCENT.has(id) && v != null && el("dd", { class: "gauge", "aria-hidden": "true" }, meter(v)),
      remove && el("dd", { class: "act" }, el("button", { type: "button", class: "btn remove", "aria-label": `Remove ${name || label}`, text: "Remove", onclick: remove })));
  };
  const tiles = (title, id, items) => items.length > 0 && [el("h2", { class: "kpi-h", text: title }), el("dl", { class: "figures", id }, ...items)];
  const live = [m.eval?.exactCases, m.usage && !m.usage.unavailable];
  const groups = GROUPS.flatMap(([title, ids], g) => (live[g] ? tiles(title, g ? "kpis-visitors" : "kpis-quality", ids.map(([id, sub, name]) => figure(id, { sub, name }))) : []));
  const own = tiles("Added by you", "kpis-own", c.kpis.map((k, i) => FIGURES.has(k?.id) && figure(k.id, { name: k.label, remove: () => { c.kpis.splice(i, 1); keep(c, "Figure removed."); } })).filter(Boolean));
  const cards = [...SHOWN.filter((id) => byId.has(id) && worth(byId.get(id))).map((id) => { const [title, caption, how] = CHARTS.get(id); return chart(byId.get(id), { title, caption, ...how }); }),
    ...c.charts.map((x, i) => byId.has(x?.id) && chart(byId.get(x.id), { type: x.type, title: x.title || CHARTS.get(x.id)?.[0] || byId.get(x.id).label, onRemove: () => { c.charts.splice(i, 1); keep(c, "Chart removed."); } }))].filter(Boolean);
  body.replaceChildren(...groups, el("p", { class: "muted small", id: "counting", text: counting(m.usage) }), ...(own || []),
    cards.length ? el("h2", { class: "charts-h", text: "Charts" }) : "", el("div", { class: "cards", id: "charts" }, ...cards), builder(c, byId, message));
  if (open || message) $("#builder").open = true;
  stamp.textContent = `${CFG.appName} dashboard, ${range.selectedOptions[0].text.toLowerCase()}, exported ${day(new Date())}`;
}
function builder(c, byId, message) {
  const add = (kind, item) => { const say = (text) => { draw(text); $(kind === "kpis" ? "#new-figure" : "#new-chart").focus(); announce(text); }; if (c[kind].length >= 12) return say(`You can add up to 12 ${kind === "kpis" ? "figures" : "charts"}. Remove one first.`); c[kind].push(item); store.set("la-dashboard", c); say(kind === "kpis" ? "Figure added above the charts." : "Chart added after the others."); };
  const field = (text, control) => el("label", {}, text, control);
  const data = el("select", { id: "new-chart" }, ...[...CHARTS].filter(([id]) => byId.has(id)).map(([id, [t]]) => el("option", { value: id, text: t })));
  const type = el("select", {}, ...[["bar", "Bars"], ["column", "Columns"], ["ring", "Ring"], ["line", "Line"], ["table", "Table"]].map(([v, t]) => el("option", { value: v, text: t }))), title = el("input", { maxlength: 80, autocomplete: "off" });
  const fig = el("select", { id: "new-figure" }, ...[...FIGURES].map(([id, [t]]) => el("option", { value: id, text: t }))), name = el("input", { maxlength: 40, autocomplete: "off" });
  return el("details", { class: "builder", id: "builder" }, el("summary", { text: "Add your own charts and figures" }),
    el("form", { class: "filters", onsubmit: (e) => { e.preventDefault(); add("charts", { id: data.value, type: type.value, title: title.value.trim() || undefined }); } }, field("Chart", data), field("Shown as", type), field("Title (optional)", title), el("button", { type: "submit", class: "btn", text: "Add chart" })),
    el("form", { class: "filters", onsubmit: (e) => { e.preventDefault(); add("kpis", { id: fig.value, label: name.value.trim() || undefined }); } }, field("Figure", fig), field("Name (optional)", name), el("button", { type: "submit", class: "btn", text: "Add figure" })),
    el("p", { class: "small", text: message }),
    el("p", { class: "muted small", text: "Saved in this browser only." }),
    c.kpis.length + c.charts.length > 0 && el("button", { type: "button", class: "btn", text: "Remove everything I added", onclick: () => keep({ kpis: [], charts: [] }, "Everything you added is removed.") }));
}
