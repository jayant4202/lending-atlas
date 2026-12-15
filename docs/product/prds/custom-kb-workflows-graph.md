# PRD: Custom knowledge bases, workflows and knowledge graph (later)

From the brief: "Later: custom KB integrations, workflows and knowledge graphs."

## Custom knowledge bases

Teams upload their own policies and SOPs into a private workspace KB. Requirements: accounts and roles; per-workspace access level enforced like `internal`; the same metadata and evidence rules; documents encrypted at rest; per-workspace golden set; no cross-workspace retrieval. Dependencies: accounts, R2 storage, Vectorize.

## Workflows

Guided, multi-step checklists built from the KB: "Launch a credit line on UPI", "Set up a co-lending arrangement", "Handle a failed-transaction complaint". Each step cites its rule and can be exported as a PRD or SOP section.

## Knowledge graph

Entities (product, regulated entity type, rule, threshold, timeline, system) and relations ("applies to", "supersedes", "requires") extracted at build and verified like statements. Uses: multi-hop answers ("which rules change if an NBFC partners with an LSP for gold loans?"), impact analysis when a direction is amended, and a browsable graph view.

**Success metric for all three:** trusted answers per week from workspace users; time to draft a compliant PRD section.
