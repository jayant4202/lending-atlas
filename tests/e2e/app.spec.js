// Core user journeys in the real Worker (wrangler dev + local D1), on desktop, tablet and phone browsers.
import { test, expect } from "@playwright/test";
import { answered, ask, loaded, expectAccessible, watchConsole, freshVisitor } from "./helpers.js";

test.beforeEach(async ({ page }, testInfo) => { await freshVisitor(page, testInfo); });
const isWide = (page) => page.evaluate(() => matchMedia("(min-width: 62rem)").matches);
/** Chats sit beside the thread on wide screens and behind a button everywhere else. */
const openChats = async (page) => { if (await page.locator("#chats-open").isVisible()) { await page.locator("#chats-open").click(); return page.locator("#chats"); } return page.locator("#rail"); };

test("ask screen: one question box and examples, centred; no shelf, figures, charts or splash", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("/");
  await loaded(page, "#version:not(:empty)");
  await expect(page.getByRole("heading", { level: 1, name: "Ask the rulebook." })).toBeVisible();
  // #q, not getByLabel: in Firefox, getByLabel followed by an axe scan of this page crashes the test browser (ISSUES.md).
  await expect(page.locator("#q")).toBeVisible();
  await expect(page.locator("textarea")).toHaveCount(1);
  await expect(page.locator("#tries button")).toHaveCount(3);
  await expect(page.locator("#q-note")).toContainText(/free questions? left/);
  await expect(page.locator("#view-ask :is(figure, dl)")).toHaveCount(0);
  await expect(page.locator("#shelf, .book")).toHaveCount(0);
  const [left, right] = await page.locator("#ask-form").evaluate((f) => { const r = f.getBoundingClientRect(); return [r.left, document.documentElement.clientWidth - r.right]; });
  expect(Math.abs(left - right), "the question box is in the middle").toBeLessThan(2);
  await expectAccessible(page, "ask");
  expect(errors).toEqual([]);
});

test("main journey: ask, read the answer, open its citation, reach the publisher's page", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("/");
  await page.locator("#tries button", { hasText: "term loan become an NPA" }).click();
  await expect(page.locator("#q")).toHaveValue(/term loan/);
  await expect(page.locator("#thread .turn")).toHaveCount(0); // an example fills the box, it doesn't spend a question
  await page.locator("#ask-btn").click();
  const answer = await answered(page);
  await expect(answer.locator(".pt.lead")).toContainText("overdue for a period of more than 90 days");
  await expect(answer).toContainText("Strong match.");
  const points = await answer.locator(".pt").count();
  expect(await answer.locator(".pt:has(.cite)").count(), "every point has its citation").toBe(points);
  const cite = answer.locator(".pt.lead .cite");
  // Wide screens open the first source by themselves; elsewhere one tap does.
  if (!(await isWide(page))) { await expect(cite).toHaveAttribute("aria-expanded", "false"); await cite.click(); }
  await expect(cite).toHaveAttribute("aria-expanded", "true");
  const source = page.locator(`#${await cite.getAttribute("aria-controls")}`);
  await expect(source).toBeVisible();
  await expect(source.locator("mark")).toContainText("more than 90 days");
  await expect(source).toContainText(/In force\. Issued .*checked/);
  const link = source.getByRole("link", { name: /Open on rbi\.org\.in/ });
  await expect(link).toHaveAttribute("href", /^https:\/\/www\.rbi\.org\.in\//);
  await expect(link).toHaveAttribute("rel", /noopener/);
  await page.context().route("https://www.rbi.org.in/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>publisher</title>" }));
  const [publisher] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(publisher).toHaveURL(/^https:\/\/www\.rbi\.org\.in\//);
  await publisher.close();
  await expectAccessible(page, "answer with source");
  expect(errors).toEqual([]);
});

test("a source opens where the reader is: beside the answer on wide screens, under its point elsewhere", async ({ page }) => {
  await page.goto("/");
  const answer = await ask(page, "What is the maximum LTV for a gold loan?");
  const second = answer.locator(".pt").nth(1);
  await second.locator(".cite").click();
  const text = (await second.locator("p").first().textContent()).trim();
  if (await isWide(page)) {
    await expect(page.locator("#reader mark")).toHaveText(text);
    await expect(answer.locator(".source")).toHaveCount(0);
  } else {
    await expect(second.locator(".source mark")).toHaveText(text);
    await expect(page.locator("#reader")).toBeHidden();
    await second.locator(".cite").click();
    await expect(second.locator(".source")).toHaveCount(0);
  }
});

test("citations work from the keyboard: Enter opens and moves to the source, Escape returns", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard use is a desktop concern");
  await page.goto("/");
  const answer = await ask(page, "What is the maximum LTV for a gold loan?");
  const cite = answer.locator(".cite").nth(1);
  await cite.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".source mark")).toBeVisible();
  if (await isWide(page)) await expect(page.locator("#reader .source")).toBeFocused();
  await page.locator(".source a").focus();
  await page.keyboard.press("Escape");
  await expect(cite).toBeFocused();
});

test("follow-up: type in the box under the answer, same chat, no extra step", async ({ page }) => {
  const sent = [];
  page.on("request", (r) => { if (r.url().endsWith("/api/ask")) sent.push(r.postDataJSON()); });
  await page.goto("/");
  await ask(page, "What is the maximum LTV for a gold loan?");
  await expect(page.locator("#q")).toBeVisible();
  await expect(page.locator("#q")).toHaveValue("");
  await expect(page.locator("#q")).toHaveAttribute("placeholder", /follow-up/);
  // The box comes right after the answer, with nothing to press in between.
  expect(await page.locator("#thread").evaluate((t) => t.nextElementSibling.id)).toBe("ask-form");
  await page.locator("#q").fill("And above 5 lakh?");
  await page.locator("#q").press("Enter");
  const second = await answered(page, 2);
  await expect(page.locator("#thread .turn")).toHaveCount(2);
  // Touch screens let go of the box on purpose, which closes the keyboard over the answer.
  if (!(await page.evaluate(() => matchMedia("(pointer: coarse)").matches))) await expect(page.locator("#q"), "the cursor stays in the box after Enter").toBeFocused();
  await expect(second).toContainText("Read together with your earlier question.");
  await expect(second).toContainText("₹5 lakh");
  await expect(page.locator("#thread .turn").first()).toBeAttached();
  expect(sent[0].context).toEqual([]);
  expect(sent[1].context).toEqual([{ q: "What is the maximum LTV for a gold loan?" }]);
  await expect(page.locator("#q")).toHaveValue("");
  // The page glides to the new question; look once it has arrived.
  await expect.poll(() => page.locator("#thread .turn").last().evaluate((t) => { const y = scrollY, was = window.__y; window.__y = y; return y === was && t.getBoundingClientRect().top < innerHeight; })).toBe(true);
  await expectAccessible(page, "thread");
});

test("chats: rename, new chat, switch back, reload and delete", async ({ page }) => {
  await page.goto("/");
  await ask(page, "What is the maximum LTV for a gold loan?");
  await ask(page, "And above 5 lakh?");
  let panel = await openChats(page);
  await panel.getByRole("button", { name: "Rename" }).click();
  await panel.getByRole("textbox", { name: "Chat name" }).fill("Gold loans");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#ask-h")).toHaveText("Gold loans");
  await panel.getByRole("button", { name: "New chat" }).click();
  await expect(page.locator("#thread")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Ask the rulebook." })).toBeVisible();
  await ask(page, "When does a term loan become an NPA?");
  panel = await openChats(page);
  await expect(panel.locator(".chat")).toHaveCount(2);
  await expectAccessible(page, "chats");
  await panel.locator(".chat", { hasText: "Gold loans" }).click();
  await expect(page.locator("#thread .turn")).toHaveCount(2);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
  await expect(page.locator("#ask-h")).toHaveText("Gold loans");
  await expect(page.locator("#thread .turn")).toHaveCount(2);
  page.once("dialog", (d) => d.accept());
  panel = await openChats(page);
  await panel.getByRole("button", { name: "Delete" }).click();
  await expect(panel.locator(".chat")).toHaveCount(1);
});

test("saved chats, theme and custom charts from 1.2.3 survive the update", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const cite = { n: 1, docId: "x", title: "Old title", short: "Old short", issuer: "Reserve Bank of India", docType: "master-direction", section: "Old section", url: "https://www.rbi.org.in/x", issued: "2025-01-01", status: "in-force", lastVerified: "2026-12-15", snippet: "Old point." };
    const a = { status: "answered", sections: [{ question: "Old question", status: "answered", confidence: { score: 0.9, label: "high" }, bullets: [{ text: "Old point.", cite: [1], evidence: "sourced" }] }], citations: [cite], notices: [], steps: [], traceId: "c".repeat(32) };
    localStorage.setItem("la-chats", JSON.stringify({ v: 1, active: "one", chats: [{ id: "one", title: "My old chat", named: true, created: 1, updated: 2, turns: [{ q: "Old question", cq: "Old question", a, at: 2 }] }, { id: "two", title: "New chat", named: false, created: 1, updated: 1, turns: [] }] }));
    localStorage.setItem("la-theme", "light");
    localStorage.setItem("la-dashboard", JSON.stringify({ kpis: [{ id: "evalMrr", label: "My figure" }], charts: [{ id: "kb_docs_by_type", type: "table", title: "My old chart" }] }));
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("#ask-h")).toHaveText("My old chat");
  await expect(page.getByRole("article", { name: "Answer" })).toContainText("Old point.");
  await page.goto("/#dashboard");
  await loaded(page, "#counting");
  await expect(page.locator(".card", { hasText: "My old chart" }).locator("table")).toBeVisible();
  await expect(page.locator(".figure", { hasText: "My figure" })).toContainText("0.97");
});

test("not covered: an honest result with the closest sources, and no citation", async ({ page }) => {
  await page.goto("/");
  const answer = await ask(page, "What is the RBI rule on loans against cryptocurrency?");
  await expect(answer).toContainText("The sources don't cover this.");
  await expect(answer.locator(".cite")).toHaveCount(0);
  await expect(answer.getByRole("alert")).toHaveCount(0);
  await expect(answer.getByRole("heading", { name: "Closest sources" })).toBeVisible();
  await expect(answer.locator(".near a").first()).toHaveAttribute("href", /rbi\.org\.in/);
  await expect(page.locator("#q")).toBeVisible();
  await expectAccessible(page, "not covered");
  // Nothing in the library is close to cricket, so nothing is offered as close (2.2.0).
  await expect((await ask(page, "Who won the cricket world cup?")).getByRole("heading", { name: "Closest sources" })).toHaveCount(0);
});

test("advice requests are declined with a pointer to the rules", async ({ page }) => {
  await page.goto("/");
  await expect(await ask(page, "Which is the best credit card for me?")).toContainText("doesn't recommend products");
});

test("cases of one rule: none is put first, and the reader is told to choose", async ({ page }) => {
  await page.goto("/");
  const answer = await ask(page, "What is the maximum LTV for a gold loan?");
  await expect(answer).toContainText("Find the one that fits your case");
  await expect(answer.locator(".pt.lead")).toHaveCount(0);
  await expect(answer.locator(".cite[aria-expanded=true]")).toHaveCount(0);
});

test("a question in several parts gets a section for each, and shows how it was made", async ({ page }) => {
  await page.goto("/");
  const answer = await ask(page, "What is the LTV for gold loans and how long can a bullet loan run?");
  await expect(answer.locator("h3.part")).toHaveCount(2);
  await answer.getByText("How this answer was made").click();
  await expect(answer.locator(".made li").filter({ hasText: /Checked every point|already checked/ }).first()).toBeVisible();
});

test("rating an answer: helpful, or what was wrong", async ({ page }) => {
  await page.goto("/");
  const answer = await ask(page, "When does a term loan become an NPA?");
  await answer.getByRole("button", { name: "Something's wrong" }).click();
  await answer.getByRole("combobox", { name: "What was wrong?" }).selectOption("incomplete");
  await expect(answer.locator(".rate")).toContainText("Thanks, noted.");
});

test("voice: listening is shown, and a second press stops at once", async ({ page }) => {
  await page.addInitScript(() => {
    // A fake recogniser that, like Safari, never fires onend after stop(): only abort() is observable.
    window.__aborts = 0;
    window.SpeechRecognition = window.webkitSpeechRecognition = class { start() {} stop() {} abort() { window.__aborts++; } };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Ask by voice" }).click();
  await expect(page.getByRole("button", { name: "Stop listening" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#q-note")).toContainText("Listening");
  await expectAccessible(page, "voice listening");
  await page.getByRole("button", { name: "Stop listening" }).click();
  await expect(page.getByRole("button", { name: "Ask by voice" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#q-note")).not.toContainText("Listening");
  expect(await page.evaluate(() => window.__aborts)).toBe(1);
});

test("old links, Back and Forward all reach the right screen", async ({ page }) => {
  let n = 0;
  for (const [hash, heading] of [["", "Ask the rulebook."], ["#home", "Ask the rulebook."], ["#ask", "Ask the rulebook."], ["#sources", "Sources"], ["#how", "How it works"], ["#guide", "How it works"], ["#dashboard", "Dashboard"], ["#status", "Status"], ["#about", "Ask the rulebook."], ["#disclaimer", "Disclaimer"], ["#privacy", "Privacy"], ["#licence", "Licence"], ["#versions", "Ask the rulebook."], ["#constructor", "Ask the rulebook."]]) {
    await page.goto(`/?fresh=${++n}${hash}`); // a new load each time, as from a bookmark
    await expect(page.getByRole("heading", { level: 1, name: heading }), hash).toBeVisible();
    await expect(page.locator(".view:visible"), hash).toHaveCount(1);
  }
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.locator("#dashboard-h")).toBeFocused();
  await nav.getByRole("link", { name: "How it works" }).click();
  await expect(nav.getByRole("link", { name: "How it works" })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page.locator("#dashboard-h")).toBeVisible();
  await page.goBack();
  await expect(page.locator("#ask-h")).toBeVisible();
  await page.goForward();
  await expect(page.locator("#dashboard-h")).toBeVisible();
});

test("sources: search first, filters behind a button, both in the address", async ({ page }) => {
  await page.goto("/#sources");
  await loaded(page, ".doc");
  const docs = page.locator(".doc"), count = page.locator("#view-sources [role=status]");
  await expect(docs.first()).toBeVisible();
  const total = await docs.count();
  expect(total).toBeGreaterThan(8);
  for (const href of await docs.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")))) expect(href).toMatch(/^https:\/\/(www\.)?rbi\.org\.in\//);
  await expect(docs.filter({ hasText: "Internal collections" })).toHaveCount(0);
  await expect(docs.filter({ hasText: "Withdrawn on" })).toHaveCount(1);
  await expect(page.locator("#filters")).toBeHidden();
  await page.locator("#source-q").fill("gold");
  await expect(page).toHaveURL(/#sources\?q=gold$/);
  await expect(docs).not.toHaveCount(total);
  await expect(docs.first()).toContainText(/gold/i);
  await page.locator("#source-q").fill("");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("combobox", { name: "Status" }).selectOption("withdrawn");
  await expect(count).toHaveText("1 source");
  await expect(page).toHaveURL(/status=withdrawn/);
  await page.reload();
  await loaded(page, ".doc");
  await expect(count).toHaveText("1 source");
  await expect(page.locator("#filters")).toBeVisible();
  await expectAccessible(page, "sources");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(docs).toHaveCount(total);
  await page.locator("#source-q").fill("zzzz");
  await expect(count).toContainText("No sources match");
});

test("dashboard: figures, coloured charts, own chart and figure persist", async ({ page }) => {
  await page.goto("/");
  await ask(page, "When does a term loan become an NPA?");
  await page.goto("/#dashboard");
  await loaded(page, "#counting");
  await expect(page.locator("#counting")).toContainText("Visitors' questions only.");
  await expect(page.locator("#kpis-quality .figure")).toHaveCount(4);
  await expect(page.locator("#kpis-visitors .figure")).toHaveCount(4);
  await expect(page.locator(".card .ring").first()).toBeVisible();
  const product = page.locator('[data-chart="kb_docs_by_product"]');
  await expect(product).toBeVisible();
  const bars = product.locator("li:not(.more) .bar1 i"); // the rest are for printing
  expect(await bars.evaluateAll((bs) => new Set(bs.map((b) => getComputedStyle(b).backgroundColor)).size), "each category has its own colour").toBe(await bars.count());
  const before = await page.locator(".card").count();
  await page.getByText("Add your own charts and figures").click();
  await page.getByRole("combobox", { name: "Chart", exact: true }).selectOption("kb_docs_by_type");
  await page.getByRole("textbox", { name: "Title (optional)" }).fill("My doc mix");
  await page.getByRole("button", { name: "Add chart" }).click();
  await expect(page.locator(".card")).toHaveCount(before + 1);
  await page.getByRole("combobox", { name: "Figure", exact: true }).selectOption("evalMrr");
  await page.getByRole("button", { name: "Add figure" }).click();
  await expect(page.locator(".figure")).toHaveCount(9);
  await page.reload();
  await loaded(page, ".card");
  await expect(page.getByRole("heading", { name: "My doc mix" })).toBeVisible();
  await expect(page.locator(".figure")).toHaveCount(9);
  await page.getByRole("button", { name: "Remove My doc mix" }).click();
  await expect(page.locator(".card")).toHaveCount(before);
});

test("dashboard: with an own chart, figure and open table it is accessible and exports as PDF", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("la-dashboard", JSON.stringify({ kpis: [{ id: "evalMrr" }], charts: [{ id: "kb_docs_by_type", type: "bar", title: "My doc mix" }] })));
  await page.goto("/#dashboard");
  await loaded(page, ".card");
  await expect(page.getByRole("heading", { name: "My doc mix" })).toBeVisible();
  const product = page.locator('[data-chart="kb_docs_by_product"]');
  await page.getByText("Add your own charts and figures").click();
  await product.getByText("Show as a table").click();
  await expect(product.locator("table")).toBeVisible();
  await expectAccessible(page, "dashboard");
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await page.getByRole("button", { name: "Export as PDF" }).click();
  expect(await page.evaluate(() => window.__printed)).toBe(1);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#print-head")).toBeVisible();
  await expect(page.locator(".top")).toBeHidden();
});

const day = (i) => `2026-12-${String(i + 1).padStart(2, "0")}`;
const metricsOf = (usage, datasets) => ({ range: { days: 30 }, kb: { docs: 11, chunks: 62 }, eval: null, usage, datasets });
test("dashboard: daily charts read out each value by pointer and arrow keys", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-16T12:00:00Z")); // the chart runs up to today
  const rows = Array.from({ length: 16 }, (_, i) => ({ label: day(i), values: { answered: i, no_answer: 1 } }));
  await page.route("**/api/metrics**", (r) => r.fulfill({ json: metricsOf({ questions: 136, answerRate: 0.9, avgLatencyMs: 2600, countingSince: "2026-12-01T00:00:00Z", leftOut: { test: 19, unlabelled: 4 } }, [{ id: "answered_by_day", label: "x", group: "Usage", kind: "stacked", unit: "questions", series: ["answered", "no_answer"], rows }, { id: "latency_by_day", label: "y", group: "P", kind: "series", unit: "ms", rows: rows.map((x, i) => ({ label: x.label, value: 2000 + i * 10 })) }]) }));
  await page.goto("/#dashboard");
  await loaded(page, "#counting");
  await expect(page.locator("#counting")).toContainText("Left out: 19 questions from our own checks and 4 from before");
  await expect(page.locator('[data-figure="avgLatencyMs"]')).toContainText("2.6 seconds");
  const plot = page.locator('[data-chart="answered_by_day"] .plot');
  await plot.focus();
  await expect(plot.locator(".tip")).toContainText("16 Dec: 15 answered, 1 not covered");
  await page.keyboard.press("ArrowLeft");
  await expect(plot.locator(".tip")).toContainText("15 Dec: 14 answered");
  await expect(page.locator('[data-chart="latency_by_day"]')).toContainText("Last 7 days: 2.1 s on average");
  await expectAccessible(page, "daily charts");
});
test("dashboard: with no visitors yet it says so, and draws no empty chart", async ({ page }) => {
  await page.route("**/api/metrics**", (r) => r.fulfill({ json: metricsOf({ questions: 0, answerRate: null, avgLatencyMs: null, countingSince: "2026-12-26T00:00:00Z", leftOut: { test: 19, unlabelled: 0 } }, [{ id: "answered_by_day", label: "x", group: "Usage", kind: "stacked", unit: "questions", series: ["answered", "no_answer"], rows: [] }]) }));
  await page.goto("/#dashboard");
  await loaded(page, "#counting");
  await expect(page.locator("#counting")).toContainText("No visitor questions counted in this period yet.");
  await expect(page.locator('[data-figure="questions"]')).toContainText("0");
  await expect(page.locator('[data-figure="answerRate"]')).toContainText("None yet");
  await expect(page.locator(".card")).toHaveCount(0);
});

test("status: every service in plain words, with the live answer check", async ({ page }) => {
  await page.goto("/#status");
  await loaded(page, ".services li");
  await expect(page.locator("[data-overall]")).toContainText(/Everything is working|Some parts/);
  await expect(page.locator(".services li")).toHaveCount(10);
  await expect(page.locator("[data-service=agents] .state")).toHaveText("Working");
  await expect(page.locator("[data-service=generation] .state")).toHaveText("Off");
  await page.locator("[data-service=agents] summary").click();
  await expect(page.locator("[data-service=agents]")).toContainText("Maker–checker approved");
  await expect(page.locator("#view-status")).toContainText("This includes our own checks.");
  await expectAccessible(page, "status");
});

test("how it works includes how to use, the real limit and an honest answer time", async ({ page }) => {
  await page.goto("/#guide");
  await loaded(page, "#limits:not(:empty)");
  await expect(page.locator("#use")).toBeInViewport();
  await expect(page.locator("#limits")).toContainText(/can ask (one question|[\d,]+ questions) every 7 days/);
  await expect(page.locator(".steps li")).toHaveCount(7);
  await expect(page.locator("#view-how")).toContainText("usually within a few seconds");
  await expect(page.locator("body")).not.toContainText("under a second");
  await expectAccessible(page, "how it works");
});

test("the footer shows the version number only: no history, no About page", async ({ page }) => {
  await page.goto("/");
  const footer = page.getByRole("contentinfo"), version = (await (await page.request.get("/api/config")).json()).version;
  await expect(footer.locator("#version")).toHaveText(`Version ${version}`);
  await expect(footer.getByRole("link")).toHaveText(["Sources", "Status", "Disclaimer", "Privacy", "Licence"]);
  await expect(page.locator("body")).not.toContainText(/version history/i);
});

test("only the point that answers is shown, and a near miss is refused", async ({ page }) => {
  await page.goto("/");
  await expect((await ask(page, "What is the maximum LTV for a gold loan of ₹3 lakh?")).locator(".pt")).toHaveText([/80 per cent/]);
  await expect((await ask(page, "What is the maximum LTV for a home loan?")).locator(".pt")).toHaveCount(0);
});

test("footer pages open in the same tab", async ({ page }) => {
  await page.goto("/");
  for (const [link, heading, text] of [["Sources", "Sources", "Answers cite only"], ["Disclaimer", "Disclaimer", "isn't legal, regulatory"], ["Privacy", "Privacy", "deleted automatically after 30 days"], ["Licence", "Licence", "Proprietary software"]]) {
    await page.getByRole("contentinfo").getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await expect(page.locator("main")).toContainText(text);
    expect(page.context().pages()).toHaveLength(1);
  }
  await expectAccessible(page, "licence");
  await page.getByRole("banner").getByRole("link", { name: "Lending Atlas" }).click();
  await expect(page).toHaveURL(/#home$/);
  await expect(page.locator("#ask-h")).toBeVisible();
});

test("/ goes to the question box from any screen", async ({ page, isMobile }) => {
  test.skip(isMobile, "a keyboard shortcut");
  await page.goto("/#how");
  await page.keyboard.press("/");
  await expect(page.locator("#q")).toBeFocused();
  await expect(page.locator("#q")).toHaveValue("");
});
