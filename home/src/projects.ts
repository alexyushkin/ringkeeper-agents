// Projects: one goal of one client that several teams work toward, step by step. The home moves the steps along by fixed
// rules, without an AI. A step's work is a team's ordinary piece of work, so its limits, checks and approvals hold here too.
import type { Row, Sql, Value } from "./core.ts";
import { Problem, whole } from "./shared/check.ts";
import { typed as text } from "./teams.ts";

export const PROJECT_TABLES = [
  // held: the teams the user paused in this project. why: what paused it, if the user didn't.
  `CREATE TABLE IF NOT EXISTS projects (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL, name TEXT NOT NULL, goal TEXT NOT NULL, minutes INTEGER NOT NULL, questions INTEGER NOT NULL,
    paused INTEGER NOT NULL DEFAULT 1, why TEXT NOT NULL DEFAULT '', held TEXT NOT NULL DEFAULT '[]', removed INTEGER NOT NULL DEFAULT 0, made_at INTEGER NOT NULL, started_at INTEGER)`,
  // needs: the steps it waits for. run_id: the work it has now. note: what to do differently next time. heard: works whose
  // answer says why. A removed step stays, because its number is part of the work it started.
  `CREATE TABLE IF NOT EXISTS steps (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, place INTEGER NOT NULL, title TEXT NOT NULL, request TEXT NOT NULL, done_when TEXT NOT NULL,
    team_id INTEGER NOT NULL, needs TEXT NOT NULL DEFAULT '[]', by_reviewer INTEGER NOT NULL DEFAULT 0, run_id INTEGER, accepted_at INTEGER, accepted_by TEXT,
    note TEXT NOT NULL DEFAULT '', heard TEXT NOT NULL DEFAULT '[]', removed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS steps_by_run ON steps (run_id) WHERE run_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS steps_of_project ON steps (project_id)`,
  // Most steps there ever were are accepted, or their project was deleted.
  `CREATE INDEX IF NOT EXISTS steps_open ON steps (project_id) WHERE accepted_at IS NULL AND removed = 0`,
  // Each time a step was started: what came along, and out of which works.
  `CREATE TABLE IF NOT EXISTS step_tries (step_id INTEGER NOT NULL, n INTEGER NOT NULL, run_id INTEGER NOT NULL, details TEXT NOT NULL, from_runs TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (step_id, n)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS tries_by_run ON step_tries (run_id)`,
];

const MAX_PROJECTS = 50, MAX_STEPS = 40;
/** How much of what other steps made goes along with a step, in characters. */
export const MAX_PASSED = 40_000;
const MINUTE = 60_000;
const MADE = "\n\nWhat was made:\n", AGAIN = "\n\nFrom the time before:\n";
const upTo = (details: string, ...marks: string[]) => details.slice(0, Math.min(...marks.map((m) => details.indexOf(m)).filter((at) => at >= 0), details.length));
/** For a member who reads the web: which steps came before, and not what they made, which can hold the client's data. */
export const withoutMade = (details: string): string => { const s = upTo(details, MADE, AGAIN); return s === details ? s : `${s}\n\nWhat was made isn't given here, because it can hold the client's data.`; };
/** For a reviewer: not what was made or said the time before, so it judges only what is in front of it. */
export const withoutBefore = (details: string): string => upTo(details, AGAIN);

/** For a query: whether nothing new is given out for this work, because the user paused the project or their team in it. */
export const held = (run: string): string => `EXISTS (SELECT 1 FROM steps s JOIN projects p ON p.id = s.project_id WHERE s.run_id = ${run} AND (p.paused = 1 OR s.team_id IN (SELECT value FROM json_each(p.held))))`;

/** accepted: it counts. check: the user looks at it. asks: its work needs the user. early: its work stopped before the end.
 * waits: for another step. next: it starts once the project goes on. */
export type StepState = "accepted" | "check" | "asks" | "working" | "early" | "waits" | "next";

/** What the home knows about the works of steps. */
export interface Works {
  start(team: number, request: string, once: string, how: string): number;
  /** Counts the time until now, right before a pause begins or ends: time in a pause isn't waiting. */
  clock(run: number): void;
  stop(run: number, note: string): void;
  say(run: number, text: string): void;
  /** The answer and the results that count. null: they may not leave that work, because it read from Google, or it is gone. */
  made(run: number): { answer: string; items: { title: string; text: string; sources: string[] }[] } | null;
  /** The reviewer passed every result as it is now, and nothing outside was to be changed. */
  passed(run: number): boolean;
  /** A change that is being made, or of which nobody knows whether it was made. */
  openChange(run: number): boolean;
  shown(run: number): { status: string; note: string; answer: string | null; done: number; items: number; asks: boolean };
  hasReviewer(team: number): boolean;
  alert(key: string, project: { id: number; name: string }, body: string): void;
}

export interface ShownStep {
  id: number;
  title: string;
  request: string;
  doneWhen: string;
  team: { id: number; name: string; paused: boolean };
  needs: number[];
  byReviewer: boolean;
  state: StepState;
  /** Nothing new of it is given out, because the project or its team here is paused. */
  paused: boolean;
  /** In words, what it waits for or how far it is. */
  says: string;
  run: number | null;
  /** Only while the user has to look at it. */
  answer: string | null;
  acceptedAt: number | null;
  acceptedBy: "you" | "reviewer" | null;
  /** The steps it builds on, also through others: any of them can be sent back from here. */
  before: number[];
  /** The steps that would be made again after this one, because they have begun. */
  after: number[];
  tries: { run: number; note: string; at: number }[];
}

export interface ProjectPage {
  id: number;
  name: string;
  goal: string;
  client: { id: number; name: string };
  state: "new" | "going" | "paused" | "done";
  why: string;
  limits: { minutes: number; questions: number };
  /** dollars: what is known of the cost. unknown: how many questions have no known cost. */
  used: { minutes: number; questions: number; dollars: number; unknown: number };
  /** All teams of the client. used: it has a step here. */
  teams: { id: number; name: string; reviewer: boolean; used: boolean; paused: boolean }[];
  steps: ShownStep[];
}

export interface ProjectLine { id: number; name: string; client: string; clientId: number; state: ProjectPage["state"]; why: string; steps: number; accepted: number; /** Steps that need the user. */ yours: number }

type Sent = Record<string, unknown>;
const ids = (v: Value | undefined) => JSON.parse(String(v)) as number[];
const quoted = (l: string[]) => { const q = l.map((x) => `"${x}"`); return q.length < 2 ? q.join("") : `${q.slice(0, -1).join(", ")} and ${q.at(-1)}`; };

export class Projects {
  private readonly sql: Sql;
  private readonly now: () => number;
  private readonly works: Works;

  constructor(sql: Sql, now: () => number, works: Works) {
    this.sql = sql;
    this.now = now;
    this.works = works;
  }

  private project(id: unknown): Row {
    const p = typeof id === "number" ? this.sql("SELECT * FROM projects WHERE id = ? AND removed = 0", id)[0] : undefined;
    if (!p) throw new Problem("That project isn't here any more. Reload the page.");
    return p;
  }

  private step(id: unknown): Row {
    const s = typeof id === "number" ? this.sql("SELECT s.* FROM steps s JOIN projects p ON p.id = s.project_id WHERE s.id = ? AND s.removed = 0 AND p.removed = 0", id)[0] : undefined;
    if (!s) throw new Problem("That step isn't here any more. Reload the page.");
    return s;
  }

  private steps(project: Value): Row[] {
    return this.sql("SELECT * FROM steps WHERE project_id = ? AND removed = 0 ORDER BY place, id", project);
  }

  private status(run: Value): string {
    return String(this.sql("SELECT status FROM runs WHERE id = ?", run)[0]?.status ?? "deleted");
  }

  private goesOn(s: Row): boolean {
    return s.run_id !== null && this.status(s.run_id) === "working";
  }

  // ---------- The user ----------

  edit(what: string, sent: Sent): { id: number } | null {
    switch (what) {
      case "save-project": return this.save(sent);
      case "pause-project": return this.pauseByUser(sent);
      case "pause-project-team": return this.pauseTeam(sent);
      case "remove-project": return this.remove(sent);
      case "save-step": return this.saveStep(sent);
      case "remove-step": return this.removeStep(sent);
      case "move-step": return this.move(sent);
      case "accept-step": return this.acceptByUser(sent);
      case "redo-step": return this.redo(sent);
      default: return null;
    }
  }

  private save(sent: Sent): { id: number } {
    const name = text(sent.name, "The project's name", 80), goal = text(sent.goal, "The goal", 4_000);
    const minutes = whole(sent.minutes, "The most minutes of work", 1, 100_000), questions = whole(sent.questions, "The most questions to AIs", 1, 100_000);
    if (sent.id !== undefined) {
      const p = this.project(sent.id);
      this.sql("UPDATE projects SET name = ?, goal = ?, minutes = ?, questions = ? WHERE id = ?", name, goal, minutes, questions, p.id);
      return { id: Number(p.id) };
    }
    const client = typeof sent.client === "number" ? this.sql("SELECT id FROM clients WHERE id = ? AND removed = 0", sent.client)[0] : undefined;
    if (!client) throw new Problem("That client doesn't exist any more. Reload the page.");
    if (this.sql("SELECT id FROM projects WHERE removed = 0").length >= MAX_PROJECTS) throw new Problem(`There can be at most ${MAX_PROJECTS} projects. Delete one that is over first.`);
    return { id: Number(this.sql("INSERT INTO projects (client_id, name, goal, minutes, questions, made_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id", client.id, name, goal, minutes, questions, this.now())[0].id) };
  }

  private pauseByUser(sent: Sent): { id: number } {
    const p = this.project(sent.id);
    if (typeof sent.paused !== "boolean") throw new Problem("Something went wrong on this page. Reload it and try again.");
    if (sent.paused) this.pause(p, "");
    else {
      if (!this.steps(p.id).length) throw new Problem("Add a step first.");
      const over = this.over(p);
      if (over) throw new Problem(`${over} Raise the limit first, under Change goal and limits.`);
      this.clocks(p);
      this.sql("UPDATE projects SET paused = 0, why = '', started_at = COALESCE(started_at, ?) WHERE id = ?", this.now(), p.id);
      this.go();
    }
    return { id: Number(p.id) };
  }

  private pause(p: Row, why: string): void {
    this.clocks(p);
    this.sql("UPDATE projects SET paused = 1, why = ? WHERE id = ?", why, p.id);
  }

  private clocks(p: Row): void {
    for (const s of this.steps(p.id)) if (this.goesOn(s)) this.works.clock(Number(s.run_id));
  }

  private pauseTeam(sent: Sent): { id: number } {
    const p = this.project(sent.id), team = Number(sent.team);
    if (!this.steps(p.id).some((s) => s.team_id === team) || typeof sent.paused !== "boolean") throw new Problem("That team has no step in this project any more. Reload the page.");
    this.clocks(p);
    this.sql("UPDATE projects SET held = ? WHERE id = ?", JSON.stringify([...ids(p.held).filter((t) => t !== team), ...(sent.paused ? [team] : [])]), p.id);
    this.go();
    return { id: Number(p.id) };
  }

  /** The work of its steps stays, like any other finished work. */
  private remove(sent: Sent): { id: number } {
    const p = this.project(sent.id);
    const open = this.steps(p.id).filter((s) => this.goesOn(s));
    if (open.length) throw new Problem(`${quoted(open.map((s) => String(s.title)))} ${open.length > 1 ? "are" : "is"} still being worked on. Stop that work first.`);
    this.empty(p);
    return { id: Number(p.id) };
  }

  /** Its number stays, because it is part of the works it started. */
  private empty(p: Row): void {
    this.sql("UPDATE projects SET removed = 1, paused = 1, name = '', goal = '' WHERE id = ?", p.id);
    this.sql("UPDATE steps SET removed = 1, title = '', request = '', done_when = '', note = '' WHERE project_id = ?", p.id);
    this.sql("UPDATE step_tries SET note = '' WHERE step_id IN (SELECT id FROM steps WHERE project_id = ?)", p.id);
  }

  private saveStep(sent: Sent): { id: number } {
    const old = sent.id === undefined ? null : this.step(sent.id), p = this.project(old ? old.project_id : sent.project), all = this.steps(p.id);
    const title = text(sent.title, "The step's name", 100), request = text(sent.request, "What the team should do", 6_000), done = text(sent.doneWhen, "When it counts as done", 3_000);
    const team = this.sql("SELECT id, name FROM teams WHERE id = ? AND removed = 0 AND client_id = ?", Number(sent.team), p.client_id)[0];
    if (!team) throw new Problem("Choose a team of this project's client.");
    if (sent.byReviewer === true && !this.works.hasReviewer(Number(team.id))) throw new Problem(`${team.name} has no reviewer. Add one on the team's page, or accept this step yourself.`);
    if (all.some((s) => s.id !== old?.id && String(s.title).toLowerCase() === title.toLowerCase())) throw new Problem("Another step of this project has that name.");
    if (old && this.goesOn(old) && old.team_id !== team.id) throw new Problem("Another team works on this step right now. Stop that work first, then choose the other team.");
    const needs = [...new Set((Array.isArray(sent.needs) ? sent.needs : []).map(Number))];
    if (needs.some((n) => !all.some((s) => s.id === n))) throw new Problem("A step it waits for isn't here any more. Reload the page.");
    if (old) {
      const round = needs.find((n) => n === old.id || this.before(all, n).includes(Number(old.id)));
      if (round !== undefined) throw new Problem(`"${all.find((s) => s.id === round)!.title}" waits for this step already, maybe through others. Then neither could ever start.`);
      this.sql("UPDATE steps SET title = ?, request = ?, done_when = ?, team_id = ?, needs = ?, by_reviewer = ? WHERE id = ?", title, request, done, team.id, JSON.stringify(needs), sent.byReviewer === true ? 1 : 0, old.id);
      this.go();
      return { id: Number(old.id) };
    }
    if (all.length >= MAX_STEPS) throw new Problem(`A project can have at most ${MAX_STEPS} steps.`);
    const id = Number(this.sql("INSERT INTO steps (project_id, place, title, request, done_when, team_id, needs, by_reviewer) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
      p.id, Number(all.at(-1)?.place ?? 0) + 1, title, request, done, team.id, JSON.stringify(needs), sent.byReviewer === true ? 1 : 0)[0].id);
    this.go();
    return { id };
  }

  private removeStep(sent: Sent): { id: number } {
    const s = this.step(sent.id);
    if (this.goesOn(s)) throw new Problem("A team works on this step right now. Stop that work first.");
    const later = this.steps(s.project_id).filter((x) => ids(x.needs).includes(Number(s.id)));
    if (later.length && s.run_id !== null) throw new Problem(`${quoted(later.map((x) => String(x.title)))} ${later.length > 1 ? "build" : "builds"} on what this step made. Change that first.`);
    // It never started, so what waited for it waits for what this one waited for. The page says so before.
    for (const x of later) this.sql("UPDATE steps SET needs = ? WHERE id = ?", JSON.stringify([...new Set([...ids(x.needs).filter((n) => n !== s.id), ...ids(s.needs)])]), x.id);
    this.sql("UPDATE steps SET removed = 1 WHERE id = ?", s.id);
    this.go();
    return { id: Number(s.id) };
  }

  /** The order says who goes first when several steps could be worked on. */
  private move(sent: Sent): { id: number } {
    const s = this.step(sent.id), all = this.steps(s.project_id).map((x) => Number(x.id)), at = all.indexOf(Number(s.id)), to = at + (sent.up === true ? -1 : 1);
    if (to >= 0 && to < all.length) {
      [all[at], all[to]] = [all[to], all[at]];
      all.forEach((id, n) => this.sql("UPDATE steps SET place = ? WHERE id = ? AND place <> ?", n + 1, id, n + 1));
    }
    return { id: Number(s.id) };
  }

  /** run: the work the user saw, so an old page never decides about a newer one. */
  private seen(s: Row, run: unknown): void {
    if (s.run_id === null || s.run_id !== run) throw new Problem("This step has changed since you opened the page. Reload it and look again.");
    if (this.goesOn(s)) throw new Problem("A team works on this step right now. Wait until it is done, or stop that work.");
  }

  private acceptByUser(sent: Sent): { id: number } {
    const s = this.step(sent.id);
    if (s.accepted_at !== null) return { id: Number(s.id) };
    this.seen(s, sent.run);
    this.sure(s);
    if (!this.works.shown(Number(s.run_id)).answer) throw new Problem("There is nothing to accept yet. Let its work go on, or send the step back.");
    this.accept(s, "you");
    this.go();
    return { id: Number(s.id) };
  }

  private sure(s: Row): void {
    if (this.works.openChange(Number(s.run_id))) throw new Problem(`Nobody knows yet whether a change of the step "${s.title}" was made. Open its work and say so first.`);
  }

  private accept(s: Row, by: "you" | "reviewer"): void {
    this.sql("UPDATE steps SET accepted_at = ?, accepted_by = ?, note = '', heard = '[]' WHERE id = ?", this.now(), by, s.id);
    this.works.say(Number(s.run_id), by === "you" ? `You accepted this as the step "${s.title}" of the project.` : `The reviewer passed everything, so the step "${s.title}" of the project counts as done.`);
  }

  /** A step is made again, with what the user says about it, and so is everything that was built on it. from: the later step
   * whose answer says what is wrong. Finished work stays, and the last version goes along. */
  private redo(sent: Sent): { id: number } {
    const s = this.step(sent.id), note = text(sent.note, "What should be different", 4_000);
    this.seen(s, sent.run);
    const all = this.steps(s.project_id), from = sent.from === undefined ? undefined : all.find((x) => x.id === sent.from && this.before(all, Number(x.id)).includes(Number(s.id)));
    if (sent.from !== undefined && !from) throw new Problem("Something went wrong on this page. Reload it and try again.");
    const later = all.filter((x) => x.run_id !== null && this.after(all, Number(s.id)).includes(Number(x.id)));
    for (const x of [s, ...later]) this.sure(x);
    for (const x of later) {
      const run = Number(x.run_id), open = this.goesOn(x);
      this.sql("UPDATE steps SET run_id = NULL, accepted_at = NULL, accepted_by = NULL, heard = '[]', note = ? WHERE id = ?",
        `The step "${s.title}" was made again, so look at this step again with the new version. Keep what still fits, and change only what doesn't.`, x.id);
      if (open) this.works.stop(run, `This stopped, because the step "${s.title}" before it is made again.`);
    }
    this.sql("UPDATE steps SET run_id = NULL, accepted_at = NULL, accepted_by = NULL, heard = ?, note = ? WHERE id = ?", JSON.stringify(from?.run_id != null ? [Number(from.run_id)] : []), `The user sent this step back: ${note}`, s.id);
    this.go();
    return { id: Number(s.id) };
  }

  // ---------- The steps move along ----------

  /** Every step this one builds on, also through others. */
  private before(all: Row[], id: number): number[] {
    const found = new Set<number>(), look = [id];
    for (const at of look) for (const n of ids(all.find((s) => s.id === at)?.needs ?? "[]")) if (!found.has(n)) { found.add(n); look.push(n); }
    return [...found];
  }

  private after(all: Row[], id: number): number[] {
    return all.filter((s) => this.before(all, Number(s.id)).includes(id)).map((s) => Number(s.id));
  }

  private used(project: Value): ProjectPage["used"] {
    const runs = "SELECT t.run_id FROM step_tries t JOIN steps s ON s.id = t.step_id WHERE s.project_id = ?";
    const [w] = this.sql(`SELECT COALESCE(SUM(worked), 0) AS ms FROM runs WHERE id IN (${runs})`, project);
    const [q] = this.sql(`SELECT COUNT(*) AS n, COALESCE(SUM(cost), 0) AS cost, COUNT(cost) AS known FROM took WHERE task_id IN (SELECT id FROM tasks WHERE run_id IN (${runs}))`, project);
    return { minutes: Math.floor(Number(w.ms) / MINUTE), questions: Number(q.n), dollars: Number(q.cost), unknown: Number(q.n) - Number(q.known) };
  }

  private over(p: Row): string {
    const u = this.used(p.id);
    return u.questions >= Number(p.questions) ? `This project reached its limit of ${p.questions} questions.` : u.minutes >= Number(p.minutes) ? `This project reached its limit of ${p.minutes} minutes of work.` : "";
  }

  /** Before anything new is given out: a project that used up its budget pauses. */
  checkBudgets(): void {
    for (const p of this.sql("SELECT * FROM projects WHERE paused = 0 AND removed = 0 AND id IN (SELECT s.project_id FROM steps s JOIN runs r ON r.id = s.run_id WHERE r.status = 'working') ORDER BY id")) this.overBudget(p);
  }

  private overBudget(p: Row): boolean {
    const why = this.over(p);
    if (!why) return false;
    this.pause(p, `${why} Everything finished is kept.`);
    this.works.alert(`project:${p.id}:${p.questions}:${p.minutes}`, { id: Number(p.id), name: String(p.name) }, "Reached its limit and paused.");
    return true;
  }

  /** Starts every step whose turn it is. Run after anything that can make one ready, in the same transaction, so a step is
   * never started twice and never forgotten. */
  go(): void {
    // One with nothing left to start is left alone, so finished projects cost nothing.
    for (const p of this.sql("SELECT * FROM projects WHERE paused = 0 AND removed = 0 AND id IN (SELECT project_id FROM steps WHERE accepted_at IS NULL AND removed = 0 AND run_id IS NULL) ORDER BY id")) {
      const all = this.steps(p.id), held = ids(p.held);
      const due = all.filter((s) => s.run_id === null && s.accepted_at === null && !held.includes(Number(s.team_id)) && this.hasTeam(s) && ids(s.needs).every((n) => all.find((x) => x.id === n)?.accepted_at != null) && !this.locked(all, s).length);
      if (!due.length || this.overBudget(p)) continue;
      for (const s of due) this.begin(p, all, s);
    }
  }

  private hasTeam(s: Row): boolean {
    return this.sql("SELECT 1 FROM teams WHERE id = ? AND removed = 0", s.team_id).length > 0;
  }

  /** The steps before it whose results may not leave their work. */
  private locked(all: Row[], s: Row): Row[] {
    return ids(s.needs).map((n) => all.find((x) => x.id === n)!).filter((x) => x.run_id !== null && !this.works.made(Number(x.run_id)));
  }

  private begin(p: Row, all: Row[], s: Row): void {
    const last = this.sql("SELECT n, run_id FROM step_tries WHERE step_id = ? ORDER BY n DESC LIMIT 1", s.id)[0], n = Number(last?.n ?? 0) + 1;
    const parts = [
      ...ids(s.needs).map((x) => all.find((y) => y.id === x)!).map((x) => ({ title: `The step "${x.title}"`, run: num(x.run_id), again: false })),
      ...(last ? [{ title: "The last version of this step", run: Number(last.run_id), again: true }] : []),
      ...ids(s.heard).map((run) => ({ title: "What a later step said about it", run, again: true })),
    ].flatMap((x) => { const made = x.run === null ? null : this.works.made(x.run); return made && (made.answer || made.items.length) ? [{ ...x, run: x.run!, made }] : []; });
    const room = Math.floor(MAX_PASSED / Math.max(parts.length, 1));
    const some = (mark: string, again: boolean) => { const l = parts.filter((x) => x.again === again); return l.length ? mark + l.map((x) => `# ${x.title}\n\n${passed(x.made, room)}`).join("\n\n") : ""; };
    const before = parts.filter((x) => !x.again).map((x) => x.title);
    const details = `This is the step "${s.title}" of the project "${p.name}".${before.length ? ` It builds on: ${before.join("; ")}.` : ""}${some(MADE, false)}${some(AGAIN, true)}`;
    const request = [String(s.request), `This is one step of a bigger project. The project's goal: ${p.goal}`, `This step counts as done when: ${s.done_when}`, String(s.note)].filter(Boolean).join("\n\n");
    // The page can't send a ":", so nothing it asks for can be taken for this.
    const run = this.works.start(Number(s.team_id), request, `step:${s.id}:${n}`, `Started as the step "${s.title}" of the project "${p.name}".`);
    this.sql("INSERT INTO step_tries (step_id, n, run_id, details, from_runs, note, at) VALUES (?, ?, ?, ?, ?, ?, ?)", s.id, n, run, details, JSON.stringify(parts.map((x) => x.run)), s.note, this.now());
    this.sql("UPDATE steps SET run_id = ? WHERE id = ?", run, s.id);
  }

  /** A team's work is over. If it was a step, the step may count as done, or waits for the user. */
  runEnded(run: number): void {
    const s = this.sql("SELECT s.*, p.name FROM steps s JOIN projects p ON p.id = s.project_id WHERE s.run_id = ? AND s.removed = 0 AND p.removed = 0 AND s.accepted_at IS NULL", run)[0];
    if (!s || this.status(run) !== "done") return;
    if (s.by_reviewer && this.works.passed(run)) {
      this.accept(s, "reviewer");
      this.go();
      const all = this.steps(s.project_id);
      if (all.every((x) => x.accepted_at !== null)) this.works.alert(`done:${s.id}:${run}`, { id: Number(s.project_id), name: String(s.name) }, "Every step is done.");
    }
  }

  // ---------- What others ask ----------

  /** The step a piece of work belongs to. now: it is the step's work now, and no earlier try. */
  of(run: Value): { project: number; name: string; step: number; title: string; accepted: boolean; now: boolean } | null {
    const s = this.sql("SELECT s.*, p.name FROM step_tries t JOIN steps s ON s.id = t.step_id JOIN projects p ON p.id = s.project_id WHERE t.run_id = ? AND p.removed = 0 AND s.removed = 0", run)[0];
    return s ? { project: Number(s.project_id), name: String(s.name), step: Number(s.id), title: String(s.title), accepted: s.run_id === run && s.accepted_at !== null, now: s.run_id === run } : null;
  }

  /** Whose turn it is within a project, for works that are given out now. */
  places(): Map<number, { project: number; place: number }> {
    return new Map(this.sql("SELECT s.run_id, s.project_id, s.place FROM steps s JOIN runs r ON r.id = s.run_id WHERE r.status = 'working'").map((s) => [Number(s.run_id), { project: Number(s.project_id), place: Number(s.place) }]));
  }

  /** What came along with a step's work, and out of which works. */
  cameWith(once: unknown): { details: string; at: number; from: number[] } | null {
    const m = /^step:(\d+):(\d+)$/.exec(String(once));
    const t = m && this.sql("SELECT * FROM step_tries WHERE step_id = ? AND n = ?", Number(m[1]), Number(m[2]))[0];
    return t ? { details: String(t.details), at: Number(t.at), from: ids(t.from_runs) } : null;
  }

  /** A project that still needs this team, by name. */
  needsTeam(team: number): string | null {
    return (this.sql("SELECT p.name FROM steps s JOIN projects p ON p.id = s.project_id WHERE s.team_id = ? AND s.accepted_at IS NULL AND s.removed = 0 AND p.removed = 0 LIMIT 1", team)[0]?.name ?? null) as string | null;
  }

  clientRemoved(client: number): void {
    for (const p of this.sql("SELECT * FROM projects WHERE client_id = ? AND removed = 0", client)) this.empty(p);
  }

  runDeleted(run: number): void {
    this.sql("UPDATE step_tries SET details = '', note = '' WHERE run_id = ?", run);
  }

  private state(p: Row, all: Row[]): ProjectPage["state"] {
    return all.length && all.every((s) => s.accepted_at !== null) ? "done" : p.started_at === null ? "new" : p.paused ? "paused" : "going";
  }

  private stepState(p: Row, all: Row[], s: Row): { state: StepState; says: string } {
    if (s.accepted_at !== null) return { state: "accepted", says: s.accepted_by === "reviewer" ? "The reviewer passed it." : "You accepted it." };
    const held = ids(p.held).includes(Number(s.team_id));
    if (s.run_id !== null) {
      const r = this.works.shown(Number(s.run_id)), far = r.items ? `${r.done} of ${r.items} ${r.items === 1 ? "result" : "results"} so far.` : "";
      if (r.asks) return { state: "asks", says: "Its work needs you." };
      if (r.status === "working") return { state: "working", says: p.paused || held ? `Paused. ${far} What a computer had begun is finished first.`.replace("  ", " ") : far || "The team is planning." };
      if (r.status === "done") return { state: "check", says: s.by_reviewer ? "The reviewer didn't pass everything, or something outside was to be changed. So you decide." : "Look at the result, then accept it or send it back." };
      return { state: "early", says: r.note || "Its work stopped before the end." };
    }
    const first = ids(s.needs).map((n) => all.find((x) => x.id === n)!).filter((x) => x.accepted_at === null);
    if (first.length) return { state: "waits", says: `Starts when ${quoted(first.map((x) => String(x.title)))} ${first.length > 1 ? "are" : "is"} accepted.` };
    const locked = this.locked(all, s);
    if (locked.length) return { state: "waits", says: `${quoted(locked.map((x) => String(x.title)))} read from Google or is gone, so its result can't go to another team. Take it out of what this step waits for, and write what the team needs into the step.` };
    if (!this.hasTeam(s)) return { state: "waits", says: "Its team was deleted. Press Change and give this step to another team." };
    return { state: "next", says: held ? "Its team is paused in this project." : p.started_at === null ? "Starts with the project." : "Starts when the project goes on." };
  }

  page(id: number): ProjectPage | null {
    const p = this.sql("SELECT p.*, c.name AS client FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ? AND p.removed = 0", id)[0];
    if (!p) return null;
    const all = this.steps(id), held = ids(p.held), teams = this.sql("SELECT id, name FROM teams WHERE client_id = ? AND removed = 0 ORDER BY id", p.client_id);
    return {
      id, name: String(p.name), goal: String(p.goal), client: { id: Number(p.client_id), name: String(p.client) }, state: this.state(p, all), why: String(p.why),
      limits: { minutes: Number(p.minutes), questions: Number(p.questions) }, used: this.used(id),
      teams: teams.map((t) => ({ id: Number(t.id), name: String(t.name), reviewer: this.works.hasReviewer(Number(t.id)), used: all.some((s) => s.team_id === t.id), paused: held.includes(Number(t.id)) })),
      steps: all.map((s): ShownStep => {
        const { state, says } = this.stepState(p, all, s), after = this.after(all, Number(s.id));
        return {
          id: Number(s.id), title: String(s.title), request: String(s.request), doneWhen: String(s.done_when), team: { id: Number(s.team_id), name: String(this.sql("SELECT name FROM teams WHERE id = ?", s.team_id)[0]?.name ?? ""), paused: held.includes(Number(s.team_id)) },
          needs: ids(s.needs), byReviewer: !!s.by_reviewer, state, paused: !!p.paused || held.includes(Number(s.team_id)), says, run: num(s.run_id), answer: state === "check" || state === "early" ? this.works.shown(Number(s.run_id)).answer : null,
          acceptedAt: num(s.accepted_at), acceptedBy: s.accepted_by as ShownStep["acceptedBy"], before: this.before(all, Number(s.id)), after: all.filter((x) => x.run_id !== null && after.includes(Number(x.id))).map((x) => Number(x.id)),
          tries: this.sql("SELECT t.run_id, t.note, t.at FROM step_tries t JOIN runs r ON r.id = t.run_id WHERE t.step_id = ? AND r.status <> 'deleted' ORDER BY t.n", s.id).map((t) => ({ run: Number(t.run_id), note: String(t.note), at: Number(t.at) })),
        };
      }),
    };
  }

  lines(): ProjectLine[] {
    return this.sql("SELECT p.*, c.name AS client FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.removed = 0 ORDER BY p.id DESC").map((p) => {
      const all = this.steps(p.id), state = this.state(p, all);
      return { id: Number(p.id), name: String(p.name), client: String(p.client), clientId: Number(p.client_id), state, why: String(p.why), steps: all.length, accepted: all.filter((s) => s.accepted_at !== null).length,
        yours: state === "done" ? 0 : all.filter((s) => ["check", "asks", "early"].includes(this.stepState(p, all, s).state)).length };
    });
  }

  /** The steps the user has to look at. What a step's work asks stands on its own already. */
  open(): { at: number; run: number; team: string; client: string; project: { id: number; name: string }; step: { id: number; title: string }; early: boolean; holds: string }[] {
    return this.sql(`SELECT s.*, p.name, c.name AS client, t.name AS team, r.status AS became, r.ended_at FROM steps s JOIN projects p ON p.id = s.project_id JOIN clients c ON c.id = p.client_id JOIN teams t ON t.id = s.team_id JOIN runs r ON r.id = s.run_id
      WHERE s.removed = 0 AND p.removed = 0 AND s.accepted_at IS NULL AND r.status IN ('done', 'limit', 'stuck', 'stopped') ORDER BY r.ended_at, r.id`).map((s) => {
      const later = this.steps(s.project_id).filter((x) => ids(x.needs).includes(Number(s.id))).map((x) => String(x.title));
      return { at: Number(s.ended_at), run: Number(s.run_id), team: String(s.team), client: String(s.client), project: { id: Number(s.project_id), name: String(s.name) }, step: { id: Number(s.id), title: String(s.title) }, early: s.became !== "done",
        holds: later.length ? `${quoted(later)} ${later.length > 1 ? "wait" : "waits"} for this.` : "" };
    });
  }
}

const num = (v: Value | undefined) => (v == null ? null : Number(v));

/** The answer first, then as many whole results as fit. */
function passed({ answer, items }: NonNullable<ReturnType<Works["made"]>>, room: number): string {
  const cut = answer.length > room ? `${answer.slice(0, room)}\n(The rest was too long and was left out.)` : answer;
  const fit: string[] = [];
  let left = room - cut.length;
  for (const i of items) {
    const one = `## ${i.title}\n\n${i.text}${i.sources.length ? `\n\nSources: ${i.sources.join(", ")}` : ""}`;
    if (one.length > left) continue;
    fit.push(one);
    left -= one.length;
  }
  const more = items.length - fit.length;
  return [cut, ...(fit.length ? ["The results behind it:", ...fit] : []), ...(more ? [`(${more} more ${more === 1 ? "result was" : "results were"} too long and left out.)`] : [])].join("\n\n");
}
