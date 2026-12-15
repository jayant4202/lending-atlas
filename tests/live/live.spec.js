// Post-deploy regression against production. Read-only, except one question per browser project
// (costs nothing: live generation is off). EXPECT_COMMIT (set by CI) must match /api/health.
import { test, expect } from "@playwright/test";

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
  const res = await page.goto("/");
  expect(res.headers()["content-security-policy"]).toContain("default-src 'self'");
  expect(res.headers()["strict-transport-security"]).toContain("max-age=63072000");
  await expect(page.getByRole("heading", { name: /Ask about lending/ })).toBeVisible();
  await expect(page.locator("#examples button").first()).toBeVisible();
  for (const tab of ["Dashboard", "Sources", "Status", "How to use", "About"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.locator(".panel:not([hidden]) h1")).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("one real question is answered with citations", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Your question").fill("When does a term loan become an NPA?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const answer = page.getByRole("article", { name: "Answer" }).or(page.getByRole("alert"));
  await expect(answer).toBeVisible();
  // A weekly-limit alert is acceptable when the runner's IP already used its pass.
  const text = await answer.textContent();
  if (!/Weekly limit/.test(text)) await expect(page.locator("a.cite").first()).toHaveAttribute("href", /rbi\.org\.in/);
});
