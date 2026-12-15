# Lending Atlas

**Cited answers on Indian lending and payments rules, for the people who build lending and payments products.**

Lending Atlas is a retrieval-augmented (RAG) assistant for product managers, engineers, business analysts, data analysts and operations managers at Indian banks, NBFCs and fintechs. Ask about RBI rules on digital lending, gold loans, cards, prepaid instruments, credit lines on UPI, IRAC and provisioning, co-lending, payment aggregators, authentication and failed-transaction TATs. You can also ask about the infrastructure behind them: LOS, LMS, ledger and GL, refunds, reversals, duplicate payments, fraud monitoring, BRE and underwriting, vendor integrations and SDKs. Every point in an answer is cited to a source. **If the answer isn't in the knowledge base, it says so instead of guessing.**

- **Live demo:** https://lending-atlas.apps.jayantgoswami.com (one 30-minute, 10-question session per visitor per week)
- **Case study:** https://jayantgoswami.com/case-studies/lending-atlas
- **Status:** v1.0.0, prototype. Live AI generation is built but **off**. Answers are assembled from verbatim source sentences, so they cost nothing and cannot hallucinate.

## What it does

| Feature | How |
|---|---|
| Ask by typing or voice | Text box, or the browser's own speech recognition (`en-IN`); no audio reaches the server |
| Grounded, structured answers | Bulleted points per sub-question, each with a numbered citation, evidence label and confidence |
| Citations UX | Hover or focus a citation to see document, section, paragraph reference, issue date and verification date; click to open the source |
| No-guess boundaries | Out-of-scope, low-confidence, advice-seeking and injection attempts get a clear "won't guess" answer with the nearest sources |
| Dashboard | KPI tiles and charts: usage, answer rate, "not in KB" rate, feedback, latency, offline eval, KB coverage. Build your own charts and KPIs; export to PDF |
| Sources | Browse every public document with its evidence label and verification date |
| Status | Live health of every service, including a canary question through the full maker–checker workflow |
| How to use, About | Interface guide, usage limits, privacy and licence |

## Architecture in one picture

```
Browser (static UI, CSP self-only)
   │  HTTPS, traceparent
   ▼
API gateway Worker ── routing, security headers, tracing, rate limit, weekly pass, idempotency, cache, logging
   │  service bus (JSON contracts, spans, timeouts)
   ▼
Orchestrator: planner (query) → policy (RBAC) → retriever (BM25 + vectors, RRF) → reranker
              → no-guess gate → maker (composer | generator*) → checker (verifier) → presenter
   │
   ├── Knowledge index (compiled at build time from kb/*.md: chunks, BM25 postings, hashed vectors)
   └── D1: request_log · query_log (masked + AES-GCM) · feedback · usage_pass · idempotency · counter
                                                                   * generator is off by default
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/engineering/](docs/engineering/README.md).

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

Open http://localhost:8787. Full setup, every configuration variable and the secrets commands: [docs/SETUP.md](docs/SETUP.md).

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

61 unit, integration and service tests. 88 end-to-end tests across Chromium, Firefox, WebKit, mobile Chrome and mobile Safari, with axe accessibility checks. Lighthouse budgets. Results per release: [docs/TESTING.md](docs/TESTING.md).

## Documentation

| For | Read |
|---|---|
| Everyone | [CHANGELOG](CHANGELOG.md) · [ROADMAP](docs/ROADMAP.md) · [VERSION-HISTORY](docs/VERSION-HISTORY.md) · [ISSUES](docs/ISSUES.md) |
| Product managers | [docs/product/](docs/product/README.md): user journeys, PRDs, prompt and answer evaluation, KB governance, metrics |
| Engineers | [docs/engineering/](docs/engineering/README.md): services, agentic workflows, retrieval, security layers, error handling, test evidence |
| Operators | [SETUP](docs/SETUP.md) · [OPERATIONS](docs/OPERATIONS.md) · [OBSERVABILITY](docs/OBSERVABILITY.md) · [ROLLBACK](docs/ROLLBACK.md) |
| Data | [DATA-DICTIONARY](docs/DATA-DICTIONARY.md) · [KNOWLEDGE-BASE](docs/KNOWLEDGE-BASE.md) · [VERIFICATION](docs/VERIFICATION.md) |
| Security and privacy | [SECURITY](SECURITY.md) · [PRIVACY](PRIVACY.md) · [SOURCES](SOURCES.md) |

## Disclaimer and licence

Information only. It isn't legal, regulatory, compliance or financial advice, and the knowledge base is a point-in-time snapshot. Always verify at the cited source. Lending Atlas isn't affiliated with or endorsed by the Reserve Bank of India.

Code: [MIT](LICENSE). Regulatory text is quoted from public RBI publications for reference. See [SOURCES.md](SOURCES.md).
