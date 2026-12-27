import { defineConfig, devices } from "@playwright/test";

// Post-deploy regression against production (read-only plus at most one question per browser).
// BASE_URL overrides the target, e.g. a preview deployment.
export default defineConfig({
  testDir: "tests/live",
  retries: 1,
  workers: 2,
  timeout: 45_000,
  reporter: process.env.CI ? [["github"], ["html", { open: "never", outputFolder: "playwright-report-live" }]] : [["list"]],
  // Labels these requests as ours, so the dashboard leaves them out of visitor figures. It changes nothing else.
  use: { extraHTTPHeaders: { "x-traffic": "test" }, baseURL: process.env.BASE_URL || "https://lending-atlas.apps.jayantgoswami.com" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-safari", use: { ...devices["iPhone 14"] } },
  ],
});
