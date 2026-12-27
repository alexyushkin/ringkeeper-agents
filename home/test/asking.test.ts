// The lead asks the user, the user changes a finished result or the answer, and every limit stops with what is finished.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { MAX_ASKS } from "../src/core.ts";
import type { Core } from "../src/core.ts";
import type { GivenJob, Item, Job, LeadMove } from "../src/shared/types.ts";
import { DEFAULT_LIMITS } from "../src/teams.ts";
import { nobodyWrites, testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let home: TestHome;
let core: Core;
let run: number;
let a: number;
beforeEach(() => open());
const open = (reviewer = false) => {
  home = testHome(undefined, reviewer);
  core = home.core;
  a = pair("Laptop A");
};
const pair = (name: string) => {
  core.addPairing(name);
  return core.pair(name, `key-${name}`, name, ["Claude"])!.id;
};
const ask = (goal = "Open a bakery") => (run = core.ask(1, goal, `request-${Math.random().toString(36).slice(2)}xxxx`).id);
const take = (helper = a, ...holding: Job[]): Job => {
  const got = core.next(helper, false, holding.map((j) => j.id));
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const nothing = () => assert.equal(core.next(a).status, "nothing");
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const turn = (j: Job, move: LeadMove) => core.finish(a, { ...stamp(j), move });
const job = (title: string, items = 1, ...after: number[]): GivenJob => ({ member: "Mia", title, instructions: "x", items, after });
const plan = (...jobs: GivenJob[]) => {
  ask();
  assert.equal(turn(take(), { do: "give_work", jobs }).status, "saved");
};
const item = (text: string): Item => ({ title: `Title of ${text}`, text, points: [], sources: [], decisions: [], questions: [] });
const save = (j: Job, n: number, text = `TEXT-${n}`) => core.save(a, { ...stamp(j), n, item: item(text) }).status;
const make = (j: Job) => {
  for (const n of j.left) assert.equal(save(j, n), "saved");
  assert.equal(core.finish(a, stamp(j)).status, "saved");
};
const page = () => core.runPage(run)!;
const shown = (title: string) => page().jobs.find((j) => j.title === title)!;
const edit = (title: string, n: number, text = "MINE") => {
  const j = shown(title);
  return core.decide(run, { job: j.id, n, version: j.done.find((d) => d.n === n)!.version, do: "edit", title: "Mine", text });
};

describe("the lead asks the user", () => {
  test("the work waits, and the next turn has the question and the answer", () => {
    ask();
    const lead = take();
    assert.deepEqual([lead.asked, lead.asksLeft], [[], MAX_ASKS]);
    assert.equal(turn(lead, { do: "ask", text: "Which town?" }).status, "saved");
    nothing();
    assert.deepEqual(page().questions.map((q) => [q.n, q.question, q.answer]), [[1, "Which town?", null]]);
    assert.equal(core.overview().runs[0].asksYou, true);
    core.takeSignals();
    core.reply(run, { n: 1, text: "Harborville" });
    assert.equal(core.takeSignals().look, true, "the helpers are told");
    assert.equal(core.overview().runs[0].asksYou, false);
    const again = take();
    assert.deepEqual([again.id, again.asked, again.asksLeft, again.fix], [lead.id, [{ question: "Which town?", answer: "Harborville" }], MAX_ASKS - 1, []]);
    assert.equal(turn(again, { do: "give_work", jobs: [job("Find")] }).status, "saved");
    const member = take();
    assert.equal(JSON.stringify(member).includes("Harborville"), false, "a member gets only what the lead writes for it");
    make(member);
    assert.equal(take().asked!.length, 1, "a later turn still knows");
  });

  test("only once, only the open question, and not after the work is over", () => {
    ask();
    turn(take(), { do: "ask", text: "Which town?" });
    for (const bad of [{ n: 2, text: "x" }, { text: "x" }, { n: 1 }, { n: 1, text: "  " }, { n: 1, text: `sk-ant-${"a1b2c3d4".repeat(5)}` }]) assert.throws(() => core.reply(run, bad), /[.]$/);
    assert.throws(() => core.reply(run + 1, { n: 1, text: "x" }), /Reload the page/);
    core.reply(run, { n: 1, text: "Here" });
    assert.throws(() => core.reply(run, { n: 1, text: "There" }), /already answered/);
    assert.deepEqual(page().questions.map((q) => q.answer), ["Here"]);
    turn(take(), { do: "ask", text: "And when?" });
    core.stop(run);
    assert.throws(() => core.reply(run, { n: 2, text: "Now" }), /work is over/);
  });

  test("the user can let the lead decide", () => {
    ask();
    turn(take(), { do: "ask", text: "Which town?" });
    core.reply(run, { n: 1, decide: true });
    assert.match(take().asked![0].answer, /Decide this yourself/);
  });

  test("a lost answer from the home: the same question is asked once", () => {
    ask();
    const lead = take();
    turn(lead, { do: "ask", text: "Which town?" });
    assert.equal(turn(lead, { do: "ask", text: "Which town?" }).status, "already");
    core.reply(run, { n: 1, text: "Here" });
    assert.equal(turn(lead, { do: "ask", text: "Which town?" }).status, "already");
    assert.equal(page().questions.length, 1);
  });

  test(`at most ${MAX_ASKS} times`, () => {
    ask();
    for (let i = 1; i <= MAX_ASKS; i++) {
      assert.equal(turn(take(), { do: "ask", text: `Question ${i}` }).status, "saved");
      core.reply(run, { n: i, text: "x" });
    }
    const lead = take();
    assert.equal(lead.asksLeft, 0);
    assert.equal(turn(lead, { do: "ask", text: "One more" }).status, "rejected");
    assert.equal(turn(lead, { do: "answer", text: "Done" }).status, "saved");
  });

  test("an answer that came back for a writing rule still says so after a question", () => {
    core.edit("save-writing", { team: 1, dashes: true, quotes: false, length: 0, words: "" });
    ask();
    turn(take(), { do: "answer", text: "Yes — it can." });
    const again = take();
    assert.equal(again.fix![0].text, "Yes — it can.");
    turn(again, { do: "ask", text: "Sure?" });
    core.reply(run, { n: 1, text: "Yes" });
    assert.deepEqual(take().fix!.map((f) => f.text), ["Yes — it can."]);
  });
});

describe("the user changes what is finished", () => {
  test("a finished result, while other work goes on: later jobs get the new text, and the old one is kept", () => {
    plan(job("Rent", 2), job("Budget", 1, 1));
    make(take());
    edit("Rent", 1);
    const budget = take();
    assert.deepEqual(budget.results[0].items.map((i) => i.text), ["MINE", "TEXT-2"]);
    const versions = core.versions(run, shown("Rent").id, 1)!;
    assert.deepEqual(versions.map((v) => [v.version, v.by, v.text]), [[2, "You", "MINE"], [1, "Mia · Laptop A · Claude", "TEXT-1"]]);
    assert.equal(shown("Rent").status, "done");
  });

  test("while the lead writes the answer: it starts again with the new text, and the old answer is refused", () => {
    plan(job("Rent"));
    make(take());
    const lead = take();
    core.takeSignals();
    edit("Rent", 1);
    assert.equal(core.takeSignals().look, true);
    assert.equal(core.alive(a, lead.id, lead.handover).status, "moved");
    turn(lead, { do: "answer", text: "OLD" });
    assert.equal(page().answer, null);
    const again = take();
    assert.equal(again.results[0].items[0].text, "MINE");
    turn(again, { do: "answer", text: "NEW" });
    assert.deepEqual([page().answer, page().answerIsOlder], ["NEW", false]);
  });

  test("after the work is done: the page says the answer is older, and the user can change that too", () => {
    plan(job("Rent"));
    make(take());
    turn(take(), { do: "answer", text: "OLD" });
    home.clock.now += MINUTE;
    edit("Rent", 1);
    assert.deepEqual([page().status, page().answerIsOlder], ["done", true]);
    home.clock.now += MINUTE;
    core.changeAnswer(run, { version: 1, text: "BY HAND" });
    assert.deepEqual([page().answer, page().answerIsOlder], ["BY HAND", false]);
    assert.deepEqual(page().answers.map((x) => [x.version, x.by, x.text]), [[2, "You", "BY HAND"], [1, "Lead · Laptop A · Claude", "OLD"]]);
    assert.throws(() => core.changeAnswer(run, { version: 1, text: "x" }), /Reload the page/);
    assert.throws(() => core.changeAnswer(run, { version: 2, text: "" }), /missing/);
    nothing();
  });

  test("not one that is being made or checked, and not from an old page", () => {
    open(true);
    plan(job("Rent", 2));
    const rent = take();
    save(rent, 1);
    assert.equal(shown("Rent").done[0].canEdit, false);
    assert.throws(() => edit("Rent", 1), /Reload the page/);
    save(rent, 2);
    core.finish(a, stamp(rent));
    const check = take();
    assert.throws(() => edit("Rent", 1), /Reload the page/);
    core.finish(a, { ...stamp(check), verdicts: [{ n: 1, ok: true, notes: "" }, { n: 2, ok: false, notes: "Shorter" }] });
    // The passed one can be changed while the other is made again.
    const again = take();
    edit("Rent", 1);
    assert.equal(save(again, 2, "FIXED"), "saved");
    core.finish(a, stamp(again));
    const second = take();
    assert.deepEqual(second.check!.map((c) => c.n), [2]);
    core.finish(a, { ...stamp(second), verdicts: [{ n: 2, ok: true, notes: "" }] });
    assert.deepEqual(shown("Rent").done.map((d) => d.text), ["MINE", "FIXED"]);
    assert.throws(() => core.decide(run, { job: shown("Rent").id, n: 1, version: 1, do: "edit", title: "x", text: "x" }), /Reload the page/);
    for (const how of ["accept", "drop", "back"]) assert.throws(() => core.decide(run, { job: shown("Rent").id, n: 1, version: 2, do: how, comment: "x" }), /Reload the page/, how);
  });

  test("after a stop, also one that nobody got to check", () => {
    open(true);
    plan(job("Rent", 2));
    save(take(), 1);
    core.stop(run);
    edit("Rent", 1);
    assert.equal(shown("Rent").done[0].text, "MINE");
    assert.equal(page().status, "stopped");
  });

  test("changing one result while another waits for a decision doesn't send the job on", () => {
    open(true);
    core.edit("save-team", { team: 1, name: "First team", ...DEFAULT_LIMITS, sendBacks: 0 });
    plan(job("Rent", 2));
    make(take());
    core.finish(a, { ...stamp(take()), verdicts: [{ n: 1, ok: true, notes: "" }, { n: 2, ok: false, notes: "Shorter" }] });
    assert.equal(shown("Rent").status, "asking");
    edit("Rent", 1);
    assert.equal(shown("Rent").status, "asking");
    edit("Rent", 2);
    assert.equal(shown("Rent").status, "done");
  });
});

describe("each limit, one at a time: it stops, says why, and shows what is finished", () => {
  const limits = (l: Partial<typeof DEFAULT_LIMITS>) => core.edit("save-team", { team: 1, name: "First team", ...DEFAULT_LIMITS, ...l });
  const stopped = (why: RegExp) => {
    nobodyWrites(home);
    assert.equal(page().status, "limit");
    assert.match(page().note, why);
    assert.match(page().note, /Press Go on to carry on from here\.$/);
    nothing();
    assert.equal(core.nextWake(), null);
  };

  test("jobs, counted over the whole request", () => {
    limits({ jobs: 2 });
    plan(job("One", 2), job("Two"));
    make(take());
    make(take());
    turn(take(), { do: "give_work", jobs: [job("Three")] });
    stopped(/limit of 2 jobs and stopped, because the lead wanted to give out 1 more\. Everything finished is kept\. 3 of 3 results are finished\./);
    assert.equal(shown("One").done.length, 2);
  });

  test("minutes of work, and what the reviewer hasn't seen is called that", () => {
    open(true);
    limits({ minutes: 5 });
    plan(job("One", 4));
    const one = take();
    save(one, 1);
    home.clock.now += 4 * MINUTE;
    save(one, 2);
    home.clock.now += MINUTE;
    core.alive(a, one.id, one.handover);
    stopped(/limit of 5 minutes of work.* 2 of 4 results are finished, 2 of them not checked yet\./);
    assert.equal(save(one, 3), "moved");
  });

  test("days of waiting, also for the user's answer", () => {
    limits({ waitingDays: 1 });
    ask();
    turn(take(), { do: "ask", text: "Which town?" });
    assert.equal(core.nextWake(), home.clock.now + DAY);
    home.clock.now += DAY;
    core.tick();
    stopped(/waited 1 day in total/);
  });

  test("jobs at the same time: never more, and that isn't a stop", () => {
    limits({ atOnce: 1 });
    plan(job("One"), job("Two"));
    const one = take();
    assert.equal(core.next(a, false, [one.id]).status, "nothing");
    assert.equal(core.next(pair("Laptop B")).status, "nothing");
    make(one);
    assert.equal(take().title, "Two");
    assert.equal(page().status, "working");
  });

  test("a cost nobody can measure is unknown, never zero", () => {
    ask();
    assert.equal(page().cost, null);
  });
});

describe("work that ended early goes on where it stopped", () => {
  const limits = (l: Partial<typeof DEFAULT_LIMITS>) => core.edit("save-team", { team: 1, name: "First team", ...DEFAULT_LIMITS, ...l });
  const titles = () => page().jobs.map((j) => [j.title, j.status]);

  test("after a stop: what is finished stays, and only the rest is made", () => {
    plan(job("Rent", 3), job("Later", 1, 1));
    const first = take();
    save(first, 1);
    core.stop(run);
    assert.ok(page().more);
    core.takeSignals();
    core.carryOn(run);
    assert.equal(core.takeSignals().look, true, "the helpers are told");
    assert.deepEqual([page().status, page().note, page().endedAt, page().more], ["working", "", null, null]);
    assert.equal(save(first, 2), "moved", "the computer that had it before the stop is out");
    const again = take();
    assert.deepEqual([again.id, again.left, again.done.map((d) => d.text)], [first.id, [2, 3], ["TEXT-1"]]);
    make(again);
    make(take());
    turn(take(), { do: "answer", text: "All done" });
    assert.deepEqual([page().status, page().answer], ["done", "All done"]);
    assert.throws(() => core.carryOn(run), /can't go on/);
  });

  test("at the limit of jobs: the lead plans on with what is there, and gets the team's limit once more", () => {
    limits({ jobs: 1 });
    plan(job("One"));
    make(take());
    turn(take(), { do: "give_work", jobs: [job("Two")] });
    nobodyWrites(home);
    assert.equal(page().status, "limit");
    assert.deepEqual(page().more, { ...DEFAULT_LIMITS, jobs: 1 });
    core.carryOn(run);
    assert.equal(page().limits.jobs, 2);
    const lead = take();
    assert.deepEqual([lead.title, lead.jobsLeft, lead.results.map((r) => r.title)], ["Plan what is left", 1, ["One"]]);
    turn(lead, { do: "give_work", jobs: [job("Two")] });
    make(take());
    turn(take(), { do: "give_work", jobs: [job("Three")] });
    nobodyWrites(home);
    assert.equal(page().status, "limit", "it stops again, and doesn't go on by itself");
  });

  test("at the limit of waiting, the days since then don't count", () => {
    limits({ waitingDays: 1 });
    plan(job("One"));
    home.clock.now += DAY + MINUTE;
    core.tick();
    assert.equal(page().status, "limit");
    home.clock.now += 20 * DAY;
    core.carryOn(run);
    core.tick();
    assert.equal(page().status, "working");
    make(take());
    home.clock.now += 4 * DAY;
    core.tick();
    nobodyWrites(home);
    assert.equal(page().status, "limit");
  });

  test("after a problem, the job is tried again from the start of its three times", () => {
    plan(job("One"));
    for (let i = 0; i < 3; i++) core.giveBack(a, { ...stamp(take()), why: "failed", message: "It broke" });
    assert.equal(page().status, "stuck");
    assert.match(page().note, /press Go on\.$/);
    core.carryOn(run);
    core.giveBack(a, { ...stamp(take()), why: "failed", message: "It broke" });
    assert.equal(page().status, "working");
    make(take());
    assert.equal(take().kind, "lead");
  });

  test("results that nobody got to check are checked, and not made again", () => {
    open(true);
    plan(job("Rent", 2));
    make(take());
    const check = take();
    assert.equal(check.kind, "review");
    core.stop(run);
    core.carryOn(run);
    assert.equal(shown("Rent").status, "checking");
    const again = take();
    assert.deepEqual([again.kind, again.id === check.id, again.check!.map((c) => c.n)], ["review", false, [1, 2]]);
    core.finish(a, { ...stamp(again), verdicts: again.check!.map((c) => ({ n: c.n, ok: true, notes: "" })) });
    assert.equal(shown("Rent").status, "done");
    assert.equal(titles().filter(([t]) => t === "Put the answer together").length, 1);
  });

  test("a question of the lead's is asked again, and work whose team is gone can't go on", () => {
    ask();
    turn(take(), { do: "ask", text: "Which town?" });
    core.stop(run);
    core.carryOn(run);
    nothing();
    core.reply(run, { n: 1, text: "Harborville" });
    assert.equal(take().asked![0].answer, "Harborville");
    core.stop(run);
    const other = core.edit("add-team", { name: "Other", client: core.teamPage(1)!.client.id, reviewer: false }).id;
    assert.ok(other);
    core.edit("remove-team", { team: 1 });
    assert.equal(page().more, null);
    assert.throws(() => core.carryOn(run), /can't go on/);
  });
});
