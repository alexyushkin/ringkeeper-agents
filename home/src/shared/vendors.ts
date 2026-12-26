// The AIs that are asked with a key of the user's in the format OpenAI made. Each is one entry here: its address, its
// models and what they cost. The user can't type an address, so a key goes to its own vendor and nowhere else.
// Checked on December 25, 2026. Nobody has tried any of them for real yet.
import { GEMINI, GEMINI_FREE, MINIMAX, PAID } from "./models.ts";
import type { Effort } from "./models.ts";
import type { Price } from "./spend.ts";

export interface VendorModel {
  id: string;
  name: string;
  price: Price;
  /** How hard it can be told to think. */
  efforts: readonly Effort[];
}
export interface Vendor {
  url: string;
  /** The first one does the work when nothing else is chosen. */
  models: readonly VendorModel[];
  /** It promises an answer in the shape it is given. Without that, a wrong one is asked for once more. */
  shapes: boolean;
}

/** https://platform.minimax.io/docs/api-reference/text-openai-api and .../docs/guides/pricing-paygo. It says a picture
 * takes "up to ~15k+" tokens. */
const minimax: Vendor = {
  url: "https://api.minimax.io/v1", shapes: false,
  models: [
    { id: "MiniMax-M4", name: "MiniMax-M4", price: { input: 0.8, cached: 0.05, output: 3.1, picture: 20_000 }, efforts: ["low", "medium", "high", "xhigh", "max"] },
    { id: "MiniMax-M3.1-Flash", name: "MiniMax-M3.1-Flash", price: { input: 0.15, cached: 0.015, output: 0.6, picture: 20_000 }, efforts: ["low", "medium", "high", "xhigh", "max"] },
  ],
};

/** https://aistudio.google.com/docs/openai, .../docs/pricing and .../docs/media-resolution. Where a price goes up on a day
 * that is already known, the higher one counts from the start: 3.8 Flash from January 1, 2027, and what Gemini 4 keeps in
 * mind from January 12, 2027. */
const gemini: Vendor = {
  url: "https://generativelanguage.googleapis.com/v1beta/openai", shapes: true,
  models: [
    { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", price: { input: 1.875, cached: 0.075, output: 7.5, picture: 2_240 }, efforts: ["low", "medium", "high", "xhigh"] },
    { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", price: { input: 1.5, cached: 0.15, output: 7.5, picture: 2_240 }, efforts: ["low", "medium", "high"] },
  ],
};

const VENDORS: Record<string, Vendor> = { [MINIMAX]: minimax, [GEMINI]: gemini, [GEMINI_FREE]: gemini };
export const vendorOf = (ai: string): Vendor | undefined => (Object.hasOwn(VENDORS, ai) ? VENDORS[ai] : undefined);
export const VENDOR_NAMES = Object.keys(VENDORS);
/** The app counts what its key spends, because the vendor can't stop it in time. */
export const isCounted = (ai: string): boolean => !!vendorOf(ai) && PAID.includes(ai);
export const vendorModel = (ai: string, model: string): VendorModel | undefined => vendorOf(ai)?.models.find((m) => m.id === model);
