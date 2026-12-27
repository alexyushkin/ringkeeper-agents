// The whole home without Cloudflare: the same routes and logic, over Node's own web server.
// There are no live connections here, so helpers fall back to asking.
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import { handle } from "../src/app.ts";
import type { Home } from "../src/app.ts";
import type { Hear } from "../src/hear.ts";
import { OwnWork } from "../src/own.ts";
import type { OwnParts } from "../src/own.ts";
import { Problem } from "../src/shared/check.ts";
import { Updates } from "../src/updates.ts";
import type { UpdatesParts } from "../src/updates.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

/** The files anyone may load, as Cloudflare names them. */
const TYPES: Record<string, string> = { ".mjs": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/vnd.microsoft.icon", ".webmanifest": "application/manifest+json" };
export const PASSWORD = "a-made-up-password";

/** The home's own work, as home.ts sets it up. A test does the steps by hand. */
export const ownWork = (t: TestHome, more: Partial<OwnParts> = {}): OwnWork => new OwnWork({
  core: t.core, ring: t.ring(), online: () => [], now: () => t.clock.now,
  store: { get: async (k) => t.keys.get(k) ?? null, put: async (k, v) => void t.keys.set(k, v), delete: async (k) => void t.keys.delete(k) }, ...more,
});

export const updatesOf = (t: TestHome, more: Partial<UpdatesParts> = {}): Updates => new Updates({
  core: t.core, now: () => t.clock.now, news: () => {}, send: async () => ({ status: 404, header: () => null, text: "" }),
  store: { get: async (k) => t.keys.get(k) ?? null, put: async (k, v) => void t.keys.set(k, v), delete: async (k) => void t.keys.delete(k) }, ...more,
});

export function plainHome(t: TestHome, own = ownWork(t), updates = updatesOf(t)): Home {
  return {
    async updates(ask) {
      try {
        const value = await updates.ask(ask);
        if (ask.do === "look") await updates.look();
        return { value };
      } catch (e) {
        if (e instanceof Problem) return { problem: e.message };
        throw e;
      }
    },
    async models(now) {
      try {
        return { value: await updates.models(now) };
      } catch (e) {
        if (e instanceof Problem) return { problem: e.message };
        throw e;
      }
    },
    async own(ask) {
      try {
        return { value: await own.set(ask) };
      } catch (e) {
        if (e instanceof Problem) return { problem: e.message };
        throw e;
      }
    },
    async call(name, ...args) {
      try {
        return { value: await t.ring().call(t.core, name, () => (t.core[name] as (...a: unknown[]) => never).apply(t.core, args)) };
      } catch (e) {
        if (e instanceof Problem) return { problem: e.message };
        throw e;
      }
    },
    async live() {
      return new Response("No live connections here.", { status: 426 });
    },
  };
}

export async function startLocalHome(hold?: number, reviewer = false, more: Partial<OwnParts> = {}, updates: Partial<UpdatesParts> = {}, hear?: Hear) {
  const t = testHome(hold, reviewer);
  // Real time, from the test clock's start, plus whatever a test adds.
  const began = Date.now() - t.clock.now;
  Object.defineProperty(t.clock, "now", { get: () => Date.now() - began + shift.ms, set: () => {} });
  const shift = { ms: 0 };
  const own = ownWork(t, more);
  const home = plainHome(t, own, updatesOf(t, updates));
  /** Set by a test to answer as if the internet were down. */
  const net = { down: false, seen: [] as string[], drop: null as null | ((path: string) => boolean) };
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (b: Buffer) => parts.push(b));
    req.on("end", async () => {
      if (net.down) return req.socket.destroy();
      // As Cloudflare does, before the home is asked.
      if (/^\/(?:pdf\/)?\w[\w.-]*$/.test(req.url ?? "")) {
        const file = join(import.meta.dirname, "../public", req.url!);
        if (existsSync(file)) return res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
      }
      const body = Buffer.concat(parts);
      const r = await handle(
        new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: body.length ? body : undefined }),
        { password: PASSWORD, now: () => t.clock.now, hear }, home,
      );
      net.seen.push(`${req.method} ${req.url} ${r.status}`);
      // The home did it, but its answer never arrives.
      if (net.drop?.(req.url ?? "")) return req.socket.destroy();
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    ...t, own, net, shift, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
}
