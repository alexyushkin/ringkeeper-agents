// The whole of M5 in one go, on Cloudflare's simulator: a home made from the user's nearly empty copy works by itself with
// the user's own key, gets a computer through the app, is updated with one button in the middle of work, and then moves into
// a new home as a file. GitHub, Cloudflare's builds, OpenRouter and the AIs are made up. The app's window is tested in app/.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Overview } from "../../home/src/core.ts";
import { VERSION } from "../../home/src/shared/version.ts";
import type { ShownUpdates } from "../../home/src/updates.ts";
import { FakeServices, KEY } from "../../home/test/fake-services.ts";
import { DeskApp } from "./desk-app.ts";
import { asked, everything, newFolder, removeFolder, setPractice, until } from "./kit.ts";
import { SimulatedHome } from "./simulated-home.ts";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const OLD = "0.0.1", FILES = ["package.json", "package-lock.json", "wrangler.jsonc", "tsconfig.json", "src", "public", "release"];
const work = newFolder(), apps: DeskApp[] = [], homes: SimulatedHome[] = [];
let router: FakeServices, address = "", published = "", builds = 0, called = 0;
let building: Promise<void> | null = null, failed = "";
let deploy: (code: { folder: string; settings: string }) => Promise<void> = async () => {};

/** What GitHub does for a tag: a release in a folder of its own. */
function release(version: string): string {
  const from = join(work, `source-${version}`, "home"), to = join(work, `release-${version}`);
  mkdirSync(from, { recursive: true });
  for (const f of FILES) cpSync(join(REPO, "home", f), join(from, f), { recursive: true });
  for (const f of ["package.json", "src/shared/version.ts"]) writeFileSync(join(from, f), readFileSync(join(from, f), "utf8").replace(`"${VERSION}"`, `"${version}"`));
  const made = spawnSync(process.execPath, [join(from, "release/make.mjs"), to], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  return to;
}
/** What Cloudflare does for a build: a fresh copy of the user's nearly empty one, which fetches the rest itself. */
async function build(): Promise<{ folder: string; settings: string }> {
  const copy = join(work, `build-${++builds}`);
  cpSync(join(REPO, "starter"), copy, { recursive: true });
  const c = spawn(process.execPath, ["start.mjs", "build"], { cwd: copy, windowsHide: true, env: { ...process.env, RINGKEEPER_RELEASES: address } });
  let said = "";
  for (const s of [c.stdout, c.stderr]) s.on("data", (d) => (said += d));
  assert.equal(await new Promise((r) => c.on("close", r)), 0, said);
  return { folder: join(copy, "home"), settings: "wrangler.ready.json" };
}
const place = createServer((req, res) => {
  if (req.method === "POST" && req.url === "/build-link-0123") {
    called++;
    building ??= build().then((code) => deploy(code)).catch((e: Error) => void (failed = e.message));
    return void res.end("{}");
  }
  const f = join(published, (req.url ?? "").slice(1));
  if (!existsSync(f)) return void res.writeHead(404).end();
  res.end(readFileSync(f));
});

before(async () => {
  await new Promise<void>((r) => place.listen(0, "127.0.0.1", r));
  address = `http://127.0.0.1:${(place.address() as AddressInfo).port}`;
  router = await new FakeServices().open();
});
after(async () => {
  for (const a of apps) {
    a.child.kill("SIGKILL");
    await a.ended;
  }
  await building;
  await Promise.all(homes.map((h) => h.close()));
  await router?.close();
  place.closeAllConnections();
  place.close();
  await removeFolder(work);
});

async function addApp(home: SimulatedHome, folder: string, name: string): Promise<DeskApp> {
  const app = new DeskApp(folder);
  apps.push(app);
  const { code } = await home.api<{ code: string }>("pairing", {});
  await app.ask({ do: "add", home: home.url, code, name, ais: ["Practice AI one"] });
  await until(`${name} to be online`, () => home.online(name));
  return app;
}
const madeBy = async (home: SimulatedHome, run: number) => (await home.page(run)).jobs.filter((j) => j.done.length).flatMap((j) => j.done.map((d) => d.helper));
const finished = (home: SimulatedHome, run: number, seconds = 90) => until(`work ${run} to be done`, async () => (await home.page(run)).status === "done", seconds);

test("a home from the nearly empty copy works, is updated in the middle of work, and moves to a new home", { timeout: 600_000 }, async (t) => {
  published = release(OLD);
  const first = await build();
  const home = await new SimulatedHome("", router.url, address, first).open();
  homes.push(home);
  deploy = (code) => home.moveTo(code);
  const updates = () => home.api<ShownUpdates>("updates");
  const overview = () => home.api<Overview>("overview");

  // No computer yet: the home works by itself, with the user's own key.
  assert.deepEqual(await home.api("own", { key: KEY, model: "made-up/writer" }), { saved: true });
  const alone = await home.ask("Find three suppliers of paper bags for a made-up bakery");
  await finished(home, alone.id);
  assert.deepEqual([...new Set(await madeBy(home, alone.id))], ["Your home"]);

  // A computer comes in through the app, and starts on a longer piece of work.
  const laptop = newFolder(), questions = router.questions.length;
  const app = await addApp(home, laptop, "Laptop A");
  setPractice(laptop, { slow: 6_000 });
  const long = await home.ask("Find 20 suppliers");
  await until("the first result", async () => (await madeBy(home, long.id)).length > 0);

  // A new version is published. The page says so, and one press brings it while the laptop works.
  published = release(VERSION);
  await until("the new version to be seen", async () => (await updates()).newest?.version === VERSION);
  assert.equal((await updates()).version, OLD);
  await home.api("updates/link", { link: `${address}/build-link-0123` });
  const pressed = Date.now();
  assert.equal((await home.api<ShownUpdates>("updates/update", {})).doing, "updating");
  await home.api("updates/update", {});
  await building;
  assert.equal(failed, "");
  t.diagnostic(`From pressing Update to the new version: ${Math.round((Date.now() - pressed) / 1000)} seconds`);
  assert.deepEqual(await updates(), { version: VERSION, newest: null, linked: true, doing: "" });
  assert.deepEqual([called, builds], [1, 2], "pressed twice is one build");
  const during = await home.page(long.id);
  assert.ok(during.status !== "done" && during.jobs.some((j) => j.done.length), "the update came in the middle");
  setPractice(laptop, { slow: 5 });
  await finished(home, long.id);
  assert.deepEqual(asked(laptop).toSorted(), [...new Set(asked(laptop)), "lead"].toSorted(), "the lead plans and answers, and every other step was asked for once");
  assert.equal((await madeBy(home, long.id)).filter((h) => h === "Laptop A").length, (await madeBy(home, long.id)).length);
  assert.ok(app.now?.home && app.now.working, "the laptop wasn't added again");
  assert.equal(router.questions.length, questions, "the home paid for nothing while the laptop was on");

  // The laptop is switched off in the middle of the next work. The home goes into a file as it is then.
  setPractice(laptop, { slow: 1_500 });
  const open = await home.ask("Find 5 suppliers");
  await until("two results", async () => (await madeBy(home, open.id)).length >= 2);
  await app.ask({ do: "stop" });
  await until("the laptop to be off", async () => !(await home.online("Laptop A")));
  const before = await home.page(open.id), there = await madeBy(home, open.id);
  type Part = { table: string; columns: string[]; rows: unknown[][] };
  const parts: Part[] = [];
  let head: Record<string, unknown> = {};
  for (let at: string | null = ""; at !== null; ) {
    const r: { head: Record<string, unknown> | null; part: Part | null; next: string | null } = await home.api("home/save", { at });
    head = r.head ?? head;
    if (r.part) parts.push(r.part);
    at = r.next;
  }
  const file = JSON.stringify([head, parts]);
  for (const secret of [KEY, app.keys.home, "build-link-0123"]) assert.ok(secret && !file.includes(secret));

  // A new home, from the same copy. Everything is there but the keys and the computers.
  const moved = await new SimulatedHome("", router.url, address, { folder: join(work, "build-2", "home"), settings: "wrangler.ready.json" }).open();
  homes.push(moved);
  const step = (more: object) => moved.api("home/restore", { id: head.id, ...more });
  await step({ do: "start", head, parts: parts.length });
  for (const [n, part] of parts.entries()) await step({ do: "part", n, part });
  await step({ do: "end" });
  const now = await moved.api<Overview>("overview"), was = await overview();
  assert.deepEqual([now.helpers.length, now.own, (await moved.api<ShownUpdates>("updates")).linked], [0, null, false]);
  assert.deepEqual(now.teams, was.teams);
  for (const id of [alone.id, long.id]) assert.equal(JSON.stringify(await moved.page(id)), JSON.stringify(await home.page(id)));

  // The open work arrived stopped, with what was finished: the first home may still go on with it. New work runs there at once.
  const arrived = await moved.page(open.id);
  assert.ok(arrived.status === "stopped" && /still open when the home was saved/.test(arrived.note));
  assert.deepEqual(arrived.jobs.flatMap((j) => j.done.map((d) => [d.n, d.title, d.helper])), before.jobs.flatMap((j) => j.done.map((d) => [d.n, d.title, d.helper])));
  const other = newFolder();
  await addApp(moved, other, "New laptop");
  const fresh = await moved.ask("Find 2 suppliers");
  await finished(moved, fresh.id);
  assert.deepEqual(await madeBy(moved, fresh.id), ["New laptop", "New laptop"]);
  assert.equal(asked(other).filter((x) => x === "lead").length, 2, "nothing of the stopped work was started there");

  // The old home still has the key it got under the old version. Without the laptop it makes what is missing itself. The
  // laptop's results have links, which the home can't open: it says so, and a computer checks them.
  await home.api(`helpers/${(await home.helper("Laptop A"))!.id}/remove`, {});
  await until("the missing results", async () => (await madeBy(home, open.id)).length === 5, 90);
  assert.deepEqual(await madeBy(home, open.id), [1, 2, 3, 4, 5].map((n) => (n <= there.length ? "Laptop A" : "Your home")));
  await until("the reason", async () => (await home.page(open.id)).jobs.some((j) => /can't open the links/.test(j.waitingFor)));
  const office = newFolder();
  await addApp(home, office, "Office PC");
  await finished(home, open.id);
  assert.deepEqual(asked(office).filter((x) => /^\d+$/.test(x)), [], "nothing finished was made again");

  // No key stands anywhere as it is.
  const kept = [await home.stored(), await moved.stored(), everything(laptop), everything(other), everything(office)];
  for (const secret of [KEY, ...apps.map((a) => a.keys.home), "build-link-0123"]) assert.ok(secret && !kept.some((k) => k.includes(secret)));
  await Promise.all([laptop, other, office].map(removeFolder));
});
