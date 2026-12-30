// Saves that go in without a question: only where the user ticked that, only for what just writes something down, and only
// once the reviewer passed that very version. Everything else still waits for the button.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { APPROVAL_LASTS } from "../src/changes.ts";
import type { Core } from "../src/core.ts";
import { Problem } from "../src/shared/check.ts";
import type { Ending, Job, Proposal, Verdict } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const LOOK = "register__get_supplier", SAVE = "register__submit_prospect", BRIEF = "register__save_research_brief", SEND = "mail__send_note";
const KNOWS = { knows: ["events"] };
let home: TestHome, core: Core, team: number, client: number, a: number, run: number, asked = 0;

const pair = (name: string) => { core.addPairing(name); return core.pair(name, `key-${name}`, name, ["Claude"])!.id; };
/** plain: a helper from before there were such saves. */
const reach = (helper: number, plain = false, c = client) => core.linksFrom(helper, { links: [{ client: c, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [
  { name: LOOK, from: "Register", about: "Reads." }, ...[SAVE, BRIEF].map((name) => ({ name, from: "Register", about: "Saves.", changes: true as const, ...(plain ? {} : { saves: true as const }) })),
  { name: SEND, from: "Mail", about: "Sends.", changes: true }] }] });
const mia = () => core.teamPage(team)!.agents.find((x) => x.name === "Mia")!;
const tick = (saves: string[] | undefined, asks = [SAVE, BRIEF, SEND]) => {
  const { tools, asks: had, saves: before } = mia();
  return core.edit("save-tools", { team, agent: mia().id, before: { tools, asks: had, saves: before }, tools: [LOOK], asks, ...(saves ? { saves } : {}) });
};
const setUp = (reviewer = true) => {
  home = testHome(undefined, reviewer);
  core = home.core;
  team = core.edit("add-team", { name: "Suppliers", newClient: "Harbor Bakery", reviewer }).id;
  client = core.teamPage(team)!.client.id;
  a = pair("Laptop A");
  reach(a);
  tick([SAVE]);
};
beforeEach(() => setUp());

const take = (helper = a): Job => {
  const got = core.next(helper, false, [], undefined, KNOWS);
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const want = (name = "Mill One", tool = SAVE): Proposal => ({ tool, input: { name }, why: "A new supplier." });
const lead = () => {
  const l = take();
  run = Number(home.sql("SELECT run_id FROM tasks WHERE id = ?", l.id)[0].run_id);
  assert.equal(core.finish(a, { ...stamp(l), move: { do: "give_work", jobs: [{ member: "Mia", title: "Job", instructions: "I", items: 1 }] } }).status, "saved");
};
const make = (...changes: Proposal[]) => {
  const j = take();
  assert.equal(core.save(a, { ...stamp(j), n: 1, item: { title: "R", text: `Text ${++asked}`, points: [], sources: [], decisions: [], questions: [] }, changes }).status, "saved");
  assert.equal(core.finish(a, stamp(j)).status, "saved");
};
const judge = (ok = true) => {
  const c = take();
  assert.equal(c.kind, "review");
  assert.equal(core.finish(a, { ...stamp(c), verdicts: [{ n: 1, ok, notes: ok ? "" : "It is closed." } as Verdict] }).status, "saved");
};
const work = (...changes: Proposal[]) => {
  core.ask(team, "Find suppliers", `saves-${++asked}`.padEnd(12, "x"));
  lead();
  make(...changes);
};
const states = () => home.sql("SELECT status, alone FROM actions ORDER BY id").map((r) => `${r.status}${r.alone ? " alone" : ""}`);
const offered = (helper = a) => { const got = core.next(helper, false, [], undefined, { changes: true }); return got.status === "change" ? got.id : null; };
const id = (i = 0) => Number(home.sql("SELECT id FROM actions ORDER BY id")[i].id);
const end = (how: Ending["how"], i = 0) => core.endChange(a, { change: id(i), how, said: "" });
const refused = (why: RegExp, fn: () => unknown) => assert.throws(fn, (e) => e instanceof Problem && why.test(e.message));

describe("a save the user ticked", () => {
  test("goes in once the reviewer passed it, once, and the work shows it", () => {
    work(want());
    assert.deepEqual([states(), offered()], [["planned"], null], "not before the check");
    judge();
    assert.deepEqual([states(), core.overview().needs, offered()], [["approved alone"], [], id()]);
    assert.equal(core.startChange(a, id()).status, "go");
    assert.equal(core.startChange(a, id()).status, "moved");
    end("done");
    const page = core.runPage(run)!;
    assert.deepEqual(states(), ["done alone"]);
    assert.equal(page.jobs.find((j) => j.kind === "member")!.done[0].asks[0].alone, true);
    assert.match(page.events.map((e) => e.text).join("\n"), /goes in without asking you, as you ticked\. Register: submit prospect\./);
    assert.equal(take().kind, "lead", "the work goes on by itself");
  });

  test("everything next to it still asks", () => {
    work(want(), want("Mill One", BRIEF), want("Mill One", SEND));
    judge();
    assert.deepEqual([states(), core.overview().needs.length], [["approved alone", "asked", "asked"], 2]);
  });

  test("only the version that passed goes in", () => {
    work(want("Closed mill"));
    judge(false);
    make(want("Open mill"));
    judge();
    assert.deepEqual(states(), ["dropped", "approved alone"]);
  });
});

describe("it still asks", () => {
  test("where nothing was ticked", () => {
    tick([]);
    work(want());
    judge();
    assert.deepEqual(states(), ["asked"]);
  });

  test("where the team has no reviewer", () => {
    setUp(false);
    work(want());
    assert.deepEqual(states(), ["asked"]);
  });

  test("where the user let a result count that the reviewer never passed", () => {
    const { limits, name } = core.teamPage(team)!;
    core.edit("save-team", { team, name, ...limits, sendBacks: 0 });
    work(want());
    judge(false);
    const [need] = core.overview().needs;
    assert.ok(need.kind === "result");
    core.decide(run, { job: need.job, n: 1, version: need.item.version, do: "accept" });
    assert.deepEqual(states(), ["asked"]);
  });

  test("where the team finishes without the user and the result isn't fine", () => {
    const { limits, name } = core.teamPage(team)!;
    core.edit("save-team", { team, name, ...limits, sendBacks: 0, alone: true });
    work(want());
    judge(false);
    assert.deepEqual(states(), ["asked"]);
  });

  test("where exactly the same was made before, or may have been", () => {
    work(want());
    judge();
    core.startChange(a, id());
    end("unsure");
    core.stop(run);
    work(want());
    judge();
    assert.equal(states()[1], "asked");
    refused(/may already have been made/, () => core.decideChange(id(1), { do: "approve" }));
    core.decideChange(id(0), { do: "happened" });
    assert.equal(offered(), null);
  });

  test("where a private link stands at the beginning, also by way of another team", () => {
    const first = core.edit("add-team", { name: "Finders", client, reviewer: false }).id;
    const { key } = core.edit("save-start", { team: first, request: "Look", perDay: 10 });
    core.edit("save-start", { team, request: "Save them", perDay: 10, after: first, handOver: true });
    core.arrive(home.sql("SELECT key_hash FROM starts WHERE from_team IS NULL")[0].key_hash as string, { id: "e1", same: "s1" }, "name: Mill One");
    assert.ok(key);
    home.clock.now += 1;
    core.tick();
    const l = take();
    core.finish(a, { ...stamp(l), move: { do: "answer", text: "Mill One is new." } });
    core.tick();
    lead();
    make(want());
    judge();
    assert.deepEqual(states(), ["asked"]);
  });

  test("where the tick was taken away before it was made", () => {
    work(want());
    judge();
    tick([]);
    assert.deepEqual([states(), offered()], [["asked"], null]);
    assert.match(String(home.sql("SELECT note FROM actions")[0].note), /isn't switched on any more/);
    core.decideChange(id(), { do: "approve" });
    assert.deepEqual([states(), offered()], [["approved"], id()]);
  });

  test("where no computer made it for a day", () => {
    work(want());
    judge();
    home.clock.now += APPROVAL_LASTS;
    core.tick();
    assert.deepEqual(states(), ["asked"]);
  });

  test("where the computer doesn't say any more that it only writes something down", () => {
    work(want());
    judge();
    reach(a, true);
    assert.deepEqual([offered(), core.startChange(a, id()).status], [null, "moved"]);
    core.stop(run);
    work(want("Mill Two"));
    judge();
    assert.equal(states()[1], "asked");
  });
});

describe("the tick itself", () => {
  test("is only there for such saves, and only with the asking", () => {
    refused(/Only a save/, () => tick([SEND]));
    refused(/Only a save/, () => tick([BRIEF], [SAVE]));
    refused(/Only a save/, () => tick([LOOK]));
    assert.deepEqual(mia().saves, [SAVE]);
  });

  test("a page or an app that says nothing about it changes nothing, and it goes with the asking", () => {
    tick(undefined, [SAVE, BRIEF]);
    assert.deepEqual(mia().saves, [SAVE]);
    tick(undefined, [BRIEF]);
    assert.deepEqual(mia().saves, []);
  });

  test("an old page can't give it back", () => {
    const old = mia();
    tick([]);
    refused(/changed/i, () => core.edit("save-tools", { team, agent: old.id, before: { tools: old.tools, asks: old.asks, saves: old.saves }, tools: [LOOK], asks: [SAVE], saves: [SAVE] }));
  });

  test("a home from before knows no such saves, and an update switches none on", () => {
    tick([]);
    work(want());
    judge();
    home.sql("ALTER TABLE actions DROP COLUMN alone");
    home.sql("DROP TABLE agent_saves");
    home.sql("UPDATE settings SET value = '18' WHERE key = 'version'");
    core = home.reopen();
    assert.deepEqual([states(), mia().saves], [["asked"], []]);
  });
});
