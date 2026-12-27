import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { CODE_LASTS, HOLD, MAX_FAILURES, OTHERS_FIRST } from "../src/core.ts";
import type { Core } from "../src/core.ts";
import type { Item, Job, LeadMove } from "../src/shared/types.ts";
import type { Trouble } from "../src/shared/trouble.ts";
import { backToVersion4, nobodyWrites, testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
let home: TestHome;
let core: Core;
beforeEach(() => {
  home = testHome();
  core = home.core;
});

const item = (n: number, by = "A"): Item => ({
  title: `Supplier ${n}`,
  text: `Made-up supplier number ${n}, found by ${by}.`,
  points: [{ text: "Has a price list", basis: "checked", source: 0 }, { text: "Delivers weekly", basis: "assumed" }],
  sources: [{ url: `https://example.com/${n}`, title: `Page ${n}`, readAt: "2027-01-04T09:00:00.000Z" }],
  decisions: [],
  questions: [],
});

const pair = (name: string, ai: string): number => {
  core.addPairing(`code-${name}`);
  return core.pair(`code-${name}`, `key-${name}`, name, [ai])!.id;
};

const take = (helper: number): Job => {
  const a = core.next(helper);
  assert.equal(a.status, "job");
  return (a as { job: Job }).job;
};

const give = (helper: number, ai: string, items = 10, jobs = 1): void => {
  const lead = take(helper);
  assert.equal(lead.kind, "lead");
  const move: LeadMove = { do: "give_work", jobs: Array.from({ length: jobs }, (_, i) => ({ member: "Mia", title: `Find suppliers ${i + 1}`, instructions: "Find them.", items })) };
  assert.equal(core.finish(helper, { job: lead.id, handover: lead.handover, ai, move }).status, "saved");
};

const ask = (once = "request-0001") => core.ask(1, "Find 10 suppliers for a made-up bakery", once).id;
const save = (helper: number, job: Job, ai: string, n: number, by = "A") => core.save(helper, { job: job.id, handover: job.handover, ai, n, item: item(n, by) }).status;

describe("changing computer and AI", () => {
  test("laptop A does 4 of 10 and dies; laptop B on another AI does 5 to 10 and nothing is redone", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one");
    const first = take(a);
    assert.deepEqual(first.left, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const n of [1, 2, 3, 4]) assert.equal(save(a, first, "ai-one", n), "saved");

    const b = pair("Laptop B", "ai-two");
    assert.equal(core.next(b).status, "nothing", "A still has the job");
    home.clock.now += HOLD + 1;
    const second = take(b);
    assert.equal(second.id, first.id);
    assert.equal(second.handover, first.handover + 1);
    assert.deepEqual(second.left, [5, 6, 7, 8, 9, 10]);
    assert.deepEqual(second.done.map((d) => d.title), ["Supplier 1", "Supplier 2", "Supplier 3", "Supplier 4"]);
    assert.equal(second.done[0].sources[0].url, "https://example.com/1");
    for (const n of second.left) assert.equal(save(b, second, "ai-two", n, "B"), "saved");
    assert.equal(core.finish(b, { job: second.id, handover: second.handover, ai: "ai-two" }).status, "saved");

    const last = take(b);
    assert.equal(last.kind, "lead");
    assert.equal(last.results[0].items.length, 10);
    assert.equal(core.finish(b, { job: last.id, handover: last.handover, ai: "ai-two", move: { do: "answer", text: "Here are 10." } }).status, "saved");

    const page = core.runPage(run)!;
    assert.equal(page.status, "done");
    assert.equal(page.answer, "Here are 10.");
    assert.equal(page.cost, null);
    const who = page.jobs[1].done.map((d) => `${d.n} ${d.member} ${d.helper} ${d.ai}`);
    assert.equal(who[3], "4 Mia Laptop A ai-one");
    assert.equal(who[4], "5 Mia Laptop B ai-two");
    assert.equal(who.length, 10);
  });

  test("the old helper comes back late: refused, and the newer work stays", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one");
    const old = take(a);
    save(a, old, "ai-one", 1);
    home.clock.now += HOLD + 1;
    const b = pair("Laptop B", "ai-two");
    const now = take(b);
    save(b, now, "ai-two", 2, "B");
    assert.equal(save(a, old, "ai-one", 2), "moved");
    assert.equal(save(a, old, "ai-one", 3), "moved");
    assert.equal(core.finish(a, { job: old.id, handover: old.handover, ai: "ai-one" }).status, "moved");
    assert.equal(core.alive(a, old.id, old.handover).status, "moved");
    assert.equal(core.giveBack(a, { job: old.id, handover: old.handover, ai: "ai-one", why: "failed", message: "x" }).status, "moved");
    // An answer that had arrived before the move is still recognised.
    assert.equal(save(a, old, "ai-one", 1), "already");
    const done = core.runPage(1)!.jobs[1].done;
    assert.deepEqual(done.map((d) => [d.n, d.helper]), [[1, "Laptop A"], [2, "Laptop B"]]);
    assert.match(core.runPage(1)!.events.map((e) => e.text).join("\n"), /late result 2 from Laptop A .* was refused/);
  });

  test("a guessed hand-over number from another helper is refused", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    const b = pair("Laptop B", "ai-two");
    give(a, "ai-one");
    const job = take(a);
    assert.equal(save(b, job, "ai-two", 1), "moved");
  });

  test("a quiet helper keeps its job until another one takes it", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 2);
    const job = take(a);
    save(a, job, "ai-one", 1);
    home.clock.now += MINUTE * 60;
    core.tick();
    assert.equal(core.runPage(1)!.jobs[1].status, "waiting");
    assert.equal(save(a, job, "ai-one", 2), "saved");
    assert.equal(core.finish(a, { job: job.id, handover: job.handover, ai: "ai-one" }).status, "saved");
  });

  test("a restarted helper gets its own job back at once, and its old number stops working", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 3);
    const before = take(a);
    save(a, before, "ai-one", 1);
    const after = take(a);
    assert.equal(after.id, before.id);
    assert.deepEqual(after.left, [2, 3]);
    assert.equal(save(a, before, "ai-one", 2), "moved");
  });

  test("signs of life keep a long job", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    const b = pair("Laptop B", "ai-two");
    give(a, "ai-one");
    const job = take(a);
    for (let i = 0; i < 5; i++) {
      home.clock.now += HOLD - MINUTE;
      assert.equal(core.alive(a, job.id, job.handover).status, "saved");
      assert.equal(core.next(b).status, "nothing");
    }
  });
});

describe("nothing is done twice", () => {
  test("the same save, finish and request again change nothing", () => {
    const run = ask();
    assert.equal(ask(), run);
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 1);
    const job = take(a);
    assert.equal(save(a, job, "ai-one", 1), "saved");
    assert.equal(core.save(a, { job: job.id, handover: job.handover, ai: "ai-one", n: 1, item: item(99) }).status, "already");
    assert.equal(core.finish(a, { job: job.id, handover: job.handover, ai: "ai-one" }).status, "saved");
    assert.equal(core.finish(a, { job: job.id, handover: job.handover, ai: "ai-one" }).status, "already");
    assert.equal(save(a, job, "ai-one", 1), "already");
    const page = core.runPage(run)!;
    assert.equal(page.jobs[1].done[0].title, "Supplier 1");
    assert.equal(page.jobs.length, 3, "one plan, one job, one final lead job");
  });

  test("the lead's plan sent twice gives the work out once", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    const lead = take(a);
    const sent = { job: lead.id, handover: lead.handover, ai: "ai-one", move: { do: "give_work", jobs: [{ member: "Mia", title: "T", instructions: "I", items: 1 }] } as LeadMove };
    assert.equal(core.finish(a, sent).status, "saved");
    assert.equal(core.finish(a, sent).status, "already");
    assert.equal(core.runPage(1)!.jobsUsed, 1);
  });

  test("two helpers ask at the same moment: one gets the job", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    const b = pair("Laptop B", "ai-two");
    assert.deepEqual([core.next(a).status, core.next(b).status], ["job", "nothing"]);
  });
});

describe("only what is allowed", () => {
  test("a member can't give out work or finish early", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 2);
    const job = take(a);
    save(a, job, "ai-one", 1);
    const move: LeadMove = { do: "give_work", jobs: [{ member: "Mia", title: "More", instructions: "More", items: 1 }] };
    const early = core.finish(a, { job: job.id, handover: job.handover, ai: "ai-one", move });
    assert.equal(early.status, "rejected");
    assert.match(early.message, /2 of 2 still to do/);
    save(a, job, "ai-one", 2);
    core.finish(a, { job: job.id, handover: job.handover, ai: "ai-one", move });
    assert.equal(core.runPage(1)!.jobsUsed, 1, "the member's move did nothing");
  });

  test("the lead can only use members of the team, and nothing of a bad plan is kept", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    const lead = take(a);
    const bad = core.finish(a, { job: lead.id, handover: lead.handover, ai: "ai-one", move: { do: "give_work", jobs: [{ member: "Mia", title: "T", instructions: "I", items: 1 }, { member: "Nobody", title: "T", instructions: "I", items: 1 }] } });
    assert.equal(bad.status, "rejected");
    assert.match(bad.message, /no member called Nobody/);
    assert.equal(core.runPage(1)!.jobs.length, 1);
    for (const move of [undefined, {}, { do: "give_work", jobs: [] }, { do: "give_work", jobs: [{ member: "Mia", title: "T", instructions: "I", items: 5000 }] }]) {
      assert.equal(core.finish(a, { job: lead.id, handover: lead.handover, ai: "ai-one", move: move as LeadMove }).status, "rejected");
    }
  });

  test("a pairing code works once, expires, and a new one replaces it", () => {
    core.addPairing("one");
    assert.equal(core.pair("wrong", "k", "X", ["ai"]), null);
    assert.ok(core.pair("one", "k1", "X", ["ai"]));
    assert.equal(core.pair("one", "k2", "X", ["ai"]), null);
    core.addPairing("two");
    home.clock.now += CODE_LASTS;
    assert.equal(core.pair("two", "k3", "X", ["ai"]), null);
    core.addPairing("three");
    core.addPairing("four");
    assert.equal(core.pair("three", "k4", "X", ["ai"]), null);
    assert.equal(core.pair("four", "k5", "X", ["ai"])!.name, "X (2)");
  });

  test("a removed helper is refused at once and its job moves without waiting", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    const b = pair("Laptop B", "ai-two");
    give(a, "ai-one");
    const job = take(a);
    save(a, job, "ai-one", 1);
    assert.equal(core.helperByKey("key-Laptop A"), a);
    assert.equal(core.removeHelper(a), true);
    assert.equal(core.helperByKey("key-Laptop A"), null);
    assert.deepEqual(take(b).left, [2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(core.runPage(1)!.jobs[1].done[0].helper, "Laptop A", "who did it is still known");
  });

  test("too many wrong passwords pause sign-in, then it opens again", () => {
    for (let i = 0; i < 10; i++) {
      assert.equal(core.mayTryPassword(), true);
      core.passwordWrong();
    }
    assert.equal(core.mayTryPassword(), false);
    home.clock.now += 11 * MINUTE;
    assert.equal(core.mayTryPassword(), true);
  });
});

describe("limits and problems", () => {
  test("the job limit stops the run and keeps what is done", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 1, 21);
    const page = core.runPage(run)!;
    assert.equal(page.status, "limit");
    assert.match(page.note, /limit of 20 jobs/);
    assert.equal(core.next(a).status, "nothing");
  });

  test("the time limit stops the run mid-job and shows partial results", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one");
    const job = take(a);
    save(a, job, "ai-one", 1);
    let last = "";
    for (let m = 0; m < 120; m += 2) {
      assert.equal(last === "moved", false, "not before the limit");
      home.clock.now += 2 * MINUTE;
      last = core.alive(a, job.id, job.handover).status;
    }
    assert.equal(last, "moved");
    nobodyWrites(home);
    const page = core.runPage(run)!;
    assert.equal(page.status, "limit");
    assert.equal(page.worked, 120 * MINUTE);
    assert.match(page.note, /limit of 120 minutes of work/);
    assert.equal(page.jobs[1].done.length, 1);
    assert.equal(save(a, job, "ai-one", 2), "moved");
    assert.equal(core.nextWake(), null);
  });

  test("waiting uses up no minutes: no computer, one that is off, or an AI out of capacity", () => {
    const run = ask();
    home.clock.now += 5 * HOUR;
    core.tick();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 5);
    let job = take(a);
    home.clock.now += 4 * MINUTE;
    save(a, job, "ai-one", 1);
    // Off for a night: neither the night nor the minutes until the home noticed count as work.
    home.clock.now += HOLD;
    core.tick();
    home.clock.now += 10 * HOUR;
    job = take(a);
    home.clock.now += 3 * MINUTE;
    save(a, job, "ai-one", 2);
    core.giveBack(a, { job: job.id, handover: job.handover, ai: "ai-one", why: "limit", until: home.clock.now + 6 * HOUR, message: "" });
    home.clock.now += 6 * HOUR;
    core.tick();
    job = take(a);
    // Asleep, and the home's timer didn't get to run: still not work.
    home.clock.now += 3 * HOUR;
    save(a, job, "ai-one", 3);
    const page = core.runPage(run)!;
    assert.equal(page.status, "working");
    assert.equal(page.worked, 7 * MINUTE);
    assert.equal(page.waited, 24 * HOUR + HOLD);
  });

  test("two computers side by side count once, and one going quiet doesn't stop the count", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    const b = pair("Laptop B", "ai-two");
    give(a, "ai-one", 5, 2);
    const [one, two] = [take(a), take(b)];
    for (let i = 0; i < 5; i++) {
      home.clock.now += 2 * MINUTE;
      if (i < 1) core.alive(a, one.id, one.handover);
      core.alive(b, two.id, two.handover);
      core.tick();
    }
    const page = core.runPage(run)!;
    assert.deepEqual([page.worked, page.waited], [10 * MINUTE, 0]);
    assert.deepEqual(page.jobs.slice(1).map((j) => j.status), ["waiting", "working"]);
  });

  test("a run that waits 7 days in total stops, says so, and keeps what is done", () => {
    const run = ask();
    home.clock.now += 4 * DAY;
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one");
    save(a, take(a), "ai-one", 1);
    home.clock.now += HOLD;
    core.tick();
    const due = core.nextWake()!;
    assert.equal(due, home.clock.now + 3 * DAY - HOLD);
    home.clock.now = due - 1;
    core.tick();
    assert.equal(core.runPage(run)!.status, "working");
    home.clock.now = due;
    core.tick();
    nobodyWrites(home);
    const page = core.runPage(run)!;
    assert.equal(page.status, "limit");
    assert.match(page.note, /waited 7 days in total/);
    assert.equal(page.jobs[1].done.length, 1);
    assert.equal(core.nextWake(), null);
  });

  test("stop keeps what is done, and the helper's next save is refused", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one");
    const job = take(a);
    save(a, job, "ai-one", 1);
    assert.equal(core.stop(run), true);
    assert.equal(core.stop(run), false);
    assert.equal(save(a, job, "ai-one", 2), "moved");
    assert.equal(core.runPage(run)!.jobs[1].done.length, 1);
  });

  test("an AI out of capacity gives the job back and rests; another computer carries on", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 3);
    const job = take(a);
    save(a, job, "ai-one", 1);
    const until = home.clock.now + 30 * MINUTE;
    assert.equal(core.giveBack(a, { job: job.id, handover: job.handover, ai: "ai-one", why: "limit", until, message: "" }).status, "saved");
    assert.deepEqual(core.next(a), { status: "resting", until });
    assert.match(core.overview([a]).runs[0].waitingFor, /Laptop A: its AI is out of capacity/);
    assert.equal(core.nextWake(), until);
    const b = pair("Laptop B", "ai-two");
    assert.deepEqual(take(b).left, [2, 3]);
    core.takeSignals();
    home.clock.now = until;
    core.tick();
    assert.equal(core.takeSignals().look, true, "A is told to look again");
  });

  test(`a job that fails ${MAX_FAILURES} times in a row stops the run; a saved result starts the count again`, () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 3);
    const fail = () => {
      const j = take(a);
      core.giveBack(a, { job: j.id, handover: j.handover, ai: "ai-one", why: "failed", message: "The AI's answer wasn't readable." });
    };
    fail();
    fail();
    save(a, take(a), "ai-one", 1);
    fail();
    fail();
    assert.equal(core.runPage(run)!.status, "working");
    fail();
    nobodyWrites(home);
    const page = core.runPage(run)!;
    assert.equal(page.status, "stuck");
    assert.match(page.note, /failed 3 times in a row.*wasn't readable/);
    assert.equal(page.jobs[1].done.length, 1);
  });

  test("the next try hears why the last answer couldn't be used, also after Go on, and only until a result is saved", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 2);
    const long = "The result's text is too long (22000 characters, at most 20000).";
    const fail = (message: string) => {
      const j = take(a);
      core.giveBack(a, { job: j.id, handover: j.handover, ai: "ai-one", why: "failed", message });
      return j.wrong;
    };
    assert.equal(fail(`The AI's answer couldn't be used. ${long}`), undefined);
    assert.equal(fail(`The AI's answer couldn't be used. ${long}`), long);
    assert.equal(fail(`The AI's answer couldn't be used. ${long}`), long);
    assert.equal(core.runPage(run)!.status, "stuck");
    core.carryOn(run);
    const job = take(a);
    assert.equal(job.wrong, long);
    save(a, job, "ai-one", 1);
    core.giveBack(a, { job: job.id, handover: job.handover, ai: "ai-one", why: "failed", message: "Claude took too long." });
    assert.equal(take(a).wrong, undefined, "another failure says nothing about the answer");
  });

  const back = (helper: number, job: Job, ai: string, why: "failed" | "trouble", what?: Trouble) =>
    core.giveBack(helper, { job: job.id, handover: job.handover, ai, why, what, message: "The AI's answer wasn't readable." }).status;

  for (const [what, words] of [["signed_out", /ai-one is signed out on Laptop A\. Sign in/], ["missing", /ai-one can't be started on Laptop A\. Install/], ["key_refused", /key for ai-one on Laptop A was refused/]] as const) {
    test(`an AI that is ${what} is the computer's problem: another computer carries on, and nothing counts as a failure`, () => {
      const run = ask();
      const a = pair("Laptop A", "ai-one");
      give(a, "ai-one", 3);
      const job = take(a);
      save(a, job, "ai-one", 1);
      assert.equal(back(a, job, "ai-one", "trouble", what), "saved");
      assert.equal(core.takeSignals().look, true, "the others are told at once");
      assert.equal(core.next(a).status, "resting", "A gets no more work for that AI until it is tried again");
      assert.match(core.overview([a]).helpers[0].problem, words);
      assert.match(core.overview([a]).runs[0].waitingFor, words, "the user is told what to fix");
      const b = pair("Laptop B", "ai-two");
      assert.match(core.overview([a, b]).runs[0].waitingFor, /Waiting for Laptop B to pick it up/);
      const second = take(b);
      assert.deepEqual(second.left, [2, 3]);
      assert.equal(home.sql("SELECT failures FROM tasks WHERE id = ?", job.id)[0].failures, 0);
      for (const n of second.left) save(b, second, "ai-two", n);
      core.finish(b, { job: second.id, handover: second.handover, ai: "ai-two" });
      const lead = take(b);
      core.finish(b, { job: lead.id, handover: lead.handover, ai: "ai-two", move: { do: "answer", text: "Done." } });
      assert.equal(core.runPage(run)!.status, "done");
    });
  }

  test("trouble on the only computer never stops the run; it goes on after Try again or a restart", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 3);
    for (let i = 0; i < 6; i++) {
      assert.equal(back(a, take(a), "ai-one", "trouble", "signed_out"), "saved");
      assert.equal(core.next(a).status, "resting");
      if (i % 2) assert.equal(core.tryAgain(a), true);
      else assert.equal(core.next(a, true).status, "job");
    }
    assert.equal(core.runPage(run)!.status, "working");
    assert.equal(core.overview([a]).helpers[0].problem, "");
    assert.deepEqual(take(a).left, [1, 2, 3]);
    assert.equal(core.tryAgain(99), false);
  });

  test("a member tied to the AI in trouble waits for that computer, not for one with another AI", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    const b = pair("Laptop B", "ai-two");
    give(a, "ai-one", 3);
    home.sql("UPDATE agents SET main_ai = 'ai-one'");
    back(a, take(a), "ai-one", "trouble", "signed_out");
    assert.equal(core.next(b).status, "nothing", "a backup is only for an AI out of capacity");
    assert.match(core.overview([a, b]).runs[0].waitingFor, /signed out on Laptop A/);
  });

  test("a job that failed on one computer goes to another one first", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 3);
    back(a, take(a), "ai-one", "failed");
    const again = take(a);
    assert.equal(again.kind, "member", "with no other computer, the same one tries again at once");
    const b = pair("Laptop B", "ai-two");
    back(a, again, "ai-one", "failed");
    assert.equal(core.next(a).status, "nothing", "kept for B");
    assert.match(core.overview([a, b]).runs[0].waitingFor, /Waiting for Laptop B/);
    const second = take(b);
    save(b, second, "ai-two", 1);
    assert.equal(core.runPage(run)!.status, "working");
    // A result was saved, so the count and the list of computers start again.
    back(b, second, "ai-two", "failed");
    assert.equal(core.next(b).status, "nothing");
    assert.deepEqual(take(a).left, [2, 3]);
  });

  test("it waits for another computer that is busy, but not for one that is off", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    const b = pair("Laptop B", "ai-two");
    give(a, "ai-one", 3, 2);
    const [one, two] = [take(a), take(b)];
    back(a, one, "ai-one", "failed");
    for (let i = 0; i < 10; i++) {
      home.clock.now += 2 * MINUTE;
      core.alive(b, two.id, two.handover);
      core.tick();
      assert.equal(core.next(a).status, "nothing", "B is busy, not gone");
    }
    // B goes quiet: A takes B's job, and then its own again.
    home.clock.now += HOLD;
    core.tick();
    assert.equal(take(a).id, one.id);
  });

  test("an idle computer that doesn't come for a failed job in time doesn't hold it up", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    pair("Laptop B", "ai-two");
    give(a, "ai-one", 3);
    back(a, take(a), "ai-one", "failed");
    assert.equal(core.next(a).status, "nothing");
    assert.equal(core.nextWake(), home.clock.now + OTHERS_FIRST);
    home.clock.now += OTHERS_FIRST;
    core.takeSignals();
    core.tick();
    assert.equal(core.takeSignals().look, true, "A is told to look again");
    take(a);
  });

  test("a job given back twice, because the answer was lost, is one failure", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 3);
    const job = take(a);
    assert.equal(back(a, job, "ai-one", "failed"), "saved");
    assert.equal(back(a, job, "ai-one", "failed"), "already");
    assert.equal(back(a, job, "ai-one", "failed"), "already");
    assert.equal(home.sql("SELECT failures FROM tasks WHERE id = ?", job.id)[0].failures, 1);
  });

  test("says which computer the work is waiting for", () => {
    ask();
    assert.match(core.overview().runs[0].waitingFor, /No computer is added yet/);
    const a = pair("Laptop A", "ai-one");
    assert.match(core.overview().runs[0].waitingFor, /Waiting for Laptop A, which is offline/);
    assert.match(core.overview([a]).runs[0].waitingFor, /Waiting for Laptop A to pick it up/);
    home.sql("UPDATE agents SET main_ai = 'ai-two'");
    assert.match(core.overview([a]).runs[0].waitingFor, /Waiting for a computer that has ai-two/);
    assert.equal(core.next(a).status, "nothing", "a member set to one AI never runs on another");
  });
});

describe("what is stored", () => {
  test("keys never reach a stored record", () => {
    const secret = `sk-ant-${"a1B2".repeat(8)}`;
    core.ask(1, `Use password=${"hunter2hunter2"} and ${secret}`, "request-0001");
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 1);
    const job = take(a);
    core.save(a, { job: job.id, handover: job.handover, ai: "ai-one", n: 1, item: { ...item(1), text: `Bearer ${"x9".repeat(20)} ${secret}`, points: [{ text: `ghp_${"Ab3".repeat(12)}`, basis: "assumed" }] } });
    const j = take(a);
    core.giveBack(a, { job: j.id, handover: j.handover, ai: "ai-one", why: "failed", message: `401 for key ${secret}` });
    const all = ["settings", "helpers", "clients", "teams", "agents", "runs", "tasks", "progress", "results", "events"].map((t) => JSON.stringify(home.sql(`SELECT * FROM ${t}`))).join();
    for (const s of [secret, "hunter2hunter2", "x9x9x9", "ghp_"]) assert.ok(!all.includes(s), s);
    assert.ok(all.includes("(hidden)"));
  });

  test("a broken or unsafe source is never kept, the result is, and unknown fields are dropped", () => {
    ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 1);
    const job = take(a);
    const send = (extra: object) => core.save(a, { job: job.id, handover: job.handover, ai: "ai-one", n: 1, item: { ...item(1), ...extra } as Item });
    assert.equal(send({ title: "" }).status, "rejected");
    const bad = [["javascript:alert(1)", "2027-01-04"], ["data:text/html,x", "2027-01-04"], ["the notes above", "2027-01-04"], ["https://example.com", "yesterday"]];
    assert.equal(send({ sources: bad.map(([url, readAt]) => ({ url, title: "x", readAt })), approved: true }).status, "saved");
    const [saved] = core.runPage(1)!.jobs[1].done;
    assert.deepEqual(saved.sources, []);
    assert.ok(!("approved" in saved));
    assert.equal(saved.points[0].basis, "assumed", "checked against nothing counts as assumed");
  });

  test("the user's own edit of a result can be kept as a new version, next to the agent's", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one", 1);
    const job = take(a);
    save(a, job, "ai-one", 1);
    core.finish(a, { job: job.id, handover: job.handover, ai: "ai-one" });
    // The edit itself comes in M2. This only makes sure the table has room for it.
    home.sql("INSERT INTO results (task_id, version, data, made_at) VALUES (?, 2, '[]', ?)", job.id, home.clock.now);
    const kept = home.sql("SELECT version, helper_id, ai FROM results WHERE task_id = ? ORDER BY version", job.id);
    assert.deepEqual(kept.map((r) => ({ ...r })), [{ version: 1, helper_id: a, ai: "ai-one" }, { version: 2, helper_id: null, ai: null }]);
    assert.equal(core.runPage(run)!.jobs[1].done.length, 1);
  });

  test("opening the home again keeps everything", () => {
    const run = ask();
    const a = pair("Laptop A", "ai-one");
    give(a, "ai-one");
    save(a, take(a), "ai-one", 1);
    const before = JSON.stringify(core.runPage(run));
    core = home.reopen();
    assert.equal(JSON.stringify(core.runPage(run)), before);
    assert.equal(core.overview().teams.length, 1);
  });
});

test("a home from before these limits is updated, and its work goes on", () => {
  const run = ask();
  const a = pair("Laptop A", "ai-one");
  give(a, "ai-one", 3);
  save(a, take(a), "ai-one", 1);
  // Back to how version 1 kept it.
  backToVersion4(home.sql);
  for (const t of ["skills", "rules"]) home.sql(`DROP TABLE ${t}`);
  home.sql("ALTER TABLE teams DROP COLUMN removed");
  for (const c of ["failed_on", "others_until", "given_back", "gets", "waits_for", "ai"]) home.sql(`ALTER TABLE tasks DROP COLUMN ${c}`);
  for (const c of ["worked", "waited", "counted_to"]) home.sql(`ALTER TABLE runs DROP COLUMN ${c}`);
  for (const c of ["trouble", "rests"]) home.sql(`ALTER TABLE helpers DROP COLUMN ${c}`);
  home.sql("ALTER TABLE runs ADD COLUMN ends_at INTEGER NOT NULL DEFAULT 5");
  for (const t of ["runs", "teams"]) home.sql(`UPDATE ${t} SET limits = '{"jobs":20,"minutes":120}'`);
  home.sql("UPDATE settings SET value = '1' WHERE key = 'version'");
  core = home.reopen();
  core = home.reopen();
  core.tick();
  const page = core.runPage(run)!;
  assert.deepEqual([page.status, page.limits], ["working", { jobs: 20, atOnce: 2, minutes: 120, waitingDays: 7, sendBacks: 2 }]);
  assert.deepEqual(take(a).left, [2, 3]);
});

describe("teams are kept apart", () => {
  // Two teams of one client and one of another, each with a member called Mia. Every text has its team's own mark.
  const TEAMS = [
    { id: 11, client: 21, mark: "MARK-NORTH" },
    { id: 12, client: 21, mark: "MARK-SOUTH" },
    { id: 13, client: 22, mark: "MARK-OTHER" },
  ];
  const marked = (n: number, mark: string): Item => ({
    ...item(n), title: `${mark} title ${n}`, text: `${mark} text`, points: [{ text: `${mark} point`, basis: "assumed" }],
    sources: [{ url: `https://example.com/${mark}`, title: `${mark} page`, readAt: "2027-01-04T09:00:00.000Z" }], decisions: [`${mark} decision`], questions: [`${mark} question`],
  });
  beforeEach(() => {
    home.sql("INSERT INTO clients (id, name) VALUES (21, 'Harbor Bakery'), (22, 'Pine Street Dental')");
    for (const { id, client, mark } of TEAMS) {
      home.sql("INSERT INTO teams (id, client_id, name, limits) VALUES (?, ?, ?, ?)", id, client, `${mark} team`, JSON.stringify({ jobs: 20, minutes: 120 }));
      home.sql("INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai) VALUES (?, 1, ?, 'Lead', 'lead', 1, ?, 'any')", id * 10, id, `${mark} lead instructions`);
      home.sql("INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai) VALUES (?, 1, ?, 'Mia', 'member', 1, ?, 'any')", id * 10 + 1, id, `${mark} member instructions`);
      home.sql("INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai) VALUES (?, 1, ?, ?, 'member', 1, 'x', 'any')", id * 10 + 2, id, `Only in ${mark}`);
    }
  });

  test("on the same helper, no job ever holds anything of another team", () => {
    const runs = new Map(TEAMS.map(({ id, mark }) => [core.ask(id, `${mark} request`, `request-${mark}`).id, mark]));
    const a = pair("Laptop A", "ai-one");
    let jobs = 0;
    for (let turn = 0; turn < 50; turn++) {
      const next = core.next(a);
      if (next.status !== "job") break;
      jobs++;
      const { job } = next;
      const mark = TEAMS.find((t) => job.team.startsWith(t.mark))!.mark;
      const others = TEAMS.filter((t) => t.mark !== mark).map((t) => t.mark);
      const sent = { job: job.id, handover: job.handover, ai: "ai-one" };
      const clean = (v: unknown) => { for (const o of others) assert.ok(!JSON.stringify(v).includes(o), `${mark} was given ${o}`); };
      clean(job);
      if (job.kind === "member") {
        core.save(a, { ...sent, n: job.left[0], item: marked(job.left[0], mark) });
        // Handed out again half-way: what is carried over is the team's own too.
        const again = take(a);
        clean(again);
        assert.equal(again.done.length, 1);
        core.save(a, { ...sent, handover: again.handover, n: again.left[0], item: marked(again.left[0], mark) });
        assert.equal(core.finish(a, { ...sent, handover: again.handover }).status, "saved");
      } else {
        const move: LeadMove = job.results.length ? { do: "answer", text: `${mark} answer` } : { do: "give_work", jobs: [{ member: "Mia", title: `${mark} job`, instructions: `${mark} do it`, items: 2 }] };
        assert.equal(core.finish(a, { ...sent, move }).status, "saved");
      }
    }
    assert.equal(jobs, 9, "three turns for each of three teams");
    for (const [run, mark] of runs) {
      const page = JSON.stringify(core.runPage(run));
      assert.match(page, new RegExp(`${mark} answer`));
      for (const t of TEAMS) if (t.mark !== mark) assert.ok(!page.includes(t.mark));
    }
  });

  test("a lead can't give work to another team's member, also of the same client", () => {
    core.ask(11, "Request", "request-0011");
    const a = pair("Laptop A", "ai-one");
    const lead = take(a);
    assert.deepEqual(lead.members.map((m) => m.name), ["Mia", "Only in MARK-NORTH"]);
    for (const other of ["Only in MARK-SOUTH", "Only in MARK-OTHER"]) {
      const r = core.finish(a, { job: lead.id, handover: lead.handover, ai: "ai-one", move: { do: "give_work", jobs: [{ member: other, title: "T", instructions: "I", items: 1 }] } });
      assert.equal(r.status, "rejected");
    }
    // The same name in both teams means the lead's own team's member.
    core.finish(a, { job: lead.id, handover: lead.handover, ai: "ai-one", move: { do: "give_work", jobs: [{ member: "Mia", title: "T", instructions: "I", items: 1 }] } });
    assert.equal(take(a).member.instructions, "MARK-NORTH member instructions");
  });

  test("a helper can't save into a job it wasn't handed", () => {
    core.ask(11, "Request", "request-0011");
    core.ask(12, "Request", "request-0012");
    const a = pair("Laptop A", "ai-one");
    const mine = take(a);
    assert.equal(core.finish(a, { job: mine.id + 1, handover: 1, ai: "ai-one", move: { do: "answer", text: "x" } }).status, "moved");
    assert.equal(core.finish(a, { job: mine.id + 1, handover: 0, ai: "ai-one", move: { do: "answer", text: "x" } }).status, "moved");
  });

  test("a job keeps the version of the instructions it was given", () => {
    const run = core.ask(11, "Request", "request-0011").id;
    home.sql("UPDATE agents SET current = 0 WHERE id = 110");
    home.sql("INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai) VALUES (110, 2, 11, 'Lead', 'lead', 1, 'newer', 'any')");
    const a = pair("Laptop A", "ai-one");
    const lead = take(a);
    assert.deepEqual([lead.member.version, lead.member.instructions], [1, "MARK-NORTH lead instructions"]);
    assert.equal(core.runPage(run)!.jobs.length, 1);
  });
});
