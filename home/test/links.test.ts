// The clients' tools: what each computer can reach, what the user ticks for each agent, and who gets a job that needs them.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { Problem } from "../src/shared/check.ts";
import type { GiveBack, Job, ToolLink } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const HOUR = 3_600_000;
let home: TestHome;
let core: Core;
let bakery: number;
let client: number;
beforeEach(() => {
  home = testHome();
  core = home.core;
  bakery = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
  client = core.teamPage(bakery)!.client.id;
});

let codes = 0;
const pair = (name: string, ...ais: string[]) => {
  core.addPairing(`code-${++codes}`);
  return core.pair(`code-${codes}`, `key-${codes}`, name, ais.length ? ais : ["ai-one"])!.id;
};
const link = (c: number, names: string[], more: Partial<ToolLink> = {}): ToolLink => ({
  client: c, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: names.map((name) => ({ name, from: "Airtable", about: "Looks." })), ...more,
});
const says = (helper: number, ...links: ToolLink[]) => core.linksFrom(helper, { links });
const idOf = (team: number, name: string) => core.teamPage(team)!.agents.find((a) => a.name === name)!.id;
const has = (team: number, name: string) => core.teamPage(team)!.agents.find((a) => a.name === name)!.tools;
const tick = (tools: unknown, { team = bakery, name = "Mia", before = { tools: has(team, name) } as unknown }: { team?: number; name?: string; before?: unknown } = {}) => core.edit("save-tools", { team, agent: idOf(team, name), before, tools });
const refused = (why: RegExp, ...args: Parameters<typeof tick>) => {
  const all = () => JSON.stringify(home.sql("SELECT * FROM agent_tools"));
  const was = all();
  assert.throws(() => tick(...args), (e) => e instanceof Problem && why.test(e.message));
  assert.equal(all(), was);
};
const next = (helper: number): Job | null => {
  const a = core.next(helper);
  return a.status === "job" ? a.job : null;
};
let asked = 0;
/** A question whose only job is now waiting for Mia. The lead's part is done by this computer. */
const ask = (helper: number) => {
  const id = core.ask(bakery, "Find the orders", `links-${++asked}`.padEnd(12, "x")).id;
  const lead = next(helper)!;
  assert.equal(core.finish(helper, { job: lead.id, handover: lead.handover, ai: lead.ai!, move: { do: "give_work", jobs: [{ member: "Mia", title: "Orders", instructions: "I", items: 1 }] } }).status, "saved");
  return id;
};
const waits = (run: number, online?: number[]) => core.runPage(run, online)!.jobs.find((j) => j.kind === "member")!.waitingFor;
const back = (helper: number, job: Job, how: Partial<GiveBack>) => core.giveBack(helper, { job: job.id, handover: job.handover, ai: job.ai!, why: "failed", message: "", ...how } as GiveBack);

describe("what a computer says it can reach", () => {
  test("only for clients the home has, short, and without keys", () => {
    const a = pair("Laptop A");
    says(a, link(99, ["airtable__list_orders"]), link(client, ["airtable__list_orders", "bad name", "x".repeat(70)], { as: `Harbor\n${"y".repeat(200)}`, note: "Shop refused sk-live-abcdefghijklmnop1234", problem: "nonsense" as "" }));
    const t = core.teamPage(bakery)!;
    assert.deepEqual([t.offers.map((o) => [o.name, o.on]), t.links.length], [[["airtable__list_orders", ["Laptop A"]]], 1]);
    assert.deepEqual([t.links[0].as.length, t.links[0].note, t.links[0].problem], [100, "Shop refused (hidden)", ""]);
    assert.equal(home.sql("SELECT * FROM links").length, 1);
    core.linksFrom(a, {} as never);
    assert.equal(core.teamPage(bakery)!.links.length, 0);
  });

  test("another client's team sees nothing of it, and a removed computer takes its list along", () => {
    const a = pair("Laptop A");
    const pine = core.edit("add-team", { name: "Orders", newClient: "Pine Street Dental" }).id;
    says(a, link(client, ["airtable__list_orders"]));
    assert.deepEqual([core.teamPage(pine)!.links, core.teamPage(pine)!.offers], [[], []]);
    assert.deepEqual(core.overview().helpers[0].links, [{ client: "Harbor Bakery", as: "Harbor Bakery", tools: 1, problem: "" }]);
    core.removeHelper(a);
    assert.equal(home.sql("SELECT * FROM links").length, 0);
  });
});

describe("ticking", () => {
  test("an agent has nothing until the user ticks it, and only what its own client has", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders"]), link(1, ["notes__search"]));
    assert.deepEqual(has(bakery, "Mia"), []);
    refused(/isn't there any more/, ["notes__search"]);
    refused(/isn't there any more/, ["airtable__delete_order"]);
    tick(["airtable__list_orders", "airtable__list_orders", 7]);
    assert.deepEqual([has(bakery, "Mia"), has(bakery, "Lead")], [["airtable__list_orders"], []]);
  });

  test("a reviewer gets none, nobody gets more than 20, and an old page changes nothing", () => {
    const a = pair("Laptop A");
    const many = Array.from({ length: 21 }, (_, i) => `airtable__list_${i}`);
    says(a, link(client, many));
    core.edit("add-reviewer", { team: bakery });
    const reviewer = core.teamPage(bakery)!.agents.find((x) => x.role === "reviewer")!.name;
    refused(/A reviewer/, [many[0]], { name: reviewer });
    refused(/at most 20/, many);
    tick([many[0]]);
    tick([]);
    refused(/changed/i, [many[0], many[1]], { before: { tools: [many[0]] } });
  });

  test("what is ticked can stay while its computer is away", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders", "airtable__get_order"]));
    tick(["airtable__list_orders"]);
    says(a, link(client, [], { problem: "closed" }));
    refused(/isn't there any more/, ["airtable__list_orders", "airtable__get_order"]);
    tick(["airtable__list_orders"]);
    tick([]);
    assert.deepEqual(has(bakery, "Mia"), []);
  });

  test("a copied agent has none, also in a team of the same client", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders"]));
    tick(["airtable__list_orders"]);
    const other = core.edit("add-team", { name: "Weekly report", client }).id;
    core.edit("copy-agent", { team: bakery, id: idOf(bakery, "Mia"), to: other });
    assert.deepEqual(has(other, "Mia (2)"), []);
  });
});

describe("who gets the job", () => {
  test("the job names its client and exactly the ticked tools; the lead sees who can look what up", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders", "airtable__get_order"]));
    tick(["airtable__list_orders"]);
    core.ask(bakery, "Find the orders", "links-one-xx");
    const lead = next(a)!;
    assert.deepEqual([lead.clientId, lead.tools, lead.members.map((m) => [m.name, m.tools])], [client, [], [["Mia", ["airtable__list_orders"]]]]);
    core.finish(a, { job: lead.id, handover: lead.handover, ai: lead.ai!, move: { do: "give_work", jobs: [{ member: "Mia", title: "T", instructions: "I", items: 1 }] } });
    const job = next(a)!;
    assert.deepEqual([job.clientId, job.tools], [client, ["airtable__list_orders"]]);
  });

  test("a tick taken away counts at once; a new one only for new jobs", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders", "airtable__get_order"]));
    tick(["airtable__list_orders"]);
    ask(a);
    tick(["airtable__get_order"]);
    assert.deepEqual(next(a)!.tools, []);
  });

  test("only a computer that has all of it gets the job, and the page says what is missing", () => {
    const a = pair("Laptop A"), b = pair("Office PC");
    says(a, link(client, ["airtable__list_orders"]));
    says(b, link(client, ["airtable__list_orders", "airtable__get_order"]));
    tick(["airtable__list_orders", "airtable__get_order"]);
    const run = ask(a);
    assert.equal(next(a), null);
    assert.match(waits(run, [a]), /^Waiting for Office PC/);
    says(b, link(client, ["airtable__get_order"]));
    assert.match(waits(run), /No single computer has all of it/);
    says(a, link(client, []));
    assert.match(waits(run), /doesn't have this any more: airtable__list_orders/);
    says(b, link(client, [], { problem: "closed" }));
    assert.match(waits(run), /Ringkeeper Connect isn't open on Office PC/);
    says(b, link(client, [], { problem: "client" }));
    assert.match(waits(run), /doesn't let Harbor Bakery be used/);
    says(a), says(b);
    assert.match(waits(run), /no computer is connected for that/);
    says(a, link(client, ["airtable__list_orders", "airtable__get_order"]));
    assert.ok(next(a));
  });

  test("the same tool for another client doesn't count", () => {
    const a = pair("Laptop A"), b = pair("Office PC");
    says(b, link(client, ["airtable__list_orders"]));
    says(a, link(1, ["airtable__list_orders"]));
    tick(["airtable__list_orders"]);
    ask(a);
    assert.equal(next(a), null);
    assert.ok(next(b));
  });

  test("the backup AI takes over when the main one is out of capacity on every computer that has the tools", () => {
    const a = pair("Laptop A", "Claude"), b = pair("Office PC", "Claude", "Codex");
    says(b, link(client, ["airtable__list_orders"]));
    tick(["airtable__list_orders"]);
    core.edit("save-agent", { team: bakery, id: idOf(bakery, "Mia"), version: 1, name: "Mia", instructions: "Find.", mainAi: "Claude", backupAi: "Codex" });
    core.edit("save-agent", { team: bakery, id: idOf(bakery, "Lead"), version: 1, name: "Lead", instructions: "Lead.", mainAi: "Claude", backupAi: "" });
    ask(a);
    const job = next(b)!;
    assert.equal(job.ai, "Claude");
    back(b, job, { why: "limit", until: home.clock.now + 2 * HOUR });
    // Laptop A still has room, but it can't look anything up for this client.
    assert.equal(next(a), null);
    assert.equal(next(b)!.ai, "Codex");
  });

  test("given back because Connect is closed: not a failure, and offered again when it is open", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders"]));
    tick(["airtable__list_orders"]);
    const run = ask(a);
    for (let i = 0; i < 6; i++) {
      assert.equal(back(a, next(a)!, { why: "tools", report: { links: [link(client, [], { problem: "closed" })] } }).status, "saved");
      assert.equal(next(a), null);
      says(a, link(client, ["airtable__list_orders"]));
    }
    assert.equal(home.sql("SELECT MAX(failures) AS n FROM tasks")[0].n, 0);
    assert.ok(waits(run) !== undefined && next(a));
  });

  test("a computer that says both that it has the tools and that it hasn't doesn't go round for ever", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders"]));
    tick(["airtable__list_orders"]);
    ask(a);
    back(a, next(a)!, { why: "tools", report: { links: [link(client, ["airtable__list_orders"])] } });
    assert.equal(home.sql("SELECT MAX(failures) AS n FROM tasks")[0].n, 1);
  });

  test("a result may name the tool as its source; any other name without a link isn't a source", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders"]));
    tick(["airtable__list_orders"]);
    const run = ask(a);
    const job = next(a)!;
    const item = (title: string) => ({ title: "O", text: "12 loaves", sources: [{ url: "", title, readAt: "" }], points: [{ text: "12", basis: "checked" as const, source: 0 }], decisions: [], questions: [] });
    assert.equal(core.save(a, { job: job.id, handover: job.handover, ai: job.ai!, n: 1, item: item("airtable__list_orders") } as never).status, "saved");
    const done = core.runPage(run)!.jobs.find((j) => j.kind === "member")!;
    assert.deepEqual([done.tools, done.done[0].sources[0].title, done.done[0].points[0].basis], [["airtable__list_orders"], "airtable__list_orders", "checked"]);
  });

  test("the user sees each action a job used and what was hidden from the AI, and nothing else a computer says about that", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders", "airtable__get_order"]));
    tick(["airtable__list_orders", "airtable__get_order"]);
    const run = ask(a);
    let job = next(a)!;
    const used = () => core.runPage(run)!.jobs.find((j) => j.kind === "member")!.used;
    assert.deepEqual(used(), []);
    const orders = { action: "airtable__list_orders", times: 3, failed: 1, hidden: { "a password": 2 } };
    back(a, job, { why: "limit", until: home.clock.now + HOUR, used: [orders, { ...orders, action: "airtable__delete_order" }, { ...orders, times: 0 }, null, { action: "airtable__get_order", times: 1, failed: -4, hidden: { "hunter2 of the mill": 1, "a key": 1.5 } }] as never });
    back(a, job, { why: "limit", used: [orders] });
    const expected = [{ action: "airtable__get_order", times: 1, failed: 0, hidden: {} }, orders];
    assert.deepEqual(used(), expected, "sent twice it counts once, and only the kinds the home knows are kept");
    home.clock.now += 2 * HOUR;
    job = next(a)!;
    const save = () => core.save(a, { job: job.id, handover: job.handover, ai: "ai-one", n: 1, item: { title: "T", text: "T", points: [], sources: [], decisions: [], questions: [] }, used: [{ ...orders, hidden: { "a password": 1, "a key": 1 } }] });
    assert.deepEqual([save().status, save().status], ["saved", "already"]);
    assert.deepEqual(used()[1], { action: "airtable__list_orders", times: 6, failed: 2, hidden: { "a password": 3, "a key": 1 } });
    assert.ok(!JSON.stringify(job).includes("used"), "it is for the user, no job gets it");
    core.stop(run);
    core.deleteRun(run);
    assert.equal(home.sql("SELECT * FROM uses").length, 0, "it goes with the work");
  });

  test("time and use are kept for each question, also one that failed, and what nobody said stays unknown", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders"]));
    const run = ask(a);
    let job = next(a)!;
    back(a, job, { why: "limit", until: home.clock.now + HOUR, took: { ms: 900 } } as never);
    back(a, job, { why: "limit", took: { ms: 900 } } as never);
    home.clock.now += 2 * HOUR;
    job = next(a)!;
    const save = () => core.save(a, { job: job.id, handover: job.handover, ai: "ai-one", model: "model-a", effort: "high", n: 1, item: { title: "T", text: "T", points: [], sources: [], decisions: [], questions: [] }, took: { ms: 1200, input: 500, cached: "many", output: -3, cost: 0.02 } } as never);
    assert.deepEqual([save().status, save().status], ["saved", "already"]);
    const rows = () => home.sql("SELECT n, version, ai, model, effort, ended, ms, input, cached, output, cost FROM took WHERE task_id = ? ORDER BY k", job.id).map((r) => Object.values(r));
    assert.deepEqual(rows(), [[0, 0, "ai-one", "", "", "limit", 900, null, null, null, null], [1, 1, "ai-one", "model-a", "high", "ok", 1200, 500, null, null, 0.02]]);
    core.stop(run);
    core.deleteRun(run);
    assert.equal(home.sql("SELECT * FROM took").length, 0, "it goes with the work");
  });

  test("a source of a result the job was given may be named again. One of any other job never counts", () => {
    const a = pair("Laptop A");
    says(a, link(client, ["airtable__list_orders"]));
    tick(["airtable__list_orders"]);
    core.edit("save-agent", { team: bakery, name: "Ann", instructions: "I", mainAi: "any" });
    core.ask(bakery, "Find", "request-passed-on");
    const take = () => next(a)!;
    const lead = take();
    const job = (member: string, title: string, after: number[]) => ({ member, title, instructions: "I", items: 1, after });
    core.finish(a, { job: lead.id, handover: lead.handover, ai: lead.ai!, move: { do: "give_work", jobs: [job("Mia", "Look", []), job("Ann", "Builds on it", [1]), job("Ann", "Doesn't", [])] } });
    const save = (j: Job) => core.save(a, { job: j.id, handover: j.handover, ai: j.ai!, n: 1, item: { title: "O", text: "12", sources: [{ url: "", title: "airtable__list_orders", readAt: "" }], points: [{ text: "12", basis: "checked", source: 0 }], decisions: [], questions: [] } } as never);
    const listed = ["airtable__list_orders"];
    for (const [title, sources, basis] of [["Look", listed, "checked"], ["Builds on it", listed, "checked"], ["Doesn't", [], "assumed"]] as const) {
      const j = take();
      assert.deepEqual([j.title, save(j).status], [title, "saved"]);
      const [kept] = core.runPage(1)!.jobs.find((x) => x.title === title)!.done;
      assert.deepEqual([kept.sources.map((s) => s.title), kept.points[0].basis], [sources, basis]);
      core.finish(a, { job: j.id, handover: j.handover, ai: j.ai! });
    }
  });
});

describe("the web", () => {
  const edit = (tools: string[], asks: string[] = [], name = "Mia") => {
    const a = core.teamPage(bakery)!.agents.find((x) => x.name === name)!;
    return core.edit("save-tools", { team: bakery, agent: a.id, before: { tools: a.tools, asks: a.asks }, tools, asks });
  };
  const no = (why: RegExp, ...args: Parameters<typeof edit>) => assert.throws(() => edit(...args), (e) => e instanceof Problem && why.test(e.message));

  test("a member has it or the client's tools, never both. The lead and a reviewer can't have it", () => {
    const a = pair("Laptop A");
    says(a, { ...link(client, []), tools: [{ name: "airtable__list_orders", from: "Airtable", about: "" }, { name: "airtable__update_order", from: "Airtable", about: "", changes: true }] });
    no(/never both/, ["airtable__list_orders", "web"]);
    no(/never both/, ["web"], ["airtable__update_order"]);
    no(/The lead sees everything/, ["web"], [], "Lead");
    no(/isn't there any more/, [], ["web"]);
    core.edit("add-reviewer", { team: bakery });
    no(/reviewer/, ["web"], [], core.teamPage(bakery)!.agents.find((x) => x.role === "reviewer")!.name);
    edit(["web"]);
    no(/never both/, ["airtable__list_orders", "web"]);
    edit(["airtable__list_orders"]);
    assert.deepEqual(has(bakery, "Mia"), ["airtable__list_orders"]);
  });

  test("a job lists it, any computer can do it, and taking it away counts at once", () => {
    const a = pair("Laptop A");
    edit(["web"]);
    ask(a);
    const job = next(a)!;
    assert.deepEqual([job.tools, job.asks], [["web"], []]);
    back(a, job, {});
    edit([]);
    home.clock.now += HOUR;
    assert.deepEqual(next(a)?.tools, []);
  });

  test("the reviewer may open links only where the one who made the results had the web, and isn't told who that was", () => {
    core.edit("add-reviewer", { team: bakery });
    const a = pair("Laptop A");
    const review = (web: boolean) => {
      edit(web ? ["web"] : []);
      ask(a);
      const j = next(a)!;
      const item = { title: "T", text: "X", points: [], sources: [{ url: "https://mill.example/", title: "Mill", readAt: "2027-01-01" }], decisions: [], questions: [] };
      core.save(a, { job: j.id, handover: j.handover, ai: j.ai!, n: 1, item });
      core.finish(a, { job: j.id, handover: j.handover, ai: j.ai! });
      const r = next(a)!;
      assert.equal(r.kind, "review");
      assert.ok(!JSON.stringify(r).includes("Mia"));
      core.stop(core.overview().runs[0].id);
      return r.tools;
    };
    assert.deepEqual([review(true), review(false)], [["web"], undefined]);
  });

  test('"web" is no source by itself', () => {
    const a = pair("Laptop A");
    edit(["web"]);
    ask(a);
    const j = next(a)!;
    const item = { title: "T", text: "X", points: [{ text: "X", basis: "checked" as const, source: 0 }], sources: [{ url: "", title: "web", readAt: "" }], decisions: [], questions: [] };
    assert.equal(core.save(a, { job: j.id, handover: j.handover, ai: j.ai!, n: 1, item }).status, "saved");
    const kept = core.runPage(1)!.jobs.find((x) => x.id === j.id)!.done[0];
    assert.deepEqual([kept.sources, kept.points[0].basis], [[], "assumed"]);
  });
});
