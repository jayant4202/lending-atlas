# Sources and licences

Every third-party asset and every knowledge-base source, with its origin and licence (CLAUDE.md working rule 12). Lending Atlas bundles everything locally: no CDNs, web fonts, hotlinked images or third-party scripts, and the CSP (`default-src 'self'`) enforces this at runtime.

## Code dependencies

| Package | Version | Licence | Used for |
|---|---|---|---|
| `@anthropic-ai/sdk` | 1.18.0 | MIT | Optional live-generation maker (loaded only when `GENERATION_ENABLED=true`) |
| `wrangler` (dev) | 4.171.1 | MIT OR Apache-2.0 | Local dev, migrations, deploy |
| `@playwright/test` (dev) | see package.json | Apache-2.0 | End-to-end tests |
| `@axe-core/playwright` (dev) | see package.json | MPL-2.0 | Accessibility checks |
| `@lhci/cli` (dev) | see package.json | Apache-2.0 | Lighthouse budgets |

The front end has no dependencies: charts, tooltips, the theme menu and the voice integration are written in plain JavaScript in `public/`.

## Visual assets

| Asset | Origin | Licence |
|---|---|---|
| `public/favicon.svg` (three books, redrawn in 2.0.0) | Original, made for this project | Proprietary, all rights reserved (this repository, see LICENSE) |
| Fonts | System font stack (no font files shipped) | n/a |
| Bookshelf on the Ask screen (2.0.0) | Original, drawn with HTML and CSS from the live source list. No institution's logo is used | Proprietary, all rights reserved (see LICENSE) |
| Icons in the UI (2.0.0) | Original line drawings, inline SVG, plus Unicode arrows and signs | Proprietary, all rights reserved (see LICENSE) |
| Chart colours | One accent colour and one neutral per theme, see `public/styles.css` | n/a |

## Knowledge-base sources

The Reserve Bank of India's publications are public documents. Lending Atlas quotes short extracts, cites each to the paragraph and links to the original on rbi.org.in. It doesn't redistribute whole documents and isn't affiliated with or endorsed by RBI. Evidence levels: **sourced** means checked against RBI's published text with paragraph references (see [docs/engineering/VERIFICATION.md](docs/engineering/VERIFICATION.md)). **uncertain** means a summary or overview that couldn't be checked line by line, or editorial content.

| KB document | Source | Reference | Evidence |
|---|---|---|---|
| `rbi-digital-lending-2025` | RBI (Digital Lending) Directions, 2025 | RBI/2025-26/36; DOR.STR.REC.19/21.07.001/2025-26, 8 May 2025 | sourced |
| `rbi-irac-commercial-banks-2025` | Master Direction, Income Recognition, Asset Classification and Provisioning, commercial banks | RBI/DOR/2025-26/164, 28 Nov 2025 | sourced |
| `rbi-cards-commercial-banks-2025` | Master Direction, Credit Card and Debit Card, commercial banks | RBI/DOR/2025-26/155, 28 Nov 2025 | sourced |
| `rbi-gold-silver-collateral-2025` | RBI (Lending Against Gold and Silver Collateral) Directions, 2025 | RBI/2025-26/47, 6 Jun 2025 | sourced |
| `rbi-co-lending-2025` | RBI (Co-Lending Arrangements) Directions, 2025 | RBI/DOR/2025-26/139, 6 Aug 2025 | sourced |
| `rbi-payment-aggregators-2025` | RBI (Regulation of Payment Aggregators) Directions, 2025 | RBI/DPSS/2025-26/141, 15 Sep 2025 | sourced |
| `rbi-authentication-2025` | RBI (Authentication Mechanisms for Digital Payment Transactions) Directions, 2025 | RBI/2025-26/79, 25 Sep 2025 | sourced |
| `rbi-ppi-2021` | Master Directions on Prepaid Payment Instruments | RBI/DPSS/2021-22/82, 27 Aug 2021 (as amended) | sourced |
| `rbi-credit-line-upi-2023` | Operation of pre-sanctioned credit lines at banks through UPI | RBI/2023-24/58, 4 Sep 2023 | sourced |
| `rbi-failed-transactions-tat-2019` | Harmonisation of TAT and customer compensation for failed transactions | RBI/2019-20/67, 20 Sep 2019 | sourced |
| `rbi-penal-charges-2023` | Fair Lending Practice: Penal Charges in Loan Accounts | RBI/2023-24/53, 18 Aug 2023 | sourced |
| `rbi-consolidation-2025` | Overview of the November 2025 consolidation of Master Directions | rbi.org.in Master Directions index | uncertain |
| `rbi-floating-rate-emi-reset-2023` | Reset of floating interest rate on EMI-based personal loans (overview) | Circular dated 18 Aug 2023 | uncertain |
| `rbi-kfs-2024` | Key Fact Statement for loans and advances (overview) | Circular dated 15 Apr 2024 | uncertain |
| `rbi-forex-card-lrs` | Forex cards under FEMA and LRS (overview) | FEMA 1999; Master Direction on LRS | uncertain |
| `rbi-integrated-ombudsman-2021` | Reserve Bank – Integrated Ombudsman Scheme, 2021 (overview) | RB-IOS 2021 | uncertain |
| `infra-*`, `playbook-*` | Original editorial explainers (LOS/LMS/ledger, payments and refunds, fraud and risk, integrations and SDK security, credit products) | This repository | uncertain |
| `internal-collections-sop` (restricted) | Fictional demo SOP to test access control | This repository | uncertain |

Exact source URLs are in each file's front matter under `kb/docs/` and are shown on the app's Sources page.

## Full-text source corpus (1.2.0)

| Source | What | How obtained | Use |
|---|---|---|---|
| Reserve Bank of India, Master Directions (rbi.org.in, `BS_ViewMasDirections.aspx`) | Every Master Direction listed on the RBI index, including withdrawn ones (marked) | `scripts/corpus/crawl.mjs`, one request every 1.2 s with an identifying user agent; cached locally, not committed | Quoted word for word with a link to the RBI page and the paragraph reference |
| Reserve Bank of India, notifications (`NotificationUser.aspx`) | Notifications, amendment directions and circulars in the crawled id range | Same | Same |

The text belongs to its publisher; Lending Atlas stores it to search and quote it with attribution, and the publisher's page remains the authoritative version. Nothing from the corpus is committed to the repository or shipped in the front end. NPCI material is not included yet (ISSUES #13).
