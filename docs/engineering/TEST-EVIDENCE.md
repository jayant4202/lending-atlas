# Test evidence

Each engineering claim, the test that proves it, and the latest result. Full catalogue and per-release results: [TESTING.md](TESTING.md).

| Claim | Proven by | v1.0.0 |
|---|---|---|
| Answers never contain text that isn't in a source (extractive) | `agents.test.mjs` › composer emits only verbatim source sentences; eval faithfulness | Pass; faithfulness 1.0 |
| The checker rejects unretrieved citations, restricted content, paraphrase and invented numbers | `agents.test.mjs` › verifier; `generator.test.mjs` › checker rejects a generated number not in the source | Pass |
| No guessing: off-topic, advice, injection, restricted and missing facts are refused | `agents.test.mjs` › no-guess boundary; golden set (5 refusal cases); e2e no-answer and advice tests | Pass; no-answer accuracy 1.0 |
| Restricted documents never leak to the public role | `agents.test.mjs` › RBAC pre-filter; `gateway.test.mjs` › kb lists only public docs, internal role only with token; eval leaks; e2e Sources; smoke | Pass; leaks 0 |
| Retrieval finds the right source | Golden set recall@4 and MRR | 1.0 / 0.925 |
| Evidence labels are enforced in code | `ingest.test.mjs`; build validation | Pass |
| Weekly pass: once per 7 days, 1 question by default (10 when configured), 30 minutes, cookie and IP | `data.test.mjs` › quota; `gateway.test.mjs` › weekly pass; e2e weekly-limit message | Pass |
| Fail closed when limits can't be checked | `gateway.test.mjs` › 503 when DB down; production without key; `data.test.mjs` › fail-closed | Pass |
| Retries aren't charged twice | `gateway.test.mjs` › Idempotency-Key replay; e2e retry reuses the key | Pass |
| PII is masked and stored questions are encrypted | `lib.test.mjs` › pii masking, AES-GCM round trip and tamper detection; `gateway.test.mjs` › logs masked question | Pass |
| Security headers on every response | `lib.test.mjs` › http; `gateway.test.mjs`; e2e headers on the real Worker; smoke | Pass |
| Every response is traceable | `gateway.test.mjs` › trace id; `lib.test.mjs` › traceparent | Pass |
| A failing service gives a clear, named error | `agents.test.mjs` › bus `ServiceError`; `gateway.test.mjs` › 503 names the service; e2e outage test | Pass |
| Generation errors fall back to extractive, and the generator is off unless enabled and under the cap | `generator.test.mjs` | Pass (mocked client only) |
| UI works across browsers and phones, accessibly | e2e: 5 profiles with axe | 88 passed, 2 skipped by design, 0 axe violations |
| Pages are fast and light | Lighthouse | 0.94–1.0; about 35 KB |
| Production runs the pushed commit | `smoke.yml` | Not yet run (not deployed) |
| Live generation quality and cost | Live run per SETUP.md | **Not yet run: launch risk** |
