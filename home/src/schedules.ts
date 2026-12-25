// When a team runs by itself: what is due. What the user picks, and the calendar, are in shared/picked.ts.
import type { Row, Sql } from "./core.ts";
import { Problem } from "./shared/check.ts";
import { nextAfter, pickedFrom } from "./shared/picked.ts";
import type { Picked } from "./shared/picked.ts";
import { hideSecrets } from "./shared/secrets.ts";

export interface ShownSchedule {
  id: number;
  request: string;
  picked: Picked;
  paused: boolean;
  /** Null while paused. */
  nextAt: number | null;
  /** The last work it started. */
  last: { run: number; at: number; status: string } | null;
  /** How many times in a row it didn't start, because the work before wasn't finished. */
  skipped: number;
}

export const SCHEDULE_TABLES = [
  `CREATE TABLE IF NOT EXISTS schedules (id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL, request TEXT NOT NULL, picked TEXT NOT NULL,
    next_at INTEGER, last_run INTEGER, skipped INTEGER NOT NULL DEFAULT 0, made_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS schedules_due ON schedules (next_at) WHERE next_at IS NOT NULL`,
];

/** The longest request to a team, also one the user types. */
export const MAX_REQUEST = 10_000;
const MAX_SCHEDULES = 10;

// ---------- What is kept ----------

/** Whose it is always goes along, so one team's schedule can't be reached through another team. */
export class Schedules {
  private readonly sql: Sql;
  private readonly now: () => number;

  constructor(sql: Sql, now: () => number) {
    this.sql = sql;
    this.now = now;
  }

  private one(team: number, id: unknown): Row {
    const s = this.sql("SELECT * FROM schedules WHERE id = ? AND team_id = ?", Number(id), team)[0];
    if (!s) throw new Problem("That schedule isn't here any more. Reload the page.");
    return s;
  }

  save(team: number, sent: Record<string, unknown>): { id: number } {
    const request = hideSecrets(typeof sent.request === "string" ? sent.request : "").trim();
    if (!request) throw new Problem("Write what the team should do each time.");
    if (request.length > MAX_REQUEST) throw new Problem(`That's too long (${request.length} characters, at most ${MAX_REQUEST}).`);
    const picked = pickedFrom(sent);
    if (sent.id === undefined) {
      if (this.sql("SELECT id FROM schedules WHERE team_id = ?", team).length >= MAX_SCHEDULES) throw new Problem(`A team can have at most ${MAX_SCHEDULES} schedules.`);
      return { id: Number(this.sql("INSERT INTO schedules (team_id, request, picked, next_at, made_at) VALUES (?, ?, ?, ?, ?) RETURNING id", team, request, JSON.stringify(picked), nextAfter(picked, this.now()), this.now())[0].id) };
    }
    const s = this.one(team, sent.id);
    // A paused one stays paused.
    this.sql("UPDATE schedules SET request = ?, picked = ?, next_at = ? WHERE id = ?", request, JSON.stringify(picked), s.next_at === null ? null : nextAfter(picked, this.now()), s.id);
    return { id: Number(s.id) };
  }

  /** What was due during a pause isn't made up for. */
  pause(team: number, id: unknown, paused: unknown): { id: number } {
    const s = this.one(team, id);
    if (typeof paused !== "boolean") throw new Problem("Something went wrong on this page. Reload it and try again.");
    if (paused !== (s.next_at === null)) this.sql("UPDATE schedules SET next_at = ?, skipped = 0 WHERE id = ?", paused ? null : nextAfter(picked(s), this.now()), s.id);
    return { id: Number(s.id) };
  }

  remove(team: number, id: unknown): { id: number } {
    const s = this.one(team, id);
    this.sql("DELETE FROM schedules WHERE id = ?", s.id);
    return { id: Number(s.id) };
  }

  teamRemoved(team: number): void {
    this.sql("DELETE FROM schedules WHERE team_id = ?", team);
  }

  shown(team: number): ShownSchedule[] {
    return this.sql("SELECT s.*, r.started_at, r.status FROM schedules s LEFT JOIN runs r ON r.id = s.last_run WHERE s.team_id = ? ORDER BY s.id", team).map((s) => ({
      id: Number(s.id), request: String(s.request), picked: picked(s), paused: s.next_at === null, nextAt: s.next_at === null ? null : Number(s.next_at), skipped: Number(s.skipped),
      last: s.last_run === null || s.status === "deleted" ? null : { run: Number(s.last_run), at: Number(s.started_at), status: String(s.status) },
    }));
  }

  nextWake(): number | null {
    const at = this.sql("SELECT next_at FROM schedules WHERE next_at IS NOT NULL ORDER BY next_at LIMIT 1")[0]?.next_at;
    return at == null ? null : Number(at);
  }

  /** Starts what is due, once for each schedule however often it was missed, and never while its last work goes on. */
  startDue(start: (team: number, request: string, once: string, missed: boolean) => number): boolean {
    const now = this.now();
    const due = this.sql("SELECT s.*, (SELECT status FROM runs WHERE id = s.last_run) AS status FROM schedules s WHERE next_at <= ? ORDER BY next_at", now);
    for (const s of due) {
      const at = Number(s.next_at), p = picked(s), next = nextAfter(p, now);
      if (s.status === "working") {
        this.sql("UPDATE schedules SET next_at = ?, skipped = skipped + 1 WHERE id = ?", next, s.id);
        continue;
      }
      // The page can't send a ":", so nothing it asks for can be taken for this.
      const run = start(Number(s.team_id), String(s.request), `schedule:${s.id}:${at}`, nextAfter(p, at) <= now);
      this.sql("UPDATE schedules SET next_at = ?, last_run = ?, skipped = 0 WHERE id = ?", next, run, s.id);
    }
    return due.length > 0;
  }
}

const picked = (s: Row) => JSON.parse(String(s.picked)) as Picked;
