// Status: one row per service, in plain words, from /api/health.
import { $, el, seconds, time } from "./ui.js";

const root = $("#view-status [data-out]");
const STATE = { operational: "Working", degraded: "Partly working", down: "Not working", disabled: "Off" };
const SERVICE = new Map([
  ["gateway", ["Website and API", "Receives every request and applies the request limits."]],
  ["knowledge", ["Source library", "The checked passages that answers come from."]],
  ["corpus", ["Full-text library", "Complete text of more RBI documents, searched with the checked passages when it is loaded."]],
  ["retrieval", ["Search", "Finds the passages for a test question."]],
  ["agents", ["Drafting and checking", "Drafts a test answer and checks every point in it."]],
  ["generation", ["AI-written answers", "Optional, and off by design. Answers are put together from the sources."]],
  ["quota", ["Free question limit", "Counts free questions. If it can't, asking pauses."]],
  ["database", ["Database", "Stores masked questions, ratings and usage counts."]],
  ["feedback", ["Ratings and dashboard", "Saves ratings and adds up the dashboard figures."]],
  ["voice", ["Voice", "Uses your browser's own speech recognition."]],
]);

export async function show() {
  root.replaceChildren(el("p", { role: "status", text: "Running the checks" }));
  let h;
  // A failing health check still answers with details, so its status code is not treated as an error.
  try { h = await (await fetch("/api/health", { headers: { accept: "application/json" } })).json(); if (!Array.isArray(h.services)) throw new Error("not health"); }
  catch {
    root.replaceChildren(el("p", { class: "none", role: "alert", text: "Couldn't reach the service" }), el("p", { class: "muted", text: "Check your connection, then run the checks again." }), again());
    return;
  }
  const l = h.last24h || {}, order = [...SERVICE.keys()], at = (s) => (order.indexOf(s.id) + order.length + 1) % (order.length + 1);
  root.replaceChildren(
    el("div", { class: "row spread" },
      el("p", { class: "none", role: "status", "data-overall": h.status, text: h.status === "operational" ? "Everything is working" : h.status === "degraded" ? "Some parts aren't working" : "The service isn't working" }), again()),
    el("p", { class: "muted", text: `Checked at ${time(h.checkedAt)}.${l.requests != null ? ` In the last 24 hours: ${l.requests.toLocaleString("en-IN")} requests, ${l.errors || 0} errors, and an average response of ${seconds(l.avgMs || 0)}. This includes our own checks.` : ""}` }),
    el("ul", { class: "services" }, ...[...h.services].sort((a, b) => at(a) - at(b)).map((s) => {
      const [name, what] = SERVICE.get(s.id) || [s.name, ""];
      return el("li", { "data-service": s.id }, el("div", {}, el("h2", { text: name }), el("p", { class: "muted small", text: what })),
        el("p", { class: `state ${s.status}`, text: STATE[s.status] || s.status }),
        el("details", {}, el("summary", { text: "Technical detail" }), el("p", { class: "small", text: `${s.name}: ${s.detail}${s.status === "disabled" ? "" : ` (${s.ms} ms)`}` })));
    })));
}
const again = () => el("button", { type: "button", class: "btn", text: "Run the checks again", onclick: async () => { await show(); root.querySelector("button")?.focus(); } });
