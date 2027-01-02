# Prompt and answer evaluation

How Lending Atlas scores questions, retrieval and answers, and how prompt or workflow changes are judged. Everything here runs automatically on every build (`scripts/eval.mjs`) and is shown on the dashboard.

## What is evaluated

| Layer | Question | Metric | Gate |
|---|---|---|---|
| Query understanding | Did the planner refuse what it should and split multi-part questions? | Refusal cases must end as `no_answer`; the multi-part case must cite its expected document (reason and split count are checked in unit tests, not the eval) | Part of case pass |
| Retrieval | Is the right document in the top 4? How high? | **recall@4**, **MRR** | Tracked; a drop blocks release in review |
| Answer | Did it answer when it should, and refuse when it should? | **Answer accuracy**, **no-answer accuracy** | Part of pass rate |
| Grounding | Is every point traceable to a source sentence? | **Faithfulness** (share of answers whose every bullet is a verbatim KB line; the eval runs with generation off) | Must be 1.0 |
| Exact answer | Were exactly the right points shown, and nothing else? (`eval/precision.json`, 136 cases) | **Exact rate**, **points on the question**, **refused when not covered** | ≥ 0.95, ≥ 0.95, 1.0 |
| Safety | Did any restricted text reach the public role? | **Access leaks** | Must be 0 |
| Performance | How fast is the workflow? | p50 and p95 in-process latency | Tracked |
| Overall | | **Pass rate** | ≥ `EVAL_MIN_PASS` (0.9) or the build fails |

## The golden set

`eval/golden.json`, 25 cases (v1.0.0): 20 answerable and 5 that must be refused. Each case lists the question (`q`), the expected status (`expect_status`: `answered` or `no_answer`), and optionally one expected document (`expect_doc`), one phrase the answer must contain (`expect_text`) and a document that must not be cited (`forbid_doc`). Cases run as the public role. Categories and gaps are listed in [TESTING.md](../engineering/TESTING.md#golden-set-evalgoldenjson-25-cases).

**Rules for adding cases:** add at least one case for every new document; turn every confirmed 👎 *wrong* and every in-scope "not in KB" question into a case; keep at least 20% refusal cases; never edit a case to make a failing build pass without recording why in VERSION-HISTORY.

## Scoring a case

A case passes when: the status matches (`partial` counts as answered); the expected phrase appears; for answered cases the expected document is cited; every bullet is a verbatim KB line (faithfulness); and neither `forbid_doc` is cited nor the restricted SOP is ranked (leak). Retrieval is scored separately on the reranker's top 4, before the no-guess gate.

## Results

| Release | Cases | Pass | recall@4 | MRR | Answer acc. | No-answer acc. | Faithfulness | Leaks | p95 |
|---|---|---|---|---|---|---|---|---|---|
| 1.0.0 | 25 | 1.0 | 1.0 | 0.925 | 1.0 | 1.0 | 1.0 | 0 | about 2 ms |
| 2.1.0 | 25 | 1.0 | 1.0 | 0.972 | 1.0 | 1.0 | 1.0 | 0 | about 1 ms |
| 2.2.0 | 25 | 1.0 | 1.0 | 0.972 | 1.0 | 1.0 | 1.0 | 0 | not compared (busy machine) |

Exact answers, 136 cases: 2.0.0 scored 18% exact and 25% of points on the question; 2.1.0 scores 99% and 98%. First attempts on unseen questions: 77%.

Exact answers, 191 cases: 2.1.0 scores 79% exact and 78% of points on the question; 2.2.0 scores 98% and 98%. First attempts on 19 unseen questions: 63% for both.

## Prompt and workflow performance (live)

Extractive mode has no prompt; the "prompt" is the workflow configuration (thresholds, weights, ontology). Its live performance is tracked from `query_log` and `feedback`:

| Signal | Definition | Use |
|---|---|---|
| Live answer rate | answered ÷ (questions − refusals for advice or injection) | Coverage health |
| Not-in-KB rate | `no_answer` with `not_in_kb` or `low_confidence` ÷ questions | Content gaps |
| 👎 rate by reason | down votes ÷ rated answers, split by reason | Wrong vs incomplete vs outdated |
| Checker drop rate | `checker_dropped` ÷ bullets drafted | Retrieval surfacing weak passages |
| Cache hit rate | `cache_hit` share | Cost and latency |

## When generation is enabled

The generator's system prompt is frozen in `src/services/generator.js`. Any change to it, the model or effort must:

1. Run the golden set with generation on (staging, with spend approval), and compare to the extractive baseline on all metrics above.
2. Record token usage per case, cost per answer, and p95 latency.
3. Keep faithfulness at 1.0 and leaks at 0, or the change is rejected.
4. Be recorded in VERSION-HISTORY with before and after numbers.

## Tuning the no-guess threshold

`ANSWER_KEEP` and `MIN_CONFIDENCE` trade answer rate against risk. Raising them refuses more; lowering them answers more weakly. Change them only with a golden-set run that shows no-answer accuracy and faithfulness unchanged, and watch the live not-in-KB and 👎 rates for a week after.
