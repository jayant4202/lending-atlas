// Core user journeys in the real Worker (wrangler dev + local D1), across desktop and mobile browsers.
import { test, expect } from "@playwright/test";
import { expectAccessible, watchConsole, freshVisitor } from "./helpers.js";

test.beforeEach(async ({ page }, testInfo) => { await freshVisitor(page, testInfo); });

test("home: assistant plus a dashboard glance; no tagline, no portfolio link, no build line", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Home" })).toHaveAttribute("aria-selected", "true");
  // #q, not getByLabel: in Firefox, getByLabel followed by an axe scan of this page crashes the test browser (ISSUES.md).
  await expect(page.locator("#q")).toBeVisible();
  await expect(page.locator("#home-kpis .kpi")).toHaveCount(4);
  await expect(page.locator("#home-charts .chart")).toHaveCount(2);
  await expect(page.locator("body")).not.toContainText("Cited answers on Indian lending and payments rules");
  await expect(page.locator("body")).not.toContainText("Information only, not advice");
  await expect(page.locator("footer")).not.toContainText(/portfolio|jayantgoswami\.com/i);
  await expect(page.locator("body")).not.toContainText(/commit [0-9a-f]{7}|knowledge base [0-9a-f]{12}/);
  await expect(page.locator(".bg svg")).toBeAttached();
  // The background stays at the edges: no element sits in the centre band where the content is.
  const centre = await page.locator(".bg .node").evaluateAll((ns) => ns.filter((n) => { const y = n.transform.baseVal.consolidate().matrix.f; return y > 330 && y < 570; }).length);
  expect(centre).toBe(0);
  await expectAccessible(page, "home");
  expect(errors).toEqual([]);
});

// The Ask tab is a chat; Home keeps its single-question assistant. Scope every Ask locator to the panel.
const askPanel = (page) => page.locator("#panel-ask");
const askBox = (page) => askPanel(page).getByLabel("Your question");
const askBtn = (page) => askPanel(page).getByRole("button", { name: "Ask", exact: true });
const lastAnswer = (page) => askPanel(page).getByRole("article", { name: "Answer" }).last();

test("ask journey: example question → cited, checked answer → citation popover → feedback", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("/#ask");
  await expect(askPanel(page).locator("#chat-thread")).toBeAttached();
  await expect(askPanel(page).locator(".glance")).toHaveCount(0);
  await askPanel(page).getByRole("button", { name: /maximum LTV for a gold loan/ }).click();
  await expect(askBox(page)).toHaveValue(/gold loan/);
  await askBtn(page).click();
  const answer = lastAnswer(page);
  await expect(answer).toBeVisible();
  await expect(answer).toContainText("85 per cent");
  await expect(answer).toContainText("From verified sources");
  await expect(answer.locator(".badge.ev-uncertain, .badge.ev-sourced")).toHaveCount(0);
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
  await expectAccessible(page, "answer");
  expect(errors).toEqual([]);
});

test("chats: follow-up keeps context; rename, new chat, switch back, reload and delete", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("/#ask");
  await askBox(page).fill("What is the maximum LTV for a gold loan?");
  await askBox(page).press("Enter");
  await expect(lastAnswer(page)).toContainText("85 per cent");
  await expect(askBox(page)).toHaveValue("");
  await expect(askPanel(page).locator("#chat-title")).toHaveText(/maximum LTV for a gold loan/);
  await askBox(page).fill("And above 5 lakh?");
  await askBox(page).press("Enter");
  await expect(askPanel(page).locator("#chat-thread > li")).toHaveCount(2);
  await expect(lastAnswer(page).locator(".badge", { hasText: "follow-up" })).toBeVisible();
  await expect(lastAnswer(page).locator("a.cite").first()).toBeVisible();
  await expect(askPanel(page).locator("[data-meter]")).toContainText(/Questions asked 2/);
  // Rename (Escape cancels, Save keeps), then a new chat, then back to the first.
  await askPanel(page).getByRole("button", { name: "Rename" }).click();
  await askPanel(page).getByLabel("Chat name").fill("Gold loans");
  await askPanel(page).getByRole("button", { name: "Save" }).click();
  await expect(askPanel(page).locator("#chat-title")).toHaveText("Gold loans");
  await askPanel(page).getByRole("button", { name: "+ New chat" }).click();
  await expect(askPanel(page).locator("#chat-thread > li")).toHaveCount(0);
  await askBox(page).fill("When does a term loan become an NPA?");
  await askBtn(page).click();
  await expect(lastAnswer(page)).toBeVisible();
  await expect(askPanel(page).locator("#chat-list li")).toHaveCount(2);
  await askPanel(page).locator("#chat-list .chat-item", { hasText: "Gold loans" }).click();
  await expect(askPanel(page).locator("#chat-thread > li")).toHaveCount(2);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
  await expect(askPanel(page).locator("#chat-title")).toHaveText("Gold loans");
  await expect(askPanel(page).locator("#chat-thread > li")).toHaveCount(2);
  page.once("dialog", (d) => d.accept());
  await askPanel(page).getByRole("button", { name: "Delete" }).click();
  await expect(askPanel(page).locator("#chat-list li")).toHaveCount(1);
  await expectAccessible(page, "chat");
  expect(errors).toEqual([]);
});

test("Home keeps its own single answer; Ask chats don't replace it", async ({ page }) => {
  await page.goto("/");
  await page.locator("#q").fill("When does a term loan become an NPA?");
  // The background rails speed up only while an answer is being worked out.
  let release; const held = new Promise((r) => { release = r; });
  await page.route("**/api/ask", async (route) => { await held; await route.continue(); });
  await page.locator("#ask-btn").click();
  await expect(page.locator("body")).toHaveClass(/\bbusy\b/);
  release();
  await expect(page.locator("#panel-home").getByRole("article", { name: "Answer" })).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/\bbusy\b/);
  await page.getByRole("tab", { name: "Ask" }).click();
  await expect(askPanel(page).locator("#chat-thread > li")).toHaveCount(0);
});

test("no-answer: off-topic and unverified topics say so instead of guessing", async ({ page }) => {
  await page.goto("/#ask");
  await askBox(page).fill("Who won the cricket world cup?");
  await askBox(page).press("Enter");
  const answer = lastAnswer(page);
  await expect(answer).toContainText(/outside what Lending Atlas covers|couldn't find this in the knowledge base/);
  await expect(answer.locator("a.cite")).toHaveCount(0);
  await askPanel(page).getByRole("button", { name: "+ New chat" }).click();
  await askBox(page).fill("How do we prevent duplicate payments?");
  await askBtn(page).click();
  await expect(lastAnswer(page)).toContainText("duplicate payments");
  await expect(lastAnswer(page).locator("a.cite")).toHaveCount(0);
});

test("advice requests are declined with a pointer to the rules", async ({ page }) => {
  await page.goto("/#ask");
  await askBox(page).fill("Which is the best credit card for me?");
  await askBtn(page).click();
  await expect(lastAnswer(page)).toContainText("doesn't recommend specific products");
});

test("multi-part question renders a section per part and the workflow trace", async ({ page }) => {
  await page.goto("/#ask");
  await askBox(page).fill("What is the LTV for gold loans and how long can a bullet loan run?");
  await askBtn(page).click();
  const answer = lastAnswer(page);
  await expect(answer.locator(".section-q")).toHaveCount(2);
  await answer.getByText(/How this answer was made/).click();
  await expect(answer.locator(".workflow li").filter({ hasText: /verifier\.check|cache\.hit/ }).first()).toBeVisible();
});

test("mic: a second press stops listening immediately", async ({ page }) => {
  await page.addInitScript(() => {
    // A fake recogniser that, like Safari, never fires onend after stop(): only abort() is observable.
    window.__aborts = 0;
    window.SpeechRecognition = window.webkitSpeechRecognition = class { start() {} stop() {} abort() { window.__aborts++; } };
  });
  await page.goto("/#ask");
  await askPanel(page).getByRole("button", { name: "Ask by voice" }).click();
  await expect(askPanel(page).getByRole("button", { name: "Stop listening" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#chat-voice-status")).toContainText("Listening");
  await askPanel(page).getByRole("button", { name: "Stop listening" }).click();
  await expect(askPanel(page).getByRole("button", { name: "Ask by voice" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#chat-voice-status")).not.toContainText("Listening");
  expect(await page.evaluate(() => window.__aborts)).toBe(1);
});

test("dashboard: multi-colour charts with captions, custom chart and KPI persist, export uses print", async ({ page }) => {
  await page.goto("/#dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await expect(page.locator("#kpis .kpi").first()).toBeVisible();
  await expect(page.locator("#kpis .kpi", { hasText: "Test questions passed" })).toContainText("%");
  await expect(page.locator("#charts .chart").first()).toBeVisible();
  const product = page.locator("#charts .chart", { hasText: "documents per product" });
  await expect(product.locator(".c-caption")).toContainText("verified sources cover each product");
  const fills = await product.locator("svg rect").evaluateAll((rs) => new Set(rs.map((r) => getComputedStyle(r).fill)).size);
  expect(fills).toBeGreaterThan(2);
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
  await chart.locator("svg rect").first().focus();
  await expect(chart.locator(".tip")).toBeVisible();
  await chart.getByText("Show as table").click();
  await expect(chart.locator("table")).toBeVisible();
});

test("sources: verified RBI sources only, each card opens the regulator's page, filters work", async ({ page }) => {
  await page.goto("/#sources");
  await expect(page.locator(".kb-doc").first()).toBeVisible();
  const total = await page.locator(".kb-doc").count();
  expect(total).toBeGreaterThan(8);
  for (const href of await page.locator(".kb-doc").evaluateAll((as) => as.map((a) => a.getAttribute("href")))) expect(href).toMatch(/^https:\/\/(www\.)?rbi\.org\.in\//);
  await expect(page.locator(".kb-doc").first()).toHaveAttribute("target", "_blank");
  await expect(page.locator("#panel-sources")).not.toContainText(/public documents, \d+ sections|knowledge base version|uncertain/);
  await expect(page.locator(".kb-doc", { hasText: "Internal collections" })).toHaveCount(0);
  await expect(page.locator("#kb-count")).toContainText(/\d+ sources/);
  await page.getByLabel("Search sources").fill("gold");
  await expect(page.locator(".kb-doc")).not.toHaveCount(total);
  await expect(page.locator(".kb-doc").first()).toContainText(/gold/i);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.locator("#kb-filters select[name=product]").selectOption({ index: 1 });
  await expect(page.locator("#kb-count")).not.toContainText(`${total} sources`);
  await expectAccessible(page, "sources");
});

test("status: services × status/metrics matrix, canary answer check passes", async ({ page }) => {
  await page.goto("/#status");
  await expect(page.locator("#status-summary .overall")).toContainText(/All systems operational|degraded/);
  const matrix = page.getByRole("table", { name: "Service status and key metrics" });
  await expect(matrix).toBeVisible();
  await expect(matrix.locator("tbody tr:not(.group)")).toHaveCount(10);
  await expect(matrix.getByRole("row", { name: /Source corpus/ })).toBeVisible();
  await expect(matrix.getByRole("row", { name: /Answer agents/ })).toContainText("Maker–checker approved");
  await expect(matrix.getByRole("row", { name: /Live AI generation/ })).toContainText("Off by design");
  await expect(page.locator("#status-summary")).toContainText("API requests, 24 h");
  await expectAccessible(page, "status");
});

test("how it works: select a stage, play the flow", async ({ page }) => {
  await page.goto("/#how");
  await expect(page.getByRole("heading", { name: "How it works", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: /Checker/ }).click();
  await expect(page.locator("#stage-detail")).toContainText("verifies every point");
  await page.getByRole("button", { name: /Play the flow/ }).click();
  await expect(page.locator("#stage-detail")).toContainText("Privacy guard");
  await expectAccessible(page, "how it works");
});

test("how to use: interactive steps, Try it fills the box without asking", async ({ page }) => {
  await page.goto("/#guide");
  await expect(page.locator("#guide-limits")).toContainText(/can ask (one question|\d+ questions) every 7 days/);
  await page.getByRole("button", { name: "Next →" }).click();
  await expect(page.getByRole("tab", { name: /Read the checked answer/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /Ask a question/ }).click();
  await expectAccessible(page, "guide");
  await page.getByRole("button", { name: "Try this question" }).click();
  await expect(page).toHaveURL(/#ask$/);
  await expect(askBox(page)).toHaveValue(/gold loan/);
  await expect(askPanel(page).getByRole("article", { name: "Answer" })).toHaveCount(0);
});

test("footer pages open in the same tab: About, Disclaimer, Privacy, Licence, Version history", async ({ page }) => {
  await page.goto("/");
  const pages = [["About", "About Lending Atlas", "banks, NBFCs and fintechs"], ["Disclaimer", "Disclaimer", "isn't legal, regulatory"], ["Privacy", "Privacy", "deleted automatically after 30 days"], ["Licence", "Licence", "Proprietary software"], ["Version history", "Version history", "1.2.0"]];
  for (const [link, heading, text] of pages) {
    await page.locator("footer").getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await expect(page.locator("main")).toContainText(text);
    expect(page.context().pages()).toHaveLength(1);
  }
  await expect(page.getByRole("tab", { name: "About" })).toHaveCount(0);
  await expectAccessible(page, "version history");
  await page.getByRole("link", { name: "Lending Atlas home" }).click();
  await expect(page).toHaveURL(/#home$/);
  await expect(page.getByRole("tab", { name: "Home" })).toHaveAttribute("aria-selected", "true");
});

test("tabs: keyboard navigation with arrow keys and deep links", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard navigation is a desktop concern");
  await page.goto("/#ask");
  await page.getByRole("tab", { name: "Ask" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Dashboard" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/#dashboard$/);
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "How to use" })).toBeFocused();
  await page.keyboard.press("/");
  await expect(askBox(page)).toBeFocused();
});

test("theme menu: choose Light, persists, then Dark", async ({ page }) => {
  await page.goto("/");
  const btn = page.getByRole("button", { name: /Change theme/ });
  await btn.click();
  await expect(page.getByRole("menu", { name: "Theme" })).toBeVisible();
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("menu", { name: "Theme" })).toBeHidden();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expectAccessible(page, "light theme");
  await btn.click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.waitForTimeout(400); // let the 0.15 s colour transitions settle before measuring contrast
  await expectAccessible(page, "dark theme");
});
