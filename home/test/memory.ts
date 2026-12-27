// The home's logic on Node's built-in SQLite, the same engine Cloudflare uses, with a clock the test moves.
import { DatabaseSync } from "node:sqlite";
import { Core } from "../src/core.ts";
import type { Row, Sql } from "../src/core.ts";
import { KeyRing } from "../src/google.ts";
import type { KeyStore } from "../src/google.ts";

export interface TestHome {
  core: Core;
  sql: Sql;
  clock: { now: number };
  /** The keys, as Cloudflare would keep them apart from the home's storage. */
  keys: Map<string, string>;
  /** Fetches, makes and destroys keys, as home.ts does around each call. A new one after reopen(). */
  ring: () => KeyRing;
  /** Opens the same data again, as after an update of the home. null: with nowhere to keep keys. */
  reopen(keys?: KeyStore | null): Core;
}

/** Turns what is stored into how a home before version 5 kept it: one version of a result, and nobody checked it. */
export function backToVersion4(sql: Sql): void {
  sql("DROP TABLE checks");
  sql("ALTER TABLE tasks DROP COLUMN checks");
  sql("DROP INDEX rules_learned");
  for (const c of ["code", "run_id", "about"]) sql(`ALTER TABLE rules DROP COLUMN ${c}`);
  sql("ALTER TABLE progress RENAME TO progress_now");
  sql(`CREATE TABLE progress (task_id INTEGER NOT NULL, n INTEGER NOT NULL, handover INTEGER NOT NULL,
    helper_id INTEGER NOT NULL, ai TEXT NOT NULL, item TEXT NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY (task_id, n)) WITHOUT ROWID`);
  sql("INSERT INTO progress SELECT task_id, n, handover, helper_id, ai, item, saved_at FROM progress_now");
  sql("DROP TABLE progress_now");
  sql("UPDATE settings SET value = '4' WHERE key = 'version'");
}

/** Work stopped early, and no AI writes its last answer in time. So the home does. */
export function nobodyWrites(home: TestHome): void {
  home.clock.now += 30 * 60_000;
  home.core.tick();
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
  const keys = new Map<string, string>();
  const store: KeyStore = { get: async (k: string) => keys.get(k) ?? null, put: async (k: string, v: string) => void keys.set(k, v), delete: async (k: string) => void keys.delete(k) };
  let ring: KeyRing;
  const open = (other: KeyStore | null = store) => {
    ring = new KeyRing(other ?? undefined);
    return new Core(sql, () => clock.now, tx, hold, ring.get);
  };
  const core = open();
  if (!reviewer) sql("DELETE FROM agents WHERE role = 'reviewer'");
  return { core, sql, clock, keys, ring: () => ring, reopen: open };
}
