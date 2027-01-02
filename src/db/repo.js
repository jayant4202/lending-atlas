// Data access layer: the only module that writes SQL. Every statement is parameterised (no string
// concatenation of values), every list query is bounded, and every table has a retention purge.

const now = () => Date.now();
// Dashboard label only: 'test' for our own checks, 'visitor' for everyone else. Nothing that limits or logs reads it.
const trafficOf = (row) => (row.traffic === "test" ? "test" : "visitor");

export function makeRepo(db) {
  const has = Boolean(db);
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
  const first = (sql, ...args) => db.prepare(sql).bind(...args).first();
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results || [];

  return {
    available: has,

    async ping() {
      const t = now();
      await first("SELECT 1 AS ok");
      return now() - t;
    },

    // ---- counters (rate limits, daily ceilings) ----
    async increment(key, ttlSeconds) {
      const row = await first(
        `INSERT INTO counter (key, value, expires_at) VALUES (?1, 1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = CASE WHEN counter.expires_at < ?3 THEN 1 ELSE counter.value + 1 END,
           expires_at = CASE WHEN counter.expires_at < ?3 THEN ?2 ELSE counter.expires_at END
         RETURNING value`,
        key, now() + ttlSeconds * 1000, now());
      return row?.value ?? Infinity;
    },
    async decrement(key) {
      await run("UPDATE counter SET value = MAX(0, value - 1) WHERE key = ?1", key);
    },

    // ---- usage passes ----
    async getPasses(subjects) {
      if (!subjects.length) return [];
      const marks = subjects.map((_, i) => `?${i + 1}`).join(",");
      return all(`SELECT * FROM usage_pass WHERE subject IN (${marks})`, ...subjects);
    },
    /** Writes the shared pass. A late write never lowers a count: an open pass keeps the higher one, and a newer session stays. */
    async upsertPass(p, at = now()) {
      await run(
        `INSERT INTO usage_pass (subject, started_at, session_ends_at, window_ends_at, sessions_used, questions_used, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(subject) DO UPDATE SET started_at = ?2, session_ends_at = ?3, window_ends_at = ?4, sessions_used = ?5,
           questions_used = CASE WHEN usage_pass.window_ends_at > ?8 AND usage_pass.sessions_used = ?5 THEN MAX(usage_pass.questions_used, ?6) ELSE ?6 END, updated_at = ?7
         WHERE usage_pass.window_ends_at <= ?8 OR usage_pass.sessions_used <= ?5`,
        p.subject, p.started_at, p.session_ends_at, p.window_ends_at, p.sessions_used, p.questions_used, now(), at);
    },
    /** Atomic: adds one question only while the session is open and under the limit. */
    async consumeQuestion(subject, limit, at = now()) {
      const row = await first(
        `UPDATE usage_pass SET questions_used = questions_used + 1, updated_at = ?3
         WHERE subject = ?1 AND questions_used < ?2 AND session_ends_at > ?3 RETURNING questions_used`,
        subject, limit, at);
      return row ? row.questions_used : null;
    },
    async refundQuestion(subject) {
      await run("UPDATE usage_pass SET questions_used = MAX(0, questions_used - 1) WHERE subject = ?1", subject);
    },

    // ---- idempotency ----
    async getIdempotent(key) {
      return first("SELECT subject, status, body, created_at FROM idempotency WHERE key = ?1", key);
    },
    async putIdempotent(key, subject, status, body) {
      await run("INSERT OR IGNORE INTO idempotency (key, subject, status, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5)", key, subject, status, body, now());
    },

    // ---- logs ----
    async logRequest(f) {
      await run(
        `INSERT INTO request_log (created_at, trace_id, method, path, route, status, duration_ms, visitor_hash, error_code, client, colo, country, traffic)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
        now(), f.trace_id, f.method, f.path, f.route, f.status, f.duration_ms, f.visitor_hash, f.error_code, f.client, f.colo, f.country, trafficOf(f));
    },
    async logQuery(q) {
      await run(
        `INSERT OR IGNORE INTO query_log (created_at, trace_id, visitor_hash, query_masked, query_enc, query_hash, status, reason, confidence,
           sub_questions, bullets, citations, cited_docs, evidence, checker_dropped, mode, cache_hit, latency_ms, input_tokens, output_tokens, kb_version, traffic)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22)`,
        now(), q.trace_id, q.visitor_hash, q.query_masked, q.query_enc, q.query_hash, q.status, q.reason, q.confidence,
        q.sub_questions, q.bullets, q.citations, q.cited_docs, q.evidence, q.checker_dropped, q.mode, q.cache_hit, q.latency_ms,
        q.input_tokens, q.output_tokens, q.kb_version, trafficOf(q));
    },
    async queryExists(traceId) {
      return Boolean(await first("SELECT 1 AS ok FROM query_log WHERE trace_id = ?1", traceId));
    },
    async addFeedback(f) {
      const r = await run(
        `INSERT INTO feedback (created_at, trace_id, visitor_hash, rating, reason) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(trace_id, visitor_hash) DO UPDATE SET rating = ?4, reason = ?5, created_at = ?1`,
        now(), f.trace_id, f.visitor_hash, f.rating, f.reason);
      return r?.meta?.changes ?? 1;
    },

    // ---- metrics (aggregates only; never returns question text) ----
    // Usage counts visitors only. Our own checks, and rows from before the traffic column, are counted apart.
    async metrics(sinceMs) {
      const [totals, byStatus, byReason, daily, feedback, docs, requests, latencies, left, since] = await Promise.all([
        first(`SELECT COUNT(*) AS questions, COUNT(DISTINCT visitor_hash) AS visitors, AVG(latency_ms) AS avg_latency,
                 SUM(cache_hit) AS cache_hits, SUM(checker_dropped) AS checker_dropped, SUM(bullets) AS bullets,
                 SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, AVG(confidence) AS avg_confidence
               FROM query_log WHERE traffic = 'visitor' AND created_at >= ?1`, sinceMs),
        all("SELECT status, COUNT(*) AS n FROM query_log WHERE traffic = 'visitor' AND created_at >= ?1 GROUP BY status", sinceMs),
        all("SELECT COALESCE(reason, 'answered') AS reason, COUNT(*) AS n FROM query_log WHERE traffic = 'visitor' AND created_at >= ?1 GROUP BY reason ORDER BY n DESC LIMIT 10", sinceMs),
        all(`SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day, COUNT(*) AS questions,
                 SUM(CASE WHEN status IN ('answered','partial') THEN 1 ELSE 0 END) AS answered,
                 SUM(CASE WHEN status = 'no_answer' THEN 1 ELSE 0 END) AS no_answer,
                 CAST(AVG(latency_ms) AS INTEGER) AS avg_latency
               FROM query_log WHERE traffic = 'visitor' AND created_at >= ?1 GROUP BY day ORDER BY day LIMIT 400`, sinceMs),
        all("SELECT rating, COALESCE(reason, '-') AS reason, COUNT(*) AS n FROM feedback WHERE created_at >= ?1 AND trace_id IN (SELECT trace_id FROM query_log WHERE traffic = 'visitor') GROUP BY rating, reason", sinceMs),
        all("SELECT cited_docs FROM query_log WHERE traffic = 'visitor' AND created_at >= ?1 AND cited_docs IS NOT NULL AND cited_docs != '' ORDER BY created_at DESC LIMIT 5000", sinceMs),
        first(`SELECT COUNT(*) AS requests, SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END) AS errors_5xx,
                 SUM(CASE WHEN status = 429 THEN 1 ELSE 0 END) AS limited FROM request_log WHERE traffic = 'visitor' AND created_at >= ?1`, sinceMs),
        all("SELECT latency_ms FROM query_log WHERE traffic = 'visitor' AND created_at >= ?1 ORDER BY created_at DESC LIMIT 5000", sinceMs),
        first(`SELECT SUM(CASE WHEN traffic = 'test' THEN 1 ELSE 0 END) AS test, SUM(CASE WHEN traffic IS NULL THEN 1 ELSE 0 END) AS unlabelled
               FROM query_log WHERE created_at >= ?1`, sinceMs),
        first("SELECT MIN(created_at) AS at FROM query_log WHERE traffic IN ('visitor', 'test')"),
      ]);
      return { totals, byStatus, byReason, daily, feedback, docs, requests, latencies: latencies.map((r) => r.latency_ms), left, since: since?.at ?? null };
    },
    async recentHealth(sinceMs) {
      return first(`SELECT COUNT(*) AS requests, SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END) AS errors,
                      CAST(AVG(duration_ms) AS INTEGER) AS avg_ms FROM request_log WHERE created_at >= ?1 AND route LIKE 'api_%'`, sinceMs);
    },

    // ---- retention ----
    async purge(retentionDays) {
      const cutoff = now() - retentionDays * 86400000;
      await db.batch([
        db.prepare("DELETE FROM request_log WHERE created_at < ?1").bind(cutoff),
        db.prepare("DELETE FROM query_log WHERE created_at < ?1").bind(cutoff),
        db.prepare("DELETE FROM feedback WHERE created_at < ?1").bind(cutoff),
        db.prepare("DELETE FROM usage_pass WHERE window_ends_at < ?1").bind(now()),
        db.prepare("DELETE FROM idempotency WHERE created_at < ?1").bind(now() - 86400000),
        db.prepare("DELETE FROM counter WHERE expires_at < ?1").bind(now()),
      ]);
    },
  };
}
