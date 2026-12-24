// Claude, through the official Claude Code program and the sign-in the user made in it. The helper never sees that sign-in.
// Options checked on December 24, 2026 against https://code.claude.com/docs/en/cli-reference and version 2.1.325.
import { stepName } from "./ai.ts";
import type { Ai, Answer, Brief } from "./ai.ts";
import { findProgram } from "./find.ts";
import { runProgram } from "./program.ts";
import { answerShape, mayAsk, question } from "./question.ts";
import { SIGNED_OUT, atLimit, busy, lookAtSignIn, noteUse, readLines, resetTime, unsafe } from "./real-ai.ts";
import type { RealAiParts } from "./real-ai.ts";

export const CLAUDE = "Claude";
/** All it gets: files, and only in the job's folder. */
const FILE_TOOLS = ["Read", "Write", "Edit", "Glob", "Grep"];
/** The program's own way of handing in the answer. It reaches nothing. */
const ALLOWED = new Set([...FILE_TOOLS, "StructuredOutput"]);

/** No update in the middle of a job, and nothing sent that the answer doesn't need. */
export const CLAUDE_SETTINGS = { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" };

export const claudeArgs = (shape: object): string[] => [
  "-p",
  // File tools can't leave the working folder, and the settings files of the user and of the folder are ignored.
  "--restricted",
  // None of the user's own instructions, skills, hooks or added programs.
  "--safe-mode", "--strict-mcp-config", "--disable-slash-commands", "--no-chrome",
  // No command line: only these tools exist. Whatever would need a question is refused.
  "--tools", FILE_TOOLS.join(","), "--allowedTools", ...FILE_TOOLS, "--disallowedTools", "mcp__*",
  "--permission-mode", "dontAsk", "--permission-prompts", "none",
  "--no-session-persistence", "--model", "sonnet",
  "--output-format", "stream-json", "--verbose", "--json-schema", JSON.stringify(shape),
];

export const findClaude = () => findProgram("claude", "@anthropic-ai/claude-code/bin/claude.exe");

export function claudeAi({ settings, program }: RealAiParts): Ai {
  const ready = async () => {
    const { ok, out } = await lookAtSignIn(program, ["auth", "status"], CLAUDE_SETTINGS);
    if (!ok) return SIGNED_OUT;
    let method: unknown;
    try {
      method = (JSON.parse(out) as { authMethod?: unknown }).authMethod;
    } catch {
      // Answered below.
    }
    return method === "claude.ai" ? null : unsafe("Claude isn't signed in with a Claude plan here, so it could be charged per use. Run claude auth logout, then claude auth login, and choose your plan.");
  };
  return {
    name: CLAUDE, ready,
    async ask(brief, folder, signal) {
      const wrong = await ready();
      if (wrong) return wrong;
      const ran = await runProgram(program![0], [...program!.slice(1), ...claudeArgs(answerShape(brief.kind, mayAsk(brief)))], question(brief), folder, signal, { more: CLAUDE_SETTINGS });
      if (ran.stopped === "time") return { status: "failed", message: "Claude took too long." };
      return readClaude(ran.out, settings, brief);
    },
  };
}

function readClaude(out: string, settings: string, brief: Brief): Answer {
  const events = readLines(out);
  const start = events.find((e) => e.type === "system" && e.subtype === "init");
  const end = events.findLast((e) => e.type === "result");
  if (!end || !start) return unsafe("Claude Code didn't start the way the helper needs. Update it with: claude update.");
  // Checked every time, not only trusted: a new version could add something.
  const extra = [...(start.tools ?? []), ...(start.mcp_servers ?? []).map((s: { name?: unknown }) => s.name)].filter((t) => !ALLOWED.has(t));
  if (extra.length || !Array.isArray(start.tools)) return unsafe("This version of Claude Code gives a job more than reading and writing its own folder. Its answer wasn't used. Don't use Claude here until the helper is updated.");
  noteUse(settings, CLAUDE, brief.kind === "member" ? `result-${brief.n}` : stepName(brief), {
    // Claude counts what it stores and what it reads from its store apart. Here "input" is everything, as Codex counts it.
    input: typeof end.usage?.input_tokens === "number" ? end.usage.input_tokens + (end.usage.cache_creation_input_tokens ?? 0) + (end.usage.cache_read_input_tokens ?? 0) : undefined,
    cached: end.usage?.cache_read_input_tokens, output: end.usage?.output_tokens,
  });
  if (!end.is_error) {
    return end.structured_output === undefined ? { status: "failed", message: "Claude's answer wasn't readable." } : { status: "ok", value: end.structured_output };
  }
  // Only the program's own report counts, never words in what the AI wrote.
  const said = typeof end.result === "string" ? end.result : "";
  const refused = events.findLast((e) => e.type === "rate_limit_event" && e.rate_limit_info?.status === "rejected")?.rate_limit_info;
  if (refused || /^(You've hit your|You’ve hit your|Claude AI usage limit reached)/.test(said)) {
    return atLimit(CLAUDE, typeof refused?.resetsAt === "number" ? refused.resetsAt * 1000 : resetTime(said));
  }
  if (end.api_error_status === 401 || /^(Not logged in|Invalid API key|Authentication required|OAuth token|Your Claude session has expired)/.test(said)) return SIGNED_OUT;
  if ([429, 503, 529].includes(end.api_error_status)) return busy(CLAUDE);
  return { status: "failed", message: "Claude stopped with an error." };
}
