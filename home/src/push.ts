// Sends an alert to a phone or browser. The home does it by itself: the browser's maker (Apple, Google, Mozilla or
// Microsoft) only passes the message on, sealed so it can't read it, and no account is needed there.
// Written from RFC 8291 (sealing), RFC 8292 (who sends it) and RFC 8030 (sending), and Apple's page on web push.
import type { AlertDue, AlertKey, Outcome } from "./alerts.ts";
import type { Core } from "./core.ts";

const HOUR = 3_600_000;
/** How long the browser's maker keeps an alert for a phone that is off. */
const KEPT_SECONDS = 24 * 3_600;
/** At most a day, by the rules. Apple wants one to be used for at least an hour. */
const PASS_LASTS = 20 * HOUR;

// Cloudflare and Node name these types differently, and this file is checked for both.
type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
type Pair = { publicKey: Key; privateKey: Key };

const utf8 = (s: string) => new TextEncoder().encode(s);
export const to64 = (b: Uint8Array | ArrayBuffer) => Buffer.from(b as Uint8Array).toString("base64url");
export const from64 = (s: string) => new Uint8Array(Buffer.from(s, "base64url"));
const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));

export async function newAlertKey(): Promise<AlertKey> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as Pair;
  return { public: to64((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer), private: (await crypto.subtle.exportKey("jwk", pair.privateKey)) as unknown as Record<string, unknown> };
}

/** Where browsers take alerts. The home never sends one anywhere else, whatever a page says. */
export function knownService(address: string, also = ""): boolean {
  let u: URL;
  try {
    u = new URL(address);
  } catch {
    return false;
  }
  if (address.length > 1_000 || u.username || u.password) return false;
  if (also && u.origin === also) return true;
  if (u.protocol !== "https:" || u.port) return false;
  return u.hostname === "fcm.googleapis.com" || u.hostname === "updates.push.services.mozilla.com" || u.hostname.endsWith(".push.apple.com") || u.hostname.endsWith(".notify.windows.com");
}

async function derive(secret: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** Only the browser that made these keys can open it. pair and salt are new each time, and given only by a test. */
export async function seal(text: string, phone: { key: string; auth: string }, pair?: Pair, salt = crypto.getRandomValues(new Uint8Array(16))): Promise<Uint8Array> {
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const ours = pair ?? ((await crypto.subtle.generateKey(curve, true, ["deriveBits"])) as Pair);
  const from = new Uint8Array((await crypto.subtle.exportKey("raw", ours.publicKey)) as ArrayBuffer);
  const theirs = await crypto.subtle.importKey("raw", from64(phone.key), curve, false, []);
  // Cloudflare's types call it $public. Its name in the standard, and in both programs, is public.
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs } as never, ours.privateKey, 256));
  const secret = await derive(shared, from64(phone.auth), join(utf8("WebPush: info\0"), from64(phone.key), from), 32);
  const key = await crypto.subtle.importKey("raw", await derive(secret, salt, utf8("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await derive(secret, salt, utf8("Content-Encoding: nonce\0"), 12);
  // 2 marks the end of the last and only piece.
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, from.length]), from, body);
}

/** Says to one browser maker that the alert comes from this home. Good for this maker only. */
export async function newPass(key: AlertKey, service: string, home: string, until: number): Promise<string> {
  const part = (v: object) => to64(utf8(JSON.stringify(v)));
  const said = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: service, exp: Math.floor(until / 1000), sub: home })}`;
  const sign = await crypto.subtle.importKey("jwk", key.private as never, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return `${said}.${to64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, sign, utf8(said)))}`;
}

/** What the answer means for this phone. 201 is the only one that says it was taken. */
function outcome(r: Response, now: number): Outcome {
  if (r.status >= 200 && r.status < 300) return "sent";
  if (r.status === 404 || r.status === 410) return "gone";
  if (r.status === 408 || r.status === 429 || r.status >= 500 || (r.status >= 300 && r.status < 400)) {
    const wait = r.headers.get("Retry-After") ?? "";
    const ms = /^\d{1,9}$/.test(wait) ? Number(wait) * 1000 : Date.parse(wait) - now;
    return { again: ms > 0 ? Math.min(ms, 6 * HOUR) : 0 };
  }
  return "refused";
}

/** Sends what is due and tells the home what became of it. Nothing about an address or a key is ever logged. */
export async function sendAlerts(core: Core, due: AlertDue[], now: () => number, send: (address: string, how: RequestInit) => Promise<Response> = (a, h) => fetch(a, h)): Promise<void> {
  const passes = new Map<string, Promise<string>>();
  const pass = (service: string) => {
    let p = passes.get(service);
    if (!p) {
      const kept = core.alertPass(service);
      const until = now() + PASS_LASTS;
      p = kept ? Promise.resolve(kept) : newPass(core.alertKey()!, service, core.alertHome(), until).then((made) => (core.keepAlertPass(service, made, until - HOUR), made));
      passes.set(service, p);
    }
    return p;
  };
  await Promise.all(due.map(async (a) => {
    let became: Outcome = { again: 0 };
    try {
      const body = await seal(JSON.stringify(a.message), a.phone).catch(() => null);
      if (!body) became = "refused";
      else {
        const r = await send(a.phone.address, {
          method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), body,
          headers: { TTL: String(KEPT_SECONDS), Urgency: "high", Topic: a.message.tag, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", Authorization: `vapid t=${await pass(new URL(a.phone.address).origin)}, k=${core.alertKey()!.public}` },
        });
        became = outcome(r, now());
        await r.body?.cancel();
      }
    } catch {
      // No answer. It is tried again: the same alert twice only replaces itself on the phone.
    }
    core.alertSent(a.key, a.phone.id, became);
  }));
  core.alertsTried([...new Set(due.map((a) => a.key))]);
}
