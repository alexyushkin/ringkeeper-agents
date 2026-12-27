// New versions of the home: how it hears of one, the private build link, and what a release and a user's copy are made of.
// GitHub and Cloudflare are made up.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import { handle } from "../src/app.ts";
import { NEWER_DATA } from "../src/core.ts";
import { makeSession, setCookie } from "../src/session.ts";
import type { Send } from "../src/shared/chat.ts";
import { Problem } from "../src/shared/check.ts";
import { VERSION, newer } from "../src/shared/version.ts";
import { NOTES, RELEASES, Updates } from "../src/updates.ts";
import { PASSWORD, ownWork, plainHome, updatesOf } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const LINK = "https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/made-up-0123456789";
const REPO = join(import.meta.dirname, "../..");
let home: TestHome, up: Updates;
let sent: string[];
let release: { status: number; text: string } | "down";
let build: number | "down";
let news: number;
const send: Send = async (url, how) => {
  // The notes about AI models have their own tests: model-notes.test.ts.
  if (url === NOTES) return { status: 404, header: () => null, text: "" };
  sent.push(`${how.method} ${url}`);
  const r = how.method === "POST" ? build === "down" ? "down" : { status: build, text: "{}" } : release;
  if (r === "down") throw new Error("no internet");
  return { ...r, header: () => null };
};
const says = (version: string, about = "") => ({ status: 200, text: JSON.stringify({ version, about, file: "home.tar.gz", sha256: "x" }) });
const open = (version = "1.0.0") => (up = updatesOf(home, { send, version, news: () => news++ }));
const refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, (e) => e instanceof Problem && why.test(e.message));
beforeEach(() => {
  home = testHome();
  sent = [];
  news = 0;
  release = says("1.1.0", "Teams can now sing.");
  build = 200;
  open();
});

describe("hearing of a new version", () => {
  test("it looks twice a day at most, and only at GitHub", async () => {
    assert.deepEqual(up.shown(), { version: "1.0.0", newest: null, linked: false, doing: "", line: null });
    await up.look();
    assert.deepEqual(up.shown().newest, { version: "1.1.0", about: "Teams can now sing." });
    assert.equal(news, 1);
    home.clock.now += 11 * HOUR;
    await up.look();
    assert.deepEqual(sent, [`GET ${RELEASES}/home.json`]);
    home.clock.now += 2 * HOUR;
    await up.look();
    assert.equal(sent.length, 2);
    assert.equal(news, 1, "nothing new, so nobody is told");
  });

  test("the user can ask it to look at once, and gets a true answer", async () => {
    release = says("1.0.0");
    await up.look();
    release = says("1.1.0");
    home.clock.now += 2 * MINUTE;
    await up.look();
    assert.equal(up.shown().newest, null, "by itself it would wait half a day");
    assert.equal((await up.ask({ do: "look-now" })).newest?.version, "1.1.0");
    assert.equal(sent.length, 2);
    await up.ask({ do: "look-now" });
    assert.equal(sent.length, 2, "it has just heard, so GitHub isn't asked again");
    home.clock.now += 2 * MINUTE;
    await Promise.all([up.ask({ do: "look-now" }), up.ask({ do: "look-now" })]);
    assert.equal(sent.length, 3, "two devices at the same time are one look");
    release = "down";
    home.clock.now += 2 * MINUTE;
    await refused(up.ask({ do: "look-now" }), /Couldn't look for a newer version/);
    assert.equal(up.shown().newest?.version, "1.1.0", "what was known stays known");
    release = says("1.2.0");
    assert.equal((await up.ask({ do: "look-now" })).newest?.version, "1.2.0", "after a failure it can be asked again at once");
  });

  test("no answer, or an odd one, changes nothing and is tried again soon", async () => {
    await up.look();
    for (const r of ["down", { status: 404, text: "Not Found" }, { status: 200, text: "<html>" }, says("9.9"), says("2.0.0-beta.1"), { status: 200, text: "[]" }] as const) {
      release = r as typeof release;
      home.clock.now += 13 * HOUR;
      await up.look();
      assert.equal(up.shown().newest?.version, "1.1.0");
    }
    release = says("1.2.0");
    home.clock.now += 16 * MINUTE;
    await up.look();
    assert.equal(up.shown().newest?.version, "1.2.0");
  });

  test("the same version or an older one isn't new", async () => {
    release = says("1.0.0");
    await up.look();
    assert.equal(up.shown().newest, null);
    assert.ok(newer("1.10.0", "1.9.9") && newer("2.0.0", "1.99.0") && !newer("1.0.0", "1.0.0") && !newer("1.0.9", "1.1.0"));
  });
});

describe("the build link", () => {
  const link = (l = LINK) => up.ask({ do: "link", link: l });

  test("it is kept locked, never shown, and not in a saved home", async () => {
    const shown = await link(`  ${LINK} `);
    assert.equal(shown.linked, true);
    const everything = JSON.stringify(home.sql("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => home.sql(`SELECT * FROM ${t.name}`)));
    assert.ok(!everything.includes("made-up-0123") && !JSON.stringify([...home.keys]).includes("made-up-0123") && !JSON.stringify(shown).includes("build-"));
    const saved = JSON.stringify(home.core.saveHome());
    assert.ok(!saved.includes("build-") && !saved.includes("updates"));
    assert.equal(home.keys.size, 1);
    await link(LINK.replace("0123", "9999"));
    assert.equal(home.keys.size, 1, "what opened the old one is gone");
    assert.equal((await up.ask({ do: "unlink" })).linked, false);
    assert.equal(home.keys.size, 0);
  });

  test("only a build link from Cloudflare is taken", async () => {
    for (const l of ["", "https://example.com/client/v4/workers/builds/deploy_hooks/made-up-0123456789", LINK.replace("https", "http"), `${LINK}/../../../zones`, `${LINK}?a=b`, LINK.replace("api.cloudflare.com", "api.cloudflare.com@example.com"), "http://127.0.0.1:9/build"])
      await refused(link(l), /isn't a build link/);
    await refused(updatesOf(home, { send, store: undefined }).ask({ do: "link", link: LINK }), /nowhere to keep/);
  });

  test("Update calls it once, and the page follows until the new version is there", async () => {
    await refused(up.ask({ do: "update" }), /already has the newest/);
    await up.look();
    await refused(up.ask({ do: "update" }), /no build link yet/);
    await link();
    sent = [];
    assert.equal((await up.ask({ do: "update" })).doing, "updating");
    await up.ask({ do: "update" });
    assert.deepEqual(sent, [`POST ${LINK}`], "pressed twice is one build");
    // The new version starts on the same data.
    home.reopen();
    open("1.1.0");
    assert.deepEqual(up.shown(), { version: "1.1.0", newest: null, linked: true, doing: "", line: null });
    // The next one doesn't start by itself.
    release = says("1.2.0");
    home.clock.now += 13 * HOUR;
    await up.look();
    assert.deepEqual([up.shown().newest?.version, up.shown().doing], ["1.2.0", ""]);
  });

  test("a build that never arrives is said, and can be asked for again", async () => {
    await up.look();
    await link();
    build = "down";
    assert.equal((await up.ask({ do: "update" })).doing, "updating", "the answer got lost, so it may be on its way");
    home.clock.now += 26 * MINUTE;
    assert.equal(up.shown().doing, "late");
    build = 200;
    assert.equal((await up.ask({ do: "update" })).doing, "updating");
  });

  test("a link that Cloudflare refuses says what to do, and nothing is on its way", async () => {
    await up.look();
    await link();
    for (const [status, why] of [[404, /Make a new one/], [302, /Make a new one/], [429, /too many builds/], [503, /can't build right now/]] as const) {
      build = status;
      await refused(up.ask({ do: "update" }), why);
      assert.equal(up.shown().doing, "");
    }
    home.keys.clear();
    await refused(up.ask({ do: "update" }), /can't be opened any more/);
  });
});

test("only a signed-in person on the home's own page can add a link or update", async () => {
  const at = "https://home.example.com";
  const web = plainHome(home, ownWork(home), up);
  const ask = (path: string, how: RequestInit) => handle(new Request(at + path, how), { password: PASSWORD, now: () => home.clock.now }, web);
  await up.look();
  await up.ask({ do: "link", link: LINK });
  sent = [];
  const own = { Origin: at, "Sec-Fetch-Site": "same-origin" };
  for (const path of ["/api/updates/update", "/api/updates/unlink", "/api/updates/look-now"]) assert.equal((await ask(path, { method: "POST", headers: own, body: "{}" })).status, 401);
  assert.equal((await ask("/api/updates", {})).status, 401);
  const signIn = await ask("/sign-in", { method: "POST", headers: own, body: new URLSearchParams({ password: PASSWORD }) });
  const cookie = signIn.headers.get("Set-Cookie")!.split(";")[0];
  assert.equal((await ask("/api/updates/update", { method: "POST", headers: { Cookie: cookie, Origin: "https://example.com", "Sec-Fetch-Site": "cross-site" }, body: "{}" })).status, 403);
  assert.equal((await ask("/api/updates/update", { headers: { Cookie: cookie } })).status, 404, "a plain link can't press it");
  assert.deepEqual(sent, []);
  const r = await ask("/api/updates/update", { method: "POST", headers: { ...own, Cookie: cookie }, body: "{}" });
  assert.equal(((await r.json()) as { doing: string }).doing, "updating");
  assert.deepEqual(sent, [`POST ${LINK}`]);
});

test("an older home never touches newer data, and says what to do", async () => {
  home.sql("UPDATE settings SET value = '99' WHERE key = 'version'");
  const everything = () => JSON.stringify(home.sql("SELECT name, sql FROM sqlite_master ORDER BY name").map((t) => [t, String(t.sql).startsWith("CREATE TABLE") ? home.sql(`SELECT * FROM ${t.name}`) : 0]));
  const before = everything();
  assert.throws(() => home.reopen(), /older version/);
  assert.equal(everything(), before);
  const broken = { ...plainHome(home), updates: async () => { throw new Error(NEWER_DATA); } };
  const r = await handle(new Request("https://home.example.com/api/updates", { headers: { Cookie: setCookie(await makeSession(PASSWORD, home.clock.now)).split(";")[0] } }), { password: PASSWORD, now: () => home.clock.now }, broken);
  assert.equal(r.status, 503);
  assert.equal(((await r.json()) as { problem: string }).problem, NEWER_DATA);
});

test("the version is the same everywhere", () => {
  for (const f of ["home", "helper", "app"]) assert.equal((JSON.parse(readFileSync(join(REPO, f, "package.json"), "utf8")) as { version: string }).version, VERSION, f);
});

describe("a release and a user's copy", () => {
  test("the copy asks Cloudflare for the same things as the home, and for the same password", () => {
    const read = (f: string) => JSON.parse(readFileSync(join(REPO, f), "utf8").replace(/^\s*\/\/.*$/gm, "")) as Record<string, any>;
    const copy = read("starter/wrangler.jsonc"), real = read("home/wrangler.jsonc");
    for (const k of ["name", "compatibility_date", "durable_objects", "exports", "kv_namespaces"]) assert.deepEqual(copy[k], real[k], k);
    assert.deepEqual(real.observability, { enabled: true, logs: { enabled: true, invocation_logs: false }, traces: { enabled: false } }, "both would keep private addresses: the links that start a team, and the build link");
    assert.equal(real.preview_urls, false, "one address is enough: no public one for every version");
    assert.equal(readFileSync(join(REPO, "starter/.dev.vars.example"), "utf8"), readFileSync(join(REPO, "home/.dev.vars.example"), "utf8"));
  });

  test("the user's name, addresses and store stay theirs, everything else comes with the version", async () => {
    const { settingsFor } = (await import(new URL("../release/put.mjs", import.meta.url).href)) as { settingsFor: (a: object, b: object) => object };
    assert.deepEqual(settingsFor(
      { $schema: "x", name: "ringkeeper-agents", main: "src/index.ts", compatibility_date: "2027-02-01", kv_namespaces: [{ binding: "KEYS" }, { binding: "NEW" }], assets: { directory: "./public" } },
      { name: "my-home", main: "home/src/index.ts", compatibility_date: "2026-12-01", routes: [{ pattern: "home.example.com" }], kv_namespaces: [{ binding: "KEYS", id: "made-up" }], vars: { A: "1" } },
    ), { name: "my-home", main: "src/index.ts", compatibility_date: "2027-02-01", kv_namespaces: [{ binding: "KEYS", id: "made-up" }, { binding: "NEW" }], assets: { directory: "./public" }, routes: [{ pattern: "home.example.com" }] });
  });

  test("a build fetches the newest home and checks it, and a damaged one replaces nothing", { timeout: 120_000 }, async () => {
    const folder = mkdtempSync(join(tmpdir(), "agents-release-"));
    const out = join(folder, "out"), copy = join(folder, "copy");
    cpSync(join(REPO, "starter"), copy, { recursive: true });
    writeFileSync(join(folder, "news.md"), "- **Singing.** Teams can now sing.\n\nUpdate your home.\n");
    const made = spawnSync(process.execPath, [join(REPO, "home/release/make.mjs"), out, join(folder, "news.md")], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
    const info = JSON.parse(readFileSync(join(out, "home.json"), "utf8")) as { version: string; about: string; news: string; file: string; sha256: string };
    assert.deepEqual([info.version, info.about, info.news, info.sha256], [VERSION, "\u2022 Singing. Teams can now sing.\n\nUpdate your home.", "- **Singing.** Teams can now sing.\n\nUpdate your home.", createHash("sha256").update(readFileSync(join(out, info.file))).digest("hex")]);
    let damaged = false;
    const server = createServer((req, res) => {
      const f = join(out, (req.url ?? "").slice(1));
      if (!existsSync(f)) return res.writeHead(404).end();
      res.end(damaged && f.endsWith(".gz") ? "damaged" : readFileSync(f));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    // The tools a release brings along are left out here: "fetch" stops right before.
    const { spawn } = await import("node:child_process");
    const start = () => new Promise<{ code: number | null; said: string }>((done) => {
      const c = spawn(process.execPath, ["start.mjs", "build"], { cwd: copy, env: { ...process.env, RINGKEEPER_RELEASES: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, npm_config_offline: "true", npm_config_cache: join(folder, "empty") } });
      let said = "";
      c.stdout.on("data", (d) => (said += d));
      c.stderr.on("data", (d) => (said += d));
      c.on("close", (code) => done({ code, said }));
    });
    try {
      const good = await start();
      assert.match(good.said, new RegExp(`Ringkeeper Agents ${VERSION}`));
      assert.equal(readFileSync(join(copy, "home/src/core.ts"), "utf8"), readFileSync(join(REPO, "home/src/core.ts"), "utf8"));
      for (const f of ["package-lock.json", "wrangler.jsonc", "public/icon.svg", "public/pdf", "release/put.mjs"]) assert.ok(existsSync(join(copy, "home", f)), f);
      for (const f of ["test", ".dev.vars", ".wrangler", "node_modules/wrangler"]) assert.ok(!existsSync(join(copy, "home", f)), f);
      damaged = true;
      const bad = await start();
      assert.ok(bad.code !== 0 && /didn't arrive whole/.test(bad.said), bad.said);
      assert.ok(existsSync(join(copy, "home/src/core.ts")));
    } finally {
      server.close();
      await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    }
  });
});
