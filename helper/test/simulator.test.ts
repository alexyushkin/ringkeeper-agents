// The whole thing as a user has it: the home on Cloudflare's own simulator (on this computer, no account), the helper as
// its own program, and the calls the page makes. Only the AIs are made up.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Overview } from "../../home/src/core.ts";
import { asked, setPractice, until } from "./kit.ts";
import { HOLD_SECONDS, SimulatedHome } from "./simulated-home.ts";

let home: SimulatedHome;
before(async () => {
  home = await new SimulatedHome().open();
});
after(() => home.close());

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
