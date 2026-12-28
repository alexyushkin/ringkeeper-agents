// The home on Cloudflare: one storage object with SQLite. All the rules are in core.ts; this file only connects them
// to Cloudflare's storage, timer and live connections.
import { DurableObject } from "cloudflare:workers";
import type { CallName } from "./app.ts";
import { Core, HOLD } from "./core.ts";
import type { Row } from "./core.ts";
import { KeyRing } from "./google.ts";
import { OwnWork } from "./own.ts";
import type { OwnAsk } from "./own.ts";
import { sendAlerts } from "./push.ts";
import { Problem } from "./shared/check.ts";
import { Updates } from "./updates.ts";
import type { ShownUpdates, UpdatesAsk } from "./updates.ts";
import type { ShownModels } from "./model-news.ts";

export interface Env {
  HOME: DurableObjectNamespace<HomeObject>;
  HOME_PASSWORD?: string;
  /** Keeps the keys for what was read from Google, outside the storage that can be restored. */
  KEYS?: KVNamespace;
  /** Cloudflare's own AIs, only for turning speech into text. release/put.mjs adds it. */
  AI?: Ai;
  /** For tests only: a shorter wait before a silent helper's job moves on. */
  TEST_HOLD_SECONDS?: string;
  /** For tests only: count the rows read and written. */
  TEST_MEASURE?: string;
  /** For tests only: a shorter wait before the phone hears of a computer that is off. */
  TEST_TOLD_SECONDS?: string;
  /** For tests only: a made-up place that takes alerts. */
  TEST_ALERTS_TO?: string;
  /** For tests only: made-up AIs on the same computer, in place of every service the home asks. */
  TEST_OPENROUTER?: string;
  /** For tests only: a made-up GitHub and Cloudflare on the same computer. */
  TEST_UPDATES?: string;
}

export class HomeObject extends DurableObject<Env> {
  private readonly core: Core;
  private readonly keys: KeyRing;
  private readonly own: OwnWork;
  private readonly updates: Updates;
  private wake: number | null | undefined;
  private readonly measured = { calls: 0, rowsRead: 0, rowsWritten: 0, timers: 0 };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = (q: string, ...args: (string | number | null)[]): Row[] => {
      const cursor = ctx.storage.sql.exec(q, ...args);
      const rows = cursor.toArray() as Row[];
      this.measured.rowsRead += cursor.rowsRead;
      this.measured.rowsWritten += cursor.rowsWritten;
      return rows;
    };
    const hold = Number(env.TEST_HOLD_SECONDS) > 0 ? Number(env.TEST_HOLD_SECONDS) * 1000 : HOLD;
    this.keys = new KeyRing(env.KEYS);
    this.core = new Core(sql, Date.now, (fn) => ctx.storage.transactionSync(fn), hold, this.keys.get, Number(env.TEST_TOLD_SECONDS) > 0 ? Number(env.TEST_TOLD_SECONDS) * 1000 : undefined);
    this.own = new OwnWork({ core: this.core, ring: this.keys, store: env.KEYS, online: () => this.online(), now: Date.now, url: env.TEST_OPENROUTER });
    this.updates = new Updates({ core: this.core, store: env.KEYS, now: Date.now, news: () => this.ring("page"), url: env.TEST_UPDATES });
    // Answered by Cloudflare without waking this object, so quiet connections cost no running time.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async call(name: CallName, args: unknown[]): Promise<{ value: unknown } | { problem: string }> {
    this.measured.calls++;
    try {
      const all = name === "overview" ? [this.online(), args[1], args[2]] : name === "runPage" ? [args[0], this.online()] : name === "claudeAsk" ? [args[0], args[1], this.online()] : name === "next" ? [...args.slice(0, 3), this.online(), args[4]] : args;
      const value = await this.keys.call(this.core, name, () => (this.core[name] as (...a: unknown[]) => unknown).apply(this.core, all));
      if (name === "removeHelper") for (const ws of this.ctx.getWebSockets(`helper:${args[0]}`)) ws.close(4001, "removed");
      return { value };
    } catch (e) {
      if (e instanceof Problem) return { problem: e.message };
      throw e;
    } finally {
      await this.after();
    }
  }

  /** The user adds, changes or takes away the key for the home's own work. */
  async ownWork(ask: OwnAsk): Promise<{ value: unknown } | { problem: string }> {
    try {
      return { value: await this.own.set(ask) };
    } catch (e) {
      if (e instanceof Problem) return { problem: e.message };
      throw e;
    } finally {
      await this.after();
    }
  }

  /** New versions of the home. The page never waits for GitHub: it is told when there is something new. */
  async newVersions(ask: UpdatesAsk): Promise<{ value: ShownUpdates } | { problem: string }> {
    try {
      const value = await this.updates.ask(ask);
      if (ask.do === "look") this.ctx.waitUntil(this.updates.look());
      return { value };
    } catch (e) {
      if (e instanceof Problem) return { problem: e.message };
      throw e;
    }
  }

  /** The page about AI models. now: the user asks for the newest notes. */
  async models(now: boolean): Promise<{ value: ShownModels } | { problem: string }> {
    try {
      const value = await this.updates.models(now);
      this.ctx.waitUntil(this.updates.look());
      return { value };
    } catch (e) {
      if (e instanceof Problem) return { problem: e.message };
      throw e;
    }
  }

  async measure(): Promise<HomeObject["measured"] | null> {
    return this.env.TEST_MEASURE ? this.measured : null;
  }

  /** Opens a live connection. It only ever says "look": everything that matters goes through ordinary requests. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("This address needs a live connection.", { status: 426 });
    const who = request.headers.get("X-Live") ?? "";
    const { 0: theirs, 1: ours } = new WebSocketPair();
    // A computer has one connection: a new one replaces the last.
    if (who !== "page") for (const old of this.ctx.getWebSockets(who)) old.close(4000, "replaced");
    this.ctx.acceptWebSocket(ours, [who === "page" ? "page" : "helper", who]);
    if (who !== "page") this.ring("page");
    return new Response(null, { status: 101, webSocket: theirs });
  }

  webSocketMessage(): void {
    // Nothing sent over a live connection is ever acted on.
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    if (!this.ctx.getTags(ws).includes("helper")) return;
    this.ring("page");
    // A job may have waited for this computer's AI. Now another one may go on with the backup.
    this.ring("helper");
    // From now on work may wait for this computer.
    await this.after(true);
  }

  async alarm(): Promise<void> {
    this.measured.timers++;
    this.wake = null;
    await this.keys.call(this.core, "tick", () => this.core.tick());
    // Every step gets a timer of its own, because Cloudflare limits how much one of them may ask for.
    // The timer doesn't wait for it, so whatever else is due isn't late. A step takes less than the 15 minutes it may.
    if (((await this.own.due()) ?? Infinity) <= Date.now()) this.ctx.waitUntil(this.own.step().then(() => this.after(true)));
    await this.after(true);
  }

  private online(): number[] {
    // One that is just closing can still be among them.
    return this.ctx.getWebSockets("helper").filter((ws) => ws.readyState === WebSocket.OPEN).flatMap((ws) => this.ctx.getTags(ws)).map((t) => Number(/^helper:(\d+)$/.exec(t)?.[1])).filter(Boolean);
  }

  private ring(tag: string): void {
    for (const ws of this.ctx.getWebSockets(tag)) {
      try {
        ws.send("look");
      } catch {
        // Closed in the meantime. It asks again when it reconnects.
      }
    }
  }

  /** changed: something may be different that the home's own data doesn't show, such as the time or who is connected. */
  private async after(changed = false): Promise<void> {
    const { look, news } = this.core.takeSignals();
    if (look) this.ring("helper");
    if (look) this.ctx.waitUntil(this.own.glance());
    if (news) this.ring("page");
    await this.alerts(news || changed);
    const all = [this.core.nextWake(), await this.own.due()].filter((at) => at !== null);
    if (!all.length) return;
    // What is overdue still gets a moment, so it is compared with that. Else every look at the page would push it back.
    const due = Math.max(Math.min(...all), Date.now() + 1000);
    // Only moved earlier, never later: a timer that goes off too soon finds nothing to do and is set again.
    // Setting it costs a written row, and a working helper pushes the time back with every save.
    if (this.wake === undefined) this.wake = await this.ctx.storage.getAlarm();
    if (this.wake === null || due < this.wake) {
      this.wake = due;
      await this.ctx.storage.setAlarm(this.wake);
    }
  }

  /** Alerts never hold up or spoil what was asked for. One that isn't sent is due again in a minute. */
  private async alerts(look: boolean): Promise<void> {
    try {
      if (look) await this.keys.with(this.core, () => this.core.syncAlerts(this.online()));
      const due = this.core.alertsDue();
      // What came up in the meantime is looked at right after.
      if (due.length) this.ctx.waitUntil(sendAlerts(this.core, due, Date.now).then(() => this.after(true)));
    } catch {
      console.error("The home couldn't get the alerts ready.");
    }
  }
}
