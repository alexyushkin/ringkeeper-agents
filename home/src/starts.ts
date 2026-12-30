// When something else starts a team: a service calls the start's private link, or another team of the same client is done.
// The user writes the request beforehand. What arrives is data: it can't change the request, give access or approve anything.
import { createHash, randomBytes } from "node:crypto";
import type { Row, Sql } from "./core.ts";
import { MAX_REQUEST } from "./schedules.ts";
import { Problem, whole } from "./shared/check.ts";
import { hideSecrets } from "./shared/secrets.ts";

export interface ShownStart {
  id: number;
  request: string;
  /** The team it starts after, or null for a private link. */
  after: { id: number; name: string } | null;
  /** That team's answer goes along. */
  handOver: boolean;
  /** How often it may start the team in 24 hours. */
  perDay: number;
  paused: boolean;
  /** Not after restoring a home: the link stays with the old one. */
  hasLink: boolean;
  /** How many events wait in line. */
  waiting: number;
  /** Until when no more starts are allowed, or null. */
  fullUntil: number | null;
  last: { run: number; at: number; status: string } | null;
}

export const START_TABLES = [
  // from_team: it starts after this team, and has no link. hand_over: the user lets that team's answer go along.
  // Only a hash of the link's key is kept. A removed one stays, because its number is part of the work it started.
  `CREATE TABLE IF NOT EXISTS starts (id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL, request TEXT NOT NULL, per_day INTEGER NOT NULL,
    paused INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0, key_hash TEXT, from_team INTEGER, hand_over INTEGER NOT NULL DEFAULT 0, made_at INTEGER NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS starts_by_key ON starts (key_hash) WHERE key_hash IS NOT NULL`,
  // One row for each event. Without a run it waits in line. mark: how the same event is known when it comes again.
  `CREATE TABLE IF NOT EXISTS arrivals (start_id INTEGER NOT NULL, n INTEGER NOT NULL, mark TEXT NOT NULL, details TEXT NOT NULL, at INTEGER NOT NULL,
    run_id INTEGER, began_at INTEGER, PRIMARY KEY (start_id, n)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS arrivals_waiting ON arrivals (start_id, n) WHERE run_id IS NULL`,
];

export const START_KEY = "ras_";
export const MAX_STARTS = 10;
/** How many events can wait in line for one start. */
export const MAX_WAITING = 20;
/** How much of what a service sends is kept, in characters. */
export const MAX_DETAILS = 20_000;
const DAY = 86_400_000;
/** Services send again when an answer got lost. The same details within this time are the same event. */
const SAME = 10 * 60_000;
/** How many of the last events a new one is compared with. */
const COMPARED = 200;

const cut = (s: string) => (s.length > MAX_DETAILS ? `${s.slice(0, MAX_DETAILS)}\n(The rest was too long and was left out.)` : s);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** taken: it starts the team, now or when it is its turn. again: it was here before. */
export type Arrived = "taken" | "again" | "full" | "paused" | "unknown";

/** Whose it is always goes along, so one team's start can't be reached through another team. */
export class Starts {
  private readonly sql: Sql;
  private readonly now: () => number;

  constructor(sql: Sql, now: () => number) {
    this.sql = sql;
    this.now = now;
  }

  private one(team: number, id: unknown): Row {
    const s = this.sql("SELECT * FROM starts WHERE id = ? AND team_id = ? AND removed = 0", Number(id), team)[0];
    if (!s) throw new Problem("That isn't here any more. Reload the page.");
    return s;
  }

  /** The team to start after: another one of the same client, and never one that itself starts after this one. */
  private after(team: number, sent: unknown): number {
    const from = this.sisters(team).find((t) => t.id === Number(sent));
    if (!from) throw new Problem("Choose another team of the same client.");
    const seen = new Set<number>(), look = [from.id];
    while (look.length) {
      const id = look.pop()!;
      if (id === team) throw new Problem(`${from.name} already starts after this team, maybe through others. They would start each other again and again.`);
      if (seen.has(id)) continue;
      seen.add(id);
      look.push(...this.sql("SELECT from_team FROM starts WHERE team_id = ? AND from_team IS NOT NULL AND removed = 0", id).map((s) => Number(s.from_team)));
    }
    return from.id;
  }

  /** The other teams of the same client. */
  sisters(team: number): { id: number; name: string }[] {
    return this.sql("SELECT id, name FROM teams WHERE removed = 0 AND id <> ? AND client_id = (SELECT client_id FROM teams WHERE id = ?) ORDER BY id", team, team).map((t) => ({ id: Number(t.id), name: String(t.name) }));
  }

  /** key: only for a new one, and never again. */
  save(team: number, sent: Record<string, unknown>): { id: number; key?: string } {
    const request = hideSecrets(typeof sent.request === "string" ? sent.request : "").trim();
    if (!request) throw new Problem("Write what the team should do each time.");
    if (request.length > MAX_REQUEST) throw new Problem(`That's too long (${request.length} characters, at most ${MAX_REQUEST}).`);
    const perDay = whole(sent.perDay, "The most starts in 24 hours", 1, 100);
    if (sent.id !== undefined) {
      const s = this.one(team, sent.id), id = Number(s.id);
      if (s.from_team !== null) {
        const from = this.after(team, sent.after), over = sent.handOver === true ? 1 : 0;
        // What waits may hold an answer that the user no longer lets through.
        if (from !== s.from_team || over !== s.hand_over) this.dropWaiting(id);
        this.sql("UPDATE starts SET from_team = ?, hand_over = ? WHERE id = ?", from, over, id);
      }
      this.sql("UPDATE starts SET request = ?, per_day = ? WHERE id = ?", request, perDay, id);
      return { id };
    }
    if (this.sql("SELECT id FROM starts WHERE team_id = ? AND removed = 0", team).length >= MAX_STARTS) throw new Problem(`There can be at most ${MAX_STARTS} of these for a team.`);
    if (sent.after !== undefined) {
      const from = this.after(team, sent.after);
      return { id: Number(this.sql("INSERT INTO starts (team_id, request, per_day, from_team, hand_over, made_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id", team, request, perDay, from, sent.handOver === true ? 1 : 0, this.now())[0].id) };
    }
    return this.renew(team, Number(this.sql("INSERT INTO starts (team_id, request, per_day, made_at) VALUES (?, ?, ?, ?) RETURNING id", team, request, perDay, this.now())[0].id));
  }

  /** A new link. The old one stops working at once, and what came through it and still waits is deleted. */
  renew(team: number, id: unknown): { id: number; key: string } {
    const s = this.one(team, id);
    if (s.from_team !== null) throw new Problem("This one has no link: it starts after another team.");
    const key = START_KEY + randomBytes(32).toString("hex");
    this.sql("UPDATE starts SET key_hash = ? WHERE id = ?", sha(key), s.id);
    this.dropWaiting(s.id as number);
    return { id: Number(s.id), key };
  }

  /** What waits in line stays there, and goes on when it is turned on again. */
  pause(team: number, id: unknown, paused: unknown): { id: number } {
    const s = this.one(team, id);
    if (typeof paused !== "boolean") throw new Problem("Something went wrong on this page. Reload it and try again.");
    this.sql("UPDATE starts SET paused = ? WHERE id = ?", paused ? 1 : 0, s.id);
    return { id: Number(s.id) };
  }

  remove(team: number, id: unknown): { id: number } {
    const s = this.one(team, id);
    this.sql("UPDATE starts SET removed = 1, key_hash = NULL WHERE id = ?", s.id);
    this.dropWaiting(s.id as number);
    return { id: Number(s.id) };
  }

  teamRemoved(team: number): void {
    for (const s of this.sql("SELECT id FROM starts WHERE team_id = ? AND removed = 0", team)) this.remove(team, s.id);
    // Nothing would ever start these again.
    for (const s of this.sql("SELECT id, team_id FROM starts WHERE from_team = ? AND removed = 0", team)) this.remove(Number(s.team_id), s.id);
  }

  private dropWaiting(id: number): void {
    this.sql("DELETE FROM arrivals WHERE start_id = ? AND run_id IS NULL", id);
  }

  shown(team: number): ShownStart[] {
    return this.sql("SELECT * FROM starts WHERE team_id = ? AND removed = 0 ORDER BY id", team).map((s) => {
      const last = this.last(s), full = this.fullUntil(s);
      return {
        id: Number(s.id), request: String(s.request), after: s.from_team === null ? null : { id: Number(s.from_team), name: this.nameOf(s.from_team) }, handOver: !!s.hand_over, perDay: Number(s.per_day), paused: !!s.paused, hasLink: s.key_hash !== null, waiting: this.waiting(s), fullUntil: full > this.now() ? full : null,
        last: last && last.status !== "deleted" ? { run: Number(last.id), at: Number(last.started_at), status: String(last.status) } : null,
      };
    });
  }

  private nameOf(team: Row[string]): string {
    return String(this.sql("SELECT name FROM teams WHERE id = ?", team)[0]?.name);
  }

  /** Which teams start after this one. */
  following(team: number): { id: number; name: string; handOver: boolean; paused: boolean }[] {
    return this.sql("SELECT s.hand_over, s.paused, t.id, t.name FROM starts s JOIN teams t ON t.id = s.team_id WHERE s.from_team = ? AND s.removed = 0 ORDER BY s.id", team)
      .map((s) => ({ id: Number(s.id), name: String(s.name), handOver: !!s.hand_over, paused: !!s.paused }));
  }

  private waiting(s: Row): number {
    return Number(this.sql("SELECT COUNT(*) AS n FROM arrivals WHERE start_id = ? AND run_id IS NULL", s.id)[0].n);
  }

  /** The last work it started. */
  private last(s: Row): Row | undefined {
    return this.sql("SELECT r.id, r.status, r.started_at FROM arrivals a JOIN runs r ON r.id = a.run_id WHERE a.start_id = ? AND a.run_id IS NOT NULL ORDER BY a.n DESC LIMIT 1", s.id)[0];
  }

  /** Until when it has used up its starts. In the past: it may start. */
  private fullUntil(s: Row): number {
    const at = this.sql("SELECT began_at FROM arrivals WHERE start_id = ? AND run_id IS NOT NULL ORDER BY n DESC LIMIT 1 OFFSET ?", s.id, Number(s.per_day) - 1)[0]?.began_at;
    return at == null ? 0 : Number(at) + DAY;
  }

  /** Something came through a link. keyHash: of the key in it. mark: the event's own name, or a hash of what was sent. */
  arrive(keyHash: string, mark: { id?: string; same: string }, details: string): Arrived {
    const s = this.sql("SELECT * FROM starts WHERE key_hash = ?", keyHash)[0];
    return s ? this.add(s, mark, details) : "unknown";
  }

  private add(s: Row, mark: { id?: string; same: string }, details: string): Arrived {
    const now = this.now(), name = mark.id ? `id:${mark.id}` : `same:${mark.same}`;
    const before = this.sql("SELECT n, mark, at FROM arrivals WHERE start_id = ? ORDER BY n DESC LIMIT ?", s.id, COMPARED);
    if (before.some((a) => a.mark === name && (mark.id || Number(a.at) > now - SAME))) return "again";
    if (s.paused) return "paused";
    if (this.waiting(s) >= MAX_WAITING) return "full";
    this.sql("INSERT INTO arrivals (start_id, n, mark, details, at) VALUES (?, ?, ?, ?, ?)", s.id, Number(before[0]?.n ?? 0) + 1, name, details, now);
    return "taken";
  }

  /** A team finished a piece of work. answer: null if it may not leave that work. Returns what there is to say about it. */
  teamDone(team: number, run: number, request: string, answer: string | null): string[] {
    const said: string[] = [];
    for (const s of this.sql("SELECT * FROM starts WHERE from_team = ? AND removed = 0 AND paused = 0 ORDER BY id", team)) {
      const name = this.nameOf(s.team_id);
      if (s.hand_over && answer === null) {
        said.push(`${name} didn't start after this, because this work read from Google, and Google's rules let its answer go nowhere else.`);
        continue;
      }
      const came = this.add(s, { id: `run:${run}`, same: "" }, s.hand_over ? cut(`The team "${this.nameOf(team)}" is done with this: ${request}${ANSWER}${answer}`) : `The team "${this.nameOf(team)}" finished a piece of work.`);
      if (came === "full") said.push(`${name} didn't start after this, because ${MAX_WAITING} pieces of work already wait in line for it.`);
    }
    return said;
  }

  /** The first in line of each start that isn't paused and whose last work is over, and from when it may start. */
  private ready(): { start: Row; n: number; from: number }[] {
    return this.sql("SELECT s.*, MIN(a.n) AS n, a.at FROM arrivals a JOIN starts s ON s.id = a.start_id WHERE a.run_id IS NULL AND s.paused = 0 GROUP BY a.start_id ORDER BY a.at, s.id")
      .filter((s) => this.last(s)?.status !== "working")
      .map((s) => ({ start: s, n: Number(s.n), from: Math.max(Number(s.at), this.fullUntil(s)) }));
  }

  nextWake(): number | null {
    const all = this.ready().map((r) => r.from);
    return all.length ? Math.min(...all) : null;
  }

  /** One at a time for each start, so a burst of events never fills all computers. */
  startDue(start: (team: number, request: string, once: string, after: string | null) => number): boolean {
    const due = this.ready().filter((r) => r.from <= this.now());
    for (const { start: s, n } of due) {
      // The page can't send a ":", so nothing it asks for can be taken for this.
      const run = start(Number(s.team_id), String(s.request), `event:${s.id}:${n}`, s.from_team === null ? null : this.nameOf(s.from_team));
      this.sql("UPDATE arrivals SET run_id = ?, began_at = ? WHERE start_id = ? AND n = ?", run, this.now(), s.id, n);
    }
    return due.length > 0;
  }

  /** Whether something sent to a private link stands at the beginning of this work, also by way of other teams. */
  fromLink(run: number): boolean {
    for (let at = run, seen = 0; seen < 100; seen++) {
      const a = this.sql("SELECT x.mark, s.from_team FROM arrivals x JOIN starts s ON s.id = x.start_id WHERE x.run_id = ?", at)[0];
      if (!a) return false;
      const before = a.from_team === null ? null : /^id:run:(\d+)$/.exec(String(a.mark));
      if (!before) return true;
      at = Number(before[1]);
    }
    return true;
  }

  /** What came with the event that started this work, if one did. */
  eventOf(once: unknown): { details: string; at: number; /** The team it started after. */ after: string | null; /** Which of that team's work, if its answer came along. */ from: number | null } | null {
    const m = /^event:(\d+):(\d+)$/.exec(String(once));
    const a = m && this.sql("SELECT a.details, a.at, a.mark, t.name FROM arrivals a JOIN starts s ON s.id = a.start_id LEFT JOIN teams t ON t.id = s.from_team WHERE a.start_id = ? AND a.n = ?", Number(m[1]), Number(m[2]))[0];
    return a ? { details: String(a.details), at: Number(a.at), after: a.name === null ? null : String(a.name), from: a.name !== null && a.details !== withoutAnswer(String(a.details)) ? Number(/^id:run:(\d+)$/.exec(String(a.mark))?.[1] ?? 0) : null } : null;
  }
}

const ANSWER = "\n\nIts answer:\n";
/** For a member who reads the web: what a team was asked, and not what it answered, which can hold the client's data. */
export const withoutAnswer = (details: string): string => (details.includes(ANSWER) ? `${details.slice(0, details.indexOf(ANSWER))}\n\nIts answer isn't given here, because it can hold the client's data.` : details);

// ---------- What a service sends ----------

const known = (headers: Headers) => ["idempotency-key", "webhook-id", "x-github-delivery"].map((h) => headers.get(h)).find(Boolean);

/** Puts what was sent into lines a person can read, and says how to know the same event again. */
export async function readEvent(headers: Headers, body: Uint8Array): Promise<{ mark: { id?: string; same: string }; details: string }> {
  const type = headers.get("Content-Type") ?? "", id = known(headers);
  const mark = { ...(id ? { id: sha(id) } : {}), same: createHash("sha256").update(body).digest("hex") };
  const text = new TextDecoder().decode(body);
  let out = text;
  try {
    if (/multipart\/form-data/i.test(type)) {
      const form = await new Response(new Uint8Array(body), { headers: { "Content-Type": type } }).formData();
      out = [...form].map(([k, v]) => `${k}: ${typeof v === "string" ? v : `(the file "${v.name}" was left out)`}`).join("\n");
    } else if (/x-www-form-urlencoded/i.test(type)) out = [...new URLSearchParams(text)].map(([k, v]) => `${k}: ${v}`).join("\n");
    else out = lines(JSON.parse(text)).join("\n");
  } catch {
    // Not what it says it is, or plain text: it is kept as it came.
  }
  // Tabs and new lines stay. Other signs nobody can see go.
  return { mark, details: cut(hideSecrets(out.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f\ufeff]/g, "")).trim()) };
}

/** { customer: { name: "Ana" } } becomes "customer.name: Ana". Empty fields say nothing, so they are left out. */
function lines(v: unknown, at = ""): string[] {
  if (v === null || v === "") return [];
  if (typeof v !== "object") return [at ? `${at}: ${v}` : String(v)];
  return Object.entries(v).flatMap(([k, x]) => lines(x, `${at ? `${at}.` : ""}${Array.isArray(v) ? Number(k) + 1 : k}`));
}
