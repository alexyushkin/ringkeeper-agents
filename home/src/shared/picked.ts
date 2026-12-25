// When something runs by itself: what the user picks, and how a clock time turns into a moment. The choices follow
// alexyushkin/ringkeeper, src/ringkeeper/schedules.py at 194c2c4f5905dcbd4ad16752ebce6b293d97902b.
import { Problem, whole } from "./check.ts";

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

const HOURS = [1, 2, 3, 4, 6, 8, 12];
const DAY = 86_400_000;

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
