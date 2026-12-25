// What the user's phone is told, and when. One alert for each problem: it comes once, and again only for something new.
// An alert shows on a locked phone, so it names the team and what it needs, and nothing of the work itself.
import { createHash } from "node:crypto";
import type { Row, Sql } from "./core.ts";
import { Problem } from "./shared/check.ts";
import { hideSecrets } from "./shared/secrets.ts";

const MINUTE = 60_000;
/** How long work waits for a computer before the phone is told. */
export const WAITS_FOR_COMPUTER = 15 * MINUTE;
/** More of the same in the same work is told at most this often. */
export const MORE_AFTER = 10 * MINUTE;
/** How long until an alert that couldn't be sent is tried again. After the last one the home gives up on it. */
const AGAIN = [1, 5, 15, 60, 180].map((m) => m * MINUTE);
/** Cloudflare's free plan allows 50 requests to others at a time. */
export const MAX_PHONES = 10;
const AT_ONCE = 4;

export const ALERT_TABLES = [
  // A phone, or any browser, that gets alerts. Its address and keys were made by the browser and never leave the home,
  // except to send an alert there. problem: why it gets none any more.
  `CREATE TABLE IF NOT EXISTS phones (id INTEGER PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL UNIQUE, key TEXT NOT NULL, auth TEXT NOT NULL,
    added_at INTEGER NOT NULL, problem TEXT NOT NULL DEFAULT '')`,
  // One row for each problem that is open now. ids: what is part of it. told: what the phone was told of. next_at: when it
  // is sent, or null once it was. phones: who still has to get it, while it is being sent, and saying: what it says.
  `CREATE TABLE IF NOT EXISTS alerts (key TEXT PRIMARY KEY, ids TEXT NOT NULL, told TEXT NOT NULL DEFAULT '[]', told_at INTEGER, message TEXT NOT NULL,
    next_at INTEGER, tries INTEGER NOT NULL DEFAULT 0, phones TEXT, saying TEXT) WITHOUT ROWID`,
];

/** The home's own pair of keys. It only shows a browser that an alert comes from this home. */
export interface AlertKey {
  /** What the browser gets. */
  public: string;
  /** Stays in the home. */
  private: Record<string, unknown>;
}

/** Why work waits for a computer that is off or needs attention. The same key is the same problem, for every job and team. */
export interface Cause {
  key: string;
  /** Goes after "Waits for". */
  what: string;
  /** Since when, if it is known. Otherwise since it is noticed. */
  since?: number;
  /** It is a problem only from then on. */
  from?: number;
}

export interface Open {
  key: string;
  ids: string[];
  title: string;
  body: string;
  /** The page it opens. */
  to: string;
  at: number;
}

export interface AlertDue {
  key: string;
  phone: { id: number; address: string; key: string; auth: string };
  message: { title: string; body: string; to: string; tag: string };
}

/** sent: taken by the browser's maker. gone: that browser takes no alerts any more. again: not now, and how long it asked to wait. */
export type Outcome = "sent" | "gone" | "refused" | { again: number };

export interface ShownPhone {
  id: number;
  name: string;
  addedAt: number;
  problem: string;
}

/** Sent once, whatever becomes of the work. */
const ONCE = "once:";
const list = (v: unknown) => JSON.parse(String(v ?? "[]")) as string[];
const base64url = (v: unknown, bytes: number) => (typeof v === "string" && /^[\w-]+$/.test(v) && Buffer.from(v, "base64url").length === bytes ? v : null);

export class Alerts {
  private readonly sql: Sql;
  private readonly now: () => number;
  /** When a computer that is quiet starts to count as a problem. Kept only here: the timer is already set for it. */
  private soon: number | null = null;

  constructor(sql: Sql, now: () => number) {
    this.sql = sql;
    this.now = now;
  }

  // ---------- Phones ----------

  /** Whether anybody gets alerts. Without that nothing about them is kept. */
  on(): boolean {
    return this.sql("SELECT 1 FROM phones WHERE problem = '' LIMIT 1").length > 0;
  }

  shown(): ShownPhone[] {
    return this.sql("SELECT id, name, added_at, problem FROM phones ORDER BY id").map((p) => ({ id: Number(p.id), name: String(p.name), addedAt: Number(p.added_at), problem: String(p.problem) }));
  }

  /** The address was checked before. before: the number this same browser had. */
  add(sent: { address: string; key: unknown; auth: unknown; name: unknown; before: unknown }): number {
    const key = base64url(sent.key, 65), auth = base64url(sent.auth, 16);
    if (!key || !auth) throw new Problem("This browser's answer isn't readable. Reload the page and turn alerts on again.");
    this.sql("DELETE FROM phones WHERE address = ? OR id = ?", sent.address, Number(sent.before) || 0);
    // Nobody was told of anything lately, so what is kept from before says nothing.
    if (!this.on()) this.sql("DELETE FROM alerts");
    if (this.shown().length >= MAX_PHONES) throw new Problem(`At most ${MAX_PHONES} devices can get alerts. Remove one first.`);
    const name = hideSecrets(String(sent.name ?? "")).replace(/\s+/g, " ").trim().slice(0, 40) || "A device";
    const [{ id }] = this.sql("INSERT INTO phones (name, address, key, auth, added_at) VALUES (?, ?, ?, ?, ?) RETURNING id", name, sent.address, key, auth, this.now());
    return Number(id);
  }

  remove(id: number): void {
    this.sql("DELETE FROM phones WHERE id = ?", id);
    if (!this.on()) this.sql("DELETE FROM alerts");
  }

  /** Shows that alerts reach this one. */
  test(id: number): void {
    if (!this.sql("SELECT 1 FROM phones WHERE id = ? AND problem = ''", id).length) throw new Problem("This device gets no alerts now. Turn them on again there.");
    this.once(`test:${id}`, { title: "Ringkeeper Agents", body: "Alerts work on this device.", to: "/" }, [id]);
  }

  // ---------- What is open ----------

  /** Says something once, also when the work it is about is over. */
  once(key: string, said: { title: string; body: string; to: string }, phones: number[] | null = null): void {
    if (!this.on()) return;
    this.sql("INSERT OR REPLACE INTO alerts (key, ids, message, next_at, phones) VALUES (?, '[\"1\"]', ?, ?, ?)", ONCE + key, JSON.stringify(said), this.now(), phones && JSON.stringify(phones));
  }

  /** Compares what is open now with what the phone was told. quiet: the user is looking at it, so it counts as told. */
  sync(open: Open[], soon: number | null, quiet = false): void {
    this.soon = soon;
    const now = this.now();
    const before = new Map(this.sql("SELECT * FROM alerts WHERE SUBSTR(key, 1, ?) <> ?", ONCE.length, ONCE).map((r) => [String(r.key), r]));
    for (const o of open) {
      const ids = JSON.stringify(o.ids), message = JSON.stringify({ title: o.title, body: o.body, to: o.to });
      const r = before.get(o.key);
      before.delete(o.key);
      if (!r) {
        this.sql("INSERT INTO alerts (key, ids, told, told_at, message, next_at) VALUES (?, ?, ?, ?, ?, ?)", o.key, ids, quiet ? ids : "[]", quiet ? now : null, message, quiet ? null : o.at);
      } else if (r.next_at !== null) {
        // Not sent yet, or on its way. It says what is true by then.
        if (r.ids !== ids || r.message !== message) this.sql("UPDATE alerts SET ids = ?, message = ? WHERE key = ?", ids, message, o.key);
      } else if (o.ids.some((id) => !list(r.told).includes(id))) {
        this.sql("UPDATE alerts SET ids = ?, message = ?, next_at = ?, tries = 0 WHERE key = ?", ids, message, Math.max(now, Number(r.told_at) + MORE_AFTER), o.key);
      }
    }
    // Settled, so the same thing later is a new problem.
    for (const key of before.keys()) this.sql("DELETE FROM alerts WHERE key = ?", key);
  }

  // ---------- Sending ----------

  /** What is due, for each phone that still has to get it. Nobody else takes it for a minute. */
  take(): AlertDue[] {
    const due = this.sql("SELECT * FROM alerts WHERE next_at <= ? ORDER BY next_at LIMIT ?", this.now(), AT_ONCE);
    if (!due.length) return [];
    const all = this.sql("SELECT * FROM phones WHERE problem = ''");
    return due.flatMap((r) => {
      const left = r.phones === null ? null : (JSON.parse(String(r.phones)) as number[]);
      const to = all.filter((p) => !left || left.includes(Number(p.id)));
      this.sql("UPDATE alerts SET next_at = ?, phones = ?, saying = ids WHERE key = ?", this.now() + MINUTE, JSON.stringify(to.map((p) => Number(p.id))), r.key);
      if (!to.length) this.settled(r);
      const message = { ...(JSON.parse(String(r.message)) as { title: string; body: string; to: string }), tag: tagOf(r) };
      return to.map((p) => ({ key: String(r.key), message, phone: { id: Number(p.id), address: String(p.address), key: String(p.key), auth: String(p.auth) } }));
    });
  }

  sent(key: string, phone: number, became: Outcome): void {
    if (became === "gone") this.sql("UPDATE phones SET problem = 'This device takes no alerts any more. Turn them on again there.' WHERE id = ?", phone);
    if (became === "refused") this.sql("UPDATE phones SET problem = 'Alerts for this device were refused. Turn them on again there.' WHERE id = ?", phone);
    // Settled in the meantime, or the last device is gone.
    const r = this.sql("SELECT * FROM alerts WHERE key = ? AND phones IS NOT NULL", key)[0];
    if (!r) return;
    if (typeof became === "object") {
      const wait = AGAIN[Number(r.tries)];
      if (wait === undefined) return this.settled(r);
      // Each phone that failed says so. The first counts the try, and all get it again together.
      const next = this.now() + Math.max(wait, became.again);
      if (Number(r.next_at) < next) this.sql("UPDATE alerts SET next_at = ? WHERE key = ?", next, key);
      return;
    }
    const left = (JSON.parse(String(r.phones)) as number[]).filter((id) => id !== phone);
    if (left.length) this.sql("UPDATE alerts SET phones = ? WHERE key = ?", JSON.stringify(left), key);
    else this.settled(r);
  }

  /** Every phone was tried, so a try is over. */
  tried(keys: string[]): void {
    for (const key of keys) this.sql("UPDATE alerts SET tries = tries + 1 WHERE key = ? AND phones IS NOT NULL", key);
  }

  private settled(r: Row): void {
    if (String(r.key).startsWith(ONCE)) this.sql("DELETE FROM alerts WHERE key = ?", r.key);
    else this.sql("UPDATE alerts SET told = COALESCE(saying, ids), told_at = ?, next_at = NULL, tries = 0, phones = NULL, saying = NULL WHERE key = ?", this.now(), r.key);
  }

  nextWake(): number | null {
    const [{ at }] = this.sql("SELECT MIN(next_at) AS at FROM alerts");
    const all = [at === null ? null : Number(at), this.soon].filter((x) => x !== null);
    return all.length ? Math.min(...all) : null;
  }
}

/** The same problem has the same mark, so a newer alert takes the place of an older one on the phone. It tells the
 * browser's maker nothing. */
const tagOf = (r: Row) => createHash("sha256").update(String(r.key)).digest("base64url").slice(0, 32);
