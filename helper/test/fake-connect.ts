// Stands in for Ringkeeper Connect in tests, with made-up clients. It answers in the shape and words of the real one
// (alexyushkin/ringkeeper-connect, packages/gateway/src/gateway.ts at 724613e0140c88de7da78da87a7fd12f5a85601e), also
// where it names other clients: that is what must not get through.
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

export interface FakeTool {
  /** With its connection, such as "airtable__list_bases". */
  name: string;
  /** The connection's name. */
  from: string;
  about?: string;
  /** What a newer Connect may hand on: the tool's own marks, and what Connect takes it for. */
  marks?: Record<string, boolean>;
  kind?: string;
  shared?: true;
  google?: true;
  input?: Record<string, unknown>;
  answer?: (input: Record<string, unknown>) => string | { text: string; failed: true };
}
export interface FakeClient {
  id: string;
  name: string;
  tools: FakeTool[];
  switchFirst?: true;
  notWorking?: string;
  /** How many more times it says that something is still starting, without its tools. */
  starting?: number;
}

/** What a tool says about itself when the test doesn't: one that looks says so, as in real services. */
const usual = (name: string) => {
  const [, first, rest] = /__(list|get|read|search|find|fetch)[_-](.+)$/.exec(name) ?? [];
  return first ? `${first[0].toUpperCase()}${first.slice(1)}${/(?:ch)$/.test(first) ? "es" : "s"} ${rest.replace(/[_-]/g, " ")}.` : `Does ${name}.`;
};

export const KEY = "made-up-connect-key-0123456789";

export async function fakeConnect(folder: string, clients: FakeClient[]) {
  /** Every question for a tool that reached a client: which client, which tool, what was asked. */
  const ran: { client: string; tool: string; input: Record<string, unknown> }[] = [];
  const names: string[] = [];
  let sessions = new Set<string>();
  /** Set by a test: what the answer says instead of the right client's id. */
  const wrong = { client: "", name: "ringkeeper-connect" };
  /** Set by a test: Connect says this instead of asking the tool. */
  const now = { instead: null as null | { text: string; labelled?: boolean; isError?: true }, /** The tool ran, and then the line went dead. */ cut: false,
    /** The answer to a tool names this client. */ wrongCall: "", /** Answers of tools wait for this. */ hold: null as null | Promise<void> };
  const text = (t: string, more: object = {}) => ({ content: [{ type: "text", text: t }], ...more });
  const no = (t: string) => text(t, { isError: true });
  const active = () => clients[0];

  const answer = (tool: string, a: Record<string, any>) => {
    names.push(tool);
    if (tool === "ringkeeper_list_clients") return text(`Clients in Ringkeeper Connect:\n${clients.map((c, i) => `${i ? "  " : "* "}${c.name} (Airtable: ready)${i ? "" : " ← active"}`).join("\n")}\n\nTo work on a client, name it as client.`);
    if (tool === "ringkeeper_use_client") return text("Switched.");
    const c = clients.find((x) => [x.id, x.name].some((n) => n.toLowerCase() === String(a.client ?? active().name).trim().toLowerCase()));
    if (!c) return no(`There's no client called "${a.client}" in Ringkeeper Connect, so nothing was run. The clients are: ${clients.map((x) => x.name).join(", ")}.`);
    if (c.switchFirst && c !== active()) return no(`${c.name} is set so AI apps must switch to it before using it, and the active client is ${active().name}. Nothing was run.`);
    const _meta = { "ringkeeper/client": wrong.client || c.id };
    if (tool === "ringkeeper_search_tools") {
      const starting = !!c.starting && c.starting-- > 0;
      const list = (starting ? [] : c.tools).map((t) => ({
        ...(t.marks ? { annotations: t.marks } : {}), ...(t.kind ? { kind: t.kind } : {}),
        name: t.name, arguments: t.input ?? { type: "object", properties: { name: { type: "string" } } },
        description: `[${t.google ? `${c.name}'s ${t.from}: Google's own tool, passed through unchanged by Ringkeeper Connect` : `${t.shared ? `${t.from}, for every client (now ${c.name})` : `${c.name}'s ${t.from}`}, via Ringkeeper Connect`}] ${t.about ?? usual(t.name)}`,
      }));
      return { _meta, content: [{ type: "text", text: `[Client: ${c.name}]` }, { type: "text", text: `Tools for ${c.name} (${c === active() ? "the active client" : `not the active client; the active client is ${active().name}`}):\n${JSON.stringify(list, null, 1)}\n\nRun one with ringkeeper_call_tool (client: "${c.name}").` +
        (starting ? "\nStill starting (try again in a minute for these): Airtable." : "") + (c.notWorking ? `\nNot working right now (tell the user; don't use another connector instead): ${c.notWorking}` : "") }] };
    }
    if (tool !== "ringkeeper_call_tool") return no("No such tool.");
    const t = c.tools.find((x) => x.name === a.tool);
    if (!t) return no(`${c.name} has no tool called ${a.tool}; it belongs to ${clients.find((x) => x !== c)?.name}. Nothing was run.`);
    if (now.instead) return { ...(now.instead.labelled ? { _meta } : {}), content: [...(now.instead.labelled ? [{ type: "text", text: `[Client: ${c.name} · ${t.from}]` }] : []), { type: "text", text: now.instead.text }], ...(now.instead.isError ? { isError: true } : {}) };
    ran.push({ client: c.id, tool: t.name, input: a.arguments });
    const said = t.answer?.(a.arguments) ?? `${c.name} says hello.`;
    const label = `[Client: ${c.name} · ${t.from}]${c === active() ? "" : `\nRan for ${c.name}; the active client is ${active().name}.`}`;
    if (now.wrongCall) _meta["ringkeeper/client"] = now.wrongCall;
    return { _meta, content: [{ type: "text", text: label }, { type: "text", text: typeof said === "string" ? said : said.text }], ...(typeof said === "string" ? {} : { isError: true }) };
  };

  const server = createServer(async (req, res) => {
    const json = (status: number, v: object, more = {}) => res.writeHead(status, { "Content-Type": "application/json", ...more }).end(JSON.stringify(v));
    if (req.url === "/health") return json(200, { app: wrong.name, version: "1" });
    if (req.headers.authorization !== `Bearer ${KEY}`) return json(401, { error: "Ringkeeper Connect didn't recognise this app." });
    let body = "";
    for await (const part of req.setEncoding("utf8")) body += part;
    const m = JSON.parse(body) as { id?: number; method: string; params?: { name: string; arguments: Record<string, unknown> } };
    const session = String(req.headers["mcp-session-id"] ?? "");
    const stream = (result: object, more = {}) => res.writeHead(200, { "Content-Type": "text/event-stream", ...more }).end(`: still here\n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result })}\n\n`);
    if (m.method === "initialize") {
      const id = randomUUID();
      sessions.add(id);
      return stream({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "ringkeeper-connect", version: "1" } }, { "Mcp-Session-Id": id });
    }
    if (!sessions.has(session)) return json(session ? 404 : 400, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "This session has ended." } });
    if (m.id === undefined) return void res.writeHead(202).end();
    const said = answer(m.params!.name, m.params!.arguments);
    if (m.params!.name === "ringkeeper_call_tool") {
      await now.hold;
      if (now.cut) return void req.socket.destroy();
    }
    stream(said);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const file = join(folder, "runtime.json");
  const open = () => writeFileSync(file, JSON.stringify({ version: 1, port: (server.address() as AddressInfo).port, token: KEY, pid: 1, startedAt: "" }));
  open();
  return Object.assign(now, {
    folder, clients, ran, names, wrong,
    /** Forgets every conversation, as after a restart. */
    restart: () => (sessions = new Set()),
    /** The user closes Connect, and opens it again. */
    shut: () => rmSync(file),
    open,
    async close(): Promise<void> {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  });
}
export type FakeConnect = Awaited<ReturnType<typeof fakeConnect>>;
