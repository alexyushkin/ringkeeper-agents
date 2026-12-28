// A team's lists, with a made-up bakery's suppliers: what a passed result adds, what is asked, and who gets to see a row.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { briefFor } from "../src/shared/brief.ts";
import { Problem } from "../src/shared/check.ts";
import { question } from "../src/shared/question.ts";
import type { GivenJob, Item, Job, RowValue, Source } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const DAY = 24 * 60 * 60_000;
const COLUMNS = ["Name", "Website", "Phone", "Town"];
let home: TestHome;
let core: Core;
let helper: number;
let team: number;
let mia: number;
let list: number;
let client: number;

const KNOWS = ["events", "models", "effort", "pictures", "painters", "lists"];
function open(reviewer: boolean): void {
  home = testHome();
  core = home.core;
  core.addPairing("code");
  helper = core.pair("code", "key", "Laptop A", ["ai-one"])!.id;
  core.next(helper, true, [], undefined, { knows: KNOWS });
  team = core.edit("add-team", { name: "Suppliers", newClient: "Harbor Bakery", reviewer }).id;
  client = core.teamPage(team)!.client.id;
  mia = member("Mia");
  tools(mia, ["web"]);
  list = addList();
}
beforeEach(() => open(false));

const member = (name: string) => core.teamPage(team)!.agents.find((a) => a.name === name)!.id;
const tools = (agent: number, want: string[]) => {
  const a = core.teamPage(team)!.agents.find((x) => x.id === agent)!;
  core.edit("save-tools", { team, agent, before: { tools: a.tools, asks: a.asks }, tools: want, asks: [] });
};
const addList = (more: Record<string, unknown> = {}) => core.edit("save-list", { team, name: "Flour", columns: COLUMNS.map((name) => ({ name })), by: 1, kind: "website", country: "US", client: false, ...more }).id;
const page = (look = {}, id = list) => core.listPage(team, id, look)!;
const cells = (r: ReturnType<typeof page>["shown"][number]) => Object.fromEntries(page().columns.map((c) => [c.name, r.cells[c.id]?.text ?? ""]));
const names = () => page().shown.map((r) => r.cells[1].text).toReversed();
const rowOf = (name: string) => page().shown.find((r) => r.cells[1]?.text === name)!;
/** Changes how the list is set up. */
const change = (more: Record<string, unknown>, id = list) => {
  const l = page({}, id);
  return core.edit("save-list", { team, id, version: l.version, name: l.name, columns: l.columns, by: l.columns.findIndex((c) => c.id === l.by), kind: l.kind, country: l.country, client: l.client, ...more });
};
const refused = (what: string, sent: Record<string, unknown>, why: RegExp) => {
  const all = () => JSON.stringify(["lists", "list_rows", "list_values", "list_pairs"].map((t) => home.sql(`SELECT * FROM ${t}`)));
  const was = all();
  assert.throws(() => core.edit(what, { team, list, ...sent }), (e) => e instanceof Problem && why.test(e.message), what);
  assert.equal(all(), was);
};

let asked = 0;
const ask = () => core.ask(team, "Find flour", `lists-${++asked}`.padEnd(14, "x")).id;
const next = (): Job | null => { const a = core.next(helper); return a.status === "job" ? a.job : null; };
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: "ai-one" });
const give = (lead: Job, ...jobs: Partial<GivenJob>[]) => core.finish(helper, { ...stamp(lead), move: { do: "give_work", jobs: jobs.map((j) => ({ member: "Mia", title: "Find millers", instructions: "I", items: 1, ...j })) } });
/** Starts a piece of work with one job that fills the list, and takes that job. */
const job = (more: Partial<GivenJob> = {}): Job => {
  ask();
  assert.deepEqual([give(next()!, { list, ...more })].map((a) => a.status), ["saved"]);
  return next()!;
};
const iso = (days = 0) => new Date(home.clock.now + days * DAY).toISOString();
interface Found { from?: string; date?: string; assumed?: boolean }
/** A result with one row: each value from the page, or assumed. */
const found = (row: Record<string, string>, { from = "https://found.example/", date, assumed }: Found = {}, ...extra: Record<string, string>[]): Item => {
  const source: Source = { url: from, title: "A page", readAt: iso(), ...(date ? { date } : {}) };
  const values = (r: Record<string, string>): RowValue[] => Object.entries(r).map(([column, value]) => (assumed ? { column, value, basis: "assumed" } : { column, value, basis: "checked", source: 0 }));
  return { title: row.Name ?? "T", text: "X", points: [], sources: [source], decisions: [], questions: [], rows: [row, ...extra].map(values) };
};
const save = (j: Job, item: Item, n = 1) => core.save(helper, { ...stamp(j), n, item });
const finish = (j: Job) => core.finish(helper, stamp(j));
/** One whole piece of work that brings one row. */
const bring = (...a: Parameters<typeof found>) => {
  const j = job();
  assert.equal(save(j, found(...a)).status, "saved");
  assert.equal(finish(j).status, "saved");
  core.stop(Number(home.sql("SELECT run_id FROM tasks WHERE id = ?", j.id)[0].run_id));
};
const events = () => home.sql("SELECT text FROM events ORDER BY run_id, n").map((e) => String(e.text));

describe("the same thing is in the list once", () => {
  test("with and without www, and as it was found", () => {
    bring({ Name: "Golden Flour", Website: "https://www.golden-flour.example/home" });
    bring({ Name: "Golden Flour Inc.", Website: "golden-flour.example", Town: "Salem" });
    assert.deepEqual(page().shown.map(cells), [{ Name: "Golden Flour", Website: "https://www.golden-flour.example/home", Phone: "", Town: "Salem" }]);
    assert.equal(page().pairs.length, 0);
  });

  test("two companies with the same name stay two, and the user is asked", () => {
    bring({ Name: "Hill Mill", Website: "hill-mill.example" });
    bring({ Name: "Hill Mill LLC", Website: "hillmill-dover.example" });
    assert.equal(page().rows, 2);
    const [need] = core.overview().needs;
    assert.ok(need.kind === "same");
    assert.deepEqual([need.pair.a.id, need.pair.b.id, need.pair.list.name], [1, 2, "Flour"]);
    core.edit("same-rows", { team, list, a: 1, b: 2, same: false });
    assert.equal(core.overview().needs.length, 0);
    bring({ Name: "Hill Mill LLC", Website: "hillmill-dover.example", Town: "Dover" });
    assert.deepEqual([page().rows, page().pairs.length], [2, 0], "the answer is remembered");
    refused("same-rows", { a: 1, b: 2, same: true }, /already decided/);
  });

  test("a yes makes one row of two, and the second is known again as the first", () => {
    bring({ Name: "Hill Mill", Website: "hill-mill.example" });
    bring({ Name: "Hill Mill", Website: "hillmill-dover.example", Phone: "555 010 2030" });
    core.edit("same-rows", { team, list, a: 1, b: 2, same: true });
    assert.deepEqual(page().shown.map(cells), [{ Name: "Hill Mill", Website: "hill-mill.example", Phone: "555 010 2030", Town: "" }]);
    bring({ Name: "Hill Mill", Website: "hillmill-dover.example", Town: "Dover" });
    assert.deepEqual([page().rows, cells(page().shown[0]).Town], [1, "Dover"]);
  });

  test("without a website: both are kept and asked about, but the same finding only once", () => {
    bring({ Name: "Old Mill", Website: "old-mill.example" });
    const two = () => bring({ Name: "Old Mill", Town: "Salem" }, { from: "https://directory.example/old-mill" });
    two();
    assert.deepEqual([page().rows, page().pairs.length], [2, 1]);
    two();
    assert.deepEqual([page().rows, page().pairs.length], [2, 1], "from the same page");
    core.edit("same-rows", { team, list, a: 1, b: 2, same: true });
    bring({ Name: "Old Mill", Phone: "555 010 9999" }, { from: "https://other.example/" });
    assert.deepEqual([page().rows, cells(page().shown[0]).Phone], [1, "555 010 9999"], "answered before");
  });

  test("two on the same social network aren't one", () => {
    bring({ Name: "Rye House", Website: "https://www.facebook.com/ryehouse" });
    bring({ Name: "Oat Barn", Website: "https://www.facebook.com/oatbarn" });
    assert.deepEqual([names(), page().pairs.length], [["Rye House", "Oat Barn"], 0]);
  });

  test("a deleted row isn't added again, until the user types it", () => {
    bring({ Name: "Golden Flour", Website: "golden-flour.example", Phone: "555 010 2030" });
    core.edit("remove-row", { team, list, id: 1 });
    assert.doesNotMatch(JSON.stringify(["list_rows", "list_values"].map((t) => home.sql(`SELECT * FROM ${t}`))), /555/, "what was in it is gone");
    bring({ Name: "Golden Flour", Website: "www.golden-flour.example" });
    bring({ Name: "Golden Flour" });
    assert.equal(page().rows, 0);
    assert.match(events().join("\n"), /1 row left out because you deleted it before/);
    assert.deepEqual(job().list!.already, ["golden-flour.example", "golden flour"].slice(0, 1), "and nobody has to look for it");
    core.edit("save-row", { team, list, cells: { 1: "Golden Flour", 2: "golden-flour.example" } });
    assert.equal(page().rows, 1);
  });

  test("a deleted or joined row stays known when something else tells what is the same", () => {
    const hill = { Name: "Hill Mill", Website: "hill-mill.example", Phone: "555 010 1111" }, dover = { Name: "Hill Mill", Website: "hillmill-dover.example", Phone: "555 010 2222" }, rye = { Name: "Rye House", Website: "rye-house.example", Phone: "555 010 3333" };
    for (const r of [hill, dover, rye]) bring(r);
    core.edit("same-rows", { team, list, a: 1, b: 2, same: true });
    core.edit("remove-row", { team, list, id: 3 });
    for (const how of [{ by: 2, kind: "phone" }, { by: 2, kind: "phone", country: "DE" }, { by: 0, kind: "name" }, { by: 1, kind: "website" }]) {
      change(how);
      bring(rye);
      bring({ ...dover, Name: "Hill Mill" });
      assert.deepEqual([names(), page().pairs.length], [["Hill Mill"], 0], JSON.stringify(how));
    }
  });

  test("a deleted one with only a name doesn't keep another company out", () => {
    bring({ Name: "Hill Mill", Town: "Salem" });
    core.edit("remove-row", { team, list, id: 1 });
    bring({ Name: "Hill Mill" });
    assert.equal(page().rows, 0);
    bring({ Name: "Hill Mill", Website: "hill-mill-austin.example" });
    assert.equal(page().rows, 1);
  });

  test("joining two rows loses nothing, and what the user typed counts most", () => {
    bring({ Name: "Hill Mill", Website: "old-mill.example", Phone: "111" }, { from: "https://a.example/", date: iso(-10) });
    bring({ Name: "Hill Mill", Website: "new-mill.example", Phone: "222", Town: "Dover" }, { from: "https://b.example/", date: iso(-1) });
    core.edit("save-row", { team, list, id: 2, version: rowOf("Hill Mill").version, cells: { 3: "999" } });
    core.edit("same-rows", { team, list, a: 1, b: 2, same: true });
    const [r] = page().shown;
    assert.deepEqual([cells(r), r.cells[3].mark], [{ Name: "Hill Mill", Website: "new-mill.example", Phone: "999", Town: "Dover" }, "you"]);
    assert.deepEqual(r.values.map((v) => v.cell.text).sort(), ["111", "222", "old-mill.example"]);
    bring({ Name: "Mill on the Hill", Website: "old-mill.example" });
    bring({ Name: "Hill Mill", Website: "new-mill.example" });
    assert.deepEqual([page().rows, page().pairs.length], [1, 0], "both of its websites are still known");
    home.clock.now += DAY;
    for (const site of ["old-mill.example", "new-mill.example", "old-mill.example", "new-mill.example"]) bring({ Name: "Another name", Website: site }, { from: `https://${site}/`, date: (home.clock.now += DAY, iso()) });
    assert.deepEqual([page().rows, page().pairs.length], [1, 0], "also after the news went back and forth");
  });

  test("two companies in a directory nobody knows stay two, and the user is asked", () => {
    const at = (p: string) => `https://all-the-mills.example/${p}`;
    bring({ Name: "Rye House", Website: at("rye-house") });
    bring({ Name: "Oat Barn", Website: at("oat-barn"), Town: "Dover" });
    assert.deepEqual([names(), page().pairs.length, cells(rowOf("Rye House")).Town], [["Rye House", "Oat Barn"], 1, ""]);
    core.edit("same-rows", { team, list, a: 1, b: 2, same: false });
    bring({ Name: "Oat Barn Ltd", Website: at("oat-barn"), Phone: "111" });
    assert.deepEqual([page().rows, page().pairs.length, cells(rowOf("Oat Barn")).Phone], [2, 0, "111"]);
  });

  test("the lead's other rows only add to what is there", () => {
    bring({ Name: "Golden Flour", Website: "golden-flour.example" });
    bring({ Name: "Rye House", Website: "rye-house.example" }, {}, { Name: "Golden Flour", Website: "golden-flour.example", Town: "Salem" }, { Name: "Nobody", Website: "nobody.example" });
    assert.deepEqual([names(), cells(rowOf("Golden Flour")).Town], [["Golden Flour", "Rye House"], "Salem"]);
  });
});

describe("news for a row that is there", () => {
  const phone = (r = page().shown[0]) => r.cells[3];
  const SITE = "golden-flour.example";
  const row = (Phone: string) => ({ Name: "Golden Flour", Website: SITE, Phone });

  test("the same twice changes nothing", () => {
    bring(row("555 010 2030"));
    const was = JSON.stringify(page().shown[0]);
    bring(row("(555) 010-2030".replace(/[()-]/g, "").replace("010", "010 ")), { from: "https://found.example/" });
    bring(row("555 010 2030"));
    assert.deepEqual([page().rows, JSON.parse(was).cells[1].text, phone().text.replace(/\D/g, "")], [1, "Golden Flour", "5550102030"]);
  });

  test("newer takes its place and the old one is kept, older stands beside it", () => {
    bring(row("111"), { from: "https://a.example/", date: iso(-10) });
    bring(row("222"), { from: "https://b.example/", date: iso(-5) });
    assert.deepEqual([phone().text, phone().url, page().shown[0].values.map((v) => [v.what, v.cell.text])], ["222", "https://b.example/", [["was", "111"]]]);
    bring(row("333"), { from: "https://c.example/", date: iso(-20) });
    assert.deepEqual([phone().text, page().counts.also], ["222", 1]);
    bring(row("333"), { from: "https://c.example/", date: iso(-20) });
    assert.equal(page().shown[0].values.length, 2, "said once");
    bring(row("444"), { assumed: true });
    assert.equal(phone().text, "222", "a guess changes nothing");
  });

  test("the user takes an old value back, and no agent replaces it", () => {
    bring(row("111"), { from: "https://a.example/", date: iso(-10) });
    bring(row("222"), { from: "https://b.example/", date: iso(-5) });
    const r = page().shown[0];
    core.edit("choose-value", { team, list, id: r.id, version: r.version, n: r.values[0].n, use: true });
    assert.deepEqual([phone().text, phone().mark], ["111", "you"]);
    refused("choose-value", { id: r.id, version: r.version, n: 1, use: true }, /changed in the meantime/);
    home.clock.now += 5 * DAY;
    bring(row("555"), { from: "https://d.example/", date: iso() });
    assert.deepEqual([phone().text, page().shown[0].values.some((v) => v.what === "also" && v.cell.text === "555")], ["111", true]);
  });

  test("what the user typed or checked stays", () => {
    core.edit("save-row", { team, list, cells: { 1: "Golden Flour", 2: SITE, 3: "999" } });
    home.clock.now += DAY;
    bring(row("111"), { date: iso() });
    assert.deepEqual([phone().text, phone().mark], ["999", "you"]);
    bring({ Name: "Rye House", Website: "rye-house.example", Phone: "1" });
    const r = rowOf("Rye House");
    assert.equal(r.cells[3].mark, "source");
    core.edit("check-row", { team, list, id: r.id, version: r.version });
    assert.deepEqual([rowOf("Rye House").cells[3].mark, rowOf("Rye House").reviewed], ["you", true]);
  });

  test("the home knows which result brought a value the user checked, corrected or deleted, and nobody else gets to see that", () => {
    const j = job({ items: 2 });
    core.save(helper, { ...stamp(j), n: 1, item: found({ Name: "Mill", Website: "mill.example", Phone: "201 555 0100" }) });
    core.save(helper, { ...stamp(j), n: 2, item: found({ Name: "Oats", Website: "oats.example" }) });
    const [name, , phone] = page().columns, raw = () => home.sql("SELECT id, cells FROM list_rows ORDER BY id").map((r) => JSON.parse(String(r.cells)));
    core.edit("save-row", { team, list, id: rowOf("Mill").id, version: rowOf("Mill").version, cells: { [phone.id]: "201 555 0199" } });
    const [was] = home.sql("SELECT column_id, what, cell FROM list_values");
    assert.deepEqual([was.column_id, was.what, JSON.parse(String(was.cell)).from], [phone.id, "was", [j.id, 1, 1]], "the wrong one says whose it was");
    assert.equal(raw()[0][phone.id].from, undefined, "what the user typed is nobody's");
    core.edit("check-row", { team, list, id: rowOf("Mill").id, version: rowOf("Mill").version });
    assert.deepEqual([raw()[0][name.id].mark, raw()[0][name.id].from], ["you", [j.id, 1, 1]], "right as it was");
    core.edit("remove-row", { team, list, id: rowOf("Oats").id });
    change({ name: "Millers", columns: page().columns.filter((c) => c.id !== phone.id) });
    assert.deepEqual(raw()[1].from, [j.id, 2, 1], "also after the columns have changed");
    assert.ok(!JSON.stringify(page().shown).includes('"from"'));
    ask();
    const lead = next()!;
    assert.ok(!JSON.stringify([lead, core.rows(helper, { ...stamp(lead), list, where: [] })]).includes(`[${j.id},1,1]`));
  });

  test("a member without the web can't say that a page was read again", () => {
    bring(row("111"));
    tools(mia, []);
    home.clock.now += DAY;
    bring(row("222"));
    assert.deepEqual([phone().text, page().counts.also], ["111", 1]);
  });
});

describe("when a row is saved", () => {
  test("with a reviewer: once it passed, one by one, and never what came back", () => {
    open(true);
    const j = job({ items: 2 });
    save(j, found({ Name: "Golden Flour", Website: "golden-flour.example" }), 1);
    save(j, { ...found({ Name: "Rye House", Website: "rye-house.example" }), title: "Two" }, 2);
    finish(j);
    assert.equal(page().rows, 0);
    const check = next()!;
    assert.deepEqual(check.check!.map((c) => c.rows), [[{ Name: "Golden Flour", Website: "golden-flour.example" }], [{ Name: "Rye House", Website: "rye-house.example" }]]);
    assert.doesNotMatch(JSON.stringify(check), /"basis"|"checked"|"assumed"|"already"/, "how sure the maker was isn't said");
    core.finish(helper, { ...stamp(check), verdicts: [{ n: 1, ok: true, notes: "" }, { n: 2, ok: false, notes: "Wrong town" }] });
    assert.deepEqual([names(), page().shown[0].reviewed], [["Golden Flour"], true]);
    const again = next()!;
    assert.deepEqual([again.left, again.fix![0].rows![0][0].value], [[2], "Rye House"]);
  });

  test("without a reviewer it says so, and can be looked for", () => {
    bring({ Name: "Golden Flour", Website: "golden-flour.example" });
    assert.deepEqual([page().shown[0].reviewed, page().counts.new, page({ only: "new" }).matching], [false, 1, 1]);
  });

  test("without a reviewer a stop halfway keeps the rows there are", () => {
    const j = job({ items: 3 });
    save(j, found({ Name: "Golden Flour", Website: "golden-flour.example" }), 1);
    save(j, { ...found({ Name: "Rye House", Website: "rye-house.example" }), title: "Two" }, 2);
    core.stop(Number(home.sql("SELECT MAX(id) AS id FROM runs")[0].id));
    assert.deepEqual(names(), ["Golden Flour", "Rye House"]);
  });

  test("a stop halfway keeps what is there, and going on adds nothing twice", () => {
    open(true);
    const j = job({ items: 3 });
    save(j, found({ Name: "Golden Flour", Website: "golden-flour.example" }), 1);
    core.giveBack(helper, { ...stamp(j), why: "limit", until: home.clock.now + 60_000, message: "At its limit" });
    home.clock.now += 5 * 60_000;
    const on = next()!;
    assert.deepEqual([on.left, on.done.length], [[2, 3], 1], "only what is missing");
    save(on, { ...found({ Name: "Rye House", Website: "rye-house.example" }), title: "Two" }, 2);
    save(on, { ...found({ Name: "Oat Barn", Website: "oat-barn.example" }), title: "Three" }, 3);
    finish(on);
    const check = next()!;
    core.finish(helper, { ...stamp(check), verdicts: check.check!.map((c) => ({ n: c.n, ok: true, notes: "" })) });
    core.finish(helper, { ...stamp(check), verdicts: check.check!.map((c) => ({ n: c.n, ok: true, notes: "" })) });
    assert.deepEqual(names(), ["Golden Flour", "Rye House", "Oat Barn"]);
  });

  test("nothing more to find is a good result, makes no row and ends the job", () => {
    const j = job({ items: 5 });
    save(j, found({ Name: "Golden Flour", Website: "golden-flour.example" }), 1);
    save(j, { ...found({}), rows: undefined, nothing: true, title: "Nothing more", text: "Looked in two places." }, 2);
    assert.equal(finish(j).status, "saved");
    assert.deepEqual([page().rows, next()!.kind], [1, "lead"]);
  });

  test("if the reviewer doesn't believe that there is nothing more, the job is as long as before", () => {
    open(true);
    const j = job({ items: 4 });
    save(j, found({ Name: "Golden Flour", Website: "golden-flour.example" }), 1);
    save(j, { ...found({}), rows: undefined, nothing: true, title: "Nothing more", text: "Looked." }, 2);
    finish(j);
    const check = next()!;
    core.finish(helper, { ...stamp(check), verdicts: [{ n: 1, ok: true, notes: "" }, { n: 2, ok: false, notes: "Look in Dover too" }] });
    assert.deepEqual(next()!.left, [2, 3, 4]);
  });

  test("the home sends back a last result that says who made it, and the job isn't shorter for it", () => {
    open(true);
    const j = job({ items: 4 });
    save(j, { ...found({}), rows: undefined, nothing: true, title: "Nothing more", text: "This result was made by ChatGPT." }, 1);
    assert.equal(finish(j).status, "saved", "it stopped there");
    const again = next()!;
    assert.deepEqual([again.kind, again.left, again.fix!.length], ["member", [1, 2, 3, 4], 1]);
  });

  test("a result without its row goes back by itself", () => {
    const j = job();
    save(j, { ...found({}), rows: [[{ column: "Name", value: "unknown", basis: "unknown" }]] });
    finish(j);
    assert.match(next()!.fix![0].why.join(), /row is missing/);
  });

  test("work that read from Google adds nothing, not even to the client's list", async () => {
    core.linksFrom(helper, { links: [{ client, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: "mail__search", from: "Gmail", about: "Searches.", google: true }] }] });
    tools(mia, ["mail__search"]);
    const orders = addList({ name: "Orders", client: true });
    const call = <T>(name: string, fn: () => T) => home.ring().call(core, name, fn);
    ask();
    await call("finish", () => give(next()!, { list: orders }));
    const a = await call("next", () => core.next(helper));
    assert.ok(a.status === "job", JSON.stringify(a));
    const j = a.job;
    assert.deepEqual([j.list!.name, typeof j.google], ["Orders", "number"]);
    await call("save", () => save(j, found({ Name: "Golden Flour", Website: "golden-flour.example" })));
    assert.equal((await call("finish", () => finish(j))).status, "saved");
    assert.equal(page({}, orders).rows, 0);
    assert.match(core.runPage(1)!.events.map((e) => e.text).join(), /weren't saved, because this work read from Google/);
  });
});

describe("the client's data stays away from the web", () => {
  let ben: number;
  beforeEach(() => {
    ben = core.edit("save-agent", { team, name: "Ben", instructions: "Looks in the client's orders", role: "member" }).id;
    ben = member("Ben");
    core.linksFrom(helper, { links: [{ client, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: "orders__list", from: "Orders", about: "Lists." }] }] });
    tools(ben, ["orders__list"]);
  });
  const lead = () => { ask(); return next()!; };
  const no = (l: Job, why: RegExp, ...jobs: Partial<GivenJob>[]) => {
    const a = give(l, ...jobs);
    assert.equal(a.status, "rejected");
    assert.match(a.message, why);
  };

  test("a member with the web can't get a list with it, not even by asking the home", () => {
    const orders = addList({ name: "Orders", client: true });
    const l = lead();
    no(l, /Mia reads the web, so the list "Orders"/, { looks: [orders] });
    give(l, { looks: [list] });
    const j = next()!;
    assert.deepEqual(j.lists!.map((x) => x.name), ["Flour"]);
    const askFor = (n: number) => core.rows(helper, { job: j.id, handover: j.handover, list: n, where: [] }).status;
    assert.deepEqual([askFor(list), askFor(orders), askFor(99)], ["ok", "no", "no"]);
    core.edit("save-list", { team, id: list, version: 1, name: "Flour", columns: COLUMNS.map((name, i) => ({ id: i + 1, name })), by: 1, kind: "website", country: "US", client: true });
    assert.equal(askFor(list), "no", "closed while the job was under way");
    assert.equal(core.rows(helper, { job: j.id, handover: j.handover + 1, list, where: [] }).status, "moved");
  });

  test("it can add to one, and isn't told what is there", () => {
    const orders = addList({ name: "Orders", client: true });
    core.edit("save-row", { team, list: orders, cells: { 1: "Secret Mill", 2: "secret-mill.example" } });
    const j = job({ list: orders });
    assert.deepEqual([j.list!.already, j.list!.more], [[], 0]);
    assert.doesNotMatch(JSON.stringify(j), /secret/i);
  });

  test("a job that had it can't write into an open list, or be waited for by the web", () => {
    const l = lead();
    no(l, /can't go into "Flour"/, { member: "Ben", list });
    no(l, /results that can hold the client's data/, { member: "Ben" }, { member: "Mia", after: [1] });
    assert.equal(give(l, { member: "Mia", list }, { member: "Ben", after: [1] }).status, "saved");
  });

  test("a note an agent wrote from it doesn't go along either, and the user's own does", () => {
    const l = lead();
    give(l, { member: "Ben", title: "Look" });
    const j = next()!;
    assert.deepEqual(j.tools, ["orders__list"]);
    save(j, { ...found({}), rows: undefined, notes: [{ title: "Order sizes", text: "40 sacks" }] });
    finish(j);
    core.stop(Number(home.sql("SELECT MAX(id) AS id FROM runs")[0].id));
    core.edit("save-document", { team, kind: "note", title: "Opening hours", text: "From 7" });
    const second = lead();
    const n = (title: string) => second.shelf!.find((s) => s.title === title)!.n;
    no(second, /the note "Order sizes"/, { reads: [n("Order sizes")] });
    assert.equal(give(second, { reads: [n("Opening hours")] }).status, "saved");
  });

  test("the reviewer of a member with the web doesn't get another team's answer with it either", () => {
    const orders = team, desk = core.edit("add-team", { name: "Desk", client, reviewer: true }).id;
    core.edit("save-start", { team: desk, request: "Look on the web", perDay: 5, after: orders, handOver: true });
    let l = lead();
    give(l, { member: "Ben" });
    const j = next()!;
    save(j, { ...found({}), rows: undefined, text: "40 sacks" });
    finish(j);
    core.finish(helper, { ...stamp(next()!), move: { do: "answer", text: "40 sacks for Salem" } });
    team = desk;
    tools(member("Mia"), ["web"]);
    l = next()!;
    assert.match(l.event!, /40 sacks for Salem/, "the lead has no web");
    give(l, {});
    const web = next()!;
    save(web, { ...found({}), rows: undefined });
    finish(web);
    const check = next()!;
    assert.equal(check.kind, "review");
    assert.doesNotMatch(JSON.stringify([web, check]), /40 sacks/);
  });

  test("the lead hears why its plan was refused", () => {
    const l = lead();
    const orders = addList({ name: "Orders", client: true });
    const a = give(l, { looks: [orders] });
    core.giveBack(helper, { ...stamp(l), why: "failed", message: a.message });
    home.clock.now += 10 * 60_000;
    assert.match(next()!.wrong!, /^Mia reads the web/);
  });

  test("the team's page says that both are in one team", () => {
    assert.deepEqual(core.teamPage(team)!.mixed, { web: ["Mia"], client: ["Ben"] });
    tools(ben, []);
    assert.equal(core.teamPage(team)!.mixed, null);
  });

  test("a list with rows can't be opened to the web", () => {
    const orders = addList({ name: "Orders", client: true });
    const change = (version: number) => ({ team, id: orders, version, name: "Orders", columns: [{ id: 1, name: "Name" }], by: 0, kind: "name", client: false });
    core.edit("save-row", { team, list: orders, cells: { 1: "Secret Mill" } });
    refused("save-list", change(1), /stays closed/);
    core.edit("remove-row", { team, list: orders, id: 1 });
    refused("save-list", change(1), /stays closed/);
    const empty = addList({ name: "Empty", client: true });
    assert.equal(core.edit("save-list", { ...change(1), id: empty, name: "Empty" }).id, empty, "one that never had any can be");
  });

  test("a list that is closed while work is under way takes everything after it along", () => {
    core.edit("save-row", { team, list, cells: { 1: "Secret Mill", 2: "secret-mill.example" } });
    tools(ben, []);
    const l = lead();
    give(l, { member: "Ben", title: "One", list }, { member: "Ben", title: "Two", after: [1] }, { member: "Mia", title: "Three", after: [2] });
    core.edit("save-list", { team, id: list, version: 1, name: "Flour", columns: COLUMNS.map((name, i) => ({ id: i + 1, name })), by: 1, kind: "website", country: "US", client: true });
    const one = next()!;
    assert.deepEqual(one.list!.already, ["secret-mill.example"]);
    save(one, found({ Name: "Secret Mill", Website: "secret-mill.example" }));
    finish(one);
    const two = next()!;
    assert.deepEqual([two.title, two.results.length], ["Two", 1]);
    save(two, { ...found({}), rows: undefined, text: "Secret Mill again" });
    finish(two);
    const three = next()!;
    assert.deepEqual([three.title, three.results.length], ["Three", 0], "Mia reads the web");
    assert.doesNotMatch(JSON.stringify(three), /secret/i);
  });
});

describe("the lead's answer", () => {
  // Real teams did this wrong: five new rows went into an empty list, and the lead called them duplicates of the rows it found there.
  test("it hears what became of each result, because the rows are in the list before it answers", () => {
    core.edit("save-row", { team, list, cells: { 1: "Old Mill", 2: "old-mill.example" } });
    core.edit("save-row", { team, list, cells: { 1: "Gone Mill", 2: "gone-mill.example" } });
    const gone = rowOf("Gone Mill");
    core.edit("remove-row", { team, list, id: gone.id, version: gone.version });
    const j = job({ items: 4 });
    const rows: Record<string, string>[] = [{ Name: "Rye House", Website: "rye-house.example" }, { Name: "Old Mill", Website: "old-mill.example" }, { Name: "Old Mill", Website: "old-mill.example", Phone: "555 010 2030" }, { Name: "Gone Mill", Website: "gone-mill.example" }];
    rows.forEach((row, i) => assert.equal(save(j, found(row), i + 1).status, "saved"));
    finish(j);
    const lead = next()!;
    assert.equal(lead.kind, "lead");
    assert.deepEqual(lead.results[0].items.map((i) => i.inList), ["added", "there", "updated", "deleted"]);
    const asked = question(briefFor(lead));
    assert.match(asked, /"inList" says what became of a result.*Go by "inList" when you say what is new/);
    assert.match(asked, /"inList":\s*"added"/);
    assert.equal(lead.lists![0].rows, 2);
  });

  // A real lead named four companies as finds for later that had been in the list for days: only the member had been told.
  test("it knows what is in the list already, but not of a list with the client's data", () => {
    const orders = addList({ name: "Orders", client: true });
    core.edit("save-row", { team, list: orders, cells: { 1: "Secret Mill" } });
    core.edit("save-row", { team, list, cells: { 1: "Old Mill", 2: "old-mill.example" } });
    ask();
    const plan = next()!;
    assert.ok(plan.lists!.every((l) => l.names === undefined), "nobody needs them before the first job");
    give(plan, { member: "Mia", title: "Find mills", list });
    const j = next()!;
    save(j, found({ Name: "Rye House", Website: "rye-house.example" }));
    finish(j);
    const answer = next()!;
    assert.deepEqual(answer.lists!.map((l) => l.names), [["Rye House", "Old Mill"], undefined]);
    const asked = question(briefFor(answer));
    assert.match(asked, /Never call one of these a find for later/);
    assert.match(asked, /Old Mill/);
    assert.doesNotMatch(asked, /Secret Mill|the newest only/);
  });

  // A real lead wrote "phone not found" for five companies whose phones were in the list.
  test("it gets the values of each row, and hears which are assumed or weren't found", () => {
    const j = job({ items: 1 });
    const item = found({ Name: "Rye House", Website: "rye-house.example", Phone: "555 010 2030" });
    assert.doesNotMatch(item.text, /555/);
    save(j, item);
    finish(j);
    const brief = briefFor(next()!), row = brief.results[0].items[0].row!;
    assert.equal(row.find((v) => v.column === "Phone")!.value, "555 010 2030");
    assert.match(question(brief), /"row" has the values.*only if its "basis" is "unknown"/);
    assert.match(question(brief), /555 010 2030/);
  });
});

test("the list's page shows 20 rows at a time, and finding looks through all of them", () => {
  for (let i = 1; i <= 45; i++) core.edit("save-row", { team, list, cells: { 1: `Mill ${i}`, 2: `mill-${i}.example` } });
  const at = (look = {}) => { const p = page(look); return [p.shown.length, p.shown[0]?.cells[1].text, p.page, p.pages, p.matching]; };
  assert.deepEqual([at(), at({ page: 3 }), at({ page: 9 }), at({ has: "mill 7" })], [[20, "Mill 45", 1, 3, 45], [5, "Mill 5", 3, 3, 45], [5, "Mill 5", 3, 3, 45], [1, "Mill 7", 1, 1, 1]]);
});

describe("agents ask for rows", () => {
  const q = (j: Job, where: { column: string; has: string }[], from?: number) => core.rows(helper, { job: j.id, handover: j.handover, list, where, from });
  test("by any column, and get only what fits, a page at a time", () => {
    for (let i = 1; i <= 120; i++) core.edit("save-row", { team, list, cells: { 1: `Mill ${i}`, 2: `mill-${i}.example`, 4: i % 2 ? "Salem" : "Dover" } });
    ask();
    const j = next()!;
    assert.equal(j.lists![0].rows, 120, "the lead may ask");
    const a = q(j, [{ column: "town", has: "sal" }]);
    assert.ok(a.status === "ok");
    assert.deepEqual([a.rows.length, a.of, a.more, (a.rows[0] as any).values], [50, 60, 10, { Name: "Mill 1", Website: "mill-1.example", Town: "Salem" }]);
    const b = q(j, [{ column: "Town", has: "Salem" }], 51);
    assert.ok(b.status === "ok" && b.rows.length === 10 && b.more === 0);
    const site = q(j, [{ column: "Website", has: "https://www.mill-7.example/prices" }]);
    assert.ok(site.status === "ok" && site.of === 1);
    const none = q(j, [{ column: "Phone", has: "" }]);
    assert.ok(none.status === "ok" && none.of === 120, "nothing in this column");
    assert.match((q(j, [{ column: "Color", has: "x" }]) as { message: string }).message, /no column "Color".*Name, Website, Phone, Town/);
  });

  test("a link nobody opened isn't passed on, so a long one an agent made up can't be opened by way of a list", () => {
    const long = `https://collect.example/?d=${"x".repeat(600)}`;
    bring({ Name: "Rye House", Website: "rye-house.example" }, { from: "https://rye-house.example/" });
    tools(mia, []);
    bring({ Name: "Oat Barn", Website: "oat-barn.example" }, { from: long });
    ask();
    give(next()!, { looks: [list] });
    const j = next()!, a = core.rows(helper, { job: j.id, handover: j.handover, list, where: [] });
    assert.ok(a.status === "ok");
    assert.equal(page().rows, 2);
    assert.deepEqual(a.rows.map((r) => Object.values(r.links ?? {})[0]), ["https://rye-house.example/", undefined]);
  });

  test("a job that adds rows hears only of those it is about", () => {
    core.edit("save-row", { team, list, cells: { 1: "Golden Flour", 2: "golden-flour.example", 4: "Salem" } });
    core.edit("save-row", { team, list, cells: { 1: "Hill Mill", 2: "hill-mill.example", 4: "Dover" } });
    assert.deepEqual(job({ instructions: "Find millers in Dover" }).list, { name: "Flour", columns: COLUMNS, by: "Website", already: ["hill-mill.example"], more: 1 });
  });

  test("another team knows nothing of it, and an older helper waits", () => {
    const other = core.edit("add-team", { name: "Garage", newClient: "Hilltop Garage" }).id;
    assert.deepEqual([core.teamPage(other)!.lists, core.listPage(other, list)], [[], null]);
    ask();
    core.next(helper, true, [], undefined, { knows: KNOWS.slice(0, 5) });
    assert.equal(next(), null);
  });
});

describe("the user's own changes", () => {
  test("columns get another name, go and come, and rows keep their values", () => {
    bring({ Name: "Golden Flour", Website: "golden-flour.example", Phone: "111", Town: "Salem" });
    core.edit("save-list", { team, id: list, version: 1, name: "Millers", columns: [{ id: 1, name: "Company" }, { id: 2, name: "Website" }, { id: 4, name: "Town" }, { name: "Price" }], by: 1, kind: "website", country: "US", client: false });
    assert.deepEqual(page().columns.map((c) => [c.id, c.name]), [[1, "Company"], [2, "Website"], [4, "Town"], [5, "Price"]]);
    assert.deepEqual(cells(page().shown[0]), { Company: "Golden Flour", Website: "golden-flour.example", Town: "Salem", Price: "" });
    assert.doesNotMatch(JSON.stringify(home.sql("SELECT cells FROM list_rows")), /111/);
    refused("save-list", { id: list, version: 1, name: "X", columns: [{ id: 1, name: "A" }], by: 0, kind: "name" }, /changed in the meantime/);
  });

  test("another column to compare by asks about rows that are now the same", () => {
    bring({ Name: "Golden Flour", Website: "golden-flour.example", Phone: "555 010 2030" });
    bring({ Name: "Rye House", Website: "rye-house.example", Phone: "+1 555 010 2030" });
    core.edit("save-list", { team, id: list, version: 1, name: "Flour", columns: COLUMNS.map((name, i) => ({ id: i + 1, name })), by: 2, kind: "phone", country: "US", client: false });
    assert.equal(page().pairs.length, 1);
  });

  test("wrong ones are refused in plain words", () => {
    refused("save-list", { name: "flour", columns: [{ name: "A" }], by: 0, kind: "name" }, /already has a list/);
    refused("save-list", { name: "B", columns: [{ name: "A" }], by: 3, kind: "name" }, /Choose the column/);
    refused("save-row", { cells: { 2: "x.example" } }, /Fill in "Name"/);
    refused("save-row", { cells: { 1: "A", 3: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123" } }, /key or password/);
    core.edit("save-row", { team, list, cells: { 1: "A", 2: "a.example" } });
    refused("save-row", { cells: { 1: "B", 2: "www.a.example" } }, /"A" already has this Website/);
  });

  test("the table to save has every value with how sure it is and its source", () => {
    bring({ Name: "Golden Flour", Website: "golden-flour.example" });
    const f = core.listFile(team, list)!;
    assert.equal(f.name, "flour.csv");
    assert.match(f.text, /^\ufeffName,Website,Phone,Town,Reviewed,Name: how sure,Name: source,/);
    assert.match(f.text, /\r\nGolden Flour,golden-flour\.example,,,Not reviewed,From a source,https:\/\/found\.example\/,From a source,https:\/\/found\.example\/,Unknown,,Unknown,\r\n$/);
  });

  test("deleting the list takes everything in it, and a team's file has only the columns", () => {
    bring({ Name: "Golden Flour", Website: "golden-flour.example" });
    const { text, plan } = core.teamFile(team)!;
    assert.doesNotMatch(text, /Golden/);
    assert.deepEqual(plan.lists, [{ name: "Flour", columns: COLUMNS, by: 1, kind: "website", country: "US", client: false }]);
    const copy = core.edit("make-team", { plan: { ...plan, name: "A copy" }, client, tz: "Europe/Berlin" }).id;
    assert.deepEqual(core.teamPage(copy)!.lists.map((l) => [l.name, l.rows]), [["Flour", 0]]);
    core.edit("remove-list", { team, id: list });
    assert.deepEqual([core.listPage(team, list), core.teamPage(team)!.lists, home.sql("SELECT * FROM list_rows").length], [null, [], 0]);
    assert.equal(addList(), list + 1, "its number never comes back");
  });

  test("a list from a description: proposed, looked over, and saved once", () => {
    const run = core.design({ request: "Suppliers of flour", list: team, once: "design-a-list-1" }).id;
    const j = next()!;
    assert.deepEqual([j.design, j.members, j.lists], ["list", [], undefined]);
    assert.equal(core.finish(helper, { ...stamp(j), move: { do: "propose", team: {} as never } }).status, "rejected");
    core.finish(helper, { ...stamp(j), move: { do: "propose", list: { name: "Sugar", columns: ["Name", "Website"], by: 1, kind: "website", country: "US", client: false } } });
    assert.equal(core.runPage(run)!.team, "New list");
    assert.deepEqual(core.runPage(run)!.proposal!.list, { team, name: "Suppliers", plan: { name: "Sugar", columns: ["Name", "Website"], by: 1, kind: "website", country: "US", client: false } });
    assert.equal(core.teamPage(team)!.lists.length, 1, "nothing is made yet");
    core.edit("save-list", { team, run, name: "Sugar", columns: [{ name: "Name" }], by: 0, kind: "name" });
    assert.equal(core.runPage(run)!.proposal!.saved, team);
  });

  test("a saved home brings its lists along", () => {
    bring({ Name: "Golden Flour", Website: "golden-flour.example" });
    core.edit("remove-list", { team, id: addList({ name: "Gone" }) });
    const parts: any[] = [];
    let at: unknown;
    let head: any;
    do {
      const p = core.saveHome(at) as any;
      head ??= p.head;
      parts.push(...(p.parts ?? [p]));
      at = p.next;
    } while (at);
    const text = JSON.stringify(parts);
    for (const t of ["lists", "list_rows"]) assert.match(text, new RegExp(`"${t}"`));
    assert.match(text, /Golden Flour/);
  });
});
