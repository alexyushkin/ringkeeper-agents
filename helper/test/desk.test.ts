// The part of the helper that the app talks to, as the program the app starts. The app itself is made up here: it keeps the
// keys and hears what to show.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { FakeServices } from "../../home/test/fake-services.ts";
import { connectIs } from "../src/connect.ts";
import type { ClientsHere } from "../src/desk.ts";
import { usualPlaces, widerPath } from "../src/find.ts";
import { InApp, InUse, Store } from "../src/store.ts";
import { DeskApp } from "./desk-app.ts";
import { fakeConnect } from "./fake-connect.ts";
import { World, asked, everything, runHelper, setPractice, until } from "./kit.ts";

const KEY = `sk-or-v1-${"ab12".repeat(16)}`;

let w: World;
let services: FakeServices;
let folder: string;
const apps: App[] = [];

class App extends DeskApp {
  constructor(keys: Record<string, string> = {}, comeBack: string[] = [], connect?: string) {
    super(folder, services.url, keys, comeBack, connect);
    apps.push(this);
  }
}

const code = () => {
  const c = "ABCDEFGH";
  w.home.core.addPairing(createHash("sha256").update(c).digest("hex"));
  return c;
};
const add = (app: App, ais = ["Practice AI one"], more: object = {}) => app.ask({ do: "add", home: w.home.url, code: code(), name: "Laptop A", ais, ...more });
const onDisk = () => everything(folder);

beforeEach(async () => {
  w = await new World().open();
  services = await new FakeServices().open();
  folder = w.folder();
});
afterEach(async () => {
  for (const a of apps.splice(0)) {
    a.child.kill("SIGKILL");
    await a.ended;
  }
  await services.close();
  await w.close();
});

describe("the app", () => {
  test("adds this computer, works, stops and goes on, and no key is ever in the folder", { timeout: 60_000 }, async () => {
    const app = new App();
    await app.show("that it isn't added", (n) => !n.home && !n.on);
    await assert.rejects(app.ask({ do: "clients" }), /isn't added to a home yet/);
    await assert.rejects(add(app, []), /at least one AI/);
    await assert.rejects(app.ask({ do: "add", home: w.home.url, code: "WRONGCOD", name: "Laptop A", ais: ["Practice AI one"] }), /code/);
    await assert.rejects(app.ask({ do: "add", home: "http://far.example.com", code: "ABCDEFGH", name: "Laptop A", ais: ["Practice AI one"] }), /start with https/);

    // Asked before it starts: without the live connection, which the made-up home doesn't have, it looks once a minute.
    const run = w.ask(2);
    await add(app);
    await app.show("that it works", (n) => n.home?.name === "Laptop A" && n.working && n.reached);
    assert.ok(app.keys.home && !onDisk().includes(app.keys.home));
    assert.throws(() => new Store(folder).settings(), InApp, "the command line has no key, so it says where to go");
    await until("the answer", () => w.page(run).status === "done");
    assert.ok(!onDisk().includes(app.keys.home), "nor while it works");
    assert.ok(app.lines.some((l) => /Finished 2 of 2/.test(l)));

    await app.ask({ do: "stop" });
    await app.show("that it stopped", (n) => !n.on && !n.working && !n.jobs.length);
    const second = w.ask(1);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(w.page(second).jobs[0].status, "waiting");
    await app.ask({ do: "start" });
    await until("the second answer", () => w.page(second).status === "done");
    await app.ask({ do: "end" }).catch(() => {});
    assert.equal(await app.ended, 0);
    assert.ok(!existsSync(join(folder, "helper.lock")));

    // The next day.
    const next = new App(app.keys);
    await next.show("its home", (n) => n.home?.address === w.home.url && !n.on);
    await next.ask({ do: "start" });
    await next.show("that it works", (n) => n.working && n.reached);
  });

  test("moves the keys of the command line into the system's own store", { timeout: 60_000 }, async () => {
    const { folder: f, settings } = await w.pair("Laptop A", "one");
    folder = f;
    void new Store(f).saveSettings({ ...settings, ais: ["Practice AI one", "OpenRouter"], chosen: { OpenRouter: { model: "made-up/writer", key: KEY } } });
    const app = new App();
    await until("the keys to move", () => app.keys.home);
    assert.deepEqual(app.keys, { home: settings.key, OpenRouter: KEY });
    await app.show("its AIs", (n) => n.ais.map((a) => `${a.name} ${a.model}`).join() === "Practice AI one ,OpenRouter made-up/writer");
    assert.ok(!onDisk().includes(KEY) && !onDisk().includes(settings.key));
    const said = runHelper(["start", "--folder", f]);
    assert.equal(await said.ended, 1);
    assert.match(said.out(), /Open the app instead/);
  });

  test("when a key can't be kept, nothing is lost or half added", { timeout: 60_000 }, async () => {
    const { folder: f, settings } = await w.pair("Laptop A", "one");
    folder = f;
    const app = new App();
    app.refuses = "This computer's key store is locked.";
    await assert.rejects(app.ask({ do: "use", ai: "OpenRouter", model: "made-up/writer", key: KEY }), /key store is locked/);
    assert.equal(new Store(f).settings()!.key, settings.key, "still as it was");
    assert.ok(!onDisk().includes(KEY));
  });

  test("keys that can't be opened any more: it says what to do, and can be added again", { timeout: 60_000 }, async () => {
    const app = new App();
    await add(app);
    await app.ask({ do: "end" }).catch(() => {});
    await app.ended;
    const next = new App();
    await next.ask({ do: "start" });
    await next.show("the problem", (n) => !n.home && /can't be opened[\s\S]*add it again/.test(n.problem));
    await add(next);
    await next.show("that it works", (n) => n.working && n.reached && !n.problem);
  });

  test("changes AIs while it works: the next job uses them, and the home hears it", { timeout: 60_000 }, async () => {
    const app = new App();
    await add(app);
    await assert.rejects(app.ask({ do: "use", ai: "OpenRouter", key: KEY }), /Say which model/);
    await assert.rejects(app.ask({ do: "use", ai: "OpenRouter", model: "made-up/writer", key: "nonsense" }), /isn't an OpenRouter key/);
    await assert.rejects(app.ask({ do: "drop", ai: "Practice AI one" }), /only AI/);
    await app.ask({ do: "use", ai: "OpenRouter", model: "made-up/writer", key: KEY });
    await until("the home to know", () => w.home.core.overview().helpers[0].ais.join() === "Practice AI one,OpenRouter");
    assert.equal(app.keys.OpenRouter, KEY);
    assert.ok(!onDisk().includes(KEY) && !JSON.stringify(app.now).includes("sk-or"));
    // Another model keeps the key.
    await app.ask({ do: "use", ai: "OpenRouter", model: "made-up/writer" });
    assert.equal(app.keys.OpenRouter, KEY);
    await app.ask({ do: "drop", ai: "OpenRouter" });
    assert.deepEqual(Object.keys(app.keys), ["home"]);
    await app.show("one AI, working", (n) => n.ais.length === 1 && n.working);
  });

  test("shows what stands in the way of an AI, and that the home can't be reached", { timeout: 60_000 }, async () => {
    const app = new App();
    await add(app, ["OpenRouter"], { models: { OpenRouter: "made-up/writer" }, key: KEY });
    await app.show("that it works", (n) => n.reached && !n.ais[0].wrong);
    await app.ask({ do: "stop" });
    w.home.net.down = true;
    await app.ask({ do: "start" });
    await app.show("that it can't reach the home", (n) => n.reached === false);
    w.home.net.down = false;
    await app.show("that it can", (n) => n.reached);
    services.limit = null;
    await app.ask({ do: "check" });
    await app.show("what is wrong", (n) => n.working && /limit/.test(n.ais[0].wrong));
  });

  test("removed in the home: it stops, forgets the key and says so", { timeout: 60_000 }, async () => {
    const app = new App();
    await add(app);
    await app.show("that it works", (n) => n.reached);
    w.home.core.removeHelper(w.home.core.overview().helpers[0].id);
    await app.ask({ do: "check" });
    await app.show("that it was removed", (n) => !n.home && !n.on && n.problem);
    assert.deepEqual(app.keys, {});
    assert.ok(!existsSync(join(folder, "settings.json")));
  });

  test("leaves a home that is gone", { timeout: 60_000 }, async () => {
    const app = new App();
    await add(app);
    w.home.net.down = true;
    await app.ask({ do: "leave" });
    await app.show("that it isn't added", (n) => !n.home && !n.on && !n.working);
    assert.deepEqual(app.keys, {});
  });

  test("says whether Connect is here, closed or open, and asks it for nothing", { timeout: 60_000 }, async () => {
    const folder = w.folder(), here = join(folder, "connect"), look = () => connectIs({ RINGKEEPER_DATA_DIR: here });
    assert.equal(await look(), "missing");
    mkdirSync(here);
    assert.equal(await look(), "closed");
    const connect = await fakeConnect(here, []);
    try {
      assert.equal(await new App({}, [], here).ask({ do: "connect" }), "open");
    } finally {
      await connect.close();
    }
    // What it wrote down when it last ran is still there.
    assert.equal(await look(), "closed");
  });

  test("chooses a client in Connect, and takes it back", { timeout: 60_000 }, async () => {
    const connectFolder = w.folder();
    const connect = await fakeConnect(connectFolder, [{ id: "harbor", name: "Harbor Bakery Ltd", tools: [{ name: "shop__orders", from: "Shop" }] }]);
    try {
      w.home.core.edit("save-client", { name: "Harbor Bakery" });
      const app = new App({}, [], connectFolder);
      await add(app);
      const look = () => app.ask<ClientsHere>({ do: "clients" });
      const before = await look();
      assert.deepEqual(before.names, ["Harbor Bakery Ltd"]);
      const { id, name, as, suggest } = before.clients.find((c) => c.name === "Harbor Bakery")!;
      assert.deepEqual([as, suggest], ["", "Harbor Bakery Ltd"]);
      assert.deepEqual(await app.ask({ do: "whose", as: suggest }), [{ account: "Shop", names: [] }]);
      assert.equal((await look()).clients.find((c) => c.id === id)!.as, "", "a suggestion alone chooses nothing");
      await assert.rejects(app.ask({ do: "link", client: id, name, as: "Nobody" }), /no client called/);
      await app.ask({ do: "link", client: id, name, as: "Harbor Bakery Ltd" });
      assert.equal((await look()).clients.find((c) => c.id === id)!.as, "Harbor Bakery Ltd");
      const inHome = () => w.home.core.overview().helpers[0].links.length;
      await until("the home to know", () => inHome() === 1);
      await app.ask({ do: "stop" });
      await app.ask({ do: "unlink", client: id });
      assert.equal((await look()).clients.find((c) => c.id === id)!.as, "");
      assert.equal(inHome(), 0, "told also while the helper is off");
    } finally {
      await connect.close();
    }
  });
});

describe("when something stops", () => {
  test("the app is gone without a word: the AI stops, the folder is free, and the app is started again", { timeout: 60_000 }, async () => {
    const back = join(w.folder(), "back.mjs");
    const sign = `${back}.txt`;
    writeFileSync(back, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(sign)}, process.argv[2]);`);
    setPractice(folder, { at: { 1: "hang" } });
    const app = new App({}, [process.execPath, back, "--background"]);
    w.ask(1);
    await add(app);
    await until("the AI to work", () => asked(folder).includes("1"));
    const file = await until("its number", () => globSync("jobs/*/practice.pid", { cwd: folder })[0]);
    const pid = Number(await until("the number in it", () => readFileSync(join(folder, file), "utf8")));
    app.child.disconnect();
    assert.equal(await app.ended, 0);
    assert.ok(!existsSync(join(folder, "helper.lock")));
    // Windows may need a moment to end a program that was told to.
    await until("the AI to be stopped too", () => {
      try {
        return !process.kill(pid, 0);
      } catch {
        return true;
      }
    }, 5);
    await until("the app to come back", () => existsSync(sign) && readFileSync(sign, "utf8") === "--background");
  });

  test("a second helper waits until the first is gone, then goes on", { timeout: 60_000 }, async () => {
    const app = new App();
    await add(app);
    await app.ask({ do: "stop" });
    const letGo = new Store(folder).lock();
    await app.ask({ do: "start" });
    await app.show("why it waits", (n) => n.on && !n.working && /another window/.test(n.problem));
    letGo();
    await app.show("that it works", (n) => n.working && !n.problem);
  });

  test("another program that got the number of a helper that was cut off doesn't count as one", async () => {
    const store = new Store(folder);
    const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
    try {
      writeFileSync(join(folder, "helper.lock"), `${other.pid} ${basename(process.execPath)}`);
      assert.throws(() => store.lock(), InUse, "it may be one");
      writeFileSync(join(folder, "helper.lock"), `${other.pid} something-else.exe`);
      store.lock()();
    } finally {
      other.kill("SIGKILL");
    }
  });
});

test("programs are also looked for where their installers put them, after the user's own list", () => {
  const places = usualPlaces({ LOCALAPPDATA: "L", APPDATA: "R" }, true, "H");
  assert.deepEqual(places, [join("H", ".local", "bin"), join("L", "Programs", "OpenAI", "Codex", "bin"), join("R", "npm"), join("L", "Microsoft", "WinGet", "Links")]);
  assert.ok(usualPlaces({}, false, "/h").includes("/opt/homebrew/bin"));
  assert.equal(widerPath(["a", places[0]].join(delimiter), places), ["a", ...places].join(delimiter));
});
