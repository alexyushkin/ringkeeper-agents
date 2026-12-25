// Keeps the helper running: starts it as a program of its own, hands it its keys, and starts it again if it stops by itself.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import type { Ask, FromDesk, Now, ToDesk } from "../../helper/src/desk.ts";
import type { Keys } from "./keys.ts";

export interface KeeperParts {
  /** The Node that comes with the app. */
  node: string;
  /** helper/src/desk.ts */
  desk: string;
  folder: string;
  /** What starts the app again, should it be gone. */
  comeBack: string[];
  keys: Keys;
  env?: NodeJS.ProcessEnv;
  onNow: () => void;
  onLine: (line: string, at: number) => void;
  /** The user wants the helper on or off, also after the next start. */
  onWanted: (on: boolean) => void;
  /** How long to wait before starting it again, and after how long a fault is forgotten. */
  wait?: { first: number; most: number; calm: number };
}

export class Keeper {
  now: Now | null = null;
  wanted: boolean;
  /** How often in a row it stopped before it said anything. */
  failed = 0;
  private readonly parts: KeeperParts;
  private child: ChildProcess | null = null;
  private count = 0;
  private readonly asked = new Map<number, { done: (v: unknown) => void; no: (e: Error) => void }>();
  private ending = false;
  private wait: number;
  private readonly times: { first: number; most: number; calm: number };
  private timer: NodeJS.Timeout | undefined;

  constructor(parts: KeeperParts, wanted: boolean) {
    this.parts = parts;
    this.wanted = wanted;
    this.times = parts.wait ?? { first: 1_000, most: 60_000, calm: 5 * 60_000 };
    this.wait = this.times.first;
  }

  get up(): boolean {
    return !!this.child;
  }

  async start(): Promise<void> {
    clearTimeout(this.timer);
    if (this.child || this.ending) return;
    const { node, desk, folder, comeBack, env } = this.parts;
    const child = spawn(node, [desk, folder, ...comeBack], { stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
      // On its own feet: else Windows ends it together with a crashed app, and nobody brings the app back.
      detached: true, env: env ?? process.env });
    this.child = child;
    const begun = Date.now();
    let over = false;
    const gone = () => {
      if (over) return;
      over = true;
      this.child = null;
      if (!this.now) this.failed++;
      this.now = null;
      for (const a of this.asked.values()) a.no(new Error("The helper stopped. It starts again by itself in a moment."));
      this.asked.clear();
      if (this.ending) return;
      this.parts.onLine("The helper stopped by itself. It starts again in a moment.", Date.now());
      this.parts.onNow();
      if (Date.now() - begun > this.times.calm) this.wait = this.times.first;
      this.timer = setTimeout(() => void this.start(), this.wait);
      this.wait = Math.min(this.wait * 2, this.times.most);
    };
    child.on("error", gone);
    child.on("exit", gone);
    child.on("message", (m) => void this.hear(m as FromDesk));
    const keys = await this.parts.keys.open();
    await this.ask({ do: "open", keys }).catch(() => {});
    if (this.wanted) await this.ask({ do: "start" }).catch(() => {});
  }

  private async hear(m: FromDesk): Promise<void> {
    if ("now" in m) {
      this.now = m.now;
      this.failed = 0;
      return this.parts.onNow();
    }
    if ("line" in m) return this.parts.onLine(m.line, m.at);
    if ("keep" in m) {
      let problem: string | undefined;
      try {
        await this.parts.keys.keep(m.keys);
      } catch {
        problem = "This computer's own key store didn't take the key, so nothing was changed. Unlock it, or sign in to this computer again, and try once more.";
      }
      return this.tell({ kept: m.keep, ...(problem ? { problem } : {}) });
    }
    const a = this.asked.get(m.answer);
    this.asked.delete(m.answer);
    if (m.problem) a?.no(new Error(m.problem));
    else a?.done(m.value);
  }

  private tell(m: ToDesk): void {
    if (this.child?.connected) this.child.send(m, () => {});
  }

  /** What the user asked for in the window or the tray. */
  async do(what: Ask): Promise<unknown> {
    const on = what.do === "start" || what.do === "add" ? true : what.do === "stop" || what.do === "leave" ? false : null;
    // Off counts at once. On only once it worked.
    if (on === false) this.want(false);
    const v = await this.ask(what);
    if (on) this.want(true);
    return v;
  }

  private want(on: boolean): void {
    if (this.wanted === on) return;
    this.wanted = on;
    this.parts.onWanted(on);
  }

  private ask(what: Ask): Promise<unknown> {
    if (!this.child) return Promise.reject(new Error("The helper is starting. Try again in a moment."));
    const n = ++this.count;
    return new Promise((done, no) => {
      this.asked.set(n, { done, no });
      this.tell({ ask: n, what });
    });
  }

  /** Lets the helper finish what it is writing and stop its AIs. */
  async quit(most = 40_000): Promise<void> {
    this.ending = true;
    clearTimeout(this.timer);
    const child = this.child;
    if (!child) return;
    const gone = new Promise<void>((r) => child.on("exit", () => r()));
    this.tell({ ask: ++this.count, what: { do: "end" } });
    const late = setTimeout(() => child.kill(), most);
    await gone;
    clearTimeout(late);
  }
}
