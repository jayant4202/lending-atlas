-- Lending Atlas — 0002: source corpus (v1.2.0). Additive only; no existing table changes.
-- The corpus holds verbatim, paragraph-numbered text of public source documents (regulators,
-- payment networks and, later, technology providers). It is reference data, not personal data:
-- no visitor information is ever written to these tables, so they have no retention purge.
-- Conventions as in 0001 (docs/engineering/DATA-DICTIONARY.md), plus:
--   * *_on columns are ISO dates (YYYY-MM-DD) copied from the publisher; *_at stay epoch ms
--   * list columns (entities, products, topics, lines) hold JSON arrays of strings
--   * every row carries the publisher URL it came from and a content hash for incremental sync

CREATE TABLE IF NOT EXISTS corpus_doc (
  id             TEXT    PRIMARY KEY,               -- e.g. rbi-md-13141, rbi-notif-13793, npci-upi-oc-215
  source         TEXT    NOT NULL,                  -- crawler source key: rbi-md, rbi-notif, npci-circular, …
  issuer         TEXT    NOT NULL,                  -- publishing organisation, e.g. Reserve Bank of India
  doc_type       TEXT    NOT NULL,                  -- master-direction, amendment, draft, circular, notification, publication
  title          TEXT    NOT NULL,
  short          TEXT,
  ref            TEXT,                              -- publisher reference, e.g. RBI/2025-26/36
  dept_ref       TEXT,                              -- department reference, e.g. DOR.STR.REC.19/21.07.001/2025-26
  department     TEXT,
  issued_on      TEXT,
  updated_on     TEXT,                              -- "updated as on" date when the publisher states one
  status         TEXT    NOT NULL DEFAULT 'in-force' CHECK (status IN ('in-force','withdrawn','superseded','draft')),
  withdrawn_on   TEXT,
  url            TEXT    NOT NULL,
  entities       TEXT    NOT NULL DEFAULT '[]',     -- regulated entity types it applies to
  products       TEXT    NOT NULL DEFAULT '[]',
  topics         TEXT    NOT NULL DEFAULT '[]',
  evidence       TEXT    NOT NULL DEFAULT 'sourced' CHECK (evidence IN ('uncertain','sourced','tested')),
  verification   TEXT    NOT NULL DEFAULT 'automated-verbatim',
  indexed        INTEGER NOT NULL DEFAULT 1,        -- 0 = catalogue only (title and link, text not yet indexed)
  chunk_count    INTEGER NOT NULL DEFAULT 0,
  content_hash   TEXT    NOT NULL,
  fetched_at     INTEGER NOT NULL,
  verified_on    TEXT    NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1
);
-- No secondary indexes: the catalogue is read whole (about a thousand rows) and cached per isolate,
-- and each index would add a write per document on every load.

-- One row per DISTINCT passage (write-optimised layout). Entity-wise directions repeat most paragraphs
-- word for word, so the text is stored once and `refs` lists every place it appears. A passage costs
-- its row plus its FTS entry, with no secondary indexes, so a full load fits D1's free daily write
-- allowance over a few days and later refreshes only touch what changed.
CREATE TABLE IF NOT EXISTS corpus_text (
  rowid      INTEGER PRIMARY KEY,                   -- derived from hash (first 52 bits of sha256): no extra unique index
  hash       TEXT    NOT NULL,                      -- hash of heading + body (build output text_hash)
  heading    TEXT    NOT NULL,
  body       TEXT    NOT NULL,                      -- verbatim sentences, one per line ("\n"): searched by FTS, quoted by the composer, matched by the checker
  refs       TEXT    NOT NULL,                      -- JSON array of [doc_id, seq, para, chapter]: every place this text appears
  rev        TEXT    NOT NULL                       -- hash of the row content, for incremental sync
);

-- Full-text index (BM25 via bm25()). External content: the text lives once, in corpus_text.
-- The update trigger fires only when searchable text changes, so updating refs costs one row.
CREATE VIRTUAL TABLE IF NOT EXISTS corpus_fts USING fts5 (heading, body, content='corpus_text', content_rowid='rowid', tokenize='porter unicode61', columnsize=0);
-- Larger index pages: D1 counts rows written, not bytes, so fewer, larger pages cut index writes by about a
-- quarter (measured: 8.65 rows per passage against 11.66 at the default 4,050 bytes). Do not raise this to
-- 64 KB: FTS5 fails its integrity check at 65,536 (page offsets are 16-bit). tests/unit/corpus.test.mjs checks it.
INSERT INTO corpus_fts (corpus_fts, rank) VALUES ('pgsz', 32000);
CREATE TRIGGER IF NOT EXISTS corpus_text_ai AFTER INSERT ON corpus_text BEGIN
  INSERT INTO corpus_fts (rowid, heading, body) VALUES (new.rowid, new.heading, new.body);
END;
CREATE TRIGGER IF NOT EXISTS corpus_text_ad AFTER DELETE ON corpus_text BEGIN
  INSERT INTO corpus_fts (corpus_fts, rowid, heading, body) VALUES ('delete', old.rowid, old.heading, old.body);
END;
CREATE TRIGGER IF NOT EXISTS corpus_text_au AFTER UPDATE OF heading, body ON corpus_text BEGIN
  INSERT INTO corpus_fts (corpus_fts, rowid, heading, body) VALUES ('delete', old.rowid, old.heading, old.body);
  INSERT INTO corpus_fts (rowid, heading, body) VALUES (new.rowid, new.heading, new.body);
END;

-- Document frequency of the corpus's common words (scripts/corpus/terms.mjs). The corpus agent drops the most
-- common words first when a strict query finds too little, and never ORs common words together, so a question
-- reads hundreds of index rows, not tens of thousands (D1's free plan allows 5 million rows read a day).
-- A word not listed is rare. About 1,300 rows; rewritten by the loader only when a rounded count changes.
CREATE TABLE IF NOT EXISTS corpus_term (
  term TEXT    PRIMARY KEY,                         -- lower-case surface word as the planner emits it
  df   INTEGER NOT NULL                             -- passages containing the word's stem, 2 significant digits
) WITHOUT ROWID;
