// Speech to text for "What should the team do?". The page sends a short recording, the user's own Cloudflare account turns it
// into text, and nothing of the sound is kept. The text goes back into the box. It is never a request by itself.
import { Problem } from "./shared/check.ts";

export const HEARS_WITH = "@cf/openai/whisper-large-v3-turbo";
export const MOST_SECONDS = 120;
/** Cloudflare gives an account about 214 minutes a day for free, for everything in it. This takes a small part of that. */
export const A_DAY = 30 * 60;
const RATE = 16_000, HEAD = 44, A_SECOND = RATE * 2;
/** The longest recording as base64, with some room. */
export const MAX_SOUND = Math.ceil(((MOST_SECONDS + 1) * A_SECOND + HEAD) / 3) * 4;

/** What does the work: Cloudflare, or a test. sound is a WAV file in base64. */
export type Hear = (sound: string) => Promise<{ text?: unknown }>;

/** How long a recording is. Only the one kind the page makes is taken: WAV, one channel, 16,000 times 16 bits a second. So its
 * size says its length, whatever it claims. */
export function secondsOf(sound: string): number {
  const bad = () => new Problem("That recording isn't readable. Try again.");
  if (sound.length > MAX_SOUND) throw new Problem(`That's too long. Speak for at most ${MOST_SECONDS / 60} minutes at a time.`);
  let head: DataView;
  try {
    head = new DataView(Uint8Array.from(atob(sound.slice(0, 60)), (c) => c.charCodeAt(0)).buffer);
  } catch {
    throw bad();
  }
  if (head.byteLength < HEAD) throw bad();
  const word = (at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => head.getUint8(at + i)));
  if (word(0) !== "RIFF" || word(8) !== "WAVE" || word(36) !== "data" || head.getUint16(20, true) !== 1 || head.getUint16(22, true) !== 1 || head.getUint32(24, true) !== RATE || head.getUint16(34, true) !== 16) throw bad();
  const seconds = ((sound.length * 3) / 4 - (/=*$/.exec(sound.slice(-2))![0].length) - HEAD) / A_SECOND;
  if (seconds < 0.3) throw new Problem("That was too short. Press the microphone, talk, then press the square.");
  return seconds;
}

/** used: writes down how long it was, and says no when the day's part is used up. */
export async function hear(sound: string, how: Hear | undefined, used: (seconds: number) => Promise<unknown>): Promise<{ text: string }> {
  if (!how) throw new Problem("Your home can't turn speech into text. Update it, or type.");
  await used(secondsOf(sound));
  let said: { text?: unknown };
  try {
    said = await how(sound);
  } catch (e) {
    if (/neuron|allocation|\b(?:3036|4006)\b/i.test(String(e))) throw new Problem("Your Cloudflare account has used up what it gives for free today. It starts again at midnight UTC. Until then, type, or use the microphone on your keyboard.");
    throw new Problem("Turning it into text didn't work. Try again, or type.");
  }
  const text = typeof said?.text === "string" ? said.text.replace(/\s+/g, " ").trim() : "";
  if (!text) throw new Problem("Nothing was heard. Check the microphone and try again.");
  return { text };
}
