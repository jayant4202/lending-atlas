-- Lending Atlas — initial schema (D1 / SQLite). Conventions (docs/DATA-DICTIONARY.md):
--   * snake_case table and column names; tables are singular nouns
--   * times are INTEGER epoch milliseconds in columns ending _at
--   * no raw personal data: visitors are keyed pseudonyms (HMAC), questions are stored masked, and
--     the unmasked question only as an AES-GCM token (pii.v1.*) when PII_KEYRING is configured
--   * every table has a retention rule enforced by the daily cron (src/index.js → scheduled)
--   * schema changes are additive migrations (0002_*.sql …); columns are never repurposed

CREATE TABLE IF NOT EXISTS request_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at    INTEGER NOT NULL,
  trace_id      TEXT    NOT NULL,
  method        TEXT    NOT NULL,
  path          TEXT    NOT NULL,
  route         TEXT    NOT NULL,
  status        INTEGER NOT NULL,
  duration_ms   INTEGER NOT NULL,
  visitor_hash  TEXT,
  error_code    TEXT,
  client        TEXT,
  colo          TEXT,
  country       TEXT
);
CREATE INDEX IF NOT EXISTS idx_request_log_created ON request_log (created_at);
CREATE INDEX IF NOT EXISTS idx_request_log_route_created ON request_log (route, created_at);

CREATE TABLE IF NOT EXISTS query_log (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at      INTEGER NOT NULL,
  trace_id        TEXT    NOT NULL UNIQUE,
  visitor_hash    TEXT,
  query_masked    TEXT    NOT NULL,
  query_enc       TEXT,
  query_hash      TEXT    NOT NULL,
  status          TEXT    NOT NULL CHECK (status IN ('answered', 'partial', 'no_answer', 'error')),
  reason          TEXT,
  confidence      REAL,
  sub_questions   INTEGER NOT NULL DEFAULT 1,
  bullets         INTEGER NOT NULL DEFAULT 0,
  citations       INTEGER NOT NULL DEFAULT 0,
  cited_docs      TEXT,
  evidence        TEXT,
  checker_dropped INTEGER NOT NULL DEFAULT 0,
  mode            TEXT    NOT NULL DEFAULT 'extractive',
  cache_hit       INTEGER NOT NULL DEFAULT 0,
  latency_ms      INTEGER NOT NULL,
  input_tokens    INTEGER NOT NULL DEFAULT 0,
  output_tokens   INTEGER NOT NULL DEFAULT 0,
  kb_version      TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_query_log_created ON query_log (created_at);
CREATE INDEX IF NOT EXISTS idx_query_log_status_created ON query_log (status, created_at);

CREATE TABLE IF NOT EXISTS feedback (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at    INTEGER NOT NULL,
  trace_id      TEXT    NOT NULL,
  visitor_hash  TEXT    NOT NULL,
  rating        TEXT    NOT NULL CHECK (rating IN ('up', 'down')),
  reason        TEXT    CHECK (reason IS NULL OR reason IN ('wrong', 'incomplete', 'outdated', 'irrelevant', 'unclear', 'other')),
  UNIQUE (trace_id, visitor_hash)
);
CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback (created_at);

-- Weekly usage pass: one row per subject (cookie pseudonym or IP pseudonym).
CREATE TABLE IF NOT EXISTS usage_pass (
  subject          TEXT    PRIMARY KEY,
  started_at       INTEGER NOT NULL,
  session_ends_at  INTEGER NOT NULL,
  window_ends_at   INTEGER NOT NULL,
  sessions_used    INTEGER NOT NULL DEFAULT 1,
  questions_used   INTEGER NOT NULL DEFAULT 0,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_pass_window ON usage_pass (window_ends_at);

-- Idempotency: a retried POST /api/ask with the same Idempotency-Key replays the stored answer and
-- is not charged against the visitor's quota again.
CREATE TABLE IF NOT EXISTS idempotency (
  key           TEXT    PRIMARY KEY,
  subject       TEXT    NOT NULL,
  status        INTEGER NOT NULL,
  body          TEXT    NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency (created_at);

-- Short-lived counters: per-minute API rate limits and daily global ceilings.
CREATE TABLE IF NOT EXISTS counter (
  key           TEXT    PRIMARY KEY,
  value         INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_counter_expires ON counter (expires_at);
