// Actions that only write a web address down. The words and fields are those of a real service, with made-up names.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import type { Proposal } from "../../home/src/shared/types.ts";
import { askingFor } from "../src/changes.ts";
import { Connect } from "../src/connect.ts";
import { addressPlaces, kindOf, opensAddresses } from "../src/reads.ts";
import type { Shown } from "../src/reads.ts";
import { onlyStores } from "../src/stored.ts";
import { ToolSays } from "../src/tools.ts";
import { KEY, fakeConnect } from "./fake-connect.ts";
import type { FakeConnect, FakeTool } from "./fake-connect.ts";
import { newFolder, removeFolder } from "./kit.ts";

type Real = Shown & { marks: Record<string, boolean>; connect: string; input: Record<string, any> };
const real = (JSON.parse(readFileSync(new URL("./prospect-actions.json", import.meta.url), "utf8")) as { actions: Real[] }).actions;
const action = (name: string) => structuredClone(real.find((a) => a.name === name)!);
const STAGING = ["submit_prospect", "enrich_prospect", "save_research_brief", "stage_outreach_draft"];
const LOOKING = ["get_research_playbook", "get_worklist", "get_prospect", "check_duplicates"];

describe("which addresses are only kept", () => {
  test("those of the four staging actions, which stay changes", () => {
    for (const n of STAGING) {
      assert.ok(opensAddresses(action(n).input), `${n} takes an address`);
      assert.ok(onlyStores(action(n)), n);
      assert.equal(kindOf(action(n)), "change", n);
    }
    assert.deepEqual(addressPlaces(action("submit_prospect").input), ["sources.url"]);
    for (const n of LOOKING) assert.ok(!onlyStores(action(n)), n);
  });

  test("not once one of them has another field for an address, however deep", () => {
    for (const n of STAGING) for (const field of ["url", "webhook_url", "callback"]) {
      const top = action(n), deep = action(n), hidden = action(n);
      top.input.properties[field] = { type: "string" };
      deep.input.properties.more = { type: "array", items: { type: "object", properties: { [field]: { type: "string" } } } };
      hidden.input.$defs = { more: { properties: { [field]: { type: "string" } } } };
      for (const a of [top, deep, hidden]) assert.ok(!onlyStores(a), `${n} ${field}`);
    }
  });

  test("not if its server or Connect says anything else about it, or its words say that it opens an address", () => {
    for (const n of STAGING) {
      const a = action(n);
      for (const marks of [undefined, {}, { ...a.marks, openWorldHint: true }, { ...a.marks, destructiveHint: true }, { ...a.marks, readOnlyHint: true }, { readOnlyHint: false, destructiveHint: false }]) assert.ok(!onlyStores({ ...a, marks }), `${n} ${JSON.stringify(marks)}`);
      for (const connect of [undefined, "read", "delete"]) assert.ok(!onlyStores({ ...a, connect }), `${n} ${connect}`);
      for (const s of ["Fetches each source.", "Then it opens the demo.", "Takes a screenshot of the website."]) assert.ok(!onlyStores({ ...a, about: `${a.about} ${s}` }), s);
    }
  });

  test("not for any other action, even with the same fields and marks", () => {
    for (const n of ["save_page", "create_agent", "submit_prospects", "constructor"]) assert.ok(!onlyStores({ ...action("submit_prospect"), name: n }), n);
    assert.ok(!onlyStores({ ...action("submit_prospect"), name: "stage_outreach_draft" }), "the fields of another one");
  });
});

describe("duplicate candidates", () => {
  test("reading a prospect only looks, and shows them", () => {
    for (const n of LOOKING) assert.equal(kindOf(action(n)), "look", n);
  });

  test("only if the server marks it so, and nothing else in it is a change", () => {
    const a = action("get_prospect"), is = (more: Partial<Shown>) => kindOf({ ...a, ...more });
    for (const marks of [undefined, {}, { readOnlyHint: false }]) assert.equal(is({ marks }), "change", JSON.stringify(marks));
    assert.equal(is({ connect: "change" }), "change");
    for (const about of ["Read a prospect and duplicate it.", "Read a prospect, and duplicates candidates.", "Read a prospect and duplicate records.", `${a.about} It also deletes duplicate candidates.`]) assert.equal(is({ about }), "change", about);
  });
});

describe("in a team", () => {
  const never = new AbortController().signal, full = (n: string) => `prospects__${n}`;
  const folders: string[] = [];
  let fake: FakeConnect, connect: Connect;
  beforeEach(async () => {
    const folder = newFolder();
    folders.push(folder);
    const other = (name: string, properties: object): FakeTool => ({ name: `other__${name}`, from: "Other", about: "Stores a page.", marks: action("submit_prospect").marks, kind: "change", input: { type: "object", properties } });
    fake = await fakeConnect(folder, [{ id: "harbor", name: "Harbor Bakery", tools: [
      ...real.map((a): FakeTool => ({ name: full(a.name), from: "Prospects", about: a.about, marks: a.marks, kind: a.connect, input: a.input })),
      other("save_page", { url: { type: "string" } }), other("submit_prospect", { url: { type: "string" } }),
    ] }]);
    connect = new Connect(() => [{ client: 2, clientName: "Harbor Bakery", id: "harbor", name: "Harbor Bakery" }], folder);
  });
  afterEach(() => fake.close());
  after(() => Promise.all(folders.map(removeFolder)));

  test("the home hears of all eight. What another connection takes an address for stays out", async () => {
    const [l] = (await connect.report()).links;
    assert.deepEqual(l.tools.filter((t) => t.changes).map((t) => t.name), STAGING.map(full));
    // Only these may go in without a question, if the user ticks that.
    assert.deepEqual(l.tools.filter((t) => t.saves).map((t) => t.name), STAGING.map(full));
    assert.deepEqual(l.tools.filter((t) => !t.changes).map((t) => t.name).toSorted(), LOOKING.map(full).toSorted());
    assert.equal(l.left.web, 2);
  });

  test("a staging action can't be used for looking, and asking for one sends nothing", async () => {
    for (const n of STAGING) await assert.rejects(connect.toolsFor({ clientId: 2 }, [full(n)], never), /doesn't have this/);
    const wanted: Proposal[] = [], [t] = await connect.toolsFor({ clientId: 2 }, [], never, [full("submit_prospect")]);
    await assert.rejects(t.run({}, never), (e: unknown) => e instanceof ToolSays && /Only the user/.test(e.message));
    const change = { company: "Harbor Ovens", type: "Ovens", organization: "Contractor", source: "Other", evidence: "It opened a second shop.",
      sources: [{ title: "News", url: "https://news.example/harbor-ovens", date: "2026-12-20", notes: "Says so." }] };
    assert.match(await askingFor(t, wanted, [KEY]).run({ why: "A new one.", change }, never), /nothing has happened yet/);
    assert.deepEqual([wanted, fake.ran], [[{ tool: full("submit_prospect"), input: change, why: "A new one." }], []]);
    // Each one the user approves is sent once, exactly so.
    assert.equal((await connect.change(2, full("submit_prospect"), change)).how, "done");
    assert.deepEqual(fake.ran, [{ client: "harbor", tool: full("submit_prospect"), input: change }]);
  });
});
