// Opens the official program's own sign-in, in a window of its own, for a user who doesn't use a terminal. The user signs in
// there and in the browser. The helper only starts it: it sees nothing of the sign-in, and never asks for one.
import { spawn } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE, findClaude } from "./claude.ts";
import { Refused } from "./client.ts";
import { CODEX, findCodex } from "./codex.ts";
import type { Program } from "./find.ts";

const HOW: Record<string, { find: () => Program | null; args: string[] }> = {
  [CLAUDE]: { find: findClaude, args: ["auth", "login"] },
  [CODEX]: { find: findCodex, args: ["login"] },
};

export interface Opening { command: string; args: string[]; asIs?: true; file?: { name: string; text: string } }

/** How to open a window with this program on each system. */
export function signInWindow(ai: string, program: Program, folder: string, platform: NodeJS.Platform = process.platform): Opening {
  const all = [...program, ...HOW[ai].args];
  // Nothing here comes from the network or an AI, but a folder's name can have anything in it.
  if (platform === "win32") {
    if (all.some((a) => /["%]/.test(a))) throw new Refused(`Sign in to ${ai} in a terminal. Its folder has a name that can't be used here.`);
    return { command: "cmd.exe", args: ["/d", "/c", "start", `"Sign in to ${ai}"`, ...all.map((a) => `"${a}"`)], asIs: true };
  }
  if (platform === "darwin") {
    const name = join(folder, "sign-in.command");
    return { command: "/usr/bin/open", args: [name], file: { name, text: `#!/bin/sh\nexec ${all.map((a) => `'${a.replaceAll("'", `'\\''`)}'`).join(" ")}\n` } };
  }
  throw new Refused(`Sign in to ${ai} in a terminal.`);
}

export async function openSignIn(ai: string, folder: string): Promise<void> {
  const how = Object.hasOwn(HOW, ai) ? HOW[ai] : undefined;
  if (!how) throw new Refused(`${ai} has no sign-in here.`);
  const program = how.find();
  if (!program) throw new Refused(`${ai} isn't installed on this computer.`);
  const o = signInWindow(ai, program, folder);
  if (o.file) {
    writeFileSync(o.file.name, o.file.text, { mode: 0o700 });
    chmodSync(o.file.name, 0o700);
  }
  await new Promise<void>((done, no) => {
    const child = spawn(o.command, o.args, { stdio: "ignore", windowsVerbatimArguments: o.asIs });
    child.on("error", () => no(new Refused(`A window for ${ai}'s sign-in couldn't be opened. Sign in to it in a terminal.`)));
    child.on("spawn", done);
  });
}
