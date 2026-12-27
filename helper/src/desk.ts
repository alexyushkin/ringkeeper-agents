// What the Ringkeeper Agents app starts and talks to. The app has the window, the tray and the system's key store. Everything
// the helper does is done here, in a program of its own, so a fault in one doesn't take the other down.
// The app asks, one message each, and this answers. Nothing is asked over the network.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { aiNamed, lookUntilKnown } from "./ais.ts";
import { CLAUDE } from "./claude.ts";
import { HomeClient, NoAnswer, Refused, Removed } from "./client.ts";
import { CODEX } from "./codex.ts";
import { ConnectSays, connectIs } from "./connect.ts";
import { widerPath } from "./find.ts";
import type { Helper } from "./helper.ts";
import { namesIn, suggest } from "./match.ts";
import { addComputer, connectOf, dropAi, helperOf, inTheWayOf, linkClient, unlinkClient, useAi } from "./setup.ts";
import type { Adding } from "./setup.ts";
import { openSignIn } from "./sign-in.ts";
import { NotStarted } from "./program.ts";
import { InUse, Store } from "./store.ts";
import type { Settings } from "./store.ts";
import { spentBy } from "./purse.ts";
import { spentWords } from "../../home/src/shared/spend.ts";
import { isCounted } from "../../home/src/shared/vendors.ts";

/** What the window and the tray show. */
export interface Now {
  /** null: this computer isn't added to a home. */
  home: { address: string; name: string; atOnce: number } | null;
  /** The user wants it to work. */
  on: boolean;
  working: boolean;
  jobs: string[];
  change: boolean;
  /** null: not asked yet. */
  reached: boolean | null;
  unsent: number;
  /** spent: only where this app counts it. */
  ais: { name: string; model: string; wrong: string; spent?: string }[];
  /** What the user has to know or do. */
  problem: string;
}
export type Ask =
  | { do: "open"; keys: Record<string, string> }
  | ({ do: "add"; key?: string } & Adding)
  | { do: "start" | "stop" | "check" | "leave" | "clients" | "connect" | "plans" | "end" }
  | { do: "use"; ai: string; model?: string; key?: string; /** In US dollars, for one whose spending is counted here. */ limit?: number }
  | { do: "drop" | "sign-in"; ai: string }
  | { do: "link"; client: number; name: string; as: string }
  | { do: "unlink"; client: number }
  | { do: "whose"; as: string };
/** From the app. */
export type ToDesk = { ask: number; what: Ask } | { kept: number; problem?: string };
/** To the app. */
export type FromDesk = { answer: number; value?: unknown; problem?: string } | { keep: number; keys: Record<string, string> } | { now: Now } | { line: string; at: number };

/** Whether a program that works on the user's own plan can be used here. */
export interface Plan { name: string; is: "ready" | "missing" | "signed_out" | "other"; text: string }
/** as: its name in Connect, once the user chose it. suggest: a name there that clearly fits, for the user to confirm. */
export interface ClientHere { id: number; name: string; as: string; suggest: string; why: "" | "close" | "none" }
/** names: all of Connect's clients. */
export interface ClientsHere { clients: ClientHere[]; names: string[]; problem: string }

/** How often it looks whether there is something new to show, and tries again when another helper has this folder. */
const LOOK_MS = 500;
const AGAIN_MS = 3_000;
const LOST = "The key for your home can't be opened on this computer any more. In your home, remove this computer and add it again.";

class Desk {
  private readonly send: (m: FromDesk) => void;
  private readonly store: Store;
  private keys: Record<string, string> = {};
  private readonly keeping = new Map<number, (problem?: string) => void>();
  private count = 0;
  private on = false;
  private problem = "";
  private wrong: string[] = [];
  private looking: { stop: () => void } | null = null;
  private helper: Helper | null = null;
  private running: Promise<void> = Promise.resolve();
  private again: NodeJS.Timeout | undefined;
  private shown = "";
  private line: Promise<unknown> = Promise.resolve();

  constructor(folder: string | undefined, send: (m: FromDesk) => void) {
    this.send = send;
    const desk = this;
    this.store = new Store(folder, {
      get keys() {
        return desk.keys;
      },
      keep: (keys) => desk.keep(keys),
    });
    setInterval(() => this.show(), LOOK_MS).unref();
  }

  hear(m: ToDesk): void {
    if ("kept" in m) return this.keeping.get(m.kept)?.(m.problem);
    const answer = this.answer(m.what).then(
      (value) => this.send({ answer: m.ask, value }),
      (e: unknown) => {
        const plain = e instanceof Refused || e instanceof NoAnswer || e instanceof Removed || e instanceof InUse || e instanceof ConnectSays;
        // Anything unexpected is named without details, which could hold something private.
        this.send({ answer: m.ask, problem: plain ? e.message : `Something went wrong in the helper (${e instanceof Error ? e.name : "unknown"}). Try again.` });
      },
    );
    void answer.then(() => this.show());
  }

  private answer(a: Ask): Promise<unknown> {
    // Looking doesn't wait, and nothing waits for it: Connect can take a minute.
    if (a.do === "clients") return this.clients();
    if (a.do === "connect") return connectIs();
    if (a.do === "whose") return connectOf(this.store).whose(a.as);
    if (a.do === "plans") return Promise.all([CLAUDE, CODEX].map((name) => this.plan(name)));
    const done = this.line.then(() => this.act(a));
    this.line = done.catch(() => {});
    return done;
  }

  private async act(a: Ask): Promise<unknown> {
    const { store } = this;
    if (a.do === "open") {
      this.keys = a.keys;
      if (store.hasKeysInside()) await store.saveSettings(store.settings()!);
      return;
    }
    if (a.do === "end") return this.end();
    if (a.do === "sign-in") return openSignIn(a.ai, store.folder);
    if (a.do === "stop") {
      this.on = false;
      this.problem = "";
      return this.stop();
    }
    if (a.do === "start") {
      this.on = true;
      return this.start();
    }
    if (a.do === "add") {
      await addComputer(store, a, async () => a.key ?? "");
      this.problem = "";
      this.on = true;
      return this.start();
    }
    const saved = store.settings();
    if (!saved) throw new Refused("This computer isn't added to a home yet.");
    if (a.do === "check") return this.afresh();
    if (a.do === "leave") {
      this.on = false;
      await this.stop();
      await store.forgetHome();
      store.forgetGoogle();
      return;
    }
    if (a.do === "use") {
      await useAi(store, saved, a.ai, a.model || undefined, async () => a.key ?? "", !!a.key, a.limit);
      return this.afresh();
    }
    if (a.do === "drop") {
      await dropAi(store, saved, a.ai);
      return this.afresh();
    }
    if (a.do === "link") await linkClient(store, saved, connectOf(store), { id: a.client, name: a.name }, a.as);
    else if (a.do === "unlink") await unlinkClient(store, saved, a.client);
    // The home hears it from the helper, or right here while that is off.
    if (this.helper) await this.afresh();
    else await new HomeClient(saved).tell(await connectOf(store).report());
  }

  private async plan(name: string): Promise<Plan> {
    try {
      const a = await aiNamed(name, this.store.folder, undefined).ready!();
      return { name, is: !a ? "ready" : a.what === "missing" || a.what === "signed_out" ? a.what : "other", text: a?.detail ?? "" };
    } catch (e) {
      return { name, is: e instanceof NotStarted ? "missing" : "other", text: e instanceof NotStarted ? "" : `${name} couldn't be checked on this computer. Try again.` };
    }
  }

  private async clients(): Promise<ClientsHere> {
    const saved = this.store.settings();
    if (!saved) throw new Refused("This computer isn't added to a home yet.");
    const { clients } = await new HomeClient(saved).clients();
    let names: string[] = [], problem = "";
    try {
      names = namesIn(await connectOf(this.store).clients());
    } catch (e) {
      if (!(e instanceof ConnectSays)) throw e;
      problem = e.message;
    }
    const here = clients.map((c) => ({ id: c.id, name: c.name, as: saved.links?.find((l) => l.client === c.id)?.name ?? "" }));
    const fits = suggest(here, names);
    return { clients: here.map((c) => ({ ...c, ...(fits.get(c.id) ?? { suggest: "", why: "" as const }) })), names, problem };
  }

  /** A change of its AIs or clients counts from the next start. Finished work is kept. */
  private async afresh(): Promise<void> {
    if (!this.on) {
      const saved = this.store.settings();
      if (saved) await this.lookAtAis(saved);
      return;
    }
    await this.stop();
    await this.start();
  }

  private async start(): Promise<void> {
    if (this.helper) return;
    clearTimeout(this.again);
    const saved = this.store.settings();
    if (!saved) {
      this.problem = this.store.keysLost() ? LOST : this.problem;
      return;
    }
    let letGo: () => void;
    try {
      letGo = this.store.lock();
    } catch (e) {
      if (!(e instanceof InUse)) throw e;
      this.problem = "The helper is already running in another window on this computer. Close it there, and it goes on here.";
      this.again = setTimeout(() => {
        if (this.on) void this.answer({ do: "start" }).catch(() => {});
      }, AGAIN_MS);
      return;
    }
    this.problem = "";
    this.wrong = [];
    const helper = helperOf(this.store, saved, (line) => this.send({ line, at: Date.now() }));
    this.helper = helper;
    this.running = helper.run().catch(async (e: unknown) => {
      if (e instanceof Removed) {
        await this.store.forgetHome();
        this.store.forgetGoogle();
        this.on = false;
        this.problem = e.message;
        return;
      }
      // The app starts it again, after a while.
      this.send({ line: `Something went wrong in the helper (${e instanceof Error ? e.name : "unknown"}). Finished work is safe.`, at: Date.now() });
      setImmediate(() => process.exit(1));
    }).finally(() => {
      letGo();
      this.helper = null;
    });
    void this.lookAtAis(saved).catch(() => {});
  }

  private lookAtAis(saved: Settings): Promise<void> {
    this.looking?.stop();
    const looking = lookUntilKnown(() => inTheWayOf(this.store, saved), (w) => (this.wrong = w));
    this.looking = looking;
    return looking.first;
  }

  private async stop(): Promise<void> {
    clearTimeout(this.again);
    this.looking?.stop();
    this.helper?.stop();
    await this.running;
  }

  private async end(): Promise<void> {
    this.on = false;
    await this.stop();
    setImmediate(() => process.exit(0));
  }

  /** The app is gone without a word, so it crashed or was ended. The work under way stops, and the app starts again. */
  async alone(app: string[]): Promise<void> {
    await Promise.race([this.stop(), new Promise((r) => setTimeout(r, 30_000))]);
    // Not when it is just being replaced or removed.
    await new Promise((r) => setTimeout(r, AGAIN_MS));
    if (app.length && existsSync(app[0])) spawn(app[0], app.slice(1), { detached: true, stdio: "ignore" }).unref();
    process.exit(0);
  }

  private keep(keys: Record<string, string>): Promise<void> {
    const n = ++this.count;
    return new Promise((done, no) => {
      this.keeping.set(n, (problem) => {
        this.keeping.delete(n);
        if (problem) return no(new Refused(problem));
        this.keys = keys;
        done();
      });
      this.send({ keep: n, keys });
    });
  }

  private show(): void {
    const saved = this.store.settings();
    const at = this.helper?.now() ?? { jobs: [], change: false, reached: null, unsent: 0 };
    const now: Now = {
      ...at, on: this.on, working: !!this.helper, problem: this.problem,
      home: saved && { address: saved.home, name: saved.name, atOnce: saved.atOnce },
      ais: (saved?.ais ?? []).map((name, i) => {
        const spent = isCounted(name) ? spentBy(this.store.folder, name) : null;
        return { name, model: saved!.chosen?.[name]?.model ?? "", wrong: this.wrong[i] ?? "", ...(spent ? { spent: spentWords(spent) } : {}) };
      }),
    };
    const text = JSON.stringify(now);
    if (text === this.shown) return;
    this.shown = text;
    this.send({ now });
  }
}

if (process.send) {
  process.env.PATH = widerPath();
  const [folder, ...app] = process.argv.slice(2);
  const desk = new Desk(folder || undefined, (m) => {
    // The app can be gone a moment before this hears it.
    if (process.connected) process.send!(m, () => {});
  });
  process.on("message", (m) => desk.hear(m as ToDesk));
  process.on("disconnect", () => void desk.alone(app));
}
