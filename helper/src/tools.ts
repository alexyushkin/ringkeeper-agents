// The tools an AI gets for one job. The helper offers them on this computer only, for one question at a time, and it is
// the helper that decides and does the work: the AI only names a tool and says what it wants to know. It never sees where
// a tool gets its answer from, and there is no way to name a client.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { ToolSays, desk } from "../../home/src/shared/tool.ts";
import type { Note, Tool } from "../../home/src/shared/tool.ts";
import type { Job } from "../../home/src/shared/types.ts";

export { MAX_TOOL_TEXT, MAX_USES, NotReached, ToolSays, problemWith } from "../../home/src/shared/tool.ts";
export type { Note, Tool } from "../../home/src/shared/tool.ts";

/** What an AI's program is told, so it can reach them. */
export interface Offer {
  url: string;
  /** Made for one question, and worth nothing after it. */
  key: string;
  names: string[];
}

/** What the AI's programs call the whole of it. */
export const SERVICE = "job";
/** The setting the key travels in. On the command line other programs could read it. */
export const KEY_SETTING = "JOB_TOOLS_KEY";
const MAX_BODY = 200_000;
export const TOOL_NAME = /^[a-z][a-z0-9_-]{0,49}$/;

/** Only what is on the job's list and also exists on this computer. A reviewer judges what is written, so it gets none. */
export const toolsFor = (job: Job, here: Tool[]): Tool[] => (job.kind === "review" ? [] : here.filter((t) => job.tools?.includes(t.name)));

/** What each tool does goes along with every question to the AI. With more than this, it looks for the one it needs. */
export const MAX_TOOLS_LISTED = 20;
const FOUND_AT_ONCE = 8;
export const FIND = "find_action", USE = "use_action";

/** Many tools that look something up, as two: one that finds the right ones by words, and one that uses one by its name.
 * Nothing else changes: a name that isn't among them doesn't work, and its fields are checked as always. */
export function fewer(tools: Tool[]): Tool[] {
  const looks = tools.filter((t) => !t.asks && !t.web && !t.rows);
  if (looks.length <= MAX_TOOLS_LISTED) return tools;
  const from = [...new Set(looks.map((t) => t.about.split(":")[0]))].join(", ");
  const parts = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1).map((w) => w.replace(/(?:ies|es|s)$/, ""));
  const known = looks.map((t) => ({ t, name: new Set(parts(t.name)), about: new Set(parts(t.about)) }));
  const line = (t: Tool) => `${t.name}: ${t.about.slice(0, 400)}\nFields: ${JSON.stringify(t.input).slice(0, 4_000)}`;
  const find: Tool = {
    name: FIND, quiet: true, about: `Finds what you can look things up with. There are ${looks.length} actions, in: ${from}. Say in a few words what you need, such as "list orders". You get up to ${FOUND_AT_ONCE}, each with its name and its fields. Then use ${USE}.`,
    input: { properties: { words: { type: "string", description: "What you want to look up, in English" } }, required: ["words"] },
    run: async (input) => {
      const words = parts(String(input.words));
      const best = known.map((k) => ({ t: k.t, fits: words.reduce((n, w) => n + (k.name.has(w) ? 3 : 0) + (k.about.has(w) ? 1 : 0), 0) })).filter((k) => k.fits).toSorted((a, b) => b.fits - a.fits).slice(0, FOUND_AT_ONCE);
      if (best.length) return best.map((b) => line(b.t)).join("\n\n");
      const names = looks.map((t) => t.name).join(", ");
      return `Nothing fits these words. All there are: ${names.length > 6_000 ? `${names.slice(0, 6_000)} and more` : names}.`;
    },
  };
  const use: Tool = {
    name: USE, about: `Looks something up with one action that ${FIND} showed you: its exact name, and its own fields. In "sources" name the action itself, not ${USE}.`,
    input: { properties: { action: { type: "string", description: "The exact name of the action" }, fields: { type: "object", description: "The action's own fields, as shown" } }, required: ["action"] },
    means: (input) => {
      const tool = looks.find((t) => t.name === input.action);
      return tool ? { tool, input: input.fields ?? {} } : `There is no action with this name. Look for it with ${FIND}.`;
    },
    run: () => Promise.reject(new ToolSays("This doesn't work by itself.")),
  };
  return [find, use, ...tools.filter((t) => t.asks || t.web || t.rows)];
}

async function read(req: IncomingMessage): Promise<Record<string, any> | null> {
  let body = "";
  for await (const part of req.setEncoding("utf8")) if ((body += part).length > MAX_BODY) return null;
  try {
    const v: unknown = JSON.parse(body);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Offers these tools until close(). Only this computer can reach them, and only with the key.
 * Both programs speak the Model Context Protocol: https://modelcontextprotocol.io/specification */
export async function offerTools(tools: Tool[], signal: AbortSignal, hide: string[] = [], note: Note = () => {}): Promise<Offer & { close(): void }> {
  const names = tools.map((t) => t.name);
  if (names.some((n) => !TOOL_NAME.test(n)) || new Set(names).size !== names.length) throw new Error("A tool's name can't be used.");
  const key = randomBytes(32).toString("hex");
  const pass = Buffer.from(`Bearer ${key}`);
  const use = desk(tools, signal, [...hide, key], note);
  const answer = async (m: Record<string, any>): Promise<object | null> => {
    if (m.method === "initialize") return { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: SERVICE, version: "1" } };
    if (m.method === "ping") return {};
    if (m.method === "tools/list") return { tools: tools.map((t) => ({ name: t.name, description: t.about, inputSchema: { type: "object", ...t.input, additionalProperties: false }, annotations: { readOnlyHint: true } })) };
    if (m.method !== "tools/call") return null;
    const said = await use(m.params?.name, m.params?.arguments);
    return { content: [{ type: "text", text: said.text }], ...(said.wrong ? { isError: true } : {}) };
  };
  const server = createServer(async (req, res) => {
    const end = (status: number, body?: object) => res.writeHead(status, body ? { "Content-Type": "application/json" } : {}).end(body ? JSON.stringify(body) : undefined);
    try {
      const shown = Buffer.from(req.headers.authorization ?? "");
      if (shown.length !== pass.length || !timingSafeEqual(shown, pass)) return end(401);
      if (req.method !== "POST") return end(405);
      const m = await read(req);
      if (!m) return end(400);
      if (m.id === undefined) return end(202);
      const result = await answer(m);
      end(200, { jsonrpc: "2.0", id: m.id, ...(result ? { result } : { error: { code: -32601, message: "Not here." } }) });
    } catch {
      // The program went away in the middle. Its question is over.
      res.destroy();
    }
  });
  await new Promise<void>((done, failed) => server.once("error", failed).listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key, names,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
