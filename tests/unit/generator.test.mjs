// Live-generation maker, tested with a mock Anthropic client only (no network, no spend). Live
// generation is OFF in production; these tests prove the request shape, the error mapping, and that
// the checker still gates generated claims.
import "../helpers/quiet.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { KB } from "../../src/generated/kb-index.js";
import { loadConfig } from "../../src/config.js";
import { makeGeneratorService, GenerationError, ANSWER_SCHEMA, SYSTEM_PROMPT } from "../../src/services/generator.js";
import { buildBus } from "../../src/services/index.js";
import { runAnswerWorkflow } from "../../src/services/orchestrator.js";

const env = { ANTHROPIC_API_KEY: "test-key-not-real" };
const cfg = loadConfig({ GENERATION_ENABLED: "true", ANTHROPIC_API_KEY: "x" });
const trace = { traceId: "c".repeat(32), spanId: "d".repeat(16) };
const goldIdx = KB.chunks.findIndex((c) => c.docId === "rbi-gold-silver-collateral-2025" && c.lines.some((l) => /85 per cent/.test(l)));
const ranked = [{ idx: goldIdx, score: 0.9, coverage: 1 }];

function mockClient(respond) {
  const calls = [];
  return { calls, factory: async () => ({ beta: { messages: { create: async (params) => { calls.push(params); return respond(params); } } } }) };
}
const reply = (claims, extra = {}) => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ claims }) }], usage: { input_tokens: 900, output_tokens: 120 }, ...extra });

test("generator: request uses the configured model, adaptive thinking, structured output, caps and fallbacks", async () => {
  const m = mockClient(() => reply([]));
  const g = makeGeneratorService(KB, env, cfg, { clientFactory: m.factory });
  assert.equal(g.enabled(), true);
  await g.generate({ question: "gold loan LTV", ranked });
  const p = m.calls[0];
  assert.equal(p.model, "claude-opus-5-5");
  assert.equal(p.max_tokens, cfg.maxOutputTokens);
  assert.deepEqual(p.thinking, { type: "adaptive" });
  assert.equal(p.output_config.format.type, "json_schema");
  assert.deepEqual(p.output_config.format.schema, ANSWER_SCHEMA);
  assert.ok(p.betas.includes("server-side-fallback-2026-07-01"));
  assert.equal(p.fallbacks, "default");
  assert.equal(p.temperature, undefined, "no sampling params (rejected by current models)");
  assert.equal(p.system, SYSTEM_PROMPT);
  assert.ok(p.messages[0].content.length <= cfg.maxContextChars + 500, "context is capped");
});

test("generator: claims citing unknown passages are dropped; usage is reported", async () => {
  const m = mockClient((p) => {
    const id = Number(/\[(\d+)\]/.exec(p.messages[0].content)[1]);
    return reply([{ text: "For loans up to ₹2.5 lakh the LTV can be 85 per cent.", passage: id }, { text: "Invented", passage: 99 }]);
  });
  const out = await makeGeneratorService(KB, env, cfg, { clientFactory: m.factory }).generate({ question: "gold loan LTV", ranked });
  assert.equal(out.bullets.length, 1);
  assert.equal(out.bullets[0].chunkIdx, goldIdx);
  assert.deepEqual(out.usage, { input_tokens: 900, output_tokens: 120 });
});

test("generator: maps refusal, truncation, overload, auth and bad JSON to GenerationError", async () => {
  const cases = [
    [() => reply([], { stop_reason: "refusal" }), "refusal"],
    [() => reply([], { stop_reason: "max_tokens" }), "truncated"],
    [() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "not json" }] }), "bad_output"],
    [() => { throw Object.assign(new Error("overloaded"), { status: 529 }); }, "model_busy"],
    [() => { throw Object.assign(new Error("nope"), { status: 401 }); }, "model_auth"],
  ];
  for (const [respond, code] of cases) {
    const g = makeGeneratorService(KB, env, cfg, { clientFactory: mockClient(respond).factory });
    await assert.rejects(g.generate({ question: "q", ranked }), (e) => e instanceof GenerationError && e.code === code, code);
  }
});

test("workflow (generative): checker rejects a generated claim with a number not in the source", async () => {
  const m = mockClient((p) => {
    const id = Number(/\[(\d+)\]/.exec(p.messages[0].content)[1]);
    return reply([{ text: "The maximum LTV for gold loans is 95 per cent.", passage: id }]);
  });
  const bus = buildBus({ kb: KB, env, cfg, trace, generatorOptions: { clientFactory: m.factory } });
  const a = await runAnswerWorkflow({ bus, kb: KB, cfg, role: "public", q: "What is the maximum LTV for a gold loan?" });
  const text = a.sections.flatMap((s) => s.bullets.map((b) => b.text)).join(" ");
  assert.doesNotMatch(text, /95 per cent/, "hallucinated number never reaches the visitor");
  assert.ok(m.calls.length >= 1);
});

test("workflow (generative): model outage falls back to the extractive answer with a notice", async () => {
  const m = mockClient(() => { throw Object.assign(new Error("down"), { status: 503 }); });
  const bus = buildBus({ kb: KB, env, cfg, trace, generatorOptions: { clientFactory: m.factory } });
  const a = await runAnswerWorkflow({ bus, kb: KB, cfg, role: "public", q: "When does a term loan become an NPA?" });
  assert.equal(a.status, "answered");
  assert.equal(a.mode, "extractive");
  assert.ok(a.notices.some((n) => /Live generation was unavailable/.test(n)));
});

test("generator is not registered when generation is disabled or the daily cap is exhausted", () => {
  assert.equal(buildBus({ kb: KB, env, cfg: loadConfig({}), trace }).has("generator"), false);
  assert.equal(buildBus({ kb: KB, env, cfg, trace, allowGeneration: false }).has("generator"), false);
  assert.equal(makeGeneratorService(KB, {}, cfg).enabled(), false, "no key → disabled");
});
