// Jobs that wait for each other, jobs side by side, and a computer with several AIs.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { HOLD } from "../src/core.ts";
import type { Core } from "../src/core.ts";
import { DEFAULT_LIMITS } from "../src/teams.ts";
import type { GivenJob, Item, Job } from "../src/shared/types.ts";
import { backToVersion4, nobodyWrites, testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

let home: TestHome;
let core: Core;
beforeEach(() => {
  home = testHome();
  core = home.core;
});

const pair = (name: string, ...ais: string[]) => {
  core.addPairing(name);
  return core.pair(name, `key-${name}`, name, ais.length ? ais : ["Claude"])!.id;
};
let asked = 0;
const ask = (team = 1) => core.ask(team, "Open a bakery", `request-${++asked}`.padEnd(12, "x")).id;
/** Asks for a job, saying which ones it is at. */
const next = (helper: number, ...holding: Job[]) => core.next(helper, false, holding.map((j) => j.id));
const take = (helper: number, ...holding: Job[]): Job => {
  const a = next(helper, ...holding);
  assert.equal(a.status, "job");
  return (a as { job: Job }).job;
};
const nothing = (helper: number, ...holding: Job[]) => assert.equal(next(helper, ...holding).status, "nothing");
const job = (title: string, ...after: number[]): GivenJob => ({ member: "Mia", title, instructions: `Do ${title}`, items: 1, after });
const send = (helper: number, lead: Job, jobs: GivenJob[]) => core.finish(helper, { job: lead.id, handover: lead.handover, ai: lead.ai!, move: { do: "give_work", jobs } });
const plan = (helper: number, ...jobs: GivenJob[]) => assert.equal(send(helper, take(helper), jobs).status, "saved");
const item = (text: string): Item => ({ title: text, text, points: [], sources: [], decisions: [], questions: [] });
const save = (helper: number, j: Job, text = `RESULT-${j.title}`) => core.save(helper, { job: j.id, handover: j.handover, ai: j.ai!, n: 1, item: item(text) }).status;
const finish = (helper: number, j: Job) => {
  assert.equal(save(helper, j), "saved");
  assert.equal(core.finish(helper, { job: j.id, handover: j.handover, ai: j.ai! }).status, "saved");
};
const titled = (run: number, title: string) => core.runPage(run)!.jobs.find((j) => j.title === title)!;

describe("jobs in order", () => {
  test("a job starts only when all it waits for is finished, and gets those results and no others", () => {
    const a = pair("Laptop A");
    const run = ask();
    plan(a, job("Rent"), job("Ovens"), job("Budget", 1, 2), job("Name"));
    const rent = take(a);
    const ovens = take(a, rent);
    assert.deepEqual([rent.title, ovens.title], ["Rent", "Ovens"]);
    assert.equal(titled(run, "Budget").waitingFor, 'Starts when "Rent" and "Ovens" are finished.');
    finish(a, rent);
    assert.equal(titled(run, "Budget").waitingFor, 'Starts when "Ovens" is finished.');
    const name = take(a, ovens);
    assert.equal(name.title, "Name", "the budget still waits, so the next one that can start does");
    assert.deepEqual(name.results, [], "a job that waited for nothing gets no other job's results");
    finish(a, name);
    finish(a, ovens);
    const budget = take(a);
    assert.deepEqual(budget.results.map((r) => `${r.title}: ${r.items.map((i) => i.text).join()}`), ["Rent: RESULT-Rent", "Ovens: RESULT-Ovens"]);
    assert.doesNotMatch(JSON.stringify(budget), /RESULT-Name/);
    assert.deepEqual(titled(run, "Budget").after, ["Rent", "Ovens"]);
    finish(a, budget);
    // The lead sees everything, and only when all of it is done.
    assert.deepEqual(take(a).results.map((r) => r.title), ["Rent", "Ovens", "Budget", "Name"]);
  });

  test("a job that is stuck or stopped never lets the next one start", () => {
    const a = pair("Laptop A");
    const run = ask();
    plan(a, job("Rent"), job("Budget", 1));
    take(a);
    core.stop(run);
    nothing(a);
    assert.equal(titled(run, "Budget").status, "stopped");
  });

  test("a plan that waits for itself, for a later job or for one that isn't there is refused whole", () => {
    const a = pair("Laptop A");
    const run = ask();
    const lead = take(a);
    for (const after of [[1], [2], [3], [0], [-1], [1.5], ["1"], "1", { 0: 1 }]) {
      const bad = send(a, lead, [{ ...job("Rent"), after: after as number[] }, job("Ovens")]);
      assert.equal(bad.status, "rejected", JSON.stringify(after));
      assert.match(bad.message, /come before it in the list|should be a list/);
    }
    assert.equal(core.runPage(run)!.jobs.length, 1);
    // Without the field, as an older helper sends it, nothing waits.
    assert.equal(send(a, lead, [{ member: "Mia", title: "Rent", instructions: "x", items: 1 }]).status, "saved");
  });

  test("the page and the log say what waits for what", () => {
    const a = pair("Laptop A");
    const run = ask();
    plan(a, job("Rent"), job("Budget", 1, 1));
    assert.ok(core.runPage(run)!.events.some((e) => e.text === 'The lead gave "Budget" to Mia, to start after "Rent".'));
    const rent = take(a);
    assert.equal(core.overview().runs[0].waitingFor, "");
    core.giveBack(a, { job: rent.id, handover: rent.handover, ai: "Claude", why: "trouble", what: "signed_out", message: "" });
    // Nothing is worked on: the overview names what the first job waits for, not the one behind it.
    assert.match(core.overview().runs[0].waitingFor, /Laptop A/);
  });
});

describe("side by side", () => {
  const four = () => [job("One"), job("Two"), job("Three"), job("Four")];

  test("two jobs of a run at a time, however many computers there are, and the next when one is done", () => {
    const [a, b, c] = [pair("Laptop A"), pair("Laptop B"), pair("Laptop C")];
    const run = ask();
    plan(a, ...four());
    const one = take(a);
    const two = take(b);
    nothing(a, one);
    nothing(c);
    assert.equal(titled(run, "Three").waitingFor, "Starts when another job is finished. This team does 2 jobs at a time.");
    core.takeSignals();
    finish(b, two);
    assert.ok(core.takeSignals().look, "free computers are told there is room");
    assert.equal(take(c).title, "Three");
    nothing(b);
  });

  test("the limit is the team's own, and other teams have theirs", () => {
    const [a, b, c] = [pair("Laptop A"), pair("Laptop B"), pair("Laptop C")];
    const other = core.edit("add-team", { name: "Other", client: 1 }).id;
    core.edit("save-team", { team: 1, name: "First team", ...DEFAULT_LIMITS, atOnce: 1 });
    const run = ask();
    plan(a, ...four());
    take(a);
    ask(other);
    plan(b, ...four());
    assert.equal(core.runPage(run)!.limits.atOnce, 1);
    assert.equal(titled(run, "Two").waitingFor, "Starts when another job is finished. This team does one job at a time.");
    const got = [take(b), take(c)];
    assert.deepEqual(got.map((j) => j.team), ["Other", "Other"]);
    nothing(c, got[1]);
  });

  test("one computer never works for two teams at the same time, also of one client", () => {
    const [a, b] = [pair("Laptop A"), pair("Laptop B")];
    const other = core.edit("add-team", { name: "Other", client: 1 }).id;
    ask();
    plan(a, job("One"));
    const one = take(a);
    const theirRun = ask(other);
    nothing(a, one);
    assert.equal(core.runPage(theirRun, [a])!.jobs[0].waitingFor, "Waiting for Laptop A, which is busy with other work.");
    assert.equal(core.runPage(theirRun, [a, b])!.jobs[0].waitingFor, "Waiting for Laptop B to pick it up.");
    const theirs = take(b);
    assert.equal(theirs.teamId, other);
    core.giveBack(b, { job: theirs.id, handover: theirs.handover, ai: "Claude", why: "failed", message: "x" });
    finish(a, one);
    assert.equal(take(a).teamId, other, "once free, it takes what has waited longest");
  });

  test("two busy teams get turns: after a while a computer ends its jobs for one and goes on with the other", () => {
    const a = pair("Laptop A"), MINUTE = 60_000;
    const other = core.edit("add-team", { name: "Other", client: 1 }).id;
    ask();
    plan(a, ...four());
    ask(other);
    const one = take(a);
    assert.equal(one.title, "One");
    home.clock.now += 9 * MINUTE;
    const second = take(a, one);
    assert.equal(second.title, "Two", "not yet: both have to wait a while");
    core.alive(a, one.id, one.handover);
    home.clock.now += 2 * MINUTE;
    finish(a, one);
    nothing(a, second);
    finish(a, second);
    const theirs = take(a);
    assert.equal(theirs.teamId, other, "the first team's older jobs wait now");
    // And back, when that team had its time.
    home.clock.now += 4 * MINUTE;
    core.alive(a, theirs.id, theirs.handover);
    assert.equal(send(a, theirs, [job("Theirs")]).status, "saved");
    const next1 = take(a);
    assert.equal(next1.teamId, 1, "the oldest job first, while nobody's time is over");
    finish(a, next1);
  });

  test("a computer that is stopped hands its job back: another one goes on at once, and nothing counts as failed", () => {
    const [a, b] = [pair("Laptop A"), pair("Laptop B")];
    const run = ask();
    plan(a, job("One"));
    const one = take(a);
    assert.equal(core.giveBack(a, { job: one.id, handover: one.handover, ai: "Claude", why: "limit", what: "stopped", until: home.clock.now + 60_000, message: "x" }).status, "saved");
    assert.equal(titled(run, "One").note, "Laptop A was stopped. Any computer can carry on.");
    assert.equal(take(b).title, "One");
    core.edit("add-team", { name: "Other", client: 1 });
    ask(2);
    assert.equal(take(a).teamId, 2, "its AI isn't at a limit");
  });

  test("a computer that says what it is at gets another job; one that lost track gets its own back", () => {
    const a = pair("Laptop A");
    ask();
    plan(a, ...four());
    const one = take(a);
    const two = take(a, one);
    assert.deepEqual([one.title, two.title], ["One", "Two"]);
    // Our answer with "Two" never arrived, so it only knows about "One".
    const again = take(a, one);
    assert.deepEqual([again.title, again.handover], ["Two", 2]);
    assert.equal(save(a, two), "moved", "the first hand-over no longer counts");
    // Restarted without anything: both come back, nothing else does.
    const back = take(a);
    assert.deepEqual([back.title, back.handover], ["One", 2]);
    assert.equal(take(a, back).title, "Two");
  });

  test("a quiet computer's job goes to another one while its other job goes on", () => {
    const [a, b] = [pair("Laptop A"), pair("Laptop B")];
    const run = ask();
    plan(a, job("One"), job("Two"));
    const one = take(a);
    const two = take(a, one);
    home.clock.now += HOLD / 2;
    assert.equal(core.alive(a, one.id, one.handover).status, "saved");
    home.clock.now += HOLD / 2 + 1;
    // It still believes it is at both, so it isn't given its own quiet job a second time.
    nothing(a, one, two);
    assert.equal(take(b).title, "Two");
    assert.equal(save(a, two), "moved");
    finish(a, one);
    assert.equal(titled(run, "One").status, "done");
  });

  test("two jobs on one computer count as one time of work", () => {
    const a = pair("Laptop A");
    const run = ask();
    plan(a, job("One"), job("Two"));
    const one = take(a);
    const two = take(a, one);
    for (let i = 0; i < 6; i++) {
      home.clock.now += 60_000;
      for (const j of [one, two]) core.alive(a, j.id, j.handover);
    }
    assert.equal(core.runPage(run)!.worked, 6 * 60_000);
  });

  test("a job that fails for good stops the other one too, and what is saved stays", () => {
    const a = pair("Laptop A");
    const run = ask();
    plan(a, job("One"), job("Two"));
    const two = take(a, take(a));
    assert.equal(save(a, two), "saved");
    for (let i = 0; i < 3; i++) {
      const one = take(a, two);
      core.giveBack(a, { job: one.id, handover: one.handover, ai: "Claude", why: "failed", message: "It broke." });
    }
    nobodyWrites(home);
    assert.equal(core.runPage(run)!.status, "stuck");
    assert.equal(core.alive(a, two.id, two.handover).status, "moved");
    assert.equal(titled(run, "Two").done.length, 1);
  });
});

describe("a computer with several AIs", () => {
  const set = (name: string, mainAi: string) => core.edit("save-agent", { team: 1, name, instructions: "x", mainAi });
  const forMember = (member: string, title: string): GivenJob => ({ ...job(title), member });
  const limit = (helper: number, j: Job) => core.giveBack(helper, { job: j.id, handover: j.handover, ai: j.ai!, why: "limit", until: home.clock.now + 3_600_000, message: "" });

  test("a job gets its agent's AI; one for any AI goes to the one with the least to do", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    set("Noah", "Codex");
    core.edit("save-team", { team: 1, name: "First team", ...DEFAULT_LIMITS, atOnce: 4 });
    const run = ask();
    plan(a, forMember("Noah", "One"), job("Two"), job("Three"));
    const got: Job[] = [];
    for (let i = 0; i < 3; i++) got.push(take(a, ...got));
    assert.deepEqual(got.map((j) => j.ai), ["Codex", "Claude", "Claude"]);
    assert.equal(titled(run, "One").on, "Laptop A, Codex");
    assert.equal(core.overview().helpers[0].doing, 'Working on "One" with Codex, "Two" with Claude and "Three" with Claude');
  });

  test("a job for any AI doesn't wait behind the first AI when another one is idle", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    ask();
    plan(a, job("One"), job("Two"));
    const one = take(a);
    assert.deepEqual([one.ai, take(a, one).ai], ["Claude", "Codex"]);
  });

  test("one AI out of capacity: only that one rests, and a job tied to it waits instead of using the other", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    set("Noah", "Claude");
    const run = ask();
    plan(a, forMember("Noah", "One"), job("Two"));
    const one = take(a);
    assert.equal(one.ai, "Claude");
    limit(a, one);
    assert.equal(core.overview().helpers[0].doing, "Claude is out of capacity for now");
    const two = take(a);
    assert.deepEqual([two.title, two.ai], ["Two", "Codex"]);
    nothing(a, two);
    finish(a, two);
    nothing(a);
    assert.match(core.runPage(run)!.jobs.find((j) => j.title === "One")!.waitingFor, /Laptop A/);
    // Its rest is over: it is told, and carries on.
    core.takeSignals();
    assert.equal(core.nextWake(), home.clock.now + 3_600_000);
    home.clock.now += 3_600_000;
    core.tick();
    assert.ok(core.takeSignals().look);
    assert.equal(take(a).title, "One");
  });

  test("all its AIs out of capacity: it rests until the first is back", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    ask();
    plan(a, job("One"));
    const first = take(a);
    limit(a, first);
    home.clock.now += 60_000;
    const second = take(a);
    assert.notEqual(second.ai, first.ai);
    limit(a, second);
    assert.deepEqual(next(a), { status: "resting", until: home.clock.now - 60_000 + 3_600_000 });
    assert.equal(core.overview().helpers[0].doing, "Claude and Codex are out of capacity for now");
  });

  test("trouble with one AI leaves the other working", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    ask();
    plan(a, job("One"));
    const one = take(a);
    core.giveBack(a, { job: one.id, handover: one.handover, ai: one.ai!, why: "trouble", what: "signed_out", message: "" });
    assert.notEqual(take(a).ai, one.ai);
  });
});

test("a home from before this is updated: a computer that rested still rests, and the work goes on", () => {
  const a = pair("Laptop A");
  const run = ask();
  plan(a, job("One"));
  const one = take(a);
  const until = home.clock.now + 3_600_000;
  core.giveBack(a, { job: one.id, handover: one.handover, ai: "Claude", why: "limit", until, message: "" });
  backToVersion4(home.sql);
  for (const c of ["waits_for", "ai"]) home.sql(`ALTER TABLE tasks DROP COLUMN ${c}`);
  home.sql("ALTER TABLE helpers DROP COLUMN rests");
  home.sql(`UPDATE runs SET limits = '{"jobs":20,"minutes":120,"waitingDays":7}'`);
  home.sql("UPDATE settings SET value = '3' WHERE key = 'version'");
  core = home.reopen();
  core = home.reopen();
  assert.deepEqual(core.next(a), { status: "resting", until });
  assert.equal(core.runPage(run)!.limits.atOnce, 2);
  home.clock.now = until;
  finish(a, take(a));
});
