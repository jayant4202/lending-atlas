# Version history

Detailed notes per release: what shipped, why, how it was verified, what was optimised and how to roll it back. The short form is in [CHANGELOG.md](../CHANGELOG.md).

## Release index

| Version | Date | Theme | Portfolio version that links it |
|---|---|---|---|
| [1.0.0](#100--first-release) | 2026-12-15 | First release: cited answers, no guessing | 1.10.0 |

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
