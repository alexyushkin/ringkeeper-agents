// The spending limit the app counts by itself, with a made-up service that charges by a made-up price list.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { OPENROUTER, chat } from "../../home/src/shared/chat.ts";
import type { ChatQuestion, Used } from "../../home/src/shared/chat.ts";
import { FakeServices, KEY } from "../../home/test/fake-services.ts";
import { send } from "../src/chat-ai.ts";
import { purse, setLimit, spentBy } from "../src/purse.ts";
import { newFolder, removeFolder } from "./kit.ts";

/** An answer of the made-up service is 100 tokens in, 10 of them remembered, and 20 out. */
const price = { input: 1_000, cached: 100, output: 10_000, picture: 1_000 };
const ANSWER = 0.09 + 0.001 + 0.2;
/** 16,000 tokens out, and what goes in. */
const MOST = 160;
const never = new AbortController().signal;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

let services: FakeServices, folder: string;
const folders: string[] = [];
before(async () => {
  services = await new FakeServices().open();
});
after(async () => {
  services.close();
  await Promise.all(folders.map(removeFolder));
});
beforeEach(() => {
  folder = newFolder();
  folders.push(folder);
  mkdirSync(folder, { recursive: true });
  services.asked.length = 0;
  Object.assign(services, { silent: false, does: () => ({ text: '{"ok":true}' }) });
});

const question = (more: Partial<ChatQuestion> = {}): ChatQuestion => ({ text: "Is it?", pictures: [], answer: { name: "ok", shape: { type: "object", required: ["ok"] } }, tools: [], use: async () => "Yes.", ...more });
const noted: Used[] = [];
const ask = (more: Partial<ChatQuestion> = {}, signal = never) =>
  chat({ name: OPENROUTER, url: services.url, model: "made-up/writer", key: KEY, counted: { price, purse: purse(folder, "Made up") } }, question(more), send, signal, (u) => noted.push(u));
const spent = () => spentBy(folder, "Made up")!;

describe("the count of a key's spending", () => {
  test("every answer is counted by the price list, not by what the service says it cost", async () => {
    setLimit(folder, "Made up", 1_000);
    assert.equal((await ask()).status, "ok");
    assert.equal((await ask()).status, "ok");
    near(spent().dollars, 2 * ANSWER);
    near(noted.at(-1)!.cost!, ANSWER);
    assert.deepEqual([spent().held, spent().unknown.questions], [{}, 0]);
  });

  test("a question that could go over the limit isn't asked, and that is a limit, so a backup can go on", async () => {
    setLimit(folder, "Made up", MOST - 1);
    const a = await ask();
    assert.ok(a.status === "limit" && a.until === undefined && /spending limit you chose/.test(a.message), JSON.stringify(a));
    assert.equal(services.questions.length, 0);
    assert.equal(spent().dollars, 0);
  });

  test("it also stops in the middle of a talk with tools", async () => {
    setLimit(folder, "Made up", MOST + 5);
    services.does = () => ({ calls: [{ name: "look", input: {} }] });
    const a = await ask({ tools: [{ name: "look", about: "Looks.", input: { type: "object" } }] });
    assert.equal(a.status, "limit");
    assert.ok(services.questions.length > 0 && services.questions.length < 30, String(services.questions.length));
    assert.ok(spent().dollars <= MOST + 5);
  });

  test("two at once can't go over it together", async () => {
    setLimit(folder, "Made up", MOST * 1.5);
    const all = await Promise.all([ask(), ask()]);
    assert.deepEqual(all.map((a) => a.status).sort(), ["limit", "ok"]);
    const waits = all.find((a) => a.status === "limit")!;
    assert.ok(waits.status === "limit" && waits.until! > Date.now() && /still open/.test(waits.message));
    assert.equal((await ask()).status, "ok", "and afterwards there is room again");
  });

  test("no answer, or one that doesn't say what it took, counts as the most it can have cost", async () => {
    setLimit(folder, "Made up", 10_000);
    services.does = () => "hang up";
    assert.equal((await ask()).status, "limit");
    services.does = () => ({ code: 500 });
    await ask();
    Object.assign(services, { silent: true, does: () => ({ text: '{"ok":true}' }) });
    assert.equal((await ask()).status, "ok");
    assert.equal(noted.at(-1)!.cost, undefined);
    assert.equal(spent().dollars, 0);
    assert.equal(spent().unknown.questions, 3);
    assert.ok(spent().unknown.dollars > 3 * MOST);
  });

  test("a clear no costs nothing", async () => {
    setLimit(folder, "Made up", 1_000);
    for (const code of [401, 429]) {
      services.does = () => ({ code });
      await ask();
    }
    assert.deepEqual([spent().dollars, spent().unknown.questions, spent().held], [0, 0, {}]);
  });

  test("what an earlier start of the helper had set aside counts in full", () => {
    writeFileSync(join(folder, "spent.json"), JSON.stringify({ "Made up": { limit: 10, dollars: 1, unknown: { questions: 0, dollars: 0 }, held: { "another start": 4 } } }));
    assert.deepEqual([spent().held, spent().unknown], [{}, { questions: 1, dollars: 4 }]);
    assert.equal(purse(folder, "Made up").hold(6), "full");
  });

  test("a count that can't be read means no question, and a new limit starts a new count", async () => {
    for (const text of ["{", '{"Made up":{"limit":"much"}}', "{}"]) {
      writeFileSync(join(folder, "spent.json"), text);
      const a = await ask();
      assert.ok(a.status === "trouble" && a.what === "unsafe" && /Choose its spending limit again/.test(a.detail!), JSON.stringify(a));
    }
    assert.equal(services.questions.length, 0);
    setLimit(folder, "Other", 3);
    setLimit(folder, "Made up", 1_000);
    assert.equal((await ask()).status, "ok");
    assert.equal(spentBy(folder, "Other")!.limit, 3, "each AI has its own");
    assert.ok(!readFileSync(join(folder, "spent.json"), "utf8").includes(KEY));
  });
});
