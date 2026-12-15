---
id: infra-los-lms-ledger
title: Lending infrastructure primer – LOS, BRE, LMS, ledger and general ledger
short: LOS, LMS and ledger primer
issuer: Lending Atlas editorial
doc_type: explainer
issued: 2026-12-15
status: in-force
products: [all-credit, personal-loan, home-loan, gold-loan, credit-card, credit-line, overdraft]
topics: [los, lms, bre, underwriting, ledger, general-ledger, gl, accounting, origination, servicing, collections, day-end]
applies_to: [banks, nbfc, fintech]
access: public
owner: kb-curation
region: IN
evidence: uncertain
last_verified: 2026-12-15
---

## Loan Origination System (LOS)
> evidence: uncertain
A Loan Origination System (LOS) manages the journey from application to sanction: lead capture, KYC, document collection, bureau pull, underwriting decision, offer, KFS generation, e-sign and the disbursal request.
The LOS hands an approved, signed loan to the LMS with an immutable sanction record, including the interest rate, fees, repayment schedule and consent artefacts.

## Business Rules Engine (BRE) and underwriting
> evidence: uncertain
A Business Rules Engine (BRE) evaluates eligibility and credit policy rules, such as age, income, bureau score, FOIR, existing obligations and negative lists, and returns approve, reject or refer decisions with reason codes.
Underwriting combines BRE policy rules with scorecards or models; every decision should be explainable and stored with the input data version and rule version used.
Credit policy limits set in the BRE must trace back to the Board-approved credit policy.

## Loan Management System (LMS)
> evidence: uncertain
A Loan Management System (LMS) services the loan after disbursal: repayment schedules, interest accrual, billing, collections, prepayment and foreclosure, restructuring, DPD tracking and closure.
The LMS runs end-of-day processing to accrue interest, compute days past due, classify accounts as SMA or NPA and post entries to the ledger.

## Ledger and general ledger (GL)
> evidence: uncertain
A sub-ledger records every loan-level financial event as double-entry postings, and the general ledger (GL) aggregates them into accounts for financial reporting.
Ledger entries should be append-only and immutable; corrections are made with reversal entries rather than edits, so the audit trail is preserved.
Daily reconciliation between the LMS sub-ledger, the payments system and the bank's GL catches missed postings, duplicate postings and suspense balances.

## Integration contracts between systems
> evidence: uncertain
Every call between LOS, BRE, LMS, ledger and payments should carry an idempotency key, so a retried request does not create a second loan, disbursal or posting.
Events such as loan sanctioned, disbursed, repayment received and loan closed are best published on an event bus with an outbox pattern, so downstream systems stay consistent.
