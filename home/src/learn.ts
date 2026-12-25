// Which of the user's own words are a rule for later. No AI decides this, only the words themselves. What an agent, a
// page or a file says never comes here: it is called with text the user typed, and with nothing else.

export interface Standing {
  text: string;
  /** Said so plainly that it is a rule. If not, the user is asked. */
  clear: boolean;
}

/** One message rarely holds more. */
const MOST = 5;
export const MAX_RULE = 500;

const POLITE = /^(?:(?:please|ok|okay|so|and|also|but|yes|no|good|great|perfect|thanks|thank you|well)\b[\s,.:!-]*)+/i;
const FROM_NOW = "(?:from now on|from today on|going forward)";
const STARTS = new RegExp(`^(?:always|never|(?:don['’]t|do not) ever|${FROM_NOW}|in future),?\\s`, "i");
const ENDS = new RegExp(`\\s${FROM_NOW}\\W*$`, "i");
const MAYBE = /\b(?:always|never|ever|every time|each time|from now on|going forward|in (?:the )?future|as a rule|i (?:prefer|hate|don['’]t like|do not like))\b|\b(?:every|each|all)\b.*\b(?:must|should|needs? to|ha(?:s|ve) to)\b/i;
/** Words that point at the work itself, so the sentence alone doesn't say what the rule is. */
const POINTS = /\b(?:this|these|those|it|they|them|he|she|him|her|here|again|above|below|the same|that(?=\W*$)|that one)\b/i;
const ONCE = /\b(?:only|just) (?:this|here)\b|\bthis (?:time|once|one)\b|\bfor now\b|\bnever mind\b|\bas always\b/i;

/** The sentences that are, or may be, a rule for later. The others belong to the work they were said about. */
export function standing(said: string): Standing[] {
  // What is quoted was said by somebody else. The sentence keeps it, but it doesn't decide.
  const hide = (s: string) => s.replace(/[^\n]/g, "_");
  const plain = said.replace(/```[\s\S]*?```/g, hide).replace(/^\s*>.*$/gm, hide).replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/g, hide);
  const found: Standing[] = [];
  let from = 0;
  const ends = [...plain.matchAll(/(?<!\b(?:e\.g|i\.e|etc|approx|vs|no|mr|mrs|ms|dr))[.!?;]+(?=\s|$)|\n+/gi)].map((m) => m.index + m[0].length);
  for (const to of [...ends, plain.length]) {
    const raw = plain.slice(from, to);
    const start = raw.length - raw.replace(/^[\s*•-]+/, "").replace(POLITE, "").length;
    const seen = raw.slice(start).trim(), text = said.slice(from + start, to).replace(/\s+/g, " ").replace(/[\s;]+$/, "").trim();
    from = to;
    if (seen.split(/\s+/).length < 3 || text.length > MAX_RULE || ONCE.test(seen) || !MAYBE.test(seen)) continue;
    const asks = seen.endsWith("?");
    if (asks && !/^(?:can|could|would|will) you\b/i.test(seen)) continue;
    found.push({ text: text[0].toUpperCase() + text.slice(1), clear: !asks && (STARTS.test(seen) || ENDS.test(seen)) && !POINTS.test(seen) });
  }
  return found.slice(0, MOST);
}

/** What a rule is about, without how it is said, and whether it says not to. */
function heart(rule: string): { not: boolean; words: string } {
  let s = rule.toLowerCase().replaceAll("’", "'").replace(new RegExp(`\\b${FROM_NOW}\\b|\\bin future\\b`, "g"), " ").replace(/[^\p{L}\p{N}'%€$£]+/gu, " ").trim();
  s = s.replace(POLITE, "");
  const not = /^(?:never|don't(?: ever)?|do not(?: ever)?)\s/.exec(s);
  return { not: not !== null, words: s.slice(not?.[0].length ?? 0).replace(/^always /, "").trim() };
}

/** Says the same in other words such as "please" or "always". */
export function sameRule(a: string, b: string): boolean {
  const x = heart(a), y = heart(b);
  return x.not === y.not && x.words === y.words;
}

/** Says to do exactly what the other says not to. */
export function opposite(a: string, b: string): boolean {
  const x = heart(a), y = heart(b);
  return x.not !== y.not && x.words === y.words;
}

const SMALL = new Set("a an the in on of to for with and or not at by from is are be as every each all any use never always don't do".split(" "));

/** About the same thing, so the two may go against each other. Only the user can tell. */
export function close(a: string, b: string): boolean {
  const words = (s: string) => new Set(heart(s).words.split(" ").filter((w) => !SMALL.has(w)));
  const x = words(a), y = words(b), both = [...x].filter((w) => y.has(w)).length;
  return both >= 2 && both / (x.size + y.size - both) >= 0.5;
}

/** The rules the home can check itself, if the user says one in a comment. */
export function checkable(rule: string): "dashes" | "quotes" | null {
  const { not, words } = heart(rule);
  if (!not) return null;
  if (/^(?:(?:use|write|put) )?(?:any )?(?:long|em) dash(?:es)?$/.test(words)) return "dashes";
  return /^(?:(?:use|write|put) )?(?:any )?curly quotes$/.test(words) ? "quotes" : null;
}
