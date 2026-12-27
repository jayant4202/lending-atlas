# Metrics

## North star

**Trusted answers per week:** answers that were answered (not refused), cited only sourced or clearly labelled uncertain material, and were not rated 👎 *wrong* or *outdated*.

## Metric tree

```
Trusted answers per week
├── Reach:     questions asked, unique visitors (daily pseudonyms)
├── Coverage:  answer rate, not-in-KB rate (with reasons)
├── Quality
│   ├── Retrieval (offline): recall@4, MRR                      ← fix retrieval, ontology
│   ├── Answer (offline):   pass rate, answer and no-answer accuracy, faithfulness, leaks
│   └── Answer (live):      helpful rating, 👎 by reason, checker drops, average confidence
└── Efficiency: p95 and average latency, cache hit rate, server error rate, rate-limited requests,
                tokens and cost per answer (when generation is on)
```

Retrieval and answer quality are deliberately separate: a low recall@4 points at chunking, the ontology or ranking; good recall with low answer accuracy points at the gate, maker or checker.

## Dashboard figures

Usage counts visitors only; our own tests are labelled and left out (2.0.0). Eight figures show by default: four from the release tests (exactly right, points on the question, refused when not covered, points found in their source) and four from visitors (questions, answered, average time, rated helpful). The others can be added.

| KPI | Source | Good |
|---|---|---|
| Questions asked, Visitors | `query_log`, `request_log` | Growing |
| Answer rate | answered ÷ questions | ≥ 80% of in-scope |
| Not in knowledge base | `no_answer` share | ≤ 15%, every case triaged |
| Helpful rating | 👍 ÷ rated | ≥ 85% |
| p95 / average answer latency | `query_log.latency_ms` | < 5 s / < 2 s (live average about 2.6 s, December 2026) |
| Cache hit rate | `cache_hit` | Higher is cheaper |
| Server error rate | 5xx ÷ requests | < 0.5% |
| Rate-limited requests | 429 count | Low; spikes mean abuse or shared IPs |
| Average confidence | reranker score | Stable |
| Eval pass rate, recall@k, MRR, faithfulness, access leaks (offline) | Last build | 1.0 / ≥ 0.95 / ≥ 0.9 / 1.0 / 0 |

Users can add their own charts (dataset, bars, columns, ring, line or table, title) and KPIs from these datasets, and export the dashboard to PDF.

## Failure logging

Every refusal is stored with its reason (`not_in_kb`, `out_of_scope`, `low_confidence`, `advice`, `unsafe_input`). Every 👎 carries a reason (`wrong`, `incomplete`, `outdated`, `irrelevant`, `unclear`, `other`). Together with the masked question and cited documents, these drive the weekly loop in [KB-GOVERNANCE.md](KB-GOVERNANCE.md).

## Cost, latency and accuracy balance

| Lever | Cost | Latency | Accuracy |
|---|---|---|---|
| Extractive answers (default) | $0 | about 2 ms | Highest faithfulness; less fluent |
| Generation on | about $0.025 per call, capped | 1–5 s | More fluent; checker keeps it grounded |
| Edge cache | Saves everything on repeats | About 0 | Same answer |
| Higher `ANSWER_KEEP` | n/a | n/a | Fewer points beside the main one |
| More `RERANK_TOP_N` | More tokens if generating | Slight | More context, more noise |
