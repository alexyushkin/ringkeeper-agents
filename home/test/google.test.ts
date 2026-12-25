// What a work read from Google, and everything written in it since: locked, gone after 30 days or when Google is
// disconnected, and unreadable in an old copy of the storage. The tools, the texts and the keys here are made up.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core, RunPage } from "../src/core.ts";
import { GOOGLE_KEEP, GOOGLE_LOST, KEY_AWAY } from "../src/google.ts";
import type { KeyStore } from "../src/google.ts";
import { Problem } from "../src/shared/check.ts";
import type { GivenJob, Item, Job, NextAnswer, Proposal, ToolLink, Verdict } from "../src/shared/types.ts";
import { backToVersion4, testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const MAIL = "mail__search_threads", LIST = "airtable__list_orders", UPDATE = "airtable__update_order";
/** In every text that comes after something was read from Google. */
const SECRET = "FROM-THE-INBOX";

let home: TestHome;
let core: Core;
let team: number;
let client: number;
let a: number;
let run: number;
const setUp = (reviewer = false) => {
  home = testHome(undefined, reviewer);
  core = home.core;
  team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery", reviewer }).id;
  client = core.teamPage(team)!.client.id;
  a = pair("Laptop A");
  reach(a);
  tick([MAIL, LIST], [UPDATE]);
};
beforeEach(() => setUp());

const pair = (name: string) => {
  core.addPairing(name);
  return core.pair(name, `key-${name}`, name, ["Claude"])!.id;
};
const tools = (google = true): ToolLink["tools"] => [{ name: LIST, from: "Airtable", about: "Lists." }, { name: UPDATE, from: "Airtable", about: "Changes.", changes: true }, ...(google ? [{ name: MAIL, from: "Gmail", about: "Searches.", google: true as const }] : [])];
const linkOf = (more: Partial<ToolLink> = {}): ToolLink => ({ client, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: tools(), ...more });
const reach = (helper: number, more?: Partial<ToolLink>) => core.linksFrom(helper, { links: [linkOf(more)] });
const tick = (looks: string[], asks: string[], name = "Mia") => {
  const x = core.teamPage(team)!.agents.find((y) => y.name === name)!;
  core.edit("save-tools", { team, agent: x.id, before: { tools: x.tools, asks: x.asks }, tools: looks, asks });
};
/** As home.ts does it: with the keys fetched, made and destroyed around the call. */
const call = <T>(name: string, fn: () => T) => home.ring().call(core, name, fn);
const next = (helper = a, changes = false) => call("next", (): NextAnswer => core.next(helper, false, [], undefined, { changes }));
const take = async (helper = a): Promise<Job> => {
  const got = await next(helper);
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const item = (text: string, more: Partial<Item> = {}): Item => ({ title: `Title ${text}`, text, points: [], sources: [], decisions: [], questions: [], ...more });
const save = (j: Job, n: number, text = `${SECRET} ${n}`, more: { changes?: Proposal[]; notes?: Item["notes"] } = {}) =>
  core.save(a, { ...stamp(j), n, item: item(text, more.notes ? { notes: more.notes } : {}), ...(more.changes ? { changes: more.changes } : {}) });
const finish = (j: Job, more = {}) => assert.equal(core.finish(a, { ...stamp(j), ...more }).status, "saved");
const give = (j: Job, ...jobs: Partial<GivenJob>[]) => finish(j, { move: { do: "give_work", jobs: jobs.map((x, i) => ({ member: "Mia", title: `Job ${i + 1}`, instructions: "I", items: 1, ...x })) } });
let asked = 0;
const ask = async (...jobs: Partial<GivenJob>[]) => {
  run = core.ask(team, "Sort the inbox", `google-${++asked}`.padEnd(12, "x")).id;
  give(await take(), ...(jobs.length ? jobs : [{}]));
};
const page = (...online: number[]): RunPage => core.runPage(run, online)!;
/** Everything in the storage, just as it is kept. */
const stored = () => JSON.stringify(home.sql("SELECT name FROM sqlite_master WHERE type = 'table'").map(({ name }) => [name, home.sql(`SELECT * FROM "${name}"`)]));
/** The timer goes off at the time the home asked for. */
const pass = async (ms: number) => {
  const end = home.clock.now + ms;
  for (let at = core.nextWake(); at !== null && at <= end; at = core.nextWake()) {
    home.clock.now = Math.max(home.clock.now + 1, at);
    await call("tick", () => core.tick());
  }
  home.clock.now = Math.max(end, home.clock.now);
};
const refused = (why: RegExp, fn: () => unknown) => assert.throws(fn, (e) => e instanceof Problem && why.test(e.message));
/** One finished work with its answer. */
const whole = async () => {
  await ask();
  const j = await take();
  save(j, 1);
  finish(j);
  finish(await take(), { move: { do: "answer", text: `${SECRET} answer` } });
  assert.equal(page().status, "done");
};

describe("reading from Google", () => {
  test("the job waits until its key is kept, and gets the time until when anything may be kept", async () => {
    await ask();
    assert.equal(core.next(a).status, "nothing");
    assert.match(page(a).jobs.find((j) => j.kind === "member")!.waitingFor, /^Getting a key/);
    // With that computer off, it is the computer the job waits for.
    assert.match(page().jobs.find((j) => j.kind === "member")!.waitingFor, /^Waiting for Laptop A, which is offline/);
    assert.deepEqual([home.keys.size, page().google], [0, null]);
    const j = await take();
    assert.deepEqual([j.tools!.toSorted(), j.google], [[LIST, MAIL], home.clock.now + GOOGLE_KEEP]);
    assert.deepEqual([home.keys.size, page().google], [1, { until: j.google, gone: false }]);
    assert.ok(GOOGLE_KEEP < 30 * DAY && GOOGLE_KEEP > 29 * DAY);
  });

  test("a work that can't read from Google has no key, is stored as before, and stays", async () => {
    tick([LIST], [UPDATE]);
    await whole();
    assert.deepEqual([home.keys.size, page().google], [0, null]);
    assert.ok(stored().includes(SECRET));
    await pass(60 * DAY);
    assert.match(page().answers[0].text, /FROM-THE-INBOX/);
  });

  test("Google's tools are only for reading, whatever a computer says", () => {
    reach(a, { tools: [{ name: "mail__send_message", from: "Gmail", about: "Sends.", google: true, changes: true }, ...tools()] });
    assert.ok(!core.teamPage(team)!.offers.some((o) => o.name === "mail__send_message"));
    assert.equal(core.teamPage(team)!.offers.find((o) => o.name === MAIL)!.google, true);
  });

  test("notes for the team aren't kept: later work couldn't tell what came from Google", async () => {
    await ask();
    const j = await take();
    save(j, 1, undefined, { notes: [{ title: "Customers", text: SECRET }] });
    finish(j);
    finish(await take(), { move: { do: "answer", text: "ok" } });
    assert.deepEqual(core.teamPage(team)!.documents, []);
    assert.ok(page().events.some((e) => /a note for the team\. It wasn't kept/.test(e.text)));
  });

  test("two calls at the same time make one key, and it is the right one", async () => {
    await ask();
    core.next(a);
    await Promise.all([home.ring().after(core), home.ring().after(core)]);
    assert.equal(home.keys.size, 1);
    const j = await take();
    save(j, 1);
    core = home.reopen();
    await call("runPage", page);
    assert.match(page().jobs.find((x) => x.kind === "member")!.done[0].text, /FROM-THE-INBOX/);
  });
});

/** A work in which every kind of text comes after something was read: titles, results, versions, verdicts, questions,
 * answers, changes with where to look for them, what tools said, and what happened. */
async function everythingWritten(): Promise<void> {
  setUp(true);
  await ask();
  const j = await take();
  save(j, 1, undefined, { changes: [{ tool: UPDATE, input: { note: SECRET }, why: SECRET, look: { tool: LIST, input: { name: SECRET } } }] });
  finish(j);
  const back = await take();
  assert.equal(back.kind, "review");
  finish(back, { verdicts: back.check!.map((c): Verdict => ({ n: c.n, ok: false, notes: SECRET })) });
  const again = await take();
  save(again, 1, `${SECRET} fixed`, { changes: [{ tool: UPDATE, input: { note: SECRET }, why: SECRET, look: { tool: LIST, input: { name: SECRET } } }] });
  finish(again);
  const check = await take();
  finish(check, { verdicts: check.check!.map((c): Verdict => ({ n: c.n, ok: true, notes: "" })) });
  const id = Number(home.sql("SELECT id FROM actions WHERE status = 'asked'")[0].id);
  core.decideChange(id, { do: "approve" });
  const go = core.startChange(a, id, "none");
  assert.ok(go.status === "go" && go.google === j.google && go.input.note === SECRET);
  core.endChange(a, { change: id, how: "unsure", said: SECRET });
  assert.equal((await next(a, true)).status, "look");
  core.foundChange(a, { change: id, seen: "other", said: SECRET });
  core.decideChange(id, { do: "happened" });
  finish(await take(), { move: { do: "ask", text: `${SECRET}?` } });
  core.reply(run, { n: 1, text: `Yes, ${SECRET}. Always name ${SECRET} in the list.` });
  // Said plainly, but it can hold what came from Google, so the user is asked first.
  assert.deepEqual(page().learned.map((l) => [l.state, l.google, l.text]), [["asked", true, `Always name ${SECRET} in the list.`]]);
  give(await take(), { title: `Job about ${SECRET}`, instructions: SECRET });
  const last = await take();
  save(last, 1);
  core.giveBack(a, { ...stamp(last), why: "failed", message: SECRET });
  const more = (await next()).status === "job" ? null : await take();
  assert.equal(more, null);
}

describe("how it is stored", () => {
  test("nothing written since can be read in the storage, and all of it on the page, also after a restart", async () => {
    await everythingWritten();
    const raw = stored();
    assert.ok(!raw.includes(SECRET), raw.slice(Math.max(0, raw.indexOf(SECRET) - 300), raw.indexOf(SECRET) + 50));
    assert.ok(![...home.keys.values()].some((k) => raw.includes(k)), "the key isn't in the storage");
    const before = JSON.stringify(page());
    assert.ok(before.split(SECRET).length > 10);
    core = home.reopen();
    assert.equal(JSON.stringify(await call("runPage", page)), before);
  });

  test("what the user asked, and what was written before, stays readable", async () => {
    await everythingWritten();
    assert.ok(stored().includes("Sort the inbox"));
    await pass(31 * DAY);
    assert.equal(page().request, "Sort the inbox");
  });

  test("the lead is told nothing to learn from, and what it suggests anyway isn't kept", async () => {
    setUp(true);
    await ask({ title: "Mail" });
    const j = await take();
    save(j, 1);
    finish(j);
    const r = await take();
    finish(r, { verdicts: [{ n: 1, ok: false, notes: "Name the shop." }] });
    const again = await take();
    save(again, 1);
    finish(again);
    finish(await take(), { verdicts: [{ n: 1, ok: true, notes: "" }] });
    const lead = await take();
    assert.deepEqual([lead.kind, lead.feedback], ["lead", []]);
    finish(lead, { move: { do: "answer", text: "Done.", lessons: [{ for: "", text: `Always name ${SECRET}.` }] } });
    assert.deepEqual([page().status, page().learned, home.sql("SELECT * FROM rules")], ["done", [], []]);
  });

  test("a rule from it is kept only if the user says so, and then for good", async () => {
    await everythingWritten();
    core.edit("save-rule", { team, id: page().learned[0].id, text: "Name the shop in the list.", agent: null });
    await pass(31 * DAY);
    assert.deepEqual([core.teamPage(team)!.rules.map((r) => r.text), core.teamPage(team)!.asked, stored().includes(SECRET)], [["Name the shop in the list."], [], false]);
  });

  test("a text that only looks locked is just a text", async () => {
    tick([LIST], []);
    await ask();
    const j = await take();
    for (const [n, text] of [[1, "\u0001G1:AAAA"], [2, "\u0001Gabc"]] as const) core.save(a, { ...stamp(j), n, item: item(text) });
    assert.ok(page());
  });
});

describe("the end", () => {
  test("after 30 days nothing of it is left: not on a page, not in the storage, and not the key", async () => {
    await everythingWritten();
    const until = page().google!.until;
    await pass(until - home.clock.now - 1);
    assert.equal(home.keys.size, 1);
    await pass(1);
    const raw = stored(), shown = JSON.stringify([page(), core.overview(), core.teamPage(team)]);
    assert.ok(!shown.includes(SECRET) && !raw.includes("\\u0001G"));
    assert.deepEqual([home.keys.size, page().google], [0, { until, gone: true }]);
    assert.notEqual(page().status, "working");
    // What happened is still there, only without the texts.
    assert.ok(page().jobs.length > 2);
    assert.deepEqual(home.sql("SELECT tool, status, by_user FROM actions WHERE approved_at > 0"), [{ tool: UPDATE, status: "done", by_user: 1 }].map((r) => Object.assign(Object.create(null), r)));
    assert.equal((await next()).status, "nothing");
    assert.equal(core.nextWake(), null);
  });

  test("a finished work keeps its place, says why the answer is gone, and can't be edited", async () => {
    await whole();
    const { version } = page().answers[0];
    await pass(30 * DAY);
    assert.equal(page().status, "done");
    assert.match(page().answers[0].text, /^Deleted, together with what this work read from Google/);
    assert.match(page().events.at(-1)!.text, /deleted after 30 days/);
    refused(/was deleted/, () => core.changeAnswer(run, { version, text: "Mine" }));
    const j = page().jobs.find((x) => x.kind === "member")!;
    assert.deepEqual([j.done[0].title, j.done[0].canEdit], ["Deleted", false]);
    refused(/already decided/, () => core.decide(run, { job: j.id, n: 1, version: 1, do: "edit", title: "Mine", text: "Mine" }));
  });

  test("what a user wrote into the answer counts too", async () => {
    await whole();
    core.changeAnswer(run, { version: page().answers[0].version, text: `My ${SECRET}` });
    assert.ok(!stored().includes(SECRET));
    await pass(30 * DAY);
    assert.ok(!JSON.stringify(page()).includes(SECRET));
  });

  test("an old copy of the storage, put back after that, can't be read, and is deleted again", async () => {
    await whole();
    const names = home.sql("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => String(t.name));
    const copy = names.map((n) => [n, home.sql(`SELECT * FROM "${n}"`)] as const);
    await pass(30 * DAY);
    for (const [n, rows] of copy) {
      home.sql(`DELETE FROM "${n}"`);
      for (const r of rows) home.sql(`INSERT INTO "${n}" (${Object.keys(r).join()}) VALUES (${Object.keys(r).map(() => "?").join()})`, ...Object.values(r));
    }
    home.clock.now -= 20 * DAY;
    core = home.reopen();
    await assert.rejects(call("runPage", page), /isn't there yet/);
    home.clock.now += KEY_AWAY;
    const p = await call("runPage", page);
    assert.ok(p.google!.gone && !JSON.stringify(p).includes(SECRET));
    assert.match(p.events.at(-1)!.text, /The key .* is gone/);
  });

  test("the user can delete it at once, and a work under way stops", async () => {
    await ask();
    save(await take(), 1);
    await call("forgetGoogle", () => core.forgetGoogle(run));
    assert.deepEqual([page().status, page().google!.gone, home.keys.size], ["stopped", true, 0]);
    assert.ok(!JSON.stringify(page()).includes(SECRET));
    refused(/deleted already/, () => core.forgetGoogle(run));
    refused(/deleted already/, () => core.forgetGoogle(99));
  });

  test("a change on its way is still settled, but what the tool says about it isn't kept", async () => {
    await ask();
    const j = await take();
    save(j, 1, undefined, { changes: [{ tool: UPDATE, input: { note: SECRET }, why: SECRET, look: { tool: LIST, input: { name: SECRET } } }] });
    finish(j);
    const id = Number(home.sql("SELECT id FROM actions")[0].id);
    core.decideChange(id, { do: "approve" });
    core.startChange(a, id, "none");
    core.forgetGoogle(run);
    core.endChange(a, { change: id, how: "unsure", said: SECRET });
    assert.notEqual((await next(a, true)).status, "look");
    core.endChange(a, { change: id, how: "done", said: SECRET });
    assert.ok(!stored().includes(SECRET));
    assert.equal(home.sql("SELECT status FROM actions")[0].status, "done");
  });

  test("a change that is exactly the same as one that may have happened is still held back", async () => {
    const wants: Proposal[] = [{ tool: UPDATE, input: { note: SECRET }, why: "x" }];
    const one = async () => {
      await ask();
      const j = await take();
      save(j, 1, undefined, { changes: wants });
      finish(j);
      return Number(home.sql("SELECT MAX(id) AS id FROM actions")[0].id);
    };
    const first = await one();
    core.decideChange(first, { do: "approve" });
    core.startChange(a, first);
    core.endChange(a, { change: first, how: "unsure", said: "" });
    core.forgetGoogle(run);
    const second = await one();
    refused(/exactly the same/, () => core.decideChange(second, { do: "approve" }));
  });
});

describe("when Google is disconnected", () => {
  const gone = async () => (await call("runPage", page)).google!.gone;

  test("at once when no computer has this client any more", async () => {
    await whole();
    const b = pair("Office PC");
    reach(b);
    await call("linksFrom", () => core.linksFrom(a, { links: [] }));
    assert.equal(await gone(), false, "another computer still has it");
    await call("removeHelper", () => core.removeHelper(b));
    assert.deepEqual([await gone(), home.keys.size], [true, 0]);
    assert.match(page().events.at(-1)!.text, /isn't connected for this client any more/);
  });

  test("soon when only its Google is gone, and not when that was a moment", async () => {
    await whole();
    reach(a, { tools: tools(false) });
    await pass(GOOGLE_LOST - 1);
    reach(a);
    await pass(5 * HOUR);
    assert.equal(await gone(), false);
    reach(a, { tools: tools(false) });
    await pass(GOOGLE_LOST);
    assert.equal(await gone(), true);
  });

  test("not while Connect is closed, starting or has trouble", async () => {
    await whole();
    for (const more of [{ problem: "closed" as const, tools: [] }, { problem: "client" as const, tools: [] }, { note: "Some tools are still starting.", tools: tools(false) }]) {
      reach(a, more);
      await pass(DAY);
      assert.equal(await gone(), false);
    }
  });

  test("only for that client", async () => {
    await whole();
    const other = core.edit("add-team", { name: "Trips", newClient: "Sunny Travel" }).id;
    const link = (c: number) => ({ ...linkOf(), client: c });
    core.linksFrom(a, { links: [link(client), link(core.teamPage(other)!.client.id)] });
    core.linksFrom(a, { links: [link(client)] });
    await pass(DAY);
    assert.equal(await gone(), false);
  });
});

describe("the place for the keys", () => {
  const ringOn = (keys: KeyStore | null) => (core = home.reopen(keys));
  const store = (more: Partial<KeyStore>): KeyStore => ({ get: async (k) => home.keys.get(k) ?? null, put: async (k, v) => void home.keys.set(k, v), delete: async (k) => void home.keys.delete(k), ...more });

  test("without one nothing is read from Google, and the work says what is missing", async () => {
    await ask({});
    ringOn(null);
    assert.equal((await next()).status, "nothing");
    assert.match(page(a).jobs.find((j) => j.kind === "member")!.waitingFor, /KV namespace with the binding KEYS/);
    assert.equal(page().google, null);
  });

  test("not reached: what the call did stays, and the key is made at the next one", async (t) => {
    t.mock.method(console, "error", () => {});
    await ask({});
    let down = true;
    ringOn(store({ put: async (k, v) => {
      if (down) throw new Error("limit");
      home.keys.set(k, v);
    } }));
    assert.equal((await next()).status, "nothing");
    down = false;
    assert.equal((await next()).status, "job");
  });

  test("a key that couldn't be destroyed is tried again, and destroys itself after 30 days anyway", async (t) => {
    t.mock.method(console, "error", () => {});
    await whole();
    let down = true;
    ringOn(store({ delete: async (k) => {
      if (down) throw new Error("away");
      home.keys.delete(k);
    } }));
    await call("forgetGoogle", () => core.forgetGoogle(run));
    assert.equal(home.keys.size, 1);
    down = false;
    await pass(KEY_AWAY);
    assert.equal(home.keys.size, 0);
    let ttl = 0;
    ringOn(store({ put: async (k, v, how) => {
      ttl = how!.expirationTtl;
      home.keys.set(k, v);
    } }));
    await ask({});
    await take();
    assert.equal(ttl * 1000, 30 * DAY);
  });
});

test("a home from before this keeps its work, and still knows changes that are the same", async () => {
  tick([LIST], [UPDATE]);
  await ask();
  const j = await take();
  save(j, 1, "Plain", { changes: [{ tool: UPDATE, input: { order: 7 }, why: "x" }] });
  finish(j);
  const id = Number(home.sql("SELECT id FROM actions")[0].id);
  core.decideChange(id, { do: "approve" });
  core.startChange(a, id);
  core.endChange(a, { change: id, how: "unsure", said: "" });
  home.sql("DROP TABLE google");
  home.sql("ALTER TABLE actions DROP COLUMN mark");
  home.sql("DELETE FROM settings WHERE key = 'salt'");
  home.sql("UPDATE settings SET value = '5' WHERE key = 'version'");
  core = home.reopen();
  core = home.reopen();
  await ask();
  const k = await take();
  save(k, 1, "Plain", { changes: [{ tool: UPDATE, input: { order: 7 }, why: "x" }] });
  finish(k);
  refused(/exactly the same/, () => core.decideChange(Number(home.sql("SELECT MAX(id) AS id FROM actions")[0].id), { do: "approve" }));
  // Before version 5 there were no changes at all, so the table is new.
  home = testHome();
  backToVersion4(home.sql);
  home.sql("DROP TABLE actions");
  assert.ok(home.reopen().overview());
});
