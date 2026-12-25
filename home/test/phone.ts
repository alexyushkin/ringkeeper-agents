// A made-up phone, and the browser maker's place that takes its alerts. It opens them with Node's own crypto, written
// apart from the home's code, as a browser would.
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";

export interface Got {
  title: string;
  body: string;
  to: string;
  tag: string;
}

export class Phone {
  private readonly pair = createECDH("prime256v1");
  private readonly secret = randomBytes(16);
  readonly address: string;
  readonly got: Got[] = [];
  readonly passes: string[] = [];
  /** What the place answers instead of 201, or null for no answer at all. */
  answer: { status: number; headers?: Record<string, string> } | null = { status: 201 };

  constructor(address: string) {
    this.address = address;
    this.pair.generateKeys();
  }

  /** What the browser gives the page. */
  subscription = () => ({ endpoint: this.address, expirationTime: null, keys: { p256dh: this.pair.getPublicKey("base64url"), auth: this.secret.toString("base64url") } });

  /** What the place does with one request. Throws if a real one would refuse it. */
  take(headers: Headers, body: Uint8Array, homeKey: string, now: number): { status: number; headers?: Record<string, string> } {
    if (!this.answer) throw new Error("No answer.");
    if (this.answer.status !== 201) return this.answer;
    const wrong = (what: string): never => { throw new Error(`The place refuses this: ${what}`); };
    if (!/^\d+$/.test(headers.get("TTL") ?? "")) wrong("TTL");
    if (headers.get("Urgency") !== "high") wrong("Urgency");
    if (!/^[\w-]{1,32}$/.test(headers.get("Topic") ?? "")) wrong("Topic");
    if (headers.get("Content-Encoding") !== "aes128gcm") wrong("Content-Encoding");
    if (body.length > 4096) wrong("size");
    const [, token, key] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(headers.get("Authorization") ?? "") ?? wrong("Authorization");
    if (key !== homeKey) wrong("another home's key");
    const [head, claims, mark] = token.split(".");
    const point = Buffer.from(key, "base64url");
    const known = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } });
    if (!verify("sha256", Buffer.from(`${head}.${claims}`), { key: known, dsaEncoding: "ieee-p1363" }, Buffer.from(mark, "base64url"))) wrong("signature");
    const said = JSON.parse(Buffer.from(claims, "base64url").toString()) as { aud: string; exp: number; sub: string };
    if (said.aud !== new URL(this.address).origin) wrong("aud");
    if (said.exp * 1000 <= now || said.exp * 1000 > now + 24 * 3_600_000) wrong("exp");
    if (!/^(https:\/\/|mailto:|http:\/\/127\.0\.0\.1)/.test(said.sub)) wrong("sub");
    this.passes.push(token);
    this.got.push(JSON.parse(this.open(Buffer.from(body))) as Got);
    return this.answer;
  }

  private open(b: Buffer): string {
    const salt = b.subarray(0, 16), from = b.subarray(21, 21 + b[20]), sealed = b.subarray(21 + b[20]);
    const ours = this.pair.getPublicKey();
    const mix = (secret: Buffer, with_: Buffer, info: Buffer, n: number) => Buffer.from(hkdfSync("sha256", secret, with_, info, n));
    const ikm = mix(this.pair.computeSecret(from), this.secret, Buffer.concat([Buffer.from("WebPush: info\0"), ours, from]), 32);
    const d = createDecipheriv("aes-128-gcm", mix(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16), mix(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12)).setAuthTag(sealed.subarray(-16));
    const text = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
    if (text.at(-1) !== 2) throw new Error("The end isn't marked.");
    return text.subarray(0, -1).toString("utf8");
  }
}
