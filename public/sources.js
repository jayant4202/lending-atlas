// Sources: search first, filters behind a button. Search, filters and page live in the address (#sources?q=…),
// so a filtered list can be shared, reloaded and returned to.
import { $, api, day, el, errorCard, icon, label, out, plural, STATUS, TYPE } from "./ui.js";

const FILTERS = [["issuer", "Publisher"], ["entity", "Institution"], ["product", "Product"], ["type", "Document type"], ["status", "Status"], ["year", "Year"]];
const KNOWN = ["q", "page", ...FILTERS.map(([k]) => k)];
const root = $("#view-sources [data-out]");
let seq = 0, timer = 0, built = false;

const params = () => { const p = new URLSearchParams(location.hash.split("?")[1] || ""); for (const k of [...p.keys()]) if (!KNOWN.includes(k)) p.delete(k); return p; };
const human = (k, v) => {
  if (k === "type") return label(TYPE, v);
  if (k === "status") return label(STATUS, v);
  if (/^(hfc|upi)$/.test(v)) return v.toUpperCase();
  return (v[0].toUpperCase() + v.slice(1)).replace(/-/g, " ").replace(/\bppi\b/i, "PPI").replace(/\bMsme\b/, "MSME").replace(/^Upi\b/, "UPI").replace(/^Non bank/, "Non-bank");
};
function put(changes) {
  const p = params();
  p.delete("page");
  for (const [k, v] of Object.entries(changes)) { if (v) p.set(k, v); else p.delete(k); }
  history.replaceState(null, "", `#sources${p.size ? `?${p}` : ""}`);
  load();
}

const q = el("input", { type: "search", id: "source-q", placeholder: "Title, product or topic", maxlength: 100, autocomplete: "off" });
const filters = el("div", { class: "filters", id: "filters", hidden: true });
const toggle = el("button", { type: "button", class: "btn", "aria-expanded": "false", "aria-controls": "filters", onclick: () => setOpen(filters.hidden) }, icon("filter"), "Filter");
const count = el("p", { class: "muted small", role: "status" }), list = el("ul", { class: "docs" });
const pager = el("nav", { class: "row pager", "aria-label": "Pages of sources", hidden: true });
function setOpen(open) { filters.hidden = !open; toggle.setAttribute("aria-expanded", String(open)); }

function build() {
  built = true;
  q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => put({ q: q.value.trim() }), 250); });
  root.append(el("form", { class: "find", role: "search", onsubmit: (e) => { e.preventDefault(); clearTimeout(timer); put({ q: q.value.trim() }); } },
    el("label", { class: "sr", for: "source-q", text: "Search sources" }), el("div", { class: "field" }, icon("search"), q), toggle), filters, count, list, pager);
}
/** Called whenever the screen opens, also from a link with filters in it. */
export function show() {
  if (!built) build();
  const p = params();
  q.value = p.get("q") || "";
  if (FILTERS.some(([k]) => p.has(k))) setOpen(true);
  return load();
}
async function load() {
  const n = ++seq, p = params();
  if (!list.children.length) count.textContent = "Loading sources";
  try {
    const r = await api(`/api/sources${p.size ? `?${p}` : ""}`);
    if (n === seq) draw(r);
  } catch (e) { if (n === seq) { count.textContent = ""; pager.hidden = true; list.replaceChildren(el("li", { class: "wide" }, errorCard(e, load))); } }
}
function draw(r) {
  const focused = document.activeElement?.name;
  filters.replaceChildren(...FILTERS.filter(([k]) => r.filters[k] || (r.facets[k] || []).length > 1).map(([k, text]) => {
    const cur = r.filters[k] || "", have = r.facets[k] || [];
    const s = el("select", { name: k, onchange: () => put({ [k]: s.value }) }, el("option", { value: "", text: "All" }),
      cur && !have.some((o) => o.value === cur) && el("option", { value: cur, text: human(k, cur) }), ...have.map((o) => el("option", { value: o.value, text: `${human(k, o.value)} (${o.count})` })));
    s.value = cur;
    return el("label", {}, text, s);
  }), Object.keys(r.filters).some((k) => k !== "q" && r.filters[k]) ? el("button", { type: "button", class: "btn", text: "Clear filters", onclick: () => { put(Object.fromEntries(FILTERS.map(([k]) => [k, ""]))); toggle.focus(); } }) : "");
  if (focused) filters.querySelector(`[name="${CSS.escape(focused)}"]`)?.focus();
  count.textContent = r.total ? `${plural(r.total, "source")}${r.pages > 1 ? `, page ${r.page} of ${r.pages}` : ""}` : "No sources match. Try fewer words or clear a filter.";
  list.replaceChildren(...r.docs.map((d) => el("li", { class: "doc" },
    el("h2", {}, out(d.url, d.short || d.title)),
    el("p", { class: "muted small", text: [d.issuer, label(TYPE, d.docType)].join(", ") }),
    el("p", { class: d.status === "in-force" ? "muted small" : "warn small", text: `${label(STATUS, d.status)}${d.withdrawnOn ? ` on ${day(d.withdrawnOn)}` : ""}. ${d.issued ? `Issued ${day(d.issued)}, checked` : "Checked"} ${day(d.lastVerified)}.` }))));
  pager.hidden = r.pages <= 1;
  const go = (page) => { const p = params(); p.set("page", page); history.pushState(null, "", `#sources?${p}`); load(); scrollTo(0, 0); };
  pager.replaceChildren(el("button", { type: "button", class: "btn", text: "Previous", disabled: r.page <= 1, onclick: () => go(r.page - 1) }), el("button", { type: "button", class: "btn", text: "Next", disabled: r.page >= r.pages, onclick: () => go(r.page + 1) }));
}
