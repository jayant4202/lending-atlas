// TEMPORARY: remove before 2.0.0 is merged. Firefox crashes on GitHub's Linux runners, never on a Mac, once the
// dashboard's "Add your own charts and figures" is open. This switches off one suspect at a time and reports which
// change stops the crash. It needs a local server on port 8798 and prints one GitHub notice, readable without sign-in.
import { firefox } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const URL_ = "http://localhost:8798/", RUNS = Number(process.env.RUNS || 2), LIMIT = 9000;
const VARIANTS = {
  "as released": {},
  "no trace": { trace: false },
  "no text-wrap": { css: "h1,h2,h3,p{text-wrap:wrap!important}" },
  "no columns": { css: ".cards{columns:auto!important}" },
  "no smooth scroll": { reduce: true },
  "no form grid": { css: ".builder .filters,.builder label{display:block!important}" },
  "no selects": { strip: "#builder select" },
  "no text fields": { strip: "#builder input" },
  "no forms": { strip: "#builder form" },
  "plain font": { css: ":root{--font:'Liberation Sans',sans-serif!important}" },
};
const within = (p, ms = LIMIT) => Promise.race([p.then(() => "ok", (e) => e.message.split("\n")[0].slice(0, 120)), new Promise((r) => setTimeout(r, ms, "NO REPLY"))]);
const own = () => localStorage.setItem("la-dashboard", JSON.stringify({ kpis: [{ id: "evalMrr" }], charts: [{ id: "kb_docs_by_type", type: "bar", title: "My doc mix" }] }));
const telling = (l) => /crash|assert|MOZ_|signal|SIG|out of memory|OOM|#0\d/i.test(l);

async function run({ css, strip, reduce, trace = true }) {
  const said = [], browser = await firefox.launch({ logger: { isEnabled: (n) => n === "browser", log: (_, __, m) => { const l = String(m); if (telling(l) && said.length < 6) said.push(l.slice(0, 220)); } } });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: reduce ? "reduce" : null }), page = await context.newPage();
  if (trace) await context.tracing.start({ screenshots: true, snapshots: true, sources: true }); // as the real tests do
  let crashed = false; page.on("crash", () => { crashed = true; });
  if (css) await page.route("**/styles.css*", async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: `${await res.text()}\n${css}` }); });
  await page.addInitScript(own);
  const alive = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(document.body.offsetHeight))));
  const steps = {
    load: async () => { await page.goto(`${URL_}#dashboard`); await page.waitForFunction(() => document.querySelector(".card")); },
    strip: () => (strip ? page.evaluate((s) => { for (const n of document.querySelectorAll(s)) n.remove(); }, strip) : Promise.resolve()),
    open: () => page.getByText("Add your own charts and figures").click(),
    wait: async () => { for (let i = 0; i < 8; i++) { await alive(); await page.waitForTimeout(250); } },
    table: () => page.locator('[data-chart="kb_docs_by_product"]').getByText("Show as a table").click(),
    axe: () => new AxeBuilder({ page }).analyze(),
    button: () => page.locator("#export-pdf").hover(),
    end: alive,
  };
  let result = "ok";
  for (const [name, step] of Object.entries(steps)) { const r = await within(step()); if (r !== "ok" || crashed) { result = `${name}: ${crashed ? "CRASH" : r}`; break; } }
  await within(browser.close(), 4000);
  return result + (said.length ? ` [${[...new Set(said)].join(" / ")}]` : "");
}
/** The follow-up test once reported a small touch target; this names it. */
async function targets() {
  const browser = await firefox.launch(), page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(), found = [];
  await page.goto(URL_);
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
  for (const [i, q] of ["What is the maximum LTV for a gold loan?", "And above 5 lakh?", "When does a term loan become an NPA?"].entries()) {
    await page.locator("#q").fill(q);
    await page.locator("#ask-btn").click();
    await page.waitForFunction((n) => document.querySelectorAll("#thread .answer").length > n, i);
    for (let k = 0; k < 4; k++) for (const v of (await new AxeBuilder({ page }).withRules(["target-size"]).analyze()).violations) found.push(`turn ${i + 1} scan ${k + 1}: ${v.nodes[0].html.slice(0, 140)} | ${v.nodes[0].any[0]?.message}`);
  }
  await browser.close();
  return found.length ? found.join("\n") : "none found";
}

const jobs = Object.entries(VARIANTS).flatMap(([name, v]) => Array.from({ length: RUNS }, () => [name, v])), lines = new Map();
await Promise.all([0, 1].map(async () => { for (let j; (j = jobs.shift());) { const r = await run(j[1]).catch((e) => `ERROR ${e.message.split("\n")[0]}`); lines.set(j[0], [...(lines.get(j[0]) || []), r]); console.log(j[0], "->", r); } }));
const report = [...lines].map(([n, r]) => `${n}: ${r.join(" | ")}`).join("\n") + `\nsmall targets: ${await targets().catch((e) => e.message.split("\n")[0])}`;
console.log(`::notice title=Firefox diagnosis::${report.replaceAll("%", "%25").replaceAll("\n", "%0A")}`);
process.exit();
