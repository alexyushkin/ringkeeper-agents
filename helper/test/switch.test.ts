import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { World, asked, runHelper, setPractice, until } from "./kit.ts";

let w: World;
beforeEach(async () => {
  w = await new World().open();
});
afterEach(() => w.close());

const memberJob = (run: number) => w.page(run).jobs.find((j) => j.kind === "member");
const doneCount = (run: number) => memberJob(run)?.done.length ?? 0;
const steps = (folder: string) => asked(folder).filter((s) => s !== "lead").map(Number);

describe("changing laptop and AI", () => {
  test("laptop A is switched off for good after 4 of 10; laptop B, on the other AI, does the rest", async () => {
    const run = w.ask();
    const a = await w.pair("Laptop A", "one", { at: { 5: "hang" } });
    const A = runHelper(["start", "--folder", a.folder]);
    w.processes.push(A.child);
    await until("4 results", () => doneCount(run) === 4 && asked(a.folder).at(-1) === "5");
    A.child.kill("SIGKILL");
    await A.ended;

    const b = await w.pair("Laptop B", "two");
    w.home.shift.ms += 5 * 60_000 + 1_000;
    w.start(b.folder, "two");
    await until("the answer", () => w.page(run).status === "done");

    const done = memberJob(run)!.done;
    assert.deepEqual(done.map((d) => `${d.n} ${d.helper} ${d.ai}`), [
      ...[1, 2, 3, 4].map((n) => `${n} Laptop A Practice AI one`), ...[5, 6, 7, 8, 9, 10].map((n) => `${n} Laptop B Practice AI two`),
    ]);
    assert.deepEqual(steps(b.folder), [5, 6, 7, 8, 9, 10], "nothing finished was asked for again");
    assert.match(done[4].text, /after seeing 4 finished results/, "the other AI was given what was done");
    assert.match(w.page(run).answer!, /10 made-up results/);
    assert.match(w.page(run).answer!, /https:\/\/example\.com\/result\/3/);
  });

  test("the same laptop restarts mid-job and carries on, without waiting", async () => {
    const run = w.ask(3);
    const a = await w.pair("Laptop A", "one", { at: { 2: "hang" } });
    const A = runHelper(["start", "--folder", a.folder]);
    w.processes.push(A.child);
    await until("result 2 to be started", () => asked(a.folder).at(-1) === "2");
    A.child.kill("SIGKILL");
    await A.ended;
    setPractice(a.folder, {});
    const again = runHelper(["start", "--folder", a.folder]);
    w.processes.push(again.child);
    await until("the answer", () => w.page(run).status === "done");
    assert.deepEqual(steps(a.folder), [1, 2, 2, 3]);
  });
});
