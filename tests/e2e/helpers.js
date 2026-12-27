import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

/** Fails the test on any serious or critical WCAG 2.2 AA violation. */
export async function expectAccessible(page, context = "page") {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}), first at ${v.nodes[0].target}: ${v.nodes[0].any[0]?.message ?? ""}`), `${context} accessibility`).toEqual([]);
}

/** Collects console errors and CSP violations for the test. */
export function watchConsole(page) {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

/** Each test gets its own visitor (distinct IP pseudonym would need a proxy, so use a fresh cookie jar + header). */
export async function freshVisitor(page, testInfo) {
  // Every navigation waits until the app has booted (config loaded, handlers attached), so a test never types into the page before a real visitor could.
  const goto = page.goto.bind(page);
  page.goto = async (...args) => { const res = await goto(...args); await page.waitForFunction(() => document.documentElement.dataset.ready === "1"); return res; };
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": `198.18.${testInfo.workerIndex}.${(testInfo.repeatEachIndex + testInfo.retry + Math.floor(Math.random() * 250)) % 250}` });
}

/** Waits inside the page until something matches, for content that replaces a loading state (see answered() for why). */
export const loaded = (page, css) => page.waitForFunction((c) => Boolean(document.querySelector(c)), css, { timeout: 15_000 });
/**
 * Waits for the n-th answer in the thread. Playwright's Firefox crashes in a later axe scan if a locator was polling
 * the turn while the page replaced it (ISSUES.md #10), so this waits inside the page and only then looks.
 */
export async function answered(page, n = 1) {
  await page.waitForFunction((k) => document.querySelectorAll("#thread .answer").length >= k, n, { timeout: 15_000 });
  return page.locator("#thread .turn").last().getByRole("article", { name: "Answer" });
}
/** Types a question into the one question box and waits for its checked answer. */
export async function ask(page, q) {
  const before = await page.locator("#thread .answer").count();
  await page.locator("#q").fill(q);
  await page.locator("#ask-btn").click();
  const answer = await answered(page, before + 1);
  await expect(answer).toBeVisible();
  return answer;
}
/** The page itself must never scroll sideways, and nothing may be cut off at the right edge. */
export async function expectNoSideScroll(page, context) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${context} scrolls sideways`).toBeLessThanOrEqual(0);
}
/** An answer in the API's shape, for the states the local library doesn't produce on demand. */
export const answerOf = (over = {}) => ({
  query: "When does a term loan become an NPA?", contextQuery: "When does a term loan become an NPA?", contextUsed: false, mode: "extractive", status: "answered", kbVersion: "test",
  sections: [{ question: "When does a term loan become an NPA?", status: "answered", confidence: { score: 0.9, label: "high" }, bullets: [{ text: "A term loan becomes an NPA when interest or an instalment of principal remains overdue for a period of more than 90 days.", cite: [1], evidence: "sourced" }] }],
  citations: [{ n: 1, docId: "rbi-irac-commercial-banks-2025", title: "Reserve Bank of India (Commercial Banks – Income Recognition, Asset Classification and Provisioning) Directions, 2025", short: "IRAC and Provisioning Directions 2025", issuer: "Reserve Bank of India", docType: "master-direction", section: "When a loan becomes a non-performing asset (NPA)", paras: "para 42", url: "https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=1", issued: "2025-11-28", status: "in-force", evidence: "sourced", lastVerified: "2026-12-15", snippet: "A term loan becomes an NPA when interest or an instalment of principal remains overdue for a period of more than 90 days.", corpus: false }],
  evidence: "sourced", notices: [], related: [], steps: [{ agent: "verifier", step: "check", ms: 2, ok: true }], traceId: "b".repeat(32), latencyMs: 1200, ...over,
});
