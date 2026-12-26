// What the AIs with a key of the user's may never do, whatever is ticked. Made-up computers only.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { GEMINI, GEMINI_FREE, GROK, GROQ, MINIMAX, MISTRAL, OPENAI } from "../src/shared/models.ts";
import type { Job, NextAnswer } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const ALL = [MINIMAX, GEMINI, GEMINI_FREE, OPENAI, GROK, GROQ, MISTRAL];
let home: TestHome, core: Core, helper: number, bakery: number, count: number;
beforeEach(() => {
  home = testHome();
  core = home.core;
  count = 0;
  core.addPairing("p");
  helper = core.pair("p", "key", "Laptop", ["Claude"])!.id;
  bakery = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
});
const has = (...ais: string[]) => core.next(helper, true, [], [helper], { ais, knows: ["events", "models", "effort"] });
const page = (team: number) => core.teamPage(team)!;
const allow = (team: number, ais: string[]) => core.edit("save-team", { team, name: page(team).name, jobs: 20, minutes: 120, waitingDays: 7, ais });
const set = (team: number, name: string, ai: object) => {
  const x = page(team).agents.find((a) => a.name === name)!;
  core.edit("save-agent", { team, id: x.id, version: x.version, name, instructions: "x", ...ai });
};
const ask = (team: number) => core.ask(team, "Find flour", `request-${count++}-abc`).id;
const call = <T>(name: string, fn: () => T) => home.ring().call(core, name, fn);
const next = () => call("next", (): NextAnswer => core.next(helper, false, [], [helper]));
const take = async (): Promise<Job> => {
  const a = await next();
  assert.equal(a.status, "job", JSON.stringify(a));
  return (a as { job: Job }).job;
};
const give = (j: Job) => assert.equal(core.finish(helper, { job: j.id, handover: j.handover, ai: j.ai!, move: { do: "give_work", jobs: [{ member: "Mia", title: "Find", instructions: "x", items: 1, after: [] }] } }).status, "saved");
const waits = (run: number) => core.runPage(run, [helper])!.jobs.find((j) => j.waitingFor)!.waitingFor;

describe("an AI that may learn from what it gets", () => {
  test("can't be allowed or chosen for a client, and the page says why", () => {
    has("Claude", ...ALL);
    assert.deepEqual(page(bakery).ais.map((x) => x.ai).toSorted(), ["Claude", "Codex", GEMINI, GROK, GROQ, OPENAI]);
    assert.deepEqual(page(bakery).notHere, [MINIMAX, GEMINI_FREE, MISTRAL]);
    for (const ai of [MISTRAL, MINIMAX, GEMINI_FREE]) {
      assert.throws(() => allow(bakery, ["Claude", ai]), /Choose the AIs from the list/);
      assert.throws(() => set(bakery, "Mia", { mainAi: ai }), /never works for a client/);
      assert.throws(() => set(bakery, "Mia", { mainAi: "Claude", backups: [{ ai }] }), /never works for a client/);
    }
    set(bakery, "Mia", { mainAi: GEMINI });
    assert.deepEqual(page(1).notHere, []);
    set(1, "Mia", { mainAi: MINIMAX, backups: [{ ai: GEMINI_FREE }] });
  });

  test("gets nothing of a client's even if it stands in the home's own storage", async () => {
    has(MINIMAX);
    home.sql("UPDATE teams SET ais = ? WHERE id = ?", JSON.stringify([MINIMAX]), bakery);
    const any = ask(bakery);
    assert.notEqual((await next()).status, "job");
    assert.match(waits(any), /MiniMax never works for a client/);
    home.sql("UPDATE agents SET main_ai = ? WHERE team_id = ?", MINIMAX, bakery);
    assert.notEqual((await next()).status, "job");
    assert.match(waits(any), /MiniMax never works for a client.*Choose another AI for Lead/);
  });

  test("the job says when it is the user's own work, and says nothing for a client", async () => {
    ask(bakery);
    assert.equal((await take()).own, undefined);
    core.stop(1);
    ask(1);
    assert.equal((await take()).own, true);
  });
});

describe("the user's yes", () => {
  test("a new one is off for every team, also the user's own, until it is ticked", async () => {
    has(...ALL);
    const on = (team: number) => page(team).ais.filter((x) => x.on).map((x) => x.ai);
    assert.ok(![...on(1), ...on(bakery)].some((ai) => ALL.includes(ai)));
    const run = ask(1);
    assert.notEqual((await next()).status, "job");
    assert.match(waits(run), /aren't allowed for this team/);
    allow(1, [GEMINI_FREE]);
    assert.equal((await take()).ai, GEMINI_FREE);
  });

  test("the paid ones say that they cost money, and the free key doesn't", () => {
    has(...ALL);
    assert.deepEqual(page(1).ais.filter((x) => x.paid).map((x) => x.ai).toSorted(), [GEMINI, GROK, GROQ, MINIMAX, MISTRAL, OPENAI]);
  });
});

describe("what was read from Google Workspace", () => {
  const MAIL = "mail__search_messages";
  const reads = () => {
    core.linksFrom(helper, { links: [{ client: 1, as: "Mine", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: MAIL, from: "Gmail", about: "Mail.", google: true }] }] });
    const x = page(1).agents.find((a) => a.name === "Mia")!;
    core.edit("save-tools", { team: 1, agent: x.id, before: { tools: x.tools, asks: x.asks }, tools: [MAIL], asks: [] });
  };

  test("never goes to one of them, and the page says what to do", async () => {
    has("Claude", ...ALL);
    reads();
    set(1, "Mia", { mainAi: GEMINI });
    const run = ask(1);
    give(await take());
    assert.notEqual((await next()).status, "job");
    assert.match(waits(run), /Gemini never gets what was read from Google\. Choose another AI for Mia/);
    set(1, "Mia", { mainAi: "Claude" });
  });

  test("a backup the user chose does it, and the work says why", async () => {
    has("Claude", ...ALL);
    reads();
    set(1, "Mia", { mainAi: GEMINI, backups: [{ ai: "Claude" }] });
    const run = ask(1);
    give(await take());
    const j = await take();
    assert.deepEqual([j.ai, j.member.name], ["Claude", "Mia"]);
    assert.match(core.runPage(run)!.events.map((e) => e.text).join("\n"), /It uses the backup, Claude, because Gemini never gets what was read from Google/);
  });
});
