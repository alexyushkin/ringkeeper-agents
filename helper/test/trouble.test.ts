import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { cleanEnvironment } from "../src/program.ts";
import { Refused, Removed, homeAddress } from "../src/client.ts";
import { Store } from "../src/store.ts";
import { World, everything, asked, runHelper, setPractice, until } from "./kit.ts";

let w: World;
beforeEach(async () => {
  w = await new World().open();
});
afterEach(() => w.close());

const memberJob = (run: number) => w.page(run).jobs.find((j) => j.kind === "member");
const doneCount = (run: number) => memberJob(run)?.done.length ?? 0;

describe("when something is wrong", () => {
  test("removed in the home: it stops at once, also while the AI works, and forgets its key", async () => {
    const run = w.ask(2);
    const a = await w.pair("Laptop A", "one", { at: { 1: "hang" } });
    // The in-test timing says "still working" often; the real one is told over the live connection.
    const A = w.start(a.folder, "one");
    await until("the AI to work", () => asked(a.folder).at(-1) === "1");
    w.home.core.removeHelper(a.settings.id);
    assert.ok((await A.done) instanceof Removed);
    const cli = runHelper(["start", "--folder", a.folder]);
    assert.equal(await cli.ended, 3);
    assert.match(cli.out(), /was removed from the home/);
    assert.equal(new Store(a.folder).settings(), null);
    assert.equal(doneCount(run), 0);
  });

  test("stopped by the user: the AI is stopped and the helper is free again", async () => {
    const run = w.ask(2);
    const a = await w.pair("Laptop A", "one", { at: { 1: "hang" } });
    w.start(a.folder, "one");
    await until("the AI to work", () => asked(a.folder).at(-1) === "1");
    w.home.core.stop(run);
    setPractice(a.folder, {});
    const next = w.ask(1);
    await until("the next answer", () => w.page(next).status === "done");
    assert.equal(w.page(run).status, "stopped");
  });

  test("a key in an AI's answer is hidden before it is written here or sent", async () => {
    const run = w.ask(1);
    const a = await w.pair("Laptop A", "one", { at: { 1: "leak" } });
    w.start(a.folder, "one");
    await until("the answer", () => w.page(run).status === "done");
    assert.match(memberJob(run)!.done[0].text, /My key is \(hidden\)/);
    assert.ok(!everything(a.folder).includes("sk-practice-"));
    assert.ok(!JSON.stringify(w.home.sql("SELECT * FROM progress")).includes("sk-practice-"));
  });

  test("an AI's program gets no keys from this computer's settings", () => {
    const env = cleanEnvironment({ PATH: "p", Path: "p", ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "k", HOME_PASSWORD: "k", GITHUB_TOKEN: "k", RINGKEEPER_AGENTS_DIR: "d" });
    assert.deepEqual(Object.keys(env).sort(), ["PATH", "Path"]);
  });

  test("the key is only sent encrypted, or to this same computer", () => {
    assert.equal(homeAddress("my-home.example.test/"), "https://my-home.example.test");
    assert.equal(homeAddress("http://127.0.0.1:8787/x"), "http://127.0.0.1:8787");
    for (const bad of ["http://my-home.example.test", "ftp://x", "not an address"]) assert.throws(() => homeAddress(bad), Refused);
  });
});
