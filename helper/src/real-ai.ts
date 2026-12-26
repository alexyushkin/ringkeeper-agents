// What Claude and Codex have in common: looking at the sign-in, noting what was used, and reading when a limit ends.
import { execFile } from "node:child_process";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import type { Answer } from "./ai.ts";
import type { Took } from "../../home/src/shared/types.ts";
import type { Program } from "./find.ts";
import { NotStarted, cleanEnvironment } from "./program.ts";

export interface RealAiParts {
  /** The helper's own folder. */
  settings: string;
  /** null when it isn't installed. */
  program: Program | null;
  /** The version of the program that lets an AI out of its folder, or null (locked.ts). */
  letsOut?: () => Promise<string | null>;
}

type Trouble = Extract<Answer, { status: "trouble" }>;
export const unsafe = (detail: string): Trouble => ({ status: "trouble", what: "unsafe", detail });
export const open = (program: string, version: string) => unsafe(`${program} ${version} let a made-up AI out of its job's folder when the helper tried it, so it isn't used here. Update ${program}, then start the helper again.`);
export const SIGNED_OUT: Trouble = { status: "trouble", what: "signed_out" };

/** Asks the official program about its sign-in. It answers by itself, without asking an AI. The sign-in is never read
 * here, and what the program said is never kept or shown: it can hold an email address or part of a key. */
export function lookAtSignIn(program: Program | null, args: string[], more: Record<string, string>): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((done, failed) => {
    if (!program) return failed(new NotStarted());
    execFile(program[0], [...program.slice(1), ...args], { env: { ...cleanEnvironment(process.env), ...more }, windowsHide: true, timeout: 30_000, maxBuffer: 50_000_000 }, (e, out, err) => {
      if (e && typeof e.code !== "number") failed(e.killed ? e : new NotStarted());
      else done({ ok: !e, out, err });
    });
  });
}

/** One line per question, numbers only, so the user can see what a run took from the plan. */
export function noteUse(settings: string, ai: string, step: string, used: { input?: unknown; cached?: unknown; output?: unknown; cost?: unknown }): Omit<Took, "ms"> {
  const n = (v: unknown) => (typeof v === "number" ? String(v) : "unknown");
  appendFileSync(join(settings, "ai-use.log"), `${new Date().toISOString()} ${ai} ${step} input=${n(used.input)} cached=${n(used.cached)} output=${n(used.output)}${"cost" in used ? ` dollars=${n(used.cost)}` : ""}\n`);
  return Object.fromEntries(Object.entries(used).filter(([, v]) => typeof v === "number"));
}

/** The provider doesn't answer, or is too busy to: not the plan's limit, and not the job's fault either. */
export const BUSY = 5 * 60_000;
export const busy = (ai: string): Answer => ({ status: "limit", what: "down", until: Date.now() + BUSY, message: `${ai} doesn't answer right now.` });
export const noModel = (message: string): Answer => ({ status: "failed", what: "model", message });
export const atLimit = (ai: string, until?: number): Answer => ({ status: "limit", until, message: `${ai} reached its usage limit.` });

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "resets 3pm", "try again at 2:46 PM" or "try again at Dec 27th, 2026 2:46 PM", in this computer's time. */
export function resetTime(said: string, now = Date.now()): number | undefined {
  const m = /(?:try again at|resets(?: at)?)\s+(?:([A-Z][a-z]{2})[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?:,|\s+at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m/i.exec(said);
  if (!m) return undefined;
  const d = new Date(now);
  const month = m[1] ? MONTHS.indexOf(m[1].toLowerCase()) : d.getMonth();
  if (month < 0) return undefined;
  const at = new Date(m[3] ? Number(m[3]) : d.getFullYear(), month, m[2] ? Number(m[2]) : d.getDate(), (Number(m[4]) % 12) + (m[6].toLowerCase() === "p" ? 12 : 0), Number(m[5] ?? 0));
  if (at.getTime() <= now) {
    // Only a time was given, and today's has passed: tomorrow. A date without a year: next year.
    if (!m[1]) at.setDate(at.getDate() + 1);
    else if (!m[3]) at.setFullYear(at.getFullYear() + 1);
  }
  return at.getTime() > now ? at.getTime() : undefined;
}

/** One JSON object per line. Lines that aren't are skipped. */
export function readLines(out: string): Record<string, any>[] {
  return out.split("\n").flatMap((l) => {
    try {
      const v: unknown = JSON.parse(l);
      return v && typeof v === "object" ? [v as Record<string, any>] : [];
    } catch {
      return [];
    }
  });
}
