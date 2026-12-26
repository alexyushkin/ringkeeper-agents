// The lists a team keeps: one row for each thing, in columns the user chose. How values are cleaned to find what is there
// twice, and which of two values counts, is decided here by code and never by an AI. Nothing here knows how it is stored.
import { Problem, text } from "./check.ts";
import { sameWay } from "./pages.ts";
import { ToolSays } from "./tool.ts";
import type { Tool } from "./tool.ts";
import type { JobList, RowsAnswer, RowsAsk } from "./types.ts";

export const MAX_COLUMNS = 20;
export const MAX_COLUMN = 60;
/** One value. */
export const MAX_VALUE = 1_000;

/** What is in the column by which the same thing is known again. */
export const KEY_KINDS = ["website", "phone", "name", "other"] as const;
export type KeyKind = (typeof KEY_KINDS)[number];

/** you: the user typed or checked it. Nobody else can set that. */
export type Mark = "source" | "assumed" | "unknown" | "you";

export interface Cell {
  text: string;
  mark: Mark;
  /** Where it was read: a link, or a name such as a note's or a tool's. */
  url?: string;
  title?: string;
  /** The day the page itself says it is from. Most say none. */
  date?: string;
  readAt?: string;
  /** Which result brought it: its job, number and version. It stays when the user checks the value, or puts another one in
   * its place, so AIs can be compared later. No agent gets it, and no page. */
  from?: number[];
}

/** A list before it is made: from a team's file, or suggested from a description. It never holds rows. */
export interface ListPlan {
  name: string;
  /** The first one is what a row is called by. */
  columns: string[];
  /** By which column the same thing is known again, counted from 0, and what is in it. */
  by: number;
  kind: KeyKind;
  /** For phone numbers, in two letters. */
  country: string;
  /** Members with the web never see its rows. */
  client: boolean;
}

// ---------- Values, cleaned to compare them. What is shown is always as it was found ----------

/** Pages there belong to the site, not to the company they are about. */
const NOT_THEIRS = new RegExp(`(?:^|\\.)(?:${["facebook", "fb", "instagram", "linkedin", "twitter", "x", "threads", "tiktok", "youtube", "youtu", "pinterest", "snapchat", "reddit", "vk", "xing", "whatsapp", "wa", "telegram", "t",
  "yelp", "yellowpages", "whitepages", "superpages", "yell", "gelbeseiten", "pagesjaunes", "bbb", "manta", "mapquest", "foursquare", "tripadvisor", "trustpilot", "nextdoor", "angi", "angieslist", "homeadvisor", "thumbtack", "houzz",
  "opentable", "doordash", "ubereats", "grubhub", "etsy", "ebay", "amazon", "alibaba", "crunchbase", "dnb", "zoominfo", "glassdoor", "indeed", "chamberofcommerce", "birdeye", "linktr", "europages", "kompass", "cylex", "hotfrog", "brownbook", "citysearch", "merchantcircle", "porch", "buildzoom", "bark", "checkatrade", "trustatrader", "opencorporates", "bizapedia", "buzzfile", "11880", "dastelefonbuch", "dasoertliche", "wikipedia", "google", "goo", "bing", "apple"].join("|")})\\.[a-z]{2,4}(?:\\.[a-z]{2})?$`);

function website(v: string): string {
  const word = v.trim().split(/\s+/).find((w) => w.includes(".")) ?? "";
  if (!word || word.includes("@")) return "";
  try {
    const host = new URL(/^[a-z]+:\/\//i.test(word) ? word : `https://${word}`).hostname.replace(/^www\d?\./, "").replace(/\.$/, "");
    return host.includes(".") && !NOT_THEIRS.test(host) ? host : "";
  } catch {
    return "";
  }
}

/** Whether an address leads to a page inside a site, as in a directory, and not to its front page. */
export function inside(v: string): boolean {
  const word = v.trim().split(/\s+/).find((w) => w.includes(".")) ?? "";
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(word) ? word : `https://${word}`);
    return u.pathname !== "/" || u.search !== "";
  } catch {
    return false;
  }
}

/** Whether two cleaned names can be the same one, written longer and shorter. */
export const alike = (a: string, b: string): boolean => !a || !b || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `);

/** What a country's numbers begin with from abroad, and what is written before them inside the country, where that isn't 0. */
const PHONES: Record<string, [code: string, inside?: string]> = {
  US: ["1", "1"], CA: ["1", "1"], MX: ["52"], BR: ["55"], AR: ["54"], CL: ["56"], CO: ["57"], PE: ["51"], GB: ["44"], IE: ["353"], DE: ["49"], AT: ["43"], CH: ["41"], FR: ["33"], BE: ["32"], NL: ["31"], LU: ["352"],
  ES: ["34"], PT: ["351"], IT: ["39", ""], GR: ["30"], DK: ["45"], SE: ["46"], NO: ["47"], FI: ["358"], IS: ["354"], PL: ["48"], CZ: ["420"], SK: ["421"], HU: ["36", "06"], RO: ["40"], BG: ["359"], HR: ["385"], SI: ["386"],
  RS: ["381"], LT: ["370"], LV: ["371"], EE: ["372"], UA: ["380"], TR: ["90"], IL: ["972"], AE: ["971"], SA: ["966"], EG: ["20"], MA: ["212"], NG: ["234"], KE: ["254"], ZA: ["27"], IN: ["91"], PK: ["92"], BD: ["880"],
  CN: ["86"], HK: ["852"], TW: ["886"], JP: ["81"], KR: ["82"], TH: ["66"], VN: ["84"], MY: ["60"], SG: ["65"], ID: ["62"], PH: ["63"], AU: ["61"], NZ: ["64"], KZ: ["7", "8"], GE: ["995"], AM: ["374"],
};
export const COUNTRIES = Object.keys(PHONES);

function phone(v: string, country: string): string {
  // Without an extension, and only the first of several.
  const one = /\+?\d[\d\s().\-\u00a0/]{5,}/.exec(v.replace(/(?:ext|extension|x)\.?\s*\d+\s*$/i, ""))?.[0].split(/\s+\/\s+|\/(?=\s*[+(]?\d{3,}[\s)-])/)[0] ?? "";
  // "+44 (0)20 ...": that 0 is only for calls inside the country.
  let digits = (/^(?:\+|00)/.test(one) ? one.replace(/\(\s*0\s*\)/, "") : one).replace(/\D/g, "");
  if (digits.length < 7) return "";
  if (one.startsWith("+")) return digits;
  const [code, inside = "0"] = PHONES[country] ?? [""];
  if (code === "1" && digits.startsWith("011")) return digits.slice(3);
  if (code !== "1" && digits.startsWith("00")) return digits.slice(2);
  if (inside && digits.startsWith(inside) && (code !== "1" || digits.length === 11)) digits = digits.slice(inside.length);
  return code + digits;
}

const ENDINGS = /\s(?:inc|incorporated|llc|llp|lp|ltd|limited|corp|corporation|co|gmbh|ug|ag|kg|ohg|plc|pllc|pc|sa|sas|sarl|srl|spa|sl|bv|nv|oy|ab|as|aps|kft|sro|pty|pte)$/;

export function cleanName(v: string): string {
  let s = v.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/(?<=\p{L})\.(?=\p{L}\b)/gu, "").replace(/['\u2019]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  for (let was = ""; was !== s; ) {
    was = s;
    s = s.replace(ENDINGS, "").trim();
  }
  return s;
}
const cleanOther = (v: string) => v.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** Two values with the same one of these mean the same thing. Empty: it can't be told from this value. */
export const cleaned = (kind: KeyKind, v: string, country: string): string =>
  (kind === "website" ? website(v) : kind === "phone" ? phone(v, country) : kind === "name" ? cleanName(v) : cleanOther(v));

const NO_VALUE = /^(?:unknown|n\/?a|none|not (?:found|available|known|listed|given|stated)|\?+|[-\u2013\u2014]+)\.?$/i;
/** An AI often writes in words that it doesn't know something. */
export const noValue = (v: string) => !v.trim() || NO_VALUE.test(v.trim());

// ---------- Which value counts ----------

const time = (s: string | undefined) => (s ? Date.parse(s) || 0 : 0);

/** Whether one source is newer than another. The same page read again later counts as newer. A page that names no date
 * says nothing about that. What was read without a date was there when it was read, so only a later day is newer. Where it
 * isn't known when the first one was read, nothing is newer. */
function newer(came: Cell, now: Cell): boolean {
  if (came.url ? !!now.url && sameWay(came.url) === sameWay(now.url) : !now.url && came.title === now.title) return time(came.readAt) > time(now.readAt);
  const at = time(now.date || now.readAt);
  return !!came.date && at > 0 && time(came.date) > at;
}

/** What happens to a value when an agent brings another one for the same row.
 * leave: nothing. take: it takes the place of the old one. again: the same, from a better or newer source.
 * beside: the old one stays, and the user sees both. */
export function weigh(now: Cell | undefined, came: Cell, equal: boolean): "leave" | "take" | "again" | "beside" {
  if (came.mark === "unknown") return "leave";
  if (!now || now.mark === "unknown") return "take";
  if (now.mark === "you") return equal || came.mark !== "source" ? "leave" : "beside";
  if (came.mark !== "source") return "leave";
  if (now.mark === "assumed" || newer(came, now)) return equal ? "again" : "take";
  return equal ? "leave" : "beside";
}

// ---------- What an agent sees of a list ----------

/** How many values of the duplicate column go along with a job. */
export const MAX_ALREADY = 200;

/** Which rows a job is about, as far as its words tell: where they name a value of a column, a row with another value there
 * isn't meant. An agent that hears of too few adds nothing twice: every new row is compared with all of them anyway. */
export function fitting<T extends { cells: Record<string, Cell> }>(rows: T[], columns: number[], words: string): T[] {
  const said = ` ${cleanOther(words).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const plain = (v: string) => cleanOther(v).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const named = columns.map((c) => [c, new Set(rows.map((r) => plain(r.cells[c]?.text ?? "")).filter((v) => v.length > 2 && said.includes(` ${v} `)))] as const).filter(([, v]) => v.size);
  return rows.filter((r) => named.every(([c, v]) => {
    const has = plain(r.cells[c]?.text ?? "");
    return !has || v.has(has);
  }));
}

export const FIND_ROWS = "find_rows";

/** How an agent asks for rows. The home answers, and looks each time whether this job may. found: hears of the links in them. */
export function rowsTool(lists: JobList[], ask: (q: Pick<RowsAsk, "list" | "where" | "from">, signal: AbortSignal) => Promise<RowsAnswer>, found: (links: string[]) => void): Tool {
  const which = lists.map((l) => `${l.n}: "${l.name}" (${l.rows} rows; columns ${l.columns.map((c) => `"${c}"`).join(", ")})`).join("; ");
  return {
    name: FIND_ROWS, rows: true, about: `Finds rows in the lists your team keeps. The lists: ${which}. Ask only for what this step needs. You get the rows that match, at most a page of them, and how many more there are.`,
    input: {
      properties: {
        list: { type: "integer", description: "The list's number" },
        where: { type: "array", maxItems: 5, description: "Only rows where each of these holds. Leave it out for all rows.", items: { type: "object", properties: { column: { type: "string" }, has: { type: "string", description: "A piece of the value. Empty: rows with nothing in this column." } }, required: ["column", "has"], additionalProperties: false } },
        from: { type: "integer", minimum: 1, description: "To go on: the first row to return, counted from 1" },
      },
      required: ["list"],
    },
    run: async (input, signal) => {
      const a = await ask({ list: input.list as number, where: (input.where ?? []) as RowsAsk["where"], from: input.from as number | undefined }, signal);
      if (a.status !== "ok") throw new ToolSays(a.message);
      found(a.rows.flatMap((r) => Object.values((r.links ?? {}) as Record<string, string>)));
      return JSON.stringify({ rows: a.rows, matching: a.of, more: a.more, ...(a.more ? { goOnFrom: a.from + a.rows.length } : {}) });
    },
  };
}

// ---------- A list in a file or a suggestion ----------

export function readListPlan(v: unknown): ListPlan {
  const p = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof ListPlan, unknown>>;
  const one = (x: unknown, what: string) => text(typeof x === "string" ? x.replace(/\s+/g, " ") : x, what, MAX_COLUMN);
  const columns = (Array.isArray(p.columns) ? p.columns : []).map((c) => one(c, "A column's name"));
  if (!columns.length) throw new Problem("A list needs at least one column.");
  if (columns.length > MAX_COLUMNS) throw new Problem(`A list can have at most ${MAX_COLUMNS} columns.`);
  if (new Set(columns.map((c) => c.toLowerCase())).size < columns.length) throw new Problem("Two columns have the same name.");
  const by = Number.isInteger(p.by) && Number(p.by) >= 0 && Number(p.by) < columns.length ? Number(p.by) : 0;
  return { name: one(p.name, "The list's name"), columns, by, kind: KEY_KINDS.find((k) => k === p.kind) ?? "other", country: COUNTRIES.find((c) => c === p.country) ?? "US", client: p.client === true };
}

/** For a table program. One that takes a text for a formula would run it, so such a text gets a ' in front. */
export const csv = (rows: string[][]): string => `\ufeff${rows.map((r) => r.map((v) => {
  const s = /^[=+\-@\t\r]/.test(v) && !/^[+-]?[\d\s().-]+$/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}).join(",")).join("\r\n")}\r\n`;
