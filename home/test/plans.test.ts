// Whole teams at once: from a description, from a file and the ready ones. Nothing is made until the user saves, and
// nothing in a file or a proposal can give access.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { fromFile, planFile, readPlan } from "../src/shared/plan.ts";
import type { TeamPlan } from "../src/shared/plan.ts";
import type { Job, LeadMove } from "../src/shared/types.ts";
import { STARTERS } from "../src/starters.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const KEY = `sk-ant-${"a".repeat(40)}`;
let home: TestHome;
let core: Core;
let a: number;
beforeEach(() => {
  home = testHome();
  core = home.core;
  core.addPairing("c");
  a = core.pair("c", "k", "Laptop A", ["Claude"])!.id;
});
const plan = (more: Partial<TeamPlan> = {}): TeamPlan => ({
  name: "Bread prices", about: "Watches prices.", lead: { name: "Lead", instructions: "LEAD-HOW", skills: [] },
  members: [{ name: "Nora", instructions: "NORA-HOW", web: true, skills: [{ title: "Prices", text: "SKILL-HOW" }] }, { name: "Mia", instructions: "MIA-HOW", web: false, skills: [] }],
  reviewer: { name: "Rae", instructions: "RAE-HOW", skills: [] }, schedules: [{ request: "Look again.", picked: { every: "week", days: [1], time: "08:00" } }],
  limits: { jobs: 7, atOnce: 3, minutes: 30, waitingDays: 2, sendBacks: 1 }, lists: [], request: "", ...more,
});
const make = (p: unknown, more = {}) => core.edit("make-team", { plan: p, client: 1, tz: "Europe/Berlin", ...more }).id;
const take = (): Job => (core.next(a) as { job: Job }).job;
let asked = 0;
const design = (request: string, more = {}) => core.design({ request, client: 1, once: `design-${++asked}`.padEnd(12, "x"), ...more }).id;
const finish = (j: Job, move: unknown) => core.finish(a, { job: j.id, handover: j.handover, ai: j.ai!, move: move as LeadMove });

test("a team is made as the user saved it, and its schedules wait", () => {
  const t = core.teamPage(make(plan()))!;
  assert.deepEqual([t.name, t.client.id, t.limits], ["Bread prices", 1, plan().limits]);
  assert.deepEqual(t.agents.map((x) => [x.name, x.role, x.instructions, x.version, x.tools, x.asks, x.skills]).toSorted(), [
    ["Lead", "lead", "LEAD-HOW", 1, [], [], []], ["Mia", "member", "MIA-HOW", 1, [], [], []], ["Nora", "member", "NORA-HOW", 1, ["web"], [], ["Prices"]], ["Rae", "reviewer", "RAE-HOW", 1, [], [], []],
  ]);
  assert.deepEqual(t.schedules.map((s) => [s.request, s.picked, s.paused, s.nextAt]), [["Look again.", { every: "week", days: [1], time: "08:00", tz: "Europe/Berlin" }, true, null]]);
  home.clock.now += 30 * 86_400_000;
  core.tick();
  assert.equal(core.overview().runs.length, 0, "a paused one starts nothing");
  assert.equal(core.ask(t.id, "Find prices", "request-one-x").id > 0, true);
  assert.deepEqual(take().members.map((m) => m.name), ["Nora", "Mia"]);
});

test("one that can't be made leaves nothing behind", () => {
  const before = JSON.stringify(["teams", "agents", "skills", "clients", "schedules"].map((t) => home.sql(`SELECT * FROM ${t}`)));
  const nora = plan().members[0];
  for (const [bad, why] of [
    [plan({ members: [] }), /at least one member/], [plan({ members: [nora, nora] }), /already someone called Nora/], [plan({ limits: { ...plan().limits, jobs: 0 } }), /most jobs/],
    [plan({ schedules: [{ request: "x", picked: { every: "week", days: [], time: "08:00" } }] }), /at least one day/], [plan({ members: [{ ...nora, instructions: `Use ${KEY}` }] }), /key or password/], [{}, /Reload/], [null, /Reload/],
  ] as const) assert.throws(() => make(bad, { client: undefined, newClient: "Harbor Bakery" }), why);
  assert.equal(JSON.stringify(["teams", "agents", "skills", "clients", "schedules"].map((t) => home.sql(`SELECT * FROM ${t}`))), before);
});

describe("a file", () => {
  test("holds the team, and nothing that points at a client", () => {
    core.edit("save-client", { name: "Harbor Bakery" });
    const client = core.edit("save-client", { name: "Harbor Bakery Ltd." }).id;
    const team = make(plan({
      name: "Harbor Bakery orders", lead: { name: "Lead", instructions: "You work for HARBOR  bakery ltd. and write to ann@harbor.example.", skills: [] },
      members: [{ name: "Nora", web: true, instructions: "Read https://harbor.example/prices?x=1 and www.harbor.example.", skills: [{ title: "Harbor Bakery way", text: "Harbor Bakery's prices, not Harborside." }] }],
    }), { client });
    const nora = core.teamPage(team)!.agents.find((x) => x.name === "Nora")!;
    core.edit("save-rule", { team, text: "RULE-OF-CLIENT" });
    core.edit("save-rule", { team, text: "LESSON-OF-CLIENT", agent: nora.id });
    core.edit("save-document", { team, kind: "note", title: "NOTE-OF-CLIENT", text: "NOTE-TEXT" });
    const f = core.teamFile(team)!;
    assert.doesNotMatch(f.text, /harbor(?!side)|bakery|https?:|www\.|@|OF-CLIENT|NOTE-TEXT|Berlin|Claude|"id"|client(?:Id|_id)|"tools"/i);
    assert.match(f.text, /the client's prices, not Harborside/);
    assert.match(f.text, /You work for the client and write to \[an email address\]/);
    assert.equal(f.name, "the-client-orders.team.json");
    assert.deepEqual(f.plan.members[0].web, true);
    assert.equal(core.teamFile(99), null);
  });

  test("makes the same team in another home", () => {
    const text = core.teamFile(make(plan()))!.text;
    const other = testHome().core;
    const read = other.lookAtFile(text);
    assert.deepEqual(read, { ...plan(), about: "" , members: read.members });
    assert.equal(other.overview().teams.length, 1, "looking makes nothing");
    const id = other.edit("make-team", { plan: read, newClient: "Green Garden", tz: "UTC" }).id;
    assert.deepEqual([other.teamPage(id)!.agents.length, other.teamPage(id)!.client.name, other.teamPage(id)!.schedules[0].paused], [4, "Green Garden", true]);
    assert.equal(other.teamFile(id)!.text, text);
  });

  test("can bring no tool, client, approval, rule or other setting", () => {
    const file = JSON.stringify({ kind: "ringkeeper-agents-team", version: 1, ...plan({ request: "START" }), client: 1, id: 1, rules: ["R"], removed: 0,
      members: [{ ...plan().members[0], tools: ["airtable__update"], asks: ["airtable__update"], role: "lead", mainAi: "Codex", id: 1 }], schedules: [{ ...plan().schedules[0], paused: false, nextAt: 1 }] });
    const read = core.lookAtFile(file);
    assert.deepEqual(read, { ...plan(), members: [plan().members[0]] });
    // Even if the page sent the file on as it is.
    const t = core.teamPage(make(JSON.parse(file)))!;
    assert.deepEqual([t.rules, t.schedules[0].paused, t.agents.flatMap((x) => [...x.tools, ...x.asks]), t.agents.map((x) => x.mainAi)], [[], true, ["web"], ["any", "any", "any"]]);
  });

  test("that isn't one, is too new or holds a key is told apart", () => {
    for (const bad of ["", "hello", "[]", "null", "{}", '{"kind":"other"}', undefined, 5]) assert.throws(() => core.lookAtFile(bad), /isn't a team's file/);
    const f = JSON.parse(planFile(plan()));
    assert.throws(() => core.lookAtFile(JSON.stringify({ ...f, version: 2 })), /newer version/);
    for (const [more, why] of [[{ members: [] }, /no members/], [{ members: [{ name: "X" }] }, /What X does is missing/], [{ lead: { name: "nora", instructions: "x" } }, /same name/], [{ limits: { jobs: 9_999 } }, /from 1 to 200/], [{ schedules: [{ request: "x", picked: { every: "never", time: "08:00" } }] }, /how often/], [{ members: Array(13).fill(f.members[0]) }, /too many members/], [{ name: "" }, /name is missing/]] as const) {
      assert.throws(() => core.lookAtFile(JSON.stringify({ ...f, ...more })), why);
    }
    assert.doesNotMatch(JSON.stringify(core.lookAtFile(JSON.stringify({ ...f, about: `The key is ${KEY}` }))), /aaaa/);
    assert.equal(fromFile(`\uFEFF${planFile(plan())}`).name, "Bread prices");
  });
});

describe("a description", () => {
  const team = { name: "Shop prices", about: "A", lead: { name: "Lead", instructions: "L" }, members: [{ name: "Nora", instructions: "N", web: true }], reviewer: null, schedules: [{ request: "Again", picked: { every: "day", time: "09:00" } }], limits: { jobs: 9, minutes: 50_000 }, request: "Try this" };

  test("becomes a proposal, and a team only when the user saves it", () => {
    const run = design("Watch prices. From now on, always write in German.", { client: undefined, newClient: "Green Garden" });
    const client = core.overview().clients.find((c) => c.name === "Green Garden")!.id;
    assert.deepEqual([core.overview().teams.length, core.overview().learned], [1, []], "no team stands on the page, and no rule is learned");
    const j = take();
    assert.deepEqual([j.kind, j.design, j.jobsLeft, j.members, j.rules, j.skills, j.shelf, j.tools, j.asks, j.clientId], ["lead", true, 0, [], [], [], [], [], [], client]);
    assert.deepEqual(core.runPage(run)!.proposal, { client, team: null, list: null, saved: null });
    assert.equal(finish(j, { do: "propose", team }).status, "saved");
    const p = core.runPage(run)!;
    assert.deepEqual([p.status, p.proposal!.saved, p.proposal!.team!.limits.jobs, p.proposal!.team!.limits.minutes, core.overview().teams.length], ["done", null, 9, 1_440, 1]);
    const id = make({ ...p.proposal!.team, name: "My prices" }, { client, run });
    assert.deepEqual([core.runPage(run)!.proposal!.saved, core.teamPage(id)!.name, core.teamPage(id)!.client.id, core.teamPage(id)!.schedules[0].paused], [id, "My prices", client, true]);
    make({ ...p.proposal!.team, name: "A second one" }, { client, run });
    assert.equal(core.runPage(run)!.proposal!.saved, id, "the page keeps showing the first");
    assert.equal(finish(j, { do: "propose", team }).status, "already");
    assert.equal(core.next(a).status, "nothing");
  });

  test("asked twice by mistake is one, and an empty one is none", () => {
    const once = "the-same-one";
    assert.equal(design("Watch prices", { once }), design("Watch prices", { once }));
    assert.equal(core.overview().runs.length, 1);
    assert.throws(() => design("  "), /Describe what/);
    assert.throws(() => design("x".repeat(10_001)), /too long/);
    assert.throws(() => design("x", { client: 99 }), /doesn't exist/);
    assert.equal(core.overview().runs.length, 1);
  });

  test("answered with anything but a team is refused, and a team nobody asked for is too", () => {
    const run = design("Watch prices");
    const j = take();
    for (const move of [{ do: "answer", text: "Done." }, { do: "ask", text: "What?" }, { do: "give_work", jobs: [{ member: "Mia", title: "T", instructions: "I", items: 1, after: [] }] }, { do: "propose", team: { ...team, members: [] } }, { do: "propose" }]) {
      assert.equal(finish(j, move).status, "rejected", JSON.stringify(move));
    }
    core.stop(run);
    core.ask(1, "Find ovens", "request-two-x");
    assert.equal(finish(take(), { do: "propose", team }).status, "rejected");
    assert.equal(core.overview().teams.length, 1);
  });

  test("goes on another computer when the first one is out of capacity, and a rough answer is made to fit", () => {
    const run = design("Watch prices");
    const j = take();
    core.giveBack(a, { job: j.id, handover: j.handover, ai: j.ai!, why: "limit", message: "Full" });
    core.addPairing("d");
    const b = core.pair("d", "l", "Laptop B", ["Codex"])!.id;
    const again = (core.next(b) as { job: Job }).job;
    assert.deepEqual([again.id, again.design], [j.id, true]);
    core.finish(b, { job: again.id, handover: again.handover, ai: again.ai!, move: { do: "propose", team: { ...team, schedules: [{ request: "x", picked: { every: "week", days: [] } }], limits: { jobs: -4 } } } as never });
    const p = core.runPage(run)!.proposal!.team!;
    assert.deepEqual([p.schedules, p.limits.jobs, p.limits.minutes], [[], 1, 120]);
  });
});

describe("the ready teams", () => {
  test("can be made as they are, read as a file and start nothing", () => {
    assert.deepEqual(Object.keys(core.starters()), ["lead-research", "competitor-watch", "weekly-report"]);
    for (const [id, p] of Object.entries(STARTERS)) {
      assert.deepEqual(readPlan(p), p, id);
      assert.deepEqual(fromFile(planFile(p)), { ...p, request: "" }, id);
      const t = core.teamPage(make(p))!;
      assert.ok(t.schedules.every((s) => s.paused), id);
      assert.ok(t.agents.every((x) => !x.asks.length), id);
    }
    assert.equal(core.overview().runs.length, 0);
  });

  test("lead research only writes drafts, and none of the three can change or send anything", () => {
    const p = STARTERS["lead-research"];
    assert.match(p.members[1].instructions, /drafts only.*never send/s);
    const t = core.teamPage(make(p))!;
    assert.deepEqual(t.agents.map((x) => [x.name, x.tools, x.asks]).toSorted(), [["Ben", [], []], ["Lead", [], []], ["Mia", ["web"], []], ["Rae", [], []]]);
  });
});
