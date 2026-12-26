// Pictures as a result from the helper's side, with a made-up AI: they arrive whole, lost answers and restarts included,
// those who may see one get it as a file, and none stays on the computer.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import type { Ai, Answer, Brief } from "../src/ai.ts";
import { invent } from "../src/invent.ts";
import { Store } from "../src/store.ts";
import { MADE_PART } from "../../home/src/shared/types.ts";
import type { Job } from "../../home/src/shared/types.ts";
import { World, until } from "./kit.ts";

let w: World;
afterEach(() => w.close());

/** A made-up picture a little longer than two parts. Each one is different. */
const png = (mark: number, size = 2 * MADE_PART + 77) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(size - 8, mark)]);
const short = (b: Buffer | null | undefined) => (b ? `${b.length} ${b[8]}` : null);

interface Seen { kind: string; n: number; files: Record<string, string | null> }
/** Paints result n with the mark n, or what `paint` gives. The lead's first job is a picture. */
const painter = (seen: Seen[], paint: (b: Brief, time: number) => Buffer | null = (b, time) => png(b.n + 10 * time)): Ai => {
  const times = new Map<number, number>();
  return { name: "Codex", async ask(b, folder): Promise<Answer> {
    const files = Object.fromEntries(readdirSync(folder).filter((f) => f.endsWith(".png")).map((f) => [f, short(readFileSync(join(folder, f)))]));
    seen.push({ kind: b.kind, n: b.n, files });
    const value = invent("one", b, []) as { do?: string; jobs?: { picture?: boolean }[] };
    if (value.do === "give_work") value.jobs![0].picture = true;
    if (!b.picture) return { status: "ok", value };
    const time = times.get(b.n) ?? 0;
    times.set(b.n, time + 1);
    const picture = paint(b, time);
    return { status: "ok", value, ...(picture ? { picture } : {}) };
  } };
};
const open = async (reviewer = false) => {
  w = await new World().open(undefined, reviewer);
  const mia = w.home.core.teamPage(1)!.agents.find((x) => x.role === "member")!;
  w.home.core.edit("save-agent", { team: 1, id: mia.id, version: mia.version, name: mia.name, instructions: "Draws.", pictures: true });
  return w.pair("Laptop A", "one", {}, ["Codex"]);
};
const start = (goal: string) => w.home.core.ask(1, goal, `once-${goal}`.replace(/\W/g, "-").padEnd(12, "x").slice(0, 80)).id;
const finished = (run: number) => until("the answer", () => w.page(run).status === "done");
const shown = (run: number) => w.page(run).jobs.find((j) => j.kind === "member")!.done.map((d) => {
  const p = d.picture ? w.home.core.madeShown(run, d.picture) : null;
  return short(p && Buffer.from(p.data));
});
const whole = (mark: number) => short(png(mark));
const left = (folder: string) => (existsSync(join(folder, "pictures")) ? readdirSync(join(folder, "pictures")) : []);

test("each picture arrives whole in the home, and is then gone from the computer", async () => {
  const { folder } = await open();
  const seen: Seen[] = [];
  w.start(folder, "one", [painter(seen)]);
  const run = start("Draw 2 signs");
  await finished(run);
  assert.deepEqual(shown(run), [whole(1), whole(2)]);
  assert.equal(w.home.net.seen.filter((s) => s === "POST /helper/made 200").length, 6);
  // The lead isn't sent any, and a member not the one it made a moment ago.
  assert.ok(seen.every((s) => !Object.keys(s.files).length));
  await until("the pictures to go", () => !left(folder).length);
});

test("lost answers and a restart: the picture is made once and sent again from the computer", async () => {
  const { folder } = await open();
  const seen: Seen[] = [];
  let lost = 0;
  w.home.net.drop = (p) => {
    if (p !== "/helper/made" || ++lost < 2) return false;
    w.home.net.down = true;
    return true;
  };
  const first = w.start(folder, "one", [painter(seen)]);
  const run = start("Draw 1 sign");
  await until("the internet to be gone with the picture kept here", () => w.home.net.down && left(folder).length === 1);
  first.helper.stop();
  await first.done;
  // Only the names of the parts are with what is unsent, never what is in them.
  const { unsent } = new Store(folder).state();
  assert.deepEqual(unsent.map((u) => (u.to === "made" ? u.body.part : u.to)), [2, 3, "save", "finish"]);
  assert.ok(readFileSync(join(folder, "state.json")).length < 20_000);
  w.home.net.drop = null;
  w.home.net.down = false;
  w.start(folder, "one", [painter(seen)]);
  await finished(run);
  assert.deepEqual([shown(run), seen.filter((s) => s.kind === "member").length], [[whole(1)], 1]);
  await until("the picture to go", () => !left(folder).length);
});

test("the reviewer sees the picture as a file. Sent back, the maker sees the one before and makes another", async () => {
  const { folder } = await open(true);
  const seen: Seen[] = [];
  w.start(folder, "one", [painter(seen)]);
  const run = start("Draw 1 sign and send back 1");
  await finished(run);
  const one = (kind: string, mark: number) => ({ kind, n: 1, files: { "made-picture-1.png": whole(mark) } });
  assert.deepEqual(seen.filter((s) => s.kind !== "lead").map((s) => ({ ...s, n: 1 })), [{ kind: "member", n: 1, files: {} }, one("review", 1), one("member", 1), one("review", 11)]);
  assert.deepEqual(shown(run), [whole(11)]);
});

test("made again without a new picture, it keeps the one it had. Only the first time a picture has to come", async () => {
  const { folder } = await open(true);
  const seen: Seen[] = [];
  w.start(folder, "one", [painter(seen, (b, time) => (time ? null : png(b.n)))]);
  const run = start("Draw 1 sign and send back 1");
  await finished(run);
  assert.deepEqual([shown(run), seen.filter((s) => s.kind === "member").length], [[whole(1)], 2]);
});

test("a job that comes after the picture gets it as a file", async () => {
  const { folder } = await open();
  const seen: Seen[] = [];
  w.start(folder, "one", [painter(seen)]);
  await finished(start("Draw 1 sign, then describe it"));
  assert.deepEqual(seen.filter((s) => s.kind === "member").map((s) => s.files), [{}, { "made-picture-1.png": whole(1) }]);
});

test("no picture came back: nothing is saved as if there were one, and the page says why", async () => {
  const { folder } = await open();
  w.start(folder, "one", [painter([], () => null)]);
  const run = start("Draw 1 sign");
  await until("the reason", () => /made no picture\. ChatGPT's free plan can't make any/.test(JSON.stringify(w.page(run))));
  assert.deepEqual(shown(run), []);
});

test("a picture that is no longer needed is removed, one that is still unsent stays", async () => {
  w = await new World().open();
  const store = new Store(w.folder());
  const job = { id: 4, handover: 2 } as Job;
  const a = store.keepPicture(job, 1, png(1)), b = store.keepPicture(job, 2, png(2, 100));
  assert.deepEqual([a.parts, b.parts], [3, 1]);
  assert.equal(short(Buffer.concat([1, 2, 3].map((p) => Buffer.from(store.picturePart(a.file, p)!, "base64")))), whole(1));
  assert.deepEqual([store.picturePart(a.file, 4), store.picturePart("../state.json", 1)], [null, null]);
  store.saveState({ ...store.state(), unsent: [{ to: "made", file: b.file, body: { job: 4, handover: 2, n: 2, part: 1 } }] });
  assert.deepEqual([store.picturePart(a.file, 1), !!store.picturePart(b.file, 1)], [null, true]);
});
