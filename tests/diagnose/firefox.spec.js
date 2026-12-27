// TEMPORARY: remove before 2.0.0 is merged. The failing dashboard test, with one suspect switched off at a time.
import { test, expect } from "@playwright/test";
import { expectAccessible, freshVisitor, loaded } from "../e2e/helpers.js";

const CASES = {
  control: {}, "old columns": { css: ".cards{display:block!important;columns:24rem!important;column-gap:1rem!important}.card{margin-bottom:1rem!important;break-inside:avoid!important}" }, "no visitor data": { empty: true }, "no extra headers": { plain: true }, "no text-wrap": { css: "*{text-wrap:wrap!important}" },
  "no forms": { strip: "#builder form" }, "no selects": { strip: "#builder select" }, "plain font": { css: ":root{--font:'Liberation Sans',sans-serif!important}" },
  "builder closed": { closed: true }, "no table": { noTable: true }, "no role lookup": { noRole: true }, "no axe": { noAxe: true }, "no top link": { css: "#top-link{display:none!important}" },
};
const own = () => localStorage.setItem("la-dashboard", JSON.stringify({ kpis: [{ id: "evalMrr" }], charts: [{ id: "kb_docs_by_type", type: "bar", title: "My doc mix" }] }));
/** Frames drawn, scroll events and changes to the page in half a second: a page at rest shows many frames and no changes. */
const beat = (page) => Promise.race([page.evaluate(() => new Promise((done) => {
  let frames = 0, scrolls = 0, changes = 0; const t0 = performance.now(), onScroll = () => scrolls++, m = new MutationObserver((l) => { changes += l.length; });
  addEventListener("scroll", onScroll); m.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  const tick = () => { frames++; if (performance.now() - t0 < 500) requestAnimationFrame(tick); else { m.disconnect(); removeEventListener("scroll", onScroll); done(`${frames}f ${scrolls}s ${changes}c h${document.documentElement.scrollHeight} y${Math.round(scrollY)}`); } };
  tick(); setTimeout(() => done(`stalled after ${frames}f`), 4000);
})).catch((e) => e.message.split("\n")[0]), new Promise((r) => setTimeout(r, 6000, "NO REPLY"))]);

for (const [name, c] of Object.entries(CASES)) for (const n of [1, 2]) {
  test(`${name} ${n}`, async ({ page }, info) => {
    const note = async (at) => info.annotations.push({ type: "beat", description: `${at} ${await beat(page)}` });
    if (c.plain) { const go = page.goto.bind(page); page.goto = async (...a) => { await go(...a); await page.waitForFunction(() => document.documentElement.dataset.ready === "1"); }; } else await freshVisitor(page, info);
    if (c.css) await page.route("**/styles.css*", async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: `${await res.text()}\n${c.css}` }); });
    if (c.empty) await page.route("**/api/metrics**", async (route) => { const res = await route.fetch(), m = await res.json(); m.usage.questions = 0; for (const d of m.datasets) if (!/^(kb_|eval_)/.test(d.id)) d.rows = []; await route.fulfill({ json: m }); });
    await page.addInitScript(own);
    await page.goto("/#dashboard");
    await loaded(page, ".card");
    if (!c.noRole) await expect(page.getByRole("heading", { name: "My doc mix" })).toBeVisible();
    if (c.strip) await page.evaluate((s) => { for (const x of document.querySelectorAll(s)) x.remove(); }, c.strip);
    await note("loaded");
    if (!c.closed) await page.getByText("Add your own charts and figures").click();
    await note("opened");
    if (!c.noTable) await page.locator('[data-chart="kb_docs_by_product"]').getByText("Show as a table").click();
    await note("table");
    if (!c.noAxe) await expectAccessible(page, name);
    await note("scanned");
    await page.evaluate(() => { window.print = () => {}; });
    await page.getByRole("button", { name: "Export as PDF" }).click();
    await note("exported");
  });
}
