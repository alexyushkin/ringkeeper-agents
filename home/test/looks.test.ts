// A change that may have gone through is looked for, and only a sure find settles it without the user.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { BY, CHANGE_HOLD } from "../src/changes.ts";
import type { Core } from "../src/core.ts";
import type { Ending, Found, Job, Looking, Proposal, Seen } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const MINUTE = 60_000;
const LIST = "airtable__list_orders", UPDATE = "airtable__update_order", SEND = "mail__send_note", MAILS = "mail__list_notes";
const look = { tool: LIST, input: { order: 7 } };
let home: TestHome;
let core: Core;
let team: number, client: number, a: number, b: number, run: number;
const pair = (name: string) => {
  core.addPairing(name);
  return core.pair(name, `key-${name}`, name, ["Claude"])!.id;
};
const report = (tools = [LIST, UPDATE, SEND, MAILS]) => ({ links: [{ client, as: "Harbor", problem: "" as const, note: "", left: { google: 0, web: 0 },
  tools: tools.map((name) => ({ name, from: name.startsWith("mail") ? "Mail" : "Airtable", about: "x", ...(name === UPDATE || name === SEND ? { changes: true as const } : {}) })) }] });
const mia = () => core.teamPage(team)!.agents.find((x) => x.name === "Mia")!;
const tick = (tools: string[], asks = [UPDATE, SEND]) => core.edit("save-tools", { team, agent: mia().id, before: { tools: mia().tools, asks: mia().asks }, tools, asks });
beforeEach(() => {
  home = testHome();
  core = home.core;
  team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery", reviewer: false }).id;
  client = core.teamPage(team)!.client.id;
  [a, b] = [pair("Laptop A"), pair("Laptop B")];
  for (const h of [a, b]) core.linksFrom(h, report());
  tick([LIST, MAILS]);
});

const want = (more: Partial<Proposal> = {}): Proposal => ({ tool: UPDATE, input: { order: 7, loaves: 12 }, why: "x", look, ...more });
const take = () => (core.next(a) as { job: Job }).job;
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
let asked = 0;
/** One result that asks for these, all approved. */
const approved = (...changes: Proposal[]) => {
  run = core.ask(team, "x", `looks-${++asked}`.padEnd(12, "x")).id;
  assert.equal(core.finish(a, { ...stamp(take()), move: { do: "give_work", jobs: [{ member: "Mia", title: "Job", instructions: "I", items: 1 }] } }).status, "saved");
  const j = take();
  assert.equal(core.save(a, { ...stamp(j), n: 1, item: { title: "T", text: "x", points: [], sources: [], decisions: [], questions: [] }, changes }).status, "saved");
  core.finish(a, stamp(j));
  for (const r of rows().filter((x) => x.status === "asked")) core.decideChange(Number(r.id), { do: "approve" });
};
const rows = () => home.sql("SELECT * FROM actions ORDER BY id");
const id = (i = 0) => Number(rows()[i].id);
const status = (i = 0) => rows()[i].status;
const next = (h = a) => core.next(h, false, [], undefined, { changes: true });
const looks = (h = a) => { const n = next(h); return n.status === "look" ? n.id : null; };
const found = (seen: Found["seen"], h = a, more: Partial<Found> = {}) => core.foundChange(h, { change: id(), seen, said: "", ...more }).status;
const end = (how: Ending["how"], h = a, i = 0) => core.endChange(h, { change: id(i), how, said: "" });
const clear = () => {
  core.decideChange(id(), { do: "not" });
  core.stop(run);
  home.sql("DELETE FROM looks");
  home.sql("DELETE FROM actions");
};
/** Sent by A, and no answer came. */
const lost = (before: Seen | "" = "none", ...changes: Proposal[]) => {
  approved(...(changes.length ? changes : [want()]));
  assert.equal(core.startChange(a, id(), before || undefined).status, "go");
  end("unsure");
  assert.equal(status(), "unsure");
};
const shown = () => { const n = core.overview().needs.find((x) => x.kind === "change"); assert.ok(n?.kind === "change"); return n.change; };

describe("a lost answer", () => {
  test("where to look goes along with the change, so it can be compared before and after", () => {
    approved(want());
    const n = next() as { status: string; look?: Looking };
    assert.deepEqual([n.status, n.look], ["change", { clientId: client, ...look, details: { loaves: 12, order: 7 } }]);
  });

  test("not there before, exactly there now: it was made, the user isn't bothered, and nobody makes it again", () => {
    lost();
    assert.match(shown().look, /as soon as one that can is on/);
    assert.equal(looks(), id());
    assert.equal(found("all"), "saved");
    assert.deepEqual([status(), rows()[0].by_user, core.overview().needs.length, next().status], ["done", BY.look, 0, "job"]);
    const lead = core.next(a) as unknown as { job: Job };
    assert.ok(JSON.stringify(home.sql("SELECT text FROM events")).includes("Laptop A looked and found exactly this, which wasn't there before"));
    assert.equal(lead.job?.kind ?? "lead", "lead");
  });

  test("anything less stays with the user, who sees what was found", () => {
    for (const [before, now] of [["none", "none"], ["none", "other"], ["all", "all"], ["other", "all"], ["", "all"]] as [Seen | "", Seen][]) {
      lost(before);
      looks();
      assert.equal(found(now, a, { said: '{"order":7,"loaves":10}' }), "saved");
      assert.equal(status(), "unsure", `${before} then ${now}`);
      assert.match(shown().look, /Laptop A looked with "Airtable: list orders" and can't tell for sure\. The closest/);
      assert.equal(shown().found, '{"order":7,"loaves":10}');
      clear();
    }
  });

  test("it can show up late: looked for three times, then it's only the user's", () => {
    lost();
    const at: number[] = [];
    for (let m = 0; m < 30; m++, home.clock.now += MINUTE) if (looks() !== null) {
      at.push(m);
      assert.equal(looks(b), null, "one computer at a time");
      found("none");
    }
    assert.deepEqual([at, status()], [[0, 1, 11], "unsure"]);
    assert.equal(core.nextWake() !== null && core.nextWake()! < home.clock.now, false);
    assert.match(shown().look, /Nothing there looks like this change\.$/);
  });

  test("the home wakes up for the next look and tells the computers", () => {
    lost();
    looks();
    found("none");
    core.takeSignals();
    assert.equal(core.nextWake(), home.clock.now + MINUTE);
    home.clock.now += MINUTE;
    core.tick();
    assert.equal(core.takeSignals().look, true);
    assert.equal(looks(b), id());
  });

  test("the computer went quiet in the middle of the change: another one looks", () => {
    approved(want());
    core.startChange(a, id(), "none");
    home.clock.now += CHANGE_HOLD + 1;
    assert.equal(looks(b), id());
    assert.equal(found("all", a), "moved", "only from the one that was asked");
    assert.equal(found("all", b), "saved");
    assert.equal(status(), "done");
  });

  test("the look got lost: another computer does it a little later", () => {
    lost();
    looks();
    assert.equal(looks(b), null);
    home.clock.now += 3 * MINUTE + 1;
    assert.equal(looks(b), id());
    found("all", b);
    assert.equal(status(), "done");
  });

  test("every look gets lost: not forever", () => {
    lost();
    let looked = 0;
    for (let m = 0; m < 60; m++, home.clock.now += MINUTE) if (looks() !== null) looked++;
    assert.equal(looked, 3);
    assert.match(shown().look, /but no answer came/);
  });

  test("Connect isn't open there: that was no look, and one that can does it", () => {
    lost();
    looks();
    assert.equal(found("closed", a, { report: { links: [] } }), "saved");
    assert.deepEqual([looks(a), looks(b)], [null, id()]);
    // It says that it can, but it doesn't work: not forever.
    let tries = 0;
    found("closed", b, { report: report() });
    for (let m = 0; m < 40; m++, home.clock.now += MINUTE) if (looks(b) !== null && ++tries) found("closed", b, { report: report() });
    assert.equal(tries, 2);
    assert.match(shown().look, /but no answer came/);
  });

  test("the user can say it at any time, and a look after that changes nothing", () => {
    lost();
    looks();
    core.decideChange(id(), { do: "not" });
    assert.equal(found("all"), "already");
    assert.deepEqual([status(), looks(), next().status === "change"], ["failed", null, false]);
  });

  test("that computer's own answer counts more than what was found", () => {
    lost();
    looks();
    found("all");
    assert.equal(end("failed").status, "saved");
    assert.equal(status(), "failed");
    assert.match(JSON.stringify(home.sql("SELECT text FROM events")), /answered after all: this change wasn't made\. It had looked otherwise/);
  });
});

describe("what could have put it there", () => {
  test("another change in the same place since then: the user decides", () => {
    lost("none", want(), want({ input: { order: 7, loaves: 12, note: "x" } }));
    core.startChange(b, id(1), "none");
    end("done", b, 1);
    looks();
    found("all");
    assert.equal(status(), "unsure");
  });

  test("one that may have been made counts too, one that surely wasn't doesn't, nor one somewhere else", () => {
    lost("none", want(), want({ input: { order: 8 } }), want({ tool: SEND, look: undefined }));
    core.startChange(b, id(2));
    end("done", b, 2);
    core.startChange(b, id(1), "none");
    assert.equal(looks(), id());
    found("all");
    assert.equal(status(), "unsure");
    end("failed", b, 1);
    home.clock.now += MINUTE;
    assert.equal(looks(), id());
    found("all");
    assert.equal(status(), "done");
  });

  test("one from long before doesn't matter, and looking comes before the next change", () => {
    approved(want({ input: { order: 1 } }));
    core.startChange(a, id(), "none");
    end("done");
    core.stop(run);
    home.clock.now += 5 * MINUTE;
    approved(want(), want({ input: { order: 9 } }));
    core.startChange(a, id(1), "none");
    end("unsure", a, 1);
    assert.equal(looks(), id(1));
    assert.equal(core.foundChange(a, { change: id(1), seen: "all", said: "" }).status, "saved");
    assert.deepEqual([status(1), next().status], ["done", "change"]);
  });
});

describe("where to look", () => {
  const kept = () => home.sql("SELECT tool FROM looks").map((l) => l.tool);
  test("only with a tool this agent has, in the same place, without a key. The change itself stays", () => {
    const key = `sk-${"ant-api03-"}${"a1B2".repeat(12)}`;
    approved(want({ look: { tool: UPDATE, input: {} } }), want({ input: { order: 1 }, look: { tool: MAILS, input: {} } }), want({ input: { order: 2 }, look: { tool: LIST, input: { q: key } } }), want({ input: { order: 3 } }));
    assert.deepEqual([rows().length, kept()], [4, [LIST]]);
  });

  test("taken away from the agent, or tied to another computer: not used", () => {
    lost();
    tick([MAILS]);
    assert.deepEqual([looks(a), looks(b)], [null, null]);
    tick([LIST]);
    core.edit("save-tie", { team, connection: "airtable", before: null, only: true, helpers: [b] });
    assert.deepEqual([looks(a), looks(b)], [null, id()]);
  });

  test("without one it is the user's to look, as before, and the approval says when a computer would", () => {
    lost("none", want({ look: undefined }));
    assert.deepEqual([looks(), shown().look], [null, ""]);
    core.decideChange(id(), { do: "happened" });
    core.stop(run);
    run = 0;
    const j = [want({ input: { order: 5 } })];
    approved(...j);
    core.startChange(a, id(1), "none");
    core.endChange(a, { change: id(1), how: "board", said: "" });
    assert.match(shown().look, /If no answer comes back, a computer looks with "Airtable: list orders"/);
  });

  test("unreadable: the result isn't taken", () => {
    run = core.ask(team, "x", "looks-odd-0001").id;
    core.finish(a, { ...stamp(take()), move: { do: "give_work", jobs: [{ member: "Mia", title: "Job", instructions: "I", items: 1 }] } });
    const j = take();
    const save = (l: unknown) => core.save(a, { ...stamp(j), n: 1, item: { title: "T", text: "x", points: [], sources: [], decisions: [], questions: [] }, changes: [{ ...want(), look: l as never }] }).status;
    for (const l of [null, 7, {}, { tool: LIST }, { tool: LIST, input: [] }, { tool: LIST, input: { q: "x".repeat(6_000) } }]) assert.equal(save(l), "rejected", JSON.stringify(l)?.slice(0, 40));
    assert.equal(save(look), "saved");
  });
});
