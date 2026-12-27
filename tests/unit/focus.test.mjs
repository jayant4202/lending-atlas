// The answer test (services/focus.js) and the exact-answer release gate, against the real compiled knowledge base.
import "../helpers/quiet.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { KB } from "../../src/generated/kb-index.js";
import { EVAL } from "../../src/generated/eval.js";
import { loadConfig } from "../../src/config.js";
import { sharedServices } from "../../src/services/index.js";
import { amountsIn, bandOf, makeFocus } from "../../src/services/focus.js";
import { buildBus } from "../../src/services/index.js";
import { runAnswerWorkflow } from "../../src/services/orchestrator.js";

const focus = makeFocus(KB.ontology), cfg = loadConfig({});
const find = (part) => { for (const [idx, c] of KB.chunks.entries()) { const li = c.lines.findIndex((l) => l.includes(part)); if (li >= 0) return { idx, li, line: c.lines[li], heading: c.heading, doc: KB.docs.find((d) => d.id === c.docId) }; } throw new Error(part); };
const judge = (q, part) => focus.judge(focus.question(q), find(part));
const ask = (q, context = []) => runAnswerWorkflow({ bus: buildBus({ kb: KB, cfg, trace: { traceId: "a".repeat(32), spanId: "b".repeat(16) } }), kb: KB, cfg, role: "public", q, context });
const shown = (a) => a.sections.flatMap((s) => s.bullets.map((b) => b.text));

test("focus: amounts and bands are read from the text", () => {
  assert.deepEqual(amountsIn("a loan of ₹3 lakh").map((a) => a.n), [300000]);
  assert.deepEqual(amountsIn("Rs 4,00,000").map((a) => a.n), [400000]);
  assert.deepEqual(amountsIn("overdue for 90 days in 2025"), []);
  assert.deepEqual(bandOf("The maximum LTV is 80 per cent where the total consumption loan amount is above ₹2.5 lakh and up to ₹5 lakh."), { over: 250000, upTo: 500000 });
  assert.equal(bandOf("Penal charges must not be capitalised."), null);
});
test("focus: a neighbouring case, another band, another subject and a missing figure are all turned down, with the reason", () => {
  assert.equal(judge("When does a term loan become an NPA?", "A term loan becomes an NPA").ok, true);
  assert.equal(judge("When does a term loan become an NPA?", "A bill purchased").reason, "other_case");
  assert.equal(judge("What is the maximum LTV for a gold loan of ₹3 lakh?", "maximum LTV is 75 per cent").reason, "other_amount");
  assert.equal(judge("What is the foreclosure charge on a personal loan?", "Penal charges must not be capitalised").reason, "not_asked");
  assert.equal(judge("How many days does a gold bullet loan run?", "They apply to commercial banks").ok, false);
});
test("checker: rejects a true sentence about another case on its own, whoever drafted it", () => {
  const svc = sharedServices(KB), sub = svc.query.analyze({ q: "When does a term loan become an NPA?", maxChars: 400, maxSubQuestions: 3 }).subQueries[0], b = find("A credit card account becomes an NPA");
  for (const mode of ["extractive", "generative"]) {
    const r = svc.verifier.check({ sub, bullets: [{ text: b.line, chunkIdx: b.idx, lineIdx: b.li }], retrievedIdx: [b.idx], role: "public", mode });
    assert.equal(r.approved.length, 0);
    assert.equal(r.rejected[0].reason, "other_case");
  }
});
test("checker: a generated claim can't mix numbers from two rules or drop a 'not'", () => {
  const svc = sharedServices(KB), sub = svc.query.analyze({ q: "What is the maximum LTV for gold loans?", maxChars: 400, maxSubQuestions: 3 }).subQueries[0], g = find("maximum LTV is 75 per cent");
  const check = (text, at, s = sub) => svc.verifier.check({ sub: s, bullets: [{ text, chunkIdx: at.idx, lineIdx: -1 }], retrievedIdx: [at.idx], role: "public", mode: "generative" }).rejected[0]?.reason;
  assert.equal(check("The maximum LTV is 85 per cent where the total consumption loan amount is above ₹5 lakh and up to ₹75 lakh, or 80 per cent.", g), "unsupported_claim");
  const p = find("must not be capitalised"), ps = svc.query.analyze({ q: "Can penal charges be capitalised?", maxChars: 400, maxSubQuestions: 3 }).subQueries[0];
  assert.equal(check(p.line.replace("must not be", "must be"), p, ps), "meaning_reversed");
});
test("workflow: one point for one case, a follow-up keeps the subject, a near miss is refused", async () => {
  const q = "What is the maximum LTV for a gold loan of ₹3 lakh?";
  assert.match(shown(await ask(q)).join("|"), /^[^|]*80 per cent[^|]*$/);
  assert.match(shown(await ask("And above 5 lakh?", [{ q }])).join("|"), /^[^|]*75 per cent[^|]*$/);
  for (const near of ["What is the maximum LTV for a home loan?", "What is the SARFAESI auction notice period?"]) assert.equal((await ask(near)).status, "no_answer", near);
});
test("release gate: exact answers, on-point sentences and refusals are measured", () => {
  const m = EVAL.metrics;
  assert.ok(m.exactCases >= 136 && m.exactRate >= 0.95 && m.pointPrecision >= 0.95);
  assert.equal(m.refusalAccuracy, 1);
});
