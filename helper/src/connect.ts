// Reaches the user's tools through Ringkeeper Connect on this same computer. Connect holds the keys and does the work.
// Which of Connect's clients a team may reach is chosen on this computer and kept here (npm run helper -- link). Neither
// the home nor an AI can name one: every question carries the client from that choice, and every answer has to be for it.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { hideSecrets } from "../../home/src/shared/secrets.ts";
import { MAX_TOOLS_SHOWN, MAX_TOOLS_TOLD } from "../../home/src/shared/types.ts";
import type { Ending, Job, ToolLink, ToolReport } from "../../home/src/shared/types.ts";
import { NotionPages, heldAbout, heldFields } from "./notion.ts";
import { googles, holdsAddress, kindOf, opensAddresses, quietAddresses, reads } from "./reads.ts";
import { whoseIn, whoseNames } from "./match.ts";
import { onlyStores } from "./stored.ts";
import { NotReached, TOOL_NAME, ToolSays } from "./tools.ts";
import type { Tool } from "./tools.ts";

/** One client in the home, and which client that is in Connect on this computer. */
export interface Link {
  client: number;
  clientName: string;
  /** Connect's own id for it. It stays when the client is renamed there. */
  id: string;
  name: string;
}

/** Why Connect can't be used now, for the user on this computer. unsent: Connect surely never took the question. */
export class ConnectSays extends Error {
  readonly unsent: boolean;
  constructor(message: string, unsent = false) {
    super(message);
    this.unsent = unsent;
  }
}
/** The tools a job needs aren't here. The home gets the report, so it can choose another computer. */
export class NoTools extends Error {}

interface Found {
  name: string;
  from: string;
  about: string;
  shared: boolean;
  /** It can change something, so an AI only gets to ask for it. */
  changes: boolean;
  /** Its name says that it looks, but the rest doesn't bear that out. */
  unsure: boolean;
  /** It only writes something down for the user's own review, so the user may let it go in without being asked. */
  saves: boolean;
  /** One of Google's own tools. */
  google: boolean;
  input: Tool["input"];
  /** Fields that sound like an ID but also take an address: an AI gives an ID there. */
  quiet: string[];
}
interface Look {
  at: number;
  problem: ToolLink["problem"];
  /** The client's name in Connect now. */
  as: string;
  /** What Connect says doesn't work. */
  note: string;
  starting: boolean;
  tools: Found[];
  left: ToolLink["left"];
}
interface Result {
  content?: { type: string; text?: string; resource?: { text?: string } }[];
  isError?: boolean;
  _meta?: Record<string, unknown>;
}

const SEARCH = "ringkeeper_search_tools";
const CALL = "ringkeeper_call_tool";
const LIST = "ringkeeper_list_clients";
/** A tool of another client can take Connect 50 seconds to start. */
const LOOK_MS = 70_000;
const WHOSE_MS = 30_000;
const MAX_ANSWER = 8_000_000;
/** Connect may first ask on this computer's screen, for 2 minutes, and then waits 3 minutes for the tool. */
const CHANGE_MS = 6 * 60_000;
/** How long a list of tools is used before Connect is asked again. */
const FRESH_MS = 5 * 60_000;

/** Where Connect keeps its files. The same rule as in ringkeeper-connect, packages/gateway/src/runtime.ts. */
export function connectFolder(env: NodeJS.ProcessEnv = process.env): string {
  if (env.RINGKEEPER_DATA_DIR) return env.RINGKEEPER_DATA_DIR;
  if (process.platform === "win32") return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Ringkeeper Connect");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Ringkeeper Connect");
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "Ringkeeper Connect");
}

/** Where its own installer puts it. */
function connectProgram(env: NodeJS.ProcessEnv): string {
  if (process.platform === "win32") return join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Programs", "ringkeeper-connect", "Ringkeeper Connect.exe");
  return process.platform === "darwin" ? "/Applications/Ringkeeper Connect.app" : "";
}

export type ConnectIs = "open" | "closed" | "missing";
/** Whether Connect is on this computer, and running. It asks Connect for nothing. */
export async function connectIs(env: NodeJS.ProcessEnv = process.env): Promise<ConnectIs> {
  const folder = connectFolder(env);
  try {
    const { port } = JSON.parse(readFileSync(join(folder, "runtime.json"), "utf8")) as { port?: unknown };
    if (typeof port === "number") {
      const who = (await (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3_000), redirect: "error" })).json()) as { app?: unknown };
      if (who.app === "ringkeeper-connect") return "open";
    }
  } catch {
    // It isn't running, or was never here.
  }
  const program = env.RINGKEEPER_DATA_DIR ? "" : connectProgram(env);
  return existsSync(folder) || (program && existsSync(program)) ? "closed" : "missing";
}

const texts = (r: Result) => (r.content ?? []).map((c) => c.text ?? "");
const plain = (s: string, max: number) => hideSecrets(s).replace(/\s+/g, " ").trim().slice(0, max);

export class Connect {
  private readonly links: () => Link[];
  private readonly folder: string;
  private readonly say: (line: string) => void;
  private open: { url: string; key: string; session: string; version: string } | null = null;
  private opening: Promise<NonNullable<Connect["open"]>> | null = null;
  private asked = 0;
  private readonly looks = new Map<string, Look>();
  /** Which of Notion's pages each job may open. What a search found counts for all of the job, until a restart. */
  private readonly pages = new WeakMap<object, NotionPages>();

  constructor(links: () => Link[], folder = connectFolder(), say: (line: string) => void = () => {}) {
    this.links = links;
    this.folder = folder;
    this.say = say;
  }

  /** Connect's key on this computer. It opens every client, so it must never come out. */
  hide(): string[] {
    return this.open ? [this.open.key] : [];
  }

  /** Connect's own list of its clients, for the user's eyes on this computer. */
  async clients(): Promise<string> {
    const r = await this.ask(LIST, {}, AbortSignal.timeout(LOOK_MS));
    // What comes after the first empty line is for AIs.
    return texts(r).join("\n").split("\n\n")[0];
  }

  /** The client with exactly this name in Connect. */
  async find(name: string): Promise<{ id: string; name: string }> {
    const r = await this.ask(SEARCH, { client: name }, AbortSignal.timeout(LOOK_MS));
    const id = r._meta?.["ringkeeper/client"];
    const as = labelOf(r)?.client;
    if (r.isError || typeof id !== "string" || !as) throw new ConnectSays(plain(texts(r).join(" "), 500) || "Ringkeeper Connect didn't say which client that is.");
    return { id, name: as };
  }

  /** Whose accounts a client in Connect has, by their own names, so that a wrong match is easy to spot. It asks each service
   * one thing that only looks. The answer is for the user on this computer and never goes to the home or an AI. */
  async whose(name: string): Promise<{ account: string; names: string[] }[]> {
    const r = await this.ask(SEARCH, { client: name }, AbortSignal.timeout(LOOK_MS));
    const id = r._meta?.["ringkeeper/client"], as = labelOf(r)?.client;
    if (r.isError || typeof id !== "string" || !as) throw new ConnectSays(plain(texts(r).join(" "), 500) || "Ringkeeper Connect didn't say which client that is.");
    const l: Look = { at: 0, problem: "", as, note: "", starting: false, tools: [], left: { google: 0, web: 0 } };
    readList(l, as, texts(r)[1] ?? "");
    const accounts = [...new Set(l.tools.filter((t) => !t.shared).map((t) => t.name.split("__")[0]))];
    return Promise.all(accounts.map(async (account) => {
      const mine = l.tools.filter((t) => t.name.split("__")[0] === account), tool = whoseIn(mine);
      const none = { account: mine[0].from, names: [] };
      if (!tool) return none;
      try {
        const said = await this.ask(CALL, { client: id, tool: tool.name, arguments: {} }, AbortSignal.timeout(WHOSE_MS));
        if (said.isError || said._meta?.["ringkeeper/client"] !== id || !labelOf(said)) return none;
        return { account: mine[0].from, names: whoseNames(texts(said).slice(1).join("\n")) };
      } catch {
        return none;
      }
    }));
  }

  /** What each client's teams could look up here, or ask to change. */
  async report(): Promise<ToolReport> {
    const links: ToolLink[] = [], all = this.links();
    const most = Math.min(MAX_TOOLS_SHOWN, Math.floor(MAX_TOOLS_TOLD / Math.max(1, all.length)));
    for (const link of all) {
      const l = await this.look(link, 0);
      links.push({
        // While something is starting, a tool that isn't there yet isn't gone.
        client: link.client, as: l.as, problem: l.problem, note: l.note || (l.starting ? "Some tools are still starting." : ""), left: l.left,
        tools: l.tools.toSorted((a, b) => Number(a.changes) - Number(b.changes)).slice(0, most).map((t) => ({ name: t.name, from: t.from, about: plain(t.about, 160), ...(t.shared ? { shared: true as const } : {}), ...(t.changes ? { changes: true as const, ...(t.unsure ? { unsure: true as const } : {}), ...(t.saves ? { saves: true as const } : {}) } : {}), ...(t.google ? { google: true as const } : {}) })),
      });
    }
    return { links };
  }

  /** These tools for this job, locked to its client. All of them, or NoTools: half of what it needs would be guesswork.
   * `asks`: those it may only ask the user for. They come without a way to use them. */
  async toolsFor(job: Pick<Job, "clientId" | "google"> & Partial<Pick<Job, "goal" | "title" | "instructions">>, names: string[], signal: AbortSignal, asks: string[] = []): Promise<Tool[]> {
    const link = this.links().find((l) => l.client === job.clientId);
    if (!link) throw new NoTools("No client in Ringkeeper Connect is chosen for this team's client on this computer.");
    let l = await this.look(link);
    // What the user ticked for looking things up is never something that changes, whatever Connect calls it now.
    const lacks = () => [...names.filter((n) => !l.tools.some((t) => t.name === n && !t.changes)), ...asks.filter((n) => !l.tools.some((t) => t.name === n && t.changes))];
    let missing = lacks();
    if (missing.length && !signal.aborted) {
      l = await this.look(link, 0);
      // The first start of a tool can take a while.
      for (let i = 0; i < 2 && l.starting && lacks().length && !signal.aborted; i++) l = await this.look(link, 0);
      missing = lacks();
    }
    if (missing.length) {
      throw new NoTools(l.problem === "closed" ? "Ringkeeper Connect isn't open on this computer. Open it here."
        : l.problem ? `${link.clientName} can't be reached in Ringkeeper Connect on this computer.` : `Ringkeeper Connect doesn't have this for ${link.clientName} now: ${missing.join(", ")}.${l.note ? ` ${l.note}` : ""}`);
    }
    // The home says until when anything of the job may be kept. Without that, nothing is read from Google.
    if (!job.google && l.tools.some((t) => t.google && names.includes(t.name))) throw new NoTools("Your home didn't say how long what is read from Google may be kept. Update your home.");
    const taken = new Set<string>();
    const pages = this.pages.get(job) ?? new NotionPages(job);
    this.pages.set(job, pages);
    return [...names, ...asks].map((n) => {
      const t = l.tools.find((x) => x.name === n)!;
      if (t.changes) return { name: shortName(t.name, taken), id: t.name, asks: true, about: `${t.from}: ${t.about}`, input: t.input, run: () => Promise.reject(new ToolSays("Only the user can allow this.")) };
      const action = actionOf(t.name);
      return { name: shortName(t.name, taken), id: t.name, about: `${t.from}: ${t.google ? "Google's own tool, unchanged. " : ""}${t.about}${heldAbout(action)}`, input: t.input, run: async (input, stop) => {
        if (holdsAddress(input, t.quiet)) throw new ToolSays("Give an ID there, not an address.");
        const said = await this.run(link, t.name, heldFields(action).length ? pages.allowed(action, input) : input, stop);
        pages.found(action, said);
        return said;
      } };
    });
  }

  /** The client and the tool come from here. What the AI wrote is only ever the tool's own fields. */
  private async run(link: Link, tool: string, input: Record<string, unknown>, signal: AbortSignal): Promise<string> {
    // Taken back or changed while the AI works: it ends at once.
    if (!this.links().some((l) => l.client === link.client && l.id === link.id)) throw new NotReached("This can't be looked up any more.");
    let r: Result;
    try {
      r = await this.ask(CALL, { client: link.id, tool, arguments: input }, signal);
    } catch (e) {
      if (e instanceof ConnectSays) this.say(e.message);
      throw new NotReached("This can't be looked up right now. Go on without it, and say what is missing.");
    }
    // Connect's own words can name other clients, so they stay on this computer. Only what is marked as this client's goes on.
    if (r._meta?.["ringkeeper/client"] !== link.id || !labelOf(r)) {
      this.say(`Ringkeeper Connect didn't run ${tool} for ${link.clientName}: ${plain(texts(r).join(" "), 300)}`);
      throw new NotReached("This can't be looked up right now. Go on without it, and say what is missing.");
    }
    const found = (r.content ?? []).slice(1).map((c) => c.text ?? c.resource?.text ?? "(Something that isn't text. It can't be shown yet.)").join("\n") || "Nothing.";
    if (r.isError) throw new ToolSays(found);
    return found;
  }

  /** Makes one change the user approved in the home, with exactly these details. It is sent once. Only what is surely not
   * sent, or surely refused, counts as not made: anything unclear may have gone through. */
  async change(client: number, tool: string, input: Record<string, unknown>): Promise<Omit<Ending, "change" | "report">> {
    const link = this.links().find((l) => l.client === client);
    if (!link) return { how: "closed", said: "" };
    const has = (l: Look) => l.tools.some((t) => t.name === tool && t.changes);
    if (!has(await this.look(link)) && !has(await this.look(link, 0))) return { how: "closed", said: "" };
    let r: Result;
    try {
      r = await this.ask(CALL, { client: link.id, tool, arguments: input }, AbortSignal.timeout(CHANGE_MS));
    } catch (e) {
      this.say(e instanceof ConnectSays ? e.message : "Ringkeeper Connect's answer couldn't be read.");
      return { how: e instanceof ConnectSays && e.unsent ? "closed" : "unsure", said: "" };
    }
    const all = texts(r);
    if (r._meta?.["ringkeeper/client"] !== link.id || !labelOf(r)) {
      // Connect's own words, which can name other clients, so they stay on this computer.
      this.say(`Ringkeeper Connect about ${tool} for ${link.clientName}: ${plain(all.join(" "), 500)}`);
      return { how: r.isError && notRun(all[0] ?? "") ? "refused" : "unsure", said: "" };
    }
    // What a service answers to a change can hold a new key.
    const said = hideSecrets(all.slice(1).join("\n"), this.hide());
    if (r.isError) return { how: UNCLEAR.test(said) ? "unsure" : "failed", said };
    const blocked = all.length === 2 ? blockedBy(all[1]) : null;
    if (blocked) this.say(`Ringkeeper Connect about ${tool} for ${link.clientName}: ${plain(all[1], 500)}`);
    return blocked ? { how: blocked, said: "" } : { how: "done", said };
  }

  private async look(link: Link, fresh = FRESH_MS): Promise<Look> {
    const before = this.looks.get(link.id);
    if (before && Date.now() - before.at < fresh) return before;
    const l: Look = { at: Date.now(), problem: "", as: link.name, note: "", starting: false, tools: [], left: { google: 0, web: 0 } };
    try {
      const r = await this.ask(SEARCH, { client: link.id }, AbortSignal.timeout(LOOK_MS));
      const as = labelOf(r)?.client;
      if (r.isError || r._meta?.["ringkeeper/client"] !== link.id || !as) {
        this.say(`Ringkeeper Connect doesn't let ${link.clientName} be used as "${link.name}": ${plain(texts(r).join(" "), 300)}`);
        l.problem = "client";
      } else readList(l, as, texts(r)[1] ?? "");
    } catch (e) {
      // Also an answer that isn't readable, for example from a newer Connect.
      this.say(e instanceof ConnectSays ? e.message : "Ringkeeper Connect's answer couldn't be read. Update the helper and Connect.");
      l.problem = "closed";
    }
    if (l.problem || l.starting) this.looks.delete(link.id);
    else this.looks.set(link.id, l);
    return l;
  }

  /** One question to Connect. It is sent a second time only if Connect clearly never took the first one. */
  private async ask(tool: string, input: object, signal: AbortSignal): Promise<Result> {
    for (let again = false; ; again = true) {
      const o = this.open ?? (await (this.opening ??= this.connect().finally(() => (this.opening = null))));
      let r: { status: number; message: Record<string, any> | null };
      try {
        r = await post(o, { jsonrpc: "2.0", id: ++this.asked, method: "tools/call", params: { name: tool, arguments: input } }, signal);
      } catch (e) {
        if (this.open === o) this.open = null;
        const cause = (e as { cause?: { code?: string } }).cause?.code;
        if (cause === "ECONNREFUSED" && !again) continue;
        throw new ConnectSays(signal.aborted ? "Ringkeeper Connect took too long to answer." : CLOSED, cause === "ECONNREFUSED");
      }
      // It was started again since, so it doesn't know this conversation, and didn't look at the question.
      if ([400, 401, 404].includes(r.status)) {
        if (this.open === o) this.open = null;
        if (!again) continue;
        throw new ConnectSays("Ringkeeper Connect didn't let this helper in.", true);
      }
      const result = r.message?.result as Result | undefined;
      if (r.status !== 200 || !result || typeof result !== "object") throw new ConnectSays("Ringkeeper Connect didn't answer properly.");
      return result;
    }
  }

  private async connect(): Promise<NonNullable<Connect["open"]>> {
    let at: { version?: unknown; port?: unknown; token?: unknown };
    try {
      at = JSON.parse(readFileSync(join(this.folder, "runtime.json"), "utf8")) as typeof at;
    } catch {
      throw new ConnectSays(CLOSED, true);
    }
    const { port, token } = at;
    if (at.version !== 1 || typeof token !== "string" || typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65_535) throw new ConnectSays("This helper doesn't know this version of Ringkeeper Connect. Update both.", true);
    const here = `http://127.0.0.1:${port}`;
    const signal = AbortSignal.timeout(10_000);
    try {
      // The file can be left over, and another program can have the port now. It mustn't get the key.
      const who = (await (await fetch(`${here}/health`, { signal, redirect: "error" })).json()) as { app?: unknown };
      if (who.app !== "ringkeeper-connect") throw new Error("someone else");
      const o = { url: `${here}/mcp`, key: token, session: "", version: "" };
      const r = await post(o, { jsonrpc: "2.0", id: ++this.asked, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ringkeeper-agents", title: "Ringkeeper Agents", version: "1" } } }, signal);
      if (r.status !== 200 || !r.session) throw new Error("no session");
      o.session = r.session;
      o.version = String(r.message?.result?.protocolVersion ?? "");
      await post(o, { jsonrpc: "2.0", method: "notifications/initialized" }, signal);
      return (this.open = o);
    } catch {
      throw new ConnectSays(CLOSED, true);
    }
  }
}

const CLOSED = "Ringkeeper Connect isn't open on this computer. Open it, and the helper goes on by itself.";

/** Whether an error of Connect's own says that nothing was run. The words are from ringkeeper-connect,
 * packages/gateway/src/gateway.ts and which-client.ts at 724613e0140c88de7da78da87a7fd12f5a85601e. One it gives while the
 * tool was already asked begins with "Something went wrong", and says nothing about how it ended. */
const notRun = (said: string) => !said.startsWith("Something went wrong") && /\b(?:wasn't run|nothing was (?:run|changed|deleted)|has no tool called|no clients are set up yet)\b/i.test(said);

/** Connect says these two in an ordinary answer: an action the user never allows (never.ts), and one that needs a yes on
 * the user's Ringkeeper Board (board.ts, and grants.ts of the Board). */
function blockedBy(said: string): "refused" | "board" | null {
  if (/^Blocked: \S+ is on the never list for [^\n]*\. Nothing ran\. Only you can change that list\b/.test(said)) return "refused";
  if (/^Blocked: [\s\S]* Nothing ran\. Only the Approve button on the board page approves a write\b/.test(said)) return "board";
  if (/^Ringkeeper Connect (?:couldn't check this with your Ringkeeper Board \(|has no board id for )/.test(said) || /^[^\n]* is set to "Only what I approve on my Ringkeeper Board" in Ringkeeper Connect, but no board is set up there\b/.test(said)) return "refused";
  return null;
}

/** A tool's error that leaves open whether it did it. */
const UNCLEAR = /time[ds]?[ -]?out|took too long|\b50\d\b|gateway|unavailable|network|socket|connection|\bECONN|\breset\b|aborted|interrupted|internal (?:server )?error|try again|unknown/i;

/** An action's own name, without its connection. */
const actionOf = (name: string) => (name.indexOf("__") > 0 ? name.slice(name.indexOf("__") + 2) : name);

/** Whose answer it is, from the line Connect puts first: "[Client: Harbor · Airtable]". */
function labelOf(r: Result): { client: string } | null {
  const m = /^\[Client: ([^\n]+)\]/.exec(r.content?.[0]?.text ?? "");
  return m ? { client: m[1] } : null;
}

/** Connect answers with a line of words, the list, and more words. Inside the list a new line is never the first thing
 * before a closing bracket, except at its end. */
function readList(l: Look, as: string, said: string): void {
  l.as = as;
  const from = said.indexOf("\n[") + 1;
  if (!from) throw new Error("no list");
  const empty = said.startsWith("[]", from);
  const to = empty ? from + 2 : said.indexOf("\n]", from) + 2;
  const all = (JSON.parse(said.slice(from, to)) as { name?: unknown; description?: unknown; arguments?: unknown; annotations?: unknown; kind?: unknown }[]).filter((t) => typeof t.name === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(t.name));
  const rest = said.slice(to);
  l.starting = /\nStill starting /.test(rest);
  l.note = plain(/\nNot working right now[^:]*: ([^\n]*)/.exec(rest)?.[1] ?? "", 300);
  const tools = all.map((t) => {
    const name = String(t.name);
    const cut = name.indexOf("__");
    const id = cut > 0 ? name.slice(0, cut) : "";
    const about = typeof t.description === "string" ? t.description : "";
    // "[Harbor's Airtable, via Ringkeeper Connect] Lists the bases." The AI gets only "Airtable" and what it does.
    const label = /^\[([^\n]*?)(?:, via Ringkeeper Connect|(: Google's own tool), [^\]\n]*)\]\s?/.exec(about);
    const every = `, for every client (now ${as})`;
    const shared = !!label?.[1].endsWith(every);
    const own = label ? (shared ? label[1].slice(0, -every.length) : label[1].startsWith(`${as}'s `) ? label[1].slice(as.length + 3) : label[1]) : id;
    const input = (t.arguments && typeof t.arguments === "object" ? t.arguments : {}) as Record<string, unknown>;
    // How it is sorted goes by all it says. The AI gets the beginning.
    return { name, id, googles: !!label?.[2], action: actionOf(name), whole: about.slice(label?.[0].length ?? 0), from: plain(own, 60) || "Connect", about: hideSecrets(about.slice(label?.[0].length ?? 0)).slice(0, 2_000), shared, input, marks: t.annotations, connect: t.kind };
  });
  for (const id of new Set(tools.map((t) => t.id))) {
    const mine = tools.filter((t) => t.id === id);
    const google = googles(mine[0].from, id, mine.map((t) => t.about));
    for (const t of mine) {
      const says = { name: t.action, about: t.whole, input: t.input, marks: t.marks, connect: t.connect }, kind = kindOf(says);
      const changes = kind !== "look", held = changes ? [] : heldFields(t.action);
      // Of Google's only its own tools, and only to read: a change there could send or share something.
      const own = t.googles && !changes && !opensAddresses(t.input);
      if (kind === "never") l.left.keys = (l.left.keys ?? 0) + 1;
      else if (!own && (t.googles || google(`${t.action.replace(/_/g, " ")}. ${t.whole}`))) l.left.google++;
      else if (opensAddresses(t.input, held) && !onlyStores(says)) l.left.web++;
      else l.tools.push({ name: t.name, from: t.from, about: t.about, shared: t.shared, changes, unsure: changes && reads(t.action), saves: changes && !t.googles && onlyStores(says), google: own, input: shapeOf(t.input), quiet: changes ? [] : quietAddresses(t.input, held) });
    }
  }
}

/** Only what describes the fields. */
function shapeOf(v: Record<string, unknown>): Tool["input"] {
  const object = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined);
  const defs = object(v.$defs), older = object(v.definitions);
  return {
    properties: object(v.properties) ?? {}, required: Array.isArray(v.required) ? v.required.filter((r): r is string => typeof r === "string") : [],
    ...(defs ? { $defs: defs } : {}), ...(older ? { definitions: older } : {}),
  };
}

/** What the AI calls it: some of the names in Connect are too long for the programs. */
function shortName(name: string, taken: Set<string>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9_-]/g, "_").replace(/^[^a-z]+/, "") || "tool";
  let short = base.slice(0, 50);
  for (let i = 2; taken.has(short) || !TOOL_NAME.test(short); i++) short = `${base.slice(0, 45)}_${i}`;
  taken.add(short);
  return short;
}

/** Sends one message. The answer comes as plain JSON or as a short stream of events. */
async function post(o: NonNullable<Connect["open"]>, message: object, signal: AbortSignal) {
  const r = await fetch(o.url, {
    method: "POST", redirect: "error", signal, body: JSON.stringify(message),
    headers: {
      "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${o.key}`,
      ...(o.session ? { "Mcp-Session-Id": o.session } : {}), ...(o.version ? { "Mcp-Protocol-Version": o.version } : {}),
    },
  });
  let body = "";
  if (r.body) for await (const part of r.body.pipeThrough(new TextDecoderStream())) if ((body += part).length > MAX_ANSWER) throw new Error("too long");
  const id = (message as { id?: number }).id;
  const all = (r.headers.get("Content-Type") ?? "").includes("text/event-stream")
    ? body.split(/\r?\n\r?\n/).map((e) => e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n")).filter(Boolean)
    : r.ok && body ? [body] : [];
  const mine = all.map((t) => JSON.parse(t) as Record<string, any>).find((m) => id !== undefined && m.id === id) ?? null;
  return { status: r.status, session: r.headers.get("Mcp-Session-Id"), message: mine };
}
