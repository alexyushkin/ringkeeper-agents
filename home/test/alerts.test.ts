// Alerts on the phone: what they say, when they come, and that each problem comes once. The phone and the place that
// takes its alerts are made up. The clock is the test's own.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { MAX_PHONES, MORE_AFTER, WAITS_FOR_COMPUTER } from "../src/alerts.ts";
import type { Core } from "../src/core.ts";
import { HOLD } from "../src/core.ts";
import { from64, knownService, newAlertKey, seal, sendAlerts, to64 } from "../src/push.ts";
import { Problem } from "../src/shared/check.ts";
import type { GivenJob, Item, Job, Proposal, ToolReport } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";
import { Phone } from "./phone.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const HOME = "https://home.example.test";
const UPDATE = "airtable__update_order";

test("an alert is sealed exactly as in the example of RFC 8291", async () => {
  const pub = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const p = from64(pub), jwk = { kty: "EC", crv: "P-256", x: to64(p.slice(1, 33)), y: to64(p.slice(33)), ext: true };
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const pair = {
    publicKey: await crypto.subtle.importKey("jwk", jwk, curve, true, []),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, curve, true, ["deriveBits"]),
  };
  const phone = { key: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
  const body = to64(await seal("When I grow up, I want to be a watermelon", phone, pair, from64("DGv6ra1nlYgDCS1FRnbzlw")));
  assert.equal(body, "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("alerts go only to the makers of browsers", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-by3p.notify.windows.com/w/?token=abc"]) assert.ok(knownService(ok), ok);
  for (const no of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com.example.com/x", "https://example.com/fcm.googleapis.com", "https://push.apple.com.example.com/x", "https://evilpush.apple.com/x",
    "https://a:b@web.push.apple.com/x", "https://127.0.0.1/x", "https://localhost/x", "file:///x", "x", "", `https://web.push.apple.com/${"x".repeat(1_000)}`]) assert.ok(!knownService(no), no);
  assert.ok(knownService("http://127.0.0.1:5000/x", "http://127.0.0.1:5000"), "for a test");
});

let home: TestHome, core: Core, key: string, a: number, phones: Phone[], sent: number;
/** The computers with a live connection. */
let online: number[];
beforeEach(async () => {
  home = testHome();
  core = home.core;
  key = core.alertsKey(await newAlertKey());
  phones = [];
  sent = 0;
  a = pair("Laptop A");
  online = [a];
});
const pair = (name: string, ai = "Claude") => {
  core.addPairing(name);
  return core.pair(name, `key-${name}`, name, [ai])!.id;
};
/** As home.ts does after every call: looks, sends, and looks again. */
const go = async () => {
  for (let i = 0; i < 20; i++) {
    core.syncAlerts(online);
    const due = core.alertsDue();
    if (!due.length) return;
    await sendAlerts(core, due, () => home.clock.now, async (address, how) => {
      sent++;
      const r = phones.find((p) => p.address === address)!.take(new Headers(how.headers as Record<string, string>), how.body as Uint8Array, key, home.clock.now);
      return new Response(null, r);
    });
  }
  assert.fail("The alerts never come to rest.");
};
/** Lets time pass as Cloudflare's timer would, so nothing here relies on somebody asking. */
const pass = async (ms: number) => {
  const end = home.clock.now + ms;
  for (let i = 0; i < 200; i++) {
    const at = core.nextWake();
    if (at === null || at > end) {
      home.clock.now = end;
      return;
    }
    home.clock.now = Math.max(at, home.clock.now + 1000);
    core.tick();
    await go();
  }
  assert.fail("The timer never comes to rest.");
};
const add = async (n = phones.length + 1, before = 0): Promise<{ id: number; phone: Phone }> => {
  const phone = new Phone(`https://web.push.apple.com/made-up-${n}`);
  phones.push(phone);
  const s = phone.subscription();
  const { id } = core.addPhone({ address: s.endpoint, key: s.keys.p256dh, auth: s.keys.auth, name: `Phone ${n}`, before }, HOME);
  await go();
  assert.deepEqual(phone.got.map((g) => g.body), ["Alerts work on this device."]);
  phone.got.length = 0;
  return { id, phone };
};
const said = (p = phones[0]) => p.got.splice(0).map((g) => `${g.title}: ${g.body}`);
let asked = 0;
const ask = (team = 1, goal = "SECRET-GOAL") => core.ask(team, goal, `alerts-${++asked}`.padEnd(12, "x")).id;
const take = (helper = a): Job => {
  const got = core.next(helper);
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const plan = (j: Job, ...jobs: Partial<GivenJob>[]) => core.finish(a, { ...stamp(j), move: { do: "give_work", jobs: jobs.map((x, i) => ({ member: "Mia", title: `SECRET-TITLE ${i}`, instructions: "I", items: 1, ...x })) } });
const item: Item = { title: "SECRET-RESULT", text: "SECRET-TEXT", points: [], sources: [], decisions: [], questions: [] };
const question = (run: number, text = "SECRET-QUESTION") => {
  const j = take();
  core.finish(a, { ...stamp(j), move: { do: "ask", text } });
  assert.equal(core.runPage(run)!.questions.at(-1)?.answer, null);
};
/** A team whose member may ask for changes. */
const orders = () => {
  const team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery", reviewer: false }).id;
  const report: ToolReport = { links: [{ client: core.teamPage(team)!.client.id, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: UPDATE, from: "Airtable", about: "Changes.", changes: true }] }] };
  core.linksFrom(a, report);
  const mia = core.teamPage(team)!.agents.find((x) => x.name === "Mia")!;
  core.edit("save-tools", { team, agent: mia.id, before: { tools: [], asks: [] }, tools: [], asks: [UPDATE] });
  return { team, report };
};
const change = (order: number): Proposal => ({ tool: UPDATE, input: { order, note: "SECRET-DETAIL" }, why: "SECRET-WHY" });

describe("what waits for the user", () => {
  test("a question comes once, names only the team, and opens its work", async () => {
    const { phone } = await add();
    const run = ask();
    question(run);
    await go();
    const [got] = phone.got;
    assert.deepEqual({ ...got, tag: "" }, { title: core.runPage(run)!.team, body: "Asks you a question.", to: `/#/work/${run}`, tag: "" });
    assert.ok(!JSON.stringify(phone.got).includes("SECRET"));
    said();
    await go();
    await pass(6 * HOUR);
    assert.deepEqual(said(), [], "it isn't repeated");
    core.reply(run, { n: 1, text: "Yes" });
    await go();
    question(run, "Another one");
    await go();
    assert.deepEqual(said(), ["First team: Asks you a question."], "a new question is a new problem");
  });

  test("several changes in one piece of work are one alert, and one that comes later is told too, but not at once", async () => {
    const { phone } = await add();
    const { team } = orders();
    const run = ask(team);
    plan(take(), {}, { title: "Later" });
    const j = take();
    core.save(a, { ...stamp(j), n: 1, item, changes: [change(1), change(2)] });
    core.finish(a, stamp(j));
    await go();
    assert.ok(!JSON.stringify(phone.got).includes("SECRET"));
    const [{ tag }] = phone.got;
    assert.deepEqual(said(), ["Orders: Asks you for 2 changes."]);
    const k = take();
    core.save(a, { ...stamp(k), n: 1, item, changes: [change(3)] });
    core.finish(a, stamp(k));
    await go();
    assert.deepEqual(said(), []);
    await pass(MORE_AFTER);
    assert.equal(phone.got[0].tag, tag, "it takes the place of the one before");
    assert.deepEqual(said(), ["Orders: Asks you for 3 changes."]);
    const first = core.overview().needs.filter((n) => n.kind === "change" && n.run === run)[0];
    core.decideChange((first as { change: { id: number } }).change.id, { do: "decline" });
    await go();
    await pass(HOUR);
    assert.deepEqual(said(), [], "less to decide is no news");
  });

  test("an approval that ran out, and a change that may have gone through, are told", async () => {
    await add();
    const { team } = orders();
    ask(team);
    plan(take(), {});
    const j = take();
    core.save(a, { ...stamp(j), n: 1, item, changes: [change(1)] });
    core.finish(a, stamp(j));
    await go();
    assert.deepEqual(said(), ["Orders: Asks you for a change."]);
    const id = Number(home.sql("SELECT id FROM actions")[0].id);
    core.decideChange(id, { do: "approve" });
    await go();
    await pass(25 * HOUR);
    assert.ok(said().includes("Orders: Asks you for a change."), "asked again after 24 hours");
    core.decideChange(id, { do: "approve" });
    core.next(a, false, [], undefined, { changes: true });
    core.startChange(a, id);
    core.endChange(a, { change: id, how: "unsure", said: "" });
    await go();
    assert.deepEqual(said(), ["Orders: Needs you to check whether a change was made."]);
  });

  test("work that stopped because of a problem, but not what the user stopped", async () => {
    await add();
    const run = ask();
    plan(take(), {});
    const j = take();
    for (let i = 0; i < 3; i++) {
      const held = i ? take() : j;
      core.giveBack(a, { ...stamp(held), why: "failed", message: "SECRET-REASON" });
      home.clock.now += 5 * MINUTE;
    }
    assert.equal(core.runPage(run)!.status, "stuck");
    await go();
    assert.deepEqual(said(), ["First team: Stopped because of a problem. It needs you."]);
    await pass(HOUR);
    assert.deepEqual(said(), []);
    const other = ask();
    core.stop(other);
    await go();
    assert.deepEqual(said(), [], "what the user stopped is no news");
  });

  test("results sent back too often are one alert for all of them", async () => {
    home = testHome(undefined, true);
    core = home.core;
    key = core.alertsKey(await newAlertKey());
    a = pair("Laptop A");
    await add();
    home.sql("UPDATE teams SET limits = json_set(limits, '$.sendBacks', 0)");
    ask();
    plan(take(), { items: 2 });
    const j = take();
    for (const n of j.left) core.save(a, { ...stamp(j), n, item });
    core.finish(a, stamp(j));
    const check = take();
    core.finish(a, { ...stamp(check), verdicts: check.check!.map((c) => ({ n: c.n, ok: false, notes: "SECRET-NOTES" })) });
    await go();
    assert.deepEqual(said(), ["First team: Needs your decision on 2 results."]);
  });

  test("what waited before the first device was added is on the page already", async () => {
    question(ask());
    const { phone } = await add();
    await go();
    await pass(HOUR);
    assert.deepEqual(phone.got, []);
    question(ask());
    await go();
    assert.equal(said().length, 1);
  });
});

describe("work that waits for a computer", () => {
  test("a computer that is off is told after 15 minutes, once for all teams and jobs", async () => {
    const { phone } = await add();
    const other = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery", reviewer: false }).id;
    online = [];
    const run = ask();
    ask();
    await go();
    await pass(5 * MINUTE);
    ask(other);
    await go();
    await pass(WAITS_FOR_COMPUTER - 5 * MINUTE - 1000);
    assert.deepEqual(said(), []);
    await pass(1000);
    assert.equal(phone.got[0].to, "/");
    assert.deepEqual(said(), ["First team and Orders: Wait for Laptop A, which is off."]);
    ask(other);
    await go();
    await pass(6 * HOUR);
    assert.deepEqual(said(), [], "it is the same problem");
    // It comes back, and later goes off again.
    online = [a];
    core.next(a);
    await go();
    online = [];
    await pass(HOLD + WAITS_FOR_COMPUTER + MINUTE);
    assert.equal(said().length, 1, "a new problem");
    assert.ok(core.runPage(run));
  });

  test("one that is back in time is never told", async () => {
    await add();
    online = [];
    ask();
    await go();
    await pass(10 * MINUTE);
    online = [a];
    take();
    await go();
    online = [];
    await go();
    await pass(HOLD + 10 * MINUTE);
    assert.deepEqual(said(), [], "the 15 minutes start anew");
  });

  test("one that lost its connection without a word is told 15 minutes after it was last heard of", async () => {
    await add();
    core.next(a);
    home.clock.now += MINUTE;
    core.next(a);
    // It still looks connected, and never asks again.
    ask();
    await go();
    assert.deepEqual(home.sql("SELECT * FROM alerts"), [], "work that is about to be picked up costs nothing");
    await pass(13 * MINUTE);
    assert.deepEqual(said(), []);
    await pass(3 * MINUTE);
    assert.deepEqual(said(), ["First team: Waits for Laptop A, which doesn't answer."]);
  });

  test("what needs attention there, a missing AI and no computer at all", async () => {
    await add();
    const run = ask();
    core.giveBack(a, { ...stamp(take()), why: "trouble", what: "signed_out", message: "" });
    await go();
    await pass(WAITS_FOR_COMPUTER);
    assert.deepEqual(said(), ["First team: Waits for Laptop A, which needs attention."]);
    core.stop(run);
    core.removeHelper(a);
    online = [];
    ask();
    await go();
    await pass(WAITS_FOR_COMPUTER);
    assert.deepEqual(said(), ["First team: Waits for a computer, and none is added."]);
  });

  test("a computer that is busy, and a job that waits for another, are no problem", async () => {
    await add();
    ask();
    plan(take(), {}, { after: [1] });
    const j = take();
    for (let i = 0; i < 20; i++) {
      home.clock.now += 3 * MINUTE;
      core.alive(a, j.id, j.handover);
      core.tick();
      await go();
    }
    assert.deepEqual(said(), []);
  });

  test("an AI that is out of capacity is no problem either: the work goes on by itself", async () => {
    await add();
    ask();
    core.giveBack(a, { ...stamp(take()), why: "limit", until: home.clock.now + 5 * HOUR, message: "" });
    await go();
    for (let i = 0; i < 20; i++) {
      core.next(a);
      await pass(5 * MINUTE);
    }
    assert.deepEqual(said(), []);
  });
});

describe("sending", () => {
  test("no answer or a busy place is tried again, later each time, and only for the device that missed it", async () => {
    const one = await add(), two = await add();
    two.phone.answer = null;
    question(ask());
    await go();
    assert.equal(said(one.phone).length, 1);
    assert.equal(sent, 4);
    two.phone.answer = { status: 429, headers: { "Retry-After": "600" } };
    await pass(MINUTE + 1000);
    assert.equal(sent, 5);
    await pass(9 * MINUTE);
    assert.equal(sent, 5, "it waits as long as it was asked to");
    two.phone.answer = { status: 201 };
    await pass(2 * MINUTE);
    assert.equal(said(two.phone).length, 1);
    assert.deepEqual(said(one.phone), []);
    two.phone.answer = { status: 503 };
    question(ask());
    await go();
    await pass(48 * HOUR);
    assert.equal(sent, 6 + 1 + 6, "it gives up on this one after a few hours");
    two.phone.answer = { status: 201 };
    question(ask());
    await go();
    assert.equal(said(two.phone).length, 1, "but not on the device");
  });

  test("a device that takes none any more gets none, and the page says so", async () => {
    const { id, phone } = await add();
    phone.answer = { status: 410 };
    question(ask());
    await go();
    assert.match(core.overview().phones[0].problem, /takes no alerts any more/);
    const before = sent;
    question(ask());
    await go();
    await pass(HOUR);
    assert.equal(sent, before);
    assert.throws(() => core.testAlert(id), Problem);
    // The same browser turns them on again.
    await add(9, id);
    assert.deepEqual(core.overview().phones.map((p) => [p.name, p.problem]), [["Phone 9", ""]]);
    phone.answer = { status: 403 };
    core.testAlert(core.overview().phones[0].id);
    phones[1].answer = { status: 403 };
    await go();
    assert.match(core.overview().phones[0].problem, /were refused/);
  });

  test("without a device nothing is kept or sent, and the last one takes everything along", async () => {
    question(ask());
    core.syncAlerts(online);
    assert.deepEqual(home.sql("SELECT * FROM alerts"), []);
    const { id } = await add();
    question(ask());
    core.syncAlerts(online);
    assert.ok(home.sql("SELECT * FROM alerts").length);
    core.removePhone(id);
    assert.deepEqual(home.sql("SELECT * FROM alerts"), []);
    assert.deepEqual(core.alertsDue(), []);
  });

  test("the pass is used for hours, and the home's key stays", async () => {
    const { id, phone } = await add();
    core.testAlert(id);
    await go();
    home.clock.now += 10 * HOUR;
    core.testAlert(id);
    await go();
    assert.equal(new Set(phone.passes).size, 1);
    home.clock.now += 10 * HOUR;
    core.testAlert(id);
    await go();
    assert.equal(new Set(phone.passes).size, 2);
    assert.equal(core.alertsKey(await newAlertKey()), key);
  });

  test("the page never gets an address or a key of a device, and odd ones are refused", async () => {
    await add();
    const all = JSON.stringify(core.overview());
    assert.ok(!all.includes("made-up-1") && !all.includes(phones[0].subscription().keys.auth));
    const bad = (more: object) => assert.throws(() => core.addPhone({ address: "https://web.push.apple.com/x", key: phones[0].subscription().keys.p256dh, auth: phones[0].subscription().keys.auth, name: "x", before: 0, ...more }, HOME), Problem);
    bad({ key: "abc" });
    bad({ auth: undefined });
    for (let i = 2; i <= MAX_PHONES; i++) await add(i);
    bad({});
    assert.equal(core.overview().phones.length, MAX_PHONES);
  });
});

test("looking for what waits doesn't read every job there ever was", () => {
  for (const q of ["SELECT id, run_id, kind, status FROM tasks WHERE status IN ('asking', 'changing') ORDER BY id", "SELECT * FROM tasks WHERE status IN ('waiting', 'working') ORDER BY id"]) {
    assert.match(JSON.stringify(home.sql(`EXPLAIN QUERY PLAN ${q}`)), /USING INDEX tasks_/, q);
  }
});
