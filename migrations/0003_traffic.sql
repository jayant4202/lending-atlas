-- Lending Atlas — 0003: tell our own checks apart from visitors (v2.0.0). Additive only.
-- traffic: 'visitor' or 'test' (the request carried the header `x-traffic: test`, sent by scripts/smoke.sh and
-- tests/live). NULL means the row was written before this column existed, so its origin is unknown.
-- The column only decides what the dashboard counts. Limits, rate limits and logging never read it.
-- Older code (1.2.3) leaves it NULL, so rolling back is safe.

ALTER TABLE query_log ADD COLUMN traffic TEXT CHECK (traffic IS NULL OR traffic IN ('visitor', 'test'));
ALTER TABLE request_log ADD COLUMN traffic TEXT CHECK (traffic IS NULL OR traffic IN ('visitor', 'test'));
CREATE INDEX IF NOT EXISTS idx_query_log_traffic_created ON query_log (traffic, created_at);
