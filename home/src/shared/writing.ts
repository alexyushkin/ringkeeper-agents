// The writing rules that code can check, and a look for text that gives away who made it. Quoted text, links and code
// are never changed and never count against a rule: they aren't the writer's own words.

import { MAX_TEXT } from "./types.ts";

/** What the user switched on for a team. Nothing set: not checked. */
export interface Writing {
  dashes?: true;
  quotes?: true;
  /** The most characters in one result's text. */
  length?: number;
  words?: string[];
}

// An open code block runs to the end of the text.
const CODE = "```(?:[^`]|`(?!``))*(?:```|(?![\\s\\S]))|`[^`\\n]+`";
const LINK = "(?:https?://|www\\.)[^\\s<>\"\\u201c\\u201d)\\]]+";
const QUOTED = "\"[^\"\\n]*\"|\\u201c[^\\u201c\\u201d\\n]*\\u201d|\\u00ab[^\\u00bb\\n]*\\u00bb|^[ \\t]*>.*$";
const NOT_OWN = new RegExp(`${CODE}|${LINK}|${QUOTED}`, "gm");

/** Only the writer's own words. What was taken out leaves a gap, so the words around it don't run together. */
const own = (text: string) => text.replace(NOT_OWN, " \u0000 ");
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A whole word or phrase, in any alphabet. */
const word = (s: string, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{N}_])${escaped(s).replace(/ +/g, "\\s+")}(?![\\p{L}\\p{N}_])`, flags);
const near = (text: string, at: number) => text.slice(Math.max(0, at - 25), at + 25).replace(/[\s\u0000]+/g, " ").trim();

/** Curly quotes become straight ones, which takes no AI. Text inside a quote, links and code stay as they are. */
export function straighten(text: string): string {
  const plain = (s: string) => s.replace(/[\u2018\u2019\u201a\u201b]/g, "'").replace(/[\u201c\u201d\u201e\u201f]/g, '"');
  let out = "";
  let at = 0;
  for (const m of text.matchAll(NOT_OWN)) {
    const kept = m[0];
    const inside = kept.slice(1, -1);
    // Only the marks around the quote. With another straight one inside, nobody could tell where it ends.
    out += plain(text.slice(at, m.index)) + (kept.startsWith("\u201c") && !inside.includes('"') ? `"${inside}"` : kept);
    at = m.index + kept.length;
  }
  return out + plain(text.slice(at));
}

/** What breaks the rules, in words for whoever has to fix it. Curly quotes are straightened, so they never count here. */
export function broken(texts: string[], w: Writing): string[] {
  const said: string[] = [];
  const mine = texts.map(own);
  if (w.dashes) {
    // An en dash between numbers, as in a range, is fine. With spaces around it, it is used as a long dash.
    const dash = /[\u2014\u2015]|(?<=\s)\u2013(?=\s)/;
    const t = mine.find((x) => dash.test(x));
    if (t !== undefined) said.push(`It uses a long dash, near: ${near(t, t.search(dash))}`);
  }
  for (const bad of w.words ?? []) {
    if (mine.some((x) => word(bad).test(x))) said.push(`It uses "${bad}", which the rules don't allow.`);
  }
  return said;
}

/** What to say about a text that is too long. Kept apart from what is wrong: a long text can still be used. */
export function tooLong(text: string, cut: boolean, w: Writing): string {
  const most = Math.min(w.length ?? MAX_TEXT, MAX_TEXT);
  if (!cut && text.length <= most) return "";
  return `Its text is ${cut ? `over ${MAX_TEXT}` : text.length} characters long${cut ? ", so its end was cut off" : ""}, and at most ${most} are allowed.`;
}

const DID = "(?:made|wrote|written|checked|did|done|ran|run|searched|researched|verified|tested|prepared|generated|created|produced|drafted|compiled|invented)";

/** Whether a text says who or what made it. Being about an AI is fine: "Claude costs 20 dollars" gives nothing away. */
export function givesAway(texts: string[], names: string[]): string | null {
  const name = `(?:${[...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length).map((n) => escaped(n).replace(/ +/g, "\\s+")).join("|")})(?![\\p{L}\\p{N}_])`;
  const signs = [
    /(?<![\p{L}\p{N}_])as an? (?:AI|artificial intelligence|language model)(?![\p{L}\p{N}_])[^.!?\n]{0,30}\bI\b/iu,
    /\bI(?:'m|\u2019m| am) an? (?:AI|artificial intelligence|large language model|language model)(?![\p{L}\p{N}_])/iu,
    ...(names.length ? [
      // "I'm Claude", "my name is Mia", "as Codex, I"
      `(?<![\\p{L}\\p{N}_])(?:I(?:'m|\\u2019m| am)|my name is|this is) ${name}(?= here|[.,;!]|\\s{0,20}$| and I\\b)`,
      `(?<![\\p{L}\\p{N}_])as ${name},? I\\b`,
      // "I checked this on Claude"
      `(?<![\\p{L}\\p{N}_])(?:I|we)(?:'ve|\\u2019ve| have)? ${DID}\\b[^.!?\\n]{0,60}\\b(?:on|with|using|in|via|through|as) ${name}`,
      // "This result was made by Codex", "Written by Mia"
      `(?<![\\p{L}\\p{N}_])this (?:result|answer|text|work|summary|research|piece)?[^.!?\\n]{0,20}\\b${DID} (?:by|on|with|using|in|via|through) ${name}`,
      `(?:^|[.!?(\\n][ \\t]{0,8})${DID} (?:by|on|with|using|via) ${name}`,
      // "Mia made this"
      `(?<![\\p{L}\\p{N}_])${name.slice(0, -"(?![\\p{L}\\p{N}_])".length)} (?:has )?${DID} this(?![\\p{L}\\p{N}_])`,
      // Signed with only a name.
      `(?:^|\\n)[ \\t]{0,8}[-\\u2013\\u2014]{0,3}[ \\t]{0,8}${name}[.!]?\\s{0,20}$`,
    ].map((s) => new RegExp(s, "iu")) : []),
  ];
  for (const t of texts.map(own)) for (const s of signs) {
    const m = s.exec(t);
    if (m) return near(t, m.index + Math.floor(m[0].length / 2));
  }
  return null;
}

/** For the reviewer: the maker's name is left out of what the lead or the user wrote about the job. */
export const without = (text: string, name: string) => text.replace(word(name, "gu"), "the member");
