// The whole thing as a user has it: the home on Cloudflare's own simulator (on this computer, no account), the helper as
// its own program, and the calls the page makes. Only the AIs are made up.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Overview, RunPage } from "../../home/src/core.ts";
import { asked, newFolder, removeFolder, runHelper, setPractice, until } from "./kit.ts";

const HOME = fileURLToPath(new URL("../../home/", import.meta.url));
const PASSWORD = "a-made-up-password";
const HOLD_SECONDS = 6;
const folders: string[] = [];
const children: ChildProcess[] = [];
const folder = () => (folders.push(newFolder()), folders.at(-1)!);
const data = folder();
let port = 0;
let url = "";
let cookie = "";
let simulator: ChildProcess;

const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = (s.address() as AddressInfo).port;
    s.close(() => done(p));
  });
});

async function startHome(): Promise<void> {
  simulator = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--local", "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0", "--persist-to", data,
    "--var", `HOME_PASSWORD:${PASSWORD}`, "--var", `TEST_HOLD_SECONDS:${HOLD_SECONDS}`, "--var", "TEST_MEASURE:1"], {
    cwd: HOME, windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", NO_COLOR: "1" },
  });
  let out = "";
  simulator.stdout!.on("data", (d) => (out += d));
  simulator.stderr!.on("data", (d) => (out += d));
  await until("the simulator", async () => {
    if (simulator.exitCode !== null) throw new Error(`The simulator stopped:\n${out}`);
    return fetch(url).then((r) => r.ok, () => false);
  }, 60);
}

async function stopHome(): Promise<void> {
  const gone = new Promise((r) => simulator.once("close", r));
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(simulator.pid), "/T", "/F"], { stdio: "ignore" });
  else process.kill(-simulator.pid!, "SIGKILL");
  await gone;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${url}/api/${path}`, { headers: { Cookie: cookie, Origin: url }, ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });
  assert.equal(r.status, 200, path);
  return (await r.json()) as T;
}

async function addComputer(name: string, ai: "one" | "two"): Promise<string> {
  const f = folder();
  const { code } = await api<{ code: string }>("pairing", {});
  const p = runHelper(["pair", url, code, "--name", name, "--ai", ai, "--folder", f]);
  assert.equal(await p.ended, 0, p.out());
  return f;
}

function start(f: string) {
  const h = runHelper(["start", "--folder", f]);
  children.push(h.child);
  return h;
}

const ask = (request: string) => api<{ id: number }>("runs", { team: 1, request, once: crypto.randomUUID() });
const page = (id: number) => api<RunPage>(`runs/${id}`);
const online = async (name: string) => (await api<Overview>("overview")).helpers.some((h) => h.name === name && h.online);

before(async () => {
  port = await freePort();
  url = `http://127.0.0.1:${port}`;
  await startHome();
  const r = await fetch(`${url}/sign-in`, { method: "POST", redirect: "manual", headers: { Origin: url }, body: new URLSearchParams({ password: PASSWORD }) });
  assert.equal(r.status, 303);
  cookie = r.headers.get("set-cookie")!.split(";")[0];
});

after(async () => {
  for (const c of children) c.kill("SIGKILL");
  if (simulator.exitCode === null) await stopHome();
  await Promise.all(folders.map(removeFolder));
});

test("laptop A does 4 of 10 and is switched off; laptop B, on another AI, finishes; the home restarts and keeps it all", { timeout: 300_000 }, async (t) => {
  const a = await addComputer("Laptop A", "one");
  setPractice(a, { at: { 5: "hang" } });
  const A = start(a);
  await until("A to be online", () => online("Laptop A"));

  // A asks by itself only every 10 minutes while connected, so a quick start means the live signal arrived.
  const began = Date.now();
  const { id } = await ask("Find 10 suppliers of paper bags for a made-up bakery");
  await until("A to start", () => asked(a).length > 0);
  t.diagnostic(`From asking to the AI starting: ${Date.now() - began} ms`);
  const job = async () => (await page(id)).jobs.find((j) => j.kind === "member");
  await until("4 results", async () => (await job())?.done.length === 4 && asked(a).at(-1) === "5");

  const b = await addComputer("Laptop B", "two");
  const B = start(b);
  await until("B to be online", () => online("Laptop B"));
  assert.equal(asked(b).length, 0, "A still has the job");
  A.child.kill("SIGKILL");
  await A.ended;
  const died = Date.now();
  // Nobody tells the home that A died. Its own timer notices, and it tells B.
  await until("B to take over", () => asked(b).length > 0);
  t.diagnostic(`From A being killed to B starting: ${Date.now() - died} ms (the test waits ${HOLD_SECONDS} seconds for a silent helper; the real home waits 5 minutes)`);
  await until("the answer", async () => (await page(id)).status === "done");

  const end = await page(id);
  const done = end.jobs[1].done;
  assert.deepEqual(done.map((d) => `${d.n} ${d.helper} ${d.ai}`), [
    ...[1, 2, 3, 4].map((n) => `${n} Laptop A Practice AI one`), ...[5, 6, 7, 8, 9, 10].map((n) => `${n} Laptop B Practice AI two`),
  ]);
  assert.deepEqual(asked(b), ["5", "6", "7", "8", "9", "10", "check", "lead"]);
  assert.match(end.answer!, /10 made-up results/);
  const m = (await (await fetch(`${url}/test/measure`)).json()) as { calls: number; rowsRead: number; rowsWritten: number; timers: number };
  t.diagnostic(`This whole run on the simulator: ${m.rowsWritten} rows written, ${m.rowsRead} rows read, ${m.calls} calls, ${m.timers} timers`);

  // The home starts again on the same data, as after an update. B reconnects by itself.
  await stopHome();
  await startHome();
  assert.equal(JSON.stringify(await page(id)), JSON.stringify(end));
  await until("B to reconnect", () => online("Laptop B"));
  // Sent back too often: the user decides on the page, and B hears at once that it can go on.
  const next = await ask("Find 2 more, always send back 1");
  await until("the question", async () => (await page(next.id)).jobs[1]?.status === "asking");
  const [open] = (await page(next.id)).jobs[1].done;
  assert.deepEqual(await api(`runs/${next.id}/decide`, { job: (await page(next.id)).jobs[1].id, n: 1, version: open.version, do: "edit", title: "Mine", text: "Written by the user" }), { left: 0 });
  await until("the next answer", async () => (await page(next.id)).status === "done");
  assert.match((await page(next.id)).answer!, /1\. Mine/);

  // Removed in the home: the program stops by itself.
  const { helpers } = await api<Overview>("overview");
  await api(`helpers/${helpers.find((h) => h.name === "Laptop B")!.id}/remove`, {});
  assert.equal(await B.ended, 3, B.out());
  assert.match(B.out(), /was removed from the home/);
});

test("two helpers ask at the same moment: one gets the job", { timeout: 120_000 }, async () => {
  const keys: string[] = [];
  for (const name of ["Laptop C", "Laptop D"]) {
    const { code } = await api<{ code: string }>("pairing", {});
    const r = await fetch(`${url}/helper/pair`, { method: "POST", body: JSON.stringify({ code, name, ais: ["Practice AI one"] }) });
    keys.push(((await r.json()) as { key: string }).key);
  }
  for (let i = 0; i < 10; i++) {
    const { id } = await ask(`Request ${i}`);
    const got = await Promise.all(keys.map(async (k) => ((await (await fetch(`${url}/helper/next`, { method: "POST", headers: { Authorization: `Bearer ${k}` }, body: "{}" })).json()) as { status: string }).status));
    assert.deepEqual(got.sort(), ["job", "nothing"]);
    await api(`runs/${id}/stop`, {});
  }
});
