import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { NotStarted, runProgram } from "../src/program.ts";
import { Store } from "../src/store.ts";
import { World, asked, runHelper, until } from "./kit.ts";

let w: World;
beforeEach(async () => {
  w = await new World().open();
});
afterEach(() => w.close());

const steps = (folder: string) => asked(folder).filter((s) => s !== "lead").map(Number);

describe("a helper stops at each point, and nothing is lost or done twice", () => {
  // The home did what it was asked, but the helper never heard back and was then restarted.
  for (const [what, path] of [["taking the job", "/helper/next"], ["saving a result", "/helper/save"], ["finishing", "/helper/finish"]] as const) {
    test(`the answer to ${what} is lost`, async () => {
      const run = w.ask(3);
      const a = await w.pair("Laptop A", "one");
      let lost = 0;
      // The first two answers of this kind never arrive.
      w.home.net.drop = (p) => p === path && lost++ < 2;
      w.start(a.folder, "one");
      await until("the answer", () => w.page(run).status === "done");
      assert.ok(lost >= 2);
      const page = w.page(run);
      assert.deepEqual(steps(a.folder), [1, 2, 3], "each result was made once");
      assert.equal(asked(a.folder).filter((s) => s === "lead").length, 2);
      assert.equal(page.jobs.length, 3);
      assert.equal(page.jobsUsed, 1);
    });
  }

  test("finished but not sent: the result is sent after a restart, not made again", async () => {
    const run = w.ask(2);
    const a = await w.pair("Laptop A", "one");
    w.home.net.drop = (p) => p === "/helper/save" && ((w.home.net.down = true), true);
    const first = w.start(a.folder, "one");
    await until("both results to be kept here", () => steps(a.folder).length === 2 && new Store(a.folder).state().unsent.length === 3);
    first.helper.stop();
    await first.done;
    w.home.net.drop = null;
    w.home.net.down = false;
    w.start(a.folder, "one");
    await until("the answer", () => w.page(run).status === "done");
    assert.deepEqual(steps(a.folder), [1, 2]);
  });

  test("killed while the AI works: the AI is stopped too, so it doesn't go on using a plan", async () => {
    w.ask(1);
    const a = await w.pair("Laptop A", "one", { at: { 1: "hang" } });
    const A = runHelper(["start", "--folder", a.folder]);
    w.processes.push(A.child);
    const file = await until("the AI to work", () => globSync("jobs/*/practice.pid", { cwd: a.folder })[0]);
    const pid = Number(await until("its number", () => readFileSync(join(a.folder, file), "utf8")));
    assert.ok(alive(pid));
    A.child.kill("SIGKILL");
    await until("the AI to be stopped", () => !alive(pid), 10);
  });

  test("an AI program that isn't on this computer is reported as not there", async () => {
    await assert.rejects(runProgram("no-such-program-here", [], "", w.folder(), new AbortController().signal), NotStarted);
  });
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
