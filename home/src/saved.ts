// A whole home as one file, to keep it safe or to move it to another Cloudflare account, and back from the file.
// It goes in parts: a big home is more than one request may carry, and the free plan allows only so much writing a day.
// So restoring can stop at any part and go on later.
import type { Row, Sql, Value } from "./core.ts";
import { LOCKED, leftIn } from "./google.ts";
import { Problem } from "./shared/check.ts";

/** What the file says it is. */
export const HOME_FILE = 1;
/** How the home's data is laid out. A file with a newer one can't be read here. A change that gives old rows a new meaning
 * has to bring the older files along, where Core.restore checks this. */
export const DATA = 19;
/** The oldest file that can be read. Since then there were only new tables and columns, and a file without them is whole. */
export const OLDEST_DATA = 7;

/** Everything that goes into the file, and nothing else. Left out on purpose: settings, the keys of computers, phones and
 * what each computer can reach, and which saves go in without a question: a file never switches that on. A test compares this with the real tables, so a new column can't be forgotten.
 * The order matters, because work can go on meanwhile: what a row points at is read after the row, so it is there. What
 * belongs to work that began after its table was read is taken out when the home is restored. */
export const SAVED: { table: string; key: string[]; rest: string[]; /** Few at a time, where one row can be big. */ few?: number }[] = [
  { table: "runs", key: ["id"], rest: ["team_id", "once", "request", "limits", "status", "note", "answer", "started_at", "ended_at", "worked", "waited", "counted_to", "urgent", "ending"], few: 50 },
  { table: "tasks", key: ["id"], rest: ["run_id", "agent_id", "agent_version", "kind", "title", "instructions", "items", "status", "note", "helper_id", "handover", "hold_until", "failures",
    "created_at", "ended_at", "failed_on", "others_until", "given_back", "gets", "waits_for", "ai", "checks", "model", "effort", "why"] },
  { table: "progress", key: ["task_id", "n", "version"], rest: ["state", "handover", "helper_id", "ai", "item", "saved_at", "why"], few: 50 },
  { table: "made", key: ["task_id", "n", "version", "part"], rest: ["handover", "data"], few: 1 },
  { table: "checks", key: ["task_id", "n", "version", "k"], rest: ["by_whom", "agent_id", "verdict", "notes", "made_at", "ai"] },
  { table: "uses", key: ["task_id", "action"], rest: ["times", "failed", "hidden"] },
  { table: "took", key: ["task_id", "k"], rest: ["n", "version", "handover", "helper_id", "ai", "model", "effort", "ended", "ms", "input", "cached", "output", "cost", "at"] },
  { table: "results", key: ["task_id", "version"], rest: ["helper_id", "ai", "data", "made_at"], few: 10 },
  { table: "questions", key: ["run_id", "n"], rest: ["task_id", "question", "answer", "asked_at", "answered_at"] },
  { table: "events", key: ["run_id", "n"], rest: ["at", "task_id", "helper_id", "ai", "text"] },
  // Without the marks: they are made again from the details.
  { table: "actions", key: ["id"], rest: ["run_id", "task_id", "n", "client_id", "tool", "source", "details", "why", "status", "note", "said", "helper_id", "by_user", "tries", "asked_at", "approved_at",
    "hold_until", "ended_at", "alone"], few: 50 },
  { table: "looks", key: ["action_id"], rest: ["tool", "input", "before", "before_at", "tries", "next_at", "helper_id", "found", "found_by"], few: 50 },
  { table: "google", key: ["run_id"], rest: ["client_id", "since", "gone_at"] },
  { table: "proposals", key: ["run_id"], rest: ["data", "team_id", "list_of"] },
  { table: "rules", key: ["team_id", "id"], rest: ["agent_id", "text", "source", "status", "replaces", "made_at", "code", "run_id", "about", "said"] },
  { table: "documents", key: ["team_id", "id"], rest: ["kind", "title", "text", "version", "removed", "agent_id", "run_id", "changed_at", "client", "only_run"], few: 5 },
  { table: "pictures", key: ["team_id", "id"], rest: ["data"], few: 1 },
  { table: "shares", key: ["to_team", "from_team", "id"], rest: ["made_at"] },
  { table: "list_pairs", key: ["team_id", "list_id", "a", "b"], rest: ["answer", "at"] },
  { table: "list_values", key: ["team_id", "list_id", "row_id", "n"], rest: ["column_id", "what", "cell", "run_id", "at"] },
  { table: "list_rows", key: ["team_id", "list_id", "id"], rest: ["cells", "same_key", "name_key", "reviewed", "into_row", "removed", "run_id", "version", "changed_at"], few: 50 },
  { table: "lists", key: ["team_id", "id"], rest: ["name", "columns", "by_column", "kind", "country", "client", "removed", "version", "made_at"] },
  { table: "step_tries", key: ["step_id", "n"], rest: ["run_id", "details", "from_runs", "note", "at"], few: 10 },
  { table: "steps", key: ["id"], rest: ["project_id", "place", "title", "request", "done_when", "team_id", "needs", "by_reviewer", "run_id", "accepted_at", "accepted_by", "note", "heard", "removed"], few: 20 },
  { table: "projects", key: ["id"], rest: ["client_id", "name", "goal", "minutes", "questions", "held", "removed", "made_at", "started_at"] },
  { table: "schedules", key: ["id"], rest: ["team_id", "request", "picked", "last_run", "skipped", "made_at"] },
  { table: "arrivals", key: ["start_id", "n"], rest: ["mark", "details", "at", "run_id", "began_at"], few: 20 },
  // Without the link's key: the old home's link must not start work here too.
  { table: "starts", key: ["id"], rest: ["team_id", "request", "per_day", "removed", "from_team", "hand_over", "made_at"] },
  { table: "skills", key: ["agent_id", "id", "version"], rest: ["current", "title", "text", "made_at"] },
  { table: "agent_tools", key: ["agent_id"], rest: ["tools"] },
  { table: "agent_asks", key: ["agent_id"], rest: ["tools"] },
  { table: "agent_accounts", key: ["agent_id", "account"], rest: ["off"] },
  { table: "accounts", key: ["client_id", "account"], rest: ["name", "actions", "news"] },
  { table: "ties", key: ["what", "id", "connection"], rest: ["helpers"] },
  { table: "agents", key: ["id", "version"], rest: ["team_id", "name", "role", "current", "instructions", "main_ai", "backup_ai", "main_model", "backup_model", "main_effort", "level", "backups", "pictures"] },
  { table: "teams", key: ["id"], rest: ["client_id", "name", "limits", "removed", "ais"] },
  { table: "clients", key: ["id"], rest: ["name", "own", "removed"] },
  // Only the names, to say who did what. Each computer is added again with a new code.
  { table: "helpers", key: ["id"], rest: ["name"] },
];

/** What is written for each row, whatever the file says: no computer is paired, no schedule or link starts anything, no key is there. */
const SET: Record<string, (now: number, r: Row) => Row> = {
  helpers: () => ({ status: "removed" }),
  schedules: () => ({ next_at: null }),
  starts: () => ({ paused: 1, key_hash: null }),
  projects: () => ({ paused: 1, why: "This home was restored from a file. The other home may have gone on with this project, so look at its steps before you let it go on." }),
  google: (now, r) => ({ key: "", dropped: 1, gone_at: r.gone_at ?? now }),
};
/** These hold lists or fields. A broken one would stop the whole home from opening. */
const PARSED = new Set(["runs.limits", "teams.limits", "tasks.failed_on", "tasks.gets", "tasks.waits_for", "progress.item", "results.data", "actions.details", "looks.input", "proposals.data",
  "rules.code", "schedules.picked", "agent_tools.tools", "agent_asks.tools", "ties.helpers", "uses.hidden", "agent_accounts.off", "accounts.actions", "accounts.news", "agents.backups", "teams.ais", "lists.columns", "list_rows.cells", "list_values.cell", "projects.held", "steps.needs", "steps.heard", "step_tries.from_runs"]);

/** About how much goes into one part. */
const PART = 400_000;
const MANY = 200;

export interface SavedPart {
  table: string;
  columns: string[];
  rows: Value[][];
}

const DAMAGED = "This file is damaged or was changed, so it can't be restored. Choose another copy of it.";
export const damaged = () => new Problem(DAMAGED);
const bytes = new TextEncoder();

export class SavedHome {
  private readonly raw: Sql;
  private readonly now: () => number;

  /** raw: the storage as it is, so what is locked stays locked. */
  constructor(raw: Sql, now: () => number) {
    this.raw = raw;
    this.now = now;
  }

  /** The next part after "at", and where to go on. Everything that is locked, because the work read from Google, stays out:
   * a file can't delete itself after 30 days. */
  part(at: unknown): { part: SavedPart | null; next: string | null } {
    let [i, ...after] = readPlace(at);
    for (; i < SAVED.length; i++, after = []) {
      const { table, key, rest, few } = SAVED[i];
      const columns = [...key, ...rest];
      const found = this.raw(`SELECT ${columns.join(", ")} FROM ${table} WHERE ${table === "helpers" ? "status <> 'pairing'" : "1"}
        ${after.length ? `AND (${key.join(", ")}) > (${key.map(() => "?").join(", ")})` : ""} ORDER BY ${key.join(", ")} LIMIT ?`, ...after, few ?? MANY);
      if (!found.length) continue;
      const rows: Value[][] = [];
      let size = 0, last = found[0];
      for (const r of found) {
        const open = leftIn(table, r);
        const row = open && columns.map((c) => open[c]);
        const more = row ? bytes.encode(JSON.stringify(row)).length : 0;
        if (rows.length && size + more > PART) break;
        if (row) rows.push(row);
        size += more;
        last = r;
      }
      return { part: { table, columns, rows }, next: JSON.stringify([i, ...key.map((k) => last[k])]) };
    }
    return { part: null, next: null };
  }

  /** Empties every table that a file fills, and those that hang on it. */
  empty(): void {
    for (const t of [...SAVED.map((s) => s.table), "links", "alerts", "apps", "given", "suggestions", "agent_saves"]) this.raw(`DELETE FROM ${t}`);
  }

  /** Writes one part. The same part twice changes nothing. */
  put(v: unknown): void {
    const p = (v ?? {}) as Partial<SavedPart>;
    const place = SAVED.find((s) => s.table === p.table);
    if (!place || !Array.isArray(p.columns) || !Array.isArray(p.rows) || p.rows.length > MANY) throw damaged();
    const known = [...place.key, ...place.rest];
    // An older file can lack a column that came later. One that isn't known here is never written.
    if (new Set(p.columns).size !== p.columns.length || !p.columns.every((c) => known.includes(c)) || !place.key.every((k) => p.columns!.includes(k))) throw damaged();
    for (const row of p.rows) {
      if (!Array.isArray(row) || row.length !== p.columns.length) throw damaged();
      const r: Row = Object.fromEntries(p.columns.map((c, i) => [c, row[i]]));
      for (const [c, x] of Object.entries(r)) if (!fits(`${place.table}.${c}`, x)) throw damaged();
      Object.assign(r, SET[place.table]?.(this.now(), r));
      const names = Object.keys(r);
      try {
        this.raw(`INSERT OR REPLACE INTO ${place.table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`, ...Object.values(r));
      } catch (e) {
        // Something is missing that has to be there. Anything else, such as the day's limit, is not the file's fault.
        if (/constraint/i.test(String((e as Error).message))) throw damaged();
        throw e;
      }
    }
  }

  /** Takes out what belongs to something that isn't in the file, because it was made while the file was being saved. */
  tidy(): void {
    const gone = (table: string, column: string, other: string, id = "id") => `${table} WHERE ${column} NOT IN (SELECT ${id} FROM ${other})`;
    this.raw(`DELETE FROM ${gone("tasks", "run_id", "runs")}`);
    for (const t of ["progress", "made", "checks", "results", "actions"]) this.raw(`DELETE FROM ${gone(t, "task_id", "tasks")}`);
    for (const t of ["questions", "google", "proposals"]) this.raw(`DELETE FROM ${gone(t, "run_id", "runs")}`);
    this.raw(`DELETE FROM ${gone("events", "run_id", "runs")} AND run_id <> 0`);
    this.raw(`DELETE FROM ${gone("looks", "action_id", "actions")}`);
    this.raw(`DELETE FROM ${gone("teams", "id", "agents", "team_id")}`);
    this.raw(`DELETE FROM ${gone("pictures", "team_id", "teams")}`);
    this.raw("DELETE FROM pictures WHERE EXISTS (SELECT 1 FROM documents d WHERE d.team_id = pictures.team_id AND d.id = pictures.id AND d.only_run IS NOT NULL AND d.only_run NOT IN (SELECT id FROM runs))");
    // Without the first part, a home without any work would lose every file.
    this.raw(`DELETE FROM ${gone("documents", "only_run", "runs")} AND only_run IS NOT NULL`);
    for (const t of ["list_rows", "list_values", "list_pairs"]) this.raw(`DELETE FROM ${t} WHERE NOT EXISTS (SELECT 1 FROM lists l WHERE l.team_id = ${t}.team_id AND l.id = ${t}.list_id AND l.removed = 0)`);
    for (const t of ["rules", "documents", "list_rows", "list_values"]) this.raw(`UPDATE ${t} SET run_id = NULL WHERE run_id NOT IN (SELECT id FROM runs)`);
    // What still waited in line: the other home may have begun it since.
    this.raw("DELETE FROM arrivals WHERE run_id IS NULL OR run_id NOT IN (SELECT id FROM runs) OR start_id NOT IN (SELECT id FROM starts)");
    // A step whose work began, or was accepted, while the file was being saved is as it was before.
    this.raw(`DELETE FROM ${gone("step_tries", "run_id", "runs")}`);
    this.raw("UPDATE steps SET run_id = NULL, accepted_at = NULL, accepted_by = NULL WHERE run_id NOT IN (SELECT id FROM runs)");
    this.raw("UPDATE schedules SET last_run = NULL WHERE last_run NOT IN (SELECT id FROM runs)");
  }
}

function readPlace(at: unknown): [number, ...Value[]] {
  if (!at) return [0];
  try {
    const v = JSON.parse(String(at)) as unknown;
    if (Array.isArray(v) && Number.isInteger(v[0]) && v[0] >= 0 && v[0] < SAVED.length && v.length === 1 + SAVED[v[0]].key.length && v.slice(1).every((x) => typeof x === "string" || typeof x === "number")) return v as [number, ...Value[]];
  } catch {
    // Answered below.
  }
  throw new Problem("Saving the home didn't work. Reload the page and try again.");
}

function fits(where: string, v: unknown): v is Value {
  if (v === null || (typeof v === "number" && Number.isFinite(v))) return true;
  if (typeof v !== "string" || v.startsWith(LOCKED)) return false;
  if (!PARSED.has(where)) return true;
  try {
    const x = JSON.parse(v) as unknown;
    return typeof x === "object" && x !== null;
  } catch {
    return false;
  }
}
