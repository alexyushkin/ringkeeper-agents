// Hides anything that looks like a key, token or password before it is stored, sent or shown. It knows many kinds by
// their shape, and the rest only by the name beside them. It can't catch everything: a password alone in a sentence, or
// a key of a kind it doesn't know with nothing beside it, looks like any other word. So it is the last guard, not the
// first: tools that show keys aren't offered at all (helper/src/reads.ts).

export const HIDDEN = "(hidden)";

/** What was hidden, by kind, and how often. Never the thing itself. */
export type Hidden = Record<string, number>;

/** Kinds that are known by their own shape. Longer ones come before what is only a part of them. */
const SHAPES: [kind: string, shape: RegExp][] = [
  ["a private key", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g],
  ["a private key", /\bAGE-SECRET-KEY-1[0-9A-Z]{20,}/g],
  ["a Ringkeeper key", /\br(?:ah|bw|as)_[0-9a-f]{16,}/g],
  // Someone who has one of these addresses can post there.
  ["a private link", /https:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9/_-]{20,}/g],
  ["a private link", /https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/g],
  ["a key", /\bsk[-_][A-Za-z0-9_-]{16,}/g], // OpenAI, Anthropic, OpenRouter, DeepSeek, Stripe
  ["a key", /\b(?:rk|pk|whsec)_(?:live|test)?_?[A-Za-z0-9]{16,}/g], // Stripe
  ["a key", /\bgh[pousr]_[A-Za-z0-9]{20,}/g],
  ["a key", /\bgithub_pat_[A-Za-z0-9_]{20,}/g],
  ["a key", /\bgl(?:pat|dt|rt|cbt|ptt|soat)-[\w-]{16,}/g], // GitLab
  ["a key", /\b(?:xox[a-z]|xapp)-[A-Za-z0-9-]{10,}/g], // Slack
  ["a key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g], // AWS
  ["a key", /\bAIza[0-9A-Za-z_-]{30,}/g], // Google
  ["a sign-in", /\bya29\.[0-9A-Za-z_.-]{20,}/g],
  ["a sign-in", /\b1\/\/0[0-9A-Za-z_-]{30,}/g],
  ["a key", /\bGOCSPX-[\w-]{20,}/g],
  ["a key", /\bpat[A-Za-z0-9]{14}\.[0-9a-f]{40,}/g], // Airtable
  ["a key", /\b(?:ntn_[A-Za-z0-9]{30,}|secret_[A-Za-z0-9]{32,})/g], // Notion
  ["a key", /\bSK[0-9a-f]{32}\b/g], // Twilio
  ["a key", /\bSG\.[\w-]{16,}\.[\w-]{30,}/g], // SendGrid
  ["a key", /\bnpm_[A-Za-z0-9]{30,}/g],
  ["a key", /\bpypi-[\w-]{40,}/g],
  ["a key", /\bhf_[A-Za-z0-9]{30,}/g], // Hugging Face
  ["a key", /\bdo[opr]_v1_[0-9a-f]{40,}/g], // DigitalOcean
  ["a key", /\bshp(?:at|ca|pa|ss)_[0-9A-Fa-f]{28,}/g], // Shopify
  ["a key", /\b\d{8,10}:AA[\w-]{30,}/g], // Telegram
  ["a key", /\bkey-[0-9a-f]{32}\b/g], // Mailgun
  ["a key", /\b[0-9a-f]{32}-us\d{1,2}\b/g], // Mailchimp
  ["a key", /\b(?:gsk_|xai-|pplx-|lin_api_|figd_|sbp_|re_|nfp_|dckr_pat_|vcp_|napi_|cal_live_)[\w-]{20,}/g],
  ["a key", /\bPMAK-[0-9a-f]{20,}-[0-9a-f]{30,}/g], // Postman
  ["a key", /\bpat-(?:na|eu|ap)\d-[0-9a-f-]{30,}/g], // HubSpot
  ["a key", /\bsq0(?:atp|csp|idp)-[\w-]{20,}/g], // Square
  ["a key", /\bATATT3[\w=-]{30,}/g], // Atlassian
  ["a sign-in", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g],
  ["a password", /\$2[abxy]\$\d\d\$[./A-Za-z0-9]{53}/g],
];

/** Kinds that are known by what stands before them, which stays. */
const AFTER: [kind: string, shape: RegExp][] = [
  // "postgresql://anna:hunter2@db.example/x". Without a name before the colon too.
  ["a password", /(\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/"'<>]{0,200}:)[^\s@/"'<>]{1,500}(?=@)/gi],
  ["a sign-in", /(\bBearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi],
  ["a sign-in", /(\bAuthorization["']?\s*[:=]\s*["']?(?:Basic|Token|ApiKey|Digest)\s+)[^\s"',;]{8,}/gi],
  ["a sign-in", /(\bBasic\s+)(?=[A-Za-z0-9+/]{12,2000}={1,2}(?![A-Za-z0-9=]))[A-Za-z0-9+/]{12,2000}={1,2}/g],
  ["a sign-in", /(\b(?:Set-)?Cookie["']?\s*:\s*["']?)[^\r\n"']{8,}/gi],
  // What signs a link: whoever has it can open the link.
  ["a private link", /([?&](?:sig|signature|x-amz-signature|x-amz-security-token|x-goog-signature|access_token|auth_token|api_?key)=)[^\s&"'<>#]{8,}/gi],
  ["a sign-in code", /(\b(?:verification|security|login|log-in|sign-in|one-time|confirmation|access|2fa|authentication)\s+(?:pass)?code(?:\s+is|\s*:)?\s*:?\s*)(?=[A-Z0-9 -]*\d)[A-Z0-9]{3,4}[ -]?[A-Z0-9]{1,5}\b/gi],
];

/** Every kind there is. */
export const KINDS: ReadonlySet<string> = new Set([...SHAPES, ...AFTER].map(([kind]) => kind));

/** What a field is called that holds one. "page_token" and the like only say where a list goes on. */
const NAME = "(?:password|passwd|passphrase|passcode|pwd|secret|token|credentials?|api[_-]?key|access[_-]?key|account[_-]?key|private[_-]?key|secret[_-]?key|signing[_-]?key|encryption[_-]?key|service[_-]?key|service[_-]?role[_-]?key|auth[_-]?key|session[_-]?(?:id|key)|connection[_-]?string)";
const GOES_ON = /(?:page|next|prev|previous|continuation|cursor|sync|pagination|start|resume|delta)[_-]?token$/i;
/** Where a value ends: at the quote it began with, or else at the first gap. */
const NAMED = new RegExp(`(${NAME})(\\\\?["'\`]?\\s*(?::|=>?)\\s*)(?:(\\\\?["'\`])((?:(?!\\3)[^\\r\\n]){1,4000}?)\\3|([^\\s"'\`&,;(){}\\[\\]<>]{6,}))`, "gi");
/** "The password is hunter2pass." Only what no ordinary word looks like. */
const SAID = new RegExp(`(\\b(?:password|passphrase|passcode|secret|token|api[ _-]?key|access[ _-]?key|pin)\\s+(?:is|was|will be)(?:\\s+now)?:?\\s+["'\`]?)(?=\\S{0,200}\\d)([^\\s"'\`,;]{6,})`, "gi");
/** A list of settings: {"name": "SHOP_TOKEN", "value": "..."}, in this order or the other. */
const PAIR = new RegExp(`((?:name|key|label|variable|field)\\\\?["']\\s*:\\s*\\\\?["'])([^"'\\\\\\r\\n]{1,100})(\\\\?["']\\s*,\\s*(?:\\\\?["'](?:type|target|scope|id)\\\\?["']\\s*:\\s*[^,{}\\[\\]]{1,60},\\s*)*\\\\?["'](?:value|val|content|plaintext)\\\\?["']\\s*:\\s*\\\\?["'])([^"'\\\\\\r\\n]{3,4000})`, "gi");
const PAIR_BACK = new RegExp(`((?:value|val|content|plaintext)\\\\?["']\\s*:\\s*\\\\?["'])([^"'\\\\\\r\\n]{3,4000})(\\\\?["']\\s*,\\s*\\\\?["'](?:name|key|label|variable|field)\\\\?["']\\s*:\\s*\\\\?["'])([^"'\\\\\\r\\n]{1,100})`, "gi");
const HOLDS = new RegExp(`(?:^|[^A-Za-z]|[a-z](?=[A-Z]))${NAME}$`, "i");
/** Words that say something about a password and aren't one. */
const ORDINARY = /^(?:\(hidden\)|\W*|(?:is|are|was|not|must|should|required|optional|missing|invalid|incorrect|wrong|expired|expires|changed|unknown|disabled|enabled|protected|protection|forgotten|forgot|string|number|boolean|object|array|null|none|undefined|true|false|yes|no|hidden|redacted|removed|empty|unset|reset|rotated|revoked|active|inactive|valid|encrypted|please|contact|bearer|basic|oauth2?|the|your|you|see|ask|use|used|never|always|policy|manager|settings?)\b[.!?]*)$/i;
const MASKED = /^[*•x.…-]{3,}\w{0,4}$/i;

/** Hides them, and says how many of which kind. */
export function findSecrets(text: string, known: readonly string[] = []): { text: string; hidden: Hidden } {
  const hidden: Hidden = {};
  const note = (kind: string) => void (hidden[kind] = (hidden[kind] ?? 0) + 1);
  let out = text;
  for (const k of known) if (k.length >= 8) {
    const parts = out.split(k);
    for (let i = 1; i < parts.length; i++) note("a key");
    out = parts.join(HIDDEN);
  }
  for (const [kind, shape] of SHAPES) out = out.replace(shape, () => (note(kind), HIDDEN));
  for (const [kind, shape] of AFTER) out = out.replace(shape, (all: string, before: string) => (all === before + HIDDEN ? all : (note(kind), before + HIDDEN)));
  const kindOf = (name: string) => (/pass|pwd/i.test(name) ? "a password" : "a key");
  const ordinary = (v: string) => v.includes(HIDDEN) || ORDINARY.test(v) || MASKED.test(v);
  const holds = (name: string) => HOLDS.test(name) && !GOES_ON.test(name);
  out = out.replace(PAIR, (all: string, a: string, name: string, b: string, value: string) => (!holds(name) || ordinary(value) ? all : (note(kindOf(name)), a + name + b + HIDDEN)));
  out = out.replace(PAIR_BACK, (all: string, a: string, value: string, b: string, name: string) => (!holds(name) || ordinary(value) ? all : (note(kindOf(name)), a + HIDDEN + b + name)));
  /** "Secret: patience and flour": a plain word with more words after it. */
  const sentence = (bare: string | undefined, between: string, after: string) => !!bare && /:\s+$/.test(between) && /^[A-Za-z]+$/.test(bare) && /^ [a-z]/.test(after);
  out = out.replace(NAMED, (all: string, name: string, between: string, quote: string | undefined, quoted: string | undefined, bare: string | undefined, at: number, whole: string) => {
    const value = quoted ?? bare ?? "";
    // What the name begins with decides too: "next_page_token".
    if (GOES_ON.test(whole.slice(Math.max(0, at - 20), at) + name) || sentence(bare, between, whole.slice(at + all.length, at + all.length + 3)) || ordinary(value) || (quoted !== undefined && value.length < 4)) return all;
    note(kindOf(name));
    return `${name}${between}${quote ?? ""}${HIDDEN}${quote ?? ""}`;
  });
  out = out.replace(SAID, (all: string, before: string, value: string) => (ordinary(value) ? all : (note(kindOf(before)), before + HIDDEN)));
  return { text: out, hidden };
}

export const hideSecrets = (text: string, known: readonly string[] = []): string => findSecrets(text, known).text;

/** Whether a key, token or password is anywhere in a value, also in a field that is called so. */
export function holdsSecret(value: unknown, known: readonly string[] = []): boolean {
  if (typeof value === "string") return hideSecrets(value, known) !== value;
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([k, v]) => hideSecrets(k, known) !== k || (typeof v === "string" && v.length >= 6 && HOLDS.test(k) && !GOES_ON.test(k)) || holdsSecret(v, known));
}

/** The same for every piece of text inside a value. */
export function hideSecretsIn<T>(value: T, known: readonly string[] = []): T {
  if (typeof value === "string") return hideSecrets(value, known) as T;
  if (Array.isArray(value)) return value.map((v) => hideSecretsIn(v, known)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideSecretsIn(v, known)])) as T;
  }
  return value;
}
