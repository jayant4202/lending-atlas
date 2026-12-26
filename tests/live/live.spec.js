// Post-deploy regression against production. Read-only, except one question per browser project
// (costs nothing: live generation is off). EXPECT_COMMIT (set by CI) must match /api/health.
// Selectors use ids and roles, not marketing copy, so a wording change can't break the release gate.
// The same file runs before release against a local Worker (npm run test:live:local).
import { test, expect } from "@playwright/test";

const TABS = ["home", "ask", "dashboard", "sources", "status", "how", "guide"];
const FOOTER_PAGES = [["About", "page-about"], ["Disclaimer", "page-disclaimer"], ["Privacy", "page-privacy"], ["Licence", "page-licence"], ["Version history", "page-versions"]];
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
  const home = page.locator("#panel-home");
  await expect(home.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(home.locator("#q")).toBeVisible();
  await expect(page.locator("#examples button").first()).toBeVisible();
  for (const id of TABS) {
    await page.locator(`#tab-${id}`).click();
    await expect(page.locator(`#tab-${id}`)).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(`#panel-${id}`)).toBeVisible();
    await expect(page.locator(`#panel-${id} h1`)).toBeAttached();
  }
  for (const [name, id] of FOOTER_PAGES) {
    await page.getByRole("contentinfo").getByRole("link", { name, exact: true }).click();
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("one real question is answered with citations", async ({ page }) => {
  await page.goto("/");
  const home = page.locator("#panel-home");
  // The projects share the runner's IP, so an earlier one may have used the week's question. The page then turns
  // Ask off, which is the right response. Wait until it knows, or the click below waits for a button that never enables.
  const used = page.locator("#quota .used");
  await expect(used.or(page.locator("#quota .pill", { hasText: /ready|free questions|left/ })).first()).toBeVisible({ timeout: 15_000 });
  if (await used.count()) { await expect(home.locator("#ask-btn")).toBeDisabled(); return; }
  await home.locator("#q").fill("When does a term loan become an NPA?");
  await home.locator("#ask-btn").click();
  const answer = home.getByRole("article", { name: "Answer" }).or(home.getByRole("alert"));
  await expect(answer).toBeVisible({ timeout: 15_000 });
  const code = await answer.getAttribute("data-code");
  if (LIMIT_CODES.includes(code)) return; // the runner's IP already used this week's question
  expect(code, "an error card other than a limit notice is a failure").toBeNull();
  await expect(home.locator("a.cite").first()).toHaveAttribute("href", /rbi\.org\.in/);
});
