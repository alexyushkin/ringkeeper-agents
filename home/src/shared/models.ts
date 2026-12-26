// Which model of an AI does the work. The home and the helper both use this.
import { hideSecrets } from "./secrets.ts";

export interface Model {
  /** What the AI's program or service is told. */
  id: string;
  name: string;
}

/** Claude's, by the short names its program knows and moves on to newer versions. Fable is left out on purpose: it
 * can be paid for on top of a plan, and without a person there its program doesn't ask first.
 * Checked on December 25, 2026 against https://code.claude.com/docs/en/model-config. */
export const CLAUDE_MODELS: Model[] = [{ id: "opus", name: "Opus" }, { id: "sonnet", name: "Sonnet" }, { id: "haiku", name: "Haiku" }];
export const CLAUDE_STANDARD = "sonnet";

/** How hard a model thinks before it answers. Each AI takes these words, as far as its model knows them. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];
export const isEffort = (v: unknown): v is Effort => (EFFORTS as readonly unknown[]).includes(v);

/** How much an agent's work asks of its AI. The user chooses this, and the table below makes a model and an effort of it. */
export const LEVELS = ["light", "standard", "strong"] as const;
export type Level = (typeof LEVELS)[number];
export const isLevel = (v: unknown): v is Level => (LEVELS as readonly unknown[]).includes(v);

/** When the table was last compared with the pages it comes from. */
export const LEVELS_CHECKED = "December 25, 2026";
/** What each level is for each AI, only with what that AI's own pages offer:
 * Claude: https://code.claude.com/docs/en/model-config. Opus, Sonnet and Haiku all take low to max. Medium is for everyday
 * work, high "where verification matters".
 * Codex: https://learn.chatgpt.com/docs/models. Luna is for clear, repeatable tasks and starts with high, Astra for the hardest
 * work. Plus offers only light and medium for Astra.
 * OpenAI: https://developers.openai.com/api/docs/models. Grok: https://docs.x.ai/developers/models.
 * Groq: https://console.groq.com/docs/models. Mistral: https://docs.mistral.ai/capabilities/reasoning.
 * MiniMax: https://platform.minimax.io/docs/guides/text-models-matrix. Gemini's levels only think less or more.
 * Standard is each AI's own standard model, so it works on every plan. */
const TABLE: Record<string, Record<Level, { model: string; effort: Effort }>> = {
  Claude: { light: { model: "haiku", effort: "medium" }, standard: { model: "", effort: "medium" }, strong: { model: "opus", effort: "high" } },
  Codex: { light: { model: "gpt-6-luna", effort: "high" }, standard: { model: "", effort: "medium" }, strong: { model: "gpt-6.3-astra", effort: "medium" } },
  OpenAI: { light: { model: "gpt-6-luna", effort: "medium" }, standard: { model: "", effort: "medium" }, strong: { model: "gpt-6.3-astra", effort: "medium" } },
  Grok: { light: { model: "grok-4.3", effort: "low" }, standard: { model: "", effort: "medium" }, strong: { model: "grok-4.7", effort: "high" } },
  Groq: { light: { model: "openai/gpt-oss-20b", effort: "medium" }, standard: { model: "", effort: "medium" }, strong: { model: "openai/gpt-oss-120b", effort: "high" } },
  Mistral: { light: { model: "mistral-small-4-0-26-03", effort: "low" }, standard: { model: "", effort: "medium" }, strong: { model: "mistral-large-4-0", effort: "high" } },
  MiniMax: { light: { model: "MiniMax-M3.1-Flash", effort: "medium" }, standard: { model: "", effort: "medium" }, strong: { model: "MiniMax-M4", effort: "high" } },
};
/** For any other AI, such as OpenRouter and Ollama: the model the user chose for it, thinking less or more. Whoever asks it
 * leaves the effort out where the model doesn't know it:
 * https://openrouter.ai/docs/guides/best-practices/reasoning-tokens, https://docs.ollama.com/capabilities/thinking. */
const OTHERS: Record<Level, { model: string; effort: Effort }> = { light: { model: "", effort: "low" }, standard: { model: "", effort: "medium" }, strong: { model: "", effort: "high" } };
/** Empty model: the AI's standard one. */
export const atLevel = (ai: string, level: unknown): { model: string; effort: Effort } => (Object.hasOwn(TABLE, ai) ? TABLE[ai] : OTHERS)[isLevel(level) ? level : "standard"];
/** The table in words for the page: what each level is for these AIs. */
export const levelWords = (ais: string[]): Record<Level, string> => Object.fromEntries(LEVELS.map((l) => [l, ais.map((ai) => { const { model, effort } = atLevel(ai, l); return `${ai}: ${model ? withModel(ai, model).replace(/^.*\((.*)\)$/, "$1") : "its standard model"}, ${effort} effort`; }).join(". ")])) as Record<Level, string>;
/** MiniMax, and Gemini with either kind of key. No program can tell from a key which kind it is, so the user says it. */
export const MINIMAX = "MiniMax";
export const GEMINI = "Gemini";
export const GEMINI_FREE = "Gemini free key";
/** The models of ChatGPT and Grok with a key. A ChatGPT plan is something else: that is Codex. */
export const OPENAI = "OpenAI";
export const GROK = "Grok";
/** Open models that answer fast. Another company than the one that makes Grok. */
export const GROQ = "Groq";
export const MISTRAL = "Mistral";
/** AIs that cost money for each question. Nobody uses one without the user's OK. */
export const PAID: readonly string[] = ["OpenRouter", OPENAI, GEMINI, GROK, GROQ, MISTRAL, MINIMAX];
/** AIs no team uses until the user says yes: those that cost money, and the one that learns from what it gets. */
export const NEEDS_YES: readonly string[] = [...PAID, GEMINI_FREE];
/** They may learn from what they get, so they never work for a client. Nobody can switch that on. Mistral has a switch for
 * it, but no page says how it stands at first, and the app can't see it. */
export const OWN_ONLY: readonly string[] = [MISTRAL, MINIMAX, GEMINI_FREE];
/** They never get what was read from Google Workspace: its rules don't let others keep it or learn from it. OpenAI and
 * Grok keep every question for 30 days, and Groq some, which can be longer than the home itself may. */
export const NEVER_GOOGLE: readonly string[] = [OPENAI, GEMINI, GROK, GROQ, MISTRAL, MINIMAX, GEMINI_FREE];
/** One of an agent's backups. Empty: what its level says. */
export interface Backup {
  ai: string;
  model: string;
  effort: Effort | "";
}
export const MAX_BACKUPS = 3;

/** The highest of these that is not above the wanted one. Empty: none. */
export const upTo = (wanted: Effort, has: readonly unknown[]): Effort | "" => EFFORTS.slice(0, EFFORTS.indexOf(wanted) + 1).findLast((e) => has.includes(e)) ?? "";

/** It goes on a command line, so it can never look like an option. */
const NAME = /^\w[\w./:-]{0,119}$/;
export const isModel = (v: unknown): v is string => typeof v === "string" && NAME.test(v);

const MOST = 100;
/** The models a computer says its AIs have, by the AI's name. Whatever isn't one is left out. */
export function readModels(v: unknown): Record<string, Model[]> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).slice(0, 20).flatMap(([ai, all]) => (/^[\w .-]{1,40}$/.test(ai) && Array.isArray(all) ? [[ai, all.slice(0, MOST).flatMap((m: Partial<Model> | null) => (isModel(m?.id)
    ? [{ id: m.id, name: hideSecrets(String(m.name ?? "")).replace(/\s+/g, " ").trim().slice(0, 60) || m.id }] : []))]] : [])));
}

const EFFORT_NAMES: Record<Effort, string> = { low: "low", medium: "medium", high: "high", xhigh: "extra high", max: "highest" };
/** "Claude (Opus, high effort)". What isn't known is left out. */
export function withModel(ai: string, model: unknown, effort?: unknown): string {
  const more = [isModel(model) ? (ai === "Claude" && CLAUDE_MODELS.find((m) => m.id === model)?.name) || model : "", isEffort(effort) ? `${EFFORT_NAMES[effort]} effort` : ""].filter(Boolean);
  return more.length ? `${ai} (${more.join(", ")})` : ai;
}

/** The AI that makes pictures, whatever AI the agent uses for the rest. Tried for real on December 25, 2026 with version
 * 0.174.0 of its program and a ChatGPT plan. What a picture takes from the plan: https://learn.chatgpt.com/docs/pricing. */
export const PAINTER = "Codex";
/** All that can make pictures, the plan before what costs money for each. */
export const PAINTERS = [PAINTER, "OpenRouter"];
