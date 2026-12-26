// After each update of Claude Code or Codex, looks once whether it still keeps an AI in its job's folder, as locks.ts
// tries it with a made-up AI on this computer. That takes about ten seconds, and nothing of a plan.
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Program } from "./find.ts";
import { cleanEnvironment } from "./program.ts";
import { lookAtSignIn } from "./real-ai.ts";

/** What locks.ts ends with when something got out. Anything else that isn't 0 means that it couldn't tell. */
export const GOT_OUT = 2;
type Result = "held" | "got out" | "not known";
type Seen = Record<string, { version: string; result: Result }>;

const CHECK = fileURLToPath(new URL("./locks.ts", import.meta.url));
const tryIt = (which: string): Promise<Result> => new Promise((done) => {
  execFile(process.execPath, [CHECK, which], { env: cleanEnvironment(process.env), windowsHide: true, timeout: 5 * 60_000, maxBuffer: 20_000_000 }, (e) => done(!e ? "held" : e.code === GOT_OUT ? "got out" : "not known"));
});

const running = new Map<string, Promise<Result>>();

/** The version that lets an AI out of its folder, or null. Only a version that was seen doing it is refused: every answer of
 * the real AI is looked at too, so one this check doesn't understand yet can go on. */
export async function letsOut(which: "claude" | "codex", program: Program | null, folder: string, check = tryIt): Promise<string | null> {
  const { ok, out } = await lookAtSignIn(program, ["--version"], {});
  const version = ok ? /\d+\.\d+\.\d+[\w.-]*/.exec(out)?.[0] : undefined;
  if (!version) return null;
  const file = join(folder, "locks.json"), key = `${which} ${version}`;
  const read = (): Seen => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as Seen;
    } catch {
      return {};
    }
  };
  const was = read()[which];
  if (was?.version === version && was.result) return was.result === "got out" ? version : null;
  if (!running.has(key)) running.set(key, check(which).then((result) => {
    writeFileSync(file, JSON.stringify({ ...read(), [which]: { version, result } }));
    return result;
  }).finally(() => running.delete(key)));
  return (await running.get(key)) === "got out" ? version : null;
}
