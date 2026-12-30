// Setting up clients, teams and agents: what the user changes on the pages, and what a job is given of it.
// Skills are stored under their agent and rules under their team, so there is no way to read one without naming its
// owner: docs/TABLES.md. A change never touches work already given out: a job keeps the versions it started with.
import { checkable, close, MAX_RULE, opposite, sameRule } from "./learn.ts";
import type { Row, Sql, Value } from "./core.ts";
import { CLAUDE_MODELS, LEVELS_CHECKED, MAX_BACKUPS, NEEDS_YES, OWN_ONLY, PAID, PAINTER, isEffort, isLevel, isModel, levelWords } from "./shared/models.ts";
import type { Backup, Effort, Level, Model } from "./shared/models.ts";
import { backupsOf } from "./switching.ts";
import { OPENROUTER } from "./shared/chat.ts";
import { SCHEDULE_TABLES, Schedules } from "./schedules.ts";
import type { ShownSchedule } from "./schedules.ts";
import { START_TABLES, Starts } from "./starts.ts";
import type { ShownStart } from "./starts.ts";
import { DOCUMENT_TABLES, Documents } from "./documents.ts";
import type { DocumentPage, Listed, TeamDocuments } from "./documents.ts";
import { LIST_TABLES, Lists } from "./lists.ts";
import type { Filling, ListLine } from "./lists.ts";
import { Problem, text, whole } from "./shared/check.ts";
import { PLAN_LIMITS, planFile, withoutClients } from "./shared/plan.ts";
import type { PlannedAgent, TeamPlan } from "./shared/plan.ts";
import { DATA_CHECKED, dataUse } from "./shared/data-use.ts";
import { hideSecrets } from "./shared/secrets.ts";
import { linkText } from "./shared/trouble.ts";
import { ACCOUNT_TABLES, Accounts, connectionOf } from "./accounts.ts";
import type { AccountNews, Ticked } from "./accounts.ts";
import { MAX_TOOLS_SHOWN, WEB } from "./shared/types.ts";
import type { InList, Lesson, Limits, ToolLink, ToolOffer, ToolReport } from "./shared/types.ts";
import type { Writing } from "./shared/writing.ts";

export const DEFAULT_LIMITS: Limits = PLAN_LIMITS;
/** As stored. Limits stored before a new one was added get its default. */
export const limitsOf = (r: Row): Limits => ({ ...DEFAULT_LIMITS, ...(JSON.parse(String(r.limits)) as Partial<Limits>) });
export const LEAD = "You lead the team. Split the request into jobs, give them to the members, and give one final answer with sources.";
export const MEMBER = "You research. For each result, say what you found, link every source, and say what you checked and what you assumed.";
export const REVIEWER = "You check results made by someone else. Look whether each one does what the job asked, whether its sources fit what it says, and whether it keeps to the team's rules. Send back only what has to change.";
const DESIGNER = "You think up a team of agents for what the user describes. You don't do the work itself.";
const LIST_DESIGNER = "You think up the columns of a list that a team of agents will fill. You don't fill it yourself.";
const OWN = "My own work";
/** The AIs a helper can use. One that only an added computer has is offered too. */
const KNOWN_AIS = ["Claude", "Codex"];

/** How an agent's work is done. */
interface ChosenAi {
  level: Level;
  main: string;
  model: string;
  effort: Effort | "";
  backups: Backup[];
  /** The user lets it make pictures, which is a yes to the AI that makes them. */
  pictures: boolean;
}
const ANY_AI: ChosenAi = { level: "standard", main: "any", model: "", effort: "", backups: [], pictures: false };
/** The AIs the user named for an agent, in one way or another. */
const namedBy = (a: Row) => [String(a.main_ai), ...backupsOf(a).map((b) => b.ai), ...(a.pictures && a.main_ai !== OPENROUTER ? [PAINTER] : [])].filter((ai) => ai !== "any");
const aiOf = (a: Row): ChosenAi => ({ level: isLevel(a.level) ? a.level : "standard", main: String(a.main_ai), model: String(a.main_model), effort: isEffort(a.main_effort) ? a.main_effort : "", backups: backupsOf(a), pictures: !!a.pictures });
const shownAi = (a: Row) => { const { level, main, model, effort, backups, pictures } = aiOf(a); return { level, mainAi: main, mainModel: model, mainEffort: effort, backups, pictures }; };

const MAX_NAME = 60;
const MAX_INSTRUCTIONS = 10_000;
const MAX_MEMBERS = 12;
const MAX_SKILLS = 10;
/** All of an agent's skills go along with every question to its AI, so together they stay short. */
const MAX_SKILL_TEXT = 40_000;
const MAX_RULES = 30;
/** The same for what only one agent keeps to. */
const MAX_OWN = 20;
/** Suggestions that wait for the user, in one team. */
const MAX_SUGGESTED = 10;
/** What each tool does goes along with every question to the AI, so an agent gets a few, not all. */
const MAX_AGENT_TOOLS = 20;

export const TEAM_TABLES = [
  ...ACCOUNT_TABLES,
  // A team thought up from a description: run_id is the work that does it, data its answer, team_id what the user made of it.
  // list_of: it thinks up the columns of a list for that team instead.
  `CREATE TABLE IF NOT EXISTS proposals (run_id INTEGER PRIMARY KEY, data TEXT, team_id INTEGER, list_of INTEGER)`,
  // Each change is a new version. A removed skill has no current version, and jobs that used it keep theirs.
  `CREATE TABLE IF NOT EXISTS skills (agent_id INTEGER NOT NULL, id INTEGER NOT NULL, version INTEGER NOT NULL, current INTEGER NOT NULL,
    title TEXT NOT NULL, text TEXT NOT NULL, made_at INTEGER NOT NULL, PRIMARY KEY (agent_id, id, version)) WITHOUT ROWID`,
  // code: what the home itself checks, for the rules it can. The text says the same to the agents.
  // status: used, replaced or removed, or asked: something the user said that may be a rule, and the user hasn't said yet.
  // declined: an agent suggested it and the user said no, so it isn't suggested again. source: who worded it, the user or
  // an agent. A rule is always the user's: an agent's words are used only after the user's yes.
  // agent_id is empty for a rule of the whole team. run_id, about: the work it was said in, and about what.
  `CREATE TABLE IF NOT EXISTS rules (team_id INTEGER NOT NULL, id INTEGER NOT NULL, agent_id INTEGER, text TEXT NOT NULL,
    source TEXT NOT NULL, status TEXT NOT NULL, replaces INTEGER, made_at INTEGER NOT NULL, code TEXT,
    run_id INTEGER, about TEXT NOT NULL DEFAULT '', said TEXT, PRIMARY KEY (team_id, id)) WITHOUT ROWID`,
  // What each computer can reach for each client in Ringkeeper Connect, as that computer last said. The choice of the client
  // in Connect is made and kept there: the home can't change it.
  `CREATE TABLE IF NOT EXISTS links (helper_id INTEGER NOT NULL, client_id INTEGER NOT NULL, link TEXT NOT NULL, told_at INTEGER NOT NULL,
    PRIMARY KEY (helper_id, client_id)) WITHOUT ROWID`,
  // The names of the tools the user ticked for an agent. They hang on the agent's number, so a copied agent has none.
  `CREATE TABLE IF NOT EXISTS agent_tools (agent_id INTEGER PRIMARY KEY, tools TEXT NOT NULL)`,
  // The same for what an agent may ask the user to change. Kept apart, so nothing ticked here is ever used without asking.
  `CREATE TABLE IF NOT EXISTS agent_asks (agent_id INTEGER PRIMARY KEY, tools TEXT NOT NULL)`,
  // Of those, the saves the user lets go in without a question. Apart from the others, and in no file.
  `CREATE TABLE IF NOT EXISTS agent_saves (agent_id INTEGER PRIMARY KEY, tools TEXT NOT NULL)`,
  // The only computers for an agent's jobs, or for one connection of a client. No row: any computer. A computer that was
  // removed stays in its row, so removing it never opens the work to the others.
  `CREATE TABLE IF NOT EXISTS ties (what TEXT NOT NULL, id INTEGER NOT NULL, connection TEXT NOT NULL, helpers TEXT NOT NULL,
    PRIMARY KEY (what, id, connection)) WITHOUT ROWID`,
  ...DOCUMENT_TABLES,
  ...LIST_TABLES,
  ...SCHEDULE_TABLES,
  ...START_TABLES,
];

/** Since version 7. */
export const RULES_FROM_WORK = ["ALTER TABLE rules ADD COLUMN run_id INTEGER", "ALTER TABLE rules ADD COLUMN about TEXT NOT NULL DEFAULT ''"];
/** Made after the columns are there. */
export const RULES_INDEX = "CREATE INDEX IF NOT EXISTS rules_learned ON rules (made_at) WHERE run_id IS NOT NULL";
const DAY = 86_400_000;

/** Something the user said while working with a team, that is a rule now, or may be one. */
/** Where a rule came from. said: the user's own words, if the rule is worded in another way. */
type From = { run: number; about: string; said?: string };

export interface Learned {
  id: number;
  team: { id: number; name: string };
  run: number;
  text: string;
  /** What the user really wrote, if the rule is worded in another way. */
  said: string;
  /** asked: the user hasn't said yet whether it is a rule. */
  state: "used" | "asked";
  /** Who keeps to it, or who it was said to while that is open. Empty: the whole team. */
  agent: { id: number; name: string } | null;
  about: string;
  at: number;
  /** An older rule about the same thing. */
  against: { id: number; text: string } | null;
  /** The home checks it itself. */
  code: boolean;
  /** An agent suggested it. */
  suggested: boolean;
  /** The work read from Google, so the text can hold something that must go again. */
  google: boolean;
}

/** One rule about where something may run. who: whose it is, in words. */
export interface Tie {
  who: string;
  helpers: number[];
}
/** As the page shows it. Null: any computer. */
export type TiedTo = { id: number; name: string; removed: boolean }[] | null;


/** What a job was given when it was made: skills with their version, rules, and notes and files. */
interface Gets {
  /** Not given, but what came of it: each result's number, and what became of it in the list. */
  inList?: Record<string, InList>;
  skills?: [id: number, version: number][];
  rules?: number[];
  /** What only this agent keeps to. Never on a checker's list. */
  lessons?: number[];
  /** For the lead: all there are to give, of which it sees only the beginning. */
  reads?: Listed[];
  tools?: string[];
  asks?: string[];
  /** Each result of this job is a picture. */
  picture?: true;
  /** Each result of this job is a row of this list. */
  list?: Filling;
  /** The lists its member may ask for rows. */
  looks?: number[];
  /** How many results it was to make, if it ended sooner because nothing more was found. */
  items?: number;
  /** Whether it can hold the client's data: from the client's tools, or from what was made with them. Jobs from before
   * there were lists don't say. */
  client?: boolean;
}

/** tools: what it looks up. asks: what it can only ask the user to change. */
type Kind = "tools" | "asks";
const TICKED = { tools: "agent_tools", asks: "agent_asks", saves: "agent_saves" } as const;

export interface ShownRule {
  id: number;
  text: string;
  madeAt: number;
  code: boolean;
  /** The work it was said in, and about what. */
  from: { run: number; about: string } | null;
}

export interface TeamPage extends TeamDocuments {
  lists: ListLine[];
  /** Members who read the web, and those who have the client's data. The lead tells both what to do in its own words. */
  mixed: { web: string[]; client: string[] } | null;
  id: number;
  name: string;
  client: { id: number; name: string };
  limits: Limits;
  agents: { id: number; name: string; role: string; version: number; instructions: string; mainAi: string; mainModel: string; mainEffort: Effort | ""; level: Level; backups: Backup[]; pictures: boolean; skills: string[];
    /** tools and asks: ticked one by one, or "web". accounts: ticked as a whole, less what is off. */
    tools: string[]; asks: string[]; /** Of the asks, those that go in without a question. */ saves: string[]; accounts: (Ticked & { name: string })[]; tied: TiedTo }[];
  /** Which AIs may work for this team. by: the agents the user chose it for. data: where it sends what it works with. */
  ais: { ai: string; connected: boolean; paid: boolean; on: boolean; by: string[]; data: string }[];
  /** AIs on the user's computers that never work for a client. Empty for the user's own team. */
  notHere: string[];
  /** When those words about the data were last checked. */
  dataChecked: string;
  /** What each level means for these AIs, and when that was last checked. */
  levels: { words: Record<Level, string>; checked: string };
  /** The models to choose from, by AI. */
  models: Record<string, Model[]>;
  /** The computers there are to choose from. */
  computers: { id: number; name: string }[];
  /** The client's connections, for all of its teams. */
  connections: { id: string; name: string; tied: TiedTo }[];
  /** What the client's connections are on each computer that has any, and all that can be ticked. */
  links: { computer: string; as: string; tools: number; changes: number; left: ToolLink["left"]; problem: string; note: string }[];
  offers: (ToolOffer & { on: string[] })[];
  /** code: the home checks it itself. */
  rules: ShownRule[];
  /** Rules for one member. */
  lessons: (ShownRule & { agent: { id: number; name: string } })[];
  /** What the user said that may be a rule. */
  asked: Learned[];
  writing: Writing;
  schedules: ShownSchedule[];
  starts: ShownStart[];
  /** The client's other teams, and which of them start after this one. */
  sisters: { id: number; name: string }[];
  following: { id: number; name: string; handOver: boolean; paused: boolean }[];
}

export interface AgentPage {
  id: number;
  name: string;
  role: string;
  version: number;
  instructions: string;
  mainAi: string;
  /** Empty: what its level says. */
  mainModel: string;
  mainEffort: Effort | "";
  level: Level;
  pictures: boolean;
  /** Who goes on when the main AI can't, in this order. */
  backups: Backup[];
  skills: { id: number; version: number; title: string; text: string }[];
}

type Sent = Record<string, unknown>;

/** Text from the user. A key in it is refused rather than hidden, so nobody relies on instructions with a hole in them. */
export function typed(v: unknown, what: string, max: number): string {
  const said = text(v, what, max);
  if (hideSecrets(said) !== said) throw new Problem(`${what} seems to hold a key or password. Take it out: an agent never needs one.`);
  return said;
}
/** Text from a computer: short, on one line and without keys. */
const told = (v: unknown, max: number) => hideSecrets(typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().slice(0, max);
const named = (v: unknown, what: string) => typed(typeof v === "string" ? v.replace(/\s+/g, " ") : v, what, MAX_NAME);
const same = (a: Value, b: string) => String(a).toLowerCase() === b.toLowerCase();

export class Teams {
  private readonly sql: Sql;
  private readonly now: () => number;
  readonly documents: Documents;
  readonly lists: Lists;
  readonly schedules: Schedules;
  readonly starts: Starts;
  readonly accounts: Accounts;

  constructor(sql: Sql, now: () => number) {
    this.sql = sql;
    this.now = now;
    this.documents = new Documents(sql, now);
    this.lists = new Lists(sql, now);
    this.schedules = new Schedules(sql, now);
    this.starts = new Starts(sql, now);
    this.accounts = new Accounts(sql);
  }

  /** The first team, so a new home can be used at once. */
  first(): void {
    this.sql("INSERT INTO clients (id, name, own) VALUES (1, ?, 1)", OWN);
    this.addTeam(1, "First team", true);
  }

  // ---------- What a job is given ----------

  /** Written on the job when it is made. The home sends nothing that isn't on this list. rulesOf: take the rules of that list. */
  listFor(teamId: number, agentId: number, reads: Listed[] = [], rulesOf?: Value, more: Pick<Gets, "picture" | "list" | "looks" | "client"> = {}): string {
    const tools = this.toGive(agentId), asks = this.tools(agentId, "asks");
    const gets: Gets = {
      skills: this.skills(agentId).map((s) => [Number(s.id), Number(s.version)]),
      rules: rulesOf === undefined ? this.rules(teamId).map((r) => Number(r.id)) : ((JSON.parse(String(rulesOf)) as Gets).rules ?? []),
      // A checker works from the team's rules alone.
      lessons: rulesOf === undefined ? this.lessons(teamId, agentId).map((r) => Number(r.id)) : [],
      reads, tools, asks, ...more, client: more.client === true || asks.length > 0 || tools.some((n) => n !== WEB) || reads.some((l) => this.clientNote(teamId, l)),
    };
    return JSON.stringify(gets);
  }

  /** The texts on a job's list. Asked for by the job's own team and agent, so another team's can't turn up. */
  given(teamId: number, agentId: number, list: Value): { skills: { title: string; text: string }[]; rules: string[]; lessons: string[] } {
    const gets = JSON.parse(String(list)) as Gets;
    const texts = (ids: number[] = [], agent: number | null) => ids.map((id) => String(this.sql("SELECT text FROM rules WHERE team_id = ? AND id = ? AND agent_id IS ?", teamId, id, agent)[0].text));
    return {
      skills: (gets.skills ?? []).map(([id, version]) => {
        const s = this.sql("SELECT title, text FROM skills WHERE agent_id = ? AND id = ? AND version = ?", agentId, id, version)[0];
        return { title: String(s.title), text: String(s.text) };
      }),
      rules: texts(gets.rules, null), lessons: texts(gets.lessons, agentId),
    };
  }

  // ---------- The client's data, which never goes to a member who reads the web ----------

  /** Whether a job had any of it. One from before, of which nothing was written down, counts if its team could have it. */
  hadClient(teamId: number, list: Value): boolean {
    const gets = JSON.parse(String(list)) as Gets;
    return gets.client ?? ((gets.tools ?? []).some((n) => n !== WEB) || !!gets.asks?.length || this.clientTools(teamId));
  }

  /** Whether any agent of this team has the client's tools, also one that was removed. */
  clientTools(team: number): boolean {
    return this.sql("SELECT DISTINCT id FROM agents WHERE team_id = ?", team).some((a) => this.usesClient(Number(a.id)));
  }

  private usesClient(agent: number): boolean {
    return this.tools(agent).some((n) => n !== WEB) || this.tools(agent, "asks").length > 0 || this.accounts.ticked(agent).length > 0;
  }

  readsWeb(agent: number): boolean {
    return this.tools(agent).includes(WEB);
  }

  /** Whether a note can hold it. What the user wrote or added is theirs to give to anyone. */
  clientNote(team: number, l: Listed): boolean {
    const d = this.documents.from(team, l);
    return !!d?.byAgent && (d.client ?? this.clientTools(d.team));
  }

  /** Whether the lead can see any in what the team keeps. */
  leadSees(team: number, reads: Listed[]): boolean {
    return this.lists.all(team).some((l) => l.client) || reads.some((l) => this.clientNote(team, l));
  }

  private mixed(team: number): TeamPage["mixed"] {
    const members = this.agents(team).filter((a) => a.role === "member"), web = members.filter((a) => this.readsWeb(Number(a.id))).map((a) => String(a.name));
    const client = this.agents(team).filter((a) => this.usesClient(Number(a.id))).map((a) => String(a.name));
    return web.length && (client.length || this.lists.all(team).some((l) => l.client)) ? { web, client } : null;
  }

  /** The list a job fills, and those it may ask. */
  filled(list: Value): Filling | undefined {
    return (JSON.parse(String(list)) as Gets).list;
  }

  looks(list: Value): number[] {
    return (JSON.parse(String(list)) as Gets).looks ?? [];
  }

  /** Whether a job makes pictures. */
  paints(list: Value): boolean {
    return (JSON.parse(String(list)) as Gets).picture === true;
  }

  /** The notes and files on a job's list. */
  reads(list: Value): Listed[] {
    return (JSON.parse(String(list)) as Gets).reads ?? [];
  }

  // ---------- Ringkeeper Connect ----------

  /** What an agent may look up, or ask the user to change: what was ticked by itself, and all that its ticked accounts let
   * it look up. One that was ticked for looking and may change something now is out, and the other way round. */
  tools(agentId: number, kind: Kind = "tools"): string[] {
    const one = this.alone(agentId, kind);
    if (one.includes(WEB)) return one;
    const client = this.clientOf(agentId);
    const known = new Map([...new Set(one.map(connectionOf))].map((c) => [c, this.accounts.actions(client, c)]));
    const still = one.filter((n) => known.get(connectionOf(n))?.[n] !== (kind === "tools" ? "change" : "look"));
    return kind === "asks" ? still : [...new Set([...still, ...this.accounts.looks(client, agentId)])].toSorted();
  }

  /** The same for a new job. Of a ticked account it gets what every computer with that account has. Otherwise one computer
   * that knows a newer action would be the only one that can do the job. */
  private toGive(agentId: number): string[] {
    const all = this.tools(agentId), by = new Set(this.accounts.ticked(agentId).map((t) => t.account));
    if (!by.size) return all;
    const client = this.clientOf(agentId), one = new Set(this.alone(agentId, "tools")), mine = this.tie("agent", agentId);
    const on = new Map([...by].map((account) => {
      const only = this.tie("connection", client, account);
      return [account, this.links(client).filter((l) => !l.link.problem && (!mine || mine.includes(l.helper)) && (!only || only.includes(l.helper)))
        .map((l) => new Set(l.link.tools.filter((t) => !t.changes && connectionOf(t.name) === account).map((t) => t.name))).filter((has) => has.size)] as const;
    }));
    return all.filter((n) => one.has(n) || (on.get(connectionOf(n)) ?? []).every((has) => has.has(n)));
  }

  /** For the lead: what a member can look things up in. */
  looksIn(agentId: number): string[] {
    const client = this.clientOf(agentId);
    const with_ = this.accounts.ticked(agentId).filter((t) => this.accounts.looks(client, agentId).some((n) => connectionOf(n) === t.account));
    const by = new Set(with_.map((t) => t.account));
    return [...with_.map((t) => this.accounts.name(client, t.account)), ...this.tools(agentId).filter((n) => !by.has(connectionOf(n)))];
  }

  private clientOf(agentId: number): number {
    return Number(this.sql("SELECT t.client_id FROM agents a JOIN teams t ON t.id = a.team_id WHERE a.id = ? LIMIT 1", agentId)[0]?.client_id ?? 0);
  }

  /** What the user ticked one by one, or "web". */
  private alone(agentId: number, kind: keyof typeof TICKED): string[] {
    const r = this.sql(`SELECT tools FROM ${TICKED[kind]} WHERE agent_id = ?`, agentId)[0];
    return r ? (JSON.parse(String(r.tools)) as string[]) : [];
  }

  /** Whether this change may go in without a question: the user ticked that, the agent may still ask for it, and what a
   * computer said last still has it among those that only write something down. helper: only what this computer said. */
  savesAlone(agentId: number, tool: string, helper?: number): boolean {
    if (!this.alone(agentId, "saves").includes(tool) || !this.tools(agentId, "asks").includes(tool)) return false;
    const has = this.links(this.clientOf(agentId)).filter((l) => helper === undefined || l.helper === helper).flatMap((l) => l.link.tools.filter((t) => t.name === tool));
    return has.length > 0 && has.every((t) => t.changes && t.saves);
  }

  /** What was on a job's list. */
  toolsListed(list: Value, kind: Kind = "tools"): string[] {
    return (JSON.parse(String(list)) as Gets)[kind] ?? [];
  }

  /** What a job may look up, or ask for: what was on its list from the start, less what the user has taken away since. */
  jobTools(agentId: number, list: Value, kind: Kind = "tools"): string[] {
    const listed = this.toolsListed(list, kind);
    if (!listed.length) return [];
    const now = this.tools(agentId, kind);
    return listed.filter((n) => now.includes(n));
  }

  // ---------- Tied to computers ----------

  private tie(what: "agent" | "connection", id: number, connection = ""): number[] | null {
    const r = this.sql("SELECT helpers FROM ties WHERE what = ? AND id = ? AND connection = ?", what, id, connection)[0];
    return r ? (JSON.parse(String(r.helpers)) as number[]) : null;
  }

  /** Every rule about where a job may run: its agent's own, and that of each connection it uses. It counts as it is now,
   * also for jobs given out before. */
  ties(agentId: number, name: string, client: number, tools: string[]): Tie[] {
    const mine = this.tie("agent", agentId);
    return [...(mine ? [{ who: name, helpers: mine }] : []), ...[...new Set(tools.map(connectionOf))].flatMap((c) => {
      const helpers = this.tie("connection", client, c);
      return helpers ? [{ who: this.connectionName(client, c), helpers }] : [];
    })];
  }

  private connectionName(client: number, id: string): string {
    return this.links(client).flatMap((l) => l.link.tools).find((t) => connectionOf(t.name) === id)?.from ?? id.replace(/[_-]+/g, " ");
  }

  private tiedTo(helpers: number[] | null): TiedTo {
    return helpers && helpers.map((id) => {
      const h = this.sql("SELECT name, status FROM helpers WHERE id = ?", id)[0];
      return { id, name: String(h.name), removed: h.status !== "paired" };
    });
  }

  private connections(client: number): TeamPage["connections"] {
    const all = new Set([...this.links(client).flatMap((l) => l.link.tools.map((t) => connectionOf(t.name))), ...this.sql("SELECT connection FROM ties WHERE what = 'connection' AND id = ?", client).map((r) => String(r.connection))]);
    return [...all].filter(Boolean).map((id) => ({ id, name: this.connectionName(client, id), tied: this.tiedTo(this.tie("connection", client, id)) }));
  }

  /** Ties an agent of this team, or a connection of its client, to computers. only: false lifts it. `before` is what the
   * page showed, so an old page can't open what was closed since. */
  private saveTie(sent: Sent): { id: number } {
    const team = this.team(sent.team);
    const client = Number(team.client_id);
    const agent = sent.connection === undefined ? Number(this.agent(Number(team.id), sent.agent).id) : null;
    const connection = agent === null ? String(sent.connection) : "";
    if (agent === null && !this.connections(client).some((c) => c.id === connection)) throw new Problem("That connection isn't there any more. Reload the page.");
    const [what, id] = agent === null ? (["connection", client] as const) : (["agent", agent] as const);
    const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((n): n is number => Number.isInteger(n)))].toSorted((a, b) => a - b) : null);
    const now = this.tie(what, id, connection);
    const want = sent.only === true ? (ids(sent.helpers) ?? []) : sent.only === false ? null : undefined;
    if (want === undefined) throw new Problem("Something went wrong on this page. Reload it and try again.");
    if (JSON.stringify(want) === JSON.stringify(now)) return { id };
    if (JSON.stringify(ids(sent.before)) !== JSON.stringify(now)) throw new Problem(CHANGED);
    if (want && !want.length) throw new Problem("Tick at least one computer, or choose any computer.");
    if (want?.some((h) => !this.sql("SELECT 1 FROM helpers WHERE id = ? AND status = 'paired' AND key_hash IS NOT NULL", h).length)) throw new Problem("One of these computers isn't there any more. Reload the page.");
    if (want) this.sql("INSERT OR REPLACE INTO ties (what, id, connection, helpers) VALUES (?, ?, ?, ?)", what, id, connection, JSON.stringify(want));
    else this.sql("DELETE FROM ties WHERE what = ? AND id = ? AND connection = ?", what, id, connection);
    return { id };
  }

  /** A list can be long, and every look for work and every page asks for it several times. So it is fetched once for each change. */
  private readonly known = new Map<string, { at: number; link: ToolLink }>();

  /** What a computer can reach for a client. */
  linkOf(helper: number, client: number): ToolLink | null {
    const at = this.sql("SELECT told_at FROM links WHERE helper_id = ? AND client_id = ?", helper, client)[0]?.told_at;
    if (at === undefined) return null;
    const key = `${helper}/${client}`;
    let known = this.known.get(key);
    if (known?.at !== Number(at)) {
      const [r] = this.sql("SELECT link FROM links WHERE helper_id = ? AND client_id = ?", helper, client);
      this.known.set(key, (known = { at: Number(at), link: JSON.parse(String(r.link)) as ToolLink }));
    }
    return known.link;
  }

  /** Keeps what a computer says it can reach, in place of what it said before. True if anything is different. */
  linksFrom(helper: number, sent: ToolReport | undefined): boolean {
    const all = Array.isArray(sent?.links) ? sent.links.slice(0, 100) : [];
    const clients = new Set(this.sql("SELECT id FROM clients WHERE removed = 0").map((c) => Number(c.id)));
    const count = (v: unknown) => (typeof v === "number" && v > 0 ? Math.floor(v) : 0);
    const now = new Map<number, string>();
    for (const l of all) {
      if (!l || typeof l !== "object" || !clients.has(l.client)) continue;
      const tools = (Array.isArray(l.tools) ? l.tools : []).filter((t) => t && typeof t.name === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(t.name)).slice(0, MAX_TOOLS_SHOWN)
        .map((t): ToolOffer => ({ name: t.name, from: told(t.from, 60), about: told(t.about, 200), ...(t.shared === true ? { shared: true as const } : {}), ...(t.changes === true ? { changes: true as const, ...(t.unsure === true ? { unsure: true as const } : {}), ...(t.saves === true ? { saves: true as const } : {}) } : {}), ...(t.google === true ? { google: true as const } : {}) }))
        // Google's are only for reading.
        .filter((t) => !(t.google && t.changes));
      const link: ToolLink = {
        client: l.client, as: told(l.as, 100), tools, left: { google: count(l.left?.google), web: count(l.left?.web), ...(count(l.left?.keys) ? { keys: count(l.left?.keys) } : {}) },
        problem: l.problem === "closed" || l.problem === "client" ? l.problem : "", note: told(l.note, 300),
      };
      now.set(l.client, JSON.stringify(link));
    }
    let changed = false;
    // Two changes never have the same time, so a kept list can't pass for a newer one.
    let at = this.now();
    for (const r of this.sql("SELECT client_id, link, told_at FROM links WHERE helper_id = ?", helper)) {
      const id = Number(r.client_id);
      at = Math.max(at, Number(r.told_at) + 1);
      if (now.get(id) === r.link) now.delete(id);
      else if (!now.has(id)) {
        this.sql("DELETE FROM links WHERE helper_id = ? AND client_id = ?", helper, id);
        this.known.delete(`${helper}/${id}`);
        changed = true;
      }
    }
    for (const [client, link] of now) {
      this.sql("INSERT OR REPLACE INTO links (helper_id, client_id, link, told_at) VALUES (?, ?, ?, ?)", helper, client, link, at);
      this.known.delete(`${helper}/${client}`);
      changed = true;
    }
    // Also when nothing changed: the home may be newer than what it knows.
    for (const l of all) if (l && typeof l === "object" && clients.has(l.client)) this.hear(l.client);
    return changed;
  }

  private hear(client: number): void {
    const links = this.links(client).map((l) => l.link);
    this.accounts.hear(client, links.filter((l) => !l.problem), links.every((l) => !l.problem && !l.note));
  }

  /** After an update of the home: what its computers said before. */
  hearAll(): void {
    for (const c of this.sql("SELECT DISTINCT client_id FROM links")) this.hear(Number(c.client_id));
  }

  /** Every computer's link to one client, with what is wrong there in words. */
  links(client: number): { helper: number; computer: string; link: ToolLink; problem: string }[] {
    return this.sql(`SELECT l.helper_id, h.name AS computer, c.name AS client FROM links l JOIN helpers h ON h.id = l.helper_id JOIN clients c ON c.id = l.client_id
      WHERE l.client_id = ? AND h.status = 'paired' ORDER BY h.id`, client).map((r) => {
      const link = this.linkOf(Number(r.helper_id), client)!;
      return { helper: Number(r.helper_id), computer: String(r.computer), link, problem: link.problem ? linkText(link.problem, String(r.client), String(r.computer)) : "" };
    });
  }

  /** What the home checks itself, of the rules on a job's list. */
  writing(teamId: number, list: Value): Writing {
    const ids = (JSON.parse(String(list)) as Gets).rules ?? [];
    const codes = ids.length ? this.sql("SELECT code FROM rules WHERE team_id = ? AND code IS NOT NULL AND id IN (SELECT value FROM json_each(?))", teamId, JSON.stringify(ids)) : [];
    return Object.assign({}, ...codes.map((r) => JSON.parse(String(r.code)) as Writing)) as Writing;
  }

  reviewer(teamId: number): Row | undefined {
    return this.sql("SELECT * FROM agents WHERE team_id = ? AND role = 'reviewer' AND current = 1", teamId)[0];
  }

  // ---------- What the pages show ----------

  ais(): string[] {
    const more = this.sql("SELECT ais FROM helpers WHERE status = 'paired' ORDER BY id").flatMap((h) => JSON.parse(String(h.ais)) as string[]);
    return [...new Set([...KNOWN_AIS, ...more])];
  }

  /** The models there are to choose from for each AI, from what the computers said. OpenRouter has too many to list. */
  models(): Record<string, Model[]> {
    const all: Record<string, Model[]> = { Claude: CLAUDE_MODELS.slice() };
    for (const h of this.sql("SELECT ais, models FROM helpers WHERE status = 'paired' ORDER BY id")) {
      const has = JSON.parse(String(h.ais)) as string[];
      for (const [ai, more] of Object.entries(JSON.parse(String(h.models)) as Record<string, Model[]>)) {
        if (ai === "Claude" || !has.includes(ai)) continue;
        all[ai] = [...(all[ai] ?? []), ...more.filter((m) => !all[ai]?.some((x) => x.id === m.id))];
      }
    }
    return all;
  }

  /** Empty: the AI's standard one. One that was chosen before stays right, whatever the computers have now. */
  private model(ai: string | null, sent: unknown, before: [unknown, unknown] | null): string {
    const model = String(sent ?? "").trim();
    if (!model || !ai || ai === "any") return "";
    if (before && ai === before[0] && model === before[1]) return model;
    if (ai === "OpenRouter") {
      if (!isModel(model) || !model.includes("/")) throw new Problem("Write the model's name as it is on openrouter.ai/models, such as maker/model.");
      if (model.startsWith("openrouter/")) throw new Problem(`${model} picks another model each time, so nobody can tell what it costs. Choose one model.`);
      return model;
    }
    if (!this.models()[ai]?.some((m) => m.id === model)) throw new Problem("Choose a model from the list.");
    return model;
  }

  teamPage(id: number): TeamPage | null {
    const t = this.sql("SELECT t.*, c.name AS client FROM teams t JOIN clients c ON c.id = t.client_id WHERE t.id = ? AND t.removed = 0", id)[0];
    if (!t) return null;
    const links = this.links(Number(t.client_id));
    return {
      links: links.map((l) => ({ computer: l.computer, as: l.link.as, tools: l.link.tools.filter((x) => !x.changes).length, changes: l.link.tools.filter((x) => x.changes).length, left: l.link.left, problem: l.problem, note: l.link.note })), offers: this.offered(Number(t.client_id), links),
      id, name: String(t.name), client: { id: Number(t.client_id), name: String(t.client) }, limits: limitsOf(t),
      agents: this.agents(id).map((a) => ({
        id: Number(a.id), name: String(a.name), role: String(a.role), version: Number(a.version), ...shownAi(a),
        instructions: String(a.instructions).slice(0, 300), skills: this.skills(Number(a.id)).map((s) => String(s.title)), tools: this.alone(Number(a.id), "tools"), asks: this.alone(Number(a.id), "asks"), saves: this.alone(Number(a.id), "saves"),
        accounts: this.accounts.ticked(Number(a.id)).map((x) => ({ ...x, name: this.accounts.name(Number(t.client_id), x.account) })), tied: this.tiedTo(this.tie("agent", Number(a.id))),
      })),
      ais: this.teamAis(id), notHere: this.isOwn(id) ? [] : this.connected().filter((ai) => OWN_ONLY.includes(ai)), dataChecked: DATA_CHECKED, levels: { words: levelWords(this.ais()), checked: LEVELS_CHECKED }, models: this.models(),
      // Only computers have a key. The home itself, which may be among them, does no job that is tied.
      computers: this.sql("SELECT id, name FROM helpers WHERE status = 'paired' AND key_hash IS NOT NULL ORDER BY id").map((h) => ({ id: Number(h.id), name: String(h.name) })),
      connections: this.connections(Number(t.client_id)),
      rules: this.rules(id).map(shownRule),
      lessons: this.agents(id).flatMap((a) => this.lessons(id, Number(a.id)).map((r) => ({ ...shownRule(r), agent: { id: Number(a.id), name: String(a.name) } }))),
      asked: this.shownLearned(this.sql("SELECT * FROM rules WHERE team_id = ? AND status = 'asked' ORDER BY id", id)),
      writing: this.writing(id, this.listFor(id, 0)), ...this.documents.lines(id), schedules: this.schedules.shown(id), starts: this.starts.shown(id), sisters: this.starts.sisters(id), following: this.starts.following(id), lists: this.lists.lines(id), mixed: this.mixed(id),
    };
  }

  /** A picture of this team's own, for the page. */
  pictureShown(teamId: number, id: number): string | null {
    return this.documents.picture(teamId, [teamId, id, ""]);
  }

  documentPage(teamId: number, id: number): DocumentPage | null {
    const t = this.sql("SELECT * FROM teams WHERE id = ? AND removed = 0", teamId)[0];
    return t ? this.documents.page(t, id) : null;
  }

  agentPage(teamId: number, agentId: number): AgentPage | null {
    const a = this.agents(teamId).find((x) => Number(x.id) === agentId);
    return a ? {
      id: agentId, name: String(a.name), role: String(a.role), version: Number(a.version), instructions: String(a.instructions), ...shownAi(a),
      skills: this.skills(agentId).map((s) => ({ id: Number(s.id), version: Number(s.version), title: String(s.title), text: String(s.text) })),
    } : null;
  }

  // ---------- What the user changes ----------

  /** Runs inside one transaction: a problem keeps everything as it was. */
  edit(what: string, sent: Sent): { id: number; /** Only for a new private link, and only this once. */ key?: string } {
    switch (what) {
      case "save-client": return this.saveClient(sent);
      case "remove-client": return this.removeClient(sent);
      case "add-team": return { id: this.addTeam(sent.client === undefined ? this.saveClient({ name: sent.newClient, own: sent.own }).id : Number(sent.client), named(sent.name, "The team's name"), sent.reviewer === true) };
      case "make-team": return this.makeTeam(sent);
      case "save-team": return this.saveTeam(sent);
      case "remove-team": return this.removeTeam(sent);
      case "save-agent": return this.saveAgent(sent);
      case "add-reviewer": return { id: this.addReviewer(Number(this.team(sent.team).id)) };
      case "remove-agent": return this.removeAgent(sent);
      case "copy-agent": return this.copyAgent(sent);
      case "save-skill": return this.saveSkill(sent);
      case "remove-skill": return this.removeSkill(sent);
      case "save-tools": return this.saveTools(sent);
      case "seen-actions": return this.seenActions(sent);
      case "save-tie": return this.saveTie(sent);
      case "save-rule": return this.saveRule(sent);
      case "remove-rule": return this.removeRule(sent);
      case "teach": return this.teach(sent);
      case "keep-rule": return this.keep(sent);
      case "undo-rule": return this.undo(sent);
      case "replace-rule": return this.replaceOld(sent);
      case "save-writing": return this.saveWriting(sent);
      case "save-schedule": return this.schedules.save(Number(this.team(sent.team).id), sent);
      case "pause-schedule": return this.schedules.pause(Number(this.team(sent.team).id), sent.id, sent.paused);
      case "remove-schedule": return this.schedules.remove(Number(this.team(sent.team).id), sent.id);
      case "save-start": return this.starts.save(Number(this.team(sent.team).id), sent);
      case "new-link": return this.starts.renew(Number(this.team(sent.team).id), sent.id);
      case "pause-start": return this.starts.pause(Number(this.team(sent.team).id), sent.id, sent.paused);
      case "remove-start": return this.starts.remove(Number(this.team(sent.team).id), sent.id);
      case "save-document": return this.documents.save(this.team(sent.team), sent);
      case "remove-document": return this.documents.remove(this.team(sent.team), sent.id);
      case "save-list": return this.saveList(sent);
      case "remove-list": return this.lists.remove(Number(this.team(sent.team).id), sent.id);
      case "save-row": return this.lists.saveRow(Number(this.team(sent.team).id), sent);
      case "check-row": return this.lists.checkRow(Number(this.team(sent.team).id), sent);
      case "remove-row": return this.lists.removeRow(Number(this.team(sent.team).id), sent);
      case "choose-value": return this.lists.chooseValue(Number(this.team(sent.team).id), sent);
      case "same-rows": return this.lists.answer(Number(this.team(sent.team).id), sent);
      case "share": return this.documents.share(this.team(sent.team), sent.id, this.team(sent.to));
      case "take-back": return this.documents.takeBack(this.team(sent.team), sent.id, sent.to);
      default: throw new Problem("Something went wrong on this page. Reload it and try again.");
    }
  }

  private saveList(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id), saved = this.lists.save(team, sent);
    if (sent.run !== undefined) this.sql("UPDATE proposals SET team_id = ? WHERE run_id = ? AND list_of = ? AND team_id IS NULL", team, Number(sent.run), team);
    return saved;
  }

  private saveClient(sent: Sent): { id: number } {
    const name = named(sent.name, "The client's name");
    const id = sent.id === undefined ? null : this.client(sent.id);
    const taken = this.sql("SELECT id, name FROM clients WHERE removed = 0").find((c) => same(c.name, name) && Number(c.id) !== id);
    if (taken) throw new Problem(`There is already a client called ${taken.name}.`);
    if (id === null) {
      const mine = sent.own === true ? this.sql("SELECT name FROM clients WHERE own = 1 AND removed = 0")[0] : undefined;
      if (mine) throw new Problem(`There is already a place for your own work: ${mine.name}.`);
      return { id: Number(this.sql("INSERT INTO clients (name, own) VALUES (?, ?) RETURNING id", name, sent.own === true ? 1 : 0)[0].id) };
    }
    this.sql("UPDATE clients SET name = ? WHERE id = ?", name, id);
    return { id };
  }

  private removeClient(sent: Sent): { id: number } {
    const id = this.client(sent.id);
    for (const t of this.sql("SELECT id FROM teams WHERE client_id = ? AND removed = 0", id)) this.removeTeam({ team: Number(t.id) });
    this.sql("DELETE FROM links WHERE client_id = ?", id);
    this.sql("DELETE FROM ties WHERE what = 'connection' AND id = ?", id);
    this.sql("DELETE FROM accounts WHERE client_id = ?", id);
    // Finished work, also of teams deleted before, still belongs to this client. So the client stays behind it, out of sight.
    if (this.sql("SELECT 1 FROM teams WHERE client_id = ? LIMIT 1", id).length) this.sql("UPDATE clients SET removed = 1 WHERE id = ?", id);
    else this.sql("DELETE FROM clients WHERE id = ?", id);
    return { id };
  }

  private addTeam(client: number, name: string, reviewer: boolean): number {
    this.client(client);
    this.freeTeamName(client, name, null);
    const id = Number(this.sql("INSERT INTO teams (client_id, name, limits) VALUES (?, ?, ?) RETURNING id", client, name, JSON.stringify(DEFAULT_LIMITS))[0].id);
    this.allowLikeOthers(id, client);
    this.allowBefore();
    this.addAgent(id, "Lead", "lead", LEAD);
    this.addAgent(id, "Mia", "member", MEMBER);
    if (reviewer) this.addReviewer(id);
    return id;
  }

  /** Makes a whole team from what the user looked over. Every part goes the same way as when it is typed on the team's page,
   * so the same limits and checks count. Its schedules wait until the user turns them on. */
  private makeTeam(sent: Sent): { id: number } {
    const p = sent.plan as Partial<TeamPlan> | undefined;
    if (!p || typeof p !== "object" || !p.lead || !Array.isArray(p.members)) throw new Problem("Something went wrong on this page. Reload it and try again.");
    if (!p.members.length) throw new Problem("A team needs at least one member besides the lead.");
    const client = sent.client === undefined ? this.saveClient({ name: sent.newClient, own: sent.own }).id : Number(sent.client);
    const team = this.addTeam(client, named(p.name, "The team's name"), !!p.reviewer);
    this.saveTeam({ ...p.limits, team, name: p.name });
    const [lead, mia] = ["lead", "member"].map((role) => this.agents(team).find((a) => a.role === role)!);
    const fill = (a: Row | null, to: PlannedAgent) => {
      const { id } = this.saveAgent({ team, name: to.name, instructions: to.instructions, ...(a ? { id: a.id, version: a.version } : {}) });
      for (const s of to.skills ?? []) this.saveSkill({ team, agent: id, title: s.title, text: s.text });
      return id;
    };
    // The names a new team starts with may be wanted for others.
    for (const a of this.agents(team)) this.sql("UPDATE agents SET name = ? WHERE id = ?", `\u0000${a.id}`, a.id);
    fill(lead, p.lead);
    p.members.forEach((m, i) => {
      const agent = fill(i ? null : mia, m);
      if (m.web === true) this.saveTools({ team, agent, before: {}, tools: [WEB] });
    });
    if (p.reviewer) fill(this.reviewer(team)!, p.reviewer);
    for (const s of p.schedules ?? []) {
      const { id } = this.schedules.save(team, { ...s.picked, request: s.request, tz: sent.tz });
      this.schedules.pause(team, id, true);
    }
    for (const l of p.lists ?? []) this.lists.save(team, { ...l, columns: l.columns.map((name) => ({ name })) });
    // The first version is what the user saved, not what every team starts with.
    this.sql("DELETE FROM agents WHERE team_id = ? AND current = 0", team);
    this.sql("UPDATE agents SET version = 1 WHERE team_id = ?", team);
    if (sent.run !== undefined) this.sql("UPDATE proposals SET team_id = ? WHERE run_id = ? AND team_id IS NULL", team, Number(sent.run));
    return { id: team };
  }

  /** This team as a file for someone else: no client, no connections, no rules, notes or files, and lists without their rows. */
  file(id: number): { name: string; text: string; plan: TeamPlan } | null {
    const t = this.sql("SELECT * FROM teams WHERE id = ? AND removed = 0", id)[0];
    if (!t) return null;
    const agents = this.agents(id);
    const of = (a: Row): PlannedAgent => ({ name: String(a.name), instructions: String(a.instructions), skills: this.skills(Number(a.id)).map((s) => ({ title: String(s.title), text: String(s.text) })) });
    const reviewer = agents.find((a) => a.role === "reviewer");
    const plan = withoutClients({
      name: String(t.name), about: "", lead: of(agents.find((a) => a.role === "lead")!),
      members: agents.filter((a) => a.role === "member").map((a) => ({ ...of(a), web: this.tools(Number(a.id)).includes(WEB) })),
      reviewer: reviewer ? of(reviewer) : null,
      schedules: this.schedules.shown(id).map((s) => {
        const { tz: _, ...picked } = s.picked;
        return { request: s.request, picked };
      }),
      limits: { ...limitsOf(t), alone: undefined }, lists: this.lists.plans(id), request: "",
    }, this.sql("SELECT name FROM clients").map((c) => String(c.name)).filter((n) => n !== OWN));
    return { name: `${plan.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "team"}.team.json`, text: planFile(plan), plan };
  }

  // ---------- A team from a description ----------

  /** The lead that thinks up a new team for this client. It stands on no page and has nothing: no notes, files, rules or
   * tools. The team it is in counts as removed from the start. */
  designer(client: unknown, how = DESIGNER, name = "New team"): Row {
    this.client(client);
    const team = this.sql("INSERT INTO teams (client_id, name, limits, removed) VALUES (?, ?, ?, 1) RETURNING *", Number(client), name, JSON.stringify({ jobs: 1, atOnce: 1, minutes: 20, waitingDays: 2, sendBacks: 0 }))[0];
    this.allowLikeOthers(Number(team.id), Number(client));
    this.addAgent(Number(team.id), "Lead", "lead", how);
    return team;
  }

  /** The same for the columns of a list of this team. */
  listDesigner(id: unknown): { designer: Row; team: number } {
    const team = this.team(id);
    return { designer: this.designer(team.client_id, LIST_DESIGNER, "New list"), team: Number(team.id) };
  }

  private addReviewer(team: number): number {
    const taken = this.agents(team);
    let name = "Rae";
    for (let i = 2; taken.some((a) => same(a.name, name)); i++) name = `Rae (${i})`;
    return this.addAgent(team, name, "reviewer", REVIEWER);
  }

  private saveTeam(sent: Sent): { id: number } {
    const team = this.team(sent.team);
    const name = named(sent.name, "The team's name");
    this.freeTeamName(Number(team.client_id), name, Number(team.id));
    // The client isn't changed here, on purpose: a team's work, notes and connections belong to one client for good.
    const limits: Limits = {
      jobs: whole(sent.jobs, "The most jobs", 1, 200),
      minutes: whole(sent.minutes, "The most minutes of work", 1, 1_440),
      atOnce: whole(sent.atOnce ?? limitsOf(team).atOnce, "The most jobs at the same time", 1, 10),
      sendBacks: whole(sent.sendBacks ?? limitsOf(team).sendBacks, "How often a result may be sent back", 0, 5),
      waitingDays: whole(sent.waitingDays, "The most days of waiting", 1, 30),
      ...((sent.alone === undefined ? limitsOf(team).alone : sent.alone === true) ? { alone: true } : {}),
    };
    this.sql("UPDATE teams SET name = ?, limits = ? WHERE id = ?", name, JSON.stringify(limits), team.id);
    if (sent.ais !== undefined) this.allow(team, sent.ais);
    return { id: Number(team.id) };
  }

  private allow(team: Row, sent: unknown): void {
    const all = this.teamAis(Number(team.id));
    const on = Array.isArray(sent) ? sent.map(String) : [];
    if (!on.every((ai) => all.some((x) => x.ai === ai))) throw new Problem("Choose the AIs from the list.");
    const lost = all.find((x) => x.by.length && !on.includes(x.ai));
    if (lost) throw new Problem(`${lost.by[0]} works with ${lost.ai}. Choose another AI there first.`);
    this.sql("UPDATE teams SET ais = ? WHERE id = ?", JSON.stringify(on), team.id);
  }

  private removeTeam(sent: Sent): { id: number } {
    const team = this.team(sent.team), id = Number(team.id);
    if (this.sql("SELECT 1 FROM runs WHERE team_id = ? AND status = 'working' LIMIT 1", id).length) throw new Problem(`${team.name} is still working. Stop its work first.`);
    this.sql("UPDATE teams SET removed = 1 WHERE id = ?", id);
    for (const l of this.lists.all(id)) this.lists.remove(id, l.id);
    this.documents.removeAll(team);
    this.documents.teamRemoved(id);
    this.schedules.teamRemoved(id);
    this.starts.teamRemoved(id);
    return { id };
  }

  private saveAgent(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const name = named(sent.name, "The name");
    const how = typed(sent.instructions, "What this agent does", MAX_INSTRUCTIONS);
    const before = sent.id === undefined ? null : this.agent(team, sent.id);
    const others = this.agents(team).filter((a) => a.id !== before?.id);
    if (others.some((a) => same(a.name, name))) throw new Problem(`There is already someone called ${name} in this team.`);
    const ai = this.chosenAi(sent, before);
    const not = this.isOwn(team) ? undefined : [ai.main, ...ai.backups.map((b) => b.ai)].find((x) => OWN_ONLY.includes(x));
    if (not) throw new Problem(`${not} may learn from what it gets, so it never works for a client. Choose another AI.`);
    if (!before) return { id: this.addAgent(team, name, "member", how, ai) };
    // The same again, for example because our answer was lost: nothing to do.
    if (before.name === name && before.instructions === how && JSON.stringify(ai) === JSON.stringify(aiOf(before))) return { id: Number(before.id) };
    if (Number(before.version) !== sent.version) throw new Problem(CHANGED);
    this.sql("UPDATE agents SET current = 0 WHERE id = ? AND version = ?", before.id, before.version);
    this.sql("INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai, main_model, main_effort, level, backups, pictures) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)",
      before.id, Number(before.version) + 1, team, name, before.role, how, ai.main, ai.model, ai.effort, ai.level, JSON.stringify(ai.backups), Number(ai.pictures));
    return { id: Number(before.id) };
  }

  /** Which AI does an agent's work, how well, and who goes on when it can't. Naming one here is the user's yes to it for this team. */
  private chosenAi(sent: Sent, before: Row | null): ChosenAi {
    const was = before && aiOf(before);
    const known = [...this.ais(), ...(was ? [was.main, ...was.backups.map((b) => b.ai)] : [])];
    const main = String(sent.mainAi ?? "any");
    const wanted = (Array.isArray(sent.backups) ? sent.backups : sent.backupAi ? [{ ai: sent.backupAi, model: sent.backupModel }] : []) as Partial<Backup>[];
    if (main !== "any" && !known.includes(main)) throw new Problem("Choose an AI from the list.");
    if (wanted.length && main === "any") throw new Problem("With any AI there is no backup to choose: another one can always go on.");
    if (wanted.length > MAX_BACKUPS) throw new Problem(`An agent can have at most ${MAX_BACKUPS} backups.`);
    const level = sent.level ?? was?.level ?? "standard";
    if (!isLevel(level)) throw new Problem("Choose a level from the list.");
    const effort = (v: unknown) => {
      if (v !== undefined && v !== "" && !isEffort(v)) throw new Problem("Choose how hard it thinks from the list.");
      return isEffort(v) ? v : "";
    };
    const backups = wanted.map((b): Backup => {
      const ai = String(b?.ai ?? "");
      if (!known.includes(ai)) throw new Problem("Choose an AI from the list.");
      const old = was?.backups.find((x) => x.ai === ai);
      return { ai, model: this.model(ai, b.model, old ? [ai, old.model] : null), effort: effort(b.effort) };
    });
    if (new Set([main, ...backups.map((b) => b.ai)]).size <= backups.length) throw new Problem("Each backup has to be another AI than the main one and the other backups.");
    return { level, main, model: this.model(main, sent.mainModel, was && [was.main, was.model]), effort: main === "any" ? "" : effort(sent.mainEffort), backups,
      // Only a member makes anything.
      pictures: (sent.pictures === undefined ? !!was?.pictures : sent.pictures === true) && (!before || before.role === "member") };
  }

  /** Which AIs an agent without a chosen one may use for this team. Until the user ticks them, those that cost nothing extra.
   * One that costs money for each question needs a yes: a tick, or for the user's own work the key they gave the home.
   * Choosing an AI for a member is a yes for the team too, and the form says so. */
  mayUse(team: number): (ai: string) => boolean {
    const [t] = this.sql("SELECT t.ais, t.removed, c.own FROM teams t JOIN clients c ON c.id = t.client_id WHERE t.id = ?", team);
    const list = t.ais === null ? null : (JSON.parse(String(t.ais)) as string[]);
    const keys = t.own || t.removed ? this.homeAis() : [];
    const named = this.agents(team).flatMap(namedBy);
    return (ai) => (!!t.own || !OWN_ONLY.includes(ai)) && (named.includes(ai) || (list ? list.includes(ai) : keys.includes(ai) || !NEEDS_YES.includes(ai)));
  }

  /** The AIs the user gave the home a key for. */
  private homeAis(): string[] {
    const own = JSON.parse(String(this.sql("SELECT value FROM settings WHERE key = 'own'")[0]?.value ?? "null"));
    return own ? JSON.parse(String(this.sql("SELECT ais FROM helpers WHERE id = ?", own.id)[0].ais)) : [];
  }

  /** Whether a team does the user's own work, and no client's. */
  isOwn(team: number): boolean {
    return Number(this.sql("SELECT c.own FROM teams t JOIN clients c ON c.id = t.client_id WHERE t.id = ?", team)[0].own) === 1;
  }

  /** The AIs of the computers and of the home itself. */
  connected(): string[] {
    return [...new Set(this.sql("SELECT ais FROM helpers WHERE status = 'paired' ORDER BY id").flatMap((h) => JSON.parse(String(h.ais)) as string[]))];
  }

  /** The AIs of one team for its page: what it may use, and who has one of their own. */
  private teamAis(team: number): TeamPage["ais"] {
    const may = this.mayUse(team), connected = this.connected();
    const named = this.agents(team).flatMap((a) => namedBy(a).map((ai) => ({ ai, name: String(a.name) })));
    const own = this.isOwn(team);
    return [...new Set([...this.ais(), ...named.map((n) => n.ai)])].filter((ai) => own || !OWN_ONLY.includes(ai)).map((ai) => ({ ai, connected: connected.includes(ai), paid: PAID.includes(ai), on: may(ai), by: [...new Set(named.filter((n) => n.ai === ai).map((n) => n.name))], data: dataUse(ai) }));
  }

  /** Another team for a client that has one already: it may use what the user allowed for that client before. An AI that
   * came since isn't among it, although it is connected now. */
  private allowLikeOthers(team: number, client: number): void {
    const others = this.sql("SELECT t.id FROM teams t JOIN clients c ON c.id = t.client_id WHERE c.id = ? AND c.own = 0 AND t.id <> ? AND t.removed = 0 AND t.ais IS NOT NULL", client, team).map((t) => this.mayUse(Number(t.id)));
    if (others.length) this.sql("UPDATE teams SET ais = ? WHERE id = ?", JSON.stringify(this.ais().filter((ai) => others.some((may) => may(ai)))), team);
  }

  /** For homes from before teams had such a list: a client's team goes on with what it could use, and nothing new is added
   * by itself. Something that costs money isn't assumed for a client.
   * paid: also keep what the user's own work used, for a home from before. */
  allowBefore(paid = false): void {
    const now = this.connected();
    if (!now.length) return;
    const free = now.filter((a) => !NEEDS_YES.includes(a));
    if (free.length) this.sql("UPDATE teams SET ais = ? WHERE ais IS NULL AND removed = 0 AND client_id IN (SELECT id FROM clients WHERE own = 0)", JSON.stringify(free));
    if (paid && now.some((a) => PAID.includes(a))) this.sql("UPDATE teams SET ais = ? WHERE ais IS NULL AND removed = 0", JSON.stringify(now));
  }

  private removeAgent(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const a = this.agent(team, sent.id);
    if (a.role === "lead") throw new Problem("A team needs its lead.");
    if (a.role === "member" && this.agents(team).filter((x) => x.role === "member").length <= 1) throw new Problem("A team needs at least one member besides the lead.");
    this.sql("UPDATE agents SET current = 0 WHERE id = ? AND version = ?", a.id, a.version);
    return { id: Number(a.id) };
  }

  /** Instructions and skills only. Everything else hangs on the old agent or the old team, so it can't come along. */
  private copyAgent(sent: Sent): { id: number } {
    const a = this.agent(Number(this.team(sent.team).id), sent.id);
    const to = Number(this.team(sent.to).id);
    const taken = this.agents(to);
    let name = String(a.name);
    for (let i = 2; taken.some((x) => same(x.name, name)); i++) name = `${String(a.name).slice(0, MAX_NAME - 5)} (${i})`;
    // A copied lead becomes a member. A reviewer stays one: made a member, it would be given work to do.
    const id = this.addAgent(to, name, a.role === "reviewer" ? "reviewer" : "member", String(a.instructions));
    this.skills(Number(a.id)).forEach((s, i) => this.addSkill(id, i + 1, 1, String(s.title), String(s.text)));
    return { id };
  }

  private saveSkill(sent: Sent): { id: number } {
    const agent = Number(this.agent(Number(this.team(sent.team).id), sent.agent).id);
    const title = named(sent.title, "The skill's name");
    const how = typed(sent.text, "The skill", MAX_INSTRUCTIONS);
    const all = this.skills(agent);
    const before = sent.id === undefined ? null : all.find((s) => s.id === sent.id);
    if (before === undefined) throw new Problem("That skill isn't here any more. Reload the page.");
    const others = all.filter((s) => s !== before);
    if (others.some((s) => same(s.title, title))) throw new Problem(`There is already a skill called ${title} here.`);
    if (others.length >= MAX_SKILLS) throw new Problem(`An agent can have at most ${MAX_SKILLS} skills.`);
    const long = others.reduce((n, s) => n + String(s.text).length, how.length);
    if (long > MAX_SKILL_TEXT) throw new Problem(`Together this agent's skills would be ${long} characters long, and at most ${MAX_SKILL_TEXT} fit. Shorten one.`);
    if (!before) {
      const id = Number(this.sql("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM skills WHERE agent_id = ?", agent)[0].id);
      this.addSkill(agent, id, 1, title, how);
      return { id };
    }
    if (before.title === title && before.text === how) return { id: Number(before.id) };
    if (Number(before.version) !== sent.version) throw new Problem(CHANGED);
    this.sql("UPDATE skills SET current = 0 WHERE agent_id = ? AND id = ? AND version = ?", agent, before.id, before.version);
    this.addSkill(agent, Number(before.id), Number(before.version) + 1, title, how);
    return { id: Number(before.id) };
  }

  private removeSkill(sent: Sent): { id: number } {
    const agent = Number(this.agent(Number(this.team(sent.team).id), sent.agent).id);
    this.sql("UPDATE skills SET current = 0 WHERE agent_id = ? AND id = ? AND current = 1", agent, Number(sent.id));
    return { id: Number(sent.id) };
  }

  /** What an agent may look up, and what it may ask the user to change, all of it. `before` is what the page showed, so an old page can't give back what was taken away. */
  private saveTools(sent: Sent): { id: number } {
    const team = this.team(sent.team);
    const a = this.agent(Number(team.id), sent.agent);
    const names = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((n): n is string => typeof n === "string"))].toSorted() : []);
    const both = (v: unknown): Record<Kind, string[]> => ({ tools: names((v as Sent | undefined)?.tools), asks: names((v as Sent | undefined)?.asks) });
    const id = Number(a.id), client = Number(team.client_id);
    const ticked = (v: unknown): Ticked[] => (Array.isArray(v) ? (v as Partial<Ticked>[]).filter((x) => x && typeof x.account === "string").map((x) => ({ account: x.account!, off: names(x.off) })).toSorted((x, y) => (x.account < y.account ? -1 : 1)) : []);
    const had = this.accounts.ticked(id);
    const saved = this.alone(id, "saves");
    const now = { tools: this.alone(id, "tools"), asks: this.alone(id, "asks"), accounts: had, saves: saved };
    // A page from before there were accounts, or saves without a question, says nothing about them, so they stay.
    const all = (v: unknown) => {
      const b = both(v), s = v as Sent | undefined;
      return { ...b, accounts: s?.accounts === undefined ? had : ticked(s.accounts), saves: s?.saves === undefined ? saved.filter((n) => v !== sent || b.asks.includes(n)) : names(s.saves) };
    };
    const want = all(sent);
    if (JSON.stringify(want) === JSON.stringify(now)) return { id: Number(a.id) };
    if (JSON.stringify(all(sent.before)) !== JSON.stringify(now)) throw new Problem(CHANGED);
    if (a.role === "reviewer" && want.tools.length + want.asks.length + want.accounts.length) throw new Problem("A reviewer judges what is written, so it can't look things up or ask for changes.");
    // A change belongs to a result, and the lead makes none.
    if (a.role === "lead" && want.asks.length) throw new Problem("The lead only gives out work, so it can't ask for changes. Tick these for a member.");
    if (want.tools.length + want.asks.length > MAX_AGENT_TOOLS) throw new Problem(`An agent can have at most ${MAX_AGENT_TOOLS} of these. What each one does goes along with every question to the AI.`);
    const web = want.tools.includes(WEB);
    // The lead sees what every member found, also in the client's tools.
    if (web && a.role === "lead") throw new Problem("The lead sees everything the team finds, so it can't read the web. Choose it for a member.");
    if (web && want.tools.length + want.asks.length + want.accounts.length > 1) throw new Problem(`${a.name} can read the web or use the client's tools, never both. A web page could talk an agent into giving away what it found in the client's tools. Use two members.`);
    const here = new Map(this.accounts.all(client).map((x) => [x.account, x.actions]));
    if (new Set(want.accounts.map((x) => x.account)).size !== want.accounts.length) throw new Problem(CHANGED);
    for (const x of want.accounts) {
      const before = had.find((h) => h.account === x.account);
      if ((!here.has(x.account) && !before) || x.off.some((n) => !here.get(x.account)?.[n] && !before?.off.includes(n))) throw new Problem("One of these isn't there any more. Reload the page.");
    }
    // Only what this team's own client has. One that is ticked already may stay while its computer is away.
    const there = offers(this.links(Number(team.client_id)));
    for (const kind of ["tools", "asks"] as const) {
      const known = new Set([...there.filter((o) => !!o.changes === (kind === "asks")).map((o) => o.name), ...now[kind], ...(kind === "tools" ? [WEB] : [])]);
      if (want[kind].some((n) => !known.has(n))) throw new Problem("One of these isn't there any more. Reload the page.");
      if (want[kind].length) this.sql(`INSERT OR REPLACE INTO ${TICKED[kind]} (agent_id, tools) VALUES (?, ?)`, a.id, JSON.stringify(want[kind]));
      else this.sql(`DELETE FROM ${TICKED[kind]} WHERE agent_id = ?`, a.id);
    }
    const may = new Set([...there.filter((o) => o.saves).map((o) => o.name), ...saved]);
    if (want.saves.some((n) => !may.has(n) || !want.asks.includes(n))) throw new Problem("Only a save can go in without asking you. Reload the page.");
    if (want.saves.length) this.sql("INSERT OR REPLACE INTO agent_saves (agent_id, tools) VALUES (?, ?)", a.id, JSON.stringify(want.saves));
    else this.sql("DELETE FROM agent_saves WHERE agent_id = ?", a.id);
    this.accounts.tick(id, want.accounts);
    return { id: Number(a.id) };
  }

  /** The user read what is new in an account. */
  private seenActions(sent: Sent): { id: number } {
    const client = this.client(sent.client);
    this.accounts.seen(client, String(sent.account), Array.isArray(sent.names) ? sent.names.map(String) : []);
    return { id: client };
  }

  accountNews(): AccountNews[] {
    return this.accounts.news();
  }

  /** What can be ticked, with what is known of an account whose computer is away. */
  private offered(client: number, links: ReturnType<Teams["links"]>): (ToolOffer & { on: string[] })[] {
    const now = offers(links), there = new Set(now.map((o) => o.name));
    return [...now, ...this.accounts.all(client).flatMap((a) => Object.entries(a.actions).filter(([n]) => !there.has(n)).map(([name, kind]) => ({ name, from: a.name, about: "", ...(kind === "change" ? { changes: true as const } : {}), on: [] })))];
  }

  /** A changed rule is a new one that replaces the old one, so a job can always show the rule it was given. */
  private saveRule(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const said = rule(sent.text);
    const old = sent.id === undefined ? undefined : this.sql("SELECT * FROM rules WHERE team_id = ? AND id = ? AND status IN ('used', 'asked')", team, Number(sent.id))[0];
    if (sent.id !== undefined && !old) throw new Problem(CHANGED);
    if (old?.code) throw new Problem("The home checks this rule itself. Change it under Writing rules.");
    const agent = sent.agent === undefined ? (old?.status === "used" ? (old.agent_id as number | null) : null) : this.keeper(team, sent.agent);
    const moved = old?.status === "used" && old.agent_id !== agent;
    const twin = this.kept(team, agent).find((r) => same(r.text, said));
    if (twin && (!old || (twin.id === old.id && twin.text === said))) return { id: Number(twin.id) };
    if (twin && old!.status === "used" && twin.id !== old!.id) throw new Problem(agent === null ? "This team already has that rule." : "This member already has that rule.");
    if (!old || old.status === "asked" || moved) this.room(team, agent);
    const from = old?.run_id == null ? null : { run: Number(old.run_id), about: String(old.about) };
    if (old?.status !== "asked") return { id: this.addRule(team, said, null, old ? Number(old.id) : null, agent, from) };
    this.close(team, Number(old.id));
    return { id: twin ? Number(twin.id) : this.addRule(team, said, null, null, agent, from) };
  }

  // ---------- What the user says while working with a team ----------

  /** A clear rule is used at once. Nothing is kept twice, and one that says the opposite takes the place of the older one.
   * Returns nothing if the team had it already. */
  learn(team: number, text: string, run: number, about: string, agent: number | null = null, source = "user"): { id: number; text: string } | null {
    const said = rule(text);
    const check = agent === null ? checkable(said) : null;
    if (check) {
      if (this.writing(team, this.listFor(team, 0))[check]) return null;
      return { id: this.addRule(team, WRITING[check], JSON.stringify({ [check]: true }), null, null, { run, about, said }), text: WRITING[check] };
    }
    const all = this.kept(team, agent);
    if (all.some((r) => sameRule(String(r.text), said))) return null;
    const old = all.find((r) => !r.code && opposite(String(r.text), said));
    if (!old) this.room(team, agent);
    return { id: this.addRule(team, said, null, old ? Number(old.id) : null, agent, { run, about }, source), text: said };
  }

  /** Whether another rule still fits. */
  hasRoom(team: number, agent: number | null = null): boolean {
    return this.kept(team, agent).filter((r) => !r.code).length < (agent === null ? MAX_RULES : MAX_OWN);
  }

  /** Something the user said that may be a rule. stored: the text as it is kept. agent: who it was said to. */
  askRule(team: number, text: string, stored: string, run: number, about: string, agent: number | null): void {
    if ([...this.kept(team, null), ...(agent === null ? [] : this.kept(team, agent)), ...this.sql("SELECT text FROM rules WHERE team_id = ? AND status = 'asked'", team)].some((r) => sameRule(String(r.text), text))) return;
    this.insertRule(team, stored, "asked", null, null, agent, { run, about });
  }

  /** What the lead suggests after a piece of work. Nothing uses it until the user says yes. One the user said no to isn't
   * suggested again. Returns how many are new. */
  suggest(team: number, run: number, lessons: Lesson[]): number {
    let added = 0;
    for (const l of lessons) {
      const agent = this.agents(team).find((a) => same(a.name, l.for) && a.role !== "reviewer");
      const known = this.sql("SELECT text FROM rules WHERE team_id = ? AND (status IN ('asked', 'declined') OR (status = 'used' AND (agent_id IS NULL OR agent_id IS ?)))", team, agent?.id ?? null);
      const open = Number(this.sql("SELECT COUNT(*) AS n FROM rules WHERE team_id = ? AND status = 'asked' AND source = 'agent'", team)[0].n);
      if (open >= MAX_SUGGESTED || known.some((r) => sameRule(String(r.text), l.text))) continue;
      this.insertRule(team, l.text, "asked", null, null, agent ? Number(agent.id) : null, { run, about: "lesson" }, "agent");
      added++;
    }
    return added;
  }

  /** What was learned in one piece of work, or lately in all of them, with what is still open. */
  learned(run?: number): Learned[] {
    if (run !== undefined) return this.shownLearned(this.sql("SELECT * FROM rules WHERE team_id = (SELECT team_id FROM runs WHERE id = ?) AND run_id = ? AND status IN ('used', 'asked') ORDER BY id DESC", run, run));
    const rows = this.sql("SELECT r.* FROM rules r JOIN teams t ON t.id = r.team_id AND t.removed = 0 WHERE r.run_id IS NOT NULL AND r.made_at > ? AND r.status IN ('used', 'asked') ORDER BY r.made_at DESC, r.id DESC LIMIT 20", this.now() - 7 * DAY);
    return this.shownLearned(rows.filter((r) => r.status === "asked" || Number(r.made_at) > this.now() - DAY / 24));
  }

  private shownLearned(rows: Row[]): Learned[] {
    return rows.map((r) => {
      const team = Number(r.team_id), agent = r.agent_id === null ? undefined : this.agents(team).find((a) => a.id === r.agent_id);
      const old = r.code !== null || r.replaces !== null || r.status !== "used" ? undefined : this.kept(team, r.agent_id as number | null).find((x) => !x.code && Number(x.id) < Number(r.id) && close(String(x.text), String(r.text)));
      return {
        id: Number(r.id), team: { id: team, name: String(this.sql("SELECT name FROM teams WHERE id = ?", team)[0].name) }, run: Number(r.run_id), text: String(r.text), said: String(r.said ?? ""), state: r.status as Learned["state"],
        agent: agent ? { id: Number(agent.id), name: String(agent.name) } : null, about: String(r.about), at: Number(r.made_at),
        against: old ? { id: Number(old.id), text: String(old.text) } : null, code: r.code !== null,
        suggested: r.source === "agent", google: this.sql("SELECT 1 FROM google WHERE run_id = ?", r.run_id).length > 0,
      };
    });
  }

  /** That work is deleted. What the team kept from it stays, without saying where it's from. What nobody answered goes too. */
  runDeleted(run: number): void {
    this.sql("DELETE FROM rules WHERE run_id = ? AND status = 'asked'", run);
    for (const t of ["rules", "documents"]) this.sql(`UPDATE ${t} SET run_id = NULL WHERE run_id = ?`, run);
    this.documents.runDeleted(run);
    this.lists.runDeleted(run);
  }

  /** The user writes down what should be the same next time, good or bad. */
  private teach(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id), run = Number(sent.run);
    if (!this.sql("SELECT 1 FROM runs WHERE id = ? AND team_id = ? AND status <> 'deleted'", run, team).length) throw new Problem(CHANGED);
    const agent = this.keeper(team, sent.agent ?? null);
    const said = rule(sent.text);
    return { id: this.learn(team, said, run, "work", agent)?.id ?? Number(this.kept(team, agent).find((r) => sameRule(String(r.text), said))?.id ?? 0) };
  }

  /** The user's answer to whether something is a rule. */
  private keep(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const r = this.sql("SELECT * FROM rules WHERE team_id = ? AND id = ? AND status = 'asked'", team, Number(sent.id))[0];
    if (!r) throw new Problem(ANSWERED);
    if (sent.keep !== true && r.source === "agent") this.sql("UPDATE rules SET status = 'declined' WHERE team_id = ? AND id = ?", team, r.id);
    else this.close(team, Number(r.id));
    if (sent.keep !== true) return { id: Number(r.id) };
    return { id: this.learn(team, String(r.text), Number(r.run_id), String(r.about), this.keeper(team, sent.agent ?? null), String(r.source))?.id ?? Number(r.id) };
  }

  /** Takes a learned rule back, and brings back the one it took the place of. */
  private undo(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const r = this.sql("SELECT * FROM rules WHERE team_id = ? AND id = ? AND status = 'used' AND run_id IS NOT NULL", team, Number(sent.id))[0];
    if (!r) throw new Problem(ANSWERED);
    this.close(team, Number(r.id));
    if (r.replaces !== null) this.sql("UPDATE rules SET status = 'used' WHERE team_id = ? AND id = ? AND status = 'replaced'", team, r.replaces);
    return { id: Number(r.id) };
  }

  /** The user says that the new rule takes the place of an older one about the same thing. */
  private replaceOld(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const find = (id: unknown) => this.sql("SELECT * FROM rules WHERE team_id = ? AND id = ? AND status = 'used' AND code IS NULL", team, Number(id))[0];
    const r = find(sent.id), old = find(sent.old);
    if (!r || !old || r.id === old.id || r.replaces !== null || r.agent_id !== old.agent_id) throw new Problem(ANSWERED);
    this.sql("UPDATE rules SET replaces = ? WHERE team_id = ? AND id = ?", old.id, team, r.id);
    this.sql("UPDATE rules SET status = 'replaced' WHERE team_id = ? AND id = ?", team, old.id);
    return { id: Number(r.id) };
  }

  private close(team: number, id: number): void {
    // What the user said no to isn't kept.
    this.sql("DELETE FROM rules WHERE team_id = ? AND id = ? AND status = 'asked'", team, id);
    this.sql("UPDATE rules SET status = 'removed' WHERE team_id = ? AND id = ? AND status = 'used'", team, id);
  }

  /** Who keeps to a rule: the whole team, or one of its agents. A checker works from the team's rules alone. */
  private keeper(team: number, agent: unknown): number | null {
    if (agent === null) return null;
    const a = this.agents(team).find((x) => x.id === agent);
    if (!a) throw new Problem("That member isn't in this team any more. Reload the page.");
    if (a.role === "reviewer") throw new Problem("A reviewer checks by the rules for the whole team, so make it a rule for everyone.");
    return Number(a.id);
  }

  private kept(team: number, agent: number | null): Row[] {
    return agent === null ? this.rules(team) : this.lessons(team, agent);
  }

  private room(team: number, agent: number | null): void {
    if (this.hasRoom(team, agent)) return;
    throw new Problem(agent === null ? `A team can have at most ${MAX_RULES} rules. Remove one first, or put two together.` : `One member can have at most ${MAX_OWN} rules of its own. Remove one first, or put two together.`);
  }

  /** The rules the home checks itself. Each is a rule like any other, so jobs list it and agents read it. */
  private saveWriting(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const length = whole(sent.length ?? 0, "The longest text", 0, 20_000);
    if (length && length < 50) throw new Problem("The longest text should be at least 50 characters, or 0 for no limit.");
    const words = [...new Map(String(sent.words ?? "").split(/[,\n]/).map((w) => w.replace(/\s+/g, " ").trim()).filter(Boolean).map((w) => [w.toLowerCase(), named(w, "A word")])).values()];
    if (words.length > 30) throw new Problem("At most 30 words or phrases fit.");
    const want: Record<keyof Writing, string | null> = {
      dashes: sent.dashes === true ? WRITING.dashes : null,
      quotes: sent.quotes === true ? WRITING.quotes : null,
      length: length ? `Keep the text of each result to at most ${length} characters.` : null,
      words: words.length ? `Don't use these words, except inside a quote: ${words.join(", ")}.` : null,
    };
    const values: Writing = { dashes: true, quotes: true, length, words };
    for (const [kind, said] of Object.entries(want) as [keyof Writing, string | null][]) {
      const code = said && JSON.stringify({ [kind]: values[kind] });
      const before = this.rules(team).find((r) => r.code && Object.hasOwn(JSON.parse(String(r.code)) as Writing, kind));
      if ((before?.code ?? null) === code) continue;
      if (said) this.addRule(team, said, code, before ? Number(before.id) : null);
      else this.sql("UPDATE rules SET status = 'removed' WHERE team_id = ? AND id = ?", team, before!.id);
    }
    return { id: team };
  }

  private addRule(team: number, said: string, code: string | null, replaces: number | null, agent: number | null = null, from: From | null = null, source = "user"): number {
    if (replaces !== null) this.sql("UPDATE rules SET status = 'replaced' WHERE team_id = ? AND id = ?", team, replaces);
    return this.insertRule(team, said, "used", code, replaces, agent, from, source);
  }

  private insertRule(team: number, said: string, status: string, code: string | null, replaces: number | null, agent: number | null, from: From | null, source = "user"): number {
    // Jobs name the rules they were given, so a number is never used again: only questions are ever deleted, and no job names those.
    const id = Number(this.sql("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM rules WHERE team_id = ?", team)[0].id);
    this.sql("INSERT INTO rules (team_id, id, agent_id, text, source, status, replaces, made_at, code, run_id, about, said) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      team, id, agent, said, source, status, replaces, this.now(), code, from?.run ?? null, from?.about ?? "", from?.said ?? null);
    return id;
  }

  private removeRule(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    this.sql("UPDATE rules SET status = 'removed' WHERE team_id = ? AND id = ? AND status = 'used'", team, Number(sent.id));
    return { id: Number(sent.id) };
  }

  // ---------- Inside ----------

  private client(id: unknown): number {
    if (typeof id !== "number" || !this.sql("SELECT 1 FROM clients WHERE id = ? AND removed = 0", id).length) throw new Problem("That client doesn't exist any more. Reload the page.");
    return id;
  }

  private team(id: unknown): Row {
    const t = typeof id === "number" ? this.sql("SELECT * FROM teams WHERE id = ? AND removed = 0", id)[0] : undefined;
    if (!t) throw new Problem("That team doesn't exist any more. Reload the page.");
    return t;
  }

  private freeTeamName(client: number, name: string, but: number | null): void {
    const taken = this.sql("SELECT id, name FROM teams WHERE client_id = ? AND removed = 0", client).some((t) => same(t.name, name) && Number(t.id) !== but);
    if (taken) throw new Problem(`This client already has a team called ${name}.`);
  }

  private agents(team: number): Row[] {
    return this.sql("SELECT * FROM agents WHERE team_id = ? AND current = 1 ORDER BY role, id", team);
  }

  private agent(team: number, id: unknown): Row {
    const a = this.agents(team).find((x) => x.id === id);
    if (!a) throw new Problem("That agent isn't in this team any more. Reload the page.");
    return a;
  }

  private addAgent(team: number, name: string, role: "lead" | "member" | "reviewer", how: string, ai: ChosenAi = ANY_AI): number {
    if (role === "reviewer" && this.reviewer(team)) throw new Problem("This team already has a reviewer.");
    if (role === "member" && this.agents(team).filter((a) => a.role === "member").length >= MAX_MEMBERS) throw new Problem(`A team can have at most ${MAX_MEMBERS} members besides the lead.`);
    // "any": whichever AI the helper has. An agent set to one AI waits for a computer that has it.
    return Number(this.sql(
      `INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai, main_model, main_effort, level, backups, pictures)
       SELECT COALESCE(MAX(id), 0) + 1, 1, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ? FROM agents RETURNING id`, team, name, role, how, ai.main, ai.model, ai.effort, ai.level, JSON.stringify(ai.backups), Number(ai.pictures))[0].id);
  }

  private skills(agent: number): Row[] {
    return this.sql("SELECT * FROM skills WHERE agent_id = ? AND current = 1 ORDER BY id", agent);
  }

  private addSkill(agent: number, id: number, version: number, title: string, how: string): void {
    this.sql("INSERT INTO skills (agent_id, id, version, current, title, text, made_at) VALUES (?, ?, ?, 1, ?, ?, ?)", agent, id, version, title, how, this.now());
  }

  /** The rules only one agent keeps to. */
  private lessons(team: number, agent: number): Row[] {
    return this.sql("SELECT * FROM rules WHERE team_id = ? AND agent_id = ? AND status = 'used' ORDER BY id", team, agent);
  }

  /** The rules for everyone in the team. */
  private rules(team: number): Row[] {
    return this.sql("SELECT * FROM rules WHERE team_id = ? AND agent_id IS NULL AND status = 'used' ORDER BY id", team);
  }
}

/** Everything that can be ticked, once each, with the computers that have it. */
function offers(links: ReturnType<Teams["links"]>): (ToolOffer & { on: string[] })[] {
  const all = new Map<string, ToolOffer & { on: string[] }>();
  for (const { computer, link } of links) for (const t of link.tools) {
    const known = all.get(t.name);
    if (known) {
      known.on.push(computer);
      if (!t.saves) delete known.saves;
    }
    else all.set(t.name, { ...t, on: [computer] });
  }
  return [...all.values()];
}

const ANSWERED = "This was already decided, maybe on another device. Reload the page.";
const WRITING = { dashes: "Don't use long dashes, except inside a quote.", quotes: "Use straight quotes, not curly ones. Never change what is inside a quote." };
const rule = (v: unknown) => typed(typeof v === "string" ? v.replace(/\s+/g, " ") : v, "The rule", MAX_RULE);
const shownRule = (r: Row): ShownRule => ({
  id: Number(r.id), text: String(r.text), madeAt: Number(r.made_at), code: r.code !== null, from: r.run_id === null ? null : { run: Number(r.run_id), about: String(r.about) },
});
const CHANGED = "This was changed in the meantime, maybe on another device. Reload the page, then make your change again.";
