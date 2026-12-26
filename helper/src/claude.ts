// Claude, through the official Claude Code program and the sign-in the user made in it. The helper never sees that sign-in.
// Options checked on December 25, 2026 against https://code.claude.com/docs/en/cli-reference and version 2.1.325, and what it
// says when something is wrong against https://code.claude.com/docs/en/errors.
import { stepName } from "./ai.ts";
import type { Ai, Answer, Brief, Found } from "./ai.ts";
import { findProgram } from "./find.ts";
import { runProgram } from "./program.ts";
import { CLAUDE_MODELS, CLAUDE_STANDARD, isEffort, isModel } from "../../home/src/shared/models.ts";
import type { Effort } from "../../home/src/shared/models.ts";
import { question, shapeFor } from "../../home/src/shared/question.ts";
import { SIGNED_OUT, atLimit, busy, lookAtSignIn, noModel, noteUse, open, readLines, resetTime, unsafe } from "./real-ai.ts";
import type { RealAiParts } from "./real-ai.ts";
import { KEY_SETTING, SERVICE } from "./tools.ts";
import type { Offer } from "./tools.ts";

export const CLAUDE = "Claude";
/** All it gets: files, and only in the job's folder. */
const FILE_TOOLS = ["Read", "Write", "Edit", "Glob", "Grep"];
/** Searches on Anthropic's computers and returns titles and addresses. Pages are opened by the helper, never by WebFetch:
 * that would run here, without the helper's checks. */
const SEARCH = "WebSearch";
/** The program's own way of handing in the answer. It reaches nothing. */
const ALLOWED = new Set([...FILE_TOOLS, "StructuredOutput"]);

/** No update in the middle of a job, and nothing sent that the answer doesn't need. */
export const CLAUDE_SETTINGS = { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" };

/** --safe-mode also switches off the job's own tools. With tools, --restricted keeps out the user's own instructions,
 * memory, skills and settings, and these do it a second time. Each of the two was enough by itself in locks.ts. */
export const claudeSettings = (offer?: Offer): Record<string, string> => (offer ? {
  ...CLAUDE_SETTINGS, [KEY_SETTING]: offer.key,
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1", CLAUDE_CODE_DISABLE_POLICY_SKILLS: "1",
  CLAUDE_CODE_DISABLE_WORKFLOWS: "1", CLAUDE_CODE_DISABLE_ARTIFACT: "1", CLAUDE_CODE_DISABLE_ATTACHMENTS: "1", CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS: "1",
  ENABLE_CLAUDEAI_MCP_SERVERS: "false",
  // Past this many tokens Claude Code writes an answer to a file outside the job's folder. MAX_TOOL_TEXT can't reach it,
  // however it counts.
  MAX_MCP_OUTPUT_TOKENS: "200000",
  // The AI sees the tools at once, instead of having to search for them.
  ENABLE_TOOL_SEARCH: "false",
} : CLAUDE_SETTINGS);

const toolNames = (offer: Offer) => offer.names.map((n) => `mcp__${SERVICE}__${n}`);

/** Exactly these tools, reached with a key that is not on the command line. */
const withTools = (offer: Offer): string[] => [
  "--setting-sources", "", "--mcp-config", JSON.stringify({ mcpServers: { [SERVICE]: { type: "http", url: offer.url, headers: { Authorization: `Bearer \${${KEY_SETTING}}` } } } }),
];

export const claudeArgs = (shape: object, offer?: Offer, search = false, model = CLAUDE_STANDARD, effort?: Effort): string[] => [
  "-p",
  // File tools can't leave the working folder, and the settings files of the user and of the folder are ignored.
  "--restricted",
  // None of the user's own instructions, skills, hooks or added programs.
  ...(offer ? withTools(offer) : ["--safe-mode"]), "--strict-mcp-config", "--disable-slash-commands", "--no-chrome",
  // No command line: only these tools exist. Whatever would need a question is refused.
  "--tools", [...FILE_TOOLS, ...(search ? [SEARCH] : [])].join(","), "--allowedTools", ...FILE_TOOLS, ...(search ? [SEARCH] : []), ...(offer ? toolNames(offer) : ["--disallowedTools", "mcp__*"]),
  "--permission-mode", "dontAsk", "--permission-prompts", "none",
  "--no-session-persistence", "--model", model, ...(effort ? ["--effort", effort] : []),
  "--output-format", "stream-json", "--verbose", "--json-schema", JSON.stringify(shape),
];

export const findClaude = () => findProgram("claude", "@anthropic-ai/claude-code/bin/claude.exe");

export function claudeAi({ settings, program, letsOut }: RealAiParts): Ai {
  const ready = async () => {
    const { ok, out } = await lookAtSignIn(program, ["auth", "status"], CLAUDE_SETTINGS);
    if (!ok) return SIGNED_OUT;
    let method: unknown;
    try {
      method = (JSON.parse(out) as { authMethod?: unknown }).authMethod;
    } catch {
      // Answered below.
    }
    if (method === "claude.ai") {
      const version = await letsOut?.();
      return version ? open("Claude Code", version) : null;
    }
    return unsafe("Claude isn't signed in with a Claude plan here, so it could be charged per use. Run claude auth logout, then claude auth login, and choose your plan.");
  };
  return {
    name: CLAUDE, searches: true, ready,
    async ask(brief, folder, signal, offer, chosen, wanted, found) {
      const effort = isEffort(wanted) ? wanted : undefined;
      const model = chosen || CLAUDE_STANDARD;
      // Another one could be paid for on top of the plan.
      if (!CLAUDE_MODELS.some((m) => m.id === model)) return noModel(`Claude isn't used with the model ${model} here. Choose another one, or update Ringkeeper Agents on this computer.`);
      const wrong = await ready();
      if (wrong) return wrong;
      const ran = await runProgram(program![0], [...program!.slice(1), ...claudeArgs(shapeFor(brief).shape, offer, brief.web.search, model, effort)], question(brief), folder, signal, { more: claudeSettings(offer), ...(found && brief.web.search ? { line: searched(found) } : {}) });
      if (ran.stopped === "time") return { status: "failed", message: "Claude took too long." };
      const took: Answer["took"] = {}, said = readClaude(ran.out, settings, brief, model, took, offer), a: Answer = said.status === "trouble" || !Object.keys(took!).length ? said : { ...said, took };
      return a.status === "ok" && effort ? { ...a, effort } : a;
    },
  };
}

/** Reads what the program prints while it works, for the addresses its search returned. The question to the search and the
 * summary with it are an AI's words, so an address in those doesn't count. */
export function searched(found: Found): (line: string) => void {
  const asked = new Set<unknown>();
  return (line) => {
    if (!line.includes(SEARCH) && !line.includes('"tool_use_result"')) return;
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") as Record<string, any>[] : []);
    for (const e of readLines(line)) {
      const parts = list(e.message?.content);
      if (e.type === "assistant") for (const p of parts) if (p.type === "tool_use" && p.name === SEARCH) asked.add(p.id);
      if (e.type !== "user" || !parts.some((p) => p.type === "tool_result" && asked.has(p.tool_use_id))) continue;
      const all = list(e.tool_use_result?.results).flatMap((r) => list(r.content)).map((c) => c.url).filter((u) => typeof u === "string");
      if (all.length) found(all);
    }
  };
}

function readClaude(out: string, settings: string, brief: Brief, model: string, took: object, offer?: Offer): Answer {
  const events = readLines(out);
  const start = events.find((e) => e.type === "system" && e.subtype === "init");
  const end = events.findLast((e) => e.type === "result");
  if (!end || !start) return unsafe("Claude Code didn't start the way the helper needs. Update it with: claude update.");
  // Checked every time, not only trusted: a new version could add something.
  const tools = offer ? toolNames(offer) : [];
  const mine = new Set([...ALLOWED, ...tools, ...(brief.web.search ? [SEARCH] : [])]);
  const extra = [...(start.tools ?? []).filter((t: string) => !mine.has(t)), ...(start.mcp_servers ?? []).filter((s: { name?: unknown }) => !offer || s.name !== SERVICE)];
  if (extra.length || !Array.isArray(start.tools)) return unsafe("This version of Claude Code gives a job more than reading and writing its own folder. Its answer wasn't used. Don't use Claude here until the helper is updated.");
  // Without them it would have to guess.
  if ([...tools, ...(brief.web.search ? [SEARCH] : [])].some((t) => !start.tools.includes(t))) return { status: "failed", message: "Claude didn't get the tools for this job." };
  // The short name of a model is part of its full one. Anything else would be quietly another model.
  if (typeof start.model === "string" && !start.model.includes(model)) return noModel(`Claude started ${isModel(start.model) ? start.model : "another model"} instead of the chosen ${model}, so its answer wasn't used.`);
  Object.assign(took, noteUse(settings, CLAUDE, brief.kind === "member" ? `result-${brief.n}` : stepName(brief), {
    // Claude counts what it stores and what it reads from its store apart. Here "input" is everything, as Codex counts it.
    input: typeof end.usage?.input_tokens === "number" ? end.usage.input_tokens + (end.usage.cache_creation_input_tokens ?? 0) + (end.usage.cache_read_input_tokens ?? 0) : undefined,
    cached: end.usage?.cache_read_input_tokens, output: end.usage?.output_tokens,
  }));
  if (!end.is_error) {
    return end.structured_output === undefined ? { status: "failed", message: "Claude's answer wasn't readable." } : { status: "ok", value: end.structured_output, ...(isModel(start.model) ? { model: start.model } : { model }) };
  }
  // Only the program's own report counts, never words in what the AI wrote.
  const said = typeof end.result === "string" ? end.result : "";
  const refused = events.findLast((e) => e.type === "rate_limit_event" && e.rate_limit_info?.status === "rejected")?.rate_limit_info;
  if (refused || /^(You've hit your|You’ve hit your|Claude AI usage limit reached)/.test(said)) {
    return atLimit(CLAUDE, typeof refused?.resetsAt === "number" ? refused.resetsAt * 1000 : resetTime(said));
  }
  if (end.api_error_status === 401 || /^(Not logged in|Invalid API key|Authentication required|OAuth token|Your Claude session has expired)/.test(said)) return SIGNED_OUT;
  if (/^There['’]s an issue with the selected model/.test(said)) return noModel(`Claude says your plan or this version of it can't use the model ${model}. Choose another one for this agent.`);
  if (end.api_error_status === 429 || (end.api_error_status >= 500 && end.api_error_status < 600) || /^(API Error: )?(5\d\d |Repeated 529|Unable to connect to API|Request timed out|No response from API)/.test(said)) return busy(CLAUDE);
  return { status: "failed", message: "Claude stopped with an error." };
}
