// What the personas ran into (docs/engineering/PERSONAS.md): each of these was a real failure before 2.2.0.
import { test, expect } from "@playwright/test";
import { answered, ask, expectAccessible, freshVisitor, loaded, watchConsole } from "./helpers.js";

test.beforeEach(async ({ page }, testInfo) => { await freshVisitor(page, testInfo); });
const said = (page, text) => expect(page.locator("#live")).toContainText(text);

test("Ask with nothing typed says what to do", async ({ page }) => {
  await page.goto("/");
  await page.locator("#ask-btn").click();
  await expect(page.locator("#q-note")).toHaveText("Type your question first.");
  await expect(page.locator("#q")).toBeFocused();
  await page.locator("#q").fill("LTV");
  await expect(page.locator("#q-note")).not.toHaveText("Type your question first.");
});

test("at the weekly limit the page says so plainly, and Enter says it again", async ({ page }) => {
  await page.route("**/api/quota", (r) => r.fulfill({ json: { enabled: true, state: "used", questionsPerSession: 1, questionsLeft: 0, nextSessionAt: "2027-01-09T10:00:00Z" } }));
  await page.goto("/");
  await expect(page.locator("#q-note")).toHaveText("You've used this week's free question. Your next free question opens on 9 Jan 2027");
  await expect(page.locator("#tries button").first()).toBeDisabled();
  await page.locator("#q").fill("What is LTV?");
  await page.locator("#q").press("Enter");
  await said(page, "Your next free question opens on 9 Jan 2027");
  await expectAccessible(page, "weekly limit");
});

test("a question the sources don't cover says it wasn't counted", async ({ page }) => {
  await page.goto("/");
  const answer = await ask(page, "What is the RBI rule on loans against cryptocurrency?");
  await expect(answer).toContainText("This one didn't use up your free question.");
  await said(page, "This one didn't use up your free question.");
});

test("an answer is announced with its warnings first and every point", async ({ page }) => {
  await page.goto("/");
  const old = await ask(page, "can an LSP hold repayments in a pool account");
  await expect(old).toContainText("Withdrawn by the publisher");
  await said(page, "Withdrawn by the publisher, shown for reference only: Digital Lending Directions 2025.");
  await said(page, "Repayments must be executed by the borrower directly");
  const two = await ask(page, "LTV for gold loans of ₹2 lakh and ₹7 lakh?");
  await expect(two.locator(".pt")).toHaveCount(2);
  for (const t of ["85 per cent", "75 per cent"]) { await expect(two).toContainText(t); await said(page, t); }
  await expect(two).toContainText("LTV is loan to value");
});

test("everyday wording, misspellings and Hindi in English letters get the rule", async ({ page }) => {
  await page.goto("/");
  await expect(await ask(page, "how much mony can i get on my gold")).toContainText("85 per cent");
  const answer = await ask(page, "sona wapas kitne din me milega");
  await expect(answer).toContainText("Your question was read as:");
  await expect(answer).toContainText("seven working days");
});

test("Tab never lands on a control hidden behind the question box", async ({ page, isMobile }) => {
  test.skip(isMobile, "the box isn't fixed on small screens");
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ reducedMotion: "reduce" }); // as Farida has it; a smooth scroll still under way would race with the script
  await page.goto("/");
  await ask(page, "what is LTV");
  for (const name of ["This helped", "Something's wrong"]) {
    const b = page.getByRole("button", { name });
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await b.focus();
    await expect.poll(() => b.evaluate((n) => { const r = n.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return n === at || n.contains(at); })).toBe(true);
  }
});

test("deleting or opening a chat keeps the keyboard's place", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/");
  await ask(page, "What is LTV?");
  await page.goto("/#home");
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
  await ask(page, "When does a term loan become an NPA?");
  const open = page.locator("#chats-open");
  const list = (await open.isVisible()) ? (await open.click(), page.locator("#chats")) : page.locator("#rail");
  await list.getByRole("button", { name: "Delete" }).click();
  await said(page, "Chat deleted.");
  await expect(list.locator("[aria-current=true]")).toBeFocused();
  await list.locator("[aria-current=true]").click();
  await expect(page.locator(".asked").first()).toBeFocused();
});

test("Back moves the keyboard to the screen it returns to", async ({ page }) => {
  await page.goto("/#how");
  await page.locator("#repo-link, .foot a[href='#status']").last().click();
  await expect(page.locator("#status-h")).toBeFocused();
  await page.goBack();
  await expect(page.locator("#how-h")).toBeFocused();
});

test("a damaged saved chat doesn't stop the page", async ({ page }) => {
  const errors = watchConsole(page);
  await page.addInitScript(() => localStorage.setItem("la-chats", JSON.stringify({ v: 1, active: "a", chats: [{ id: "a", title: "Bad", updated: 1, turns: [
    { q: "one", a: { status: "answered", sections: [null], citations: [] } },
    { q: "two", a: { status: "answered", sections: [{ status: "answered", bullets: [{ text: "x" }] }], citations: [] } }] }] })));
  await page.goto("/#ask");
  await answered(page);
  await expect(page.locator("#thread")).toContainText("This saved answer can't be shown.");
  await ask(page, "What is LTV?");
  expect(errors).toEqual([]);
});

test("dashboard: a new period, and adding or removing a chart, is announced and keeps focus", async ({ page }) => {
  await page.goto("/#dashboard");
  await loaded(page, ".card");
  await page.locator("#range").selectOption("30");
  await said(page, "Showing the last 30 days.");
  await page.getByText("Add your own charts and figures").click();
  await page.getByRole("button", { name: "Add chart" }).click();
  await said(page, "Chart added after the others.");
  await expect(page.locator("#new-chart")).toBeFocused();
  await page.locator(".card .remove").click();
  await said(page, "Chart removed.");
  await expect(page.locator("#builder summary")).toBeFocused();
});

test("dashboard: printing shows every row, not only the first ones", async ({ page }) => {
  await page.goto("/#dashboard");
  await loaded(page, ".card");
  const hidden = page.locator('[data-chart="kb_docs_by_product"] .more').last();
  await expect(hidden).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(hidden).toBeVisible();
  await expect(page.locator('[data-chart="kb_docs_by_product"] .rest')).toBeHidden();
});
