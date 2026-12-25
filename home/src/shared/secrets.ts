// Hides anything that looks like a key, token or password before it is stored, sent or shown.

export const HIDDEN = "(hidden)";

const WHOLE = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\brah_[0-9a-f]{16,}/g,
  /\brbw_[0-9a-f]{16,}/g,
  /\bras_[0-9a-f]{16,}/g,
  /\bsk[-_](?:[A-Za-z]+[-_])*[A-Za-z0-9_-]{16,}/g,
  /\b(?:rk|pk|whsec)_(?:live|test)?_?[A-Za-z0-9]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[a-z]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bya29\.[0-9A-Za-z_.-]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
];
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi;
const NAMED = /\b((?:[a-z]+[_-])*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key)["']?\s*[:=]\s*["']?)[^\s"'&,;(]{8,}/gi;

export function hideSecrets(text: string, known: readonly string[] = []): string {
  let out = text;
  for (const k of known) if (k.length >= 8) out = out.split(k).join(HIDDEN);
  for (const re of WHOLE) out = out.replace(re, HIDDEN);
  return out.replace(BEARER, `$1${HIDDEN}`).replace(NAMED, `$1${HIDDEN}`);
}

/** Whether a key, token or password is anywhere in a value, also in a field that is called so. */
export function holdsSecret(value: unknown, known: readonly string[] = []): boolean {
  if (typeof value === "string") return hideSecrets(value, known) !== value;
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([k, v]) => hideSecrets(k, known) !== k || (typeof v === "string" && v.length >= 6 && SECRET_FIELD.test(k)) || holdsSecret(v, known));
}
const SECRET_FIELD = /(?:^|[_-])(?:password|passwd|passphrase|secret|token|private[_-]?key|api[_-]?key|access[_-]?key)$|[a-z](?:Password|Secret|Token|ApiKey|AccessKey|PrivateKey)$/i;

/** The same for every piece of text inside a value. */
export function hideSecretsIn<T>(value: T, known: readonly string[] = []): T {
  if (typeof value === "string") return hideSecrets(value, known) as T;
  if (Array.isArray(value)) return value.map((v) => hideSecretsIn(v, known)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideSecretsIn(v, known)])) as T;
  }
  return value;
}
