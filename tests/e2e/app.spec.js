// Core user journeys in the real Worker (wrangler dev + local D1), across desktop and mobile browsers.
import { test, expect } from "@playwright/test";
import { expectAccessible, watchConsole, freshVisitor } from "./helpers.js";

test.beforeEach(async ({ page }, testInfo) => { await freshVisitor(page, testInfo); });

test("ask journey: example question → cited, checked answer → citation popover → feedback", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Ask about lending/ })).toBeVisible();
  await page.getByRole("button", { name: /maximum LTV for a gold loan/ }).click();
  await expect(page.getByLabel("Your question")).toHaveValue(/gold loan/);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const answer = page.getByRole("article", { name: "Answer" });
  await expect(answer).toBeVisible();
  await expect(answer).toContainText("85 per cent");
  await expect(answer.locator(".badge.ev-sourced").first()).toBeVisible();
  await expect(answer.getByRole("heading", { name: "Sources" })).toBeVisible();
  const cite = answer.locator("a.cite").first();
  await expect(cite).toHaveAttribute("href", /^https:\/\/(www\.)?rbi\.org\.in\//);
  await expect(cite).toHaveAttribute("rel", /noopener/);
  await cite.focus();
  const pop = page.getByRole("tooltip");
  await expect(pop).toBeVisible();
  await expect(pop).toContainText("Gold and Silver Collateral");
  await expect(pop).toContainText("verified");
  await page.getByRole("button", { name: "Not helpful" }).click();
  await page.getByLabel("What was wrong?").selectOption("incomplete");
  await expect(answer).toContainText("logged for review");
  await expect(page.locator("#quota")).toContainText("questions left");
  await expectAccessible(page, "answer");
  expect(errors).toEqual([]);
});

test("no-answer: off-topic question says so instead of guessing", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Your question").fill("Who won the cricket world cup?");
  await page.keyboard.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
  const answer = page.getByRole("article", { name: "Answer" });
  await expect(answer).toContainText(/outside what Lending Atlas covers|couldn't find this in the knowledge base/);
  await expect(answer.locator("a.cite")).toHaveCount(0);
});

test("advice requests are declined with a pointer to the rules", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Your question").fill("Which is the best credit card for me?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("article", { name: "Answer" })).toContainText("doesn't recommend specific products");
});

test("multi-part question renders a section per part and the workflow trace", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Your question").fill("What is the LTV for gold loans and how long can a bullet loan run?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const answer = page.getByRole("article", { name: "Answer" });
  await expect(answer.locator(".section-q")).toHaveCount(2);
  await answer.getByText(/How this answer was made/).click();
  // First run shows the agent steps; a repeat question is served from the edge cache and says so.
  await expect(answer.locator(".workflow li").filter({ hasText: /verifier\.check|cache\.hit/ }).first()).toBeVisible();
});

test("dashboard: KPIs and charts render, custom chart and KPI persist, export uses print", async ({ page }) => {
  await page.goto("/#dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.locator(".kpi").first()).toBeVisible();
  await expect(page.locator(".kpi", { hasText: "Eval pass rate" })).toContainText("%");
  await expect(page.locator("#charts .chart").first()).toBeVisible();
  const before = await page.locator("#charts .chart").count();
  await page.getByText("Build your own chart or KPI", { exact: true }).click();
  await page.locator("#cb-dataset").selectOption("kb_docs_by_type");
  await page.locator("#cb-title").fill("My doc mix");
  await page.getByRole("button", { name: "Add chart" }).click();
  await expect(page.locator("#charts .chart")).toHaveCount(before + 1);
  await expect(page.getByRole("heading", { name: "My doc mix" })).toBeVisible();
  await page.locator("#kb-metric").selectOption("evalMrr");
  await page.getByRole("button", { name: "Add KPI" }).click();
  await expect(page.locator(".kpi", { hasText: "Retrieval MRR" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "My doc mix" })).toBeVisible();
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await page.getByRole("button", { name: "Export PDF" }).click();
  expect(await page.evaluate(() => window.__printed)).toBe(1);
  await expect(page.locator("body")).toHaveClass(/printing-dashboard/);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#panel-ask")).toBeHidden();
  await expect(page.locator("#print-head")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "Remove chart My doc mix" }).click();
  await expect(page.locator("#charts .chart")).toHaveCount(before);
  await expectAccessible(page, "dashboard");
});

test("chart tooltip appears on hover and focus; table view available", async ({ page }) => {
  await page.goto("/#dashboard");
  const chart = page.locator("#charts .chart", { hasText: "documents per product" });
  const bar = chart.locator("rect.bar").first();
  await bar.focus();
  await expect(chart.locator(".tip")).toBeVisible();
  await chart.getByText("Show as table").click();
  await expect(chart.locator("table")).toBeVisible();
});

test("sources: lists public documents with evidence labels and filters", async ({ page }) => {
  await page.goto("/#sources");
  await expect(page.locator(".kb-doc").first()).toBeVisible();
  const total = await page.locator(".kb-doc").count();
  expect(total).toBeGreaterThan(10);
  await expect(page.locator(".kb-doc", { hasText: "Internal collections" })).toHaveCount(0);
  await page.getByLabel("Filter sources").fill("gold");
  await expect(page.locator(".kb-doc")).not.toHaveCount(total);
  await expect(page.locator(".kb-doc").first()).toContainText(/gold/i);
  await expectAccessible(page, "sources");
});

test("status: every service reports, canary answer check passes", async ({ page }) => {
  await page.goto("/#status");
  await expect(page.locator("#status-overall")).toHaveText(/All systems operational|degraded/);
  await expect(page.locator(".status-list li")).toHaveCount(9);
  await expect(page.locator(".status-list li", { hasText: "Answer agents" })).toContainText("Maker–checker approved");
  await expect(page.locator(".status-list li", { hasText: "Live AI generation" })).toContainText("Off by design");
  await expectAccessible(page, "status");
});

test("guide and about: usage limits, privacy and licence are stated", async ({ page }) => {
  await page.goto("/#guide");
  await expect(page.getByRole("heading", { name: "How to use Lending Atlas" })).toBeVisible();
  await expect(page.locator("#guide-limits")).toContainText("every 7 days");
  await expectAccessible(page, "guide");
  await page.getByRole("link", { name: "Privacy and licence" }).click();
  await expect(page.getByRole("heading", { name: "About, privacy and licence" })).toBeVisible();
  await expect(page.locator("#panel-about")).toContainText("MIT licence");
  await expect(page.locator("#panel-about")).toContainText("deleted automatically after 30 days");
  await expectAccessible(page, "about");
});

test("tabs: keyboard navigation with arrow keys and deep links", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard navigation is a desktop concern");
  await page.goto("/#ask");
  await page.getByRole("tab", { name: "Ask" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Dashboard" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/#dashboard$/);
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "About" })).toBeFocused();
  await page.keyboard.press("/");
  await expect(page.getByLabel("Your question")).toBeFocused();
});

test("theme toggle cycles and persists", async ({ page }) => {
  await page.goto("/");
  const btn = page.locator("#theme-toggle");
  await btn.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expectAccessible(page, "light theme");
  await btn.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
