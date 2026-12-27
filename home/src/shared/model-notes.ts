// The notes about AI models: models/notes.json in this repo, which every home reads from GitHub. docs/MODEL-NOTES.md says how
// they are written. To the home they are text to show and nothing else. Whatever doesn't fit is left out, note by note.
import { OLLAMA, OPENROUTER } from "./chat.ts";
import { CLAUDE_MODELS, OWN_ONLY } from "./models.ts";
import { vendorModel, vendorOf } from "./vendors.ts";

/** How the file is laid out. A new field doesn't change this number, because a home leaves out what it doesn't know. */
export const NOTES_FORMAT = 1;
/** The longest file a home reads. */
export const MOST_NOTES_TEXT = 400_000;
const MOST_NOTES = 150;

export const JOBS = {
  lead: "Leading a team", web: "Finding and reading web pages", screen: "Screening many documents", write: "Writing",
  check: "Checking results", long: "Long documents", pictures: "Pictures",
} as const;
export type JobKind = keyof typeof JOBS;
export type Fit = "good" | "could" | "no" | "not known";
export type Known = "yes" | "no" | "not known";
export type Training = "no" | "yes" | "can be switched off" | "not known";

/** Every fact names its sources by their short names. */
export interface Said { text: string; from: string[] }
export interface Way {
  by: "plan" | "key" | "OpenRouter" | "computer";
  /** The AI as this app calls it, and the model as that AI calls it. */
  ai: string;
  id: string;
  data: { training: Training; /** "30 days", or "not known". */ kept: string; clients: boolean; from: string[] };
}
export interface Happened extends Said { what: "new" | "price" | "ending" | "data"; day: string }
export interface Source { url: string; /** Who says it: the vendor, or others who tested it. */ by: "vendor" | "others"; day: string }
export interface ModelNote {
  id: string;
  vendor: string;
  model: string;
  ways: Way[];
  /** Whether this app can use it, where the app can't tell by itself. */
  app: Known;
  happened: Happened[];
  /** US dollars for a million tokens. */
  price: { in: number; out: number; more: string; from: string[] } | null;
  /** Tokens. out: null when it isn't known. */
  size: { in: number; out: number | null; from: string[] } | null;
  can: { tools: Known; shape: Known; pictures: Known; efforts: string; from: string[] } | null;
  good: Said[];
  weak: Said[];
  jobs: Record<JobKind, { fit: Fit; why: string; from: string[] }>;
  advice: string;
  sources: Record<string, Source>;
}

/** Signs nobody can see, or that turn a text around, and line breaks. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]|\udb40[\udc00-\uddef]/;
class Unfit extends Error {}
const need = (ok: unknown, why: string): void => { if (!ok) throw new Unfit(why); };
type Any = Record<string, unknown>;
const object = (v: unknown, what: string): Any => { need(v && typeof v === "object" && !Array.isArray(v), `${what} is missing or isn't a group of fields`); return v as Any; };
const text = (v: unknown, most: number, what: string): string => {
  need(typeof v === "string" && v.trim() && v === v.trim(), `${what} is missing or empty`);
  need((v as string).length <= most, `${what} is longer than ${most} characters`);
  need(!HIDDEN.test(v as string), `${what} has a line break or a hidden sign`);
  return v as string;
};
const list = (v: unknown, most: number, what: string): unknown[] => { need(Array.isArray(v) && v.length <= most, `${what} isn't a list of at most ${most}`); return v as unknown[]; };
const one = <T extends string>(v: unknown, of: readonly T[], what: string): T => { need(of.includes(v as T), `${what} has to be one of: ${of.join(", ")}`); return v as T; };
const amount = (v: unknown, most: number, what: string): number => { need(typeof v === "number" && v >= 0 && v <= most, `${what} isn't a number from 0 to ${most}`); return v as number; };
/** A real day, such as 2026-12-27. */
export const dayAt = (v: string): number => { const at = Date.parse(`${v}T00:00:00Z`); return /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(at) && new Date(at).toISOString().startsWith(v) ? at : NaN; };
const day = (v: unknown, what: string): string => { need(typeof v === "string" && !Number.isNaN(dayAt(v)), `${what} isn't a day such as 2026-12-27`); return v as string; };
const KNOWN = ["yes", "no", "not known"] as const;

function readNote(v: unknown): ModelNote {
  const n = object(v, "The note");
  const id = text(n.id, 60, "id");
  need(/^[a-z0-9][a-z0-9.-]*$/.test(id), "id may only have small letters, digits, dots and dashes");
  const given = Object.entries(object(n.sources, "sources"));
  need(given.length > 0 && given.length <= 20, "sources has to have 1 to 20 entries");
  const sources = Object.fromEntries(given.map(([k, x]) => {
    const s = object(x, `Source ${k}`), url = text(s.url, 300, `The link of source ${k}`);
    need(/^[a-z][a-z0-9-]{0,20}$/.test(k), `The source name ${k.slice(0, 30)} may only have small letters, digits and dashes`);
    need(/^https:\/\/[^\s@\\/]+\.[^\s@\\/]+(\/[^\s\\]*)?$/.test(url), `The link of source ${k} has to start with https://`);
    return [k, { url, by: one(s.by, ["vendor", "others"], `by of source ${k}`), day: day(s.day, `The day of source ${k}`) }];
  }));
  const from = (x: unknown, what: string): string[] => {
    const all = list(x, 6, `The sources of ${what}`) as string[];
    need(all.length > 0 && all.every((k) => typeof k === "string" && Object.hasOwn(sources, k)), `${what} needs a source that is under sources`);
    return all;
  };
  const said = (x: unknown, most: number, what: string): Said => { const s = object(x, what); return { text: text(s.text, most, what), from: from(s.from, what) }; };
  const ways = list(n.ways, 5, "ways").map((x): Way => {
    const w = object(x, "One of ways"), d = object(w.data, "data of one of ways"), unknown = d.training === "not known" && d.kept === "not known";
    return {
      by: one(w.by, ["plan", "key", "OpenRouter", "computer"], "by of one of ways"), ai: text(w.ai, 40, "ai of one of ways"), id: text(w.id, 120, "id of one of ways"),
      data: { training: one(d.training, ["no", "yes", "can be switched off", "not known"], "training"), kept: text(d.kept, 120, "kept"), clients: one(String(d.clients), ["true", "false"], "clients") === "true", from: unknown && d.from === undefined ? [] : from(d.from, "data") },
    };
  });
  need(ways.length > 0, "ways has to say how you get the model");
  const maybe = <T>(x: unknown, read: (o: Any) => T, what: string): T | null => (x === undefined || x === null ? null : read(object(x, what)));
  const jobs = object(n.jobs, "jobs");
  return {
    id, vendor: text(n.vendor, 60, "vendor"), model: text(n.model, 60, "model"), ways, app: one(n.app, KNOWN, "app"),
    happened: list(n.happened ?? [], 6, "happened").map((x) => ({ what: one(object(x, "One of happened").what, ["new", "price", "ending", "data"], "what"), day: day((x as Any).day, "day of one of happened"), ...said(x, 200, "One of happened") })),
    price: maybe(n.price, (p) => ({ in: amount(p.in, 10_000, "price in"), out: amount(p.out, 10_000, "price out"), more: p.more === undefined ? "" : text(p.more, 200, "more of price"), from: from(p.from, "price") }), "price"),
    size: maybe(n.size, (s) => ({ in: amount(s.in, 1e9, "size in"), out: s.out === undefined || s.out === null ? null : amount(s.out, 1e9, "size out"), from: from(s.from, "size") }), "size"),
    can: maybe(n.can, (c) => ({ tools: one(c.tools, KNOWN, "tools"), shape: one(c.shape, KNOWN, "shape"), pictures: one(c.pictures, KNOWN, "pictures"), efforts: text(c.efforts, 100, "efforts"), from: from(c.from, "can") }), "can"),
    good: list(n.good ?? [], 3, "good").map((x) => said(x, 160, "One of good")),
    weak: list(n.weak ?? [], 3, "weak").map((x) => said(x, 160, "One of weak")),
    jobs: Object.fromEntries(Object.keys(JOBS).map((k) => {
      const j = object(jobs[k], `The job ${k}`), fit = one(j.fit, ["good", "could", "no", "not known"] as const, `fit of ${k}`);
      return [k, { fit, why: text(j.why, 160, `why of ${k}`), from: fit === "not known" && j.from === undefined ? [] : from(j.from, `the job ${k}`) }];
    })) as ModelNote["jobs"],
    advice: text(n.advice, 200, "advice"), sources,
  };
}

export interface ReadNotes { notes: ModelNote[]; /** Why something was left out. For whoever writes the file. */ left: string[] }

/** null: nothing in it can be used. "newer": it was made for a newer home. */
export function readNotes(raw: string): ReadNotes | "newer" | null {
  let file: Any;
  try {
    if (raw.length > MOST_NOTES_TEXT) return null;
    file = object(JSON.parse(raw), "The file");
  } catch {
    return null;
  }
  if (typeof file.format === "number" && file.format > NOTES_FORMAT) return "newer";
  if (file.format !== NOTES_FORMAT || !Array.isArray(file.notes)) return null;
  const notes: ModelNote[] = [], left: string[] = file.notes.length > MOST_NOTES ? [`Only the first ${MOST_NOTES} notes are read`] : [];
  file.notes.slice(0, MOST_NOTES).forEach((n: unknown, i: number) => {
    try {
      const note = readNote(n);
      need(!notes.some((x) => x.id === note.id), "another note has the same id");
      notes.push(note);
    } catch (e) {
      if (!(e instanceof Unfit)) throw e;
      left.push(`Note ${i + 1} (${String((n as Any | null)?.id).slice(0, 60)}): ${e.message}.`);
    }
  });
  return notes.length ? { notes, left } : null;
}

/** AIs that the app can use with other models than those it knows. Whether that works for one is what the note says. */
const OPEN: readonly string[] = ["Codex", OPENROUTER, OLLAMA];
/** The app's own tables come first. The note only counts where they say nothing. */
export const canUse = (n: ModelNote, w: Way): Known => (vendorOf(w.ai) ? (vendorModel(w.ai, w.id) ? "yes" : "no") : w.ai === "Claude" ? (CLAUDE_MODELS.some((m) => m.id === w.id) ? "yes" : "no") : OPEN.includes(w.ai) ? n.app : "no");

const isStated = (w: Way) => (w.data.training === "no" || w.data.training === "can be switched off") && w.data.kept !== "not known";
/** Whether it may work for clients. The app's own rules always win. "ask": only where the user ticked the AI for the client. */
export function forClients(w: Way): { may: "never" | "ask" | "no"; text: string } {
  if (OWN_ONLY.includes(w.ai)) return { may: "never", text: `Never for clients: this app doesn't let ${w.ai} work for them.` };
  if (w.ai !== OPENROUTER && (vendorOf(w.ai) || w.ai === "Claude" || OPEN.includes(w.ai)))
    return { may: "ask", text: `For a client only where you allow ${w.ai}, on the page of that client's team.${w.data.clients && isStated(w) ? "" : " Think about it first: not everything about its data is stated."}` };
  if (w.ai === OPENROUTER && w.data.clients && isStated(w)) return { may: "ask", text: `For a client only where you allow ${w.ai}, on the page of that client's team.` };
  return { may: "no", text: !isStated(w) ? "Not for clients: what happens to the data isn't stated." : "Not for clients." };
}

/** What a note says against the app's rules about clients. The home shows its own rules anyway. The test stops such a note. */
export const against = (n: ModelNote): string[] => n.ways.flatMap((w) => [
  ...(w.data.clients && OWN_ONLY.includes(w.ai) ? [`${n.id}: ${w.ai} never works for clients in this app`] : []),
  ...(w.data.clients && !isStated(w) ? [`${n.id}: what isn't stated counts as no for clients`] : []),
]).concat(n.ways.every((w) => ["never", "no"].includes(forClients(w).may)) && !/not for client work/i.test(n.advice) ? [`${n.id}: its advice has to say "Not for client work"`] : []);
