// The whole thing as a user has it: the home on Cloudflare's own simulator (on this computer, no account), the helper as
// its own program, and the calls the page makes. Only the AIs are made up.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Overview } from "../../home/src/core.ts";
import type { Job } from "../../home/src/shared/types.ts";
import type { TeamPage } from "../../home/src/teams.ts";
import { asked, setPractice, until } from "./kit.ts";
import { HOLD_SECONDS, SimulatedHome } from "./simulated-home.ts";

let home: SimulatedHome;
before(async () => {
  home = await new SimulatedHome().open();
});
after(() => home.close());

test("the logo and every icon load without a sign-in, as the right kind of file", async () => {
  const types = {
    "icon.svg": "image/svg+xml", "mark-for-light.svg": "image/svg+xml", "mark-for-dark.svg": "image/svg+xml", "logo-for-light.svg": "image/svg+xml", "logo-for-dark.svg": "image/svg+xml", "icon-64.png": "image/png",
    "apple-touch-icon.png": "image/png", "icon-192.png": "image/png", "icon-512.png": "image/png", "icon-maskable-512.png": "image/png", "manifest.webmanifest": "application/manifest+json",
  };
  for (const [f, type] of Object.entries(types)) {
    const r = await fetch(`${home.url}/${f}`, { redirect: "manual" });
    assert.deepEqual([f, r.status, r.headers.get("Content-Type")?.split(";")[0]], [f, 200, type]);
    assert.ok((await r.arrayBuffer()).byteLength > 300, f);
  }
  assert.equal((await fetch(`${home.url}/api/overview`)).status, 401);
});

test("laptop A does 4 of 10 and is switched off; laptop B, on another AI, finishes; the home restarts and keeps it all", { timeout: 300_000 }, async (t) => {
  const a = await home.addComputer("Laptop A", "one");
  setPractice(a, { at: { 5: "hang" } });
  const A = home.start(a);
  await until("A to be online", () => home.online("Laptop A"));

  // A asks by itself only every 10 minutes while connected, so a quick start means the live signal arrived.
  const began = Date.now();
  const { id } = await home.ask("Find 10 suppliers of paper bags for a made-up bakery");
  await until("A to start", () => asked(a).length > 0);
  t.diagnostic(`From asking to the AI starting: ${Date.now() - began} ms`);
  const job = async () => (await home.page(id)).jobs.find((j) => j.kind === "member");
  await until("4 results", async () => (await job())?.done.length === 4 && asked(a).at(-1) === "5");

  const b = await home.addComputer("Laptop B", "two");
  const B = home.start(b);
  await until("B to be online", () => home.online("Laptop B"));
  assert.equal(asked(b).length, 0, "A still has the job");
  A.child.kill("SIGKILL");
  await A.ended;
  const died = Date.now();
  // Nobody tells the home that A died. Its own timer notices, and it tells B.
  await until("B to take over", () => asked(b).length > 0);
  t.diagnostic(`From A being killed to B starting: ${Date.now() - died} ms (the test waits ${HOLD_SECONDS} seconds for a silent helper; the real home waits 5 minutes)`);
  await until("the answer", async () => (await home.page(id)).status === "done");

  const end = await home.page(id);
  const done = end.jobs[1].done;
  assert.deepEqual(done.map((d) => `${d.n} ${d.helper} ${d.ai}`), [
    ...[1, 2, 3, 4].map((n) => `${n} Laptop A Practice AI one`), ...[5, 6, 7, 8, 9, 10].map((n) => `${n} Laptop B Practice AI two`),
  ]);
  assert.deepEqual(asked(b), ["5", "6", "7", "8", "9", "10", "check", "lead"]);
  assert.match(end.answer!, /10 made-up results/);
  const m = (await (await fetch(`${home.url}/test/measure`)).json()) as { calls: number; rowsRead: number; rowsWritten: number; timers: number };
  t.diagnostic(`This whole run on the simulator: ${m.rowsWritten} rows written, ${m.rowsRead} rows read, ${m.calls} calls, ${m.timers} timers`);

  // The home starts again on the same data, as after an update. B reconnects by itself.
  await home.restart();
  assert.equal(JSON.stringify(await home.page(id)), JSON.stringify(end));
  await until("B to reconnect", () => home.online("Laptop B"));
  // Sent back too often: the user decides on the page, and B hears at once that it can go on.
  const next = await home.ask("Find 2 more, always send back 1");
  await until("the question", async () => (await home.page(next.id)).jobs[1]?.status === "asking");
  const [open] = (await home.page(next.id)).jobs[1].done;
  assert.deepEqual(await home.api(`runs/${next.id}/decide`, { job: (await home.page(next.id)).jobs[1].id, n: 1, version: open.version, do: "edit", title: "Mine", text: "Written by the user" }), { left: 0 });
  await until("the next answer", async () => (await home.page(next.id)).status === "done");
  assert.match((await home.page(next.id)).answer!, /1\. Mine/);

  // Removed in the home: the program stops by itself.
  const { helpers } = await home.api<Overview>("overview");
  await home.api(`helpers/${helpers.find((h) => h.name === "Laptop B")!.id}/remove`, {});
  assert.equal(await B.ended, 3, B.out());
  assert.match(B.out(), /was removed from the home/);
});

test("two helpers ask at the same moment: one gets the job", { timeout: 120_000 }, async () => {
  const keys: string[] = [];
  for (const name of ["Laptop C", "Laptop D"]) {
    const { code } = await home.api<{ code: string }>("pairing", {});
    const r = await fetch(`${home.url}/helper/pair`, { method: "POST", body: JSON.stringify({ code, name, ais: ["Practice AI one"] }) });
    keys.push(((await r.json()) as { key: string }).key);
  }
  for (let i = 0; i < 10; i++) {
    const { id } = await home.ask(`Request ${i}`);
    const got = await Promise.all(keys.map(async (k) => ((await (await fetch(`${home.url}/helper/next`, { method: "POST", headers: { Authorization: `Bearer ${k}` }, body: "{}" })).json()) as { status: string }).status));
    assert.deepEqual(got.sort(), ["job", "nothing"]);
    await home.api(`runs/${id}/stop`, {});
  }
});

test("what is read from Google is locked with a key kept elsewhere, survives an update, and is gone when the user deletes it", { timeout: 120_000 }, async () => {
  const SECRET = "FROM-THE-INBOX", MAIL = "mail__search_threads";
  const team = await home.edit("add-team", { name: "Inbox", newClient: "Harbor Bakery" });
  const { client, agents } = await home.api<TeamPage>(`teams/${team}`);
  const { code } = await home.api<{ code: string }>("pairing", {});
  const { key } = (await (await fetch(`${home.url}/helper/pair`, { method: "POST", body: JSON.stringify({ code, name: "Laptop G", ais: ["Practice AI one"] }) })).json()) as { key: string };
  const tell = async <T>(path: string, body: object = {}) => (await (await fetch(`${home.url}/helper/${path}`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(body) })).json()) as T;
  await tell("tools", { links: [{ client: client.id, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: MAIL, from: "Gmail", about: "Searches.", google: true }] }] });
  await home.edit("save-tools", { team, agent: agents.find((x) => x.name === "Mia")!.id, before: { tools: [] }, tools: [MAIL] });
  const { id } = await home.ask("Sort the PLAIN-REQUEST inbox", team);
  const next = async () => {
    const a = await tell<{ status: string; job: Job }>("next");
    assert.equal(a.status, "job");
    return { job: a.job, stamp: { job: a.job.id, handover: a.job.handover, ai: "Practice AI one" } };
  };
  const lead = await next();
  await tell("finish", { ...lead.stamp, move: { do: "give_work", jobs: [{ member: "Mia", title: "Read", instructions: "I", items: 1 }] } });
  // The key is made during this very question, so the job doesn't have to wait for another one.
  const mia = await next();
  assert.ok(mia.job.google! > Date.now() + 29 * 24 * 3_600_000);
  await tell("save", { ...mia.stamp, n: 1, item: { title: SECRET, text: SECRET, points: [], sources: [], decisions: [], questions: [] } });
  await tell("finish", mia.stamp);
  await tell("finish", { ...(await next()).stamp, move: { do: "answer", text: SECRET } });

  const raw = await home.stored();
  assert.equal((await home.page(id)).answer, SECRET, "after a restart too");
  assert.ok(raw.includes("PLAIN-REQUEST") && !raw.includes(SECRET));
  await home.api(`runs/${id}/forget-google`, {});
  const end = await home.page(id);
  assert.ok(end.google!.gone && !JSON.stringify(end).includes(SECRET));
});

test("the whole home goes into a file and into a new home, which is updated in the middle of it", { timeout: 120_000 }, async (t) => {
  type Part = { table: string; columns: string[]; rows: unknown[][] };
  const picture = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(440_000, 7)]).toString("base64");
  await home.edit("save-document", { team: 1, kind: "picture", title: "The shop", text: "A made-up shop", picture });
  const file: { head: Record<string, unknown>; parts: Part[] } = { head: {}, parts: [] };
  for (let at: string | null = ""; at !== null;) {
    const r: { head: Record<string, unknown> | null; part: Part | null; next: string | null } = await home.api("home/save", { at });
    if (r.head) file.head = r.head;
    if (r.part) file.parts.push(r.part);
    at = r.next;
  }
  assert.ok(!JSON.stringify(file).includes("FROM-THE-INBOX"));

  const other = await new SimulatedHome().open();
  try {
    const step = (more: object) => other.api<{ next: number; restored?: { work: number; teams: number } }>("home/restore", { id: file.head.id, ...more });
    await step({ do: "start", head: file.head, parts: file.parts.length });
    for (const [n, part] of file.parts.entries()) {
      if (n === 3) await other.restart();
      assert.equal((await step({ do: "part", n, part })).next, n + 1);
    }
    const { restored } = await step({ do: "end" });
    const runs = file.parts.filter((p) => p.table === "runs").reduce((n, p) => n + p.rows.length, 0);
    assert.equal(restored!.work, runs);
    assert.equal(JSON.stringify(await other.page(1)), JSON.stringify(await home.page(1)));
    const there = await other.api<Overview>("overview");
    assert.deepEqual([there.helpers.length, there.restoring], [0, null]);
    assert.deepEqual(there.teams.map((x) => x.name), (await home.api<Overview>("overview")).teams.map((x) => x.name));
    const m = (await (await fetch(`${other.url}/test/measure`)).json()) as { rowsWritten: number };
    t.diagnostic(`${runs} pieces of work in ${file.parts.length} parts, ${Math.round(JSON.stringify(file).length / 1000)} KB. Rows written since the restart: ${m.rowsWritten} for ${file.parts.slice(3).reduce((n, p) => n + p.rows.length, 0)} rows`);
  } finally {
    await other.close();
  }
});
