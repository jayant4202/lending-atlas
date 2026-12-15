# PRD: Live generation (built, off)

**Problem.** Extractive answers are exact but read as excerpts. Some questions need a short synthesis across passages.

**Decision for v1.0.0:** off, per the brief ("Keep live generation off for now, we will enable it later").

## Requirements (implemented)

| # | Requirement |
|---|---|
| R1 | LLM maker (Claude Opus 5.5) writes bullets only from numbered passages, citing each; structured JSON output |
| R2 | The checker verifies every generated claim: support against the cited passage and every number present in the source |
| R3 | Any failure (timeout, refusal, overload, malformed output) falls back to the extractive answer with a notice |
| R4 | Spend controls: input and context caps, `MAX_OUTPUT_TOKENS`, at most one call per sub-question, per-visitor weekly pass, `GENERATIONS_PER_DAY_GLOBAL` (fails closed to extractive), timeout, edge cache |
| R5 | Bot protection (Turnstile) required before enabling |
| R6 | Token usage logged per answer |

## Cost

About $0.025 per call, worst case about $0.075 per question and about $3.75–4 per day at defaults ([SECURITY.md](../../../SECURITY.md#spend-controls-live-generation)). Recommend a hard monthly limit at the provider.

## Launch criteria (not yet met)

Owner approval of spend; Turnstile on; golden set run live with faithfulness 1.0 and leaks 0; cost per answer measured; privacy notice updated. **Tested only with a mocked client so far: launch risk.**
