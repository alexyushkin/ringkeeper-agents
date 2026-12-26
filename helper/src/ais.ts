// Which AIs this computer uses, and choosing them.
import { OLLAMA, OPENROUTER, fits, look } from "../../home/src/shared/chat.ts";
import { practiceAi } from "./ai.ts";
import type { Ai } from "./ai.ts";
import { GEMINI, GEMINI_FREE, GROK, GROQ, MINIMAX, MISTRAL, OPENAI } from "../../home/src/shared/models.ts";
import { VENDOR_NAMES, vendorOf, wrongKey } from "../../home/src/shared/vendors.ts";
import { chatAi, send, serviceOf } from "./chat-ai.ts";
import type { Chosen } from "./chat-ai.ts";
import { CLAUDE, claudeAi, findClaude } from "./claude.ts";
import { Refused } from "./client.ts";
import { CODEX, codexAi, findCodex } from "./codex.ts";
import { letsOut } from "./locked.ts";
import { NotStarted } from "./program.ts";
import type { Settings } from "./store.ts";
import { troubleText } from "../../home/src/shared/trouble.ts";

/** What the user types, and what it is called. */
export const NAMES: Record<string, string> = { one: "Practice AI one", two: "Practice AI two", claude: CLAUDE, codex: CODEX, openrouter: OPENROUTER, openai: OPENAI, gemini: GEMINI, grok: GROK, groq: GROQ, mistral: MISTRAL, minimax: MINIMAX, "gemini-free": GEMINI_FREE, ollama: OLLAMA };
/** These are asked directly, so the user chooses a model. */
export const DIRECT = [OPENROUTER, ...VENDOR_NAMES, OLLAMA];

export function named(which: string): string {
  const name = Object.hasOwn(NAMES, which) ? NAMES[which] : undefined;
  if (!name) throw new Refused("The AI should be one, two, claude, codex, openrouter, openai, gemini, grok, groq, mistral, minimax, gemini-free or ollama.");
  return name;
}

/** By its name in the settings. */
export function aiNamed(name: string, folder: string, chosen: Settings["chosen"]): Ai {
  if (name === CLAUDE || name === CODEX) {
    const program = name === CLAUDE ? findClaude() : findCodex();
    return (name === CLAUDE ? claudeAi : codexAi)({ settings: folder, program, letsOut: () => letsOut(name === CLAUDE ? "claude" : "codex", program, folder) });
  }
  if (DIRECT.includes(name)) return chatAi(serviceOf(name, chosen?.[name] ?? { model: "" }), folder);
  return practiceAi(name.endsWith("two") ? "two" : "one", folder);
}

/** What stands in the way of using it here, in plain words. This asks the AI nothing. */
export async function inTheWay(ai: Ai): Promise<string> {
  if (!ai.ready) return "";
  try {
    const a = await ai.ready();
    return a ? (a.detail ?? `${troubleText(a.what, ai.name, "this computer")}.`) : "";
  } catch (e) {
    return e instanceof NotStarted ? `${troubleText("missing", ai.name, "this computer")}.` : `${ai.name}${NOT_KNOWN}`;
  }
}

/** Its program gave no answer in time, such as right after the computer was started. That says nothing about the AI itself. */
const NOT_KNOWN = " couldn't be checked on this computer. It is looked at again every minute.";

/** Tells what stands in the way of each AI, and looks again until that is known. It would otherwise be said long after it was true. */
export function lookUntilKnown(look: () => Promise<string[]>, tell: (wrong: string[]) => void, wait = 60_000): { first: Promise<void>; stop: () => void } {
  let over = false, timer: NodeJS.Timeout | undefined;
  const again = async () => {
    const wrong = await look();
    if (over) return;
    tell(wrong);
    if (wrong.some((w) => w.endsWith(NOT_KNOWN))) timer = setTimeout(() => void again().catch(() => {}), wait);
  };
  return { first: again(), stop: () => {
    over = true;
    clearTimeout(timer);
  } };
}

/** The keys that must never come out of this computer. */
export const keysOf = (s: Settings): string[] => Object.values(s.chosen ?? {}).flatMap((c) => (c.key ? [c.key] : []));

/** Checks a model, and the key if there is one, before it is kept. */
export async function choose(name: string, model: string | undefined, askKey: () => Promise<string>, before?: Chosen): Promise<Chosen> {
  const vendor = vendorOf(name), wanted = model?.trim() || before?.model || vendor?.models[0].id;
  if (!wanted) throw new Refused(name === OPENROUTER ? "Say which model. Its name is on openrouter.ai/models, such as maker/model." : "Say which model. The command ollama list shows the ones you have.");
  if (!/^[\w./:-]{1,120}$/.test(wanted)) throw new Refused(`"${wanted}" isn't the name of a model.`);
  const c: Chosen = { model: wanted };
  if (vendor || name === OPENROUTER) {
    c.key = before?.key ?? (await askKey()).trim();
    const not = wrongKey(name, c.key);
    if (not) throw new Refused(not);
  }
  const s = serviceOf(name, c), signal = AbortSignal.timeout(60_000);
  const wrong = await look(s, send, signal);
  if (wrong) throw new Refused(wrong.status === "trouble" ? (wrong.detail ?? `${name} doesn't accept this key.`) : wrong.message);
  const not = await fits(s, send, signal);
  if (not) throw new Refused(not);
  return c;
}

/** Reads a key without showing it. It is never part of a command: other programs can read those, and the window keeps them. */
export function readKey(question: string, from = process.stdin): Promise<string> {
  process.stdout.write(question);
  return new Promise((done, no) => {
    let typed = "";
    const shown = from.isTTY;
    if (shown) from.setRawMode(true);
    const end = (how: () => void) => {
      if (shown) from.setRawMode(false);
      from.off("data", hear).pause();
      process.stdout.write("\n");
      how();
    };
    const hear = (d: string) => {
      for (const c of d) {
        if (c === "\r" || c === "\n") return end(() => done(typed));
        if (c === "\u0003") return end(() => no(new Refused("Nothing was changed.")));
        if (c === "\b" || c === "\u007f") typed = typed.slice(0, -1);
        else if (c >= " ") typed += c;
      }
    };
    from.setEncoding("utf8").on("data", hear).once("end", () => done(typed)).resume();
  });
}
