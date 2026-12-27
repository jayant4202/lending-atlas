import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run against `wrangler dev` with a fresh local D1 (npm run dev:e2e): the real
// Worker, headers, routing, quota and database. ENVIRONMENT=test keeps the production CSP except
// `upgrade-insecure-requests`, which WebKit would otherwise apply to http://localhost.
// Live generation is off, as in production.
const PORT = 8798;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 30_000,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // The post-deploy suite (tests/live) also runs here, against the local Worker, so a UI change that
    // would break the production gate fails before release (it did in 1.2.0).
    { name: "live-suite", testDir: "tests/live", use: { ...devices["Desktop Chrome"], extraHTTPHeaders: { "x-traffic": "test" } } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "tablet", use: { ...devices["iPad (gen 7)"] } },
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
    { name: "mobile-safari", use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    command: "npm run dev:e2e",
    url: `http://localhost:${PORT}/api/health/live`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { WRANGLER_SEND_METRICS: "false" },
  },
});
