# Knowledge-base governance

The assistant is only as good as its knowledge base. This is the product policy for what goes in, who owns it, how it stays fresh, and who can see it. Mechanics (file format, build) are in [../KNOWLEDGE-BASE.md](../KNOWLEDGE-BASE.md).

## High-signal content only

| In | Out |
|---|---|
| Primary RBI directions, circulars and schemes, quoted or closely restated with paragraph references | Press coverage, blogs, vendor marketing |
| Explainers of lending and payments infrastructure, clearly labelled uncertain (industry practice, not rules) | Opinion, product recommendations, rates and prices that change daily |
| Internal SOPs (future), access-controlled | Anything with personal or customer data |

Each statement is one line that makes sense on its own, so it can be quoted, cited and checked. No tables or multi-line paragraphs that lose meaning when split.

## Metadata (required)

`id`, `title`, `issuer`, `doc_type`, `issued`, `status`, `products`, `topics`, `access`, `owner`, `region`, `evidence`, `last_verified`, plus `ref` and `url` for regulatory documents. Products and topics come from the ontology, so filters and boosts stay consistent. The build rejects anything missing or invalid.

## Evidence and verification

- `sourced` needs a paragraph or annex reference on the section and a check against the primary source (VERIFICATION.md records each).
- `uncertain` is used for overviews, editorial explainers and anything not checked line by line. It is shown to users.
- A section can never claim more than its document.

## Access control

| Level | Who | v1.0.0 |
|---|---|---|
| `public` | Every visitor | 21 documents |
| `internal` | Server-side role, granted only by a secret token (unset in production) | 1 fictional demo SOP, to prove RBAC |

Access is enforced before retrieval and again by the checker, and restricted documents are never listed publicly. Future custom KBs get their own access level per workspace.

## Ownership and freshness

| Role | Responsibility |
|---|---|
| KB curator (`owner: kb-curation`) | Adds and verifies documents; runs the monthly RBI check; triages weekly gaps |
| Product owner | Decides coverage priorities (ROADMAP); approves new document types |
| Engineering | Keeps validation, eval and ontology tooling working |

Freshness: every document shows `last_verified`. After `KB_STALE_DAYS` (120) without re-verification, the build warns and Status flags it. A superseded document is marked `status: superseded` and shown with a badge, or removed when its successor is added.

## From gap to content (weekly loop)

1. Pull "not in KB" and 👎 questions from the last 7 days (queries in OBSERVABILITY.md).
2. Classify each: content gap (add or extend a document), vocabulary gap (add an ontology synonym), retrieval miss (tuning), out of scope (no action).
3. For content and vocabulary gaps, add a golden-set case first, then the fix, then release.
4. Record what changed in CHANGELOG and VERIFICATION.
