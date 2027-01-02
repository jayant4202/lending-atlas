# Lending Atlas

**An AI co-pilot for teams building lending and payments products at Indian banks, NBFCs and fintechs.**

Lending Atlas answers questions from product managers, engineers, business and data analysts, and operations and compliance teams about RBI rules on digital lending, gold loans, cards, prepaid instruments, credit lines on UPI, IRAC and provisioning, co-lending, payment aggregators, authentication and failed-transaction TATs. Every point in an answer is cited to its paragraph in a source that was checked against RBI's published text. A larger full-text library of 1,780 RBI documents is built but not loaded in production yet. Evidence levels are enforced in code. **If the verified sources don't cover a question, it says so instead of guessing.**

- **Live demo:** https://lending-atlas.apps.jayantgoswami.com (one free question per visitor per week)
- **Case study:** https://jayantgoswami.com/case-studies/lending-atlas
- **Status:** v2.2.0, prototype. Live AI generation is built but **off**. Answers are assembled from sentences in the sources, so they cost nothing and add no claims of their own.

## What it does

| Feature | How |
|---|---|
| Ask by typing or voice | Text box, or the browser's own speech recognition (`en-IN`), with a listening animation; no audio reaches the server |
| Follow-ups and chats | The question box stays under the answer, so the next question continues the same chat ("what about NBFCs?"). Chats are kept in your browser and can be renamed, deleted or reopened. Follow-ups steer retrieval only, so they never add claims |
| Grounded, structured answers | Bulleted points per sub-question, each with a numbered citation and a source-match label; only verified sources are cited |
| Checking a source | Each point has a button that opens the exact source text beside it, with the cited sentence highlighted, its status and dates, and a link to the publisher. Works by tap, mouse and keyboard |
| Only the answer | Each sentence is tested against the question, so other cases and amounts are left out |
| No-guess boundaries | Out-of-scope, low-confidence, advice-seeking and injection attempts get a clear "won't guess" answer with the nearest sources |
| Sources | Search first, filters behind a button, both kept in the address |
| How it works | How to use it, then each step from question to answer |
| Dashboard | Key figures and charts: answer quality from the release tests, visitors' questions (our own tests are left out), and source coverage. Add your own charts and figures; export to PDF |
| Status | Every service in plain words, including a test question through the full maker–checker workflow |
| Footer pages | Sources, Status, Disclaimer, Privacy, Licence, and the version number |
| Theme | Dark (default), Light or System from a menu |

## Architecture in one picture

```
Browser (static UI, CSP self-only)
   │  HTTPS, traceparent
   ▼
API gateway Worker ── routing, security headers, tracing, rate limit, weekly pass, idempotency, cache, logging
   │  service bus (JSON contracts, spans, timeouts)
   ▼
Orchestrator: planner (query) → policy (RBAC) → corpus agent (D1 FTS5) → retriever (BM25 + vectors + FTS, RRF) → reranker
              → no-guess gate → maker (composer | generator*) → checker (verifier) → presenter
   │
   ├── Knowledge index (compiled at build time from kb/*.md: chunks, BM25 postings, hashed vectors)
   └── D1: request_log · query_log (masked + AES-GCM) · feedback · usage_pass · idempotency · counter
           corpus_doc · corpus_text · corpus_fts · corpus_term (full-text source corpus)
                                                                   * generator is off by default
```

Details: [docs/engineering/ARCHITECTURE.md](docs/engineering/ARCHITECTURE.md) and [docs/engineering/](docs/engineering/README.md).

## Quality, measured

The golden set (25 questions, including 5 that must be refused) runs on every build, and the build fails if quality drops:

| Metric | v2.2.0 |
|---|---|
| Retrieval recall@4 | 100% |
| Retrieval MRR | 0.972 |
| Answer accuracy | 100% |
| No-answer accuracy | 100% |
| Faithfulness (every point traceable to a source sentence) | 100% |
| Restricted-document leaks | 0 |
| Exactly the right points, 191 further questions | 98% (63% at first attempt on 19 unseen ones) |
| Uncovered questions refused, of 51 | 100% |
| Answer latency in-process (p95) | about 2 ms |

How prompts and answers are scored: [docs/product/PROMPT-EVALUATION.md](docs/product/PROMPT-EVALUATION.md).

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```

Open http://localhost:8787. Full setup, every configuration variable and the secrets commands: [docs/engineering/SETUP.md](docs/engineering/SETUP.md).

## Tests

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
npm run lighthouse
```

85 unit, integration and service tests. 58 end-to-end tests on six profiles (Chromium, Firefox, WebKit, tablet, mobile Chrome and mobile Safari), with axe accessibility checks in both themes and ten screen sizes. Lighthouse budgets. Results per release: [docs/engineering/TESTING.md](docs/engineering/TESTING.md).

## Documentation

| For | Read |
|---|---|
| Everyone | [CHANGELOG](CHANGELOG.md) · [ROADMAP](docs/product/ROADMAP.md) · [VERSION-HISTORY](docs/engineering/VERSION-HISTORY.md) · [ISSUES](docs/engineering/ISSUES.md) |
| Product managers | [docs/product/](docs/product/README.md): user journeys, PRDs, prompt and answer evaluation, KB governance, metrics |
| Engineers | [docs/engineering/](docs/engineering/README.md): services, agentic workflows, retrieval, security layers, error handling, test evidence |
| Operators | [SETUP](docs/engineering/SETUP.md) · [OPERATIONS](docs/engineering/OPERATIONS.md) · [OBSERVABILITY](docs/engineering/OBSERVABILITY.md) · [ROLLBACK](docs/engineering/ROLLBACK.md) |
| Data | [DATA-DICTIONARY](docs/engineering/DATA-DICTIONARY.md) · [KNOWLEDGE-BASE](docs/product/KNOWLEDGE-BASE.md) · [VERIFICATION](docs/engineering/VERIFICATION.md) |
| Security and privacy | [SECURITY](SECURITY.md) · [PRIVACY](PRIVACY.md) · [SOURCES](SOURCES.md) |

## Disclaimer and licence

Information only. It isn't legal, regulatory, compliance or financial advice, and the knowledge base is a point-in-time snapshot. Always verify at the cited source. Lending Atlas isn't affiliated with or endorsed by the Reserve Bank of India.

Code: **proprietary, all rights reserved.** It is not free software and may not be copied, modified, distributed or used without the creator's explicit written, paid permission. See [LICENSE](LICENSE). Regulatory text is quoted from public RBI publications for reference. See [SOURCES.md](SOURCES.md).
