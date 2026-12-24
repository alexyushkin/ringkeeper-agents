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

export function testHome(hold?: number): TestHome {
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
  return { core: open(), sql, clock, reopen: open };
}
