# Decisions

Architecture decision records, short form. Each says what was decided, why, what it costs, and when to revisit it.

## D1. Extractive answers first; live generation built but off
**Decision.** The default maker quotes verbatim source sentences, with no model call. An LLM maker (Claude Opus 5.5) is implemented behind `GENERATION_ENABLED`, which is off.
**Why.** The brief asks for answers "without ambiguity and hallucination" and for live generation to stay off for now. Verbatim extraction can't invent a number, costs nothing, and answers in about 2 ms.
**Cost.** Answers read as cited excerpts rather than fluent prose. Multi-step synthesis ("compare X and Y") is limited to placing sections side by side.
**Revisit** when the owner approves spend. The checker already verifies generated claims (claim support plus number grounding), so enabling it is a configuration change.

## D2. Maker–checker with a deterministic checker
**Decision.** Every draft passes a verifier agent that checks each bullet: its citation was retrieved, the role may read it, the text matches (verbatim, or claim support plus numbers for generated text), the evidence label holds, and the bullet is relevant. Verdict: approve, revise (one loop, configurable) or reject.
**Why.** "No guessing" needs to be enforced in code, not asked for in a prompt. A deterministic checker is cheap, testable and can't be talked round.
**Cost.** It can drop a correct paraphrase. That's acceptable: a refusal with sources beats a wrong answer.

## D3. Build-time index; no vector database or embedding API
**Decision.** `scripts/build-kb.mjs` compiles chunks, BM25 postings and hashed character n-gram vectors into a JS module bundled with the Worker.
**Why.** Zero runtime dependencies, zero cost, deterministic results, no cold queries, and the KB is versioned with the code (rollback restores both).
**Cost.** Hashed vectors capture spelling and morphology, not deep semantics. The ontology (acronyms, synonyms) and reranker compensate, and the golden set measures it (recall@4 = 1.0). The approach works up to roughly 5–10k chunks.
**Revisit** past about 2,000 chunks or when semantic misses show up in "not in KB" logs: move to Workers AI embeddings plus Vectorize, keeping BM25 in the hybrid.

## D4. Hybrid retrieval with RRF, then a heuristic reranker
**Decision.** BM25 and vector results are fused with reciprocal rank fusion (k = 60), then reranked on concept coverage (0.5), fused retrieval score (0.25), heading match (0.12), exact phrase match (0.08) and product match (0.05).
**Why.** BM25 nails exact terms (paragraph numbers, "LTV", "₹2.5 lakh"); vectors catch phrasing. RRF needs no score calibration. Coverage doubles as the no-guess signal.
**Revisit** with a cross-encoder reranker when generation is enabled and latency budget allows.

## D5. Services on a bus inside one Worker
**Decision.** Services are plain objects with JSON contracts, called through a bus with spans and timeouts. They run in-process today; any can move to its own Worker via a service binding of the same name.
**Why.** Microservice boundaries, tracing and failure isolation, without paying network hops or deploy complexity on day one.
**Cost.** One deploy unit. A bad service release redeploys everything (mitigated by rollback in seconds).

## D6. Weekly pass on two pseudonyms, failing closed
**Decision.** One 30-minute session per visitor per 7 days (one question since 1.1.0, 10 before; `QUESTIONS_PER_SESSION`), enforced on an HMAC cookie *and* an HMAC IP pseudonym. If D1 is down or `VISITOR_HASH_KEY` is missing in production, questions pause.
**Why.** The brief: "not more than once in a week". Two subjects stop the cookie-clearing bypass. Failing closed protects cost once generation is on.
**Cost.** Visitors behind a shared IP (offices, carrier NAT) share a pass. Documented in ISSUES; a later release could relax the IP subject to a higher limit.

## D7. Store masked questions, encrypt the original
**Decision.** PII is masked before any processing; the masked text is stored for analytics; the original is stored only as an AES-256-GCM token with a rotatable keyring.
**Why.** CLAUDE.md rule 8. Failure analysis needs the question text, but not anyone's PAN.

## D8. Evidence labels as data, validated at build
**Decision.** Each document and section carries `sourced` or `uncertain`; sourced sections must cite paragraphs; sections can't out-rank their document. The build fails otherwise.
**Why.** CLAUDE.md rule 11, enforced in code.

## D9. No front-end framework or third-party scripts
**Decision.** Plain HTML, CSS and JS; hand-written charts.
**Why.** A strict CSP (`default-src 'self'`), about 35 KB transferred, Lighthouse 0.94–1.0, no supply chain in the browser.
**Cost.** Hand-rolled chart code to maintain (about 300 lines, tested in e2e).

## D10. Dashboard customisation stored in the browser
**Decision.** Custom charts and KPIs live in `localStorage`; datasets come from `/api/metrics`.
**Why.** No accounts in the prototype, so no server-side profile. Nothing personal is stored.
**Revisit** with accounts (roadmap *Later*).

## D11. Only verified sources are cited (1.1.0, 2026-12-16)

**Context.** The owner asked that only verified sources be cited. In 1.0, overviews and explainers were cited with an "uncertain" badge.
**Decision.** Two floors in code: the build drops public sections below `KB_MIN_EVIDENCE` (default `sourced`), and the checker refuses any public passage below `CITE_MIN_EVIDENCE` (default `sourced`). Internal, role-gated content is exempt. Evidence badges are removed from the UI because every citation is verified.
**Trade-off.** Ten documents stop being cited until verified (ISSUES #9); those questions get "not covered by verified sources". Accepted: a clear "not covered" is better than a citation to an unverified summary.

