// Charts for the dashboard, drawn without a library. Categories are plain rows (label, bar, value), so their text
// never shrinks. Series over time are SVG drawn at the size they are shown. One colour per chart: only "answered and
// not covered" uses two, because there the colour carries the meaning. Every chart also has a table.
import { el } from "./ui.js";

const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs, parent, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  parent?.append(n);
  return n;
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const when = (l) => (ISO.test(l) ? new Date(`${l}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : String(l));
const NAME = { answered: "Answered", no_answer: "Not covered" };
const fmt = (v, unit) => {
  if (v == null || Number.isNaN(Number(v))) return "None";
  const n = Number(v);
  if (unit === "ms") return n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} s`;
  return `${Number.isInteger(n) ? n.toLocaleString("en-IN") : n.toFixed(1)}${unit === "%" ? "%" : ""}`;
};
function niceMax(v, unit) {
  if (unit === "%") return 100;
  if (unit !== "ms" && v < 4) return 4; // whole-number steps for small counts
  const p = 10 ** Math.floor(Math.log10(v || 1)), m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 4 ? 4 : m <= 8 ? 8 : 10) * p;
}

function rowsChart(ds) {
  const rows = ds.rows.filter((r) => r.value != null), max = ds.unit === "%" ? 100 : Math.max(...rows.map((r) => r.value), 1);
  return el("ul", { class: "bars" }, ...rows.map((r) => {
    const bar = el("span", { class: "bar1", "aria-hidden": "true" });
    bar.style.width = `${Math.max(1, (r.value / max) * 100)}%`;
    return el("li", {}, el("span", { text: r.label }), el("b", { text: fmt(r.value, ds.unit) }), bar);
  }));
}

function drawTime(box, ds, line) {
  const series = ds.series || ["value"], rows = ds.rows, get = (r, s) => Number(ds.series ? r.values[s] : r.value) || 0;
  const W = Math.max(220, Math.round(box.clientWidth)), H = 190, L = 44, R = 10, T = 10, B = 26;
  const max = niceMax(Math.max(...rows.map((r) => series.reduce((n, s) => n + get(r, s), 0))), ds.unit), band = (W - L - R) / rows.length;
  const x = (i) => L + band * (i + 0.5), y = (v) => T + (H - T - B) * (1 - v / max);
  const say = (r) => `${when(r.label)}: ${ds.series ? series.map((s) => `${get(r, s)} ${NAME[s].toLowerCase()}`).join(", ") : fmt(r.value, ds.unit)}`;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  for (const v of [0, max / 2, max]) {
    svgEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }, svg);
    svgEl("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, svg, fmt(v, ds.unit));
  }
  const step = Math.ceil(rows.length / Math.max(2, Math.floor((W - L) / 64)));
  rows.forEach((r, i) => { if (i % step === 0) svgEl("text", { x: x(i), y: H - 6, "text-anchor": "middle" }, svg, when(r.label).slice(0, 12)); });
  const cross = svgEl("line", { y1: T, y2: H - B, class: "cross", visibility: "hidden" }, svg);
  if (line) {
    svgEl("path", { d: rows.map((r, i) => `${i ? "L" : "M"}${x(i)},${y(get(r))}`).join(""), class: "line" }, svg);
    for (const [i, r] of rows.entries()) svgEl("circle", { cx: x(i), cy: y(get(r)), r: 4, class: "dot" }, svg);
  } else {
    const w = Math.min(28, band * 0.7);
    rows.forEach((r, i) => { let sum = 0; series.forEach((s, k) => { const v = get(r, s); if (!v) return; svgEl("rect", { x: x(i) - w / 2, y: y(sum + v) + (sum ? 0 : 0), width: w, height: Math.max(1, y(sum) - y(sum + v) - (sum || k ? 0 : 2)), rx: 2, class: k ? "f2" : "f1" }, svg); sum += v; }); });
  }
  // One stop for the keyboard: arrows move along the chart, and the value is read out.
  const tip = el("p", { class: "tip", role: "status", hidden: true });
  let at = -1;
  const show = (i) => {
    at = Math.max(0, Math.min(rows.length - 1, i));
    tip.textContent = say(rows[at]);
    tip.hidden = false;
    cross.setAttribute("x1", x(at)); cross.setAttribute("x2", x(at)); cross.setAttribute("visibility", "visible");
    tip.style.left = `${Math.max(0, Math.min(box.clientWidth - tip.offsetWidth, (x(at) / W) * box.clientWidth - tip.offsetWidth / 2))}px`;
  };
  const hide = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); };
  box.onpointermove = box.onpointerdown = (e) => { const r = svg.getBoundingClientRect(); show(Math.floor((((e.clientX - r.left) / r.width) * W - L) / band)); };
  box.onpointerleave = hide;
  box.onfocus = () => { if (at < 0) show(rows.length - 1); };
  box.onblur = () => { hide(); at = -1; };
  box.onkeydown = (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(at + d); } };
  box.replaceChildren(svg, tip);
}
const redraw = new ResizeObserver((entries) => { for (const { target } of entries) if (target.clientWidth && target.clientWidth !== target.drawnAt) { target.drawnAt = target.clientWidth; target.draw(); } });

/** One line for a daily series: the latest week against the week before. */
export function trendLine(ds) {
  if (ds.kind !== "series" || ds.rows.length < 14 || !ISO.test(ds.rows[0].label)) return null;
  const v = ds.rows.map((r) => Number(r.value) || 0), sum = (a) => a.reduce((x, y) => x + y, 0), mean = ds.unit === "%" || ds.unit === "ms";
  const cur = sum(v.slice(-7)) / (mean ? 7 : 1), prev = sum(v.slice(-14, -7)) / (mean ? 7 : 1);
  if (!prev && !cur) return null;
  return `Last 7 days: ${fmt(Math.round(cur), ds.unit)}${mean ? " on average" : ""}. The 7 days before: ${fmt(Math.round(prev), ds.unit)}.`;
}
function table(ds) {
  const cols = ds.series ? ds.series.map((s) => NAME[s] || s) : [{ "%": "Share", ms: "Time" }[ds.unit] || ds.unit[0].toUpperCase() + ds.unit.slice(1)];
  return el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col", text: ds.kind === "category" ? "Name" : "Date" }), ...cols.map((c) => el("th", { scope: "col", text: c })))),
    el("tbody", {}, ...ds.rows.map((r) => el("tr", {}, el("th", { scope: "row", text: when(r.label) }), ...(ds.series || [null]).map((s) => el("td", { text: fmt(s ? r.values[s] : r.value, ds.unit) }))))));
}

/** Draws a dataset as a card. type: "bar", "line", "table" or undefined (the best fit). */
export function chart(ds, { type, title, caption, onRemove }) {
  const card = el("figure", { class: "card", "data-chart": ds.id }, el("figcaption", {}, el("h3", { text: title }), caption && el("p", { class: "muted small", text: caption })));
  const kind = type || (ds.kind === "category" ? "bar" : ds.kind === "stacked" || ds.chart === "bar" ? "bar" : "line");
  if (!ds.rows.length) card.append(el("p", { class: "muted", text: "Nothing in this period yet." }));
  else if (kind === "table") card.append(table(ds));
  else {
    if (kind === "bar" && ds.kind === "category") card.append(rowsChart(ds));
    else {
      const box = el("div", { class: "plot", tabindex: "0", role: "group", "aria-label": `${title}. Use the left and right arrow keys to read each value.` });
      box.draw = () => drawTime(box, ds, kind === "line" && !ds.series);
      card.append(box);
      redraw.observe(box);
      if (ds.series) card.append(el("p", { class: "legend small" }, ...ds.series.map((s, i) => el("span", {}, el("i", { class: i ? "f2" : "f1" }), NAME[s] || s))));
    }
    const t = trendLine(ds);
    if (t) card.append(el("p", { class: "small", text: t }));
    card.append(el("details", {}, el("summary", { text: "Show as a table" }), table(ds)));
  }
  if (onRemove) card.append(el("button", { type: "button", class: "btn remove", "aria-label": `Remove ${title}`, text: "Remove", onclick: onRemove }));
  return card;
}
