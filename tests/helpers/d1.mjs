// Minimal Cloudflare D1 stand-in on node:sqlite for unit and integration tests. Supports the API
// surface the repo uses: prepare().bind().run()/first()/all(), and batch(). Migrations are applied
// from ../../migrations so tests run against the real schema.
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";

const MIGRATIONS = new URL("../../migrations/", import.meta.url);

class Statement {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Statement(this.db, this.sql, args); }
  #params() {
    // D1 uses ?1 ?2 … ; node:sqlite accepts the same numbered parameters positionally.
    return this.args.map((v) => (v === undefined ? null : typeof v === "boolean" ? Number(v) : v));
  }
  async run() {
    if (this.db.failing) throw new Error("D1_ERROR: simulated outage");
    const st = this.db.sqlite.prepare(this.sql);
    if (/\bRETURNING\b/i.test(this.sql)) { const rows = st.all(...this.#params()); return { success: true, results: rows, meta: { changes: rows.length } }; }
    const r = st.run(...this.#params());
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async first(col) {
    if (this.db.failing) throw new Error("D1_ERROR: simulated outage");
    const row = this.db.sqlite.prepare(this.sql).get(...this.#params());
    if (!row) return null;
    const plain = { ...row };
    return col ? plain[col] : plain;
  }
  async all() {
    if (this.db.failing) throw new Error("D1_ERROR: simulated outage");
    return { success: true, results: this.db.sqlite.prepare(this.sql).all(...this.#params()).map((r) => ({ ...r })) };
  }
}

export function createD1() {
  const sqlite = new DatabaseSync(":memory:");
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) sqlite.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
  const db = {
    sqlite,
    failing: false,
    prepare: (sql) => new Statement(db, sql),
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
    async exec(sql) { sqlite.exec(sql); return { count: 1 }; },
  };
  return db;
}
