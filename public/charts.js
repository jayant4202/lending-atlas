// Charts for the dashboard, drawn without a library: bars, columns, rings, stacked days and lines. Each category keeps
// one colour from a fixed order of eight, and its name and value are always written beside it, so colour never carries
// the meaning alone. Series over time are SVG drawn at the size they are shown. Every chart also has a table.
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
const NAME = { answered: "Answered", no_answer: "Not covered", right: "Exactly right", wrong: "Extra or missing point" };
// Colours that carry a meaning are the same on every chart.
const MEANS = { answered: 2, no_answer: 3, right: 2, wrong: 5, Answered: 2, "Not covered": 3, "Partly answered": 1 };
const TOP = 6; // more than this and the rest are in the table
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

const tint = (ds, i) => MEANS[ds.series ? ds.series[i] : ds.rows[i].label] || (i % 8) + 1;
function rowsChart(ds) {
  const rows = ds.rows.filter((r) => r.value != null), max = ds.unit === "%" ? 100 : Math.max(...rows.map((r) => r.value), 1);
  const shown = rows.length > TOP + 2 ? TOP : rows.length, part = (v, c) => { const i = el("i", { class: `f${c} sw` }); i.style.width = `${(v / max) * 100}%`; return i; };
  return [el("ul", { class: "bars" }, ...rows.map((r, i) => el("li", { class: i < shown ? null : "more" }, el("span", { text: r.label }),
    el("b", { text: ds.series ? `${r.values[ds.series[0]]} of ${r.value}` : fmt(r.value, ds.unit) }),
    el("span", { class: "bar1", "aria-hidden": "true" }, ...(ds.series ? ds.series.filter((s) => r.values[s]).map((s) => part(r.values[s], MEANS[s])) : [part(r.value, tint(ds, i))]))))),
  rows.length > shown && el("p", { class: "muted small rest", text: `And ${rows.length - shown} more in the table.` })];
}

/** Parts of a whole: a ring with the total in the middle, and every part named beside it. */
function ringChart(ds) {
  const rows = ds.rows.filter((r) => r.value > 0), total = rows.reduce((n, r) => n + r.value, 0), R = 58, gap = rows.length > 1 ? 0.03 : 0;
  const svg = svgEl("svg", { viewBox: "0 0 120 120", "aria-hidden": "true" });
  let at = -Math.PI / 2;
  rows.forEach((r, i) => {
    const turn = (r.value / total) * 2 * Math.PI, a = at + gap / 2, b = at + Math.max(turn - gap / 2, gap), p = (t, q) => `${(60 + q * Math.cos(t)).toFixed(2)},${(60 + q * Math.sin(t)).toFixed(2)}`;
    if (rows.length === 1) svgEl("circle", { cx: 60, cy: 60, r: R - 6, class: `f${tint({ rows }, i)} ringall` }, svg);
    else svgEl("path", { d: `M${p(a, R)}A${R},${R} 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b, R)}L${p(b, R - 12)}A${R - 12},${R - 12} 0 ${b - a > Math.PI ? 1 : 0} 0 ${p(a, R - 12)}Z`, class: `f${tint({ rows }, i)} sw` }, svg);
    at += turn;
  });
  svgEl("text", { x: 60, y: 64 }, svg, fmt(total));
  svgEl("text", { x: 60, y: 78, class: "unit" }, svg, ds.unit);
  return el("div", { class: "ring" }, svg, el("ul", { class: "keys" }, ...rows.map((r, i) => el("li", {}, el("i", { class: `f${tint({ rows }, i)} sw`, "aria-hidden": "true" }), el("span", { text: r.label }), el("b", { text: `${fmt(r.value)} (${Math.round((r.value / total) * 100)}%)` })))));
}

function drawTime(box, ds, line) {
  const series = ds.series || ["value"], rows = ds.rows, get = (r, s) => Number(ds.series ? r.values[s] : r.value) || 0;
  const W = Math.max(220, Math.round(box.clientWidth)), H = 190, L = 52, R = 10, T = 10, B = 26;
  const max = niceMax(Math.max(...rows.map((r) => series.reduce((n, s) => n + get(r, s), 0))), ds.unit), band = (W - L - R) / rows.length;
  const x = (i) => L + band * (i + 0.5), y = (v) => T + (H - T - B) * (1 - v / max);
  const say = (r) => `${when(r.label)}: ${ds.series ? series.map((s) => `${get(r, s)} ${(NAME[s] || s).toLowerCase()}`).join(", ") : fmt(r.value, ds.unit)}`;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  for (const v of [0, max / 2, max]) {
    svgEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }, svg);
    svgEl("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, svg, fmt(v, ds.unit));
  }
  const step = Math.ceil(rows.length / Math.max(2, Math.floor((W - L) / 64)));
  rows.forEach((r, i) => { if (i % step === 0) svgEl("text", { x: x(i), y: H - 6, "text-anchor": "middle" }, svg, when(r.label).slice(0, 12)); });
  const cross = svgEl("line", { y1: T, y2: H - B, class: "cross", visibility: "hidden" }, svg);
  if (line) {
    const pts = rows.map((r, i) => `${x(i)},${y(get(r))}`);
    svgEl("path", { d: `M${x(0)},${y(0)}L${pts.join("L")}L${x(rows.length - 1)},${y(0)}Z`, class: "f4 area" }, svg);
    svgEl("path", { d: `M${pts.join("L")}`, class: "f4 line" }, svg);
    for (const [i, r] of rows.entries()) svgEl("circle", { cx: x(i), cy: y(get(r)), r: 4, class: "f4 dot" }, svg);
  } else {
    const w = Math.min(ds.chart === "column" ? 56 : 28, band * 0.7);
    rows.forEach((r, i) => { let sum = 0; series.forEach((s, k) => { const v = get(r, s); if (!v) return; svgEl("rect", { x: x(i) - w / 2, y: y(sum + v), width: w, height: Math.max(1, y(sum) - y(sum + v) - (sum || k ? 0 : 2)), rx: 2, class: `f${ds.series ? tint(ds, k) : ds.kind === "category" ? tint(ds, i) : 1} sw` }, svg); sum += v; }); });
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
  box.onfocus = () => { if (at < 0) show(ds.kind === "category" ? 0 : rows.length - 1); }; // the latest day, or the first of a list
  box.onblur = () => { hide(); at = -1; };
  box.onkeydown = (e) => { const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: rows.length - 1 }[e.key]; if (to != null) { e.preventDefault(); show(to); } };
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

/** Draws a dataset as a card. type: "bar", "ring", "column", "line", "table" or undefined (the best fit). size: "half" or "big" takes more of the row. */
export function chart(ds, { type, title, caption, size, onRemove }) {
  const card = el("figure", { class: size ? `card ${size}` : "card", "data-chart": ds.id }, el("figcaption", {}, el("h3", { text: title }), caption && el("p", { class: "muted small", text: caption })));
  const kind = type || (ds.kind === "category" ? ds.chart || "bar" : ds.kind === "stacked" || ds.chart === "bar" ? "bar" : "line");
  if (!ds.rows.length) card.append(el("p", { class: "muted", text: "Nothing in this period yet." }));
  else if (kind === "table") card.append(table(ds));
  else {
    if (kind === "ring" && ds.kind === "category" && ds.rows.some((r) => r.value)) card.append(ringChart(ds));
    else if (kind === "bar" && ds.kind === "category") card.append(...rowsChart(ds).filter(Boolean));
    else {
      const box = el("div", { class: "plot", tabindex: "0", role: "group", "aria-label": `${title}. Use the left and right arrow keys to read each value.` });
      box.draw = () => drawTime(box, ds, kind === "line" && !ds.series);
      card.append(box);
      redraw.observe(box);
    }
    if (ds.series) card.append(el("p", { class: "legend small" }, ...ds.series.map((s, i) => el("span", {}, el("i", { class: `f${tint(ds, i)} sw`, "aria-hidden": "true" }), NAME[s] || s))));
    const t = trendLine(ds);
    if (t) card.append(el("p", { class: "small", text: t }));
    card.append(el("details", {}, el("summary", {}, "Show as a table", el("span", { class: "sr", text: `: ${title}` })), table(ds)));
  }
  if (onRemove) card.append(el("button", { type: "button", class: "btn remove", "aria-label": `Remove ${title}`, text: "Remove", onclick: onRemove }));
  return card;
}
