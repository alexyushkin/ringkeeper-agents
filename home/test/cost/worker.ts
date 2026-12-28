// The home's logic on Cloudflare's own storage, for cost.test.ts: it calls one thing at a time and says which query read
// how many rows. Each path is a home of its own.
import { DurableObject } from "cloudflare:workers";
import { Core } from "../../src/core.ts";
import type { Row, Value } from "../../src/core.ts";
import { finishedWork, moreTeams } from "../history.ts";

export interface Cost { value: unknown; read: number; written: number; queries: [query: string, read: number][] }
interface Env { HOME: DurableObjectNamespace<CountedHome> }

export class CountedHome extends DurableObject<Env> {
  private core: Core | null = null;
  private now = Date.UTC(2027, 0, 4, 9);
  private written = 0;
  private read = new Map<string, number>();

  private sql = (q: string, ...args: Value[]): Row[] => {
    const cursor = this.ctx.storage.sql.exec(q, ...args), rows = cursor.toArray() as Row[];
    this.read.set(q, (this.read.get(q) ?? 0) + cursor.rowsRead);
    this.written += cursor.rowsWritten;
    return rows;
  };

  async fetch(request: Request): Promise<Response> {
    const [what, ...args] = (await request.json()) as [string, ...unknown[]];
    this.now += 1000;
    // "wake": it slept, as it does between two looks at the page, and keeps only what is stored.
    if (!this.core || what === "wake") this.core = new Core(this.sql, () => this.now, (fn) => this.ctx.storage.transactionSync(fn));
    if (what === "fill") {
      moreTeams(this.sql);
      finishedWork(this.sql, Number(args[0]), this.now);
      this.sql("INSERT INTO phones (name, address, key, auth, added_at) VALUES ('Phone', 'https://alerts.example.com', '', '', 1)");
    }
    this.read.clear();
    this.written = 0;
    const call = (this.core as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>)[what];
    const value = call?.apply(this.core, args) ?? null;
    const queries = [...this.read].toSorted((a, b) => b[1] - a[1]);
    return Response.json({ value, read: queries.reduce((n, [, r]) => n + r, 0), written: this.written, queries } satisfies Cost);
  }
}

export default { fetch: (request: Request, env: Env) => env.HOME.getByName(new URL(request.url).pathname).fetch(request) };
