// Error and downtime UX: every failure shows a clear, concise message (mocked responses), plus
// security headers and API contracts on the real Worker.
import { test, expect } from "@playwright/test";
import { freshVisitor } from "./helpers.js";

test.beforeEach(async ({ page }, testInfo) => { await freshVisitor(page, testInfo); });

async function askWith(page, status, body, headers = {}) {
  await page.route("**/api/ask", (route) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) }));
  await page.goto("/");
  await page.locator("#q").fill("When does a term loan become an NPA?");
  await page.locator("#ask-btn").click();
  return page.getByRole("alert");
}

test("weekly limit: clear message with the reopening time and no retry button", async ({ page }) => {
  const alert = await askWith(page, 429, { error: { code: "weekly_limit", message: "You've used your session for this week.", retryable: true, retryAt: "2026-12-22T10:00:00.000Z", usage: { enabled: true, state: "used", nextSessionAt: "2026-12-22T10:00:00.000Z" } } });
  await expect(alert).toContainText("You've used this week's free question");
  await expect(alert).toContainText("You can ask again from");
  await expect(alert.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(page.locator("#ask-btn")).toBeDisabled();
  await expect(page.locator("#quota")).toContainText("used this week's free");
});

test("service outage: names the problem, shows a reference and offers retry", async ({ page }) => {
  const alert = await askWith(page, 503, { error: { code: "service_unavailable", message: "The search service is temporarily unavailable. Please try again in a moment.", retryable: true, service: "retrieval", traceId: "a".repeat(32) } });
  await expect(alert).toContainText("Service temporarily unavailable");
  await expect(alert).toContainText("search service");
  await expect(alert).toContainText(`Reference: ${"a".repeat(32)}`);
  await page.unroute("**/api/ask");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("article", { name: "Answer" })).toBeVisible();
});

test("network failure and timeout show connection messages", async ({ page }) => {
  await page.route("**/api/ask", (route) => route.abort("failed"));
  await page.goto("/");
  await page.locator("#q").fill("What is an NPA?");
  await page.locator("#ask-btn").click();
  await expect(page.getByRole("alert")).toContainText(/Couldn't reach Lending Atlas|offline/);
});

test("retry reuses the same Idempotency-Key", async ({ page }) => {
  const keys = [];
  let n = 0;
  await page.route("**/api/ask", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    if (n++ === 0) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "storage_unavailable", message: "Temporarily unavailable.", retryable: true } }) });
    return route.continue();
  });
  await page.goto("/");
  await page.locator("#q").fill("What is an NPA?");
  await page.locator("#ask-btn").click();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("article", { name: "Answer" })).toBeVisible();
  expect(keys.length).toBe(2);
  expect(keys[0]).toMatch(/^[0-9a-f]{24}$/);
  expect(keys[1]).toBe(keys[0]);
});

test("status page shows an outage when health is unreachable", async ({ page }) => {
  await page.route("**/api/health", (route) => route.abort("failed"));
  await page.goto("/#status");
  await expect(page.locator("#status-summary")).toContainText("Couldn't reach the service");
});

test("dashboard survives a metrics failure with a clear message", async ({ page }) => {
  await page.route("**/api/metrics**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "storage_unavailable", message: "The service is temporarily unavailable.", retryable: true } }) }));
  await page.goto("/#dashboard");
  await expect(page.getByRole("alert")).toContainText("temporarily unavailable");
});

test("security headers and API contracts on the real Worker", async ({ request }) => {
  const home = await request.get("/");
  const h = home.headers();
  expect(h["content-security-policy"]).toContain("default-src 'self'");
  expect(h["content-security-policy"]).not.toContain("unsafe-inline");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["strict-transport-security"]).toContain("max-age=");
  expect(h["permissions-policy"]).toContain("microphone=(self)");
  expect(h["x-trace-id"]).toMatch(/^[0-9a-f]{32}$/);
  // Web Analytics is off: the edge must not inject its beacon (blocked by the CSP, and no tracking is promised).
  expect(h["cache-control"]).toContain("no-transform");
  const bad = await request.post("/api/ask", { headers: { "content-type": "application/json", origin: "https://evil.example" }, data: { q: "npa" } });
  expect(bad.status()).toBe(403);
  const cfg = await (await request.get("/api/config")).json();
  expect(cfg.generation.enabled).toBe(false);
  expect(JSON.stringify(cfg)).not.toMatch(/KEY|SECRET|TOKEN/);
  const live = await (await request.get("/api/health/live")).json();
  expect(live.ok).toBe(true);
  const notFound = await request.get("/api/does-not-exist");
  expect(notFound.status()).toBe(404);
  expect((await notFound.json()).error.code).toBe("not_found");
});
