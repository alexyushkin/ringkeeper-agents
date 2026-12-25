// When a team runs by itself: what the user picks, and what is due. The choices, and how a clock time turns into a
// moment, follow alexyushkin/ringkeeper, src/ringkeeper/schedules.py at 194c2c4f5905dcbd4ad16752ebce6b293d97902b.
import type { Row, Sql } from "./core.ts";
import { Problem, whole } from "./shared/check.ts";
import { hideSecrets } from "./shared/secrets.ts";

/** What the user picked, not a cron line. Clock times are in tz, so 8:00 stays 8:00 when the clocks change. */
export interface Picked {
  every: "day" | "weekdays" | "week" | "month" | "hours";
  tz: string;
  /** "08:00". Not for "hours", which runs on the hour, counted from midnight. */
  time?: string;
  /** For "week": 1 is Monday, 7 is Sunday. */
  days?: number[];
  /** For "month". In a month without that day, the last one. */
  day?: number;
  hours?: number;
}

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
const HOURS = [1, 2, 3, 4, 6, 8, 12];
const DAY = 86_400_000;

// ---------- The calendar ----------

/** Making one takes long compared to using it, so each zone's is kept. */
const clocks = new Map<string, Intl.DateTimeFormat>();
function clock(tz: string): Intl.DateTimeFormat {
  let c = clocks.get(tz);
  if (!c) {
    c = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    clocks.set(tz, c);
  }
  return c;
}

/** What the clock on the wall shows there, as if it were UTC. */
function wall(at: number, tz: string): number {
  const p = Object.fromEntries(clock(tz).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
const offset = (at: number, tz: string) => wall(at, tz) - Math.floor(at / 1000) * 1000;

/** The moment when the clock there shows this. A time that comes twice is the first of the two. One that is skipped when
 * the clocks go forward is as much later as they jump. */
function moment(shows: number, tz: string): number {
  const before = offset(shows - DAY, tz), after = offset(shows + DAY, tz);
  if (offset(shows - before, tz) === before || offset(shows - after, tz) !== after) return shows - before;
  return shows - after;
}

function runsOn(p: Picked, day: Date): boolean {
  const weekday = day.getUTCDay() || 7;
  if (p.every === "weekdays") return weekday < 6;
  if (p.every === "week") return p.days!.includes(weekday);
  if (p.every !== "month") return true;
  const last = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
  return day.getUTCDate() === Math.min(p.day!, last);
}

/** The first time after this moment. */
export function nextAfter(p: Picked, at: number): number {
  const shows = wall(at, p.tz), today = Math.floor(shows / DAY) * DAY;
  const [h, m] = (p.time ?? "00:00").split(":").map(Number);
  const times = p.every === "hours" ? Array.from({ length: 24 / p.hours! }, (_, i) => i * p.hours! * 60) : [h * 60 + m];
  // From yesterday: a time that was skipped can come after midnight.
  for (let d = -1; d < 40; d++) {
    const day = today + d * DAY;
    if (!runsOn(p, new Date(day))) continue;
    for (const t of times) {
      // Long past, whatever the clocks do. Turning a clock time into a moment is the slow part.
      if (day + t * 60_000 < shows - 3 * 3_600_000) continue;
      const when = moment(day + t * 60_000, p.tz);
      if (when > at) return when;
    }
  }
  throw new Error("This schedule never comes.");
}

/** Checks what the page sent. */
export function pickedFrom(sent: Record<string, unknown>): Picked {
  const tz = String(sent.tz ?? "");
  try {
    if (!tz || tz.length > 60) throw new Error("none");
    clock(tz);
  } catch {
    throw new Problem("Your home doesn't know this time zone. Check the time zone of this device.");
  }
  if (sent.every === "hours") {
    const hours = Number(sent.hours);
    if (!HOURS.includes(hours)) throw new Problem("Choose every 1, 2, 3, 4, 6, 8 or 12 hours.");
    return { every: "hours", hours, tz };
  }
  const time = String(sent.time ?? "");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Problem("Choose a time.");
  if (sent.every === "day" || sent.every === "weekdays") return { every: sent.every, time, tz };
  if (sent.every === "week") {
    const days = [...new Set(Array.isArray(sent.days) ? sent.days : [])].filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7).toSorted();
    if (!days.length) throw new Problem("Tick at least one day.");
    return { every: "week", days, time, tz };
  }
  if (sent.every === "month") return { every: "month", day: whole(sent.day, "The day of the month", 1, 31), time, tz };
  throw new Problem("Choose how often.");
}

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
      last: s.last_run === null ? null : { run: Number(s.last_run), at: Number(s.started_at), status: String(s.status) },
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
