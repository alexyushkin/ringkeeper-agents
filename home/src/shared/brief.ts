// What an AI is told for one step, made from the job. The helper and the home both use this.
import { MAX_JOB_PICTURES } from "./types.ts";
import type { Change, Early, Feedback, FillList, InList, Job, JobList, Proposal, Reading, RowValue, Shelf, ToCheck } from "./types.ts";

/** What an AI is told for one step. No key, no address, no job number: nothing it could use to act by itself. */
export interface Brief {
  kind: Job["kind"];
  /** For a member: which result to do now. */
  n: number;
  goal: string;
  /** What came with the event that started this work, from outside. */
  event?: string;
  member: Job["member"];
  /** The agent's own skills, and the team's rules. Both come from the user. */
  skills: Job["skills"];
  rules: string[];
  lessons: string[];
  /** For the lead: what was done with the results, to learn from. Empty: it suggests nothing. */
  feedback: Feedback[];
  /** For the lead: think up a team, or the columns of a list, for what the user describes, and do none of it. */
  design?: boolean | "list";
  /** The lists it can ask for rows. */
  lists: JobList[];
  /** This result is a row of this list. */
  list: FillList | null;
  /** The longest text the user allows for one result. */
  longest?: number;
  /** Why the last answer for this step couldn't be used. */
  wrong: string;
  /** It holds something from Google. */
  google?: boolean;
  title: string;
  instructions: string;
  items: number;
  /** This job can end sooner, if there is less to do than the lead expected. */
  ends?: true;
  /** For the lead: a reviewer checks every result. */
  checked?: true;
  /** The result is a picture. */
  picture?: boolean;
  done: { n: number; title: string; text: string; changes?: Change[] }[];
  decisions: string[];
  questions: string[];
  members: Job["members"];
  jobsLeft: number;
  results: { title: string; member: string; items: { n: number; title: string; text: string; links: string[]; /** For the lead: the values of the row it is. */ row?: Omit<RowValue, "source">[]; /** What became of it in the list it is for. */ inList?: InList; /** For the lead: what was still wrong with it. */ open?: string; /** What it asked the user to change, and what became of it. */ changes?: Change[]; /** Its picture: the file in the job's folder, or only that there is one. */ picture?: string | true }[]; /** What its member couldn't settle. */ questions: string[]; dropped: string[] }[];
  /** For the lead: its questions to the user so far, with the answers, and how often it may still ask. */
  asked: { question: string; answer: string }[];
  asksLeft: number;
  alone?: boolean;
  ending?: Early;
  /** The notes, files and pictures of this job. A picture is the file of that name in the job's folder. */
  reads: (Pick<Reading, "kind" | "title" | "text"> & { file?: string })[];
  /** For the lead: the notes and files it can give to a job. */
  shelf: Shelf[];
  /** This step was done before and came back: what it was, and why. */
  fix: { title: string; text: string; links: string[]; why: string[]; changes?: Proposal[]; picture?: string; rows?: RowValue[][] } | null;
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

/** What a picture is called in the job's folder. n is its place on the job's list. */
export const pictureFile = (n: number) => `given-picture-${n}.jpg`;

/** The pictures made by agents that this step needs, and what each is called in the job's folder: those it checks, the one
 * to make again, and those of the jobs it waited for. The lead gets none: it only has to know that there is one. */
export function madeFor(job: Job): { made: string; file: string }[] {
  if (job.kind === "lead") return [];
  const all = [...(job.check ?? []), ...(job.fix ?? []).filter((f) => f.n === job.left[0]), ...job.results.flatMap((r) => r.items)].flatMap((x) => x.picture ?? []);
  return [...new Set(all)].slice(0, MAX_JOB_PICTURES).map((made, i) => ({ made, file: `made-picture-${i + 1}.png` }));
}

/** Every picture in the job's folder that this step is about. */
export const filesOf = (b: Pick<Brief, "reads" | "check" | "fix" | "results">): string[] =>
  [...b.reads.map((r) => r.file), ...b.check.map((c) => c.picture), b.fix?.picture, ...b.results.flatMap((r) => r.items.map((i) => i.picture))].filter((f) => typeof f === "string");

export function briefFor(job: Job): Brief {
  const n = job.left[0] ?? 0;
  const made = madeFor(job), file = (x: { picture?: string }) => { const f = made.find((m) => m.made === x.picture)?.file; return f ? { picture: f } : {}; };
  const links = (i: { sources: { url: string; title: string }[] }) => i.sources.map((s) => s.url || s.title);
  const wanted = <T>(changes: T[] | undefined) => (changes?.length ? { changes } : {});
  const fix = job.fix?.find((f) => job.kind === "lead" || f.n === n);
  return {
    kind: job.kind, n, goal: job.goal, ...(job.event === undefined ? {} : { event: job.event }), member: job.member,
    // A home or a kept job from before M2 has neither.
    skills: job.skills ?? [], rules: job.rules ?? [], lessons: job.lessons ?? [], feedback: job.feedback ?? [], title: job.title, instructions: job.instructions, items: job.items,
    done: job.done.map(({ n, title, text, changes }) => ({ n, title, text, ...wanted(changes) })), decisions: job.decisions, questions: job.questions,
    ...(job.design ? { design: job.design } : {}), lists: job.lists ?? [], list: job.list ?? null, wrong: job.wrong ?? "", ...(job.longest ? { longest: job.longest } : {}), ...(job.picture ? { picture: true } : {}), ...(job.ends ? { ends: true } : {}), ...(job.checked ? { checked: true } : {}), ...(job.google ? { google: true } : {}), members: job.members, jobsLeft: job.jobsLeft,
    results: job.results.map((r) => ({ title: r.title, member: r.member, items: r.items.map((i) => ({ n: i.n, title: i.title, text: i.text, links: links(i), ...(job.kind === "lead" && i.rows?.[0] ? { row: i.rows[0].map(({ column, value, basis }) => ({ column, value, basis })) } : {}), ...(i.inList ? { inList: i.inList } : {}), ...(job.kind === "lead" && i.open ? { open: i.open } : {}), ...wanted(i.changes), ...(job.kind === "lead" && i.picture ? { picture: true as const } : file(i)) })), questions: r.items.flatMap((i) => i.questions), dropped: r.dropped ?? [] })),
    asked: job.asked ?? [], asksLeft: job.asksLeft ?? 0, ...(job.alone ? { alone: true } : {}), ...(job.ending ? { ending: job.ending } : {}), reads: (job.reads ?? []).map(({ n, ...r }) => (n ? { ...r, file: pictureFile(n) } : r)), shelf: job.shelf ?? [],
    fix: fix ? { title: fix.title, text: fix.text, links: links(fix), why: fix.why, ...wanted(fix.changes), ...file(fix), ...(fix.rows ? { rows: fix.rows } : {}) } : null, check: (job.check ?? []).map(({ picture, ...c }) => ({ ...c, ...file({ picture }) })), others: job.others ?? [], tools: [], asks: [], web: { open: "", search: false },
  };
}
