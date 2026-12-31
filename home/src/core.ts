// The home's logic over plain SQL. It knows nothing about Cloudflare, so tests run it on Node's built-in SQLite.
// The pattern (an injected sql function, a clock and a transaction) follows alexyushkin/ringkeeper-board,
// cloud/src/core.ts at 042d0f8c53c02d6650a9813e4e2033ec42a38d63. The logic here is new.
import { randomBytes, randomUUID } from "node:crypto";
import { ALERT_TABLES, Alerts, WAITS_FOR_COMPUTER } from "./alerts.ts";
import type { AlertDue, AlertKey, Cause, Open, Outcome, ShownPhone } from "./alerts.ts";
import { APPROVAL_LASTS, BY, CHANGE_TABLES, CHANGE_TRIES, Changes, changeName } from "./changes.ts";
import { A_DAY } from "./hear.ts";
import { GOOGLE_DAYS, GOOGLE_KEEP, GOOGLE_LOST, GOOGLE_TABLES, Google, KEY_AWAY } from "./google.ts";
import { Problem, readChanges, readItem, readMove, readVerdicts, whole } from "./shared/check.ts";
import type { UpdatesKept } from "./updates.ts";
import { standardOf } from "./model-news.ts";
import type { UsedModel } from "./model-news.ts";
import type { ModelNote } from "./shared/model-notes.ts";
import { DATA, HOME_FILE, OLDEST_DATA, SAVED, SavedHome, damaged } from "./saved.ts";
import type { SavedPart } from "./saved.ts";
import { MAX_REQUEST } from "./schedules.ts";
import type { ListPage, Pair } from "./lists.ts";
import { withoutAnswer } from "./starts.ts";
import { PROJECT_TABLES, Projects, held, withoutBefore, withoutMade } from "./projects.ts";
import type { ProjectLine, ProjectPage, Works } from "./projects.ts";
import { noValue, readListPlan } from "./shared/rows.ts";
import type { ListPlan } from "./shared/rows.ts";
import type { Arrived } from "./starts.ts";
import { toPdf } from "./shared/pages.ts";
import { fromFile, readPlan } from "./shared/plan.ts";
import type { TeamPlan } from "./shared/plan.ts";
import { STARTERS } from "./starters.ts";
import { KINDS, hideSecrets, hideSecretsIn, holdsSecret } from "./shared/secrets.ts";
import { JOB_CHANGES, RUN_CHANGES } from "./shared/status.ts";
import type { ChangeState, JobStatus, RunStatus } from "./shared/status.ts";
import { OPENROUTER } from "./shared/chat.ts";
import type { Used } from "./shared/chat.ts";
import { CLAUDE_MODELS, OWN_ONLY, PAINTER, isEffort, isModel, readModels, withModel } from "./shared/models.ts";
import { afterStart, hold, isSpent, nothingSpent, settle, spentWords } from "./shared/spend.ts";
import type { Purse, Spent } from "./shared/spend.ts";
import { VENDOR_NAMES, isCounted, vendorOf } from "./shared/vendors.ts";
import { dataUse } from "./shared/data-use.ts";
import type { Effort, Model } from "./shared/models.ts";
import { isTrouble, linkText, troubleText } from "./shared/trouble.ts";
import type { Trouble } from "./shared/trouble.ts";
import { LEVEL_NAMES, PATIENCE, aisOf, below, canUse, choose, free, modelKey, modelsOf, never, order, painterWay, restsOf, usable, waysOf, whyOut, wrongAgain, wrongsOf } from "./switching.ts";
import type { Out, Pick, Stop } from "./switching.ts";
import { CLAUDE_TABLES, FromClaude, gaveIt } from "./claude.ts";
import { SUGGESTION_TABLES, Suggestions } from "./suggestions.ts";
import type { ShownSuggestion } from "./suggestions.ts";
import type { AppId, Said, ShownApp } from "./claude.ts";
import { broken, givesAway, straighten, tooLong, without } from "./shared/writing.ts";
import { standing } from "./learn.ts";
import { RULES_FROM_WORK, RULES_INDEX, TEAM_TABLES, Teams, limitsOf, typed } from "./teams.ts";
import { connectionOf } from "./accounts.ts";
import type { AccountNews } from "./accounts.ts";
import type { DocumentPage } from "./documents.ts";
import type { AgentPage, Learned, TeamPage, Tie } from "./teams.ts";
import { ENDINGS, EVENT_TITLE, MADE_PART, MAX_JOB_PICTURES, MAX_MADE_PARTS, SEEN, UNUSABLE, WEB, pictureKind } from "./shared/types.ts";
import type { DocumentKind, DoneItem, Ending, Feedback, FinishJob, Fix, Found, GiveBack, GivenJob, InList, Item, Job, Limits, Looking, MadePart, NextAnswer, Proposal, RowsAnswer, RowsAsk, RowValue, SaveAnswer, SaveItem, Seen, StartAnswer, ToCheck, ToolReport, UsedAction } from "./shared/types.ts";

export type Value = string | number | null;
export type Row = Record<string, Value>;
export type Sql = (query: string, ...args: Value[]) => Row[];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How long a silent helper keeps its job before another one may take it. */
export const HOLD = 5 * MINUTE;
export const CODE_LASTS = 10 * MINUTE;
/** A job that fails this many times in a row, with nothing saved in between, stops and asks for the user. */
export const MAX_FAILURES = 3;
/** How long a computer stays with one team while another one waits. */
const TURN = 10 * MINUTE;
/** So much of pictures the home asks about by itself. It has 128 MB for everything, and needs each picture several times over. */
const OWN_PICTURES = 15_000_000;
/** How long every computer that could do a job has to be off before the home does it itself, with the user's money. */
export const ALONE = MINUTE;
/** How long the home works by itself in one day at most. All day would use up most of what Cloudflare gives an account
 * for free, and the account may hold more than this home. */
export const OWN_DAY = 6 * 60 * MINUTE;
const OWN_NAME = "Your home";
/** The AIs it can use by itself, and the page where the user makes a key for each. */
const OWN_AIS: Overview["ownAis"] = [...VENDOR_NAMES, OPENROUTER].map((ai) => ({ ai, counted: isCounted(ai), learns: OWN_ONLY.includes(ai), data: dataUse(ai), page: vendorOf(ai)?.keys ?? "https://openrouter.ai/settings/keys" }));
/** A key of the home. It is locked, and what opens it isn't in this storage. model: empty for the AI's standard one.
 * said: what is wrong, in our own words. */
interface OwnKey {
  model: string;
  sealed: string;
  said?: string;
}
const WRONG_LIMIT = 10;
const WRONG_WINDOW = 10 * MINUTE;
/** How long a job that failed on one computer is kept for another one that has nothing to do. */
export const OTHERS_FIRST = 2 * MINUTE;
/** An idle helper asks at least every 10 minutes, and that is written down at most every 5. */
const AROUND = 15 * MINUTE;
/** About how much text the reviewer gets at once. More goes into another check. */
const CHECK_AT_ONCE = 100_000;
/** How often the lead may ask the user in one run. After that it goes on with what it knows. */
export const MAX_ASKS = 3;
const DECIDE_YOURSELF = "Decide this yourself, and say in your answer what you chose.";

/** new: saved, and not passed yet. back: sent back, so it is made again. user: the user decides. ok: passed. dropped: the user left it out.
 * A version with a newer one after it is always "back", so at most one version of a result isn't. */
export type ItemState = "new" | "back" | "user" | "ok" | "dropped";

/** Every version of every result. No helper and no AI means the user wrote it. */
const PROGRESS = `(task_id INTEGER NOT NULL, n INTEGER NOT NULL, version INTEGER NOT NULL, state TEXT NOT NULL, handover INTEGER NOT NULL,
    helper_id INTEGER, ai TEXT, item TEXT NOT NULL, saved_at INTEGER NOT NULL, why TEXT NOT NULL DEFAULT '', PRIMARY KEY (task_id, n, version)) WITHOUT ROWID`;

// WITHOUT ROWID where the key is the order we read in: each insert is then one written row, which is what
// Cloudflare's free plan counts. Every row about work belongs to one run, and a run to one team: docs/TABLES.md.
const TABLES = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS helpers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL,
    code_hash TEXT, code_until INTEGER, key_hash TEXT, ais TEXT NOT NULL DEFAULT '[]',
    paired_at INTEGER, seen_at INTEGER, resting_until INTEGER, trouble TEXT NOT NULL DEFAULT '{}', rests TEXT NOT NULL DEFAULT '{}', knows TEXT NOT NULL DEFAULT '[]',
    models TEXT NOT NULL DEFAULT '{}')`,
  // A client. The user's own work is one too, so every team has exactly one.
  `CREATE TABLE IF NOT EXISTS clients (id INTEGER PRIMARY KEY, name TEXT NOT NULL, own INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS teams (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL, name TEXT NOT NULL, limits TEXT NOT NULL,
    removed INTEGER NOT NULL DEFAULT 0, ais TEXT)`,
  // An agent keeps its id for good and belongs to one team. Each change of its instructions is a new version.
  `CREATE TABLE IF NOT EXISTS agents (id INTEGER NOT NULL, version INTEGER NOT NULL, team_id INTEGER NOT NULL, name TEXT NOT NULL,
    role TEXT NOT NULL, current INTEGER NOT NULL, instructions TEXT NOT NULL, main_ai TEXT NOT NULL, backup_ai TEXT,
    main_model TEXT NOT NULL DEFAULT '', backup_model TEXT NOT NULL DEFAULT '',
    main_effort TEXT NOT NULL DEFAULT '', level TEXT NOT NULL DEFAULT 'standard', backups TEXT NOT NULL DEFAULT '[]', pictures INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (id, version)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS agents_of_team ON agents (team_id) WHERE current = 1`,
  `CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL, once TEXT NOT NULL, request TEXT NOT NULL,
    limits TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', answer TEXT, started_at INTEGER NOT NULL,
    ended_at INTEGER, worked INTEGER NOT NULL DEFAULT 0, waited INTEGER NOT NULL DEFAULT 0, counted_to INTEGER NOT NULL DEFAULT 0,
    urgent INTEGER NOT NULL DEFAULT 0, ending TEXT)`,
  `CREATE INDEX IF NOT EXISTS runs_working ON runs (id) WHERE status = 'working'`,
  `CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL, agent_id INTEGER NOT NULL,
    agent_version INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, instructions TEXT NOT NULL,
    items INTEGER NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', helper_id INTEGER, handover INTEGER NOT NULL DEFAULT 0,
    hold_until INTEGER, failures INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, ended_at INTEGER,
    failed_on TEXT NOT NULL DEFAULT '[]', others_until INTEGER, given_back INTEGER NOT NULL DEFAULT 0, gets TEXT NOT NULL DEFAULT '{}',
    waits_for TEXT NOT NULL DEFAULT '[]', ai TEXT, checks INTEGER, model TEXT NOT NULL DEFAULT '', effort TEXT NOT NULL DEFAULT '',
    why TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS tasks_by_run ON tasks (run_id)`,
  // Every request looks for open jobs, so they are found without reading every job there ever was. An index with a WHERE
  // would only serve a query that says exactly the same, and these ask for different states.
  `CREATE INDEX IF NOT EXISTS tasks_by_status ON tasks (status, run_id)`,
  // It does what these two did. Each one costs written rows.
  "DROP INDEX IF EXISTS tasks_open", "DROP INDEX IF EXISTS tasks_asking",
  `CREATE TABLE IF NOT EXISTS progress ${PROGRESS}`,
  // The picture of one version of a result, in parts: one row can't hold a big one. They come before the result does.
  `CREATE TABLE IF NOT EXISTS made (task_id INTEGER NOT NULL, n INTEGER NOT NULL, version INTEGER NOT NULL, part INTEGER NOT NULL,
    handover INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (task_id, n, version, part)) WITHOUT ROWID`,
  // What was said about one version of a result: by code, the reviewer (agent_id) or the user. n is 0 for the lead's answer.
  `CREATE TABLE IF NOT EXISTS checks (task_id INTEGER NOT NULL, n INTEGER NOT NULL, version INTEGER NOT NULL, k INTEGER NOT NULL,
    by_whom TEXT NOT NULL, agent_id INTEGER, verdict TEXT NOT NULL, notes TEXT NOT NULL, made_at INTEGER NOT NULL, ai TEXT,
    PRIMARY KEY (task_id, n, version, k)) WITHOUT ROWID`,
  // No helper and no AI means the user made this version, by editing the one before.
  // Which actions a job used, how often, and what the filter kept from the AI: how many of which kind, never the thing itself.
  `CREATE TABLE IF NOT EXISTS uses (task_id INTEGER NOT NULL, action TEXT NOT NULL, times INTEGER NOT NULL, failed INTEGER NOT NULL,
    hidden TEXT NOT NULL, PRIMARY KEY (task_id, action)) WITHOUT ROWID`,
  // What each question to an AI took, also one that failed. n and version: the result that came of it, 0 for the lead, a check and
  // a failure. Empty where nobody said it.
  `CREATE TABLE IF NOT EXISTS took (task_id INTEGER NOT NULL, k INTEGER NOT NULL, n INTEGER NOT NULL, version INTEGER NOT NULL, handover INTEGER NOT NULL,
    helper_id INTEGER, ai TEXT NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL, ended TEXT NOT NULL, ms INTEGER, input INTEGER, cached INTEGER,
    output INTEGER, cost REAL, at INTEGER NOT NULL, PRIMARY KEY (task_id, k)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS results (task_id INTEGER NOT NULL, version INTEGER NOT NULL, helper_id INTEGER, ai TEXT,
    data TEXT NOT NULL, made_at INTEGER NOT NULL, PRIMARY KEY (task_id, version)) WITHOUT ROWID`,
  // What the lead asked the user, and what the user said. The question is an AI's text, the answer the user's own.
  `CREATE TABLE IF NOT EXISTS questions (run_id INTEGER NOT NULL, n INTEGER NOT NULL, task_id INTEGER NOT NULL, question TEXT NOT NULL,
    answer TEXT, asked_at INTEGER NOT NULL, answered_at INTEGER, PRIMARY KEY (run_id, n)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS events (run_id INTEGER NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL, task_id INTEGER,
    helper_id INTEGER, ai TEXT, text TEXT NOT NULL, PRIMARY KEY (run_id, n)) WITHOUT ROWID`,
  ...TEAM_TABLES,
  ...CHANGE_TABLES,
  ...GOOGLE_TABLES,
  ...ALERT_TABLES,
  ...CLAUDE_TABLES,
  ...SUGGESTION_TABLES,
  ...PROJECT_TABLES,
];

/** From version 1: time was one end time for the whole run, and trouble with an AI wasn't kept. */
const TO_VERSION_2 = [
  "ALTER TABLE helpers ADD COLUMN trouble TEXT NOT NULL DEFAULT '{}'",
  "ALTER TABLE runs ADD COLUMN worked INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE runs ADD COLUMN waited INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE runs ADD COLUMN counted_to INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE runs DROP COLUMN ends_at",
  "UPDATE runs SET counted_to = started_at, limits = json_set(limits, '$.waitingDays', 7)",
  "UPDATE teams SET limits = json_set(limits, '$.waitingDays', 7)",
  "ALTER TABLE tasks ADD COLUMN failed_on TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE tasks ADD COLUMN others_until INTEGER",
  "ALTER TABLE tasks ADD COLUMN given_back INTEGER NOT NULL DEFAULT 0",
];

/** From version 2: there was one team, and no page to change it. New tables are made by TABLES. */
const TO_VERSION_3 = ["ALTER TABLE teams ADD COLUMN removed INTEGER NOT NULL DEFAULT 0", "ALTER TABLE tasks ADD COLUMN gets TEXT NOT NULL DEFAULT '{}'"];

/** From version 3: a computer had one AI, and no job waited for another. */
const TO_VERSION_4 = [
  "ALTER TABLE tasks ADD COLUMN waits_for TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE tasks ADD COLUMN ai TEXT",
  "ALTER TABLE helpers ADD COLUMN rests TEXT NOT NULL DEFAULT '{}'",
  "UPDATE helpers SET rests = json_object(json_extract(ais, '$[0]'), resting_until) WHERE resting_until IS NOT NULL AND json_array_length(ais) > 0",
];

/** From version 4: a result had one version, and nobody checked it. */
const TO_VERSION_5 = [
  "ALTER TABLE tasks ADD COLUMN checks INTEGER",
  "ALTER TABLE progress RENAME TO progress_before",
  `CREATE TABLE progress ${PROGRESS}`,
  `INSERT INTO progress (task_id, n, version, state, handover, helper_id, ai, item, saved_at) SELECT p.task_id, p.n, 1, CASE t.status WHEN 'done' THEN 'ok' ELSE 'new' END, p.handover, p.helper_id, p.ai, p.item, p.saved_at
   FROM progress_before p JOIN tasks t ON t.id = p.task_id`,
  "DROP TABLE progress_before",
];

/** From version 7: a computer didn't say what else it knows how to do. */
const TO_VERSION_8 = [
  "ALTER TABLE helpers ADD COLUMN knows TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE helpers ADD COLUMN models TEXT NOT NULL DEFAULT '{}'",
  "ALTER TABLE agents ADD COLUMN main_model TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE agents ADD COLUMN backup_model TEXT NOT NULL DEFAULT ''",
];

/** From version 9: an agent had one backup and no level, and nothing said why another AI did a job. From version 10: no
 * agent made pictures. From version 11: nobody wrote down which notes hold the client's data. From version 13: no app could suggest a team. A table that was just made has them already. */
const NEW_COLUMNS = [
  ["runs", "urgent", "INTEGER NOT NULL DEFAULT 0"], ["teams", "ais", "TEXT"], ["checks", "ai", "TEXT"], ["progress", "why", "TEXT NOT NULL DEFAULT ''"],
  ...["model", "effort", "why"].map((c) => ["tasks", c, "TEXT NOT NULL DEFAULT ''"]),
  ["agents", "main_effort", "TEXT NOT NULL DEFAULT ''"], ["agents", "level", "TEXT NOT NULL DEFAULT 'standard'"], ["agents", "backups", "TEXT NOT NULL DEFAULT '[]'"],
  ["agents", "pictures", "INTEGER NOT NULL DEFAULT 0"], ["documents", "client", "INTEGER"], ["documents", "only_run", "INTEGER"], ["proposals", "list_of", "INTEGER"],
  ["apps", "suggest", "INTEGER NOT NULL DEFAULT 0"], ["clients", "removed", "INTEGER NOT NULL DEFAULT 0"], ["runs", "ending", "TEXT"], ["rules", "said", "TEXT"],
  ["actions", "alone", "INTEGER NOT NULL DEFAULT 0"],
];

const sentence = (s: string) => s[0].toUpperCase() + s.slice(1);
const oneLine = (s: string, max: number) => hideSecrets(s).replace(/\s+/g, " ").trim().slice(0, max);
const list = (v: Value | undefined) => JSON.parse(String(v)) as number[];
/** How long, roughly, in words. */
const about = (ms: number) => {
  const [n, unit] = ms < 90 * MINUTE ? [ms / MINUTE, "minute"] : ms < 2 * DAY ? [ms / 60 / MINUTE, "hour"] : [ms / DAY, "day"];
  const whole = Math.max(1, Math.round(n));
  return `about ${whole} ${unit}${whole === 1 ? "" : "s"}`;
};
const cleanAis = (ais: string[]) => [...new Set(ais.slice(0, 20).map((a) => oneLine(a, 40)).filter(Boolean))];
const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
const num = (v: Value | undefined) => (v == null ? null : Number(v));
const some = (v: unknown): unknown => v ?? {};

/** One thing that waits for the user, with all it takes to decide it right there. */
export type Need = {
  /** When the user was first needed. */
  at: number;
  run: number;
  team: string;
  client: string;
  request: string;
  /** What can't go on until this is decided, or nothing. */
  holds: string;
} & (
  | { kind: "change"; job: number; title: string; change: ShownChange }
  | { kind: "question"; n: number; question: string }
  | { kind: "result"; job: number; title: string; item: ShownItem }
  /** Two rows of a list that may be the same thing. It belongs to no piece of work, so run is 0. */
  | { kind: "same"; pair: Pair }
  /** A step of a project is through and waits for the user's OK, or its work stopped early. */
  | { kind: "step"; project: { id: number; name: string }; step: { id: number; title: string }; early: boolean }
  /** The user's own AI app suggests a team, or a change to one. It belongs to no piece of work either. */
  | { kind: "suggested"; id: number; app: string; why: string; change: boolean }
);

/** A change as the user sees it: exactly what will be sent, and why. */
export interface ShownChange {
  id: number;
  what: string;
  /** Who asks for it. */
  member: string;
  client: string;
  details: Record<string, unknown>;
  why: string;
  state: ChangeState;
  outcome: string;
  /** Why the user is asked again. */
  note: string;
  said: string;
  /** Whether a computer looks if it happened, and what came of that. found: what came closest, as the tool said it. */
  look: string;
  found: string;
  /** What is known about one that is exactly the same. */
  same: string;
  /** Something like it may have gone through, and has to be looked at first. */
  locked: boolean;
  /** Nobody was asked, because the user ticked that. */
  alone: boolean;
}

/** What came of restoring a home, to tell the user what to do next. */
export interface Restored {
  savedAt: number;
  teams: number;
  work: number;
  /** Pieces of work that were open, and are stopped here. */
  stopped: number;
  schedules: number;
  /** Private links that need to be made anew. */
  starts: number;
  /** Teams that start after another one, paused now. */
  after: number;
  /** Agents and connections that only certain computers may work for. Those computers aren't here. */
  tied: number;
  /** Pieces of work that read from Google. Their texts aren't in the file. */
  google: number;
}

/** A home that is being restored can do nothing else, not even start what is due. */
const WHILE_RESTORING = ["mayTryPassword", "passwordWrong", "overview", "restore", "tick"];

export interface Overview {
  now: number;
  /** This home is being filled from a file: how many parts are done. */
  restoring: { done: number; parts: number; savedAt: number } | null;
  /** Everything in all teams that waits for the user, the oldest first. */
  needs: Need[];
  /** Which AIs an agent can be set to. */
  ais: string[];
  clients: { id: number; name: string; own: boolean }[];
  teams: { id: number; name: string; client: string; clientId: number; members: { name: string; role: string }[]; limits: Limits }[];
  runs: { id: number; team: string; request: string; scheduled: boolean; /** What started it, in words, if an event, another team or Claude did. */ byEvent: string; status: RunStatus; note: string; startedAt: number; itemsDone: number; items: number; /** How many of those that count as done still have to be checked. */ unchecked: number;
    waitingFor: string; /** What happens right now, in words, if no job of a member says it. */ now: string;
    /** How many results wait for the user's decision, and whether the lead waits for an answer. */
    needsYou: number; asksYou: boolean; /** How many changes wait for the user. */ changes: number }[];
  projects: ProjectLine[];
  /** Which page of the work this is, the newest first, and whether an older one follows. open: how many aren't over, on all pages. */
  work: { page: number; pages: number; open: number };
  helpers: { id: number; name: string; ais: string[]; online: boolean; seenAt: number | null; doing: string; problem: string;
    /** Its clients in Ringkeeper Connect. */
    links: { client: string; as: string; tools: number; problem: string }[] }[];
  /** The home's own work, if the user added a key for it. unknown: how many of the questions have no known price.
   * keys: which AIs it has one for, and what each has spent where the home counts that. */
  own: { id: number; doing: string; problem: string; questions: number; dollars: number; unknown: number; keys: { ai: string; model: string; limit: number | null; spent: string }[] } | null;
  /** The AIs the user can give the home a key for. learns: it may only do the user's own work. page: where a key is made. */
  ownAis: { ai: string; counted: boolean; learns: boolean; data: string; page: string }[];
  /** The phones and browsers that get alerts. */
  phones: ShownPhone[];
  /** Where the user's own AI app is connected: Claude or ChatGPT. */
  claude: ShownApp[];
  /** What the user said lately that is a rule now, or may be one. */
  learned: Learned[];
  /** What is new in the accounts the agents use. */
  accounts: AccountNews[];
  /** Ringkeeper Connect: whether a computer reaches a client through it, and whether the user closed the line about it. */
  connect: { linked: boolean; closed: boolean };
}

/** The newest version of a result, and what was last said about it. */
export interface ShownItem extends DoneItem {
  version: number;
  state: ItemState;
  why: string;
  /** It counts, though the reviewer wasn't fine with it: what was still wrong. */
  open: string;
  /** Its text is over the limit and was kept all the same: how long it is. */
  long: string;
  /** Whether the user can change it now, without having been asked. */
  canEdit: boolean;
  /** Why it wasn't the agent's main AI at its own level. Empty if it was. */
  switched: string;
  /** The AI that both wrote and checked it, if it was the same one. */
  sameAi: string;
  asks: ShownChange[];
}

/** One version of a result, with everything that was said about it. */
export interface ItemVersion {
  version: number;
  title: string;
  text: string;
  /** Who made it, where and on which AI. */
  by: string;
  switched: string;
  sameAi: string;
  savedAt: number;
  said: { by: string; verdict: string; notes: string; at: number }[];
  picture?: string;
}

export interface RunPage {
  id: number;
  team: string;
  teamId: number;
  learned: Learned[];
  /** Only for a team thought up from a description. team: null until it is ready. saved: the team the user made of it. */
  proposal: { client: number; team: TeamPlan | null; saved: number | null; /** It is about the columns of a list for this team instead. */ list: { team: number; name: string; plan: ListPlan | null } | null } | null;
  request: string;
  /** What the user added to the request. */
  files: { id: number; kind: DocumentKind; title: string; size: number }[];
  /** Marked by the user: a backup goes on at once. */
  urgent: boolean;
  /** What came with the event that started it, if one did. */
  event: { details: string; at: number; after: string | null } | null;
  /** The step of a project that it is for. */
  step: ReturnType<Projects["of"]>;
  status: RunStatus;
  note: string;
  answer: string | null;
  limits: Limits;
  /** What it may use if the user lets it go on after it ended early. null: it can't go on. */
  more: Limits | null;
  jobsUsed: number;
  /** Milliseconds in which a computer worked on it, and in which it waited. */
  worked: number;
  waited: number;
  /** What happens right now, in words, if no job of a member says it. */
  now: string;
  startedAt: number;
  endedAt: number | null;
  /** Neither fake AIs nor plans report a cost, so it is unknown, not zero. */
  cost: null;
  /** It read from Google: when that and everything written since is deleted, or that it was. */
  google: { until: number; gone: boolean } | null;
  /** What the lead asked the user. An open question has no answer yet. */
  questions: { n: number; question: string; answer: string | null; at: number }[];
  /** Every version of the final answer, the newest first. Empty until there is one. */
  answers: { version: number; text: string; by: string; at: number }[];
  /** The user changed a result after the answer was written, so the answer may not fit it. */
  answerIsOlder: boolean;
  jobs: { id: number; kind: Job["kind"]; member: string; version: number; title: string; status: JobStatus; note: string; items: number; done: ShownItem[]; /** How many results still have to be checked. */ unchecked: number; waitingFor: string;
    /** The jobs it waits or waited for, by title. */
    after: string[];
    /** The notes and files it was given, by name. */
    reads: string[];
    /** What it may look up, and what it may ask the user to change, by the names in Connect. */
    tools: string[]; asks: string[];
    /** What it did look up so far, and how much the filter kept from the AI. */
    used: UsedAction[];
    /** The list its results go to, and those it may ask. */
    list: { id: number; name: string } | null; looks: string[];
    /** While it is worked on: where, and on which AI. */
    on: string }[];
  events: { at: number; text: string }[];
}

const ANSWERING = "Put the answer together";
/** The lead's job when work stops early, and for how long it may wait for an AI. After that the home writes the answer itself. */
const ENDING = "Write down what there is";
const LAST_ANSWER = 30 * MINUTE;
const OWN_WORDS = "Your home";
/** What the lead hears when it asks, but the user chose that the team finishes alone. */
const NOT_THERE = "The user isn't there. Go on with the most careful reading, and say in the answer what you took for granted.";

/** What the page says when the data is from a newer version than the home that runs. */
export const NEWER_DATA = "Your home runs an older version than the one it ran before, so it does nothing, to keep your data safe. Update it: in Cloudflare open your home, then Deployments, and build it again.";

/** While the lead or the reviewer is at it, all jobs of the members can look finished, and the work isn't over. */
const nowWords = (jobs: Row[]): string => {
  const at = (kind: string) => jobs.find((j) => j.kind === kind && j.status === "working");
  const lead = at("lead");
  if (lead?.title === ENDING) return "The work stopped early, and the lead writes down what there is.";
  if (lead) return lead.title === ANSWERING ? "The results are in, and the lead is putting the answer together. The work isn't finished yet." : "The lead is planning.";
  return at("review") && !at("member") ? "The results are being checked. Some may be made again." : "";
};

export class Core {
  private readonly sql: Sql;
  private readonly now: () => number;
  private readonly tx: <T>(fn: () => T) => T;
  private readonly hold: number;
  private readonly toldAfter: number;
  private readonly teams: Teams;
  private readonly changes: Changes;
  private readonly google: Google;
  private readonly alerts: Alerts;
  private readonly saved: SavedHome;
  private readonly claude: FromClaude;
  private readonly suggestions: Suggestions;
  private readonly projects: Projects;
  /** Runs with a job that may read from Google, and no key yet. */
  private readonly wanted = new Set<number>();
  private signals = { look: false, news: false };
  /** Since when no computer that could do a waiting job is on. */
  private alone: number | null = null;
  /** How much work there is, up to the newest one counted. */
  private counted: { last: number; n: number } | null = null;

  constructor(sql: Sql, now: () => number, tx: <T>(fn: () => T) => T, hold = HOLD, key: (run: number) => Uint8Array | undefined = () => undefined, toldAfter = WAITS_FOR_COMPUTER) {
    this.google = new Google(sql, now, key);
    this.saved = new SavedHome(sql, now);
    sql = this.google.sql;
    this.sql = sql;
    this.now = now;
    this.tx = tx;
    this.hold = hold;
    this.toldAfter = toldAfter;
    this.teams = new Teams(sql, now);
    this.changes = new Changes(sql, now, this.google);
    this.alerts = new Alerts(sql, now);
    this.suggestions = new Suggestions(sql, now, this.teams);
    this.projects = new Projects(sql, now, {
      start: (team, request, once, how) => this.startRun(this.sql("SELECT * FROM teams WHERE id = ?", team)[0], request, once, how),
      clock: (run) => { if (!this.sql("SELECT 1 FROM tasks WHERE run_id = ? AND status = 'working' LIMIT 1", run).length) this.count(run, "waited"); },
      stop: (run, note) => this.endRun(this.sql("SELECT * FROM runs WHERE id = ?", run)[0], "stopped", note),
      say: (run, text) => this.event(run, text),
      made: (run) => this.madeIn(run), passed: (run) => this.allPassed(run),
      openChange: (run) => this.sql("SELECT 1 FROM actions WHERE run_id = ? AND status IN ('started', 'unsure') LIMIT 1", run).length > 0,
      shown: (run) => this.stepRun(run), hasReviewer: (team) => !!this.teams.reviewer(team),
      alert: (key, p, body) => this.alerts.once(key, { title: p.name, body, to: `/#/project/${p.id}` }),
    });
    this.claude = new FromClaude(sql, now, {
      // Its words are never looked through for a rule: only what the user says here can be one.
      start: (team, request, once, alone) => this.startRun(team, request, once, `Given through ${gaveIt(once)}.`, undefined, alone),
      page: (run, online) => this.runPage(run, online), google: (run) => this.google.ever(run) !== undefined, suggestions: this.suggestions,
    });
    this.tx(() => this.setUp());
  }

  private setUp(): void {
    // An older home on newer data, such as after going back to an earlier version in Cloudflare: it must not touch anything.
    if (this.sql("SELECT 1 FROM sqlite_master WHERE name = 'settings'")[0] && Number(this.setting("version")) > DATA) throw new Error(NEWER_DATA);
    for (const t of TABLES) this.sql(t);
    const version = this.setting("version");
    if (version === String(DATA)) return;
    if (version && !/\bknows\b/.test(String(this.sql("SELECT sql FROM sqlite_master WHERE name = 'helpers'")[0].sql))) for (const change of TO_VERSION_8) this.sql(change);
    if (version) for (const [table, column, kind] of NEW_COLUMNS) {
      if (!new RegExp(`\\b${column}\\b`).test(String(this.sql("SELECT sql FROM sqlite_master WHERE name = ?", table)[0].sql))) this.sql(`ALTER TABLE ${table} ADD COLUMN ${column} ${kind}`);
    }
    if (version === "1") for (const change of TO_VERSION_2) this.sql(change);
    if (version === "1" || version === "2") for (const change of TO_VERSION_3) this.sql(change);
    if (version === "1" || version === "2" || version === "3") for (const change of TO_VERSION_4) this.sql(change);
    // Before version 3 there were no rules, so their table was made just now, with everything in it.
    if (version === "3" || version === "4") this.sql("ALTER TABLE rules ADD COLUMN code TEXT");
    if (!/\brun_id\b/.test(String(this.sql("SELECT sql FROM sqlite_master WHERE name = 'rules'")[0].sql))) for (const change of RULES_FROM_WORK) this.sql(change);
    this.sql(RULES_INDEX);
    if (["6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18"].includes(String(version))) {
      if (Number(version) < 9) this.teams.hearAll();
      if (Number(version) < 10) this.teams.allowBefore(true);
      return this.set("version", String(DATA));
    }
    if (version && version !== "5") for (const change of TO_VERSION_5) this.sql(change);
    this.set("salt", randomBytes(16).toString("hex"));
    if (version) {
      // The table can be from before there were marks, or be new.
      if (!/\bmark\b/.test(String(this.sql("SELECT sql FROM sqlite_master WHERE name = 'actions'")[0].sql))) this.sql("ALTER TABLE actions ADD COLUMN mark TEXT NOT NULL DEFAULT ''");
      this.changes.markAll();
    } else this.teams.first();
    this.set("version", String(DATA));
  }

  // ---------- The whole home as a file ----------

  /** The next part of the file. The page puts them together, so a big home is never in memory here at once. */
  saveHome(at?: unknown): { head: Record<string, unknown> | null; part: SavedPart | null; next: string | null; of: number; done: number } {
    const { part, next } = this.saved.part(at);
    return { head: at ? null : { "ringkeeper-agents": "home", version: HOME_FILE, data: DATA, id: randomBytes(8).toString("hex"), savedAt: this.now() },
      part, next, of: SAVED.length, done: next ? Number((JSON.parse(next) as number[])[0]) : SAVED.length };
  }

  private restoring(): { id: string; next: number; parts: number; savedAt: number } | null {
    return JSON.parse(this.setting("restoring") ?? "null") as ReturnType<Core["restoring"]>;
  }

  /** Asked before every call. */
  mayCall(name: string): void {
    if (!WHILE_RESTORING.includes(name) && this.restoring()) throw new Problem("This home is being restored from a file. Finish that first, on its first page.");
  }

  /** Fills an empty home from a file, part by part. do: "start", "part", "end", or "stop" for an empty home again. */
  restore(v: Record<string, unknown>): { next: number; restored?: Restored } {
    return this.tx(() => {
      const now = this.restoring();
      this.signals.news = true;
      if (v.do === "start") return this.startRestore(v, now);
      if (!now) throw new Problem("This was finished or stopped already, maybe on another device. Reload the page.");
      if (v.do === "stop") {
        this.saved.empty();
        this.teams.first();
        this.sql("DELETE FROM settings WHERE key = 'restoring'");
        return { next: 0 };
      }
      if (v.id !== now.id) throw new Problem("That's another file than the one you began with. Choose the first one, or stop and start again.");
      if (v.do === "end") {
        if (now.next !== now.parts) throw new Problem("Not all of the file is here yet. Choose it again to go on.");
        return { next: now.next, restored: this.endRestore(now.savedAt) };
      }
      // The answer to this part was lost, and it was sent again.
      if (Number(v.n) < now.next) return { next: now.next };
      if (v.n !== now.next || now.next >= now.parts) throw damaged();
      this.saved.put(v.part);
      this.set("restoring", JSON.stringify({ ...now, next: now.next + 1 }));
      return { next: now.next + 1 };
    });
  }

  private startRestore(v: Record<string, unknown>, now: ReturnType<Core["restoring"]>): { next: number } {
    const head = some(v.head) as Record<string, unknown>;
    if (head["ringkeeper-agents"] !== "home" || typeof head.id !== "string" || !/^[0-9a-f]{16}$/.test(head.id) || typeof head.savedAt !== "number" || !Number.isInteger(v.parts) || Number(v.parts) < 1) {
      throw new Problem("This isn't a file of a saved home. Choose the one you saved with \"Save this home\".");
    }
    if (Number(head.version) > HOME_FILE || Number(head.data) > DATA) throw new Problem("This file is from a newer version of Ringkeeper Agents. Update this home first, then restore it.");
    if (Number(head.version) !== HOME_FILE || Number(head.data) < OLDEST_DATA) throw damaged();
    if (now) {
      if (now.id !== head.id || now.parts !== v.parts) throw new Problem("That's another file than the one you began with. Choose the first one, or stop and start again.");
      return { next: now.next };
    }
    if (this.sql("SELECT 1 FROM runs LIMIT 1").length) throw new Problem("This home already has work in it, and restoring would replace it. Restore into a new home.");
    if (this.own()) throw new Problem("Delete the keys of this home first, under When no computer is on. After restoring, add them again.");
    if (this.sql("SELECT 1 FROM helpers WHERE status = 'paired' LIMIT 1").length) throw new Problem("Remove the computers from this home first. After restoring, add them again.");
    this.saved.empty();
    this.set("restoring", JSON.stringify({ id: head.id, next: 0, parts: v.parts, savedAt: head.savedAt }));
    return { next: 0 };
  }

  /** Everything is here. What was open stops: the other home may still be going on with it, and nothing may be done twice. */
  private endRestore(savedAt: number): Restored {
    this.saved.tidy();
    if (this.sql("SELECT 1 FROM teams WHERE client_id NOT IN (SELECT id FROM clients)").length) throw damaged();
    this.changes.markAll();
    const open = this.sql("SELECT * FROM runs WHERE status = 'working'");
    const changes = this.sql("SELECT id, status, alone FROM actions WHERE status IN ('planned', 'asked', 'approved')");
    for (const run of open) this.endRun(run, "stopped", "This was still open when the home was saved, so it stopped here. The other home may have gone on with it. Everything finished until then is kept.");
    // Left over where a job went on while the file was being saved.
    this.sql("UPDATE tasks SET status = 'stopped' WHERE status IN ('waiting', 'working', 'checking', 'asking', 'changing')");
    this.sql("UPDATE actions SET status = 'dropped', ended_at = ? WHERE status IN ('planned', 'asked', 'approved')", this.now());
    // Not the usual note: with this one, a change isn't taken up again if the user lets the work go on here.
    for (const a of changes) this.sql("UPDATE actions SET note = ? WHERE id = ?", `${a.status === "approved" && !a.alone ? "You approved it, and it" : "It"} wasn't made yet when the home was saved. The other home may have made it since. Look there before you ask for it again.`, a.id);
    this.sql("DELETE FROM settings WHERE key = 'restoring'");
    this.event(0, "This home was restored from a file.");
    const count = (q: string) => Number(this.sql(`SELECT COUNT(*) AS n FROM ${q}`)[0].n);
    return { savedAt, teams: count("teams WHERE removed = 0"), work: count("runs WHERE status <> 'deleted'"), stopped: open.length, schedules: count("schedules"), starts: count("starts WHERE removed = 0 AND from_team IS NULL"), after: count("starts WHERE removed = 0 AND from_team IS NOT NULL"), tied: count("ties"), google: count("google WHERE run_id IN (SELECT id FROM runs WHERE status <> 'deleted')") };
  }

  // ---------- What came from Google ----------

  /** The runs that need a key before their next job can be given out. */
  keysWanted(): number[] {
    return [...this.wanted];
  }

  /** The key is safely kept, so from now on the run may read from Google, and all it writes is locked. False if the run
   * has one already, or is over. */
  keyReady(run: number, key: string): boolean {
    this.wanted.delete(run);
    return this.tx(() => {
      if (!this.runGoesOn(run) || this.google.ever(run)) return false;
      this.google.mark(run, this.clientOf(run), key);
      this.signals = { look: true, news: true };
      return true;
    });
  }

  keysToDrop(): { run: number; key: string }[] {
    return this.google.toDrop();
  }

  keyDropped(run: number): void {
    this.google.dropped(run);
  }

  keyFound(run: number): void {
    this.google.set(run, "away_at", null);
  }

  /** The key isn't where it should be. A new one can take a minute to show up. After ten the texts can never be read
   * again, so they are taken out, and the rest of the home goes on. True if that was done. */
  keyAway(run: number): boolean {
    return this.tx(() => {
      const g = this.google.of(run);
      if (!g) return false;
      if (g.away_at === null) this.google.set(run, "away_at", this.now());
      if (g.away_at === null || this.now() - Number(g.away_at) < KEY_AWAY) return false;
      this.forget(run, "The key for what this work read from Google is gone, so it can't be read any more. It was deleted.");
      return true;
    });
  }

  /** The user's button: deletes now what would be deleted later. */
  forgetGoogle(run: number): { id: number } {
    return this.tx(() => {
      if (!this.google.of(run)) throw new Problem("This was deleted already. Reload the page.");
      this.forget(run, "You deleted what this work read from Google, and everything written since.");
      return { id: run };
    });
  }

  private forget(id: number, why: string): void {
    this.google.wipe(id);
    const run = this.sql("SELECT * FROM runs WHERE id = ?", id)[0];
    if (run.status === "working") this.endRun(run, "stopped", why);
    else this.event(id, why);
    this.signals.news = true;
  }

  /** Deletes what is due: after 30 days, or once the client's Google isn't connected on any computer any more. */
  private forgetDue(): void {
    const now = this.now();
    for (const g of this.google.all()) {
      const id = Number(g.run_id);
      if (now >= Number(g.since) + GOOGLE_KEEP) {
        this.forget(id, `What this work read from Google, and everything written since, was deleted after ${GOOGLE_DAYS} days. Google's rules allow no more.`);
        continue;
      }
      // Closed, still starting or partly not working isn't disconnected. No computer with this client at all is, at once.
      const links = this.teams.links(Number(g.client_id));
      const there = links.some(({ link }) => link.problem || link.note || link.tools.some((x) => x.google));
      if (there) this.google.set(id, "lost_at", null);
      else if (links.length && g.lost_at === null) this.google.set(id, "lost_at", now);
      else if (!links.length || now >= Number(g.lost_at) + GOOGLE_LOST) this.forget(id, "Google isn't connected for this client any more, so what this work read there, and everything written since, was deleted.");
    }
  }

  /** Whether a job may read from Google. */
  private readsGoogle(t: Row): boolean {
    const names = this.toolsOf(t);
    return names.length > 0 && this.teams.links(this.clientOf(t.run_id)).some(({ link }) => link.tools.some((x) => x.google && names.includes(x.name)));
  }

  /** A job that may read from Google waits a moment until its run has a key. */
  private hasKey(t: Row): boolean {
    if (this.google.of(t.run_id) || !this.readsGoogle(t)) return true;
    this.wanted.add(Number(t.run_id));
    return false;
  }

  /** What changed since the last call: look = helpers should ask for work or check their job, news = open pages should refresh. */
  takeSignals(): { look: boolean; news: boolean } {
    const s = this.signals;
    this.signals = { look: false, news: false };
    return s;
  }

  // ---------- Sign-in ----------

  /** False while there were too many wrong passwords. Then nothing more is written, so guessing can't use up the day's limit. */
  mayTryPassword(): boolean {
    const w = JSON.parse(this.setting("wrong") ?? "null") as { since: number; count: number } | null;
    return !w || this.now() - w.since > WRONG_WINDOW || w.count < WRONG_LIMIT;
  }

  passwordWrong(): void {
    const w = JSON.parse(this.setting("wrong") ?? "null") as { since: number; count: number } | null;
    const fresh = !w || this.now() - w.since > WRONG_WINDOW;
    this.set("wrong", JSON.stringify(fresh ? { since: this.now(), count: 1 } : { since: w.since, count: w.count + 1 }));
  }

  // ---------- Helpers: pairing and removal ----------

  /** Keeps a pairing code, as a hash. One code at a time: a new one replaces the last. */
  addPairing(codeHash: string): { until: number } {
    const until = this.now() + CODE_LASTS;
    this.tx(() => {
      this.sql("DELETE FROM helpers WHERE status = 'pairing'");
      this.sql("INSERT INTO helpers (name, status, code_hash, code_until) VALUES ('', 'pairing', ?, ?)", codeHash, until);
    });
    return { until };
  }

  /** Uses up a pairing code. Null when it is wrong, used or too old. */
  pair(codeHash: string, keyHash: string, name: string, ais: string[]): { id: number; name: string } | null {
    return this.tx(() => {
      const row = this.sql("SELECT id FROM helpers WHERE status = 'pairing' AND code_hash = ? AND code_until > ?", codeHash, this.now())[0];
      if (!row) return null;
      const clean = this.freeName(oneLine(name, 60) || "Computer");
      this.sql(
        "UPDATE helpers SET name = ?, status = 'paired', code_hash = NULL, code_until = NULL, key_hash = ?, ais = ?, paired_at = ?, seen_at = ? WHERE id = ?",
        clean, keyHash, JSON.stringify(cleanAis(ais)), this.now(), this.now(), Number(row.id),
      );
      this.teams.allowBefore();
      this.event(0, `${clean} was added.`, { helper: Number(row.id) });
      this.signals.news = true;
      return { id: Number(row.id), name: clean };
    });
  }

  private freeName(wanted: string, own = false): string {
    const taken = new Set(this.sql("SELECT name FROM helpers WHERE status = 'paired'").map((r) => String(r.name)));
    let name = wanted;
    // The home's own name isn't for a computer, so nobody mixes up the two.
    for (let i = 2; taken.has(name) || (!own && name === OWN_NAME); i++) name = `${wanted} (${i})`;
    return name;
  }

  /** An older version of the helper says nothing, and gets no work that it couldn't do right. */
  private knowsNow(id: number, knows: string[]): void {
    const now = JSON.stringify(knows.filter((k) => ["events", "models", "effort", "pictures", "painters", "lists"].includes(k)));
    if (this.sql("SELECT knows FROM helpers WHERE id = ?", id)[0].knows !== now) this.sql("UPDATE helpers SET knows = ? WHERE id = ?", now, id);
  }

  /** Which models its AIs have, to choose from. */
  private hasModels(id: number, models: Record<string, Model[]>): void {
    const now = JSON.stringify(models);
    if (this.sql("SELECT models FROM helpers WHERE id = ?", id)[0].models === now) return;
    this.sql("UPDATE helpers SET models = ? WHERE id = ?", now, id);
    // A job may have waited for one of them.
    this.signals = { look: true, news: true };
  }

  /** The user added an AI on that computer, or took one away. */
  private hasNow(id: number, ais: string[]): void {
    const h = this.sql("SELECT * FROM helpers WHERE id = ?", id)[0];
    if (!ais.length || h.ais === JSON.stringify(ais)) return;
    this.sql("UPDATE helpers SET ais = ? WHERE id = ?", JSON.stringify(ais), id);
    this.teams.allowBefore();
    this.rest(h, Object.fromEntries(Object.entries(restsOf(h)).filter(([a]) => ais.includes(a))));
    this.event(0, `${h.name} now has ${and(ais)}.`, { helper: id });
    this.signals.news = true;
  }

  /** Whose key this is. Null for a wrong key or a removed helper. */
  helperByKey(keyHash: string): number | null {
    const r = this.sql("SELECT id FROM helpers WHERE status = 'paired' AND key_hash = ?", keyHash)[0];
    return r ? Number(r.id) : null;
  }

  removeHelper(id: number): boolean {
    // The home itself stops through ownOff, which also gives up its key.
    return id !== this.own()?.id && this.tx(() => this.removeNow(id, "was removed"));
  }

  private removeNow(id: number, what: string): boolean {
    const h = this.sql("SELECT name FROM helpers WHERE id = ? AND status = 'paired'", id)[0];
    if (!h) return false;
    this.sql("UPDATE helpers SET status = 'removed', key_hash = NULL WHERE id = ?", id);
    this.sql("DELETE FROM links WHERE helper_id = ?", id);
    this.forgetDue();
    this.event(0, `${h.name} ${what}.`, { helper: id });
    for (const t of this.sql("SELECT * FROM tasks WHERE status = 'working' AND helper_id = ? ORDER BY id", id)) {
      this.jobTo(t, "waiting", { note: `${h.name} ${what}. The job goes to the next computer.` });
      this.event(Number(t.run_id), `${h.name} ${what}, so "${t.title}" goes to another computer.`, { task: Number(t.id), helper: id });
    }
    for (const a of this.openChanges("started")) if (num(a.helper_id) === id) this.maybeMade(a, `${h.name} was removed in the middle of it`);
    this.signals = { look: true, news: true };
    return true;
  }

  // ---------- The home's own work, with a key the user added for it ----------

  updatesKept(): UpdatesKept {
    return JSON.parse(this.setting("updates") ?? "{}");
  }

  keepUpdates(k: UpdatesKept): void {
    this.set("updates", JSON.stringify(k));
  }

  /** The notes about AI models, only for the page. No job gets them. */
  modelNotes(): ModelNote[] {
    return JSON.parse(this.setting("model notes") ?? "[]");
  }

  /** Says if they are different from before. */
  keepModelNotes(notes: ModelNote[]): boolean {
    const now = JSON.stringify(notes);
    if (now === this.setting("model notes")) return false;
    this.set("model notes", now);
    return true;
  }

  aisConnected(): string[] {
    return this.teams.connected();
  }

  /** Which models the agents work with, the main one and the backups, each with the agents' names. */
  modelsUsed(): UsedModel[] {
    const all = new Map<string, UsedModel>(), ran = this.claudeRan();
    for (const t of this.sql("SELECT id, name FROM teams WHERE removed = 0 ORDER BY id")) {
      const any = this.teams.connected().filter(this.teams.mayUse(Number(t.id)));
      for (const a of this.sql("SELECT * FROM agents WHERE team_id = ? AND current = 1 ORDER BY id", t.id)) waysOf(a, any).forEach((w, i) => {
        const model = w.model || (w.ai === OPENROUTER ? this.ownKey(w.ai)?.model ?? "" : standardOf(w.ai)), key = `${w.ai}|${model}`;
        const u = all.get(key) ?? { ai: w.ai, model, ...(w.ai === "Claude" && ran[model] ? { ran: ran[model] } : {}), by: [], backup: [] };
        (i ? u.backup : u.by).push(`${a.name} (${t.name})`);
        all.set(key, u);
      });
    }
    return [...all.values()];
  }

  /** Which version last answered for each of Claude's short names. Its program on the user's computer picks it. */
  private claudeRan(): Record<string, string> {
    const ran: Record<string, string> = {};
    for (const { model } of this.sql("SELECT model FROM (SELECT ai, model FROM took ORDER BY task_id DESC, k DESC LIMIT 200) WHERE ai = 'Claude'")) {
      const short = CLAUDE_MODELS.find((m) => String(model).startsWith(`claude-${m.id}-`));
      if (short) ran[short.id] ??= String(model);
    }
    return ran;
  }

  /** To every rule about computers the home is one more of them, with the AIs it has a key for. */
  private own(): { id: number; keys: Record<string, OwnKey> } | null {
    const own = JSON.parse(this.setting("own") ?? "null");
    if (!own || own.keys) return own;
    // Before version 0.1.10 there was only one, for OpenRouter.
    const { id, ...key } = own;
    return { id, keys: { [OPENROUTER]: key } };
  }

  ownIs(): number | null {
    return this.own()?.id ?? null;
  }

  ownKey(ai: string): { model: string; sealed: string } | null {
    return this.own()?.keys[ai] ?? null;
  }

  /** A key the user added or changed. sealed: null keeps the one that is there. limit: what it may spend from now on, in US
   * dollars, for one whose spending is counted here. Gives back the locked key it replaces. */
  ownOn(ai: string, model: string, sealed: string | null, limit?: number): string | null {
    return this.tx(() => {
      const own = this.own(), was = own?.keys[ai];
      const lock = sealed ?? was?.sealed;
      if (!lock) throw new Problem(`Your home has no key for ${ai} any more. Add it again.`);
      const id = own?.id ?? Number(this.sql("INSERT INTO helpers (name, status, ais, paired_at, seen_at) VALUES (?, 'paired', '[]', ?, ?) RETURNING id", this.freeName(OWN_NAME, true), this.now(), this.now())[0].id);
      if (limit !== undefined) this.ownSpends(ai, nothingSpent(limit));
      this.ownSet(id, { ...own?.keys, [ai]: { model, sealed: lock } });
      if (sealed) this.event(0, was ? `Your home has another ${ai} key now.` : `Your home can work by itself now, with ${ai}.`, { helper: id });
      return sealed && was ? was.sealed : null;
    });
  }

  private ownSet(id: number, keys: Record<string, OwnKey>): void {
    this.set("own", JSON.stringify({ id, keys }));
    const models = Object.fromEntries(Object.keys(keys).flatMap((ai) => { const v = vendorOf(ai); return v ? [[ai, v.models.map((m) => ({ id: m.id, name: m.name }))]] : []; }));
    this.sql("UPDATE helpers SET ais = ?, models = ?, trouble = '{}', rests = '{}', resting_until = NULL WHERE id = ?", JSON.stringify(Object.keys(keys)), JSON.stringify(models), id);
    this.signals = { look: true, news: true };
  }

  /** Gives back the locked key, whose lock has to go too. */
  ownOff(ai: string): string | null {
    return this.tx(() => {
      const own = this.own();
      if (!own?.keys[ai]) return null;
      const { [ai]: gone, ...left } = own.keys;
      this.ownSpends(ai, null);
      if (Object.keys(left).length) {
        this.ownSet(own.id, left);
        this.event(0, `Your home has no ${ai} key any more.`, { helper: own.id });
        for (const t of this.sql("SELECT * FROM tasks WHERE status = 'working' AND helper_id = ? AND ai = ? ORDER BY id", own.id, ai)) {
          this.jobTo(t, "waiting", { note: `Your home has no ${ai} key any more. Another AI goes on.` });
          this.event(Number(t.run_id), `Your home has no ${ai} key any more, so another AI goes on with "${t.title}".`, { task: Number(t.id), helper: own.id });
        }
      } else {
        this.sql("DELETE FROM settings WHERE key = 'own'");
        this.removeNow(own.id, "doesn't work by itself any more");
      }
      return gone.sealed;
    });
  }

  /** What another start of the home set aside is over, because it asks one question at a time and this start knows its own. */
  private readonly start = randomUUID();

  /** What a key has spent, counted here. null: it has no limit yet, or it can't be read. */
  ownSpent(ai: string): Spent | null {
    const s = JSON.parse(this.setting("own_spent") ?? "{}")[ai];
    return isSpent(s) ? afterStart(s, this.start) : null;
  }

  private ownSpends(ai: string, s: Spent | null): void {
    const { [ai]: _, ...others } = JSON.parse(this.setting("own_spent") ?? "{}");
    this.set("own_spent", JSON.stringify(s ? { ...others, [ai]: s } : others));
  }

  /** Written down before a question goes out: Cloudflare holds the question back until the storage has it. */
  ownPurse(ai: string): Purse {
    return {
      hold: (most) => {
        const s = this.ownSpent(ai);
        if (!s) return "lost";
        const name = `${this.start} ${randomUUID()}`, next = hold(s, name, most);
        if (typeof next !== "object") return next;
        this.ownSpends(ai, next);
        return { name };
      },
      settle: (name, cost) => {
        const s = this.ownSpent(ai);
        if (s) this.ownSpends(ai, settle(s, name, cost));
      },
    };
  }

  private ownRow(): Row | undefined {
    const own = this.own();
    return own ? this.sql("SELECT * FROM helpers WHERE id = ?", own.id)[0] : undefined;
  }

  /** Whether a computer that is on could do this job. Then the home leaves it alone, busy or not: the user pays for each of the home's questions. */
  private othersOn(t: Row, online?: number[]): boolean {
    const own = this.own()?.id;
    return this.sql("SELECT * FROM helpers WHERE status = 'paired'").some((h) => Number(h.id) !== own && this.isOn(h, online) && this.can(h, t, online));
  }

  /** When the home should do something itself: now, a moment later, or null for nothing. */
  ownDue(online: number[] = []): number | null {
    const h = this.restoring() ? undefined : this.ownRow();
    if (!h || !free(h, this.now()).length) return null;
    const tomorrow = this.ownTired();
    if (this.busy(h)) return tomorrow ?? this.now();
    const jobs = this.sql("SELECT t.*, r.limits FROM tasks t JOIN runs r ON r.id = t.run_id WHERE t.status = 'waiting' ORDER BY t.id").filter((t) => this.canStart(t) && this.can(h, t, online));
    if (!jobs.length) return null;
    if (jobs.every((t) => this.othersOn(t, online))) {
      this.alone = null;
      return null;
    }
    if (tomorrow) return tomorrow;
    // A connection that is gone for a moment is no reason to spend money.
    if (this.sql("SELECT 1 FROM helpers WHERE status = 'paired' AND id <> ? LIMIT 1", h.id).length) return (this.alone ??= this.now()) + ALONE;
    return this.now();
  }

  ownNext(online: number[] = []): NextAnswer {
    const own = this.own(), due = this.ownDue(online);
    return own && due !== null && due <= this.now() ? this.next(own.id, false, [], online) : { status: "nothing" };
  }

  /** `detail`: what is wrong, from our own code, never from the service. */
  ownGivesBack(sent: GiveBack, detail?: string): SaveAnswer {
    return this.tx(() => {
      const own = this.own();
      if (!own) return { status: "moved", message: MOVED };
      const key = own.keys[sent.ai];
      if (sent.why === "trouble" && key) this.set("own", JSON.stringify({ id: own.id, keys: { ...own.keys, [sent.ai]: { model: key.model, sealed: key.sealed, ...(detail ? { said: detail } : {}) } } }));
      return this.giveBack(own.id, sent);
    });
  }

  private ownUse(): { day: string; ms: number; month: string; questions: number; dollars: number; unknown: number } {
    const day = new Date(this.now()).toISOString().slice(0, 10), month = day.slice(0, 7);
    const was = JSON.parse(this.setting("own_use") ?? "{}");
    return { day, ms: was.day === day ? was.ms : 0, ...(was.month === month ? { month, questions: was.questions, dollars: was.dollars, unknown: was.unknown } : { month, questions: 0, dollars: 0, unknown: 0 }) };
  }

  /** What one question took. A price nobody told is counted as unknown, never as nothing. */
  ownUsed(ms: number, used?: Used): void {
    const u = this.ownUse();
    this.set("own_use", JSON.stringify({ ...u, ms: u.ms + ms, ...(used ? { questions: u.questions + 1, dollars: u.dollars + (used.cost ?? 0), unknown: u.unknown + (used.cost === undefined ? 1 : 0) } : {}) }));
    this.signals.news = true;
  }

  /** After a day's work: when the next day begins, by Cloudflare's clock. */
  private ownTired(): number | null {
    return this.ownUse().ms < OWN_DAY ? null : (Math.floor(this.now() / DAY) + 1) * DAY;
  }

  /** Why the home doesn't do this itself, for a job that no computer can do now. */
  private ownWhy(t: Row, h: Row): string {
    const ways = this.waysFor(t).ways;
    if (this.toolsOf(t).some((n) => n !== WEB)) return "Your home can't do it by itself, because it may need a client's tools.";
    if (this.pdfToRead(t)) return "Your home can't do it by itself, because it can't read PDFs from the web.";
    if (!this.reaches(Number(h.id), t)) return "";
    const has = aisOf(h), mine = [...new Set(ways.map((w) => w.ai))].filter((ai) => has.includes(ai));
    if (!mine.length) return this.agentOf(t).main_ai === "any" ? "" : `Your home can't do it by itself, because it only has ${and(has)}. To let it, choose "Any AI" for ${this.memberName(t)} on the team's page, under Change.`;
    const wrong = mine.map((ai) => this.problemOf(h, ai)).filter(Boolean);
    if (wrong.length === mine.length) return `Your home can't do it either. ${wrong.join(" ")}`;
    if (!free(h, this.now()).some((ai) => mine.includes(ai))) return this.ownRests(h, mine);
    return this.ownTired() ? `Your home did its ${OWN_DAY / 60 / MINUTE} hours for today. It goes on tomorrow.` : "";
  }

  private ownRests(h: Row, ais: string[]): string {
    const rests = ais.filter((ai) => restsOf(h)[ai] > this.now());
    return rests.length > 1 ? `The keys of your home for ${and(rests)} are used up or have to wait. ${this.triedAgain([h], "any")}` : `The ${rests[0] ?? ais[0]} key of your home is used up or has to wait. ${this.triedAgain([h], rests[0] ?? ais[0])}`;
  }

  private ownShown(): Overview["own"] {
    const own = this.own(), h = this.ownRow();
    if (!own || !h) return null;
    const { questions, dollars, unknown } = this.ownUse();
    const job = this.sql("SELECT title FROM tasks WHERE status = 'working' AND helper_id = ? ORDER BY id", own.id)[0];
    const rests = !free(h, this.now()).length && usable(h).length;
    return {
      id: own.id, problem: this.problemOf(h), questions, dollars, unknown,
      keys: Object.entries(own.keys).map(([ai, k]) => {
        const s = isCounted(ai) ? this.ownSpent(ai) : null;
        return { ai, model: k.model, limit: s?.limit ?? null, spent: s ? spentWords(s) : "" };
      }),
      doing: job ? `Working on "${job.title}"` : rests ? this.ownRests(h, usable(h)) : this.ownTired() ? `Your home did its ${OWN_DAY / 60 / MINUTE} hours for today. It goes on tomorrow.` : "",
    };
  }

  /** The user fixed what was wrong on a computer: its AIs may be tried again. */
  tryAgain(id: number): boolean {
    return this.tx(() => {
      const h = this.sql("SELECT * FROM helpers WHERE id = ? AND status = 'paired'", id)[0];
      if (!h) return false;
      this.clearTrouble(h);
      return true;
    });
  }

  private clearTrouble(h: Row): void {
    if (h.trouble === "{}") return;
    this.sql("UPDATE helpers SET trouble = '{}' WHERE id = ?", h.id);
    h.trouble = "{}";
    this.signals = { look: true, news: true };
  }

  // ---------- The user: ask, stop ----------

  /** Starts a run. The same `once` again gives the first run back, so a double tap doesn't start two. */
  ask(teamId: number, request: string, once: string, urgent = false, alone?: boolean, files: unknown = []): { id: number } {
    const goal = hideSecrets(String(request ?? "")).trim();
    if (!goal) throw new Problem("Write what you want the team to do.");
    if (goal.length > MAX_REQUEST) throw new Problem(`That's too long (${goal.length} characters, at most ${MAX_REQUEST}).`);
    if (!/^[\w-]{8,80}$/.test(once) || !Array.isArray(files)) throw new Problem("Something went wrong on this page. Reload it and try again.");
    return this.tx(() => {
      const before = this.sql("SELECT id FROM runs WHERE once = ?", once)[0];
      if (before) return { id: Number(before.id) };
      const team = this.sql("SELECT * FROM teams WHERE id = ? AND removed = 0", teamId)[0];
      if (!team) throw new Problem("That team doesn't exist any more. Reload the page.");
      const id = this.startRun(team, goal, once, `You asked the team${urgent ? ", as urgent work" : ""}${files.length ? `, with ${files.length === 1 ? "a file" : `${files.length} files`}` : ""}.`, undefined, alone, files);
      if (urgent) this.sql("UPDATE runs SET urgent = 1 WHERE id = ?", id);
      this.learn(id, goal, "request");
      return { id };
    });
  }

  /** Urgent work switches to a backup at once. The user can change their mind while it goes on. */
  setUrgent(id: number, on: boolean): { id: number } {
    return this.tx(() => {
      const run = this.sql("SELECT urgent FROM runs WHERE id = ? AND status = 'working'", id)[0];
      if (!run) throw new Problem("This work is over already. Reload the page.");
      if (!!run.urgent !== on) {
        this.sql("UPDATE runs SET urgent = ? WHERE id = ?", on ? 1 : 0, id);
        this.event(id, on ? "You marked this work as urgent." : "You took the urgent mark away.");
        this.signals = { look: true, news: true };
      }
      return { id };
    });
  }

  /** Asks for a team that fits what the user describes. It is work like any other, with one turn and no tools, and it
   * changes nothing: the user looks the proposal over and makes the team. */
  design(sent: Record<string, unknown>): { id: number } {
    const goal = hideSecrets(String(sent.request ?? "")).trim();
    if (!goal) throw new Problem(sent.list === undefined ? "Describe what the team should do." : "Describe what the list is for.");
    if (goal.length > MAX_REQUEST) throw new Problem(`That's too long (${goal.length} characters, at most ${MAX_REQUEST}).`);
    const once = String(sent.once ?? "");
    if (!/^[\w-]{8,80}$/.test(once)) throw new Problem("Something went wrong on this page. Reload it and try again.");
    return this.tx(() => {
      const before = this.sql("SELECT id FROM runs WHERE once = ?", once)[0];
      if (before) return { id: Number(before.id) };
      if (sent.list !== undefined) {
        const { designer, team } = this.teams.listDesigner(sent.list);
        const id = this.startRun(designer, goal, once, "You described a list.", "Propose the columns");
        this.sql("INSERT INTO proposals (run_id, list_of) VALUES (?, ?)", id, team);
        return { id };
      }
      const client = sent.newClient === undefined ? sent.client : this.teams.edit("save-client", { name: sent.newClient, own: sent.own }).id;
      const id = this.startRun(this.teams.designer(client), goal, once, "You described a team.", "Propose a team");
      this.sql("INSERT INTO proposals (run_id) VALUES (?)", id);
      return { id };
    });
  }

  /** What a team's file holds, for the user to look over. Nothing is made yet. */
  lookAtFile(file: unknown): TeamPlan {
    return fromFile(file);
  }

  teamFile(id: number): { name: string; text: string; plan: TeamPlan } | null {
    return this.teams.file(id);
  }

  starters(): Record<string, TeamPlan> {
    return STARTERS;
  }

  private proposal(runId: Value): Row | undefined {
    return this.sql("SELECT * FROM proposals WHERE run_id = ?", runId)[0];
  }

  private startRun(team: Row, request: string, once: string, how: string, job = "Plan the work", alone = limitsOf(team).alone, files: unknown[] = []): number {
    const now = this.now();
    const id = Number(
      this.sql("INSERT INTO runs (team_id, once, request, limits, status, started_at, counted_to) VALUES (?, ?, ?, ?, 'working', ?, ?) RETURNING id",
        team.id, once, request, JSON.stringify({ ...limitsOf(team), alone: alone || undefined }), now, now)[0].id,
    );
    this.event(id, how);
    this.teams.documents.addToRun(Number(team.id), id, files);
    this.addLeadJob(id, Number(team.id), job);
    return id;
  }

  /** Takes a rule for later out of what the user typed. Only the user's own words may ever come here. A clear one is used
   * at once, an unclear one is asked about. agent: who it was said to. */
  private learn(runId: number, said: string, about: "request" | "result" | "question", agent: number | null = null): void {
    const team = Number(this.sql("SELECT team_id FROM runs WHERE id = ?", runId)[0].team_id);
    for (const s of standing(said)) {
      // In a request, "always" is mostly about that request. After Google, the words can hold something that must go again,
      // and only the user can tell.
      const clear = s.clear && !this.google.ever(runId) && !(about === "request" && !/from (?:now|today) on|going forward/i.test(s.text));
      if (clear && this.teams.hasRoom(team)) {
        const did = this.teams.learn(team, s.text, runId, about);
        if (did) this.event(runId, `Learned: ${did.text}`);
      } else this.teams.askRule(team, s.text, this.google.lock(runId, s.text), runId, about, agent);
    }
  }

  /** Speech turned into text today, by UTC, as Cloudflare counts. Only how long it was is kept. */
  heard(seconds: number): { left: number } {
    return this.tx(() => {
      const day = Math.floor(this.now() / DAY), before = JSON.parse(this.setting("heard") ?? "null") as { day: number; seconds: number } | null;
      const all = (before?.day === day ? before.seconds : 0) + Math.ceil(seconds);
      if (all > A_DAY) throw new Problem(`That's enough speaking for today: ${A_DAY / 60} minutes a day, so that your Cloudflare account stays free. It starts again at midnight UTC. Until then, type, or use the microphone on your keyboard.`);
      this.set("heard", JSON.stringify({ day, seconds: all }));
      return { left: A_DAY - all };
    });
  }

  stop(runId: number): boolean {
    return this.tx(() => {
      const run = this.sql("SELECT * FROM runs WHERE id = ? AND status = 'working'", runId)[0];
      if (!run) return false;
      this.endRun(run, "stopped", "You stopped this. Everything finished before that is kept.");
      return true;
    });
  }

  /** What work that ended early may use if it goes on: the team's limits once more. null: it can't. */
  private moreFor(run: Row): Limits | null {
    if (!["limit", "stuck", "stopped"].includes(String(run.status)) || this.proposal(run.id) || this.google.ever(run.id)?.gone_at) return null;
    // A step that is accepted or made again goes on without this work.
    const step = this.projects.of(run.id);
    if (step && (step.accepted || !step.now)) return null;
    const team = this.sql("SELECT * FROM teams WHERE id = ? AND removed = 0", run.team_id)[0];
    return team ? limitsOf(team) : null;
  }

  /** The user's button: work that ended early goes on where it stopped. What is finished isn't made again, and nothing
   * that was approved before counts any more. */
  carryOn(runId: number): { id: number } {
    return this.tx(() => {
      this.expire();
      const run = this.sql("SELECT * FROM runs WHERE id = ?", runId)[0];
      const more = run && this.moreFor(run);
      if (!more) throw new Problem("This work can't go on. It may be going on already, or its team was removed. Reload the page.");
      if (!RUN_CHANGES[run.status as RunStatus].includes("working")) throw new Error(`A run can't go from ${run.status} to working.`);
      const limits: Limits = {
        ...more, jobs: this.jobsUsed(runId) + more.jobs, minutes: Math.ceil(Number(run.worked) / MINUTE) + more.minutes, waitingDays: Math.ceil(Number(run.waited) / DAY) + more.waitingDays, alone: limitsOf(run).alone,
      };
      // The time in between was neither work nor waiting.
      this.sql("UPDATE runs SET status = 'working', note = '', answer = NULL, ending = NULL, ended_at = NULL, counted_to = ?, limits = ? WHERE id = ?", this.now(), JSON.stringify(limits), runId);
      this.event(runId, `You let this go on. From here it may use ${more.jobs} more jobs, ${more.minutes} more minutes of work and ${more.waitingDays} more ${more.waitingDays === 1 ? "day" : "days"} of waiting.`);
      const made: Row[] = [];
      // Checks aren't taken up again: a job whose results still need one gets a new one.
      for (const t of this.sql("SELECT * FROM tasks WHERE run_id = ? AND status IN ('stopped', 'stuck') AND kind <> 'review' AND NOT (kind = 'lead' AND title = ?) ORDER BY id", runId, ENDING)) {
        for (const a of this.changes.ofJob(t)) if (a.status === "dropped" && a.note === WORK_OVER) this.changes.to(a, "planned");
        const asked = t.kind === "lead" && this.sql("SELECT 1 FROM questions WHERE task_id = ? AND answer IS NULL", t.id).length > 0;
        const whole = t.kind === "member" && !this.itemsOf(t).left.length;
        this.jobTo(t, asked ? "asking" : whole ? "checking" : "waiting", { givenBack: true, failures: 0, ...(wrongAnswer(t) ? { note: String(t.note) } : {}) });
        this.sql("UPDATE tasks SET failed_on = '[]', others_until = NULL WHERE id = ?", t.id);
        if (whole) made.push(this.task(t.id)!);
      }
      // Only now, when all of them are open again: the last one that is finished calls the lead.
      for (const t of made) this.settle(t);
      if (!this.sql("SELECT 1 FROM tasks WHERE run_id = ? AND status IN ('waiting', 'working', 'checking', 'asking', 'changing') LIMIT 1", runId).length) this.addLeadJob(runId, Number(run.team_id), "Plan what is left");
      this.signals = { look: true, news: true };
      return { id: runId };
    });
  }

  /** The user's button: takes a piece of work away for good. Its number stays taken, and so do its jobs' numbers, so nothing
   * that arrives late can end up in other work. What is left of a change says only that it was made, so the same one isn't
   * made twice by mistake. Rules and notes belong to the team, and stay. */
  deleteRun(id: number): { id: number } {
    return this.tx(() => {
      // Only what no key is needed for: work whose key is lost can be deleted too.
      const run = this.sql("SELECT status FROM runs WHERE id = ? AND status <> 'deleted'", id)[0];
      if (!run) throw new Problem("This work was deleted already. Reload the page.");
      if (run.status === "working") throw new Problem("This work is still going on. Open it and stop it first, then delete it.");
      const step = this.projects.of(id);
      if (step?.now) throw new Problem(`This is the work of the step "${step.title}" in the project "${step.name}", so the project still needs it. Send that step back or delete the project first.`);
      const open = this.sql("SELECT status FROM actions WHERE run_id = ? AND status IN ('asked', 'approved', 'started', 'unsure')", id);
      if (open.some((a) => a.status === "started")) throw new Problem("A change from this work is being made right now. Wait until it's known whether it worked, then delete it.");
      if (open.length) throw new Problem("Nobody knows yet whether a change from this work was made. Open the work and say whether it happened, then delete it.");
      if (!RUN_CHANGES[run.status as RunStatus].includes("deleted")) throw new Error(`A run can't go from ${run.status} to deleted.`);
      // Its key goes too.
      if (this.google.of(id)) this.google.wipe(id);
      const jobs = "(SELECT id FROM tasks WHERE run_id = ?)";
      for (const t of ["progress", "made", "checks", "results", "uses", "took"]) this.sql(`DELETE FROM ${t} WHERE task_id IN ${jobs}`, id);
      for (const t of ["questions", "events", "proposals"]) this.sql(`DELETE FROM ${t} WHERE run_id = ?`, id);
      this.sql("DELETE FROM looks WHERE action_id IN (SELECT id FROM actions WHERE run_id = ?)", id);
      this.sql("UPDATE actions SET details = '{}', why = '', note = '', said = '' WHERE run_id = ?", id);
      this.sql("UPDATE tasks SET title = 'Deleted', instructions = '', note = '', gets = '{}' WHERE run_id = ?", id);
      // What came with the event that started it. That it came stays, so the same one doesn't start it again.
      this.sql("UPDATE arrivals SET details = '' WHERE run_id = ?", id);
      this.teams.runDeleted(id);
      this.projects.runDeleted(id);
      this.sql("UPDATE runs SET status = 'deleted', request = '', note = '', answer = NULL WHERE id = ?", id);
      this.countedOut(id);
      this.signals.news = true;
      return { id };
    });
  }

  /** Something came through a private link. It may start a team, and nothing else. */
  arrive(keyHash: string, mark: { id?: string; same: string }, details: string): Arrived {
    return this.tx(() => {
      const came = this.teams.starts.arrive(keyHash, mark, details);
      if (came === "taken") {
        this.signals.news = true;
        this.startEvents();
      }
      return came;
    });
  }

  private startedBy(run: Row): string {
    const e = this.teams.starts.eventOf(run.once), step = this.projects.of(run.id);
    if (step) return `for the project ${step.name}`;
    const app = gaveIt(String(run.once));
    if (app) return `through ${app}`;
    return !e ? "" : e.after === null ? "by an event" : `after ${e.after}`;
  }

  private startEvents(): void {
    const started = this.teams.starts.startDue((team, request, once, after) => this.startRun(this.sql("SELECT * FROM teams WHERE id = ?", team)[0], request, once, after === null ? "Started by an event, through its private link." : `Started because ${after} was done.`));
    if (started) this.signals.news = true;
  }

  // ---------- The user: setting up teams ----------

  teamPage(id: number): TeamPage | null {
    return this.teams.teamPage(id);
  }

  agentPage(teamId: number, agentId: number): AgentPage | null {
    return this.teams.agentPage(teamId, agentId);
  }

  pictureShown(teamId: number, id: number): string | null {
    return this.teams.pictureShown(teamId, id);
  }

  documentPage(teamId: number, id: number): DocumentPage | null {
    return this.teams.documentPage(teamId, id);
  }

  listPage(teamId: number, id: number, look?: { only?: string; has?: string; page?: number; row?: number }): ListPage | null {
    return this.teams.lists.page(teamId, id, look);
  }

  listFile(teamId: number, id: number): { name: string; text: string } | null {
    return this.teamPage(teamId) && this.teams.lists.file(teamId, id);
  }

  /** One change to a client, team, agent, skill, rule, note or file, or who may read one. */
  edit(what: string, sent: Record<string, unknown>): { id: number; key?: string } {
    return this.tx(() => {
      if (what === "close-connect") {
        this.set("connect closed", "1");
        return { id: 0 };
      }
      const needed = what === "remove-team" ? this.projects.needsTeam(Number(sent.team)) : null;
      if (needed) throw new Problem(`The project "${needed}" has a step for this team that isn't accepted yet. Give that step to another team, or delete the project first.`);
      const mine = this.projects.edit(what, sent);
      if (mine) {
        this.signals = { look: true, news: true };
        return mine;
      }
      const done = what === "save-claude" ? this.claude.save(sent) : what === "remove-claude" ? this.claude.remove(sent.id)
        : what === "make-team" && sent.suggestion !== undefined ? this.suggestions.makeTeam(sent) : what === "save-suggestion" ? this.suggestions.saveChange(sent) : what === "decline-suggestion" ? this.suggestions.decline(sent.id) : this.teams.edit(what, sent);
      if (what === "save-tools") this.askAgain();
      if (what === "remove-team") this.suggestions.teamRemoved(done.id);
      // The next new client can get the same number, and must not find anything of this one.
      if (what === "remove-client") { this.suggestions.clientRemoved(done.id); this.claude.clientRemoved(done.id); this.projects.clientRemoved(done.id); }
      // Jobs keep what they were given, so helpers have nothing new to look at. Only these can let waiting work go on: where it
      // may go, what it may use, and which AI does it.
      this.signals = { look: ["save-tie", "save-tools", "save-team", "save-agent", "save-suggestion"].includes(what), news: true };
      return done;
    });
  }

  // ---------- The user's own AI app: Claude or ChatGPT ----------

  /** Only after the user pressed "Allow" on the home's own page. */
  claudeAllow(app: AppId, sent: Record<string, unknown>, codeHash: string, picked: string): void {
    this.tx(() => this.claude.allow(app, sent, codeHash, picked));
  }

  claudePickUp(codeHash: string, picked: string, keyHash: string, renewHash: string): boolean {
    const ok = this.tx(() => this.claude.pickUp(codeHash, picked, keyHash, renewHash));
    if (ok) this.signals.news = true;
    return ok;
  }

  claudeRenew(app: string, hash: string, keyHash: string, renewHash: string): boolean {
    return this.tx(() => this.claude.renew(app, hash, keyHash, renewHash));
  }

  /** null: the key isn't right, or not any more. what: null only asks that. */
  claudeAsk(keyHash: string, what: { tool: string; args: Record<string, unknown>; at: string; again?: boolean } | null, online: number[] = []): Said | null {
    return this.tx(() => {
      const app = this.claude.whose(keyHash);
      if (!app || !what) return app && { text: "", app: app.app as AppId, suggests: !!app.suggest };
      const said = this.claude.use(app, what.tool, what.args, what.at, online, what.again === true);
      if (what.tool === "give_work" && !said.problem) this.signals = { look: true, news: true };
      if (/^suggest_/.test(what.tool) && !said.problem) this.signals.news = true;
      return said;
    });
  }

  suggestion(id: number): ShownSuggestion | null {
    return this.suggestions.page(id);
  }

  // ---------- Alerts on the phone ----------

  /** The home's own keys for alerts. The first ones stay for good: every browser is told them when it turns alerts on. */
  alertsKey(fresh: AlertKey): string {
    if (!this.alertKey()) this.set("alert key", JSON.stringify(fresh));
    return this.alertKey()!.public;
  }

  alertKey(): AlertKey | null {
    return JSON.parse(this.setting("alert key") ?? "null") as AlertKey | null;
  }

  alertHome(): string {
    return this.setting("alert home") ?? "";
  }

  /** address: where the browser's maker takes its alerts, checked before. home: this home's own address, which the rules
   * for alerts want to be named to that maker. */
  addPhone(sent: { address: string; key: unknown; auth: unknown; name: unknown; before: unknown }, home: string): { id: number } {
    return this.tx(() => {
      const first = !this.alerts.on();
      const id = this.alerts.add(sent);
      if (this.alertHome() !== home) this.set("alert home", home);
      // What waits already is on the page the user is looking at.
      if (first) this.alerts.sync(this.asksOpen(), null, true);
      this.alerts.test(id);
      this.signals.news = true;
      return { id };
    });
  }

  removePhone(id: number): { id: number } {
    return this.tx(() => {
      this.alerts.remove(id);
      this.signals.news = true;
      return { id };
    });
  }

  testAlert(id: number): { id: number } {
    return this.tx(() => {
      this.alerts.test(id);
      return { id };
    });
  }

  /** Looks at what is open now. online: the computers with a live connection. */
  syncAlerts(online: number[]): void {
    if (!this.alerts.on() || this.restoring()) return;
    const { open, soon } = this.waitsOpen(online);
    this.tx(() => this.alerts.sync([...this.asksOpen(), ...open], soon));
  }

  alertsDue(): AlertDue[] {
    return this.tx(() => this.alerts.take());
  }

  alertSent(key: string, phone: number, became: Outcome): void {
    this.tx(() => this.alerts.sent(key, phone, became));
    if (became === "gone" || became === "refused") this.signals.news = true;
  }

  alertsTried(keys: string[]): void {
    this.alerts.tried(keys);
  }

  /** Shows one browser maker that alerts come from this home. Kept, because Apple wants the same one for at least an hour. */
  alertPass(service: string): string | null {
    const p = this.alertPasses()[service];
    return p && p.until > this.now() ? p.pass : null;
  }

  keepAlertPass(service: string, pass: string, until: number): void {
    const left = Object.entries(this.alertPasses()).filter(([, p]) => p.until > this.now());
    this.set("alert passes", JSON.stringify({ ...Object.fromEntries(left), [service]: { pass, until } }));
  }

  private alertPasses(): Record<string, { pass: string; until: number }> {
    return JSON.parse(this.setting("alert passes") ?? "{}") as Record<string, { pass: string; until: number }>;
  }

  private teamOf(run: Value): string {
    return String(this.sql("SELECT t.name FROM runs r JOIN teams t ON t.id = r.team_id WHERE r.id = ?", run)[0].name);
  }

  /** What waits for the user, one problem for each kind in each piece of work. Reads no text of the work. */
  private asksOpen(): Open[] {
    const found = new Map<string, { run: number; kind: Exclude<keyof typeof ASKS, "same">; ids: string[] }>();
    const add = (run: Value, kind: Exclude<keyof typeof ASKS, "same">, id: string) => {
      const key = `${kind}:${run}`;
      found.set(key, { run: Number(run), kind, ids: [...(found.get(key)?.ids ?? []), id] });
    };
    for (const a of this.sql("SELECT id, run_id, status, tries, approved_at FROM actions WHERE status IN ('asked', 'approved', 'started', 'unsure') ORDER BY id")) {
      // Asked again after an approval that ran out is a new question.
      if (a.status === "asked" || a.status === "unsure") add(a.run_id, a.status === "asked" ? "change" : "unsure", `${a.id}/${a.tries}/${a.approved_at ?? ""}`);
    }
    for (const t of this.sql("SELECT id, run_id, kind, status FROM tasks WHERE status IN ('asking', 'changing') ORDER BY id")) {
      if (t.status !== "asking") continue;
      if (t.kind === "lead") for (const q of this.sql("SELECT n FROM questions WHERE run_id = ? AND task_id = ? AND answer IS NULL", t.run_id, t.id)) add(t.run_id, "question", String(q.n));
      else for (const p of this.sql("SELECT n, version FROM progress WHERE task_id = ? AND state = 'user' ORDER BY n", t.id)) add(t.run_id, "result", `${t.id}/${p.n}/${p.version}`);
    }
    const steps = this.projects.open().filter((s) => !s.early).map((s): Open => ({ key: `step:${s.run}`, ids: ["1"], title: s.project.name, body: `The step "${s.step.title}" is ready for you to accept.`, to: `/#/project/${s.project.id}`, at: this.now() }));
    const lists = new Map<string, Pair[]>();
    for (const p of this.teams.lists.pairs()) lists.set(`${p.team.id}/${p.list.id}`, [...(lists.get(`${p.team.id}/${p.list.id}`) ?? []), p]);
    return [...[...found].map(([key, f]) => ({ key, ids: f.ids, title: this.teamOf(f.run), body: ASKS[f.kind](f.ids.length), to: `/#/work/${f.run}`, at: this.now() })), ...steps,
      ...[...lists].map(([id, all]) => ({ key: `same:${id}`, ids: all.map((p) => `${p.a.id}/${p.b.id}`), title: all[0].team.name, body: ASKS.same(all.length), to: `/#/team/${all[0].team.id}/list/${all[0].list.id}`, at: this.now() }))];
  }

  /** Which computers work waits for, one problem for each, whichever jobs and teams it holds up. soon: when a computer
   * that is quiet now starts to count. */
  private waitsOpen(online: number[]): { open: Open[]; soon: number | null } {
    const now = this.now();
    const found = new Map<string, { what: string; since: number; teams: Set<string>; runs: Set<number> }>();
    let soon: number | null = null;
    const jobs = [...this.sql("SELECT * FROM tasks WHERE status IN ('waiting', 'working') ORDER BY id"), ...this.sql("SELECT * FROM tasks WHERE status IN ('asking', 'changing') ORDER BY id")];
    for (const t of jobs.filter((j) => j.status === "waiting" || j.status === "changing")) {
      const w = this.waits({ ...t, limits: this.sql("SELECT limits FROM runs WHERE id = ?", t.run_id)[0].limits }, online);
      if (typeof w === "string") continue;
      const [, cause] = w;
      if (cause.from !== undefined && cause.from > now) {
        soon = Math.min(soon ?? cause.from, cause.from);
        continue;
      }
      const f = found.get(cause.key) ?? { what: cause.what, since: now, teams: new Set<string>(), runs: new Set<number>() };
      f.since = Math.min(f.since, cause.since ?? now);
      f.teams.add(this.teamOf(t.run_id));
      f.runs.add(Number(t.run_id));
      found.set(cause.key, f);
    }
    const open = [...found].map(([key, f]) => ({
      key, ids: ["1"], title: f.teams.size > 2 ? `${f.teams.size} teams` : and([...f.teams]), body: `Wait${f.teams.size > 1 ? "" : "s"} for ${f.what}.`,
      to: f.runs.size > 1 ? "/" : `/#/work/${[...f.runs][0]}`, at: f.since + this.toldAfter,
    }));
    return { open, soon };
  }

  // ---------- Helpers: Ringkeeper Connect ----------

  /** The home's clients, so the user can say on that computer which client in Connect each one is. */
  clientNames(): { status: "ok"; clients: { id: number; name: string }[] } {
    return { status: "ok", clients: this.sql("SELECT id, name FROM clients WHERE removed = 0 ORDER BY own DESC, name").map((c) => ({ id: Number(c.id), name: String(c.name) })) };
  }

  /** What a computer can reach now. Work that waited for it may start. */
  linksFrom(helperId: number, sent: ToolReport): { status: "saved" } {
    return this.tx(() => {
      if (this.teams.linksFrom(helperId, sent)) this.signals = { look: true, news: true };
      this.forgetDue();
      return { status: "saved" };
    });
  }

  // ---------- Helpers: work ----------

  /** Hands out the next job. All of it is one transaction, so two helpers can't get the same one.
   * `holding`: the jobs the helper is at now. One that does a job at a time doesn't say, and is at none when it asks.
   * `online`: which computers have a live connection, where the home can tell.
   * `can`: changes: it can make a change now. full: it has no room for another job.
   * ais: the AIs it has now, said when it starts.
   * knows: what else its version can do. One that says nothing when it starts is an older one.
   * models: which models its AIs have, said once it has looked. */
  next(helperId: number, started = false, holding: number[] = [], online?: number[], can: { changes?: boolean; full?: boolean; ais?: string[]; knows?: string[]; models?: unknown } = {}): NextAnswer {
    return this.tx(() => {
      if (started && can.ais) this.hasNow(helperId, cleanAis(can.ais));
      if (started || can.knows) this.knowsNow(helperId, can.knows ?? []);
      if (can.models) this.hasModels(helperId, readModels(can.models));
      const h = this.sql("SELECT * FROM helpers WHERE id = ?", helperId)[0];
      // Just started: whatever was wrong with its AI may be fixed. If not, the first try says so again.
      if (started) this.clearTrouble(h);
      this.expire();
      this.seen(h);
      const now = this.now();
      // A change needs no AI, so it never waits for one.
      if (can.changes) {
        // Looking comes first: the next change could make it harder to tell what the last one did.
        const lost = this.changes.toLook().find((a) => this.lookFor(a, helperId));
        if (lost) {
          this.changes.looksNow(lost, helperId);
          return { status: "look", id: Number(lost.id), look: this.lookFor(lost, helperId)! };
        }
        const change = this.nextChange(helperId);
        const look = change && this.lookFor(change, helperId);
        if (change) return { status: "change", id: Number(change.id), ...(look ? { look } : {}) };
      }
      if (can.full) return { status: "nothing" };
      const own = helperId === this.own()?.id;
      const ais = free(h, now);
      const back = [...Object.values(restsOf(h)), ...Object.values(wrongsOf(h)).map((w) => w.next ?? 0)].filter((at) => at > now);
      if (!ais.length && back.length) return { status: "resting", until: Math.min(...back) };
      const mine = this.sql("SELECT t.*, r.team_id FROM tasks t JOIN runs r ON r.id = t.run_id WHERE t.status = 'working' AND t.helper_id = ? ORDER BY t.id", helperId);
      // The first kind that has room, and of that whichever has the least to do here.
      const busy = (t: Row, a: string) => mine.filter((m) => m.ai === a && m.id !== t.id).length;
      const wayFor = (t: Row): { way: Pick; outs: Out[] } | undefined => {
        if (!this.reaches(helperId, t)) return undefined;
        if (own && t.status === "waiting" && this.othersOn(t, online)) return undefined;
        const { ways, outs } = this.waysFor(t, online);
        const [way] = ways.filter((w) => canUse(h, w, now) && (own || w.ai === PAINTER || !this.paints(t) || String(h.knows).includes('"painters"'))).toSorted((a, b) => Number(!!a.lower) - Number(!!b.lower) || a.at - b.at || order(a.ai) - order(b.ai) || busy(t, a.ai) - busy(t, b.ai));
        return way && { way, outs };
      };
      // Two teams get turns: after a while the other one's older jobs go first, and a computer that is at several jobs lets
      // them end instead of taking more.
      const turns = JSON.parse(this.setting("turns") ?? "{}") as Record<string, { team: number; since: number }>;
      const turn = turns[helperId];
      const theirTurn = (w: Row) => !!turn && w.team_id !== turn.team && now - turn.since >= TURN && now - Number(w.created_at) >= TURN;
      const ready = (w: Row) => !!wayFor(w) && this.canStart(w) && !this.othersFirst(w, helperId, online) && this.hasKey(w);
      const t =
        // Its own unfinished job first: the helper was restarted, or our last answer never reached it.
        mine.find((m) => !holding.includes(Number(m.id)) && wayFor(m) && this.hasKey(m)) ??
        // One computer works for one team at a time, so no AI ever works next to another team's files.
        this.sql(
          `SELECT t.*, r.limits, r.team_id FROM tasks t JOIN runs r ON r.id = t.run_id WHERE t.status = 'waiting'
           AND NOT (t.helper_id IS ? AND t.id IN (SELECT value FROM json_each(?))) ORDER BY t.id`,
          helperId, JSON.stringify(holding),
        ).map(this.inOrder()).toSorted((x, y) => Number(theirTurn(y)) - Number(theirTurn(x))).find((w) => (!mine.length || w.team_id === mine[0].team_id || theirTurn(w)) && ready(w));
      if (!t || (mine.length && t.team_id !== mine[0].team_id)) return { status: "nothing" };
      if (turn?.team !== t.team_id) this.set("turns", JSON.stringify({ ...turns, [helperId]: { team: Number(t.team_id), since: now } }));
      const { way, outs } = wayFor(t)!;
      const ai = way.ai;
      const from = num(t.helper_id);
      const why = this.whySwitched(t, way, outs);
      // An older computer would only leave out what is the usual anyway.
      const effort = own || String(h.knows).includes('"effort"') ? way.effort : "";
      // Why the lead's last plan was refused goes along with its next try.
      this.jobTo(t, "working", { helper: helperId, handover: Number(t.handover) + 1, ai, model: way.model, effort, why, ...(wrongAnswer(t) ? { note: String(t.note) } : {}) });
      const job = this.jobFor(Number(t.id));
      const moved = from !== null && from !== helperId;
      const again = job.fix?.length ? `, with ${job.fix.length} to do again` : "";
      const carriesOn = job.done.length ? `, carrying on after ${job.done.length} finished` : "";
      // The work goes on, but the user has to hear once what to put right.
      const fix = why && way.at ? outs.find((o) => o.pick.at < way.at && o.what !== "limit" && o.what !== "down") : undefined;
      if (fix) {
        const all = wrongsOf(fix.computer), key = fix.what === "model" ? modelKey(fix.pick.ai, fix.pick.model) : fix.pick.ai;
        if (all[key]) this.sql("UPDATE helpers SET trouble = ? WHERE id = ?", JSON.stringify({ ...all, [key]: { ...all[key], told: true } }), fix.computer.id);
        if (!all[key]?.told) this.alerts.once(`fix:${fix.computer.id}:${key}`, { title: this.teamOf(t.run_id), body: `${sentence(whyOut(fix))}. ${ai} goes on, and that needs you.`, to: `/#/work/${t.run_id}` });
      }
      // Trying again whether it works by now is no news.
      if (!wrongsOf(h)[ai] && !wrongsOf(h)[modelKey(ai, way.model)]) {
        this.event(Number(t.run_id), `${h.name} ${moved ? "took over" : "started"} "${t.title}" with ${withModel(ai, way.model, way.exact ? effort : "")}${carriesOn}${again}.${why && ` ${why}`}`, { task: Number(t.id), helper: helperId, ai });
      }
      return { status: "job", job };
    });
  }

  /** The jobs this one still waits for. */
  private waitsFor(t: Row, all = false): Row[] {
    return this.sql(`SELECT id, title FROM tasks WHERE run_id = ? AND id IN (SELECT value FROM json_each(?))${all ? "" : " AND status <> 'done'"} ORDER BY id`, t.run_id, t.waits_for);
  }

  /** Whether the run already does as many jobs at the same time as it may. */
  private fullUp(t: Row, atOnce: number): boolean {
    return Number(this.sql("SELECT COUNT(*) AS n FROM tasks WHERE run_id = ? AND status = 'working'", t.run_id)[0].n) >= atOnce;
  }

  private canStart(t: Row): boolean {
    return !this.heldUp(t.run_id) && !this.waitsFor(t).length && !this.fullUp(t, limitsOf(t).atOnce);
  }

  /** The user paused this work's project, or its team in it. */
  private heldUp(run: Value): boolean {
    return this.sql(`SELECT 1 WHERE ${held("?")}`, run).length > 0;
  }

  /** Within a project, the step that stands higher goes first. Everything else keeps its place. */
  private inOrder(): (t: Row, i: number, all: Row[]) => Row {
    const places = this.projects.places(), sorted = new Map<number, Row[]>();
    return (t, _, all) => {
      const at = places.get(Number(t.run_id));
      if (!at) return t;
      if (!sorted.has(at.project)) sorted.set(at.project, all.filter((x) => places.get(Number(x.run_id))?.project === at.project).toSorted((a, b) => places.get(Number(a.run_id))!.place - places.get(Number(b.run_id))!.place || Number(a.id) - Number(b.id)));
      return sorted.get(at.project)!.shift()!;
    };
  }

  /** Stores one finished item. Sent twice, it is stored once. From a helper that lost the job, it is refused. */
  save(helperId: number, sent: SaveItem): SaveAnswer {
    return this.guarded(() => {
      const t = this.task(sent.job);
      let item = readItem(hideSecretsIn(sent.item), t ? [...(this.eventOf(t.run_id) ? [EVENT_TITLE] : []), ...this.teams.reads(t.gets).map(([, , title]) => title), ...this.teams.toolsListed(t.gets).filter((n) => n !== WEB), ...this.passedOn(t, sent.item)] : []);
      const n = whole(sent.n, "The result's number", 1, t ? Number(t.items) : 1);
      const before = t && this.newest(t).get(n);
      if (before && Number(before.handover) === sent.handover) return { status: "already", message: "This was saved before." };
      if (!t || !this.holds(t, helperId, sent.handover)) return this.late(t, helperId, `result ${n}`);
      if (t.kind !== "member") return { status: "rejected", message: "This job has no results to save." };
      const wanted = readChanges(sent.changes);
      if (before && before.state !== "back") return { status: "already", message: "This was saved before." };
      if (this.teams.paints(t.gets)) item = { ...item, picture: this.pictureFor(t, n, before, sent) };
      const list = this.teams.filled(t.gets);
      if (!list) item = { ...item, rows: undefined, ...(this.canEnd(t) ? {} : { nothing: undefined }) };
      const run = this.sql("SELECT * FROM runs WHERE id = ?", t.run_id)[0];
      const rules = this.teams.writing(Number(run.team_id), t.gets);
      if (rules.quotes) item = { ...item, title: straighten(item.title), text: straighten(item.text), points: item.points.map((p) => ({ ...p, text: straighten(p.text) })) };
      const ai = withModel(this.aiName(helperId, sent.ai, t), sent.model, sent.effort);
      this.works(helperId, t);
      const version = Number(before?.version ?? 0) + 1;
      this.addVersion(t, n, version, "new", sent.handover, helperId, ai, item, String(t.why));
      this.planChanges(t, n, helperId, wanted);
      this.addUses(t, sent.used);
      this.addTook(t, helperId, sent, "ok", n, version);
      // Checked right here, one result at a time, so no single request has a lot to do.
      const texts = [item.title, item.text, ...item.points.map((p) => p.text)];
      const why = broken(texts, rules), long = tooLong(item.text, !!item.cut, rules);
      if (list && this.teams.lists.get(Number(run.team_id), list.id) && !item.nothing && !item.rows?.[0]?.some((v) => v.column.toLowerCase() === list.columns[0][1].toLowerCase() && !noValue(v.value))) {
        why.push(`Its row is missing, or "${list.columns[0][1]}" is empty in it. Fill in the first row, or say that nothing more was found.`);
      }
      if (this.teams.reviewer(Number(run.team_id))) {
        const near = givesAway([...texts, ...wanted.map((w) => w.why)], [...this.teams.ais(), "ChatGPT", ...(isModel(sent.model) ? [sent.model] : []), this.memberName(t), this.helperName(helperId)]);
        if (near) why.push(`It says who or what made it, near: ${near} Leave that out, so the check is fair.`);
      }
      // Whoever makes it stops there too, so the job ends with what there is. How many it was to make stays known, for when
      // somebody sends this back.
      if (item.nothing && !why.length) this.sql("UPDATE tasks SET items = ?, gets = json_set(gets, '$.items', COALESCE(json_extract(gets, '$.items'), items)) WHERE id = ?", Math.max(n, ...this.newest(t).keys()), t.id);
      // Too long alone is no reason to ask the user or to stop. It is made shorter once, and then kept as it is.
      const shorten = long && !why.length && !this.sql("SELECT 1 FROM checks WHERE task_id = ? AND n = ? AND verdict = 'shorten' LIMIT 1", t.id, n).length;
      if (why.length) this.sendBack(t, run, n, version, "code", null, [...why, ...(long ? [long] : [])].join("\n"));
      else if (shorten) {
        this.say(t, n, version, "code", null, "shorten", `${long} Say the same in fewer words: keep what matters most.`);
        this.sql("UPDATE progress SET state = 'back' WHERE task_id = ? AND n = ? AND version = ?", t.id, n, version);
        this.goOnLooking(t, n);
        this.event(Number(run.id), `Result ${n} of "${t.title}" is made shorter once. ${long}`, { task: Number(t.id) });
      }
      // Nobody checks it, so its row is saved now: a stop must not hold it back.
      else if (list && item.rows?.length && !this.teams.reviewer(Number(run.team_id)) && !this.noRows(t)) {
        this.keepRows(t, [this.newest(t).get(n)!], false);
        this.sql("UPDATE progress SET state = 'ok' WHERE task_id = ? AND n = ? AND version = ?", t.id, n, version);
      }
      if (long && !why.length && !shorten) {
        this.say(t, n, version, "code", null, "long", long);
        this.event(Number(run.id), `Result ${n} of "${t.title}" is still long, so it is kept as it is. ${long}`, { task: Number(t.id) });
      }
      this.keepWorking(t, true);
      this.stopAtLimit(t.run_id);
      this.signals.news = true;
      return { status: "saved", message: `Result ${n} is saved.` };
    });
  }

  // ---------- Pictures an agent makes ----------

  /** One part of the picture for a result, sent before the result itself. Sent twice, it is stored once. */
  made(helperId: number, sent: MadePart): SaveAnswer {
    return this.guarded(() => {
      const t = this.task(sent.job);
      const n = whole(sent.n, "The result's number", 1, t ? Number(t.items) : 1);
      const before = t && this.newest(t).get(n);
      if (before && (Number(before.handover) === sent.handover || before.state !== "back")) return { status: "already", message: "This was saved before." };
      if (!t || !this.holds(t, helperId, sent.handover)) return { status: "moved", message: MOVED };
      if (t.kind !== "member" || !this.teams.paints(t.gets)) return { status: "rejected", message: "This job makes no pictures." };
      const part = whole(sent.part, "The part of the picture", 1, MAX_MADE_PARTS), { data } = sent;
      if (typeof data !== "string" || !data || data.length > (MADE_PART / 3) * 4 || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || (part === 1 && !pictureKind(data))) throw new Problem("The picture isn't readable.");
      this.sql("INSERT OR REPLACE INTO made (task_id, n, version, part, handover, data) VALUES (?, ?, ?, ?, ?, ?)", t.id, n, Number(before?.version ?? 0) + 1, part, sent.handover, this.google.lock(t.run_id, data));
      this.keepWorking(t, false);
      return { status: "saved", message: `Part ${part} is saved.` };
    });
  }

  /** The picture of a result that is saved now: all parts of it are here, from the same computer. A result that is made
   * again without a new one keeps the one it had. */
  private pictureFor(t: Row, n: number, before: Row | undefined, sent: SaveItem): string {
    const version = Number(before?.version ?? 0) + 1;
    const had = before && (JSON.parse(String(before.item)) as Item).picture;
    if (sent.parts === undefined && had) {
      this.sql("DELETE FROM made WHERE task_id = ? AND n = ? AND version = ?", t.id, n, version);
      return had;
    }
    const parts = whole(sent.parts, "The number of parts of the picture", 1, MAX_MADE_PARTS);
    // What another computer had begun to send for this version.
    this.sql("DELETE FROM made WHERE task_id = ? AND n = ? AND version = ? AND (part > ? OR handover <> ?)", t.id, n, version, parts, sent.handover);
    if (Number(this.sql("SELECT COUNT(*) AS n FROM made WHERE task_id = ? AND n = ? AND version = ?", t.id, n, version)[0].n) !== parts) throw new Problem("The picture didn't arrive whole.");
    return `${t.id}/${n}/${version}`;
  }

  /** Whether each result of this job is a picture. */
  private paints(t: Row): boolean {
    return t.kind === "member" && this.teams.paints(t.gets);
  }

  /** The pictures made by agents that a job gets: those to check, those to make again, and those of the jobs it waited for. */
  private madeOf(t: Row): string[] {
    // Asked about every waiting job all the time, and most work has no pictures at all.
    if (t.kind === "lead" || !this.sql("SELECT 1 FROM tasks WHERE run_id = ? AND kind = 'member' AND json_extract(gets, '$.picture') LIMIT 1", t.run_id).length) return [];
    const rows = t.kind === "review" ? this.toCheck(this.task(t.checks)!) : [...[...this.newest(t).values()].filter((p) => p.state === "back"),
      ...this.sql("SELECT * FROM tasks WHERE run_id = ? AND status = 'done' AND id IN (SELECT value FROM json_each(?)) ORDER BY id", t.run_id, t.waits_for).flatMap((w) => [...this.newest(w).values()].filter((p) => p.state === "ok"))];
    return rows.flatMap((p) => (JSON.parse(String(p.item)) as Item).picture ?? []);
  }

  private madeParts(made: string): string[] {
    const [job, n, version] = made.split("/").map(Number);
    return this.sql("SELECT data FROM made WHERE task_id = ? AND n = ? AND version = ? ORDER BY part", job, n, version).map((r) => String(r.data));
  }

  /** How much the pictures this job gets hold together, as base64. */
  private madeSize(t: Row): number {
    return this.madeOf(t).reduce((sum, made) => {
      const [job, n, version] = made.split("/").map(Number);
      return sum + Number(this.sql("SELECT SUM(LENGTH(data)) AS n FROM made WHERE task_id = ? AND n = ? AND version = ?", job, n, version)[0].n);
    }, 0);
  }

  /** One part of a picture this job gets. Only those on the job itself, whatever number is asked for. */
  madePicture(helperId: number, job: number, handover: number, made: string, part: number): { status: "ok"; data: string; parts: number } | { status: "gone" | "moved" } {
    const t = this.task(job);
    if (!t || !this.holds(t, helperId, handover)) return { status: "moved" };
    const parts = this.madeOf(t).includes(made) ? this.madeParts(made) : [];
    return Number.isInteger(part) && parts[part - 1] ? { status: "ok", data: parts[part - 1], parts: parts.length } : { status: "gone" };
  }

  /** The picture itself, for the page. keep: the browser may keep it for a while. */
  madeShown(runId: number, made: string): { data: Uint8Array; keep: boolean } | null {
    const t = this.task(Number(made.split("/")[0]));
    const parts = t && Number(t.run_id) === runId ? this.madeParts(made) : [];
    return parts.length ? { data: new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p, "base64")))), keep: !this.google.ever(runId) } : null;
  }

  /** What the results given to this job name as a source without a link. Whoever builds on them may name it too. */
  private passedOn(t: Row, item: Item | undefined): string[] {
    // Read only when it matters, which is rare.
    if (!Array.isArray(item?.sources) || !item.sources.some((s) => s?.url === "")) return [];
    return this.sql("SELECT * FROM tasks WHERE run_id = ? AND status = 'done' AND id IN (SELECT value FROM json_each(?))", t.run_id, t.waits_for)
      .flatMap((w) => this.itemsOf(w).done).flatMap((d) => d.sources.filter((s) => !s.url).map((s) => s.title));
  }

  /** The job is finished. The result is put together here, from what was saved, never from what the AI says it did. */
  finish(helperId: number, sent: FinishJob): SaveAnswer {
    return this.guarded(() => {
      let t = this.task(sent.job);
      // The job may have gone on since: to the reviewer, to the user, or back to be made again.
      if (t && num(t.helper_id) === helperId && Number(t.handover) === sent.handover && (["done", "checking", "asking", "changing"].includes(String(t.status)) || Number(t.given_back) === sent.handover)) {
        return { status: "already", message: "This job was finished before." };
      }
      if (!t || !this.holds(t, helperId, sent.handover)) return this.late(t, helperId, "answer");
      // It went quiet, but nobody else took the job: it was at work all along.
      if (t.status === "waiting") {
        this.jobTo(t, "working", {});
        t = this.task(sent.job)!;
      }
      const ai = withModel(this.aiName(helperId, sent.ai, t), sent.model, sent.effort);
      this.works(helperId, t);
      // One that is refused comes again as given back, with the same list.
      const noted = (a: SaveAnswer) => (a.status === "saved" && (this.addUses(t!, sent.used), this.addTook(t!, helperId, sent, "ok")), a);
      if (t.kind === "lead") return noted(this.leadTurn(t, helperId, ai, sent.move));
      if (t.kind === "review") return noted(this.reviewed(t, helperId, ai, sent.verdicts));
      const now = this.newest(t);
      // One that was sent back when it was saved counts as made: this helper did its part.
      const left = this.numbers(t).filter((n) => !now.has(n) || (now.get(n)!.state === "back" && Number(now.get(n)!.handover) !== sent.handover));
      // It said that there is nothing more, so it stopped there. That came back, and the rest is still to do after it.
      const ended = [...now.values()].some((p) => p.state === "back" && Number(p.handover) === sent.handover && (JSON.parse(String(p.item)) as Item).nothing);
      if (left.length && !ended) return { status: "rejected", message: `Not finished yet: ${left.join(", ")} of ${t.items} still to do.` };
      this.settle(t, { helper: helperId, ai });
      return { status: "saved", message: "The job is finished." };
    });
  }

  // ---------- Checking results ----------

  /** What a job does next, once its results are made, checked or decided about. Its results' states say it all. */
  private settle(t: Row, by: { helper?: number; ai?: string } = {}): void {
    const run = this.sql("SELECT * FROM runs WHERE id = ?", t.run_id)[0];
    const about = { task: Number(t.id), ...by };
    const inState = (s: ItemState) => [...this.newest(t).values()].filter((p) => p.state === s);
    const back = inState("back").length;
    this.askForChanges(t);
    if (back) {
      this.jobTo(t, "waiting", { givenBack: true, note: `${back === 1 ? "One result is" : `${back} results are`} made again.` });
      this.signals.look = true;
    } else if (inState("new").length && this.teams.reviewer(Number(run.team_id))) {
      this.jobTo(t, "checking", {});
      this.addReview(t, run);
    } else {
      this.keepRows(t, inState("new"), false);
      this.sql("UPDATE progress SET state = 'ok' WHERE task_id = ? AND state = 'new'", t.id);
      this.askForChanges(t);
      const asks = inState("user").length;
      const open = this.changes.ofJob(t).map((a) => a.status as ChangeState);
      const decide = asks || open.some((s) => s === "asked" || s === "unsure");
      if (decide || open.some((s) => s === "approved" || s === "started")) {
        const to = decide ? "asking" : "changing";
        if (t.status !== to) this.jobTo(t, to, {});
        if (asks && t.status !== "asking") this.event(Number(run.id), `${asks === 1 ? "One result" : `${asks} results`} of "${t.title}" ${asks === 1 ? "needs" : "need"} your decision.`, about);
      } else {
        this.addResult(t, num(t.helper_id), t.ai as string | null, this.whole(t));
        this.jobTo(t, "done", {});
        this.event(Number(run.id), `"${t.title}" is finished.`, about);
        this.keepNotes(t, run);
      }
    }
    if (this.stopAtLimit(run.id)) return;
    const open = this.sql("SELECT DISTINCT status FROM tasks WHERE run_id = ? AND status IN ('waiting', 'working', 'checking', 'asking', 'changing')", run.id);
    // A job that waited for this one, or for room, may start now.
    if (open.some((o) => o.status === "waiting")) this.signals.look = true;
    if (!open.length) this.addLeadJob(Number(run.id), Number(run.team_id), ANSWERING);
  }

  // ---------- Changes to the client's tools ----------

  /** What a result asks for is kept with it. Only what its agent may ask for, and never with a key in it. */
  private planChanges(t: Row, n: number, helperId: number, wanted: Proposal[]): void {
    // What the version before asked for is gone.
    for (const a of this.changes.ofJob(t)) if (a.n === n && a.status === "planned") this.changes.to(a, "dropped", { note: "It wasn't made, because the result was made again." });
    if (!wanted.length) return;
    const client = this.clientOf(t.run_id);
    const may = this.teams.jobTools(Number(t.agent_id), t.gets, "asks");
    const sees = this.teams.jobTools(Number(t.agent_id), t.gets);
    const has = this.teams.linkOf(helperId, client)?.tools.filter((x) => x.changes) ?? [];
    const good = wanted.flatMap((w) => {
      const tool = may.includes(w.tool) ? has.find((x) => x.name === w.tool) : undefined;
      if (!tool || holdsSecret(w.input)) return [];
      // Only where the change itself is made, and only with a tool this agent may look things up with.
      const look = w.look && sees.includes(w.look.tool) && connectionOf(w.look.tool) === connectionOf(w.tool) && !holdsSecret(w.look.input) ? { look: w.look } : {};
      return [{ tool: w.tool, input: w.input, why: hideSecrets(w.why), from: tool.from, ...look }];
    });
    this.changes.plan(t, n, client, good);
    // Once another AI went on, it can't always tell from the results what was changed already. Neither can the main one after it.
    const switched = t.why || this.sql("SELECT 1 FROM progress p JOIN tasks x ON x.id = p.task_id WHERE x.run_id = ? AND p.why <> '' LIMIT 1", t.run_id).length > 0;
    if (switched) for (const a of this.changes.ofJob(t)) {
      const how = a.n === n && a.status === "planned" ? this.changes.isIn(a) : null;
      if (!how) continue;
      this.changes.to(a, "dropped", { note: `It was already ${how} in this work, so it isn't made twice.` });
      this.event(Number(t.run_id), `A change that result ${n} of "${t.title}" asked for was already ${how} in this work, so it isn't made twice. ${changeName(a)}.`, { task: Number(t.id) });
    }
    const left = wanted.length - good.length;
    if (left) this.event(Number(t.run_id), `${left === 1 ? "A change" : `${left} changes`} that result ${n} of "${t.title}" asked for ${left === 1 ? "was" : "were"} left out: ${this.memberName(t)} may not ask for ${left === 1 ? "it" : "them"}, or ${left === 1 ? "it" : "one"} held a key.`, { task: Number(t.id) });
  }

  /** Whether this change goes in without a question. The user ticked that for exactly this save, the reviewer passed this
   * very version, and nothing exactly the same was asked for or made before. Never in work that began with a private link:
   * what comes through one is written by somebody else. */
  private goesAlone(t: Row, p: Row, a: Row): boolean {
    if (!this.teams.savesAlone(Number(t.agent_id), String(a.tool))) return false;
    const last = this.sql("SELECT by_whom, verdict FROM checks WHERE task_id = ? AND n = ? AND version = ? ORDER BY k DESC LIMIT 1", t.id, p.n, p.version)[0];
    return last?.by_whom === "reviewer" && last.verdict === "ok" && !this.changes.locked(a) && !this.changes.alike(a, "asked", "approved", "started", "unsure", "done")
      && !this.teams.starts.fromLink(Number(t.run_id));
  }

  /** The user can take a tick away at any time. What isn't on its way yet is then asked for. */
  private askAgain(): void {
    for (const a of this.openChanges("approved")) {
      const t = this.task(a.task_id)!;
      if (!a.alone || this.teams.savesAlone(Number(t.agent_id), String(a.tool))) continue;
      this.changes.to(a, "asked", { note: "It was about to go in without asking you. That isn't switched on any more, so you are asked." });
      this.goOn(a);
    }
  }

  /** Asks the user for what the passed results want. What a dropped result wanted is gone. */
  private askForChanges(t: Row): void {
    const planned = this.changes.ofJob(t).filter((a) => a.status === "planned");
    if (!planned.length) return;
    const now = this.newest(t);
    for (const a of planned) {
      const state = now.get(Number(a.n))?.state;
      if (state === "dropped") this.changes.to(a, "dropped", { note: "It wasn't made, because the user dropped the result." });
      if (state !== "ok") continue;
      const doubt = this.openNote(t, now.get(Number(a.n))!);
      if (!doubt && this.goesAlone(t, now.get(Number(a.n))!, a)) {
        this.changes.to(a, "approved", { alone: true });
        this.event(Number(t.run_id), `The reviewer passed it, so this goes in without asking you, as you ticked. ${changeName(a)}.`, { task: Number(t.id) });
        this.signals = { look: true, news: true };
        continue;
      }
      this.changes.to(a, "asked", doubt ? { note: `The result that asks for this was used without the reviewer's OK. ${oneLine(doubt, 400)}` } : {});
      this.event(Number(t.run_id), `${this.memberName(t)} asks you for a change. ${changeName(a)}.`, { task: Number(t.id) });
      this.signals.news = true;
    }
  }

  /** The user's button: the only way to approve a change that is asked for, and only this one. Only the signed-in page calls this.
   * For one that may have gone through, the user looks in the tool itself and says. */
  decideChange(id: number, sent: Record<string, unknown>): { id: number } {
    return this.tx(() => {
      this.expire();
      const a = this.changes.get(id);
      const looked = sent.do === "happened" || sent.do === "not";
      if (!looked && sent.do !== "approve" && sent.do !== "decline") throw new Problem("Something went wrong on this page. Reload it and try again.");
      if (!a || a.status !== (looked ? "unsure" : "asked")) throw new Problem("This was already decided, maybe on another device, or the work is over. Reload the page.");
      if (sent.do === "approve" && this.changes.locked(a)) throw new Problem("A change that is exactly the same may already have been made. Look in the tool first, and say whether it happened.");
      const what = changeName(a);
      if (sent.do === "approve") this.changes.to(a, "approved");
      else if (sent.do === "decline") this.changes.to(a, "declined");
      else this.changes.to(a, sent.do === "happened" ? "done" : "failed", { by: BY.user });
      const said = { approve: "You approved a change.", decline: "You declined a change.", happened: "You looked, and this change happened.", not: "You looked, and this change didn't happen." }[String(sent.do)];
      this.event(Number(a.run_id), `${said} ${what}.`, { task: Number(a.task_id) });
      this.goOn(a);
      return { id };
    });
  }

  /** After something about a change was settled: its job may go on, and so may an approved one that is the same. */
  private goOn(a: Row): void {
    const t = this.task(a.task_id)!;
    if (t.status === "asking" || t.status === "changing") this.settle(t);
    this.signals = { look: true, news: true };
  }

  /** Whether a computer may make this change now. */
  private mayMake(a: Row, helperId: number): boolean {
    const t = this.task(a.task_id)!;
    return a.status === "approved" && this.runGoesOn(a.run_id) && !this.heldUp(a.run_id) && this.teams.jobTools(Number(t.agent_id), t.gets, "asks").includes(String(a.tool))
      && !!this.teams.linkOf(helperId, Number(a.client_id))?.tools.some((x) => x.changes && x.name === a.tool) && (!a.alone || this.teams.savesAlone(Number(t.agent_id), String(a.tool), helperId)) && allowed(this.tiesOf(t, [String(a.tool)]), helperId) && !this.changes.locked(a);
  }

  /** One by one, each as it is when its turn comes: settling one can end the run, and the others with it. */
  private *openChanges(state: ChangeState): Generator<Row> {
    for (const { id } of this.changes.in(state)) {
      const a = this.changes.get(Number(id))!;
      if (a.status === state) yield a;
    }
  }

  private runGoesOn = (run: Value) => this.sql("SELECT 1 FROM runs WHERE id = ? AND status = 'working'", run).length > 0;

  private nextChange(helperId: number): Row | undefined {
    return this.changes.in("approved").toSorted((a, b) => Number(a.approved_at) - Number(b.approved_at)).find((a) => this.mayMake(a, helperId));
  }

  /** Writes down that this computer makes the change now, before it is sent. From here on nobody else gets it, and
   * neither does this one again, unless it says for sure that it never sent it. */
  startChange(helperId: number, id: number, before?: Seen): StartAnswer {
    return this.tx(() => {
      this.expire();
      const a = this.changes.get(id);
      if (!a || !this.mayMake(a, helperId)) return { status: "moved", message: "This change isn't to be made any more, or another computer makes it." };
      this.changes.to(a, "started", { helper: helperId });
      this.changes.sawBefore(a, SEEN.find((s) => s === before));
      this.event(Number(a.run_id), `${this.helperName(helperId)} makes the change. ${changeName(a)}.`, { task: Number(a.task_id), helper: helperId });
      this.signals.news = true;
      const g = this.google.of(a.run_id);
      return { status: "go", ...(g ? { google: Number(g.since) + GOOGLE_KEEP } : {}), clientId: Number(a.client_id), tool: String(a.tool), input: JSON.parse(String(a.details)) as Record<string, unknown>, what: changeName(a) };
    });
  }

  /** What became of a change this computer started. Its answer still counts when it arrives late. */
  endChange(helperId: number, sent: Ending): SaveAnswer {
    return this.tx(() => {
      const a = this.changes.get(sent.change);
      const how = ENDINGS.find((e) => e === sent.how);
      if (!a || !how || num(a.helper_id) !== helperId) return { status: "moved", message: MOVED };
      const from = a.status as ChangeState;
      const what = changeName(a);
      const name = this.helperName(helperId);
      const said = hideSecrets(typeof sent.said === "string" ? sent.said : "").slice(0, MAX_SAID).toWellFormed();
      const about = { task: Number(a.task_id), helper: helperId };
      const tell = (text: string) => this.event(Number(a.run_id), text, about);
      if (a.by_user && (from === "done" || from === "failed")) {
        // The user has decided meanwhile, or another computer has looked. This one knows better, but only if it knows for sure.
        const real = how === "unsure" ? from : how === "done" ? "done" : "failed";
        if (real === from) return { status: "already", message: "This was settled before." };
        this.changes.to(a, real, { said });
        tell(`${name} answered after all: this change ${real === "done" ? "was made" : "wasn't made"}. ${a.by_user === BY.look ? "It had looked otherwise" : "You had said otherwise"}. ${what}.`);
        this.signals.news = true;
        return { status: "saved", message: "It is written down." };
      }
      if (from !== "started" && from !== "unsure") return { status: "already", message: "This was settled before." };
      if (how === "unsure") {
        if (from === "started") this.maybeMade(a, `${name} got no clear answer`, said);
        return { status: "saved", message: "It is written down." };
      }
      const goesOn = this.runGoesOn(a.run_id);
      if (how === "done") {
        this.changes.to(a, "done", { said });
        tell(`The change was made. ${what}.`);
      } else if (how === "failed") {
        this.changes.to(a, "failed", { said, note: "The tool answered that it didn't work." });
        tell(`The change didn't work. ${what}.`);
      } else if (how === "refused") {
        this.changes.to(a, "failed", { note: `Ringkeeper Connect on ${name} didn't allow it, so nothing was changed. The helper's window there says why.` });
        tell(`Ringkeeper Connect on ${name} didn't allow the change, so nothing was changed. ${what}.`);
      } else if (!goesOn) {
        this.changes.to(a, "dropped", { note: WORK_OVER });
      } else if (how === "board") {
        this.changes.to(a, "asked", { note: "It wasn't made yet. For this client, Ringkeeper Connect also needs your yes on your Ringkeeper Board. Approve it there first, then here again." });
        tell(`The change waits for your yes on your Ringkeeper Board. ${what}.`);
      } else {
        const tries = Number(a.tries) + (how === "closed" ? 1 : 0);
        if (how === "closed") this.teams.linksFrom(helperId, sent.report);
        if (tries >= CHANGE_TRIES) this.changes.to(a, "failed", { tries, note: `It wasn't made: Ringkeeper Connect couldn't be reached ${tries} times.` });
        else this.changes.to(a, "approved", { tries });
        tell(`${name} couldn't send the change, so nothing was changed. ${what}.`);
      }
      this.goOn(a);
      return { status: "saved", message: "It is written down." };
    });
  }

  /** It was sent, or may have been, and nobody knows how it ended. Nobody makes it again until that is known. */
  private maybeMade(a: Row, why: string, said = ""): void {
    this.changes.to(a, "unsure", { said });
    this.event(Number(a.run_id), `${why}, so this change may or may not have been made. Nobody repeats it. ${this.changes.look(a) ? "A computer looks whether it is there, and you can look too" : "Look in the tool, then say what you found"}. ${changeName(a)}.`, { task: Number(a.task_id), helper: num(a.helper_id) });
    this.goOn(a);
  }

  /** What this computer needs to look whether a change is there, if it can and may. */
  private lookFor(a: Row, helperId: number): Looking | undefined {
    const l = this.changes.look(a);
    const t = this.task(a.task_id)!;
    if (!l || !this.teams.jobTools(Number(t.agent_id), t.gets).includes(String(l.tool)) || !allowed(this.tiesOf(t, [String(l.tool)]), helperId)) return undefined;
    if (!this.teams.linkOf(helperId, Number(a.client_id))?.tools.some((x) => !x.changes && x.name === l.tool)) return undefined;
    return { clientId: Number(a.client_id), tool: String(l.tool), input: JSON.parse(String(l.input)) as Looking["input"], details: JSON.parse(String(a.details)) as Looking["details"] };
  }

  /** What a computer found when it looked. Only this settles a change without the user: what it says wasn't there just
   * before it was sent, exactly that is there now, and no other change could have put it there. That nothing is there
   * proves nothing: it can still show up. */
  foundChange(helperId: number, sent: Found): SaveAnswer {
    return this.tx(() => {
      const a = this.changes.get(sent.change);
      const l = a && this.changes.look(a);
      if (!a || !l || num(l.helper_id) !== helperId) return { status: "moved", message: MOVED };
      if (a.status !== "unsure") return { status: "already", message: "This was settled before." };
      const name = this.helperName(helperId);
      const about = { task: Number(a.task_id), helper: helperId };
      this.signals.news = true;
      if (sent.seen === "closed") {
        this.teams.linksFrom(helperId, sent.report);
        if (this.lookFor(a, helperId)) this.changes.looked(a, name, null);
        else this.changes.notLooked(a);
        this.signals.look = true;
      } else if (sent.seen === "all" && l.before === "none" && !this.changes.mixed(a)) {
        this.changes.to(a, "done", { by: BY.look });
        this.event(Number(a.run_id), `${name} looked and found exactly this, which wasn't there before. So the change was made. ${changeName(a)}.`, about);
        this.goOn(a);
      } else {
        const said = hideSecrets(typeof sent.said === "string" ? sent.said : "").slice(0, MAX_SAID).toWellFormed();
        if (l.found === null) this.event(Number(a.run_id), `${name} looked, but can't tell for sure whether the change was made. ${changeName(a)}.`, about);
        this.changes.looked(a, name, said);
      }
      return { status: "saved", message: "It is written down." };
    });
  }

  /** What an agent noted becomes the team's only now: its results passed, so nothing sent back or dropped leaves a note. */
  private keepNotes(t: Row, run: Row): void {
    const notes = [...this.newest(t).values()].filter((p) => p.state === "ok").flatMap((p) => (JSON.parse(String(p.item)) as Item).notes ?? []);
    if (!notes.length) return;
    // A note goes on into other work, and there nobody could tell any more what came from Google, and when.
    if (this.google.of(run.id)) return this.event(Number(run.id), `${this.memberName(t)} wrote ${notes.length === 1 ? "a note" : `${notes.length} notes`} for the team. ${notes.length === 1 ? "It wasn't" : "They weren't"} kept, because this work read from Google.`, { task: Number(t.id) });
    const { kept, full } = this.teams.documents.keep(Number(run.team_id), Number(t.agent_id), Number(run.id), notes, this.hadClient(Number(run.team_id), t));
    if (kept) this.event(Number(run.id), `${this.memberName(t)} wrote ${kept === 1 ? "a note" : `${kept} notes`} for the team.`, { task: Number(t.id) });
    if (full) this.event(Number(run.id), `${full === 1 ? "A note wasn't" : `${full} notes weren't`} kept, because the team's notes are full. Remove some on the team's page.`, { task: Number(t.id) });
  }

  /** Why this job can't add to its list. Empty: it can. */
  private noRows(t: Row): string {
    const team = Number(this.sql("SELECT team_id FROM runs WHERE id = ?", t.run_id)[0].team_id), list = this.teams.lists.get(team, this.teams.filled(t.gets)!.id);
    return !list ? "the list was deleted" : this.google.of(t.run_id) ? "this work read from Google" : !list.client && this.hadClient(team, t) ? "this job had the client's data, and the list is open to members who read the web" : "";
  }

  /** The rows of results that passed go into their list, once each: a result passes only once. guess: none of it counts as
   * from a source. */
  private keepRows(t: Row, passed: Row[], reviewed: boolean, guess = false): void {
    const f = this.teams.filled(t.gets), run = this.sql("SELECT id, team_id FROM runs WHERE id = ?", t.run_id)[0];
    const items = f ? passed.map((p) => ({ item: JSON.parse(String(p.item)) as Item, from: [Number(t.id), Number(p.n), Number(p.version)] })).filter(({ item: i }) => i.rows?.length && !i.nothing) : [];
    if (!f || !items.length) return;
    const team = Number(run.team_id), about = { task: Number(t.id) }, list = this.teams.lists.get(team, f.id);
    const no = this.noRows(t);
    if (no) return this.event(Number(run.id), `The rows of "${t.title}" weren't saved, because ${no}.`, about);
    const all = items.map(({ item, from }) => this.teams.lists.add(team, f, item, { run: Number(run.id), from, reviewed, web: this.teams.toolsListed(t.gets).includes(WEB), guess })!);
    // For the lead: when it writes its answer, the rows are in the list already, and it can't tell new ones from old ones.
    all.forEach(({ own }, i) => own && this.sql("UPDATE tasks SET gets = json_set(gets, '$.inList', json_patch(COALESCE(json_extract(gets, '$.inList'), '{}'), ?)) WHERE id = ?", JSON.stringify({ [items[i].from[1]]: own }), t.id));
    const sum = (k: "added" | "updated" | "asked" | "beside" | "gone") => all.reduce((n, a) => n + a[k], 0), rows = (n: number) => (n === 1 ? "1 row" : `${n} rows`);
    const said = [sum("added") ? `${rows(sum("added"))} added` : "", sum("updated") ? `${rows(sum("updated"))} updated` : "", sum("gone") ? `${rows(sum("gone"))} left out because you deleted ${sum("gone") === 1 ? "it" : "them"} before` : ""].filter(Boolean);
    this.event(Number(run.id), `List "${list!.name}": ${and(said) || "nothing new"}.${sum("asked") ? ` ${sum("asked") === 1 ? "One may be there" : `${sum("asked")} may be there`} already under the same name, so you are asked.` : ""}${sum("beside") ? ` ${sum("beside") === 1 ? "One value differs" : `${sum("beside")} values differ`} from what is there. You see both in the list.` : ""}${all.some((a) => a.full) ? " The list is full, so not everything fit." : ""}`, about);
    this.signals.news = true;
  }

  /** An agent asks a list for rows. Whether it may is looked at anew each time: the user can have changed something since. */
  rows(helperId: number, sent: RowsAsk): RowsAnswer {
    return this.tx(() => {
      const t = this.task(Number(sent.job));
      if (!t || !this.holds(t, helperId, sent.handover)) return { status: "moved", message: MOVED };
      const team = Number(this.sql("SELECT team_id FROM runs WHERE id = ?", t.run_id)[0].team_id), list = this.teams.lists.get(team, sent.list);
      const may = !!list && (t.kind === "lead" || (t.kind === "member" && this.teams.looks(t.gets).includes(list.id)));
      if (!list || !may || (list.client && this.webJob(t))) return { status: "no", message: "This job can't ask that list." };
      // The user may have closed the list since the job was made. What it gets from now on is the client's data.
      if (list.client) this.hasClient(t);
      return this.teams.lists.ask(list, sent);
    });
  }

  /** This job gets some of the client's data now, which wasn't sure when it was made. */
  private hasClient(t: Row): void {
    this.sql("UPDATE tasks SET gets = json_set(gets, '$.client', json('true')) WHERE id = ?", t.id);
  }

  /** Whether a job had any of the client's data: by itself, or in the results it waited for. One that had the web was never
   * given such results. */
  private hadClient(team: number, t: Row): boolean {
    if (this.teams.hadClient(team, t.gets)) return true;
    if (this.teams.toolsListed(t.gets).includes(WEB)) return false;
    return this.sql("SELECT * FROM tasks WHERE run_id = ? AND id <> ? AND id IN (SELECT value FROM json_each(?))", t.run_id, t.id, t.waits_for).some((w) => this.hadClient(team, w));
  }

  /** Whether its member reads the web. Such a job never gets anything that can hold the client's data. */
  private webJob(t: Row): boolean {
    return t.kind === "member" && (this.teams.toolsListed(t.gets).includes(WEB) || this.teams.readsWeb(Number(t.agent_id)));
  }

  /** Whether a piece of work had any of the client's data. Unknown counts as yes. */
  private clientRun(run: number): boolean {
    const r = this.sql("SELECT team_id, status, once FROM runs WHERE id = ?", run)[0];
    if (!r || r.status === "deleted") return true;
    return this.sql("SELECT * FROM tasks WHERE run_id = ?", run).some((t) => this.hadClient(Number(r.team_id), t));
  }

  /** Whether another team's answer came along that can hold the client's data. */
  private clientEvent(run: Value): boolean {
    const once = this.sql("SELECT once FROM runs WHERE id = ?", run)[0]?.once, e = this.teams.starts.eventOf(once);
    return e ? e.from !== null && this.clientRun(e.from) : !!this.projects.cameWith(once)?.from.some((r) => this.clientRun(r));
  }

  /** All of a job's results together, as they are now. */
  private whole = (t: Row) => JSON.stringify(this.itemsOf(t).done.map(({ n, title, text, points, sources }) => ({ n, title, text, points, sources })));

  /** Written by the home alone: the lead can't add to it, and it names nobody. */
  private addReview(t: Row, run: Row): void {
    const reviewer = this.teams.reviewer(Number(run.team_id))!;
    // The reviewer checks against the rules the maker was given, not against ones added since.
    const reads = this.teams.documents.forReviewer(Number(run.team_id), this.teams.reads(t.gets));
    const gets = this.teams.listFor(Number(run.team_id), Number(reviewer.id), reads, t.gets);
    this.sql("INSERT INTO tasks (run_id, agent_id, agent_version, kind, title, instructions, items, status, created_at, gets, checks) VALUES (?, ?, ?, 'review', ?, '', 1, 'waiting', ?, ?, ?)",
      run.id, reviewer.id, reviewer.version, this.google.lock(run.id, `Check: ${t.title}`), this.now(), gets, t.id);
    this.signals = { look: true, news: true };
  }

  /** The results a check is about: those not passed yet, as many as fit. They don't change while the check is open. */
  private toCheck(t: Row): Row[] {
    let size = 0;
    const most = this.paints(t) ? MAX_JOB_PICTURES : Infinity;
    return [...this.newest(t).values()].filter((p) => p.state === "new").filter((p, i) => i < most && ((size += String(p.item).length) <= CHECK_AT_ONCE || i === 0));
  }

  /** Whether its web part leads to a PDF: one the user or the lead named, or the source of a result to check. */
  private pdfToRead(t: Row): boolean {
    if (t.kind !== "review") return this.toolsOf(t).includes(WEB) && toPdf(`${this.sql("SELECT request FROM runs WHERE id = ?", t.run_id)[0].request}\n${t.title}\n${t.instructions}`);
    const job = this.task(t.checks)!;
    return this.teams.toolsListed(job.gets).includes(WEB) && this.toCheck(job).some((p) => this.doneItem(t, p).sources.some((s) => toPdf(s.url)));
  }

  private reviewed(t: Row, helperId: number, ai: string, sent: unknown): SaveAnswer {
    const job = this.task(t.checks)!;
    const items = this.toCheck(job);
    const verdicts = readVerdicts(hideSecretsIn(sent ?? []), items.map((p) => Number(p.n)));
    const run = this.sql("SELECT * FROM runs WHERE id = ?", t.run_id)[0];
    const about = { task: Number(t.id), helper: helperId, ai };
    this.jobTo(t, "done", {});
    for (const p of items) {
      const v = verdicts.find((x) => x.n === p.n)!;
      if (!v.ok) this.sendBack(job, run, v.n, Number(p.version), "reviewer", Number(t.agent_id), v.notes, ai);
      else {
        this.say(job, v.n, Number(p.version), "reviewer", Number(t.agent_id), "ok", "", ai);
        this.sql("UPDATE progress SET state = 'ok' WHERE task_id = ? AND n = ? AND version = ?", job.id, v.n, p.version);
      }
    }
    this.keepRows(job, items.filter((p) => verdicts.some((v) => v.n === p.n && v.ok)), true);
    const bad = verdicts.filter((v) => !v.ok).map((v) => v.n);
    this.event(Number(run.id), `${this.memberName(t)} checked ${items.length === 1 ? "one result" : `${items.length} results`} of "${job.title}"${bad.length ? ` and sent back ${and(bad.map(String))}` : ": all good"}.`, about);
    this.settle(job);
    return { status: "saved", message: "The check is saved." };
  }

  /** Sends one version back, or asks the user when that happened too often. */
  private sendBack(t: Row, run: Row, n: number, version: number, by: "code" | "reviewer", agent: number | null, why: string, ai: string | null = null): void {
    this.say(t, n, version, by, agent, "back", why, ai);
    const limits = limitsOf(run), over = this.timesBack(t, n) > limits.sendBacks;
    if (over && limits.alone) return this.useAnyway(t, run, n, version);
    const state: ItemState = over ? "user" : "back";
    this.sql("UPDATE progress SET state = ? WHERE task_id = ? AND n = ? AND version = ?", state, t.id, n, version);
    if (state === "back") this.goOnLooking(t, n);
    if (by === "code") this.event(Number(run.id), `The home checked result ${n} of "${t.title}": ${oneLine(why, 200)}`, { task: Number(t.id) });
  }

  /** The user chose that the team finishes alone. The result counts, and what was wrong with it stays with it. */
  private useAnyway(t: Row, run: Row, n: number, version: number): void {
    this.say(t, n, version, "code", null, "used", "");
    this.sql("UPDATE progress SET state = 'ok' WHERE task_id = ? AND n = ? AND version = ?", t.id, n, version);
    this.keepRows(t, [this.newest(t).get(n)!], false);
    this.event(Number(run.id), `Result ${n} of "${t.title}" is used without the reviewer's OK, because this team finishes without you.`, { task: Number(t.id) });
  }

  /** What was still wrong with a result that counts, or that nobody checked it. Empty for one that passed. */
  private openNote(t: Row, p: Row): string {
    const said = this.sql("SELECT by_whom, verdict, notes FROM checks WHERE task_id = ? AND n = ? AND version = ? ORDER BY k", t.id, p.n, p.version);
    if (p.state !== "user" && !said.some((c) => c.verdict === "used")) return "";
    const last = said.findLast((c) => c.verdict === "back");
    return `${last?.by_whom === "code" ? "Your writing rules: " : ""}${last?.notes ?? ""}`;
  }

  /** The lead says how many results a job makes before anybody knows what an earlier one finds. So a job of several can end
   * sooner. Without that, a member filled the rest with empty results, which nobody could take out again. */
  private canEnd(t: Row): boolean {
    return Number(t.items) > 1 && !this.paints(t);
  }

  /** Somebody doesn't think that there is nothing more: the job is as long again as it was. */
  private goOnLooking(t: Row, n: number): void {
    if ((JSON.parse(String(this.newest(t).get(n)!.item)) as Item).nothing) this.sql("UPDATE tasks SET items = COALESCE(json_extract(gets, '$.items'), items) WHERE id = ?", t.id);
  }

  private timesBack(t: Row, n: number): number {
    return Number(this.sql("SELECT COUNT(*) AS n FROM checks WHERE task_id = ? AND n = ? AND verdict = 'back'", t.id, n)[0].n);
  }

  private say(t: Row, n: number, version: number, by: "code" | "reviewer" | "user", agent: number | null, verdict: string, notes: string, ai: string | null = null): void {
    this.sql("INSERT INTO checks (task_id, n, version, k, by_whom, agent_id, verdict, notes, made_at, ai) SELECT ?, ?, ?, COALESCE(MAX(k), 0) + 1, ?, ?, ?, ?, ?, ? FROM checks WHERE task_id = ? AND n = ? AND version = ?",
      t.id, n, version, by, agent, verdict, this.google.lock(t.run_id, notes), this.now(), ai, t.id, n, version);
  }

  /** A passed result can be changed at any time, and once the work is over also one that nobody got to check.
   * Not one that is being checked or made: the reviewer or the maker would be working on an old text. */
  private canEdit(t: Row, p: Row): boolean {
    if (this.google.ever(t.run_id)?.gone_at) return false;
    const over = ["done", "stopped", "stuck"].includes(String(t.status));
    return p.state === "ok" || (over && (p.state === "new" || p.state === "user"));
  }

  /** The user's decision about one result that was sent back too often, or the user's own version of any finished one.
   * Only the signed-in page calls this. */
  decide(runId: number, sent: Record<string, unknown>): { left: number } {
    return this.tx(() => {
      const t = this.task(sent.job);
      const p = t && Number(t.run_id) === runId ? this.newest(t).get(Number(sent.n)) : undefined;
      const open = p?.state === "user" && t?.status === "asking";
      // The version too, so a button on an old page never decides about something the user hasn't seen.
      if (!t || !p || p.version !== sent.version || !(open || (sent.do === "edit" && this.canEdit(t, p)))) throw new Problem("This was already decided, maybe on another device, or the work is over. Reload the page.");
      const n = Number(p.n);
      const version = Number(p.version);
      const to = (state: ItemState, verdict: string, notes = "") => {
        this.say(t, n, version, "user", null, verdict, notes);
        this.sql("UPDATE progress SET state = ? WHERE task_id = ? AND n = ? AND version = ?", state, t.id, n, version);
      };
      let did: string;
      if (sent.do === "accept") {
        to("ok", "ok");
        this.keepRows(t, [p], true);
        did = "accepted";
      } else if (sent.do === "drop") {
        to("dropped", "dropped");
        did = "dropped";
      } else if (sent.do === "back") {
        to("back", "back", typed(sent.comment, "What to change", 2_000));
        this.goOnLooking(t, n);
        did = "sent back";
      } else if (sent.do === "edit") {
        const item = JSON.parse(String(p.item)) as Item;
        const title = typed(sent.title, "The title", 500);
        const written = typed(sent.text, "The text", 20_000);
        to("back", "edited");
        // The points belonged to the old text, so what they call checked may no longer be said. The old version keeps them.
        this.addVersion(t, n, version + 1, "ok", 0, null, null, { ...item, title, text: written, points: [], notes: undefined });
        // Only the text was changed here, so nobody can say that the row is right. The user finds it on the list's page.
        if (p.state !== "ok") this.keepRows(t, [p], false, true);
        did = "edited";
      } else throw new Problem("Something went wrong on this page. Reload it and try again.");
      this.event(runId, `You ${did} result ${n} of "${t.title}".`, { task: Number(t.id) });
      if (sent.do === "back") this.learn(runId, String(sent.comment), "result", Number(t.agent_id));
      const left = [...this.newest(t).values()].filter((x) => x.state === "user").length;
      // One at a time is fine: the job goes on when the last one is decided.
      if (open && !left) this.settle(t);
      else if (!open && t.status === "done") {
        this.addResult(t, null, null, this.whole(t));
        // An answer being written now was started from the old text.
        for (const lead of this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'lead' AND status = 'working'", runId)) {
          this.jobTo(lead, "waiting", { givenBack: true, note: "You changed a result, so the lead starts this turn again." });
          this.event(runId, "The lead starts its turn again, with your change.", { task: Number(lead.id) });
          this.signals.look = true;
        }
      }
      this.signals.news = true;
      return { left };
    });
  }

  private asksUsed(runId: Value): number {
    return Number(this.sql("SELECT COUNT(*) AS n FROM questions WHERE run_id = ?", runId)[0].n);
  }

  /** The user's answer to the lead's question, or that the lead should decide. It is information, never an approval. */
  reply(runId: number, sent: Record<string, unknown>): { n: number } {
    return this.tx(() => {
      const q = this.sql("SELECT * FROM questions WHERE run_id = ? AND answer IS NULL ORDER BY n DESC LIMIT 1", runId)[0];
      const t = q && this.task(q.task_id);
      if (!t || t.status !== "asking" || q.n !== sent.n) throw new Problem("This was already answered, maybe on another device, or the work is over. Reload the page.");
      const said = sent.decide === true ? DECIDE_YOURSELF : typed(sent.text, "Your answer", 4_000);
      this.sql("UPDATE questions SET answer = ?, answered_at = ? WHERE run_id = ? AND n = ?", this.google.lock(runId, said), this.now(), runId, q.n);
      this.jobTo(t, "waiting", { givenBack: true });
      this.event(runId, sent.decide === true ? "You let the lead decide." : `You answered: ${oneLine(said, 300)}`, { task: Number(t.id) });
      if (sent.decide !== true) this.learn(runId, said, "question", Number(t.agent_id));
      this.signals = { look: true, news: true };
      return { n: Number(q.n) };
    });
  }

  /** The user's own version of the final answer. The one before is kept. */
  changeAnswer(runId: number, sent: Record<string, unknown>): { version: number } {
    return this.tx(() => {
      const run = this.sql("SELECT * FROM runs WHERE id = ? AND status IN ('done', 'limit', 'stuck')", runId)[0];
      if (run && this.google.ever(runId)?.gone_at) throw new Problem("The answer was deleted, because this work read from Google. Ask the team again.");
      const last = run && this.answers(run)[0];
      if (!last || last.version !== sent.version) throw new Problem("The answer changed in the meantime, maybe on another device. Reload the page.");
      const written = typed(sent.text, "The answer", 20_000);
      const version = this.addResult(this.answerJob(runId)!, null, null, JSON.stringify({ do: "answer", text: written }));
      this.sql("UPDATE runs SET answer = ? WHERE id = ?", this.google.lock(runId, written), runId);
      this.event(runId, "You changed the final answer.");
      this.signals.news = true;
      return { version };
    });
  }

  /** The lead's turn that gave the final answer. */
  private answerJob(runId: Value): Row | undefined {
    return this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'lead' ORDER BY id DESC LIMIT 1", runId)[0];
  }

  private answers(run: Row): RunPage["answers"] {
    const t = run.answer === null ? undefined : this.answerJob(run.id);
    if (!t) return [];
    return this.sql("SELECT r.*, h.name AS helper FROM results r LEFT JOIN helpers h ON h.id = r.helper_id WHERE r.task_id = ? ORDER BY r.version DESC", t.id).filter(isAnswer).map((r) => ({
      version: Number(r.version), text: (JSON.parse(String(r.data)) as { text: string }).text, by: r.ai === OWN_WORDS ? OWN_WORDS : r.helper_id === null ? "You" : `${this.memberName(t)} · ${r.helper} · ${r.ai}`, at: Number(r.made_at),
    }));
  }

  /** All versions of one result, for the page. */
  versions(runId: number, job: number, n: number): ItemVersion[] | null {
    const t = this.task(job);
    if (!t || Number(t.run_id) !== runId || t.kind !== "member") return null;
    const said = this.sql("SELECT c.*, a.name FROM checks c LEFT JOIN agents a ON a.id = c.agent_id AND a.version = (SELECT MAX(version) FROM agents WHERE id = c.agent_id) WHERE c.task_id = ? AND c.n = ? ORDER BY c.version, c.k", job, n);
    return this.sql("SELECT p.*, h.name AS helper FROM progress p LEFT JOIN helpers h ON h.id = p.helper_id WHERE p.task_id = ? AND p.n = ? ORDER BY p.version DESC", job, n).map((p) => {
      const item = JSON.parse(String(p.item)) as Item;
      return {
        version: Number(p.version), title: item.title, text: item.text, savedAt: Number(p.saved_at), ...(item.picture ? { picture: item.picture } : {}),
        by: p.helper_id === null ? "You" : `${this.memberName(t)} · ${p.helper} · ${p.ai}`, ...this.madeHow(t, p),
        said: said.filter((c) => c.version === p.version).map((c) => ({
          by: c.by_whom === "user" ? "You" : c.by_whom === "code" ? "The home" : String(c.name), verdict: String(c.verdict), notes: String(c.notes), at: Number(c.made_at),
        })),
      };
    });
  }

  private addVersion(t: Row, n: number, version: number, state: ItemState, handover: number, helper: number | null, ai: string | null, item: Item, why = ""): void {
    this.sql("INSERT INTO progress (task_id, n, version, state, handover, helper_id, ai, item, saved_at, why) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      t.id, n, version, state, handover, helper, ai, this.google.lock(t.run_id, JSON.stringify(item)), this.now(), why);
  }

  /** The newest version of each result, by number. */
  private newest(t: Row): Map<number, Row> {
    if (t.kind !== "member") return new Map();
    return new Map(this.sql("SELECT * FROM progress WHERE task_id = ? ORDER BY n, version", t.id).map((p) => [Number(p.n), p]));
  }

  private numbers = (t: Row) => Array.from({ length: Number(t.items) }, (_, i) => i + 1);

  // ---------- The lead ----------

  private leadTurn(t: Row, helperId: number, ai: string, sentMove: unknown): SaveAnswer {
    const move = readMove(hideSecretsIn(some(sentMove)));
    const run = this.sql("SELECT * FROM runs WHERE id = ?", t.run_id)[0];
    const proposal = this.proposal(run.id);
    if (proposal) {
      const plan = move.do !== "propose" ? undefined : proposal.list_of === null ? move.team : move.list;
      if (!plan) return { status: "rejected", message: `This job needs a proposed ${proposal.list_of === null ? "team" : "list"}. If this keeps happening, update the helper on this computer.` };
      this.sql("UPDATE proposals SET data = ? WHERE run_id = ?", JSON.stringify(plan), run.id);
      this.jobTo(t, "done", {});
      this.event(Number(run.id), `The proposal is ready: ${plan.name}. Nothing is made until you save it.`, { task: Number(t.id), helper: helperId, ai });
      this.endRun(run, "done", "");
      return { status: "saved", message: "The proposal is saved." };
    }
    if (move.do === "propose") return { status: "rejected", message: "Nobody asked for a new team." };
    const members = new Map(this.members(Number(run.team_id)).map((m) => [String(m.name).toLowerCase(), m]));
    if (move.do === "give_work") {
      const unknown = move.jobs.find((j) => !members.has(j.member.toLowerCase()));
      if (unknown) return { status: "rejected", message: `There is no member called ${unknown.member} in this team.` };
      const cannot = move.jobs.find((j) => j.picture && !members.get(j.member.toLowerCase())!.pictures);
      if (cannot) return { status: "rejected", message: `${cannot.member} can't make pictures.` };
      const wrong = this.wrongJobs(t, Number(run.team_id), move.jobs, members);
      if (wrong) return { status: "rejected", message: `${LEAD_WRONG}${wrong}` };
    }
    if (move.do === "ask") {
      const asks = this.asksUsed(run.id);
      if (asks >= MAX_ASKS) return { status: "rejected", message: `The lead may ask you at most ${MAX_ASKS} times.` };
      this.addResult(t, helperId, ai, JSON.stringify(move));
      if (limitsOf(run).alone) {
        this.sql("INSERT INTO questions (run_id, n, task_id, question, asked_at, answer, answered_at) VALUES (?, ?, ?, ?, ?, ?, ?)", run.id, asks + 1, t.id, this.google.lock(run.id, move.text), this.now(), this.google.lock(run.id, NOT_THERE), this.now());
        this.jobTo(t, "waiting", { givenBack: true });
        this.event(Number(run.id), `The lead had a question. It goes on with the most careful reading, because this team finishes without you: ${oneLine(move.text, 300)}`, { task: Number(t.id), helper: helperId, ai });
        this.signals = { look: true, news: true };
        this.stopAtLimit(run.id);
        return { status: "saved", message: "The lead goes on by itself." };
      }
      this.sql("INSERT INTO questions (run_id, n, task_id, question, asked_at) VALUES (?, ?, ?, ?, ?)", run.id, asks + 1, t.id, this.google.lock(run.id, move.text), this.now());
      this.jobTo(t, "asking", {});
      this.event(Number(run.id), `The lead asks you: ${oneLine(move.text, 300)}`, { task: Number(t.id), helper: helperId, ai });
      this.stopAtLimit(run.id);
      return { status: "saved", message: "The question is with the user." };
    }
    if (move.do === "answer") {
      const rules = this.teams.writing(Number(run.team_id), t.gets);
      if (rules.quotes) move.text = straighten(move.text);
      // The user's length is a limit for one result, not for an answer about all of them.
      const why = [...broken([move.text], rules), ...(move.cut ? [tooLong(move.text, true, {})] : [])].join("\n");
      const again = why && this.timesBack(t, 0) < limitsOf(run).sendBacks, full = again ? move.text : this.withNotes(run.id, move.text);
      const version = this.addResult(t, helperId, ai, JSON.stringify({ do: move.do, text: full }));
      if (again) {
        this.say(t, 0, version, "code", null, "back", why);
        this.jobTo(t, "waiting", { givenBack: true, note: "The answer is written again." });
        this.event(Number(run.id), `The home checked the lead's answer: ${oneLine(why, 200)}`, { task: Number(t.id), helper: helperId, ai });
        this.signals = { look: true, news: true };
        this.stopAtLimit(run.id);
        return { status: "saved", message: "The answer has to be written again." };
      }
      this.jobTo(t, "done", {});
      this.sql("UPDATE runs SET answer = ? WHERE id = ?", this.google.lock(run.id, full), run.id);
      this.event(Number(run.id), "The lead gave the final answer.", { task: Number(t.id), helper: helperId, ai });
      // Google's rules set an end for what is learned from its content, and a rule has none.
      const lessons = move.lessons && this.feedback(run.id).length ? this.teams.suggest(Number(run.team_id), Number(run.id), move.lessons) : 0;
      if (lessons) this.event(Number(run.id), `The lead suggests ${lessons === 1 ? "a rule" : `${lessons} rules`} for later work. Nothing changes until you say yes.`, { task: Number(t.id) });
      this.endRun(run, "done", why ? `The answer still breaks your rules. ${oneLine(why, 300)}` : "");
      return { status: "saved", message: "The answer is saved." };
    }
    this.addResult(t, helperId, ai, JSON.stringify(move));
    this.jobTo(t, "done", {});
    const limits = limitsOf(run);
    if (this.jobsUsed(Number(run.id)) + move.jobs.length > limits.jobs) {
      this.endRun(run, "limit", `This reached its limit of ${limits.jobs} jobs and stopped, because the lead wanted to give out ${move.jobs.length} more. Everything finished is kept.`);
      return { status: "saved", message: "The run reached its limit." };
    }
    const ids: number[] = [];
    const shelf = this.teams.reads(t.gets), had = this.clientJobs(t, Number(run.team_id), move.jobs, members);
    for (const [i, j] of move.jobs.entries()) {
      const m = members.get(j.member.toLowerCase())!;
      const list = j.list === undefined ? undefined : this.teams.lists.get(Number(run.team_id), j.list)!;
      const reads = this.teams.documents.choose(Number(run.team_id), shelf, j.reads ?? []);
      ids.push(Number(this.sql(
        "INSERT INTO tasks (run_id, agent_id, agent_version, kind, title, instructions, items, status, created_at, gets, waits_for) VALUES (?, ?, ?, 'member', ?, ?, ?, 'waiting', ?, ?, ?) RETURNING id",
        run.id, m.id, m.version, this.google.lock(run.id, j.title), this.google.lock(run.id, j.instructions), j.items, this.now(), this.teams.listFor(Number(run.team_id), Number(m.id), reads, undefined, { ...(j.picture ? { picture: true } : {}), ...(list ? { list: this.teams.lists.filling(list) } : {}), ...(j.looks?.length ? { looks: j.looks } : {}), client: had[i] }), JSON.stringify((j.after ?? []).map((n) => ids[n - 1])),
      )[0].id));
      const first = (j.after ?? []).map((n) => `"${move.jobs[n - 1].title}"`);
      this.event(Number(run.id), `The lead gave "${j.title}" to ${m.name}${first.length ? `, to start after ${and(first)}` : ""}${reads.length ? `, with ${and(reads.map(([, , title]) => `"${title}"`))} to read` : ""}${list ? `, for the list "${list.name}"` : ""}.`, { task: Number(t.id), helper: helperId, ai });
    }
    this.signals = { look: true, news: true };
    this.stopAtLimit(run.id);
    return { status: "saved", message: "The work is given out." };
  }

  /** Which of the jobs the lead wants to give out would have the client's data. */
  private clientJobs(t: Row, team: number, jobs: GivenJob[], members: Map<string, Row>): boolean[] {
    const shelf = this.teams.reads(t.gets), event = this.clientEvent(t.run_id), out: boolean[] = [];
    for (const j of jobs) {
      const id = Number(members.get(j.member.toLowerCase())!.id), web = this.teams.readsWeb(id);
      out.push(this.teams.tools(id).some((n) => n !== WEB) || this.teams.tools(id, "asks").length > 0 || (event && !web) || (j.after ?? []).some((n) => out[n - 1])
        || (j.reads ?? []).some((n) => shelf[n - 1] && this.teams.clientNote(team, shelf[n - 1])) || (j.looks ?? []).some((n) => this.teams.lists.get(team, n)?.client) || (!web && !!j.list && !!this.teams.lists.get(team, j.list)?.client));
    }
    return out;
  }

  /** What can't be done of what the lead wants to give out, in words for the lead. Above all: nothing that can hold the
   * client's data goes to a member who reads the web, because a web page could talk an agent into giving it away. */
  private wrongJobs(t: Row, team: number, jobs: GivenJob[], members: Map<string, Row>): string {
    const shelf = this.teams.reads(t.gets), had = this.clientJobs(t, team, jobs, members);
    for (const [i, j] of jobs.entries()) {
      const web = this.teams.readsWeb(Number(members.get(j.member.toLowerCase())!.id));
      const unknown = [...(j.list === undefined ? [] : [j.list]), ...(j.looks ?? [])].find((n) => !this.teams.lists.get(team, n));
      if (unknown !== undefined) return `There is no list with the number ${unknown}.`;
      const list = j.list === undefined ? undefined : this.teams.lists.get(team, j.list)!;
      if (list && j.picture) return "A job that makes pictures can't fill a list.";
      if (web) {
        const closed = (j.looks ?? []).map((n) => this.teams.lists.get(team, n)!).find((l) => l.client);
        if (closed) return `${j.member} reads the web, so the list "${closed.name}" with the client's data can't go along.`;
        if ((j.after ?? []).some((n) => had[n - 1])) return `${j.member} reads the web, so results that can hold the client's data can't go along. Take them out of "after".`;
        const note = (j.reads ?? []).map((n) => shelf[n - 1]).find((l) => l && this.teams.clientNote(team, l));
        if (note) return `${j.member} reads the web, so the note "${note[2].slice(0, 60)}" with the client's data can't go along.`;
      }
      if (list && !list.client && had[i]) return `The job for ${j.member} can hold the client's data, so its rows can't go into "${list.name}", which isn't a list for that.`;
    }
    return "";
  }

  /** The helper can't go on with this job. What was saved stays, and any helper may carry on. */
  giveBack(helperId: number, sent: GiveBack): SaveAnswer {
    return this.guarded(() => {
      const t = this.task(sent.job);
      // Sent twice, because our answer was lost: it is one failure, not two.
      if (t && num(t.helper_id) === helperId && Number(t.given_back) === sent.handover) return { status: "already", message: "This job was given back before." };
      if (!t || !this.holds(t, helperId, sent.handover)) return { status: "moved", message: MOVED };
      const h = this.sql("SELECT * FROM helpers WHERE id = ?", helperId)[0];
      const ai = this.aiName(helperId, sent.ai, t);
      const said = oneLine(String(sent.message ?? ""), 300);
      this.addUses(t, sent.used);
      this.addTook(t, helperId, sent, ["limit", "failed", "trouble", "tools"].includes(sent.why) ? sent.why : "failed");
      if (t.status === "waiting") this.jobTo(t, "working", {});
      const held = this.task(sent.job)!;
      // A service that doesn't answer comes as a limit, and a model that can't be started as a failure: an older home knows no more.
      const wrong: Stop | null = sent.what === "down" && sent.why === "limit" ? "down" : sent.what === "model" && sent.why === "failed" ? "model" : sent.why === "trouble" && isTrouble(sent.what) ? sent.what : null;
      if (wrong) {
        // The computer's problem, not the job's: no failure is counted. One that was taken away since isn't its problem any more.
        const all = wrongsOf(h), key = wrong === "model" ? modelKey(ai, String(t.model)) : ai, was = all[key];
        if (aisOf(h).includes(ai)) this.sql("UPDATE helpers SET trouble = ? WHERE id = ?", JSON.stringify({ ...all, [key]: wrongAgain(was, wrong, this.now()) }), helperId);
        const text = this.wrongText(h, key, wrong);
        this.jobTo(held, "waiting", { note: `${text}.`, givenBack: true });
        // It is tried again a few times. That is said once.
        if (was?.what !== wrong) this.event(Number(t.run_id), `${text}. "${t.title}" waits.`, { task: Number(t.id), helper: helperId, ai });
      } else if (sent.why === "limit" && sent.what === "stopped") {
        this.jobTo(held, "waiting", { note: `${h.name} was stopped. Any computer can carry on.`, givenBack: true });
        this.event(Number(t.run_id), `${h.name} was stopped. "${t.title}" waits.`, { task: Number(t.id), helper: helperId, ai });
      } else if (sent.why === "limit") {
        const until = Math.min(Math.max(Number(sent.until) || 0, this.now() + MINUTE), this.now() + 7 * DAY);
        this.rest(h, { ...restsOf(h), [ai]: until });
        this.jobTo(held, "waiting", { note: `${ai} on ${h.name} is out of capacity for now.`, givenBack: true });
        this.event(Number(t.run_id), `${ai} on ${h.name} reached its limit. "${t.title}" waits.`, { task: Number(t.id), helper: helperId, ai });
      } else if (sent.why === "tools" && (this.teams.linksFrom(helperId, sent.report), !this.reaches(helperId, t))) {
        // Not the job's failure either. It waits for a computer that reaches what it needs.
        this.jobTo(held, "waiting", { note: `${h.name} can't look up what this job needs now. Another computer that can may carry on.`, givenBack: true });
        this.event(Number(t.run_id), `${h.name} can't look up what "${t.title}" needs in Ringkeeper Connect.`, { task: Number(t.id), helper: helperId });
      } else {
        const failures = Number(t.failures) + 1;
        this.event(Number(t.run_id), `${ai} on ${h.name} couldn't do "${t.title}": ${said}`, { task: Number(t.id), helper: helperId, ai });
        if (failures >= MAX_FAILURES) {
          // The last answer isn't worth stopping for: the home writes it itself.
          this.jobTo(held, held.title === ENDING ? "waiting" : "stuck", { note: said, failures });
          const run = this.sql("SELECT * FROM runs WHERE id = ?", t.run_id)[0];
          this.endRun(run, "stuck", `"${t.title}" failed ${MAX_FAILURES} times in a row, so the team stopped. The last problem: ${said} Everything finished is kept.`);
        } else {
          const failedOn = [...new Set([...list(t.failed_on), helperId])];
          this.jobTo(held, "waiting", { note: said, failures, failedOn, givenBack: true });
        }
      }
      this.signals = { look: true, news: true };
      this.stopAtLimit(t.run_id);
      return { status: "saved", message: "The job is back with the home." };
    });
  }

  /** A sign of life while the AI works on one item for a long time. */
  /** A picture on the list of a job this helper is at. Looked up each time, so one that was removed or taken back is gone. */
  picture(helperId: number, job: number, handover: number, n: number): { status: "ok"; data: string } | { status: "gone" | "moved" } {
    const t = this.task(job);
    if (!t || !this.holds(t, helperId, handover)) return { status: "moved" };
    const run = this.sql("SELECT team_id FROM runs WHERE id = ?", t.run_id)[0];
    const data = t.kind === "lead" ? null : this.teams.documents.picture(Number(run.team_id), this.teams.reads(t.gets)[n - 1]);
    return data === null ? { status: "gone" } : { status: "ok", data };
  }

  alive(helperId: number, job: number, handover: number): SaveAnswer {
    return this.tx(() => {
      const t = this.task(job);
      if (!t || !this.holds(t, helperId, handover)) return { status: "moved", message: MOVED };
      this.keepWorking(t, false);
      if (this.stopAtLimit(t.run_id)) return { status: "moved", message: MOVED };
      return { status: "saved", message: "Carry on." };
    });
  }

  // ---------- Time ----------

  /** Does what is due: frees the jobs of silent helpers and stops runs that waited too long. */
  tick(): void {
    if (this.restoring()) return;
    this.tx(() => this.expire());
  }

  /** When tick() should run next, or null when nothing is waiting for a time. */
  nextWake(): number | null {
    if (this.restoring()) return null;
    const r = this.sql(
      `SELECT MIN(at) AS at FROM (
         SELECT MIN(hold_until) AS at FROM tasks WHERE status = 'working'
         UNION ALL SELECT MIN(${WAITS_UNTIL}) FROM runs WHERE id IN (${WAITING_RUNS}) AND NOT ${held("runs.id")} AND ending IS NULL
         UNION ALL SELECT MIN(others_until) FROM tasks WHERE status = 'waiting' AND others_until > ?
         UNION ALL SELECT MIN(resting_until) FROM helpers WHERE status = 'paired' AND resting_until > ?)`,
      this.now(), this.now(),
    )[0];
    // Cloudflare's SQLite puts at most 5 SELECTs together.
    const all = [num(r.at), num(this.sql(`SELECT MIN(json_extract(ending, '$.until')) AS at FROM runs WHERE ${ENDS_ALONE} > 0`)[0].at), this.triesAgain(this.now())[0] ?? null, this.changes.nextWake(), this.google.nextWake(), this.teams.schedules.nextWake(), this.teams.starts.nextWake(), this.alerts.nextWake()].filter((at) => at !== null);
    return all.length ? Math.min(...all) : null;
  }

  private expire(): void {
    const now = this.now();
    this.forgetDue();
    for (const t of this.sql("SELECT * FROM tasks WHERE status = 'working' AND hold_until <= ? ORDER BY id", now)) {
      const name = this.helperName(num(t.helper_id));
      this.jobTo(t, "waiting", { note: `${name} went quiet. Any computer can carry on.` });
      this.event(Number(t.run_id), `${name} went quiet, so "${t.title}" can go to another computer.`, { task: Number(t.id), helper: num(t.helper_id) });
      this.signals = { look: true, news: true };
    }
    for (const a of this.openChanges("started")) if (Number(a.hold_until) <= now) this.maybeMade(a, `${this.helperName(num(a.helper_id))} went quiet while making a change`);
    if (this.changes.dueLooks()) this.signals.look = true;
    for (const a of this.openChanges("approved")) {
      if (Number(a.approved_at) + APPROVAL_LASTS > now) continue;
      this.changes.to(a, "asked", { note: a.alone ? "No computer could make this within 24 hours. So you are asked now." : "You approved this before, but no computer could make it within 24 hours. So you are asked again." });
      this.event(Number(a.run_id), `${a.alone ? "No computer could make this change within 24 hours, so you are asked" : "Your approval wasn't used within 24 hours, so it no longer counts"}. ${changeName(a)}.`, { task: Number(a.task_id) });
      this.goOn(a);
    }
    for (const run of this.sql(`SELECT * FROM runs WHERE id IN (${WAITING_RUNS}) AND NOT ${held("runs.id")} AND status = 'working' AND ending IS NULL AND ${WAITS_UNTIL} <= ? ORDER BY id`, now)) {
      const { waitingDays } = limitsOf(run);
      this.endRun(run, "limit", `This waited ${waitingDays} ${waitingDays === 1 ? "day" : "days"} in total, which is its limit, and stopped. Everything finished is kept.`);
    }
    for (const run of this.sql(`SELECT * FROM runs WHERE ${ENDS_ALONE} <= ? ORDER BY id`, now)) this.endRun(run, "limit", "");
    // Kept for another computer long enough: now any may take it.
    for (const t of this.sql("SELECT id FROM tasks WHERE status = 'waiting' AND others_until <= ? ORDER BY id", now)) {
      this.sql("UPDATE tasks SET others_until = NULL WHERE id = ?", t.id);
      this.signals.look = true;
    }
    // A helper whose AI has capacity again should hear about waiting work.
    for (const h of this.sql("SELECT * FROM helpers WHERE status = 'paired' AND resting_until <= ?", now)) {
      this.rest(h, restsOf(h));
      this.signals.look = true;
    }
    // Something that was wrong is tried again, or a backup may go on now. Said once for each such time.
    if (this.triesAgain(this.looked).some((at) => at <= now)) this.signals.look = true;
    this.looked = now;
    // Last, so work that has just ended doesn't hold up the next.
    const started = this.teams.schedules.startDue((team, request, once, missed) => this.startRun(this.sql("SELECT * FROM teams WHERE id = ?", team)[0], request, once,
      `Started by its schedule.${missed ? " This one also makes up for the times that were missed before." : ""}`));
    if (started) this.signals.news = true;
    this.startEvents();
    this.projects.checkBudgets();
    this.projects.go();
  }

  /** Keeps which AIs of a computer rest, without those whose rest is over, and when to look again. */
  private rest(h: Row, rests: Record<string, number>): void {
    const left = Object.entries(rests).filter(([, until]) => until > this.now());
    this.sql("UPDATE helpers SET rests = ?, resting_until = ? WHERE id = ?", JSON.stringify(Object.fromEntries(left)), left.length ? Math.min(...left.map(([, until]) => until)) : null, h.id);
  }

  /** Counts the time since the last count, as work or as waiting. */
  private count(runId: Value, as: "worked" | "waited"): void {
    // A pause is no waiting.
    if (as === "waited" && this.heldUp(runId)) return void this.sql("UPDATE runs SET counted_to = ? WHERE id = ?", this.now(), runId);
    this.sql(`UPDATE runs SET ${as} = ${as} + MAX(? - counted_to, 0), counted_to = ? WHERE id = ?`, this.now(), this.now(), runId);
  }

  /** Counts what went before a sign of life or a change of this job. It was work only if this computer was at it:
   * a computer that went quiet, or takes the job now, wasn't. */
  private countBefore(t: Row, takes: boolean): void {
    if (t.status === "working" && !takes && Number(t.hold_until) > this.now()) this.count(t.run_id, "worked");
    else if (!this.othersWork(t)) this.count(t.run_id, "waited");
  }

  /** Whether another of the run's jobs is being worked on. */
  private othersWork(t: Row): boolean {
    return this.sql("SELECT 1 FROM tasks WHERE run_id = ? AND status = 'working' AND id <> ? LIMIT 1", t.run_id, t.id).length > 0;
  }

  /** Stops a run that used up its minutes. Checked at every sign of life, so only time a computer really worked counts. */
  private stopAtLimit(runId: Value): boolean {
    const run = this.sql("SELECT * FROM runs WHERE id = ?", runId)[0];
    const { minutes } = limitsOf(run);
    // The last answer may still be written.
    if (run.status !== "working" || run.ending !== null || Number(run.worked) < minutes * MINUTE) return false;
    this.endRun(run, "limit", `This reached its limit of ${minutes} minutes of work and stopped. Everything finished is kept.`);
    return true;
  }

  /** Whether a job that failed on this computer should be left for another one. */
  private othersFirst(t: Row, helperId: number, online?: number[]): boolean {
    const failed = list(t.failed_on);
    if (!failed.includes(helperId)) return false;
    return this.sql("SELECT * FROM helpers WHERE status = 'paired'").some((h) => {
      // The home only takes what no computer could do.
      if (failed.includes(Number(h.id)) || Number(h.id) === this.own()?.id || !this.can(h, t, online)) return false;
      if (this.sql("SELECT 1 FROM tasks WHERE status = 'working' AND helper_id = ? LIMIT 1", h.id).length) return true;
      return Number(t.others_until) > this.now() && this.now() - Number(h.seen_at) < AROUND;
    });
  }

  /** Which AI and model a job's agent uses. That is the user's choice of now, also for a job given out before: a wrong one
   * could otherwise never be put right. Its instructions stay those the job started with. */
  private agentOf(t: Row): Row {
    return this.sql("SELECT main_ai, backup_ai, main_model, backup_model, main_effort, level, backups FROM agents WHERE id = ? ORDER BY current DESC, version = ? DESC LIMIT 1", t.agent_id, t.agent_version)[0];
  }

  /** The ways this job may be done now, the best first, and why the ones before are out. The rule is in switching.ts.
   * held: a backup could go on, but it isn't clear whether a change of this work was made. Nobody goes on until it is. */
  private waysFor(t: Row, online?: number[]): { ways: Pick[]; outs: Out[]; all: Pick[]; held: boolean } {
    const a = this.agentOf(t), run = this.sql("SELECT team_id, urgent FROM runs WHERE id = ?", t.run_id)[0];
    const may = a.main_ai === "any" ? this.teams.connected().filter(this.teams.mayUse(Number(run.team_id))) : [];
    const work = this.workOf(t), can = (w: Pick) => !never(w.ai, work);
    const paints = this.paints(t);
    const allowed = this.teams.mayUse(Number(run.team_id));
    const all = (!paints ? waysOf(a, may) : painterWay(a, this.teams.connected().filter(allowed)).filter((w) => allowed(w.ai))).filter(can), less = run.urgent && !paints ? below(a.level) : null;
    const computers = this.sql("SELECT * FROM helpers WHERE status = 'paired' ORDER BY id").filter((h) => this.reaches(Number(h.id), t));
    const { ways, outs } = choose(all, less ? waysOf(a, may, less).filter(can).map((w) => ({ ...w, lower: less })) : [], { now: this.now(), urgent: !!run.urgent, since: Number(t.created_at), computers, on: (h) => this.isOn(h, online) });
    const others = ways.filter((w) => this.switches(t, w));
    const held = others.length > 0 && this.sql("SELECT 1 FROM actions WHERE run_id = ? AND status IN ('started', 'unsure') LIMIT 1", t.run_id).length > 0;
    return { ways: held ? ways.filter((w) => !others.includes(w)) : ways, outs, all, held };
  }

  /** What decides which AIs can never do a job. */
  private workOf(t: Row): { own: boolean; google: boolean } {
    return { own: this.teams.isOwn(Number(this.sql("SELECT team_id FROM runs WHERE id = ?", t.run_id)[0].team_id)), google: !!this.google.of(t.run_id) || this.readsGoogle(t) };
  }

  /** Whether another AI than the one before, or than the main one, would do this. */
  private switches(t: Row, w: Pick): boolean {
    return w.at > 0 || (this.agentOf(t).main_ai === "any" && t.ai !== null && t.ai !== w.ai);
  }

  /** Why this isn't the main AI at the agent's own level, for the result and the history. Empty if it is. */
  private whySwitched(t: Row, way: Pick, outs: Out[]): string {
    const main = String(this.agentOf(t).main_ai), not = way.at ? never(main, this.workOf(t)) : "";
    if (not) return `It uses the backup, ${way.ai}, because ${not}.`;
    const before = way.at ? outs.filter((o) => o.pick.at < way.at) : outs.filter((o) => o.pick.ai === t.ai && o.pick.ai !== way.ai);
    const other = this.switches(t, way) && before.length ? `It uses ${way.at ? "the backup, " : ""}${way.ai}, because ${and(before.map(whyOut))}.` : "";
    return [other, way.lower ? `It works one level lower, ${LEVEL_NAMES[way.lower]}, because nothing could be used at its own level and the work is urgent.` : ""].filter(Boolean).join(" ");
  }

  /** An AI that finished something works. */
  private works(helperId: number, t: Row): void {
    const h = this.sql("SELECT * FROM helpers WHERE id = ?", helperId)[0];
    const { [String(t.ai)]: a, [modelKey(String(t.ai), String(t.model))]: m, ...left } = wrongsOf(h);
    if (a || m) this.sql("UPDATE helpers SET trouble = ? WHERE id = ?", JSON.stringify(left), helperId);
  }

  private looked = 0;
  /** When something that is wrong is tried again, and when a backup may go on instead: the times after this one, the next
   * first. Without waiting work there is nothing to try. */
  private triesAgain(after: number): number[] {
    const all = this.sql("SELECT trouble FROM helpers WHERE status = 'paired' AND trouble <> '{}'").flatMap((h) => Object.values(wrongsOf(h))).flatMap((w) => [w.next ?? 0, w.since + PATIENCE]);
    const waits = this.sql("SELECT t.created_at, a.backups, a.backup_ai FROM tasks t JOIN agents a ON a.id = t.agent_id AND a.current = 1 WHERE t.status = 'waiting'");
    // A model that no computer has counts from when the job was given out.
    return waits.length ? [...all, ...waits.filter((t) => t.backup_ai || t.backups !== "[]").map((t) => Number(t.created_at) + PATIENCE)].filter((at) => at > after).toSorted((x, y) => x - y) : [];
  }

  /** The tools a job may use now, to look things up and to ask for changes. */
  private toolsOf(t: Row): string[] {
    return (["tools", "asks"] as const).flatMap((kind) => this.teams.jobTools(Number(t.agent_id), t.gets, kind));
  }

  /** Where this job, or a change it asked for, may run at all. Empty: anywhere. */
  private tiesOf(t: Row, tools = this.toolsOf(t)): Tie[] {
    return this.teams.ties(Number(t.agent_id), this.memberName(t), this.clientOf(t.run_id), tools);
  }

  /** Whether the user lets this computer have the job, and it has everything the job may use, for the job's own client. */
  private reaches(helper: number, t: Row, anyVersion = false): boolean {
    if (!allowed(this.tiesOf(t), helper) || (!anyVersion && this.tooOld(helper, t))) return false;
    // The home itself has only the web, and can't read PDFs.
    if (helper === this.own()?.id) return this.toolsOf(t).every((n) => n === WEB) && !this.pdfToRead(t) && this.madeSize(t) <= OWN_PICTURES;
    // Every computer reaches the web by itself.
    const [look, ask] = (["tools", "asks"] as const).map((kind) => this.teams.jobTools(Number(t.agent_id), t.gets, kind).filter((n) => n !== WEB));
    if (!look.length && !ask.length) return true;
    const has = this.teams.linkOf(helper, this.clientOf(t.run_id))?.tools ?? [];
    return look.every((n) => has.some((x) => x.name === n && !x.changes)) && ask.every((n) => has.some((x) => x.name === n && x.changes));
  }

  /** An older helper would leave out what came with the event, or use another model than the chosen one, so the work would
   * go wrong without anyone seeing why. */
  private tooOld(helper: number, t: Row): boolean {
    if (helper === this.own()?.id) return false;
    const needs = this.needsNew(t);
    if (!needs.length) return false;
    const knows = String(this.sql("SELECT knows FROM helpers WHERE id = ?", helper)[0]?.knows);
    return needs.some((n) => !knows.includes(`"${n}"`));
  }

  private needsNew(t: Row): ("events" | "models" | "effort" | "pictures" | "painters" | "lists")[] {
    const paints = this.paints(t), ways = paints ? painterWay(this.agentOf(t), this.teams.connected()) : waysOf(this.agentOf(t), this.teams.connected());
    return [...(this.hasLists(t) ? ["lists" as const] : []), ...(paints || this.madeOf(t).length ? ["pictures" as const] : []), ...(paints && ways.every((w) => w.ai !== PAINTER) ? ["painters" as const] : []), ...(/^(?:event|step):/.test(String(this.sql("SELECT once FROM runs WHERE id = ?", t.run_id)[0].once)) ? ["events" as const] : []), ...(ways.some((w) => w.model) ? ["models" as const] : []), ...(ways.some((w) => w.exact) ? ["effort" as const] : [])];
  }

  /** Whether a job has to do with a list. */
  private hasLists(t: Row): boolean {
    if (t.kind === "review") return !!this.teams.filled(this.task(t.checks)!.gets);
    if (t.kind === "member") return !!this.teams.filled(t.gets) || this.teams.looks(t.gets).length > 0;
    const proposal = this.proposal(t.run_id);
    return proposal ? proposal.list_of !== null : this.teams.lists.all(Number(this.sql("SELECT team_id FROM runs WHERE id = ?", t.run_id)[0].team_id)).length > 0;
  }

  private clientOf(run: Value): number {
    return Number(this.sql("SELECT t.client_id FROM runs r JOIN teams t ON t.id = r.team_id WHERE r.id = ?", run)[0].client_id);
  }

  /** Whether a computer is on, as far as the home can tell: at work, or here a short while ago and still connected. */
  private isOn(h: Row, online?: number[]): boolean {
    return this.busy(h) || Number(h.id) === this.own()?.id || (this.now() - Number(h.seen_at) < AROUND && (!online || online.includes(Number(h.id))));
  }

  private busy(h: Row): boolean {
    return this.sql("SELECT 1 FROM tasks WHERE status = 'working' AND helper_id = ? LIMIT 1", h.id).length > 0;
  }

  /** Whether this computer could do the job right now. */
  private can(h: Row, t: Row, online?: number[]): boolean {
    if (!this.reaches(Number(h.id), t)) return false;
    return this.waysFor(t, online).ways.some((w) => canUse(h, w, this.now()));
  }

  // ---------- What the pages show ----------

  /** All the work there is. Counting it each time would use up the day's free limit, so only what is new is counted. The
   * home sleeps between two looks at the page, so now and then the number is written down. */
  private countWork(): number {
    const kept = this.keptCount(), before = this.counted ?? kept;
    const [r] = this.sql("SELECT COUNT(*) AS n, MAX(id) AS last FROM runs WHERE id > ? AND status <> 'deleted'", before.last);
    this.counted = { last: Number(r.last ?? before.last), n: before.n + Number(r.n) };
    if (this.counted.n >= kept.n + COUNT_KEPT) this.set("counted", JSON.stringify(this.counted));
    return this.counted.n;
  }

  private keptCount(): { last: number; n: number } {
    return JSON.parse(this.setting("counted") ?? '{"last":0,"n":0}') as { last: number; n: number };
  }

  /** This work was deleted, so it doesn't count any more. */
  private countedOut(run: number): void {
    const kept = this.keptCount();
    if (run <= kept.last) this.set("counted", JSON.stringify({ last: kept.last, n: kept.n - 1 }));
    this.counted = null;
  }

  /** size: how many pieces of work are on a page. Anything but one of the choices counts as the first. */
  overview(online: number[] = [], page = 1, size: number = WORK_SHOWN[0]): Overview {
    const now = this.now();
    const filling = this.restoring();
    if (filling) this.counted = null;
    if (filling) return { now, restoring: { done: filling.next, parts: filling.parts, savedAt: filling.savedAt }, needs: [], ais: [], clients: [], teams: [], projects: [], runs: [], work: { page: 1, pages: 1, open: 0 }, helpers: [], own: null, ownAis: [], phones: [], claude: [], learned: [], accounts: [], connect: { linked: false, closed: true } };
    const helpers = this.sql("SELECT * FROM helpers WHERE status = 'paired' ORDER BY id").filter((h) => Number(h.id) !== this.own()?.id);
    const needs = this.needs();
    const show = WORK_SHOWN.find((n) => n === size) ?? WORK_SHOWN[0];
    const pages = Math.max(1, Math.ceil(this.countWork() / show)), at = Number.isInteger(page) ? Math.min(Math.max(page, 1), pages) : 1;
    const found = this.sql("SELECT r.*, t.name AS team FROM runs r JOIN teams t ON t.id = r.team_id WHERE r.status <> 'deleted' ORDER BY r.id DESC LIMIT ? OFFSET ?", show, (at - 1) * show);
    return {
      now, restoring: null, needs, ais: this.teams.ais(),
      clients: this.sql("SELECT * FROM clients WHERE removed = 0 ORDER BY own DESC, name").map((c) => ({ id: Number(c.id), name: String(c.name), own: !!c.own })),
      teams: this.sql("SELECT t.*, c.name AS client FROM teams t JOIN clients c ON c.id = t.client_id WHERE t.removed = 0 ORDER BY t.id").map((t) => ({
        id: Number(t.id), name: String(t.name), client: String(t.client), clientId: Number(t.client_id), limits: limitsOf(t),
        members: this.sql("SELECT name, role FROM agents WHERE team_id = ? AND current = 1 ORDER BY id", t.id).map((a) => ({ name: String(a.name), role: String(a.role) })),
      })),
      projects: this.projects.lines(),
      work: { page: at, pages, open: Number(this.sql("SELECT COUNT(*) AS n FROM (SELECT run_id FROM tasks WHERE status IN ('waiting', 'working') UNION SELECT run_id FROM tasks WHERE status IN ('asking', 'changing'))")[0].n) },
      runs: found.map((r) => {
        const jobs = this.sql("SELECT * FROM tasks WHERE run_id = ? ORDER BY id", r.id);
        const mine = jobs.filter((j) => j.kind === "member");
        const states = mine.length ? this.sql("SELECT state, COUNT(*) AS n FROM progress WHERE state <> 'back' AND task_id IN (SELECT id FROM tasks WHERE run_id = ?) GROUP BY state", r.id) : [];
        const count = (...of: ItemState[]) => states.filter((x) => of.includes(x.state as ItemState)).reduce((n, x) => n + Number(x.n), 0);
        const waiting = jobs.find((j) => j.status === "waiting" || j.status === "changing");
        return {
          id: Number(r.id), team: String(r.team), request: String(r.request), scheduled: /^schedule:/.test(String(r.once)), byEvent: this.startedBy(r), status: r.status as RunStatus, note: String(r.note), startedAt: Number(r.started_at),
          itemsDone: count("new", "ok"), items: mine.reduce((a, j) => a + Number(j.items), 0) - count("dropped"), unchecked: this.teams.reviewer(Number(r.team_id)) ? count("new") : 0,
          now: nowWords(jobs),
          asksYou: r.status === "working" && jobs.some((j) => j.kind === "lead" && j.status === "asking"),
          needsYou: r.status === "working" ? jobs.filter((j) => j.status === "asking").reduce((n, j) => n + [...this.newest(j).values()].filter((p) => p.state === "user").length, 0) : 0,
          changes: needs.filter((x) => x.kind === "change" && x.run === r.id).length,
          waitingFor: waiting && !jobs.some((j) => j.status === "working") ? this.waitingFor({ ...waiting, limits: r.limits }, online) : "",
        };
      }),
      helpers: helpers.map((h) => {
        const jobs = this.sql("SELECT title, ai FROM tasks WHERE status = 'working' AND helper_id = ? ORDER BY id", h.id).map((t) => `"${t.title}"${t.ai ? ` with ${t.ai}` : ""}`);
        const resting = usable(h).filter((a) => !free(h, now).includes(a));
        return {
          id: Number(h.id), name: String(h.name), ais: JSON.parse(String(h.ais)) as string[], online: online.includes(Number(h.id)), seenAt: num(h.seen_at),
          links: this.sql("SELECT l.client_id, c.name AS client FROM links l JOIN clients c ON c.id = l.client_id WHERE l.helper_id = ? ORDER BY c.own DESC, c.name", h.id).map((l) => {
            const { as, tools, problem } = this.teams.linkOf(Number(h.id), Number(l.client_id))!;
            return { client: String(l.client), as, tools: tools.filter((x) => !x.changes).length, problem: problem ? `${linkText(problem, String(l.client), String(h.name))}.` : "" };
          }),
          doing: [jobs.length ? `Working on ${and(jobs)}` : "", resting.length ? `${and(resting)} ${resting.length > 1 ? "are" : "is"} out of capacity for now` : ""].filter(Boolean).join(". "), problem: this.problemOf(h),
        };
      }),
      own: this.ownShown(), ownAis: OWN_AIS, phones: this.alerts.shown(), claude: this.claude.shown(), learned: this.teams.learned(), accounts: this.teams.accountNews(),
      connect: { linked: this.sql("SELECT 1 FROM links LIMIT 1").length > 0, closed: !!this.setting("connect closed") },
    };
  }

  /** Everything that waits for the user, in all teams, the oldest first. */
  private needs(): Need[] {
    const all: Need[] = [];
    const runs = new Map<number, Row>();
    const about = (run: Value) => {
      const id = Number(run);
      if (!runs.has(id)) runs.set(id, this.sql("SELECT r.id, r.status, r.request, t.name AS team, c.name AS client FROM runs r JOIN teams t ON t.id = r.team_id JOIN clients c ON c.id = t.client_id WHERE r.id = ?", id)[0]);
      const r = runs.get(id)!;
      return { run: id, team: String(r.team), client: String(r.client), request: String(r.request).slice(0, 200) };
    };
    for (const a of this.changes.in("asked", "unsure")) {
      const t = this.task(a.task_id)!;
      all.push({ kind: "change", at: Number(a.asked_at), ...about(a.run_id), job: Number(t.id), title: String(t.title), holds: this.holdsUp(t), change: this.shownChange(a, t) });
    }
    for (const t of this.sql("SELECT * FROM tasks WHERE status IN ('asking', 'changing') ORDER BY id")) {
      if (t.status !== "asking") continue;
      if (t.kind === "lead") {
        const q = this.sql("SELECT * FROM questions WHERE run_id = ? AND task_id = ? AND answer IS NULL", t.run_id, t.id)[0];
        if (q) all.push({ kind: "question", at: Number(q.asked_at), ...about(t.run_id), holds: "All of this work waits for your answer.", n: Number(q.n), question: String(q.question) });
        continue;
      }
      const shown = this.shown(t).filter((d) => d.state === "user");
      for (const item of shown) {
        const [{ at }] = this.sql("SELECT MAX(made_at) AS at FROM checks WHERE task_id = ? AND n = ?", t.id, item.n);
        all.push({ kind: "result", at: Number(at ?? item.savedAt), ...about(t.run_id), holds: this.holdsUp(t), job: Number(t.id), title: String(t.title), item });
      }
    }
    for (const { at, run, team, client, holds, project, step, early } of this.projects.open()) all.push({ kind: "step", at, run, team, client, request: "", holds, project, step, early });
    for (const pair of this.teams.lists.pairs()) all.push({ kind: "same", at: pair.at, run: 0, team: pair.team.name, client: pair.client, request: "", holds: "", pair });
    for (const { id, app, at, why, client, team, change } of this.suggestions.open()) all.push({ kind: "suggested", at, run: 0, team, client, request: "", holds: "", id, app, why, change });
    return all.toSorted((a, b) => a.at - b.at);
  }

  /** What else can't go on until this job is through. */
  private holdsUp(t: Row): string {
    if (t.status !== "asking") return "";
    const after = this.sql("SELECT title FROM tasks WHERE run_id = ? AND status = 'waiting' AND ? IN (SELECT value FROM json_each(waits_for)) ORDER BY id", t.run_id, t.id).map((w) => `"${w.title}"`);
    if (after.length) return `${and(after)} ${after.length > 1 ? "wait" : "waits"} for this.`;
    const more = this.sql("SELECT 1 FROM tasks WHERE run_id = ? AND id <> ? AND status IN ('waiting', 'working', 'checking') LIMIT 1", t.run_id, t.id);
    return more.length ? "" : "The final answer waits for this.";
  }

  private shownChange(a: Row, t: Row): ShownChange {
    const [told] = this.changes.told([a]);
    const open = a.status === "asked" || a.status === "unsure";
    const like = open ? this.changes.alike(a, "asked", "approved", "started", "unsure", "done") : undefined;
    const same = !like ? "" : like.status === "done" ? "A change that is exactly the same was already made before." : like.status === "started" || like.status === "unsure"
      ? "A change that is exactly the same may already have been made. Say first whether it happened." : `${like.status === "approved" ? "You already approved" : "You are also asked for"} another one that is exactly the same.`;
    return {
      id: Number(a.id), ...told, outcome: told.outcome.replace("the user has", "you have").replace("The user", "You").replace("the user", "you"), member: this.memberName(t), client: String(this.sql("SELECT name FROM clients WHERE id = ?", a.client_id)[0].name),
      state: a.status as ChangeState, note: String(a.note), look: this.lookShown(a), found: a.status === "unsure" ? String(this.changes.look(a)?.found ?? "") : "", same, locked: a.status === "asked" && this.changes.locked(a), alone: !!a.alone,
    };
  }

  /** What the computers do about not knowing, in words. */
  private lookShown(a: Row): string {
    const l = this.changes.look(a);
    if (!l) return "";
    const where = changeName({ source: a.source, tool: l.tool });
    if (a.status === "asked") return `If no answer comes back, a computer looks with "${where}" whether it happened.`;
    if (a.status !== "unsure") return "";
    const again = l.next_at === null ? "" : " It is looked up again in a while.";
    if (l.found === null) return l.next_at === null ? `A computer was to look with "${where}", but no answer came.` : `A computer looks with "${where}" whether it happened, as soon as one that can is on.`;
    return `${l.found_by} looked with "${where}" and can't tell for sure. ${l.found ? "The closest it found is below." : "Nothing there looks like this change."}${again}`;
  }

  projectPage(id: number): ProjectPage | null {
    return this.projects.page(id);
  }

  runPage(id: number, online: number[] = []): RunPage | null {
    const r = this.sql("SELECT r.*, t.name AS team FROM runs r JOIN teams t ON t.id = r.team_id WHERE r.id = ? AND r.status <> 'deleted'", id)[0];
    if (!r) return null;
    // The time since the last count isn't stored yet.
    const since = r.status === "working" ? Math.max(this.now() - Number(r.counted_to), 0) : 0;
    const busy = this.sql("SELECT 1 FROM tasks WHERE run_id = ? AND status = 'working' LIMIT 1", id).length > 0;
    const answers = this.answers(r);
    const google = this.google.ever(id);
    const proposal = this.proposal(id);
    const edited = num(this.sql("SELECT MAX(saved_at) AS at FROM progress WHERE helper_id IS NULL AND task_id IN (SELECT id FROM tasks WHERE run_id = ?)", id)[0].at);
    return {
      worked: Number(r.worked) + (busy ? since : 0), waited: Number(r.waited) + (busy || this.heldUp(id) ? 0 : since), step: this.projects.of(id),
      id, team: String(r.team), teamId: Number(r.team_id), learned: this.teams.learned(id), request: String(r.request), files: this.teams.documents.ofRun(Number(r.team_id), id), urgent: !!r.urgent, event: this.eventOf(id), status: r.status as RunStatus, note: String(r.note), answer: r.answer as string | null,
      limits: limitsOf(r), more: this.moreFor(r), jobsUsed: this.jobsUsed(id), startedAt: Number(r.started_at), endedAt: num(r.ended_at), cost: null, now: nowWords(this.sql("SELECT kind, status, title FROM tasks WHERE run_id = ?", id)),
      proposal: proposal ? { client: this.clientOf(id), team: proposal.data === null || proposal.list_of !== null ? null : readPlan(JSON.parse(String(proposal.data))), list: this.listProposed(proposal), saved: num(this.sql("SELECT id FROM teams WHERE id = ? AND removed = 0", proposal.team_id)[0]?.id ?? null) } : null,
      questions: this.sql("SELECT * FROM questions WHERE run_id = ? ORDER BY n", id).map((q) => ({ n: Number(q.n), question: String(q.question), answer: q.answer as string | null, at: Number(q.asked_at) })),
      google: google ? { until: Number(google.gone_at ?? Number(google.since) + GOOGLE_KEEP), gone: google.gone_at !== null } : null,
      answers, answerIsOlder: answers.length > 0 && edited !== null && edited > answers[0].at,
      jobs: this.jobsShown(r, online),
      events: this.sql("SELECT at, text FROM events WHERE run_id = ? ORDER BY n", id).map((e) => ({ at: Number(e.at), text: String(e.text) })),
    };
  }

  private listProposed(p: Row): NonNullable<RunPage["proposal"]>["list"] {
    const team = p.list_of === null ? undefined : this.sql("SELECT id, name FROM teams WHERE id = ?", p.list_of)[0];
    return team ? { team: Number(team.id), name: String(team.name), plan: p.data === null ? null : readListPlan(JSON.parse(String(p.data))) } : null;
  }

  private jobsShown(r: Row, online: number[]): RunPage["jobs"] {
    const jobs = this.sql("SELECT t.*, a.name AS member, a.version FROM tasks t JOIN agents a ON a.id = t.agent_id AND a.version = t.agent_version WHERE t.run_id = ? ORDER BY t.id", r.id);
    const waitingFor = (t: Row) => (t.status === "waiting" || t.status === "changing" ? this.waitingFor({ ...t, limits: r.limits }, online) : "");
    const on = (t: Row) => (t.status === "working" ? [this.helperName(num(t.helper_id)), t.ai].filter(Boolean).join(", ") : "");
    const checks = !!this.teams.reviewer(Number(r.team_id));
    return jobs.map((t) => {
      const done = this.shown(t);
      // While a job is checked, its own part of the page says where and by whom.
      const check = t.status === "checking" ? jobs.find((j) => j.checks === t.id && (j.status === "waiting" || j.status === "working")) : undefined;
      return {
        id: Number(t.id), kind: t.kind as Job["kind"], member: String(t.member), version: Number(t.version), title: String(t.title), status: t.status as JobStatus,
        note: String(t.note), items: Number(t.items), done, unchecked: checks ? done.filter((d) => d.state === "new").length : 0, waitingFor: waitingFor(check ?? t), after: this.waitsFor(t, true).map((w) => String(w.title)),
        reads: t.kind === "lead" ? [] : this.teams.reads(t.gets).map(([, , title]) => title), tools: this.teams.toolsListed(t.gets), asks: this.teams.toolsListed(t.gets, "asks"), ...this.listsOf(Number(r.team_id), t),
        used: this.sql("SELECT action, times, failed, hidden FROM uses WHERE task_id = ? ORDER BY action", t.id).map((u) => ({ action: String(u.action), times: Number(u.times), failed: Number(u.failed), hidden: JSON.parse(String(u.hidden)) as Record<string, number> })),
        on: check ? (on(check) ? `${on(check)}, checked by ${check.member}` : "") : on(t),
      };
    });
  }

  private listsOf(team: number, t: Row): { list: { id: number; name: string } | null; looks: string[] } {
    const f = this.teams.filled(t.gets), list = f && this.teams.lists.get(team, f.id);
    return { list: list ? { id: list.id, name: list.name } : null, looks: this.teams.looks(t.gets).flatMap((id) => this.teams.lists.get(team, id)?.name ?? []) };
  }

  private shown(t: Row): ShownItem[] {
    if (t.kind !== "member") return [];
    const all = this.sql("SELECT n, version, notes, verdict FROM checks WHERE task_id = ? ORDER BY n, version, k", t.id);
    const said = new Map(all.filter((c) => c.verdict !== "long" && c.verdict !== "used").map((c) => [`${c.n}/${c.version}`, String(c.notes)])), long = new Map(all.filter((c) => c.verdict === "long").map((c) => [`${c.n}/${c.version}`, String(c.notes)]));
    const wanted = this.changes.ofJob(t);
    return [...this.newest(t).values()].map((p) => {
      const { changes: _, ...item } = this.doneItem(t, p);
      return { ...item, asks: wanted.filter((a) => a.n === p.n && !(a.status === "dropped" && a.approved_at === null)).map((a) => this.shownChange(a, t)), version: Number(p.version), state: p.state as ItemState, canEdit: this.canEdit(t, p), ...this.madeHow(t, p), why: said.get(`${p.n}/${p.version}`) ?? "", open: p.state === "ok" ? this.openNote(t, p) : "", long: long.get(`${p.n}/${p.version}`) ?? "" };
    });
  }

  private madeHow(t: Row, p: Row): { switched: string; sameAi: string } {
    // With a service that has many, another model is another AI.
    const which = (ai: Value) => String(ai ?? "").replace(/^(?!OpenRouter|Ollama)(.*?) \(.*$/, "$1").replace(/(?:, )?[a-z ]+ effort\)$/, ")").replace(" ()", "").replace("()", "");
    const checked = p.helper_id === null ? undefined : this.sql("SELECT ai FROM checks WHERE task_id = ? AND n = ? AND version = ? AND by_whom = 'reviewer' AND ai IS NOT NULL ORDER BY k DESC LIMIT 1", t.id, p.n, p.version)[0];
    return { switched: String(p.why), sameAi: checked && which(checked.ai) === which(p.ai) ? which(p.ai) : "" };
  }

  private troubleOf(h: Row, ai: string, what: Trouble): string {
    const own = this.own();
    if (Number(h.id) !== own?.id) return troubleText(what, ai, String(h.name));
    const { said } = own.keys[ai] ?? {};
    return `${said ? said.replace(/\.$/, "") : `${ai} doesn't accept the key of your home`}. Fix that, or give your home another key`;
  }

  /** What is wrong on a computer and what to do about it, for one kept by its AI, or by its AI and model. */
  private wrongText(h: Row, key: string, what: Stop): string {
    const [ai, model] = key.split("|");
    const where = Number(h.id) === this.own()?.id ? "for your home" : `on ${h.name}`;
    if (what === "down") return `${ai} doesn't answer ${where}`;
    if (what === "model") return `${ai} can't start ${model ? `the model ${model}` : "its standard model"} ${where}. Choose another model for the agent on the team's page`;
    return this.troubleOf(h, ai, what);
  }

  /** What to fix on a computer, in words. */
  private problemOf(h: Row, ai = "any"): string {
    const all = Object.entries(wrongsOf(h)).filter(([k]) => ai === "any" || k === ai || k.startsWith(`${ai}|`));
    const fix = all.filter(([, w]) => w.what !== "down").map(([k, w]) => this.wrongText(h, k, w.what));
    return [...(fix.length ? [`${fix.join(". ")}, then press Try again.`] : []), ...all.filter(([, w]) => w.what === "down").map(([k, w]) => `${this.wrongText(h, k, w.what)}. It is tried again by itself.`)].join(" ");
  }

  /** What a waiting job is waiting for, in words: other jobs, or which computer. */
  private waitingFor(t: Row, online: number[]): string {
    const w = this.waits(t, online);
    return typeof w === "string" ? w : w[0];
  }

  /** The same, and why, if that is a computer which is off or needs attention. */
  private waits(t: Row, online: number[]): string | [string, Cause] {
    const h = t.status === "waiting" && !this.waitsFor(t).length && !this.fullUp(t, limitsOf(t).atOnce) && !this.othersOn(t, online) ? this.ownRow() : undefined;
    if (h && this.can(h, t, online) && !this.ownTired()) return this.busy(h) ? "Waiting for your home, which does other work now." : "Your home does this by itself in a moment, because no computer that could is on.";
    const w = this.waitsForComputer(t, online), why = h && this.ownWhy(t, h);
    return !why ? w : typeof w === "string" ? `${w} ${why}` : [`${w[0]} ${why}`, w[1]];
  }

  private waitsForComputer(t: Row, online: number[]): string | [string, Cause] {
    if (this.heldUp(t.run_id)) return "Paused, because its project or its team in the project is paused. It goes on when you let it.";
    if (t.status === "changing") return this.waitingForChange(t, online);
    const first = this.waitsFor(t).map((w) => `"${w.title}"`);
    if (first.length) return `Starts when ${and(first)} ${first.length > 1 ? "are" : "is"} finished.`;
    const { atOnce } = limitsOf(t);
    if (this.fullUp(t, atOnce)) return `Starts when another job is finished. This team does ${atOnce === 1 ? "one job" : `${atOnce} jobs`} at a time.`;
    const own = this.own()?.id;
    const all = this.sql("SELECT * FROM helpers WHERE status = 'paired' ORDER BY seen_at DESC").filter((h) => Number(h.id) !== own);
    if (!all.length) return ["No computer is added yet. Add one to start.", { key: "none", what: "a computer, and none is added" }];
    // One that can't look up what the job needs is no help, whatever AI it has.
    const helpers = all.filter((h) => this.reaches(Number(h.id), t));
    const ties = this.tiesOf(t);
    const shut = this.tiedOut(ties);
    if (shut) return [shut, { key: `tied:${t.agent_id}`, what: "a computer it is allowed to use" }];
    // Another computer would be no help.
    const only = ties.length ? ` ${this.onlyThere(ties)}` : "";
    const old = helpers.length ? [] : all.filter((h) => this.reaches(Number(h.id), t, true));
    const news = old.length ? this.needsNew(t) : [];
    if (old.length) return [`${news.includes("events") ? "This work was started by an event" : news.includes("pictures") ? "This work makes pictures" : `A model is chosen for ${this.memberName(t)}`}, and that needs a newer version on ${or(old.map((h) => String(h.name)))}. Update Ringkeeper Agents there.${only}`, { key: `old:${old[0].id}`, what: `${old[0].name}, which needs an update` }];
    if (!helpers.length) return [`${this.waitingForTools(t)}${only}`, { key: `tools:${this.clientOf(t.run_id)}`, what: "a computer that reaches its tools" }];
    // The key is made only once a computer could start, so before that it isn't what the job waits for.
    if (!this.google.of(t.run_id) && this.readsGoogle(t) && helpers.some((h) => online.includes(Number(h.id)) && this.can(h, t, online) && !this.busy(h))) return "Getting a key for what is read from Google. If this stays, the home has nowhere to keep keys: in Cloudflare it needs a KV namespace with the binding KEYS.";
    const { outs, all: chosen, held } = this.waysFor(t, online);
    if (this.paints(t) && !chosen.length) return [`${this.memberName(t)} may not make pictures any more. Allow it again on the team's page, under Change, or stop this work.${only}`, { key: `allow:${t.run_id}`, what: "you to allow pictures again" }];
    const main = this.paints(t) ? chosen[0].ai : String(this.agentOf(t).main_ai), ai = main;
    const work = this.workOf(t), nots = (main === "any" ? this.teams.connected() : [main]).map((x) => never(x, work)).filter(Boolean);
    if (!chosen.length && nots.length && main !== "any") return [`${nots[0]}. Choose another AI for ${this.memberName(t)} on the team's page, under Change.${only}`, { key: `never:${t.run_id}`, what: "another AI for this work" }];
    const off = main === "any" ? this.teams.connected().filter((x) => !chosen.some((w) => w.ai === x) && !never(x, work)) : [];
    // Whoever thinks up a new team stands on no page, so there it is another team's page that helps.
    const thinks = this.sql("SELECT 1 FROM proposals WHERE run_id = ?", t.run_id).length > 0, them = off.length > 1 ? "them" : "it";
    const more = !off.length ? "" : ` ${and(off)} ${off.length > 1 ? "aren't" : "isn't"} allowed for this ${thinks ? `client. Allow ${them} on the page of one of its teams, under Change name, limits and AIs, then describe the new team again` : `team. You can allow ${them} on the team's page, under Change name, limits and AIs`}.`;
    if (held) return `${this.outWords(outs, helpers)} Before another AI goes on, it has to be clear whether a change of this work was made. Look there and say so, under "Needs you".${only}`;
    if (outs.some((o) => !o.pick.at) && chosen.some((w) => w.at)) return this.waitingForBackup(t, outs, chosen, helpers, online, only);
    const trying = helpers.flatMap((h) => (online.includes(Number(h.id)) ? chosen.filter((w) => w.ai === main).flatMap((w) => { const x = wrongsOf(h)[w.ai] ?? wrongsOf(h)[modelKey(w.ai, w.model)]; return x && x.what !== "unsafe" && this.now() - x.since < PATIENCE ? [h] : []; }) : []));
    if (trying.length && !helpers.some((h) => this.can(h, t, online))) {
      const h = trying[0], fixed = Object.entries(wrongsOf(h)).find(([k]) => k.split("|")[0] === main)!;
      return [`${this.wrongText(h, ...([fixed[0], fixed[1].what] as const))}. It is tried again every 2 minutes for 10 minutes.${chosen.some((w) => w.at) ? ` Then the backup, ${chosen[1].ai}, goes on. Urgent work doesn't wait for that.` : ""}${only}`, { key: `trouble:${h.id}`, what: `${h.name}, which needs attention` }];
    }
    if (!chosen.length && (more || nots.length)) return [`Waiting for an AI.${nots.map((n) => ` ${n}.`).join("")}${more}${only}`, { key: `allow:${t.run_id}`, what: "an AI you allow for this team" }];
    const mine = chosen.filter((w) => !w.at);
    const any = helpers.filter((h) => usable(h).some((a) => mine.some((w) => w.ai === a)));
    const able = any.filter((h) => mine.some((w) => usable(h).includes(w.ai) && !wrongsOf(h)[modelKey(w.ai, w.model)] && (!w.model || !modelsOf(h)[w.ai]?.length || modelsOf(h)[w.ai].some((m) => m.id === w.model))));
    if (any.length && !able.length && !any.some((h) => this.problemOf(h, ai))) {
      const { model } = chosen[0];
      return [`${or(any.map((h) => String(h.name)))} ${any.length > 1 ? "don't" : "doesn't"} have the model ${model} for ${chosen[0].ai}. Choose another one for ${this.memberName(t)} on the team's page, under Change.${only}`, { key: `model:${ai} ${model}`, what: `the model ${model}, which no computer has` }];
    }
    const fix = helpers.filter((h) => !able.includes(h)).map((h) => this.problemOf(h, ai)).filter(Boolean).join(" ") + more;
    if (!able.length && fix) {
      const h = helpers.find((x) => this.problemOf(x, ai));
      if (h) return [`${fix}${only}`, { key: `trouble:${h.id}`, what: `${h.name}, which needs attention` }];
    }
    if (!able.length) return [`Waiting for a computer that has ${ai === "any" ? "an AI" : ai}.${more}${only}`, { key: `ai:${ai}`, what: `a computer that has ${ai === "any" ? "an AI" : ai}` }];
    const up = able.filter((h) => online.includes(Number(h.id)));
    const ready = up.filter((h) => this.can(h, t, online));
    const idle = ready.filter((h) => !this.busy(h));
    if (idle.length) return [`Waiting for ${(idle.find((h) => !list(t.failed_on).includes(Number(h.id))) ?? idle[0]).name} to pick it up.`, this.quiet(t, idle)];
    if (ready.length) return `Waiting for ${ready[0].name}, which is busy with other work.`;
    if (up.length) return `Waiting for ${up[0].name}: ${ai === "any" ? "its AI" : ai} is out of capacity for now${ai === "any" ? "" : ", and there is no backup AI"}. ${this.triedAgain(up, ai)}${fix && ` ${fix}`}`;
    const last = able.find((h) => Number(h.id) === num(t.helper_id)) ?? able[0];
    if (only && able.length > 1) return [`Waiting for ${or(able.map((h) => String(h.name)))}, which are offline. Turn one on.${only}${fix && ` ${fix}`}`, { key: `off:${able.map((h) => Number(h.id)).toSorted((a, b) => a - b)}`, what: `${or(able.map((h) => String(h.name)))}, which are off` }];
    return [`Waiting for ${last.name}, which is offline. Turn it on${only ? "." : ", or add another computer."}${only}${fix && ` ${fix}`}`, { key: `off:${last.id}`, what: `${last.name}, which is off` }];
  }

  /** A computer can lose its connection without the home hearing of it. It asks for work every 10 minutes, so one that
   * hasn't for longer is as good as off, since it was last heard of. */
  private quiet(t: Row, on: Row[]): Cause {
    const h = on.reduce((a, b) => (Number(b.seen_at ?? 0) > Number(a.seen_at ?? 0) ? b : a));
    const seen = Number(h.seen_at ?? 0);
    const [run] = this.sql("SELECT counted_to FROM runs WHERE id = ?", t.run_id);
    return { key: `off:${h.id}`, what: `${h.name}, which doesn't answer`, since: Math.max(seen, Number(run.counted_to)), from: seen + AROUND };
  }

  /** "Mia works only on Office PC." */
  private onlyThere(ties: Tie[]): string {
    return ties.map((x) => `${x.who} is tied to ${or(this.computers(x.helpers).map((h) => String(h.name)))}.`).join(" ");
  }

  private computers(ids: number[]): Row[] {
    return this.sql("SELECT * FROM helpers WHERE status = 'paired' AND id IN (SELECT value FROM json_each(?)) ORDER BY id", JSON.stringify(ids));
  }

  /** What the user has to change, if no computer at all may do it. */
  private tiedOut(ties: Tie[]): string {
    const gone = ties.find((x) => !this.computers(x.helpers).length);
    if (gone) return `${gone.who} is tied to a computer that was removed. Choose another one on the team's page.`;
    if (ties.length && !this.computers(ties[0].helpers).some((h) => allowed(ties, Number(h.id)))) return `No computer may do this. ${this.onlyThere(ties)} Change one of them on the team's page.`;
    return "";
  }

  /** Why an approved change isn't made yet. */
  private waitingForChange(t: Row, online: number[]): string | [string, Cause] {
    const open = this.changes.ofJob(t).filter((a) => a.status === "approved" || a.status === "started");
    const a = open.find((x) => x.status === "approved");
    if (!a) return `${this.helperName(num(open[0]?.helper_id))} makes the change now.`;
    const what = changeName(a);
    if (this.changes.locked(a)) return `The change waits, because one that is exactly the same may already have been made. ${what}.`;
    const asks = this.teams.jobTools(Number(t.agent_id), t.gets, "asks");
    if (!asks.includes(String(a.tool))) return `You took this away from ${this.memberName(t)}, so the change isn't made. Give it back, or stop the work. ${what}.`;
    const ties = this.tiesOf(t, [String(a.tool)]);
    const shut = this.tiedOut(ties);
    if (shut) return [`${shut} Then the change is made. ${what}.`, { key: `tied:${t.agent_id}`, what: "a computer it is allowed to use" }];
    const links = this.teams.links(Number(a.client_id)).filter((l) => allowed(ties, l.helper));
    const only = ties.length ? ` ${this.onlyThere(ties)}` : "";
    const able = links.filter((l) => l.link.tools.some((x) => x.changes && x.name === a.tool));
    const wrong = links.find((l) => l.problem);
    if (!able.length) return [`${wrong ? `${wrong.problem}` : "No computer can reach this tool now. Open Ringkeeper Connect on one that has it"}. Then the change is made. ${what}.${only}`, { key: `tools:${a.client_id}`, what: "a computer that reaches its tools" }];
    const up = able.find((l) => online.includes(l.helper));
    if (!up) return [`Waiting for ${able[0].computer}, which is offline, to make the change. Turn it on. ${what}.${only}`, { key: `off:${able[0].helper}`, what: `${able[0].computer}, which is off` }];
    return [`Waiting for ${up.computer} to make the change. ${what}.`, this.quiet(t, this.sql("SELECT * FROM helpers WHERE id = ?", up.helper))];
  }

  private waitingForTools(t: Row): string {
    const client = this.clientOf(t.run_id);
    const name = String(this.sql("SELECT name FROM clients WHERE id = ?", client)[0].name);
    const ties = this.tiesOf(t);
    const links = this.teams.links(client).filter((l) => allowed(ties, l.helper));
    const who = `${this.memberName(t)} needs tools of ${name}`;
    const wrong = links.find((l) => l.problem);
    if (!links.length) return `${who}, and ${ties.length ? "that computer isn't" : "no computer is"} connected for that. The team's page says how.`;
    if (wrong) return `${who}. ${wrong.problem}.`;
    const missing = [...this.teams.jobTools(Number(t.agent_id), t.gets), ...this.teams.jobTools(Number(t.agent_id), t.gets, "asks")].filter((n) => !links.some((l) => l.link.tools.some((x) => x.name === n)));
    return `${who}. ${missing.length ? `Ringkeeper Connect doesn't have this any more: ${and(missing)}.` : "No single computer has all of it."} Put it back there, or take it away from ${this.memberName(t)}.${links.map((l) => (l.link.note ? ` ${l.computer} says: ${l.link.note}` : "")).join("")}`;
  }

  /** When an AI that is out of capacity is tried again, at the earliest. */
  private triedAgain(on: Row[], ai: string): string {
    const until = Math.min(...on.flatMap((h) => Object.entries(restsOf(h)).filter(([a, u]) => (ai === "any" || a === ai) && u > this.now()).map(([, u]) => u)));
    return Number.isFinite(until) ? `It is tried again in ${about(until - this.now())}.` : "";
  }

  /** What is wrong with the AIs that are out, and what to do or when they are tried again. */
  private outWords(outs: Out[], helpers: Row[]): string {
    return [...new Set(outs.map(({ pick: { ai, model }, what, computer }) => {
      if (what === "limit") return `${ai} is out of capacity. ${this.triedAgain(helpers, ai)}`;
      if (what === "down") return `${this.wrongText(computer, ai, what)}. It is tried again by itself.`;
      return `${this.wrongText(computer, what === "model" ? modelKey(ai, model) : ai, what)}${wrongsOf(computer)[what === "model" ? modelKey(ai, model) : ai] ? ", then press Try again" : ""}.`;
    }))].join(" ");
  }

  /** The same, for a job whose main AI is out and that has backups. */
  private waitingForBackup(t: Row, outs: Out[], chosen: Pick[], helpers: Row[], online: number[], only: string): string | [string, Cause] {
    const now = this.now(), backups = chosen.filter((w) => w.at), outs0 = outs.filter((o) => !o.pick.at);
    const said = this.outWords(outs0, helpers), one = backups.length === 1;
    const { ways } = this.waysFor(t, online);
    const goes = ways.filter((w) => w.at || w.lower).flatMap((w) => helpers.filter((h) => online.includes(Number(h.id)) && canUse(h, w, now)).map((h) => ({ w, h })));
    const up = goes.find((g) => !this.busy(g.h)) ?? goes[0];
    if (up) return `${said} Until then ${up.w.lower && !up.w.at ? up.w.ai : `the backup, ${up.w.ai},`} goes on${up.w.lower ? ` one level lower, ${LEVEL_NAMES[up.w.lower]}` : ""}. Waiting for ${up.h.name}${this.busy(up.h) ? ", which is busy with other work" : " to pick it up"}.${only}`;
    const off = backups.flatMap((w) => helpers.filter((h) => !online.includes(Number(h.id)) && canUse(h, w, now)).map((h) => ({ w, h })))[0];
    if (off) return `${said} The backup, ${off.w.ai}, is on ${off.h.name}, which is offline. Turn it on to go on sooner.${only}`;
    const each = backups.map((w) => {
      const has = helpers.filter((h) => aisOf(h).includes(w.ai));
      if (!has.length) return `${one ? "The backup, " : ""}${w.ai}, isn't on ${only ? or(helpers.map((h) => String(h.name))) : "any of your computers"}.`.replace(/^([^,]+), isn't/, one ? "$1, isn't" : "$1 isn't");
      if (has.some((h) => restsOf(h)[w.ai] > now)) return one ? `So is the backup, ${w.ai}.` : `${w.ai} is out of capacity. ${this.triedAgain(has, w.ai)}`;
      const problem = has.map((h) => this.problemOf(h, w.ai)).find(Boolean) ?? `${has[0].name} doesn't have the model ${w.model} for ${w.ai}.`;
      return one ? `The backup can't be used either: ${problem}` : problem;
    });
    const first = outs0.find((o) => o.what !== "limit" && o.what !== "down");
    const text = `${said}${one ? "" : " No backup can be used either."} ${each.join(" ")}${only}`;
    return first ? [text, { key: `trouble:${first.computer.id}`, what: `${first.computer.name}, which needs attention` }] : text;
  }

  // ---------- Inside ----------

  /** One transaction. A problem in what was sent is an answer, not a crash, and nothing of it is kept. */
  private guarded(fn: () => SaveAnswer): SaveAnswer {
    try {
      return this.tx(fn);
    } catch (e) {
      if (e instanceof Problem) return { status: "rejected", message: e.message };
      throw e;
    }
  }

  private task(id: unknown): Row | undefined {
    return typeof id === "number" && Number.isInteger(id) ? this.sql("SELECT * FROM tasks WHERE id = ?", id)[0] : undefined;
  }

  /** Whether this helper still has this job. A quiet helper keeps it until someone else takes it, one that gave it back or finished doesn't. */
  private holds(t: Row, helperId: number, handover: unknown): boolean {
    return (t.status === "working" || (t.status === "waiting" && Number(t.given_back) !== handover)) && num(t.helper_id) === helperId && Number(t.handover) === handover;
  }

  /** What a computer says a job used. It counts up, and only for what is on the job's list. */
  private addUses(t: Row, used: unknown): void {
    const may = new Set([...this.teams.toolsListed(t.gets), ...(t.kind === "review" ? [WEB] : [])]);
    const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? Math.min(v, 10_000) : 0);
    for (const u of Array.isArray(used) ? (used.slice(0, 250) as Partial<UsedAction>[]) : []) {
      if (!u || typeof u.action !== "string" || !may.has(u.action) || !count(u.times)) continue;
      const before = this.sql("SELECT times, failed, hidden FROM uses WHERE task_id = ? AND action = ?", t.id, u.action)[0];
      const hidden = before ? (JSON.parse(String(before.hidden)) as Record<string, number>) : {};
      for (const [kind, n] of Object.entries(u.hidden && typeof u.hidden === "object" ? u.hidden : {})) if (KINDS.has(kind) && count(n)) hidden[kind] = (hidden[kind] ?? 0) + count(n);
      this.sql("INSERT OR REPLACE INTO uses (task_id, action, times, failed, hidden) VALUES (?, ?, ?, ?, ?)", t.id, u.action, Number(before?.times ?? 0) + count(u.times), Number(before?.failed ?? 0) + count(u.failed), JSON.stringify(hidden));
    }
  }

  /** What a question took, for comparing AIs later. Numbers only. */
  private addTook(t: Row, helperId: number, sent: SaveItem | FinishJob | GiveBack, ended: string, n = 0, version = 0): void {
    const { took } = sent;
    if (!took || typeof took !== "object") return;
    const num = (v: unknown, most: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, most) : null), whole = (v: unknown) => { const x = num(v, 1e12); return x === null ? null : Math.round(x); };
    const model = "model" in sent && isModel(sent.model) ? sent.model : String(t.model), effort = "effort" in sent && isEffort(sent.effort) ? sent.effort : String(t.effort);
    this.sql(`INSERT INTO took (task_id, k, n, version, handover, helper_id, ai, model, effort, ended, ms, input, cached, output, cost, at)
      SELECT ?, COALESCE(MAX(k), 0) + 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM took WHERE task_id = ?`,
      t.id, n, version, sent.handover, helperId, this.aiName(helperId, sent.ai, t), model, effort, ended, whole(took.ms), whole(took.input), whole(took.cached), whole(took.output), num(took.cost, 1e6), this.now(), t.id);
  }

  private late(t: Row | undefined, helperId: number, what: string): SaveAnswer {
    if (t) this.event(Number(t.run_id), `A late ${what} from ${this.helperName(helperId)} for "${t.title}" was refused, because the job had moved on.`, { task: Number(t.id), helper: helperId });
    return { status: "moved", message: MOVED };
  }

  private keepWorking(t: Row, saved: boolean): void {
    if (t.status === "waiting") this.jobTo(t, "working", {});
    else this.countBefore(t, false);
    this.sql(`UPDATE tasks SET hold_until = ?${saved ? ", failures = 0, failed_on = '[]', note = ''" : ""} WHERE id = ?`, this.now() + this.hold, t.id);
  }

  /** The only place a job's status changes. */
  private jobTo(t: Row, to: JobStatus, set: { helper?: number; handover?: number; note?: string; failures?: number; failedOn?: number[]; givenBack?: boolean; ai?: string; model?: string; effort?: string; why?: string }): void {
    const from = t.status as JobStatus;
    if (!JOB_CHANGES[from].includes(to)) throw new Error(`A job can't go from ${from} to ${to}.`);
    this.countBefore(t, to === "working");
    const over = to === "done" || to === "stopped" || to === "stuck";
    const changed = this.sql(
      "UPDATE tasks SET status = ?, helper_id = ?, handover = ?, note = ?, failures = ?, hold_until = ?, ended_at = ?, failed_on = ?, others_until = ?, given_back = ?, ai = ?, model = ?, effort = ?, why = ? WHERE id = ? AND status = ? RETURNING id",
      to, set.helper ?? t.helper_id, set.handover ?? t.handover, this.google.lock(t.run_id, set.note ?? ""), set.failures ?? t.failures,
      to === "working" ? this.now() + this.hold : null, over ? this.now() : null,
      set.failedOn ? JSON.stringify(set.failedOn) : t.failed_on, set.failedOn ? this.now() + OTHERS_FIRST : null, set.givenBack ? t.handover : t.given_back, set.ai ?? t.ai, set.model ?? t.model, set.effort ?? t.effort, set.why ?? t.why, t.id, from,
    );
    if (!changed.length) throw new Error("The job changed at the same time.");
    this.signals.news = true;
  }

  /** The only place a run's status changes. Jobs still open are stopped with it; what they saved is kept. */
  private endRun(run: Row, to: RunStatus, note: string): void {
    if (!RUN_CHANGES[run.status as RunStatus].includes(to)) throw new Error(`A run can't go from ${run.status} to ${to}.`);
    const early = to === "limit" || to === "stuck", before = this.endingOf(run.id);
    if (!before && early && this.lastAnswer(run, to, note)) return;
    if (before && to !== "stopped") {
      if (early) this.ownAnswer(run, before.note);
      ({ to, note } = before);
    }
    if (to !== "done") note += this.soFar(run);
    if (to === "limit") note += " Press Go on to carry on from here.";
    if (to === "stuck") note += " Once that is fixed, press Go on.";
    this.closeJobs(run.id);
    this.sql("UPDATE runs SET status = ?, note = ?, ending = NULL, ended_at = ? WHERE id = ?", to, this.google.lock(run.id, note), this.now(), run.id);
    if (note) this.event(Number(run.id), note);
    // Stopped by the user is no news to the user.
    if (to === "stuck" || to === "limit") this.alerts.once(`end:${run.id}`, { title: this.teamOf(run.id), body: to === "stuck" ? "Stopped because of a problem. It needs you." : "Reached its limit and stopped.", to: `/#/work/${run.id}` });
    this.signals = { look: true, news: true };
    if (to === "done") {
      this.startNext(run);
      this.projects.runEnded(Number(run.id));
    }
  }

  // ---------- Steps of projects ----------

  /** What a step made, for the steps that build on it. Nobody who made it is named. */
  private madeIn(run: number): { answer: string; items: { title: string; text: string; sources: string[] }[] } | null {
    const r = this.sql("SELECT * FROM runs WHERE id = ? AND status <> 'deleted'", run)[0];
    // What was written from Google stays with that work: its key and its 30 days hold for nothing else.
    if (!r || this.google.ever(run)) return null;
    const names = this.sql("SELECT DISTINCT name FROM agents WHERE team_id = ? AND role <> 'lead'", r.team_id).map((a) => String(a.name));
    const unnamed = (s: string) => names.reduce(without, s);
    return {
      answer: unnamed(String(r.answer ?? "")),
      items: this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'member' ORDER BY id", run).flatMap((t) => this.itemsOf(t).done).map((d) => ({
        title: unnamed(d.title), text: unnamed(d.text) + (d.picture ? "\n\n(It has a picture, which isn't given here.)" : ""), sources: [...new Set(d.sources.map((s) => s.url || unnamed(s.title)))],
      })),
    };
  }

  /** Whether the reviewer passed every result as it is now, and nothing outside was to be changed. */
  private allPassed(run: number): boolean {
    const jobs = this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'member'", run), r = this.sql("SELECT note FROM runs WHERE id = ?", run)[0];
    return jobs.length > 0 && !r.note && !this.sql("SELECT 1 FROM actions WHERE run_id = ? LIMIT 1", run).length && jobs.every((t) => {
      const all = [...this.newest(t).values()];
      return t.status === "done" && all.length === Number(t.items) && all.every((p) => p.state === "ok" && this.sql("SELECT 1 FROM checks WHERE task_id = ? AND n = ? AND version = ? AND by_whom = 'reviewer' AND verdict = 'ok' LIMIT 1", t.id, p.n, p.version).length > 0);
    });
  }

  private stepRun(run: number): ReturnType<Works["shown"]> {
    const r = this.sql("SELECT status, note, answer FROM runs WHERE id = ?", run)[0], jobs = this.sql("SELECT * FROM tasks WHERE run_id = ?", run), mine = jobs.filter((t) => t.kind === "member");
    const states = mine.flatMap((t) => [...this.newest(t).values()].map((p) => p.state));
    return {
      status: String(r.status), note: String(r.note), answer: r.answer as string | null, asks: r.status === "working" && jobs.some((t) => t.status === "asking") || this.sql("SELECT 1 FROM actions WHERE run_id = ? AND status = 'unsure' LIMIT 1", run).length > 0,
      done: states.filter((s) => s === "new" || s === "ok").length, items: mine.reduce((n, t) => n + Number(t.items), 0) - states.filter((s) => s === "dropped").length,
    };
  }

  private closeJobs(run: Value): void {
    for (const t of this.sql("SELECT * FROM tasks WHERE run_id = ? AND status IN ('waiting', 'working', 'checking', 'asking', 'changing') ORDER BY id", run)) {
      this.jobTo(t, "stopped", {});
      // One that was started goes on to its end: whether it happened still matters.
    }
    for (const a of this.sql("SELECT * FROM actions WHERE task_id IN (SELECT id FROM tasks WHERE run_id = ?) AND status IN ('planned', 'asked', 'approved')", run)) {
      this.changes.to(a, "dropped", { note: WORK_OVER });
    }
  }

  // ---------- The answer of work that stops early ----------

  private endingOf(run: Value): { to: RunStatus; note: string; until: number } | null {
    return JSON.parse(String(this.sql("SELECT ending FROM runs WHERE id = ?", run)[0].ending)) as { to: RunStatus; note: string; until: number } | null;
  }

  /** Work that stops early still ends with an answer. The lead writes it from what is finished: one more question to its
   * AI, also over the limit. If nothing is finished or the lead is what failed, the home writes it at once, without an AI.
   * true: the work ends later, with that answer. */
  private lastAnswer(run: Row, to: RunStatus, note: string): boolean {
    if (this.proposal(run.id) || this.google.ever(run.id)?.gone_at) return false;
    this.closeJobs(run.id);
    this.addLeadJob(Number(run.id), Number(run.team_id), ENDING);
    const some = this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'member'", run.id).some((t) => this.itemsOf(t).done.length);
    if (!some || this.sql("SELECT 1 FROM tasks WHERE run_id = ? AND kind = 'lead' AND status = 'stuck' LIMIT 1", run.id).length) {
      this.ownAnswer(run, note);
      return false;
    }
    this.sql("UPDATE runs SET ending = ?, note = ? WHERE id = ?", JSON.stringify({ to, note, until: this.now() + LAST_ANSWER }), this.google.lock(run.id, `${note} The lead now writes down what there is.`), run.id);
    this.event(Number(run.id), `${note} The lead now writes down what there is.`);
    return true;
  }

  /** What is missing of each job that didn't get to its end. */
  private missing(run: Value): string[] {
    return this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'member' AND status IN ('stopped', 'stuck') ORDER BY id", run).map((t) => {
      const n = this.itemsOf(t).left.length;
      return `"${t.title}": ${n ? `${n} of ${t.items} ${Number(t.items) === 1 ? "result" : "results"} missing` : "all results are made, but the job wasn't finished"}.${t.status === "stuck" ? ` It failed ${MAX_FAILURES} times in a row. The last problem: ${t.note}` : ""}`;
    });
  }

  private ownAnswer(run: Row, note: string): void {
    const t = this.answerJob(run.id)!;
    const made = this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'member' ORDER BY id", run.id).flatMap((j) => this.itemsOf(j).done.map((d) => `- **${d.title}** ("${j.title}", result ${d.n})`));
    const text = this.withNotes(run.id, [made.length ? "Your home put this list together itself, because no AI could write the answer. The texts are under each result." : "Nothing was finished.",
      ...(made.length ? ["", "## Finished", "", ...made] : [])].join("\n"), note);
    this.addResult(t, null, OWN_WORDS, JSON.stringify({ do: "answer", text }));
    this.sql("UPDATE runs SET answer = ? WHERE id = ?", this.google.lock(run.id, text), run.id);
    this.jobTo(t, "done", {});
  }

  /** The final answer with what the user has to know about it. The home adds this itself, so no AI can leave it out. */
  private withNotes(run: Value, text: string, why = this.endingOf(run)?.note): string {
    const part = (title: string, lines: string[]) => (lines.length ? `\n\n## ${title}\n\n${lines.slice(0, 30).map((l) => `- ${l}`).join("\n")}${lines.length > 30 ? `\n- And ${lines.length - 30} more. They are marked on the page of this work.` : ""}` : "");
    const jobs = this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'member' ORDER BY id", run);
    const all = jobs.flatMap((t) => [...this.newest(t).values()].map((p) => ({ t, p, title: (JSON.parse(String(p.item)) as Item).title, open: this.openNote(t, p) })));
    const alone = limitsOf(this.sql("SELECT limits FROM runs WHERE id = ?", run)[0]).alone;
    const unchecked = why !== undefined && this.teams.reviewer(Number(this.sql("SELECT team_id FROM runs WHERE id = ?", run)[0].team_id)) ? all.filter((x) => x.p.state === "new") : [];
    return `${why === undefined ? "" : `**This work stopped early.** ${why}\n\n`}${text}${
      part("Used without the reviewer's OK", all.filter((x) => x.open).map((x) => `**${x.title}** ("${x.t.title}", result ${x.p.n}): ${oneLine(x.open, 600)}`))}${
      part("Not checked", unchecked.map((x) => `**${x.title}** ("${x.t.title}", result ${x.p.n})`))}${
      part("Missing", why === undefined ? [] : this.missing(run))}${
      part("Questions for you", alone ? this.sql("SELECT question, answer FROM questions WHERE run_id = ? ORDER BY n", run).filter((q) => q.answer === NOT_THERE).map((q) => oneLine(String(q.question), 600)) : [])}${
      part("Learned from you during this work", alone ? this.teams.learned(Number(run)).filter((r) => r.state !== "asked").map((r) => r.text) : [])}`;
  }

  /** Other teams of the client can start when this one is done, if the user set that up. */
  private startNext(run: Row): void {
    // What was written from Google stays with that work: its key and its 30 days hold for nothing else.
    const answer = this.google.ever(run.id) ? null : String(this.sql("SELECT answer FROM runs WHERE id = ?", run.id)[0].answer ?? "");
    for (const said of this.teams.starts.teamDone(Number(run.team_id), Number(run.id), String(run.request), answer)) this.event(Number(run.id), said);
    this.startEvents();
  }

  /** What a run that ends early has, in numbers. */
  private soFar(run: Row): string {
    if (this.google.ever(run.id)?.gone_at) return "";
    const jobs = this.sql("SELECT * FROM tasks WHERE run_id = ? AND kind = 'member'", run.id);
    const all = jobs.flatMap((t) => [...this.newest(t).values()]);
    const total = jobs.reduce((n, t) => n + Number(t.items), 0) - all.filter((p) => p.state === "dropped").length;
    if (!total) return "";
    const fresh = all.filter((p) => p.state === "new").length;
    const done = all.filter((p) => p.state === "ok").length + fresh;
    const unchecked = fresh && this.teams.reviewer(Number(run.team_id)) ? `, ${fresh} of them not checked yet` : "";
    return ` ${done} of ${total} ${total === 1 ? "result is" : "results are"} finished${unchecked}.`;
  }

  private addLeadJob(runId: number, teamId: number, title: string): void {
    const lead = this.sql("SELECT id, version FROM agents WHERE team_id = ? AND role = 'lead' AND current = 1", teamId)[0], reads = this.teams.documents.listAll(teamId, runId);
    this.sql("INSERT INTO tasks (run_id, agent_id, agent_version, kind, title, instructions, items, status, created_at, gets) VALUES (?, ?, ?, 'lead', ?, '', 1, 'waiting', ?, ?)",
      runId, lead.id, lead.version, title, this.now(), this.teams.listFor(teamId, Number(lead.id), reads, undefined, { client: this.teams.leadSees(teamId, reads) || this.clientEvent(runId) }));
    this.signals = { look: true, news: true };
  }

  private addResult(t: Row, helperId: number | null, ai: string | null, data: string): number {
    const version = Number(this.sql("SELECT COALESCE(MAX(version), 0) + 1 AS v FROM results WHERE task_id = ?", t.id)[0].v);
    this.sql("INSERT INTO results (task_id, version, helper_id, ai, data, made_at) VALUES (?, ?, ?, ?, ?, ?)", t.id, version, helperId, ai, this.google.lock(t.run_id, data), this.now());
    return version;
  }

  private members(teamId: number): Row[] {
    return this.sql("SELECT * FROM agents WHERE team_id = ? AND role = 'member' AND current = 1 ORDER BY id", teamId);
  }

  private jobsUsed(runId: number): number {
    return Number(this.sql("SELECT COUNT(*) AS n FROM tasks WHERE run_id = ? AND kind = 'member'", runId)[0].n);
  }

  private memberName(t: Row): string {
    return String(this.sql("SELECT name FROM agents WHERE id = ? AND version = ?", t.agent_id, t.agent_version)[0].name);
  }

  private doneItem(t: Row, p: Row): DoneItem {
    const user = p.helper_id === null;
    // Notes go to others only through the team's own, once the job is finished.
    const { notes: _, ...item } = JSON.parse(String(p.item)) as Item;
    const wanted = this.changes.ofJob(t).filter((a) => a.n === p.n && !(a.status === "dropped" && a.approved_at === null));
    return { ...item, ...(wanted.length ? { changes: this.changes.told(wanted) } : {}), n: Number(p.n), member: user ? "You" : this.memberName(t), helper: user ? "" : this.helperName(num(p.helper_id)), ai: String(p.ai ?? ""), savedAt: Number(p.saved_at) };
  }

  /** done: what counts, without what was sent back or dropped. left: what still has to be made. */
  private itemsOf(t: Row): { done: DoneItem[]; left: number[]; dropped: string[] } {
    if (t.kind !== "member") return { done: [], left: [], dropped: [] };
    const now = this.newest(t);
    const all = [...now.values()];
    return {
      done: all.filter((p) => p.state !== "back" && p.state !== "dropped").map((p) => this.doneItem(t, p)),
      left: this.numbers(t).filter((n) => (now.get(n)?.state ?? "back") === "back"),
      dropped: all.filter((p) => p.state === "dropped").map((p) => (JSON.parse(String(p.item)) as Item).title),
    };
  }

  /** What was sent back, with the reasons, for whoever makes it again. */
  private toFix(t: Row): Fix[] {
    const why = (n: Value, version: Value) => this.sql("SELECT notes FROM checks WHERE task_id = ? AND n = ? AND version = ? AND verdict IN ('back', 'shorten') ORDER BY k", t.id, n, version).map((c) => String(c.notes));
    if (t.kind === "lead") {
      const last = this.sql("SELECT version, data FROM results WHERE task_id = ? ORDER BY version DESC", t.id).find(isAnswer);
      return last ? [{ n: 0, title: "", text: (JSON.parse(String(last.data)) as { text?: string }).text ?? "", sources: [], why: why(0, last.version) }] : [];
    }
    return [...this.newest(t).values()].filter((p) => p.state === "back").map((p) => {
      const { title, text, sources, picture, rows } = JSON.parse(String(p.item)) as Item;
      const wanted = this.changes.ofJob(t).filter((a) => a.n === p.n && a.status === "planned").map((a): Proposal => ({ tool: String(a.tool), input: JSON.parse(String(a.details)) as Proposal["input"], why: String(a.why) }));
      return { n: Number(p.n), title, text, sources, why: why(p.n, p.version), ...(wanted.length ? { changes: wanted } : {}), ...(picture ? { picture } : {}), ...(rows ? { rows } : {}) };
    });
  }

  /** What came along with a run: with the event that started it, or from the steps before it in a project. */
  private eventOf(run: Value): { details: string; at: number; after: string | null; from: number | number[] | null } | null {
    const once = this.sql("SELECT once FROM runs WHERE id = ?", run)[0]?.once;
    return this.teams.starts.eventOf(once) ?? ((s) => s && { details: s.details, at: s.at, after: null, from: s.from })(this.projects.cameWith(once));
  }

  /** The reviewer's job. It is built from the job, the results and the team rules alone. Nothing about who made them is read. */
  private reviewJob(t: Row, run: Row): Job {
    const job = this.task(t.checks)!;
    const maker = this.memberName(job);
    const unnamed = (s: string) => without(s, maker);
    const unnamedIn = <T>(v: T): T => (typeof v === "string" ? unnamed(v) : Array.isArray(v) ? v.map(unnamedIn) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unnamedIn(x)])) : v) as T;
    const items = this.toCheck(job);
    const planned = this.changes.ofJob(job).filter((a) => a.status === "planned");
    const given = this.teams.given(Number(run.team_id), Number(t.agent_id), t.gets);
    const said = (n: Value, by: string) => this.sql("SELECT notes FROM checks WHERE task_id = ? AND n = ? AND by_whom = ? AND verdict = 'back' AND (agent_id IS NULL OR agent_id = ?) ORDER BY version DESC, k DESC LIMIT 1", job.id, n, by, t.agent_id)[0]?.notes;
    return {
      id: Number(t.id), handover: Number(t.handover), kind: "review", team: String(run.team), teamId: Number(run.team_id), ...(this.teams.isOwn(Number(run.team_id)) ? { own: true as const } : {}), ai: String(t.ai), ...this.chosen(t),
      member: { name: String(t.member), instructions: String(t.how), version: Number(t.version) },
      skills: given.skills, rules: given.rules.map(unnamed),
      goal: unnamed(String(run.request)), title: unnamed(String(job.title)), instructions: unnamed(String(job.instructions)), items: 1, done: [], left: [1],
      decisions: [], questions: [], members: [], jobsLeft: 0, results: [],
      check: items.map((p): ToCheck => {
        const { title, text, points, sources, picture, rows } = JSON.parse(String(p.item)) as Item;
        return { n: Number(p.n), title, text, ...(picture ? { picture } : {}), ...(rows ? { rows: rows.map(plainRow) } : {}), points: points.map((x) => x.text), sources: sources.map(({ url, title, readAt }) => ({ url, title: url ? title : unnamed(title), readAt })), ...(planned.some((a) => a.n === p.n) ? { changes: this.changes.told(planned.filter((a) => a.n === p.n)).map((c) => ({ what: c.what, details: unnamedIn(c.details), why: unnamed(c.why) })) } : {}),
          before: String(said(p.n, "reviewer") ?? ""), user: unnamed(String(said(p.n, "user") ?? "")) };
      }),
      // Only what the user wrote or added. The list was made without the notes of agents.
      reads: this.teams.documents.read(Number(run.team_id), this.teams.reads(t.gets).filter((l) => !this.webJob(job) || !this.teams.clientNote(Number(run.team_id), l))).map((r) => ({ ...r, title: unnamed(r.title), text: r.kind === "file" ? r.text : unnamed(r.text) })),
      others: this.itemsOf(job).done.filter((d) => !items.some((p) => p.n === d.n)).map((d) => d.title),
      // Results made from web pages: the reviewer may open their links, and the helper lets it open nothing else.
      ...(this.teams.toolsListed(job.gets).includes(WEB) ? { tools: [WEB] } : {}),
    };
  }

  /** Everything a helper needs to do the job, or to carry on where another one stopped. */
  private chosen(t: Row): { model?: string; effort?: Effort } {
    return { ...(t.model ? { model: String(t.model) } : {}), ...(isEffort(t.effort) ? { effort: t.effort } : {}) };
  }

  private jobFor(taskId: number): Job {
    const t = this.sql("SELECT t.*, a.name AS member, a.instructions AS how, a.version FROM tasks t JOIN agents a ON a.id = t.agent_id AND a.version = t.agent_version WHERE t.id = ?", taskId)[0];
    const run = this.sql("SELECT r.*, m.name AS team FROM runs r JOIN teams m ON m.id = r.team_id WHERE r.id = ?", t.run_id)[0];
    const g = this.google.of(run.id);
    const google = g ? { google: Number(g.since) + GOOGLE_KEEP } : {};
    // It goes along with the request, so everyone gets it, also the reviewer: it says nothing about who made what.
    const e = this.eventOf(run.id), team = Number(run.team_id);
    // What a reviewer writes goes to the maker, so it gets no more than the maker may have.
    const web = this.webJob(t.kind === "review" ? this.task(t.checks)! : t);
    const cut = !e ? "" : web && this.clientEvent(run.id) ? withoutMade(withoutAnswer(e.details)) : e.details;
    const event = e ? { event: t.kind === "review" ? withoutBefore(cut) : cut } : {};
    if (t.kind === "review") return { ...this.reviewJob(t, run), ...wrongAnswer(t), ...event, ...google };
    const lead = t.kind === "lead", longest = this.teams.writing(team, t.gets).length, ending = lead ? this.endingOf(run.id) : null, reviewed = this.teams.reviewer(team);
    const { done, left } = this.itemsOf(t);
    // A job from before the home looked at this could still have it on its list.
    const reads = this.teams.reads(t.gets).filter((l) => !web || !this.teams.clientNote(team, l));
    const filling = lead ? undefined : this.teams.filled(t.gets), fills = filling && this.teams.lists.fill(team, filling, `${t.title} ${t.instructions} ${run.request}`, web && this.teams.lists.get(team, filling.id)?.client === true);
    // The user may have closed the list since the job was made.
    if (filling && !web && this.teams.lists.get(team, filling.id)?.client) this.hasClient(t);
    const lists = this.teams.lists.told(this.teams.lists.all(team).filter((l) => (lead ? !this.proposal(run.id) : this.teams.looks(t.gets).includes(l.id)) && !(web && l.client)),
      // Without them a real lead named companies from the list as finds for later. Before the first job nobody needs them.
      lead && this.jobsUsed(Number(run.id)) > 0);
    const asked = lead ? this.sql("SELECT question, answer FROM questions WHERE run_id = ? AND answer IS NOT NULL ORDER BY n", run.id).map((q) => ({ question: String(q.question), answer: String(q.answer) })) : [];
    return {
      ...(lead ? { feedback: this.feedback(run.id), asked, asksLeft: ending || limitsOf(run).alone ? 0 : MAX_ASKS - this.asksUsed(run.id), ...(limitsOf(run).alone ? { alone: true as const } : {}), ...(ending ? { ending: { why: ending.note, missing: this.missing(run.id) } } : {}), shelf: this.teams.documents.shelf(Number(run.team_id), this.teams.reads(t.gets)) }
        : { reads: this.teams.documents.read(team, reads) }), ...google, ...(lists.length ? { lists } : {}), ...(fills ? { list: fills } : {}),
      ...wrongAnswer(t), ...(longest ? { longest } : {}),
      id: taskId, handover: Number(t.handover), kind: lead ? "lead" : "member", team: String(run.team), teamId: Number(run.team_id), ...(this.teams.isOwn(Number(run.team_id)) ? { own: true as const } : {}), ai: String(t.ai), ...this.chosen(t),
      clientId: this.clientOf(run.id), tools: this.teams.jobTools(Number(t.agent_id), t.gets), asks: this.teams.jobTools(Number(t.agent_id), t.gets, "asks"),
      member: { name: String(t.member), instructions: String(t.how), version: Number(t.version) },
      ...this.teams.given(Number(run.team_id), Number(t.agent_id), t.gets),
      goal: String(run.request), ...event, title: String(t.title), instructions: String(t.instructions), items: Number(t.items), ...(this.paints(t) ? { picture: true as const } : {}), ...(!lead && !fills && this.canEnd(t) ? { ends: true as const } : {}), ...(lead && reviewed ? { checked: true as const } : {}), done, left,
      decisions: done.flatMap((d) => d.decisions), questions: done.flatMap((d) => d.questions),
      members: lead ? this.members(Number(run.team_id)).map((m) => ({ name: String(m.name), instructions: String(m.instructions), tools: this.teams.looksIn(Number(m.id)), asks: this.teams.tools(Number(m.id), "asks"), ...(m.pictures ? { pictures: true as const } : {}) })) : [],
      ...(lead && this.proposal(run.id) ? { design: this.proposal(run.id)!.list_of === null ? true : "list" as const } : {}),
      jobsLeft: lead && !ending && !this.proposal(run.id) ? limitsOf(run).jobs - this.jobsUsed(Number(run.id)) : 0,
      results: this.sql(
        `SELECT t.*, a.name AS member FROM tasks t JOIN agents a ON a.id = t.agent_id AND a.version = t.agent_version WHERE t.run_id = ? AND t.kind = 'member' AND (t.status = 'done' OR (? AND t.status IN ('stopped', 'stuck')))
         AND (? OR t.id IN (SELECT value FROM json_each(?))) ORDER BY t.id`, run.id, ending ? 1 : 0, lead ? 1 : 0, t.waits_for,
      ).filter((m) => !web || !this.hadClient(team, m)).map((m) => {
        const { done, dropped } = this.itemsOf(m), became = (JSON.parse(String(m.gets)) as { inList?: Record<string, InList> }).inList;
        if (!lead) return { title: String(m.title), member: String(m.member), items: done, dropped };
        // What the reviewer said stays with the lead: a member could pass it on to the next check.
        const now = this.newest(m), open = (n: number) => { const p = now.get(n)!; return this.openNote(m, p) || (p.state === "new" && reviewed ? "Nobody checked this one." : ""); };
        return { title: String(m.title), member: String(m.member), items: done.map((d) => ({ ...d, ...(became?.[d.n] ? { inList: became[d.n] } : {}), ...(open(d.n) ? { open: open(d.n) } : {}) })), dropped };
      }),
      fix: this.toFix(t),
    };
  }

  /** What the user and the reviewer did with the results of this work. Empty once it may have read from Google. */
  private feedback(runId: Value): Feedback[] {
    if (this.google.ever(runId)) return [];
    const cut = (v: unknown) => { const s = String(v ?? ""); return s.length > 600 ? `${s.slice(0, 600)}…` : s; };
    const did = { back: "sent back", edited: "edited", dropped: "dropped", ok: "accepted as it was" } as const;
    const of = (task: Value, n: Value, version: number) => {
      const p = this.sql("SELECT item FROM progress WHERE task_id = ? AND n = ? AND version = ?", task, n, version)[0];
      return p ? (JSON.parse(String(p.item)) as Item) : undefined;
    };
    const said = this.sql(`SELECT c.*, t.agent_id AS maker, t.agent_version FROM checks c JOIN tasks t ON t.id = c.task_id WHERE t.run_id = ? AND t.kind = 'member'
      AND (c.by_whom = 'user' OR (c.by_whom = 'reviewer' AND c.verdict = 'back')) ORDER BY c.made_at DESC, c.task_id DESC, c.n DESC, c.version DESC, c.k DESC LIMIT 20`, runId).reverse().map((c): Feedback => {
      const item = of(c.task_id, c.n, Number(c.version));
      return {
        member: this.memberName({ agent_id: c.maker, agent_version: c.agent_version }), title: item?.title ?? "", by: c.by_whom as Feedback["by"], did: did[c.verdict as keyof typeof did], said: cut(c.notes),
        ...(c.verdict === "edited" ? { before: cut(item?.text), after: cut(of(c.task_id, c.n, Number(c.version) + 1)?.text) } : {}),
      };
    });
    const declined = this.sql("SELECT a.*, t.agent_id AS maker, t.agent_version FROM actions a JOIN tasks t ON t.id = a.task_id WHERE a.run_id = ? AND a.status = 'declined' ORDER BY a.id LIMIT 10", runId);
    return [...said, ...declined.map((a): Feedback => ({ member: this.memberName({ agent_id: a.maker, agent_version: a.agent_version }), title: changeName(a), by: "user", did: "declined a change", said: "" }))];
  }

  private helperName(id: number | null): string {
    return String(this.sql("SELECT name FROM helpers WHERE id = ?", id)[0]?.name ?? "A computer");
  }

  /** The AI a helper says it used, if it is one it has, or the one it got this job with: the user may have taken that
   * away since, and what it finished still counts. */
  private aiName(helperId: number, ai: unknown, t: Row): string {
    if (typeof ai === "string" && ai === t.ai) return ai;
    const has = JSON.parse(String(this.sql("SELECT ais FROM helpers WHERE id = ?", helperId)[0].ais)) as string[];
    if (typeof ai !== "string" || !has.includes(ai)) throw new Problem("This computer doesn't have the AI it says it used.");
    return ai;
  }

  /** Notes that a helper was here, at most every 5 minutes, so asking for work rarely writes anything. */
  private seen(h: Row): void {
    if (this.now() - Number(h.seen_at ?? 0) >= 5 * MINUTE) this.sql("UPDATE helpers SET seen_at = ? WHERE id = ?", this.now(), h.id);
  }

  private event(runId: number, text: string, about: { task?: number; helper?: number | null; ai?: string } = {}): void {
    // Something can still come in late.
    if (this.sql("SELECT 1 FROM runs WHERE id = ? AND status = 'deleted'", runId).length) return;
    this.sql("INSERT INTO events (run_id, n, at, task_id, helper_id, ai, text) SELECT ?, COALESCE(MAX(n), 0) + 1, ?, ?, ?, ?, ? FROM events WHERE run_id = ?",
      runId, this.now(), about.task ?? null, about.helper ?? null, about.ai ?? null, this.google.lock(runId, text), runId);
  }

  private setting(key: string): string | null {
    const r = this.sql("SELECT value FROM settings WHERE key = ?", key)[0];
    return r ? String(r.value) : null;
  }

  private set(key: string, value: string): void {
    this.sql("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }
}

/** A row as the reviewer sees it: what is in it, without how sure its maker was. */
const plainRow = (row: RowValue[]): Record<string, string> => Object.fromEntries(row.filter((v) => !noValue(v.value)).map((v) => [v.column, v.value]));
/** How a refused turn of the lead begins, so the next one is told why. */
const LEAD_WRONG = "The lead planned something that can't be done: ";
/** What was wrong with the last answer itself, for the next try. Nothing for any other failure. */
const wrongAnswer = (t: Row): { wrong: string } | null => {
  const note = String(t.note), start = [LEAD_WRONG, UNUSABLE].find((s) => note.startsWith(s));
  return start === undefined ? null : { wrong: note.slice(start.length) };
};
const isAnswer = (r: Row) => (JSON.parse(String(r.data)) as { do?: string }).do === "answer";

/** So many pieces of work can be on one page of the list. The first counts until the user chooses another. */
export const WORK_SHOWN = [5, 10, 20];
/** After so many new pieces of work, their number is written down again. */
const COUNT_KEPT = 50;
const WORK_OVER = "It wasn't made, because the work was over.";
/** Runs with open jobs that nobody is working on, also because the user has to decide, and when each has waited too long. */
const WAITING_RUNS = "SELECT run_id FROM tasks WHERE status IN ('waiting', 'asking', 'changing') EXCEPT SELECT run_id FROM tasks WHERE status = 'working'";
/** Work that waits for the last answer, and nobody is writing it. Followed by a comparison with its time. */
const ENDS_ALONE = "status = 'working' AND ending IS NOT NULL AND id NOT IN (SELECT run_id FROM tasks WHERE status = 'working') AND json_extract(ending, '$.until')";
const WAITS_UNTIL = `counted_to + json_extract(limits, '$.waitingDays') * ${DAY} - waited`;

/** What an alert says about something that waits for the user. */
const ASKS = {
  change: (n: number) => (n === 1 ? "Asks you for a change." : `Asks you for ${n} changes.`),
  unsure: (n: number) => (n === 1 ? "Needs you to check whether a change was made." : `Needs you to check whether ${n} changes were made.`),
  question: () => "Asks you a question.",
  same: (n: number) => (n === 1 ? "Asks whether two rows are the same." : `Asks about ${n} pairs of rows that may be the same.`),
  result: (n: number) => (n === 1 ? "Needs your decision on a result." : `Needs your decision on ${n} results.`),
};

const allowed = (ties: Tie[], helper: number) => ties.every((x) => x.helpers.includes(helper));
const or = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0]);

/** How much of a tool's answer to a change is kept. */
const MAX_SAID = 4_000;
const MOVED = "This job moved on, so nothing was changed.";
