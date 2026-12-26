// The home's own work: with a key the user added, for jobs that no computer that is on could do. OpenRouter is made up.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { handle } from "../src/app.ts";
import { ALONE, OWN_DAY } from "../src/core.ts";
import type { Core } from "../src/core.ts";
import type { OwnWork } from "../src/own.ts";
import { Problem } from "../src/shared/check.ts";
import { VERSION } from "../src/shared/version.ts";
import type { Job } from "../src/shared/types.ts";
import { FakeServices, KEY, answerFor, paints } from "./fake-services.ts";
import { PASSWORD, ownWork, plainHome } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const MODEL = "made-up/writer";
let home: TestHome, core: Core, own: OwnWork, router: FakeServices;
/** The computers that are connected. */
let on: number[];
beforeEach(async () => {
  home = testHome();
  core = home.core;
  router = await new FakeServices().open();
  on = [];
  own = ownWork(home, { url: router.url, online: () => on });
});
afterEach(() => router.close());

const add = (model = MODEL, key = KEY) => own.set({ do: "on", ai: "OpenRouter", key, model });
const refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, (e) => e instanceof Problem && why.test(e.message));
const pair = (name: string, ...ais: string[]) => {
  core.addPairing(name);
  return core.pair(name, `hash-${name}`, name, ais)!.id;
};
const ask = (request = "Find three suppliers", team = 1) => core.ask(team, request, `own-request-${++asked}`).id;
let asked = 0;
/** What the home does by itself, step by step, until nothing is due now. */
const works = async (most = 20) => {
  let n = 0;
  while (n < most && ((await own.due()) ?? Infinity) <= home.clock.now) {
    await own.step();
    n++;
  }
  return n;
};
const page = (run: number) => core.runPage(run, on)!;
const waits = (run: number) => page(run).jobs.find((j) => j.waitingFor)?.waitingFor ?? "";
const events = (run: number) => page(run).events.map((e) => e.text).join("\n");
const everything = () => JSON.stringify(home.sql("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => home.sql(`SELECT * FROM ${t.name}`)));

describe("adding the key", () => {
  test("it is locked, what opens it is kept elsewhere, and it is never shown again", async () => {
    await add();
    const one = core.overview().own!;
    assert.deepEqual([one.keys[0].model, one.problem, one.questions], [MODEL, "", 0]);
    assert.ok(!everything().includes(KEY) && !JSON.stringify([...home.keys]).includes(KEY));
    assert.equal(home.keys.size, 1);
    assert.ok(!JSON.stringify(core.overview()).includes(KEY.slice(8, 40)) && !JSON.stringify(core.overview()).includes("own-"));
    assert.equal(router.questions.length, 0, "looking at the key asks the AI nothing");
    // After an update of the home it still works.
    core = home.reopen();
    own = ownWork({ ...home, core }, { url: router.url });
    const run = ask();
    assert.ok(await works() > 3);
    assert.equal(page(run).status, "done");
  });

  test("only one that works, with a spending limit and a model that is right for a team", async () => {
    await refused(add(MODEL, "sk-ant-something-else-entirely"), /isn't an OpenRouter key/);
    await refused(add(MODEL, `sk-or-v1-${"cd34".repeat(16)}`), /doesn't accept this key/);
    await refused(add("made-up/plain"), /Choose another one/);
    await refused(add("not there"), /model's name/);
    await refused(own.set({ do: "on", ai: "OpenRouter", key: "", model: MODEL }), /Paste your OpenRouter key/);
    router.limit = null;
    await refused(add(), /no spending limit/);
    assert.equal(core.overview().own, null);
    assert.equal(home.keys.size, 0);
    const nowhere = ownWork(home, { url: router.url, store: undefined });
    await refused(nowhere.set({ do: "on", ai: "OpenRouter", key: KEY, model: MODEL }), /nowhere to keep/);
  });

  test("another model keeps the key, another key replaces it, and deleting it leaves nothing behind", async () => {
    await add();
    const [first] = home.keys.keys();
    router.models.push({ ...router.models[0], id: "made-up/other" });
    await own.set({ do: "on", ai: "OpenRouter", key: "", model: "made-up/other" });
    assert.equal(core.overview().own!.keys[0].model, "made-up/other");
    assert.deepEqual([...home.keys.keys()], [first]);
    await add();
    assert.equal(home.keys.size, 1);
    assert.notEqual([...home.keys.keys()][0], first);
    await own.set({ do: "off", ai: "OpenRouter" });
    assert.equal(home.keys.size, 0);
    assert.equal(core.overview().own, null);
    assert.equal(core.ownKey("OpenRouter"), null);
    const run = ask();
    assert.equal(await works(), 0);
    assert.match(waits(run), /^No computer is added yet\. Add one to start\.$/);
  });

  test("only the signed-in user can, from the home's own page", async () => {
    const h = plainHome(home, own);
    const send = (path: string, headers: Record<string, string>, body: unknown = {}) => handle(new Request(`https://home.example${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }), { password: PASSWORD, now: () => home.clock.now }, h);
    const signIn = await handle(new Request("https://home.example/sign-in", { method: "POST", headers: { Origin: "https://home.example" }, body: `password=${PASSWORD}` }), { password: PASSWORD, now: () => home.clock.now }, h);
    const Cookie = signIn.headers.get("Set-Cookie")!.split(";")[0], Origin = "https://home.example";
    const sent = { key: KEY, model: MODEL };
    assert.equal((await send("/api/own", { Origin }, sent)).status, 401);
    assert.equal((await send("/api/own", { Cookie, Origin: "https://elsewhere.example" }, sent)).status, 403);
    assert.equal(core.overview().own, null);
    const ok = await send("/api/own", { Cookie, Origin }, sent);
    assert.deepEqual([ok.status, await ok.json()], [200, { saved: true }]);
    const bad = await send("/api/own", { Cookie, Origin }, { key: KEY, model: "made-up/plain" });
    assert.equal(bad.status, 400);
    assert.ok(!(await bad.text()).includes(KEY));
    assert.equal((await send("/api/own/off", { Origin })).status, 401);
    assert.equal((await send("/api/own/off", { Cookie, Origin })).status, 200);
    assert.equal(core.overview().own, null);
  });

  test("the file of a saved home has nothing of it, and a home that has one can't be filled from a file", async () => {
    await add();
    const run = ask();
    await works();
    assert.equal(page(run).status, "done");
    const parts: unknown[] = [];
    let at: string | null = null;
    do {
      const got = core.saveHome(at) as { next: string | null };
      parts.push(got);
      at = got.next;
    } while (at);
    const text = JSON.stringify(parts);
    assert.ok(!text.includes(core.ownKey("OpenRouter")!.sealed) && !text.includes("own_use") && !text.includes([...home.keys.keys()][0]) && !text.includes(KEY));
    assert.ok(text.includes("Your home"), "who did the work is still told");
    const empty = testHome(), other = ownWork(empty, { url: router.url });
    await other.set({ do: "on", ai: "OpenRouter", key: KEY, model: MODEL });
    assert.throws(() => empty.core.restore({ do: "start", head: core.saveHome().head!, parts: 1 }), /Delete the keys of this home first/);
    assert.equal(empty.core.overview().restoring, null);
  });

  test("work from Google goes only to companies that keep nothing, and stays locked here", async () => {
    await add();
    const MAIL = "mail__search_threads", SECRET = "FROM-THE-INBOX";
    const team = core.edit("add-team", { name: "Inbox", newClient: "Harbor Bakery", reviewer: true }).id;
    const { client, agents } = core.teamPage(team)!;
    const a = pair("Office PC", "Claude"), mia = agents.find((x) => x.role === "member")!;
    core.edit("save-team", { team, name: "Inbox", jobs: 20, minutes: 120, waitingDays: 7, ais: ["Claude", "OpenRouter"] });
    core.linksFrom(a, { links: [{ client: client.id, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: MAIL, from: "Gmail", about: "Searches.", google: true }] }] });
    core.edit("save-tools", { team, agent: mia.id, before: { tools: [], asks: [] }, tools: [MAIL], asks: [] });
    const run = ask("Sort the inbox", team);
    const call = <T>(name: string, fn: () => T) => home.ring().call(core, name, fn);
    const take = async () => ((await call("next", () => core.next(a, false, [], [a]))) as { job: Job }).job;
    const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: "Claude" });
    const lead = await take();
    await call("finish", () => core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs: [{ member: "Mia", title: "Mails", instructions: "I", items: 1 }] } }));
    const j = await take();
    await call("save", () => core.save(a, { ...stamp(j), n: 1, item: { title: "R1", text: SECRET, points: [], sources: [], decisions: [], questions: [] } }));
    await call("finish", () => core.finish(a, stamp(j)));
    router.does = (_, nth) => ({ text: JSON.stringify(nth === 1 ? { verdicts: [{ n: 1, ok: true, notes: "" }] } : { do: "answer", jobs: [], text: `It says ${SECRET}` }) });
    // After an update no key is open yet, and what is due depends on a locked result.
    core = home.reopen();
    own = ownWork({ ...home, core }, { url: router.url });
    assert.equal(await own.due(), home.clock.now + ALONE);
    home.clock.now += ALONE;
    await works();
    assert.equal(router.questions.length, 2);
    for (const q of router.questions) assert.ok(q.provider.zdr === true && JSON.stringify(q).includes(SECRET));
    const p = await call("runPage", () => page(run));
    assert.deepEqual([p.status, p.answer], ["done", `It says ${SECRET}`]);
    assert.ok(!everything().includes(SECRET));
  });
});

describe("what the home does by itself", () => {
  test("a whole piece of work with no computer at all, one step at a time, with what it cost", async () => {
    await add();
    const run = ask();
    assert.match(waits(run), /^Your home does this by itself in a moment/);
    // The lead's plan, three results and the answer.
    assert.equal(await works(), 5 + 1, "and a last look at what is next, as the job was finished");
    const p = page(run);
    assert.equal(p.status, "done");
    assert.equal(p.answer, "Here are the made-up results.");
    assert.equal(p.jobs.find((j) => j.items === 3)!.done.length, 3);
    assert.match(events(run), /Your home started "Find suppliers" with OpenRouter/);
    const o = core.overview(on).own!;
    assert.deepEqual([o.questions, o.dollars, o.unknown], [5, 1.25, 0]);
    for (const q of router.questions) {
      assert.equal(q.tools, undefined);
      assert.equal(q.provider.data_collection, "deny");
    }
    assert.ok(!JSON.stringify(router.questions).includes(KEY));
    // The next month counts from the start.
    home.clock.now += 31 * DAY;
    assert.equal(core.overview(on).own!.questions, 0);
  });

  test("a price nobody told is shown as unknown, never as nothing", async () => {
    await add();
    router.silent = true;
    ask();
    await works();
    const o = core.overview(on).own!;
    assert.deepEqual([o.questions, o.dollars, o.unknown], [5, 0, 5]);
  });

  test("the first step starts only once, however often the home is woken", async () => {
    await add();
    ask();
    const both = [own.step(), own.step()];
    assert.equal(await own.due(), null, "nothing is due while it is at work");
    await Promise.all(both);
    assert.equal(router.questions.length, 1);
  });

  test("after an update in the middle it goes on with what is finished, and makes nothing twice", async () => {
    await add();
    const run = ask();
    await own.step();
    await own.step();
    await own.step();
    assert.equal(page(run).jobs[1].done.length, 2);
    core = home.reopen();
    own = ownWork({ ...home, core }, { url: router.url });
    assert.ok((await own.due())! <= home.clock.now, "it doesn't wait until its own job counts as left");
    await works();
    assert.equal(page(run).status, "done");
    assert.equal(router.questions.length, 5);
  });

  test("a source it was never given isn't one, and what leaned on it is a guess", async () => {
    await add();
    router.does = (body) => {
      const a = answerFor(body);
      return { text: JSON.stringify(a.do ? a : { ...a, points: [{ text: "Flour costs EUR 2", basis: "source", source: 0 }], sources: [{ title: "A shop", url: "https://shop.example/flour", readAt: "2027-01-04T08:00:00Z" }] }) };
    };
    const run = ask();
    await works();
    const [one] = page(run).jobs[1].done;
    assert.deepEqual([one.sources, one.points[0].basis, one.points[0].source], [[], "assumed", undefined]);
  });

  test("the notes in the job's own text named as a source don't cost the answer", async () => {
    await add();
    router.does = (body) => {
      const a = answerFor(body);
      return { text: JSON.stringify(a.do ? a : { ...a, points: [{ text: "18 rolls", basis: "checked", source: 0 }], sources: [{ title: "Order notes 1 and 4", url: "", readAt: "2027-01-04" }] }) };
    };
    const run = ask();
    await works();
    const [one] = page(run).jobs[1].done;
    assert.deepEqual([page(run).status, one.sources, one.points[0].basis], ["done", [], "assumed"]);
  });

  test("the key is taken out of whatever an answer says", async () => {
    await add();
    router.does = (body) => ({ text: JSON.stringify(answerFor(body)).replaceAll("ade-up results", `ade-up results ${KEY}`).replaceAll('"Made up"', JSON.stringify(`Made up ${KEY}`)) });
    const run = ask();
    await works();
    assert.equal(page(run).status, "done");
    assert.ok(!everything().includes(KEY.slice(9)));
  });

  test("answers it can't use stop the work after three tries, and never cost more", async () => {
    await add();
    router.does = () => ({ text: "I would rather not." });
    const run = ask();
    await works();
    assert.equal(page(run).status, "stuck");
    assert.equal(router.questions.length, 3);
  });

  test("stopped by the user, the question that is open is given up at once", async () => {
    await add();
    router.does = () => "wait";
    const run = ask();
    const step = own.step();
    while (!router.questions.length) await new Promise((r) => setTimeout(r, 5));
    assert.match(core.overview(on).own!.doing, /^Working on/);
    core.stop(run);
    await own.glance();
    await step;
    assert.equal(page(run).status, "stopped");
    assert.equal(await works(), 0);
  });

  test("and the same when the key is deleted: a computer goes on", async () => {
    await add();
    router.does = () => "wait";
    const run = ask();
    const step = own.step();
    while (!router.questions.length) await new Promise((r) => setTimeout(r, 5));
    await own.set({ do: "off", ai: "OpenRouter" });
    await step;
    assert.equal(page(run).status, "working");
    const a = pair("Office PC", "Claude");
    assert.equal(core.next(a).status, "job");
  });

  test("it holds its job while the AI thinks for a long time", async () => {
    await add();
    router.does = () => "wait";
    const run = ask();
    const step = own.step();
    while (!router.questions.length) await new Promise((r) => setTimeout(r, 5));
    for (let i = 0; i < 8; i++) {
      home.clock.now += 60_000;
      await own.glance();
      core.tick();
    }
    assert.equal(page(run).jobs[0].status, "working");
    core.stop(run);
    await own.glance();
    await step;
  });
});

describe("computers come first", () => {
  const lead = (a: number, items = 3) => {
    const got = core.next(a, false, [], on) as { job: Job };
    core.finish(a, { job: got.job.id, handover: got.job.handover, ai: got.job.ai!, move: { do: "give_work", jobs: [{ member: "Mia", title: "Find", instructions: "I", items, after: [] }] } });
  };

  test("the home does nothing while one that could is on, also when that one is busy", async () => {
    await add();
    const a = pair("Office PC", "Claude");
    on = [a];
    const run = ask();
    assert.equal(await own.due(), null);
    assert.match(waits(run), /^Waiting for Office PC to pick it up/);
    lead(a);
    core.next(a, false, [], on);
    const other = core.edit("add-team", { name: "Second", newClient: "Harbor Bakery" }).id;
    const second = ask("Something else", other);
    assert.equal(await own.due(), null);
    assert.match(waits(second), /Office PC, which is busy/);
    assert.equal(router.questions.length, 0);
  });

  test("an agent's own model is asked, and one that can't be used stops that work only", async () => {
    await add();
    const set = (mainModel: string) => {
      for (const x of core.teamPage(1)!.agents) core.edit("save-agent", { team: 1, id: x.id, version: x.version, name: x.name, instructions: x.instructions, mainAi: "OpenRouter", mainModel });
    };
    set("made-up/other");
    const run = ask();
    await works();
    assert.equal(page(run).status, "done");
    assert.deepEqual([...new Set(router.questions.map((q) => q.model))], ["made-up/other"]);
    assert.ok(page(run).jobs[1].done.every((d) => d.ai === "OpenRouter (made-up/other)"));
    router.does = () => ({ code: 404 });
    const second = ask();
    await works();
    assert.deepEqual([page(second).status, core.overview().own!.problem], ["working", "OpenRouter can't start the model made-up/other for your home. Choose another model for the agent on the team's page, then press Try again."]);
  });

  test("of two jobs it takes only the one that the computer can't do", async () => {
    await add();
    const a = pair("Office PC", "Claude");
    on = [a];
    const mine = ask();
    const other = core.edit("add-team", { name: "Second", newClient: "Harbor Bakery" }).id;
    const x = core.teamPage(other)!.agents.find((y) => y.role === "lead")!;
    core.edit("save-agent", { team: other, id: x.id, version: x.version, name: x.name, instructions: "You lead", mainAi: "OpenRouter", backupAi: null });
    const second = ask("Something else", other);
    assert.equal(await own.due(), home.clock.now + ALONE);
    home.clock.now += ALONE;
    await works();
    assert.deepEqual([page(mine), page(second)].map((p) => p.jobs[0].status), ["waiting", "done"]);
    assert.equal(router.questions.length, 1);
  });

  test("a job that failed on a computer isn't kept for the home", async () => {
    await add();
    const a = pair("Office PC", "Claude");
    on = [a];
    ask();
    const { job } = core.next(a, false, [], on) as { job: Job };
    core.giveBack(a, { job: job.id, handover: job.handover, ai: "Claude", why: "failed", message: "It broke." });
    assert.equal(core.next(a, false, [], on).status, "job");
  });

  test("once they are off for a minute it takes over with what is finished, and a moment without a connection changes nothing", async () => {
    await add();
    const a = pair("Office PC", "Claude");
    on = [a];
    const run = ask();
    lead(a);
    const { job } = core.next(a, false, [], on) as { job: Job };
    core.save(a, { job: job.id, handover: job.handover, ai: "Claude", n: 1, item: { title: "R1", text: "By the computer", points: [], sources: [], decisions: [], questions: [] } });
    core.giveBack(a, { job: job.id, handover: job.handover, ai: "Claude", why: "limit", until: home.clock.now + 5 * HOUR, message: "" });
    // Its only AI is out of capacity, so no computer could do it now.
    assert.equal(await own.due(), home.clock.now + ALONE);
    home.clock.now += ALONE / 2;
    assert.equal(await works(), 0);
    core.tryAgain(a);
    home.sql("UPDATE helpers SET rests = '{}', resting_until = NULL WHERE id = ?", a);
    assert.equal(await own.due(), null, "it is back");
    on = [];
    assert.equal(await own.due(), home.clock.now + ALONE, "and the minute begins again");
    home.clock.now += ALONE;
    assert.ok(await works() >= 3);
    const p = page(run);
    assert.equal(p.status, "done");
    assert.equal(p.jobs[1].done[0].text, "By the computer");
    assert.match(events(run), /Your home took over "Find" with OpenRouter, carrying on after 1 finished/);
  });

  test("a job for another AI waits for its computer, and the user is told both things", async () => {
    await add();
    const a = pair("Office PC", "Claude");
    for (const x of core.teamPage(1)!.agents) core.edit("save-agent", { team: 1, id: x.id, version: x.version, name: x.name, instructions: "x", mainAi: "Claude", backupAi: null });
    const run = ask();
    home.clock.now += 2 * HOUR;
    assert.equal(await works(), 0);
    assert.match(waits(run), /^Waiting for Office PC, which is offline\. Turn it on, or add another computer\. Your home can't do it by itself, because it only has OpenRouter\. To let it, choose "Any AI" for Lead on the team's page, under Change\.$/);
    void a;
  });

  test("as a backup it only steps in when the main AI is out of capacity, never because its computer is off", async () => {
    await add();
    const a = pair("Office PC", "Claude");
    const leadId = core.teamPage(1)!.agents.find((x) => x.role === "lead")!.id;
    const now = core.teamPage(1)!.agents.find((x) => x.id === leadId)!;
    core.edit("save-agent", { team: 1, id: leadId, version: now.version, name: now.name, instructions: "Lead", mainAi: "Claude", backupAi: "OpenRouter" });
    ask();
    home.clock.now += 2 * HOUR;
    assert.equal(await works(), 0);
    on = [a];
    const { job } = core.next(a, false, [], on) as { job: Job };
    core.giveBack(a, { job: job.id, handover: job.handover, ai: "Claude", why: "limit", until: home.clock.now + 5 * HOUR, message: "" });
    home.clock.now += 1;
    await own.due();
    home.clock.now += ALONE;
    await own.step();
    assert.equal(router.questions.length, 1);
  });

  test("a job that may need the web waits for a computer", async () => {
    await add();
    const mia = core.teamPage(1)!.agents.find((x) => x.role === "member")!;
    core.edit("save-tools", { team: 1, agent: mia.id, before: { tools: mia.tools, asks: mia.asks }, tools: ["web"], asks: [] });
    const run = ask();
    await works();
    assert.equal(router.questions.length, 1, "only the lead's plan");
    assert.match(waits(run), /^No computer is added yet\. Add one to start\. Your home can't do it by itself, because it may need the web or a client's tools\.$/);
    const a = pair("Office PC", "Claude");
    on = [a];
    assert.equal(core.next(a, false, [], on).status, "job");
  });

  test("a check of results with links waits for a computer, which can open them", async () => {
    await add();
    core.edit("add-reviewer", { team: 1 });
    const a = pair("Office PC", "Claude");
    on = [a];
    const run = ask();
    lead(a, 1);
    const { job } = core.next(a, false, [], on) as { job: Job };
    core.save(a, { job: job.id, handover: job.handover, ai: "Claude", n: 1, item: { title: "R1", text: "T", points: [], sources: [{ url: "https://shop.example/flour", title: "A shop", readAt: "2027-01-04T08:00:00Z" }], decisions: [], questions: [] } });
    core.finish(a, { job: job.id, handover: job.handover, ai: "Claude" });
    on = [];
    assert.equal(await own.due(), null);
    assert.match(waits(run), /Office PC, which is offline.*Your home can't do it by itself, because it can't open the links that have to be checked\.$/);
  });

  test("a member that is tied to a computer is never done by the home", async () => {
    await add();
    const a = pair("Office PC", "Claude");
    const mia = core.teamPage(1)!.agents.find((x) => x.role === "member")!;
    assert.deepEqual(core.teamPage(1)!.computers.map((c) => c.name), ["Office PC"], "the home isn't a computer to choose");
    core.edit("save-tie", { team: 1, agent: mia.id, before: null, only: true, helpers: [a] });
    const run = ask();
    await own.due();
    home.clock.now += ALONE;
    await works();
    assert.equal(router.questions.length, 1);
    assert.match(waits(run), /Office PC, which is offline/);
  });

  test("a computer can't take the home's name before the home has it either", async () => {
    pair("Your home", "Claude");
    await add();
    assert.deepEqual(core.overview(on).helpers.map((h) => h.name), ["Your home (2)"]);
  });

  test("it isn't one of the computers on the page, can't be removed as one, and nobody else gets its name", async () => {
    await add();
    const id = core.ownIs()!;
    assert.deepEqual(core.overview(on).helpers, []);
    assert.equal(core.removeHelper(id), false);
    assert.ok(core.overview(on).own);
    pair("Your home", "Claude");
    assert.deepEqual(core.overview(on).helpers.map((h) => h.name), ["Your home (2)"]);
  });
});

describe("when the key is the problem", () => {
  test("a refused key stops the home, not the work, until the user changes it", async () => {
    await add();
    const run = ask();
    router.limit = null;
    await works();
    const o = core.overview(on).own!;
    assert.match(o.problem, /^This OpenRouter key has no spending limit\. Set one for it at openrouter\.ai, under Keys\. Fix that, or give your home another key, then press Try again\.$/);
    assert.equal(page(run).status, "working");
    assert.match(waits(run), /no spending limit/);
    assert.equal(await own.due(), null);
    router.limit = 10;
    assert.equal(core.tryAgain(o.id), true);
    assert.equal(core.overview(on).own!.problem, "");
    await works();
    assert.equal(page(run).status, "done");
  });

  test("and another key or model is tried at once", async () => {
    await add();
    ask();
    router.limit = null;
    await works();
    assert.notEqual(core.overview(on).own!.problem, "");
    router.limit = 10;
    await own.set({ do: "on", ai: "OpenRouter", key: "", model: MODEL });
    assert.equal(core.overview(on).own!.problem, "");
    assert.ok(await works() > 3);
  });

  test("a key that is used up rests, and is tried again later", async () => {
    await add();
    const run = ask();
    router.left = 0;
    await works();
    assert.match(waits(run), /used up or has to wait\. It is tried again in about/);
    assert.equal(router.questions.length, 0);
    router.left = 5;
    home.clock.now = core.nextWake()!;
    core.tick();
    await works();
    assert.equal(page(run).status, "done");
  });

  test("what opens the key can't be reached: nothing is lost, and it waits a minute before it tries again", async () => {
    await add();
    let down = true;
    core = home.reopen();
    own = ownWork({ ...home, core }, { url: router.url, store: { get: async (k) => { if (down) throw new Error("down"); return home.keys.get(k) ?? null; }, put: async () => {}, delete: async () => {} } });
    const run = ask();
    assert.equal(await works(), 1);
    assert.equal(await own.due(), home.clock.now + 60_000);
    down = false;
    home.clock.now += 60_000;
    await works();
    assert.equal(page(run).status, "done");
  });

  test("after its hours for one day it goes on the next day", async () => {
    await add();
    const run = ask();
    core.ownUsed(OWN_DAY);
    const tomorrow = (Math.floor(home.clock.now / DAY) + 1) * DAY;
    assert.equal(await own.due(), tomorrow);
    assert.equal(await works(), 0);
    assert.match(waits(run), /did its 6 hours for today/);
    home.clock.now = tomorrow;
    await works();
    assert.equal(page(run).status, "done");
  });
});

describe("a picture with every computer off", () => {
  const mia = () => core.teamPage(1)!.agents.find((x) => x.name === "Mia")!;
  const begin = async () => {
    await add();
    core.edit("save-agent", { team: 1, id: mia().id, version: mia().version, name: "Mia", instructions: "Draws.", pictures: true, mainAi: "any" });
    router.does = paints;
    return ask("A sign for a made-up bakery");
  };
  const sign = (run: number) => page(run).jobs.find((j) => j.kind === "member")!;

  test("it is made, kept in parts and shown, and nobody on the way may keep it", async () => {
    const run = await begin();
    await works();
    assert.equal(page(run).status, "done", waits(run));
    const [d] = sign(run).done;
    assert.equal(Buffer.from(core.madeShown(run, d.picture!)!.data).toString("base64"), router.draws({}));
    assert.deepEqual(router.drawn, [{ model: "krea/krea-2-medium", prompt: "A loaf on a sign", aspect_ratio: "3:2", response_format: "b64_json", provider: { data_collection: "deny", zdr: true } }]);
    assert.ok(router.questions.every((q) => !JSON.stringify(q).includes("iVBORw0KGgo") || q.messages.some((m: { role: string }) => m.role === "user")));
  });

  test("a JPEG is shown as one, and saved under its own ending", async () => {
    router.draws = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]).toString("base64");
    const run = await begin();
    await works();
    const there = plainHome(home, own), site = { password: PASSWORD, now: () => home.clock.now }, same = { "Sec-Fetch-Site": "same-origin", "X-Page": VERSION };
    const me = await handle(new Request("https://home.example.test/sign-in", { method: "POST", headers: same, body: `password=${PASSWORD}` }), site, there);
    const got = await handle(new Request(`https://home.example.test/api/runs/${run}/pictures/${sign(run).done[0].picture}`, { headers: { ...same, Cookie: me.headers.get("Set-Cookie")!.split(";")[0] } }), site, there);
    assert.deepEqual([got.headers.get("content-type"), got.headers.get("content-disposition")], ["image/jpeg", 'inline; filename="picture.jpg"']);
  });

  test("no picture is no result: refused, it is tried a few times and then said", async () => {
    router.draws = () => 400;
    const run = await begin();
    await works(40);
    assert.equal(sign(run).done.length, 0);
    assert.match(events(run) + waits(run) + JSON.stringify(page(run)), /made no picture/);
    assert.ok(router.drawn.length <= 6, `${router.drawn.length} asked for`);
  });

  test("something that is no picture isn't kept, and one result asks for two at most", async () => {
    router.draws = () => Buffer.from("<html>not a picture</html>").toString("base64");
    const run = await begin();
    router.does = (body) => (JSON.stringify(body).includes("This result is a picture.") && body.messages.length < 9 ? { calls: [{ name: "make_picture", input: { description: "Again", shape: "1:1" } }] } : paints(body));
    await own.step(), await own.step();
    const heard = JSON.stringify(router.questions.at(-1));
    assert.match(heard, /couldn't be used/);
    assert.match(heard, /No more pictures can be made/);
    assert.equal(router.drawn.length, 2);
    assert.equal(sign(run).done.length, 0);
  });

  test("nobody there who makes it: it waits and is tried again, and the AI isn't blamed for it", async () => {
    router.draws = () => 404;
    const run = await begin();
    await works();
    assert.match(waits(run), /OpenRouter/);
    assert.ok(!events(run).includes("made no picture"));
    router.draws = () => "iVBORw0KGgoAAAAA";
    home.clock.now += 20 * 60_000;
    await works();
    assert.equal(page(run).status, "done", waits(run));
  });
});
