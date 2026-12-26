// Several jobs at the same time on one computer, with two AIs, and jobs that wait for others.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { practiceAi } from "../src/ai.ts";
import type { Ai, Brief, Practice } from "../src/ai.ts";
import { question, shapeFor } from "../../home/src/shared/question.ts";
import { Store } from "../src/store.ts";
import { World, asked, quickAi, runHelper, setPractice, sleep, until } from "./kit.ts";

let w: World;
beforeEach(async () => {
  w = await new World().open();
});
afterEach(() => w.close());

const BOTH = ["Practice AI one", "Practice AI two"];
const GOAL = "Find 3 suppliers and 3 ovens, then compare them";
const ask = (goal = GOAL) => w.home.core.ask(1, goal, `once-${Math.random().toString(36).slice(2)}-x`).id;
const jobs = (run: number) => w.page(run).jobs.filter((j) => j.kind === "member");
const both = (practice: Practice = {}) => w.pair("Laptop A", "one", practice, BOTH);

/** Two made-up AIs, noting what each was asked and what else was going on. */
function watched(slow: number) {
  const seen: { ai: string; brief: Brief; folder: string; alongside: string[] }[] = [];
  const now = new Set<string>();
  const ais = (["one", "two"] as const).map((which): Ai => {
    const real = quickAi(which, slow);
    return {
      name: real.name,
      async ask(brief, own, signal) {
        const step = `${brief.goal}: ${brief.title}, result ${brief.n}`;
        seen.push({ ai: real.name, brief, folder: own, alongside: [...now] });
        now.add(step);
        try {
          return await real.ask(brief, own, signal);
        } finally {
          now.delete(step);
        }
      },
    };
  });
  return { ais, seen };
}

test("two jobs side by side on two AIs, then the one that waited for both, each result made once", async () => {
  const run = ask();
  const a = await both();
  const { ais, seen } = watched(30);
  w.start(a.folder, "one", ais, 2);
  await until("the answer", () => w.page(run).status === "done");
  const [suppliers, ovens, compare] = jobs(run);
  assert.deepEqual([suppliers, ovens, compare].map((j) => j.done.map((d) => d.n)), [[1, 2, 3], [1, 2, 3], [1]]);
  assert.equal(seen.length, 9, "seven results and the lead's two turns");
  assert.ok(seen.some((s) => s.alongside.length), "some of it was done at the same time");
  assert.ok(seen.every((s) => s.alongside.every((t) => !t.includes(`: ${s.brief.title},`))), "but never two results of one job");
  assert.notEqual(suppliers.done[0].ai, ovens.done[0].ai, "each AI took one");
  assert.match(compare.done[0].text, /It was given "Find 3 suppliers" and "Find 3 ovens"/);
  assert.ok(seen.filter((s) => s.brief.title !== compare.title && s.brief.kind === "member").every((s) => !s.brief.results.length));
  // Each worked in a folder of its own, where it found only its own files.
  assert.equal(new Set(seen.map((s) => s.folder)).size, 5);
  assert.match(ovens.done[1].text, /Files it found: member-1\.txt\./);
});

test("two laptops share a run: one job each, and the last one waits for both", async () => {
  const run = ask();
  const a = await w.pair("Laptop A", "one");
  const b = await w.pair("Laptop B", "two");
  w.start(a.folder, "one", [quickAi("one", 200)]);
  w.start(b.folder, "two", [quickAi("two", 200)]);
  await until("the answer", () => w.page(run).status === "done");
  const [suppliers, ovens, compare] = jobs(run);
  assert.notEqual(suppliers.done[0].helper, ovens.done[0].helper);
  assert.ok(compare.done[0].savedAt >= Math.max(suppliers.done[2].savedAt, ovens.done[2].savedAt));
});

test("the helper is killed at two jobs and started again: both carry on, and only what was under way is made again", async () => {
  const run = ask();
  const a = await both({ at: { 2: "hang" } });
  const first = runHelper(["start", "--folder", a.folder]);
  w.processes.push(first.child);
  await until("both jobs to be at result 2", () => asked(a.folder).filter((s) => s === "2").length === 2 && jobs(run).slice(0, 2).every((j) => j.done.length === 1));
  assert.equal(new Store(a.folder).state().jobs.length, 2);
  first.child.kill("SIGKILL");
  await first.ended;
  setPractice(a.folder, {});
  const again = runHelper(["start", "--folder", a.folder]);
  w.processes.push(again.child);
  await until("the answer", () => w.page(run).status === "done");
  assert.match(again.out(), /Carrying on with "Find 3 suppliers" and "Find 3 ovens"/);
  const steps = asked(a.folder).filter((s) => s !== "lead");
  assert.deepEqual([steps.filter((s) => s === "2").length, steps.length], [4, 9]);
});

test("no internet for a while: both jobs go on here, and each result is sent once", async () => {
  const run = ask();
  const a = await both();
  const { ais, seen } = watched(100);
  const made = () => seen.filter((s) => s.brief.kind === "member").length;
  w.start(a.folder, "one", ais, 2);
  await until("a result of each", () => jobs(run).slice(0, 2).every((j) => j.done.length) && jobs(run).length === 3);
  w.home.net.down = true;
  await until("both to be done here", () => new Store(a.folder).state().jobs.every((j) => !j.left.length));
  assert.equal(made(), 6);
  await sleep(150);
  w.home.net.seen.length = 0;
  const before = jobs(run).reduce((n, j) => n + j.done.length, 0);
  w.home.net.down = false;
  await until("the answer", () => w.page(run).status === "done");
  assert.equal(w.home.net.seen.filter((s) => s.startsWith("POST /helper/save")).length, 7 - before);
  assert.equal(made(), 7);
});

test("one AI runs out of capacity: its job goes to the other one here, and the other job isn't disturbed", async () => {
  const run = ask();
  const a = await both();
  const { ais, seen } = watched(30);
  let out = false;
  const [one, two] = ais;
  const tired: Ai = { name: one.name, ask: (brief, folder, signal) => brief.kind === "member" && brief.n === 2 ? ((out = true), Promise.resolve({ status: "limit", until: Date.now() + 3_600_000, message: "The AI reached its usage limit." })) : one.ask(brief, folder, signal) };
  w.start(a.folder, "one", [tired, two], 2);
  await until("the answer", () => w.page(run).status === "done");
  assert.ok(out);
  assert.deepEqual(jobs(run).map((j) => j.done.length), [3, 3, 1]);
  assert.equal(seen.filter((s) => s.brief.kind === "member").length, 7, "nothing finished was made again");
  const after = seen.slice(seen.findIndex((s) => s.ai === two.name));
  assert.ok(after.filter((s) => s.brief.n > 1).every((s) => s.ai === two.name));
});

test("stopped by the user: both AIs are stopped, and there is room for the next request", async () => {
  const run = ask();
  const a = await both({ at: { 1: "hang" } });
  w.start(a.folder, "one", BOTH.map((_, i) => practiceAi(i ? "two" : "one", a.folder)), 2);
  await until("both to work", () => asked(a.folder).length === 3);
  setPractice(a.folder, {});
  w.home.core.stop(run);
  const next = ask("Find 1 supplier");
  await until("the next answer", () => w.page(next).status === "done");
});

test("a job of another team waits here until this team's jobs are over, also if the home hands it out", async () => {
  const other = w.home.core.edit("add-team", { name: "Other", client: 1 }).id;
  const run = ask();
  w.home.core.ask(other, "Find 2 boxes", "once-for-the-other-team");
  const a = await both();
  // A home gone wrong: it no longer knows which team this computer works for.
  const next = w.home.core.next.bind(w.home.core);
  w.home.core.next = (helper, started) => {
    const held = w.home.sql("SELECT id, hold_until FROM tasks WHERE status = 'working'");
    w.home.sql("UPDATE tasks SET helper_id = -1 WHERE status = 'working'");
    const got = next(helper, started);
    for (const h of held) w.home.sql("UPDATE tasks SET helper_id = ? WHERE id = ?", a.settings.id, h.id);
    return got;
  };
  const { ais, seen } = watched(30);
  w.start(a.folder, "one", ais, 2);
  let bothHeld = false;
  await until("both answers", () => {
    bothHeld ||= new Set(new Store(a.folder).state().jobs.map((j) => j.teamId)).size > 1;
    return w.home.core.overview().runs.every((r) => r.status === "done");
  });
  assert.equal(w.page(run).status, "done");
  assert.ok(bothHeld, "the home did hand out both");
  for (const s of seen) assert.ok(s.alongside.every((t) => t.startsWith(s.brief.goal)), `${s.brief.title} next to ${s.alongside.join(", ")}`);
});

test("a home from before this: one job at a time, each step once", async () => {
  const run = ask();
  const a = await both();
  const next = w.home.core.next.bind(w.home.core);
  // It doesn't look at what the helper is at, and doesn't say the team or the AI.
  w.home.core.next = (helper, started) => {
    const got = next(helper, started);
    if (got.status === "job") {
      delete got.job.teamId;
      delete got.job.ai;
    }
    return got;
  };
  const { ais, seen } = watched(30);
  w.start(a.folder, "one", [ais[0]], 2);
  await until("the answer", () => w.page(run).status === "done");
  assert.equal(seen.length, 9);
  assert.ok(seen.every((s) => !s.alongside.length));
});

test("pairing with two AIs and a number of jobs; a wrong number or name is explained", async () => {
  const folder = w.folder();
  w.home.core.addPairing(createHash("sha256").update("ABCD2345").digest("hex"));
  const pair = (...more: string[]) => runHelper(["pair", w.home.url, "ABCD2345", "--folder", folder, "--name", "Laptop A", ...more]);
  const [number, name] = [pair("--at-once", "11"), pair("--ai", "one", "--ai", "three")];
  assert.notEqual(await number.ended, 0);
  assert.match(number.out(), /whole number from 1 to 10/);
  assert.notEqual(await name.ended, 0);
  assert.match(name.out(), /one, two, claude, codex, openrouter, openai, gemini, grok, groq, mistral, minimax, gemini-free or ollama/);
  const good = pair("--ai", "one", "--ai", "two", "--at-once", "3");
  assert.equal(await good.ended, 0, good.out());
  const s = new Store(folder).settings()!;
  assert.deepEqual([s.ais, s.atOnce], [BOTH, 3]);
  assert.deepEqual(w.home.core.overview().helpers[0].ais, BOTH);
});

test("what an older helper kept on this computer is still read", async () => {
  const folder = w.folder();
  writeFileSync(join(folder, "settings.json"), JSON.stringify({ home: "http://127.0.0.1:1", key: "k", id: 1, name: "Laptop A", ai: "Claude" }));
  writeFileSync(join(folder, "state.json"), JSON.stringify({ job: { id: 7 }, unsent: [{ to: "finish", body: { job: 7 } }] }));
  const store = new Store(folder);
  assert.deepEqual(store.settings(), { home: "http://127.0.0.1:1", key: "k", id: 1, name: "Laptop A", ais: ["Claude"], atOnce: 2 });
  assert.deepEqual(store.state(), { jobs: [{ id: 7 }], unsent: [{ to: "finish", body: { job: 7 } }], change: null });
  writeFileSync(join(folder, "state.json"), JSON.stringify({ job: null, unsent: [] }));
  assert.deepEqual(store.state(), { jobs: [], unsent: [], change: null });
});

test("after something was sent back the lead suggests a rule, and once the user says yes the next work is told", async () => {
  w.home.core.edit("add-reviewer", { team: 1 });
  const run = ask("Find 3 suppliers, send back 2 and learn from it");
  const a = await both();
  const { ais, seen } = watched(5);
  w.start(a.folder, "one", ais, 1);
  await until("the answer", () => w.page(run).status === "done");
  const [l] = w.page(run).learned;
  assert.deepEqual([l.state, l.suggested, l.agent?.name, l.text], ["asked", true, "Mia", "Name the address in each result (Made-up result 2)."]);
  w.home.core.edit("keep-rule", { team: 1, id: l.id, keep: true, agent: l.agent!.id });
  seen.length = 0;
  const next = ask("Find 2 ovens");
  await until("the next answer", () => w.page(next).status === "done");
  for (const { brief } of seen) assert.deepEqual(brief.lessons, brief.kind === "member" ? [l.text] : [], brief.kind);
});

test("a described team is proposed on a computer, saved, and does its first work", async () => {
  const a = await both();
  const { ais, seen } = watched(5);
  w.start(a.folder, "one", ais, 1);
  const { core } = w.home;
  const run = core.design({ request: "every Monday read the web for ovens", client: 1, once: "described-one" }).id;
  await until("the proposal", () => w.page(run).status === "done");
  assert.equal(seen.length, 1, "it takes one question");
  const { team } = w.page(run).proposal!;
  assert.deepEqual([team!.members.map((m) => m.web), team!.schedules.map((s) => s.picked), team!.limits.minutes, team!.reviewer?.name], [[true, false], [{ every: "week", days: [1], time: "08:00" }], 1_440, "Rae"]);
  const { id } = core.edit("make-team", { plan: { ...team, members: team!.members.map((m) => ({ ...m, web: false })) }, client: 1, run, tz: "UTC" });
  const first = core.ask(id, team!.request, "first-request").id;
  await until("its first answer", () => w.page(first).status === "done");
  assert.equal(w.page(first).jobs[0].member, "Lead");
});

test("what a real AI would be asked for a new team, and the shape it answers in", () => {
  const b = { kind: "lead", design: true, goal: "GOAL", member: { name: "Lead", instructions: "HOW", version: 1 }, feedback: [] } as unknown as Brief;
  assert.match(question(b), /HOW[\s\S]*GOAL[\s\S]*never use the client's own tools as well[\s\S]*smallest team/);
  const { name, shape } = shapeFor(b);
  assert.equal(name, "team", "Codex keeps the shapes apart by this name");
  // Some providers accept an object only if every field in it is asked for and no others are allowed.
  const strict = (s: { type?: unknown; properties?: Record<string, never>; required?: string[]; additionalProperties?: boolean; items?: never }): void => {
    if (s.properties) {
      assert.deepEqual([s.required, s.additionalProperties], [Object.keys(s.properties), false]);
      Object.values(s.properties).forEach(strict);
    }
    if (s.items) strict(s.items);
  };
  strict(shape as never);
});
