// What came from Google, and everything made from it, is kept for 30 days at most and never after Google is disconnected:
// https://workspace.google.com/terms/ai-tools/ and docs/DECISIONS.md.
// The first job of a run that may read from Google marks the run. From then on every text written in that run is stored
// locked, with a key of its own. Cloudflare can restore the home's storage as it was up to 30 days ago, so deleting there
// isn't enough: the key is kept outside it, and once the key is gone, an old copy can't be read either.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Core, Row, Sql, Value } from "./core.ts";

const HOUR = 3_600_000;
/** 30 days, less an hour for a timer that is late. */
export const GOOGLE_DAYS = 30;
export const GOOGLE_KEEP = GOOGLE_DAYS * 24 * HOUR - HOUR;
/** Google's tools have to be gone for this long before the content is deleted: a connection can be away for a moment. */
export const GOOGLE_LOST = HOUR;
/** A new key can take a minute to show up everywhere. One that is gone for this long doesn't come back. */
export const KEY_AWAY = 10 * 60_000;

export const GOOGLE_TABLES = [
  // since: just before the first job that may read from Google was given out. lost_at: no computer reaches the client's
  // Google any more. key: what its key is called, not the key. away_at: it wasn't found. gone_at: the texts were deleted.
  // dropped: so was the key.
  `CREATE TABLE IF NOT EXISTS google (run_id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL, since INTEGER NOT NULL, key TEXT NOT NULL, lost_at INTEGER, away_at INTEGER,
    gone_at INTEGER, dropped INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS google_open ON google (run_id) WHERE dropped = 0`,
];

/** No text starts with this by itself. */
export const LOCKED = "\u0001G";
export const GONE = "Deleted, together with what this work read from Google.";

/** Every place a run's texts are in, and what is left there. A place that is missing here would show up in the test that
 * looks through the whole storage. */
const OF_RUN = "run_id = ?", OF_JOB = "task_id IN (SELECT id FROM tasks WHERE run_id = ?)";
const PLACES: [table: string, which: string, left: Record<string, string>][] = [
  ["runs", "id = ?", { note: GONE, answer: GONE }],
  ["tasks", OF_RUN, { title: "Deleted", instructions: GONE, note: "" }],
  ["progress", OF_JOB, { item: JSON.stringify({ title: "Deleted", text: GONE, points: [], sources: [], decisions: [], questions: [] }) }],
  ["checks", OF_JOB, { notes: GONE }],
  ["results", OF_JOB, { data: JSON.stringify({ do: "answer", text: GONE }) }],
  ["questions", OF_RUN, { question: GONE, answer: GONE }],
  ["actions", OF_RUN, { details: "{}", why: GONE, note: "", said: "" }],
];

/** A row as it may leave the home in a file: with what is left where a text is locked. Null where nothing is left of it. */
export function leftIn(table: string, r: Row): Row | null {
  const locked = Object.keys(r).filter((k) => typeof r[k] === "string" && r[k].startsWith(LOCKED));
  if (!locked.length) return r;
  const left = PLACES.find(([t]) => t === table)?.[2];
  return left ? { ...r, ...Object.fromEntries(locked.map((k) => [k, left[k] ?? GONE])) } : null;
}

/** The key for a run isn't here yet. Whoever called the home gets it and calls again. */
export class KeyNeeded extends Error {
  readonly run: number;
  readonly key: string;
  constructor(mark: Row) {
    super("A key is needed.");
    this.run = Number(mark.run_id);
    this.key = String(mark.key);
  }
}

export class Google {
  /** The storage, with everything locked readable. */
  readonly sql: Sql;
  private readonly raw: Sql;
  private readonly now: () => number;
  private readonly key: (run: number) => Uint8Array | undefined;

  constructor(raw: Sql, now: () => number, key: (run: number) => Uint8Array | undefined) {
    this.raw = raw;
    this.now = now;
    this.key = key;
    this.sql = (q, ...args) => {
      const rows = raw(q, ...args);
      for (const r of rows) for (const k in r) if (typeof r[k] === "string" && r[k].startsWith(LOCKED)) r[k] = this.unlock(r[k]);
      return rows;
    };
  }

  /** The mark of a run whose content is still here. */
  of(run: Value): Row | undefined {
    return this.raw("SELECT * FROM google WHERE run_id = ? AND gone_at IS NULL", run)[0];
  }

  /** The mark of any run, also one whose content was deleted. */
  ever(run: Value): Row | undefined {
    return this.raw("SELECT * FROM google WHERE run_id = ?", run)[0];
  }

  all(): Row[] {
    return this.raw("SELECT * FROM google WHERE dropped = 0 AND gone_at IS NULL ORDER BY run_id");
  }

  mark(run: number, client: number, key: string): void {
    this.raw("INSERT INTO google (run_id, client_id, since, key) VALUES (?, ?, ?, ?)", run, client, this.now(), key);
  }

  set(run: Value, what: "lost_at" | "away_at", at: number | null): void {
    this.raw(`UPDATE google SET ${what} = ? WHERE run_id = ? AND ${what} IS NOT ?`, at, run, at);
  }

  /** A text of this run, as it is stored. */
  lock<T extends string | null>(run: Value, text: T): T {
    const mark = text ? this.of(run) : undefined;
    if (!text || !mark) return text;
    const key = this.key(Number(run));
    if (!key) throw new KeyNeeded(mark);
    const nonce = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(String(run)));
    const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return `${LOCKED}${run}:${Buffer.concat([nonce, c.getAuthTag(), body]).toString("base64")}` as T;
  }

  /** What a tool said, or a computer found, for this run. It can come in after everything was deleted, and then it isn't kept. */
  lockLate<T extends string | null>(run: Value, text: T): T | "" {
    return this.ever(run)?.gone_at || this.raw("SELECT 1 FROM runs WHERE id = ? AND status = 'deleted'", run).length ? "" : this.lock(run, text);
  }

  private unlock(stored: string): string {
    const [, run, data] = /^..(\d{1,12}):([A-Za-z0-9+/=]+)$/.exec(stored) ?? [];
    // Written by somebody who knows what a locked text looks like. It is only a text.
    if (!run) return stored.slice(LOCKED.length);
    const mark = this.of(Number(run));
    if (!mark) return GONE;
    const key = this.key(Number(run));
    if (!key) throw new KeyNeeded(mark);
    const all = Buffer.from(data, "base64");
    try {
      const d = createDecipheriv("aes-256-gcm", key, all.subarray(0, 12)).setAAD(Buffer.from(run)).setAuthTag(all.subarray(12, 28));
      return Buffer.concat([d.update(all.subarray(28)), d.final()]).toString("utf8");
    } catch {
      return GONE;
    }
  }

  /** Takes out everything that is locked, without reading it: the key may be gone already. */
  wipe(run: number): void {
    for (const [table, which, left] of PLACES) {
      for (const [column, text] of Object.entries(left)) this.raw(`UPDATE ${table} SET ${column} = ? WHERE ${which} AND SUBSTR(${column}, 1, 2) = ?`, text, run, LOCKED);
    }
    // Without the details no computer can look for a change any more. The user still can.
    this.raw("DELETE FROM looks WHERE action_id IN (SELECT id FROM actions WHERE run_id = ?)", run);
    this.raw(`DELETE FROM made WHERE ${OF_JOB} AND SUBSTR(data, 1, 2) = ?`, run, LOCKED);
    this.raw("DELETE FROM rules WHERE run_id = ? AND SUBSTR(text, 1, 2) = ?", run, LOCKED);
    this.raw("DELETE FROM events WHERE run_id = ? AND SUBSTR(text, 1, 2) = ?", run, LOCKED);
    this.raw("UPDATE google SET gone_at = ? WHERE run_id = ?", this.now(), run);
  }

  /** The runs whose texts are gone, but whose keys aren't yet. */
  toDrop(): { run: number; key: string }[] {
    return this.raw("SELECT run_id, key FROM google WHERE dropped = 0 AND gone_at IS NOT NULL").map((r) => ({ run: Number(r.run_id), key: String(r.key) }));
  }

  dropped(run: number): void {
    this.raw("UPDATE google SET dropped = 1 WHERE run_id = ?", run);
  }

  /** When something is due. */
  nextWake(): number | null {
    const [r] = this.raw("SELECT MIN(MIN(since + ?, COALESCE(lost_at + ?, since + ?))) AS at FROM google WHERE dropped = 0 AND gone_at IS NULL", GOOGLE_KEEP, GOOGLE_LOST, GOOGLE_KEEP);
    // A key that couldn't be destroyed is tried again.
    const drop = this.toDrop().length ? [this.now() + KEY_AWAY] : [];
    const all = [...(r.at === null ? [] : [Number(r.at)]), ...drop];
    return all.length ? Math.min(...all) : null;
  }
}

/** Tells two changes with the same details apart from others, also after the details were deleted. */
export const markOf = (salt: string, ...parts: Value[]) => createHash("sha256").update(JSON.stringify([salt, ...parts])).digest("hex");

/** Where the keys are, outside the home's own storage. On Cloudflare: Workers KV, which has no history to restore. */
export interface KeyStore {
  get(name: string): Promise<string | null>;
  /** With `how` it destroys the key by itself after this many seconds, even if the home never runs again. */
  put(name: string, value: string, how?: { expirationTtl: number }): Promise<void>;
  delete(name: string): Promise<void>;
}

/** The keys in use. The home's logic can't wait for anything, so a key it lacks is fetched here, and it is asked again. */
export class KeyRing {
  private readonly keys = new Map<number, Uint8Array>();
  private readonly store: KeyStore | undefined;

  constructor(store: KeyStore | undefined) {
    this.store = store;
  }

  get = (run: number): Uint8Array | undefined => this.keys.get(run);

  /** One call to the home, with the keys it needs before and after. */
  async call<T>(core: Core, name: string, fn: () => T): Promise<T> {
    core.mayCall(name);
    const value = await this.with(core, fn);
    // A job may have waited only for its key.
    return (await this.after(core)) && name === "next" && (value as { status?: string }).status === "nothing" ? this.with(core, fn) : value;
  }

  /** Every change the home makes is one transaction, so a call that stopped for a key changed nothing. */
  async with<T>(core: Core, fn: () => T): Promise<T> {
    for (;;) {
      try {
        return fn();
      } catch (e) {
        if (!(e instanceof KeyNeeded) || this.keys.has(e.run)) throw e;
        const found = await this.store?.get(e.key);
        if (found) {
          this.keys.set(e.run, Buffer.from(found, "base64"));
          core.keyFound(e.run);
        } else if (!core.keyAway(e.run)) throw new Error("The key for what was read from Google isn't there yet.");
      }
    }
  }

  /** Makes the keys that are wanted, and destroys those of deleted content. True if there is a new one. */
  async after(core: Core): Promise<boolean> {
    let made = false;
    try {
      for (const run of this.store ? core.keysWanted() : []) {
        const name = `google-${randomBytes(12).toString("hex")}`;
        const key = randomBytes(32);
        await this.store!.put(name, key.toString("base64"), { expirationTtl: GOOGLE_DAYS * 24 * 3_600 });
        // Two calls at the same time can both make one. Only the first counts.
        if (core.keyReady(run, name)) {
          this.keys.set(run, key);
          made = true;
        } else await this.store!.delete(name);
      }
      for (const { run, key } of core.keysToDrop()) {
        this.keys.delete(run);
        await this.store?.delete(key);
        core.keyDropped(run);
      }
    } catch {
      // What the call did is done. The keys are tried again at the next one, or when the timer goes off.
      console.error("The home couldn't reach the place for its keys.");
    }
    return made;
  }
}
