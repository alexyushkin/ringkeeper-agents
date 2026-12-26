// What the helper keeps on this computer: which home it belongs to, its key, the job it holds and anything not sent yet.
// Written to a second file first, then swapped in, so a power cut leaves the old one or the new one, never half of one.
import { spawnSync } from "node:child_process";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { AtChange } from "./changes.ts";
import type { Chosen } from "./chat-ai.ts";
import type { Link } from "./connect.ts";
import { MADE_PART } from "../../home/src/shared/types.ts";
import type { FinishJob, GiveBack, Job, MadePart, SaveItem } from "../../home/src/shared/types.ts";

export interface Settings {
  home: string;
  key: string;
  id: number;
  name: string;
  /** The AIs it may use, by name. */
  ais: string[];
  /** How many jobs it does at the same time. */
  atOnce: number;
  /** Which client in Ringkeeper Connect each of the home's clients is here. Chosen by the user on this computer. */
  links?: Link[];
  /** The model, and the key if it needs one, for each AI that is asked directly. By its name. */
  chosen?: Record<string, Chosen>;
}

export const AT_ONCE = 2;

/** Something the home hasn't confirmed yet. Sent in order, and kept until the home answers, or as long as Google allows. */
export type Unsent = ({ to: "save"; body: SaveItem } | { to: "finish"; body: FinishJob } | { to: "give-back"; body: GiveBack }
  /** A part of a picture. What is in it stays in a file of its own, by this name. */
  | { to: "made"; body: Omit<MadePart, "data">; file: string }) & { google?: number };

export interface State {
  /** The jobs it is at, oldest first. */
  jobs: Job[];
  unsent: Unsent[];
  /** The approved change it is making, or whose end the home hasn't heard. */
  change?: AtChange | null;
}

export class InUse extends Error {}
/** The app keeps the keys of this folder, so only the app can use it. */
export class InApp extends Error {}

/** Keeps keys outside this folder, in the system's own key store. Only the app can do that. */
export interface KeyBox {
  /** What is kept now: the helper's own key under "home", and an AI's under its name. */
  readonly keys: Record<string, string>;
  /** Resolves once they are safely kept. */
  keep(keys: Record<string, string>): Promise<void>;
}
const HOME = "home";
const PICTURES = "pictures";
type Kept = Omit<Settings, "key"> & { key?: string; kept?: true };

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export class Store {
  readonly folder: string;
  private readonly box?: KeyBox;

  constructor(folder = process.env.RINGKEEPER_AGENTS_DIR || join(homedir(), ".ringkeeper-agents"), box?: KeyBox) {
    this.folder = folder;
    this.box = box;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
  }

  settings(): Settings | null {
    const s = this.read<Kept & { ai?: string }>("settings.json");
    if (!s) return null;
    // Written when a computer had one AI and did one job at a time.
    const { ai, kept, ...rest } = s;
    const all = { ...rest, ais: s.ais ?? [ai!], atOnce: s.atOnce ?? AT_ONCE };
    if (!kept) return all as Settings;
    if (!this.box) throw new InApp("The Ringkeeper Agents app looks after the helper on this computer. Open the app instead.");
    const { [HOME]: key, ...others } = this.box.keys;
    if (!key) return null;
    const chosen = Object.fromEntries(Object.entries(s.chosen ?? {}).map(([name, c]) => [name, others[name] ? { ...c, key: others[name] } : c]));
    return { ...all, key, ...(s.chosen ? { chosen } : {}) };
  }

  /** The keys of this folder are gone from the system's own store, for example because its files came from another computer. */
  keysLost(): boolean {
    return !!this.box && !this.box.keys[HOME] && this.read<Kept>("settings.json")?.kept === true;
  }

  /** Written by the command line, with the keys in it. The app moves them into the system's own store. */
  hasKeysInside(): boolean {
    const s = this.read<Kept>("settings.json");
    return !!s && !s.kept;
  }

  /** The keys are safe before the rest is written, so there is never a computer that is added but has lost its key. */
  async saveSettings(s: Settings): Promise<void> {
    if (!this.box) return this.write("settings.json", s);
    const { key, ...rest } = s;
    const keys: Record<string, string> = { [HOME]: key };
    const chosen = Object.fromEntries(Object.entries(s.chosen ?? {}).map(([name, { key, ...c }]) => {
      if (key) keys[name] = key;
      return [name, c];
    }));
    await this.box.keep(keys);
    this.write("settings.json", { ...rest, ...(s.chosen ? { chosen } : {}), kept: true } satisfies Kept);
  }

  async forgetHome(): Promise<void> {
    rmSync(join(this.folder, "settings.json"), { force: true });
    await this.box?.keep({});
  }

  state(): State {
    const s = this.read<Partial<State> & { job?: Job | null }>("state.json");
    return { jobs: s?.jobs ?? (s?.job ? [s.job] : []), unsent: s?.unsent ?? [], change: s?.change ?? null };
  }

  saveState(s: State): void {
    this.write("state.json", s);
    this.clearPictures(s);
  }

  /** A picture the home doesn't have yet. It is safe here before anything says that it is made. */
  keepPicture(job: Job, n: number, picture: Buffer): { file: string; parts: number } {
    const file = `${folderName(job)}-${n}.png`;
    mkdirSync(join(this.folder, PICTURES), { recursive: true, mode: 0o700 });
    writeSafely(join(this.folder, PICTURES, file), picture);
    return { file, parts: Math.ceil(picture.length / MADE_PART) };
  }

  /** One part of it, counted from 1. Null if it isn't there any more. */
  picturePart(file: string, part: number): string | null {
    let f: number;
    try {
      f = openSync(join(this.folder, PICTURES, basename(file)), "r");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
    try {
      const bytes = Buffer.alloc(MADE_PART);
      return bytes.subarray(0, readSync(f, bytes, 0, MADE_PART, (part - 1) * MADE_PART)).toString("base64") || null;
    } finally {
      closeSync(f);
    }
  }

  /** Removes every picture that nothing unsent needs: the home has it, or the job is no longer here. */
  private clearPictures(s: State): void {
    let all: string[];
    try {
      all = readdirSync(join(this.folder, PICTURES));
    } catch {
      return;
    }
    const kept = new Set(s.unsent.map((u) => (u.to === "made" ? u.file : "")));
    for (const name of all) {
      if (kept.has(name)) continue;
      try {
        rmSync(join(this.folder, PICTURES, name), { force: true });
      } catch {
        // Held for a moment, such as by a virus scanner. Tried again the next time.
      }
    }
  }

  /** Takes out jobs that hold something from Google and what is unsent of them: those whose time is over, or all. */
  dropGoogle(s: State, which: (until: number, job?: Job) => boolean): Job[] {
    const over = s.jobs.filter((j) => j.google && which(j.google, j));
    s.jobs = s.jobs.filter((j) => !over.includes(j));
    s.unsent = s.unsent.filter((u) => !over.some((j) => j.id === u.body.job) && !(u.google && which(u.google)));
    // That a change was made has to be told. What the tool answered doesn't.
    if (s.change?.google && which(s.change.google) && s.change.ending) s.change.ending.said = "";
    return over;
  }

  /** The same while no helper is running: after this computer was removed, or its client was unlinked. */
  forgetGoogle(client?: number): void {
    const s = this.state();
    this.dropGoogle(s, (_, job) => client === undefined || job?.clientId === client);
    this.saveState(s);
    this.clearJobFolders(s.jobs);
  }

  /** The folder an AI works in: one per job, so nothing of another job or team is in it. */
  jobFolder(job: Job): string {
    const folder = join(this.folder, "jobs", folderName(job));
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    return folder;
  }

  /** Removes the folders of every other job. What was finished is in the home. */
  clearJobFolders(keep: Job[]): void {
    const jobs = join(this.folder, "jobs");
    mkdirSync(jobs, { recursive: true, mode: 0o700 });
    const kept = new Set(keep.map(folderName));
    for (const name of readdirSync(jobs)) {
      if (kept.has(name)) continue;
      try {
        rmSync(join(jobs, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Still held by a program that is ending. Tried again at the next job.
      }
    }
  }

  /** Lets only one helper use this folder at a time. Returns the function that lets go. */
  lock(): () => void {
    const file = join(this.folder, "helper.lock");
    for (let attempt = 0; ; attempt++) {
      try {
        const f = openSync(file, "wx", 0o600);
        writeSync(f, `${process.pid} ${basename(process.execPath)}`);
        closeSync(f);
        return () => rmSync(file, { force: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST" || attempt > 2) throw e;
        const [pid, ...program] = readFileSync(file, "utf8").split(" ");
        if (Number(pid) && running(Number(pid)) && sameProgram(Number(pid), program.join(" "))) throw new InUse(`The helper is already running on this computer. If it isn't, delete ${file} and start it again.`);
        // Left behind by a helper that was cut off.
        rmSync(file, { force: true });
      }
    }
  }

  private read<T>(name: string): T | null {
    let text: string;
    try {
      text = readFileSync(join(this.folder, name), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
    return JSON.parse(text) as T;
  }

  private write(name: string, value: unknown): void {
    writeSafely(join(this.folder, name), value);
  }
}

/** To a second file first, then swapped in. */
export function writeSafely(file: string, value: unknown): void {
  const f = openSync(`${file}.new`, "w", 0o600);
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
  for (let at = 0; at < bytes.length;) at += writeSync(f, bytes, at);
  fsyncSync(f);
  closeSync(f);
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(`${file}.new`, file);
      return;
    } catch (e) {
      // On Windows a virus scanner can hold the file for a moment.
      if (attempt >= 20 || !["EPERM", "EBUSY", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      pause(25);
    }
  }
}

export const folderName = (job: Job) => `${job.id}-${job.handover}`;

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** After the computer was cut off, another program can have the number the helper had. Without this it would keep the helper
 * from ever starting again. When it can't be told, it counts as the helper. */
function sameProgram(pid: number, program: string): boolean {
  if (!program) return true;
  const r = process.platform === "win32"
    ? spawnSync("tasklist", ["/fi", `PID eq ${pid}`, "/fo", "csv", "/nh"], { windowsHide: true, encoding: "utf8" })
    // How it was started. Its short name says nothing: on Linux every Node calls itself "MainThread".
    : spawnSync("ps", ["-p", String(pid), "-o", "args="], { encoding: "utf8" });
  const said = r.status === 0 ? r.stdout.trim().toLowerCase() : "";
  return !said || said.includes(program.toLowerCase());
}
