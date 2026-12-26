// Counts on this computer what a key has spent, for vendors that can't stop the spending themselves. Written down before
// every question, so a helper that is cut off never forgets one.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hold, nothingSpent, settle } from "../../home/src/shared/spend.ts";
import type { Purse, Spent } from "../../home/src/shared/spend.ts";
import { writeSafely } from "./store.ts";

const fileIn = (folder: string) => join(folder, "spent.json");
/** This start of the helper. Only one uses the folder at a time, so what another start set aside is over. */
const START = randomUUID();

const whole = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
function isSpent(v: unknown): v is Spent {
  const s = v as Spent | null | undefined;
  return !!s && whole(s.limit) && whole(s.dollars) && whole(s.unknown?.questions) && whole(s.unknown?.dollars) && !!s.held && Object.values(s.held).every(whole);
}

function all(folder: string): Record<string, unknown> | null {
  let text: string;
  try {
    text = readFileSync(fileIn(folder), "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? {} : null;
  }
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** What this AI's key has spent. null: it has no limit yet, or it can't be read. */
export function spentBy(folder: string, ai: string): Spent | null {
  const s = all(folder)?.[ai];
  if (!isSpent(s)) return null;
  return Object.keys(s.held).filter((name) => !name.startsWith(START)).reduce((x, name) => settle(x, name, undefined), s);
}

/** The user chose a limit. The count starts again with it. */
export function setLimit(folder: string, ai: string, limit: number): void {
  writeSafely(fileIn(folder), { ...all(folder), [ai]: nothingSpent(limit) });
}

/** The AI isn't used here any more. The next time, the user chooses a limit again. */
export function forgetSpent(folder: string, ai: string): void {
  const { [ai]: _, ...others } = all(folder) ?? {};
  writeSafely(fileIn(folder), others);
}

export function purse(folder: string, ai: string): Purse {
  const save = (s: Spent) => writeSafely(fileIn(folder), { ...all(folder), [ai]: s });
  return {
    hold(most) {
      const s = spentBy(folder, ai);
      if (!s) return "lost";
      const name = `${START} ${randomUUID()}`, next = hold(s, name, most);
      if (typeof next !== "object") return next;
      save(next);
      return { name };
    },
    settle(name, cost) {
      const s = spentBy(folder, ai);
      if (s) save(settle(s, name, cost));
    },
  };
}
