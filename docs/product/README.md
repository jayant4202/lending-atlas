# Product documentation

For product managers, BAs and anyone deciding what Lending Atlas should do next. Engineering detail lives in [../engineering/](../engineering/README.md).

| Document | What it answers |
|---|---|
| [USER-JOURNEYS.md](USER-JOURNEYS.md) | Who uses it, for what, and the end-to-end journeys (including failure journeys) |
| [prds/](prds/README.md) | One PRD per feature or service: problem, users, requirements, acceptance criteria, metrics, risks |
| [PROMPT-EVALUATION.md](PROMPT-EVALUATION.md) | How questions and answers are scored, the golden set, thresholds, and prompt or workflow performance |
| [KB-GOVERNANCE.md](KB-GOVERNANCE.md) | High-signal content, metadata, access control, ownership, freshness, and how gaps become content |
| [METRICS.md](METRICS.md) | The metric tree: retrieval vs answer quality, failure logging, cost, latency, and how to read the dashboard |
| [ROADMAP.md](ROADMAP.md) | Now / next / later, enhancements, bug fixes, risks |
| [KNOWLEDGE-BASE.md](KNOWLEDGE-BASE.md) | What the knowledge base covers, each source, and how to add one |
| [DECISIONS.md](DECISIONS.md) | Why it is built this way: the product and architecture decisions, with trade-offs |

## Product principles

1. **Never guess.** A clear "not in the knowledge base" with the nearest sources beats a fluent wrong answer. The threshold lives in code and config and is measured every build.
2. **Every point is cited.** One tap opens the exact text with its document, paragraph, issue date and when it was last verified.
3. **Cite only what is verified.** Only text checked against the regulator can be cited, enforced in code at build time and again by the checker, never by the model.
4. **Fail clearly.** Every error says what happened and what to do next, with a reference id.
5. **Balance cost, latency and accuracy, in that order of reversibility.** Extractive answers are free and instant; generation is an opt-in upgrade with hard caps.
6. **Measure retrieval and answers separately**, so the fix goes to the right layer.
