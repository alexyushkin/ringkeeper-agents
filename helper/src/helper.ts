// The helper's loop: ask for a job, do it one result at a time, and send each result as soon as it is finished.
// Everything is written to this computer first and kept until the home confirms it, so a crash or a lost connection
// costs at most the one result being worked on.
import { Problem, readItem, readMove } from "../../home/src/shared/check.ts";
import { hideSecretsIn } from "../../home/src/shared/secrets.ts";
import type { GiveBack, Job } from "../../home/src/shared/types.ts";
import { troubleText } from "../../home/src/shared/trouble.ts";
import { askAi, briefFor } from "./ai.ts";
import type { Ai, Answer } from "./ai.ts";
import { NoAnswer, Refused, Removed } from "./client.ts";
import type { HomeClient } from "./client.ts";
import type { Live } from "./live.ts";
import type { State, Store, Unsent } from "./store.ts";

export interface Timing {
  /** How often to ask for work without the live connection. */
  ask: number;
  /** How often to ask anyway while the live connection is up. */
  askWhenLive: number;
  /** How often to say "still working". It must be well under the home's 5 minutes. */
  alive: number;
  /** The first and longest wait after no answer. */
  retry: [number, number];
}

export const TIMING: Timing = { ask: 60_000, askWhenLive: 10 * 60_000, alive: 2 * 60_000, retry: [2_000, 60_000] };

export interface HelperParts {
  store: Store;
  client: HomeClient;
  ai: Ai;
  /** The helper's own key, so it can be hidden wherever it turns up. */
  key: string;
  say: (line: string) => void;
  live?: (onLook: () => void) => Live;
  timing?: Timing;
}

export class Helper {
  private readonly parts: HelperParts;
  private readonly timing: Timing;
  private readonly state: State;
  private readonly stopping = new AbortController();
  private live: Live | null = null;
  private wake: () => void = () => {};
  /** Set while the AI works, to stop it. */
  private working: AbortController | null = null;
  private looked = false;
  /** Until the home has answered once. */
  private fresh = true;
  /** The job whose folder was kept when the others were removed. */
  private cleared: Job | null | undefined;
  private removed: Removed | null = null;
  private retryAt = 0;
  private retryWait = 0;

  constructor(parts: HelperParts) {
    this.parts = parts;
    this.timing = parts.timing ?? TIMING;
    this.state = parts.store.state();
  }

  stop(): void {
    this.stopping.abort();
    this.parts.client.close();
    this.working?.abort();
    this.wake();
  }

  /** Runs until stop(), or until the home says this computer was removed (then it throws Removed). */
  async run(): Promise<void> {
    this.live = this.parts.live?.(() => this.look()) ?? null;
    try {
      if (this.state.job) {
        this.parts.say(`Carrying on with "${this.state.job.title}".`);
        await this.send();
        await this.stillMine();
      }
      while (!this.stopping.signal.aborted) {
        if (this.removed) throw this.removed;
        await this.turn();
      }
    } finally {
      this.live?.close();
    }
  }

  private async turn(): Promise<void> {
    await this.send();
    const job = this.state.job;
    if (job && job.left.length) return this.step(job);
    if (this.state.unsent.length) return this.sleep(this.retryAt - Date.now());
    if (job) return this.drop();
    this.looked = false;
    let a;
    try {
      a = await this.parts.client.next(this.fresh);
      this.fresh = false;
    } catch (e) {
      return this.noAnswer(e);
    }
    this.answered();
    if (a.status === "job") {
      // The lead's job has one step and saves nothing by itself.
      this.state.job = a.job.kind === "lead" ? { ...a.job, left: [1] } : a.job;
      this.keep();
      const saved = a.job.done.length;
      this.parts.say(`Working on "${a.job.title}"${saved ? `, carrying on after ${saved} finished` : ""}.`);
      // Everything was already saved by the last helper: only the finish is missing.
      if (!this.state.job.left.length) this.queue({ to: "finish", body: this.stamp(this.state.job) });
      return;
    }
    // Told to look while asking: ask again rather than miss it.
    if (this.looked) return;
    const idle = this.live?.up ? this.timing.askWhenLive : this.timing.ask;
    await this.sleep(a.status === "resting" ? Math.min(Math.max(a.until - Date.now(), 1_000), idle) : idle);
  }

  /** One result, or the lead's one turn. */
  private async step(job: Job): Promise<void> {
    const working = new AbortController();
    this.working = working;
    const alive = setInterval(() => void this.stillMine(), this.timing.alive);
    let a: Answer = await askAi(this.parts.ai, briefFor(job), this.parts.store.jobFolder(job), working.signal);
    clearInterval(alive);
    this.working = null;
    // Stopped, or the job moved on: whatever the AI said no longer counts.
    if (working.signal.aborted || this.state.job !== job) return;
    if (a.status === "ok") {
      try {
        const value = hideSecretsIn(a.value, [this.parts.key]);
        if (job.kind === "lead") {
          const move = readMove(value);
          job.left = [];
          return this.queue({ to: "finish", body: { ...this.stamp(job), move } });
        }
        const n = job.left[0];
        const item = readItem(value);
        job.left = job.left.slice(1);
        job.done.push({ ...item, n, member: job.member.name, helper: "", ai: this.parts.ai.name, savedAt: Date.now() });
        job.decisions.push(...item.decisions);
        job.questions.push(...item.questions);
        const list: Unsent[] = [{ to: "save", body: { ...this.stamp(job), n, item } }];
        if (!job.left.length) list.push({ to: "finish", body: this.stamp(job) });
        this.parts.say(`Finished ${n} of ${job.items}.`);
        return this.queue(...list);
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        a = { status: "failed", message: `The AI's answer couldn't be used. ${e.message}` };
      }
    }
    if (a.status === "trouble") {
      const message = `${troubleText(a.what, this.parts.ai.name, "this computer")}, then start the helper again or press Try again in your home.`;
      if (a.detail) this.parts.say(a.detail);
      this.parts.say(message);
      return this.giveBack(job, { why: "trouble", what: a.what, message });
    }
    this.parts.say(a.message);
    this.giveBack(job, a.status === "limit" ? { why: "limit", until: a.until, message: a.message } : { why: "failed", message: a.message });
  }

  private stamp = (job: Job) => ({ job: job.id, handover: job.handover, ai: this.parts.ai.name });

  private giveBack(job: Job, how: Pick<GiveBack, "why" | "what" | "until" | "message">): void {
    this.state.job = null;
    this.queue({ to: "give-back", body: { ...this.stamp(job), ...how } });
  }

  /** Sends what the home hasn't confirmed yet, oldest first. */
  private async send(): Promise<void> {
    while (this.state.unsent.length && Date.now() >= this.retryAt && !this.stopping.signal.aborted) {
      const u = this.state.unsent[0];
      let a;
      try {
        a = await (u.to === "save" ? this.parts.client.save(u.body) : u.to === "finish" ? this.parts.client.finish(u.body) : this.parts.client.giveBack(u.body));
      } catch (e) {
        if (!(e instanceof Refused)) return this.noAnswer(e);
        a = { status: "rejected" as const, message: e.message };
      }
      this.answered();
      if (a.status === "saved" || a.status === "already") {
        // By itself, not "the first": the list can change while the home answers.
        this.state.unsent = this.state.unsent.filter((x) => x !== u);
        this.keep();
      } else if (a.status === "moved") {
        this.movedOn(u.body.job, u.body.handover);
      } else {
        // The home can't use this. The job goes back, unless that is what was refused.
        const job = this.state.job;
        this.parts.say(a.message);
        this.state.unsent = this.state.unsent.filter((x) => x.body.job !== u.body.job);
        if (job && job.id === u.body.job) this.giveBack(job, { why: "failed", message: a.message });
        else this.keep();
      }
    }
  }

  private movedOn(job: number, handover: number): void {
    this.state.unsent = this.state.unsent.filter((x) => x.body.job !== job || x.body.handover !== handover);
    if (this.state.job?.id === job && this.state.job.handover === handover) {
      this.parts.say(`"${this.state.job.title}" moved on or was stopped, so this computer lets it go.`);
      this.state.job = null;
      this.working?.abort();
    }
    this.keep();
  }

  /** Tells the home the work goes on, and hears if it shouldn't. */
  private async stillMine(): Promise<void> {
    const job = this.state.job;
    if (!job) return;
    try {
      if ((await this.parts.client.alive(job.id, job.handover)).status === "moved" && !this.stopping.signal.aborted) this.movedOn(job.id, job.handover);
    } catch (e) {
      // Without an answer the AI carries on. The home decides when the result arrives.
      if (e instanceof Removed) {
        this.removed = e;
        this.working?.abort();
        this.wake();
      }
    }
  }

  private look(): void {
    this.looked = true;
    this.retryAt = 0;
    if (this.working) void this.stillMine();
    else this.wake();
  }

  private noAnswer(e: unknown): Promise<void> | void {
    if (e instanceof Removed) throw e;
    if (!(e instanceof NoAnswer) && !(e instanceof Refused)) throw e;
    if (this.stopping.signal.aborted) return;
    if (!this.retryWait) this.parts.say(`${e.message} Finished work is kept on this computer and sent later.`);
    this.retryWait = Math.min(Math.max(this.retryWait * 2, this.timing.retry[0]), this.timing.retry[1]);
    this.retryAt = Date.now() + this.retryWait;
    // With results still to do, the work goes on without the home.
    if (!this.state.job?.left.length && !this.state.unsent.length) return this.sleep(this.retryWait);
  }

  private answered(): void {
    if (this.retryWait) this.parts.say("Your home answers again.");
    this.retryWait = 0;
    this.retryAt = 0;
  }

  private queue(...list: Unsent[]): void {
    this.state.unsent.push(...list);
    this.keep();
  }

  private drop(): void {
    this.state.job = null;
    this.keep();
  }

  private keep(): void {
    const job = this.state.job;
    if (job !== this.cleared) {
      this.cleared = job;
      this.parts.store.clearJobFolders(job);
    }
    this.parts.store.saveState(this.state);
  }

  private sleep(ms: number): Promise<void> {
    if (this.stopping.signal.aborted || this.removed) return Promise.resolve();
    return new Promise((done) => {
      const t = setTimeout(finish, Math.max(ms, 0));
      const self = this;
      function finish() {
        clearTimeout(t);
        self.wake = () => {};
        done();
      }
      this.wake = finish;
    });
  }
}
