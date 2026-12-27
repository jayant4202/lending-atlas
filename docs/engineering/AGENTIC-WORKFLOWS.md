# Agentic workflows

The answer path is an orchestrated workflow of narrow agents (`src/services/orchestrator.js`). Each agent does one job behind a JSON contract; the orchestrator owns control flow, so behaviour is deterministic, traceable and testable. The core pattern is **maker–checker**: one agent drafts, an independent agent verifies, and nothing reaches the visitor without the checker's approval.

## The workflow

```
question
  │
  ▼
Planner (query) ── injection with no domain terms? ──► refuse "unsafe_input"
  │             ── advice?    ──► refuse "advice" (pointer to the rules)
  │  splits into ≤ 3 sub-questions, masks PII, expands terms
  ▼  for each sub-question:
Policy ─► allowed access levels for the role (server-decided; public by default)
  ▼
Retriever ─► BM25 top-k + vector top-k over allowed chunks ─► RRF fusion
  ▼
Reranker ─► concept coverage, fused score, heading, exact phrase and product match
  ▼
No-guess gate ─► no candidate                      → no_answer "not_in_kb"
              ─► no domain terms and coverage < .75 → no_answer "out_of_scope"
              ─► score < MIN_CONFIDENCE (0.35)      → no_answer "low_confidence"
  ▼  answer test per sentence (focus.js): none pass → no_answer "not_in_kb"
Maker ─► generator (if enabled, under cap) ── fails ─► composer + notice
      └► composer: verbatim source sentences, one citation each
  ▼
Checker (verifier) per bullet:
   citation in the retrieved set? role may read it? text verbatim (extractive) or
   supported ≥ MIN_CLAIM_SUPPORT with every number present in the source (generative)?
   evidence label carried? passes the answer test again?
  ▼ verdict
approve ─► presenter      revise ─► composer redraft excluding rejected lines ─► checker (≤ 1 loop)
                          reject ─► no_answer "low_confidence"
  ▼
Presenter ─► sections, numbered citations, overall evidence (weakest cited), confidence label,
             notices (PII masked, uncertain sources, time-sensitive, generation fallback), steps
```

## Agent roles

| Agent | Kind | Why it is separate |
|---|---|---|
| Planner | Rules + ontology | Stops injection and advice before retrieval; splitting multi-part questions keeps each answer section grounded |
| Policy | Rules | RBAC must be decided once, on the server, and enforced twice (retrieval pre-filter and checker) |
| Retriever, Reranker | Search | Swappable (Vectorize, cross-encoder) without touching the answer logic |
| No-guess gate | Rules | The single place the "say so instead of guessing" threshold lives; tuned by config and measured by the eval |
| Maker | Extractive or LLM | Can be swapped or run in parallel without changing the checker |
| Checker | Rules | It re-reads the source, so a persuasive draft can't pass on style. For relevance it reruns the same answer test as the maker, so a gap in that test's vocabulary affects both; the exact-answer gate is the independent check |

## The optional LLM maker

`src/services/generator.js` (off by default). One call per sub-question to `claude-opus-5-5` with:

- A frozen system prompt (cacheable): answer only from numbered passages, cite each claim, return `[]` if the passages don't answer.
- Structured output (`output_config.format` JSON schema: `bullets[{text, passage}]`) and `effort: "low"`, adaptive thinking, `max_tokens` = `MAX_OUTPUT_TOKENS`.
- Server-side refusal fallbacks (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`), with `stop_reason` checked before reading content.
- Evidence capped at `MAX_CONTEXT_CHARS`; the visitor's (masked) question goes last, in the user turn.

The checker then treats generated bullets more strictly than extractive ones: claim support against the cited passage plus number grounding. Any failure falls back to the extractive answer, which costs nothing.

## Token minimisation

Extractive mode uses zero model tokens. With generation on: only reranked passages are sent (not the top-k), capped by characters; one call per sub-question; revisions use the free extractive maker; public answers are edge-cached by KB version.

## Health canary

`/api/health` runs a fixed question through the full workflow and reports the retriever and agents as down if the expected source isn't retrieved or the checker doesn't approve. The Status tab shows it.
