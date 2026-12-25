// The whole of M4 in one go, on Cloudflare's simulator: a team thought up from a description learns from the user and from
// its own work, starts by itself, tells the phone when it needs the user, and goes to another client as a file that says
// nothing about the first one. The AIs and the phone are made up.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import type { Overview } from "../../home/src/core.ts";
import type { TeamPlan } from "../../home/src/shared/plan.ts";
import type { TeamPage } from "../../home/src/teams.ts";
import { Phone } from "../../home/test/phone.ts";
import type { Ai, Brief } from "../src/ai.ts";
import { HomeClient } from "../src/client.ts";
import { Helper, TIMING } from "../src/helper.ts";
import { openLive } from "../src/live.ts";
import { Store } from "../src/store.ts";
import { everything, quickAi, until } from "./kit.ts";
import { SimulatedHome } from "./simulated-home.ts";

const CLIENT = "Harbor Bakery", RULE = "From now on, write prices in euros.", DAILY = "Look at the ovens again for 2 shops, always send back 1";
let home: SimulatedHome, phone: Phone, key = "";
const wrong: string[] = [];
const place = createServer((req, res) => {
  const parts: Buffer[] = [];
  req.on("data", (b: Buffer) => parts.push(b));
  req.on("end", () => {
    try {
      const r = phone.take(new Headers(req.headers as Record<string, string>), Buffer.concat(parts), key, Date.now());
      res.writeHead(r.status, r.headers).end();
    } catch (e) {
      wrong.push((e as Error).message);
      res.writeHead(400).end();
    }
  });
});
const running: { helper: Helper; done: Promise<unknown> }[] = [];
before(async () => {
  await new Promise<void>((done) => place.listen(0, "127.0.0.1", done));
  const address = `http://127.0.0.1:${(place.address() as AddressInfo).port}`;
  phone = new Phone(`${address}/made-up`);
  home = await new SimulatedHome(address).open();
});
after(async () => {
  for (const r of running) r.helper.stop();
  await Promise.all(running.map((r) => r.done));
  await home?.close();
  place.closeAllConnections();
  place.close();
});

/** Every step an AI was asked for, by the request it belongs to. */
const briefs: Brief[] = [];
const ai: Ai = { ...quickAi("one"), ask: (brief, ...more) => (briefs.push(brief), quickAi("one").ask(brief, ...more)) };
const of = (goal: string) => briefs.filter((b) => b.goal === goal);
const overview = () => home.api<Overview>("overview");
const done = (run: number, status = "done") => until(`work ${run} to be ${status}`, async () => (await home.page(run)).status === status);

test("a described team learns, starts by itself, alerts the phone, and goes to another client without a trace of the first", { timeout: 300_000 }, async (t) => {
  const folder = await home.addComputer("Laptop A", "one");
  const settings = new Store(folder).settings()!;
  const helper = new Helper({ store: new Store(folder), client: new HomeClient(settings), key: settings.key, ais: [ai], atOnce: 1, say: () => {}, timing: { ...TIMING, retry: [50, 200] }, live: (look) => openLive(settings, look) });
  running.push({ helper, done: helper.run().catch((e: unknown) => e) });
  await until("the laptop", () => home.online("Laptop A"));
  key = (await home.api<{ key: string }>("alerts/key", {})).key;
  await home.api("alerts/on", { ...phone.subscription(), name: "Android phone, Chrome", before: 0 });

  // Described, proposed, changed by the user, saved.
  const { id: thought } = await home.api<{ id: number }>("new-team", { request: `Every Monday look at ovens for ${CLIENT}`, newClient: CLIENT, once: crypto.randomUUID() });
  await done(thought);
  const { client, team: plan } = (await home.page(thought)).proposal!;
  assert.equal((await overview()).teams.length, 1, "only the home's first team so far");
  const team = await home.edit("make-team", { plan: { ...plan, name: `${CLIENT} ovens` }, client, run: thought, tz: "UTC" });
  const page = (id = team) => home.api<TeamPage>(`teams/${id}`);
  const [schedule] = (await page()).schedules;
  assert.deepEqual([schedule.paused, (await page()).client.name], [true, CLIENT]);
  await until("the alert that turns up when alerts start", () => phone.got.length > 0);

  // What the user says from now on is a rule at once. What the lead works out waits for a yes, also while the home restarts.
  const first = `Find 2 ovens, send back 1 and learn from it. ${RULE}`;
  const run = (await home.ask(first, team)).id;
  await done(run);
  assert.deepEqual((await page()).rules.map((r) => r.text), [RULE]);
  await home.restart();
  await until("the laptop to reconnect", () => home.online("Laptop A"));
  const [lesson] = (await page()).asked;
  assert.deepEqual([lesson.suggested, lesson.agent?.name], [true, "Mia"]);
  assert.ok(of(first).every((b) => !b.lessons.length), "a suggestion is used by nobody");
  await home.edit("keep-rule", { team, id: lesson.id, keep: true, agent: lesson.agent!.id });

  // Turned on for the next full minute. The home starts the team by itself. Both the rule and the lesson go along, each to whom it is for.
  const soon = new Date(Date.now() + 65_000), time = soon.toISOString().slice(11, 16);
  await home.edit("save-schedule", { team, id: schedule.id, request: DAILY, every: "day", time, tz: "UTC" });
  await home.edit("pause-schedule", { team, id: schedule.id, paused: false });
  const own = await until("the home to start the team", async () => (await overview()).runs.find((r) => r.scheduled), 120);
  t.diagnostic(`It was due at ${time}:00 and started ${Math.round((own.startedAt - Date.parse(`${soon.toISOString().slice(0, 16)}:00Z`)) / 1000)} s later`);
  await until("the user to be needed", async () => (await overview()).needs.some((n) => n.run === own.id));
  assert.deepEqual([own.team, own.request], [`${CLIENT} ovens`, DAILY]);
  for (const b of of(DAILY)) assert.deepEqual([b.kind, b.rules, b.lessons], [b.kind, [RULE], b.kind === "member" ? [lesson.text] : []]);
  assert.ok(of(DAILY).some((b) => b.kind === "review"));

  // The phone hears that the team needs the user, and nothing about the work. The decision is made on the page.
  const alert = await until("the alert", () => phone.got.find((g) => g.to.includes(`/work/${own.id}`)));
  assert.deepEqual(wrong, []);
  assert.equal(alert.title, `${CLIENT} ovens`);
  assert.doesNotMatch(alert.body, /oven|euro|made-up|Mia/i);
  const stopped = (await home.page(own.id)).jobs.find((j) => j.kind === "member")!;
  await home.api(`runs/${own.id}/decide`, { job: stopped.id, n: 1, version: stopped.done.find((d) => d.n === 1)!.version, do: "accept" });
  await done(own.id);
  assert.equal((await overview()).runs.filter((r) => r.scheduled).length, 1, "it started once");

  // The same team for another client, from the file: nothing of the first client, of its rules or of its lessons goes along.
  const text = JSON.stringify((await home.api<{ plan: TeamPlan }>(`teams/${team}/file`)).plan);
  assert.doesNotMatch(text, /harbor|bakery|euro|Name the address/i);
  const read = await home.api<TeamPlan>("team-file", { text: JSON.stringify(await home.api<object>(`teams/${team}/save`)) });
  const other = await home.edit("make-team", { plan: read, newClient: "Green Garden", tz: "UTC" });
  const there = await page(other);
  assert.deepEqual([there.client.name, there.rules, there.lessons, there.asked, there.schedules.map((s) => s.paused)], ["Green Garden", [], [], [], [true]]);
  const last = (await home.ask("Find 1 hedge", other)).id;
  await done(last);
  for (const b of of("Find 1 hedge")) assert.doesNotMatch(JSON.stringify(b), /harbor|bakery|euro|address in each/i, b.kind);

  // Undo takes a rule back for the next work.
  await home.edit("undo-rule", { team, id: (await page()).rules[0].id });
  const again = (await home.ask("Find 1 more oven", team)).id;
  await done(again);
  assert.ok(of("Find 1 more oven").every((b) => !b.rules.length));

  // The computer's key is nowhere in what the home keeps, and the home's own keys for alerts never reached the computer.
  assert.ok(!(await home.stored()).includes(settings.key));
  assert.ok(!everything(folder).includes(key));
});
