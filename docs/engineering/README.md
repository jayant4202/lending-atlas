# Engineering documentation

For engineers who maintain, extend or review Lending Atlas. Start with [ARCHITECTURE.md](../ARCHITECTURE.md) for the big picture.

| Document | What it covers |
|---|---|
| [SERVICES.md](SERVICES.md) | Every service: contract, inputs, outputs, failure behaviour, how services interact, and how to split one into its own Worker |
| [AGENTIC-WORKFLOWS.md](AGENTIC-WORKFLOWS.md) | The orchestrated maker–checker workflow, each agent's role, the no-guess gate, revisions, and the optional LLM maker |
| [RETRIEVAL.md](RETRIEVAL.md) | Ingestion, chunking, metadata, hybrid BM25 + vector search, RRF, query rewriting and expansion, reranking |
| [SECURITY-LAYERS.md](SECURITY-LAYERS.md) | Defence in depth from the browser to the database |
| [ERROR-HANDLING.md](ERROR-HANDLING.md) | Error envelope, every error code, fallbacks, timeouts and what the visitor sees |
| [TEST-EVIDENCE.md](TEST-EVIDENCE.md) | Which test proves which engineering claim, with results |

Related: [DATA-DICTIONARY.md](../DATA-DICTIONARY.md), [OBSERVABILITY.md](../OBSERVABILITY.md), [DECISIONS.md](../DECISIONS.md), [TESTING.md](../TESTING.md).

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
