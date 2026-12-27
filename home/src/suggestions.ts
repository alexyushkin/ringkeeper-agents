// What the user's own AI app suggests: a new team, or a change to one. The app writes it in its chat, so no agent is asked.
// A suggestion does nothing. The user looks it over in the home, changes it and saves it, and only that makes or changes a
// team. It can't give access to anything: it only says what an agent would need, and the user ticks that or doesn't.
import { createHash } from "node:crypto";
import type { Row, Sql } from "./core.ts";
import { Problem, text } from "./shared/check.ts";
import { plannedAgent, readPlan, readSchedules } from "./shared/plan.ts";
import type { PlannedAgent, TeamPlan } from "./shared/plan.ts";
import { readListPlan } from "./shared/rows.ts";
import type { ListPlan } from "./shared/rows.ts";
import { hideSecretsIn } from "./shared/secrets.ts";
import { WEB } from "./shared/types.ts";
import type { Teams } from "./teams.ts";

const DAY = 24 * 60 * 60_000;
/** Open ones, from all apps together. */
export const MOST_OPEN = 10;
/** Characters in one suggestion, with everything in it. */
export const MOST_TEXT = 60_000;
const MOST_WHY = 500;

export const SUGGESTION_TABLES = [
  // team_id: the team it would change, or null for a new one. What it says is emptied once the user has decided. The mark
  // stays for a day, so the same one isn't shown again.
  `CREATE TABLE IF NOT EXISTS suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, app TEXT NOT NULL, client_id INTEGER NOT NULL, team_id INTEGER, why TEXT NOT NULL, data TEXT NOT NULL,
    mark TEXT NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL, ended_at INTEGER)`,
];

/** What an agent would need, each with the reason. Empty: nothing. */
export interface Wants { web: string; tools: string }
type Schedule = TeamPlan["schedules"][number];

/** One thing that would be different. was: how it stood when this was suggested. */
export type Part =
  | { do: "name"; was: string; to: string }
  | { do: "agent"; id: number; was: { name: string; instructions: string }; to: { name: string; instructions: string } }
  | { do: "skill"; agent: number; who: string; id: number | null; title: string; was: string; to: string }
  | { do: "add"; reviewer: boolean; agent: PlannedAgent; wants: Wants }
  | { do: "wants"; agent: number; who: string; wants: Wants }
  | { do: "remove"; id: number; who: string }
  | { do: "schedule"; schedule: Schedule }
  | { do: "list"; list: ListPlan };

/** With how it stands now. since: the user changed this after it was suggested. gone: it can't be done any more. */
export type ShownPart = Part & { now?: { name?: string; text: string; version: number }; since: boolean; gone: boolean };

export interface ShownSuggestion {
  id: number;
  /** The app it came from, such as Claude. */
  app: string;
  at: number;
  why: string;
  client: { id: number; name: string };
  /** A whole new team. wants goes by the agent's name. */
  plan?: TeamPlan;
  wants?: Record<string, Wants>;
  /** The team that would change, and what. */
  team?: { id: number; name: string };
  parts?: ShownPart[];
}

type Raw = Record<string, unknown>;
const raw = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const all = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Signs nobody can see, and long gaps that push text out of sight, could hide orders from the user who looks it over. */
export function plainly<T>(v: T): T {
  if (typeof v === "string") {
    return v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff0-\ufffb\u{e0000}-\u{e0fff}]/gu, "")
      .replace(/[^\S\n]{9,}/g, " ").replace(/[^\S\n]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n") as T;
  }
  if (Array.isArray(v)) return v.map(plainly) as T;
  return v && typeof v === "object" ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainly(x)])) as T) : v;
}

const AGENT = ["name", "instructions", "skills", "needsWeb", "needsTools"];
const TEAM = ["name", "about", "lead", "members", "reviewer", "schedules", "lists", "request"];
const CHANGE = ["name", "agents", "add", "reviewer", "remove", "schedules", "lists"];

export class Suggestions {
  private readonly sql: Sql;
  private readonly now: () => number;
  private readonly teams: Teams;

  constructor(sql: Sql, now: () => number, teams: Teams) {
    this.sql = sql;
    this.now = now;
    this.teams = teams;
  }

  // ---------- What the app sends ----------

  /** How a team is set up, for a suggestion that fits. hide: clients the user didn't let this app see. */
  setup(team: number, hide: (s: string) => string): string {
    const t = this.teams.teamPage(team)!;
    const agent = (a: (typeof t.agents)[number]) => {
      const p = this.teams.agentPage(team, a.id)!;
      return { name: p.name, instructions: p.instructions, skills: p.skills.map((s) => ({ title: s.title, text: s.text })),
        ...(a.role === "member" ? { readsTheWeb: a.tools.includes(WEB) } : {}), ...(a.role === "reviewer" ? {} : { usesTheClientsTools: a.accounts.length > 0 || a.tools.some((x) => x !== WEB) || a.asks.length > 0 }) };
    };
    const one = (role: string) => t.agents.filter((a) => a.role === role).map(agent);
    const setup = { team: t.id, name: t.name, client: t.client.name, lead: one("lead")[0], members: one("member"), reviewer: one("reviewer")[0] ?? null,
      schedules: t.schedules.map((s) => ({ request: s.request, picked: s.picked, on: !s.paused })), lists: this.teams.lists.plans(team).map(({ name, columns }) => ({ name, columns })), limits: t.limits };
    let said = JSON.stringify(clean(setup, hide), null, 1);
    if (said.length > MOST_TEXT) said = JSON.stringify(clean({ ...setup, ...Object.fromEntries((["lead", "members", "reviewer"] as const).map((k) => [k, short(setup[k])])) }, hide), null, 1).slice(0, MOST_TEXT);
    return said;
  }

  /** A new team for this client. Returns what to tell the app. */
  suggestTeam(app: string, client: number, sent: Raw, at: string): string {
    const v = plainly(raw(sent.team)), left = new Set<string>(), wants: Record<string, Wants> = {};
    note(left, v, TEAM);
    for (const a of [v.lead, ...all(v.members), v.reviewer]) note(left, raw(a), AGENT);
    // Only what is named here is read, so nothing else can get in. The web is never on: it is only said who would need it.
    const person = (x: unknown) => { const { name, instructions, skills } = raw(x); return { name, instructions, skills }; };
    if (!raw(v.lead).instructions) throw new Problem("Say in lead.instructions how the lead works.");
    const plan = readPlan({ name: v.name, about: v.about, lead: person(v.lead), members: all(v.members).map(person), reviewer: raw(v.reviewer).instructions ? person(v.reviewer) : null, schedules: v.schedules, lists: v.lists, request: v.request });
    plan.members.forEach((m, i) => { wants[m.name] = wanted(all(v.members)[i]); });
    if (raw(v.lead).needsTools) wants[plan.lead.name] = { ...wanted(v.lead), web: "" };
    return this.keep(app, client, null, why(sent.why), { plan, wants }, left, at);
  }

  /** Changes to this team. */
  suggestChange(app: string, client: number, team: number, sent: Raw, at: string): string {
    const v = plainly(raw(sent.change)), left = new Set<string>(), t = this.teams.teamPage(team)!, parts: Part[] = [];
    note(left, v, CHANGE);
    const find = (name: unknown) => {
      const a = t.agents.find((x) => typeof name === "string" && same(x.name, name));
      if (!a) throw new Problem(`There is no ${JSON.stringify(String(name ?? "").slice(0, 60))} in this team. Use see_team for the names.`);
      return a;
    };
    const names = new Set(t.agents.map((a) => a.name.toLowerCase()));
    if (v.name !== undefined) { const to = text(v.name, "The team's name", 60); if (to !== t.name) parts.push({ do: "name", was: t.name, to }); }
    const seen = new Set<number>();
    for (const x of all(v.agents).slice(0, 14).map(raw)) {
      note(left, x, [...AGENT, "newName"]);
      const a = find(x.name), old = this.teams.agentPage(team, a.id)!;
      if (seen.has(a.id)) throw new Problem(`${a.name} is there twice. Put all of ${a.name}'s changes into one.`);
      seen.add(a.id);
      const p = plannedAgent({ name: x.newName ?? old.name, instructions: x.instructions ?? old.instructions, skills: x.skills });
      if (p.name !== old.name) { if (names.has(p.name.toLowerCase()) && !same(p.name, old.name)) throw new Problem(`There is already someone called ${p.name} in this team.`); names.add(p.name.toLowerCase()); }
      if (p.name !== old.name || p.instructions !== old.instructions) parts.push({ do: "agent", id: a.id, was: { name: old.name, instructions: old.instructions }, to: { name: p.name, instructions: p.instructions } });
      for (const s of p.skills) {
        const had = old.skills.find((y) => same(y.title, s.title));
        if (had?.text !== s.text) parts.push({ do: "skill", agent: a.id, who: a.name, id: had?.id ?? null, title: had?.title ?? s.title, was: had?.text ?? "", to: s.text });
      }
      const w = wanted(x);
      if (a.role !== "member") w.web = "";
      if (a.role === "reviewer") w.tools = "";
      if (a.tools.includes(WEB)) w.web = "";
      if (w.web || w.tools) parts.push({ do: "wants", agent: a.id, who: a.name, wants: w });
    }
    const add = (x: Raw, reviewer: boolean) => {
      note(left, x, AGENT);
      const agent = plannedAgent({ name: x.name, instructions: x.instructions, skills: x.skills });
      if (names.has(agent.name.toLowerCase())) throw new Problem(`There is already someone called ${agent.name} in this team.`);
      names.add(agent.name.toLowerCase());
      parts.push({ do: "add", reviewer, agent, wants: reviewer ? { web: "", tools: "" } : wanted(x) });
    };
    for (const x of all(v.add).slice(0, 12).map(raw)) add(x, false);
    if (raw(v.reviewer).instructions) {
      if (t.agents.some((a) => a.role === "reviewer")) throw new Problem("This team has a reviewer already. To change it, put it into agents.");
      add(raw(v.reviewer), true);
    }
    for (const x of all(v.remove).slice(0, 12)) {
      const a = find(x);
      if (a.role === "lead") throw new Problem("A team needs its lead.");
      if (!parts.some((p) => p.do === "remove" && p.id === a.id)) parts.push({ do: "remove", id: a.id, who: a.name });
    }
    for (const schedule of readSchedules(v.schedules)) parts.push({ do: "schedule", schedule });
    for (const l of all(v.lists).slice(0, 10)) parts.push({ do: "list", list: readListPlan(l) });
    if (!parts.length) throw new Problem(`Nothing in this is different from how the team is now.${leftOut(left)}`);
    return this.keep(app, client, team, why(sent.why), { parts: hideSecretsIn(parts) as Part[] }, left, at);
  }

  private keep(app: string, client: number, team: number | null, reason: string, what: object, left: Set<string>, at: string): string {
    const data = JSON.stringify(what), now = this.now(), link = (id: unknown) => `${at}/#/suggestion/${id}`;
    if (data.length > MOST_TEXT) throw new Problem(`This suggestion is too long (${data.length} characters, at most ${MOST_TEXT}). Make it shorter.`);
    this.sql("DELETE FROM suggestions WHERE status <> 'open' AND ended_at < ?", now - DAY);
    const mark = createHash("sha256").update(JSON.stringify([client, team, data])).digest("hex");
    const before = this.sql("SELECT id, status FROM suggestions WHERE mark = ? ORDER BY id DESC LIMIT 1", mark)[0];
    if (before?.status === "open") return `This is the same as suggestion ${before.id}, which waits for the user already, so nothing new was added. ${link(before.id)}`;
    if (before) return `The user has just ${before.status === "saved" ? "saved" : "declined"} exactly this, so nothing new was added. Don't suggest it again unless they ask.`;
    if (Number(this.sql("SELECT COUNT(*) AS n FROM suggestions WHERE status = 'open'")[0].n) >= MOST_OPEN) throw new Problem(`${MOST_OPEN} suggestions wait for the user already, and there can't be more. They can save or decline some in the home: ${at}`);
    const id = this.sql("INSERT INTO suggestions (app, client_id, team_id, why, data, mark, status, at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?) RETURNING id", app, client, team, reason, data, mark, now)[0].id;
    return `This waits for the user in the home now. Nothing has changed yet. Give them this link: ${link(id)} There they see all of it, change what they like, and save or decline it.${leftOut(left)}`;
  }

  // ---------- What the user sees and decides ----------

  open(): { id: number; app: string; at: number; why: string; client: string; team: string; change: boolean }[] {
    return this.sql(`SELECT s.*, c.name AS client, t.name AS team FROM suggestions s JOIN clients c ON c.id = s.client_id LEFT JOIN teams t ON t.id = s.team_id WHERE s.status = 'open' ORDER BY s.id`).map((s) => ({
      id: Number(s.id), app: String(s.app), at: Number(s.at), why: String(s.why), client: String(s.client), change: s.team_id !== null, team: String(s.team ?? (JSON.parse(String(s.data)) as { plan: TeamPlan }).plan.name),
    }));
  }

  page(id: number): ShownSuggestion | null {
    const s = this.sql("SELECT s.*, c.name AS client FROM suggestions s JOIN clients c ON c.id = s.client_id WHERE s.id = ? AND s.status = 'open'", id)[0];
    if (!s) return null;
    const what = JSON.parse(String(s.data)) as { plan: TeamPlan; wants: Record<string, Wants> } | { parts: Part[] };
    const shown = { id, app: String(s.app), at: Number(s.at), why: String(s.why), client: { id: Number(s.client_id), name: String(s.client) } };
    if (!("parts" in what)) return { ...shown, ...what };
    const team = Number(s.team_id), t = this.teams.teamPage(team);
    return t && { ...shown, team: { id: team, name: t.name }, parts: what.parts.map((p) => this.asNow(team, p)) };
  }

  private asNow(team: number, p: Part): ShownPart {
    const t = this.teams.teamPage(team)!, agent = (id: number) => this.teams.agentPage(team, id), called = (name: string) => t.agents.some((a) => same(a.name, name));
    if (p.do === "name") return { ...p, now: { text: t.name, version: 0 }, since: t.name !== p.was, gone: false };
    if (p.do === "agent") {
      const a = agent(p.id);
      return a ? { ...p, now: { name: a.name, text: a.instructions, version: a.version }, since: a.name !== p.was.name || a.instructions !== p.was.instructions, gone: false } : { ...p, since: true, gone: true };
    }
    if (p.do === "skill") {
      const a = agent(p.agent), had = a?.skills.find((s) => (p.id === null ? same(s.title, p.title) : s.id === p.id));
      return { ...p, ...(had ? { id: had.id, now: { text: had.text, version: had.version } } : { id: null }), since: (had?.text ?? "") !== p.was, gone: !a };
    }
    if (p.do === "add") { const taken = called(p.agent.name) || (p.reviewer && t.agents.some((a) => a.role === "reviewer")); return { ...p, since: taken, gone: taken }; }
    if (p.do === "schedule") return { ...p, since: false, gone: false };
    if (p.do === "list") { const taken = t.lists.some((l) => same(l.name, p.list.name)); return { ...p, since: taken, gone: taken }; }
    const there = t.agents.some((a) => a.id === (p.do === "remove" ? p.id : p.agent));
    return { ...p, since: !there, gone: !there };
  }

  private must(id: unknown): Row {
    const s = this.sql("SELECT * FROM suggestions WHERE id = ? AND status = 'open'", Number(id))[0];
    if (!s) throw new Problem("This suggestion was saved or declined already. Go back to the first page.");
    return s;
  }

  private end(id: unknown, status: "saved" | "declined"): void {
    this.sql("UPDATE suggestions SET status = ?, ended_at = ?, data = '{}', why = '' WHERE id = ?", status, this.now(), Number(id));
  }

  decline(id: unknown): { id: number } {
    this.must(id);
    this.end(id, "declined");
    return { id: Number(id) };
  }

  /** The user looked a new team over and pressed the button. The plan is what stands in their form. */
  makeTeam(sent: Raw): { id: number } {
    const s = this.must(sent.suggestion);
    if (s.team_id !== null) throw new Problem("This suggestion changes a team. Reload the page.");
    const made = this.teams.edit("make-team", { plan: sent.plan, tz: sent.tz, client: Number(s.client_id) });
    this.end(s.id, "saved");
    return made;
  }

  /** The user chose which parts to take, and may have written them anew. Each goes through the same checks as on the team's page. */
  saveChange(sent: Raw): { id: number } {
    const s = this.must(sent.id), team = Number(s.team_id), shown = this.page(Number(s.id));
    if (!shown?.parts) throw new Problem("That team isn't here any more.");
    const take = new Map(all(sent.take).map(raw).map((x) => [Number(x.part), x])), edit = (what: string, v: Raw) => this.teams.edit(what, { team, ...v });
    const t = this.teams.teamPage(team)!;
    if (!take.size) throw new Problem("Nothing is ticked. Tick what you want, or decline the suggestion.");
    const web = (agent: number) => {
      const a = this.teams.teamPage(team)!.agents.find((x) => x.id === agent)!;
      if (!a.tools.includes(WEB)) edit("save-tools", { agent, before: { tools: a.tools, asks: a.asks }, tools: [...a.tools, WEB], asks: a.asks });
    };
    // Who goes makes room last: a team always keeps a member.
    const order = [...shown.parts.entries()].toSorted(([, a], [, b]) => Number(a.do === "remove") - Number(b.do === "remove"));
    for (const [i, p] of order) {
      const x = take.get(i);
      if (!x) continue;
      if (p.gone) throw new Problem("The team was changed in the meantime. Reload the page and look again.");
      const say = (k: string, else_: string) => (typeof x[k] === "string" ? x[k] : else_);
      if (p.do === "name") edit("save-team", { ...t.limits, name: say("name", p.to) });
      else if (p.do === "agent") {
        const a = this.teams.agentPage(team, p.id)!;
        // Which AI it uses and how well it works stay as they are.
        edit("save-agent", { id: p.id, version: Number(x.version), name: say("name", p.to.name), instructions: say("text", p.to.instructions), level: a.level, mainAi: a.mainAi, mainModel: a.mainModel, mainEffort: a.mainEffort, backups: a.backups, pictures: a.pictures });
      } else if (p.do === "skill") edit("save-skill", { agent: p.agent, title: p.title, text: say("text", p.to), ...(p.id === null ? {} : { id: p.id, version: Number(x.version) }) });
      else if (p.do === "add") {
        const id = p.reviewer ? edit("add-reviewer", {}).id : null, how = { name: say("name", p.agent.name), instructions: say("text", p.agent.instructions) };
        const agent = edit("save-agent", id === null ? how : { ...how, id, version: 1 }).id;
        for (const k of p.agent.skills) edit("save-skill", { agent, title: k.title, text: k.text });
        if (x.web === true && !p.reviewer) web(agent);
      } else if (p.do === "wants") { if (x.web === true) web(p.agent); }
      else if (p.do === "remove") edit("remove-agent", { id: p.id });
      else if (p.do === "schedule") edit("pause-schedule", { id: edit("save-schedule", { ...p.schedule.picked, request: say("text", p.schedule.request), tz: sent.tz }).id, paused: true });
      else edit("save-list", { ...p.list, columns: p.list.columns.map((name) => ({ name })) });
    }
    this.end(s.id, "saved");
    return { id: team };
  }

  clientRemoved(id: number): void {
    this.sql("DELETE FROM suggestions WHERE client_id = ?", id);
  }

  teamRemoved(id: number): void {
    this.sql("DELETE FROM suggestions WHERE team_id = ?", id);
  }
}

const why = (v: unknown) => text(hideSecretsIn(plainly(v)), "Why you suggest this", MOST_WHY).replace(/\s+/g, " ");
const reason = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 300) : "");
const wanted = (v: unknown): Wants => hideSecretsIn({ web: reason(raw(v).needsWeb), tools: reason(raw(v).needsTools) }) as Wants;
/** Everything the app may not say here is left out, and it hears so. */
const note = (left: Set<string>, v: Raw, known: string[]) => { for (const k of Object.keys(v)) if (!known.includes(k) && left.size < 10) left.add(k.replace(/[^\w-]/g, "").slice(0, 30)); };
const leftOut = (left: Set<string>) => (left.size ? ` Left out, because it isn't part of a suggestion or only the user decides it: ${[...left].join(", ")}.` : "");
const clean = (v: unknown, hide: (s: string) => string): unknown => {
  const walk = (x: unknown): unknown => (typeof x === "string" ? hide(x.replace(/\/start\/[\w-]{8,}/g, "/start/(hidden)")) : Array.isArray(x) ? x.map(walk) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)])) : x);
  return walk(hideSecretsIn(v));
};
/** A very big team: the skills' names are enough to see what is there. */
const short = (v: unknown): unknown => (Array.isArray(v) ? v.map(short) : v && typeof v === "object" ? { ...v, skills: ((v as { skills: { title: string }[] }).skills ?? []).map((s) => ({ title: s.title })) } : v);
