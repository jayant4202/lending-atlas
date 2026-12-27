# Retrieval

How the knowledge base becomes an index, and how a question finds the right passages. Retrieval quality is measured separately from answer quality (recall@4 and MRR on the golden set, every build).

## 1. Clean sources

Only curated Markdown under `kb/` is indexed: no scraped HTML, PDFs or boilerplate. Each document carries validated metadata (see [KNOWLEDGE-BASE.md](../product/KNOWLEDGE-BASE.md)), and every statement line is self-contained, so a single line can be quoted and cited on its own. Source URLs are restricted to rbi.org.in hosts and the project repository.

## 2. Smart chunking

`scripts/build-kb.mjs`:

- Chunks never cross a `##` section heading, so each chunk is about one topic.
- A long section is split every `KB_MAX_LINES_PER_CHUNK` (8) lines.
- **Contextual chunking:** each chunk's searchable text includes the document title, short title, section heading and topics, so "LTV" in a gold-loan section is found even if the line itself says "loan-to-value".
- Each chunk keeps its line array verbatim (for extractive answers and exact-match checking) plus its paragraph references.

## 3. Rich metadata

Per chunk: `docId`, `heading`, paragraph references, `products`, `topics`, `access` (public or internal), `evidence`, `issued`, `updated`, `status`, `lastVerified`, `url`. Used for RBAC filtering, product boosts in reranking, evidence labels, citation previews and freshness notices.

## 4. Query rewriting and expansion

`src/services/query.js` (`analyze`):

1. Normalise (case, punctuation, rupee and lakh notation), mask PII, cap length.
2. Classify: injection patterns, advice-seeking ("which card should I buy"), time-sensitive wording ("today", "current repo rate"), domain hits.
3. Split multi-part questions ("X and how long Y?") into at most `MAX_SUB_QUESTIONS` (3) sub-questions.
4. Expand each with `kb/ontology.json`: acronyms both ways (NPA ↔ non-performing asset, DLG/FLDG ↔ default loss guarantee, LSP, DLA, KFS, APR, …), multi-word synonyms, and product detection. The user's own words keep full weight; expansions are down-weighted so they help recall without swamping precision.
5. Stem with a light English stemmer; drop stop words.

## 5. Hybrid search

`src/services/retrieval.js`, over chunks the role may read (RBAC pre-filter, so restricted chunks are never even scored for the public role):

| Leg | How | Strength |
|---|---|---|
| Keyword | BM25 (k1 = 1.2, b = 0.75) over inverted postings, term weights from the expansion | Exact terms: amounts, paragraph numbers, acronyms |
| Vector | Sparse hashed vectors (FNV-1a into 1,024 buckets): unigrams weighted by IDF, character 4-grams for words of 5+ letters (spelling and morphology), and bigrams; cosine similarity | Phrasing variants, typos, word order |

Each leg returns its top `RETRIEVAL_TOP_K` (12). **Reciprocal rank fusion** combines them: `score = Σ 1 / (RRF_K + rank)`, with `RRF_K` = 60. RRF needs no score calibration between legs.

## 6. Reranking

`src/services/rerank.js` re-scores the fused candidates and keeps `RERANK_TOP_N` (4):

| Feature | Weight | Meaning |
|---|---|---|
| coverage | 0.50 | Share of the question's concepts present in the chunk (an expansion counts for its word) |
| fused | 0.25 | Normalised RRF score |
| heading | 0.12 | Question concepts in the section heading or document title |
| phrase | 0.08 | Exact multi-word phrase from the question appears |
| product | 0.05 | The chunk is tagged with a product the question names (full for focused documents, 0.3 for broad ones) |

Weights were tuned on the golden set. The gate refuses when the best chunk scores below `MIN_CONFIDENCE` (0.35). Whether a chunk answers the question is decided sentence by sentence, in the next step.

## 7. Strict grounding and citations

Each sentence in the retrieved chunks takes the **answer test** (`src/services/focus.js`):

| Check | Example of what is turned down | Reason recorded |
|---|---|---|
| Same case | A rule for bills when the question is about term loans | `other_case` |
| Same amount band | The limit above ₹5 lakh for a ₹3 lakh loan | `other_amount` |
| About what is asked | A line on disclosure when the question is about a charge | `not_asked` |
| Has a figure, if one is asked for | A scope line for "how many days" | `no_figure` |

Points within `ANSWER_KEEP` (0.8) of the best one are kept. If none pass, the answer is "not covered". The words for cases, aspects and filler live in `kb/ontology.json` (`cases`, `aspects`, `filler`), so they change without code. Known limits: ISSUES #24 and #25.

The maker cites by chunk and line; the checker verifies each citation was retrieved, readable by the role, and textually supported. See [AGENTIC-WORKFLOWS.md](AGENTIC-WORKFLOWS.md).

## 8. Measuring retrieval separately

`scripts/eval.mjs` reports, per build: **recall@4** (expected document in the top 4) and **MRR** (rank of the first expected document), independent of whether the answer passed. Answer metrics (accuracy, no-answer accuracy, faithfulness, leaks) are reported separately. The dashboard shows both, so a drop points at retrieval or at answering.

## 9. Scaling path

Today's index (114 chunks, about 440 KB) answers in about 2 ms. Past roughly 2,000 chunks: add Workers AI embeddings in Vectorize as the vector leg (keeping BM25), move the index to R2 or KV, and add a cross-encoder reranker. The service contract (`retrieval.search`) stays the same.
