// One shape for every AI. The rest of the helper doesn't know which one it is using.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Trouble } from "../../home/src/shared/trouble.ts";
import { stepName } from "../../home/src/shared/brief.ts";
import type { Brief } from "../../home/src/shared/brief.ts";
import type { Effort, Model } from "../../home/src/shared/models.ts";
import type { Took } from "../../home/src/shared/types.ts";
import { NotStarted, runProgram } from "./program.ts";
import { offerTools } from "./tools.ts";
import type { Note, Offer, Tool } from "./tools.ts";

export { briefFor, filesOf, madeFor, pictureFile, stepName } from "../../home/src/shared/brief.ts";
export type { Brief };

/** What the question took, as far as the program says. Also of one that failed: it may have used something too. */
export type Answer = { took?: Omit<Took, "ms"> } & (
  | { status: "ok"; value: unknown; /** What it made, for a step that is a picture. */ picture?: Buffer; /** The model that answered, where that is known. */ model?: string; /** How hard it was told to think. */ effort?: Effort }
  /** Out of capacity. Only this ever counts as a limit; a refused key or a broken answer never does.
   * down: the AI's service doesn't answer, so nothing is used up and it can be back in a moment. */
  | { status: "limit"; until?: number; message: string; what?: "down" }
  /** It can't be used on this computer until the user fixes something. The job itself is fine. */
  | { status: "trouble"; what: Trouble; /** Shown on this computer only. Written here, never taken from what the program said. */ detail?: string }
  /** model: the AI can't start the chosen model. The answer of an AI that didn't want to do the job is only failed. */
  | { status: "failed"; message: string; what?: "model" });

/** The addresses a search returned, while the AI still works. Never one the AI wrote itself. */
export type Found = (addresses: string[]) => void;

export interface Ai {
  name: string;
  /** Its program can search the web, on its provider's computers and not on this one. */
  searches?: true;
  /** Looks whether it can be used here, without asking the AI anything. null: all good. */
  ready?(): Promise<Extract<Answer, { status: "trouble" }> | null>;
  /** `folder` is the job's own folder, the only place the AI works in. `offer`: how its program reaches the step's tools. */
  /** `model`: the one the user chose for this agent. It is that one or none, never quietly another. Empty: the standard one. */
  /** `effort`: how hard it thinks, if the user or the agent's level says so. `found`: hears of what its own search returned. */
  ask(brief: Brief, folder: string, signal: AbortSignal, offer?: Offer, model?: string, effort?: Effort, found?: Found): Promise<Answer>;
  /** The models it has here, to choose from. This asks the AI nothing. */
  models?(): Promise<Model[]>;
}

/** How a practice AI should behave: how long it takes, and what goes wrong at which result. */
export interface Practice {
  slow?: number;
  /** By step, or by AI and step, such as "one 3". */
  at?: Record<string, "limit" | "failed" | "nonsense" | "leak" | "tells" | "hang" | "down" | "model" | Trouble>;
}

const PROGRAM = fileURLToPath(new URL("./practice-ai.ts", import.meta.url));

/** Two made-up AIs. They are separate programs that answer in different shapes, as real ones do. They cost nothing and
 * reach nothing. How they behave is set in the helper's own folder. */
export function practiceAi(which: "one" | "two", settings: string): Ai {
  return {
    name: `Practice AI ${which}`,
    async ask(brief, folder, signal) {
      let practice: Practice = {};
      try {
        practice = JSON.parse(readFileSync(join(settings, "practice.json"), "utf8")) as Practice;
      } catch {
        // None set: everything goes well.
      }
      const step = stepName(brief);
      appendFileSync(join(settings, "practice.log"), `${step}\n`);
      const wrong = practice.at?.[`${which} ${step}`] ?? practice.at?.[step] ?? "";
      const program = wrong === "missing" ? join(settings, "not-here") : process.execPath;
      const ran = await runProgram(program, [PROGRAM, which, String(practice.slow ?? 0), wrong], JSON.stringify(brief), folder, signal);
      if (ran.stopped === "time") return { status: "failed", message: "The AI took too long." };
      if (ran.code !== 0) return { status: "failed", message: "The AI stopped unexpectedly." };
      return which === "one" ? readOne(ran.out) : readTwo(ran.out);
    },
  };
}

/** Asks an AI. A program that can't be started is trouble with this computer. The tools are there only while it works. */
export async function askAi(ai: Ai, brief: Brief, folder: string, signal: AbortSignal, tools: Tool[] = [], hide: string[] = [], model = "", note?: Note, effort?: Effort, found?: Found): Promise<Answer> {
  let offer: Awaited<ReturnType<typeof offerTools>> | undefined;
  try {
    if (tools.length) offer = await offerTools(tools, signal, hide, note);
    const open = tools.find((t) => t.web)?.web ?? "";
    return await ai.ask({ ...brief, tools: tools.filter((t) => !t.asks && !t.web && !t.rows).map((t) => t.name), asks: tools.filter((t) => t.asks).map((t) => t.name), web: { open, search: open === "any" && !!ai.searches } }, folder, signal, offer, model, effort, found);
  } catch (e) {
    return e instanceof NotStarted ? { status: "trouble", what: "missing" } : { status: "failed", message: `${ai.name} couldn't be asked on this computer.` };
  } finally {
    offer?.close();
  }
}

const DOWN: Answer = { status: "limit", what: "down", message: "The AI's service doesn't answer right now." };
const NO_MODEL: Answer = { status: "failed", what: "model", message: "The AI doesn't have the chosen model." };
const UNREADABLE: Answer = { status: "failed", message: "The AI's answer wasn't readable." };

/** One JSON object. */
function readOne(out: string): Answer {
  try {
    const v = JSON.parse(out) as { ended: string; again_at?: number; answer?: unknown };
    if (v.ended === "ok") return { status: "ok", value: v.answer };
    if (v.ended === "usage_limit") return { status: "limit", until: v.again_at, message: "The AI reached its usage limit." };
    if (v.ended === "overloaded") return DOWN;
    if (v.ended === "no_such_model") return NO_MODEL;
    if (v.ended === "signed_out" || v.ended === "key_refused") return { status: "trouble", what: v.ended };
    return { status: "failed", message: "The AI stopped with an error." };
  } catch {
    return UNREADABLE;
  }
}

/** One event per line, with the answer as text inside the last one. */
function readTwo(out: string): Answer {
  try {
    const events = out.trim().split("\n").map((l) => JSON.parse(l) as { event: string; text?: string; retry_after_seconds?: number; code?: string });
    const last = events.at(-1);
    if (last?.event === "final") return { status: "ok", value: JSON.parse(last.text ?? "") };
    if (last?.event === "rate_limited") return { status: "limit", until: Date.now() + (last.retry_after_seconds ?? 0) * 1000, message: "The AI reached its usage limit." };
    if (last?.event === "error" && last.code === "unavailable") return DOWN;
    if (last?.event === "error" && last.code === "unknown_model") return NO_MODEL;
    if (last?.event === "error" && last.code === "login_required") return { status: "trouble", what: "signed_out" };
    if (last?.event === "error" && last.code === "invalid_key") return { status: "trouble", what: "key_refused" };
    if (last?.event === "error") return { status: "failed", message: "The AI stopped with an error." };
  } catch {
    // Answered below.
  }
  return UNREADABLE;
}
