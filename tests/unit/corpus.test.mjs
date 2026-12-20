// Source corpus: page parser, D1 full-text agent, withdrawn exclusion, entity preference, chat follow-ups.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRbiPage, sentences, shortTitle, stripScriptsAndStyles } from "../../scripts/corpus/parse-rbi.mjs";
import { makeEnv, ask, call } from "../helpers/gateway.mjs";
import { loadCorpus } from "../helpers/corpus-fixture.mjs";
import { isFollowUp } from "../../src/services/orchestrator.js";
import { toTexts, rowidOf } from "../../scripts/corpus/texts.mjs";

const PAGE = `<html><body><table><tr><td class="tablecontent2">
<p>RBI/2025-26/99<br>DOR.CRE.REC.1/21.04.048/2025-26</p><p>November 28, 2025</p>
<p class="head">Reserve Bank of India (Commercial Banks – Widget Loans) Directions, 2025</p>
<p class="head">Chapter I – Preliminary</p>
<p class="head"><a id="4"></a>4. Cooling period for widget loans</p>
<p>i. The borrower shall be given an option to exit a widget loan within three days<sup title="fn"><a href="#FN1">1</a></sup>. Exit shall attract no penalty.</p>
<p>ii. A bank may retain a one-time fee of Rs. 500 if the borrower exits.</p>
</td></tr></table><div class="footer">Back to previous page</div></body></html>`;

test("parser: verbatim sentences with paragraph numbers, refs, date; footnote markers removed", () => {
  const r = parseRbiPage(PAGE);
  assert.equal(r.title, "Reserve Bank of India (Commercial Banks – Widget Loans) Directions, 2025");
  assert.equal(r.ref, "RBI/2025-26/99");
  assert.equal(r.issued, "2025-11-28");
  assert.equal(r.withdrawn, null);
  const s = r.sections.find((x) => x.para === "4");
  assert.equal(s.heading, "Cooling period for widget loans");
  assert.equal(s.chapter, "Chapter I – Preliminary");
  assert.deepEqual(s.lines.map((l) => l.text), [
    "i. The borrower shall be given an option to exit a widget loan within three days.",
    "Exit shall attract no penalty.",
    "ii. A bank may retain a one-time fee of Rs. 500 if the borrower exits.",
  ]);
  assert.equal(s.lines[0].sub, "i");
});

test("parser: withdrawn watermark sets the withdrawal date; addressee lines are not titles", () => {
  const html = PAGE.replace('<p class="head">Reserve', '<p class="head">The Chairman / Managing Director</p><img src="/images/Withdrawn04122025.jpg"><p class="head">Reserve');
  const r = parseRbiPage(html);
  assert.equal(r.withdrawn, "2025-12-04");
  assert.match(r.title, /^Reserve Bank of India \(Commercial Banks/);
});

test("parser: script and style elements are removed completely (CodeQL js/bad-tag-filter, js/incomplete-multi-character-sanitization)", () => {
  assert.equal(stripScriptsAndStyles("a<script>x()</script >b"), "ab", "end tag with a space");
  assert.equal(stripScriptsAndStyles("a<SCRIPT type=x>x()</Script\n foo>b<style>p{}</style>c"), "abc", "case, attributes, newline");
  assert.equal(stripScriptsAndStyles("a<scr<script></script>ipt>alert(1)</script>b"), "ab", "split tag cannot reassemble");
  assert.equal(stripScriptsAndStyles("a<script>never closed <p>text</p>"), "a", "unclosed element runs to the end");
  assert.equal(stripScriptsAndStyles("<p>plain <b>text</b></p>"), "<p>plain <b>text</b></p>", "other markup untouched");
  assert.ok(!/<\s*(script|style)/i.test(stripScriptsAndStyles("<scr<style></style>ipt><sty<script></script>le>")));
});

test("sentences: abbreviations and numbered items do not split", () => {
  assert.deepEqual(sentences("The fee is Rs. 10 per transaction. See para 5.1. Also note No. 3 applies."), ["The fee is Rs. 10 per transaction.", "See para 5.1. Also note No. 3 applies."]);
});

test("short titles name the entity type compactly", () => {
  assert.equal(shortTitle("Reserve Bank of India (Urban Co-operative Banks – Know Your Customer) Directions, 2025"), "UCBs – Know Your Customer");
  assert.equal(shortTitle("Reserve Bank of India [Commercial Banks - Kisan Credit Card (KCC) Scheme] Directions, 2026"), "Banks – Kisan Credit Card (KCC) Scheme");
});

// A tiny corpus: the same rule for banks and NBFCs, plus a withdrawn document with a tempting match.
const doc = (id, title, entities, status = "in-force") => ({ id, source: "rbi-md", issuer: "Reserve Bank of India", doc_type: "master-direction", title, short: shortTitle(title), status, url: `https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=${id}`, entities, products: ["widget-loan"], topics: [], chunk_count: 1 });
const chunk = (docId, lines, para = "para 4", heading = "Cooling period for widget loans") => ({ id: `${docId}#0`, doc_id: docId, seq: 0, para, heading, lines, body: lines.join(" "), text_hash: `${docId}h` });
const CORPUS = {
  docs: [
    doc("rbi-md-1", "Reserve Bank of India (Commercial Banks – Widget Loans) Directions, 2025", ["Commercial Banks"]),
    doc("rbi-md-2", "Reserve Bank of India (Non-Banking Financial Companies – Widget Loans) Directions, 2025", ["Non-Banking Financial Companies"]),
    doc("rbi-md-3", "Reserve Bank of India (Widget Loans) Directions, 2019", ["Commercial Banks"], "withdrawn"),
  ],
  chunks: [
    chunk("rbi-md-1", ["A bank shall give the borrower of a widget loan a cooling period of at least three days.", "The bank may retain a reasonable one-time processing fee during the cooling period."]),
    chunk("rbi-md-2", ["An NBFC shall give the borrower of a widget loan a cooling period of at least five days.", "The NBFC may retain a reasonable one-time processing fee during the cooling period."]),
    chunk("rbi-md-3", ["The widget loan cooling period shall be one day and the cooling period fee is waived."]),
  ],
};
const envWithCorpus = () => { const env = makeEnv({ QUESTIONS_PER_SESSION: "1000" }); loadCorpus(env.DB, CORPUS.docs, CORPUS.chunks); return env; };

test("corpus agent: answers from in-force corpus text only, verbatim, with paragraph reference", async () => {
  const env = envWithCorpus();
  const r = await ask(env, "What is the cooling period for a widget loan?");
  assert.equal(r.status, 200);
  const a = r.json;
  assert.equal(a.corpusUsed, true);
  assert.notEqual(a.status, "no_answer");
  assert.ok(a.citations.length > 0);
  assert.ok(a.citations.every((c) => c.docId !== "rbi-md-3"), "withdrawn documents are never cited");
  assert.equal(a.citations[0].docId, "rbi-md-1", "commercial banks are the default entity type");
  assert.equal(a.citations[0].paras, "para 4");
  const all = CORPUS.chunks.flatMap((c) => c.lines);
  for (const s of a.sections) for (const b of s.bullets) assert.ok(all.includes(b.text), `bullet is verbatim: ${b.text}`);
  assert.ok(a.steps.some((s) => s.agent === "corpus" && s.ok));
});

test("corpus agent: the entity type named in the question wins", async () => {
  const a = (await ask(envWithCorpus(), "What is the cooling period for a widget loan from an NBFC?")).json;
  assert.equal(a.citations[0].docId, "rbi-md-2");
});

test("corpus storage: identical text is stored once with every place it appears", () => {
  const same = ["Every lender shall display the cooling period on its website."];
  const t = toTexts([
    { doc_id: "b", seq: 3, para: "para 9", heading: "Display", lines: same, text_hash: "h1" },
    { doc_id: "a", seq: 7, para: "para 2", heading: "Display", lines: same, text_hash: "h1" },
    { doc_id: "a", seq: 8, para: "para 3", heading: "Other", lines: ["Something else."], text_hash: "h2" },
  ]);
  assert.equal(t.size, 2);
  const h1 = t.get("h1");
  assert.deepEqual(h1.refs, [["a", 7, "para 2", null], ["b", 3, "para 9", null]], "refs sorted by document, then position");
  assert.equal(h1.rowid, rowidOf("h1"));
  assert.ok(Number.isSafeInteger(h1.rowid) && h1.rowid > 0);
  assert.equal(h1.body, same.join("\n"), "one line per sentence, so the composer quotes exact sentences");
  const again = toTexts([{ doc_id: "a", seq: 7, para: "para 2", heading: "Display", lines: same, text_hash: "h1" }]);
  assert.notEqual(again.get("h1").rev, h1.rev, "a change of places changes rev, so the loader updates refs");
});

test("corpus agent: a shared passage is cited from the in-force document for the named entity", async () => {
  const lines = ["A lender shall give the borrower of a gizmo loan a cooling period of at least three days."];
  const docs = [
    doc("rbi-md-11", "Reserve Bank of India (Commercial Banks – Gizmo Loans) Directions, 2025", ["Commercial Banks"]),
    doc("rbi-md-12", "Reserve Bank of India (Non-Banking Financial Companies – Gizmo Loans) Directions, 2025", ["Non-Banking Financial Companies"]),
    doc("rbi-md-13", "Reserve Bank of India (Gizmo Loans) Directions, 2019", ["Non-Banking Financial Companies"], "withdrawn"),
  ];
  const chunks = docs.map((d, i) => ({ id: `${d.id}#${i}`, doc_id: d.id, seq: i, para: `para ${i + 4}`, heading: "Cooling period for gizmo loans", lines, text_hash: "shared" }));
  const env = makeEnv({ QUESTIONS_PER_SESSION: "1000" });
  loadCorpus(env.DB, docs, chunks);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM corpus_text").first()).n, 1, "stored once");
  const bank = (await ask(env, "What is the cooling period for a gizmo loan?")).json;
  assert.equal(bank.citations[0].docId, "rbi-md-11");
  assert.equal(bank.citations[0].paras, "para 4");
  const nbfc = (await ask(env, "What is the cooling period for a gizmo loan from an NBFC?")).json;
  assert.equal(nbfc.citations[0].docId, "rbi-md-12", "in-force NBFC document, never the withdrawn one");
  assert.equal(nbfc.citations[0].paras, "para 5");
});

test("corpus storage: full-text index settings stay inside what FTS5 supports", async () => {
  const env = envWithCorpus();
  const pgsz = Number((await env.DB.prepare("SELECT v FROM corpus_fts_config WHERE k = 'pgsz'").first()).v);
  assert.ok(pgsz > 4050 && pgsz <= 32768, `pgsz ${pgsz}: 65536 corrupts the index at full corpus size`);
  env.DB.sqlite.exec("INSERT INTO corpus_fts (corpus_fts, rank) VALUES ('integrity-check', 1)");
});

test("corpus agent: a database failure falls back to the curated index", async () => {
  const env = envWithCorpus();
  const r1 = await ask(env, "What is the cooling-off period for digital loans?");
  assert.equal(r1.status, 200);
  env.DB.failing = true;
  const health = await call(env, "/api/health");
  assert.ok(health.json.services.some((s) => s.id === "corpus" && s.status === "degraded"));
});

test("health: reports corpus size when loaded", async () => {
  const h = (await call(envWithCorpus(), "/api/health")).json;
  const c = h.services.find((s) => s.id === "corpus");
  assert.equal(c.status, "operational");
  assert.match(c.detail, /3 documents \(2 in force\)/);
});

test("chat follow-ups: short, pronoun-led questions lean on the previous question", async () => {
  const ctx = [{ q: "What is the cooling period for a widget loan?" }];
  assert.equal(isFollowUp({ masked: "What about NBFCs?", domainHits: 1, isQuestion: true }, ctx), true);
  assert.equal(isFollowUp({ masked: "What about NBFCs?", domainHits: 1, isQuestion: true }, []), false);
  assert.equal(isFollowUp({ masked: "What is the maximum LTV for a gold loan of ₹3 lakh in rural areas?", domainHits: 3, isQuestion: true }, ctx), false);
  const a = (await ask(envWithCorpus(), "And for NBFCs?", { body: { q: "And for NBFCs?", context: ctx } })).json;
  assert.equal(a.contextUsed, true);
  assert.match(a.resolvedQuery, /following on from/);
  assert.equal(a.citations[0].docId, "rbi-md-2");
  assert.equal(a.sections[0].question, "And for NBFCs?");
});

test("chat context: validated and capped", async () => {
  const env = envWithCorpus();
  const bad = await call(env, "/api/ask", { method: "POST", body: { q: "And for NBFCs?", context: "nope" } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, "bad_context");
  const long = await call(env, "/api/ask", { method: "POST", body: { q: "And for NBFCs?", context: [{ q: "x".repeat(900) }] } });
  assert.equal(long.status, 400);
});

test("sources API: one catalogue, text search, facets that ignore their own filter, paging", async () => {
  const env = envWithCorpus();
  const all = (await call(env, "/api/sources")).json;
  assert.ok(all.total >= 3 + 10, "curated and corpus documents in one list");
  assert.ok(all.facets.issuer.some((f) => f.value === "Reserve Bank of India"));
  assert.ok(all.facets.status.some((f) => f.value === "withdrawn"));
  const nbfc = (await call(env, "/api/sources?entity=" + encodeURIComponent("Non-Banking Financial Companies") + "&q=widget")).json;
  assert.deepEqual(nbfc.docs.map((d) => d.id), ["rbi-md-2"]);
  assert.ok(nbfc.facets.entity.some((f) => f.value === "Commercial Banks"), "own facet still lists other values");
  const prod = (await call(env, "/api/sources?product=widget-loan&status=in-force")).json;
  assert.equal(prod.total, 2);
  const paged = (await call(env, "/api/sources?page=999")).json;
  assert.equal(paged.page, paged.pages);
  const inj = (await call(env, "/api/sources?q=" + encodeURIComponent("'; DROP TABLE corpus_doc; --"))).json;
  assert.equal(inj.total, 0);
  assert.ok((await call(env, "/api/sources")).json.total >= 13, "the catalogue survives hostile input");
});

test("chat follow-ups: a passage that only names the entity can't outrank the one that answers; chains keep the topic", async () => {
  // Regression (1.2.0 break test): "What about NBFCs?" quoted an unrelated NBFC paragraph.
  const env = makeEnv({ QUESTIONS_PER_SESSION: "1000" });
  const extra = doc("rbi-md-4", "Reserve Bank of India (Non-Banking Financial Companies – Miscellaneous) Directions, 2025", ["Non-Banking Financial Companies"]);
  const noise = { ...chunk("rbi-md-4", ["NBFCs with assets above a threshold shall furnish rating changes to the Reserve Bank.", "NBFCs shall report these changes to the Reserve Bank every quarter."], "para 20", "Reporting"), text_hash: "noise" };
  loadCorpus(env.DB, [...CORPUS.docs, extra], [...CORPUS.chunks, noise]);
  const first = (await ask(env, "x", { body: { q: "What is the cooling period for a widget loan?" } })).json;
  const second = (await ask(env, "x", { body: { q: "What about NBFCs?", context: [{ q: first.contextQuery || first.query }] } })).json;
  assert.equal(second.citations[0].docId, "rbi-md-2");
  assert.match(second.sections[0].bullets[0].text, /five days/);
  assert.match(second.contextQuery, /cooling period/i, "the resolved question carries the topic forward");
  const third = (await ask(env, "x", { body: { q: "And for banks?", context: [{ q: first.query }, { q: second.contextQuery }] } })).json;
  assert.equal(third.contextUsed, true);
  assert.equal(third.citations[0].docId, "rbi-md-1");
});

test("sources API: a search lists documents whose title names the terms first", async () => {
  const r = (await call(makeEnv(), "/api/sources?q=gold")).json;
  assert.match(r.docs[0].title, /gold/i);
});
