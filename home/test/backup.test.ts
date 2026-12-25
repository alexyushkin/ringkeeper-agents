// The backup AI at the main one's limit, and what the user is told meanwhile. The other reasons are in switching.test.ts.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import type { GivenJob, GiveBack, Item, Job } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let home: TestHome;
let core: Core;
let run: number;
beforeEach(() => {
  home = testHome();
  core = home.core;
  run = 0;
});

const pair = (name: string, ...ais: string[]) => {
  core.addPairing(name);
  return core.pair(name, `key-${name}`, name, ais)!.id;
};
const next = (helper: number, online?: number[], ...holding: Job[]) => core.next(helper, false, holding.map((j) => j.id), online);
const take = (helper: number, online?: number[], ...holding: Job[]): Job => {
  const a = next(helper, online, ...holding);
  assert.equal(a.status, "job");
  return (a as { job: Job }).job;
};
const nothing = (helper: number, online?: number[]) => assert.notEqual(next(helper, online).status, "job");
const save = (helper: number, j: Job, n = 1) => {
  const item: Item = { title: `R${n}`, text: `TEXT-${n}`, points: [], sources: [], decisions: [], questions: [] };
  return core.save(helper, { job: j.id, handover: j.handover, ai: j.ai!, n, item }).status;
};
const giveBack = (helper: number, j: Job, how: Partial<GiveBack>) =>
  assert.equal(core.giveBack(helper, { job: j.id, handover: j.handover, ai: j.ai!, why: "failed", message: "It broke.", ...how }).status, "saved");
const limit = (helper: number, j: Job, ms = 3 * HOUR) => giveBack(helper, j, { why: "limit", until: home.clock.now + ms });
/** Noah has this main and backup AI, and gets one job with 3 results. The lead uses any AI. */
const start = (helper: number, main: string, backup: string | null) => {
  core.edit("save-agent", { team: 1, name: "Noah", instructions: "x", mainAi: main, backupAi: backup });
  run = core.ask(1, "Open a bakery", "request-12345").id;
  const lead = take(helper);
  const jobs: GivenJob[] = [{ member: "Noah", title: "Find", instructions: "x", items: 3, after: [] }];
  assert.equal(core.finish(helper, { job: lead.id, handover: lead.handover, ai: lead.ai!, move: { do: "give_work", jobs } }).status, "saved");
};
const waits = (...online: number[]) => core.runPage(run, online)!.jobs[1].waitingFor;
const events = () => core.runPage(run)!.events.map((e) => e.text).join("\n");

describe("the backup steps in when the main AI is out of capacity", () => {
  test("on the same computer, with what is finished; and the main AI gets the next job when it is back", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, "Claude", "Codex");
    const one = take(a);
    assert.equal(one.ai, "Claude", "the main AI first");
    save(a, one);
    limit(a, one);
    const two = take(a);
    assert.deepEqual([two.ai, two.left, two.done.length], ["Codex", [2, 3], 1]);
    assert.match(events(), /Laptop A started "Find" with Codex, carrying on after 1 finished\. It uses the backup, Codex, because Claude is out of capacity\./);
    // The backup keeps the job it has, also when the main AI is back.
    home.clock.now += 3 * HOUR;
    core.tick();
    assert.equal(save(a, two, 2), "saved");
    limit(a, two);
    assert.equal(take(a).ai, "Claude");
  });

  for (const [what, how] of [
    ["isn't safe", { why: "trouble", what: "unsafe" }], ["gave an answer that can't be used", { why: "failed" }],
  ] as [string, Partial<GiveBack>][]) test(`never when it ${what}`, () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, "Claude", "Codex");
    giveBack(a, take(a), how);
    home.clock.now += 11 * MINUTE;
    const again = next(a);
    if (how.why === "failed") assert.equal((again as { job: Job }).job.ai, "Claude");
    else assert.equal(again.status, "nothing");
  });

  test("a main AI that is on no computer isn't out of capacity", () => {
    const a = pair("Laptop A", "Codex");
    start(a, "Claude", "Codex");
    nothing(a);
    assert.match(waits(a), /a computer that has Claude/);
  });

  test("out of capacity on one computer and signed out on the other: the backup may once that was tried again for 10 minutes", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    const b = pair("Laptop B", "Claude");
    start(a, "Claude", "Codex");
    giveBack(b, take(b), { why: "trouble", what: "signed_out" });
    limit(a, take(a));
    nothing(a);
    home.clock.now += 10 * MINUTE;
    assert.equal(take(a).ai, "Codex");
  });

  test("another computer that is on can still use the main AI: it goes first", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    const b = pair("Laptop B", "Claude");
    start(a, "Claude", "Codex");
    limit(a, take(a, [a, b]));
    nothing(a, [a, b]);
    assert.match(waits(a, b), /Waiting for Laptop B to pick it up/);
    assert.equal(take(b, [a, b]).ai, "Claude");
  });

  test("that other computer is switched off: the backup doesn't wait for it", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    const b = pair("Laptop B", "Claude");
    start(a, "Claude", "Codex");
    const one = take(a, [a, b]);
    limit(a, one);
    nothing(a, [a, b]);
    // Its live connection is gone.
    assert.equal(take(a, [a]).ai, "Codex");
    assert.ok(b);
  });

  test("a computer that asks without a live connection still uses the main AI if it can", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    const b = pair("Laptop B", "Claude", "Codex");
    start(a, "Claude", "Codex");
    limit(a, take(a, [a]));
    assert.equal(take(b, [a]).ai, "Claude");
  });

  test("where the home can't see connections, a computer not heard of for 15 minutes counts as off", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    pair("Laptop B", "Claude");
    start(a, "Claude", "Codex");
    limit(a, take(a));
    home.clock.now += 14 * MINUTE;
    nothing(a);
    home.clock.now += MINUTE;
    assert.equal(take(a).ai, "Codex");
  });

  test("the lead and the reviewer have a backup too", () => {
    home = testHome(undefined, true);
    core = home.core;
    const a = pair("Laptop A", "Claude", "Codex");
    const team = core.teamPage(1)!;
    for (const x of team.agents) core.edit("save-agent", { team: 1, id: x.id, version: x.version, name: x.name, instructions: "x", mainAi: "Claude", backupAi: "Codex" });
    run = core.ask(1, "Open a bakery", "request-12345").id;
    const lead = take(a);
    limit(a, lead);
    const again = take(a);
    assert.deepEqual([again.kind, again.ai], ["lead", "Codex"]);
    core.finish(a, { job: again.id, handover: again.handover, ai: "Codex", move: { do: "give_work", jobs: [{ member: "Mia", title: "Find", instructions: "x", items: 1, after: [] }] } });
    const made = take(a);
    save(a, made);
    core.finish(a, { job: made.id, handover: made.handover, ai: "Codex" });
    const check = take(a);
    assert.deepEqual([check.kind, check.ai], ["review", "Codex"]);
  });
});

describe("what the user is told while the main AI is out of capacity", () => {
  test("no backup", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, "Claude", null);
    limit(a, take(a));
    nothing(a);
    assert.equal(waits(a), "Waiting for Laptop A: Claude is out of capacity for now, and there is no backup AI. It is tried again in about 3 hours.");
  });

  test("a backup that can go on", () => {
    const a = pair("Laptop A", "Claude");
    const b = pair("Laptop B", "Codex");
    start(a, "Claude", "Codex");
    limit(a, take(a));
    assert.equal(waits(a, b), "Claude is out of capacity. It is tried again in about 3 hours. Until then the backup, Codex, goes on. Waiting for Laptop B to pick it up.");
    assert.equal(take(b).ai, "Codex");
  });

  test("a backup on a computer that is off", () => {
    const a = pair("Laptop A", "Claude");
    pair("Laptop B", "Codex");
    start(a, "Claude", "Codex");
    limit(a, take(a), 40 * MINUTE);
    nothing(a, [a]);
    assert.equal(waits(a), "Claude is out of capacity. It is tried again in about 40 minutes. The backup, Codex, is on Laptop B, which is offline. Turn it on to go on sooner.");
    home.clock.now += 40 * MINUTE;
    core.tick();
    assert.equal(take(a, [a]).ai, "Claude", "the main AI goes on when it is back");
  });

  test("a backup on no computer, one that is out of capacity too, and one that is signed out", () => {
    const a = pair("Laptop A", "Claude");
    start(a, "Claude", "Codex");
    limit(a, take(a));
    assert.match(waits(a), /The backup, Codex, isn't on any of your computers\.$/);
    const b = pair("Laptop B", "Codex");
    const j = take(b);
    limit(b, j);
    assert.match(waits(a, b), /So is the backup, Codex\.$/);
    nothing(a);
    nothing(b);
    home.sql(`UPDATE helpers SET rests = '{}', resting_until = NULL, trouble = '{"Codex":"signed_out"}' WHERE id = ?`, b);
    assert.match(waits(a, b), /The backup can't be used either: Codex is signed out on Laptop B\. Sign in to it there, then press Try again\.$/);
  });
});

describe("an agent that may use any AI", () => {
  const allow = (...ais: string[]) => core.edit("save-team", { team: 1, name: "First team", jobs: 20, minutes: 120, waitingDays: 7, ais });

  test("gets a plan first, then what costs money for each question, then the local model", () => {
    const a = pair("Laptop A", "Ollama", "OpenRouter", "Codex", "Claude");
    allow("Ollama", "OpenRouter", "Codex", "Claude");
    core.ask(1, "Open a bakery", "request-12345");
    const used: string[] = [];
    for (let i = 0; i < 4; i++) {
      const j = take(a);
      used.push(j.ai!);
      limit(a, j);
    }
    assert.deepEqual(used, ["Codex", "Claude", "OpenRouter", "Ollama"]);
    assert.equal(next(a).status, "resting");
  });

  test("two jobs at once share the plans before anything is paid for", () => {
    const a = pair("Laptop A", "OpenRouter", "Claude");
    core.ask(1, "Open a bakery", "request-12345");
    core.ask(1, "Open a café", "request-23456");
    const one = take(a);
    assert.deepEqual([one.ai, take(a, undefined, one).ai], ["Claude", "Claude"]);
  });
});

describe("AIs that are added to a computer or taken away later", () => {
  const says = (helper: number, ...ais: string[]) => core.next(helper, true, [], undefined, { ais });
  const has = () => core.overview().helpers[0].ais;

  test("the home hears it when the helper starts, and only then", () => {
    const a = pair("Laptop A", "Claude");
    says(a, "Claude", "OpenRouter");
    assert.deepEqual(has(), ["Claude", "OpenRouter"]);
    core.next(a, false, [], undefined, { ais: ["Codex"] });
    assert.deepEqual(has(), ["Claude", "OpenRouter"]);
    says(a);
    assert.deepEqual(has(), ["Claude", "OpenRouter"], "a computer without any AI says nothing");
    says(a, "Claude", "Claude", `x${"y".repeat(99)}`);
    assert.deepEqual(has(), ["Claude", `x${"y".repeat(39)}`]);
  });

  test("a job that waited for that AI starts, and the rest of one that is gone doesn't hold anything up", () => {
    const a = pair("Laptop A", "Claude");
    pair("Laptop B", "OpenRouter");
    start(a, "OpenRouter", null);
    nothing(a);
    const got = says(a, "Claude", "OpenRouter");
    assert.ok(got.status === "job" && got.job.ai === "OpenRouter");
    limit(a, got.job);
    says(a, "Claude");
    assert.deepEqual(home.sql("SELECT rests, resting_until FROM helpers").map((h) => [h.rests, h.resting_until]), [["{}", null], ["{}", null]]);
    // Added again: the rest is forgotten, and the first question shows whether the limit is still there.
    assert.equal(says(a, "Claude", "OpenRouter").status, "job");
  });

  test("what was finished with an AI that is gone since is kept, and the job goes on elsewhere", () => {
    const a = pair("Laptop A", "Claude", "OpenRouter");
    start(a, "OpenRouter", null);
    const j = take(a);
    says(a, "Claude");
    assert.equal(save(a, j), "saved");
    assert.equal(core.save(a, { job: j.id, handover: j.handover, ai: "Codex", n: 2, item: { title: "R", text: "T", points: [], sources: [], decisions: [], questions: [] } }).status, "rejected", "one it never had");
    giveBack(a, j, { why: "trouble", what: "missing" });
    assert.equal(core.overview().helpers[0].problem, "");
    const b = pair("Laptop B", "OpenRouter");
    assert.deepEqual(take(b).left, [2, 3]);
  });
});
