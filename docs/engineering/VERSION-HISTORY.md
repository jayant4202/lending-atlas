# Version history

Detailed notes per release: what shipped, why, how it was verified, what was optimised and how to roll it back. The short form is in [CHANGELOG.md](../../CHANGELOG.md).

## Release index

| Version | Date | Theme | Portfolio version that links it |
|---|---|---|---|
| [1.1.0](#110--redesign-and-verified-only-citations) | 2026-12-16 | Redesign; verified-only citations; one question a week | 1.10.1 |
| 1.0.1 | 2026-12-15 | Deploy fix: real D1 `database_id` (see CHANGELOG) | 1.10.0 |
| [1.0.0](#100--first-release) | 2026-12-15 | First release: cited answers, no guessing | 1.10.0 |

## 1.1.0 — Redesign and verified-only citations

**Goal.** Act on the owner's 18-point review of 1.0: a leaner, branded UI that leads with the assistant; an easier way to learn the product; a status page and charts people can read at a glance; and a stricter trust rule — only verified sources may be cited.

### What shipped

- **Layout:** Home = assistant + dashboard glance (questions, answer rate, p95 latency, documents; questions per day, documents by product). Ask = assistant only (the same assistant moves between the two, so a question in progress is kept). Tabs: Home, Ask, Dashboard, Sources, Status, How it works, How to use. Brand link goes Home.
- **Look:** teal/indigo on navy brand, animated SVG background (rails, packets, bank / card / UPI / ₹ / ledger / shield nodes, an AI core) that pauses for reduced motion and hidden tabs; Dark / Light / System theme menu with keyboard support.
- **How it works:** seven stages (plan, policy, retrieve, rerank, gate, make, check) you can select, or play in sequence.
- **How to use:** a five-step interactive guide with the live limits.
- **Status matrix:** every service with status, latency and key metrics, grouped; summary cards on top; focusable, scrollable region.
- **Charts:** a seven-slot categorical palette validated for colourblind separation in both modes (`validate_palette.js`), captions under every chart, value labels and table views; status colours stay reserved.
- **Sources:** each card links to the publication on rbi.org.in, opening in a new tab.
- **Footer:** About, Disclaimer, Privacy, Licence and Version history pages, same tab; no portfolio link; no build line.
- **Verified-only citations:** `KB_MIN_EVIDENCE=sourced` at build and `CITE_MIN_EVIDENCE=sourced` in the checker (rule 4: `below_evidence_floor`). Public sections below the floor are dropped and documents left empty excluded; internal role-gated content is exempt. KB `15727a3435a6`: 12 documents, 63 chunks.
- **Usage:** one free question per visitor per 7 days (`QUESTIONS_PER_SESSION=1`, in `wrangler.jsonc`); copy adapts to the number.
- **Docs:** `docs/product/` and `docs/engineering/`, with a `docs/README.md` index.

### Trade-off the owner should know

Ten documents are no longer cited: five RBI overviews (KFS 2024, EMI reset 2023, forex cards/LRS, Integrated Ombudsman 2021, the 2025 consolidation summary) and five editorial explainers (LOS/LMS/ledger, refunds and reversals, fraud monitoring, integrations/SDKs, credit-products playbook). Questions on those topics now get a clear "not covered by verified sources". Verifying them against primary text is the top item in ROADMAP → Next (ISSUES #9).

### Verification

Full results: [TESTING.md → v1.1.0](TESTING.md#v110-2026-12-16-pre-release-local). Summary: eval 25/25 (recall@4 1.0, MRR 1.0, faithfulness 1.0, leaks 0); unit 63/63; e2e 113 passed, 2 skipped by design (23 tests × 5 profiles; a double run passed 226/226), axe clean in dark and light; Lighthouse performance 1.0 on Home, Dashboard and How to use. **Not verified:** CI security gates on GitHub, production deploy, smoke and live suite.

### Optimised (measured)

| What | Before (1.0.1) | After (1.1.0) |
|---|---|---|
| Lighthouse performance, Dashboard | 0.94 | 1.0 (CLS 0) |
| Lighthouse performance, Home / How to use | 1.0 (Ask) / 1.0 | 1.0 / 1.0 (CLS 0.031 / 0.014) |
| Client JS + CSS + HTML, gzip | 22.9 KB | 32.5 KB (+9.6 KB for the background, How it works, guide, theme menu and matrix; still no third-party requests) |
| Knowledge index | 114 chunks | 63 chunks (unverified text no longer shipped to the Worker) |
| Golden-set MRR | 0.925 | 1.0 |
| Answer race | Native submit possible before JS | Impossible: Ask enabled only once the handler is attached |
| Dead code removed | — | About tab, evidence legend and badges, banner, portfolio link and build line; `kb_sections_by_evidence` chart dropped from the defaults |

### Rollback

Return to **1.0.1** (commit `3fab651`): Cloudflare → Workers & Pages → lending-atlas → Deployments → the 1.0.1 version → **Rollback**, then revert the 1.1.0 commit in GitHub Desktop so the next build doesn't redeploy it ([ROLLBACK.md](ROLLBACK.md) §2).

- **What comes back:** the 1.0 UI, 10 questions per session, and all 22 documents including the uncertain ones (the build floor is in code, so the old build restores them).
- **Lighter options first:** to restore 10 questions only, set `QUESTIONS_PER_SESSION=10` (config, no code rollback). To restore unverified documents only, set `KB_MIN_EVIDENCE=uncertain` in the build environment (the checker floor still blocks citing them, so this alone is not enough — it is a full rollback decision).
- **Not undone:** D1 data (passes, logs, feedback) — no migration in this release, so nothing to reverse. Secrets and dashboard settings are unchanged.
- **Linked system:** the portfolio 1.10.1 copy says "one free question" and links `docs/product/` and `docs/engineering/` paths. If Lending Atlas goes back to 1.0.1, roll the portfolio back to **1.10.0** too, or its copy and doc links will be wrong.

## 1.0.0 — First release

**Goal.** Give PMs, engineers, BAs, data analysts and ops managers in Indian lending and payments a way to get a cited, unambiguous answer about RBI rules and lending infrastructure in seconds, with a clear "not in the knowledge base" instead of a guess.

### What shipped

- **Ask** (typed or voice), with structured answers per sub-question: numbered citations, hover/focus previews, evidence labels, confidence, sources, related reading and the workflow trace.
- **Agentic maker–checker workflow:** planner → policy → hybrid retriever → reranker → no-guess gate → maker (extractive; generator built but off) → checker → presenter, on a traced service bus.
- **Knowledge base:** 22 documents (11 RBI directions and circulars verified against RBI's text, 5 overviews, 5 explainers, 1 restricted demo), 114 chunks, KB version `f38f940995e5`.
- **Dashboard** with KPIs and charts, a custom chart and KPI builder, and PDF export. **Sources**, **Status**, **How to use** and **About** (privacy, licence, disclaimer).
- **Weekly pass** (one 30-minute, 10-question session per visitor per week), fail-closed limits, idempotent retries, PII masking and encryption, RBAC, strict security headers, tracing and 30-day logs.
- **Release pipeline:** pre-commit hook, CI gates on every branch, Workers Builds deploy, post-deploy smoke and live suite, daily smoke.

### Verification

Full results: [TESTING.md → v1.0.0](TESTING.md#v100-2026-12-15-pre-release-local). Summary: eval 25/25 (recall@4 1.0, faithfulness 1.0, leaks 0); unit and integration 61/61; e2e 88 passed and 2 skipped by design across 5 browser profiles with axe; Lighthouse 0.94–1.0. **Not yet verified:** CI security gates (gitleaks, npm audit, Semgrep) on GitHub, production deploy, smoke and live suite, and live generation (mocked only).

### Optimised (measured)

| What | Before | After |
|---|---|---|
| Local Worker under the e2e suite | Rebuild loop; most requests > 20 s, 90 tests mostly timing out | One build; POST /api/ask in about 40 ms; full suite in about 20 s |
| Answer cost | n/a (new) | 0 model tokens per answer (extractive); edge cache for repeats |
| Page weight | n/a | About 35 KB transferred, no third-party requests |
| Evidence integrity | Labels checked for presence only | References and evidence ceilings enforced at build; 3 sections fixed |

### Rollback

First release, so there's no earlier version to return to. If 1.0.0 misbehaves in production: set `QUESTIONS_PER_DAY_GLOBAL=0` (pauses questions; Sources, Status and How to use keep working), or remove the custom domain to take it offline. On the portfolio side, roll back to portfolio **1.9.0** (Cloudflare Pages → Deployments) to remove the Lending Atlas cards and case study; the two sites roll back independently. Side effects: D1 data (passes, logs, feedback) stays until purged. See [ROLLBACK.md](ROLLBACK.md).
