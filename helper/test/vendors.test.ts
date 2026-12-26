// How the helper asks OpenAI, Gemini, Grok, Groq, Mistral and MiniMax, with stand-ins for all of them. No real service, no real key and no real money.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { readItem } from "../../home/src/shared/check.ts";
import { GEMINI, GEMINI_FREE, GROK, GROQ, MINIMAX, MISTRAL, OPENAI } from "../../home/src/shared/models.ts";
import type { Effort } from "../../home/src/shared/models.ts";
import { chat } from "../../home/src/shared/chat.ts";
import { isCounted, vendorOf, wrongKey } from "../../home/src/shared/vendors.ts";
import { answerFor } from "../../home/test/fake-services.ts";
import { FakeVendors, VENDOR_KEY as KEY } from "../../home/test/fake-vendors.ts";
import type { VendorDoes } from "../../home/test/fake-vendors.ts";
import { askAi } from "../src/ai.ts";
import type { Answer, Brief } from "../src/ai.ts";
import { chatAi, serviceOf } from "../src/chat-ai.ts";
import { setLimit, spentBy } from "../src/purse.ts";
import { Store } from "../src/store.ts";
import type { Tool } from "../src/tools.ts";
import { DeskApp } from "./desk-app.ts";
import { World, everything, newFolder, removeFolder, runHelper, until } from "./kit.ts";

const member: Brief = {
  kind: "member", n: 2, goal: "Find suppliers for a made-up bakery", member: { name: "Mia", instructions: "You look things up.", version: 1 }, skills: [], rules: [], lessons: [], feedback: [], title: "Find 3", instructions: "", items: 3,
  done: [], decisions: [], questions: [], members: [], jobsLeft: 0, results: [], fix: null, check: [], others: [], asked: [], asksLeft: 0, reads: [], shelf: [], lists: [], list: null, wrong: "", tools: [], asks: [], web: { open: "", search: false },
};
const never = new AbortController().signal;
const ALL = [MINIMAX, GEMINI, GEMINI_FREE, OPENAI, GROK, GROQ, MISTRAL];
const prices: Tool = { name: "prices", about: "Finds prices.", input: { properties: { of: { type: "string" } }, required: ["of"] }, run: async () => `Flour costs 3. The key is ${KEY}` };

let vendors: FakeVendors;
let folder: string;
const folders: string[] = [];
before(async () => { vendors = await new FakeVendors().open(); });
after(async () => {
  vendors.close();
  await Promise.all(folders.map(removeFolder));
});
beforeEach(() => {
  folder = newFolder();
  folders.push(folder);
  mkdirSync(join(folder, "job"));
  vendors.asked.length = 0;
  Object.assign(vendors, { ticks: null, usage: { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1500, prompt_tokens_details: { cached_tokens: 400 } }, does: (b: object) => ({ text: JSON.stringify(answerFor(b)) }) });
  for (const ai of ALL.filter(isCounted)) setLimit(folder, ai, 5);
});

const aiOf = (name: string, key = KEY) => chatAi({ ...serviceOf(name, { model: "", key }), url: vendors.url }, folder);
const ask = (name: string, { brief = member, tools = [] as Tool[], key = KEY, model = "", effort = undefined as Effort | undefined } = {}): Promise<Answer> =>
  askAi(aiOf(name, key), brief, join(folder, "job"), never, tools, [KEY], model, undefined, effort);
const good = (a: Answer) => {
  assert.ok(a.status === "ok", JSON.stringify(a));
  assert.equal(readItem(a.value).title, "Result 2");
};

for (const name of ALL) describe(name, () => {
  const shapes = vendorOf(name)!.shapes;

  test("answers in a shape the home accepts, and only what its pages name is sent", async () => {
    good(await ask(name));
    const [q] = vendors.questions;
    assert.equal(vendors.questions.length, 1);
    assert.deepEqual([q.model, q[vendorOf(name)!.most ?? "max_completion_tokens"], !!q.response_format], [vendorOf(name)!.models[0].id, 16_000, !!shapes]);
    assert.equal(vendors.asked[0].key, `Bearer ${KEY}`);
  });

  test("uses its tools through the helper, gets its own thinking back, and never sees the key", async () => {
    const plan: VendorDoes[] = [{ calls: [{ name: "prices", input: { of: "flour" } }, { name: "delete_all", input: {} }] }, { text: "I am done." }];
    vendors.does = (b, nth) => plan[nth - 1] ?? { text: JSON.stringify(answerFor(b)) };
    good(await ask(name, { tools: [prices] }));
    const said = vendors.questions.at(-1)!.messages.filter((m: { role: string }) => m.role === "tool").map((m: { content: string }) => m.content);
    assert.match(said[0], /information only[\s\S]*Flour costs 3\. The key is \(hidden\)/);
    assert.equal(said[1], "This job has no tool with that name.");
  });

  test("says in plain words what went wrong, and never repeats the service's own words", async () => {
    const cases: [VendorDoes, string, RegExp | undefined][] = [
      [{ code: 401 }, "trouble", undefined], [{ code: 402 }, "limit", /no credit left/], [{ code: 429, after: "60" }, "limit", /no more questions from this key/], [{ code: 503 }, "limit", /doesn't answer right now/],
      ["hang up", "limit", /doesn't answer right now/], [{ code: 400 }, "failed", /didn't take the question/], [{ text: "{", cut: true }, "failed", /cut off/],
      ...(name !== MINIMAX ? [] : [[{ base: 1004 }, "trouble", undefined], [{ base: 1008 }, "limit", /no credit left/], [{ base: 1002 }, "limit", /no more questions/], [{ base: 1027 }, "failed", /didn't take/]] as [VendorDoes, string, RegExp | undefined][]),
    ];
    for (const [does, status, why] of cases) {
      vendors.does = () => does;
      const a = await ask(name);
      assert.equal(a.status, status, JSON.stringify([does, a]));
      if (why) assert.match((a as { message: string }).message, why);
      else assert.equal((a as { what: string }).what, "key_refused");
      assert.ok(!JSON.stringify(a).includes("cd34"));
    }
  });

  test("a model this app doesn't know is that agent's problem, and nobody is asked", async () => {
    const a = await ask(name, { model: "made-up-9" });
    assert.ok(a.status === "failed" && a.what === "model" && /doesn't know what made-up-9/.test(a.message), JSON.stringify(a));
    assert.equal(vendors.asked.length, 0);
    good(await ask(name, { model: vendorOf(name)!.models[1].id }));
  });

  test("it thinks as hard as chosen, or the next lower one it knows", async () => {
    good(await ask(name, { effort: "max" }));
    assert.equal(vendors.questions[0].reasoning_effort, [MINIMAX, OPENAI].includes(name) ? "max" : [GROQ, MISTRAL].includes(name) ? "high" : "xhigh");
  });

  test("a wrong key is found without a question", async () => {
    assert.equal(await aiOf(name).ready!(), null);
    assert.deepEqual(await aiOf(name, "made-up-key-but-wrong-one").ready!(), { status: "trouble", what: "key_refused" });
    assert.equal(vendors.questions.length, 0);
  });
});

describe("what only one of them does", () => {
  test("OpenAI keeps no copy to look at later, and Luna uses tools without thinking", async () => {
    good(await ask(OPENAI, { tools: [prices], model: "gpt-6-luna", effort: "high" }));
    assert.deepEqual([vendors.questions[0].store, vendors.questions[0].reasoning_effort], [false, "none"]);
    vendors.asked.length = 0;
    good(await ask(OPENAI, { model: "gpt-6-luna", effort: "high" }));
    assert.equal(vendors.questions[0].reasoning_effort, "high");
  });

  test("OpenAI says with the same number that the money is gone, and then it isn't tried again in a minute", async () => {
    for (const why of ["credit_balance_exhausted", "api_key_spend_limit_exceeded"]) {
      vendors.does = () => ({ code: 429, why });
      const a = await ask(OPENAI);
      assert.ok(a.status === "limit" && a.until === undefined && /no credit left, or it reached the limit you set there/.test(a.message), JSON.stringify(a));
    }
  });

  test("Groq and Mistral say in their own ways that the money is gone, or that a model is", async () => {
    for (const [ai, does] of [[GROQ, { code: 400, why: "blocked_api_access" }], [MISTRAL, { code: 402, why: "2313" }]] as [string, VendorDoes][]) {
      vendors.does = () => does;
      const a = await ask(ai);
      assert.ok(a.status === "limit" && a.until === undefined && /reached the limit you set there/.test(a.message), JSON.stringify(a));
      assert.equal(spentBy(folder, ai)!.dollars, 0);
    }
    vendors.does = () => ({ code: 400, why: "1500" });
    assert.match(JSON.stringify(await ask(MISTRAL)), /Mistral doesn't have the model mistral-large-4-0/);
  });

  test("Groq can't look at pictures, says so, and isn't asked", async () => {
    const s = { ...serviceOf(GROQ, { model: "", key: KEY }), url: vendors.url };
    const a = await chat({ ...s, model: "openai/gpt-oss-120b" }, { text: "Look.", pictures: [{ name: "a.jpg", data: "AAAA" }], answer: { name: "x", shape: {} }, tools: [], use: async () => "" }, async () => assert.fail("asked"), never);
    assert.ok(a.status === "failed" && a.what === "model" && /can't look at pictures/.test(a.message), JSON.stringify(a));
    assert.equal(vendors.asked.length, 0);
  });

  test("a key goes to nobody else, as far as its beginning tells", () => {
    for (const [ai, key] of [[OPENAI, "sk-ant-"], [OPENAI, "sk-or-"], [OPENAI, "xai-"], [GROK, "AIza"], [GEMINI, "xai-"], [MINIMAX, "sk-or-"], [GROK, "gsk_"], [GROQ, "xai-"], ["OpenRouter", "sk-"]]) assert.notEqual(wrongKey(ai, key + "ab12".repeat(12)), "", `${ai} ${key}`);
    for (const [ai, key] of [[OPENAI, "sk-proj-"], [GROK, "xai-"], [GROQ, "gsk_"], [GEMINI, "AIza"], [GEMINI_FREE, "AIza"], [MINIMAX, "sk-"], ["OpenRouter", "sk-or-"]]) assert.equal(wrongKey(ai, key + "ab12".repeat(12)), "", `${ai} ${key}`);
  });
});

describe("an answer that isn't in its shape", () => {
  test("MiniMax is asked once more, and not twice", async () => {
    vendors.does = (b, nth) => ({ text: nth === 1 ? "Here you are!" : JSON.stringify(answerFor(b)) });
    good(await ask(MINIMAX));
    assert.equal(vendors.questions.length, 2);
    vendors.asked.length = 0;
    vendors.does = () => ({ text: "Here you are!" });
    const a = await ask(MINIMAX);
    assert.ok(a.status === "failed" && /wasn't readable/.test(a.message));
    assert.equal(vendors.questions.length, 2);
  });
});

describe("the money", () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} isn't ${b}`);

  test("every answer is counted by its price, thinking included", async () => {
    good(await ask(MINIMAX));
    // 600 new, 400 remembered, and 500 out: the whole says more than the answer alone.
    near(spentBy(folder, MINIMAX)!.dollars, (600 * 0.8 + 400 * 0.05 + 500 * 3.1) / 1e6);
    good(await ask(GEMINI));
    near(spentBy(folder, GEMINI)!.dollars, (600 * 1.875 + 400 * 0.075 + 500 * 7.5) / 1e6);
  });

  test("Grok says itself what an answer cost, and that counts if it is more", async () => {
    good(await ask(GROK));
    near(spentBy(folder, GROK)!.dollars, (600 * 2 + 400 * 0.5 + 500 * 6) / 1e6);
    vendors.ticks = 123_000_000;
    good(await ask(GROK));
    near(spentBy(folder, GROK)!.dollars, (600 * 2 + 400 * 0.5 + 500 * 6) / 1e6 + 0.0123);
    vendors.ticks = 1;
    good(await ask(GROK));
    near(spentBy(folder, GROK)!.dollars, 2 * (600 * 2 + 400 * 0.5 + 500 * 6) / 1e6 + 0.0123);
  });

  test("a clear no costs nothing, and where nobody can say, the most it can have cost counts", async () => {
    for (const does of [{ code: 401 }, { code: 429 }, { base: 1008 }] as VendorDoes[]) {
      vendors.does = () => does;
      await ask(MINIMAX);
    }
    assert.deepEqual([spentBy(folder, MINIMAX)!.dollars, spentBy(folder, MINIMAX)!.unknown.questions], [0, 0]);
    // 1027: it may have worked before it said no.
    for (const does of ["hang up", { base: 1027 }] as VendorDoes[]) {
      vendors.does = () => does;
      await ask(MINIMAX);
    }
    assert.equal(spentBy(folder, MINIMAX)!.unknown.questions, 2);
  });

  test("before the limit it stops, asks nothing, and says so", async () => {
    setLimit(folder, GEMINI, 0.1);
    const a = await ask(GEMINI);
    assert.ok(a.status === "limit" && /over the spending limit you chose for Gemini/.test(a.message), JSON.stringify(a));
    assert.equal(vendors.asked.length, 0);
  });

  test("without a limit, or when the count can't be read, it isn't used", async () => {
    writeFileSync(join(folder, "spent.json"), "{");
    for (const name of [MINIMAX, GEMINI]) {
      assert.match((await aiOf(name).ready!())!.detail!, /has no spending limit/);
      assert.equal((await ask(name)).status, "trouble");
    }
    assert.equal(vendors.asked.length, 0);
    good(await ask(GEMINI_FREE));
  });

  test("what a free key costs isn't made up", async () => {
    const a = await ask(GEMINI_FREE);
    good(a);
    assert.deepEqual(a.took, { input: 1000, cached: 400, output: 500 });
    assert.match(readFileSync(join(folder, "ai-use.log"), "utf8"), /Gemini free key gemini-4-hydrogen result-2 input=1000 cached=400 output=500 dollars=unknown/);
  });
});

describe("where the key goes", () => {
  test("only to its own vendor, or to this computer in a test", () => {
    const set = "RINGKEEPER_AGENTS_TEST_VENDORS";
    try {
      for (const v of ["https://far.example.com", "http://127.0.0.1.example.com", ""]) {
        process.env[set] = v;
        assert.deepEqual(ALL.map((n) => new URL(serviceOf(n, { model: "" }).url).host), ["api.minimax.io", "generativelanguage.googleapis.com", "generativelanguage.googleapis.com", "api.openai.com", "api.grok.com", "api.groq.com", "api.mistral.ai"]);
      }
    } finally {
      delete process.env[set];
    }
  });
});

describe("in the helper", () => {
  test("a job it may never do is given back without asking, also when an older home hands it out", { timeout: 60_000 }, async () => {
    const w = await new World().open();
    try {
      const { folder: f } = await w.pair("Laptop A", "one", {}, [GEMINI_FREE]);
      w.home.core.edit("save-team", { team: 1, name: w.home.core.teamPage(1)!.name, jobs: 20, minutes: 120, waitingDays: 7, ais: [GEMINI_FREE] });
      const client = { own: false };
      // An older home doesn't say whose work it is.
      const core = w.home.core as unknown as { next: (...a: unknown[]) => { status: string; job?: { own?: true } } };
      const next = core.next.bind(core);
      core.next = (...a) => {
        const got = next(...a);
        if (got.job && !client.own) delete got.job.own;
        return got;
      };
      const { lines } = w.start(f, "one", [aiOf(GEMINI_FREE)]);
      const run = w.ask(1);
      await until("the refusal", () => lines.some((l) => /never works for a client/.test(l)));
      assert.equal(vendors.questions.length, 0);
      assert.notEqual(w.page(run).status, "done");
    } finally {
      await w.close();
    }
  });

  test("the user's own team works with it to the end", { timeout: 60_000 }, async () => {
    const w = await new World().open();
    try {
      const { folder: f } = await w.pair("Laptop A", "one", {}, [MINIMAX]);
      w.home.core.edit("save-team", { team: 1, name: w.home.core.teamPage(1)!.name, jobs: 20, minutes: 120, waitingDays: 7, ais: [MINIMAX] });
      const { lines } = w.start(f, "one", [aiOf(MINIMAX)], 1, { keys: [KEY] });
      const run = w.ask(3);
      await until("the answer", () => w.page(run).status === "done");
      assert.deepEqual(w.page(run).jobs[1].done.map((d) => d.ai), Array(3).fill("MiniMax (MiniMax-M4, medium effort)"));
      assert.ok(!lines.join("\n").includes("cd34") && !everything(folder).includes(KEY));
      assert.ok(spentBy(folder, MINIMAX)!.dollars > 0);
    } finally {
      await w.close();
    }
  });
});

describe("choosing it", () => {
  test("with a command: a limit first, the key never shown, and all of it gone when it is removed", { timeout: 120_000 }, async () => {
    const w = await new World().open();
    try {
      const { folder: f } = await w.pair("Laptop A", "one");
      const run = async (args: string[], key?: string) => {
        const p = runHelper(["ai", ...args, "--folder", f], undefined, { RINGKEEPER_AGENTS_TEST_VENDORS: vendors.url }, key === undefined ? undefined : `${key}\n`);
        return { code: await p.ended, out: p.out() };
      };
      const no = async (args: string[], why: RegExp, key?: string) => {
        const r = await run(args, key);
        assert.equal(r.code, 1, r.out);
        assert.match(r.out, why);
      };
      await Promise.all([
        no(["minimax"], /Choose how much MiniMax may spend/), no(["minimax", "--limit", "nothing"], /from \$0\.10 to \$1,000/), no(["gemini-free", "--limit", "5"], /can't be set here/),
        no(["minimax", "--limit", "5"], /isn't a key for MiniMax/, "short"), no(["gemini", "--limit", "5"], /doesn't accept this key/, "made-up-key-but-wrong-one"), no(["gemini", "--model", "gemini-9", "--limit", "5"], /doesn't know what gemini-9/, KEY),
      ]);
      assert.equal(spentBy(f, MINIMAX), null);
      const yes = await run(["minimax", "--limit", "5"], KEY);
      assert.equal(yes.code, 0, yes.out);
      assert.match(yes.out, /MiniMax, model MiniMax-M4\. \$0\.00 of \$5\.00 spent/);
      assert.ok(!yes.out.includes("cd34"));
      assert.equal((await run(["remove", "minimax"])).code, 0);
      assert.deepEqual([spentBy(f, MINIMAX), everything(f).includes(KEY), new Store(f).settings()!.ais], [null, false, ["Practice AI one"]]);
      assert.equal(vendors.questions.length, 0);
    } finally {
      await w.close();
    }
  });

  test("in the app: the key is in the system's key store, and the window shows what was spent", { timeout: 60_000 }, async () => {
    const w = await new World().open();
    const { folder: f } = await w.pair("Laptop A", "one");
    const home = new Store(f).settings()!;
    const app = new DeskApp(f, "", { home: home.key }, [], undefined, vendors.url);
    try {
      await app.show("that it is added", (n) => n.home);
      await assert.rejects(app.ask({ do: "use", ai: MINIMAX, key: KEY }), /Choose how much/);
      await app.ask({ do: "use", ai: MINIMAX, key: KEY, limit: 5 });
      await app.show("what was spent", (n) => n.ais.find((a) => a.name === MINIMAX)?.spent?.startsWith("$0.00 of $5.00 spent"));
      assert.equal(app.keys[MINIMAX], KEY);
      assert.ok(!everything(f).includes(KEY) && !JSON.stringify(app.now).includes("cd34"));
      // Another model keeps the key and the count.
      await app.ask({ do: "use", ai: MINIMAX, model: "MiniMax-M3.1-Flash" });
      assert.deepEqual([app.keys[MINIMAX], spentBy(f, MINIMAX)!.limit], [KEY, 5]);
      await app.ask({ do: "drop", ai: MINIMAX });
      assert.deepEqual([app.keys[MINIMAX], spentBy(f, MINIMAX)], [undefined, null]);
    } finally {
      app.child.kill("SIGKILL");
      await app.ended;
      await w.close();
    }
  });
});
