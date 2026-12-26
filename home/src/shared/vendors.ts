// The AIs that are asked with a key of the user's in the format OpenAI made. Each is one entry here: its address, its
// models and what they cost. The user can't type an address, so a key goes to its own vendor and nowhere else.
// Checked on December 25, 2026. Nobody has tried any of them for real yet.
import { GEMINI, GEMINI_FREE, GROK, GROQ, MINIMAX, MISTRAL, OPENAI, PAID } from "./models.ts";
import type { Effort } from "./models.ts";
import type { Price } from "./spend.ts";

export interface VendorModel {
  id: string;
  name: string;
  price: Price;
  /** How hard it can be told to think. */
  efforts: readonly Effort[];
  /** It uses tools only when it doesn't think. */
  toolsUnthinking?: true;
  /** It can't look at pictures. */
  blind?: true;
}
export interface Vendor {
  url: string;
  /** The first one does the work when nothing else is chosen. */
  models: readonly VendorModel[];
  /** It promises an answer in the shape it is given, or only when it has no tools. Without that, a wrong one is asked for
   * once more. */
  shapes: boolean | "without tools";
  /** Where the user makes a key. */
  keys: string;
  /** Tokens for thinking come on top of the longest answer. This many are set aside for them. */
  thinking?: number;
  /** What it calls the longest answer, if not max_completion_tokens. */
  most?: "max_tokens";
  /** Its pages don't say that it takes back what it was thinking, so only what it said and asked for goes back. */
  forgets?: true;
  /** What every question to it says besides. */
  says?: Record<string, unknown>;
}

/** https://platform.minimax.io/docs/api-reference/text-openai-api and .../docs/guides/pricing-paygo. It says a picture
 * takes "up to ~15k+" tokens. */
const minimax: Vendor = {
  url: "https://api.minimax.io/v1", shapes: false, keys: "https://platform.minimax.io/console/keys",
  models: [
    { id: "MiniMax-M4", name: "MiniMax-M4", price: { input: 0.8, cached: 0.05, output: 3.1, picture: 20_000 }, efforts: ["low", "medium", "high", "xhigh", "max"] },
    { id: "MiniMax-M3.1-Flash", name: "MiniMax-M3.1-Flash", price: { input: 0.15, cached: 0.015, output: 0.6, picture: 20_000 }, efforts: ["low", "medium", "high", "xhigh", "max"] },
  ],
};

/** https://aistudio.google.com/docs/openai, .../docs/pricing and .../docs/media-resolution. Where a price goes up on a day
 * that is already known, the higher one counts from the start: 3.8 Flash from January 1, 2027, and what Gemini 4 keeps in
 * mind from January 12, 2027. */
const gemini: Vendor = {
  url: "https://generativelanguage.googleapis.com/v1beta/openai", shapes: true, keys: "https://aistudio.google.com/apikey",
  models: [
    { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", price: { input: 1.875, cached: 0.075, output: 7.5, picture: 2_240 }, efforts: ["low", "medium", "high", "xhigh"] },
    { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", price: { input: 1.5, cached: 0.15, output: 7.5, picture: 2_240 }, efforts: ["low", "medium", "high"] },
  ],
};

/** https://developers.openai.com/api/docs/pricing, .../docs/models and .../api/reference/resources/chat. What goes in counts
 * at the higher price for remembering it, because its answer doesn't say how much of it that was. A picture's most is its
 * page's 30,000 patches with the 1.2 tokens for each that it names for gpt-6-astra. */
const openai: Vendor = {
  url: "https://api.openai.com/v1", shapes: true, keys: "https://platform.openai.com/api-keys", says: { store: false },
  models: [
    { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", price: { input: 2.5, cached: 0.1, output: 10, picture: 36_000, long: { from: 272_000, input: 5, cached: 0.2, output: 15 } }, efforts: ["low", "medium", "high", "xhigh", "max"] },
    { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", price: { input: 10, cached: 0.4, output: 40, picture: 36_000, long: { from: 272_000, input: 20, cached: 0.8, output: 60 } }, efforts: ["low", "medium", "high", "xhigh", "max"] },
    { id: "gpt-6-luna", name: "GPT-6 Luna", price: { input: 0.125, cached: 0.01, output: 0.5, picture: 36_000, long: { from: 272_000, input: 0.25, cached: 0.02, output: 0.75 } }, efforts: ["low", "medium", "high", "xhigh", "max"], toolsUnthinking: true },
  ],
};

/** https://docs.x.ai/developers/pricing, .../developers/models and .../rest-api-reference/inference/chat-completions. Its limit
 * for an answer leaves the thinking out, so more is set aside. The most a picture counts as isn't stated: this is a guess
 * on the high side. An answer says what it cost, and the higher number counts. */
const grok: Vendor = {
  url: "https://api.grok.com/v1", shapes: false, keys: "https://console.x.ai/team/default/api-keys", thinking: 64_000,
  models: [
    { id: "grok-4.7", name: "Grok 4.7", price: { input: 2, cached: 0.5, output: 6, picture: 36_000, long: { from: 200_000, input: 4, cached: 1, output: 12 } }, efforts: ["low", "medium", "high", "xhigh"] },
    { id: "grok-4.3", name: "Grok 4.3", price: { input: 1.25, cached: 0.2, output: 2.5, picture: 36_000, long: { from: 200_000, input: 2.5, cached: 0.4, output: 5 } }, efforts: ["low", "medium", "high", "xhigh"] },
  ],
};

/** https://console.groq.com/docs/api-reference, .../docs/models, .../docs/structured-outputs and .../docs/spend-limits. Not to be
 * mixed up with Grok. Whether the thinking is in the number for what came out isn't stated, so more is set aside, up to
 * the longest answer there is. */
const groq: Vendor = {
  url: "https://api.groq.com/openai/v1", shapes: "without tools", keys: "https://console.groq.com/keys", thinking: 50_000, forgets: true,
  models: [
    { id: "openai/gpt-oss-120b", name: "GPT-OSS 120B", price: { input: 0.33, cached: 0.17, output: 0.71, picture: 0 }, efforts: ["low", "medium", "high"], blind: true },
    { id: "openai/gpt-oss-20b", name: "GPT-OSS 20B", price: { input: 0.17, cached: 0.09, output: 0.36, picture: 0 }, efforts: ["low", "medium", "high"], blind: true },
  ],
};

/** https://docs.mistral.ai/api/endpoint/chat, .../models, .../capabilities/reasoning and https://mistral.ai/pricing. Its pages name two
 * different words for the shape of an answer, so it is only told in the question. Small has no lower price for what it keeps
 * in mind. The most a picture counts as is stated only for older models: this is a guess on the high side. */
const mistral: Vendor = {
  url: "https://api.mistral.ai/v1", shapes: false, keys: "https://console.mistral.ai/api-keys", most: "max_tokens",
  models: [
    { id: "mistral-large-4-0", name: "Mistral Large 4", price: { input: 0.7, cached: 0.07, output: 2.1, picture: 20_000 }, efforts: ["low", "medium", "high"] },
    { id: "mistral-small-4-0-26-03", name: "Mistral Small 4", price: { input: 0.15, cached: 0.15, output: 0.6, picture: 20_000 }, efforts: ["high"] },
  ],
};

const VENDORS: Record<string, Vendor> = { [OPENAI]: openai, [GEMINI]: gemini, [GROK]: grok, [GROQ]: groq, [MISTRAL]: mistral, [MINIMAX]: minimax, [GEMINI_FREE]: gemini };
export const vendorOf = (ai: string): Vendor | undefined => (Object.hasOwn(VENDORS, ai) ? VENDORS[ai] : undefined);
export const VENDOR_NAMES = Object.keys(VENDORS);
/** How a key begins, where that says whose it is. */
const STARTS: [RegExp, string, string[]][] = [[/^sk-or-/, "OpenRouter", ["OpenRouter"]], [/^sk-ant-/, "Anthropic", []], [/^xai-/, GROK, [GROK]], [/^gsk_/, GROQ, [GROQ]], [/^AIza/, "Google", [GEMINI, GEMINI_FREE]]];
/** What is wrong with a key by its looks, so that it never goes to another vendor. Empty: nothing. */
export function wrongKey(ai: string, key: string): string {
  if (ai === "OpenRouter") return /^sk-or-[\w-]{20,}$/.test(key) ? "" : "That isn't an OpenRouter key. It starts with sk-or-.";
  const other = STARTS.find(([start, , ais]) => start.test(key) && !ais.includes(ai));
  if (other) return `That is a key for ${other[1]}, not for ${ai}.`;
  return /^[\w.-]{20,300}$/.test(key) ? "" : `That isn't a key for ${ai}. Copy it again, whole.`;
}
/** The app counts what its key spends, because the vendor can't stop it in time. */
export const isCounted = (ai: string): boolean => !!vendorOf(ai) && PAID.includes(ai);
export const vendorModel = (ai: string, model: string): VendorModel | undefined => vendorOf(ai)?.models.find((m) => m.id === model);
