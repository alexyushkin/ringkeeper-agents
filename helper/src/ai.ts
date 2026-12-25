// One shape for every AI. The rest of the helper doesn't know which one it is using.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Trouble } from "../../home/src/shared/trouble.ts";
import type { Change, Feedback, Job, Proposal, Reading, Shelf, ToCheck } from "../../home/src/shared/types.ts";
import { NotStarted, runProgram } from "./program.ts";
import { offerTools } from "./tools.ts";
import type { Offer, Tool } from "./tools.ts";

/** What an AI is told for one step. No key, no address, no job number: nothing it could use to act by itself. */
export interface Brief {
  kind: Job["kind"];
  /** For a member: which result to do now. */
  n: number;
  goal: string;
  member: Job["member"];
  /** The agent's own skills, and the team's rules. Both come from the user. */
  skills: Job["skills"];
  rules: string[];
  lessons: string[];
  /** For the lead: what was done with the results, to learn from. Empty: it suggests nothing. */
  feedback: Feedback[];
  /** For the lead: think up a team for what the user describes, and do none of it. */
  design?: boolean;
  /** It holds something from Google. */
  google?: boolean;
  title: string;
  instructions: string;
  items: number;
  done: { n: number; title: string; text: string; changes?: Change[] }[];
  decisions: string[];
  questions: string[];
  members: Job["members"];
  jobsLeft: number;
  results: { title: string; member: string; items: { n: number; title: string; text: string; links: string[]; /** What it asked the user to change, and what became of it. */ changes?: Change[] }[]; /** What its member couldn't settle. */ questions: string[]; dropped: string[] }[];
  /** For the lead: its questions to the user so far, with the answers, and how often it may still ask. */
  asked: { question: string; answer: string }[];
  asksLeft: number;
  /** The notes, files and pictures of this job. A picture is the file of that name in the job's folder. */
  reads: (Pick<Reading, "kind" | "title" | "text"> & { file?: string })[];
  /** For the lead: the notes and files it can give to a job. */
  shelf: Shelf[];
  /** This step was done before and came back: what it was, and why. */
  fix: { title: string; text: string; links: string[]; why: string[]; changes?: Proposal[] } | null;
  /** For the reviewer. It says nothing about who made them, because the home doesn't send that. */
  check: ToCheck[];
  others: string[];
  /** The names of the tools it has for this step. */
  tools: string[];
  /** The names of those with which it asks the user for a change. */
  asks: string[];
  /** Which web pages it can open, and whether it can search too. */
  web: { open: "" | "any" | "links"; search: boolean };
}

/** The name of a step in lists and files. */
export const stepName = (b: Pick<Brief, "kind" | "n">) => (b.kind === "lead" ? "lead" : b.kind === "review" ? "check" : String(b.n));

export type Answer =
  | { status: "ok"; value: unknown }
  /** Out of capacity. Only this ever counts as a limit; a refused key or a broken answer never does. */
  | { status: "limit"; until?: number; message: string }
  /** It can't be used on this computer until the user fixes something. The job itself is fine. */
  | { status: "trouble"; what: Trouble; /** Shown on this computer only. Written here, never taken from what the program said. */ detail?: string }
  | { status: "failed"; message: string };

export interface Ai {
  name: string;
  /** Its program can search the web, on its provider's computers and not on this one. */
  searches?: true;
  /** Looks whether it can be used here, without asking the AI anything. null: all good. */
  ready?(): Promise<Extract<Answer, { status: "trouble" }> | null>;
  /** `folder` is the job's own folder, the only place the AI works in. `offer`: how its program reaches the step's tools. */
  ask(brief: Brief, folder: string, signal: AbortSignal, offer?: Offer): Promise<Answer>;
}

/** What a picture is called in the job's folder. n is its place on the job's list. */
export const pictureFile = (n: number) => `given-picture-${n}.jpg`;

export function briefFor(job: Job): Brief {
  const n = job.left[0] ?? 0;
  const links = (i: { sources: { url: string; title: string }[] }) => i.sources.map((s) => s.url || s.title);
  const wanted = <T>(changes: T[] | undefined) => (changes?.length ? { changes } : {});
  const fix = job.fix?.find((f) => job.kind === "lead" || f.n === n);
  return {
    kind: job.kind, n, goal: job.goal, member: job.member,
    // A home or a kept job from before M2 has neither.
    skills: job.skills ?? [], rules: job.rules ?? [], lessons: job.lessons ?? [], feedback: job.feedback ?? [], title: job.title, instructions: job.instructions, items: job.items,
    done: job.done.map(({ n, title, text, changes }) => ({ n, title, text, ...wanted(changes) })), decisions: job.decisions, questions: job.questions,
    ...(job.design ? { design: true } : {}), ...(job.google ? { google: true } : {}), members: job.members, jobsLeft: job.jobsLeft,
    results: job.results.map((r) => ({ title: r.title, member: r.member, items: r.items.map((i) => ({ n: i.n, title: i.title, text: i.text, links: links(i), ...wanted(i.changes) })), questions: r.items.flatMap((i) => i.questions), dropped: r.dropped ?? [] })),
    asked: job.asked ?? [], asksLeft: job.asksLeft ?? 0, reads: (job.reads ?? []).map(({ n, ...r }) => (n ? { ...r, file: pictureFile(n) } : r)), shelf: job.shelf ?? [],
    fix: fix ? { title: fix.title, text: fix.text, links: links(fix), why: fix.why, ...wanted(fix.changes) } : null, check: job.check ?? [], others: job.others ?? [], tools: [], asks: [], web: { open: "", search: false },
  };
}

/** How a practice AI should behave: how long it takes, and what goes wrong at which result. */
export interface Practice {
  slow?: number;
  /** By step, or by AI and step, such as "one 3". */
  at?: Record<string, "limit" | "failed" | "nonsense" | "leak" | "tells" | "hang" | Trouble>;
}

const PROGRAM = fileURLToPath(new URL("./practice-ai.ts", import.meta.url));

/** Two made-up AIs. They are separate programs that answer in different shapes, as real ones do. They cost nothing and
 * reach nothing. How they behave is set in the helper's own folder. */
export function practiceAi(which: "one" | "two", settings: string): Ai {
  return {
    name: `Practice AI ${which}`,
    async ask(brief, folder, signal) {
      let practice: Practice = {};
      try {
        practice = JSON.parse(readFileSync(join(settings, "practice.json"), "utf8")) as Practice;
      } catch {
        // None set: everything goes well.
      }
      const step = stepName(brief);
      appendFileSync(join(settings, "practice.log"), `${step}\n`);
      const wrong = practice.at?.[`${which} ${step}`] ?? practice.at?.[step] ?? "";
      const program = wrong === "missing" ? join(settings, "not-here") : process.execPath;
      const ran = await runProgram(program, [PROGRAM, which, String(practice.slow ?? 0), wrong], JSON.stringify(brief), folder, signal);
      if (ran.stopped === "time") return { status: "failed", message: "The AI took too long." };
      if (ran.code !== 0) return { status: "failed", message: "The AI stopped unexpectedly." };
      return which === "one" ? readOne(ran.out) : readTwo(ran.out);
    },
  };
}

/** Asks an AI. A program that can't be started is trouble with this computer. The tools are there only while it works. */
export async function askAi(ai: Ai, brief: Brief, folder: string, signal: AbortSignal, tools: Tool[] = [], hide: string[] = []): Promise<Answer> {
  let offer: Awaited<ReturnType<typeof offerTools>> | undefined;
  try {
    if (tools.length) offer = await offerTools(tools, signal, hide);
    const open = tools.find((t) => t.web)?.web ?? "";
    return await ai.ask({ ...brief, tools: tools.filter((t) => !t.asks && !t.web).map((t) => t.name), asks: tools.filter((t) => t.asks).map((t) => t.name), web: { open, search: open === "any" && !!ai.searches } }, folder, signal, offer);
  } catch (e) {
    return e instanceof NotStarted ? { status: "trouble", what: "missing" } : { status: "failed", message: `${ai.name} couldn't be asked on this computer.` };
  } finally {
    offer?.close();
  }
}

const UNREADABLE: Answer = { status: "failed", message: "The AI's answer wasn't readable." };

/** One JSON object. */
function readOne(out: string): Answer {
  try {
    const v = JSON.parse(out) as { ended: string; again_at?: number; answer?: unknown };
    if (v.ended === "ok") return { status: "ok", value: v.answer };
    if (v.ended === "usage_limit") return { status: "limit", until: v.again_at, message: "The AI reached its usage limit." };
    if (v.ended === "signed_out" || v.ended === "key_refused") return { status: "trouble", what: v.ended };
    return { status: "failed", message: "The AI stopped with an error." };
  } catch {
    return UNREADABLE;
  }
}

/** One event per line, with the answer as text inside the last one. */
function readTwo(out: string): Answer {
  try {
    const events = out.trim().split("\n").map((l) => JSON.parse(l) as { event: string; text?: string; retry_after_seconds?: number; code?: string });
    const last = events.at(-1);
    if (last?.event === "final") return { status: "ok", value: JSON.parse(last.text ?? "") };
    if (last?.event === "rate_limited") return { status: "limit", until: Date.now() + (last.retry_after_seconds ?? 0) * 1000, message: "The AI reached its usage limit." };
    if (last?.event === "error" && last.code === "login_required") return { status: "trouble", what: "signed_out" };
    if (last?.event === "error" && last.code === "invalid_key") return { status: "trouble", what: "key_refused" };
    if (last?.event === "error") return { status: "failed", message: "The AI stopped with an error." };
  } catch {
    // Answered below.
  }
  return UNREADABLE;
}
