// Locks a key or a private link the user gave the home. The home's own storage only has it locked. What opens it is in
// another store without a history, so a copy of the storage alone opens nothing.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { KeyStore } from "./google.ts";
import { Problem } from "./shared/check.ts";

export const NOWHERE = "The home has nowhere to keep what locks this: in Cloudflare it needs a KV namespace with the binding KEYS.";

/** Locks a text. What it gives back can be kept in the home's storage. */
export async function seal(store: KeyStore | undefined, kind: string, text: string): Promise<string> {
  if (!store) throw new Problem(NOWHERE);
  const name = `${kind}-${randomBytes(12).toString("hex")}`, lock = randomBytes(32), nonce = randomBytes(12);
  await store.put(name, lock.toString("base64"));
  const c = createCipheriv("aes-256-gcm", lock, nonce);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return `${name}:${Buffer.concat([nonce, c.getAuthTag(), body]).toString("base64")}`;
}

export async function unseal(store: KeyStore | undefined, sealed: string): Promise<string | null> {
  const [name, data] = sealed.split(":");
  const lock = await store?.get(name);
  if (!lock) return null;
  const all = Buffer.from(data, "base64");
  const d = createDecipheriv("aes-256-gcm", Buffer.from(lock, "base64"), all.subarray(0, 12)).setAuthTag(all.subarray(12, 28));
  return Buffer.concat([d.update(all.subarray(28)), d.final()]).toString("utf8");
}

export async function unsealable(store: KeyStore | undefined, sealed: string | null): Promise<void> {
  try {
    if (sealed) await store?.delete(sealed.split(":")[0]);
  } catch {
    // The locked text is gone from the home already, so what is left there opens nothing.
  }
}
