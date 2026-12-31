// Lists from the helper's side, with made-up AIs and a made-up site: what an AI is told, how it asks for rows, and what
// the helper settles by itself. The rules for the rows are tested in the home.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, before, beforeEach, test } from "node:test";
import type { Ai, Brief } from "../src/ai.ts";
import { question } from "../../home/src/shared/question.ts";
import { FIND_ROWS } from "../../home/src/shared/rows.ts";
import { OPEN, isPublic } from "../src/web.ts";
import type { Reach } from "../src/web.ts";
import { World, quickAi, sleep, until } from "./kit.ts";

let port: string;
/** One page says which day it is from, the other doesn't. */
const server = createServer((req, res) => res.writeHead(req.url === "/robots.txt" ? 404 : 200, { "Content-Type": "text/html" }).end(`${req.url === "/dated" ? '<meta property="article:modified_time" content="2026-05-02T08:00:00Z">' : ""}<title>Mills</title><p>Golden Flour</p>`));
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = String((server.address() as AddressInfo).port);
});
after(() => (server.closeAllConnections(), server.close()));
const at = (path: string) => `http://mills.example:${port}${path}`;
const reach = (): Reach => ({ find: async () => [{ address: "127.0.0.1", family: 4 }], allowed: (ip) => ip === "127.0.0.1" || isPublic(ip), ports: ["", "80", "443", port] });

let w: World;
let list: number;
const core = () => w.home.core;
const mia = () => core().teamPage(1)!.agents.find((a) => a.name === "Mia")!;
const tools = (want: string[]) => core().edit("save-tools", { team: 1, agent: mia().id, before: { tools: mia().tools, asks: mia().asks }, tools: want, asks: [] });
const addList = (name: string, client = false) => core().edit("save-list", { team: 1, name, columns: ["Name", "Website", "Phone", "Town"].map((x) => ({ name: x })), by: 1, kind: "website", country: "US", client }).id;
const rows = () => core().listPage(1, list, {})!.shown.toReversed();
beforeEach(async () => {
  w = await new World().open(undefined, true);
  list = addList("Flour");
});
afterEach(() => w.close());

let asked = 0;
const start = (goal: string) => core().ask(1, goal, `lists-once-${++asked}`).id;
const finished = (run: number) => until("the answer", () => w.page(run).status === "done");
type Offer = { url: string; key: string };
const call = async (offer: Offer, name: string, args: unknown): Promise<string> => {
  const r = await fetch(offer.url, { method: "POST", headers: { Authorization: `Bearer ${offer.key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  return ((await r.json()) as any).result.content[0].text;
};
/** A made-up AI that does something of its own in a member's step. */
const watched = (seen: Brief[], member: (b: Brief, offer: Offer | undefined, value: any) => Promise<void> = async () => {}): Ai => {
  const quick = quickAi("one");
  return { ...quick, ask: async (b, dir, signal, offer) => {
    seen.push(b);
    const a = await quick.ask(b, dir, signal);
    if (a.status === "ok" && b.kind === "member") await member(b, offer as Offer | undefined, a.value);
    return a;
  } };
};

test("each result that passed is a row, a second work adds none twice, and the job ends when nothing more is found", async () => {
  const { folder } = await w.pair("Laptop A", "one");
  const seen: Brief[] = [];
  w.start(folder, "one", [watched(seen)]);
  await finished(start("Find 2 mills for the list"));
  assert.deepEqual(rows().map((r) => [r.cells[1].text, r.cells[2].text, r.cells[4].mark, r.reviewed]), [["Made-up mill 1", "https://www.mill-1.example", "assumed", true], ["Made-up mill 2", "https://www.mill-2.example", "assumed", true]]);
  const again = start("Find 5 mills for the list, nothing after 3");
  await finished(again);
  assert.equal(rows().length, 3);
  const members = seen.filter((b) => b.kind === "member");
  assert.deepEqual([members[0].list!.already, members[2].list!.already], [[], ["https://www.mill-2.example", "https://www.mill-1.example"]]);
  assert.equal(members.length, 2 + 4, "four steps of five: the last one found nothing more");
  assert.match(question(members[2]), /find something else/);
  const reviews = seen.filter((b) => b.kind === "review");
  const took = w.home.sql("SELECT t.kind, k.ended, k.ms, k.input FROM took k JOIN tasks t ON t.id = k.task_id");
  assert.ok(["lead", "member", "review"].every((kind) => took.some((t) => t.kind === kind)) && took.every((t) => t.ended === "ok" && Number(t.ms) >= 1 && t.input === null), "how long each question took is kept, and this AI doesn't say what it used");
  assert.ok(reviews.length && reviews.every((b) => !/"basis"|"already"/.test(JSON.stringify(b))));
});

test("a job that fills no list also ends when there is nothing more to do", async () => {
  const { folder } = await w.pair("Laptop A", "one");
  const seen: Brief[] = [];
  w.start(folder, "one", [watched(seen)]);
  const run = start("Look at 5 mills, nothing after 2");
  await finished(run);
  assert.deepEqual(seen.filter((b) => b.kind === "member").map((b) => [b.n, b.ends, b.list]), [[1, true, null], [2, true, null], [3, true, null]], "the third one says so");
  assert.deepEqual(w.page(run).jobs.filter((j) => j.kind === "member").map((j) => [j.items, j.done.length]), [[3, 3]]);
  assert.equal(rows().length, 0);
});

test("an AI asks for rows by a column, and gets them as information", async () => {
  core().edit("save-row", { team: 1, list, cells: { 1: "Golden Flour", 2: "golden-flour.example", 4: "Salem" } });
  core().edit("save-row", { team: 1, list, cells: { 1: "Hill Mill", 2: "hill-mill.example", 4: "Dover" } });
  const { folder } = await w.pair("Laptop A", "one");
  const said: string[] = [];
  const quick = quickAi("one");
  w.start(folder, "one", [{ ...quick, ask: async (b, dir, signal, offer) => {
    if (b.kind === "lead" && !b.results.length) said.push(await call(offer as Offer, FIND_ROWS, { list, where: [{ column: "Town", has: "dover" }] }), await call(offer as Offer, FIND_ROWS, { list: 99 }));
    return quick.ask(b, dir, signal);
  } }]);
  await finished(start("Find 1 mill"));
  assert.ok(/Hill Mill/.test(said[0]) && !/Golden Flour/.test(said[0]) && /information only/.test(said[0]), said[0]);
  assert.match(said[1], /can't ask that list/);
  assert.equal(w.page(1).jobs.flatMap((j) => j.used).length, 0, "the user's own list isn't a lookup somewhere else");
});

test("a page's own day comes from the page, and a value from a page nobody opened is a guess", async () => {
  tools(["web"]);
  const { folder } = await w.pair("Laptop A", "one");
  const read = async (_: Brief, offer: Offer | undefined, v: any) => {
    for (const p of ["/dated", "/plain"]) await call(offer!, OPEN, { address: at(p) });
    v.sources = ["/dated", "/plain", "/never"].map((p) => ({ url: at(p), title: p, readAt: "2030-01-01", date: "2030-01-01" }));
    v.points = [];
    v.rows[0].values.forEach((x: any, i: number) => Object.assign(x, { basis: "checked", source: Math.min(i, 2) }));
  };
  w.start(folder, "one", [{ ...watched([], read), searches: true }], 1, { reach: reach() });
  await finished(start("Find 1 mill for the list"));
  const [r] = rows();
  assert.deepEqual([r.cells[1].date, r.cells[2].date, r.cells[1].mark, r.cells[2].mark, r.cells[3].mark], ["2026-05-02T08:00:00.000Z", undefined, "source", "source", "assumed"]);
  assert.ok(Date.parse(r.cells[2].readAt!) < Date.UTC(2029, 0, 1));
});

test("a job with the web and a list of the client's isn't done at all, whatever a home says", async () => {
  tools(["web"]);
  const orders = addList("Orders", true);
  const { folder } = await w.pair("Laptop A", "one");
  const seen: Brief[] = [];
  const next = core().next.bind(core());
  core().next = (...a) => {
    const got = next(...a);
    if (got.status === "job" && got.job.kind === "member") got.job.lists = [{ n: orders, name: "Orders", columns: ["Name"], rows: 1, by: "Name", client: true }];
    return got;
  };
  w.start(folder, "one", [watched(seen)], 1, { reach: reach() });
  const run = start("Find 1 mill");
  await until("it stops", () => /never allowed/.test(JSON.stringify(w.page(run).jobs)));
  await sleep(50);
  assert.equal(seen.filter((b) => b.kind === "member").length, 0);
});

test("a list from a description", async () => {
  const { folder } = await w.pair("Laptop A", "one");
  w.start(folder, "one", [watched([])]);
  const run = core().design({ request: "Suppliers of flour", list: 1, once: "lists-design-1" }).id;
  await finished(run);
  assert.deepEqual(w.page(run).proposal!.list!.plan, { name: "Made-up suppliers", columns: ["Name", "Website", "Phone", "Town"], by: 1, kind: "website", country: "US", client: false });
});
