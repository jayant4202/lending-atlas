# Engineering documentation

For engineers who maintain, extend or review Lending Atlas. Start with [ARCHITECTURE.md](ARCHITECTURE.md) for the big picture.

| Document | What it covers |
|---|---|
| [SERVICES.md](SERVICES.md) | Every service: contract, inputs, outputs, failure behaviour, how services interact, and how to split one into its own Worker |
| [AGENTIC-WORKFLOWS.md](AGENTIC-WORKFLOWS.md) | The orchestrated maker–checker workflow, each agent's role, the no-guess gate, revisions, and the optional LLM maker |
| [RETRIEVAL.md](RETRIEVAL.md) | Ingestion, chunking, metadata, hybrid BM25 + vector search, RRF, query rewriting and expansion, reranking |
| [SECURITY-LAYERS.md](SECURITY-LAYERS.md) | Defence in depth from the browser to the database |
| [ERROR-HANDLING.md](ERROR-HANDLING.md) | Error envelope, every error code, fallbacks, timeouts and what the visitor sees |
| [PERSONAS.md](PERSONAS.md) | Who the app is tried as, how they behave and what they found |
| [TEST-EVIDENCE.md](TEST-EVIDENCE.md) | Which test proves which engineering claim, with results |
| [SETUP.md](SETUP.md) | Local setup, every configuration variable, first deploy |
| [OPERATIONS.md](OPERATIONS.md) | Deploys, releases, incidents, kill switches |
| [OBSERVABILITY.md](OBSERVABILITY.md) | Logs, traces, metrics and the daily smoke test |
| [ROLLBACK.md](ROLLBACK.md) | When and how to roll back, and what a rollback does not undo |
| [VERSION-HISTORY.md](VERSION-HISTORY.md) | Detailed notes for every release, each with its rollback plan |
| [TESTING.md](TESTING.md) | Test strategy, case catalogue and results per release |
| [VERIFICATION.md](VERIFICATION.md) | How each knowledge-base source was checked against the regulator |
| [ISSUES.md](ISSUES.md) | Known issues, incidents and their status |
| [DATA-DICTIONARY.md](DATA-DICTIONARY.md) | Every table, column, key and retention rule |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, data flow and deployment |

Related: [DECISIONS.md](../product/DECISIONS.md) and the [product docs](../product/README.md).

## Code map

```
src/index.js              gateway (HTTP, quota, idempotency, cache, logging, cron)
src/config.js             the only reader of env vars (defaults + clamps)
src/services/             bus, orchestrator and each agent/service
src/lib/                  text (tokenise, stem, vectors), pii (mask, AES-GCM), identity, http, trace
src/db/repo.js            all SQL (parameterised)
migrations/               additive D1 migrations
kb/                       knowledge base sources (Markdown + front matter) and ontology
scripts/                  build-kb (ingestion), eval (golden set), smoke, reset-e2e
public/                   static UI (no framework, no third-party code)
tests/                    unit, e2e, live, helpers
```
