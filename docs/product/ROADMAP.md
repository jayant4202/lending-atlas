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
| Speed | Average answer time, visitors only | 2.6 s live (tests included, December 2026) | < 2 s end to end |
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
| **1.2.0 ready (2026-12-16):** full-text RBI corpus (1,780 documents, 21,115 distinct passages, free-plan load in 3 daily runs), chats with follow-ups on Ask, Sources facets, question meter, mic animation, 8-hue charts with trends, proprietary licence, fixes for the failed 1.1.0 smoke and CI | Owner's 14-point review |
| **1.2.1 ready (2026-12-16):** fixes the failed 1.2.0 live suite (copy-bound selectors, ambiguous label), stops Cloudflare injecting its analytics beacon, runs the live suite before release, and replaces the background with quiet edge rails that speed up while answering | 1.2.0 smoke run 49779686979; owner feedback on the background |
| **1.2.1 shipped (2026-12-16)**, production smoke and live suite green. **1.2.2 ready (2026-12-21):** fixes the four CodeQL code-scanning alerts (ReDoS in log redaction, dynamic tab-loader lookup, two parser sanitisation regexes) with no behaviour change | GitHub code scanning on the 1.2.1 push |
| **2.0.0 ready (2026-12-26):** redesign around asking and checking an answer, follow-ups in the same chat, sources that open in place, dashboard that counts visitors only, and three corrected claims | Owner's redesign brief; audit of 1.2.3 |
| **2.1.0 ready (2026-12-27):** only the points that answer the question, an exact-answer release gate, dashboard in the menu with key figures and charts, version number only in the footer | Owner's review of 2.0.0 |
| **2.2.0 ready (2027-01-02):** security fixes, everyday wording and Hindi in English letters understood, refusals not counted, keyboard and screen-reader fixes, all from a security review and seven personas | Owner's request for security and persona testing |
| **Owner decision:** raise `QUESTIONS_PER_SESSION` from 1 to 3 so visitors can use follow-ups. Free, because answers are assembled without a model | Follow-ups are the main addition in 2.0.0, and one question a week hides them (ISSUES #19) |
| **1.2.2 shipped (2026-12-21)**: CodeQL 0 open alerts. **1.2.3 ready (2026-12-21):** closes the six Cloudflare vulnerability-scan issues; probes now get a 315-byte 404 instead of the home page, and unknown API routes cost no D1 rows | Cloudflare Workers Issues |
| **Owner action (optional, free):** a WAF custom rule on the jayantgoswami.com zone blocking `/.env`, `/.git`, `*.php`, `/wp-`, `/actuator` stops probes before they count against the Worker's 100,000 free requests a day (the workers.dev address is outside the zone) | Probe volume is about 100 a day today, so not urgent |
| **Owner action:** add "Require code scanning results" (CodeQL, high or higher) to the default-branch ruleset, so a new alert blocks the merge like the other gates | Code scanning runs today but does not block |
| **Owner actions for 1.2.0:** move `VISITOR_HASH_KEY` and `PII_KEYRING` from build variables to runtime secrets; push; load the production corpus (SETUP → Source corpus) | Production smoke stays red until the secrets are runtime secrets |

## 4. Next: v1.3 "Wider and sharper" (January 2027)

| Enhancement | Value |
|---|---|
| **NPCI circulars and publications** (UPI, IMPS, NACH, RuPay, BBPS, AePS): PDF text pipeline, page-level references, same verbatim rule. npci.org.in refuses automated requests (403), so it needs an agreed approach: an owner-run fetch from a browser session, a mirror NPCI permits, or a manual upload | Owner request in the 1.2 review; payments coverage |
| RBI Master Circulars index, draft directions and publications (reports, FAQs) in the corpus; scheduled monthly corpus refresh with a change report | Complete "all topics" coverage; stays current |
| Corpus answer evaluation: a 40-question golden set over the corpus, with per-entity checks (NBFC vs bank vs UCB) | Measure the new layer the way the curated one is measured |
| Atomic idempotency reservation for concurrent duplicate POSTs (ISSUES #12) | Two simultaneous identical requests cost one question |
| **Verify the 10 excluded documents** (5 RBI overviews, 5 infrastructure explainers) against primary sources so they can be cited again (ISSUES #9) | Restores coverage of KFS, forex cards, ombudsman, EMI reset, LOS/LMS and refunds without weakening the verified-only rule |
| **Wordings still missed** (ISSUES #26): days beyond a limit, ranges, weight to amount, medium enterprises, in-force status of current rules | The gaps personas and unseen questions still show |
| A session with two or three real people: one branch employee, one person with a gold loan, one screen-reader user | Personas played by AI can't replace people |
| A fresh set of unseen questions every release, and wordings from real "not covered" questions (ISSUES #25) | The honest measure of how well answers generalise |
| Golden set to 60+ cases, including penal charges, refunds, reconciliation, forex cards and KFS | Measure what we claim to cover |
| KB additions: KYC Master Direction, NBFC scale-based regulation, card tokenisation, recovery agents, BBPS | Coverage asked for in the brief ("advisories etc.") |
| Weekly failure review dashboard: top unanswered and 👎 questions, retrieval vs answer split | Close the loop faster |
| Relax the IP subject for shared networks (ISSUES #2) | Fewer false "already used" |

## 5. Later: v1.4+ "Generative and extensible" (Q1–Q2 2027)

| Initiative | Notes |
|---|---|
| Enable live generation (owner approval, spend controls, Turnstile, live run recorded) | Fluent synthesis while the checker still verifies every claim |
| Custom knowledge bases: upload your own policies (private, per workspace) | Brief: "custom knowledge base integrations" |
| API docs and developer guidelines from technology and fintech companies (issuer-neutral `issuer` field and facets are already in place) | Owner direction in the 1.2 review |
| Server-side chat history for signed-in users (today chats live in the browser only) | Continue on another device |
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
| Off-topic questions can get a weak answer; SARFAESI is called out of scope (ISSUES #20, #21) | S3 |
| Linear chunk scan in retrieval; move to postings-only candidate generation past 1,000 chunks | Debt |
| Concurrent duplicate POSTs with one idempotency key both run (ISSUES #12) | S3 |
| Corpus titles come from the RBI index, which can differ slightly from the page heading (VERIFICATION 1.2.0) | S3 |
| Follow-ups over long chains carry earlier wording forward (`contextQuery` grows to 2 × `MAX_QUERY_CHARS`, then is trimmed) | Debt |

## 8. Risks and dependencies

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| KB goes stale as RBI amends directions | High | Wrong answers | Monthly review, 120-day stale warnings, `last_verified` shown on every citation |
| Visitors treat answers as legal advice | Medium | Reputational | Disclaimer page in every footer, advice refusals, every source opens on rbi.org.in |
| One question a week is too few to judge the product | Medium | Fewer return visits | Example questions and How it works explain it without spending the question; follow-ups need a higher limit (ISSUES #19); `QUESTIONS_PER_SESSION` is config |
| Live generation enabled without a live test | Low | Cost or quality surprise | Enablement checklist in SETUP, mocked tests, daily cap |
| Bot Fight Mode blocks legitimate visitors or CI | Medium | Broken demo | Smoke via workers.dev, VPN test in the launch checklist |
| Shared-IP visitors blocked by the weekly pass | Medium | Lost demo views | ISSUES #2, v1.1 |
| D1 outage | Low | Questions paused (fail closed) | Clear message; Status page; reads keep working |
| Corpus passage is verbatim but the wrong one for the question | Medium | Misleading answer | Entity preference, focus terms for follow-ups, checker, notice on every corpus answer, paragraph link; corpus golden set (Next) |
| D1 free-plan write limit during corpus loads | High on first load | Load stops for the day | Loader reads D1's own 24-hour write count, keeps 15,000 rows for the app and loads whole documents newest first; each passage stored once; withdrawn text not stored; 4 daily runs on the free plan. Paid plans are not used: if a limit is hit, the workflow is optimised instead. (was: Workers Paid removes it |
| RBI changes its page layout | Medium | Parse failures | Build reports failures and fails nothing silently; parser unit tests on saved markup |

## 9. Not doing (and why)

- **Personalised financial or legal advice:** out of scope and risky; the assistant declines.
- **Scraping into the curated KB:** curated documents stay human-verified. Since 1.2.0 the crawler feeds a separate **corpus** layer that is quoted word for word and labelled `automated-verbatim` on every answer, so the two evidence levels never mix.
- **Unlimited free use:** the brief limits each visitor to once a week; that also bounds cost.
