# Knowledge base

The knowledge base (KB) is a folder of Markdown files under `kb/`, compiled at build time into a search index. It is the only thing Lending Atlas answers from. Governance and curation policy for product owners: [product/KB-GOVERNANCE.md](KB-GOVERNANCE.md). What has been verified: [VERIFICATION.md](../engineering/VERIFICATION.md).

## Two layers (since 1.2.0)

| Layer | What | Verification | Where |
|---|---|---|---|
| **Curated** | 12 hand-written documents with front matter, section evidence levels and golden-set cases | Human, against the primary text (`sourced`) | `kb/`, compiled into the Worker |
| **Corpus** | 1,780 RBI documents (466 master directions, 448 amendments, 771 notifications, 95 master circulars); 1,394 in force searchable, 386 withdrawn listed only; 21,115 distinct passages (table fragments and sign-offs dropped) | Automated, verbatim (`automated-verbatim`); spot-checked each release | D1 `corpus_*` tables, built by `scripts/corpus/` |

Corpus passages are quoted word for word. Curated passages are restated by hand from the source and checked against it, paragraph by paragraph; the interface says so. The corpus isn't loaded in production yet. Curated documents rank first where they match; corpus answers carry a notice. Withdrawn corpus documents are kept for Sources but never searched; a withdrawn curated document (Digital Lending Directions 2025) stays retrievable with a notice. The `issuer` and `source` fields are publisher-neutral, so API documentation and guidelines from technology and fintech companies can be added as new sources without schema changes. How to refresh the corpus: [SETUP → Source corpus](../engineering/SETUP.md#source-corpus-build-and-load).

## Curated contents (v1.1.0, KB version `15727a3435a6`)

**Only verified text is cited.** Since 1.1.0 the build leaves out every section of a public document below `KB_MIN_EVIDENCE` (default `sourced`), and the checker refuses any public passage below `CITE_MIN_EVIDENCE`. The source files stay in `kb/` so they can be verified and brought back.

Indexed: **12 documents in 63 chunks**: 11 RBI directions and circulars, all `sourced` (62 sections with paragraph references), and 1 restricted fictional SOP that demonstrates access control. Full list: [SOURCES.md](../../SOURCES.md) or the app's Sources page.

| Area | Covered by |
|---|---|
| Digital lending, LSPs, DLG, KFS in digital loans, cooling-off | `rbi-digital-lending-2025` |
| IRAC, prudential norms, NPA, SMA, provisioning | `rbi-irac-commercial-banks-2025` |
| Credit and debit cards | `rbi-cards-commercial-banks-2025` |
| Prepaid cards (PPI) | `rbi-ppi-2021` |
| Credit line on UPI | `rbi-credit-line-upi-2023` |
| Gold loans | `rbi-gold-silver-collateral-2025` |
| Penal charges on loans | `rbi-penal-charges-2023` |
| Co-lending | `rbi-co-lending-2025` |
| Payments: aggregators, authentication, failed-transaction TATs | `rbi-payment-aggregators-2025`, `rbi-authentication-2025`, `rbi-failed-transactions-tat-2019` |

**Excluded until verified (ISSUES #9):** `rbi-consolidation-2025`, `rbi-floating-rate-emi-reset-2023`, `rbi-forex-card-lrs`, `rbi-integrated-ombudsman-2021`, `rbi-kfs-2024` (RBI overviews), and `infra-los-lms-ledger`, `infra-payments-refunds-reversals`, `infra-fraud-risk-monitoring`, `infra-integrations-sdk-security`, `playbook-credit-products` (editorial explainers). The build log lists them on every run.

Not covered (the assistant says so): the topics above until verified, advisories and FAQs, KYC Master Direction, NBFC scale-based regulation, BBPS, card tokenisation, recovery-agent rules and housing-finance directions. See [ROADMAP.md](ROADMAP.md).

## Document format

```markdown
---
id: rbi-example-2025            # unique, kebab-case; used in citations
title: Full official title
short: Short title for chips
issuer: Reserve Bank of India
doc_type: master-direction       # master-direction | circular | overview | scheme | explainer | playbook | internal-sop
ref: RBI/2025-26/NN; DOR.…       # official reference numbers
issued: 2025-05-08
updated: 2025-09-29              # optional "updated as on"
status: in-force                 # in-force | superseded | draft
url: https://www.rbi.org.in/…    # rbi.org.in hosts only (validated); editorial docs link to the repo
products: [personal-loan]        # from kb/ontology.json
topics: [cooling-off, kfs]
applies_to: [commercial-banks, nbfc]
access: public                   # public | internal (role-gated)
owner: kb-curation
region: IN
evidence: sourced                # sourced | uncertain (document ceiling)
last_verified: 2026-12-15
---

## Section heading
> evidence: sourced · para 9, para 10
One self-contained statement per line, each answerable on its own.
```

Rules the build enforces: required fields, allowed values, allowed source hosts, unique ids, a reference on every `sourced` section, section evidence not above document evidence, and a stale warning after `KB_STALE_DAYS`.

## Chunking

Chunks never cross a section heading. A section is split into chunks of at most `KB_MAX_LINES_PER_CHUNK` (8) statement lines, each carrying the document title, section title and evidence line as context. Each statement line stays verbatim, because the extractive maker quotes lines and the checker verifies them by exact match.

## Index

For each chunk: BM25 term postings (with title and section boosts), a hashed character n-gram vector (FNV-1a, 1024 dimensions), metadata (document, section, paragraph references, products, topics, access, evidence, dates). `kb/ontology.json` adds acronym and synonym expansion (for example *LTV ↔ loan-to-value*, *DLG ↔ default loss guarantee*, *NPA ↔ non-performing asset*) and maps terms to products and topics.

## Adding or updating a document

1. Write or edit the file in `kb/docs/` (or `kb/restricted/` for internal documents).
2. Check every `sourced` statement against the primary source, add paragraph references, and set `last_verified`.
3. Add golden-set cases to `eval/golden.json`, at least one answerable and, where useful, one that must be refused.
4. Run `npm run build` and `npm test`. The build fails on invalid metadata or a quality drop.
5. Record what was verified in [VERIFICATION.md](../engineering/VERIFICATION.md), and release.

The KB version (a hash of all sources) changes with any edit. It is shown in Status and the footer, logged with each question, and part of the answer-cache key, so stale cached answers are never served.
