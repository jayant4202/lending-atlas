// Every screen and every answer state, at every width we support, in both themes: nothing scrolls sideways, touch
// targets are big enough and the contrast is readable. One browser is enough for layout, so this runs in Chromium.
import { test, expect } from "@playwright/test";
import { answerOf, expectAccessible, expectNoSideScroll, freshVisitor, loaded } from "./helpers.js";

const SIZES = [[320, 640], [375, 812], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [844, 390], [720, 450]]; // the last two: a phone on its side, and 1440 px at 200% zoom
const SCREENS = ["home", "sources", "how", "dashboard", "status", "about", "disclaimer", "privacy", "licence", "versions"];
const base = answerOf(), none = { status: "no_answer", bullets: [], reason: "not_in_kb" };
const related = [{ docId: "x", short: "IRAC and Provisioning Directions 2025", section: "Out of order status for overdraft and cash credit", url: "https://www.rbi.org.in/x" }];
const usage = { enabled: true, state: "used", questionsUsed: 1, questionsLeft: 0, questionsPerSession: 1, nextSessionAt: "2027-01-02T10:00:00.000Z" };
const fail = (status, code, message, more = {}) => ({ status, json: { error: { code, message, retryable: status >= 500, traceId: "a".repeat(32), ...more } } });
const STATES = {
  answered: { json: base },
  withdrawn: { json: answerOf({ notices: ["This source has been withdrawn."], citations: [{ ...base.citations[0], status: "withdrawn", withdrawnOn: "2025-12-04" }] }) },
  weak: { json: answerOf({ sections: [{ ...base.sections[0], confidence: { score: 0.4, label: "low" } }] }) },
  "partly answered": { json: answerOf({ status: "partial", sections: [base.sections[0], { question: "And what is the rule for crypto loans?", ...none }] }) },
  "not covered": { json: answerOf({ status: "no_answer", reason: "not_in_kb", message: "x", sections: [{ question: "x", ...none }], citations: [], related }) },
  "limit used": fail(429, "weekly_limit", "Used.", { usage }),
  "rate limited": fail(429, "rate_limited", "Too many requests. Please wait a minute."),
  "server error": fail(503, "service_unavailable", "The search service is temporarily unavailable. Please try again in a moment."),
  offline: "abort",
};
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "layout is checked once, at explicit sizes");
test.beforeEach(async ({ page }, testInfo) => { await freshVisitor(page, testInfo); });
const theme = (page, t) => page.addInitScript((v) => localStorage.setItem("la-theme", v), t);
async function sendWith(page, reply) {
  await page.unroute("**/api/ask").catch(() => {});
  await page.route("**/api/ask", (r) => (reply === "abort" ? r.abort("failed") : r.fulfill(reply)));
  await page.locator("#q").fill(base.query);
  await page.locator("#ask-btn").click();
  await expect(page.locator("#thread .turn").last().locator(".answer, .failed")).toBeVisible();
}

for (const [w, h] of SIZES) test(`${w} x ${h}: no screen or answer state scrolls sideways`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h });
  for (const s of SCREENS) {
    await page.goto(`/#${s}`);
    if (["sources", "dashboard", "status"].includes(s)) await expect(page.locator(`#view-${s} :is(.doc, .card, .services li)`).first()).toBeVisible();
    await expectNoSideScroll(page, `${s} at ${w}`);
  }
  for (const [name, reply] of Object.entries(STATES)) {
    await page.goto("/#home");
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
    await sendWith(page, reply);
    const cite = page.locator(".cite").first();
    if (await cite.count() && (await cite.getAttribute("aria-expanded")) === "false") await cite.click();
    await expectNoSideScroll(page, `${name} at ${w}`);
    await expect(page.locator("#q"), `${name} at ${w} keeps the question box`).toBeVisible();
  }
});

// Each system has its own font, and Linux's is much wider than a Mac's. Verdana and DejaVu Sans stand in for it anywhere.
test("320 x 640 with a wide system font: nothing scrolls sideways", async ({ page }) => {
  await page.route("**/styles.css*", async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: (await res.text()).replace(/--font: [^;]+;/, '--font: Verdana, "DejaVu Sans", sans-serif;') }); });
  await page.setViewportSize({ width: 320, height: 640 });
  for (const s of SCREENS) {
    await page.goto(`/#${s}`);
    if (["sources", "dashboard", "status"].includes(s)) await loaded(page, `#view-${s} :is(.doc, .card, .services li)`);
    await expectNoSideScroll(page, `${s} with a wide font`);
    expect(await page.locator(".nav a").evaluateAll((as) => Math.min(...as.map((a) => { const r = document.createRange(); r.selectNodeContents(a); const t = r.getBoundingClientRect(); return Math.min(t.left, innerWidth - t.right); }))), "menu labels keep clear of the edge").toBeGreaterThanOrEqual(8);
  }
  await page.goto("/#home");
  await sendWith(page, { json: base });
  await page.locator(".cite").first().click();
  await expectNoSideScroll(page, "answered with a wide font");
});

for (const t of ["dark", "light"]) {
  test(`${t}: every screen is readable`, async ({ page }) => {
    await theme(page, t);
    for (const s of SCREENS) {
      await page.goto(`/#${s}`);
      if (["sources", "dashboard", "status"].includes(s)) await expect(page.locator(`#view-${s} :is(.doc, .card, .services li)`).first()).toBeVisible();
      await expectAccessible(page, `${t} ${s}`);
    }
  });
  for (const width of [375, 1280]) test(`${t}: every answer state is readable at ${width}`, async ({ page }) => {
    await theme(page, t);
    await page.setViewportSize({ width, height: 850 });
    for (const [name, reply] of Object.entries(STATES)) {
      await page.goto("/#home");
      await page.reload();
      await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
      await sendWith(page, reply);
      const cite = page.locator(".cite").first();
      if (await cite.count() && (await cite.getAttribute("aria-expanded")) === "false") await cite.click();
      await expectAccessible(page, `${t} ${name} at ${width}`);
    }
  });
}

test("phone: navigation is in view and touch targets are at least 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const s of ["home", "sources", "how", "dashboard", "status"]) {
    await page.goto(`/#${s}`);
    for (const name of ["Ask", "Sources", "How it works"]) await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name })).toBeInViewport({ ratio: 1 });
    const small = await page.evaluate(() => [...document.querySelectorAll("button, summary, select, input, nav a, .doc a, .shelf a")].filter((n) => n.checkVisibility() && n.getBoundingClientRect().height < 43.5).map((n) => n.id || n.textContent.trim().slice(0, 30)));
    expect(small, s).toEqual([]);
  }
});
