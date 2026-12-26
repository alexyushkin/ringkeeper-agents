// A spending limit for a key whose vendor can't set one. The most a question can cost is set aside before it is asked, so
// the counting stops before the limit and not after it. What nobody can say counts in full, never as nothing.

/** In US dollars for a million tokens, from the vendor's own price page. */
export interface Price {
  input: number;
  /** What the vendor still remembers from the question before. */
  cached: number;
  /** Thinking included. */
  output: number;
  /** The most tokens one picture counts as. */
  picture: number;
  /** What everything costs in a question with at least this many tokens. */
  long?: { from: number; input: number; cached: number; output: number };
}

/** What one key has spent since its limit was chosen. */
export interface Spent {
  limit: number;
  /** Answers whose cost is known, in US dollars. */
  dollars: number;
  /** Questions whose cost nobody can say, and the most they can have cost. */
  unknown: { questions: number; dollars: number };
  /** Set aside for questions that are being asked, by a name for each. */
  held: Record<string, number>;
}

export const nothingSpent = (limit: number): Spent => ({ limit, dollars: 0, unknown: { questions: 0, dollars: 0 }, held: {} });

const MILLION = 1_000_000;
/** What a service puts around a question by itself. */
const AROUND = 2_000;

const priceAt = (price: Price, tokens: number) => (price.long && tokens >= price.long.from ? price.long : price);

/** The most a question can cost. A token is at least one byte, so the bytes are never too few. */
export function mostFor(price: Price, bytes: number, pictures: number, mostOut: number): number {
  const tokens = bytes + AROUND + pictures * price.picture, p = priceAt(price, tokens);
  return (tokens * Math.max(p.input, p.cached) + mostOut * p.output) / MILLION;
}

/** What an answer cost. undefined: the service didn't say enough. */
export function costOf(price: Price, used: { input?: number; cached?: number; output?: number }): number | undefined {
  if (used.input === undefined || used.output === undefined) return undefined;
  const cached = Math.min(used.cached ?? 0, used.input), p = priceAt(price, used.input);
  return ((used.input - cached) * p.input + cached * p.cached + used.output * p.output) / MILLION;
}

const inUse = (s: Spent): number => Object.values(s.held).reduce((n, x) => n + x, 0);
const gone = (s: Spent): number => s.dollars + s.unknown.dollars;

/** Sets the most a question can cost aside. "full": the limit doesn't allow it. "wait": it may, once the others are answered. */
export function hold(s: Spent, name: string, most: number): Spent | "full" | "wait" {
  if (!(most >= 0) || !Number.isFinite(most) || gone(s) + most > s.limit) return "full";
  return gone(s) + inUse(s) + most > s.limit ? "wait" : { ...s, held: { ...s.held, [name]: most } };
}

/** The question is over. undefined: nobody can say what it cost, so all that was set aside counts. */
export function settle(s: Spent, name: string, cost: number | undefined): Spent {
  const { [name]: most, ...held } = s.held;
  if (most === undefined) return s;
  return cost === undefined
    ? { ...s, held, unknown: { questions: s.unknown.questions + 1, dollars: s.unknown.dollars + most } }
    : { ...s, held, dollars: s.dollars + cost };
}

const number = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
export function isSpent(v: unknown): v is Spent {
  const s = v as Spent | null | undefined;
  return !!s && number(s.limit) && number(s.dollars) && number(s.unknown?.questions) && number(s.unknown?.dollars) && !!s.held && Object.values(s.held).every(number);
}

/** What another start of the same program set aside is over, and nobody can say what it cost. */
export const afterStart = (s: Spent, start: string): Spent => Object.keys(s.held).filter((name) => !name.startsWith(start)).reduce((x, name) => settle(x, name, undefined), s);

/** The most the user can choose. A typing mistake shouldn't cost more. */
const MOST_LIMIT = 1_000;
/** What is wrong with a limit the user chose. Empty: nothing. */
export const wrongLimit = (limit: number): string => (limit >= 0.1 && limit <= MOST_LIMIT ? "" : `The spending limit should be from $0.10 to $${MOST_LIMIT.toLocaleString("en-US")}.`);

/** Who counts for one key. "lost": what was spent so far can't be read. */
export interface Purse {
  hold(most: number): { name: string } | "full" | "wait" | "lost";
  settle(name: string, cost: number | undefined): void;
}

const money = (n: number): string => (n > 0 && n < 0.01 ? "less than $0.01" : `$${n.toFixed(2)}`);
/** For the page and the app. */
export function spentWords(s: Spent): string {
  const { questions, dollars } = s.unknown;
  return `${money(s.dollars)} of $${s.limit.toFixed(2)} spent, counted by this app.${questions ? ` For ${questions} question${questions > 1 ? "s" : ""} the cost isn't known: at most ${money(dollars)}, and that counts too.` : ""}`;
}
