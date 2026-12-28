// What each of Connect's tools is to an agent: something that only looks, something that may change things, or something
// it never gets. The name alone never decides that. What the tool says about itself and what Connect says about it count
// too, the strictest of them wins, and whatever isn't clear counts as a change, so it waits for the user.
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

type Says = "look" | "change" | "unclear";

/** What a tool's name says. */
function nameSays(name: string): Says {
  const words = nameWords(name);
  if (words.some((w) => DELETE_WORDS.has(w)) || words.some((w) => CHANGE_WORDS.has(w) && !NOUN_TOO.has(w))) return "change";
  const first = words.find((w) => READ_WORDS.has(w) || CHANGE_WORDS.has(w));
  return !first ? "unclear" : READ_WORDS.has(first) ? "look" : "change";
}

/** Whether a tool's name says that it only reads. */
export const reads = (name: string): boolean => nameSays(name) === "look";

const LOOKS = "get|list|search|read|fetch|find|describe|show|view|count|retrieve|look|query|check|explain|inspect|compare|return|summari[sz]e|preview|estimate|browse|display|see|analy[sz]e";
const CHANGES = "create|add|update|set|write|edit|send|put|patch|insert|upsert|append|move|rename|publish|unpublish|execute|start|stop|pause|resume|restart|import|upload|merge|apply|invite|assign|approve|reject|submit|save|archive|restore|enable|disable|install|provision|register|reply|forward|duplicate|clone|transfer|refund|pay|schedule|trigger|generate|convert|clear|complete|delete|remove|destroy|drop|purge|erase|wipe|trash|truncate|cancel|reset|modify|change|replace|overwrite|sync|subscribe|unsubscribe|post|mark|record|log";
const FIRST = new RegExp(`^(?:(?:use this(?: tool| action)? to|this(?: tool| action)?|it|lets? you|allows? you to|can be used to|used to|a tool (?:to|that))\\s+)*(?:quickly |only |safely |just )?(\\w+)`, "i");
const LOOK_FIRST = new RegExp(`^(?:${LOOKS})(?:e?s)?$|^quer(?:y|ies)$`, "i");
const CHANGE_FIRST = new RegExp(`^(?:${CHANGES})(?:e?s)?$|^(?:cop|appl|repl|modif)(?:y|ies)$|^runs?$|^makes?$`, "i");
/** "Gets the messages and marks them as read." */
const ALSO = new RegExp(`(?:\\b(?:and|or|then|also|will|it|which|that|this(?: tool| action)?)|[,;:(])\\s+(?:also |then |automatically |optionally |can |may |will )*(?:${CHANGES}|cop(?:y|ie)|appl(?:y|ie)|repl(?:y|ie)|modif(?:y|ie)|run|make)s?\\b`, "gi");
/** Just before it, one of these means that it doesn't, or that somebody else does. */
const NOT = /\b(?:not|never|no|without|cannot|can't|doesn't|don't|won't|nothing|before|if|when|how|instead of|to|you)\b(?:\W+\w+){0,4}\W*$/i;
/** Whether it is said anywhere in this sentence without a word before it that takes it back. */
const plainly = (what: RegExp, sentence: string, back: RegExp) => [...sentence.matchAll(what)].some((m) => !back.test(sentence.slice(Math.max(0, m.index - 80), m.index)));
/** Advice on when to use it, on how to fill in a field, or on another tool, says nothing about what this one does. */
const ADVICE = /^(?:use |call |before |after |if |when |to |see |tip|note|example|for example|prefer|always|first|must|for [^,.;:]{1,60}, (?:use|set|pass|provide|give|include|specify|enter|choose|call|leave|omit) )/i;
/** But also among advice: "If it is missing, it creates the page." Only what the tool itself does, and to something. */
const ITSELF = new RegExp(`(?:\\b(?:it|this(?: tool| action)?|the (?:tool|action))\\s+(?:(?:also|then|will|can|may|automatically|optionally|always)\\s+)*(?:${CHANGES}|cop(?:y|ie)|appl(?:y|ie)|repl(?:y|ie)|modif(?:y|ie)|run|make)s?|[,;]\\s+(?:(?:and|then|also|automatically)\\s+)*(?:${CHANGES}|copie|applie|replie|modifie|run|make)s)\\s+(?:the|an?|it|them|this|that|these|those|any|all|each|every|new|your|its|one)\\b`, "gi");
const ITSELF_NOT = /\b(?:not|never|no|without|cannot|can't|doesn't|don't|won't|nothing|instead of)\b(?:\W+\w+){0,3}\W*$/i;

/** "Campaigns in one ad account: id, name and status." It says what comes back, not what is done. Only without any word
 * for a change in it, not even one that could be a thing. */
const COMES_BACK = /^(?:(?:the|this|all|each|every|one|who|what|which|where|an?)\b(?! tool| action)|[\w ]{0,40}?\w's |(?:\w+ ){0,2}\w+s,? (?:in|on|of|for|from|with|between|at|this|under)\b)/i;
const ANY_CHANGE = new RegExp(`\\b(?:${CHANGES.replace(/\b(?:set|start|post|record|schedule)\|/g, "")}|cop(?:y|ie)|appl(?:y|ie)|modif(?:y|ie)|run|make|launch|buy)(?:s|es|ing)?\\b`, "i");

/** A later sentence such as "Then deletes it." One like "Make several calls" is advice, and "Changes nothing." is fine. */
const DOES = new RegExp(`^(?:it |this(?: tool| action)? |then |also |afterwards,? )*(?:${CHANGES}|cop(?:ie)|appl(?:ie)|repl(?:ie)|modif(?:ie)|run|make)e?s\\b(?! nothing)`, "i");

/** "Reads a company, its history, and duplicate candidates." There they are things it shows. */
const DOUBLES = /\bduplicate (?=candidates\b)/gi;

/** What a tool says about itself in words: the first sentence says what it does, the others can only add a change. */
function wordsSay(about: string): Says {
  // An empty line and an example end a sentence too.
  const said = about.trim().split(/\n\s*\n|(?<=<\/\w+>)\s+|(?<=[.!?])\s+/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 200);
  const first = FIRST.exec(said[0] ?? "")?.[1] ?? "";
  if (CHANGE_FIRST.test(first)) return "change";
  for (const [i, s] of said.entries()) {
    if (i && ADVICE.test(s)) {
      if (plainly(ITSELF, s, ITSELF_NOT)) return "change";
      continue;
    }
    if (plainly(ALSO, s, NOT) || (i > 0 && DOES.test(s))) return "change";
  }
  return LOOK_FIRST.test(first) || (COMES_BACK.test(said[0] ?? "") && !ANY_CHANGE.test(said[0])) ? "look" : "unclear";
}

/** What a tool's own server marks it as, if Connect passes that on. */
function marksSay(marks: unknown): Says {
  const m = marks && typeof marks === "object" ? (marks as Record<string, unknown>) : {};
  return m.readOnlyHint === false || m.destructiveHint === true ? "change" : m.readOnlyHint === true ? "look" : "unclear";
}

/** What Connect itself takes it for, if it says so. */
const connectSays = (kind: unknown): Says => (kind === undefined || kind === null || kind === "" ? "unclear" : kind === "read" ? "look" : "change");

/** A field such as "mark_as_read" or "create_if_missing" turns looking into a change. "updated_after" doesn't. */
const TURNS = new Set(["create", "delete", "remove", "send", "mark", "archive", "upsert", "overwrite", "save", "write", "trash"]);
const turnsIntoChange = (input: unknown) => fields(input).some((f) => {
  const [first, second] = nameWords(f);
  return TURNS.has(first) && !["time", "date", "at", "since", "after", "before", "id", "ids", "by"].includes(second);
});

export interface Shown {
  /** The action's own name, without its connection. */
  name: string;
  about: string;
  input: unknown;
  /** What its server marks it as, and what Connect takes it for. Connect hands on both since 0.2.30. */
  marks?: unknown;
  connect?: unknown;
}

/** look: it only looks, and at least two of those asked say so while none says otherwise. never: it shows or makes keys,
 * passwords or sign-in settings, so nobody is offered it. Everything else is a change, and waits for the user. */
export function kindOf(t: Shown): "look" | "change" | "never" {
  if (showsKeys(t)) return "never";
  if (runsCode(t.input) || turnsIntoChange(t.input)) return "change";
  const marks = marksSay(t.marks);
  // Those words count as things only if the tool's own server marks it as one that just looks.
  const says = [nameSays(t.name), wordsSay(marks === "look" ? t.about.replace(DOUBLES, "") : t.about), marks, connectSays(t.connect)];
  return !says.includes("change") && says.filter((s) => s === "look").length >= 2 ? "look" : "change";
}

/** Words in an action's name that mean it is about getting in: keys, passwords, codes and how people sign in. */
const KEY_WORDS = new Set([
  "secret", "secrets", "credential", "credentials", "password", "passwords", "passwd", "passphrase", "passcode", "token", "tokens", "apikey", "apikeys", "key", "keys", "keypair",
  "oauth", "oauth2", "sso", "saml", "oidc", "auth", "authentication", "login", "logins", "signin", "mfa", "2fa", "otp", "totp", "jwt", "jwks", "cert", "certificate", "certificates", "env", "envs", "dotenv", "vault", "keychain", "kms", "bypass",
]);
const KEY_PAIRS = /\b(?:connection string|environment variables?|env vars?|sign in|service account|webhook secret|recovery codes?|access link|invite link|magic link|temporary password)\b/;
const KEY_ABOUT = /\b(?:(?:api|access|secret|private|signing|encryption|service|service role|publishable|auth|ssh|account|session)[ -]keys?|passwords?|passphrases?|secrets?|credentials?|(?:access|auth|bearer|refresh|api|session|security|id|deploy) tokens?|connection strings?|environment variables?|env[ -]vars?|sign-in (?:settings|codes?|links?)|recovery codes?|oauth (?:clients?|apps?|settings|providers?))\b/gi;
/** It needs one, or leaves them out. That isn't showing one. */
const ONLY_NEEDS = /\b(?:requires?|needs?|uses?|using|with|have|not|never|no|without|except|excluding|omits?|hides?)\b(?:\W+\w+){0,3}\W*$/i;
const KEY_FIELDS = new Set(["password", "passwd", "passphrase", "secret", "clientsecret", "apikey", "privatekey", "accesstoken", "refreshtoken", "credentials", "connectionstring"]);

function showsKeys(t: Shown): boolean {
  const words = nameWords(t.name);
  if (words.some((w) => KEY_WORDS.has(w)) || KEY_PAIRS.test(words.join(" "))) return true;
  if (t.about.split(/(?<=[.!?;])\s+/).some((s) => plainly(KEY_ABOUT, s, ONLY_NEEDS))) return true;
  return fields(t.input).some((f) => KEY_FIELDS.has(nameWords(f).join("")));
}

/** Every field a tool can be given, also inside other fields. */
function fields(input: unknown, deep = 0): string[] {
  if (!input || typeof input !== "object" || deep > 12) return [];
  if (Array.isArray(input)) return input.flatMap((v) => fields(v, deep + 1));
  return Object.entries(input).flatMap(([k, v]) => [...(k === "properties" && v && typeof v === "object" ? Object.keys(v) : []), ...fields(v, deep + 1)]);
}
const named = (field: string, words: string[]) => nameWords(field).some((w) => words.includes(w));
const has = (input: unknown, words: string[]) => fields(input).some((f) => named(f, words));

type Field = [name: string, shape: unknown];
/** The same fields, each with what it takes. */
function shapes(input: unknown, deep = 0): Field[] {
  if (!input || typeof input !== "object" || deep > 12) return [];
  if (Array.isArray(input)) return input.flatMap((v) => shapes(v, deep + 1));
  return Object.entries(input).flatMap(([k, v]) => [...(k === "properties" && v && typeof v === "object" ? Object.entries(v) : []), ...shapes(v, deep + 1)]);
}
/** Only yes, no or a number fits in it. A field that doesn't say so clearly can take words. */
function noWords(shape: unknown): boolean {
  const s = shape && typeof shape === "object" ? (shape as Record<string, unknown>) : {}, either = s.anyOf ?? s.oneOf;
  if (Array.isArray(either) && s.type === undefined) return either.length > 0 && either.every(noWords);
  const types = [s.type].flat();
  return types.length > 0 && types.every((t) => ["boolean", "integer", "number", "null"].includes(String(t)));
}

const ADDRESS = ["url", "urls", "uri", "uris", "href", "webhook", "callback"];
/** It opens an address the AI chooses. That is the web, which an agent with a client's tools never gets: a page could
 * talk it into putting client data into the next address. held: fields that are checked in code before each question. */
export const opensAddresses = (input: unknown, held: string[] = []) => shapes(input).some(([f, shape]) => named(f, ADDRESS) && !held.includes(f) && !noWords(shape));

/** Where in the input those fields are, such as "sources.url". */
export function addressPlaces(input: unknown, inside = "", deep = 0): string[] {
  if (!input || typeof input !== "object" || deep > 12) return [];
  if (Array.isArray(input)) return input.flatMap((v) => addressPlaces(v, inside, deep + 1));
  return Object.entries(input).flatMap(([k, v]) => k !== "properties" || !v || typeof v !== "object" ? addressPlaces(v, inside, deep + 1)
    : Object.entries(v).flatMap(([f, shape]) => [...(named(f, ADDRESS) && !noWords(shape) ? [inside + f] : []), ...addressPlaces(shape, `${inside}${f}.`, deep + 1)]));
}

/** Its name sounds like an ID, but it says that it takes an address too, such as "The ID or URL of the page". */
export const quietAddresses = (input: unknown, held: string[] = []): string[] => [...new Set(shapes(input).filter(([f, shape]) => {
  const says = shape && typeof shape === "object" ? (shape as { description?: unknown; format?: unknown }) : {};
  const about = typeof says.description === "string" ? says.description.replace(/\]\([^)]*\)/g, "]") : "";
  return !held.includes(f) && !noWords(shape) && (/^ur[il]/i.test(String(says.format ?? "")) || /\bur[il]s?\b|\bweb address/i.test(about));
}).map(([f]) => f))];
const LINK = /^\s*(?:[a-z][a-z0-9+.-]*:)?\/\/|^\s*(?:[\w-]+\.)+[a-z]{2,}(?:[/:?#]|\s*$)/i;
/** Whether one of these fields holds an address, also inside others. */
export function holdsAddress(input: unknown, quiet: string[], inside = false): boolean {
  if (typeof input === "string") return inside && LINK.test(input);
  if (!input || typeof input !== "object") return false;
  return Array.isArray(input) ? input.some((v) => holdsAddress(v, quiet, inside)) : Object.entries(input).some(([k, v]) => holdsAddress(v, quiet, inside || quiet.includes(k)));
}
/** It runs what the AI writes, and that can change something whatever the tool is called. */
export const runsCode = (input: unknown) => has(input, ["sql", "statement", "statements", "mutation", "graphql", "code", "script", "command"]);

const GOOGLE = /\b(?:google|gmail|gdrive|gsheets|youtube)/i;
/** Google lets AI agents use its Workspace only through its own tools, which Connect labels as such. Everything else that
 * says it is Google's isn't offered: not a connection, not one with many tools that do, and not a single tool that does. */
export function googles(from: string, id: string, about: string[]): (about: string) => boolean {
  const all = GOOGLE.test(from) || GOOGLE.test(id.replace(/_/g, " ")) || about.filter((a) => GOOGLE.test(a)).length * 3 >= about.length;
  // "Does not search connected apps; use another tool for Google Drive." It says that Google isn't in it.
  return (a) => all || a.split(/(?<=[.!?])\s+/).some((s) => GOOGLE.test(s) && !/^(?:it |this(?: tool| action)? )?(?:does not|doesn't) /i.test(s.trim()));
}
