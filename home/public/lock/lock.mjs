// Locks a saved home with a password, and opens it again. All of it happens on the user's own device: the home never
// gets the password. AES-256-GCM with a key made from the password by PBKDF2, as OWASP advises:
// https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2

const ROUNDS = 600_000;
export const SHORTEST = 10;
const DAMAGED = "This file is damaged. Choose another copy of it. Nothing was changed.";
const utf8 = new TextEncoder();

/** @param {Uint8Array} b */
function toText(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
/** @param {unknown} s */
function fromText(s) {
  if (typeof s !== "string") throw new Error(DAMAGED);
  try { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); } catch { throw new Error(DAMAGED); }
}

/** The same password typed on a phone and on a computer can be made of different signs, so they are made the same first.
 * @param {string} password @param {Uint8Array} salt @param {number} rounds */
async function keyFrom(password, salt, rounds) {
  const typed = await crypto.subtle.importKey("raw", utf8.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, typed, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/** Each piece knows its place, so none can be left out, swapped or repeated. @param {number} n @param {number} of */
const place = (n, of) => utf8.encode(n + " of " + of);

/** The whole file as text. pieces: the head and every part, each as JSON. @param {string[]} pieces @param {string} password */
export async function lockHome(pieces, password) {
  if (password.trim().length < SHORTEST) throw new Error("Choose a password with at least " + SHORTEST + " letters, numbers or signs.");
  const salt = crypto.getRandomValues(new Uint8Array(16)), key = await keyFrom(password.trim(), salt, ROUNDS), out = [];
  for (const [n, piece] of pieces.entries()) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: place(n, pieces.length) }, key, utf8.encode(piece)));
    out.push(JSON.stringify([toText(iv), toText(data)]));
  }
  return '{"locked":' + JSON.stringify({ how: "AES-256-GCM, PBKDF2-SHA-256", salt: toText(salt), rounds: ROUNDS }) + ',"pieces":[\n' + out.join(",\n") + "\n]}\n";
}

/** What was locked: the head and the parts. @param {any} file The file, already read as JSON. @param {string} password */
export async function openHome(file, password) {
  const { locked, pieces } = file, rounds = locked?.rounds;
  if (!Array.isArray(pieces) || !pieces.length || !Number.isInteger(rounds) || rounds < 1 || rounds > 10_000_000) throw new Error(DAMAGED);
  const key = await keyFrom(password.trim(), fromText(locked.salt), rounds), out = [];
  for (const [n, piece] of pieces.entries()) {
    const [iv, data] = Array.isArray(piece) ? piece.map(fromText) : [];
    if (!iv || !data) throw new Error(DAMAGED);
    let text;
    try {
      text = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: place(n, pieces.length) }, key, data);
    } catch {
      throw new Error(n ? DAMAGED : "This password doesn't open the file. Nothing was changed.");
    }
    out.push(JSON.parse(new TextDecoder().decode(text)));
  }
  return { head: out[0], parts: out.slice(1) };
}
