// Which AI does a job: the agent's main one, or one of its backups, and why. Everything here only reads what the home
// knows about its computers, so the same rules count for handing out work and for what the page says about it.
import type { Row } from "./core.ts";
import { OLLAMA, OPENROUTER } from "./shared/chat.ts";
import { GEMINI, GEMINI_FREE, GROK, GROQ, LEVELS, MINIMAX, MISTRAL, NEVER_GOOGLE, OPENAI, OWN_ONLY, PAINTER, PAINTERS, atLevel, isEffort, isLevel } from "./shared/models.ts";
import type { Backup, Effort, Level, Model } from "./shared/models.ts";
import type { Trouble } from "./shared/trouble.ts";

const MINUTE = 60_000;
/** How long normal work tries the main AI again before a backup goes on. At a limit it doesn't wait at all. */
export const PATIENCE = 10 * MINUTE;
export const RETRY = 2 * MINUTE;
/** After that a service that is down is still tried now and then. Everything else waits for the user to fix it. */
export const DOWN_AGAIN = 10 * MINUTE;

/** down: its service doesn't answer. model: it can't start the chosen model. */
export type Stop = Trouble | "down" | "model";
export interface Wrong {
  what: Stop;
  /** Since when, however often it was tried again. */
  since: number;
  /** When it is tried again by itself. Null: only once the user fixed it. */
  next: number | null;
  /** The user got an alert that a backup went on because of it. One is enough. */
  told?: true;
}

/** For an AI that may be any: a plan first, then what costs money for each question, then the local model. */
export const order = (ai: string) => [OPENROUTER, OPENAI, GEMINI, GROK, GROQ, MISTRAL, MINIMAX, GEMINI_FREE, OLLAMA].indexOf(ai);

/** Why an AI can never do this work, whatever is ticked. Empty: it can. */
export function never(ai: string, work: { own: boolean; google: boolean }): string {
  if (!work.own && OWN_ONLY.includes(ai)) return `${ai} never works for a client, because it may learn from what it gets`;
  return work.google && NEVER_GOOGLE.includes(ai) ? `${ai} never gets what was read from Google` : "";
}

export const aisOf = (h: Row) => JSON.parse(String(h.ais)) as string[];
/** The models each AI of a computer has, as far as that computer said. */
export const modelsOf = (h: Row) => JSON.parse(String(h.models)) as Record<string, Model[]>;
/** Until when each AI that ran out of capacity rests. The helper's resting_until is the first of these. */
export const restsOf = (h: Row) => JSON.parse(String(h.rests)) as Record<string, number>;
/** What is wrong on a computer: with a whole AI by its name, with one model by both. Before version 10 it was only the kind. */
export const wrongsOf = (h: Row): Record<string, Wrong> => Object.fromEntries(Object.entries(JSON.parse(String(h.trouble)) as Record<string, Wrong | Trouble>).map(([k, w]) => [k, typeof w === "string" ? { what: w, since: 0, next: null } : w]));
export const modelKey = (ai: string, model: string) => `${ai}|${model}`;

/** The AIs of a computer with nothing wrong. */
export const usable = (h: Row) => { const w = wrongsOf(h); return aisOf(h).filter((a) => !Object.hasOwn(w, a)); };
/** The AIs of a computer that can be asked right now, also to see whether one that had a problem works again. */
export const free = (h: Row, now: number) => { const w = wrongsOf(h), r = restsOf(h); return aisOf(h).filter((a) => !(r[a] > now) && (!Object.hasOwn(w, a) || due(w[a], now))); };
const due = (w: Wrong, now: number) => w.next !== null && w.next <= now;

export function wrongAgain(was: Wrong | undefined, what: Stop, now: number): Wrong {
  const since = was?.since ?? now;
  return { ...(was?.told ? { told: true } : {}), what, since, next: what === "unsafe" ? null : now - since < PATIENCE ? now + RETRY : what === "down" ? now + DOWN_AGAIN : null };
}

/** One way to do a job. */
export interface Pick {
  ai: string;
  /** Empty: the AI's standard one. */
  model: string;
  effort: Effort | "";
  /** The user or a level other than Standard chose the effort, so a computer that doesn't know efforts can't do it right. */
  exact: boolean;
  /** 0: the main one. For an agent that may use any AI, all of them. */
  at: number;
  /** Only for urgent work that found nothing at the agent's own level. */
  lower?: Level;
}

/** An agent's backups in their order. Up to version 9 there was one at most. */
export function backupsOf(a: Row): Backup[] {
  const list = JSON.parse(String(a.backups)) as Backup[];
  return list.length || !a.backup_ai ? list : [{ ai: String(a.backup_ai), model: String(a.backup_model), effort: "" }];
}

const pickOf = (ai: string, model: string, effort: unknown, level: unknown, at: number): Pick => {
  const says = atLevel(ai, level), own = isEffort(effort) ? effort : "";
  // With a model of the user's own, the level says nothing about it.
  return { ai, model: model || says.model, effort: own || (model ? "" : says.effort), exact: own !== "" || (!model && isLevel(level) && level !== "standard"), at };
};

/** Every way an agent's work may be done, in order. any: what it may use if it isn't tied to one AI. */
export function waysOf(a: Row, any: string[], level: unknown = a.level): Pick[] {
  if (a.main_ai === "any") return any.toSorted((x, y) => order(x) - order(y)).map((ai) => pickOf(ai, "", "", level, 0));
  return [{ ai: String(a.main_ai), model: String(a.main_model), effort: a.main_effort }, ...backupsOf(a)].map((b, i) => pickOf(b.ai, b.model, b.effort, level, i));
}

/** The ways to make a picture. The level says nothing here: another model makes the picture itself. What the user chose for
 * these AIs by name counts. Codex makes them unless OpenRouter is the agent's main AI, and OpenRouter, which costs money for
 * each, only for an agent that names it or may use any. has: those that are connected and allowed. */
export function painterWay(a: Row, has: string[] = PAINTERS): Pick[] {
  const any = a.main_ai === "any", codex = { ai: PAINTER, model: "", effort: "" };
  const listed = [{ ai: String(a.main_ai), model: String(a.main_model), effort: a.main_effort }, ...backupsOf(a)].filter((b) => PAINTERS.includes(b.ai));
  const all = any ? PAINTERS.map((ai) => ({ ai, model: "", effort: "" as unknown })) : listed.some((b) => b.ai === PAINTER) || PAINTERS.includes(String(a.main_ai)) ? listed : [codex, ...listed];
  const here = all.filter((b) => has.includes(b.ai));
  // With none of them, the job says what it waits for.
  return (here.length ? here : all.slice(0, 1)).map((b, i) => {
    const effort = isEffort(b.effort) ? b.effort : "";
    return { ai: b.ai, model: b.model, effort, exact: effort !== "", at: any ? 0 : i };
  });
}

const hasModel = (h: Row, p: Pick) => { const has = modelsOf(h)[p.ai]; return !p.model || !has?.length || has.some((m) => m.id === p.model); };
/** Whether a computer can do it this way right now. One that said nothing about its models may have it: then trying shows it. */
export function canUse(h: Row, p: Pick, now: number): boolean {
  const w = wrongsOf(h)[modelKey(p.ai, p.model)];
  return free(h, now).includes(p.ai) && hasModel(h, p) && (!w || due(w, now));
}

/** Why one way can't be used now. */
export interface Out {
  pick: Pick;
  what: Stop | "limit";
  computer: Row;
}

export interface About {
  now: number;
  urgent: boolean;
  /** Since when the job is there. */
  since: number;
  /** The computers that may have the job, and which of them are on. */
  computers: Row[];
  on: (h: Row) => boolean;
}

/** Why this way is out: on at least one computer something is wrong that lets a backup in, and no computer that is on can use
 * it, or is still trying again. A computer that is only off is no reason, and neither is one that isn't set up safely. */
export function outBecause(p: Pick, a: About): Out | null {
  let out: Out | null = null;
  for (const h of a.computers.filter((x) => aisOf(x).includes(p.ai))) {
    const w = wrongsOf(h)[p.ai] ?? wrongsOf(h)[modelKey(p.ai, p.model)];
    const what = restsOf(h)[p.ai] > a.now ? "limit" : w ? w.what : hasModel(h, p) ? null : "model";
    if (what === "unsafe") continue;
    const waits = what === "limit" || (what !== null && (a.urgent || a.now - (w?.since ?? a.since) >= PATIENCE));
    if (waits) out ??= { pick: p, what, computer: h };
    else if (a.on(h)) return null;
  }
  return out;
}

/** The ways this job may be done now, the best first, and why the ones before them are out. */
export function choose(ways: Pick[], lower: Pick[], a: About): { ways: Pick[]; outs: Out[] } {
  const open: Pick[] = [], outs: Out[] = [];
  const ready = (p: Pick) => a.computers.some((h) => a.on(h) && canUse(h, p, a.now));
  for (const p of ways) {
    open.push(p);
    const out = outBecause(p, a);
    if (out) outs.push(out);
    // The main one keeps the job unless it is out. A backup nobody could use now doesn't hold up the next one.
    if (ways.some((w) => w.at > 0) && (p.at ? ready(p) : !out)) return { ways: open, outs };
  }
  // Only once everything at its own level is out, never because a computer is off.
  if (a.urgent && outs.length && !open.some(ready)) open.push(...lower.filter((l) => !ways.some((w) => w.ai === l.ai && w.model === l.model && w.effort === l.effort)));
  return { ways: open, outs };
}

/** The level below, or null for the lowest. */
export const below = (level: unknown): Level | null => LEVELS[LEVELS.indexOf(isLevel(level) ? level : "standard") - 1] ?? null;
export const LEVEL_NAMES: Record<Level, string> = { light: "Light", standard: "Standard", strong: "Strong" };

/** "Claude is signed out". */
export function whyOut({ pick: { ai, model }, what }: Out): string {
  if (what === "limit") return `${ai} is out of capacity`;
  if (what === "down") return `${ai} doesn't answer`;
  if (what === "signed_out") return `${ai} is signed out`;
  if (what === "key_refused") return `the key for ${ai} was refused`;
  if (what === "model") return `${ai} can't start ${model ? `the model ${model}` : "its model"}`;
  return `${ai} can't be started`;
}
