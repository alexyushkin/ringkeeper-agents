// The home's own work, for when no computer is on: it asks OpenRouter with a key the user added for exactly that.
// To the rest of the home it is a computer called "Your home", so every rule for computers holds for it too. It can't open
// web pages, reach a client's tools or make a change, so jobs that need one of those wait for a computer.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Core } from "./core.ts";
import type { KeyRing, KeyStore } from "./google.ts";
import { briefFor } from "./shared/brief.ts";
import { OPENROUTER, OPENROUTER_URL, chat, fits, look } from "./shared/chat.ts";
import type { ChatEnd, Send, Service, Used } from "./shared/chat.ts";
import { Problem, keepSources, readItem, readMove, readVerdicts } from "./shared/check.ts";
import { proposed, question, shapeFor } from "./shared/question.ts";
import { hideSecretsIn } from "./shared/secrets.ts";
import type { GiveBack, Item, Job } from "./shared/types.ts";

const MINUTE = 60_000;
/** One step takes at most this long. */
const STEP = 10 * MINUTE;
const ALIVE = MINUTE;

/** Sends with what every place has. A redirect counts as no answer, so the key never goes anywhere else. */
export const webSend: Send = async (url, how, signal) => {
  const r = await fetch(url, { ...how, redirect: "manual", signal });
  return { status: r.status, header: (n) => r.headers.get(n), text: await r.text() };
};

export type OwnAsk = { do: "on"; key: string; model: string } | { do: "off" };

export interface OwnParts {
  core: Core;
  ring: KeyRing;
  /** Keeps what opens the key, apart from the home's storage. Without it nothing can be added. */
  store: KeyStore | undefined;
  online: () => number[];
  now: () => number;
  send?: Send;
  /** For tests only: a made-up OpenRouter on the same computer. */
  url?: string;
}

const LOCAL = /^http:\/\/127\.0\.0\.1:\d+$/;

export class OwnWork {
  private readonly parts: OwnParts;
  private readonly send: Send;
  /** What it is at. A job has many steps, and each one is started by itself. */
  private at: { id: number; job: Job; left: number[] } | null = null;
  private opened: { sealed: string; key: string } | null = null;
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
    await (ask.do === "on" ? this.choose(ask) : this.off());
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

  /** The user adds a key, or chooses another model for the one that is there. It is kept only if it works. */
  private async choose(sent: { key: string; model: string }): Promise<void> {
    const model = sent.model.trim();
    if (!/^[\w./:-]{1,120}$/.test(model)) throw new Problem("Write the model's name as it is on openrouter.ai/models, such as maker/model.");
    if (!this.parts.store) throw new Problem("The home has nowhere to keep what locks the key: in Cloudflare it needs a KV namespace with the binding KEYS.");
    const typed = sent.key.trim();
    if (typed && !/^sk-or-[\w-]{20,}$/.test(typed)) throw new Problem("That isn't an OpenRouter key. It starts with sk-or-.");
    const key = typed || (await this.key());
    if (!key) throw new Problem("Paste your OpenRouter key.");
    const signal = AbortSignal.timeout(MINUTE), s = this.service(model, key);
    const wrong = await look(s, this.send, signal);
    if (wrong && wrong.status !== "ok") throw new Problem(wrong.status === "trouble" ? (wrong.detail ?? "OpenRouter doesn't accept this key.") : wrong.message);
    const not = await fits(s, this.send, signal);
    if (not) throw new Problem(not);
    if (!typed) return this.parts.core.ownModel(model);
    const name = `own-${randomBytes(12).toString("hex")}`, lock = randomBytes(32), nonce = randomBytes(12);
    await this.parts.store.put(name, lock.toString("base64"));
    const c = createCipheriv("aes-256-gcm", lock, nonce);
    const body = Buffer.concat([c.update(key, "utf8"), c.final()]);
    const sealed = `${name}:${Buffer.concat([nonce, c.getAuthTag(), body]).toString("base64")}`;
    await this.forget(this.parts.core.ownOn(model, sealed));
    this.opened = { sealed, key };
  }

  /** The user takes the key away. What it was doing stops, and a computer can go on with it. */
  private async off(): Promise<void> {
    const sealed = this.parts.core.ownOff();
    this.stop?.abort();
    await this.forget(sealed);
  }

  private async forget(sealed: string | null): Promise<void> {
    this.opened = null;
    try {
      if (sealed) await this.parts.store?.delete(sealed.split(":")[0]);
    } catch {
      // The locked key is gone from the home already, so what is left there opens nothing.
    }
  }

  private async key(): Promise<string | null> {
    const sealed = this.parts.core.ownKey();
    if (!sealed) return null;
    if (this.opened?.sealed === sealed) return this.opened.key;
    const [name, data] = sealed.split(":");
    const lock = await this.parts.store?.get(name);
    if (!lock) return null;
    const all = Buffer.from(data, "base64");
    const d = createDecipheriv("aes-256-gcm", Buffer.from(lock, "base64"), all.subarray(0, 12)).setAuthTag(all.subarray(12, 28));
    const key = Buffer.concat([d.update(all.subarray(28)), d.final()]).toString("utf8");
    this.opened = { sealed, key };
    return key;
  }

  private service(model: string, key: string): Service {
    const { url } = this.parts;
    return { name: OPENROUTER, url: url && LOCAL.test(url) ? url : OPENROUTER_URL, model, key };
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
      if (this.parts.core.ownIs()) this.parts.core.ownUsed(this.parts.now() - began);
    }
  }

  private async one(): Promise<boolean> {
    const { core, ring } = this.parts;
    const own = core.ownIs();
    if (!own) return false;
    if (this.at?.id !== own.id) this.at = null;
    if (!this.at) {
      const a = await ring.call(core, "next", () => core.ownNext(this.parts.online()));
      if (a.status !== "job") return false;
      this.at = { id: own.id, job: a.job, left: a.job.kind === "member" ? [...a.job.left] : [1] };
    }
    const { job, left } = this.at;
    // All its results are here, and only the end was missing, such as after an update of the home.
    if (!left.length) return this.tell("finish", () => core.finish(own.id, this.stamp(job)), true);
    const stop = (this.stop = new AbortController());
    const alive = setInterval(() => void this.glance(), ALIVE);
    let end: ChatEnd;
    try {
      end = await this.ask(own.model, { ...job, left }, AbortSignal.any([stop.signal, AbortSignal.timeout(STEP)]));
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

  private async ask(model: string, job: Job, signal: AbortSignal): Promise<ChatEnd> {
    const { core, ring } = this.parts;
    const key = await this.key();
    if (!key) return { status: "trouble", what: "key_refused", detail: "Your home can't open the key it keeps. Add the key again." };
    const s = this.service(model, key);
    const wrong = await look(s, this.send, signal);
    if (wrong) return wrong;
    const pictures: { name: string; data: string }[] = [];
    const brief = briefFor(job);
    for (const r of job.reads ?? []) {
      if (!r.n) continue;
      const got = await ring.call(core, "picture", () => core.picture(this.at!.id, job.id, job.handover, r.n!));
      const file = brief.reads.find((x) => x.title === r.title)?.file;
      if (got.status === "ok" && file) pictures.push({ name: file, data: got.data });
    }
    const { name, shape } = shapeFor(brief);
    return chat(s, { text: question(brief), pictures, answer: { name, shape }, google: !!brief.google, tools: [], use: async () => "" }, this.send, signal, (u: Used) => core.ownUsed(0, u));
  }

  private stamp = (job: Job) => ({ job: job.id, handover: job.handover, ai: OPENROUTER });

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
    this.at = null;
    await ring.call(core, "giveBack", () => core.ownGivesBack({ ...this.stamp(job), ...how }, detail));
    return true;
  }

  private async keep(job: Job, end: ChatEnd): Promise<boolean> {
    const { core } = this.parts;
    if (end.status === "limit") return this.giveBack(job, { why: "limit", until: end.until, message: end.message });
    if (end.status === "trouble") return this.giveBack(job, { why: "trouble", what: end.what, message: end.detail ?? "" }, end.detail);
    if (end.status === "failed") return this.giveBack(job, { why: "failed", message: end.message });
    try {
      const value = hideSecretsIn(end.value, this.opened ? [this.opened.key] : []);
      if (job.kind === "lead") {
        const move = readMove(job.design ? proposed(value) : value);
        return await this.tell("finish", () => core.finish(this.at!.id, { ...this.stamp(job), move }), true);
      }
      if (job.kind === "review") {
        const verdicts = readVerdicts((value as { verdicts?: unknown } | null)?.verdicts, (job.check ?? []).map((c) => c.n));
        return await this.tell("finish", () => core.finish(this.at!.id, { ...this.stamp(job), verdicts }), true);
      }
      const [n] = this.at!.left;
      const read = (job.reads ?? []).map((r) => r.title);
      // It opened no page and used no tool. Only what the job was given can be a source.
      const passed = [...job.results.flatMap((r) => r.items), ...job.done, ...(job.fix ?? [])].flatMap((i) => i.sources);
      const item: Item = readItem(value, [...read, ...passed.filter((s) => !s.url).map((s) => s.title)]);
      keepSources(item, (s) => (s.url ? passed.some((p) => p.url === s.url) : read.includes(s.title) || passed.some((p) => !p.url && p.title === s.title)));
      for (const s of item.sources) if (s.url) s.readAt = passed.find((p) => p.url === s.url)!.readAt;
      this.at!.left = this.at!.left.slice(1);
      job.done.push({ ...item, n, member: job.member.name, helper: "", ai: OPENROUTER, savedAt: 0 });
      job.decisions.push(...item.decisions);
      job.questions.push(...item.questions);
      return await this.tell("save", () => core.save(this.at!.id, { ...this.stamp(job), n, item }), false);
    } catch (e) {
      if (!(e instanceof Problem)) throw e;
      return this.giveBack(job, { why: "failed", message: `The AI's answer couldn't be used. ${e.message}` });
    }
  }
}
