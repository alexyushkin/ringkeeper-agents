// What the home reads and writes on Cloudflare. The free plan counts every row that is read, for the whole account, so
// finished work may not make anything slower that runs often.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Overview } from "../src/core.ts";
import type { Item, Job, NextAnswer } from "../src/shared/types.ts";
import type { Cost } from "./cost/worker.ts";
import { finishedWork, moreTeams } from "./history.ts";
import { backToVersion4, testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

describe("rows read on Cloudflare's simulator", { timeout: 180_000 }, () => {
  const folder = mkdtempSync(join(tmpdir(), "agents-cost-"));
  let simulator: ChildProcess, url = "";

  before(async () => {
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as AddressInfo).port;
        s.close(() => done(p));
      });
    });
    url = `http://127.0.0.1:${port}`;
    simulator = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--config", "test/cost/wrangler.jsonc", "--local", "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0", "--persist-to", folder], {
      cwd: join(import.meta.dirname, ".."), windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", NO_COLOR: "1", X_LOCAL_OBSERVABILITY: "false" },
    });
    let out = "";
    for (const s of [simulator.stdout!, simulator.stderr!]) s.on("data", (d) => (out += d));
    for (const end = Date.now() + 90_000; !(await fetch(url, { method: "POST", body: '["nothing"]' }).then((r) => r.ok, () => false)); ) {
      if (simulator.exitCode !== null || Date.now() > end) throw new Error(`The simulator didn't start:\n${out}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  });

  after(async () => {
    const gone = new Promise((r) => simulator.once("close", r));
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(simulator.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-simulator.pid!, "SIGKILL");
    await gone;
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {});
  });

  /** One home with so much finished work: first nothing goes on, then a team makes 6 results and the reviewer checks them. */
  async function costs(finished: number): Promise<{ name: string; cost: Cost }[]> {
    const all: { name: string; cost: Cost }[] = [];
    const ask = async (what: string, ...args: unknown[]) => {
      const r = await fetch(`${url}/${finished}`, { method: "POST", body: JSON.stringify([what, ...args]) });
      assert.equal(r.status, 200, what);
      return (await r.json()) as Cost;
    };
    const call = async <T>(what: string, ...args: unknown[]) => {
      const cost = await ask(what, ...args);
      all.push({ name: what, cost });
      return cost.value as T;
    };
    const look = async (run: number, on: number[] = []) => {
      for (const [what, ...args] of [["nextWake"], ["tick"], ["overview", on], ["runPage", run, on], ["syncAlerts", on]] as [string, ...unknown[]][]) await call(what, ...args);
    };
    await ask("fill", finished);
    // Its number is written down here once, so this one may take longer.
    const { value } = await ask("overview");
    assert.equal((value as Overview).work.pages, finished / 5);
    await ask("wake");
    await look(finished);
    await ask("addPairing", "code");
    const me = ((await ask("pair", "code", "key", "Laptop", ["ai-one"])).value as { id: number }).id;
    const run = ((await ask("ask", 1, "Find 6 made-up suppliers", "request-0001")).value as { id: number }).id;
    for (let i = 0; ; i++) {
      assert.ok(i < 10, "it comes to an end");
      const next = await call<NextAnswer>("next", me, false, [], [me], { changes: true });
      if (next.status !== "job") break;
      const job: Job = next.job, at = { job: job.id, handover: job.handover, ai: "ai-one" };
      for (const n of job.kind === "member" ? job.left : []) {
        const item: Item = { title: `Supplier ${n}`, text: "A made-up supplier.", points: [], sources: [], decisions: [], questions: [] };
        await call("save", me, { ...at, n, item });
        await call("alive", me, job.id, job.handover);
        await look(run, [me]);
      }
      await call("finish", me, { ...at, ...(job.kind === "review" ? { verdicts: job.check!.map((c) => ({ n: c.n, ok: true, notes: "" })) }
        : job.kind === "lead" ? { move: job.results.length ? { do: "answer", text: "Here they are." } : { do: "give_work", jobs: [{ member: "Mia", title: "Find", instructions: "Find them.", items: 6 }] } } : {}) });
    }
    const { value: end } = await ask("overview");
    assert.equal((end as Overview).runs[0].status, "done");
    return all;
  }

  test("ten times as much finished work reads no more", async (t) => {
    const [small, large] = await Promise.all([costs(20), costs(200)]);
    assert.deepEqual(large.map((c) => c.name), small.map((c) => c.name));
    small.forEach(({ name, cost }, i) => {
      const more = large[i].cost;
      // Some room for what hangs on one team or one page. In proportion, it would be ten times as much.
      assert.ok(more.read <= cost.read * 1.1 + 60, `${name}, call ${i + 1}: ${cost.read} rows with 20 finished works, ${more.read} with 200. The most:\n${more.queries.slice(0, 3).map(([q, n]) => `${n}: ${q}`).join("\n")}`);
      assert.equal(more.written, cost.written, name);
    });
    const sum = (l: typeof small, what: "read" | "written") => l.reduce((n, c) => n + c.cost[what], 0);
    t.diagnostic(`With 20 finished works: ${sum(small, "read")} rows read, ${sum(small, "written")} written. With 200: ${sum(large, "read")} and ${sum(large, "written")}.`);
  });
});

describe("a home from before", () => {
  const indexes = (h: TestHome) => h.sql("SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name");
  const tables = (h: TestHome) => h.sql("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name");
  const rows = (h: TestHome) => tables(h).map(({ name }) => [name, h.sql(`SELECT * FROM ${name}`)]);
  /** Takes back what 0.1.35 added. */
  const before0135 = ({ sql }: TestHome) => {
    for (const i of ["agents_of_team", "runs_working", "tasks_by_status", "actions_by_run", "steps_of_project", "steps_open", "tries_by_run", "pairs_open"]) sql(`DROP INDEX ${i}`);
    sql("CREATE INDEX tasks_open ON tasks (id) WHERE status IN ('waiting', 'working')");
    sql("CREATE INDEX tasks_asking ON tasks (id) WHERE status IN ('asking', 'changing')");
  };

  test("gets the new indexes on its next start, and keeps every row and table as it is", () => {
    const fresh = indexes(testHome()), h = testHome();
    moreTeams(h.sql);
    finishedWork(h.sql, 30, h.clock.now);
    h.core.ask(1, "Find made-up suppliers", "request-0001");
    before0135(h);
    const had = [tables(h), rows(h)];
    h.reopen();
    assert.deepEqual(indexes(h), fresh);
    assert.deepEqual([tables(h), rows(h)], had);
    assert.equal(h.reopen().overview().runs[0].status, "working");
  });

  test("a much older one gets them too, once its columns are there", () => {
    const h = testHome();
    h.core.ask(1, "Find made-up suppliers", "request-0001");
    before0135(h);
    backToVersion4(h.sql);
    const core = h.reopen();
    assert.deepEqual(indexes(h), indexes(testHome()));
    assert.equal(core.overview().runs[0].request, "Find made-up suppliers");
  });
});

test("a team's agents are found without reading everybody else's", () => {
  const plan = testHome().sql("EXPLAIN QUERY PLAN SELECT name, role FROM agents WHERE team_id = 1 AND current = 1 ORDER BY id").map((r) => String(r.detail));
  assert.deepEqual(plan.filter((p) => p.startsWith("SCAN")), []);
});

test("the number of works stays right when it is written down, the home sleeps, and works are deleted", () => {
  const h = testHome();
  moreTeams(h.sql);
  finishedWork(h.sql, 101, h.clock.now);
  const pages = (core = h.reopen()) => core.overview().work.pages;
  assert.equal(pages(), 21);
  const core = h.reopen();
  // The step's own work can't be deleted alone, so one of a deleted project.
  core.deleteRun(100);
  assert.equal(pages(core), 20);
  assert.equal(pages(), 20);
  finishedWork(h.sql, 3, h.clock.now);
  assert.equal(pages(core), 21);
  // One that came after the number was written down.
  core.deleteRun(104);
  core.deleteRun(103);
  core.deleteRun(102);
  assert.equal(pages(core), 20);
  assert.equal(pages(), 20);
});
