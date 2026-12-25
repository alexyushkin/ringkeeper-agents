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

/** It goes on a command line, so it can never look like an option. */
const NAME = /^\w[\w./:-]{0,119}$/;
export const isModel = (v: unknown): v is string => typeof v === "string" && NAME.test(v);

const MOST = 100;
/** The models a computer says its AIs have, by the AI's name. Whatever isn't one is left out. */
export function readModels(v: unknown): Record<string, Model[]> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).slice(0, 10).flatMap(([ai, all]) => (/^[\w .-]{1,40}$/.test(ai) && Array.isArray(all) ? [[ai, all.slice(0, MOST).flatMap((m: Partial<Model> | null) => (isModel(m?.id)
    ? [{ id: m.id, name: hideSecrets(String(m.name ?? "")).replace(/\s+/g, " ").trim().slice(0, 60) || m.id }] : []))]] : [])));
}

/** "Claude (Opus)". Without a model only the AI. */
export const withModel = (ai: string, model: unknown): string => (isModel(model) ? `${ai} (${(ai === "Claude" && CLAUDE_MODELS.find((m) => m.id === model)?.name) || model})` : ai);
