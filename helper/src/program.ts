// Runs an AI's own program: the question goes in, the answer comes out. The program never sees the helper's key,
// and it is stopped with everything it started.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface Ran {
  /** null when it was stopped. */
  code: number | null;
  out: string;
  stopped: "" | "time" | "asked" | "too much";
}

/** The only settings of this computer an AI's program gets. Anything else, such as a key, stays out. */
const PASSED = ["PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT", "COMSPEC", "PATHEXT", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "TZ", "USER", "USERNAME",
  // Where the official programs keep their own data, if the user moved it.
  "CLAUDE_CONFIG_DIR", "CODEX_HOME"];

export function cleanEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== undefined && PASSED.includes(k.toUpperCase()))) as Record<string, string>;
}

/** What the guard answers when the program isn't there. */
export const NOT_STARTED = 127;
/** The program isn't on this computer, or can't be started. */
export class NotStarted extends Error {}
const GUARD = fileURLToPath(new URL("./guard.ts", import.meta.url));

export function stopTree(pid: number): void {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
}

export function runProgram(command: string, args: string[], input: string, folder: string, signal: AbortSignal, { more = {}, minutes = 20, most = 5_000_000, line }: { more?: Record<string, string>; minutes?: number; most?: number; /** Hears each line as soon as it is printed. */ line?: (l: string) => void } = {}): Promise<Ran> {
  return new Promise((done, failed) => {
    let out = "";
    let heard = 0;
    let stopped: Ran["stopped"] = "";
    if (signal.aborted) return done({ code: null, out, stopped: "asked" });
    const child = spawn(process.execPath, [GUARD, command, ...args], {
      cwd: folder, env: { ...cleanEnvironment(process.env), ...more }, windowsHide: true, stdio: ["pipe", "pipe", "ignore", "ipc"],
      // Its own group, so everything it started can be stopped with it.
      detached: process.platform !== "win32",
    });
    const stop = (why: Ran["stopped"]) => {
      if (stopped) return;
      stopped = why;
      if (child.pid) stopTree(child.pid);
    };
    const asked = () => stop("asked");
    const timer = setTimeout(() => stop("time"), minutes * 60_000);
    signal.addEventListener("abort", asked, { once: true });
    const tidy = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", asked);
    };
    child.stdout!.setEncoding("utf8").on("data", (d: string) => {
      out += d;
      if (line) for (let at; (at = out.indexOf("\n", heard)) >= 0; heard = at + 1) line(out.slice(heard, at));
      if (out.length > most) stop("too much");
    });
    child.stdin!.on("error", () => {});
    child.on("error", (e) => {
      tidy();
      failed(e);
    });
    child.on("close", (code) => {
      tidy();
      if (code === NOT_STARTED && !stopped) failed(new NotStarted());
      else done({ code: stopped ? null : code, out, stopped });
    });
    child.stdin!.end(input);
  });
}
