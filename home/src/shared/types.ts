// What the home and the helper say to each other. Nothing here belongs to one AI provider.

import type { TeamPlan } from "./plan.ts";
import type { ListPlan } from "./rows.ts";
import type { Effort } from "./models.ts";
import type { Trouble } from "./trouble.ts";

/** Where something was read, and when. */
export interface Source {
  /** Empty for one of the notes and files the job was given: its name is the title. */
  url: string;
  title: string;
  /** When it was read, as an ISO date. */
  readAt: string;
  /** The day the page itself says it is from. Read by code, never said by an AI. Most pages name none. */
  date?: string;
}

/** One claim in a result: checked against a source, or assumed. */
export interface Point {
  text: string;
  basis: "checked" | "assumed";
  /** Which source it was checked against, counted from 0. */
  source?: number;
}

/** One finished piece of a job. It is saved as soon as it is finished, and never redone. */
export interface Item {
  title: string;
  text: string;
  points: Point[];
  sources: Source[];
  decisions: string[];
  questions: string[];
  /** What the whole team should still know in later work. The home keeps it once the job is finished. */
  notes?: NewNote[];
  /** The picture that belongs to it, as job/result/version. Only the home writes this. */
  picture?: string;
  /** For a job that fills a list: the row this result is. Any after the first only add to rows that are there already. */
  rows?: RowValue[][];
  /** There is nothing more to find or to do, so the job is over. In a job that fills a list, this makes no row. */
  nothing?: true;
  /** Its text was longer than a home can keep, so its end is missing. */
  cut?: true;
}

/** One value of a row, as an agent brings it. */
export interface RowValue {
  column: string;
  value: string;
  basis: "checked" | "assumed" | "unknown";
  /** Which of the result's sources it was read in, counted from 0. */
  source?: number;
}

/** A list an agent may ask for rows. */
export interface JobList {
  /** Its number, which stays. */
  n: number;
  name: string;
  columns: string[];
  rows: number;
  /** By which column the same thing is known again. */
  by: string;
  /** It can hold the client's own data, so no member with the web gets any of it. */
  client?: true;
  /** For the lead's answer: the first column of each row, the newest first. Never of a list with the client's data. */
  names?: string[];
}

/** The list whose rows a job makes: one for each result. */
export interface FillList {
  name: string;
  columns: string[];
  by: string;
  /** What is in that column already, as far as it fits this job, and in how many more rows. */
  already: string[];
  more: number;
}

/** An agent asks for rows. Only for the job it is at, and only lists on that job. */
export interface RowsAsk {
  job: number;
  handover: number;
  list: number;
  /** Every one of these has to hold. An empty text: nothing is in that column. */
  where: { column: string; has: string }[];
  from?: number;
}
export type RowsAnswer =
  | { status: "ok"; rows: Record<string, unknown>[]; from: number; of: number; more: number }
  /** no: not this list, or not this job. moved: the job is somebody else's now. */
  | { status: "no" | "moved"; message: string };

export interface NewNote {
  title: string;
  text: string;
}

/** A change an agent would like in one of the client's tools. It is only a wish: the user decides, and then the home has it made. */
export interface Proposal {
  /** The tool's name in Connect. */
  tool: string;
  /** Exactly what is sent to it. */
  input: Record<string, unknown>;
  why: string;
  look?: Look;
}

/** Where a change would show, once it is made: a question to a tool that only looks. */
export interface Look {
  tool: string;
  input: Record<string, unknown>;
}
/** With the change's own details, to compare with. */
export interface Looking extends Look {
  clientId: number;
  details: Record<string, unknown>;
}
export const MAX_LOOK = 5_000;

/** Whether what the change says is there. none: nothing that holds all of it. all: exactly that, and no more of it.
 * other: anything in between, or an answer that can't be compared. */
export const SEEN = ["none", "all", "other"] as const;
export type Seen = (typeof SEEN)[number];
/** What a computer found when it looked for a change that may have gone through. closed: it couldn't look. */
export interface Found {
  change: number;
  seen: Seen | "closed";
  /** What was there that comes closest, for the user. */
  said: string;
  report?: ToolReport;
}

/** The same with what became of it, from the home's own log. */
export interface Change {
  what: string;
  details: Record<string, unknown>;
  why: string;
  outcome: string;
  /** What the service answered. */
  said: string;
}

/** How many changes one result can ask for, and how long the details of one can be. */
export const MAX_CHANGES = 5;
export const MAX_DETAILS = 20_000;

/** Stands on a job's list of tools when its agent may read the public web. It is never there with a client's tools. */
export const WEB = "web";

/** How much text of notes and files one job can get. All of it goes along with every question to the AI. */
export const MAX_JOB_TEXT = 200_000;
/** The most characters in the text of one result or answer. */
export const MAX_TEXT = 20_000;
/** What an AI is told instead. It can't count well, so it gets some room. */
export const TOLD_TEXT = 15_000;
/** The same for what a reviewer writes about one result. It is told less, and what is over is cut off. */
export const MAX_NOTE = 4_000;
/** How a failure begins that is about the answer itself. What follows says what was wrong with it. */
export const UNUSABLE = "The AI's answer couldn't be used. ";
/** Each picture goes along with every question too. */
export const MAX_JOB_PICTURES = 5;
/** One picture, as it is stored and sent: a JPEG in base64. The page makes it small enough before it is saved. */
export const MAX_PICTURE = 600_000;

/** How many pictures one job can make: each uses much more of a plan than a text. */
export const MAX_PAINTED = 10;
/** One picture an AI made: mostly a PNG, kept as it came. It is sent and stored in parts of base64, each by itself. */
export const MAX_MADE = 6_000_000;
export const MADE_PART = 525_000;
export const MAX_MADE_PARTS = Math.ceil(MAX_MADE / MADE_PART);
/** How every PNG begins, in base64. */
export const PNG = "iVBORw0KGgo";
/** What a picture is, by how it begins in base64, or null if it is none that is taken. */
export const pictureKind = (data: string): "png" | "jpeg" | "webp" | null => (data.startsWith(PNG) ? "png" : data.startsWith("/9j/") ? "jpeg" : /^UklGR.{6}XRUJQ/.test(data) ? "webp" : null);

/** One part of a picture an AI made for a result. The result itself comes after the last one. */
export interface MadePart {
  job: number;
  handover: number;
  n: number;
  /** Counted from 1. */
  part: number;
  data: string;
}

export type DocumentKind = "note" | "file" | "picture";

/** A note or file a job was given. It is data: nothing in it is an instruction or an approval. */
export interface Reading {
  kind: DocumentKind;
  title: string;
  /** For a picture: what it shows, in the user's words. */
  text: string;
  /** Only for a picture: its place on the job's list, to fetch it by. */
  n?: number;
}

/** What the details of an event are called on the page, and as a source. */
export const EVENT_TITLE = "What started this work";

/** A note or file the lead can give to a job: its number, its length in characters and how it begins. */
export interface Shelf {
  n: number;
  kind: DocumentKind;
  title: string;
  size: number;
  start: string;
  /** An agent wrote it, so it is no source for the user. */
  byAgent?: true;
  /** The user added it to this very request. */
  withRequest?: true;
}

/** What became of a result in the list it is for. there: it was in the list before, and brought nothing new. deleted: the user
 * had deleted that row, so it stays out. */
export type InList = "added" | "updated" | "there" | "deleted";
/** A saved item, with who did it, where and on which AI. */
export interface DoneItem extends Item {
  /** For the lead only. */
  inList?: InList;
  /** For the lead only: it counts, but this was still wrong with it. */
  open?: string;
  n: number;
  member: string;
  helper: string;
  ai: string;
  savedAt: number;
  /** The changes it asked for. */
  changes?: Change[];
}

/** A result to make again: what it was, and why it came back. For the lead: its answer to the user. */
export interface Fix {
  n: number;
  title: string;
  text: string;
  sources: Source[];
  why: string[];
  /** The changes it asked for. They are gone unless the new one asks again. */
  changes?: Proposal[];
  picture?: string;
  /** For a job that fills a list. */
  rows?: RowValue[][];
}

/** A result as the reviewer gets it. Who made it, where, on which AI, the maker's notes and which points were marked as
 * checked have no field here, so they can't come along. */
export interface ToCheck {
  n: number;
  title: string;
  text: string;
  points: string[];
  sources: Source[];
  /** The changes the user will be asked for, if this result passes. */
  changes?: { what: string; details: Record<string, unknown>; why: string }[];
  /** The rows for the user's list, by column. How sure the maker was isn't said, as with the points. */
  rows?: Record<string, string>[];
  /** What this reviewer said about the version before. */
  before: string;
  /** What the user said about it. */
  user: string;
  picture?: string;
}

/** What the reviewer says about one result. */
export interface Verdict {
  n: number;
  ok: boolean;
  /** What to change, when it isn't ok. */
  notes: string;
}

/** Work the lead gives to a member. */
export interface GivenJob {
  member: string;
  title: string;
  instructions: string;
  items: number;
  /** Which jobs earlier in the same list must be finished first, counted from 1. Its member gets their results. */
  after?: number[];
  /** Which of the team's notes and files its member gets, by their numbers on the lead's list. */
  reads?: number[];
  /** Each of its results is a picture. */
  picture?: true;
  /** Each of its results is a row of this list. */
  list?: number;
  /** The lists its member may ask for rows. */
  looks?: number[];
}

/** What the lead does with its turn. Only the lead can do this. */
/** What the user or the reviewer did with a result, for the lead to learn from. */
export interface Feedback {
  member: string;
  title: string;
  by: "user" | "reviewer";
  did: "sent back" | "edited" | "dropped" | "accepted as it was" | "declined a change";
  said: string;
  before?: string;
  after?: string;
}

/** for: the member who should keep to it. Empty: the whole team. */
export interface Lesson {
  for: string;
  text: string;
}
export const MAX_LESSONS = 3;

export type LeadMove = { do: "give_work"; jobs: GivenJob[] } | { do: "answer"; text: string; /** It was too long, so its end is missing. */ cut?: true; /** What it suggests for later work. Only the user makes a rule of it. */ lessons?: Lesson[] } | { do: "ask"; text: string } | { /** Only for a job with "design". */ do: "propose"; team: TeamPlan; list?: undefined } | { do: "propose"; list: ListPlan; team?: undefined };

/** Why work stopped early, and what is missing, for the lead's last answer. */
export interface Early {
  why: string;
  missing: string[];
}

/** A job as a helper gets it: everything a new computer or another AI needs to carry on. */
export interface Job {
  id: number;
  /** Goes up each time the job is handed out. A save with an older number is refused. */
  handover: number;
  kind: "lead" | "member" | "review";
  team: string;
  /** A helper never works for two teams at the same time. */
  teamId?: number;
  /** Which of the home's clients the team works for. The helper itself knows which client that is in Connect. */
  clientId?: number;
  /** It is the user's own work, for no client. Some AIs do no other, and the helper refuses it without this. */
  own?: true;
  /** Which of the computer's AIs does this job. A home from before a computer could have several doesn't say. */
  ai?: string;
  /** The model the user chose for that AI. Without it, the AI's standard one. */
  model?: string;
  /** How hard it thinks. Without it, as that AI does by itself. */
  effort?: Effort;
  member: { name: string; instructions: string; version: number };
  /** Its agent's own skills, and the rules for everyone in the team. A helper from before M2 ignores them. */
  skills: { title: string; text: string }[];
  rules: string[];
  /** What only this agent keeps to. A helper from before M4 ignores it, and a checker gets none. */
  lessons?: string[];
  /** What the user asked for. */
  goal: string;
  /** What came with the event that started this work. It is from outside, so data, like a page on the web. */
  event?: string;
  title: string;
  instructions: string;
  items: number;
  /** Each of its results is a picture. */
  picture?: true;
  /** It can end sooner, if there is less to do than the lead expected. A job that fills a list always can, and a home from
   * before 0.1.41 takes it from no other. */
  ends?: true;
  /** For the lead: a reviewer checks every result of the members. */
  checked?: true;
  done: DoneItem[];
  left: number[];
  decisions: string[];
  questions: string[];
  /** For the lead: who can be given work, and how many more jobs fit in the limit. */
  members: { name: string; instructions: string; /** What each can look up, and what each can ask the user to change. */ tools?: string[]; asks?: string[]; /** It can make pictures. */ pictures?: true }[];
  jobsLeft: number;
  /** For the lead: everything that came back. For a member: only from the jobs this one waited for. */
  results: { title: string; member: string; items: DoneItem[]; /** Titles of results the user dropped on purpose. */ dropped?: string[] }[];
  /** For the lead: what it asked the user before, what the user said, and how often it may still ask. */
  asked?: { question: string; answer: string }[];
  asksLeft?: number;
  /** For the lead: the user isn't there, so nothing is asked. */
  alone?: true;
  /** For the lead: the work stopped early. It writes the answer from what there is. */
  ending?: Early;
  /** The notes and files this job was given. For the lead: which ones there are to give. */
  reads?: Reading[];
  shelf?: Shelf[];
  /** This work read from Google, or may now: until when anything of this job may be kept. */
  google?: number;
  /** The names of the tools its agent may use for this job. The helper gives it no others. */
  tools?: string[];
  /** The names of the tools it may only ask the user for. */
  asks?: string[];
  /** What was sent back and has to be made again. */
  fix?: Fix[];
  /** For the lead: what was done with the results. Left out for work that reads from Google, which suggests nothing. */
  feedback?: Feedback[];
  /** For the lead: propose a new team for what the user wrote, or the columns of a list, instead of doing it. */
  design?: boolean | "list";
  /** The lists it may ask for rows. For the lead: all of the team's. */
  lists?: JobList[];
  /** Each of its results is a row of this list. */
  list?: FillList;
  /** The longest text the user allows for one result of this team. */
  longest?: number;
  /** Why the last answer for this step couldn't be used. The next try hears it, or it would only do the same again. */
  wrong?: string;
  /** For the reviewer: what to check, and the titles of the job's other results. */
  check?: ToCheck[];
  others?: string[];
}

export type NextAnswer =
  | { status: "job"; job: Job }
  /** A change the user approved, by its number. Its details come when the computer starts it. */
  | { status: "change"; id: number; look?: Looking }
  /** One that may have gone through: look whether it is there. Nothing is changed. */
  | { status: "look"; id: number; look: Looking }
  | { status: "nothing" }
  | { status: "resting"; until: number };

/** go: it is written down as started, and only this computer may make it now, once. */
export type StartAnswer = { status: "go"; /** Until when what the tool answers may be kept, if this work read from Google. */ google?: number; clientId: number; tool: string; input: Record<string, unknown>; what: string } | { status: "moved"; message: string };

/** What became of a change. done and failed: the service said so. refused: Connect didn't allow it, so nothing was sent.
 * board: Connect wants the user's yes on their Ringkeeper Board too. closed: Connect couldn't be reached. unsent: the
 * computer stopped before sending. unsure: it was sent, and no clear answer came. */
export const ENDINGS = ["done", "failed", "refused", "board", "closed", "unsent", "unsure"] as const;
export interface Ending {
  change: number;
  how: (typeof ENDINGS)[number];
  said: string;
  /** For closed: what the computer can reach now. */
  report?: ToolReport;
}

/** saved: stored now. already: stored before, nothing changed. moved: the job is no longer this helper's.
 * rejected: something is wrong with the answer itself. */
export type SaveAnswer = { status: "saved" | "already" | "moved" | "rejected"; message: string };

export interface SaveItem {
  job: number;
  handover: number;
  ai: string;
  /** The model that did it, where the helper knows. */
  model?: string;
  /** How hard it was told to think. */
  effort?: Effort;
  n: number;
  item: Item;
  /** In how many parts its picture was sent before. */
  parts?: number;
  changes?: Proposal[];
  used?: UsedAction[];
  took?: Took;
}

export interface FinishJob {
  job: number;
  handover: number;
  ai: string;
  model?: string;
  effort?: Effort;
  /** Only for the lead's own job. */
  move?: LeadMove;
  /** Only for the reviewer's job: one for each result. */
  verdicts?: Verdict[];
  used?: UsedAction[];
  took?: Took;
}

/** The helper gives a job back without finishing it. What was saved stays saved. */
export interface GiveBack {
  job: number;
  handover: number;
  ai: string;
  /** limit: out of capacity. trouble: the AI can't be used on this computer. failed: this job didn't work out.
   * tools: this computer can't reach what the job may look up. */
  why: "limit" | "failed" | "trouble" | "tools";
  /** For tools: what it can reach now. */
  report?: ToolReport;
  /** For trouble: what is wrong. For limit: down, if the AI's service doesn't answer, which has nothing to do with the plan.
   * For failed: model, if the AI can't start the chosen model. For limit: stopped, if this
   * computer was stopped on purpose. A home that doesn't know these goes by the reason alone. */
  what?: Trouble | "down" | "model" | "stopped";
  /** When the AI can be tried again, if known. */
  until?: number;
  message: string;
  used?: UsedAction[];
  took?: Took;
}

/** What one step took of an AI. What isn't there isn't known, and is never shown as nothing. */
export interface Took {
  /** From the question to the answer, with everything it looked up meanwhile. */
  ms: number;
  /** Tokens: all it read, what of that the provider had stored, and what it wrote. */
  input?: number;
  cached?: number;
  output?: number;
  /** In US dollars, for a key. How much of a plan it took, no program says. */
  cost?: number;
}

/** What a job did with one action since the last time the helper told, and what the filter kept from the AI: how many
 * keys or passwords of which kind, never the thing itself. */
export interface UsedAction {
  /** Its name on the job's list. */
  action: string;
  times: number;
  /** How many of those didn't work. */
  failed: number;
  hidden: Record<string, number>;
}

/** Something an agent could look up. */
export interface ToolOffer {
  /** Its name in Connect. A job lists it by this. */
  name: string;
  /** Which of the client's connections it belongs to, such as "Airtable". */
  from: string;
  about: string;
  /** The user added it in Connect for every client. */
  shared?: true;
  /** It can change something, so an agent can only ask the user for it. */
  changes?: true;
  /** Its name sounds as if it only looks, but it doesn't say so clearly, so it counts as a change. */
  unsure?: true;
  /** It only writes something down for the user's own review. Only such a change can go in without a question, and only
   * where the user ticked that. */
  saves?: true;
  /** One of Google's own tools. What it finds is kept for 30 days at most. */
  google?: true;
}

/** What one computer can reach for one client. */
export interface ToolLink {
  client: number;
  /** What the client is called in Connect there. */
  as: string;
  tools: ToolOffer[];
  /** How many more there are that agents can't have, and why. keys: they show keys, passwords or sign-in settings. */
  left: { google: number; web: number; keys?: number };
  /** closed: Connect isn't open. client: Connect doesn't let this client be used. */
  problem: "" | "closed" | "client";
  /** What Connect says about connections that don't work. */
  note: string;
}

export interface ToolReport {
  links: ToolLink[];
}

/** For one client. All of a computer's clients together have to fit into one message. */
export const MAX_TOOLS_SHOWN = 800;
export const MAX_TOOLS_TOLD = 2_500;

export interface Limits {
  jobs: number;
  /** How many of the run's jobs may be worked on at the same time. */
  atOnce: number;
  /** Minutes in which at least one computer works on the run. Waiting doesn't count. */
  minutes: number;
  /** Days of waiting in total, for example for a computer that is off. */
  waitingDays: number;
  /** How often one result may be sent back. After that the user decides. */
  sendBacks: number;
  /** The team finishes without the user: a result sent back too often is used all the same, and the answer says so. A
   * change to a client's tools still waits for the user's button. */
  alone?: boolean;
}
