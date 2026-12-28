// The user deletes a piece of work: nothing of it is left to read, nothing it guards against can happen after all, and the
// list of work comes a page at a time.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { handle } from "../src/app.ts";
import { WORK_SHOWN } from "../src/core.ts";
import type { Core, Overview } from "../src/core.ts";
import { Problem } from "../src/shared/check.ts";
import type { Item, Job, Proposal } from "../src/shared/types.ts";
import { PASSWORD, plainHome } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const FIVE = WORK_SHOWN[0];

const LIST = "airtable__list_orders", UPDATE = "airtable__update_order", MAIL = "mail__search_threads";
/** Stands in every text of the work that is deleted. */
const SECRET = "BLUEBERRY";
let home: TestHome, core: Core, team: number, client: number, a: number;

beforeEach(() => {
  home = testHome();
  core = home.core;
  team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
  client = core.teamPage(team)!.client.id;
  core.addPairing("code");
  a = core.pair("code", "key", "Laptop A", ["Claude"])!.id;
  core.linksFrom(a, { links: [{ client, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [
    { name: LIST, from: "Airtable", about: "Lists." }, { name: UPDATE, from: "Airtable", about: "Changes.", changes: true }, { name: MAIL, from: "Gmail", about: "Searches.", google: true }] }] });
  tick([LIST], [UPDATE]);
});

const tick = (tools: string[], asks: string[]) => {
  const x = core.teamPage(team)!.agents.find((y) => y.name === "Mia")!;
  core.edit("save-tools", { team, agent: x.id, before: { tools: x.tools, asks: x.asks }, tools, asks });
};
const call = <T>(name: string, fn: () => T) => home.ring().call(core, name, fn);
const take = async (): Promise<Job> => {
  const got = await call("next", () => core.next(a, false, [], undefined, { changes: true }));
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const item = (more: Partial<Item> = {}): Item => ({ title: `Title ${SECRET}`, text: `Text ${SECRET}`, points: [], sources: [], decisions: [`Decided ${SECRET}`], questions: [], ...more });
const save = (j: Job, changes?: Proposal[], more?: Partial<Item>) => core.save(a, { ...stamp(j), n: 1, item: item(more), ...(changes ? { changes } : {}) });
const answer = async () => { const j = await take(); await call("finish", () => core.finish(a, { ...stamp(j), move: { do: "answer", text: `The answer ${SECRET}` } })); };
let asked = 0;
const start = async (request = `Look at ${SECRET}`, once = `delete-${++asked}`.padEnd(12, "x")) => {
  const run = core.ask(team, request, once).id;
  const lead = await take();
  await call("finish", () => core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs: [{ member: "Mia", title: `Job ${SECRET}`, instructions: `Do ${SECRET}`, items: 1 }] } }));
  return { run, job: await take() };
};
/** A whole piece of work, done. */
const done = async (changes?: Proposal[], more?: Partial<Item>) => {
  const w = await start();
  await call("save", () => save(w.job, changes, more));
  await call("finish", () => core.finish(a, stamp(w.job)));
  if (!changes) await answer();
  return w;
};
/** Everything in the storage, just as it is kept. */
const stored = () => JSON.stringify(home.sql("SELECT name FROM sqlite_master WHERE type = 'table'").map(({ name }) => [name, home.sql(`SELECT * FROM "${name}"`)]));
const refused = (why: RegExp, fn: () => unknown) => assert.throws(fn, (e) => e instanceof Problem && why.test(e.message));
const want = (): Proposal => ({ tool: UPDATE, input: { order: SECRET }, why: `Because ${SECRET}`, look: { tool: LIST, input: { order: SECRET } } });

describe("deleting a piece of work", () => {
  test("nothing of it is left to read, in the storage and on the pages", async () => {
    const other = await done(), w = await done();
    core.deleteRun(other.run);
    assert.ok(stored().includes(SECRET), "the other one is still there");
    core.takeSignals();
    core.deleteRun(w.run);
    assert.ok(core.takeSignals().news, "open pages are told");
    assert.ok(!stored().includes(SECRET));
    assert.deepEqual([core.runPage(w.run), core.overview().runs, core.overview().work], [null, [], { page: 1, pages: 1, open: 0 }]);
    assert.equal(core.versions(w.run, w.job.id, 1)?.length ?? 0, 0);
    refused(/deleted already/, () => core.deleteRun(w.run));
    refused(/deleted already/, () => core.deleteRun(99));
    refused(/Reload the page/, () => core.decide(w.run, { job: w.job.id, n: 1, version: 1, do: "edit", title: "x", text: "y" }));
    assert.throws(() => core.changeAnswer(w.run, { version: 1, text: "Back again" }), Problem);
    assert.throws(() => core.edit("teach", { team, run: w.run, text: "Always answer in German" }), Problem);
    assert.ok(!core.stop(w.run));
  });

  test("its numbers stay taken, so nothing that comes late ends up in other work", async () => {
    const w = await start();
    core.stop(w.run);
    core.deleteRun(w.run);
    assert.equal(save(w.job).status, "moved");
    assert.equal(core.finish(a, stamp(w.job)).status, "moved");
    assert.equal(core.giveBack(a, { ...stamp(w.job), why: "error", message: SECRET } as never).status, "moved");
    assert.ok(!stored().includes(SECRET), "and nothing is written down about it");
    const next = await start("Something else");
    assert.ok(next.run > w.run && next.job.id > w.job.id);
  });

  test("asked for with the same press of the button, it doesn't start again", async () => {
    const once = "one-press-only";
    const { run } = await start("Look", once);
    core.stop(run);
    core.deleteRun(run);
    assert.equal(core.ask(team, "Look", once).id, run);
    assert.equal(core.next(a).status, "nothing");
  });

  test("not while it goes on", async () => {
    const { run } = await start();
    refused(/still going on\. Open it and stop it first/, () => core.deleteRun(run));
    core.stop(run);
    core.deleteRun(run);
    assert.equal(core.runPage(run), null);
  });

  test("not while a change may have been made and nobody knows, and the same change still counts as made after that", async () => {
    const w = await done([want()]);
    const id = Number(home.sql("SELECT id FROM actions")[0].id);
    core.decideChange(id, { do: "approve" });
    assert.equal(core.startChange(a, id, "none").status, "go");
    core.stop(w.run);
    refused(/being made right now/, () => core.deleteRun(w.run));
    core.endChange(a, { change: id, how: "unsure", said: "" });
    refused(/say whether it happened/, () => core.deleteRun(w.run));
    core.decideChange(id, { do: "not" });
    core.deleteRun(w.run);
    assert.ok(!stored().includes(SECRET));
    // The computer hears after all that it was made.
    assert.equal(core.endChange(a, { change: id, how: "done", said: `It said ${SECRET}` }).status, "saved");
    assert.ok(!stored().includes(SECRET));
    core = home.reopen();
    await done([want()]);
    const [need] = core.overview().needs;
    assert.match(need.kind === "change" ? need.change.same : "", /exactly the same was already made before/);
  });

  test("rules and notes the team kept stay, a suggestion nobody answered goes", async () => {
    const w = await done(undefined, { notes: [{ title: "Opening hours", text: "Closed on Monday" }] });
    core.edit("teach", { team, run: w.run, text: "Always answer in German" });
    home.sql("INSERT INTO rules (team_id, id, text, source, status, made_at, run_id) VALUES (?, 99, ?, 'agent', 'asked', 1, ?)", team, `Maybe ${SECRET}`, w.run);
    core.deleteRun(w.run);
    const t = core.teamPage(team)!;
    assert.deepEqual([t.rules.map((r) => [r.text, r.from]), t.asked.length], [[["Always answer in German", null]], 0]);
    assert.ok(stored().includes("Closed on Monday"));
    assert.ok(!stored().includes(SECRET));
  });

  test("what was read from Google goes with its key, and so does work whose key is lost", async () => {
    tick([MAIL], []);
    const w = await done();
    assert.equal(home.keys.size, 1);
    await call("deleteRun", () => core.deleteRun(w.run));
    assert.deepEqual([home.keys.size, core.runPage(w.run)], [0, null]);
    const lost = await done();
    home.keys.clear();
    core = home.reopen();
    await call("deleteRun", () => core.deleteRun(lost.run));
    assert.equal(core.runPage(lost.run), null);
  });

  test("what started it stays known, but not what came with it, and pages don't lead to it any more", async () => {
    const { key } = core.edit("save-start", { team: 1, request: "Answer it", perDay: 10 }) as { key: string };
    core.next(a, true, [], undefined, { knows: ["events"] });
    const send = () => handle(new Request(`https://home.example.test/start/${key}`, { method: "POST", headers: { "Content-Type": "application/json", "Webhook-Id": "one" }, body: JSON.stringify({ about: SECRET }) }), { password: PASSWORD, now: () => home.clock.now }, plainHome(home));
    assert.equal((await send()).status, 202);
    const [{ id }] = core.overview().runs;
    assert.equal(core.teamPage(1)!.starts[0].last!.run, id);
    core.stop(id);
    core.deleteRun(id);
    assert.ok(!stored().includes(SECRET));
    assert.equal(core.teamPage(1)!.starts[0].last, null);
    assert.equal((await send()).status, 200, "the same event is known");
    assert.equal(core.overview().runs.length, 0);
  });

  test("a file of the home doesn't bring it back", async () => {
    const w = await done(), kept = await done();
    core.deleteRun(w.run);
    const parts = [];
    let at: string | null = null, head: Record<string, unknown> = {};
    do {
      const r = core.saveHome(at ?? undefined);
      head = r.head ?? head;
      if (r.part) parts.push(r.part);
      at = r.next;
    } while (at);
    const other = testHome().core;
    other.restore({ do: "start", head, parts: parts.length });
    for (const [n, part] of parts.entries()) other.restore({ do: "part", id: head.id, n, part });
    assert.equal(other.restore({ do: "end", id: head.id }).restored!.work, 1);
    assert.deepEqual([other.runPage(w.run), other.overview().runs.map((r) => r.id)], [null, [kept.run]]);
  });

  test("only a signed-in page can do it, and no other website", async () => {
    const w = await done(), at = "https://home.example.test", h = plainHome(home);
    const send = (method: string, path: string, headers: Record<string, string>, body?: string) => handle(new Request(at + path, { method, headers, body }), { password: PASSWORD, now: () => home.clock.now }, h);
    const same = { "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
    const path = `/api/runs/${w.run}/delete`;
    assert.equal((await send("POST", path, same, "{}")).status, 401);
    const me = { Cookie: (await send("POST", "/sign-in", { ...same, "Content-Type": "application/x-www-form-urlencoded" }, `password=${PASSWORD}`)).headers.get("Set-Cookie")!.split(";")[0] };
    assert.equal((await send("POST", path, { ...same, ...me, "Sec-Fetch-Site": "cross-site" }, "{}")).status, 403);
    assert.equal((await send("GET", path, me)).status, 404);
    assert.ok(core.runPage(w.run));
    assert.equal((await send("POST", path, { ...same, ...me }, "{}")).status, 200);
    assert.equal((await send("GET", `/api/runs/${w.run}`, me)).status, 404);
    for (let i = 0; i < FIVE + 1; i++) core.ask(team, `Number ${i}`, `page-by-page-${i}`);
    const page = async (query: string) => (await (await send("GET", `/api/overview${query}`, me)).json()) as Overview;
    assert.deepEqual([(await page("")).runs.length, (await page("?work=2")).runs.map((r) => r.request)], [FIVE, ["Number 0"]]);
    for (const odd of ["?work=-1", "?work=x", "?work=1.5", "?work=0"]) assert.equal((await page(odd)).work.page, 1, odd);
    assert.deepEqual((await page("?work=999999999")).runs.map((r) => r.request), ["Number 0"], "the last page there is");
    // The user chooses how many are on a page. Anything else counts as the usual number.
    assert.deepEqual([(await page("?show=10")).runs.length, (await page("?show=10")).work.pages], [FIVE + 1, 1]);
    for (const odd of ["?show=1000000", "?show=0", "?show=x", "?show=-5"]) assert.equal((await page(odd)).runs.length, FIVE, odd);
  });
});

test("the list of work comes a page at a time, the newest first", () => {
  const ids = Array.from({ length: FIVE * 2 + 3 }, (_, i) => core.ask(team, `Number ${i}`, `number-${i}`.padEnd(12, "x")).id).toReversed();
  const page = (n: number) => { const o = core.overview([], n); return [o.runs.map((r) => r.id), o.work.page, o.work.pages, o.work.open]; };
  assert.deepEqual(page(1), [ids.slice(0, FIVE), 1, 3, ids.length]);
  assert.deepEqual(page(2), [ids.slice(FIVE, FIVE * 2), 2, 3, ids.length]);
  assert.deepEqual(page(3), [ids.slice(FIVE * 2), 3, 3, ids.length]);
  // One is gone from the first page, so the next one moves up.
  core.stop(ids[0]);
  core.deleteRun(ids[0]);
  assert.deepEqual(page(1), [ids.slice(1, FIVE + 1), 1, 3, ids.length - 1]);
  // The last page is empty now, so the one before is shown. New work is counted too.
  for (const id of ids.slice(1, 4)) { core.stop(id); core.deleteRun(id); }
  assert.deepEqual(page(3).slice(1), [2, 2, ids.length - 4]);
  core.ask(team, "One more", "one-more-work");
  core.ask(team, "And another", "another-work");
  assert.deepEqual(page(3).slice(1), [3, 3, ids.length - 2]);
});
