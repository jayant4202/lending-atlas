# Verification: evidence that the knowledge base is right

Lending Atlas answers only from its knowledge base, so the knowledge base has to be right. This file records how each document was checked, what couldn't be checked, and what to re-check (CLAUDE.md working rule 11: trust but label).

## Evidence levels (enforced in code)

| Level | Meaning | Enforcement |
|---|---|---|
| **sourced** | Each statement was checked against the RBI publication's own text, with paragraph or annex-row references in the section header (`> evidence: sourced · para 19, para 20`) | `scripts/build-kb.mjs` fails the build if a `sourced` section has no reference, or if a section claims a higher level than its document. The checker (verifier) carries each bullet's level into the answer, and the UI shows it on every citation |
| **uncertain** | Overview, summary or original editorial content not checked line by line | **Never cited since 1.1.0.** Public sections at this level are left out of the index (`KB_MIN_EVIDENCE`) and the checker refuses them (`CITE_MIN_EVIDENCE`). Internal, role-gated documents are exempt |
| tested | Reserved for statements proven by running code (not used by the v1.0.0 KB) | |

## Method (v1.0.0, 2026-12-15)

1. **Draft:** each RBI document was summarised into short, self-contained statements, grouped by topic section.
2. **Check (maker–checker):** three independent checker agents fetched the primary pages on rbi.org.in in parallel and reported, per claim, the exact figure, the paragraph number, and whether it was read **verbatim [V]** or only from a tool's **summary [S]** of a truncated page. Summary-only and "not found" items were not relied on.
3. **Correct and label:** statements were changed to match the verbatim text. Anything that could only be supported by a summary was removed or moved to an `uncertain` section. Paragraph references were added to every `sourced` section.
4. **Gate:** the build validates the metadata and references. The golden set (25 cases) checks retrieval, answers, no-answer behaviour, faithfulness and access leaks.

## Status per document

| Document | Read | What was confirmed | Not verified (and how it is handled) |
|---|---|---|---|
| Gold and Silver Collateral Directions 2025 (id 12859) | Full text, verbatim | Reference, dates (issued 6 Jun 2025, updated 29 Sep 2025), scope, LTV 85/80/75% by slab, ongoing LTV, 12-month bullet tenor, 1 kg / 10 kg ornaments, 50 g / 500 g coins, valuation rule, release within 7 working days, ₹5,000 per day compensation, primary-gold bar, compliance by 1 Apr 2026 | n/a |
| Digital Lending Directions 2025 (id 12848) | Paras 1–30 and Annex I verbatim; page truncated after | Reference and date, commencement (para 6 from 1 Nov 2025, para 17 from 15 Jun 2025), direct flow of funds, cooling-off ≥ 1 day, KFS, DLG cap 5% and permitted forms | Annex II and III (repealed-circulars list) not read verbatim; no "updated as on" date found. Sections that rely on them are labelled uncertain |
| IRAC Directions, commercial banks (id 13146) | Paras 1–116 verbatim | Reference, 90-day NPA, SMA-1/SMA-2 illustration, day-end flagging, substandard and doubtful definitions, provisioning percentages for doubtful assets | Paras 117 onward and the PDF not read. "Updated as on 1 Oct 2026" appears in the page title and is recorded. SMA-0 isn't stated in the read text, so the KB doesn't state it |
| Credit Card and Debit Card Directions, commercial banks (id 13155) | Paras 1–31 verbatim, rest summary | Title, reference, date, past-due reporting only after more than 3 days past due, and the provisions cited in the KB sections | Card-network choice and paras after 31 not read verbatim. The 30-day and 7-day notice rules are not in the KB. Supersession of the 2022 direction (id 12300) is inferred from the page's repeal clause, not checked on id 12300 |
| Payment Aggregators Directions 2025 (id 12896) | Verbatim tables and paras cited | Escrow with a scheduled commercial bank, no escrow for cash-on-delivery, merchant settlement as per agreement | "T+1 settlement" wasn't found, so the KB doesn't claim it |
| Authentication Mechanisms Directions 2025 (id 12898) | Verbatim paras cited | The provisions in the KB's sourced sections | Sections without paragraph references are uncertain |
| Co-Lending Directions 2025 (id 12888) | Verbatim paras cited | The provisions in the KB's sourced sections | |
| PPI Master Directions 2021 (id 12156) | Verbatim, as amended | Full-KYC interoperability and the limits cited | Later amendments are not tracked line by line; sections marked uncertain where so |
| Credit line on UPI circular 2023 (id 12532) | Verbatim | Scope and the provisions cited | |
| Failed-transaction TAT circular 2019 (id 11693) | Verbatim annex | TATs and ₹100 per day compensation for the annex rows cited (1(a), 2(a), 2(b), 3(a), 4(a), 4(b), 5(a), 7(a), 7(b), 8(a), 8(b)) | Rows 2(c) and 5(b) were blank in the fetched text and are not in the KB. Check them against the PDF |
| Penal charges circular 2023 (id 12527) | Re-read 2026-12-15 (quoted clauses) | Reference DoR.MCS.REC.28/01.01.001/2023-24, 18 Aug 2023; para 3(i) no penal interest and no capitalisation; 3(iv) reasonable and commensurate; 3(vi) disclosure in loan agreement, MITC and KFS; 3(viii) effective 1 Jan 2024; para 5 excludes credit cards, ECBs, trade credits, structured obligations | Paragraph references were added in this release after the build began enforcing them |
| Consolidation overview, floating-rate EMI reset, KFS, forex cards and LRS, Integrated Ombudsman | Not checked line by line | n/a | Whole documents labelled uncertain |
| Infrastructure explainers and playbooks | Original editorial content | n/a | Labelled uncertain; they describe common industry practice, not rules |

## Spot-check (per release)

Each release re-checks a sample of at least 5 `sourced` statements against rbi.org.in and records the result here.

| Release | Sampled | Matched | Corrected | Couldn't verify |
|---|---|---|---|---|
| 1.0.0 | All `sourced` sections of the 11 RBI documents (initial verification, above) | All kept statements | Statements unsupported by verbatim text were removed or relabelled uncertain before release. When the build began enforcing references, two more sections were fixed: TAT circular "Grievance escalation" relabelled uncertain (the 2019 circular predates RB-IOS 2021); KFS "Definition" relabelled uncertain; penal charges "Core rule" given para 3(i)/(iv)/(vi) after re-reading | Items listed in the table above |

## Re-verification triggers

- A document's `last_verified` date is older than `KB_STALE_DAYS` (120 days). The build warns and Status shows it.
- RBI issues an amendment, a consolidated direction or a repeal affecting a document.
- A 👎 with reason *wrong* or *outdated* cites the document.
