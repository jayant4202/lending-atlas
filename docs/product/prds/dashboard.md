# PRD: Dashboard

**Problem.** PMs need to show answer quality and usage in reviews, and want to slice it their way.

## Requirements

| # | Requirement | Priority |
|---|---|---|
| R1 | KPI tiles and built-in charts (usage over time, answers vs not-in-KB, feedback, latency, offline eval, KB coverage) | Must |
| R2 | Range selector (last 24 hours, 7 days, 30 days; the API allows 1–90) | Must |
| R3 | Build a custom chart: dataset, type (bar, line, table), title | Must |
| R4 | Add a custom KPI from the KPI catalogue with a label | Must |
| R5 | Custom items persist (browser storage, max 12) and can be reset | Must |
| R6 | Export to PDF (print layout) | Must |
| R7 | Accessible charts: tooltips on hover and focus, a table view for every chart, a legend for 2+ series, colour-vision-safe palette, light and dark | Must |
| R8 | Each panel fails independently with a clear message | Must |

## Acceptance criteria

e2e: KPIs and charts render; custom chart and KPI persist across reload; Export PDF triggers print with the print class; tooltip on hover and focus; table view; metrics failure shows a clear message. Lighthouse accessibility 1.0 on the dashboard.

## Later

Server-saved dashboards with accounts; CSV export; scheduled PDF reports.
