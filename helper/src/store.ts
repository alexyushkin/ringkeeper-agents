// What the helper keeps on this computer: which home it belongs to, its key, the job it holds and anything not sent yet.
// Written to a second file first, then swapped in, so a power cut leaves the old one or the new one, never half of one.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AtChange } from "./changes.ts";
import type { Chosen } from "./chat-ai.ts";
import type { Link } from "./connect.ts";
import type { FinishJob, GiveBack, Job, SaveItem } from "../../home/src/shared/types.ts";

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
export type Unsent = ({ to: "save"; body: SaveItem } | { to: "finish"; body: FinishJob } | { to: "give-back"; body: GiveBack }) & { google?: number };

export interface State {
  /** The jobs it is at, oldest first. */
  jobs: Job[];
  unsent: Unsent[];
  /** The approved change it is making, or whose end the home hasn't heard. */
  change?: AtChange | null;
}

export class InUse extends Error {}

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export class Store {
  readonly folder: string;

  constructor(folder = process.env.RINGKEEPER_AGENTS_DIR || join(homedir(), ".ringkeeper-agents")) {
    this.folder = folder;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
  }

  settings(): Settings | null {
    const s = this.read<Settings & { ai?: string }>("settings.json");
    if (!s) return null;
    // Written when a computer had one AI and did one job at a time.
    const { ai, ...rest } = s;
    return { ...rest, ais: s.ais ?? [ai!], atOnce: s.atOnce ?? AT_ONCE };
  }

  saveSettings(s: Settings): void {
    this.write("settings.json", s);
  }

  forgetHome(): void {
    rmSync(join(this.folder, "settings.json"), { force: true });
  }

  state(): State {
    const s = this.read<Partial<State> & { job?: Job | null }>("state.json");
    return { jobs: s?.jobs ?? (s?.job ? [s.job] : []), unsent: s?.unsent ?? [], change: s?.change ?? null };
  }

  saveState(s: State): void {
    this.write("state.json", s);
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
        writeSync(f, String(process.pid));
        closeSync(f);
        return () => rmSync(file, { force: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST" || attempt > 2) throw e;
        const pid = Number(readFileSync(file, "utf8"));
        if (pid && running(pid)) throw new InUse(`The helper is already running on this computer. If it isn't, delete ${file} and start it again.`);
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
    const file = join(this.folder, name);
    const f = openSync(`${file}.new`, "w", 0o600);
    writeSync(f, JSON.stringify(value));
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
