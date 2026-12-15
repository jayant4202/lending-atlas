import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

/** Fails the test on any serious or critical WCAG 2.2 AA violation. */
export async function expectAccessible(page, context = "page") {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`), `${context} accessibility`).toEqual([]);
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
