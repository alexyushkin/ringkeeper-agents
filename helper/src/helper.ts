// The helper's loop: ask for jobs, do each one result at a time, and send each result as soon as it is finished.
// It can be at several jobs at the same time, all of one team, each in its own folder with its own AI program.
// Everything is written to this computer first and kept until the home confirms it, so a crash or a lost connection
// costs at most the one result being worked on.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Problem, keepSources, readItem, readMove, readVerdicts } from "../../home/src/shared/check.ts";
import { NEVER_GOOGLE, OWN_ONLY, PAINTER } from "../../home/src/shared/models.ts";
import type { Model } from "../../home/src/shared/models.ts";
import { rowsTool } from "../../home/src/shared/rows.ts";
import { hideSecretsIn } from "../../home/src/shared/secrets.ts";
import { EVENT_TITLE, UNUSABLE, WEB } from "../../home/src/shared/types.ts";
import type { GiveBack, Job, Proposal, SaveAnswer, Took, UsedAction } from "../../home/src/shared/types.ts";
import { troubleText } from "../../home/src/shared/trouble.ts";
import { askAi, briefFor, madeFor, pictureFile } from "./ai.ts";
import type { Ai, Answer } from "./ai.ts";
import { Maker, askingFor } from "./changes.ts";
import { proposed } from "../../home/src/shared/question.ts";
import { NoAnswer, Refused, Removed } from "./client.ts";
import type { HomeClient } from "./client.ts";
import { NoTools } from "./connect.ts";
import type { Connect } from "./connect.ts";
import type { Live } from "./live.ts";
import { folderName } from "./store.ts";
import type { State, Store, Unsent } from "./store.ts";
import { SERVICE, ToolSays, fewer, toolsFor } from "./tools.ts";
import { Web, readsWeb } from "./web.ts";
import type { Reach } from "./web.ts";
import type { Note, Tool } from "./tools.ts";

export interface Timing {
  /** How often to ask for work without the live connection. */
  ask: number;
  /** How often to ask anyway while the live connection is up. */
  askWhenLive: number;
  /** How often to say "still working". It must be well under the home's 5 minutes. */
  alive: number;
  /** The first and longest wait after no answer. */
  retry: [number, number];
  /** How often to look what Ringkeeper Connect has: normally, and while something is wrong there. */
  connect: [number, number];
}

export const TIMING: Timing = { ask: 60_000, askWhenLive: 10 * 60_000, alive: 2 * 60_000, retry: [2_000, 60_000], connect: [60 * 60_000, 60_000] };

/** A new model, or one the user got for Ollama, shows up in the home within this time. */
const MODELS_AGAIN = 6 * 60 * 60_000;

/** How long a helper that is being stopped waits for the home. */
const HAND_BACK = 4_000;

export interface HelperParts {
  store: Store;
  client: HomeClient;
  ais: Ai[];
  /** The tools this computer has. A job gets only those on its own list. */
  tools?: Tool[];
  /** The clients' tools, through Ringkeeper Connect. */
  connect?: Pick<Connect, "toolsFor" | "report" | "hide" | "change">;
  /** How the web is reached, for tests. */
  reach?: Reach;
  /** How many jobs at the same time. */
  atOnce?: number;
  /** The helper's own key, so it can be hidden wherever it turns up. */
  key: string;
  /** The user's own keys for AIs, for the same reason. */
  keys?: string[];
  say: (line: string) => void;
  live?: (onLook: () => void) => Live;
  timing?: Timing;
}

/** What a job is called in this window. A title can say what was found in Google, and a window can be kept as a log. */
const what = (a: { what?: GiveBack["what"] }) => (a.what ? { what: a.what } : {});
const titled = (job: Job) => (job.google ? "a job that may read from Google" : `"${job.title}"`);

export class Helper {
  private readonly parts: HelperParts;
  private readonly timing: Timing;
  private readonly state: State;
  private readonly stopping = new AbortController();
  private live: Live | null = null;
  private wake: () => void = () => {};
  /** Something happened since the turn began, so it goes round again instead of sleeping. */
  private poked = false;
  /** The jobs an AI is working on right now, and how to stop each. */
  private readonly working = new Map<Job, { stop: AbortController; done: Promise<void> }>();
  /** The pictures of the jobs under way. Kept in memory only, never in the helper's own notes. */
  private readonly seen = new Map<string, Buffer>();
  /** When to ask the home for work next. */
  private askAt = 0;
  /** Until the home has answered once. */
  private fresh = true;
  /** The jobs whose folders were kept when the others were removed. */
  private cleared: string | null = null;
  private removed: Removed | null = null;
  /** Something unexpected while an AI worked. It ends the helper, as it would outside a job. */
  private broken: unknown;
  private retryAt = 0;
  private retryWait = 0;
  /** What the home knows about Ringkeeper Connect here. */
  private told = "";
  private looking: ReturnType<typeof setTimeout> | undefined;
  /** The models its AIs have, until the home was told. */
  private models: Record<string, Model[]> | null = null;
  private lookingModels: ReturnType<typeof setTimeout> | undefined;
  /** Makes approved changes, where Connect is linked. */
  private readonly maker: Maker | null = null;
  private making: Promise<void> | null = null;
  /** Whether Connect here has anything to make a change with, or to look for one. */
  private canChange = false;

  constructor(parts: HelperParts) {
    this.parts = parts;
    this.timing = parts.timing ?? TIMING;
    this.state = parts.store.state();
    const { connect, client, store, say } = parts;
    if (connect) this.maker = new Maker({ state: this.state, store, client, connect, say, retry: this.timing.retry });
  }

  stop(): void {
    this.stopping.abort();
    this.parts.client.close();
    this.stopWork();
    this.maker?.stop();
    this.poke();
  }

  /** What it is at, for whoever looks at this computer. reached is null until the home was asked once. */
  now(): { jobs: string[]; change: boolean; reached: boolean | null; unsent: number } {
    return { jobs: [...this.working.keys()].map(titled), change: !!this.making, reached: this.retryWait ? false : this.fresh ? null : true, unsent: this.state.unsent.length };
  }

  private stopWork(): void {
    for (const w of this.working.values()) w.stop.abort();
  }

  /** Runs until stop(), or until the home says this computer was removed (then it throws Removed). */
  async run(): Promise<void> {
    this.live = this.parts.live?.(() => this.look()) ?? null;
    if (this.parts.connect) void this.lookAtConnect(this.parts.connect);
    if (this.parts.ais.some((a) => a.models)) void this.lookAtModels();
    this.makeChange();
    try {
      this.dropOld();
      if (this.state.jobs.length) {
        this.parts.say(`Carrying on with ${this.state.jobs.map(titled).join(" and ")}.`);
        await this.send();
        await Promise.all(this.state.jobs.map((j) => this.stillMine(j)));
      }
      while (!this.stopping.signal.aborted) {
        if (this.removed) throw this.removed;
        if (this.broken) throw this.broken;
        await this.turn();
      }
    } finally {
      this.live?.close();
      clearTimeout(this.looking);
      clearTimeout(this.lookingModels);
      this.stopWork();
      await Promise.all([...this.working.values()].map((w) => w.done));
      await this.making;
      if (this.stopping.signal.aborted && !this.removed) await this.handBack();
    }
  }

  /** Stopped on purpose: another computer can go on at once. What the home doesn't have yet is kept here and sent later, and
   * without an answer the home finds out by itself. */
  private async handBack(): Promise<void> {
    const mine = this.state.jobs.filter((j) => j.left.length && !this.state.unsent.some((u) => u.body.job === j.id));
    await Promise.all(mine.map(async (job) => {
      try {
        await this.parts.client.giveBack({ ...this.stamp(job), why: "limit", what: "stopped", until: Date.now() + 60_000, message: "The computer was stopped." }, AbortSignal.timeout(HAND_BACK));
        this.state.jobs = this.state.jobs.filter((j) => j !== job);
      } catch {
        // It carries on with this job when it is started again, if nobody else did by then.
      }
    }));
    if (mine.length) this.keep();
  }

  /** Makes the change it was given, next to its jobs. */
  private makeChange(): void {
    if (!this.maker?.busy || this.making) return;
    this.making = this.maker.make().catch((e: unknown) => {
      if (e instanceof Removed) this.removed = e;
      else this.broken ??= e;
    }).finally(() => {
      this.making = null;
      // There may be another one.
      this.askAt = 0;
      this.poke();
    });
  }

  /** Tells the home what its clients' tools are here, now and from time to time. The work goes on meanwhile. */
  private async lookAtConnect(connect: NonNullable<HelperParts["connect"]>): Promise<void> {
    const [usual, soon] = this.timing.connect;
    let wait = soon;
    try {
      const report = await connect.report();
      const now = JSON.stringify(report);
      wait = report.links.some((l) => l.problem) ? soon : report.links.some((l) => l.note) ? Math.min(soon * 10, usual) : usual;
      // The first time also with nothing chosen: the home may still have an old list.
      if (now !== this.told && !this.stopping.signal.aborted) {
        await this.parts.client.tell(report);
        this.told = now;
        // One may be waiting for this computer.
        this.canChange = report.links.some((l) => l.tools.length);
        if (this.canChange) this.look();
      }
    } catch (e) {
      // An older home doesn't know this. One that didn't answer is told again soon.
      if (e instanceof NoAnswer) wait = soon;
    }
    if (this.stopping.signal.aborted) return;
    this.looking = setTimeout(() => void this.lookAtConnect(connect), wait);
    this.looking.unref();
  }

  /** Finds out which models the AIs have here, for the user to choose from in the home. The work goes on meanwhile. */
  private async lookAtModels(): Promise<void> {
    const all = await Promise.all(this.parts.ais.map(async (a): Promise<[string, Model[]][]> => {
      try {
        const m = await a.models?.();
        return m?.length ? [[a.name, m]] : [];
      } catch {
        // Not there now. The home goes on with what it heard before.
        return [];
      }
    }));
    if (this.stopping.signal.aborted) return;
    // Said again each time, also when nothing is new: a home that was updated since doesn't have it yet.
    if (all.flat().length) {
      this.models = Object.fromEntries(all.flat());
      this.askAt = 0;
      this.poke();
    }
    this.lookingModels = setTimeout(() => void this.lookAtModels(), MODELS_AGAIN);
    this.lookingModels.unref();
  }

  /** The tools on the job's list. A reviewer judges what is written, so it gets none. */
  private async toolsOf(job: Job, stopped: AbortSignal): Promise<Tool[]> {
    const own = toolsFor(job, this.parts.tools ?? []);
    const rest = job.kind === "review" ? [] : (job.tools ?? []).filter((n) => n !== WEB && !own.some((t) => t.name === n));
    const asks = job.kind === "member" ? (job.asks ?? []) : [];
    if (!rest.length && !asks.length) return own;
    if (!this.parts.connect) throw new NoTools("This job may look things up in ways this computer doesn't have.");
    return [...own, ...(await this.parts.connect.toolsFor(job, rest, stopped, asks))];
  }

  /** Sends what is finished, starts what can start, and asks for more if there is room. */
  private async turn(): Promise<void> {
    this.poked = false;
    this.dropOld();
    await this.send();
    this.dropFinished();
    for (const job of this.state.jobs) {
      // Never two teams at the same time, whatever the home says: the AI of one would work next to the files of the other.
      if (job.left.length && !this.working.has(job) && job.teamId === this.state.jobs[0].teamId) this.start(job);
    }
    if (this.state.unsent.length) return this.sleep(this.retryAt - Date.now());
    // A finished job makes room and wakes this up. Nothing else needs a time.
    // A home that doesn't say whose job it is knows only one job at a time, and would hand the same one out again.
    const full = this.state.jobs.length >= (this.parts.atOnce ?? 1) || this.state.jobs.some((j) => !j.teamId);
    // An approved change waits for no job: a computer that has its hands full still asks for one.
    const changes = this.canChange && !!this.maker && !this.maker.busy;
    if (full && !changes) return this.sleep(this.timing.askWhenLive);
    const wait = Math.max(this.askAt, this.retryAt) - Date.now();
    if (wait > 0) return this.sleep(wait);
    let a;
    const { models } = this;
    try {
      a = await this.parts.client.next(this.fresh, this.state.jobs.map((j) => j.id), { changes, full, ...(models ? { models } : {}) });
      this.fresh = false;
      if (this.models === models) this.models = null;
    } catch (e) {
      return this.noAnswer(e);
    }
    this.answered();
    if (a.status === "job") return this.take(a.job);
    if (a.status === "change") {
      this.maker!.take(a.id, a.look);
      return this.makeChange();
    }
    if (a.status === "look") {
      this.maker!.lookFor(a.id, a.look);
      return this.makeChange();
    }
    // Told to look while asking: ask again rather than miss it.
    if (this.poked) return;
    const idle = this.live?.up ? this.timing.askWhenLive : this.timing.ask;
    this.askAt = Date.now() + (a.status === "resting" ? Math.min(Math.max(a.until - Date.now(), 1_000), idle) : idle);
  }

  /** What came from Google, and what was written from it, is deleted here too when its time is over, also if the home
   * can't be reached. */
  private dropOld(): void {
    const now = Date.now();
    const has = [...this.state.jobs, ...this.state.unsent, this.state.change].some((x) => x?.google && x.google <= now);
    if (!has) return;
    for (const job of this.parts.store.dropGoogle(this.state, (until) => until <= now)) this.letGo(job);
    this.keep();
    this.parts.say("Deleted what was read from Google. Its rules allow keeping it for 30 days at most.");
  }

  private take(got: Job): void {
    // Handed out again under a new number: the old one no longer counts.
    for (const old of this.state.jobs.filter((j) => j.id === got.id)) this.movedOn(old.id, old.handover);
    // The lead's job has one step and saves nothing by itself.
    const job = got.kind === "lead" ? { ...got, left: [1] } : got;
    this.state.jobs.push(job);
    this.keep();
    const saved = job.done.length;
    this.parts.say(`${job.kind === "review" ? "Checking" : "Working on"} ${titled(job)}${this.parts.ais.length > 1 ? ` with ${this.aiName(job)}` : ""}${saved ? `, carrying on after ${saved} finished` : ""}.`);
    // Everything was already saved by the last helper: only the finish is missing.
    if (!job.left.length) this.queue(job, { to: "finish", body: this.stamp(job) });
  }

  private start(job: Job): void {
    const stop = new AbortController();
    const done = this.step(job, stop.signal).catch((e: unknown) => {
      this.broken ??= e;
    }).finally(() => {
      this.working.delete(job);
      this.poke();
    });
    this.working.set(job, { stop, done });
  }

  /** One result, the lead's one turn, or one check. */
  private async step(job: Job, stopped: AbortSignal): Promise<void> {
    const ai = this.parts.ais.find((a) => a.name === this.aiName(job));
    if (!ai) {
      const message = `${troubleText("missing", this.aiName(job), "this computer")}.`;
      return this.giveBack(job, { why: "trouble", what: "missing", message });
    }
    // The home never hands these out either. An older one doesn't know that rule yet.
    const never = !job.own && OWN_ONLY.includes(ai.name) ? `${ai.name} never works for a client. If this is your own work, update your home first.`
      : job.google && NEVER_GOOGLE.includes(ai.name) ? `${ai.name} never gets what was read from Google.` : "";
    if (never) {
      this.parts.say(never);
      return this.giveBack(job, { why: "trouble", what: "unsafe", message: never });
    }
    // The home never puts both on a list. If it did, a page could talk the AI into sending the client's data along.
    if (job.kind !== "review" && readsWeb(job) && (job.tools!.length > 1 || job.asks?.length || job.lists?.some((l) => l.client))) return this.giveBack(job, { why: "failed", message: "This job was given the web and a client's tools or data together, which is never allowed." });
    const web = readsWeb(job) ? new Web(job, this.parts.reach) : null;
    const folder = this.parts.store.jobFolder(job);
    const alive = setInterval(() => void this.stillMine(job), this.timing.alive);
    let a: Answer;
    let tools: Tool[] = [];
    /** What the AI asks the user to change. It goes along with the result, and nothing happens here. */
    const wanted: Proposal[] = [];
    const hide = () => [this.parts.key, ...(this.parts.keys ?? []), ...(this.parts.connect?.hide() ?? [])];
    /** What was looked up in this step, for the user. It goes to the home together with what comes of the step. */
    const uses = new Map<string, UsedAction>();
    const noted: Note = (t, worked, hidden) => {
      const action = t.web ? WEB : (t.id ?? t.name);
      const u = uses.get(action) ?? { action, times: 0, failed: 0, hidden: {} };
      uses.set(action, u);
      u.times++;
      if (!worked) u.failed++;
      for (const [kind, n] of Object.entries(hidden)) u.hidden[kind] = (u.hidden[kind] ?? 0) + n;
    };
    let took: Took | undefined;
    const all = () => ({ ...(uses.size ? { used: [...uses.values()] } : {}), ...(took ? { took } : {}) });
    /** The tools that gave an answer, now or for an earlier result of this job. Only those can be a source. */
    const used = new Set([...job.done, ...(job.fix ?? [])].flatMap((d) => d.sources.filter((s) => !s.url).map((s) => s.title)));
    try {
      tools = (await this.toolsOf(job, stopped)).map((t, _, all) => (t.asks ? askingFor(t, wanted, hide(), all) : { ...t, run: async (input, signal) => {
        const found = await t.run(input, signal);
        used.add(t.id ?? t.name);
        return found;
      } }));
      if (web) tools.push(web.tool);
      if (job.kind !== "review" && job.lists?.length) tools.push(rowsTool(job.lists, async (q, signal) => {
        try {
          return await this.parts.client.rows({ job: job.id, handover: job.handover, ...q }, signal);
        } catch (e) {
          if (e instanceof Refused || e instanceof NoAnswer) throw new ToolSays("The list can't be reached right now. Go on without it, and say so.");
          throw e;
        }
      }, (links) => web?.found(links)));
      const began = Date.now(), none = await this.pictures(job, folder, stopped);
      a = none ?? (await askAi(ai, briefFor(job), folder, stopped, fewer(tools), hide(), job.model, noted, job.effort, web ? (all) => web.found(all) : undefined));
      if (!none && !(a.status === "trouble")) took = { ...a.took, ms: Date.now() - began };
      // One that is made again may keep its picture, if only the words were wrong.
      if (a.status === "ok" && job.picture && !a.picture && !job.fix?.some((f) => f.n === job.left[0] && f.picture)) {
        a = { status: "failed", message: `${ai.name} made no picture.${ai.name === PAINTER ? " ChatGPT's free plan can't make any, and other plans only while they have room left for pictures." : ""}` };
      }
    } catch (e) {
      if (!(e instanceof NoTools)) throw e;
      if (stopped.aborted || !this.state.jobs.includes(job)) return;
      this.parts.say(e.message);
      const report = (await this.parts.connect?.report()) ?? { links: [] };
      if (this.state.jobs.includes(job)) this.giveBack(job, { why: "tools", report, message: e.message });
      return;
    } finally {
      clearInterval(alive);
    }
    // Stopped, or the job moved on: whatever the AI said no longer counts.
    if (stopped.aborted || !this.state.jobs.includes(job)) return;
    if (a.status === "ok") {
      const stamp = { ...this.stamp(job), ...(a.model ? { model: a.model } : {}), ...(a.effort ? { effort: a.effort } : {}) };
      try {
        const value = hideSecretsIn(a.value, hide());
        if (job.kind === "lead") {
          const move = readMove(job.design ? proposed(value, job.design) : value);
          job.left = [];
          return this.queue(job, { to: "finish", body: { ...stamp, move, ...all() } });
        }
        if (job.kind === "review") {
          const verdicts = readVerdicts((value as { verdicts?: unknown } | null)?.verdicts, (job.check ?? []).map((c) => c.n));
          job.left = [];
          return this.queue(job, { to: "finish", body: { ...stamp, verdicts, ...all() } });
        }
        const n = job.left[0];
        const made = job.picture && a.picture ? this.parts.store.keepPicture(job, n, a.picture) : null;
        const read = [...(job.event === undefined ? [] : [EVENT_TITLE]), ...(job.reads ?? []).map((r) => r.title)];
        const item = readItem(value, [...read, ...tools.filter((t) => !t.asks && !t.web && !t.rows).map((t) => t.name), ...namesIn(value, tools)]);
        // The home knows a tool by its name on the list. One that never answered, or a name nobody gave out, is no source, so
        // what leans on it is a guess.
        for (const s of item.sources) if (!s.url && !read.includes(s.title)) s.title = tools.find((t) => t.name === s.title)?.id ?? s.title;
        // On the web only a page that was opened is a source. What a search showed, or the AI remembers, isn't.
        // The day it is from is what the page told this helper, never what the AI says.
        for (const s of item.sources) {
          delete s.date;
          if (!web || !s.url) continue;
          s.readAt = web.readAt(s.url) ?? "";
          const date = web.dateOf(s.url);
          if (date) s.date = date;
        }
        // What a result given to this job names may be named again: that one was checked.
        const passed = new Set(job.results.flatMap((r) => r.items).flatMap((i) => i.sources.filter((s) => !s.url).map((s) => s.title)));
        keepSources(item, (s) => !!(s.url && s.readAt) || read.includes(s.title) || used.has(s.title) || passed.has(s.title));
        job.left = job.left.slice(1);
        // What was wrong before this one is put right.
        delete job.wrong;
        // Nothing more to find: only what came back is still to do.
        if (item.nothing) job.left = job.left.filter((x) => job.fix?.some((f) => f.n === x));
        job.done.push({ ...item, n, member: job.member.name, helper: "", ai: ai.name, savedAt: Date.now(),
          ...(wanted.length ? { changes: wanted.map((w) => ({ what: w.tool, details: w.input, why: w.why, outcome: "The user hasn't been asked yet. It hasn't happened.", said: "" })) } : {}) });
        job.decisions.push(...item.decisions);
        job.questions.push(...item.questions);
        const list: Unsent[] = [
          ...Array.from({ length: made?.parts ?? 0 }, (_, i): Unsent => ({ to: "made", file: made!.file, body: { job: job.id, handover: job.handover, n, part: i + 1 } })),
          { to: "save", body: { ...stamp, n, item, ...(made ? { parts: made.parts } : {}), ...(wanted.length ? { changes: wanted } : {}), ...all() } }];
        if (!job.left.length) list.push({ to: "finish", body: this.stamp(job) });
        this.parts.say(`Finished ${n} of ${job.items} in ${titled(job)}.`);
        return this.queue(job, ...list);
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        a = { status: "failed", message: `${UNUSABLE}${e.message}` };
      }
    }
    if (a.status === "trouble") {
      const message = `${troubleText(a.what, ai.name, "this computer")}, then start the helper again or press Try again in your home.`;
      if (a.detail) this.parts.say(a.detail);
      this.parts.say(message);
      return this.giveBack(job, { why: "trouble", what: a.what, message, ...all() });
    }
    this.parts.say(a.message);
    this.giveBack(job, a.status === "limit" ? { why: "limit", until: a.until, message: a.message, ...what(a), ...all() } : { why: "failed", message: a.message, ...what(a), ...all() });
  }

  /** Puts the job's pictures into its folder, anew for each step: the AI may write there. Null when all is well. */
  private async pictures(job: Job, folder: string, stopped: AbortSignal): Promise<Answer | null> {
    const { client } = this.parts;
    const all = [
      // One that is gone: the user removed it or took it back in the meantime.
      ...(job.reads ?? []).flatMap((r) => (r.n ? [{ key: `${r.n}`, file: pictureFile(r.n), get: () => client.picture(job.id, job.handover, r.n!), gone: () => void (job.reads = job.reads!.filter((x) => x !== r)) }] : [])),
      ...madeFor(job).map(({ made, file }) => ({ key: made, file, get: () => this.madePicture(job, made), gone: null })),
    ];
    for (const p of all) {
      const key = `${job.id} ${job.handover} ${p.key}`;
      while (!this.seen.has(key)) {
        if (stopped.aborted) return { status: "failed", message: "Stopped." };
        try {
          const got = await p.get();
          if (got.status === "ok") this.seen.set(key, Buffer.from(got.data, "base64"));
          else if (got.status === "gone") {
            if (!p.gone) return { status: "failed", message: "A picture for this job isn't in your home any more." };
            p.gone();
            break;
          } else {
            this.movedOn(job.id, job.handover);
            return { status: "failed", message: "The job moved on." };
          }
        } catch (e) {
          if (e instanceof Refused) return { status: "failed", message: "A picture for this job couldn't be loaded from your home." };
          if (!(e instanceof NoAnswer)) {
            await this.stillMine(job);
            return { status: "failed", message: "A picture for this job couldn't be loaded from your home." };
          }
          await new Promise<void>((r) => {
            const t = setTimeout(r, this.timing.retry[0]);
            stopped.addEventListener("abort", () => (clearTimeout(t), r()), { once: true });
          });
        }
      }
      const bytes = this.seen.get(key);
      if (!bytes) continue;
      const file = join(folder, p.file);
      // Whatever the AI put in its place, even a folder.
      rmSync(file, { recursive: true, force: true });
      writeFileSync(file, bytes, { mode: 0o600 });
    }
    return null;
  }

  /** A picture made for another job, put together from its parts. Each part is base64 by itself. */
  private async madePicture(job: Job, made: string): Promise<Awaited<ReturnType<HomeClient["picture"]>>> {
    const parts: Buffer[] = [];
    for (let i = 1, of = 1; i <= of; i++) {
      const got = await this.parts.client.madePicture(job.id, job.handover, made, i);
      if (got.status !== "ok") return got;
      parts.push(Buffer.from(got.data, "base64"));
      of = got.parts;
    }
    return { status: "ok", data: Buffer.concat(parts).toString("base64") };
  }

  /** What is in the file of an unsent picture goes along only now. */
  private async sendPart(u: Extract<Unsent, { to: "made" }>): Promise<SaveAnswer> {
    const data = this.parts.store.picturePart(u.file, u.body.part);
    return data === null ? { status: "rejected", message: "The picture isn't on this computer any more, so it has to be made again." } : this.parts.client.made({ ...u.body, data });
  }

  /** The home says which AI does a job. An older home doesn't, and knows only one. */
  private aiName = (job: Job) => job.ai ?? this.parts.ais[0].name;
  private stamp = (job: Job) => ({ job: job.id, handover: job.handover, ai: this.aiName(job) });

  private giveBack(job: Job, how: Pick<GiveBack, "why" | "what" | "until" | "report" | "message" | "used" | "took">): void {
    this.letGo(job);
    this.queue(job, { to: "give-back", body: { ...this.stamp(job), ...how } });
  }

  /** Sends what the home hasn't confirmed yet, oldest first. */
  private async send(): Promise<void> {
    while (this.state.unsent.length && Date.now() >= this.retryAt && !this.stopping.signal.aborted) {
      const u = this.state.unsent[0];
      let a;
      try {
        a = await (u.to === "save" ? this.parts.client.save(u.body) : u.to === "finish" ? this.parts.client.finish(u.body) : u.to === "made" ? this.sendPart(u) : this.parts.client.giveBack(u.body));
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
        const job = this.state.jobs.find((j) => j.id === u.body.job);
        this.parts.say(a.message);
        this.state.unsent = this.state.unsent.filter((x) => x.body.job !== u.body.job);
        if (job) this.giveBack(job, { why: "failed", message: a.message, ...("used" in u.body && u.body.used ? { used: u.body.used } : {}), ...("took" in u.body && u.body.took ? { took: u.body.took } : {}) });
        else this.keep();
      }
    }
  }

  private movedOn(job: number, handover: number): void {
    this.state.unsent = this.state.unsent.filter((x) => x.body.job !== job || x.body.handover !== handover);
    const mine = this.state.jobs.find((j) => j.id === job && j.handover === handover);
    if (mine) {
      this.parts.say(`${titled(mine)} moved on or was stopped, so this computer lets it go.`.replace(/^a/, "A"));
      this.letGo(mine);
    }
    this.keep();
    this.poke();
  }

  /** This computer no longer does this job. An AI still working on it is stopped, and there is room for another. */
  private letGo(job: Job): void {
    this.working.get(job)?.stop.abort();
    for (const k of this.seen.keys()) if (k.startsWith(`${job.id} `)) this.seen.delete(k);
    this.state.jobs = this.state.jobs.filter((j) => j !== job);
    this.askAt = 0;
  }

  /** Tells the home the work on a job goes on, and hears if it shouldn't. */
  private async stillMine(job: Job): Promise<void> {
    try {
      if ((await this.parts.client.alive(job.id, job.handover)).status === "moved" && !this.stopping.signal.aborted) this.movedOn(job.id, job.handover);
    } catch (e) {
      // Without an answer the AI carries on. The home decides when the result arrives.
      if (e instanceof Removed) {
        this.removed = e;
        this.stopWork();
        this.poke();
      }
    }
  }

  private look(): void {
    this.retryAt = 0;
    this.askAt = 0;
    for (const job of this.working.keys()) void this.stillMine(job);
    this.poke();
  }

  /** With results still to do, the work goes on without the home. */
  private noAnswer(e: unknown): void {
    if (e instanceof Removed) throw e;
    if (!(e instanceof NoAnswer) && !(e instanceof Refused)) throw e;
    if (this.stopping.signal.aborted) return;
    if (!this.retryWait) this.parts.say(`${e.message} Finished work is kept on this computer and sent later.`);
    this.retryWait = Math.min(Math.max(this.retryWait * 2, this.timing.retry[0]), this.timing.retry[1]);
    this.retryAt = Date.now() + this.retryWait;
  }

  private answered(): void {
    if (this.retryWait) this.parts.say("Your home answers again.");
    this.retryWait = 0;
    this.retryAt = 0;
  }

  private queue(job: Job, ...list: Unsent[]): void {
    this.state.unsent.push(...list.map((u) => (job.google ? { ...u, google: job.google } : u)));
    this.keep();
  }

  /** A job is over when all of it is done and the home has confirmed it. */
  private dropFinished(): void {
    const over = this.state.jobs.filter((j) => !j.left.length && !this.state.unsent.some((u) => u.body.job === j.id));
    if (!over.length) return;
    for (const j of over) this.letGo(j);
    this.keep();
  }

  private keep(): void {
    const kept = this.state.jobs.map(folderName).join();
    if (kept !== this.cleared) {
      this.cleared = kept;
      this.parts.store.clearJobFolders(this.state.jobs);
    }
    this.parts.store.saveState(this.state);
  }

  /** Goes round again, now or right after what it is doing. */
  private poke(): void {
    this.poked = true;
    this.wake();
  }

  private sleep(ms: number): Promise<void> {
    if (this.stopping.signal.aborted || this.removed || this.poked) return Promise.resolve();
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

/** What an answer names as a source without a link. A tool that is named the way the AI's own program calls it, such as
 * "mcp__job__orders" or "job.orders", gets its own name back. */
function namesIn(answer: unknown, tools: Tool[]): string[] {
  const sources = (answer as { sources?: unknown } | null)?.sources;
  if (!Array.isArray(sources)) return [];
  const names: string[] = [];
  for (const s of sources as ({ url?: unknown; title?: unknown } | null)[]) {
    if (s?.url !== "" || typeof s.title !== "string") continue;
    const said = s.title.trim();
    s.title = tools.find((t) => [`mcp__${SERVICE}__${t.name}`, `${SERVICE}.${t.name}`].includes(said))?.name ?? said;
    names.push(s.title as string);
  }
  return names;
}
