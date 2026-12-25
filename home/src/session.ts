// Adapted from alexyushkin/ringkeeper-board, cloud/src/session.ts at 042d0f8c53c02d6650a9813e4e2033ec42a38d63.
// Changed: one user only, a password check that also runs outside Cloudflare, and new names.
//
// Signing in: a cookie signed with a key made from the home's password, so changing the password signs every
// browser out.

export const COOKIE = "__Host-agents";
const DAYS = 30;
const enc = new TextEncoder();

async function key(password: string): Promise<Awaited<ReturnType<typeof crypto.subtle.importKey>>> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`ringkeeper-agents-session:${password}`));
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

export function randomHex(bytes: number): string {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
}

export async function makeSession(password: string, now: number): Promise<string> {
  const until = String(now + DAYS * 86_400_000);
  return `${until}.${hex(await crypto.subtle.sign("HMAC", await key(password), enc.encode(until)))}`;
}

export async function validSession(value: string | null, password: string, now: number): Promise<boolean> {
  const m = /^(\d{1,16})\.([0-9a-f]{64})$/.exec(value ?? "");
  if (!m || Number(m[1]) < now) return false;
  const sig = Uint8Array.from(m[2].match(/../g)!, (b) => parseInt(b, 16));
  return crypto.subtle.verify("HMAC", await key(password), sig, enc.encode(m[1]));
}

/** A hash that holds only with this password, so a new password also ends what was let in with the old one. */
export async function keyed(password: string, text: string): Promise<string> {
  return hex(await crypto.subtle.sign("HMAC", await key(password), enc.encode(`claude:${text}`)));
}

/** Compares hashes, in the same time whatever was typed. */
export async function samePassword(typed: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(typed), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function cookieValue(request: Request): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return null;
}

export const setCookie = (value: string) => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}`;
export const clearCookie = () => `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;

/** A change must come from the home's own pages, not from another site the user has open. */
export function sameOrigin(request: Request): boolean {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("Origin");
  return !!origin && origin === new URL(request.url).origin;
}
