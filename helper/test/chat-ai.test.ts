// How the helper asks OpenRouter and Ollama, with stand-ins for both. No real service and no real model.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { OLLAMA, OPENROUTER } from "../../home/src/shared/chat.ts";
import type { Service } from "../../home/src/shared/chat.ts";
import type { Effort } from "../../home/src/shared/models.ts";
import { readItem } from "../../home/src/shared/check.ts";
import { askAi } from "../src/ai.ts";
import type { Answer, Brief } from "../src/ai.ts";
import { chatAi, serviceOf } from "../src/chat-ai.ts";
import { Store } from "../src/store.ts";
import type { Tool } from "../src/tools.ts";
import { ToolSays } from "../src/tools.ts";
import { FakeServices, KEY, answerFor, paints } from "../../home/test/fake-services.ts";
import type { Does } from "../../home/test/fake-services.ts";
import { World, everything, newFolder, removeFolder, runHelper, until } from "./kit.ts";

const member: Brief = {
  kind: "member", n: 2, goal: "Find suppliers for a made-up bakery", member: { name: "Mia", instructions: "You look things up.", version: 1 }, skills: [], rules: [], lessons: [], feedback: [], title: "Find 3", instructions: "Flour only", items: 3,
  done: [], decisions: [], questions: [], members: [], jobsLeft: 0, results: [], fix: null, check: [], others: [], asked: [], asksLeft: 0, reads: [], shelf: [], lists: [], list: null, wrong: "", tools: [], asks: [], web: { open: "", search: false },
};
const never = new AbortController().signal;

let services: FakeServices;
let folder: string;
const folders: string[] = [];
const fresh = () => {
  const f = newFolder();
  folders.push(f);
  mkdirSync(join(f, "job"));
  return f;
};
const looked: unknown[] = [];
const prices: Tool = { name: "prices", about: "Finds prices.", input: { properties: { of: { type: "string" } }, required: ["of"] }, run: async (i) => {
  looked.push(i);
  if (i.of === "nothing") throw new ToolSays("There is no price.");
  return `Flour costs 3. The key is ${KEY}`;
} };

before(async () => {
  services = await new FakeServices().open();
});
after(async () => {
  services.close();
  await Promise.all(folders.map(removeFolder));
});
beforeEach(() => {
  folder = fresh();
  looked.length = 0;
  services.asked.length = 0;
  Object.assign(services, { limit: 10, left: 5, silent: false, does: (b: Record<string, any>) => ({ text: JSON.stringify(answerFor(b)) }) });
});

const service = (which: string): Service => (which === OPENROUTER ? { name: OPENROUTER, url: services.url, model: "made-up/writer", key: KEY } : { name: OLLAMA, url: services.url, model: "made-up" });
const ask = (which: string, { brief = member, tools = [], s = service(which), signal = never }: { brief?: Brief; tools?: Tool[]; s?: Service; signal?: AbortSignal } = {}): Promise<Answer> =>
  askAi(chatAi(s, folder), brief, join(folder, "job"), signal, tools, [KEY]);
const use = () => readFileSync(join(folder, "ai-use.log"), "utf8").trim();
const good = (a: Answer) => {
  assert.ok(a.status === "ok", JSON.stringify(a));
  return readItem(a.value);
};

for (const which of [OPENROUTER, OLLAMA]) {
  describe(which, () => {
    test("answers in a shape the home accepts, with a limit on its length", async () => {
      assert.equal(good(await ask(which)).title, "Result 2");
      const [q] = services.questions;
      assert.equal(services.questions.length, 1);
      if (which === OPENROUTER) {
        assert.equal(q.response_format.json_schema.strict, true);
        assert.deepEqual(q.provider, { data_collection: "deny", require_parameters: true });
        assert.equal(q.max_completion_tokens, 16_000);
        assert.match(use(), /OpenRouter made-up\/writer result-2 input=100 cached=10 output=20 dollars=0.25$/);
      } else {
        assert.ok(q.format.required.includes("points"));
        assert.deepEqual(q.options, { num_ctx: 64_000, num_predict: 16_000 });
        assert.match(use(), /Ollama made-up result-2 input=100 cached=unknown output=20 dollars=0$/);
      }
    });

    test("uses its tools through the helper, with the helper's limits, and then answers", async () => {
      const plan: Does[] = [
        { calls: [{ name: "prices", input: { of: "flour" } }, ...(which === OPENROUTER ? [{ name: "prices", input: "not json" }] : [])] },
        { calls: [{ name: "delete_all", input: {} }] },
        { calls: [{ name: "prices", input: { of: "nothing" } }] },
        { calls: [{ name: "prices", input: { from: "x" } }] },
        { text: "I am done." },
      ];
      services.does = (b, nth) => plan[nth - 1] ?? { text: JSON.stringify(answerFor(b)) };
      good(await ask(which, { tools: [prices] }));
      assert.deepEqual(looked, [{ of: "flour" }, { of: "nothing" }]);
      const last = services.questions.at(-1)!;
      const said = last.messages.filter((m: { role: string }) => m.role === "tool").map((m: { content: string }) => m.content);
      assert.match(said[0], /information only[\s\S]*Flour costs 3\. The key is \(hidden\)/);
      assert.deepEqual(said.slice(1), [...(which === OPENROUTER ? ["What you asked isn't readable."] : []), "This job has no tool with that name.", "There is no price.", 'This tool has no "from".']);
      if (which === OPENROUTER) {
        assert.equal(last.tool_choice, "none");
        assert.ok(last.messages[1].reasoning_details, "a model that thinks needs its own thinking back");
      } else assert.ok(last.format && !last.tools);
      assert.ok(!services.questions[0].format && !services.questions[0].response_format, "asked for the answer at once, a model can't use its tools");
      assert.match(use(), which === OPENROUTER ? /input=600 .* dollars=1.5$/ : /input=600 .* dollars=0$/);
    });

    test("an answer that is already right after the tools isn't asked for twice", async () => {
      services.does = (b, nth) => (nth === 1 ? { calls: [{ name: "prices", input: { of: "flour" } }] } : { text: `\`\`\`json\n${JSON.stringify(answerFor(b))}\n\`\`\`` });
      good(await ask(which, { tools: [prices] }));
      assert.equal(services.questions.length, 2);
    });

    test("one that never stops looking things up has to finish", async () => {
      services.does = (b) => (b.tool_choice === "none" || b.format ? { text: JSON.stringify(answerFor(b)) } : { calls: [{ name: "prices", input: { of: "flour" } }] });
      good(await ask(which, { tools: [prices] }));
      assert.equal(services.questions.length, 31);
    });

    test("an answer that is cut off, unreadable or in another shape isn't used", async () => {
      for (const [does, why] of [[{ text: "{", cut: true }, /too long/], [{ text: "Sure! Here it is" }, /wasn't readable/], [{ text: '{"title":"x"}' }, /wasn't readable/], [{ text: "[]" }, /wasn't readable/]] as [Does, RegExp][]) {
        services.does = () => does;
        const a = await ask(which);
        assert.ok(a.status === "failed" && why.test(a.message), JSON.stringify(a));
      }
    });

    if (which === OPENROUTER) test("work that read from Google goes only to someone who keeps nothing", async () => {
      good(await ask(which, { brief: { ...member, google: true } }));
      assert.deepEqual(services.questions[0].provider, { data_collection: "deny", require_parameters: true, zdr: true });
    });

    test("pictures go along, named in the text", async () => {
      writeFileSync(join(folder, "job", "given-picture-1.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
      good(await ask(which, { brief: { ...member, reads: [{ kind: "picture", title: "The shop", text: "A door", file: "given-picture-1.jpg" }] } }));
      const [m] = services.questions[0].messages;
      if (which === OPENROUTER) assert.equal(m.content[1].image_url.url, "data:image/jpeg;base64,/9j/");
      else assert.deepEqual(m.images, ["/9j/"]);
      assert.match(which === OPENROUTER ? m.content[0].text : m.content, /in this order: given-picture-1\.jpg/);
    });

    test("stopping the job stops the question", { timeout: 20_000 }, async () => {
      services.does = () => "wait";
      const stop = new AbortController();
      const a = ask(which, { signal: stop.signal });
      await until("the question", () => services.questions.length === 1);
      stop.abort();
      assert.equal((await a).status, "failed");
    });
  });
}

describe("a picture through OpenRouter", () => {
  const brief: Brief = { ...member, n: 1, items: 1, title: "The sign", instructions: "A loaf on a sign.", picture: true };

  test("another model paints it, nobody keeps it, and what it cost is noted apart", async () => {
    services.does = paints;
    const a = await ask(OPENROUTER, { brief });
    assert.ok(a.status === "ok" && a.picture, JSON.stringify(a));
    assert.equal(a.picture.toString("base64"), services.draws({}));
    assert.deepEqual(services.drawn.map((d) => [d.model, d.aspect_ratio, d.provider]), [["krea/krea-2-medium", "3:2", { data_collection: "deny", zdr: true }]]);
    assert.match(use(), /dollars=0\.03\n.*dollars=0\.5$/);
  });

  test("one it was given can be changed, and no other", async () => {
    const file = "given-picture-1.jpg", bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
    writeFileSync(join(folder, "job", file), bytes);
    const given = { ...brief, reads: [{ title: "The old sign", kind: "picture" as const, text: "A sign", file }] };
    for (const from of [file, "../../secret.png"]) {
      services.does = (b) => (b.messages.length === 1 ? { calls: [{ name: "make_picture", input: { description: "Make it blue", shape: "1:1", start_from: from } }] } : paints(b));
      assert.equal((await ask(OPENROUTER, { brief: given })).status, "ok");
    }
    assert.deepEqual(services.drawn.map((d) => d.input_references?.[0].image_url.url), [`data:image/jpeg;base64,${bytes.toString("base64")}`, undefined]);
  });

  test("the local model gets no such tool, and other steps don't either", async () => {
    await ask(OLLAMA, { brief });
    await ask(OPENROUTER);
    assert.ok(!JSON.stringify(services.questions.map((q) => q.tools ?? [])).includes("make_picture"));
  });
});

describe("OpenRouter's refusals", () => {
  const says = async (does: Does) => {
    services.does = () => does;
    const a = await ask(OPENROUTER);
    assert.ok(!JSON.stringify(a).includes("sk-or"), "its words can hold the key");
    return a;
  };

  test("no money left is a limit, so a backup can take over", async () => {
    for (const does of [{ code: 402 }, { code: 403, error: { metadata: { limit_source: "key" } } }, { code: 402, inside: true }] as Does[]) {
      const a = await says(does);
      assert.ok(a.status === "limit" && a.until === undefined && /spending limit or its credit/.test(a.message), JSON.stringify(a));
    }
    services.left = 0;
    services.asked.length = 0;
    assert.equal((await ask(OPENROUTER)).status, "limit");
    assert.equal(services.questions.length, 0);
  });

  test("a service that doesn't answer means a short wait, or the one it asks for", async () => {
    for (const code of [408, 429, 502, 503]) {
      const a = await says({ code });
      assert.ok(a.status === "limit" && a.until! > Date.now() + 200_000 && a.until! <= Date.now() + 300_000, String(code));
    }
    for (const code of [402, 429]) {
      const a = await says({ code, after: "30" });
      assert.ok(a.status === "limit" && a.until! <= Date.now() + 30_000, String(code));
    }
    const cut = await says("hang up");
    assert.ok(cut.status === "limit" && cut.what === "down" && /doesn't answer/.test(cut.message));
    assert.match(use().split("\n").at(-1)!, /input=unknown cached=unknown output=unknown dollars=unknown$/, "a question without an answer may still have cost something");
  });

  test("a refused key, a blocked question and an error are no limit", async () => {
    assert.deepEqual(await ask(OPENROUTER, { s: { ...service(OPENROUTER), key: "sk-or-v1-wrong-wrong-wrong-wrong" } }), { status: "trouble", what: "key_refused" });
    assert.equal(services.questions.length, 0);
    assert.equal((await says({ code: 403 })).status, "failed");
    assert.equal((await says({ code: 400 })).status, "failed");
    const none = await says({ code: 404 });
    assert.ok(none.status === "trouble" && none.what === "unsafe" && /out of training/.test(none.detail!));
  });

  test("a key without a spending limit is never used", async () => {
    services.limit = null;
    const a = await ask(OPENROUTER);
    assert.ok(a.status === "trouble" && a.what === "unsafe" && /no spending limit/.test(a.detail!));
    assert.equal(services.questions.length, 0);
  });

  test("a cost it doesn't name is unknown, not nothing", async () => {
    services.silent = true;
    good(await ask(OPENROUTER));
    assert.match(use(), /input=unknown cached=unknown output=unknown dollars=unknown$/);
  });
});

describe("Ollama's refusals", () => {
  test("a model that runs somewhere else is never used, whatever it is called", async () => {
    for (const model of ["far:cloud", "hidden:1"]) {
      const a = await ask(OLLAMA, { s: { ...service(OLLAMA), model } });
      assert.ok(a.status === "trouble" && a.what === "unsafe" && /runs on Ollama's computers/.test(a.detail!), model);
    }
    assert.equal(services.questions.length, 0);
  });

  test("a missing model, and an Ollama that isn't running, say what to do", async () => {
    const gone = await ask(OLLAMA, { s: { ...service(OLLAMA), model: "gone" } });
    assert.ok(gone.status === "trouble" && gone.what === "missing" && /ollama pull gone/.test(gone.detail!));
    const off = await ask(OLLAMA, { s: { ...service(OLLAMA), url: "http://127.0.0.1:9" } });
    assert.ok(off.status === "trouble" && off.what === "missing" && /isn't running/.test(off.detail!));
  });

  test("a step that doesn't fit isn't asked: Ollama would leave out its beginning without a word", async () => {
    const a = await ask(OLLAMA, { brief: { ...member, instructions: "x".repeat(130_000) } });
    assert.ok(a.status === "failed" && /too long for the local model/.test(a.message));
    assert.equal(services.questions.length, 0);
    assert.equal((await ask(OLLAMA, { brief: { ...member, instructions: "я".repeat(90_000) } })).status, "failed");
    good(await ask(OLLAMA, { brief: { ...member, instructions: "x".repeat(90_000) } }));
  });

  test("its address is always this computer", () => {
    const set = process.env.OLLAMA_HOST;
    try {
      for (const [host, url] of [["", "http://127.0.0.1:11434"], ["0.0.0.0:5000", "http://127.0.0.1:5000"], ["https://far.example.com:444", "http://127.0.0.1:444"], ["far.example.com", "http://127.0.0.1:11434"]]) {
        process.env.OLLAMA_HOST = host;
        assert.equal(serviceOf(OLLAMA, { model: "m" }).url, url);
      }
    } finally {
      if (set === undefined) delete process.env.OLLAMA_HOST;
      else process.env.OLLAMA_HOST = set;
    }
    process.env.RINGKEEPER_AGENTS_TEST_OPENROUTER = "https://far.example.com";
    assert.equal(serviceOf(OPENROUTER, { model: "m" }).url, "https://openrouter.ai/api/v1");
    delete process.env.RINGKEEPER_AGENTS_TEST_OPENROUTER;
  });
});

describe("how hard a model thinks", () => {
  test("it is told only what it knows, or the next lower one, and nothing where nobody can choose it", async () => {
    for (const [which, model, wanted, told] of [
      [OPENROUTER, "made-up/thinks", "high", "high"], [OPENROUTER, "made-up/thinks-little", "high", "medium"], [OPENROUTER, "made-up/thinks-its-way", "high", undefined], [OPENROUTER, "made-up/writer", "low", undefined],
      [OLLAMA, "thinks:1", "max", "high"], [OLLAMA, "made-up", "low", undefined],
    ] as [string, string, Effort, Effort | undefined][]) {
      services.asked.length = 0;
      if (which === OLLAMA && !services.local.some((m) => m.name === model)) services.local.push({ name: model, model });
      const a = await askAi(chatAi({ ...service(which), model }, folder), member, join(folder, "job"), never, [], [KEY], "", undefined, wanted);
      assert.ok(a.status === "ok", JSON.stringify(a));
      const [q] = services.questions;
      assert.deepEqual([a.effort, which === OPENROUTER ? q.reasoning?.effort : q.think], [told, told], `${model} ${wanted}`);
    }
    await ask(OPENROUTER);
    assert.ok(!("reasoning" in services.questions.at(-1)!), "without a choice nothing is said");
  });
});

describe("a model chosen for one agent", () => {
  const with_ = (which: string, model: string) => askAi(chatAi(service(which), folder), member, join(folder, "job"), never, [], [KEY], model);

  test("it is asked, instead of the one chosen on the computer, and named with the result", async () => {
    for (const [which, model, usual] of [[OPENROUTER, "made-up/other", "made-up/writer"], [OLLAMA, "other:latest", "made-up"]]) {
      services.asked.length = 0;
      const a = await with_(which, model), b = await ask(which);
      assert.ok(a.status === "ok" && b.status === "ok", JSON.stringify([a, b]));
      assert.deepEqual([a.model, b.model], [model, usual]);
      assert.deepEqual(services.questions.map((q) => q.model), [model, usual]);
    }
  });

  test("one that can't be used is this agent's problem. The AI stays good for the others, and nothing else is asked instead", async () => {
    for (const [which, model, why] of [
      [OPENROUTER, "made-up/none", /no model called/], [OPENROUTER, "made-up/plain", /can't use tools/], [OPENROUTER, "openrouter/auto", /another model each time/],
      [OLLAMA, "gone:latest", /doesn't have the model gone:latest/], [OLLAMA, "simple", /can't use tools/], [OLLAMA, "far:cloud", /runs on Ollama's computers/], [OLLAMA, "--help", /isn't the name/],
    ] as const) {
      const a = await with_(which, model);
      assert.ok(a.status === "failed" && a.what === "model" && why.test(a.message), JSON.stringify([model, a]));
    }
    assert.equal(services.questions.length, 0);
    services.does = () => ({ code: 404 });
    const nobody = await with_(OPENROUTER, "made-up/other");
    assert.ok(nobody.status === "failed" && nobody.what === "model" && /nobody for the model/.test(nobody.message));
  });

  test("a key without a limit is still the computer's problem", async () => {
    services.limit = null;
    const a = await with_(OPENROUTER, "made-up/other");
    assert.ok(a.status === "trouble" && a.what === "unsafe");
  });
});

describe("in the helper", () => {
  test("it tells the home which models Ollama has here, and an agent's own one does its work", { timeout: 60_000 }, async () => {
    const w = await new World().open();
    try {
      const { folder: f } = await w.pair("Laptop A", "one", {}, [OLLAMA]);
      w.start(f, "one", [chatAi(service(OLLAMA), f)], 1);
      const models = () => w.home.core.teamPage(1)!.models[OLLAMA]?.map((m) => m.id) ?? [];
      await until("the models", () => models().length > 0);
      assert.ok(models().includes("other:latest") && !models().some((m) => /cloud|far|hidden/.test(m)), String(models()));
      const mia = w.home.core.teamPage(1)!.agents.find((a) => a.role === "member")!;
      w.home.core.edit("save-agent", { team: 1, id: mia.id, version: mia.version, name: mia.name, instructions: mia.instructions, mainAi: OLLAMA, mainModel: "other:latest" });
      const run = w.ask(3);
      await until("the answer", () => w.page(run).status === "done");
      assert.deepEqual(w.page(run).jobs[1].done.map((d) => d.ai), Array(3).fill("Ollama (other:latest)"));
      assert.deepEqual([...new Set(services.questions.map((q) => q.model))].toSorted(), ["made-up", "other:latest"]);
    } finally {
      await w.close();
    }
  });

  test("a team's work goes from Ollama to a finished answer, and with OpenRouter's key used up the backup takes over", { timeout: 60_000 }, async () => {
    const w = await new World().open();
    try {
      const { folder: f } = await w.pair("Laptop A", "one", {}, [OPENROUTER, OLLAMA]);
      const page = w.home.core.teamPage(1)!;
      for (const a of page.agents) w.home.core.edit("save-agent", { team: 1, id: a.id, version: a.version, name: a.name, instructions: a.instructions, mainAi: OPENROUTER, backupAi: OLLAMA });
      let paid = 0;
      services.does = (b) => (b.provider && ++paid > 2 ? { code: 402 } : { text: JSON.stringify(answerFor(b)) });
      const { lines } = w.start(f, "one", [chatAi(service(OPENROUTER), f), chatAi(service(OLLAMA), f)], 1, { keys: [KEY] });
      const run = w.ask(3);
      await until("the answer", () => w.page(run).status === "done");
      const [, job] = w.page(run).jobs;
      assert.deepEqual(job.done.map((d) => d.ai), ["OpenRouter (made-up/writer)", "Ollama (made-up)", "Ollama (made-up)"]);
      assert.ok(!lines.join("\n").includes("sk-or"));
      assert.ok(!everything(f).includes(KEY), "the key is only in the settings, and this test has none there");
    } finally {
      await w.close();
    }
  });
});

describe("the commands", () => {
  /** The program with a key typed into it. */
  const run = async (args: string[], key?: string) => {
    const p = runHelper([...args, "--folder", folder], undefined, { RINGKEEPER_AGENTS_TEST_OPENROUTER: services.url, OLLAMA_HOST: services.url }, key === undefined ? undefined : `${key}\n`);
    return { code: await p.ended, out: p.out() };
  };

  test("choosing AIs: only what works is kept, and the key is never shown", { timeout: 120_000 }, async () => {
    const w = await new World().open();
    try {
      const code = w.code("Laptop A");
      const { createHash } = await import("node:crypto");
      const add = () => w.home.core.addPairing(createHash("sha256").update(code).digest("hex"));
      add();
      const no = async (args: string[], why: RegExp, key?: string) => {
        const r = await run(args, key);
        assert.equal(r.code, 1, r.out);
        assert.match(r.out, why);
        assert.ok(!r.out.includes("ab12"), r.out);
      };
      const pair = (...more: string[]) => ["pair", w.home.url, code, "--name", "Laptop A", ...more];
      await Promise.all([
        no(pair("--ai", "openrouter"), /Say which model/),
        no(pair("--ai", "openrouter", "--ai", "ollama", "--model", "x"), /Start with one of/),
        no(pair("--ai", "openrouter", "--model", "made-up/writer"), /isn't an OpenRouter key/, "ab12-something"),
        no(pair("--ai", "openrouter", "--model", "made-up/none"), /no model called/, KEY),
        no(pair("--ai", "openrouter", "--model", "made-up/plain"), /can't use tools/, KEY),
        no(pair("--ai", "openrouter", "--model", "made-up/short"), /enough in mind/, KEY),
        no(pair("--ai", "openrouter", "--model", "openrouter/auto"), /another model each time/, KEY),
      ]);
      await Promise.all([
        no(pair("--ai", "ollama", "--model", "simple"), /can't use tools/),
        no(pair("--ai", "ollama", "--model", "far:cloud"), /not on this one/),
        no(pair("--ai", "made-up"), /should be one, two, claude, codex, openrouter, openai, gemini, grok, groq, mistral, minimax, gemini-free or ollama/),
      ]);
      assert.equal(new Store(folder).settings(), null);

      const paired = await run(pair("--ai", "openrouter", "--model", "made-up/writer"), KEY);
      assert.equal(paired.code, 0, paired.out);
      assert.ok(!paired.out.includes("ab12"));
      assert.deepEqual(new Store(folder).settings()!.chosen, { OpenRouter: { model: "made-up/writer", key: KEY } });
      // The home hears its name and never the key.
      assert.ok(!JSON.stringify(w.home.core.overview()).includes("sk-or"));

      const both = await run(["ai", "ollama", "--model", "made-up"]);
      assert.match(both.out, /OpenRouter, model made-up\/writer\n {2}Ollama, model made-up/);
      await no(["ai", "remove", "claude"], /doesn't use Claude/);
      const gone = await run(["ai", "remove", "openrouter"]);
      assert.equal(gone.code, 0, gone.out);
      assert.ok(!everything(folder).includes(KEY));
      await no(["ai", "remove", "ollama"], /only AI of this computer/);
      assert.match((await run(["ai"])).out, /This computer uses:\n {2}Ollama, model made-up/);

      // The home learns it when the helper starts.
      assert.deepEqual(w.home.core.overview().helpers[0].ais, [OPENROUTER]);
      const s = new Store(folder).settings()!;
      w.start(folder, "one", [chatAi(serviceOf(OLLAMA, s.chosen![OLLAMA]), folder)]);
      await until("the home to know", () => w.home.core.overview().helpers[0].ais.join() === OLLAMA);
    } finally {
      await w.close();
    }
  });
});
