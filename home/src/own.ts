// The home's own work, for when no computer is on: it asks an AI with a key the user added for exactly that.
// To the rest of the home it is a computer called "Your home", so every rule for computers holds for it too. It can open
// public web pages. It can't reach a client's tools or make a change, so jobs that need one of those wait for a computer.
import type { Core } from "./core.ts";
import type { KeyRing, KeyStore } from "./google.ts";
import { NOWHERE, seal, unseal, unsealable } from "./sealed.ts";
import { briefFor, madeFor } from "./shared/brief.ts";
import { OPENROUTER, OPENROUTER_URL, chat, chosenOnly, effortFor, fits, look } from "./shared/chat.ts";
import { wrongLimit } from "./shared/spend.ts";
import { isCounted, vendorModel, vendorOf, wrongKey } from "./shared/vendors.ts";
import type { ChatEnd, Send, Service, Used } from "./shared/chat.ts";
import type { Effort } from "./shared/models.ts";
import { Problem, keepSources, readItem, readMove, readVerdicts } from "./shared/check.ts";
import { Pages, readsWeb, sameWay } from "./shared/pages.ts";
import type { Way } from "./shared/pages.ts";
import { rowsTool } from "./shared/rows.ts";
import { proposed, question, shapeFor } from "./shared/question.ts";
import { hideSecretsIn } from "./shared/secrets.ts";
import { desk } from "./shared/tool.ts";
import { EVENT_TITLE, MADE_PART, UNUSABLE, WEB } from "./shared/types.ts";
import type { GiveBack, Item, Job, Took, UsedAction } from "./shared/types.ts";
import { INTERNET, counted } from "./web.ts";

const MINUTE = 60_000;
/** One step takes at most this long. */
const STEP = 10 * MINUTE;
const ALIVE = MINUTE;

/** Sends with what every place has. A redirect counts as no answer, so the key never goes anywhere else. */
export const webSend: Send = async (url, how, signal) => {
  const r = await fetch(url, { ...how, redirect: "manual", signal });
  return { status: r.status, header: (n) => r.headers.get(n), text: await r.text() };
};

/** key: empty keeps the one that is there. limit: in US dollars, for one whose spending the home counts. */
export type OwnAsk = { do: "on"; ai: string; key: string; model: string; limit?: number } | { do: "off"; ai: string };

export interface OwnParts {
  core: Core;
  ring: KeyRing;
  /** Keeps what opens the key, apart from the home's storage. Without it nothing can be added. */
  store: KeyStore | undefined;
  online: () => number[];
  now: () => number;
  send?: Send;
  /** How web pages are reached. Tests put a made-up internet here. */
  way?: Way;
  /** For tests only: made-up AIs on the same computer, in place of every service. */
  url?: string;
}

const LOCAL = /^http:\/\/127\.0\.0\.1:\d+$/;

export class OwnWork {
  private readonly parts: OwnParts;
  private readonly send: Send;
  /** What it is at. A job has many steps, and each one is started by itself. */
  private at: { id: number; job: Job; left: number[]; /** What its last step was asked of. */ model?: string; effort?: Effort; /** What its last step read on the web. */ web?: Pages; /** The links in the rows it was given. */ links?: Set<string>; used?: UsedAction; took?: Took } | null = null;
  private opened: { sealed: string; key: string }[] = [];
  /** Stops the question that is open now. */
  private stop: AbortController | null = null;
  private busy = false;
  /** Something went wrong here or found nothing to do: not again before this. */
  private notBefore = 0;

  constructor(parts: OwnParts) {
    this.parts = parts;
    this.send = parts.send ?? webSend;
  }

  async set(ask: OwnAsk): Promise<void> {
    this.parts.core.mayCall("own");
    await (ask.do === "on" ? this.choose(ask) : this.off(ask.ai));
    this.notBefore = 0;
  }

  /** When the next step should start, if there is one. */
  async due(): Promise<number | null> {
    const { core, ring } = this.parts;
    if (this.busy) return null;
    try {
      // What it looks at can be locked, like anything from Google.
      const at = await ring.with(core, () => core.ownDue(this.parts.online()));
      return at === null ? null : Math.max(at, this.notBefore);
    } catch {
      return this.parts.now() + MINUTE;
    }
  }

  /** The user adds a key, or changes the model or the limit of one that is there. It is kept only if it works. */
  private async choose(sent: { ai: string; key: string; model: string; limit?: number }): Promise<void> {
    const { core, store } = this.parts, { ai, limit } = sent;
    if (ai !== OPENROUTER && !vendorOf(ai)) throw new Problem("Choose an AI from the list.");
    // Every member can have a model of its own. This one is only for OpenRouter, which has no standard one.
    const model = vendorOf(ai) ? "" : sent.model.trim();
    if (!vendorOf(ai) && !/^[\w./:-]{1,120}$/.test(model)) throw new Problem("Write the model's name as it is on openrouter.ai/models, such as maker/model.");
    if (!store) throw new Problem(NOWHERE);
    const typed = sent.key.trim(), not = typed && wrongKey(ai, typed);
    if (not) throw new Problem(not);
    const key = typed || (await this.key(ai));
    if (!key) throw new Problem(`Paste your ${ai} key.`);
    if (isCounted(ai) && (limit !== undefined || !core.ownSpent(ai))) {
      const wrong = limit === undefined ? `Choose how much ${ai} may spend, in US dollars. Your home counts it and stops before that.` : wrongLimit(limit);
      if (wrong) throw new Problem(wrong);
    }
    const signal = AbortSignal.timeout(MINUTE), s = this.service(ai, model, key);
    const wrong = await look(s, this.send, signal);
    if (wrong) throw new Problem(wrong.status === "trouble" ? (wrong.detail ?? `${ai} doesn't accept this key.`) : wrong.message);
    const unfit = await fits(s, this.send, signal);
    if (unfit) throw new Problem(unfit);
    const sealed = typed ? await seal(store, "own", key) : null;
    await this.forget(core.ownOn(ai, model, sealed, isCounted(ai) ? limit : undefined));
  }

  /** The user takes a key away. What it was doing stops, and a computer or another key can go on with it. */
  private async off(ai: string): Promise<void> {
    const sealed = this.parts.core.ownOff(ai);
    if (this.at?.job.ai === ai) {
      if (this.stop) this.stop.abort();
      else if (!this.busy) this.at = null;
    }
    await this.forget(sealed);
  }

  private async forget(sealed: string | null): Promise<void> {
    this.opened = this.opened.filter((o) => o.sealed !== sealed);
    await unsealable(this.parts.store, sealed);
  }

  private async key(ai: string): Promise<string | null> {
    const sealed = this.parts.core.ownKey(ai)?.sealed;
    if (!sealed) return null;
    const open = this.opened.find((o) => o.sealed === sealed);
    if (open) return open.key;
    const key = await unseal(this.parts.store, sealed);
    if (key !== null) this.opened.push({ sealed, key });
    return key;
  }

  /** A key only ever goes to the one address that belongs to its AI. */
  private service(ai: string, model: string, key: string): Service {
    const vendor = vendorOf(ai), url = this.parts.url && LOCAL.test(this.parts.url) ? this.parts.url : (vendor?.url ?? OPENROUTER_URL);
    const id = model || vendor?.models[0].id || "", price = isCounted(ai) ? vendorModel(ai, id)?.price : undefined;
    return { name: ai, url, model: id, key, ...(price ? { counted: { price, purse: this.parts.core.ownPurse(ai) } } : {}) };
  }

  /** Does one step, if there is one: one result, one check or the lead's one turn. It never throws. */
  async step(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const began = this.parts.now();
    try {
      if (!(await this.one())) this.notBefore = this.parts.now() + MINUTE;
    } catch (e) {
      // The job stays where it is, and nothing finished is lost. Our own words only: others could hold what was asked.
      this.at = null;
      this.notBefore = this.parts.now() + MINUTE;
      console.error("The home couldn't go on with its own work:", e instanceof Error ? e.name : "unknown");
    } finally {
      this.busy = false;
      if (this.parts.core.ownIs() !== null) this.parts.core.ownUsed(this.parts.now() - began);
    }
  }

  private async one(): Promise<boolean> {
    const { core, ring } = this.parts;
    const own = core.ownIs();
    if (own === null) return false;
    if (this.at?.id !== own || !core.ownKey(this.at.job.ai!)) this.at = null;
    if (!this.at) {
      const a = await ring.call(core, "next", () => core.ownNext(this.parts.online()));
      if (a.status !== "job") return false;
      this.at = { id: own, job: a.job, left: a.job.kind === "member" ? [...a.job.left] : [1] };
    }
    const { job, left } = this.at;
    // All its results are here, and only the end was missing, such as after an update of the home.
    if (!left.length) return this.tell("finish", () => core.finish(own, this.stamp(job)), true);
    const stop = (this.stop = new AbortController());
    const alive = setInterval(() => void this.glance(), ALIVE);
    let end: ChatEnd;
    try {
      end = await this.ask({ ...job, left }, AbortSignal.any([stop.signal, AbortSignal.timeout(STEP)]));
    } finally {
      clearInterval(alive);
      this.stop = null;
    }
    if (!stop.signal.aborted) return this.keep(job, end);
    this.at = null;
    return true;
  }

  /** Holds the job while the AI thinks, and stops it when the job isn't the home's any more. */
  async glance(): Promise<void> {
    const { core, ring } = this.parts;
    const { at, stop } = this;
    if (!at || !stop) return;
    try {
      if ((await ring.call(core, "alive", () => core.alive(at.id, at.job.id, at.job.handover))).status === "moved") stop.abort();
    } catch {
      // Asked again in a minute.
    }
  }

  private async ask(job: Job, signal: AbortSignal): Promise<ChatEnd> {
    const { core, ring } = this.parts, ai = job.ai!;
    const { send, way, enough } = counted(this.send, this.parts.way ?? INTERNET);
    this.at!.web = this.at!.used = undefined;
    // The home never puts a client's tools on such a list, and never both. Checked again here, because it would let a page reach the client's data.
    if ([...(job.tools ?? []), ...(job.asks ?? [])].some((n) => n !== WEB)) return { status: "failed", message: "This job needs a client's tools, which your home doesn't have." };
    const key = await this.key(ai);
    if (!key) return { status: "trouble", what: "key_refused", detail: `Your home can't open the ${ai} key it keeps. Add the key again.` };
    const s = this.service(ai, job.model || (core.ownKey(ai)?.model ?? ""), key);
    this.at!.model = s.model;
    // One it doesn't know the price of is never asked.
    const unknown = vendorOf(ai) && (await fits(s, send, signal));
    if (unknown) return { status: "failed", what: "model", message: unknown };
    this.at!.effort = undefined;
    const wrong = await look(s, send, signal);
    if (wrong) return job.model ? chosenOnly(wrong) : wrong;
    const pictures: { name: string; data: string }[] = [];
    const brief = briefFor(job);
    for (const r of job.reads ?? []) {
      if (!r.n) continue;
      const got = await ring.call(core, "picture", () => core.picture(this.at!.id, job.id, job.handover, r.n!));
      const file = brief.reads.find((x) => x.title === r.title)?.file;
      if (got.status === "ok" && file) pictures.push({ name: file, data: got.data });
    }
    for (const { made, file } of madeFor(job)) {
      let data = "";
      for (let part = 1, parts = 1; part <= parts; part++) {
        const got = await ring.call(core, "madePicture", () => core.madePicture(this.at!.id, job.id, job.handover, made, part));
        if (got.status !== "ok") return { status: "failed", message: "A picture for this job isn't in your home any more." };
        data += got.data;
        parts = got.parts;
      }
      pictures.push({ name: file, data });
    }
    const effort = job.effort && (await effortFor(s, job.effort, send, signal));
    if (effort) this.at!.effort = s.effort = effort;
    const web = readsWeb(job) ? new Pages(job, way) : null;
    if (web) {
      this.at!.web = web;
      brief.web.open = web.tool.web!;
    }
    if (web && job.lists?.some((l) => l.client)) return { status: "failed", message: "This job was given the web and a client's data together, which is never allowed." };
    const links = (this.at!.links = new Set<string>());
    const tools = [...(web ? [web.tool] : []), ...(job.kind !== "review" && job.lists?.length ? [rowsTool(job.lists, (q) => ring.call(core, "rows", () => core.rows(this.at!.id, { job: job.id, handover: job.handover, ...q })), (all) => {
      web?.found(all);
      for (const l of all) links.add(sameWay(l));
    })] : [])];
    const use = desk(tools, signal, this.opened.map((o) => o.key), (_, worked, hidden) => {
      const u = (this.at!.used ??= { action: WEB, times: 0, failed: 0, hidden: {} });
      u.times++;
      if (!worked) u.failed++;
      for (const [kind, n] of Object.entries(hidden)) u.hidden[kind] = (u.hidden[kind] ?? 0) + n;
    });
    const { name, shape } = shapeFor(brief);
    const began = this.parts.now(), took = (u?: Used) => void (this.at!.took = { ...this.at!.took, ...Object.fromEntries(Object.entries(u ?? {}).filter(([, v]) => v !== undefined)), ms: this.parts.now() - began });
    took();
    const end = await chat(s, { text: question(brief), pictures, answer: { name, shape }, google: !!brief.google, paint: !!brief.picture, enough,
      tools: tools.map((t) => ({ name: t.name, about: t.about, input: { type: "object", ...t.input, additionalProperties: false } })), use: async (name, input) => (await use(name, input)).text }, send, signal, (u: Used) => (core.ownUsed(0, u), took(u)));
    return job.model && end.status !== "ok" ? chosenOnly(end) : end;
  }

  private stamp = (job: Job) => ({ job: job.id, handover: job.handover, ai: job.ai!, ...(this.at?.model ? { model: this.at.model } : {}), ...(this.at?.effort ? { effort: this.at.effort } : {}) });

  /** What was looked up in this step, for the user. */
  private used = () => ({ ...(this.at?.used ? { used: [this.at.used] } : {}), ...(this.at?.took ? { took: this.at.took } : {}) });

  /** Tells the home. Whatever it can't use counts as a failure, so the same mistake doesn't go on forever. */
  private async tell(name: string, fn: () => { status: string; message: string }, last: boolean): Promise<boolean> {
    const { core, ring } = this.parts;
    const { job } = this.at!;
    const a = await ring.call(core, name, fn);
    if (a.status === "rejected") return this.giveBack(job, { why: "failed", message: a.message });
    if (last || a.status === "moved") this.at = null;
    return true;
  }

  private async giveBack(job: Job, how: Pick<GiveBack, "why" | "what" | "until" | "message">, detail?: string): Promise<boolean> {
    const { core, ring } = this.parts;
    const sent = { ...this.stamp(job), ...how, ...this.used() };
    this.at = null;
    await ring.call(core, "giveBack", () => core.ownGivesBack(sent, detail));
    return true;
  }

  private async keep(job: Job, end: ChatEnd): Promise<boolean> {
    const { core } = this.parts;
    if (end.status === "limit") return this.giveBack(job, { why: "limit", until: end.until, message: end.message, ...(end.what ? { what: end.what } : {}) });
    if (end.status === "trouble") return this.giveBack(job, { why: "trouble", what: end.what, message: end.detail ?? "" }, end.detail);
    if (end.status === "failed") return this.giveBack(job, { why: "failed", message: end.message, ...(end.what ? { what: end.what } : {}) });
    try {
      const value = hideSecretsIn(end.value, this.opened.map((o) => o.key));
      if (job.kind === "lead") {
        const move = readMove(job.design ? proposed(value, job.design) : value);
        return await this.tell("finish", () => core.finish(this.at!.id, { ...this.stamp(job), move, ...this.used() }), true);
      }
      if (job.kind === "review") {
        const verdicts = readVerdicts((value as { verdicts?: unknown } | null)?.verdicts, (job.check ?? []).map((c) => c.n));
        return await this.tell("finish", () => core.finish(this.at!.id, { ...this.stamp(job), verdicts, ...this.used() }), true);
      }
      const [n] = this.at!.left;
      const read = [...(job.event === undefined ? [] : [EVENT_TITLE]), ...(job.reads ?? []).map((r) => r.title)];
      // Only what the job was given, or a page that was opened here, can be a source.
      const passed = [...job.results.flatMap((r) => r.items), ...job.done, ...(job.fix ?? [])].flatMap((i) => i.sources);
      const item: Item = readItem(value, [...read, ...passed.filter((s) => !s.url).map((s) => s.title)]);
      const { web, links } = this.at!;
      for (const s of item.sources) {
        delete s.date;
        if (!s.url) continue;
        const date = web?.dateOf(s.url);
        s.readAt = web?.readAt(s.url) || passed.find((p) => p.url && sameWay(p.url) === sameWay(s.url))?.readAt || (!web && links?.has(sameWay(s.url)) ? s.readAt : "");
        if (date) s.date = date;
      }
      keepSources(item, (s) => (s.url ? !!s.readAt : read.includes(s.title) || passed.some((p) => !p.url && p.title === s.title)));
      if (job.picture && !end.picture && !job.fix?.some((f) => f.n === n && f.picture)) return await this.giveBack(job, { why: "failed", message: `${job.ai} made no picture.` });
      // Whole numbers of three bytes, so each part is base64 by itself.
      const size = (MADE_PART / 3) * 4, parts = end.picture ? Math.ceil(end.picture.length / size) : 0;
      for (let part = 1; part <= parts; part++) {
        const a = await this.parts.ring.call(core, "made", () => core.made(this.at!.id, { ...this.stamp(job), n, part, data: end.picture!.slice((part - 1) * size, part * size) }));
        if (a.status === "rejected") return await this.giveBack(job, { why: "failed", message: a.message });
        if (a.status === "moved") {
          this.at = null;
          return true;
        }
      }
      this.at!.left = this.at!.left.slice(1).filter((x) => !item.nothing || job.fix?.some((f) => f.n === x));
      // What was wrong before this one is put right.
      delete job.wrong;
      job.done.push({ ...item, n, member: job.member.name, helper: "", ai: job.ai!, savedAt: 0 });
      job.decisions.push(...item.decisions);
      job.questions.push(...item.questions);
      return await this.tell("save", () => core.save(this.at!.id, { ...this.stamp(job), n, item, ...(parts ? { parts } : {}), ...this.used() }), false);
    } catch (e) {
      if (!(e instanceof Problem)) throw e;
      return this.giveBack(job, { why: "failed", message: `${UNUSABLE}${e.message}` });
    }
  }
}
