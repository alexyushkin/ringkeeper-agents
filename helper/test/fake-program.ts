// Stands in for the Claude Code or Codex program in tests. It prints what the real ones print, copied from runs of
// version 2.1.325 and 0.174.0 against an AI made up on the same computer. It says nothing about the real ones' locks.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FakeSetting } from "./real-ai.test.ts";

const [which, folder, ...args] = process.argv.slice(2);
const file = join(folder, "fake.json");
const set = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as FakeSetting;
const print = (v: unknown) => console.log(JSON.stringify(v));

if (args.join(" ") === "auth status") {
  print({ loggedIn: set.signIn !== "none", authMethod: set.signIn === "none" ? "none" : set.signIn === "key" ? "api_key" : "claude.ai", email: "someone@example.com" });
  process.exit(set.signIn === "none" ? 1 : 0);
}
if (args.join(" ") === "login status") {
  console.error(set.signIn === "none" ? "Not logged in" : set.signIn === "key" ? "Logged in using an API key - sk-made***0000" : "Logged in using ChatGPT");
  process.exit(set.signIn === "none" ? 1 : 0);
}

if (args.join(" ") === "debug models") {
  if (set.models === "broken") process.exit(1);
  const m = (slug: string, priority: number, visibility = "list", tool_mode: string | null = "code_mode_only") => ({ tool_mode, slug, display_name: slug.toUpperCase(), visibility, priority, base_instructions: "x".repeat(400_000) });
  // It's long: leaving before it's all written would cut it short on Linux.
  print({ models: [m("made-up-small", 2), m("made-up-big", 1), m("made-up-hidden", 0, "hide"), m("--not-a-name", 3), m("made-up-old", 4, "list", null)] });
  await new Promise<void>((done) => process.stdout.write("", () => done()));
  process.exit(0);
}

let asked = "";
for await (const part of process.stdin.setEncoding("utf8")) asked += part;
const step = asked.startsWith("You lead") ? "lead" : asked.includes("The job needs one result:") ? "1" : /Do only result (\d+) now/.exec(asked)![1];
appendFileSync(join(folder, "fake.log"), `${JSON.stringify({ step, args, asked, cwd: process.cwd(), env: process.env })}\n`);

/** The job's tools, found and used the way the real programs do it. */
const url = which === "claude"
  ? (JSON.parse(args.find((_, i) => args[i - 1] === "--mcp-config") ?? "{}") as { mcpServers?: { job: { url: string } } }).mcpServers?.job.url
  : JSON.parse(args.find((a) => a.startsWith("mcp_servers.job.url="))?.split("=")[1] ?? "null") as string | null;
const tell = async (method: string, params: object) =>
  (await (await fetch(url!, { method: "POST", headers: { Authorization: `Bearer ${process.env.JOB_TOOLS_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json() as { result: any }).result;
const names = url ? ((await tell("tools/list", {})).tools as { name: string }[]).map((t) => t.name) : [];
const found: string[] = [];
// What its own search prints, as the real one does.
const searches = !!args[args.indexOf("--tools") + 1]?.includes("WebSearch");
if (set.search && searches) {
  print({ type: "assistant", message: { content: [{ type: "tool_use", id: "t0", name: "WebSearch", input: { query: "flour" } }] } });
  print({ type: "user", message: { content: [{ tool_use_id: "t0", type: "tool_result", content: "Web search results" }] }, tool_use_result: { query: "flour", results: [{ tool_use_id: "s1", content: [{ title: "Flour", url: set.search }] }] } });
}
if (url) for (const u of set.uses ?? []) found.push((await tell("tools/call", { name: u.name, arguments: u.input })).content[0].text);

const lead = asked.includes('"results": []')
  ? { do: "give_work", jobs: [{ member: /"name": "([^"]+)"/.exec(asked)![1], title: "Find suppliers", instructions: "Made up", items: 3 }], text: "" }
  : { do: "answer", jobs: [], text: "Here are the made-up results." };
const answer = step === "lead" ? lead : { title: `Result ${step}`, text: [`From ${which}`, ...found].join("\n"), points: [{ text: "A guess", basis: "assumed", source: null }], sources: [], decisions: [], questions: [] };
const trouble = set.at?.[step];

const model = args[args.indexOf("--model") + 1];
if (trouble === "old") {
  console.error("error: unknown option");
  process.exit(1);
}
if (which === "claude") {
  const end = (v: object) => print({ type: "result", subtype: "success", is_error: true, api_error_status: null, usage: { input_tokens: 0, output_tokens: 0 }, ...v });
  print({ type: "system", subtype: "init", model: `claude-${trouble === "other model" ? "other" : model}-5-6`, tools: ["Edit", "Glob", "Grep", "Read", "StructuredOutput", ...(searches ? ["WebSearch"] : []), "Write", ...(trouble === "more" ? ["Bash"] : []), ...(trouble === "no tools" ? [] : names.map((n) => `mcp__job__${n}`))], mcp_servers: [...(url ? [{ name: "job", status: trouble === "no tools" ? "failed" : "connected" }] : []), ...(trouble === "server" ? [{ name: "mail", status: "connected" }] : [])] });
  if (trouble === "limit") {
    print({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: set.resetsAt, rateLimitType: "five_hour" } });
    end({ api_error_status: 429, result: "You've hit your session limit · resets 3pm (America/New_York)" });
  } else if (trouble === "limit in words") end({ api_error_status: 429, result: "You've hit your weekly limit · resets 3pm (America/New_York)" });
  else if (trouble === "busy") end({ api_error_status: 529, result: "API Error: 529 Overloaded" });
  else if (trouble === "down") end({ api_error_status: 500, result: "API Error: 500 Internal server error. This is a server-side issue, usually temporary — try again in a moment." });
  else if (trouble === "no way there") end({ result: "Unable to connect to API. Check your internet connection" });
  else if (trouble === "refused") end({ api_error_status: 401, result: "Invalid API key · Fix external API key" });
  else if (trouble === "expired") end({ result: "Not logged in · Please run /login" });
  else if (trouble === "no model") end({ api_error_status: 404, result: `There's an issue with the selected model (${model}). It may not exist or you may not have access to it. Run --model to pick a different model.` });
  else if (trouble === "error") end({ api_error_status: 400, result: "API Error: 400 the page said: You've hit your usage limit" });
  else if (trouble === "talk") end({ is_error: false, result: "You've hit your usage limit, says the page I read." });
  else end({ is_error: false, usage: { input_tokens: 100, cache_creation_input_tokens: 800, cache_read_input_tokens: 300, output_tokens: 90 }, structured_output: answer });
  process.exit(trouble && trouble !== "more" && trouble !== "server" && trouble !== "talk" ? 1 : 0);
}
const failed = (message: string) => {
  print({ type: "error", message });
  print({ type: "turn.failed", error: { message } });
  process.exit(1);
};
const says = (text: string) => print({ type: "item.completed", item: { id: "item_1", type: "agent_message", text } });
const thread = set.paints ? "01a2b3c4-0000-7000-8000-00000000000a" : "0";
print({ type: "thread.started", thread_id: thread });
if (set.paints) {
  // Where the real one puts them. Nothing it prints says so, but the AI is told, and may repeat it.
  const made = join(process.env.CODEX_HOME!, "generated_images", thread);
  mkdirSync(made, { recursive: true });
  for (const [i, p] of set.paints.entries()) {
    writeFileSync(join(made, `call_${i}.png`), Buffer.from(p, "base64"));
    await new Promise((r) => setTimeout(r, 20));
  }
  (answer as { text: string }).text = `Saved as ${join(made, "call_0.png")}.`;
}
print({ type: "turn.started" });
if (trouble === "limit" || trouble === "limit in words") failed("You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 2:46 PM.");
if (trouble === "busy") failed("exceeded retry limit, last status: 429 Too Many Requests");
if (trouble === "down") failed("exceeded retry limit, last status: 502 Bad Gateway");
if (trouble === "no way there") failed("stream disconnected before completion: error sending request for url (https://example.com/v1/responses)");
if (trouble === "refused" || trouble === "expired") failed("unexpected status 401 Unauthorized: invalid, url: https://example.com/v1/responses");
if (trouble === "no model") failed(`unexpected status 400 Bad Request: {"detail":"The '${model}' model is not supported when using Codex with a ChatGPT account."}`);
if (trouble === "error") failed("unexpected status 400 Bad Request: You've hit your usage limit");
if (trouble === "more") print({ type: "item.completed", item: { id: "item_0", type: "command_execution", command: "ls" } });
if (trouble === "server") print({ type: "item.completed", item: { id: "item_0", type: "mcp_tool_call", server: "mail" } });
for (const u of url ? set.uses ?? [] : []) print({ type: "item.completed", item: { id: "item_0", type: "mcp_tool_call", server: "job", tool: names.includes(u.name) ? u.name : names[0] } });
says(trouble === "talk" ? "You've hit your usage limit, says the page I read." : JSON.stringify(answer));
print({ type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 300, output_tokens: 90 } });
