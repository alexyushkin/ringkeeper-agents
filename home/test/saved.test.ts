// A whole home saved as a file and restored into a new one: teams, work and history arrive, keys and what was read from
// Google don't, and nothing that was open is done a second time. Everything here is made up.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, describe, test } from "node:test";
import { handle } from "../src/app.ts";
import type { Core, Restored } from "../src/core.ts";
import { DATA, SAVED } from "../src/saved.ts";
import type { SavedPart } from "../src/saved.ts";
import { Problem } from "../src/shared/check.ts";
import type { Job, Proposal } from "../src/shared/types.ts";
import { PASSWORD, plainHome } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const LIST = "airtable__list_orders", UPDATE = "airtable__update_order", MAIL = "mail__search_threads", INBOX = "FROM-THE-INBOX";
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString("base64");
interface File { head: Record<string, unknown>; parts: SavedPart[] }
let home: TestHome, core: Core, team: number, client: number, a: number;

const pair = (c: Core, name: string) => {
  c.addPairing(name);
  return c.pair(name, `hash-of-a-key-${name}`, name, ["Claude"])!.id;
};
const reach = (c: Core, helper: number, which: number) => c.linksFrom(helper, { links: [{ client: which, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [
  { name: LIST, from: "Airtable", about: "Lists." }, { name: UPDATE, from: "Airtable", about: "Changes.", changes: true }, { name: MAIL, from: "Gmail", about: "Searches.", google: true }] }] });
const tick = (name: string, tools: string[], asks: string[]) => {
  const x = core.teamPage(team)!.agents.find((y) => y.name === name)!;
  core.edit("save-tools", { team, agent: x.id, before: { tools: x.tools, asks: x.asks }, tools, asks });
};
beforeEach(() => {
  home = testHome();
  core = home.core;
  team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
  client = core.teamPage(team)!.client.id;
  a = pair(core, "Laptop A");
  reach(core, a, client);
  tick("Mia", [LIST], [UPDATE]);
});

const call = <T>(name: string, fn: () => T, h = home) => h.ring().call(h.core, name, fn);
const take = async (c = core, helper = a, h = home): Promise<Job> => {
  const got = await call("next", () => c.next(helper, false, []), h);
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const save = (j: Job, n: number, text = `Text ${n}`, changes?: Proposal[]) => call("save", () => core.save(a, { ...stamp(j), n, item: { title: `Result ${n}`, text, points: [], sources: [], decisions: [], questions: [] }, ...(changes ? { changes } : {}) }));
let asked = 0;
/** One job with this many results, given out and taken. */
const work = async (items: number, request = "Look at the orders") => {
  const run = core.ask(team, request, `saved-${++asked}`.padEnd(12, "x")).id;
  const lead = await take();
  await call("finish", () => core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs: [{ member: "Mia", title: "The orders", instructions: "I", items }] } }));
  return { run, job: await take() };
};
const answer = async (text = "All done.") => { const j = await take(); await call("finish", () => core.finish(a, { ...stamp(j), move: { do: "answer", text } })); };

const saved = (c = core): File => {
  const parts: SavedPart[] = [];
  let head = {}, at: string | null = null;
  do {
    const r = c.saveHome(at ?? undefined);
    head = r.head ?? head;
    if (r.part) parts.push(r.part);
    at = r.next;
  } while (at);
  // As it is on the disk.
  return JSON.parse(JSON.stringify({ head, parts })) as File;
};
const id = (f: File) => f.head.id;
const start = (c: Core, f: File) => c.restore({ do: "start", head: f.head, parts: f.parts.length });
const part = (c: Core, f: File, n: number) => c.restore({ do: "part", id: id(f), n, part: f.parts[n] });
const restore = (f: File, into = testHome()): TestHome & { did: Restored } => {
  let { next } = start(into.core, f);
  while (next < f.parts.length) next = part(into.core, f, next).next;
  return { ...into, did: into.core.restore({ do: "end", id: id(f) }).restored! };
};
const rows = (f: File, table: string) => f.parts.filter((p) => p.table === table).flatMap((p) => p.rows.map((r) => Object.fromEntries(p.columns.map((c, i) => [c, r[i]]))));

describe("what is in the file", () => {
  test("every table and column of the home was decided on: in the file, or left out on purpose", () => {
    const out: Record<string, string[] | "all"> = {
      settings: "all", links: "all", phones: "all", alerts: "all", apps: "all", given: "all", suggestions: "all", agent_saves: "all", helpers: ["status", "code_hash", "code_until", "key_hash", "ais", "paired_at", "seen_at", "resting_until", "trouble", "rests", "knows", "models"],
      google: ["key", "lost_at", "away_at", "dropped"], actions: ["mark"], schedules: ["next_at"], starts: ["key_hash", "paused"], projects: ["paused", "why"],
    };
    for (const { name } of home.sql("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
      const left = out[String(name)];
      if (left === "all") { assert.ok(!SAVED.some((s) => s.table === name), String(name)); continue; }
      const place = SAVED.find((s) => s.table === name);
      assert.ok(place, `nobody decided about the table ${name}`);
      const all = home.sql(`SELECT name FROM pragma_table_info('${name}')`).map((c) => String(c.name));
      assert.deepEqual([...place.key, ...place.rest, ...(left ?? [])].toSorted(), all.toSorted(), String(name));
      assert.deepEqual(home.sql(`SELECT name FROM pragma_table_info('${name}') WHERE pk > 0 ORDER BY pk`).map((c) => c.name), place.key, String(name));
    }
  });

  test("no key, no phone, no computer's sign-in, and nothing that was read from Google", async () => {
    core.alertsKey({ public: "made-up-public", private: { d: "MADE-UP-ALERT-KEY" } });
    home.sql("INSERT INTO phones (name, address, key, auth, added_at) VALUES ('Phone', 'https://push.example/MADE-UP-ADDRESS', 'MADE-UP-PHONE-KEY', 'MADE-UP-AUTH', 1)");
    const before = await work(1);
    await save(before.job, 1, "ORDINARY-RESULT");
    core.finish(a, { ...stamp(before.job) });
    await answer();
    tick("Mia", [LIST, MAIL], [UPDATE]);
    const { run, job } = await work(1);
    await save(job, 1, INBOX, [{ tool: UPDATE, input: { order: INBOX }, why: INBOX, look: { tool: LIST, input: { order: INBOX } } }]);
    const keys = [...home.keys].flat();
    assert.equal(keys.length, 2);

    const text = JSON.stringify(saved());
    assert.ok(text.includes("ORDINARY-RESULT"));
    for (const word of ["hash-of-a-key", "MADE-UP", INBOX, "\\u0001", ...keys, String(home.sql("SELECT value FROM settings WHERE key = 'salt'")[0].value)]) assert.ok(!text.includes(word), word);
    // The home itself still has it.
    assert.match(JSON.stringify(await call("runPage", () => core.runPage(run))), new RegExp(INBOX));
    const there = restore(saved());
    assert.equal(there.did.google, 1);
    const page = there.core.runPage(run)!;
    assert.equal(page.google?.gone, true);
    assert.match(page.jobs.flatMap((j) => j.done)[0].text, /^Deleted, together with what this work read from Google/);
  });
});

describe("a restored home", () => {
  test("its private links don't work until they are made anew, and what waited in line is gone", async () => {
    const { key } = core.edit("save-start", { team, request: "Answer it", perDay: 5 });
    const hash = createHash("sha256").update(key!).digest("hex");
    assert.equal(core.arrive(hash, { same: "one" }, "EVENT-ONE"), "taken");
    assert.equal(core.arrive(hash, { same: "two" }, "EVENT-TWO"), "taken");
    const run = core.overview().runs[0].id;
    const next = core.edit("add-team", { name: "Next one", client }).id;
    core.edit("save-start", { team: next, request: "Go on", perDay: 5, after: team, handOver: true });
    const f = saved();
    assert.ok(!JSON.stringify(f).includes(hash));
    const there = restore(f);
    assert.deepEqual([there.did.starts, there.did.after], [1, 1]);
    const [after] = there.core.teamPage(next)!.starts;
    assert.deepEqual([after.after!.id, after.handOver, after.paused], [team, true, true]);
    assert.equal(there.core.runPage(run)!.event!.details, "EVENT-ONE");
    const [s] = there.core.teamPage(team)!.starts;
    assert.deepEqual([s.request, s.perDay, s.paused, s.hasLink, s.waiting, s.last!.run], ["Answer it", 5, true, false, 0, run]);
    assert.equal(there.core.arrive(hash, { same: "three" }, "x"), "unknown");
  });

  test("a file from before there were private links is still read", () => {
    const f = saved();
    const old = { head: { ...f.head, data: 7 }, parts: f.parts.filter((p) => p.table !== "starts" && p.table !== "arrivals") } as File;
    assert.equal(restore(old).did.teams, restore(f).did.teams);
  });

  test("has the teams, the rules, the notes, the work, the results and the history", async () => {
    core.edit("save-rule", { team, text: "Prices in euros." });
    const note = core.edit("save-document", { team, kind: "note", title: "Opening hours", text: "From 7, Ünïcödé too" }).id;
    core.edit("save-document", { team, kind: "picture", title: "The shop", text: "A door", picture: jpeg });
    core.edit("save-schedule", { team, request: "Look every day", every: "day", time: "07:00", tz: "Europe/Berlin" });
    const { run, job } = await work(2);
    await save(job, 1);
    await save(job, 2);
    core.finish(a, { ...stamp(job) });
    await answer("Two orders are open.");

    const there = restore(saved());
    assert.deepEqual([there.did.teams, there.did.work, there.did.stopped, there.did.schedules, there.did.google], [2, 1, 0, 1, 0]);
    const clean = (c: Core) => {
      const t = c.teamPage(team)!;
      return { ...t, ais: t.ais.map((x) => ({ ...x, connected: false })), links: [], offers: [], computers: [], connections: [], schedules: t.schedules.map((s) => ({ ...s, nextAt: null, paused: true })) };
    };
    assert.equal(JSON.stringify(clean(there.core)), JSON.stringify(clean(core)));
    assert.deepEqual(there.core.runPage(run), core.runPage(run));
    assert.deepEqual(there.core.documentPage(team, note), core.documentPage(team, note));
    // What is saved from there is the same again.
    const again = saved(there.core);
    for (const { table } of SAVED) if (table !== "events") assert.deepEqual(rows(again, table), rows(saved(), table), table);
    // The schedule doesn't start anything.
    there.clock.now += 3 * 86_400_000;
    there.core.tick();
    assert.equal(there.core.overview().runs.length, 1);
    assert.equal(there.core.teamPage(team)!.schedules[0].nextAt, null);
  });

  test("knows no computer. A new one is added, and the old key doesn't open it", async () => {
    const f = saved();
    assert.deepEqual(rows(f, "helpers"), [{ id: a, name: "Laptop A" }]);
    const there = restore(f);
    assert.deepEqual(there.core.overview().helpers, []);
    assert.equal(there.core.helperByKey("hash-of-a-key-Laptop A"), null);
    const b = pair(there.core, "Laptop B");
    assert.notEqual(b, a);
    reach(there.core, b, client);
    there.core.ask(team, "Go on", "after-restore-1");
    assert.equal((await take(there.core, b, there)).kind, "lead");
  });

  test("keeps an agent to its computers, also when none of them is there any more", async () => {
    core.edit("save-tie", { team, agent: core.teamPage(team)!.agents[0].id, before: null, only: true, helpers: [a] });
    const there = restore(saved());
    assert.equal(there.did.tied, 1);
    const b = pair(there.core, "Laptop B");
    there.core.ask(team, "Go on", "after-restore-3");
    assert.equal((await call("next", () => there.core.next(b, false, []), there)).status, "nothing");
    assert.match(there.core.overview([b]).runs[0].waitingFor, /tied to a computer that was removed. Choose another one/);
  });

  test("stops what was open, and keeps what was finished", async () => {
    const { run, job } = await work(3);
    await save(job, 1);
    const there = restore(saved());
    assert.equal(there.did.stopped, 1);
    const page = there.core.runPage(run)!;
    assert.deepEqual([page.status, page.jobs.map((j) => j.status)], ["stopped", ["done", "stopped"]]);
    assert.match(page.note, /still open when the home was saved.*1 of 3 results are finished/s);
    assert.equal(page.jobs[1].done.length, 1);
    const b = pair(there.core, "Laptop B");
    assert.equal((await call("next", () => there.core.next(b, false, []), there)).status, "nothing");
    // The home it came from goes on as before.
    assert.equal(core.runPage(run)!.status, "working");
  });

  const change = (n: number): Proposal => ({ tool: UPDATE, input: { order: n }, why: "The bakery asked." });
  const asks = async () => {
    const { run, job } = await work(3);
    for (const n of [1, 2, 3]) await save(job, n, `Text ${n}`, [change(n)]);
    core.finish(a, { ...stamp(job) });
    const ids = core.overview().needs.map((x) => (x.kind === "change" ? x.change.id : 0));
    assert.equal(ids.length, 3);
    return { run, ids };
  };

  test("makes no change that was approved or asked for before, and still looks after one that may have been made", async () => {
    const { run, ids } = await asks();
    core.decideChange(ids[0], { do: "approve" });
    core.decideChange(ids[1], { do: "approve" });
    core.startChange(a, ids[1]);
    const there = restore(saved());
    const b = pair(there.core, "Laptop B");
    reach(there.core, b, client);
    const got = await call("next", () => there.core.next(b, false, [], undefined, { changes: true }), there);
    assert.equal(got.status, "nothing");
    assert.equal(there.core.startChange(b, ids[0]).status, "moved");
    const shown = () => there.core.runPage(run)!.jobs[1].done.flatMap((d) => d.asks).map((c) => [c.id, c.state]);
    assert.deepEqual(shown(), [[ids[0], "dropped"], [ids[1], "started"]]);
    assert.equal(there.sql("SELECT status FROM actions WHERE id = ?", ids[2])[0].status, "dropped");
    assert.match(JSON.stringify(there.core.runPage(run)), /You approved it, and it wasn't made yet when the home was saved/);
    there.clock.now += 3_600_000;
    there.core.tick();
    assert.deepEqual(shown()[1], [ids[1], "unsure"]);
    // The same change again is held back until somebody looked.
    const second = there.core.ask(team, "Once more", "after-restore-2").id;
    const lead = await take(there.core, b, there);
    there.core.finish(b, { ...stamp(lead), move: { do: "give_work", jobs: [{ member: "Mia", title: "Again", instructions: "I", items: 1 }] } });
    const j = await take(there.core, b, there);
    there.core.save(b, { ...stamp(j), n: 1, item: { title: "T", text: "T", points: [], sources: [], decisions: [], questions: [] }, changes: [change(2), change(8)] });
    there.core.finish(b, { ...stamp(j) });
    // Only the same one: another order can be approved.
    assert.deepEqual(there.core.overview().needs.filter((x) => x.run === second).map((x) => x.kind === "change" && [x.change.details.order, x.change.locked]), [[2, true], [8, false]]);
  });

  test("work that goes on here doesn't bring back a change the other home may have made since", async () => {
    const { run, ids } = await asks();
    core.decideChange(ids[0], { do: "approve" });
    const there = restore(saved());
    there.core.carryOn(run);
    assert.deepEqual(ids.map((x) => there.sql("SELECT status, note FROM actions WHERE id = ?", x)[0]).map((x) => [x.status, /^(You approved it, and it|It) wasn't made yet when the home was saved/.test(String(x.note))]), [["dropped", true], ["dropped", true], ["dropped", true]]);
    assert.deepEqual([there.core.overview().needs, there.core.runPage(run)!.jobs[1].status, there.core.runPage(run)!.jobs[1].done.length], [[], "done", 3]);
  });

  test("holds back a change that could be the same as one whose details are gone with Google", async () => {
    tick("Mia", [LIST, MAIL], [UPDATE]);
    const { ids } = await asks();
    await call("decideChange", () => core.decideChange(ids[0], { do: "approve" }));
    await call("startChange", () => core.startChange(a, ids[0]));
    const there = restore(saved());
    assert.deepEqual(there.sql("SELECT details, mark FROM actions WHERE id = ?", ids[0]), [{ details: "{}", mark: "" }].map((x) => Object.assign(Object.create(null), x)));
    there.sql("INSERT INTO actions (run_id, task_id, n, client_id, tool, source, details, why, status, asked_at, mark) SELECT run_id, task_id, n, client_id, tool, source, '{\"order\":9}', 'w', 'asked', 1, 'other' FROM actions WHERE id = ?", ids[0]);
    const need = there.core.overview().needs.find((x) => x.kind === "change" && x.change.state === "asked")!;
    assert.ok(need.kind === "change" && need.change.locked);
  });
});

describe("while it is restored", () => {
  test("it can stop at any part and go on later, a part that comes twice changes nothing, and until the end the home does nothing", async () => {
    const { job } = await work(1);
    await save(job, 1);
    const f = saved(), there = testHome();
    start(there.core, f);
    part(there.core, f, 0);
    assert.deepEqual(part(there.core, f, 0), { next: 1 });
    assert.throws(() => part(there.core, f, 3), Problem);
    assert.throws(() => there.core.restore({ do: "end", id: id(f) }), /Not all of the file/);
    assert.deepEqual(there.core.overview().restoring, { done: 1, parts: f.parts.length, savedAt: f.head.savedAt });
    assert.equal(there.core.nextWake(), null);
    there.clock.now += 40 * 86_400_000;
    there.core.tick();
    for (const name of ["ask", "addPairing", "pair", "next", "edit", "runPage", "saveHome"]) await assert.rejects(call(name, () => null, there), /being restored/, name);
    // After an update of the home, or on another day.
    const later = there.reopen();
    assert.deepEqual(start(later, f), { next: 1 });
    assert.throws(() => later.restore({ do: "start", head: { ...f.head, id: "0123456789abcdef" }, parts: f.parts.length }), /another file/);
    for (let n = 1; n < f.parts.length; n++) part(later, f, n);
    assert.equal(later.restore({ do: "end", id: id(f) }).restored!.work, 1);
    assert.equal(later.overview().restoring, null);
    assert.throws(() => part(later, f, 0), /finished or stopped already/);
  });

  test("what came with one request goes along with its work, and not without it", () => {
    const run = core.ask(team, "Read it", "with-a-file-1", false, undefined, [{ kind: "file", title: "offer.pdf", text: "The offer" }, { kind: "picture", title: "p.jpg", picture: jpeg }]).id;
    core.stop(run);
    const f = saved(), here = restore(f);
    assert.deepEqual(here.core.runPage(run)!.files.map((x) => x.title), ["offer.pdf", "p.jpg"]);
    // As if the work had begun while the file was being saved: the file has its files, and not the work.
    const without = { ...f, parts: f.parts.map((p) => p.table === "runs" ? { ...p, rows: p.rows.filter((r) => r[p.columns.indexOf("id")] !== run) } : p) };
    const there = restore(without), left = (t: string) => there.sql(`SELECT * FROM ${t}`);
    assert.doesNotMatch(JSON.stringify(left("documents")), /The offer/);
    assert.equal(left("pictures").length, rows(f, "pictures").length - 1);
    assert.equal(left("documents").length, rows(f, "documents").length - 2);
  });

  test("stopping leaves an empty home that works", () => {
    const f = saved(), there = testHome();
    start(there.core, f);
    for (let n = 0; n < f.parts.length; n++) part(there.core, f, n);
    there.core.restore({ do: "stop" });
    assert.deepEqual(there.core.overview().teams.map((t) => t.name), ["First team"]);
    assert.ok(there.core.ask(there.core.overview().teams[0].id, "Hello", "after-a-stop-1").id);
  });

  test("a home with work or with computers isn't replaced", async () => {
    const f = saved();
    assert.throws(() => start(core, f), /Remove the computers from this home first/);
    core.ask(team, "Something", "not-replaced-1");
    core.removeHelper(a);
    assert.throws(() => start(core, f), /already has work in it/);
    assert.equal(core.overview().teams.length, 2);
  });

  test("a home without a place for the user's own work is saved and restored like any other", () => {
    core.edit("remove-client", { id: 1 });
    assert.deepEqual(restore(saved()).core.overview().clients.map((c) => [c.name, c.own]), [["Harbor Bakery", false]]);
  });

  test("a file that is damaged, changed or something else is refused, and changes nothing", () => {
    const f = saved(), there = testHome();
    for (const head of [null, {}, { ...f.head, "ringkeeper-agents": "team" }, { ...f.head, id: "x" }]) assert.throws(() => there.core.restore({ do: "start", head, parts: 3 }), /isn't a file of a saved home/);
    for (const newer of [{ version: 2 }, { data: DATA + 1 }]) assert.throws(() => there.core.restore({ do: "start", head: { ...f.head, ...newer }, parts: 3 }), /newer version/);
    assert.equal(there.core.overview().teams.length, 1);
    start(there.core, f);
    const teams = f.parts.find((p) => p.table === "teams")!, at = teams.columns.indexOf("limits");
    const bad: unknown[] = [null, { ...teams, table: "settings" }, { ...teams, table: "sqlite_master" }, { ...teams, columns: [...teams.columns, "x) VALUES (1); --"], rows: teams.rows.map((r) => [...r, 1]) }, { ...teams, columns: [...teams.columns, "unknown"], rows: teams.rows.map((r) => [...r, 1]) }, { ...teams, columns: teams.columns.slice(1), rows: teams.rows.map((r) => r.slice(1)) },
      { ...teams, rows: teams.rows.map((r) => r.with(at, "{broken")) }, { ...teams, rows: teams.rows.map((r) => r.with(at, null)) }, { ...teams, rows: teams.rows.map((r) => r.slice(1)) }, { ...teams, rows: [["\u0001G1:AAAA", 1, "x", "{}", 0]] }, { ...teams, rows: [[{}, 1, "x", "{}", 0]] }];
    for (const p of bad) assert.throws(() => there.core.restore({ do: "part", id: id(f), n: 0, part: p }), /damaged or was changed/, JSON.stringify(p)?.slice(0, 200));
    assert.equal(there.core.overview().restoring!.done, 0);
    // What the file says about computers, schedules and keys isn't believed.
    there.core.restore({ do: "stop" });
    const sly = structuredClone(f);
    const helpers = sly.parts.find((p) => p.table === "helpers")!;
    helpers.columns.push("status");
    for (const r of helpers.rows) r.push("paired");
    start(there.core, sly);
    assert.throws(() => { for (let n = 0; n < sly.parts.length; n++) part(there.core, sly, n); }, /damaged or was changed/);
  });

  test("a file can't bring an approval or open work along, whatever somebody wrote into it", async () => {
    const { run, job } = await work(1);
    await save(job, 1, "Text", [{ tool: UPDATE, input: { order: 1 }, why: "W" }]);
    core.finish(a, { ...stamp(job) });
    const need = core.overview().needs[0];
    assert.ok(need.kind === "change");
    core.decideChange(need.change.id, { do: "decline" });
    await answer();
    const f = saved(), set = (table: string, column: string, to: string) => { for (const p of f.parts) if (p.table === table) for (const r of p.rows) r[p.columns.indexOf(column)] = to; };
    set("actions", "status", "approved");
    set("tasks", "status", "waiting");
    const there = restore(f), b = pair(there.core, "Laptop B");
    reach(there.core, b, client);
    assert.equal(there.core.runPage(run)!.status, "done");
    assert.equal((await call("next", () => there.core.next(b, false, [], undefined, { changes: true }), there)).status, "nothing");
    assert.equal(there.core.startChange(b, need.change.id).status, "moved");
    assert.equal(there.sql("SELECT status FROM actions")[0].status, "dropped");
  });

  test("time that passes in the middle of it changes nothing", async () => {
    const { run, job } = await work(2);
    await save(job, 1);
    const f = saved(), there = testHome();
    start(there.core, f);
    for (let n = 0; n < f.parts.length; n++) part(there.core, f, n);
    there.clock.now += 40 * 86_400_000;
    await call("tick", () => there.core.tick(), there);
    assert.deepEqual(there.sql("SELECT status FROM runs").map((r) => r.status), ["working"]);
    there.core.restore({ do: "end", id: id(f) });
    assert.match(there.core.runPage(run)!.note, /still open when the home was saved/);
  });

  test("a file saved while work went on leaves out what isn't whole", async () => {
    const { run, job } = await work(1);
    // The table with the work is read, and then more work begins and this one goes on.
    const first = core.saveHome(), second = core.saveHome(first.next);
    const f: File = { head: first.head!, parts: [first.part!, second.part!] };
    assert.equal(second.part!.table, "tasks");
    await save(job, 1, "SAVED-MEANWHILE");
    core.finish(a, { ...stamp(job) });
    const later = core.ask(team, "Began later", "began-later-1").id;
    core.edit("add-team", { name: "Made later", newClient: "Pixel Pottery" });
    for (let at = second.next; at;) { 
      const r = core.saveHome(at);
      if (r.part) f.parts.push(r.part);
      at = r.next;
    }
    // A team without its agents would stop every page. It can't come from a home, only from a changed file.
    f.parts.find((p) => p.table === "teams")!.rows.push(f.parts.find((p) => p.table === "teams")!.rows[0].with(0, 99));
    assert.ok(rows(f, "tasks").some((t) => t.run_id === later));
    const there = restore(f);
    assert.deepEqual(there.sql("SELECT DISTINCT run_id FROM tasks").map((r) => r.run_id), [run]);
    assert.equal(there.core.runPage(later), null);
    assert.match(JSON.stringify(there.core.runPage(run)), /SAVED-MEANWHILE/);
    assert.deepEqual(there.core.overview().teams.map((t) => t.name), ["First team", "Orders", "Made later"]);
    for (const t of there.core.overview().teams) assert.ok(there.core.teamPage(t.id));
  });
});

test("a big home goes in parts, each far below what one request may carry", () => {
  const text = "Ein Wört, ".repeat(9_900);
  for (let i = 0; i < 12; i++) core.edit("save-document", { team, kind: "file", title: `prices-${i}.txt`, text });
  for (let i = 1; i <= 450; i++) home.sql("INSERT INTO events (run_id, n, at, text) VALUES (0, ?, 1, 'x')", 100 + i);
  const f = saved();
  assert.ok(f.parts.every((p) => Buffer.byteLength(JSON.stringify(p)) < 410_000));
  assert.equal(rows(f, "documents").length, 12);
  assert.equal(rows(f, "events").filter((e) => e.text === "x").length, 450);
  assert.equal(restore(f).core.teamPage(team)!.documents.length, 12);
});

test("only somebody who is signed in, on the home's own page, can save or restore", async () => {
  const ask = (path: string, headers: Record<string, string>, body: unknown = {}) => handle(new Request(`https://home.example/api/home/${path}`, { method: "POST", headers, body: JSON.stringify(body) }), { password: PASSWORD, now: () => home.clock.now }, plainHome(home));
  const signedIn = await handle(new Request("https://home.example/sign-in", { method: "POST", headers: { Origin: "https://home.example" }, body: new URLSearchParams({ password: PASSWORD }) }), { password: PASSWORD, now: () => home.clock.now }, plainHome(home));
  const Cookie = signedIn.headers.get("Set-Cookie")!.split(";")[0], Origin = "https://home.example";
  for (const path of ["save", "restore"]) {
    assert.equal((await ask(path, { Origin })).status, 401);
    assert.equal((await ask(path, { Cookie, Origin: "https://elsewhere.example" })).status, 403);
  }
  const r = await (await ask("save", { Cookie, Origin })).json() as { head: object; part: object; next: string };
  assert.ok(r.head && r.next);
  assert.equal((await ask("save", { Cookie, Origin }, { at: "[99]" })).status, 400);
  // One big result alone makes a part that other requests couldn't be.
  assert.match(((await (await ask("restore", { Cookie, Origin }, { do: "part", part: "x".repeat(2_000_000) })).json()) as { problem: string }).problem, /finished or stopped already/);
});
