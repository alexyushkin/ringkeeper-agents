// What the page about AI models shows: the notes, put next to what the user's agents use. It only reads. Nothing here changes a
// model, a level, a limit or a setting, and no agent ever gets any of it.
import { OLLAMA, OPENROUTER } from "./shared/chat.ts";
import { dataUse } from "./shared/data-use.ts";
import { JOBS, canUse, dayAt, forClients } from "./shared/model-notes.ts";
import type { ModelNote, Way } from "./shared/model-notes.ts";
import { CLAUDE_STANDARD } from "./shared/models.ts";
import { vendorModel, vendorOf } from "./shared/vendors.ts";

const DAY = 86_400_000;
/** A model is new for this long, and a note may be out of date after it. */
const FRESH = 60 * DAY;
/** The typical job the prices are compared with. The thinking counts as what comes out. */
export const TYPICAL = { in: 10_000, out: 5_000 };

/** One model an agent works with. model: empty when its AI has a standard one that nobody names. */
export interface UsedModel { ai: string; model: string; by: string[]; /** Only as a backup. */ backup: string[] }

/** What the home knows by itself. */
export const standardOf = (ai: string): string => (ai === "Claude" ? CLAUDE_STANDARD : vendorOf(ai)?.models[0].id ?? "");
const paidBy = (ai: string): "plan" | "computer" | "key" => (ai === "Claude" || ai === "Codex" ? "plan" : ai === OLLAMA || /^practice ai\b/i.test(ai) ? "computer" : "key");

/** Dollars for a typical job. The price the app counts with comes before the note's. null: not known, or no dollars. */
export function costOf(ai: string, id: string, n: ModelNote | null): number | null {
  if (paidBy(ai) !== "key") return null;
  const p = vendorModel(ai, id)?.price, price = p ? { in: p.input, out: p.output } : n?.price;
  return price ? (TYPICAL.in * price.in + TYPICAL.out * price.out) / 1e6 : null;
}

const noteOf = (notes: ModelNote[], u: UsedModel): ModelNote | null => (u.model ? notes.find((n) => n.ways.some((w) => w.ai === u.ai && w.id === u.model)) ?? null : null);
const lately = (day: string, now: number) => now - dayAt(day) < FRESH;
const isNew = (n: ModelNote, now: number) => n.happened.some((h) => h.what === "new" && lately(h.day, now) && dayAt(h.day) <= now + DAY);

export interface ShownModel extends Omit<ModelNote, "ways" | "app"> {
  ways: { by: Way["by"]; ai: string; can: ReturnType<typeof canUse>; data: string; clients: string; cost: number | null; /** What the app counts with, where that isn't the vendor's price. */ counts: { in: number; out: number } | null }[];
  group: "used" | "new" | "other";
  by: string[];
  backup: string[];
  fresh: boolean;
  /** The day its oldest source was read. */
  checked: string;
  old: boolean;
}
export interface ShownModels {
  jobs: Record<string, string>;
  typical: typeof TYPICAL;
  notes: ShownModel[];
  /** What the agents use now, for the comparison. */
  used: { name: string; ai: string; paid: ReturnType<typeof paidBy>; cost: number | null; by: string[]; backup: string[]; noted: boolean; /** Which model it is. */ known: boolean }[];
  /** When the notes were last read from GitHub. */
  at: number | null;
  trouble: NotesTrouble;
}
/** down: GitHub didn't answer. broken: what came can't be used. newer: it needs a newer version of the home. */
export type NotesTrouble = "" | "down" | "broken" | "newer";

const training = { no: "It isn't used for training.", yes: "It is used for training.", "can be switched off": "It may be used for training unless you switch that off.", "not known": "Whether it is used for training isn't known." };
/** For an AI the app knows, only the app's own words count. OpenRouter hands on to others, so there the note tells more. */
const dataWords = (w: Way): string => {
  const known = vendorOf(w.ai) || ["Claude", "Codex", OLLAMA, OPENROUTER].includes(w.ai) ? dataUse(w.ai) : "";
  return known && w.ai !== OPENROUTER ? known : [known, `About this model: ${training[w.data.training]} ${w.data.kept === "not known" ? "How long it is kept isn't known." : `Kept: ${w.data.kept}.`}`].filter(Boolean).join(" ");
};

export function shownModels(notes: ModelNote[], used: UsedModel[], now: number, read: { at: number | null; trouble: NotesTrouble }): ShownModels {
  const shown = notes.map((n): ShownModel => {
    const { ways, app: _, ...rest } = n, mine = used.filter((u) => noteOf(notes, u) === n), fresh = isNew(n, now);
    const checked = Object.values(n.sources).map((s) => s.day).sort()[0];
    return {
      ...rest, group: mine.length ? "used" : fresh ? "new" : "other", fresh, checked, old: !lately(checked, now),
      by: [...new Set(mine.flatMap((u) => u.by))], backup: [...new Set(mine.flatMap((u) => u.backup))],
      ways: ways.map((w) => {
        const p = vendorModel(w.ai, w.id)?.price;
        return { by: w.by, ai: w.ai, can: canUse(n, w), data: dataWords(w), clients: forClients(w).text, cost: costOf(w.ai, w.id, n), counts: p && (p.input !== n.price?.in || p.output !== n.price?.out) ? { in: p.input, out: p.output } : null };
      }),
    };
  });
  return {
    jobs: JOBS, typical: TYPICAL, notes: shown, ...read,
    used: used.map((u) => {
      const n = noteOf(notes, u);
      return { name: n?.model ?? (u.model ? vendorModel(u.ai, u.model)?.name ?? u.model : `${u.ai}'s standard model`), ai: u.ai, paid: paidBy(u.ai), cost: costOf(u.ai, u.model, n), by: u.by, backup: u.backup, noted: !!n, known: !!u.model };
    }),
  };
}

export interface ModelLine { text: string; /** What OK closes. */ keys: string[] }
const names = (all: string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
const dayWords = (day: string) => new Date(dayAt(day)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** One line for the first page, only when it matters to this user: something about a model an agent uses, or a new model of an
 * AI the user has. have: the AIs that are connected. closed: what the user already pressed OK for. */
export function modelLine(notes: ModelNote[], used: UsedModel[], have: string[], closed: string[], now: number): ModelLine | null {
  const keys: string[] = [], parts: string[] = [], fresh: string[] = [];
  for (const n of notes) {
    const mine = used.filter((u) => noteOf(notes, u) === n), who = names([...new Set(mine.flatMap((u) => [...u.by, ...u.backup]))]);
    const open = (what: string) => n.happened.filter((h) => h.what === what && lately(h.day, now) && !closed.includes(`${n.id}|${what}|${h.day}`));
    const take = (what: string, day: string) => keys.push(`${n.id}|${what}|${day}`);
    if (mine.length) {
      for (const h of open("ending")) { take("ending", h.day); parts.push(`${n.model} ${dayAt(h.day) > now ? "will be" : "was"} shut down on ${dayWords(h.day)}, and ${who} uses it.`); }
      for (const h of open("data")) { take("data", h.day); parts.push(`The data rules of ${n.model} changed, and ${who} uses it.`); }
    } else if (isNew(n, now) && n.ways.some((w) => have.includes(w.ai) && canUse(n, w) === "yes")) for (const h of open("new")) { take("new", h.day); fresh.push(n.model); }
  }
  if (fresh.length) parts.push(`New from an AI you have: ${names([...new Set(fresh)])}.`);
  return parts.length ? { text: parts.join(" "), keys } : null;
}
