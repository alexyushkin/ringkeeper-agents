// A whole team before it is made: from a file, from an AI's proposal or one of the ready ones. It never names a client, a
// connection or a tool, so nothing in it can give access. The user looks it over, and only then the home makes it.
import { pickedFrom } from "./picked.ts";
import type { Picked } from "./picked.ts";
import { Problem, text, whole } from "./check.ts";
import { readListPlan } from "./rows.ts";
import type { ListPlan } from "./rows.ts";
import { hideSecretsIn } from "./secrets.ts";
import type { Limits } from "./types.ts";

export interface PlannedAgent {
  name: string;
  instructions: string;
  skills: { title: string; text: string }[];
}

export interface TeamPlan {
  name: string;
  /** What it is for, in a sentence. */
  about: string;
  lead: PlannedAgent;
  /** web: it should search and read the web. Only the user turns that on. */
  members: (PlannedAgent & { web: boolean })[];
  reviewer: PlannedAgent | null;
  /** In the time zone of whoever makes the team. */
  schedules: { request: string; picked: Omit<Picked, "tz"> }[];
  limits: Limits;
  /** The lists it keeps: their columns, never a row. */
  lists: ListPlan[];
  /** A first request to try. It isn't sent. */
  request: string;
}

export const PLAN_LIMITS: Limits = { jobs: 20, atOnce: 2, minutes: 120, waitingDays: 7, sendBacks: 2 };
/** What the file of a team starts with. */
const KIND = "ringkeeper-agents-team";
const VERSION = 1;
const MOST = { members: 12, skills: 10, schedules: 10, lists: 10 };

type Raw = Record<string, unknown>;
const raw = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const some = (v: unknown, most: number, what: string): Raw[] => {
  const l = Array.isArray(v) ? v : [];
  if (l.length > most) throw new Problem(`The team has too many ${what} (${l.length}, at most ${most}).`);
  return l.map(raw);
};
const short = (v: unknown, what: string, max = 60) => text(typeof v === "string" ? v.replace(/\s+/g, " ") : v, what, max);
const maybe = (v: unknown, what: string, max: number) => text(v ?? "", what, max, true);

/** One agent, as a file or an AI says it. */
export const plannedAgent = (v: Raw): PlannedAgent => agent({ ...v, name: short(v.name, "A name") }, "", "");

function agent(v: Raw, name: string, own: string): PlannedAgent {
  const called = v.name === undefined || v.name === "" ? name : short(v.name, "A name");
  return {
    name: called, instructions: v.instructions === undefined && own ? own : text(v.instructions, `What ${called} does`, 10_000),
    skills: some(v.skills, MOST.skills, "skills for one agent").map((s) => ({ title: short(s.title, "A skill's name"), text: text(s.text, "A skill", 10_000) })),
  };
}

/** Whether a team finishes without the user isn't in a file: whoever takes the team over decides that. */
type Counted = Exclude<keyof Limits, "alone">;
const LIMITS: Record<Counted, [string, number, number]> = { jobs: ["The most jobs", 1, 200], atOnce: ["The most jobs at the same time", 1, 10], minutes: ["The most minutes of work", 1, 1_440], waitingDays: ["The most days of waiting", 1, 30], sendBacks: ["How often a result may be sent back", 0, 5] };

export const readSchedules = (v: unknown, byAi = false): TeamPlan["schedules"] => some(v, MOST.schedules, "schedules").flatMap((s) => {
  try {
    const { tz: _, ...picked } = pickedFrom({ ...raw(s.picked), tz: "UTC" });
    return [{ request: text(s.request, "What a schedule asks for", 10_000), picked }];
  } catch (e) {
    if (byAi && e instanceof Problem) return [];
    throw e;
  }
});

/** Reads what a file or an AI says a team is. Everything it doesn't know is left out: numbers, tools, clients, approvals.
 * byAi: a number that is too big is made to fit, and a schedule that makes no sense is dropped, because the user looks at it anyway. */
export function readPlan(v: unknown, byAi = false): TeamPlan {
  const p = raw(hideSecretsIn(v));
  const members = some(p.members, MOST.members, "members").map((m) => ({ ...agent(m, "Mia", ""), web: m.web === true }));
  if (!members.length) throw new Problem("The team has no members.");
  const lead = agent(raw(p.lead), "Lead", "");
  const reviewer = p.reviewer ? agent(raw(p.reviewer), "Rae", "") : null;
  const names = [lead, ...members, ...(reviewer ? [reviewer] : [])].map((a) => a.name.toLowerCase());
  if (new Set(names).size < names.length) throw new Problem("Two in this team have the same name.");
  const limits = Object.fromEntries((Object.keys(LIMITS) as Counted[]).map((k) => {
    const [what, min, max] = LIMITS[k], said = raw(p.limits)[k];
    if (said === undefined) return [k, PLAN_LIMITS[k]];
    return [k, byAi ? Math.min(max, Math.max(min, Math.round(Number(said)) || PLAN_LIMITS[k])) : whole(said, what, min, max)];
  })) as unknown as Limits;
  const schedules = readSchedules(p.schedules, byAi);
  return { name: short(p.name, "The team's name"), about: maybe(p.about, "What the team is for", 500), lead, members, reviewer, schedules, limits, lists: some(p.lists, MOST.lists, "lists").map(readListPlan), request: maybe(p.request, "The first request", 10_000) };
}

/** The text of a file with this team. */
export const planFile = ({ request: _, ...plan }: TeamPlan): string => `${JSON.stringify({ kind: KIND, version: VERSION, ...plan }, null, 2)}\n`;

/** Reads such a file. */
export function fromFile(file: unknown): TeamPlan {
  let v: Raw = {};
  try {
    v = raw(JSON.parse(String(file ?? "").replace(/^\uFEFF/, "")));
  } catch {
    // Answered below.
  }
  if (v.kind !== KIND) throw new Problem("This isn't a team's file. Choose one that was saved with \"Save as a file\" on a team's page.");
  if (v.version !== VERSION) throw new Problem("This file is from a newer version of Ringkeeper Agents. Update your home, then try again.");
  return { ...readPlan(v), request: "" };
}

const PLACE = "(?<![\\p{L}\\p{N}])";
/** Puts "the client" where one of these names stands. */
export function withoutNames(clients: string[]): (s: string) => string {
  const names = clients.filter(Boolean).toSorted((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
  const named = names.length ? new RegExp(`${PLACE}(?:${names.join("|")})(?![\\p{L}\\p{N}])`, "giu") : null;
  return (s) => (named ? s.replace(named, "the client") : s);
}
/** Takes out of a team's texts what can point at a client: the names of the home's clients, links and email addresses. */
export function withoutClients(plan: TeamPlan, clients: string[]): TeamPlan {
  const hide = withoutNames(clients);
  const clean = (s: string) => {
    const t = s.replace(/\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi, "[a link]").replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[an email address]");
    return hide(t);
  };
  const all = <T>(v: T): T => (typeof v === "string" ? clean(v) : Array.isArray(v) ? v.map(all) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, all(x)])) : v) as T;
  return all(plan);
}
