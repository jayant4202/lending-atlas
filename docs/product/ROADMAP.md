# Product roadmap

## 1. Vision and who it's for

**Every lending and payments team in India should be able to get a cited, unambiguous answer about the rules and systems they build on, in seconds, and know when there isn't one.**

| Persona | Job to be done | What "good" looks like |
|---|---|---|
| Product manager | Scope a credit-line-on-UPI launch or a gold-loan journey within the rules | Constraints with citations to paste into a PRD |
| Engineer | Build refunds, reversals, repayments or a lender integration correctly | The exact TAT, fund-flow rule or control, plus the system pattern |
| Business analyst | Write requirements and acceptance criteria | Unambiguous rule statements with paragraph references |
| Data analyst | Define NPA, SMA, DPD and provisioning metrics | Definitions and thresholds that match the directions |
| Operations manager | Handle failed transactions, grievances and gold release | Timelines and compensation amounts |

## 2. Outcomes and success metrics

| Outcome | Metric | v1.0 baseline | Target (v1.2) |
|---|---|---|---|
| Trustworthy answers | Faithfulness on the golden set | 1.0 | 1.0 (gate) |
| | 👎 with reason *wrong* | n/a (not live) | < 2% of answers |
| Useful coverage | Live answer rate (answered ÷ in-scope questions) | n/a | ≥ 80% |
| | "Not in KB" rate on in-scope questions | n/a | ≤ 15%, every gap triaged weekly |
| Retrieval quality | recall@4 / MRR on the golden set | 1.0 / 0.925 | ≥ 0.95 / ≥ 0.9 with 60+ cases |
| Speed | p95 answer latency | about 2 ms in-process | < 300 ms end to end |
| Cost | Cost per answer | $0 | ≤ $0.03 with generation on |

## 3. Now: v1.0.x "Live and verified" (December 2026)

| Item | Why |
|---|---|
| Deploy: D1 created, secrets set, Workers Builds connected, custom domain live | Not in production yet |
| CI green on GitHub (gitleaks, npm audit, Semgrep run for the first time) | Gates not yet proven on GitHub |
| Commit `package-lock.json` (ISSUES #6) | Reproducible installs |
| First production smoke and live suite; record in TESTING | "Done" means verified where it runs |
| Portfolio 1.10.0: Demos card, home card, case study | Visitors can find it |
| **1.1.0 shipped (2026-12-16):** redesign, home dashboard glance, How it works, interactive guide, status matrix, verified-only citations, one question per visitor per week, docs split into product and engineering | Owner feedback on 1.0 |
| Portfolio 1.10.1: positioned as an AI co-pilot; expected-impact case study | Clearer story for visitors |

## 4. Next: v1.1 "Sharper answers" (January 2027)

| Enhancement | Value |
|---|---|
| **Verify the 10 excluded documents** (5 RBI overviews, 5 infrastructure explainers) against primary sources so they can be cited again (ISSUES #9) | Restores coverage of KFS, forex cards, ombudsman, EMI reset, LOS/LMS and refunds without weakening the verified-only rule |
| Golden set to 60+ cases, including penal charges, refunds, reconciliation, forex cards and KFS | Measure what we claim to cover |
| Ontology: late payment ↔ penal charges, EMI delay, and other synonyms from "not in KB" logs (ISSUES #1) | Fewer low-confidence answers |
| KB additions: KYC Master Direction, NBFC scale-based regulation, card tokenisation, recovery agents, BBPS | Coverage asked for in the brief ("advisories etc.") |
| Weekly failure review dashboard: top unanswered and 👎 questions, retrieval vs answer split | Close the loop faster |
| Show public-only KB counts on the dashboard (ISSUES #3) | Consistency |
| Relax the IP subject for shared networks (ISSUES #2) | Fewer false "already used" |

## 5. Later: v1.2+ "Generative and extensible" (Q1–Q2 2027)

| Initiative | Notes |
|---|---|
| Enable live generation (owner approval, spend controls, Turnstile, live run recorded) | Fluent synthesis while the checker still verifies every claim |
| Custom knowledge bases: upload your own policies (private, per workspace) | Brief: "custom knowledge base integrations" |
| Workflows: guided checklists (launch a credit line on UPI, set up a co-lending arrangement) | Brief: "workflows" |
| Knowledge graph: entities (product, rule, threshold, system) and relations across documents | Brief: "knowledge graphs"; better multi-hop answers |
| Semantic embeddings (Workers AI + Vectorize) alongside BM25 | When the KB passes about 2,000 chunks |
| Accounts and roles, saved dashboards, team sharing | Unlocks internal-only content and server-side dashboards |
| Change alerts: notify when a cited direction is amended | Keeps teams current |

## 6. Enhancements backlog (unscheduled, ranked)

1. Compare mode: two products side by side (credit card vs credit line on UPI).
2. Copy as PRD snippet: answer plus citations in Markdown.
3. Hindi and regional-language questions.
4. CSV export of dashboard datasets.
5. Cross-encoder reranker (with generation on).

## 7. Bug fixes and technical debt

| Item | Severity |
|---|---|
| Late-payment question answered from the playbook, not the penal-charges circular (ISSUES #1; since 1.1.0 the playbook is excluded, so re-test) | S3 |
| Topics only covered by unverified documents answer "not covered" (ISSUES #9) | S3 |
| Lockfile missing (ISSUES #6) | S3 |
| Dashboard KB counts include the restricted document (ISSUES #3) | S3 |
| Linear chunk scan in retrieval; move to postings-only candidate generation past 1,000 chunks | Debt |

## 8. Risks and dependencies

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| KB goes stale as RBI amends directions | High | Wrong answers | Monthly review, 120-day stale warnings, `last_verified` shown on every citation |
| Visitors treat answers as legal advice | Medium | Reputational | Disclaimer page in every footer, advice refusals, every source opens on rbi.org.in |
| One question a week is too few to judge the product | Medium | Fewer return visits | Example questions, interactive guide and How it works explain it without spending the question; `QUESTIONS_PER_SESSION` is config |
| Live generation enabled without a live test | Low | Cost or quality surprise | Enablement checklist in SETUP, mocked tests, daily cap |
| Bot Fight Mode blocks legitimate visitors or CI | Medium | Broken demo | Smoke via workers.dev, VPN test in the launch checklist |
| Shared-IP visitors blocked by the weekly pass | Medium | Lost demo views | ISSUES #2, v1.1 |
| D1 outage | Low | Questions paused (fail closed) | Clear message; Status page; reads keep working |

## 9. Not doing (and why)

- **Personalised financial or legal advice:** out of scope and risky; the assistant declines.
- **Scraping RBI automatically into the KB:** every statement needs human verification and paragraph references; automation would undermine the evidence labels.
- **Unlimited free use:** the brief limits each visitor to once a week; that also bounds cost.
