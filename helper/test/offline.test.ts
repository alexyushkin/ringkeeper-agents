import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { HomeClient } from "../src/client.ts";
import { InUse, Store } from "../src/store.ts";
import { World, asked, sleep, until } from "./kit.ts";

let w: World;
beforeEach(async () => {
  w = await new World().open();
});
afterEach(() => w.close());

const memberJob = (run: number) => w.page(run).jobs.find((j) => j.kind === "member");
const doneCount = (run: number) => memberJob(run)?.done.length ?? 0;
const steps = (folder: string) => asked(folder).filter((s) => s !== "lead").map(Number);

describe("no internet", () => {
  test("for an hour: the work goes on here, and is sent once when it's back", async () => {
    const run = w.ask(5);
    const a = await w.pair("Laptop A", "one", { slow: 30 });
    const { lines } = w.start(a.folder, "one");
    await until("2 results", () => doneCount(run) >= 2);
    w.home.net.down = true;
    await until("the rest to be done here", () => steps(a.folder).length === 5);
    w.home.shift.ms += 60 * 60_000;
    const before = doneCount(run);
    assert.ok(before < 5);
    await sleep(150);
    w.home.net.seen.length = 0;
    w.home.net.down = false;
    await until("the answer", () => w.page(run).status === "done");
    assert.equal(w.home.net.seen.filter((s) => s.startsWith("POST /helper/save")).length, 5 - before, "each was sent once");
    assert.deepEqual(steps(a.folder), [1, 2, 3, 4, 5]);
    assert.ok(lines.some((l) => /kept on this computer and sent later/.test(l)));
  });

  test("and the job went to another laptop meanwhile: the late work is refused and dropped", async () => {
    const run = w.ask(5);
    const a = await w.pair("Laptop A", "one", { slow: 30 });
    const b = await w.pair("Laptop B", "two");
    const A = w.start(a.folder, "one");
    await until("2 results", () => doneCount(run) >= 2);
    w.home.net.down = true;
    await until("the rest to be done here", () => steps(a.folder).length === 5);
    const byA = doneCount(run);
    w.home.shift.ms += 60 * 60_000;
    // Laptop B reaches the home first.
    A.helper.stop();
    await A.done;
    // Anything A had on its way when it stopped ends here, as it would without internet.
    await sleep(100);
    w.home.net.down = false;
    w.start(b.folder, "two");
    await until("the answer", () => w.page(run).status === "done");
    const again = w.start(a.folder, "one");
    await until("A to let go", () => again.lines.some((l) => /moved on/.test(l)));
    const done = memberJob(run)!.done;
    assert.deepEqual(done.map((d) => d.helper), [...Array(byA).fill("Laptop A"), ...Array(5 - byA).fill("Laptop B")]);
    assert.deepEqual(new Store(a.folder).state(), { jobs: [], unsent: [], change: null });
  });
});

describe("a helper that is stopped", () => {
  test("hands its job back, so another goes on at once from the next result", async () => {
    const run = w.ask(5);
    const a = await w.pair("Laptop A", "one", { slow: 60 });
    const b = await w.pair("Laptop B", "two");
    const A = w.start(a.folder, "one");
    await until("2 results", () => doneCount(run) >= 2);
    A.helper.stop();
    await A.done;
    assert.equal(memberJob(run)!.status, "waiting");
    assert.deepEqual(new Store(a.folder).state().jobs, []);
    const byA = doneCount(run);
    w.start(b.folder, "two");
    await until("the answer", () => w.page(run).status === "done");
    assert.deepEqual(memberJob(run)!.done.map((d) => d.helper), [...Array(byA).fill("Laptop A"), ...Array(5 - byA).fill("Laptop B")]);
  });
});

describe("two helpers", () => {
  test("ask at the same moment, twenty times: each job goes to one of them", async () => {
    const a = new HomeClient((await w.pair("Laptop A", "one")).settings);
    const b = new HomeClient((await w.pair("Laptop B", "two")).settings);
    for (let i = 0; i < 20; i++) {
      const run = w.ask();
      const got = await Promise.all([a.next(), b.next()]);
      assert.deepEqual(got.map((g) => g.status).sort(), ["job", "nothing"]);
      w.home.core.stop(run);
    }
  });

  test("can't share one computer's folder", async () => {
    const { folder } = await w.pair("Laptop A", "one");
    const letGo = new Store(folder).lock();
    assert.throws(() => new Store(folder).lock(), InUse);
    letGo();
    new Store(folder).lock()();
  });
});
