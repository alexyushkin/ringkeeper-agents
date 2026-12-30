// Changes to a client's live tools, and the log of what became of each: asked, approved, started, done or not.
// An agent can only ask for one. The exact details are written here once and never changed, so an approval is always for
// exactly these: another detail is another row, with its own question. What really happened comes from here alone, never
// from what an AI says about it.
import type { Row, Sql, Value } from "./core.ts";
import { markOf } from "./google.ts";
import type { Google } from "./google.ts";
import { CHANGE_CHANGES } from "./shared/status.ts";
import type { ChangeState } from "./shared/status.ts";
import type { Change, Proposal, Seen } from "./shared/types.ts";

const MINUTE = 60_000;
/** Longer than a helper waits for Ringkeeper Connect, which may ask on that computer's screen first. */
export const CHANGE_HOLD = 8 * MINUTE;
/** An approval that nobody could use by then no longer counts. */
export const APPROVAL_LASTS = 24 * 60 * MINUTE;
/** How often a computer may find Connect closed at the last moment. */
export const CHANGE_TRIES = 3;
/** How long after each look the next one comes: what was sent can show up late. */
const LOOK_AGAIN = [MINUTE, 10 * MINUTE];
/** Longer than a computer needs for one look. After that another one may do it. */
const LOOK_HOLD = 3 * MINUTE;
/** The look before a change is a moment older than the change's start. */
const LOOK_BEFORE = 2 * MINUTE;

/** Who said what became of it, where that wasn't the computer that made it. */
export const BY = { computer: 0, user: 1, look: 2 } as const;

export const CHANGE_TABLES = [
  // details: exactly what is sent, as JSON with sorted fields. Nothing ever updates it, only Google's rules delete it.
  // mark: the same for two changes that are exactly the same. It stays, so neither is ever made twice by mistake.
  // alone: 1 where nobody was asked, because the user ticked that for this save.
  `CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL, task_id INTEGER NOT NULL, n INTEGER NOT NULL,
    client_id INTEGER NOT NULL, tool TEXT NOT NULL, source TEXT NOT NULL, details TEXT NOT NULL, why TEXT NOT NULL, status TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '', said TEXT NOT NULL DEFAULT '', helper_id INTEGER, by_user INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0,
    asked_at INTEGER NOT NULL, approved_at INTEGER, hold_until INTEGER, ended_at INTEGER, mark TEXT NOT NULL DEFAULT '', alone INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS actions_by_task ON actions (task_id)`,
  `CREATE INDEX IF NOT EXISTS actions_by_run ON actions (run_id)`,
  `CREATE INDEX IF NOT EXISTS actions_alike ON actions (client_id, tool)`,
  `CREATE INDEX IF NOT EXISTS actions_open ON actions (status) WHERE status IN ('asked', 'approved', 'started', 'unsure')`,
  // Where a change would show. before: whether it was there just before it was sent. next_at: when to look, 0 for now,
  // empty for not at all. Only a change that may have gone through is looked for.
  `CREATE TABLE IF NOT EXISTS looks (action_id INTEGER PRIMARY KEY, tool TEXT NOT NULL, input TEXT NOT NULL, before TEXT NOT NULL DEFAULT '', before_at INTEGER,
    tries INTEGER NOT NULL DEFAULT 0, next_at INTEGER, helper_id INTEGER, found TEXT, found_by TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS looks_open ON looks (next_at) WHERE next_at IS NOT NULL`,
];

/** The same details always give the same text, whatever order the fields came in. */
export function sorted(v: unknown): string {
  const order = (x: unknown): unknown => (Array.isArray(x) ? x.map(order)
    : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([k, y]) => [k, order(y)])) : x);
  return JSON.stringify(order(v));
}

/** "Airtable: update order" */
export const changeName = (a: Row) => `${a.source}: ${String(a.tool).slice(String(a.tool).indexOf("__") + 1).replace(/[_-]+/g, " ").trim()}`;

/** What became of it, for the user and for agents. */
export function outcome(a: Row): string {
  const note = String(a.note);
  switch (a.status as ChangeState) {
    case "planned": return "Not asked yet, because this result isn't finished being checked. It hasn't happened.";
    case "asked": return "Not decided yet. It hasn't happened.";
    case "approved": return a.alone ? "It needs no approval, and isn't made yet." : "Approved, but not made yet.";
    case "started": return "It is being made right now. It isn't known yet whether it worked.";
    case "unsure": return "It may have happened: no answer came back. Nobody repeats it until the user has looked.";
    case "done": return a.by_user === BY.user ? "It happened. The user looked and said so." : a.by_user === BY.look ? "It was made. No answer came back, so a computer looked, and found exactly this." : "It was made.";
    case "failed": return note || (a.by_user ? "It didn't happen. The user looked and said so." : "It didn't work.");
    case "declined": return "The user declined it. It wasn't made.";
    case "dropped": return note || "It wasn't made.";
  }
}

export class Changes {
  private readonly sql: Sql;
  private readonly now: () => number;
  private readonly google: Google;

  constructor(sql: Sql, now: () => number, google: Google) {
    this.sql = sql;
    this.now = now;
    this.google = google;
  }

  private mark(client: Value, tool: Value, details: Value): string {
    return markOf(String(this.sql("SELECT value FROM settings WHERE key = 'salt'")[0].value), client, tool, details);
  }

  /** For changes that came without marks: from before there were any, or from a file. Without details it stays empty. */
  markAll(): void {
    for (const a of this.sql("SELECT id, client_id, tool, details FROM actions WHERE run_id NOT IN (SELECT run_id FROM google WHERE gone_at IS NOT NULL) AND run_id NOT IN (SELECT id FROM runs WHERE status = 'deleted')")) this.sql("UPDATE actions SET mark = ? WHERE id = ?", this.mark(a.client_id, a.tool, a.details), a.id);
  }

  /** Keeps what a result asks for. Nobody is asked before the result has passed. */
  plan(t: Row, n: number, client: number, wanted: (Proposal & { from: string })[]): void {
    const seen = new Set<string>();
    for (const p of wanted) {
      const details = sorted(p.input);
      if (seen.has(p.tool + details)) continue;
      seen.add(p.tool + details);
      this.sql("INSERT INTO actions (run_id, task_id, n, client_id, tool, source, details, why, status, asked_at, mark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)",
        t.run_id, t.id, n, client, p.tool, p.from, this.google.lock(t.run_id, details), this.google.lock(t.run_id, p.why), this.now(), this.mark(client, p.tool, details));
      if (p.look) this.sql("INSERT INTO looks (action_id, tool, input) VALUES ((SELECT MAX(id) FROM actions), ?, ?)", p.look.tool, this.google.lock(t.run_id, sorted(p.look.input)));
    }
  }

  get(id: unknown): Row | undefined {
    return typeof id === "number" && Number.isInteger(id) ? this.sql("SELECT * FROM actions WHERE id = ?", id)[0] : undefined;
  }

  ofJob(t: Row): Row[] {
    return this.sql("SELECT * FROM actions WHERE task_id = ? ORDER BY id", t.id);
  }

  in(...states: ChangeState[]): Row[] {
    // The two conditions say the same. The first one lets the short list of open ones be used.
    return this.sql("SELECT * FROM actions WHERE status IN ('asked', 'approved', 'started', 'unsure') AND status IN (SELECT value FROM json_each(?)) ORDER BY id", JSON.stringify(states));
  }

  /** The only place a change's status changes. */
  to(a: Row, to: ChangeState, set: { note?: string; said?: string; helper?: number; tries?: number; by?: number; alone?: true } = {}): void {
    const from = a.status as ChangeState;
    if (!CHANGE_CHANGES[from].includes(to)) throw new Error(`A change can't go from ${from} to ${to}.`);
    const now = this.now();
    const over = ["done", "failed", "declined", "dropped"].includes(to);
    const done = this.sql(
      `UPDATE actions SET status = ?, note = ?, said = ?, helper_id = ?, tries = ?, by_user = ?, asked_at = ?, approved_at = ?, hold_until = ?, ended_at = ?, alone = ?
       WHERE id = ? AND status = ? RETURNING id`,
      to, this.google.lock(a.run_id, set.note ?? ""), this.google.lockLate(a.run_id, set.said ?? String(a.said)), set.helper ?? a.helper_id, set.tries ?? a.tries, set.by ?? BY.computer, to === "asked" || to === "unsure" ? now : a.asked_at,
      // Back from a computer that never sent it: the approval is as old as it was.
      to === "asked" ? null : to === "approved" && (from === "asked" || from === "planned") ? now : a.approved_at,
      to === "started" ? now + CHANGE_HOLD : null, over ? now : null, set.alone ? 1 : to === "asked" || to === "planned" ? 0 : a.alone, a.id, from,
    );
    if (!done.length) throw new Error("The change changed at the same time.");
    this.sql("UPDATE looks SET next_at = ?, tries = 0 WHERE action_id = ?", to === "unsure" ? 0 : null, a.id);
  }

  // ---------- Looking whether it happened ----------

  look(a: Row): Row | undefined {
    return this.sql("SELECT * FROM looks WHERE action_id = ?", a.id)[0];
  }

  /** Kept with the start, so any computer can compare with it later. */
  sawBefore(a: Row, seen: Seen | undefined): void {
    this.sql("UPDATE looks SET before = ?, before_at = ?, found = NULL, found_by = '' WHERE action_id = ?", seen ?? "", this.now(), a.id);
  }

  /** Those to look for now, the oldest first. */
  toLook(): Row[] {
    return this.sql("SELECT a.* FROM looks l JOIN actions a ON a.id = l.action_id WHERE l.next_at <= ? AND a.status = 'unsure' ORDER BY a.id", this.now());
  }

  looksNow(a: Row, helper: number): void {
    this.sql("UPDATE looks SET tries = tries + 1, helper_id = ?, next_at = CASE WHEN tries < ? THEN ? END WHERE action_id = ?", helper, LOOK_AGAIN.length, this.now() + LOOK_HOLD, a.id);
  }

  /** The computer can't reach it any more. That was no look, and another one may do it. */
  notLooked(a: Row): void {
    this.sql("UPDATE looks SET tries = tries - 1, next_at = 0, helper_id = NULL WHERE action_id = ?", a.id);
  }

  /** What was found, and whether to look again. Without an answer, found stays empty. */
  looked(a: Row, by: string, found: string | null): void {
    const l = this.look(a)!;
    // Where it was there before already, looking again can't settle it.
    const wait = found === null || l.before === "none" ? LOOK_AGAIN[Number(l.tries) - 1] : undefined;
    this.sql("UPDATE looks SET found = COALESCE(?, found), found_by = ?, next_at = ?, helper_id = NULL WHERE action_id = ?", this.google.lockLate(a.run_id, found), by, wait === undefined ? null : this.now() + wait, a.id);
  }

  /** Those whose time has come, once each. */
  dueLooks(): boolean {
    return this.sql("UPDATE looks SET next_at = 0 WHERE next_at > 0 AND next_at <= ? RETURNING action_id", this.now()).length > 0;
  }

  /** Whether another change in the same place was made, or may have been, since the look before. What is there now could
   * then be that one's doing. */
  mixed(a: Row): boolean {
    const since = Number(this.look(a)?.before_at ?? 0) - LOOK_BEFORE;
    return this.sql("SELECT 1 FROM actions WHERE client_id = ? AND source = ? AND id <> ? AND (status IN ('started', 'unsure') OR (status = 'done' AND ended_at >= ?)) LIMIT 1", a.client_id, a.source, a.id, since).length > 0;
  }

  /** The newest other change that is exactly the same: for this client, with this tool and these details. */
  alike(a: Row, ...states: ChangeState[]): Row | undefined {
    return this.sql("SELECT * FROM actions WHERE client_id = ? AND tool = ? AND mark = ? AND id <> ? AND status IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT 1",
      a.client_id, a.tool, a.mark, a.id, JSON.stringify(states))[0];
  }

  /** Whether exactly the same was already made in this work, or is waiting to be made for another result. */
  isIn(a: Row): "made" | "asked for" | null {
    const [same] = this.sql("SELECT status FROM actions WHERE run_id = ? AND client_id = ? AND tool = ? AND mark = ? AND id <> ? AND (status = 'done' OR (status IN ('asked', 'approved', 'started', 'unsure') AND NOT (task_id = ? AND n = ?))) ORDER BY status = 'done' DESC LIMIT 1",
      a.run_id, a.client_id, a.tool, a.mark, a.id, a.task_id, a.n);
    return !same ? null : same.status === "done" ? "made" : "asked for";
  }

  /** One that is exactly the same may have gone through and nobody has looked yet. */
  locked(a: Row): boolean {
    // One that came from a file without its details, because its work read from Google, could be the same.
    return !!this.alike(a, "started", "unsure") || this.sql("SELECT 1 FROM actions WHERE client_id = ? AND tool = ? AND mark = '' AND id <> ? AND status IN ('started', 'unsure') LIMIT 1", a.client_id, a.tool, a.id).length > 0;
  }

  /** What an agent hears about it. */
  told(rows: Row[]): Change[] {
    return rows.map((a) => ({ what: changeName(a), details: JSON.parse(String(a.details)) as Change["details"], why: String(a.why), outcome: outcome(a), said: String(a.said) }));
  }

  /** When something here is due. */
  nextWake(): number | null {
    // It names all four, so the short list of open ones is used.
    const [r] = this.sql("SELECT MIN(CASE status WHEN 'started' THEN hold_until WHEN 'approved' THEN approved_at + ? END) AS at FROM actions WHERE status IN ('asked', 'approved', 'started', 'unsure')", APPROVAL_LASTS);
    const [l] = this.sql("SELECT MIN(next_at) AS at FROM looks WHERE next_at > 0");
    const all = [r.at, l.at].filter((x) => x !== null).map(Number);
    return all.length ? Math.min(...all) : null;
  }
}
