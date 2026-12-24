import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { World, asked, sleep, until } from "./kit.ts";

let w: World;
beforeEach(async () => {
  w = await new World().open();
});
afterEach(() => w.close());

const memberJob = (run: number) => w.page(run).jobs.find((j) => j.kind === "member");
const doneCount = (run: number) => memberJob(run)?.done.length ?? 0;
const steps = (folder: string) => asked(folder).filter((s) => s !== "lead").map(Number);

describe("the AI can't go on", () => {
  for (const which of ["one", "two"] as const) {
    test(`AI ${which} out of capacity: the job waits, and another laptop carries on`, async () => {
      const run = w.ask(3);
      const a = await w.pair("Laptop A", which, { at: { 2: "limit" } });
      w.start(a.folder, which);
      await until("the limit", () => /out of capacity/.test(memberJob(run)?.note ?? ""));
      assert.equal(doneCount(run), 1);
      await sleep(150);
      assert.deepEqual(steps(a.folder), [1, 2], "the resting AI isn't asked again");
      const b = await w.pair("Laptop B", which === "one" ? "two" : "one");
      w.start(b.folder, which === "one" ? "two" : "one");
      await until("the answer", () => w.page(run).status === "done");
      assert.deepEqual(steps(b.folder), [2, 3]);
    });

    test(`AI ${which} answers nonsense or fails: three tries, then the user is told and finished work is kept`, async () => {
      for (const trouble of ["nonsense", "failed"] as const) {
        const run = w.ask(3);
        const a = await w.pair(`${trouble} ${which}`, which, { at: { 2: trouble } });
        const A = w.start(a.folder, which);
        await until("the run to stop", () => w.page(run).status === "stuck");
        assert.deepEqual(steps(a.folder), [1, 2, 2, 2]);
        assert.equal(doneCount(run), 1);
        assert.match(w.page(run).note, trouble === "nonsense" ? /wasn't readable/ : /stopped with an error/);
        A.helper.stop();
        await A.done;
      }
    });
  }
});
