# Lending Atlas

**An AI co-pilot for teams building lending and payments products at Indian banks, NBFCs and fintechs.**

Lending Atlas answers questions from product managers, engineers, business and data analysts, and operations and compliance teams about RBI rules on digital lending, gold loans, cards, prepaid instruments, credit lines on UPI, IRAC and provisioning, co-lending, payment aggregators, authentication and failed-transaction TATs. Every point in an answer is quoted from a source and cited to its paragraph: a human-verified curated layer, plus (since 1.2.0) a full-text corpus of 1,780 RBI Master Directions, Master Circulars, amendments and notifications quoted word for word and labelled as automated. Evidence levels are enforced in code. **If the verified sources don't cover a question, it says so instead of guessing.**

- **Live demo:** https://lending-atlas.apps.jayantgoswami.com (one free question per visitor per week)
- **Case study:** https://jayantgoswami.com/case-studies/lending-atlas
- **Status:** v1.2.0, prototype. Live AI generation is built but **off**. Answers are assembled from verbatim source sentences, so they cost nothing and cannot hallucinate.

## What it does

| Feature | How |
|---|---|
| Ask by typing or voice | Text box, or the browser's own speech recognition (`en-IN`), with a listening animation; no audio reaches the server |
| Chats | The Ask tab keeps several chats in your browser: follow up in plain words ("what about NBFCs?"), rename, delete, return later with context. Follow-ups steer retrieval only, so they never add claims |
| Question meter | "Questions asked X · Y left this week" under each question box |
| Grounded, structured answers | Bulleted points per sub-question, each with a numbered citation and a source-match label; only verified sources are cited |
| Citations UX | Hover or focus a citation to see document, section, paragraph reference, issue date and verification date; click to open the source |
| No-guess boundaries | Out-of-scope, low-confidence, advice-seeking and injection attempts get a clear "won't guess" answer with the nearest sources |
| Home | The assistant plus a glance at the dashboard (four KPIs, two charts) |
| Dashboard | Multi-coloured KPI tiles and charts with plain-language captions: usage, answer rate, "not covered" rate, feedback, latency, offline eval, KB coverage. Build your own charts and KPIs; export to PDF |
| Sources | Curated and corpus documents in one list: search plus filters for organisation, institution type, credit product, document type, status and year; each card opens the publisher's page |
| Status | A services × status / metrics matrix, including a canary question through the full maker–checker workflow |
| How it works, How to use | A selectable, playable view of the answer workflow; a five-step interactive guide |
| Footer pages | About, Disclaimer, Privacy, Licence and Version history, each in the same tab |
| Theme | Dark, Light or System from a menu; an animated payments-and-AI background that pauses for reduced motion |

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

| Metric | v1.0.0 |
|---|---|
| Retrieval recall@4 | 100% |
| Retrieval MRR | 0.925 |
| Answer accuracy | 100% |
| No-answer accuracy | 100% |
| Faithfulness (every point traceable to a source sentence) | 100% |
| Restricted-document leaks | 0 |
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

63 unit, integration and service tests. 115 end-to-end tests across Chromium, Firefox, WebKit, mobile Chrome and mobile Safari, with axe accessibility checks. Lighthouse budgets. Results per release: [docs/engineering/TESTING.md](docs/engineering/TESTING.md).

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
