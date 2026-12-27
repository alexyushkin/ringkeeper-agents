// Files and pictures that come with one request: only that work gets them, and they go when it is deleted.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { handle } from "../src/app.ts";
import type { Core } from "../src/core.ts";
import { Problem } from "../src/shared/check.ts";
import type { GivenJob, Job } from "../src/shared/types.ts";
import { PASSWORD, plainHome } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

let home: TestHome, core: Core, helper: number, bakery: number, garage: number, asked = 0;
const PICTURE = "/9j/" + "A".repeat(400);
const file = (title: string, text = `TEXT of ${title}`) => ({ kind: "file", title, text });
const picture = (title: string) => ({ kind: "picture", title, picture: PICTURE });
const once = () => `request-${++asked}`.padEnd(12, "x");
const ask = (team: number, files: unknown = []) => core.ask(team, "Sum this up", once(), false, undefined, files).id;
const take = (): Job => (core.next(helper) as { job: Job }).job;
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: "ai-one" });
const give = (lead: Job, reads: number[], more: Partial<GivenJob> = {}) =>
  core.finish(helper, { ...stamp(lead), move: { do: "give_work", jobs: [{ member: "Mia", title: "Read", instructions: "I", items: 1, reads, ...more }] } });
const all = () => JSON.stringify(["documents", "pictures"].map((t) => home.sql(`SELECT * FROM ${t}`)));

beforeEach(() => {
  home = testHome();
  core = home.core;
  core.addPairing("code");
  helper = core.pair("code", "key", "Laptop A", ["ai-one"])!.id;
  bakery = core.edit("add-team", { name: "Research", newClient: "Harbor Bakery" }).id;
  garage = core.edit("add-team", { name: "Garage team", newClient: "Hilltop Garage" }).id;
});

describe("files with one request", () => {
  test("the lead sees them first and marked, a member gets the ones it is given, whole", () => {
    core.edit("save-document", { team: bakery, kind: "note", title: "Hours", text: "Open at 7" });
    const run = ask(bakery, [file("offer.pdf", "O".repeat(300)), picture("window.jpg")]);
    const lead = take();
    assert.deepEqual(lead.shelf!.map((s) => [s.n, s.kind, s.title, s.withRequest]), [[1, "file", "offer.pdf", true], [2, "picture", "window.jpg", true], [3, "note", "Hours", undefined]]);
    assert.equal(lead.shelf![0].start.length, 200);
    give(lead, [1, 2]);
    const member = take();
    assert.deepEqual(member.reads!.map((r) => [r.title, r.text.length]), [["offer.pdf", 300], ["window.jpg", 38]]);
    assert.doesNotMatch(JSON.stringify(member), /Hours|Open at 7/);
    assert.deepEqual(core.runPage(run)!.files, [{ id: 2, kind: "file", title: "offer.pdf", size: 300 }, { id: 3, kind: "picture", title: "window.jpg", size: 38 }]);
    assert.match(core.runPage(run)!.events[0].text, /with 2 files/);
  });

  test("no other work sees them, of this team or another, and the team's page doesn't list them", () => {
    const run = ask(bakery, [file("offer.pdf", "ONLY-HERE")]);
    give(take(), [1]);
    take();
    core.stop(run);
    for (const team of [bakery, garage]) {
      ask(team);
      const lead = take();
      assert.deepEqual(lead.shelf, []);
      assert.doesNotMatch(JSON.stringify(lead), /ONLY-HERE|offer/);
    }
    assert.deepEqual(core.teamPage(bakery)!.documents, []);
  });

  test("they can't be shared or changed", () => {
    const sister = core.edit("add-team", { name: "Shop", client: core.teamPage(bakery)!.client.id }).id;
    const run = ask(bakery, [file("offer.pdf")]), before = all();
    const page = core.documentPage(bakery, 1)!;
    assert.deepEqual([page.forWork, page.canShareWith], [run, []]);
    assert.throws(() => core.edit("share", { team: bakery, id: 1, to: sister }), Problem);
    assert.throws(() => core.edit("save-document", { team: bakery, kind: "file", id: 1, version: 1, title: "x", text: "y" }), Problem);
    assert.equal(core.documentPage(garage, 1), null);
    assert.equal(all(), before);
  });

  test("they go when the work is deleted, and the team's own stay", () => {
    core.edit("save-document", { team: bakery, kind: "note", title: "Hours", text: "Open at 7" });
    const run = ask(bakery, [file("offer.pdf", "ONLY-HERE"), picture("window.jpg")]);
    core.stop(run);
    core.deleteRun(run);
    assert.doesNotMatch(all(), /ONLY-HERE|offer|window|\/9j\//);
    assert.deepEqual(core.teamPage(bakery)!.documents.map((d) => d.title), ["Hours"]);
  });

  test("two of one name are told apart, also from the team's", () => {
    core.edit("save-document", { team: bakery, kind: "file", title: "offer.pdf", text: "The team's" });
    assert.deepEqual(core.runPage(ask(bakery, [file("offer.pdf", "A"), file("Offer.pdf", "B")]))!.files.map((f) => f.title), ["offer.pdf (2)", "Offer.pdf (3)"]);
  });

  test("one that can't be used stops the request, with its name, and nothing is kept", () => {
    const before = all();
    for (const [files, why] of [
      [[file("good.txt"), file("keys.txt", "key: sk-ant-api03-" + "a1B2c3D4".repeat(10))], /keys\.txt seems to hold a key or password/],
      [[file("empty.txt", " ")], /empty\.txt is empty/], [[file("long.txt", "x".repeat(100_001))], /long\.txt is too long/],
      [[{ kind: "picture", title: "p.png", picture: "iVBORw0KGgo=" }], /isn't readable/], [Array.from({ length: 11 }, (_, i) => file(`${i}.txt`)), /At most 10/], ["no list", /Reload/], [[null], /name/],
    ] as [unknown, RegExp][]) assert.throws(() => ask(bakery, files), (e) => e instanceof Problem && why.test(e.message), String(why));
    assert.equal(all(), before);
    assert.deepEqual(core.overview().runs, []);
  });

  test("asking again, because the answer was lost, adds nothing", () => {
    const o = once(), go = () => core.ask(bakery, "Sum this up", o, false, undefined, [file("offer.pdf")]).id;
    assert.equal(go(), go());
    assert.equal(home.sql("SELECT COUNT(*) AS n FROM documents")[0].n, 1);
  });

  test("a home from before gets the column, and its files stay the team's", () => {
    core.edit("save-document", { team: bakery, kind: "note", title: "Hours", text: "Open at 7" });
    home.sql("ALTER TABLE documents DROP COLUMN only_run");
    home.sql("UPDATE settings SET value = '16' WHERE key = 'version'");
    core = home.reopen();
    assert.deepEqual(core.teamPage(bakery)!.documents.map((d) => d.title), ["Hours"]);
    assert.equal(core.runPage(ask(bakery, [file("offer.pdf")]))!.files.length, 1);
  });

  test("ten big pictures fit into one request, and only from the user's page", async () => {
    let cookie = "";
    const send = (path: string, body: string, type = "application/json", site = "same-origin") => handle(new Request("https://home.example.test" + path, { method: "POST", body, headers: { Cookie: cookie, "Sec-Fetch-Site": site, "Content-Type": type, "X-Page": "x" } }), { password: PASSWORD, now: () => home.clock.now }, plainHome(home));
    cookie = (await send("/sign-in", new URLSearchParams({ password: PASSWORD }).toString(), "application/x-www-form-urlencoded")).headers.get("Set-Cookie")!.split(";")[0];
    const body = JSON.stringify({ team: bakery, request: "Compare them", once: once(), files: Array.from({ length: 10 }, (_, i) => ({ kind: "picture", title: `${i}.jpg`, picture: "/9j/" + "A".repeat(599_996) })) });
    assert.equal((await send("/api/runs", body, undefined, "cross-site")).status, 403);
    assert.equal((await send("/api/runs", body)).status, 200);
    assert.equal(home.sql("SELECT COUNT(*) AS n FROM pictures")[0].n, 10);
  });
});
