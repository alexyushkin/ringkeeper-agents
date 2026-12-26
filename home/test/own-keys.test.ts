// The home's keys for OpenAI, Gemini, Grok and MiniMax: work with every computer off, each key with its own limit. All made up.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import type { OwnWork } from "../src/own.ts";
import { Problem } from "../src/shared/check.ts";
import { GEMINI, GEMINI_FREE, GROK, MINIMAX, MISTRAL, OPENAI } from "../src/shared/models.ts";
import { VENDOR_NAMES, isCounted, vendorOf } from "../src/shared/vendors.ts";
import { answerFor } from "./fake-services.ts";
import { FakeVendors, VENDOR_KEY as KEY } from "./fake-vendors.ts";
import { ownWork } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

let home: TestHome, core: Core, own: OwnWork, vendors: FakeVendors, asked = 0;
beforeEach(async () => {
  home = testHome();
  core = home.core;
  vendors = await new FakeVendors().open();
  own = ownWork(home, { url: vendors.url });
});
afterEach(() => vendors.close());

const add = (ai: string, limit: number | undefined = isCounted(ai) ? 5 : undefined, key = KEY) => own.set({ do: "on", ai, key, model: "", limit });
const refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, (e) => e instanceof Problem && why.test(e.message));
const ask = (team = 1) => core.ask(team, "Find three suppliers", `own-keys-${++asked}`).id;
const works = async (most = 20) => {
  let n = 0;
  for (; n < most && ((await own.due()) ?? Infinity) <= home.clock.now; n++) await own.step();
  return n;
};
const page = (run: number) => core.runPage(run, [])!;
const waits = (run: number) => page(run).jobs.find((j) => j.waitingFor)?.waitingFor ?? "";
const shown = (ai: string) => core.overview().own!.keys.find((k) => k.ai === ai)!;
const everything = () => JSON.stringify(home.sql("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => home.sql(`SELECT * FROM ${t.name}`)));
const reopen = () => {
  core = home.reopen();
  own = ownWork({ ...home, core }, { url: vendors.url });
};
const bakery = () => core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
const allow = (team: number, ais: string[]) => core.edit("save-team", { team, name: core.teamPage(team)!.name, jobs: 20, minutes: 120, waitingDays: 7, ais });

for (const ai of VENDOR_NAMES) describe(ai, () => {
  test("does a whole piece of work with every computer off, and its key is shown nowhere", async () => {
    await add(ai);
    assert.equal(vendors.questions.length, 0, "adding it asks nothing");
    const run = ask();
    await works();
    assert.equal(page(run).status, "done", waits(run));
    assert.equal(vendors.questions.length, 5);
    assert.ok(vendors.questions.every((q) => q.model === vendorOf(ai)!.models[0].id));
    assert.match(page(run).events.map((e) => e.text).join("\n"), new RegExp(`Your home started "Find suppliers" with ${ai}`));
    assert.ok(page(run).jobs[1].done.every((d) => String(d.ai).startsWith(ai)));
    const all = everything() + JSON.stringify([...home.keys]) + JSON.stringify(core.overview());
    assert.ok(!all.includes(KEY));
    const o = core.overview().own!;
    assert.deepEqual([o.questions, o.unknown], isCounted(ai) ? [5, 0] : [5, 5]);
    if (isCounted(ai)) assert.match(shown(ai).spent, /of \$5\.00 spent/);
    else assert.deepEqual([shown(ai).spent, shown(ai).limit], ["", null]);
  });
});

describe("adding a key", () => {
  test("only with a limit where the home has to count, and only one that works", async () => {
    await refused(own.set({ do: "on", ai: OPENAI, key: KEY, model: "" }), /Choose how much OpenAI may spend/);
    for (const limit of [0.01, 5000, NaN]) await refused(add(OPENAI, limit), /from \$0\.10 to \$1,000/);
    await refused(add(GROK, 5, "made-up-key-but-wrong-one"), /doesn't accept this key/);
    await refused(add(GROK, 5, ""), /Paste your Grok key/);
    await refused(add("Codex", 5), /from the list/);
    assert.equal(vendors.asked.length, 1);
    await refused(add(OPENAI, 5, `sk-ant-${"ab12".repeat(10)}`), /a key for Anthropic, not for OpenAI/);
    assert.equal(vendors.asked.length, 1, "it went nowhere");
    assert.deepEqual([core.overview().own, home.keys.size], [null, 0]);
  });

  test("another limit starts the count again and keeps the key, another key keeps the count", async () => {
    await add(GEMINI);
    ask();
    await works();
    const spent = core.ownSpent(GEMINI)!.dollars, [lock] = home.keys.keys();
    assert.ok(spent > 0);
    await own.set({ do: "on", ai: GEMINI, key: KEY, model: "" });
    assert.equal(core.ownSpent(GEMINI)!.dollars, spent);
    assert.equal(home.keys.size, 1);
    assert.ok(!home.keys.has(lock));
    await own.set({ do: "on", ai: GEMINI, key: "", model: "", limit: 7 });
    assert.deepEqual([core.ownSpent(GEMINI)!.dollars, shown(GEMINI).limit, home.keys.size], [0, 7, 1]);
  });

  test("a home from before, with its one OpenRouter key, keeps it", async () => {
    await add(OPENAI);
    const { id } = JSON.parse(String(home.sql("SELECT value FROM settings WHERE key = 'own'")[0].value));
    home.sql("UPDATE settings SET value = ? WHERE key = 'own'", JSON.stringify({ id, model: "made-up/writer", sealed: "own-1:abc" }));
    home.sql("UPDATE helpers SET ais = '[\"OpenRouter\"]', models = '{}' WHERE id = ?", id);
    reopen();
    assert.deepEqual(core.overview().own!.keys, [{ ai: "OpenRouter", model: "made-up/writer", limit: null, spent: "" }]);
    await add(GROK);
    assert.deepEqual(core.overview().own!.keys.map((k) => k.ai), ["OpenRouter", GROK]);
    assert.deepEqual(core.ownKey("OpenRouter"), { model: "made-up/writer", sealed: "own-1:abc" });
  });

  test("the page can say what each one is, before one is added", () => {
    const { ownAis } = core.overview();
    assert.deepEqual(ownAis.map((a) => a.ai), [...VENDOR_NAMES, "OpenRouter"]);
    assert.deepEqual(ownAis.filter((a) => a.learns).map((a) => a.ai), [MISTRAL, MINIMAX, GEMINI_FREE]);
    assert.ok(ownAis.every((a) => a.page.startsWith("https://") && a.data.length > 40));
  });
});

describe("the limit", () => {
  test("it stops before the limit, asks nothing more, and the page says so", async () => {
    // Each question sets about 18 cents aside for the longest answer, and this one costs 8. A second one could go over.
    vendors.usage = { prompt_tokens: 1000, completion_tokens: 8000, total_tokens: 9000 };
    await add(OPENAI, 0.25);
    const run = ask();
    await works();
    assert.equal(vendors.questions.length, 1);
    assert.notEqual(page(run).status, "done");
    assert.match(waits(run), /The OpenAI key of your home is used up or has to wait/);
    assert.ok(core.ownSpent(OPENAI)!.dollars < 0.25);
    const [took] = home.sql("SELECT ai, ended, input, output, cost, ms FROM took");
    assert.deepEqual([took.ai, took.ended, took.input, took.output, Number(took.cost) > 0, took.ms === null], [OPENAI, "ok", 1000, 8000, true, false]);
    await own.set({ do: "on", ai: OPENAI, key: "", model: "", limit: 5 });
    await works();
    assert.equal(page(run).status, "done");
    assert.equal(vendors.questions.length, 5);
  });

  test("a question cut off by a restart counts with the most it can have cost", async () => {
    await add(OPENAI);
    const held = core.ownPurse(OPENAI).hold(0.5);
    assert.ok(typeof held === "object");
    assert.equal(core.ownSpent(OPENAI)!.unknown.questions, 0);
    reopen();
    assert.deepEqual(core.ownSpent(OPENAI)!.unknown, { questions: 1, dollars: 0.5 });
    assert.match(shown(OPENAI).spent, /For 1 question the cost isn't known: at most \$0\.50/);
  });

  test("a count that can't be read is no reason to spend", async () => {
    await add(GROK);
    home.sql("UPDATE settings SET value = '{}' WHERE key = 'own_spent'");
    ask();
    await works();
    assert.equal(vendors.questions.length, 0);
    assert.match(core.overview().own!.problem, /Choose its spending limit again/);
  });
});

describe("several keys", () => {
  test("when one is out of money, the next one goes on", async () => {
    await add(OPENAI);
    await add(GEMINI);
    vendors.does = (b) => (String(b.model).startsWith("gpt") ? { code: 429, why: "credit_balance_exhausted" } : { text: JSON.stringify(answerFor(b)) });
    const run = ask();
    await works();
    assert.equal(page(run).status, "done");
    assert.equal(vendors.questions.filter((q) => q.model.startsWith("gpt")).length, 1);
    assert.equal(core.overview().own!.problem, "");
  });

  test("a refused one needs attention by its name, and the other one goes on", async () => {
    await add(OPENAI);
    await add(GROK);
    vendors.does = (b) => (String(b.model).startsWith("gpt") ? { code: 401 } : { text: JSON.stringify(answerFor(b)) });
    const run = ask();
    await works();
    assert.equal(page(run).status, "done");
    assert.match(core.overview().own!.problem, /^OpenAI doesn't accept the key of your home\. Fix that/);
  });

  test("deleting one in the middle leaves its job to the other, and nothing of it behind", async () => {
    await add(OPENAI);
    await add(GEMINI);
    const run = ask();
    await own.step();
    await own.step();
    assert.match(String(page(run).jobs[1].done[0].ai), /^OpenAI/);
    await own.set({ do: "off", ai: OPENAI });
    assert.deepEqual([home.keys.size, core.ownSpent(OPENAI), core.ownKey(OPENAI)], [1, null, null]);
    assert.match(page(run).events.map((e) => e.text).join("\n"), /Your home has no OpenAI key any more, so another AI goes on/);
    await works();
    assert.equal(page(run).status, "done");
    assert.equal(vendors.questions.length, 5, "nothing is made twice");
    await own.set({ do: "off", ai: GEMINI });
    assert.deepEqual([core.overview().own, home.keys.size], [null, 0]);
  });

  test("a member can have one of its models, although no computer has it", async () => {
    await add(OPENAI);
    const team = core.teamPage(1)!, mia = team.agents.find((a) => a.name === "Mia")!;
    assert.ok(team.models[OPENAI].some((m) => m.id === "gpt-6-luna"));
    core.edit("save-agent", { team: 1, id: mia.id, version: mia.version, name: "Mia", instructions: "x", mainAi: OPENAI, mainModel: "gpt-6-luna" });
    const run = ask();
    await works();
    assert.equal(page(run).status, "done", waits(run));
    assert.ok(vendors.questions.some((q) => q.model === "gpt-6-luna"));
  });
});

describe("whose work it does", () => {
  test("a client's only after a tick, and never with one that may learn from it", async () => {
    await add(OPENAI);
    await add(MINIMAX);
    const team = bakery(), run = ask(team);
    await works();
    assert.equal(vendors.questions.length, 0);
    assert.notEqual(page(run).status, "done");
    assert.throws(() => allow(team, [MINIMAX]), /from the list/);
    allow(team, [OPENAI]);
    await works();
    assert.equal(page(run).status, "done");
    assert.ok(vendors.questions.every((q) => q.model.startsWith("gpt")));
  });

  test("a member with another AI waits for its computer, and the page says how to change that", async () => {
    await add(OPENAI);
    const lead = core.teamPage(1)!.agents.find((a) => a.role === "lead")!;
    core.edit("save-agent", { team: 1, id: lead.id, version: lead.version, name: lead.name, instructions: "x", mainAi: "Claude" });
    const run = ask();
    assert.equal(await works(), 0);
    assert.match(waits(run), /Your home can't do it by itself, because it only has OpenAI\. To let it, choose "Any AI" for/);
  });
});
