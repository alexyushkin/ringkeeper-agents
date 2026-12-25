// The client's accounts in Ringkeeper Connect, such as its Airtable, as one tick for an agent. The tick covers everything
// there that only looks something up, less what the user switched off. What an account can do changes over time, so the
// home remembers what it knew: the user is told about what is new, and nothing that changes something comes with a tick.
import type { Row, Sql } from "./core.ts";
import type { ToolOffer } from "./shared/types.ts";

export const ACCOUNT_TABLES = [
  // actions: what is known of it, by name: "look" or "change". news: what the user hasn't been told yet.
  `CREATE TABLE IF NOT EXISTS accounts (client_id INTEGER NOT NULL, account TEXT NOT NULL, name TEXT NOT NULL, actions TEXT NOT NULL,
    news TEXT NOT NULL, PRIMARY KEY (client_id, account)) WITHOUT ROWID`,
  // off: what the user switched off in it, by name.
  `CREATE TABLE IF NOT EXISTS agent_accounts (agent_id INTEGER NOT NULL, account TEXT NOT NULL, off TEXT NOT NULL,
    PRIMARY KEY (agent_id, account)) WITHOUT ROWID`,
];

/** The connection a tool belongs to: "airtable" of "airtable__list_bases". */
export const connectionOf = (tool: string): string => tool.slice(0, Math.max(0, tool.indexOf("__")));

type Actions = Record<string, "look" | "change">;
/** new: it wasn't there before. stricter: it only looked, and may change something now. looser: the other way round. */
type News = Record<string, "new" | "stricter" | "looser">;

/** What an agent has of one account. */
export interface Ticked {
  account: string;
  off: string[];
}

export interface AccountNews {
  client: { id: number; name: string };
  account: string;
  name: string;
  /** By name: what looks something up, and comes with the tick. */
  looks: string[];
  /** What can change something. Nobody has it until the user switches it on. */
  changes: string[];
  stricter: string[];
  looser: string[];
  agents: { id: number; name: string; team: number }[];
}

const read = <T>(v: unknown) => JSON.parse(String(v)) as T;

export class Accounts {
  private readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
  }

  ticked(agentId: number): Ticked[] {
    return this.sql("SELECT account, off FROM agent_accounts WHERE agent_id = ? ORDER BY account", agentId).map((r) => ({ account: String(r.account), off: read<string[]>(r.off) }));
  }

  tick(agentId: number, want: Ticked[]): void {
    this.sql("DELETE FROM agent_accounts WHERE agent_id = ?", agentId);
    for (const w of want) this.sql("INSERT INTO agent_accounts (agent_id, account, off) VALUES (?, ?, ?)", agentId, w.account, JSON.stringify(w.off));
  }

  private row(client: number, account: string): Row | undefined {
    return this.sql("SELECT * FROM accounts WHERE client_id = ? AND account = ?", client, account)[0];
  }

  /** What is known of a client's account. Empty for one the home never heard of. */
  actions(client: number, account: string): Actions {
    const r = this.row(client, account);
    return r ? read<Actions>(r.actions) : {};
  }

  name(client: number, account: string): string {
    return String(this.row(client, account)?.name ?? account.replace(/[_-]+/g, " "));
  }

  all(client: number): { account: string; name: string; actions: Actions }[] {
    return this.sql("SELECT * FROM accounts WHERE client_id = ? ORDER BY account", client).map((r) => ({ account: String(r.account), name: String(r.name), actions: read<Actions>(r.actions) }));
  }

  /** What the ticked accounts let an agent look up now. */
  looks(client: number, agentId: number): string[] {
    return this.ticked(agentId).flatMap(({ account, off }) => {
      const out = new Set(off);
      return Object.entries(this.actions(client, account)).filter(([n, kind]) => kind === "look" && !out.has(n)).map(([n]) => n);
    }).toSorted();
  }

  /** What the computers say now, all of them together. whole: none of them has a problem or is still starting, so what isn't
   * in there is gone. */
  hear(client: number, links: { tools: ToolOffer[] }[], whole: boolean): void {
    const now = new Map<string, { name: string; actions: Actions }>();
    for (const t of links.flatMap((l) => l.tools)) {
      const account = connectionOf(t.name);
      if (!account) continue;
      const a = now.get(account) ?? { name: t.from, actions: {} };
      now.set(account, a);
      // Where two computers don't agree, the stricter one counts.
      if (a.actions[t.name] !== "change") a.actions[t.name] = t.changes ? "change" : "look";
    }
    for (const [account, { name, actions }] of now) {
      const r = this.row(client, account);
      const before = r ? read<Actions>(r.actions) : {};
      const all: Actions = whole ? actions : { ...before, ...actions };
      const news = r ? read<News>(r.news) : {};
      const agents = this.agents(client, account);
      if (r) for (const [n, kind] of Object.entries(actions)) {
        if (before[n] === kind) continue;
        if (agents.length) news[n] = !before[n] || news[n] === "new" ? "new" : kind === "change" ? "stricter" : "looser";
        // Until now it waited for the user's yes. That it doesn't any more is for the user to say.
        if (before[n] === "change") for (const a of agents) this.switchOff(a.id, account, n);
      }
      for (const n of Object.keys(news)) if (!all[n]) delete news[n];
      const next = [name, JSON.stringify(sorted(all)), JSON.stringify(sorted(news))];
      if (!r || next.some((v, i) => v !== [r.name, r.actions, r.news][i])) this.sql("INSERT OR REPLACE INTO accounts (client_id, account, name, actions, news) VALUES (?, ?, ?, ?, ?)", client, account, ...next);
    }
  }

  private switchOff(agentId: number, account: string, action: string): void {
    const r = this.sql("SELECT off FROM agent_accounts WHERE agent_id = ? AND account = ?", agentId, account)[0];
    if (r) this.sql("UPDATE agent_accounts SET off = ? WHERE agent_id = ? AND account = ?", JSON.stringify([...new Set([...read<string[]>(r.off), action])].toSorted()), agentId, account);
  }

  /** The agents of a client that use something of this account. */
  private agents(client: number, account: string): AccountNews["agents"] {
    return this.sql(`SELECT a.id, a.name, a.team_id FROM agents a JOIN teams t ON t.id = a.team_id WHERE t.client_id = ? AND t.removed = 0 AND a.current = 1 AND (
      EXISTS (SELECT 1 FROM agent_accounts x WHERE x.agent_id = a.id AND x.account = ?)
      OR EXISTS (SELECT 1 FROM agent_tools x, json_each(x.tools) j WHERE x.agent_id = a.id AND substr(j.value, 1, ?) = ?)
      OR EXISTS (SELECT 1 FROM agent_asks x, json_each(x.tools) j WHERE x.agent_id = a.id AND substr(j.value, 1, ?) = ?)) ORDER BY a.id`,
    client, account, account.length + 2, `${account}__`, account.length + 2, `${account}__`).map((a) => ({ id: Number(a.id), name: String(a.name), team: Number(a.team_id) }));
  }

  /** What the user should know, one for each account. */
  news(): AccountNews[] {
    return this.sql("SELECT x.*, c.name AS client FROM accounts x JOIN clients c ON c.id = x.client_id WHERE x.news <> '{}' ORDER BY x.client_id, x.account").flatMap((r) => {
      const agents = this.agents(Number(r.client_id), String(r.account));
      if (!agents.length) return [];
      const actions = read<Actions>(r.actions), news = Object.entries(read<News>(r.news));
      const of = (what: string, kind?: string) => news.filter(([n, w]) => w === what && (!kind || actions[n] === kind)).map(([n]) => n);
      return [{ client: { id: Number(r.client_id), name: String(r.client) }, account: String(r.account), name: String(r.name), looks: of("new", "look"), changes: of("new", "change"), stricter: of("stricter"), looser: of("looser"), agents }];
    });
  }

  /** The user saw these. What came since stays. */
  seen(client: number, account: string, names: string[]): void {
    const r = this.row(client, account);
    if (!r) return;
    const news = Object.fromEntries(Object.entries(read<News>(r.news)).filter(([n]) => !names.includes(n)));
    this.sql("UPDATE accounts SET news = ? WHERE client_id = ? AND account = ?", JSON.stringify(news), client, account);
  }
}

const sorted = <T>(o: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(o).toSorted(([a], [b]) => (a < b ? -1 : 1)));
