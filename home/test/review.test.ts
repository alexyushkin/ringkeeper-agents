// The reviewer, the writing rules the home checks itself, send-backs, versions, and what the user decides.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { HOLD } from "../src/core.ts";
import type { Core, ItemState } from "../src/core.ts";
import type { GivenJob, Item, Job, Verdict } from "../src/shared/types.ts";
import { nobodyWrites, testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

let home: TestHome;
let core: Core;
let run: number;
let a: number;
beforeEach(() => {
  home = testHome(undefined, true);
  core = home.core;
  a = pair("Laptop A");
});

const pair = (name: string, ...ais: string[]) => {
  core.addPairing(name);
  return core.pair(name, `key-${name}`, name, ais.length ? ais : ["Claude"])!.id;
};
let asked = 0;
const ask = (goal = "Open a bakery") => (run = core.ask(1, goal, `request-${++asked}`.padEnd(12, "x")).id);
const edit = (what: string, sent: Record<string, unknown>) => core.edit(what, { team: 1, ...sent }).id;
const take = (helper = a, ...holding: Job[]): Job => {
  const got = core.next(helper, false, holding.map((j) => j.id));
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const nothing = (helper = a) => assert.equal(core.next(helper).status, "nothing");
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const job = (title: string, items: number, ...after: number[]): GivenJob => ({ member: "Mia", title, instructions: `Do ${title}`, items, after });
/** Asks and lets the lead give out these jobs. */
const plan = (...jobs: GivenJob[]) => {
  ask();
  const lead = take();
  assert.equal(core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs } }).status, "saved");
};
const item = (text: string, more: Partial<Item> = {}): Item => ({ title: `Title of ${text}`, text, points: [], sources: [], decisions: [], questions: [], ...more });
const save = (j: Job, n: number, text = `TEXT-${n}-${j.handover}`, more: Partial<Item> = {}, helper = a) => core.save(helper, { ...stamp(j), n, item: item(text, more) });
const finish = (j: Job, helper = a) => core.finish(helper, stamp(j));
/** Makes everything that is left, and finishes. */
const make = (j: Job, helper = a) => {
  for (const n of j.left) assert.equal(save(j, n, undefined, {}, helper).status, "saved");
  assert.equal(finish(j, helper).status, "saved");
};
/** Sends these back with a reason, and passes the others. */
const judge = (j: Job, ...back: number[]) => {
  assert.equal(j.kind, "review");
  assert.equal(core.finish(a, { ...stamp(j), verdicts: j.check!.map((c): Verdict => ({ n: c.n, ok: !back.includes(c.n), notes: back.includes(c.n) ? `REASON-${c.n}` : "" })) }).status, "saved");
};
const shown = (title: string) => core.runPage(run)!.jobs.find((j) => j.title === title)!;
const states = (title: string) => shown(title).done.map((d) => `${d.n}.${d.version} ${d.state}`);
const state = (title: string, n: number): ItemState => shown(title).done.find((d) => d.n === n)!.state;
const decide = (title: string, n: number, how: string, more: Record<string, unknown> = {}) => {
  const j = shown(title);
  return core.decide(run, { job: j.id, n, version: j.done.find((d) => d.n === n)!.version, do: how, ...more });
};
/** Result 1 of "Find" is sent back until the user has to decide. The others pass. */
const untilUser = (items = 1) => {
  plan(job("Find", items));
  sendBackUntilUser();
};
const sendBackUntilUser = () => {
  for (let i = 0; i < 3; i++) {
    make(take());
    judge(take(), 1);
  }
  assert.equal(state("Find", 1), "user");
};

describe("the reviewer's job", () => {
  test("holds the work, its sources, the job and the rules, and nothing about who made it", () => {
    edit("save-agent", { id: 2, version: 1, name: "Zelda", instructions: "MAKER-HOW", mainAi: "any", backupAi: null });
    edit("save-skill", { agent: 2, title: "MAKER-SKILL", text: "MAKER-SKILL-TEXT" });
    edit("save-skill", { agent: 3, title: "REVIEW-SKILL", text: "REVIEW-SKILL-TEXT" });
    edit("save-rule", { text: "RULE-ONE: Zelda writes prices in euros." });
    ask("GOAL: ask Zelda to find a mill");
    const lead = take();
    core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs: [{ member: "Zelda", title: "Mills for Zelda", instructions: "Zelda, HOW-TO", items: 1, after: [] }] } });
    const j = take();
    save(j, 1, "WORK-TEXT", {
      points: [{ text: "POINT", basis: "checked", source: 0 }], sources: [{ url: "https://example.com/SOURCE", title: "Page", readAt: "2027-01-04T09:00:00.000Z" }],
      decisions: ["MAKER-DECISION"], questions: ["MAKER-QUESTION"],
    });
    finish(j);
    const got = JSON.stringify(take());
    for (const has of ["GOAL", "HOW-TO", "WORK-TEXT", "POINT", "example.com/SOURCE", "RULE-ONE", "REVIEW-SKILL-TEXT", "Rae"]) assert.ok(got.includes(has), `it needs ${has}`);
    for (const hidden of ["Zelda", "MAKER-", "Laptop A", "checked", "assumed", "basis", "helper"]) assert.ok(!got.includes(hidden), `it must not get ${hidden}`);
    // The AI at its top level is the one that does the check. Nothing says which one made the work.
    const { ai, ...rest } = JSON.parse(got) as Job;
    assert.equal(ai, "Claude");
    assert.ok(!JSON.stringify(rest).includes("Claude"));
  });

  test("a fixed version comes with the reviewer's own earlier words, never another one's", () => {
    plan(job("Find", 2));
    make(take());
    judge(take(), 2);
    const [found] = home.sql("SELECT id FROM tasks WHERE title = 'Find'");
    home.sql("INSERT INTO checks (task_id, n, version, k, by_whom, agent_id, verdict, notes, made_at) VALUES (?, 2, 1, 9, 'reviewer', 99, 'back', 'OTHER-VERDICT', 0)", found.id);
    const again = take();
    save(again, 2, "SECOND");
    finish(again);
    const check = take();
    assert.deepEqual(check.check!.map((c) => [c.n, c.text, c.before]), [[2, "SECOND", "REASON-2"]], "only the changed one is checked again");
    assert.deepEqual(check.others, ["Title of TEXT-1-1"], "with the names of the others, to notice a repeat");
    assert.ok(!JSON.stringify(check).includes("OTHER-VERDICT"));
  });

  test("the lead can't give it work, and it isn't one of the team's jobs", () => {
    ask();
    const lead = take();
    assert.deepEqual(lead.members.map((m) => m.name), ["Mia"]);
    const move = (member: string) => core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs: [{ ...job("Find", 1), member }] } });
    assert.match(move("Rae").message, /no member called Rae/);
    move("Mia");
    make(take());
    judge(take());
    assert.equal(core.runPage(run)!.jobsUsed, 1);
  });

  test("a rule added while the work goes on counts neither for the maker nor for the check", () => {
    plan(job("Find", 1));
    const j = take();
    edit("save-rule", { text: "LATE-RULE" });
    edit("save-writing", { words: "TEXT-1-1" });
    make(j);
    assert.deepEqual(states("Find"), ["1.1 new"]);
    assert.ok(!JSON.stringify(take()).includes("LATE-RULE"));
  });

  test("a made result isn't called done before its check, and the page says what happens after the last job", () => {
    plan(job("Find", 2));
    const says = () => { const [o, p] = [core.overview().runs[0], core.runPage(run)!]; return [o.itemsDone, o.items, o.unchecked, shown("Find").unchecked, o.now === p.now, o.now, o.status]; };
    make(take());
    const check = take();
    assert.deepEqual(says(), [2, 2, 2, 2, true, "The results are being checked. Some may be made again.", "working"]);
    judge(check, 2);
    assert.deepEqual(says(), [1, 2, 0, 0, true, "", "working"]);
    make(take());
    judge(take());
    const lead = take();
    assert.deepEqual(says(), [2, 2, 0, 0, true, "The results are in, and the lead is putting the answer together. The work isn't finished yet.", "working"]);
    core.finish(a, { ...stamp(lead), move: { do: "answer", text: "ALL-DONE" } });
    assert.deepEqual(says(), [2, 2, 0, 0, true, "", "done"]);
  });

  test("a verdict for each result, no more and no fewer, or nothing counts", () => {
    plan(job("Find", 2));
    make(take());
    const check = take();
    const say = (verdicts: unknown) => core.finish(a, { ...stamp(check), verdicts: verdicts as Verdict[] });
    const ok = (n: number) => ({ n, ok: true, notes: "" });
    for (const bad of [undefined, [], [ok(1)], [ok(1), ok(1)], [ok(1), ok(2), ok(3)], [ok(1), { n: 2, ok: "yes", notes: "" }], [ok(1), { n: 2, ok: false, notes: " " }]]) assert.equal(say(bad).status, "rejected", JSON.stringify(bad));
    assert.deepEqual(states("Find"), ["1.1 new", "2.1 new"]);
    assert.equal(say([ok(2), ok(1)]).status, "saved");
    assert.equal(say([ok(2), ok(1)]).status, "already", "sent twice, it counts once");
    assert.equal(shown("Find").status, "done");
  });

  test("a lot of text is checked in parts, and every result gets its check", () => {
    plan(job("Find", 12));
    const j = take();
    for (const n of j.left) assert.equal(save(j, n, "x".repeat(18_000), { title: `T${n}` }).status, "saved");
    finish(j);
    const seen: number[] = [];
    while (shown("Find").status === "checking") {
      const check = take();
      assert.ok(check.check!.length < 12);
      seen.push(...check.check!.map((c) => c.n));
      judge(check);
    }
    assert.deepEqual(seen, j.left);
  });

  test("a check moves to another computer like any job, and the late one is refused", () => {
    const b = pair("Laptop B");
    plan(job("Find", 1));
    make(take());
    const first = take();
    assert.match(shown("Find").on, /Laptop A, Claude, checked by Rae/);
    home.clock.now += HOLD + 1;
    const second = take(b);
    assert.deepEqual([second.id, second.handover], [first.id, 2]);
    assert.equal(core.finish(a, { ...stamp(first), verdicts: [{ n: 1, ok: false, notes: "LATE" }] }).status, "moved");
    assert.equal(core.finish(b, { ...stamp(second), verdicts: [{ n: 1, ok: true, notes: "" }] }).status, "saved");
    assert.equal(shown("Find").status, "done");
  });

  test("quiet for long, but nobody took the job: its answer still counts, whoever it is", () => {
    ask();
    const lead = take();
    home.clock.now += HOLD + 1;
    core.tick();
    assert.equal(core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs: [job("Find", 1)] } }).status, "saved");
    make(take());
    const check = take();
    home.clock.now += HOLD + 1;
    core.tick();
    judge(check);
    assert.equal(shown("Find").status, "done");
  });

  test("a reviewer taken out of the team finishes its check, and the next job isn't checked", () => {
    plan(job("Find", 1), job("Then", 1, 1));
    make(take());
    const check = take();
    edit("remove-agent", { id: 3 });
    judge(check);
    make(take());
    assert.deepEqual([shown("Find").status, shown("Then").status], ["done", "done"]);
  });
});

describe("sending back", () => {
  test("only what was sent back is made again, with the old text and the reason, and every version stays", () => {
    plan(job("Find", 3));
    make(take());
    judge(take(), 2);
    assert.deepEqual([shown("Find").status, states("Find")], ["waiting", ["1.1 ok", "2.1 back", "3.1 ok"]]);
    const again = take();
    assert.deepEqual([again.kind, again.left, again.done.map((d) => d.n)], ["member", [2], [1, 3]]);
    assert.deepEqual(again.fix, [{ n: 2, title: "Title of TEXT-2-1", text: "TEXT-2-1", sources: [], why: ["REASON-2"] }]);
    assert.equal(save(again, 1, "REPLACED").status, "already", "a finished one can't be made again");
    make(again);
    judge(take());
    const lead = take();
    assert.deepEqual(lead.results[0].items.map((i) => i.text), ["TEXT-1-1", "TEXT-2-2", "TEXT-3-1"]);
    const all = core.versions(run, again.id, 2)!;
    assert.deepEqual(all.map((v) => [v.version, v.text, v.said.map((s) => `${s.by} ${s.verdict} ${s.notes}`.trim())]), [[2, "TEXT-2-2", ["Rae ok"]], [1, "TEXT-2-1", ["Rae back REASON-2"]]]);
    assert.equal(core.versions(run + 1, again.id, 2), null, "only as part of its own work");
  });

  test("a job that waits for it starts only when all of it is passed", () => {
    plan(job("Find", 1), job("Then", 1, 1));
    make(take());
    const check = take();
    nothing(pair("Laptop B"));
    judge(check, 1);
    const again = take();
    assert.equal(again.title, "Find");
    make(again);
    judge(take());
    assert.deepEqual(take().results.map((r) => r.items[0].text), ["TEXT-1-2"]);
  });

  test("a job sent back can move to another computer halfway, and nothing is made twice", () => {
    const b = pair("Laptop B", "Codex");
    plan(job("Find", 4));
    make(take());
    judge(take(), 1, 2, 4);
    const first = take();
    save(first, 1);
    home.clock.now += HOLD + 1;
    const second = take(b);
    assert.deepEqual([second.left, second.fix!.map((f) => f.n)], [[2, 4], [2, 4]]);
    assert.equal(save(first, 2).status, "moved");
    make(second, b);
    assert.deepEqual(states("Find"), ["1.2 new", "2.2 new", "3.1 ok", "4.2 new"]);
    assert.deepEqual(take().check!.map((c) => c.n), [1, 2, 4]);
  });

  test("a lost answer doesn't make a second version or a second check", () => {
    plan(job("Find", 1));
    const j = take();
    assert.deepEqual([save(j, 1).status, save(j, 1, "OTHER").status, finish(j).status, finish(j).status], ["saved", "already", "saved", "already"]);
    assert.equal(home.sql("SELECT COUNT(*) AS n FROM tasks WHERE kind = 'review'")[0].n, 1);
    judge(take(), 1);
    assert.equal(finish(j).status, "already");
    const again = take();
    assert.equal(save(j, 1, "OLD").status, "already");
    make(again);
    assert.deepEqual(states("Find"), ["1.2 new"]);
  });

  for (const [sendBacks, tries] of [[0, 1], [1, 2], [2, 3]] as const) test(`with ${sendBacks} send-backs the user decides after ${tries} tries`, () => {
    edit("save-team", { name: "First team", jobs: 20, atOnce: 2, minutes: 120, waitingDays: 7, sendBacks });
    plan(job("Find", 1));
    for (let i = 1; i <= tries; i++) {
      assert.notEqual(shown("Find").status, "asking");
      make(take());
      judge(take(), 1);
    }
    assert.deepEqual([shown("Find").status, states("Find")], ["asking", [`1.${tries} user`]]);
    nothing();
  });
});

describe("writing rules the home checks", () => {
  const rules = (sent: Record<string, unknown>) => edit("save-writing", sent);

  test("a result that breaks one goes back before the reviewer sees it, and its helper isn't stopped", () => {
    rules({ dashes: true, words: "cheap\nbest in class", length: 100 });
    plan(job("Find", 4));
    const j = take();
    assert.equal(j.rules.length, 3, "the maker is told the rules too");
    for (const [n, text] of [[1, "Good — and cheap"], [2, "x".repeat(101)], [3, "They say \"cheap — best in class\""], [4, "Fine"]] as const) assert.equal(save(j, n, text, { title: "T" }).status, "saved");
    finish(j);
    assert.deepEqual([shown("Find").status, states("Find")], ["waiting", ["1.1 back", "2.1 back", "3.1 new", "4.1 new"]]);
    assert.equal(home.sql("SELECT COUNT(*) AS n FROM tasks WHERE kind = 'review'")[0].n, 0, "nothing is asked of the reviewer yet");
    const again = take();
    assert.deepEqual(again.fix!.map((f) => f.why.length), [1, 1]);
    assert.match(again.fix![0].why[0], /long dash.*\n.*"cheap"/s);
    make(again);
    assert.deepEqual(take().check!.map((c) => c.n), [1, 2, 3, 4]);
  });

  test("curly quotes are put right, not sent back, and only where they aren't in a quote, link or code", () => {
    rules({ quotes: true });
    plan(job("Find", 1));
    const j = take();
    save(j, 1, "It’s “their ‘best’ bag”, see `it’s`", { title: "Mia’s", points: [{ text: "It’s", basis: "assumed" }] });
    finish(j);
    const [d] = shown("Find").done;
    assert.deepEqual([d.text, d.title, d.points[0].text, d.state], ["It's \"their ‘best’ bag\", see `it’s`", "Mia's", "It's", "new"]);
  });

  test("they work without a reviewer, and count toward the same limit", () => {
    edit("remove-agent", { id: 3 });
    rules({ words: "cheap" });
    plan(job("Find", 2));
    let j = take();
    save(j, 1, "cheap");
    save(j, 2, "fine");
    finish(j);
    for (let i = 0; i < 2; i++) {
      j = take();
      assert.deepEqual(j.left, [1]);
      save(j, 1, "cheap");
      finish(j);
    }
    assert.deepEqual([shown("Find").status, states("Find")], ["asking", ["1.3 user", "2.1 ok"]]);
  });

  test("the lead's answer is checked too, sent back at most as often, and then given with a word about it", () => {
    rules({ dashes: true, length: 50 });
    ask();
    const answer = (text: string) => core.finish(a, { ...stamp(take()), move: { do: "answer", text } }).status;
    assert.equal(answer("One — two"), "saved");
    assert.equal(core.runPage(run)!.status, "working");
    const again = take();
    assert.deepEqual([again.fix![0].text, again.fix![0].why.length], ["One — two", 1]);
    core.giveBack(a, { ...stamp(again), why: "failed", message: "x" });
    assert.equal(take().fix![0].text, "One — two");
    assert.equal(answer("Three — four"), "saved");
    assert.equal(answer("Five — six"), "saved");
    const page = core.runPage(run)!;
    assert.deepEqual([page.status, page.answer], ["done", "Five — six"]);
    assert.match(page.note, /still breaks your rules/);
    ask();
    assert.equal(answer("A long answer about everything that was found, with all that belongs to it"), "saved");
    assert.deepEqual([core.runPage(run)!.status, core.runPage(run)!.note], ["done", ""], "the length is for one result, not for the answer");
  });

  test("a text that is too long is made shorter once, then kept, checked and marked. Nobody waits for the user", () => {
    edit("save-team", { name: "First team", jobs: 20, minutes: 60, waitingDays: 7, sendBacks: 0 });
    rules({ length: 100 });
    plan(job("Find", 2), job("Sum up", 1, 1));
    let j = take();
    save(j, 1, "x".repeat(140));
    save(j, 2, "fine");
    finish(j);
    j = take();
    assert.deepEqual([j.left, j.fix![0].why.length, j.longest], [[1], 1, 100]);
    assert.match(j.fix![0].why[0], /140 characters long, and at most 100 are allowed\. Say the same in fewer words/);
    save(j, 1, "y".repeat(120));
    finish(j);
    assert.deepEqual([states("Find"), shown("Find").status], [["1.2 new", "2.1 new"], "checking"]);
    judge(take());
    assert.deepEqual([states("Find"), shown("Find").status, shown("Find").done.map((d) => d.long.slice(0, 15))], [["1.2 ok", "2.1 ok"], "done", ["Its text is 120", ""]]);
    assert.equal(take().title, "Sum up", "the job that waited starts");
    assert.deepEqual(core.versions(run, shown("Find").id, 1)!.map((v) => v.said.map((s) => s.verdict)), [["long", "ok"], ["shorten"]]);
  });

  test("a text longer than a home keeps loses its end, and is asked for once more. So does the lead's answer", () => {
    plan(job("Find", 1));
    let j = take();
    save(j, 1, "a".repeat(25_000), { title: "Long" });
    finish(j);
    j = take();
    assert.match(j.fix![0].why[0], /over 20000 characters long, so its end was cut off/);
    save(j, 1, "b".repeat(20_001), { title: "Long" });
    finish(j);
    judge(take());
    const [d] = shown("Find").done;
    assert.deepEqual([d.state, d.text.length, d.text.endsWith("(The rest was too long and was cut off here.)")], ["ok", 20_000, true]);
    const answer = (text: string) => core.finish(a, { ...stamp(take()), move: { do: "answer", text } });
    assert.equal(answer("z".repeat(30_000)).status, "saved");
    assert.equal(core.runPage(run)!.status, "working");
    answer("Short.");
    assert.deepEqual([core.runPage(run)!.status, core.runPage(run)!.answer], ["done", "Short."]);
  });

  test("a reviewer's long note is used, and only what is far over is cut off", () => {
    plan(job("Find", 1));
    make(take());
    const note = (notes: string) => core.finish(a, { ...stamp(take()), verdicts: [{ n: 1, ok: false, notes }] }).status;
    assert.equal(note("n".repeat(2_500)), "saved");
    const again = take();
    assert.equal(again.fix![0].why[0].length, 2_500);
    make(again);
    assert.equal(note("m".repeat(9_000)), "saved");
    const [why] = take().fix![0].why;
    assert.equal(why.length, 4_000);
    assert.match(why, /cut off here\.\)$/);
  });

  test("a result that says who made it goes back when there is a reviewer. A topic is fine", () => {
    plan(job("Find", 4));
    const j = take();
    save(j, 1, "I checked this on Claude.");
    save(j, 2, "Claude costs 20 dollars a month.");
    save(j, 3, "Prices from the site.", { points: [{ text: "Checked by Mia", basis: "checked", source: 0 }], sources: [{ url: "https://example.com", title: "x", readAt: "2027-01-04T09:00:00.000Z" }] });
    save(j, 4, "This was made on Laptop A");
    assert.deepEqual(states("Find"), ["1.1 back", "2.1 new", "3.1 back", "4.1 back"]);
  });

  test("without a reviewer nobody has to be kept from knowing", () => {
    edit("remove-agent", { id: 3 });
    plan(job("Find", 1));
    const j = take();
    save(j, 1, "I checked this on Claude.");
    finish(j);
    assert.equal(shown("Find").status, "done");
  });

  test("each is a rule of the team: changed on its own page, replaced, and gone when switched off", () => {
    edit("save-rule", { text: "Prices in euros." });
    rules({ dashes: true, quotes: true, length: 300, words: "cheap, Cheap\n best  in class " });
    const page = () => core.teamPage(1)!;
    assert.deepEqual(page().writing, { dashes: true, quotes: true, length: 300, words: ["Cheap", "best in class"] });
    assert.equal(page().rules.filter((r) => r.code).length, 4);
    const before = page().rules.map((r) => r.id);
    rules({ dashes: true, quotes: true, length: 300, words: "Cheap\nbest in class" });
    assert.deepEqual(page().rules.map((r) => r.id), before, "the same again changes nothing");
    const code = page().rules.find((r) => r.code)!;
    assert.throws(() => edit("save-rule", { id: code.id, text: "Dashes are fine." }), /under Writing rules/i);
    rules({ length: 400 });
    assert.deepEqual([page().writing, page().rules.map((r) => r.text)], [{ length: 400 }, ["Prices in euros.", "Keep the text of each result to at most 400 characters."]]);
    for (const bad of [{ length: 10 }, { length: 1.5 }, { length: 99_999 }, { words: "x".repeat(61) }, { words: Array.from({ length: 31 }, (_, i) => `w${i}`).join() }]) assert.throws(() => rules(bad));
    rules({});
    assert.deepEqual([page().writing, page().rules.length], [{}, 1]);
  });
});

describe("the user decides", () => {
  test("other jobs go on, and only the final answer and what waits for it wait", () => {
    const b = pair("Laptop B");
    plan(job("Beside", 1), job("Find", 2), job("After", 1, 2));
    const beside = take(b);
    sendBackUntilUser();
    assert.deepEqual([beside.title, shown("Find").status, state("Find", 2)], ["Beside", "asking", "ok"]);
    make(beside, b);
    judge(take());
    nothing();
    const o = core.overview().runs[0];
    assert.deepEqual([o.needsYou, o.status], [1, "working"]);
    decide("Find", 1, "accept");
    assert.deepEqual([shown("Find").status, core.overview().runs[0].needsYou], ["done", 0]);
    const after = take();
    assert.deepEqual([after.title, after.results[0].items.map((i) => i.text)], ["After", ["TEXT-1-3", "TEXT-2-1"]]);
    make(after);
    judge(take());
    assert.equal(take().kind, "lead");
  });

  test("an edit is a new version by the user, isn't checked again, and the old one stays", () => {
    edit("save-writing", { words: "cheap" });
    untilUser();
    decide("Find", 1, "edit", { title: "Mine", text: "MY-TEXT, cheap" });
    const lead = take();
    assert.deepEqual(lead.results[0].items.map((i) => [i.title, i.text, i.member, i.ai, i.points]), [["Mine", "MY-TEXT, cheap", "You", "", []]]);
    const all = core.versions(run, shown("Find").id, 1)!;
    assert.deepEqual(all.map((v) => [v.version, v.by.split(" ")[0], v.said.at(-1)?.verdict]), [[4, "You", undefined], [3, "Mia", "edited"], [2, "Mia", "back"], [1, "Mia", "back"]]);
  });

  test("dropped: the team goes on without it, and the lead is told", () => {
    untilUser(2);
    decide("Find", 1, "drop");
    const lead = take();
    assert.deepEqual([lead.results[0].items.map((i) => i.n), lead.results[0].dropped], [[2], ["Title of TEXT-1-3"]]);
    const o = core.overview().runs[0];
    assert.deepEqual([o.itemsDone, o.items], [1, 1]);
  });

  test("sent back with a comment: made again with it, checked with it, and the user is asked again if it still fails", () => {
    untilUser();
    decide("Find", 1, "back", { comment: "MY-WISH" });
    const again = take();
    assert.deepEqual(again.fix![0].why, ["REASON-1", "MY-WISH"]);
    make(again);
    const check = take();
    assert.deepEqual([check.check![0].user, check.check![0].before], ["MY-WISH", "REASON-1"]);
    judge(check, 1);
    assert.deepEqual(states("Find"), ["1.4 user"]);
    decide("Find", 1, "accept");
    assert.equal(shown("Find").status, "done");
  });

  test("with several to decide, the job goes on after the last one", () => {
    plan(job("Find", 3));
    for (let i = 0; i < 3; i++) {
      make(take());
      judge(take(), 1, 2, 3);
    }
    assert.equal(decide("Find", 1, "accept").left, 2);
    assert.equal(decide("Find", 2, "back", { comment: "More" }).left, 1);
    nothing();
    assert.equal(decide("Find", 3, "drop").left, 0);
    assert.deepEqual(take().left, [2]);
  });

  test("a button on an old page does nothing: decided already, another version, other work, or not asked", () => {
    untilUser();
    const j = shown("Find");
    const press = (sent: Record<string, unknown>, id = run) => () => core.decide(id, { job: j.id, n: 1, version: 3, do: "accept", ...sent });
    for (const p of [press({ version: 2 }), press({ version: undefined }), press({ n: 2 }), press({ job: 999 }), press({}, run + 1)]) assert.throws(p, /already decided/);
    assert.throws(press({ do: "approve" }), /Reload/);
    assert.throws(press({ do: "back", comment: " " }));
    assert.throws(press({ do: "edit", title: "x", text: "" }));
    assert.throws(press({ do: "edit", title: "x", text: `sk-practice-${"a1b2c3d4".repeat(4)}` }), /key or password/);
    assert.deepEqual(states("Find"), ["1.3 user"], "nothing of it is kept");
    press({})();
    assert.throws(press({}), /already decided/);
    core.stop(run);
    assert.throws(press({}));
  });

  test("no helper can decide, whatever it sends", () => {
    untilUser();
    const old = { job: shown("Find").id, handover: 3, ai: "Claude" };
    assert.equal(core.save(a, { ...old, n: 1, item: item("MINE") }).status, "already");
    assert.equal(core.finish(a, old).status, "already");
    assert.deepEqual(states("Find"), ["1.3 user"]);
  });

  test("waiting for the user counts as waiting, and stops at that limit with everything kept", () => {
    untilUser();
    const wake = core.nextWake()!;
    assert.ok(wake > home.clock.now && wake <= home.clock.now + 7 * 86_400_000);
    home.clock.now = wake;
    core.tick();
    nobodyWrites(home);
    const page = core.runPage(run)!;
    assert.deepEqual([page.status, shown("Find").status, shown("Find").done.length], ["limit", "stopped", 1]);
    assert.match(page.note, /waited 7 days/);
    assert.throws(() => decide("Find", 1, "accept"));
  });

  test("stopped while a check is going on: the check is refused and nothing is lost", () => {
    plan(job("Find", 1));
    make(take());
    const check = take();
    core.stop(run);
    assert.equal(core.finish(a, { ...stamp(check), verdicts: [{ n: 1, ok: true, notes: "" }] }).status, "moved");
    assert.deepEqual([shown("Find").status, states("Find")], ["stopped", ["1.1 new"]]);
  });
});

test("one reviewer in a team, added with a button, and copied as a reviewer", () => {
  assert.throws(() => edit("add-reviewer", {}), /already has a reviewer/);
  const shop = core.edit("add-team", { name: "Shop", client: 1 }).id;
  const roles = () => core.teamPage(shop)!.agents.map((x) => x.role);
  assert.deepEqual(roles(), ["lead", "member"]);
  core.edit("copy-agent", { team: 1, id: 3, to: shop });
  assert.deepEqual(roles(), ["lead", "member", "reviewer"]);
  assert.throws(() => core.edit("copy-agent", { team: 1, id: 3, to: shop }), /already has a reviewer/);
  assert.deepEqual(core.teamPage(core.edit("add-team", { name: "Office", client: 1, reviewer: true }).id)!.agents.map((x) => x.role), ["lead", "member", "reviewer"]);
});

// A lead planned five results for a job that waited for another one, which then found only one thing. The other four were
// empty, the reviewer asked twice to take them out, and nobody can do that.
describe("a job of several results that has less to do than the lead expected", () => {
  const none = (j: Job, n: number, text = "Only one thing was found, so there is nothing more to do.") => save(j, n, text, { nothing: true });
  const start = () => {
    plan(job("Find", 1), job("Look closer", 5, 1));
    const find = take();
    make(find);
    judge(take());
    return take();
  };

  test("it ends where its member says so, after one check, and nobody is asked", () => {
    const j = start();
    assert.deepEqual([j.items, j.ends], [5, true]);
    save(j, 1);
    assert.equal(none(j, 2).status, "saved");
    assert.equal(finish(j).status, "saved");
    const check = take();
    assert.deepEqual(check.check!.map((c) => c.n), [1, 2]);
    judge(check);
    assert.equal(take().kind, "lead");
    assert.deepEqual(states("Look closer"), ["1.1 ok", "2.1 ok"]);
  });

  test("if the reviewer doesn't believe it, the job is as long as before", () => {
    const j = start();
    save(j, 1);
    none(j, 2);
    finish(j);
    judge(take(), 2);
    assert.deepEqual(take().left, [2, 3, 4, 5]);
  });

  test("empty results that came back can say so too, and then the work goes on", () => {
    const j = start();
    make(j);
    judge(take(), 2, 3, 4, 5);
    const again = take();
    assert.deepEqual(again.left, [2, 3, 4, 5]);
    for (const n of again.left) assert.equal(none(again, n).status, "saved");
    assert.equal(finish(again).status, "saved");
    judge(take());
    assert.equal(take().kind, "lead");
  });

  test("a job of one result, or of pictures, can't end that way", () => {
    plan(job("Find", 1));
    const j = take();
    assert.equal(j.ends, undefined);
    none(j, 1);
    assert.equal(finish(j).status, "saved");
    assert.deepEqual(home.sql("SELECT items, json_extract(gets, '$.items') AS was FROM tasks WHERE title = 'Find' AND kind = 'member'").map((r) => ({ ...r })), [{ items: 1, was: null }]);
  });

  test("the lead knows whether somebody checks", () => {
    ask();
    assert.equal(take().checked, true);
  });
});
