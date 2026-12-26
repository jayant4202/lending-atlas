// Post-deploy regression against production. Read-only, except one question per browser project
// (costs nothing: live generation is off). EXPECT_COMMIT (set by CI) must match /api/health.
// Selectors use ids and roles, not marketing copy, so a wording change can't break the release gate.
// The same file runs before release against a local Worker (npm run test:live:local).
import { test, expect } from "@playwright/test";

const SCREENS = ["sources", "how", "ask"];
const FOOTER_PAGES = [["Dashboard", "view-dashboard"], ["Status", "view-status"], ["About", "view-about"], ["Disclaimer", "view-disclaimer"], ["Privacy", "view-privacy"], ["Licence", "view-licence"], ["Version history", "view-versions"]];
// Answering costs a visitor their weekly question; a limit or capacity notice is a correct response too.
const LIMIT_CODES = ["weekly_limit", "daily_capacity"];

test("deployed commit and health", async ({ request }) => {
  const h = await (await request.get("/api/health")).json();
  expect(["operational", "degraded"]).toContain(h.status);
  if (process.env.EXPECT_COMMIT) expect(process.env.EXPECT_COMMIT.startsWith(h.commit) || h.commit.startsWith(process.env.EXPECT_COMMIT)).toBe(true);
  expect(h.services.find((s) => s.id === "agents").status).toBe("operational");
  expect(h.services.find((s) => s.id === "quota").status).toBe("operational");
  expect(h.services.find((s) => s.id === "generation").status).toBe("disabled");
});

test("home page loads with security headers and no console errors", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  const res = await page.goto("/");
  expect(res.headers()["content-security-policy"]).toContain("default-src 'self'");
  expect(res.headers()["strict-transport-security"]).toContain("max-age=63072000");
  expect(res.headers()["cache-control"], "edge must not inject scripts (Web Analytics off)").toContain("no-transform");
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
  const home = page.locator("#view-ask");
  await expect(home.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(home.locator("#q")).toBeVisible();
  await expect(page.locator("#tries button").first()).toBeVisible();
  for (const id of SCREENS) {
    const link = page.getByRole("navigation", { name: "Main" }).locator(`a[href="#${id}"]`);
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page.locator(`#view-${id} h1`)).toBeVisible();
  }
  for (const [name, id] of FOOTER_PAGES) {
    await page.getByRole("contentinfo").getByRole("link", { name, exact: true }).click();
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("one real question is answered with citations", async ({ page }) => {
  await page.goto("/");
  const home = page.locator("#view-ask");
  // The projects share the runner's IP, so an earlier one may have used the week's question. The page then turns
  // Ask off, which is the right response. Wait until it knows, or the click below waits for a button that never enables.
  await expect(page.locator("#q-note[data-ready]")).toBeAttached({ timeout: 15_000 });
  if (await home.locator("#ask-btn").isDisabled()) { await expect(home.locator("#q-note")).toContainText(/\d/); return; }
  await home.locator("#q").fill("When does a term loan become an NPA?");
  await home.locator("#ask-btn").click();
  const answer = home.getByRole("article", { name: "Answer" }).or(home.getByRole("alert"));
  await expect(answer).toBeVisible({ timeout: 15_000 });
  const code = await answer.getAttribute("data-code");
  if (LIMIT_CODES.includes(code)) return; // the runner's IP already used this week's question
  expect(code, "an error card other than a limit notice is a failure").toBeNull();
  const cite = home.locator(".cite").first();
  if ((await cite.getAttribute("aria-expanded")) === "false") await cite.click();
  await expect(home.locator(".source a").first()).toHaveAttribute("href", /rbi\.org\.in/);
});
