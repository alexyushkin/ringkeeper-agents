// Did it happen? The comparison itself, and a helper that is really killed at each point of a change. Connect and the
// service behind it are stand-ins with a made-up client.
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import type { Job, Proposal } from "../../home/src/shared/types.ts";
import { askingFor } from "../src/changes.ts";
import { Connect } from "../src/connect.ts";
import { compare } from "../src/looking.ts";
import { Store } from "../src/store.ts";
import { ToolSays } from "../src/tools.ts";
import type { Tool } from "../src/tools.ts";
import { fakeConnect } from "./fake-connect.ts";
import type { FakeConnect } from "./fake-connect.ts";
import { World, newFolder, removeFolder, runHelper, sleep, until } from "./kit.ts";

describe("the comparison", () => {
  const seen = (details: object, asked: object, answer: unknown) => compare(details as never, asked as never, typeof answer === "string" ? answer : JSON.stringify(answer)).seen;
  const order = { order: 7, loaves: 12, status: "paid" };
  const row = (fields: object) => ({ records: [{ id: "rec1", fields }, { id: "rec2", fields: { order: 9, loaves: 3, status: "open" } }] });

  test("all of it in one thing, exactly once", () => {
    assert.equal(seen(order, {}, row(order)), "all");
    assert.equal(seen(order, {}, row({ ...order, more: "x" })), "all");
    assert.equal(seen({ base: "b1", order }, { base: "b1" }, row(order)), "all");
    assert.equal(seen({ base: "b1", records: [{ fields: order }, { fields: { order: 9, loaves: 3 } }] }, { base: "b1" }, row(order)), "all");
    assert.equal(seen({ order: "7", loaves: 12 }, {}, { id: 7, loaves: 12 }), "all", "another name for the field, and a number as text");
  });

  test("a part of it, other values, or the parts spread over several things: not all", () => {
    for (const now of [row({ ...order, status: "open" }), row({ order: 7, loaves: 12 }), { records: [{ order: 7, loaves: 12 }, { status: "paid" }] }, { rec1: { order: 7, loaves: 12 }, rec2: { order: 8, status: "paid" } }, { records: [] }]) assert.equal(seen(order, {}, now), "none", JSON.stringify(now));
    assert.equal(seen({ order: 7, qty: 2 }, {}, { order: 7, qty: 1, line: 2 }), "none", "a field of that name with another value");
    assert.equal(seen({ records: [{ order: 7 }, { order: 8 }] }, {}, { records: [{ order: 7 }] }), "other", "one of two");
  });

  test("twice, or fewer twins than were asked for: not sure", () => {
    assert.equal(seen({ title: "Flour" }, {}, [{ title: "Flour" }, { title: "Flour" }]), "other");
    assert.equal(seen({ rows: [{ title: "Flour" }, { title: "Flour" }] }, {}, [{ title: "Flour" }]), "other");
    assert.equal(seen({ rows: [{ title: "Flour" }, { title: "Flour" }] }, {}, [{ title: "Flour" }, { title: "Flour" }]), "all");
  });

  test("yes, no, nothing and empty lists count only under their own name", () => {
    assert.equal(seen({ order: 7, paid: true }, { order: 7 }, { order: 7, paid: true }), "all");
    assert.equal(seen({ order: 7, paid: true }, { order: 7 }, { order: 7, open: true }), "none");
    assert.equal(seen({ order: 7, tags: [] }, { order: 7 }, { order: 7, tags: ["a"] }), "none");
    assert.equal(seen({ order: 7, tags: [] }, { order: 7 }, { order: 7, tags: [] }), "all");
    assert.equal(seen({ order: 7, due: null }, { order: 7 }, { order: 7, due: "May" }), "none");
    assert.equal(seen({ note: "" }, {}, { a: "" }), "none");
  });

  test("the look itself says it all, words instead of data, or details too tangled: never sure", () => {
    assert.equal(seen({ order: 7 }, { order: 7 }, { order: 7 }), "other");
    assert.equal(seen({ order: 7, loaves: 12 }, { order: 7, limit: 12 }, { order: 7, loaves: 3 }), "none", "the same number for something else isn't left out");
    assert.equal(seen(order, {}, "Order 7: 12 loaves, paid"), "other");
    assert.equal(seen({ rows: [{ order: 7, lines: [{ sku: "a" }] }] }, {}, { order: 7, lines: [{ sku: "a" }] }), "other");
  });

  test("an answer that goes on, or that is an error, doesn't show that it isn't there", () => {
    for (const more of [{ offset: "x" }, { nextCursor: "x" }, { has_more: true }, { error: "Too many questions" }, { errors: [{ m: 1 }] }, { ok: false }]) assert.equal(seen(order, {}, { records: [], ...more }), "other", JSON.stringify(more));
    assert.equal(seen(order, {}, { records: [], offset: null, has_more: false, errors: [], ok: true }), "none");
    assert.equal(seen(order, {}, { ...row(order), offset: "x" }), "all");
  });

  test("an answer that is very long or very deep is for the user, and the helper goes on", () => {
    assert.equal(seen(order, {}, { ...row(order), note: "x".repeat(600_000) }), "other");
    assert.equal(seen(order, {}, `${'{"a":'.repeat(20_000)}1${"}".repeat(20_000)}`), "other");
    assert.equal(seen(order, {}, `${'{"a":'.repeat(60)}${JSON.stringify(order)}${"}".repeat(60)}`), "other");
  });

  test("the user sees what came closest", () => {
    const { closest } = compare(order, {}, JSON.stringify(row({ ...order, status: "open" })));
    assert.match(closest, /"loaves": 12/);
    assert.doesNotMatch(closest, /rec2/);
    assert.equal(compare({ title: "Flour" }, {}, "[]").closest, "");
  });
});

describe("asking where it would show", () => {
  const tool = (id: string, asks?: true): Tool => ({ name: id.toLowerCase(), id, ...(asks ? { asks } : {}), about: "x", input: { properties: { order: {} }, required: ["order"] }, run: async () => "" });
  const change = tool("airtable__update_order", true), list = tool("airtable__list_Orders"), mail = tool("mail__list_notes");

  test("one of the job's own tools of the same connection, asked the right way", async () => {
    const wanted: Proposal[] = [];
    const t = askingFor(change, wanted, [], [change, list, mail]);
    assert.deepEqual((t.input.properties.look as unknown as { properties: { tool: { enum: string[] } } }).properties.tool.enum, [list.name]);
    const ask = (look: unknown) => t.run({ why: "x", change: { order: 7 }, look }, new AbortController().signal);
    for (const bad of [null, {}, { tool: mail.name, input: { order: 7 } }, { tool: change.name, input: { order: 7 } }, { tool: list.name }, { tool: list.name, input: { other: 1 } }]) await assert.rejects(ask(bad), ToolSays, JSON.stringify(bad));
    assert.equal(wanted.length, 0);
    await ask({ tool: list.name, input: { order: 7 } });
    assert.deepEqual(wanted[0].look, { tool: "airtable__list_Orders", input: { order: 7 } });
  });

  test("none of them can show it: it isn't asked for", () => {
    assert.equal(askingFor(change, [], [], [change, mail]).input.properties.look, undefined);
  });
});

describe("a helper that is killed at each point of a change", () => {
  const LIST = "airtable__list_orders", UPDATE = "airtable__update_order";
  const shape = (...f: string[]) => ({ type: "object", properties: Object.fromEntries(f.map((k) => [k, { type: "number" }])) });
  let w: World, fake: FakeConnect, folder: string, team: number;
  /** The made-up service: how often it was asked to change something, and what is in it now. */
  let sent = 0, loaves = 10;
  let onList = () => {}, onUpdate: () => boolean = () => true;
  const folders: string[] = [];
  after(() => Promise.all(folders.map(removeFolder)));
  beforeEach(async () => {
    [sent, loaves, onList, onUpdate] = [0, 10, () => {}, () => true];
    folders.push((folder = newFolder()));
    fake = await fakeConnect(folder, [{ id: "harbor", name: "Harbor Bakery", tools: [
      { name: LIST, from: "Airtable", input: shape("order"), answer: () => (onList(), JSON.stringify({ orders: [{ order: 7, loaves }] })) },
      { name: UPDATE, from: "Airtable", input: shape("order", "loaves"), answer: (i) => (sent++, onUpdate() && (loaves = Number(i.loaves)), "Saved.") },
    ] }]);
    w = await new World().open();
  });
  afterEach(async () => {
    await w.close();
    await fake.close();
  });

  const computer = async (name: string) => {
    const c = await w.pair(name, "one");
    const client = w.home.core.teamPage(team)!.client.id;
    new Store(c.folder).saveSettings({ ...c.settings, links: [{ client, clientName: "Harbor Bakery", id: "harbor", name: "Harbor Bakery" }] });
    w.home.core.linksFrom(c.settings.id, { links: [{ client, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: LIST, from: "Airtable", about: "x" }, { name: UPDATE, from: "Airtable", about: "x", changes: true }] }] });
    /** As its own program, so it can be killed. */
    const start = () => {
      const p = runHelper(["start", "--folder", c.folder], folder);
      w.processes.push(p.child);
      return p;
    };
    /** Inside this test, where it asks for work all the time: this home has no live connection to call it. */
    const goOn = () => void w.start(c.folder, "one", undefined, 1, { connect: new Connect(() => new Store(c.folder).settings()!.links ?? [], folder) });
    return { ...c, start, goOn };
  };
  /** An approved change, with nobody at it yet. */
  const approved = async () => {
    const { core } = w.home;
    team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery", reviewer: false }).id;
    const A = await computer("Laptop A");
    const mia = core.teamPage(team)!.agents.find((x) => x.name === "Mia")!;
    core.edit("save-tools", { team, agent: mia.id, before: { tools: [], asks: [] }, tools: [LIST], asks: [UPDATE] });
    core.ask(team, "x", `killed-${Math.random().toString(36).slice(2)}-x`).id;
    const h = A.settings.id;
    const take = () => { const { job } = core.next(h) as { job: Job }; return { job, by: { job: job.id, handover: job.handover, ai: job.ai! } }; };
    core.finish(h, { ...take().by, move: { do: "give_work", jobs: [{ member: "Mia", title: "Job", instructions: "I", items: 1 }] } });
    const { by } = take();
    core.save(h, { ...by, n: 1, item: { title: "T", text: "x", points: [], sources: [], decisions: [], questions: [] }, changes: [{ tool: UPDATE, input: { order: 7, loaves: 12 }, why: "x", look: { tool: LIST, input: { order: 7 } } }] });
    core.finish(h, by);
    core.decideChange(1, { do: "approve" });
    return A;
  };
  const row = () => w.home.sql("SELECT status, by_user FROM actions")[0];
  /** Runs what is given at the right moment, once. */
  const once = (fn: () => void) => { let did = false; return () => { if (!did) { did = true; fn(); } }; };

  const points: [string, (kill: () => void) => void, { made: boolean; settled: boolean }][] = [
    ["while it looks first", (kill) => (onList = kill), { made: true, settled: true }],
    ["when the home wrote down the start", (kill) => (w.home.net.drop = (p) => p === "/helper/start" && (kill(), true)), { made: false, settled: false }],
    ["when it was sent, but the service didn't do it", (kill) => (onUpdate = () => (kill(), false)), { made: false, settled: false }],
    ["when the service did it, before the answer", (kill) => (onUpdate = () => (kill(), true)), { made: true, settled: true }],
    ["when the home heard how it ended", (kill) => (w.home.net.drop = (p) => p === "/helper/changed" && (kill(), true)), { made: true, settled: true }],
  ];
  for (const [what, at, then] of points) for (const who of ["it is started again", "another computer goes on"]) {
    test(`${what}, and ${who}`, async () => {
      const A = await approved();
      const first = A.start();
      let dead = false;
      at(once(() => (dead = first.child.kill("SIGKILL"))));
      await until("the end of the first one", () => dead);
      await first.ended;
      w.home.net.drop = null;
      [onList, onUpdate] = [() => {}, () => true];
      if (who === "it is started again") A.goOn();
      else {
        (await computer("Laptop B")).goOn();
        // Nobody else touches it as long as the first one could still answer.
        await sleep(300);
        w.home.net.drop = null;
        w.home.shift.ms += 9 * 60_000;
        w.home.core.tick();
      }
      if (then.settled) await until("it is settled", () => row().status === "done");
      else {
        await until("it was looked for", () => (w.home.sql("SELECT found FROM looks")[0].found ?? null) !== null);
        assert.equal(row().status, "unsure");
        w.home.core.decideChange(1, { do: "not" });
        await sleep(300);
      }
      assert.deepEqual([sent, loaves], [what === "when the home wrote down the start" ? 0 : 1, then.made ? 12 : 10], "never sent twice");
    });
  }

  test("while it looks for a lost one: looked for again, never sent again", async () => {
    const A = await approved();
    const first = A.start();
    let looks = 0, dead = false;
    fake.cut = false;
    onUpdate = () => ((fake.cut = true), true);
    onList = () => { if (sent) { fake.cut = false; looks++; dead = first.child.kill("SIGKILL"); } };
    await until("the end of the first one", () => dead);
    await first.ended;
    onList = () => void looks++;
    onUpdate = () => true;
    A.goOn();
    await sleep(300);
    w.home.shift.ms += 3 * 60_000 + 1;
    w.home.core.tick();
    await until("it is settled", () => row().status === "done");
    assert.deepEqual([sent, loaves, row().by_user], [1, 12, 2]);
    assert.ok(looks >= 2);
  });
});
