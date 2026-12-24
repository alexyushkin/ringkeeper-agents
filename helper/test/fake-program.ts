// Stands in for the Claude Code or Codex program in tests. It prints what the real ones print, copied from runs of
// version 2.1.325 and 0.174.0 against an AI made up on the same computer. It says nothing about the real ones' locks.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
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

let asked = "";
for await (const part of process.stdin.setEncoding("utf8")) asked += part;
const step = asked.startsWith("You lead") ? "lead" : /Do only result (\d+) now/.exec(asked)![1];
appendFileSync(join(folder, "fake.log"), `${JSON.stringify({ step, args, asked, cwd: process.cwd(), env: process.env })}\n`);

const lead = asked.includes('"results": []')
  ? { do: "give_work", jobs: [{ member: /"name": "([^"]+)"/.exec(asked)![1], title: "Find suppliers", instructions: "Made up", items: 3 }], text: "" }
  : { do: "answer", jobs: [], text: "Here are the made-up results." };
const answer = step === "lead" ? lead : { title: `Result ${step}`, text: `From ${which}`, points: [{ text: "A guess", basis: "assumed", source: null }], sources: [], decisions: [], questions: [] };
const trouble = set.at?.[step];

if (trouble === "old") {
  console.error("error: unknown option");
  process.exit(1);
}
if (which === "claude") {
  const end = (v: object) => print({ type: "result", subtype: "success", is_error: true, api_error_status: null, usage: { input_tokens: 0, output_tokens: 0 }, ...v });
  print({ type: "system", subtype: "init", tools: ["Edit", "Glob", "Grep", "Read", "StructuredOutput", "Write", ...(trouble === "more" ? ["Bash"] : [])], mcp_servers: trouble === "server" ? [{ name: "mail", status: "connected" }] : [] });
  if (trouble === "limit") {
    print({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: set.resetsAt, rateLimitType: "five_hour" } });
    end({ api_error_status: 429, result: "You've hit your session limit · resets 3pm (America/New_York)" });
  } else if (trouble === "limit in words") end({ api_error_status: 429, result: "You've hit your weekly limit · resets 3pm (America/New_York)" });
  else if (trouble === "busy") end({ api_error_status: 529, result: "API Error: 529 Overloaded" });
  else if (trouble === "refused") end({ api_error_status: 401, result: "Invalid API key · Fix external API key" });
  else if (trouble === "expired") end({ result: "Not logged in · Please run /login" });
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
print({ type: "thread.started", thread_id: "0" });
print({ type: "turn.started" });
if (trouble === "limit" || trouble === "limit in words") failed("You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 2:46 PM.");
if (trouble === "busy") failed("exceeded retry limit, last status: 429 Too Many Requests");
if (trouble === "refused" || trouble === "expired") failed("unexpected status 401 Unauthorized: invalid, url: https://example.com/v1/responses");
if (trouble === "error") failed("unexpected status 400 Bad Request: You've hit your usage limit");
if (trouble === "more") print({ type: "item.completed", item: { id: "item_0", type: "command_execution", command: "ls" } });
if (trouble === "server") print({ type: "item.completed", item: { id: "item_0", type: "mcp_tool_call", server: "mail" } });
says(trouble === "talk" ? "You've hit your usage limit, says the page I read." : JSON.stringify(answer));
print({ type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 300, output_tokens: 90 } });
