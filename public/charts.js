// Dependency-free SVG charts for the dashboard: horizontal bar (categories), line (time series),
// stacked bar (two series over time) and table. Built with DOM APIs only (no innerHTML), with
// hover/focus tooltips, a single y-axis, recessive gridlines, direct value labels on bars and a
// table view for every chart (accessibility + print). Colours come from eight validated CSS series
// tokens (c1…c8, checked for colour-blind separation in both themes). Categories 9–16 reuse the hues
// with a hatch texture (composite encoding), so every bar is distinct without generating new hues.
// A category keeps its colour across sorting and filtering: slots follow the label, not the rank.
// Time series use one colour (one measure) and, from seven points on, a dashed 7-day average line.

const NS = "http://www.w3.org/2000/svg";
const tick = (label) => (/^\d{4}-\d{2}-\d{2}$/.test(String(label)) ? String(label).slice(5) : String(label).slice(0, 10));
const svgEl = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (parent) parent.appendChild(n);
  return n;
};
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else n.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) n.append(k);
  return n;
};

const HUES = 8;
const slot = (i) => `c${(i % HUES) + 1}`;
const textured = (i) => i >= HUES;
/** Slot per label: alphabetical order of the chart's labels, so colour follows the entity. */
const slotsFor = (labels) => { const order = [...new Set(labels.map(String))].sort((a, b) => a.localeCompare(b)); return (l) => order.indexOf(String(l)); };
let hatchSeq = 0;
function hatchDef(svg) {
  const id = `hatch-${++hatchSeq}`;
  const p = svgEl("pattern", { id, width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, svgEl("defs", {}, svg));
  svgEl("rect", { width: 2.2, height: 6, class: "hatch-stroke" }, p);
  return id;
}
const SERIES_NAME = { answered: "Answered", no_answer: "Not covered" };
const nice = (s) => SERIES_NAME[s] || String(s).replace(/_/g, " ");

const fmt = (v, unit) => {
  if (v == null || Number.isNaN(v)) return "–";
  const n = Number(v);
  const s = Math.abs(n) >= 1000 ? n.toLocaleString("en-IN") : Number.isInteger(n) ? String(n) : n.toFixed(1);
  return unit === "%" ? `${s}%` : unit === "ms" ? `${s} ms` : s;
};

function niceMax(v, unit) {
  if (unit !== "%" && unit !== "ms" && v < 4) return 4; // whole-number ticks for small counts
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

function tooltip(box) {
  const tip = el("div", { class: "tip", role: "status" });
  tip.hidden = true;
  box.appendChild(tip);
  return {
    show(text, evt, anchor) {
      tip.textContent = text;
      tip.hidden = false;
      const r = box.getBoundingClientRect();
      const a = anchor ? anchor.getBoundingClientRect() : null;
      const x = evt && evt.clientX ? evt.clientX - r.left : a ? a.left - r.left + a.width / 2 : 0;
      const y = evt && evt.clientY ? evt.clientY - r.top : a ? a.top - r.top : 0;
      tip.style.left = `${Math.max(0, Math.min(r.width - tip.offsetWidth, x + 12))}px`;
      tip.style.top = `${Math.max(0, y - 34)}px`;
    },
    hide() { tip.hidden = true; },
  };
}

function bindHover(mark, tip, text) {
  mark.setAttribute("tabindex", "0");
  mark.setAttribute("role", "img");
  mark.setAttribute("aria-label", text);
  mark.addEventListener("mousemove", (e) => tip.show(text, e));
  mark.addEventListener("mouseleave", () => tip.hide());
  mark.addEventListener("focus", () => tip.show(text, null, mark));
  mark.addEventListener("blur", () => tip.hide());
}

function barChart(box, ds) {
  const rows = ds.rows.filter((r) => r.value != null);
  const W = 460, labelW = 150, rowH = 26, gap = 2, pad = 6;
  const H = rows.length * rowH + pad * 2;
  const max = niceMax(Math.max(...rows.map((r) => r.value), 0), ds.unit);
  const plotW = W - labelW - 48;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": ds.label });
  const tip = tooltip(box);
  const single = ds.kind === "series"; // one measure over time: one colour
  const slotOf = slotsFor(rows.map((r) => r.label));
  let hatch = null;
  rows.forEach((r, i) => {
    const y = pad + i * rowH;
    const k = single ? 0 : slotOf(r.label);
    const label = r.label.length > 24 ? `${r.label.slice(0, 23)}…` : r.label;
    svgEl("text", { x: labelW - 8, y: y + rowH / 2 + 4, "text-anchor": "end", class: "lbl" }, svg).textContent = label;
    const w = Math.max(2, (r.value / max) * plotW);
    const bar = svgEl("rect", { x: labelW, y: y + gap, width: w, height: rowH - gap * 2 - 4, rx: 4, class: slot(k) }, svg);
    if (textured(k)) {
      hatch ||= hatchDef(svg);
      svgEl("rect", { x: labelW, y: y + gap, width: w, height: rowH - gap * 2 - 4, rx: 4, fill: `url(#${hatch})`, "pointer-events": "none" }, svg);
    }
    bindHover(bar, tip, `${r.label}: ${fmt(r.value, ds.unit)}`);
    svgEl("text", { x: labelW + w + 6, y: y + rowH / 2 + 3, class: "val" }, svg).textContent = fmt(r.value, ds.unit);
  });
  return svg;
}

function lineChart(box, ds) {
  const rows = ds.rows;
  const W = 460, H = 200, L = 40, R = 12, T = 12, B = 28;
  const values = rows.map((r) => Number(r.value) || 0);
  const max = niceMax(Math.max(...values, 0), ds.unit);
  const x = (i) => L + (rows.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (rows.length - 1));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": ds.label });
  const axis = svgEl("g", { class: "axis" }, svg);
  for (let k = 0; k <= 4; k++) {
    const v = (max * k) / 4;
    svgEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "gridline" }, axis);
    svgEl("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, axis).textContent = fmt(v, ds.unit === "%" ? "%" : "");
  }
  const step = Math.max(1, Math.ceil(rows.length / 6));
  rows.forEach((r, i) => { if (i % step === 0 || i === rows.length - 1) svgEl("text", { x: x(i), y: H - 8, "text-anchor": "middle" }, axis).textContent = tick(r.label); });
  const gid = `area-${Math.random().toString(36).slice(2, 8)}`;
  const grad = svgEl("linearGradient", { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, svgEl("defs", {}, svg));
  svgEl("stop", { offset: 0, class: "ag-a" }, grad);
  svgEl("stop", { offset: 1, class: "ag-b" }, grad);
  const line = rows.map((r, i) => `${i ? "L" : "M"}${x(i)},${y(values[i])}`).join("");
  svgEl("path", { d: `${line}L${x(rows.length - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: `url(#${gid})` }, svg);
  svgEl("path", { d: line, class: "line" }, svg);
  if (rows.length >= 7 && rows.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(String(r.label)))) { // daily data only
    const avg = values.map((_, i) => { const w = values.slice(Math.max(0, i - 6), i + 1); return w.reduce((a, b) => a + b, 0) / w.length; });
    svgEl("path", { d: avg.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(""), class: "line-avg" }, svg);
  }
  const tip = tooltip(box);
  rows.forEach((r, i) => {
    const dot = svgEl("circle", { cx: x(i), cy: y(values[i]), r: 4, class: "dot" }, svg);
    const hit = svgEl("circle", { cx: x(i), cy: y(values[i]), r: 12, fill: "transparent" }, svg);
    bindHover(hit, tip, `${r.label}: ${fmt(r.value, ds.unit)}`);
    hit.addEventListener("mouseenter", () => dot.setAttribute("r", 6));
    hit.addEventListener("mouseleave", () => dot.setAttribute("r", 4));
  });
  return svg;
}

function stackedChart(box, ds) {
  const rows = ds.rows;
  const series = ds.series || [];
  const W = 460, H = 200, L = 40, R = 12, T = 12, B = 28;
  const totals = rows.map((r) => series.reduce((a, s) => a + (Number(r.values[s]) || 0), 0));
  const max = niceMax(Math.max(...totals, 0), ds.unit);
  const band = (W - L - R) / Math.max(1, rows.length);
  const bw = Math.min(28, band * 0.7);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": ds.label });
  const axis = svgEl("g", { class: "axis" }, svg);
  for (let k = 0; k <= 4; k++) {
    const v = (max * k) / 4;
    svgEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "gridline" }, axis);
    svgEl("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, axis).textContent = fmt(v);
  }
  const tip = tooltip(box);
  const step = Math.max(1, Math.ceil(rows.length / 6));
  rows.forEach((r, i) => {
    const cx = L + band * i + band / 2;
    let acc = 0;
    series.forEach((s, si) => {
      const v = Number(r.values[s]) || 0;
      if (!v) return;
      const top = y(acc + v), bottom = y(acc);
      const rect = svgEl("rect", { x: cx - bw / 2, y: top + (acc ? 0 : 0), width: bw, height: Math.max(1, bottom - top - 2), rx: si === series.length - 1 ? 3 : 0, class: slot(si) }, svg);
      bindHover(rect, tip, `${r.label} · ${nice(s)}: ${fmt(v)}`);
      acc += v;
    });
    if (i % step === 0 || i === rows.length - 1) svgEl("text", { x: cx, y: H - 8, "text-anchor": "middle" }, axis).textContent = tick(r.label);
  });
  return svg;
}

/** One-line insight for a time series: latest week vs the week before (needs 14 points). */
export function trendLine(ds) {
  if (ds.kind !== "series" || ds.rows.length < 14) return null;
  const v = ds.rows.map((r) => Number(r.value) || 0);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const avg = ds.unit === "%" || ds.unit === "ms";
  const cur = sum(v.slice(-7)) / (avg ? 7 : 1), prev = sum(v.slice(-14, -7)) / (avg ? 7 : 1);
  if (!prev && !cur) return null;
  const pctChange = prev ? Math.round(((cur - prev) / prev) * 100) : null;
  const dir = cur > prev ? "up" : cur < prev ? "down" : "flat";
  return `Last 7 days: ${fmt(Math.round(cur), ds.unit)} (${avg ? "average" : "total"}), ${dir === "flat" ? "unchanged" : `${dir}${pctChange != null ? ` ${Math.abs(pctChange)}%` : ""}`} on the 7 days before.`;
}

export function tableFor(ds) {
  const t = el("table", { class: "data-table" });
  const head = el("tr");
  head.append(el("th", { text: ds.kind === "category" ? "Category" : "Date" }));
  if (ds.kind === "stacked") for (const s of ds.series) head.append(el("th", { class: "num", text: nice(s) }));
  else head.append(el("th", { class: "num", text: ds.unit || "Value" }));
  t.append(el("thead", {}, head));
  const body = el("tbody");
  for (const r of ds.rows) {
    const tr = el("tr", {}, el("td", { text: String(r.label) }));
    if (ds.kind === "stacked") for (const s of ds.series) tr.append(el("td", { class: "num", text: fmt(r.values[s]) }));
    else tr.append(el("td", { class: "num", text: fmt(r.value, ds.unit) }));
    body.append(tr);
  }
  t.append(body);
  return t;
}

/** Renders a dataset into a card element. type: "bar" | "line" | "table" | undefined (auto). */
export function renderChart(ds, { type, title, caption, onRemove } = {}) {
  const card = el("figure", { class: "chart" });
  card.append(el("h3", { text: title || ds.label }), el("figcaption", { class: "c-caption", text: caption || `${ds.group} · ${ds.unit}` }));
  if (onRemove) {
    const rm = el("button", { type: "button", class: "remove", "aria-label": `Remove chart ${title || ds.label}`, text: "Remove" });
    rm.addEventListener("click", onRemove);
    card.append(rm);
  }
  const box = el("div", { class: "plot" });
  box.style.position = "relative";
  card.append(box);
  if (!ds.rows || !ds.rows.length) {
    box.append(el("p", { class: "empty", text: "No data in this period yet." }));
    return card;
  }
  const kind = type || ds.chart || (ds.kind === "series" ? "line" : ds.kind === "stacked" ? "stacked" : "bar");
  if (kind === "table") {
    box.append(tableFor(ds));
    return card;
  }
  const chart = kind === "line" && ds.kind !== "stacked" ? lineChart(box, ds.kind === "category" ? { ...ds } : ds)
    : ds.kind === "stacked" ? stackedChart(box, ds)
    : barChart(box, ds.kind === "series" && !ds.chart ? { ...ds, rows: ds.rows.slice(-12) } : ds);
  box.prepend(chart);
  if (ds.kind === "stacked") {
    const legend = el("div", { class: "legend" });
    ds.series.forEach((s, i) => legend.append(el("span", {}, el("i", { class: slot(i) }), nice(s))));
    card.append(legend);
  } else if (chart.querySelector(".line-avg")) {
    card.append(el("div", { class: "legend" }, el("span", {}, el("i", { class: "c1" }), "Daily"), el("span", {}, el("i", { class: "avg" }), "7-day average")));
  }
  const trend = trendLine(ds);
  if (trend) card.append(el("p", { class: "c-trend", text: trend }));
  const details = el("details", {}, el("summary", { text: "Show as table" }), tableFor(ds));
  card.append(details);
  return card;
}
