// The home's logic on Node's built-in SQLite, the same engine Cloudflare uses, with a clock the test moves.
import { DatabaseSync } from "node:sqlite";
import { Core } from "../src/core.ts";
import type { Row, Sql } from "../src/core.ts";

export interface TestHome {
  core: Core;
  sql: Sql;
  clock: { now: number };
  /** Opens the same data again, as after an update of the home. */
  reopen(): Core;
}

/** Turns what is stored into how a home before version 5 kept it: one version of a result, and nobody checked it. */
export function backToVersion4(sql: Sql): void {
  sql("DROP TABLE checks");
  sql("ALTER TABLE tasks DROP COLUMN checks");
  sql("ALTER TABLE rules DROP COLUMN code");
  sql("ALTER TABLE progress RENAME TO progress_now");
  sql(`CREATE TABLE progress (task_id INTEGER NOT NULL, n INTEGER NOT NULL, handover INTEGER NOT NULL,
    helper_id INTEGER NOT NULL, ai TEXT NOT NULL, item TEXT NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY (task_id, n)) WITHOUT ROWID`);
  sql("INSERT INTO progress SELECT task_id, n, handover, helper_id, ai, item, saved_at FROM progress_now");
  sql("DROP TABLE progress_now");
  sql("UPDATE settings SET value = '4' WHERE key = 'version'");
}

/** The first team starts without its reviewer here: most tests aren't about checking. */
export function testHome(hold?: number, reviewer = false): TestHome {
  const db = new DatabaseSync(":memory:");
  const sql: Sql = (q, ...args) => db.prepare(q).all(...args) as Row[];
  let depth = 0;
  const tx = <T>(fn: () => T): T => {
    if (depth) return fn();
    depth++;
    db.exec("BEGIN");
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    } finally {
      depth--;
    }
  };
  const clock = { now: Date.UTC(2027, 0, 4, 9) };
  const open = () => new Core(sql, () => clock.now, tx, hold);
  const core = open();
  if (!reviewer) sql("DELETE FROM agents WHERE role = 'reviewer'");
  return { core, sql, clock, reopen: open };
}
