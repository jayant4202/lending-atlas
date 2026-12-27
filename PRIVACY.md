# Privacy

Lending Atlas is a public demo with no accounts. This page is the plain-language privacy notice; the same points appear in the site's **About** tab. Technical controls are in [SECURITY.md](SECURITY.md) and the data model in [docs/engineering/DATA-DICTIONARY.md](docs/engineering/DATA-DICTIONARY.md).

## What is collected, and why

| Data | Why | How it is protected | Kept for |
|---|---|---|---|
| A random visitor id in a first-party cookie (`la_vid`) | To enforce the weekly usage limit | HttpOnly, SameSite=Lax, Secure, signed with HMAC; only a keyed hash is stored | Cookie: 7 days. Pass record: until the week ends |
| Your IP address | To enforce the weekly limit when cookies are cleared, and for rate limiting | Never stored or logged. Only HMAC pseudonyms: one for the limit, and a separate one that changes daily for analytics | Pass: until the week ends. Daily pseudonym in logs: 30 days |
| Your question | To answer it, to measure answer quality and to improve the knowledge base | Personal identifiers are removed before processing (PAN, Aadhaar, card, account and UPI ids, email, phone, IP). The masked text is stored. The original is stored only encrypted (AES-256-GCM, rotatable keys) | 30 days |
| Your 👍/👎 and reason | To find wrong or missing answers | Linked only to the answer reference and the daily pseudonym | 30 days |
| Request metadata (path, status, duration, browser class, Cloudflare data centre and country) | Reliability, security, debugging | No IPs, cookies, query strings or bodies in logs | 30 days in D1. Cloudflare Workers Logs per the account's retention |
| Whether a request came from a visitor or from our own tests | So the dashboard counts visitors only | A label our tests send; nothing about you | 30 days in D1 |

Nothing is sold, shared for advertising or used to profile you. There are no third-party scripts, fonts or trackers. Cloudflare Web Analytics (cookieless) can be turned on by the operator; it is off by default.

## Voice

Voice input uses your browser's built-in speech recognition. Lending Atlas receives only the transcribed text, which is treated like a typed question. Depending on the browser, its vendor may process the audio (for example, Chrome sends audio to Google). If you'd rather not, type instead.

## Live AI generation

Live generation is off. If it is turned on in a later release, masked questions and the relevant knowledge-base passages are sent to Anthropic's API to write the answer, and this notice and the app's Privacy page will say so before it goes live.

## Your choices

- Don't enter personal or customer data. Ask about rules and systems, not about real people or accounts.
- Clear the `la_vid` cookie at any time. The weekly limit may still apply through the IP pseudonym until the week ends.
- To ask for deletion of a specific question, open an issue on the repository with the answer reference shown under the answer. It contains no personal data.

## Contact

Open an issue at https://github.com/jayant4202/lending-atlas/issues, or use the contact details on https://jayantgoswami.com.
