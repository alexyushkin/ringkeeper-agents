import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RunPage } from "../../home/src/core.ts";
import { startLocalHome } from "../../home/test/local-home.ts";
import type { Ai, Practice } from "../src/ai.ts";
import { practiceAi } from "../src/ai.ts";
import { HomeClient } from "../src/client.ts";
import { invent } from "../src/invent.ts";
import { Helper } from "../src/helper.ts";
import type { HelperParts, Timing } from "../src/helper.ts";
import { Store } from "../src/store.ts";
import type { Settings } from "../src/store.ts";

export const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
export const FAST: Timing = { ask: 40, askWhenLive: 40, alive: 60, retry: [20, 60], connect: [200, 60] };

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for something to be true. The limit is generous: a busy computer is not a failure. */
export async function until<T>(what: string, look: () => T | Promise<T>, seconds = 60): Promise<NonNullable<T>> {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const v = await look();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Waited ${seconds} seconds for: ${what}`);
    await sleep(25);
  }
}

export const newFolder = () => mkdtempSync(join(tmpdir(), "agents-helper-"));
/** Windows can hold a folder for a while after the program in it ended. It is a temporary one, so then it stays. */
export const removeFolder = (f: string) => rm(f, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {});
/** Every file in a folder and below, names and contents. One that is just being replaced is read again. */
export function everything(folder: string, tries = 50): string {
  try {
    return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.name}\n${readFileSync(join(f.parentPath, f.name), "utf8")}`).join("\n");
  } catch (e) {
    if (!tries) throw e;
    return everything(folder, tries - 1);
  }
}
export const setPractice = (folder: string, p: Practice) => writeFileSync(join(folder, "practice.json"), JSON.stringify(p));
/** Which steps the AI was asked to do, in order. */
export const asked = (folder: string) => (existsSync(join(folder, "practice.log")) ? readFileSync(join(folder, "practice.log"), "utf8").trim().split("\n") : []);

/** A made-up AI inside the test, for tests that aren't about programs: they can take half a second to start each.
 * It answers the same, and leaves the same files behind. */
export function quickAi(which: "one" | "two", slow = 5): Ai {
  return {
    name: `Practice AI ${which}`,
    async ask(brief, folder, signal) {
      const found = readdirSync(folder);
      writeFileSync(join(folder, `${brief.kind}-${brief.n}.txt`), JSON.stringify(brief));
      await new Promise<void>((done) => {
        const t = setTimeout(done, slow);
        signal.addEventListener("abort", () => (clearTimeout(t), done()), { once: true });
      });
      return { status: "ok", value: invent(which, brief, found) };
    },
  };
}

type LocalHome = Awaited<ReturnType<typeof startLocalHome>>;

export class World {
  home!: LocalHome;
  private folders: string[] = [];
  private helpers: { helper: Helper; done: Promise<unknown> }[] = [];
  readonly processes: ChildProcess[] = [];

  async open(hold?: number, reviewer = false): Promise<this> {
    this.home = await startLocalHome(hold, reviewer);
    return this;
  }

  folder(): string {
    const f = newFolder();
    this.folders.push(f);
    return f;
  }

  code(name: string): string {
    // The same as the home does for a real code, without the page.
    const code = name.toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(8, "Z").slice(0, 8);
    return code;
  }

  async pair(name: string, which: "one" | "two", practice: Practice = {}, ais = [`Practice AI ${which}`]): Promise<{ folder: string; settings: Settings }> {
    const { createHash } = await import("node:crypto");
    const code = this.code(name);
    this.home.core.addPairing(createHash("sha256").update(code).digest("hex"));
    const folder = this.folder();
    setPractice(folder, practice);
    const settings = await HomeClient.pair(this.home.url, code, name, ais);
    const store = new Store(folder);
    store.saveSettings(settings);
    return { folder, settings };
  }

  /** Starts a helper inside this test. */
  start(folder: string, which: "one" | "two", ais: Ai[] = [practiceAi(which, folder)], atOnce = 1, more: Partial<HelperParts> = {}): { helper: Helper; done: Promise<unknown>; lines: string[] } {
    const store = new Store(folder);
    const settings = store.settings()!;
    const lines: string[] = [];
    const helper = new Helper({ store, client: new HomeClient(settings), key: settings.key, ais, atOnce, say: (l) => lines.push(l), timing: FAST, ...more });
    const done = helper.run().catch((e: unknown) => e);
    this.helpers.push({ helper, done });
    return { helper, done, lines };
  }

  ask(items = 10): number {
    return this.home.core.ask(1, `Find ${items} suppliers for a made-up bakery`, `once-${Math.random().toString(36).slice(2)}-x`).id;
  }

  page(run: number): RunPage {
    return this.home.core.runPage(run)!;
  }

  async close(): Promise<void> {
    for (const p of this.processes) p.kill("SIGKILL");
    for (const h of this.helpers) h.helper.stop();
    await Promise.all(this.helpers.map((h) => h.done));
    await this.home?.stop();
    await Promise.all(this.folders.map(removeFolder));
  }
}

/** Runs the helper as its own program, as a user does. */
/** The helper as its own program. It never sees the Ringkeeper Connect of whoever runs the tests: only a folder a test gives. */
export function runHelper(args: string[], connect = join(tmpdir(), "no-connect-here"), env: Record<string, string> = {}, typed?: string): { child: ChildProcess; out: () => string; ended: Promise<number | null> } {
  const child = spawn(process.execPath, [MAIN, ...args], { stdio: [typed === undefined ? "ignore" : "pipe", "pipe", "pipe"], windowsHide: true, env: { ...process.env, ...env, RINGKEEPER_DATA_DIR: connect } });
  child.stdin?.on("error", () => {}).end(typed);
  let out = "";
  child.stdout!.setEncoding("utf8").on("data", (d: string) => (out += d));
  child.stderr!.setEncoding("utf8").on("data", (d: string) => (out += d));
  return { child, out: () => out, ended: new Promise((r) => child.on("close", (c) => r(c))) };
}
