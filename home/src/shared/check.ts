// Reads what an AI or a helper sent into the shapes in types.ts. Anything unexpected is a problem in plain words;
// extra fields are dropped, so nothing an AI adds can be stored or acted on.
import { MAX_CHANGES, MAX_DETAILS, MAX_LESSONS, MAX_LOOK, MAX_NOTE, MAX_PAINTED, MAX_TEXT } from "./types.ts";
import { readPlan } from "./plan.ts";
import { MAX_COLUMN, MAX_COLUMNS, MAX_VALUE, noValue, readListPlan } from "./rows.ts";
import type { GivenJob, Item, LeadMove, Lesson, NewNote, Point, Proposal, RowValue, Source, Verdict } from "./types.ts";

export const MAX_ITEMS = 50;
const MAX_LIST = 50;
/** Notes stay few and short: they come along in later work. */
const MAX_NOTES = 3;
/** The result's own row, and a few that something new was found about on the way. */
const MAX_ROWS = 5;

export class Problem extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function text(v: unknown, what: string, max = MAX_TEXT, empty = false): string {
  if (typeof v !== "string" || (!empty && !v.trim())) throw new Problem(`${what} is missing.`);
  if (v.length > max) throw new Problem(`${what} is too long (${v.length} characters, at most ${max}).`);
  return v.trim();
}

/** The first part of a text that is too long. Refusing it would only bring the same question again, and mostly another long
 * text: real work stopped that way. */
function firstPart(v: unknown, what: string, max = MAX_TEXT): { text: string; cut?: true } {
  const all = text(v, what, Infinity);
  const end = "\n\n(The rest was too long and was cut off here.)";
  return all.length > max ? { text: `${all.slice(0, max - end.length).toWellFormed()}${end}`, cut: true } : { text: all };
}

function list(v: unknown, what: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Problem(`${what} should be a list.`);
  if (v.length > MAX_LIST) throw new Problem(`${what} has too many entries (at most ${MAX_LIST}).`);
  return v;
}

export function whole(v: unknown, what: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new Problem(`${what} should be a whole number from ${min} to ${max}.`);
  }
  return v;
}

/** null: nothing the user could look at. An AI often names the notes in its own job that way, and its answer is still good. */
function readSource(v: unknown, given: string[]): Source | null {
  if (!isObject(v)) throw new Problem("A source isn't readable.");
  if (v.url === "") {
    const name = typeof v.title === "string" ? v.title.trim().toLowerCase() : "";
    const title = given.find((g) => g.toLowerCase() === name);
    if (!title) return null;
    const read = new Date(typeof v.readAt === "string" ? v.readAt : "");
    return { url: "", title, readAt: (Number.isNaN(read.getTime()) ? new Date() : read).toISOString() };
  }
  const url = text(v.url, "A source's link", 2_000);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // Only web links: the page shows these as links.
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const at = new Date(typeof v.readAt === "string" ? v.readAt : "");
  if (Number.isNaN(at.getTime())) return null;
  const day = new Date(typeof v.date === "string" ? v.date : "");
  return { url: parsed.href, title: text(v.title, "A source's title", 500), readAt: at.toISOString(), ...(Number.isNaN(day.getTime()) ? {} : { date: day.toISOString() }) };
}

/** places: where each source of the answer is now. -1: left out. */
function readPoint(v: unknown, places: number[]): Point {
  if (!isObject(v)) throw new Problem("A point isn't readable.");
  // Anything not clearly checked counts as assumed.
  const out: Point = { text: text(v.text, "A point", 2_000), basis: v.basis === "checked" ? "checked" : "assumed" };
  const at = typeof v.source === "number" ? places[v.source] ?? -1 : -1;
  if (at >= 0) out.source = at;
  if (out.basis === "checked" && out.source === undefined) out.basis = "assumed";
  return out;
}

function readNote(v: unknown): NewNote {
  if (!isObject(v)) throw new Problem("A note isn't readable.");
  return { title: text(v.title, "A note's name", 100).replace(/\s+/g, " "), text: text(v.text, "A note", 2_000) };
}

/** A value that isn't clearly from a source counts as assumed, like a point. */
function readRow(v: unknown, places: number[]): RowValue[] {
  const all = Array.isArray(v) ? v : isObject(v) ? v.values : undefined;
  if (!Array.isArray(all) || all.length > MAX_COLUMNS * 2) throw new Problem("A row isn't readable.");
  return all.map((c) => {
    if (!isObject(c)) throw new Problem("A row isn't readable.");
    const column = text(c.column, "A column's name", MAX_COLUMN), value = text(c.value ?? "", `"${column}"`, MAX_VALUE, true).replace(/\s+/g, " ");
    if (c.basis === "unknown" || noValue(value)) return { column, value: "", basis: "unknown" };
    const at = typeof c.source === "number" ? places[c.source] ?? -1 : -1;
    return c.basis === "checked" && at >= 0 ? { column, value, basis: "checked", source: at } : { column, value, basis: "assumed" };
  });
}

/** given: the names of the notes and files the job was given. Only those can be a source without a link. A source that is
 * none is left out, and what leaned on it is a guess. The answer itself is kept: asking again would only use up more. */
export function readItem(v: unknown, given: string[] = []): Item {
  if (!isObject(v)) throw new Problem("The result isn't readable.");
  const notes = list(v.notes, "Notes").map(readNote);
  if (notes.length > MAX_NOTES) throw new Problem(`One result can add at most ${MAX_NOTES} notes.`);
  // Kept in their places until the points are read: a point names its source by its place.
  const all = list(v.sources, "Sources").map((s) => readSource(s, given));
  const sources = all.filter((s) => s !== null);
  const places = all.map((s) => (s ? sources.indexOf(s) : -1));
  const nothing = v.nothing === true, rows = nothing ? [] : list(v.rows, "The rows");
  if (rows.length > MAX_ROWS) throw new Problem(`One result can have at most ${MAX_ROWS} rows.`);
  const first = firstPart(v.text, "The result's text");
  here(first.text);
  return {
    title: text(v.title, "The result's title", 500),
    ...first, ...(v.cut === true ? { cut: true } : {}),
    points: list(v.points, "Points").map((p) => readPoint(p, places)),
    sources,
    decisions: list(v.decisions, "Decisions").map((d) => text(d, "A decision", 2_000)),
    questions: list(v.questions, "Questions").map((q) => text(q, "A question", 2_000)),
    ...(notes.length ? { notes } : {}), ...(rows.length ? { rows: rows.map((r) => readRow(r, places)) } : {}), ...(nothing ? { nothing } : {}),
  };
}

/** Leaves only the sources that are real. What leaned on another one is a guess. */
export function keepSources(item: Item, real: (s: Source) => boolean): void {
  const kept = item.sources.filter(real);
  for (const p of [...item.points, ...(item.rows ?? []).flat()]) {
    const at = p.source === undefined ? -1 : kept.indexOf(item.sources[p.source]);
    if (at >= 0) p.source = at;
    else {
      delete p.source;
      if (p.basis === "checked") p.basis = "assumed";
    }
  }
  item.sources = kept;
}

/** What a result asks the user to change. */
export function readChanges(v: unknown): Proposal[] {
  const all = list(v, "The changes");
  if (all.length > MAX_CHANGES) throw new Problem(`One result can ask for at most ${MAX_CHANGES} changes.`);
  return all.map((c) => {
    if (!isObject(c) || !isObject(c.input)) throw new Problem("A change isn't readable.");
    if (JSON.stringify(c.input).length > MAX_DETAILS) throw new Problem("The details of a change are too long.");
    const look = c.look;
    if (look !== undefined && (!isObject(look) || !isObject(look.input) || JSON.stringify(look.input).length > MAX_LOOK)) throw new Problem("How to look for a change afterwards isn't readable.");
    return { tool: text(c.tool, "What to change", 64), input: c.input, why: text(c.why, "Why something should change", 1_000), ...(look ? { look: { tool: text(look.tool, "Where to look", 64), input: look.input as Record<string, unknown> } } : {}) };
  });
}

function readGiven(v: unknown, before: number): GivenJob {
  if (!isObject(v)) throw new Problem("A job isn't readable.");
  const picture = v.picture === true;
  if (picture && Number(v.items) > MAX_PAINTED) throw new Problem(`One job can make at most ${MAX_PAINTED} pictures.`);
  return {
    member: text(v.member, "Who the job is for", 200),
    title: text(v.title, "The job's title", 500),
    instructions: text(v.instructions, "What to do in the job"),
    items: whole(v.items, "How many results the job needs", 1, MAX_ITEMS),
    after: [...new Set(list(v.after, "The jobs to wait for").map((n) => {
      // Only earlier ones, so jobs can never wait for each other in a circle.
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > before) throw new Problem("A job can only wait for jobs that come before it in the list.");
      return n;
    }))],
    reads: [...new Set(list(v.reads, "The notes and files for a job").map((n) => whole(n, "The number of a note or file", 1, 1_000)))],
    ...(picture ? { picture } : {}), ...(v.list ? { list: whole(v.list, "The number of a list", 1, 1_000) } : {}),
    ...(v.looks === undefined ? {} : { looks: [...new Set(list(v.looks, "The lists for a job").map((n) => whole(n, "The number of a list", 1, 1_000)))] }),
  };
}

/** They are only suggestions, so one that isn't readable is left out, and the answer stays. A link is never part of one:
 * it could lead later work to a page nobody chose. */
function readLessons(v: unknown): Lesson[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const said = isObject(x) && typeof x.text === "string" ? x.text.replace(/\s+/g, " ").trim() : "";
    return said && said.length <= 300 && !/:\/\/|\bwww\./i.test(said) ? [{ for: isObject(x) && typeof x.for === "string" ? x.for.trim().slice(0, 200) : "", text: said }] : [];
  }).slice(0, MAX_LESSONS);
}

/** One verdict for each of these results, no more and no fewer. A result without a clear yes or no isn't passed by accident. */
export function readVerdicts(v: unknown, asked: number[]): Verdict[] {
  const said = list(v, "The reviewer's answer").map((x): Verdict => {
    if (!isObject(x) || typeof x.ok !== "boolean") throw new Problem("The reviewer didn't say yes or no.");
    if (typeof x.n !== "number" || !asked.includes(x.n)) throw new Problem("The reviewer spoke about a result it wasn't given.");
    return { n: x.n, ok: x.ok, notes: x.ok ? "" : firstPart(x.notes, "What to change", MAX_NOTE).text };
  });
  const missing = asked.filter((n) => said.filter((x) => x.n === n).length !== 1);
  if (missing.length) throw new Problem(`The reviewer has to speak once about each result. That went wrong for ${missing.join(", ")}.`);
  return said;
}

/** A short text that only says that the real one stands in another message. Nobody gets that message, so it is lost. */
const ELSEWHERE = /\b(?:message|response|reply|answer) above\b|\babove (?:message|response|reply|answer)\b|\b(?:previous|earlier|preceding|last) (?:message|response|reply)\b/i;
function here(t: string): void {
  if (t.length < 500 && ELSEWHERE.test(t)) throw new Problem('"text" only points to another message, and nobody can read that one. Write the whole text into "text".');
}

export function readMove(v: unknown): LeadMove {
  if (!isObject(v)) throw new Problem("The lead's answer isn't readable.");
  if (v.do === "answer") {
    const lessons = readLessons(v.lessons), first = firstPart(v.text, "The lead's answer");
    here(first.text);
    return { do: "answer", ...first, ...(v.cut === true ? { cut: true } : {}), ...(lessons.length ? { lessons } : {}) };
  }
  if (v.do === "ask") return { do: "ask", text: text(v.text, "The lead's question", 4_000) };
  if (v.do === "give_work") {
    const jobs = list(v.jobs, "The lead's jobs").map(readGiven);
    if (!jobs.length) throw new Problem("The lead gave out no jobs.");
    return { do: "give_work", jobs };
  }
  if (v.do === "propose") return v.list ? { do: "propose", list: readListPlan(v.list) } : { do: "propose", team: readPlan(v.team, true) };
  throw new Problem("The lead neither gave out work, asked nor answered.");
}
