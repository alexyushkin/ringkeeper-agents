// A member or a connection tied to computers: its jobs and changes go nowhere else, whatever else could do them.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { Problem } from "../src/shared/check.ts";
import type { Job, Proposal } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const MINUTE = 60_000;
const LOOK = "airtable__list_orders", UPDATE = "airtable__update_order", NEWS = "news__search";
let home: TestHome;
let core: Core;
let team: number;
let client: number;
let office: number;
let laptop: number;
let run: number;
beforeEach(() => {
  home = testHome();
  core = home.core;
  team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery", reviewer: false }).id;
  client = core.teamPage(team)!.client.id;
  office = pair("Office PC");
  laptop = pair("Laptop");
});

const pair = (name: string, ...ais: string[]) => {
  core.addPairing(name);
  return core.pair(name, `key-${name}-${Math.random()}`, name, ais.length ? ais : ["Claude"])!.id;
};
const page = () => core.teamPage(team)!;
const agent = (name = "Mia") => page().agents.find((a) => a.name === name)!;
const ids = (tied: { id: number }[] | null) => tied && tied.map((h) => h.id);
const tie = (helpers: number[] | null, name = "Mia", before = ids(agent(name).tied)) => core.edit("save-tie", { team, agent: agent(name).id, before, only: !!helpers, helpers: helpers ?? [] });
const tieConnection = (helpers: number[] | null, connection = "airtable") => core.edit("save-tie", { team, connection, before: ids(page().connections.find((c) => c.id === connection)?.tied ?? null), only: !!helpers, helpers: helpers ?? [] });
const refused = (why: RegExp, fn: () => unknown) => assert.throws(fn, (e) => e instanceof Problem && why.test(e.message));
const next = (helper: number, online = [office, laptop], can = {}) => core.next(helper, false, [], online, can);
const take = (helper: number): Job => {
  const got = next(helper);
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const nothing = (helper: number) => assert.equal(next(helper).status, "nothing");
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
let asked = 0;
/** A request whose one job for Mia now waits. */
const ask = (helper = laptop) => {
  run = core.ask(team, "Put the orders right", `ties-${++asked}`.padEnd(12, "x")).id;
  const lead = take(helper);
  assert.equal(core.finish(helper, { ...stamp(lead), move: { do: "give_work", jobs: [{ member: "Mia", title: "Orders", instructions: "I", items: 1 }] } }).status, "saved");
};
const waits = (...online: number[]) => core.runPage(run, online)!.jobs.find((j) => j.kind === "member")!.waitingFor;
const reach = (helper: number) => core.linksFrom(helper, { links: [{ client, as: "Harbor", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: LOOK, from: "Airtable", about: "x" }, { name: NEWS, from: "News", about: "x" }, { name: UPDATE, from: "Airtable", about: "x", changes: true }] }] });
const tick = (tools: string[], asks: string[] = []) => core.edit("save-tools", { team, agent: agent().id, before: { tools: agent().tools, asks: agent().asks }, tools, asks });

describe("a member tied to a computer", () => {
  test("its jobs go only there, and the others stay free", () => {
    tie([office]);
    ask();
    nothing(laptop);
    assert.equal(take(office).member.name, "Mia");
  });

  test("the page says which computer it waits for, and doesn't suggest adding another", () => {
    tie([office]);
    ask();
    const said = waits(laptop);
    assert.match(said, /Waiting for Office PC, which is offline\. Turn it on\. Mia is tied to Office PC\./);
    assert.match(waits(laptop, office), /Waiting for Office PC to pick it up/);
    const third = pair("Server");
    tie([office, third]);
    assert.match(waits(laptop), /Waiting for (Office PC or Server|Server or Office PC), which are offline/);
  });

  test("a job that waits already goes by the tie as it is now, and lifting it wakes the others", () => {
    ask();
    tie([office]);
    nothing(laptop);
    core.takeSignals();
    tie(null);
    assert.ok(core.takeSignals().look, "waiting computers are told to look");
    assert.equal(take(laptop).member.name, "Mia");
  });

  test("one that is being worked on is finished where it is, but isn't started there again", () => {
    ask();
    const j = take(laptop);
    tie([office]);
    assert.equal(core.save(laptop, { ...stamp(j), n: 1, item: { title: "T", text: "x", points: [], sources: [], decisions: [], questions: [] } }).status, "saved");
    nothing(laptop);
    home.clock.now += 6 * MINUTE;
    nothing(laptop);
    assert.equal(take(office).done.length, 1, "what was finished comes along");
  });

  test("the backup AI never moves it to another computer", () => {
    core.edit("save-agent", { team, id: agent().id, version: agent().version, name: "Mia", instructions: "I", mainAi: "Claude", backupAi: "Codex" });
    const both = pair("Server", "Claude", "Codex");
    tie([office]);
    ask();
    const j = take(office);
    core.giveBack(office, { ...stamp(j), why: "limit", until: home.clock.now + 60 * MINUTE, message: "" } as never);
    assert.equal(next(both, [office, laptop, both]).status, "nothing");
    assert.match(waits(office, both), /The backup, Codex, isn't on Office PC\. Mia is tied to Office PC\./);
    tie([office, both]);
    assert.equal(next(both, [office, laptop, both]).status, "job");
  });

  test("the main AI is free elsewhere, but not where the job may go: then the backup there goes on", () => {
    const both = pair("Server", "Claude", "Codex");
    core.edit("save-agent", { team, id: agent().id, version: agent().version, name: "Mia", instructions: "I", mainAi: "Claude", backupAi: "Codex" });
    tie([both]);
    ask();
    const j = take(both);
    core.giveBack(both, { ...stamp(j), why: "limit", until: home.clock.now + 60 * MINUTE, message: "" } as never);
    assert.equal(take(both).ai, "Codex");
  });

  test("the computer is removed: the work isn't opened to the others, and the page says what to do", () => {
    tie([office]);
    ask();
    core.removeHelper(office);
    nothing(laptop);
    assert.match(waits(laptop), /Mia is tied to a computer that was removed\. Choose another one/);
    assert.deepEqual(agent().tied, [{ id: office, name: "Office PC", removed: true }]);
    nothing(pair("Office PC"));
    tie([laptop]);
    take(laptop);
  });

  test("the lead can be tied too, and a copy starts without a tie", () => {
    tie([office], "Lead");
    run = core.ask(team, "x", "ties-lead-0001").id;
    nothing(laptop);
    assert.equal(take(office).kind, "lead");
    tie([office]);
    core.edit("copy-agent", { team, id: agent().id, to: team });
    assert.equal(agent("Mia (2)").tied, null);
  });
});

describe("a connection tied to a computer", () => {
  beforeEach(() => {
    reach(office);
    reach(laptop);
  });

  test("every job that uses it goes only there, in every team of the client", () => {
    tick([LOOK]);
    tieConnection([office]);
    ask();
    nothing(laptop);
    assert.match(waits(laptop), /Waiting for Office PC, which is offline\. Turn it on\. Airtable is tied to Office PC\./);
    const other = core.edit("add-team", { name: "Second", client, reviewer: false }).id;
    assert.deepEqual(core.teamPage(other)!.connections.map((c) => [c.name, ids(c.tied)]), [["Airtable", [office]], ["News", null]]);
    take(office);
  });

  test("a job that doesn't use it goes anywhere", () => {
    tick([NEWS]);
    tieConnection([office]);
    ask();
    take(laptop);
  });

  test("another client's connection of the same name isn't touched", () => {
    tieConnection([office]);
    const other = core.edit("add-team", { name: "Trips", newClient: "Sunny Travel", reviewer: false }).id;
    assert.deepEqual(core.teamPage(other)!.connections, []);
    refused(/isn't there any more/, () => core.edit("save-tie", { team: other, connection: "airtable", before: null, only: true, helpers: [office] }));
  });

  test("an approved change goes only there, also if it was approved before", () => {
    tick([], [UPDATE]);
    ask();
    const j = take(laptop);
    core.save(laptop, { ...stamp(j), n: 1, item: { title: "T", text: "x", points: [], sources: [], decisions: [], questions: [] }, changes: [{ tool: UPDATE, input: { order: 7 }, why: "x" }] as Proposal[] });
    core.finish(laptop, stamp(j));
    const id = Number(home.sql("SELECT id FROM actions")[0].id);
    core.decideChange(id, { do: "approve" });
    const offered = (h: number) => next(h, [office, laptop], { changes: true }).status;
    assert.equal(offered(laptop), "change");
    tieConnection([office]);
    assert.notEqual(offered(laptop), "change");
    assert.equal(core.startChange(laptop, id).status, "moved");
    assert.match(waits(laptop), /Waiting for Office PC, which is offline, to make the change\. Turn it on\..*Airtable is tied to Office PC\./);
    assert.equal(offered(office), "change");
    tieConnection(null);
    tie([laptop]);
    assert.notEqual(offered(office), "change", "the member's own tie counts for its changes too");
    assert.equal(core.startChange(laptop, id).status, "go");
  });

  test("two ties that leave no computer: nobody gets it, and the page says which", () => {
    tick([LOOK]);
    tieConnection([office]);
    tie([laptop]);
    ask();
    nothing(laptop);
    nothing(office);
    assert.match(waits(laptop, office), /No computer may do this\. Mia is tied to Laptop\. Airtable is tied to Office PC\. Change one of them/);
  });
});

describe("choosing", () => {
  test("an old page, no computer ticked, or one that isn't there changes nothing", () => {
    tie([office]);
    refused(/meanwhile|meantime/, () => tie(null, "Mia", null));
    refused(/meantime/, () => tie([laptop], "Mia", [laptop]));
    refused(/Tick at least one/, () => tie([]));
    refused(/isn't there any more/, () => tie([99]));
    refused(/isn't there any more/, () => tieConnection([office], "nothing"));
    refused(/Reload it/, () => core.edit("save-tie", { team, agent: agent().id, before: [office], helpers: [] }));
    assert.deepEqual(ids(agent().tied), [office]);
    tie([office], "Mia", null);
  });
});
