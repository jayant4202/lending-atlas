// TEMPORARY: remove before 2.0.0 is merged.
import base from "./playwright.config.js";
export default { ...base, retries: 0, workers: 2, forbidOnly: false, webServer: { ...base.webServer, reuseExistingServer: true }, reporter: [["./tests/diagnose/reporter.mjs"]], projects: [
  { ...base.projects.find((p) => p.name === "firefox"), name: "real", testMatch: "app.spec.js" },
  { ...base.projects.find((p) => p.name === "firefox"), name: "cases", testDir: "tests/diagnose" },
  { ...base.projects.find((p) => p.name === "firefox"), name: "untraced", testDir: "tests/diagnose", grep: /control/, use: { ...base.projects.find((p) => p.name === "firefox").use, trace: "off" } },
] };
