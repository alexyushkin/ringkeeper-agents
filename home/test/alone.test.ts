// A team that finishes without the user, and an answer at the end of every piece of work, also one that stops early.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { DEFAULT_LIMITS } from "../src/teams.ts";
import { briefFor } from "../src/shared/brief.ts";
import { readItem, readMove } from "../src/shared/check.ts";
import { question } from "../src/shared/question.ts";
import type { GivenJob, Item, Job, LeadMove, Proposal } from "../src/shared/types.ts";
import { nobodyWrites, testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const UPDATE = "airtable__update_order", MINUTE = 60_000;
let home: TestHome;
let core: Core;
let run: number;
let a: number;
const limits = (l: Partial<typeof DEFAULT_LIMITS>) => core.edit("save-team", { team: 1, name: "First team", ...DEFAULT_LIMITS, alone: false, ...l });
beforeEach(() => {
  home = testHome(undefined, true);
  core = home.core;
  core.addPairing("Laptop A");
  a = core.pair("Laptop A", "key", "Laptop A", ["Claude"])!.id;
  limits({ alone: true, sendBacks: 1 });
});

let asked = 0;
const ask = (alone?: boolean) => (run = core.ask(1, "Open a bakery", `alone-${++asked}`.padEnd(12, "x"), false, alone).id);
const take = (): Job => {
  const got = core.next(a);
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const nothing = () => assert.equal(core.next(a).status, "nothing");
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const turn = (move: LeadMove, j = take()) => {
  assert.equal(j.kind, "lead");
  assert.equal(core.finish(a, { ...stamp(j), move }).status, "saved");
  return j;
};
const job = (title: string, items = 1, ...after: number[]): GivenJob => ({ member: "Mia", title, instructions: `Do ${title}`, items, after });
const plan = (...jobs: GivenJob[]) => (ask(), turn({ do: "give_work", jobs }));
const item = (n: number): Item => ({ title: `Title ${n}`, text: `TEXT-${n}`, points: [], sources: [], decisions: [], questions: [] });
const make = (j = take(), changes: Proposal[] = []) => {
  assert.equal(j.kind, "member");
  for (const n of j.left) assert.equal(core.save(a, { ...stamp(j), n, item: item(n), changes }).status, "saved");
  assert.equal(core.finish(a, stamp(j)).status, "saved");
};
const judge = (...back: number[]) => {
  const j = take();
  assert.equal(j.kind, "review");
  core.finish(a, { ...stamp(j), verdicts: j.check!.map((c) => ({ n: c.n, ok: !back.includes(c.n), notes: back.includes(c.n) ? `The price of ${c.n} is missing.` : "" })) });
};
const fail = (times = 3) => { for (let i = 0; i < times; i++) core.giveBack(a, { ...stamp(take()), why: "failed", message: "It broke." }); };
const page = () => core.runPage(run)!;
const shown = (title: string) => page().jobs.find((j) => j.title === title)!;

describe("a team that finishes without the user", () => {
  test("a result sent back too often is used, the next job starts, and the answer lists it with the reviewer's note", () => {
    plan(job("Find", 2), job("Sum up", 1, 1));
    make();
    judge(1);
    make();
    judge(1);
    assert.deepEqual([shown("Find").status, shown("Find").done.map((d) => [d.state, d.open])], ["done", [["ok", "The price of 1 is missing."], ["ok", ""]]]);
    assert.deepEqual(core.overview().needs, []);
    const next = take();
    assert.equal(next.title, "Sum up");
    assert.doesNotMatch(JSON.stringify(next), /The price of 1/, "a member could pass on what the reviewer said");
    make(next);
    judge();
    const lead = take();
    assert.deepEqual([lead.asksLeft, lead.results[0].items.map((i) => i.open)], [0, ["The price of 1 is missing.", undefined]]);
    assert.match(question(briefFor(lead)), /The user isn't there while you work[\s\S]*A result with "open" is used although/);
    turn({ do: "answer", text: "Here it is." }, lead);
    assert.equal(page().status, "done");
    assert.match(page().answer!, /^Here it is\.\n\n## Used without the reviewer's OK\n\n- \*\*Title 1\*\* \("Find", result 1\): The price of 1 is missing\.$/);
    assert.equal(page().answers[0].text, page().answer);
    assert.deepEqual(core.versions(run, shown("Find").id, 1)![0].said.map((s) => s.verdict), ["back", "used"]);
  });

  test("a team that waits for the user does so as before, and one request can differ from its team", () => {
    limits({ sendBacks: 0 });
    plan(job("Find"));
    make();
    judge(1);
    assert.deepEqual([shown("Find").status, shown("Find").done[0].state], ["asking", "user"]);
    core.stop(run);
    ask(true);
    turn({ do: "give_work", jobs: [job("Alone")] });
    make();
    judge(1);
    assert.equal(shown("Alone").status, "done");
    core.stop(run);
    limits({ sendBacks: 0, alone: true });
    ask(false);
    turn({ do: "give_work", jobs: [job("With me")] });
    make();
    judge(1);
    assert.equal(shown("With me").status, "asking");
    assert.equal(page().limits.alone, undefined);
  });

  test("the lead asks nothing. If it does all the same, it goes on and the question is in the answer", () => {
    ask();
    const lead = take();
    assert.doesNotMatch(question(briefFor(lead)), /set "do" to "ask"/);
    turn({ do: "ask", text: "Which town?" }, lead);
    assert.deepEqual([page().status, core.overview().needs], ["working", []]);
    const again = take();
    assert.match(again.asked![0].answer, /The user isn't there/);
    turn({ do: "answer", text: "For Springfield." }, again);
    assert.match(page().answer!, /^For Springfield\.\n\n## Questions for you\n\n- Which town\?$/);
  });

  test("a change to a client's tool still waits for the button, and says that the result wasn't fine", () => {
    const client = core.teamPage(1)!.client.id;
    core.linksFrom(a, { links: [{ client, as: "My own work", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: UPDATE, from: "Airtable", about: "Changes.", changes: true }] }] });
    core.edit("save-tools", { team: 1, agent: core.teamPage(1)!.agents.find((x) => x.name === "Mia")!.id, before: { tools: [], asks: [] }, tools: [], asks: [UPDATE] });
    plan(job("Orders"));
    const wants: Proposal[] = [{ tool: UPDATE, input: { order: 7 }, why: "The bakery asked for it." }];
    make(undefined, wants);
    judge(1);
    make(undefined, wants);
    judge(1);
    assert.equal(shown("Orders").status, "asking");
    const [change] = shown("Orders").done[0].asks;
    assert.equal(change.state, "asked");
    assert.match(JSON.stringify(change), /used without the reviewer's OK\. The price of 1 is missing/);
    assert.equal(core.next(a, false, [], undefined, { changes: true }).status, "nothing", "no computer makes it");
    home.clock.now += 6 * 86_400_000;
    core.tick();
    assert.equal(page().status, "working");
    core.decideChange(change.id, { do: "decline" });
    assert.equal(take().kind, "lead");
  });

  test("a rule the user states meanwhile is used, holds nothing up, and is in the answer", () => {
    plan(job("Find"));
    core.edit("teach", { team: 1, run, agent: null, text: "Always write prices in euros." });
    make();
    judge();
    turn({ do: "answer", text: "Done." });
    assert.match(page().answer!, /## Learned from you during this work\n\n- Always write prices in euros\./);
  });

  test("the choice isn't in a team's file, and a new name keeps it", () => {
    core.edit("save-team", { team: 1, ...core.teamPage(1)!.limits, name: "Second name" });
    assert.equal(core.teamPage(1)!.limits.alone, true);
    assert.doesNotMatch(core.teamFile(1)!.text, /alone/);
  });
});

test("an answer or a result that only points to another message isn't taken", () => {
  for (const text of ["Verdict: changes needed. (The full answer is in the message above.)", "See my previous response.", "As in the above message."]) {
    assert.throws(() => readMove({ do: "answer", text }), /only points to another message/);
    assert.throws(() => readItem({ ...item(1), text }), /only points to another message/);
  }
  for (const text of ["The shelf above the oven is free.", `The message above the door says "Open". ${"More about it. ".repeat(40)}`]) assert.ok(readMove({ do: "answer", text }));
  ask();
  assert.match(question(briefFor(take())), /never point to another message/);
});

describe("work that stops early ends with an answer", () => {
  beforeEach(() => limits({}));

  test("a job that fails 3 times: the lead writes what there is, and the home says why", () => {
    plan(job("Compare"), job("Find", 3, 1));
    make();
    judge();
    const find = take();
    core.save(a, { ...stamp(find), n: 1, item: item(1) });
    core.giveBack(a, { ...stamp(find), why: "failed", message: "It broke." });
    fail(2);
    assert.equal(page().status, "working");
    assert.match(page().note, /failed 3 times in a row.*The lead now writes down what there is/);
    const last = take();
    assert.deepEqual([last.kind, last.jobsLeft, last.asksLeft, last.results.map((r) => [r.title, r.items.map((i) => i.open)])], ["lead", 0, 0, [["Compare", [undefined]], ["Find", ["Nobody checked this one."]]]]);
    assert.match(question(briefFor(last)), /This work stopped before its end: "Find" failed 3 times[\s\S]*What is missing:\n- "Find": 2 of 3 results missing\. It failed 3 times/);
    turn({ do: "answer", text: "One was found." }, last);
    assert.equal(page().status, "stuck");
    assert.match(page().note, /failed 3 times in a row.*press Go on\.$/);
    assert.match(page().answer!, /^\*\*This work stopped early\.\*\* "Find" failed 3 times[^\n]*It broke\.[^\n]*\n\nOne was found\.\n\n## Not checked\n\n- \*\*Title 1\*\* \("Find", result 1\)\n\n## Missing\n\n- "Find": 2 of 3/);
    assert.equal(core.nextWake(), null);
    nothing();
  });

  test("nobody writes it within half an hour, or its AI fails too: the home writes it itself", () => {
    limits({ jobs: 1 });
    for (const how of ["nobody", "fails"]) {
      plan(job("Find", 2));
      make();
      judge();
      turn({ do: "give_work", jobs: [job("More")] });
      assert.equal(page().status, "working");
      if (how === "nobody") {
        home.clock.now += 29 * MINUTE;
        core.tick();
        assert.equal(page().status, "working");
        home.clock.now = core.nextWake()!;
        core.tick();
      } else fail();
      assert.deepEqual([page().status, page().answers[0].by], ["limit", "Your home"]);
      assert.match(page().answer!, /^\*\*This work stopped early\.\*\* This reached its limit of 1 jobs[\s\S]*no AI could write the answer[\s\S]*## Finished\n\n- \*\*Title 1\*\* \("Find", result 1\)\n- \*\*Title 2\*\*/);
      assert.equal(core.nextWake(), null);
    }
  });

  test("a computer that writes it for longer isn't cut off, also over the limit of minutes", () => {
    limits({ minutes: 5 });
    plan(job("Find", 2));
    const j = take();
    core.save(a, { ...stamp(j), n: 1, item: item(1) });
    home.clock.now += 5 * MINUTE - 1;
    core.alive(a, j.id, j.handover);
    home.clock.now += 1;
    assert.equal(core.alive(a, j.id, j.handover).status, "moved");
    const last = take();
    for (let i = 0; i < 10; i++) {
      home.clock.now += 4 * MINUTE;
      assert.equal(core.alive(a, last.id, last.handover).status, "saved");
      core.tick();
    }
    turn({ do: "answer", text: "One is there." }, last);
    assert.deepEqual([page().status, /One is there/.test(page().answer!)], ["limit", true]);
  });

  test("nothing finished, or the lead itself failed: said at once, with no question to an AI", () => {
    plan(job("Find"));
    fail();
    assert.equal(page().status, "stuck");
    assert.match(page().answer!, /^\*\*This work stopped early\.\*\*[\s\S]*Nothing was finished\.\n\n## Missing\n\n- "Find": 1 of 1 result missing/);
    nothing();
    plan(job("Find"));
    make();
    judge();
    fail();
    assert.deepEqual([page().status, page().answers[0].by], ["stuck", "Your home"]);
    assert.match(page().answer!, /\*\*Title 1\*\*/);
    nothing();
  });

  test("Stop is the user's own: no answer. Go on starts from the results, not from the last answer", () => {
    plan(job("Find", 2));
    core.save(a, { ...stamp(take()), n: 1, item: item(1) });
    core.stop(run);
    assert.deepEqual([page().status, page().answer, core.next(a).status], ["stopped", null, "nothing"]);
    core.carryOn(run);
    fail();
    assert.equal(take().title, "Write down what there is");
    core.stop(run);
    assert.deepEqual([page().status, page().answer], ["stopped", null]);
    core.carryOn(run);
    const j = take();
    assert.deepEqual([j.title, j.left], ["Find", [2]]);
    fail(0);
    core.giveBack(a, { ...stamp(j), why: "failed", message: "x" });
    fail(2);
    nobodyWrites(home);
    assert.ok(page().answer);
    core.carryOn(run);
    assert.equal(page().answer, null);
    make();
    judge();
    turn({ do: "answer", text: "Both." });
    assert.deepEqual([page().status, page().answer], ["done", "Both."]);
  });
});
