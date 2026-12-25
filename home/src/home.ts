// The home on Cloudflare: one storage object with SQLite. All the rules are in core.ts; this file only connects them
// to Cloudflare's storage, timer and live connections.
import { DurableObject } from "cloudflare:workers";
import type { CallName } from "./app.ts";
import { Core, HOLD } from "./core.ts";
import type { Row } from "./core.ts";
import { KeyRing } from "./google.ts";
import { Problem } from "./shared/check.ts";

export interface Env {
  HOME: DurableObjectNamespace<HomeObject>;
  HOME_PASSWORD?: string;
  /** Keeps the keys for what was read from Google, outside the storage that can be restored. */
  KEYS?: KVNamespace;
  /** For tests only: a shorter wait before a silent helper's job moves on. */
  TEST_HOLD_SECONDS?: string;
  /** For tests only: count the rows read and written. */
  TEST_MEASURE?: string;
}

export class HomeObject extends DurableObject<Env> {
  private readonly core: Core;
  private readonly keys: KeyRing;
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
    this.core = new Core(sql, Date.now, (fn) => ctx.storage.transactionSync(fn), hold, this.keys.get);
    // Answered by Cloudflare without waking this object, so quiet connections cost no running time.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async call(name: CallName, args: unknown[]): Promise<{ value: unknown } | { problem: string }> {
    this.measured.calls++;
    try {
      const all = name === "overview" ? [this.online()] : name === "runPage" ? [args[0], this.online()] : name === "next" ? [...args.slice(0, 3), this.online(), args[4]] : args;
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

  webSocketClose(ws: WebSocket): void {
    if (!this.ctx.getTags(ws).includes("helper")) return;
    this.ring("page");
    // A job may have waited for this computer's AI. Now another one may go on with the backup.
    this.ring("helper");
  }

  async alarm(): Promise<void> {
    this.measured.timers++;
    this.wake = null;
    await this.keys.call(this.core, "tick", () => this.core.tick());
    await this.after();
  }

  private online(): number[] {
    return this.ctx.getWebSockets("helper").flatMap((ws) => this.ctx.getTags(ws)).map((t) => Number(/^helper:(\d+)$/.exec(t)?.[1])).filter(Boolean);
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

  private async after(): Promise<void> {
    const { look, news } = this.core.takeSignals();
    if (look) this.ring("helper");
    if (news) this.ring("page");
    const due = this.core.nextWake();
    if (due === null) return;
    // Only moved earlier, never later: a timer that goes off too soon finds nothing to do and is set again.
    // Setting it costs a written row, and a working helper pushes the time back with every save.
    if (this.wake === undefined) this.wake = await this.ctx.storage.getAlarm();
    if (this.wake === null || due < this.wake) {
      this.wake = Math.max(due, Date.now() + 1000);
      await this.ctx.storage.setAlarm(this.wake);
    }
  }
}
