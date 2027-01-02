// One turn of a chat: the question, the checked answer and the passage behind every point.
// Wide screens show the passage beside the answer; narrower ones open it in place, under its point.
import { $, el, icon, wide, api, out, day, STATUS, label, seconds } from "./ui.js";

const MATCH = {
  high: ["Strong match", ""],
  medium: ["Partial match", "The sources cover some of what you asked. Check each point against its source."],
  low: ["Weak match", "These are the closest passages, and they may not answer your question."],
};
// Said by reason code, so the wording stays the same everywhere. Unknown codes fall back to the API's own message.
const NONE = {
  not_in_kb: ["The sources don't cover this.", "Nothing in them is close enough to answer from, so this isn't a guess. Try the name of the product or rule."],
  low_confidence: ["The sources don't cover this well enough.", "They have related material, but not enough for a reliable answer, so this isn't a guess."],
  out_of_scope: ["The sources don't cover this.", "Lending Atlas answers from RBI rules on loans, cards and payments."],
  advice: ["Lending Atlas doesn't recommend products.", "It explains the rules and doesn't give financial advice. Ask about the rule instead, for example “What rules apply to credit card closure?”"],
  unsafe_input: ["This can't be answered.", "Ask a question about loans, cards or payments."],
};
const RETRY = / Try the name of the product or rule\.$/; // no use to someone who has to wait for the next question
const STEP = {
  "query.analyze": "Hid personal details and worked out what you asked", "corpus.search": "Searched the full-text library", "policy.allowedAccess": "Left out documents that aren't public",
  "retrieval.search": "Searched the sources", "rerank.rerank": "Ranked the closest passages", "composer.compose": "Drafted points from those passages",
  "generator.generate": "Drafted points with an AI model", "verifier.check": "Checked every point against its source", "cache.hit": "Reused an answer that was already checked", "gateway.cache.hit": "Reused an answer that was already checked",
};
// The server's notices use engineering words; visitors see one term for the documents.
const plain = (t) => t.replace(/full source corpus/g, "full-text sources").replace(/knowledge base/g, "set of sources");
const paras = (c) => (c.paras ? c.paras.replace(/, paras? /g, ", ").replace(/^p/, "P") : `Source ${c.n}`);

// The API lists points in the source's order. One leads only when it is clearly the closest to the question. If the
// question holds a figure, or the points are cases of one rule with different figures, all stay equal: leading with
// one could mislead.
const words = (s) => new Set(s.toLowerCase().replace(/[^a-z0-9% ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !/^(the|what|when|does|for|and|can|its|are|has|from|become|becomes|must|that|with)$/.test(w)).map((w) => w.replace(/s$/, "")));
const shared = (a, b) => [...a].filter((w) => b.has(w)).length;
const figures = (s) => (s.match(/\d[\d.,]*/g) || []).sort().join();
export function arrange({ question, bullets }) {
  if (bullets.length < 2) return { lead: bullets[0] || null, rest: [] };
  const q = words(question), score = bullets.map((b) => shared(q, words(b.text))), top = Math.max(...score), at = score.indexOf(top);
  const sameRule = (x, y) => { if (!figures(x) || !figures(y) || figures(x) === figures(y)) return false; const a = words(x), b = words(y); return shared(a, b) / Math.min(a.size, b.size) > 0.6; };
  const equal = /\d/.test(question) || score.filter((s) => s === top).length > 1 || bullets.some((b, i) => i !== at && sameRule(b.text, bullets[at].text));
  return equal ? { lead: null, rest: bullets } : { lead: bullets[at], rest: bullets.filter((_, i) => i !== at) };
}

// ---------- the source behind a point ----------
let seq = 0;
const opened = new Map(); // button -> { row, panel }
const reader = () => $("#reader");

function sourcePanel(a, c, hit) {
  const cited = [...new Set(a.sections.flatMap((s) => s.bullets).filter((b) => b.cite.includes(c.n)).map((b) => b.text))];
  // The preview holds the passage's first lines. It is left out when a cited point already shows them.
  const lines = cited.some((t) => c.snippet?.includes(t)) || !c.snippet ? cited : [c.snippet, ...cited];
  const others = lines.filter((t) => t !== hit), list = el("ul", {}, ...others.map((t) => el("li", { text: t })));
  return el("section", { class: "source", id: `source-${++seq}`, tabindex: "-1", "aria-label": `Source: ${c.short}` },
    el("h3", { text: c.section }),
    el("p", { class: "meta", text: [c.title, paras(c)].join(", ") }),
    hit && el("p", { class: "hit" }, el("mark", { text: hit })),
    others.length > 0 && (hit ? el("details", { open: wide.matches }, el("summary", { text: "More from this passage" }), list) : list),
    el("p", { class: c.status === "in-force" ? "meta" : "meta wd", text: `${label(STATUS, c.status)}${c.withdrawnOn ? ` on ${day(c.withdrawnOn)}` : ""}. Issued ${day(c.issued)}, checked ${day(c.lastVerified)}.` }),
    el("p", { class: "meta", text: c.corpus ? "Quoted word for word from the source." : "Restated from the source and checked against it." }),
    out(c.url, null, "btn"));
}
function close(btn, focus) {
  const o = opened.get(btn);
  if (!o) return;
  opened.delete(btn);
  o.panel.remove();
  o.row.classList.remove("on");
  btn.setAttribute("aria-expanded", "false");
  btn.removeAttribute("aria-controls");
  if (focus) btn.focus();
}
function open(btn, row, panel) {
  if (wide.matches) for (const b of [...opened.keys()]) close(b);
  opened.set(btn, { row, panel });
  row.classList.add("on");
  btn.setAttribute("aria-expanded", "true");
  btn.setAttribute("aria-controls", panel.id);
  if (wide.matches) { reader().replaceChildren(panel); reader().scrollTop = 0; } else row.append(panel);
}
// Turning a tablet moves the open passage to where that width shows it.
wide.addEventListener("change", () => {
  const last = [...opened].at(-1);
  for (const [b] of opened) close(b);
  hint();
  if (last) open(last[0], last[1].row, last[1].panel);
});
export function hint() { reader().replaceChildren(el("p", { class: "source empty", text: "Choose a paragraph in the answer to read its source here." })); }

function point(a, b, lead, no) {
  const row = el("li", { class: lead ? "pt lead" : "pt" }, el("p", { text: b.text }));
  if (b.evidence === "uncertain") row.firstChild.append(el("span", { class: "warn small", text: " Not checked line by line." }));
  const cites = el("div", { class: "cites" });
  for (const n of b.cite) {
    const c = a.citations.find((x) => x.n === n);
    if (!c) continue;
    const btn = el("button", { type: "button", class: "btn cite", "aria-expanded": "false" }, paras(c), icon("down"), el("span", { class: "sr", text: `, show the source${no ? ` of point ${no}` : ""}: ${c.short}` }));
    btn.addEventListener("click", (e) => {
      if (opened.has(btn) && !wide.matches) return close(btn);
      if (!opened.has(btn)) {
        const panel = sourcePanel(a, c, b.text);
        panel.addEventListener("keydown", (k) => { if (k.key === "Escape") { if (wide.matches) btn.focus(); else close(btn, true); } });
        open(btn, row, panel);
      }
      if (wide.matches && e.isTrusted && e.detail === 0) opened.get(btn).panel.focus(); // opened from the keyboard, not by the page itself: go to it, Escape comes back
    });
    cites.append(btn);
  }
  row.append(cites);
  return row;
}
/** On wide screens the newest answer opens with its source beside it. */
export function showFirstSource(node, a) {
  if (!wide.matches) return;
  for (const [b] of opened) close(b);
  hint();
  if (!a.citations.length) return;
  const lead = $(".pt.lead .cite", node);
  // Several cases of one rule: show the passage, but don't point at a case.
  if (lead) lead.click(); else reader().replaceChildren(sourcePanel(a, a.citations[0], null));
  reader().scrollTop = 0;
}

/** What a screen reader hears when an answer arrives: how good the match is and any warning first, then every point. */
export function spoken(a) {
  if (a.status === "no_answer") return `Not covered. ${(NONE[a.reason] || NONE.not_in_kb).join(" ")}${a.uncounted ? " This one didn't use up your free question." : ""}`;
  const parts = a.sections.map((s) => (s.status !== "answered" ? `${s.question}: not covered.` : [(MATCH[s.confidence?.label] || MATCH.medium).join(". "), s.bullets.length > 1 ? `${s.bullets.length} points.` : "", ...s.bullets.map((b) => b.text)].filter(Boolean).join(" ")));
  return ["Answer ready.", ...(a.notices || []).map(plain), ...parts].join(" ");
}

// ---------- the answer ----------
export function answerNode(a) {
  try { return build(a); } catch { return el("article", { class: "answer", tabindex: "-1", "aria-label": "Answer" }, el("p", { class: "muted", text: "This saved answer can't be shown. Ask the question again." })); }
}
function build(a) {
  const card = el("article", { class: "answer", tabindex: "-1", "aria-label": "Answer", "data-status": a.status });
  if (a.contextUsed) card.append(el("p", { class: "muted small", text: "Read together with your earlier question." }));
  for (const n of a.notices || []) card.append(el("p", { class: "warn", role: "note", text: plain(n) }));
  if (a.status === "no_answer") {
    const [title, text] = Object.hasOwn(NONE, a.reason ?? "") ? NONE[a.reason] : ["The sources don't cover this.", plain(a.message || "")];
    card.append(el("p", { class: "none", text: title }), el("p", { class: "muted", text: a.noneLeft ? text.replace(RETRY, "") : text }));
    if (a.uncounted) card.append(el("p", { class: "small", text: "This one didn't use up your free question." }));
  } else {
    for (const s of a.sections) {
      if (a.sections.length > 1) card.append(el("h3", { class: "part", text: s.question }));
      if (s.status !== "answered") { card.append(el("p", { class: "none", text: (NONE[s.reason] || NONE.not_in_kb)[0] })); continue; }
      const { lead, rest } = arrange(s), [match, meaning] = MATCH[s.confidence?.label] || MATCH.medium;
      const names = [...new Set(a.citations.filter((c) => s.bullets.some((b) => b.cite.includes(c.n))).map((c) => c.short))].join(" and ");
      const weak = s.confidence?.label === "low";
      const fit = el("p", { class: weak ? "match warn" : "match muted" }, el("strong", { text: `${match}. ` }), `${meaning}${meaning ? " " : ""}From ${names}.`);
      const points = el("ol", { class: weak ? "pts weak" : "pts" }, lead && point(a, lead, true, rest.length && 1), ...rest.map((b, i) => point(a, b, false, rest.length + Boolean(lead) > 1 && i + 1 + Boolean(lead))));
      card.append(...[fit, !lead && el("p", { class: "cases", text: "This rule has several parts. Find the one that fits your case." }), points].filter(Boolean));
    }
  }
  if (a.terms?.length) card.append(el("p", { class: "muted small", text: `Short forms: ${a.terms.map((t) => `${t.short} is ${t.long}`).join("; ")}.` }));
  if (a.mode === "generative") card.append(el("p", { class: "muted small", text: "Written by an AI model from the cited sources, then checked against them." }));
  if (a.status === "no_answer" && a.related?.length) {
    card.append(el("h3", { class: "part", text: "Closest sources" }), el("ul", { class: "near" }, ...a.related.map((r) => el("li", {}, out(r.url, r.section), el("span", { class: "muted small", text: r.short })))));
  }
  card.append(feedback(a.traceId));
  const steps = [...new Set((a.steps || []).filter((s) => s.step !== "search" || s.agent !== "corpus" || a.corpusUsed).map((s) => STEP[`${s.agent}.${s.step}`] || STEP[s.step]).filter(Boolean))];
  if (steps.length) card.append(el("details", { class: "made" }, el("summary", { text: "How this answer was made" }), el("ol", {}, ...steps.map((t) => el("li", { text: t }))), el("p", { class: "muted small", text: `It took ${seconds(a.latencyMs || 0)}.` })));
  return card;
}

function feedback(traceId) {
  const msg = el("p", { class: "muted small", role: "status" });
  const reason = el("select", { "aria-label": "What was wrong?", hidden: true }, el("option", { value: "", text: "What was wrong?" }),
    ...[["wrong", "Wrong"], ["incomplete", "Incomplete"], ["outdated", "Out of date"], ["irrelevant", "Not relevant"], ["unclear", "Unclear"], ["other", "Something else"]].map(([v, t]) => el("option", { value: v, text: t })));
  const send = async (rating, why) => {
    up.setAttribute("aria-pressed", String(rating === "up"));
    down.setAttribute("aria-pressed", String(rating === "down"));
    try {
      await api("/api/feedback", { method: "POST", body: { traceId, rating, reason: why || null } });
      msg.textContent = rating === "up" || why ? "Thanks, noted." : "";
    } catch (e) { msg.textContent = e.message; }
  };
  const up = el("button", { type: "button", class: "btn", "aria-pressed": "false", text: "This helped", onclick: () => { reason.hidden = true; send("up"); } });
  const down = el("button", { type: "button", class: "btn", "aria-pressed": "false", text: "Something's wrong", onclick: () => { reason.hidden = false; reason.focus(); send("down"); } });
  reason.addEventListener("change", () => { if (reason.value) send("down", reason.value); });
  return el("div", { class: "rate", role: "group", "aria-label": "Rate this answer" }, up, down, reason, msg);
}
