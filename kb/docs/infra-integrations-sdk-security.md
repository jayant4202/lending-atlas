---
id: infra-integrations-sdk-security
title: Integrations, SDKs and security layers primer – TSP, PSP, web and mobile SDKs
short: Integrations and security primer
issuer: Lending Atlas editorial
doc_type: explainer
issued: 2026-12-15
status: in-force
products: [all-credit, payments, digital-lending, credit-card, upi, credit-line-on-upi]
topics: [tsp, psp, third-party, vendor-integration, sdk, mobile-sdk, web-sdk, api-security, encryption, tokenisation, oauth, mtls, application-layer, experience-layer, security, outsourcing]
applies_to: [banks, nbfc, fintech]
access: public
owner: kb-curation
region: IN
evidence: uncertain
last_verified: 2026-12-15
---

## Third-party providers
> evidence: uncertain
A Technology Service Provider (TSP) supplies technology such as a UPI switch, card processing or a lending platform, while a Payment Service Provider (PSP) bank or app connects customers to a payment system such as UPI.
Regulated entities remain responsible for activities they outsource, so vendor onboarding needs due diligence, a contract with audit rights and data protection clauses, and ongoing performance monitoring.

## Web and mobile SDKs
> evidence: uncertain
Partner SDKs embedded in web or mobile apps, such as KYC, payments or account aggregator SDKs, should be version-pinned, integrity-checked and given only the device permissions they strictly need.
For digital lending apps, data access must remain need-based with explicit consent, and access to contacts, files, media and call logs is not permitted.

## Application and experience layers
> evidence: uncertain
The experience layer is the customer-facing web or mobile interface; the application layer holds journey orchestration and business logic; and the core layer holds systems of record such as the LOS, LMS, ledger and card management system.
Keeping these layers separate lets teams change journeys quickly without touching systems of record.

## Security layers and protocols
> evidence: uncertain
Typical security layers are TLS 1.2 or higher for all traffic, mutual TLS or signed requests for server-to-server APIs, OAuth 2.0 with short-lived tokens for partner APIs, encryption of personal data at rest with managed keys, card tokenisation, and web application firewall and rate limiting at the edge.
Every request should carry a trace ID, and logs should exclude or mask personal data such as PAN, Aadhaar, account numbers and phone numbers.
