// The parts of the app that need no window: keeping the helper running, keeping its keys, and what is said about it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Now } from "../../helper/src/desk.ts";
import { startLocalHome } from "../../home/test/local-home.ts";
import { Keeper } from "../src/keeper.ts";
import type { KeeperParts } from "../src/keeper.ts";
import { Keys } from "../src/keys.ts";
import type { Lock } from "../src/keys.ts";
import { CHECK_AGAIN, CHECK_EVERY, QUIET_FOR, Updates } from "../src/updates.ts";
import { aiStage, statusOf, versionWords } from "../src/words.ts";
import { sleep, until } from "./drive.ts";

/** Stands in for the system's key store. It isn't a real lock: it only shows what goes in and out. */
const lock: Lock & { there: boolean } = { there: true, isAsyncEncryptionAvailable: async () => lock.there, encryptStringAsync: async (t: string) => Buffer.from(`locked:${Buffer.from(t).toString("base64")}`),
  decryptStringAsync: async (b: Buffer) => {
    if (!b.toString().startsWith("locked:")) throw new Error("no");
    return { result: Buffer.from(b.toString().slice(7), "base64").toString(), shouldReEncrypt: false };
  } };

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "agents-app-"));
  lock.there = true;
});
afterEach(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {}));

test("the text for the user's AI app says how far they are, and nothing about their home", () => {
  const home = { address: "https://made-up.example.workers.dev", name: "Laptop A" };
  assert.match(aiStage(null, "win32"), /on this Windows computer\. It isn't added to my home yet/);
  const text = aiStage({ home } as Now, "darwin");
  assert.match(text, /on this Mac\. It is added to my home\./);
  assert.doesNotMatch(text, /made-up|Laptop A/);
});

describe("keys", () => {
  test("are kept locked, replaced whole, and gone when there are none", async () => {
    const keys = new Keys(join(folder, "app", "keys"), lock);
    assert.deepEqual(await keys.open(), {});
    await keys.keep({ home: "made-up-key" });
    assert.ok(!readFileSync(join(folder, "app", "keys"), "utf8").includes("made-up-key"));
    assert.deepEqual(await keys.open(), { home: "made-up-key" });
    lock.there = false;
    await assert.rejects(keys.keep({ home: "another" }));
    assert.deepEqual(await keys.open(), { home: "made-up-key" }, "still the one before");
    await keys.keep({});
    assert.ok(!existsSync(join(folder, "app", "keys")));
  });

  test("are kept only once what opens them is written down too", async () => {
    let there = false;
    const keys = new Keys(join(folder, "keys"), lock, () => there);
    const kept = keys.keep({ home: "made-up-key" });
    await sleep(300);
    assert.ok(!existsSync(join(folder, "keys")));
    there = true;
    await kept;
    assert.deepEqual(await keys.open(), { home: "made-up-key" });
  });

  test("that can't be opened stay where they are", async () => {
    writeFileSync(join(folder, "keys"), "from another computer");
    assert.deepEqual(await new Keys(join(folder, "keys"), lock).open(), {});
    assert.ok(existsSync(join(folder, "keys")));
  });
});

describe("the keeper", () => {
  let home: Awaited<ReturnType<typeof startLocalHome>>;
  let wants: boolean[];
  let lines: string[];
  let keeper: Keeper;
  const make = (more: Partial<KeeperParts> = {}, wanted = true) => (keeper = new Keeper({
    node: process.execPath, desk: fileURLToPath(new URL("../../helper/src/desk.ts", import.meta.url)), folder, comeBack: [], keys: new Keys(join(folder, "app", "keys"), lock),
    env: { ...process.env, RINGKEEPER_DATA_DIR: join(folder, "no-connect") }, onNow: () => {}, onLine: (l) => lines.push(l), onWanted: (w) => wants.push(w), wait: { first: 100, most: 400, calm: 60_000 }, ...more,
  }, wanted));
  const add = () => {
    home.core.addPairing(createHash("sha256").update("ABCDEFGH").digest("hex"));
    return keeper.do({ do: "add", home: home.url, code: "ABCDEFGH", name: "Laptop A", ais: ["Practice AI one"] });
  };
  /** The helper's own number, from the file that says who has the folder. */
  const pid = () => Number(readFileSync(join(folder, "helper.lock"), "utf8").split(" ")[0]);
  beforeEach(async () => {
    home = await startLocalHome();
    wants = [];
    lines = [];
  });
  afterEach(async () => {
    await keeper.quit(5_000);
    await home.stop();
  });

  test("starts the helper, and starts it again when it crashes, with its key", { timeout: 60_000 }, async () => {
    await make().start();
    await add();
    await until("it to work", () => keeper.now?.reached);
    for (let i = 0; i < 2; i++) {
      const before = pid();
      process.kill(before, "SIGKILL");
      await until("another one", () => keeper.now?.working && keeper.now.reached && pid() !== before);
    }
    assert.equal(lines.filter((l) => /starts again/.test(l)).length, 2);
    await keeper.quit();
    assert.ok(!existsSync(join(folder, "helper.lock")), "it ended by itself, and tidied up");
  });

  test("off stays off, also after a crash or a new start of the app", { timeout: 60_000 }, async () => {
    await make().start();
    await add();
    await keeper.do({ do: "stop" });
    assert.deepEqual(wants, [false]);
    await until("off", () => keeper.now && !keeper.now.working);
    await keeper.quit();
    await make({}, false).start();
    await until("its home", () => keeper.now?.home);
    assert.ok(!keeper.now!.on && !keeper.now!.working);
    await keeper.do({ do: "start" });
    await until("it to work", () => keeper.now?.working);
    assert.deepEqual(wants, [false, true]);
  });

  test("a helper that can't start is tried less and less often, and a question to it is answered", { timeout: 60_000 }, async () => {
    const desk = join(folder, "broken.mjs");
    writeFileSync(desk, "process.exit(1)");
    const at: number[] = [];
    make({ desk, onLine: () => at.push(Date.now()) });
    const first = keeper.start();
    await until("four tries", () => at.length >= 4);
    await first;
    assert.ok(at[3] - at[2] > at[1] - at[0], "the wait grows");
    assert.ok(keeper.failed >= 4);
    await until("nothing running", () => !keeper.up);
    await assert.rejects(keeper.do({ do: "check" }), /starts again|starting/);
  });

  test("a key store that refuses changes nothing", { timeout: 60_000 }, async () => {
    await make().start();
    lock.there = false;
    await assert.rejects(add(), /didn't take the key/);
    assert.ok(!existsSync(join(folder, "settings.json")));
  });
});

test("the tray and the window say what matters most", () => {
  const well: Now = { home: { address: "https://home.example.com", name: "Laptop A", atOnce: 2 }, on: true, working: true, jobs: [], change: false, reached: true, unsent: 0, ais: [{ name: "Claude", model: "", wrong: "" }, { name: "Codex", model: "", wrong: "" }], problem: "" };
  const says = (n: Partial<Now> | null) => {
    const s = statusOf(n && { ...well, ...n });
    return `${s.is}: ${s.title}`;
  };
  assert.equal(says({}), "on: Ready");
  assert.equal(says({ jobs: ["a", "b"] }), "on: Working on 2 jobs");
  assert.equal(says({ change: true }), "on: Making a change you approved");
  assert.equal(says({ reached: false, jobs: ["a"] }), "look: Can't reach your home");
  assert.equal(says({ on: false, working: false }), "off: Off");
  assert.equal(says({ working: false, problem: "Another one." }), "look: Waiting");
  assert.equal(says({ home: null, on: false }), "off: Not added to a home yet");
  assert.equal(says({ home: null, problem: "Removed." }), "look: Not added to a home");
  const signedOut = { name: "Claude", model: "", wrong: "Claude is signed out." };
  assert.equal(says({ ais: [signedOut, well.ais[1]] }), "look: One AI needs you");
  assert.equal(says({ ais: [signedOut] }), "look: Can't work now");
  assert.equal(says(null), "off: Starting");
  assert.equal(statusOf(null, 3).title, "The helper can't start");
});

describe("new versions of the app", () => {
  test("the bottom of the window always names this version, and what comes of looking can be pressed there", () => {
    const said = (is: Updates["shown"]["is"], version = "") => { const { text, press } = versionWords("0.1.0", { is, version }); return [text, press]; };
    assert.deepEqual(said(""), ["Version 0.1.0.", "check"]);
    assert.deepEqual(said("looking"), ["Version 0.1.0. Looking for a newer one…", ""]);
    assert.deepEqual(said("newest"), ["Version 0.1.0. It is the newest.", "check"]);
    assert.deepEqual(said("coming", "0.2.0"), ["Version 0.1.0. Version 0.2.0 is being fetched. In a few minutes the button to update shows up right here.", ""]);
    assert.deepEqual(said("ready", "0.2.0"), ["Version 0.1.0. Version 0.2.0 is ready.", "install"]);
    assert.deepEqual(said("by-hand", "0.2.0"), ["Version 0.1.0. There is a version 0.2.0. This one can't update itself.", "get"]);
    assert.deepEqual(said("failed"), ["Version 0.1.0. Couldn't look for a newer one. Check your internet.", "check"]);
  });

  let now: number, idle: boolean, checks: number, tried: string | undefined, put: [boolean | undefined, boolean | undefined][];
  let hear: Record<string, (...a: any[]) => void>;
  const updater = { autoDownload: false, autoInstallOnAppQuit: true, logger: null as unknown, on: (e: string, f: (...a: any[]) => void) => (hear[e] = f), checkForUpdates: async () => void checks++, quitAndInstall: (a?: boolean, b?: boolean) => void put.push([a, b]) };
  let up: Updates;
  const make = () => (up = new Updates({ updater, changed: () => {}, idle: () => idle, tried: () => tried, trying: (v) => (tried = v), now: () => now }));
  const later = (ms: number) => {
    for (const end = now + ms; now < end; ) {
      now += 30_000;
      up.look();
    }
  };
  beforeEach(() => {
    [now, idle, checks, tried, put, hear] = [1_000_000, false, 0, undefined, [], {}];
    make();
  });

  test("it looks soon after the start, then every 6 hours, and sooner after a failure", () => {
    assert.equal(updater.autoInstallOnAppQuit, false, "removing the app must not bring it back");
    later(60_000);
    assert.equal(checks, 1);
    hear["update-not-available"]();
    later(CHECK_EVERY);
    assert.equal(checks, 2);
    hear.error();
    assert.equal(up.shown.is, "failed");
    later(CHECK_AGAIN);
    assert.equal(checks, 3);
  });

  test("it is put in by itself only while nothing goes on, and once", () => {
    hear["update-available"]({ version: "0.2.0" });
    hear["update-downloaded"]({ version: "0.2.0" });
    later(QUIET_FOR * 3);
    assert.deepEqual(put, []);
    idle = true;
    later(QUIET_FOR - 60_000);
    idle = false;
    later(60_000);
    idle = true;
    later(QUIET_FOR - 60_000);
    assert.deepEqual(put, [], "a short rest isn't enough");
    later(120_000);
    assert.deepEqual(put, [[true, true]]);
    // It is started again and still has the old version: the user decides from here.
    make();
    hear["update-downloaded"]({ version: "0.2.0" });
    later(QUIET_FOR * 3);
    assert.equal(put.length, 1);
    up.install(true);
    assert.deepEqual(put[1], [false, true]);
  });

  test("an app that can't put it in itself says where to get it", () => {
    hear["update-available"]({ version: "0.2.0" });
    hear.error();
    assert.deepEqual(up.shown, { is: "by-hand", version: "0.2.0" });
    up.install(true);
    assert.deepEqual(put, []);
  });
});

test("the installer brings along every file the helper needs", () => {
  const repo = fileURLToPath(new URL("../..", import.meta.url));
  const config = createRequire(import.meta.url)("../electron-builder.config.cjs") as { extraResources: { from: string; to: string }[] };
  const brought = config.extraResources.map((r) => r.from.replace("../", "")).filter((f) => /^(helper|home)/.test(f));
  const seen = new Set<string>();
  const look = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const name = relative(repo, file).replaceAll("\\", "/");
    assert.ok(brought.some((b) => name === b || name.startsWith(`${b}/`)), `${name} isn't brought along`);
    // The .ts files it imports, and those it starts as programs of their own. Types alone aren't needed.
    for (const [, from] of readFileSync(file, "utf8").matchAll(/(?:^import (?!type )[^;]*?from |new URL\()"(\.[^"]+\.ts)"/gm)) look(join(dirname(file), from));
  };
  look(join(repo, "helper/src/desk.ts"));
  assert.ok(seen.size > 25 && [...seen].some((f) => f.endsWith("guard.ts")) && [...seen].some((f) => f.endsWith("pdf-text.ts")));
});
