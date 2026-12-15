---
id: infra-payments-refunds-reversals
title: Payments operations primer – collections, refunds, reversals, chargebacks and duplicate payments
short: Payments operations primer
issuer: Lending Atlas editorial
doc_type: explainer
issued: 2026-12-15
status: in-force
products: [payments, upi, credit-card, debit-card, prepaid-card, all-credit]
topics: [payments, refunds, reversals, duplicate-payments, chargebacks, reconciliation, settlement, nach, e-mandate, upi-autopay, idempotency, psp, payment-gateway]
applies_to: [banks, nbfc, fintech, payment-aggregators]
access: public
owner: kb-curation
region: IN
evidence: uncertain
last_verified: 2026-12-15
---

## Refund versus reversal
> evidence: uncertain
A reversal undoes a transaction that failed or was not completed, usually automatically and within the turnaround time set by RBI for that payment system.
A refund is a new credit initiated by the merchant or lender for a transaction that was completed, for example an excess EMI collection or a cancelled order.
For failed transactions, the RBI turnaround time circular sets the outer limit for reversal and the compensation payable for delay.

## Duplicate payments
> evidence: uncertain
Duplicate payments happen when a customer retries after a timeout, when a mandate and a manual payment both succeed, or when a webhook is processed twice.
Prevent them with idempotency keys on payment initiation, unique constraints on the payment reference in the ledger, and a status enquiry before any retry.
When a duplicate does occur, the excess amount should be refunded or adjusted against future dues as per the customer's choice and recorded with a clear audit trail.

## Repayment collection rails
> evidence: uncertain
Loan repayments are typically collected through NACH or e-mandate debits, UPI AutoPay mandates, payment gateway links, or bank transfers into the lender's collection account.
For digital loans, repayment must flow directly into the regulated entity's bank account without any pass-through or pool account of the lending service provider.

## Reconciliation
> evidence: uncertain
Three-way reconciliation matches the payment provider's settlement file, the bank statement and the LMS or ledger postings every day.
Unmatched items go to a suspense queue with an ageing report, and every resolution is posted as a ledger entry rather than an edit.

## Chargebacks and disputes
> evidence: uncertain
Card disputes follow the card network's chargeback rules and timelines, while UPI disputes are raised through the NPCI dispute resolution mechanism.
