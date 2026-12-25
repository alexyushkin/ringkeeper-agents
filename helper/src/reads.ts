// Which of Connect's tools an agent may have for now: only those that clearly just read. Connect's search doesn't say which
// ones do, so this goes by the name, and anything unclear counts as a change.
// The word lists, nameWords() and the way reads() uses them are copied from alexyushkin/ringkeeper-connect,
// packages/gateway/src/guard.ts at 724613e0140c88de7da78da87a7fd12f5a85601e (knownRead). The rest is new.

/** Words in a tool's name that mean something is removed for good (or as good as). */
const DELETE_WORDS = new Set(["delete", "deletes", "deleted", "remove", "removes", "destroy", "drop", "purge", "erase", "wipe", "trash", "truncate", "revoke", "terminate", "uninstall", "cancel", "reset"]);

/** Words that mean a tool only looks. */
const READ_WORDS = new Set(["get", "list", "search", "read", "reader", "fetch", "find", "describe", "show", "view", "count", "retrieve", "lookup", "query", "check", "explain", "inspect", "compare", "export", "download", "analytics", "report", "validate", "verify", "analyze", "summarize", "preview", "estimate"]);

/** Words that mean a tool changes something, even when a looking word is there too ("get_or_create"). */
const CHANGE_WORDS = new Set([
  "create", "add", "adds", "update", "updater", "set", "write", "edit", "send", "post", "put", "patch", "insert", "upsert", "append", "move", "copy", "rename",
  "publish", "unpublish", "deploy", "run", "execute", "exec", "start", "stop", "pause", "resume", "restart", "import", "upload", "merge", "apply", "make", "call",
  "invite", "assign", "unassign", "approve", "reject", "submit", "save", "store", "share", "archive", "restore", "enable", "disable", "install", "rotate", "provision",
  "register", "link", "unlink", "label", "unlabel", "mark", "unmark", "reply", "forward", "duplicate", "clone", "fork", "transfer", "refund", "pay", "charge", "book",
  "schedule", "trigger", "test", "simulate", "generate", "compose", "convert", "clear", "complete", "close", "open", "respond", "react", "boost", "end", "manage", "mutate", "use", "switch",
]);

/** Changing words that are also things ("FetchCall", "list_deploy_logs"): they count only when they come first. */
const NOUN_TOO = new Set(["call", "test", "label", "link", "book", "mark", "charge", "end", "open", "close", "deploy", "store", "share", "use", "switch", "boost", "post"]);

/** "TwilioApiV2010--DeleteCall", "notion-delete-pages" and "delete_records" all give [..., "delete", ...]. */
function nameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Whether a tool's name says that it only reads. */
export function reads(name: string): boolean {
  const words = nameWords(name);
  if (words.some((w) => DELETE_WORDS.has(w))) return false;
  if (words.some((w) => CHANGE_WORDS.has(w) && !NOUN_TOO.has(w))) return false;
  const first = words.find((w) => READ_WORDS.has(w) || CHANGE_WORDS.has(w));
  return !!first && READ_WORDS.has(first);
}

/** Every field a tool can be given, also inside other fields. */
function fields(input: unknown, deep = 0): string[] {
  if (!input || typeof input !== "object" || deep > 12) return [];
  if (Array.isArray(input)) return input.flatMap((v) => fields(v, deep + 1));
  return Object.entries(input).flatMap(([k, v]) => [...(k === "properties" && v && typeof v === "object" ? Object.keys(v) : []), ...fields(v, deep + 1)]);
}
const has = (input: unknown, words: string[]) => fields(input).some((f) => nameWords(f).some((w) => words.includes(w)));

/** It opens an address the AI chooses. That is the web, which an agent with a client's tools never gets: a page could
 * talk it into putting client data into the next address. */
export const opensAddresses = (input: unknown) => has(input, ["url", "urls", "uri", "uris", "href", "webhook", "callback"]);
/** It runs what the AI writes, and that can change something whatever the tool is called. */
export const runsCode = (input: unknown) => has(input, ["sql", "statement", "statements", "mutation", "graphql", "code", "script", "command"]);

const GOOGLE = /\b(?:google|gmail|gdrive|gsheets|youtube)/i;
/** Google lets AI agents use its Workspace only through its own tools, which Connect labels as such. Everything else that
 * says it is Google's isn't offered: not a connection, not one with many tools that do, and not a single tool that does. */
export function googles(from: string, id: string, about: string[]): (about: string) => boolean {
  const all = GOOGLE.test(from) || GOOGLE.test(id.replace(/_/g, " ")) || about.filter((a) => GOOGLE.test(a)).length * 3 >= about.length;
  return (a) => all || GOOGLE.test(a);
}
