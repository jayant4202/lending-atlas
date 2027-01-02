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

## D12. Asking is the home screen, and a follow-up needs no extra step (2.0.0, 2026-12-26)
**Decision.** One question box for the whole product. After an answer it stays under it and continues the same chat. "New chat" is optional.
**Why.** The owner asked for follow-ups without selecting a new question. Two boxes on Home and Ask lost typed text and split the history.
**Cost.** Each follow-up uses a free question, so the weekly limit of one hides the feature (ISSUES #19).

## D13. The source opens on the page (2.0.0)
**Decision.** Each point has a paragraph button. The source opens beside the answer from 992 px, and under its point below that. The cited sentence comes first and is highlighted.
**Why.** Checking an answer is the product. Hover doesn't exist on a phone, and leaving the site loses the answer. Three directions were scored; the owner combined the best two.
**Alternatives.** A popover (not usable by touch) and a bottom sheet (covers the point being checked).

## D14. Test traffic is labelled, not blocked or deleted (2.0.0)
**Decision.** Our tests send `x-traffic: test`. The label is stored and read only by the dashboard. Rows with no label are left out of usage figures.
**Why.** The figures must describe visitors. The header is public knowledge, so it can't be allowed to change limits or logging. A secret would add something to rotate and protect for no gain.
**Trade-off.** Someone could leave their own questions out of the figures. That affects nothing else.

## D15. The interface describes only what is live (2.0.0)
**Decision.** Counts and names come from `/api/sources` and `/api/health`, not from fixed text.
**Why.** The full-text library was described before it was loaded. The text now changes by itself when it is.

## D16. A still bookshelf as the visual anchor (2.0.0, superseded by D19)
**Decision.** The shelf is drawn from the live source list, and a withdrawn document leans. No moving background, one colour per chart, colour only for meaning.
**Why.** It belongs to the subject, carries real information and doesn't compete with the question box. It shares the portfolio's type, spacing and theme menu, but not its cricket ground. Supersedes the animated backgrounds of 1.1 and 1.2.

## D17. Screens load their own code (2.0.0)
**Decision.** Plain JavaScript modules, with Sources, Dashboard and Status imported when first opened.
**Why.** Keeps D9 (no framework) and sends less code to someone who only asks a question. No build step or dependency was added.

## D18. A sentence must answer the question, not just match it (2.1.0, 2026-12-27)
**Decision.** Rules compare case, amount and subject for every sentence, before and after drafting. If none pass, the question is refused.
**Why.** Three of four points shown in 2.0.0 were beside the question. A wrong point costs more trust than a refusal.
**Alternatives.** A language model as judge (paid, and generation is off) and a higher score threshold (removed right answers along with wrong ones).
**Trade-off.** Unusual wording can be refused. The vocabulary needs upkeep, measured with fresh questions each release.

## D19. Dashboard in the menu, version number only in the footer (2.1.0)
**Decision.** Menu: Ask, Dashboard, How it works. Footer: Sources, legal pages, Status and the version number. No About page, no Version history page, no shelf.
**Why.** The owner's review. The dashboard is a core feature, and the owner's other sites show only a version number. Release notes stay in the repository.
**Trade-off.** Sources is one step further away; every answer still opens its source directly.

## D20. Everyday wording is rewritten by rules, in the open (2.2.0, 2027-01-02)
**Decision.** Word lists turn short forms, slips and common Hindi words into the rulebook's words, and the page shows the question as it was read. Answers stay word for word from the library.
**Why.** Four of the seven personas were refused for how they wrote, not what they asked.
**Alternatives.** A language model to rephrase (paid, and generation is off).
**Trade-off.** The lists need upkeep, and unlisted wording is still refused.

## D21. A refusal doesn't use up the free question (2.2.0)
**Decision.** The first three refusals in a period are given back (`FREE_REFUSALS_PER_WINDOW`).
**Why.** With one question a week, a refusal ended the visit with nothing.
**Trade-off.** Up to three more requests per visitor. They cost nothing, and the per-minute and daily limits still apply.
