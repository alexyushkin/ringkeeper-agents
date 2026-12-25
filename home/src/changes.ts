// Changes to a client's live tools, and the log of what became of each: asked, approved, started, done or not.
// An agent can only ask for one. The exact details are written here once and never changed, so an approval is always for
// exactly these: another detail is another row, with its own question. What really happened comes from here alone, never
// from what an AI says about it.
import type { Row, Sql } from "./core.ts";
import { CHANGE_CHANGES } from "./shared/status.ts";
import type { ChangeState } from "./shared/status.ts";
import type { Change, Proposal } from "./shared/types.ts";

const MINUTE = 60_000;
/** Longer than a helper waits for Ringkeeper Connect, which may ask on that computer's screen first. */
export const CHANGE_HOLD = 8 * MINUTE;
/** An approval that nobody could use by then no longer counts. */
export const APPROVAL_LASTS = 24 * 60 * MINUTE;
/** How often a computer may find Connect closed at the last moment. */
export const CHANGE_TRIES = 3;

export const CHANGE_TABLES = [
  // details: exactly what is sent, as JSON with sorted fields. Nothing ever updates it.
  `CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL, task_id INTEGER NOT NULL, n INTEGER NOT NULL,
    client_id INTEGER NOT NULL, tool TEXT NOT NULL, source TEXT NOT NULL, details TEXT NOT NULL, why TEXT NOT NULL, status TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '', said TEXT NOT NULL DEFAULT '', helper_id INTEGER, by_user INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0,
    asked_at INTEGER NOT NULL, approved_at INTEGER, hold_until INTEGER, ended_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS actions_by_task ON actions (task_id)`,
  `CREATE INDEX IF NOT EXISTS actions_alike ON actions (client_id, tool)`,
  `CREATE INDEX IF NOT EXISTS actions_open ON actions (status) WHERE status IN ('asked', 'approved', 'started', 'unsure')`,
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
    case "approved": return "Approved, but not made yet.";
    case "started": return "It is being made right now. It isn't known yet whether it worked.";
    case "unsure": return "It may have happened: no answer came back. Nobody repeats it until the user has looked.";
    case "done": return a.by_user ? "It happened. The user looked and said so." : "It was made.";
    case "failed": return note || (a.by_user ? "It didn't happen. The user looked and said so." : "It didn't work.");
    case "declined": return "The user declined it. It wasn't made.";
    case "dropped": return note || "It wasn't made.";
  }
}

export class Changes {
  private readonly sql: Sql;
  private readonly now: () => number;

  constructor(sql: Sql, now: () => number) {
    this.sql = sql;
    this.now = now;
  }

  /** Keeps what a result asks for. Nobody is asked before the result has passed. */
  plan(t: Row, n: number, client: number, wanted: (Proposal & { from: string })[]): void {
    const seen = new Set<string>();
    for (const p of wanted) {
      const details = sorted(p.input);
      if (seen.has(p.tool + details)) continue;
      seen.add(p.tool + details);
      this.sql("INSERT INTO actions (run_id, task_id, n, client_id, tool, source, details, why, status, asked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?)",
        t.run_id, t.id, n, client, p.tool, p.from, details, p.why, this.now());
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
  to(a: Row, to: ChangeState, set: { note?: string; said?: string; helper?: number; tries?: number; byUser?: boolean } = {}): void {
    const from = a.status as ChangeState;
    if (!CHANGE_CHANGES[from].includes(to)) throw new Error(`A change can't go from ${from} to ${to}.`);
    const now = this.now();
    const over = ["done", "failed", "declined", "dropped"].includes(to);
    const done = this.sql(
      `UPDATE actions SET status = ?, note = ?, said = ?, helper_id = ?, tries = ?, by_user = ?, asked_at = ?, approved_at = ?, hold_until = ?, ended_at = ?
       WHERE id = ? AND status = ? RETURNING id`,
      to, set.note ?? "", set.said ?? a.said, set.helper ?? a.helper_id, set.tries ?? a.tries, set.byUser ? 1 : 0, to === "asked" || to === "unsure" ? now : a.asked_at,
      // Back from a computer that never sent it: the approval is as old as it was.
      to === "asked" ? null : to === "approved" && from === "asked" ? now : a.approved_at,
      to === "started" ? now + CHANGE_HOLD : null, over ? now : null, a.id, from,
    );
    if (!done.length) throw new Error("The change changed at the same time.");
  }

  /** The newest other change that is exactly the same: for this client, with this tool and these details. */
  alike(a: Row, ...states: ChangeState[]): Row | undefined {
    return this.sql("SELECT * FROM actions WHERE client_id = ? AND tool = ? AND details = ? AND id <> ? AND status IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT 1",
      a.client_id, a.tool, a.details, a.id, JSON.stringify(states))[0];
  }

  /** One that is exactly the same may have gone through and nobody has looked yet. */
  locked(a: Row): boolean {
    return !!this.alike(a, "started", "unsure");
  }

  /** What an agent hears about it. */
  told(rows: Row[]): Change[] {
    return rows.map((a) => ({ what: changeName(a), details: JSON.parse(String(a.details)) as Change["details"], why: String(a.why), outcome: outcome(a), said: String(a.said) }));
  }

  /** When something here is due. */
  nextWake(): number | null {
    const [r] = this.sql("SELECT MIN(CASE status WHEN 'started' THEN hold_until ELSE approved_at + ? END) AS at FROM actions WHERE status IN ('approved', 'started')", APPROVAL_LASTS);
    return r.at === null ? null : Number(r.at);
  }
}
