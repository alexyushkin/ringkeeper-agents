// Codex, through OpenAI's official program and the sign-in the user made in it. The helper never sees that sign-in.
// Options checked on December 24, 2026 against https://learn.chatgpt.com/docs/config-file/config-reference and version 0.174.0.
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { filesOf, stepName } from "./ai.ts";
import type { Ai, Answer, Brief } from "./ai.ts";
import { findProgram } from "./find.ts";
import { runProgram } from "./program.ts";
import { isEffort, isModel } from "../../home/src/shared/models.ts";
import type { Effort, Model } from "../../home/src/shared/models.ts";
import { question, shapeFor } from "../../home/src/shared/question.ts";
import { MAX_MADE, PNG } from "../../home/src/shared/types.ts";
import { SIGNED_OUT, atLimit, busy, lookAtSignIn, noModel, noteUse, open, readLines, resetTime, unsafe } from "./real-ai.ts";
import type { RealAiParts } from "./real-ai.ts";
import { KEY_SETTING, SERVICE } from "./tools.ts";
import type { Offer } from "./tools.ts";

export const CODEX = "Codex";

/** Everything Codex could do besides changing files. The first four are the command line and the code runner.
 * The real model changes files only through the code runner, so in practice Codex just answers. */
const OFF = [
  "shell_tool", "unified_exec", "shell_snapshot", "code_mode_host", "apps", "browser_use", "browser_use_external", "browser_use_full_cdp_access",
  "computer_use", "in_app_browser", "goals", "hooks", "image_generation", "memories", "multi_agent", "plugins", "remote_plugin",
  "skill_mcp_dependency_install", "sleep_tool", "tool_suggest", "view_image", "workspace_dependencies",
];
/** For a step that is a picture: only this comes back. The AI is told of it straight away, because the code runner through
 * which it would otherwise find it is off. It can open pictures in the job's folder and none outside, as locks.ts shows. */
const PAINT = "image_generation";
const TOLD: Record<string, string> = { "features.code_mode.direct_only_tool_namespaces": '["image_gen"]' };

const SETTINGS: Record<string, string> = {
  // Nothing on this computer can be read or written, except the job's folder and what the system needs to start a program.
  default_permissions: '"job"',
  "permissions.job.filesystem": '{ ":root" = "deny", ":minimal" = "read", ":workspace_roots" = { "." = "write" } }',
  // On Windows only this kind can block reading without an administrator. Where it is missing, Codex refuses all files.
  "windows.sandbox": '"mxc"',
  approval_policy: '"never"',
  // Its AI can only search through the code runner, which is off. So a job that reads the web opens pages through the helper.
  web_search: '"disabled"',
  // Not even instructions the AI left in the job's folder in an earlier step.
  project_doc_max_bytes: "0",
  "skills.include_instructions": "false",
  "skills.bundled.enabled": "false",
  "agents.enabled": "false",
};

/** Exactly these tools, reached with a key that is not on the command line. */
const withTools = (offer: Offer): Record<string, string> => ({
  [`mcp_servers.${SERVICE}.url`]: JSON.stringify(offer.url),
  [`mcp_servers.${SERVICE}.bearer_token_env_var`]: JSON.stringify(KEY_SETTING),
  [`mcp_servers.${SERVICE}.enabled_tools`]: JSON.stringify(offer.names),
  // Without them it would have to guess, so then it doesn't start.
  [`mcp_servers.${SERVICE}.required`]: "true",
  // The helper decides what a tool does, so Codex has nothing to ask.
  [`mcp_servers.${SERVICE}.default_tools_approval_mode`]: '"approve"',
  // Otherwise the AI hears of them only through the code runner, which is off.
  [`mcp_servers.${SERVICE}.omit_tools_from`]: '["code_mode"]',
});

export const codexArgs = (shapeFile: string, folder: string, offer?: Offer, pictures: string[] = [], model = "", effort?: Effort, paints = false): string[] => [
  "exec", "--ignore-user-config", "--ignore-rules", "--strict-config", "--ephemeral", "--skip-git-repo-check", "--json",
  "--output-schema", shapeFile, "-C", folder, ...(model ? ["--model", model] : []),
  ...OFF.filter((f) => !paints || f !== PAINT).flatMap((f) => ["--disable", f]), ...(paints ? ["--enable", PAINT] : []),
  ...Object.entries({ ...SETTINGS, ...(paints ? TOLD : {}), ...(offer ? withTools(offer) : {}), ...(effort ? { model_reasoning_effort: JSON.stringify(effort) } : {}) }).flatMap(([k, v]) => ["-c", `${k}=${v}`]),
  // It has no tool to open a picture, so each one goes along with the question. By its name
  // alone: Codex tells the AI the path, and the full one holds the name of the user's account.
  ...pictures.map((p) => `--image=${p}`),
];

export const findCodex = () => findProgram("codex", "@openai/codex/bin/codex.js");

const codexHome = () => process.env.CODEX_HOME || join(homedir(), ".codex");

/** Takes the picture of a step out of Codex's own folder, where its tool puts it, and leaves nothing of the step behind.
 * The last one counts, if there are more. Null: there is none that can be used. */
function takePicture(out: string): Buffer | null {
  const id: unknown = readLines(out).find((e) => e.type === "thread.started")?.thread_id;
  // It becomes part of a path that is deleted.
  if (typeof id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  const folder = join(codexHome(), "generated_images", id);
  try {
    const last = readdirSync(folder).filter((f) => /\.png$/i.test(f)).map((f) => ({ file: join(folder, f), at: statSync(join(folder, f)) })).toSorted((a, b) => a.at.mtimeMs - b.at.mtimeMs).at(-1);
    if (!last || last.at.size > MAX_MADE) return null;
    const bytes = readFileSync(last.file);
    return bytes.toString("base64").startsWith(PNG) ? bytes : null;
  } catch {
    return null;
  } finally {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Held by another program. The step itself went well.
    }
  }
}

/** Codex tells the AI where the picture is, with the name of the user's account in it. It isn't there any more, and nobody
 * else needs to know the name. */
function withoutPlace(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutPlace);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withoutPlace(x)]));
  if (typeof v !== "string") return v;
  let s = v;
  for (const place of [codexHome(), homedir()]) for (const p of [place, place.replaceAll("\\", "/")]) s = s.replaceAll(p, "~");
  return s.replace(/~?[^\s"'()<>]*generated_images[^\s"'()<>]*/g, "the picture");
}

/** Codex adds these to everything it does, and has no option against it. */
function personalInstructions(): string | null {
  const folder = codexHome();
  for (const name of ["AGENTS.override.md", "AGENTS.md"]) {
    try {
      if (readFileSync(join(folder, name), "utf8").trim()) return join(folder, name);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") return join(folder, name);
    }
  }
  return null;
}

export function codexAi({ settings, program, letsOut }: RealAiParts): Ai {
  const ready = async () => {
    const { ok, out, err } = await lookAtSignIn(program, ["login", "status"], {});
    if (!ok) return SIGNED_OUT;
    if (!/Logged in using ChatGPT/i.test(`${out}\n${err}`)) return unsafe("Codex isn't signed in with a ChatGPT plan here, so it could be charged per use. Run codex logout, then codex login, and choose Sign in with ChatGPT.");
    const file = personalInstructions();
    if (file) return unsafe(`Codex adds your personal instructions in ${file} to every job, so one client's notes could reach another client's team. Move or empty that file.`);
    const version = await letsOut?.();
    return version ? open("Codex", version) : null;
  };
  /** Codex's own list, which it gets for the plan it is signed in with. Only names are read from it. A model of another
   * kind isn't told about a job's tools the way the helper gives them, as locks.ts showed, so it isn't offered. */
  const models = async (): Promise<Model[]> => {
    if (await ready()) return [];
    const { ok, out } = await lookAtSignIn(program, ["debug", "models"], {});
    const all = ok ? (JSON.parse(out) as { models?: { slug?: unknown; display_name?: unknown; visibility?: unknown; priority?: unknown; tool_mode?: unknown }[] }).models : undefined;
    return (Array.isArray(all) ? all : []).filter((m) => m?.visibility === "list" && m.tool_mode === "code_mode_only" && isModel(m.slug)).toSorted((a, b) => Number(a.priority) - Number(b.priority))
      .map((m) => ({ id: String(m.slug), name: typeof m.display_name === "string" ? m.display_name : String(m.slug) }));
  };
  const written = new Set<string>();
  return {
    name: CODEX, ready, models,
    async ask(brief, folder, signal, offer, model = "", wanted) {
      const effort = isEffort(wanted) ? wanted : undefined;
      if (model && !isModel(model)) return { status: "failed", what: "model", message: "That isn't the name of a model." };
      const wrong = await ready();
      if (wrong) return wrong;
      // Written once: another job's Codex may be reading it.
      const { name, shape } = shapeFor(brief);
      const shapeFile = join(settings, `codex-answer-${name}.json`);
      if (!written.has(shapeFile)) writeFileSync(shapeFile, JSON.stringify(shape));
      written.add(shapeFile);
      const ran = await runProgram(program![0], [...program!.slice(1), ...codexArgs(shapeFile, folder, offer, filesOf(brief), model, effort, !!brief.picture), "-"], question(brief), folder, signal, offer ? { more: { [KEY_SETTING]: offer.key } } : {});
      // Taken out first, also when the step went wrong or was stopped.
      const picture = brief.picture ? takePicture(ran.out) : null;
      if (ran.stopped === "time") return { status: "failed", message: "Codex took too long." };
      const took: Answer["took"] = {}, said = readCodex(ran.out, settings, brief, model, took, offer), a: Answer = said.status === "trouble" || !Object.keys(took!).length ? said : { ...said, took };
      return a.status === "ok" ? { ...a, ...(brief.picture ? { value: withoutPlace(a.value) } : {}), ...(picture ? { picture } : {}), ...(effort ? { effort } : {}) } : a;
    },
  };
}

/** What a step may hold. Anything else means Codex could do more than it should. */
const ALLOWED = new Set(["agent_message", "reasoning", "file_change", "todo_list", "error"]);

function readCodex(out: string, settings: string, brief: Brief, model: string, took: object, offer?: Offer): Answer {
  const events = readLines(out);
  if (!events.some((e) => e.type === "turn.started")) return unsafe("Codex didn't start the way the helper needs. Update it with: codex update.");
  const mine = (i: Record<string, any>) => ALLOWED.has(i.type) || (i.type === "mcp_tool_call" && i.server === SERVICE && !!offer?.names.includes(i.tool));
  if (events.some((e) => e.item && !mine(e.item))) return unsafe("This version of Codex gives a job more than reading and writing its own folder. Its answer wasn't used. Don't use Codex here until the helper is updated.");
  const end = events.findLast((e) => e.type === "turn.completed" || e.type === "turn.failed");
  Object.assign(took, noteUse(settings, CODEX, brief.kind === "member" ? `result-${brief.n}` : stepName(brief), {
    input: end?.usage?.input_tokens, cached: end?.usage?.cached_input_tokens, output: end?.usage?.output_tokens,
  }));
  if (end?.type === "turn.completed") {
    try {
      return { status: "ok", ...(model ? { model } : {}), value: JSON.parse(events.findLast((e) => e.type === "item.completed" && e.item?.type === "agent_message")?.item.text) };
    } catch {
      return { status: "failed", message: "Codex's answer wasn't readable." };
    }
  }
  // Only the program's own report counts, never words in what the AI wrote.
  const said = String(end?.error?.message ?? "");
  if (/^(You['’]ve hit your usage limit|Quota exceeded)/.test(said)) return atLimit(CODEX, resetTime(said));
  if (/\b401 Unauthorized\b|^Your (access token|session)|log ?in again|sign in again/i.test(said)) return SIGNED_OUT;
  if (model && /\bmodel\b[^\n]{0,120}\b(not supported|not available|not exist|not found|not have access|requires a newer version)/i.test(said)) return noModel(`Codex says your plan or this version of it can't use the model ${model}. Choose another one for this agent.`);
  // An answer that was cut off for what is in it isn't a service that is down.
  if (/\bstatus:? (429|5\d\d)\b|high demand|at capacity|^(Connection failed|stream disconnected before completion: (?!Incomplete response))/.test(said)) return busy(CODEX);
  return { status: "failed", message: "Codex stopped with an error." };
}
