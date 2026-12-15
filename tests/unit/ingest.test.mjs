// Ingestion rules: evidence labels are enforced in code (CLAUDE.md working rule 11).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSections, validate } from "../../scripts/build-kb.mjs";

const meta = (over = {}) => ({
  id: "rbi-sample-2025", title: "Sample", issuer: "Reserve Bank of India", doc_type: "circular", issued: "2025-01-01",
  status: "in-force", products: ["personal-loan"], topics: ["kfs"], access: "public", owner: "kb-curation", region: "IN",
  evidence: "sourced", last_verified: "2026-12-15", url: "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=1", ...over,
});
const file = "rbi-sample-2025.md";

test("a sourced section with a paragraph reference passes", () => {
  const s = parseSections("## Rule\n> evidence: sourced · para 3(i)\nA statement.", file);
  assert.equal(s[0].ref, "para 3(i)");
  assert.doesNotThrow(() => validate(meta(), s, file));
});

test("a sourced section without a reference fails the build", () => {
  const s = parseSections("## Rule\n> evidence: sourced\nA statement.", file);
  assert.throws(() => validate(meta(), s, file), /sourced but names no paragraph/);
});

test("a section cannot claim stronger evidence than its document", () => {
  const s = parseSections("## Rule\n> evidence: sourced · para 1\nA statement.", file);
  assert.throws(() => validate(meta({ evidence: "uncertain" }), s, file), /claims sourced evidence but the document is uncertain/);
});

test("source URLs must be on an allowed host", () => {
  const s = parseSections("## Rule\n> evidence: uncertain\nA statement.", file);
  assert.throws(() => validate(meta({ url: "https://example.com/x" }), s, file), /url host not allowed/);
});

test("missing required metadata and bad dates are reported", () => {
  const s = parseSections("## Rule\n> evidence: uncertain\nA statement.", file);
  assert.throws(() => validate(meta({ owner: "", issued: "01/01/2025" }), s, file), /missing owner[\s\S]*issued must be YYYY-MM-DD/);
});
