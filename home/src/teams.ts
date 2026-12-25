// Setting up clients, teams and agents: what the user changes on the pages, and what a job is given of it.
// Skills are stored under their agent and rules under their team, so there is no way to read one without naming its
// owner: docs/TABLES.md. A change never touches work already given out: a job keeps the versions it started with.
import type { Row, Sql, Value } from "./core.ts";
import { SCHEDULE_TABLES, Schedules } from "./schedules.ts";
import type { ShownSchedule } from "./schedules.ts";
import { DOCUMENT_TABLES, Documents } from "./documents.ts";
import type { DocumentPage, Listed, TeamDocuments } from "./documents.ts";
import { Problem, text, whole } from "./shared/check.ts";
import { hideSecrets } from "./shared/secrets.ts";
import { linkText } from "./shared/trouble.ts";
import { MAX_TOOLS_SHOWN, WEB } from "./shared/types.ts";
import type { Limits, ToolLink, ToolOffer, ToolReport } from "./shared/types.ts";
import type { Writing } from "./shared/writing.ts";

export const DEFAULT_LIMITS: Limits = { jobs: 20, atOnce: 2, minutes: 120, waitingDays: 7, sendBacks: 2 };
/** As stored. Limits stored before a new one was added get its default. */
export const limitsOf = (r: Row): Limits => ({ ...DEFAULT_LIMITS, ...(JSON.parse(String(r.limits)) as Partial<Limits>) });
export const LEAD = "You lead the team. Split the request into jobs, give them to the members, and give one final answer with sources.";
export const MEMBER = "You research. For each result, say what you found, link every source, and say what you checked and what you assumed.";
export const REVIEWER = "You check results made by someone else. Look whether each one does what the job asked, whether its sources fit what it says, and whether it keeps to the team's rules. Send back only what has to change.";
/** The AIs a helper can use. One that only an added computer has is offered too. */
const KNOWN_AIS = ["Claude", "Codex"];

const MAX_NAME = 60;
const MAX_INSTRUCTIONS = 10_000;
const MAX_MEMBERS = 12;
const MAX_SKILLS = 10;
/** All of an agent's skills go along with every question to its AI, so together they stay short. */
const MAX_SKILL_TEXT = 40_000;
const MAX_RULES = 30;
const MAX_RULE = 500;
/** What each tool does goes along with every question to the AI, so an agent gets a few, not all. */
const MAX_AGENT_TOOLS = 20;

export const TEAM_TABLES = [
  // Each change is a new version. A removed skill has no current version, and jobs that used it keep theirs.
  `CREATE TABLE IF NOT EXISTS skills (agent_id INTEGER NOT NULL, id INTEGER NOT NULL, version INTEGER NOT NULL, current INTEGER NOT NULL,
    title TEXT NOT NULL, text TEXT NOT NULL, made_at INTEGER NOT NULL, PRIMARY KEY (agent_id, id, version)) WITHOUT ROWID`,
  // code: what the home itself checks, for the rules it can. The text says the same to the agents.
  // status: used, replaced or removed. agent_id is empty for a rule of the whole team. Lessons (M4) use the same table.
  `CREATE TABLE IF NOT EXISTS rules (team_id INTEGER NOT NULL, id INTEGER NOT NULL, agent_id INTEGER, text TEXT NOT NULL,
    source TEXT NOT NULL, status TEXT NOT NULL, replaces INTEGER, made_at INTEGER NOT NULL, code TEXT, PRIMARY KEY (team_id, id)) WITHOUT ROWID`,
  // What each computer can reach for each client in Ringkeeper Connect, as that computer last said. The choice of the client
  // in Connect is made and kept there: the home can't change it.
  `CREATE TABLE IF NOT EXISTS links (helper_id INTEGER NOT NULL, client_id INTEGER NOT NULL, link TEXT NOT NULL, told_at INTEGER NOT NULL,
    PRIMARY KEY (helper_id, client_id)) WITHOUT ROWID`,
  // The names of the tools the user ticked for an agent. They hang on the agent's number, so a copied agent has none.
  `CREATE TABLE IF NOT EXISTS agent_tools (agent_id INTEGER PRIMARY KEY, tools TEXT NOT NULL)`,
  // The same for what an agent may ask the user to change. Kept apart, so nothing ticked here is ever used without asking.
  `CREATE TABLE IF NOT EXISTS agent_asks (agent_id INTEGER PRIMARY KEY, tools TEXT NOT NULL)`,
  // The only computers for an agent's jobs, or for one connection of a client. No row: any computer. A computer that was
  // removed stays in its row, so removing it never opens the work to the others.
  `CREATE TABLE IF NOT EXISTS ties (what TEXT NOT NULL, id INTEGER NOT NULL, connection TEXT NOT NULL, helpers TEXT NOT NULL,
    PRIMARY KEY (what, id, connection)) WITHOUT ROWID`,
  ...DOCUMENT_TABLES,
  ...SCHEDULE_TABLES,
];

/** One rule about where something may run. who: whose it is, in words. */
export interface Tie {
  who: string;
  helpers: number[];
}
/** As the page shows it. Null: any computer. */
export type TiedTo = { id: number; name: string; removed: boolean }[] | null;

/** "airtable__list_orders" belongs to the connection "airtable". */
export const connectionOf = (tool: string) => tool.slice(0, Math.max(0, tool.indexOf("__")));

/** What a job was given when it was made: skills with their version, rules, and notes and files. */
interface Gets {
  skills?: [id: number, version: number][];
  rules?: number[];
  /** For the lead: all there are to give, of which it sees only the beginning. */
  reads?: Listed[];
  tools?: string[];
  asks?: string[];
}

/** tools: what it looks up. asks: what it can only ask the user to change. */
type Kind = "tools" | "asks";
const TICKED = { tools: "agent_tools", asks: "agent_asks" } as const;

export interface TeamPage extends TeamDocuments {
  id: number;
  name: string;
  client: { id: number; name: string };
  limits: Limits;
  agents: { id: number; name: string; role: string; version: number; instructions: string; mainAi: string; backupAi: string | null; skills: string[]; tools: string[]; asks: string[]; tied: TiedTo }[];
  /** The computers there are to choose from. */
  computers: { id: number; name: string }[];
  /** The client's connections, for all of its teams. */
  connections: { id: string; name: string; tied: TiedTo }[];
  /** What the client's connections are on each computer that has any, and all that can be ticked. */
  links: { computer: string; as: string; tools: number; changes: number; left: ToolLink["left"]; problem: string; note: string }[];
  offers: (ToolOffer & { on: string[] })[];
  /** code: the home checks it itself. */
  rules: { id: number; text: string; madeAt: number; code: boolean }[];
  writing: Writing;
  schedules: ShownSchedule[];
}

export interface AgentPage {
  id: number;
  name: string;
  role: string;
  version: number;
  instructions: string;
  mainAi: string;
  backupAi: string | null;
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
  readonly schedules: Schedules;

  constructor(sql: Sql, now: () => number) {
    this.sql = sql;
    this.now = now;
    this.documents = new Documents(sql, now);
    this.schedules = new Schedules(sql, now);
  }

  /** The first team, so a new home can be used at once. */
  first(): void {
    this.sql("INSERT INTO clients (id, name, own) VALUES (1, 'My own work', 1)");
    this.addTeam(1, "First team", true);
  }

  // ---------- What a job is given ----------

  /** Written on the job when it is made. The home sends nothing that isn't on this list. rulesOf: take the rules of that list. */
  listFor(teamId: number, agentId: number, reads: Listed[] = [], rulesOf?: Value): string {
    const gets: Gets = {
      skills: this.skills(agentId).map((s) => [Number(s.id), Number(s.version)]),
      rules: rulesOf === undefined ? this.rules(teamId).map((r) => Number(r.id)) : ((JSON.parse(String(rulesOf)) as Gets).rules ?? []),
      reads, tools: this.tools(agentId), asks: this.tools(agentId, "asks"),
    };
    return JSON.stringify(gets);
  }

  /** The texts on a job's list. Asked for by the job's own team and agent, so another team's can't turn up. */
  given(teamId: number, agentId: number, list: Value): { skills: { title: string; text: string }[]; rules: string[] } {
    const gets = JSON.parse(String(list)) as Gets;
    return {
      skills: (gets.skills ?? []).map(([id, version]) => {
        const s = this.sql("SELECT title, text FROM skills WHERE agent_id = ? AND id = ? AND version = ?", agentId, id, version)[0];
        return { title: String(s.title), text: String(s.text) };
      }),
      rules: (gets.rules ?? []).map((id) => String(this.sql("SELECT text FROM rules WHERE team_id = ? AND id = ?", teamId, id)[0].text)),
    };
  }

  /** The notes and files on a job's list. */
  reads(list: Value): Listed[] {
    return (JSON.parse(String(list)) as Gets).reads ?? [];
  }

  // ---------- Ringkeeper Connect ----------

  /** What an agent may look up, or ask the user to change. */
  tools(agentId: number, kind: Kind = "tools"): string[] {
    const r = this.sql(`SELECT tools FROM ${TICKED[kind]} WHERE agent_id = ?`, agentId)[0];
    return r ? (JSON.parse(String(r.tools)) as string[]) : [];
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
    if (want?.some((h) => !this.sql("SELECT 1 FROM helpers WHERE id = ? AND status = 'paired'", h).length)) throw new Problem("One of these computers isn't there any more. Reload the page.");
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
    const clients = new Set(this.sql("SELECT id FROM clients").map((c) => Number(c.id)));
    const count = (v: unknown) => (typeof v === "number" && v > 0 ? Math.floor(v) : 0);
    const now = new Map<number, string>();
    for (const l of all) {
      if (!l || typeof l !== "object" || !clients.has(l.client)) continue;
      const tools = (Array.isArray(l.tools) ? l.tools : []).filter((t) => t && typeof t.name === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(t.name)).slice(0, MAX_TOOLS_SHOWN)
        .map((t): ToolOffer => ({ name: t.name, from: told(t.from, 60), about: told(t.about, 200), ...(t.shared === true ? { shared: true as const } : {}), ...(t.changes === true ? { changes: true as const } : {}), ...(t.google === true ? { google: true as const } : {}) }))
        // Google's are only for reading.
        .filter((t) => !(t.google && t.changes));
      const link: ToolLink = {
        client: l.client, as: told(l.as, 100), tools, left: { google: count(l.left?.google), web: count(l.left?.web) },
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
    return changed;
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

  teamPage(id: number): TeamPage | null {
    const t = this.sql("SELECT t.*, c.name AS client FROM teams t JOIN clients c ON c.id = t.client_id WHERE t.id = ? AND t.removed = 0", id)[0];
    if (!t) return null;
    const links = this.links(Number(t.client_id));
    return {
      links: links.map((l) => ({ computer: l.computer, as: l.link.as, tools: l.link.tools.filter((x) => !x.changes).length, changes: l.link.tools.filter((x) => x.changes).length, left: l.link.left, problem: l.problem, note: l.link.note })), offers: offers(links),
      id, name: String(t.name), client: { id: Number(t.client_id), name: String(t.client) }, limits: limitsOf(t),
      agents: this.agents(id).map((a) => ({
        id: Number(a.id), name: String(a.name), role: String(a.role), version: Number(a.version), mainAi: String(a.main_ai), backupAi: a.backup_ai as string | null,
        instructions: String(a.instructions).slice(0, 300), skills: this.skills(Number(a.id)).map((s) => String(s.title)), tools: this.tools(Number(a.id)), asks: this.tools(Number(a.id), "asks"), tied: this.tiedTo(this.tie("agent", Number(a.id))),
      })),
      computers: this.sql("SELECT id, name FROM helpers WHERE status = 'paired' ORDER BY id").map((h) => ({ id: Number(h.id), name: String(h.name) })),
      connections: this.connections(Number(t.client_id)),
      rules: this.rules(id).map((r) => ({ id: Number(r.id), text: String(r.text), madeAt: Number(r.made_at), code: r.code !== null })),
      writing: this.writing(id, this.listFor(id, 0)), ...this.documents.lines(id), schedules: this.schedules.shown(id),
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
      id: agentId, name: String(a.name), role: String(a.role), version: Number(a.version), instructions: String(a.instructions), mainAi: String(a.main_ai), backupAi: a.backup_ai as string | null,
      skills: this.skills(agentId).map((s) => ({ id: Number(s.id), version: Number(s.version), title: String(s.title), text: String(s.text) })),
    } : null;
  }

  // ---------- What the user changes ----------

  /** Runs inside one transaction: a problem keeps everything as it was. */
  edit(what: string, sent: Sent): { id: number } {
    switch (what) {
      case "save-client": return this.saveClient(sent);
      case "remove-client": return this.removeClient(sent);
      case "add-team": return { id: this.addTeam(sent.client === undefined ? this.saveClient({ name: sent.newClient }).id : Number(sent.client), named(sent.name, "The team's name"), sent.reviewer === true) };
      case "save-team": return this.saveTeam(sent);
      case "remove-team": return this.removeTeam(sent);
      case "save-agent": return this.saveAgent(sent);
      case "add-reviewer": return { id: this.addReviewer(Number(this.team(sent.team).id)) };
      case "remove-agent": return this.removeAgent(sent);
      case "copy-agent": return this.copyAgent(sent);
      case "save-skill": return this.saveSkill(sent);
      case "remove-skill": return this.removeSkill(sent);
      case "save-tools": return this.saveTools(sent);
      case "save-tie": return this.saveTie(sent);
      case "save-rule": return this.saveRule(sent);
      case "remove-rule": return this.removeRule(sent);
      case "save-writing": return this.saveWriting(sent);
      case "save-schedule": return this.schedules.save(Number(this.team(sent.team).id), sent);
      case "pause-schedule": return this.schedules.pause(Number(this.team(sent.team).id), sent.id, sent.paused);
      case "remove-schedule": return this.schedules.remove(Number(this.team(sent.team).id), sent.id);
      case "save-document": return this.documents.save(this.team(sent.team), sent);
      case "remove-document": return this.documents.remove(this.team(sent.team), sent.id);
      case "share": return this.documents.share(this.team(sent.team), sent.id, this.team(sent.to));
      case "take-back": return this.documents.takeBack(this.team(sent.team), sent.id, sent.to);
      default: throw new Problem("Something went wrong on this page. Reload it and try again.");
    }
  }

  private saveClient(sent: Sent): { id: number } {
    const name = named(sent.name, "The client's name");
    const id = sent.id === undefined ? null : this.client(sent.id);
    const taken = this.sql("SELECT id, name FROM clients").find((c) => same(c.name, name) && Number(c.id) !== id);
    if (taken) throw new Problem(`There is already a client called ${taken.name}.`);
    if (id === null) return { id: Number(this.sql("INSERT INTO clients (name) VALUES (?) RETURNING id", name)[0].id) };
    this.sql("UPDATE clients SET name = ? WHERE id = ?", name, id);
    return { id };
  }

  private removeClient(sent: Sent): { id: number } {
    const id = this.client(sent.id);
    if (Number(this.sql("SELECT own FROM clients WHERE id = ?", id)[0].own)) throw new Problem("Your own work can't be removed.");
    // Removed teams count too: their finished work still belongs to this client.
    if (this.sql("SELECT 1 FROM teams WHERE client_id = ? LIMIT 1", id).length) throw new Problem("This client has or had a team, so it stays with that team's work.");
    this.sql("DELETE FROM links WHERE client_id = ?", id);
    this.sql("DELETE FROM ties WHERE what = 'connection' AND id = ?", id);
    this.sql("DELETE FROM clients WHERE id = ?", id);
    return { id };
  }

  private addTeam(client: number, name: string, reviewer: boolean): number {
    this.client(client);
    this.freeTeamName(client, name, null);
    const id = Number(this.sql("INSERT INTO teams (client_id, name, limits) VALUES (?, ?, ?) RETURNING id", client, name, JSON.stringify(DEFAULT_LIMITS))[0].id);
    this.addAgent(id, "Lead", "lead", LEAD);
    this.addAgent(id, "Mia", "member", MEMBER);
    if (reviewer) this.addReviewer(id);
    return id;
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
    };
    this.sql("UPDATE teams SET name = ?, limits = ? WHERE id = ?", name, JSON.stringify(limits), team.id);
    return { id: Number(team.id) };
  }

  private removeTeam(sent: Sent): { id: number } {
    const id = Number(this.team(sent.team).id);
    if (this.sql("SELECT 1 FROM runs WHERE team_id = ? AND status = 'working' LIMIT 1", id).length) throw new Problem("This team is still working. Stop its work first.");
    this.sql("UPDATE teams SET removed = 1 WHERE id = ?", id);
    this.documents.teamRemoved(id);
    this.schedules.teamRemoved(id);
    return { id };
  }

  private saveAgent(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const name = named(sent.name, "The name");
    const how = typed(sent.instructions, "What this agent does", MAX_INSTRUCTIONS);
    const before = sent.id === undefined ? null : this.agent(team, sent.id);
    const others = this.agents(team).filter((a) => a.id !== before?.id);
    if (others.some((a) => same(a.name, name))) throw new Problem(`There is already someone called ${name} in this team.`);
    const known = ["any", ...this.ais(), ...(before ? [String(before.main_ai), String(before.backup_ai)] : [])];
    const main = String(sent.mainAi ?? "any");
    const backup = sent.backupAi ? String(sent.backupAi) : null;
    if (!known.includes(main) || (backup && !known.includes(backup))) throw new Problem("Choose an AI from the list.");
    if (backup && main === "any") throw new Problem("With any AI there is no backup to choose: another one can always go on.");
    if (backup === main) throw new Problem("The backup has to be another AI than the main one.");
    if (!before) return { id: this.addAgent(team, name, "member", how, main, backup) };
    // The same again, for example because our answer was lost: nothing to do.
    if (before.name === name && before.instructions === how && before.main_ai === main && before.backup_ai === backup) return { id: Number(before.id) };
    if (Number(before.version) !== sent.version) throw new Problem(CHANGED);
    this.sql("UPDATE agents SET current = 0 WHERE id = ? AND version = ?", before.id, before.version);
    this.sql("INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai, backup_ai) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)",
      before.id, Number(before.version) + 1, team, name, before.role, how, main, backup);
    return { id: Number(before.id) };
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
    const now = { tools: this.tools(Number(a.id)), asks: this.tools(Number(a.id), "asks") };
    const want = both(sent);
    if (JSON.stringify(want) === JSON.stringify(now)) return { id: Number(a.id) };
    if (JSON.stringify(both(sent.before)) !== JSON.stringify(now)) throw new Problem(CHANGED);
    if (a.role === "reviewer" && want.tools.length + want.asks.length) throw new Problem("A reviewer judges what is written, so it can't look things up or ask for changes.");
    // A change belongs to a result, and the lead makes none.
    if (a.role === "lead" && want.asks.length) throw new Problem("The lead only gives out work, so it can't ask for changes. Tick these for a member.");
    if (want.tools.length + want.asks.length > MAX_AGENT_TOOLS) throw new Problem(`An agent can have at most ${MAX_AGENT_TOOLS} of these. What each one does goes along with every question to the AI.`);
    const web = want.tools.includes(WEB);
    // The lead sees what every member found, also in the client's tools.
    if (web && a.role === "lead") throw new Problem("The lead sees everything the team finds, so it can't read the web. Choose it for a member.");
    if (web && want.tools.length + want.asks.length > 1) throw new Problem(`${a.name} can read the web or use the client's tools, never both. A web page could talk an agent into giving away what it found in the client's tools. Use two members.`);
    // Only what this team's own client has. One that is ticked already may stay while its computer is away.
    const there = offers(this.links(Number(team.client_id)));
    for (const kind of ["tools", "asks"] as const) {
      const known = new Set([...there.filter((o) => !!o.changes === (kind === "asks")).map((o) => o.name), ...now[kind], ...(kind === "tools" ? [WEB] : [])]);
      if (want[kind].some((n) => !known.has(n))) throw new Problem("One of these isn't there any more. Reload the page.");
      if (want[kind].length) this.sql(`INSERT OR REPLACE INTO ${TICKED[kind]} (agent_id, tools) VALUES (?, ?)`, a.id, JSON.stringify(want[kind]));
      else this.sql(`DELETE FROM ${TICKED[kind]} WHERE agent_id = ?`, a.id);
    }
    return { id: Number(a.id) };
  }

  /** A changed rule is a new one that replaces the old one, so a job can always show the rule it was given. */
  private saveRule(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const said = typed(typeof sent.text === "string" ? sent.text.replace(/\s+/g, " ") : sent.text, "The rule", MAX_RULE);
    const all = this.rules(team);
    const twin = all.find((r) => same(r.text, said));
    if (twin && (sent.id === undefined || (twin.id === sent.id && twin.text === said))) return { id: Number(twin.id) };
    if (twin && twin.id !== sent.id) throw new Problem("This team already has that rule.");
    if (sent.id !== undefined && all.find((r) => r.id === sent.id)?.code) throw new Problem("The home checks this rule itself. Change it under Writing rules.");
    if (sent.id === undefined && all.filter((r) => !r.code).length >= MAX_RULES) throw new Problem(`A team can have at most ${MAX_RULES} rules. Remove one first, or put two together.`);
    if (sent.id !== undefined && !all.some((r) => r.id === sent.id)) throw new Problem(CHANGED);
    return { id: this.addRule(team, said, null, sent.id === undefined ? null : Number(sent.id)) };
  }

  /** The rules the home checks itself. Each is a rule like any other, so jobs list it and agents read it. */
  private saveWriting(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    const length = whole(sent.length ?? 0, "The longest text", 0, 20_000);
    if (length && length < 50) throw new Problem("The longest text should be at least 50 characters, or 0 for no limit.");
    const words = [...new Map(String(sent.words ?? "").split(/[,\n]/).map((w) => w.replace(/\s+/g, " ").trim()).filter(Boolean).map((w) => [w.toLowerCase(), named(w, "A word")])).values()];
    if (words.length > 30) throw new Problem("At most 30 words or phrases fit.");
    const want: Record<keyof Writing, string | null> = {
      dashes: sent.dashes === true ? "Don't use long dashes, except inside a quote." : null,
      quotes: sent.quotes === true ? "Use straight quotes, not curly ones. Never change what is inside a quote." : null,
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

  private addRule(team: number, said: string, code: string | null, replaces: number | null): number {
    if (replaces !== null) this.sql("UPDATE rules SET status = 'replaced' WHERE team_id = ? AND id = ?", team, replaces);
    const id = Number(this.sql("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM rules WHERE team_id = ?", team)[0].id);
    this.sql("INSERT INTO rules (team_id, id, text, source, status, replaces, made_at, code) VALUES (?, ?, ?, 'user', 'used', ?, ?, ?)", team, id, said, replaces, this.now(), code);
    return id;
  }

  private removeRule(sent: Sent): { id: number } {
    const team = Number(this.team(sent.team).id);
    this.sql("UPDATE rules SET status = 'removed' WHERE team_id = ? AND id = ? AND status = 'used'", team, Number(sent.id));
    return { id: Number(sent.id) };
  }

  // ---------- Inside ----------

  private client(id: unknown): number {
    if (typeof id !== "number" || !this.sql("SELECT 1 FROM clients WHERE id = ?", id).length) throw new Problem("That client doesn't exist any more. Reload the page.");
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

  private addAgent(team: number, name: string, role: "lead" | "member" | "reviewer", how: string, main = "any", backup: string | null = null): number {
    if (role === "reviewer" && this.reviewer(team)) throw new Problem("This team already has a reviewer.");
    if (role === "member" && this.agents(team).filter((a) => a.role === "member").length >= MAX_MEMBERS) throw new Problem(`A team can have at most ${MAX_MEMBERS} members besides the lead.`);
    // "any": whichever AI the helper has. An agent set to one AI waits for a computer that has it.
    return Number(this.sql(
      `INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai, backup_ai)
       SELECT COALESCE(MAX(id), 0) + 1, 1, ?, ?, ?, 1, ?, ?, ? FROM agents RETURNING id`, team, name, role, how, main, backup)[0].id);
  }

  private skills(agent: number): Row[] {
    return this.sql("SELECT * FROM skills WHERE agent_id = ? AND current = 1 ORDER BY id", agent);
  }

  private addSkill(agent: number, id: number, version: number, title: string, how: string): void {
    this.sql("INSERT INTO skills (agent_id, id, version, current, title, text, made_at) VALUES (?, ?, ?, 1, ?, ?, ?)", agent, id, version, title, how, this.now());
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
    if (known) known.on.push(computer);
    else all.set(t.name, { ...t, on: [computer] });
  }
  return [...all.values()];
}

const CHANGED = "This was changed in the meantime, maybe on another device. Reload the page, then make your change again.";
