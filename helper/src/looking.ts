// Whether a change is there: compares what was sent with what a tool that only looks gives back. No AI takes part. It says
// "all" only if every single thing in the change's details stands together in one place in the answer. Where it can't be
// sure it says "other", and the user decides: a wrong "it happened" would leave work undone that nobody looks at again.
import type { Seen } from "../../home/src/shared/types.ts";

/** One detail: its field, and its value. An empty list or group is a value too: it can be what the change is about. */
type Leaf = [field: string, value: string | number | boolean | null];
type Group = Record<string, unknown>;

const isGroup = (v: unknown): v is Group => !!v && typeof v === "object" && !Array.isArray(v);
const EMPTY = "(empty)";

/** The groups in a group that look like a list of things, such as {"rec1": {...}, "rec2": {...}}: they share a field. */
function alike(v: Group): Group[] {
  const inside = Object.values(v).filter(isGroup);
  const times = new Map<string, number>();
  for (const k of inside.flatMap(Object.keys)) times.set(k, (times.get(k) ?? 0) + 1);
  return inside.filter((g) => Object.keys(g).some((k) => times.get(k)! > 1));
}

/** All that belongs to one thing. What is in a list of other things doesn't. */
function leaves(v: unknown, field = ""): Leaf[] {
  if (Array.isArray(v)) return v.some(isGroup) ? [] : v.length ? v.flatMap((x) => leaves(x, field)) : [[field, EMPTY]];
  if (!isGroup(v)) return [[field, v as Leaf[1]]];
  const others = new Set(alike(v));
  const all = Object.entries(v);
  return all.length ? all.flatMap(([k, x]) => (others.has(x as Group) ? [] : leaves(x, k))) : [[field, EMPTY]];
}

/** Every group in it, with those inside others. */
function groups(v: unknown): Group[] {
  if (Array.isArray(v)) return v.flatMap(groups);
  return isGroup(v) ? [v, ...Object.values(v).flatMap(groups)] : [];
}

/** The things in the lists of a change's details, such as the rows of an order. */
const listed = (v: unknown): Group[] => (Array.isArray(v) ? v.flatMap((x) => (isGroup(x) ? [x] : listed(x))) : isGroup(v) ? Object.values(v).flatMap(listed) : []);

const same = (a: Leaf[1], b: Leaf[1]) => a === b || (typeof a !== typeof b && [a, b].every((x) => typeof x === "string" || typeof x === "number") && String(a) === String(b));

/** The same value in the field of the same name. If there is no such field, a word or number may stand in another one,
 * because services often name a field differently when asked. Yes, no and nothing only count under their own name. */
function has(there: Leaf[], [field, value]: Leaf): boolean {
  const own = there.filter(([f]) => f === field);
  if (own.length) return own.some(([, v]) => same(v, value));
  return (typeof value === "string" ? value !== "" && value !== EMPTY : typeof value === "number") && there.some(([, v]) => same(v, value));
}

/** What a finished change would show, one list for each thing in it. Null: too tangled to tell. What was asked for by the
 * look itself is left out, because its answer needn't repeat it. */
function wantedOf(details: Group, asked: Group): Leaf[][] | null {
  const things = listed(details);
  if (things.some((t) => listed(t).length) || groups(details).some((g) => alike(g).length)) return null;
  const known = [...leaves(asked), ...listed(asked).flatMap((x) => leaves(x))];
  const own = leaves(details);
  const all = (things.length ? things.map((t) => [...own, ...leaves(t)]) : [own]).map((w) => w.filter(([f, v]) => !known.some(([kf, kv]) => kf === f && same(kv, v))));
  return all.every((w) => w.length) ? all : null;
}

/** The smallest groups that hold all of it, so one thing in another isn't counted twice. */
function count(v: unknown, wanted: Leaf[]): number {
  const inside = (Array.isArray(v) ? v : isGroup(v) ? Object.values(v) : []).reduce((n: number, x) => n + count(x, wanted), 0);
  if (inside || !isGroup(v)) return inside;
  const there = leaves(v);
  return wanted.every((w) => has(there, w)) ? 1 : 0;
}

/** The answer has more than it shows, or is really an error. Then something that isn't in it can still be there. */
const partly = (v: unknown) => isGroup(v) && Object.entries(v).some(([k, x]) => (/^(?:offset|cursor|next.*|has_?more.*|.*truncated|errors?|.*warnings?)$/i.test(k) ? !!x && !(Array.isArray(x) && !x.length) : /^(?:ok|success)$/i.test(k) && !x));

/** Comparing a longer one would keep the helper from its other work for seconds. */
const MAX_COMPARED = 500_000;
const tooDeep = (v: unknown, left = 40): boolean => !!v && typeof v === "object" && (!left || Object.values(v).some((x) => tooDeep(x, left - 1)));

/** closest: what the user sees, if this doesn't settle it. */
export function compare(details: Group, asked: Group, answer: string): { seen: Seen; closest: string } {
  try {
    const v: unknown = answer.length <= MAX_COMPARED ? JSON.parse(answer) : null;
    if (v && !tooDeep(v)) return compared(details, asked, v);
  } catch {
    // Words, which can be read in many ways.
  }
  return { seen: "other", closest: answer };
}

function compared(details: Group, asked: Group, v: unknown): ReturnType<typeof compare> {
  const wanted = wantedOf(details, asked);
  if (!wanted) return { seen: "other", closest: JSON.stringify(v, null, 1) };
  const times = wanted.map((w) => count(v, w));
  const twins = wanted.map((w) => wanted.filter((o) => JSON.stringify(o) === JSON.stringify(w)).length);
  const seen = times.every((n, i) => n === twins[i]) ? "all" : times.every((n) => n === 0) && !partly(v) ? "none" : "other";
  const near = groups(v).map((g) => {
    const there = leaves(g);
    return { g, n: Math.max(...wanted.map((w) => w.filter((x) => has(there, x)).length)) };
  });
  const most = near.reduce((n, x) => Math.max(n, x.n), 0);
  // The last ones, because the outer group comes before what is in it.
  return { seen, closest: most ? near.filter((x) => x.n === most).slice(-3).map((x) => JSON.stringify(x.g, null, 1)).join("\n") : "" };
}
