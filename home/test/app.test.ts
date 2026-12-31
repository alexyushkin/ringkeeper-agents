import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import { handle, pairingCode } from "../src/app.ts";
import type { Home } from "../src/app.ts";
import * as page from "../src/page.ts";
import { SUGGESTS, TOOLS } from "../src/connector.ts";
import { VERSION } from "../src/shared/version.ts";
import { PASSWORD, plainHome } from "./local-home.ts";
import { Phone } from "./phone.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const URL_ = "https://home.example.test";
let t: TestHome;
let home: Home;
let password = PASSWORD;
beforeEach(() => {
  t = testHome();
  home = plainHome(t);
  password = PASSWORD;
});

const send = (method: string, path: string, opts: { body?: unknown; headers?: Record<string, string>; from?: string | null } = {}) =>
  handle(
    new Request(URL_ + path, {
      method,
      headers: { ...(opts.from === null ? {} : { "Sec-Fetch-Site": opts.from ?? "same-origin", "X-Page": VERSION }), ...opts.headers },
      body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
    }),
    { password, now: () => t.clock.now }, home,
  );

const signIn = async () => {
  const r = await send("POST", "/sign-in", { body: `password=${PASSWORD}` });
  assert.equal(r.status, 303);
  return { Cookie: r.headers.get("Set-Cookie")!.split(";")[0] };
};
const addHelper = async (me: Record<string, string>, name = "Laptop A") => {
  const { code } = (await (await send("POST", "/api/pairing", { headers: me, body: {} })).json()) as { code: string };
  const r = await send("POST", "/helper/pair", { from: null, body: { code: code.toLowerCase(), name, ais: ["ai-one"] } });
  assert.equal(r.status, 200);
  const got = (await r.json()) as { id: number; key: string };
  return { ...got, code, auth: { Authorization: `Bearer ${got.key}` } };
};

describe("signing in", () => {
  test("nothing is shown or changed without the password", async () => {
    for (const [m, p] of [["GET", "/api/overview"], ["POST", "/api/runs"], ["POST", "/api/pairing"], ["POST", "/api/helpers/1/remove"], ["POST", "/api/edit/save-rule"], ["GET", "/api/teams/1"], ["GET", "/api/teams/1/agents/1"], ["GET", "/api/teams/1/documents/1"], ["GET", "/api/teams/1/documents/1/picture"], ["POST", "/api/edit/save-document"], ["POST", "/api/edit/share"], ["GET", "/api/live"], ["POST", "/api/alerts/key"], ["POST", "/api/alerts/on"], ["POST", "/api/alerts/1/off"], ["POST", "/api/alerts/1/test"], ["POST", "/api/new-team"], ["POST", "/api/team-file"], ["POST", "/api/edit/make-team"], ["GET", "/api/starters"], ["GET", "/api/teams/1/file"], ["GET", "/api/teams/1/save"]]) {
      assert.equal((await send(m, p, m === "POST" ? { body: {} } : {})).status, 401, p);
    }
    assert.match(await (await send("GET", "/")).text(), /Your home's password/);
    assert.equal((await send("POST", "/sign-in", { body: "password=wrong" })).status, 403);
    const me = await signIn();
    assert.equal((await send("GET", "/api/overview", { headers: me })).status, 200);
  });

  test("a forged, old or other-password session is refused", async () => {
    const me = await signIn();
    const forged = me.Cookie.replace(/=\d+/, "=99999999999999");
    assert.equal((await send("GET", "/api/overview", { headers: { Cookie: forged } })).status, 401);
    t.clock.now += 31 * 86_400_000;
    assert.equal((await send("GET", "/api/overview", { headers: me })).status, 401);
    t.clock.now -= 31 * 86_400_000;
    password = "another-made-up-password";
    assert.equal((await send("GET", "/api/overview", { headers: me })).status, 401);
  });

  test("a home without a proper password stays closed", async () => {
    password = "short";
    assert.equal((await send("GET", "/")).status, 503);
    assert.equal((await send("POST", "/sign-in", { body: "password=short" })).status, 503);
  });

  test("another website can't make changes", async () => {
    const me = await signIn();
    for (const from of ["cross-site", "same-site", null]) {
      assert.equal((await send("POST", "/api/runs", { headers: me, from, body: { team: 1, request: "x", once: "12345678" } })).status, 403);
    }
    assert.equal((await send("GET", "/api/live", { headers: me, from: "cross-site" })).status, 403);
  });

  test("guessing the password is stopped", async () => {
    for (let i = 0; i < 10; i++) await send("POST", "/sign-in", { body: "password=wrong" });
    const r = await send("POST", "/sign-in", { body: `password=${PASSWORD}` });
    assert.equal(r.status, 429);
    assert.match(await r.text(), /Wait 10 minutes/);
  });
});

describe("helpers", () => {
  test("a code pairs one computer once, and only a hash of its key is kept", async () => {
    const h = await addHelper(await signIn());
    assert.match(h.key, /^rah_[0-9a-f]{64}$/);
    const again = await send("POST", "/helper/pair", { from: null, body: { code: h.code, name: "Thief", ais: ["ai-one"] } });
    assert.equal(again.status, 403);
    assert.match(await again.text(), /wrong, already used or too old/);
    const stored = JSON.stringify(t.sql("SELECT * FROM helpers"));
    assert.ok(!stored.includes(h.key) && !stored.includes(h.code.replace("-", "")));
  });

  test("a helper's key opens nothing but helper calls, and a session opens no helper calls", async () => {
    const me = await signIn();
    const h = await addHelper(me);
    assert.equal((await send("POST", "/helper/next", { from: null, headers: h.auth, body: {} })).status, 200);
    assert.equal((await send("GET", "/api/overview", { headers: h.auth })).status, 401);
    assert.equal((await send("POST", "/helper/next", { headers: me, body: {} })).status, 401);
    assert.equal((await send("POST", "/helper/next", { headers: { Authorization: `Bearer rah_${"0".repeat(64)}` }, body: {} })).status, 401);
  });

  test("a removed helper is told so on its next call", async () => {
    const me = await signIn();
    const h = await addHelper(me);
    await send("POST", `/api/helpers/${h.id}/remove`, { headers: me, body: {} });
    const r = await send("POST", "/helper/next", { from: null, headers: h.auth, body: {} });
    assert.equal(r.status, 401);
    assert.equal(((await r.json()) as { removed: boolean }).removed, true);
  });

  test("only the signed-in user can say a computer is fixed", async () => {
    const me = await signIn();
    const h = await addHelper(me);
    const at = `/api/helpers/${h.id}/try-again`;
    assert.equal((await send("POST", at, { from: null, headers: h.auth, body: {} })).status, 401);
    assert.deepEqual(await (await send("POST", at, { headers: me, body: {} })).json(), { ready: true });
  });

  test("broken or huge requests get a plain answer and change nothing", async () => {
    const h = await addHelper(await signIn());
    for (const body of ["not json", "[]", "null"]) assert.equal((await send("POST", "/helper/save", { from: null, headers: h.auth, body })).status, 400);
    assert.equal((await send("POST", "/helper/save", { from: null, headers: h.auth, body: "x".repeat(1_000_001) })).status, 413);
    for (const path of ["save", "finish", "give-back", "alive"]) {
      for (const body of [{}, { job: "1", handover: null, n: {}, item: 4 }, { job: 1e99, handover: -1 }]) {
        const r = await send("POST", `/helper/${path}`, { from: null, headers: h.auth, body });
        assert.equal(r.status, 200, `${path} ${JSON.stringify(body)}`);
        assert.match(((await r.json()) as { status: string }).status, /^(moved|rejected)$/);
      }
    }
  });
});

describe("deciding about a result", () => {
  test("only the signed-in user can, from this page only, never a helper", async () => {
    const me = await signIn();
    const h = await addHelper(me);
    const { id } = (await (await send("POST", "/api/runs", { headers: me, body: { team: 1, request: "Find one", once: "decide-once-1" } })).json()) as { id: number };
    const at = `/api/runs/${id}/decide`;
    const body = { job: 1, n: 1, version: 1, do: "accept" };
    assert.equal((await send("POST", at, { from: null, headers: h.auth, body })).status, 401);
    assert.equal((await send("GET", `/api/runs/${id}/results/1/1`, { headers: h.auth })).status, 401);
    assert.equal((await send("POST", at, { headers: me, body, from: "cross-site" })).status, 403);
    const r = await send("POST", at, { headers: me, body });
    assert.deepEqual([r.status, /already decided/.test(((await r.json()) as { problem: string }).problem)], [400, true]);
    assert.equal((await send("GET", `/api/runs/${id}/results/1/1`, { headers: me })).status, 404);
    assert.equal((await send("GET", at, { headers: me })).status, 404);
  });
});

describe("answering the lead and changing the answer", () => {
  test("only the signed-in user can, from this page only, never a helper", async () => {
    const me = await signIn();
    const h = await addHelper(me);
    const { id } = (await (await send("POST", "/api/runs", { headers: me, body: { team: 1, request: "Find one", once: "reply-once-1" } })).json()) as { id: number };
    const { job } = (await (await send("POST", "/helper/next", { from: null, headers: h.auth, body: {} })).json()) as { job: { id: number; handover: number; ai: string } };
    const move = (m: unknown) => send("POST", "/helper/finish", { from: null, headers: h.auth, body: { job: job.id, handover: job.handover, ai: job.ai, move: m } });
    assert.equal(((await (await move({ do: "ask", text: "Which town?" })).json()) as { status: string }).status, "saved");
    for (const [what, body] of [["reply", { n: 1, text: "Harborville" }], ["answer", { version: 1, text: "Mine" }]] as const) {
      const at = `/api/runs/${id}/${what}`;
      assert.equal((await send("POST", at, { from: null, headers: h.auth, body })).status, 401, what);
      assert.equal((await send("POST", at, { headers: me, body, from: "cross-site" })).status, 403, what);
      assert.equal((await send("GET", at, { headers: me })).status, 404, what);
    }
    assert.deepEqual(await (await send("POST", `/api/runs/${id}/reply`, { headers: me, body: { n: 1, text: "Harborville" } })).json(), { n: 1 });
    const early = await send("POST", `/api/runs/${id}/answer`, { headers: me, body: { version: 1, text: "Mine" } });
    assert.deepEqual([early.status, /Reload the page/.test(((await early.json()) as { problem: string }).problem)], [400, true]);
  });
});

describe("setting up teams", () => {
  test("the signed-in user can, from this page only, and a problem comes back in plain words", async () => {
    const me = await signIn();
    const add = (body: unknown, from?: string) => send("POST", "/api/edit/add-team", { headers: me, body, from });
    assert.equal((await add({ name: "Reports", newClient: "Harbor Bakery" }, "cross-site")).status, 403);
    const { id } = (await (await add({ name: "Reports", newClient: "Harbor Bakery" })).json()) as { id: number };
    const team = (await (await send("GET", `/api/teams/${id}`, { headers: me })).json()) as { name: string; agents: { id: number }[] };
    assert.equal(team.name, "Reports");
    assert.equal((await send("GET", `/api/teams/${id}/agents/${team.agents[0].id}`, { headers: me })).status, 200);
    // An agent is only found under its own team.
    assert.equal((await send("GET", `/api/teams/1/agents/${team.agents[0].id}`, { headers: me })).status, 404);
    assert.equal((await send("GET", "/api/teams/99", { headers: me })).status, 404);
    for (const [what, body] of [["add-team", { name: "Reports", newClient: "harbor bakery" }], ["add-team", {}], ["save-agent", { team: "1" }], ["constructor", {}], ["save-rule", { team: 1, text: { a: 1 } }], ["save-skill", { team: 1, agent: 2, title: ["x"], text: 5 }]] as const) {
      const r = await send("POST", `/api/edit/${what}`, { headers: me, body });
      assert.equal(r.status, 400, what);
      assert.match(((await r.json()) as { problem: string }).problem, /^[A-Z].*[.]$/);
    }
  });

  test("a helper's key can't change or read a team", async () => {
    const { auth } = await addHelper(await signIn());
    assert.equal((await send("POST", "/api/edit/save-rule", { headers: auth, body: { team: 1, text: "x" } })).status, 401);
    assert.equal((await send("GET", "/api/teams/1", { headers: auth })).status, 401);
  });
});

describe("alerts", () => {
  test("the page turns them on and off, for a browser maker's address only", async () => {
    const me = await signIn();
    const phone = new Phone("https://fcm.googleapis.com/fcm/send/made-up");
    const { key } = (await (await send("POST", "/api/alerts/key", { headers: me, body: {} })).json()) as { key: string };
    assert.equal(Buffer.from(key, "base64url").length, 65);
    assert.deepEqual(await (await send("POST", "/api/alerts/key", { headers: me, body: {} })).json(), { key }, "it stays the same");
    const on = (more: object = {}) => send("POST", "/api/alerts/on", { headers: me, body: { ...phone.subscription(), name: "Android phone, Chrome", before: 0, ...more } });
    for (const endpoint of ["https://example.com/x", "http://fcm.googleapis.com/x", "http://169.254.169.254/x", undefined]) {
      const r = await on({ endpoint });
      assert.equal(r.status, 400);
      assert.match(await r.text(), /Use Chrome, Edge, Firefox or Safari/);
    }
    assert.equal((await on({ keys: undefined })).status, 400);
    assert.equal((await send("POST", "/api/alerts/on", { headers: me, from: "cross-site", body: phone.subscription() })).status, 403);
    const { id } = (await (await on()).json()) as { id: number };
    const shown = await (await send("GET", "/api/overview", { headers: me })).text();
    assert.match(shown, /Android phone, Chrome/);
    assert.ok(!shown.includes("made-up"));
    assert.equal((await send("POST", `/api/alerts/${id}/test`, { headers: me, body: {} })).status, 200);
    const { auth } = await addHelper(me);
    assert.equal((await send("POST", `/api/alerts/${id}/off`, { headers: auth, body: {} })).status, 401);
    assert.equal((await send("POST", `/api/alerts/${id}/off`, { headers: me, body: {} })).status, 200);
    assert.deepEqual(t.core.overview().phones, []);
  });

  test("the part that runs while the page is closed only shows text, and opens only this home", async () => {
    const on: Record<string, (e: unknown) => void> = {};
    const shown: { title: string; how: { body: string; tag?: string; data: { to: string } } }[] = [], opened: string[] = [];
    let wait: Promise<unknown> = Promise.resolve();
    const waitUntil = (p: Promise<unknown>) => void (wait = p);
    const self = {
      location: { origin: URL_ }, addEventListener: (what: string, fn: (e: unknown) => void) => (on[what] = fn), skipWaiting() {},
      registration: { showNotification: async (title: string, how: (typeof shown)[number]["how"]) => void shown.push({ title, how }) },
      clients: { claim: async () => {}, matchAll: async () => [], openWindow: async (to: string) => void opened.push(to) },
    };
    new Function("self", page.ALERTS_JS)(self);
    const push = async (data: unknown) => {
      on.push({ data: data === undefined ? null : { json: () => JSON.parse(String(data)) }, waitUntil });
      await wait;
      return shown.at(-1)!;
    };
    const click = async (to: string) => {
      on.notificationclick({ notification: { close() {}, data: { to } }, waitUntil });
      await wait;
      return opened.at(-1);
    };
    assert.deepEqual((({ title, how }) => [title, how.body, how.tag])(await push(JSON.stringify({ title: "Orders", body: "Asks you a question.", to: "/#/work/5", tag: "x" }))), ["Orders", "Asks you a question.", "x"]);
    for (const odd of ["not json", undefined, "{}"]) assert.equal((await push(odd)).how.body, "Something needs you.", "a browser takes alerts away from a page that shows nothing");
    assert.equal(await click("/#/work/5"), `${URL_}/#/work/5`);
    for (const odd of ["https://example.com/", "//example.com", "/#/work/5/../x", "javascript:alert(1)"]) assert.equal(await click(odd), `${URL_}/`);
    const r = await send("GET", "/alerts.js");
    assert.match(r.headers.get("Content-Type")!, /javascript/);
  });
});

describe("the page", () => {
  test("what is new, answers and results show bold words, headings, lists and tables, and everything else as plain text", () => {
    // Just enough of a page for these functions.
    class Part {
      tagName: string;
      kids: (Part | string)[] = [];
      extra = "";
      constructor(tag: string) { this.tagName = tag; }
      setAttribute(k: string, v: string) { this.extra += ` ${k}=${v}`; }
      set className(v: string) { if (v === "deep") this.extra += " deep"; }
      get lastChild() { return this.kids.at(-1); }
      append(...k: (Part | string)[]) { this.kids.push(...k); }
      toString(): string { return `<${this.tagName}${this.extra}>${this.kids.join("")}</${this.tagName}>`; }
    }
    const take = (name: string) => page.APP_JS.slice(page.APP_JS.indexOf(`function ${name}(`)).split("\n}\n")[0] + "\n}";
    const line = page.APP_JS.split("\n").filter((l) => /^const (bold|slanted) =/.test(l)).join("\n");
    const all = new Function("document", `${take("el")}\n${line}\n${take("formatted")}\nreturn (t) => formatted(t).kids.join("");`)({ createElement: (t: string) => new Part(t) }) as (t: string) => string;
    for (const [text, shown] of [
      ["- **Singing.** Teams can sing.\r\n- Press **Go** or **Stop**.\n\nUpdate both.", "<ul><li><b>Singing.</b> Teams can sing.</li><li>Press <b>Go</b> or <b>Stop</b>.</li></ul><p>Update both.</p>"],
      ["2 ** 3 is 8. 2**3. <b>x</b> **open", "<p>2 ** 3 is 8. 2**3. <b>x</b> **open</p>"],
      ["Hi Ann,\nthanks.\n\nBye,\nBen", "<p>Hi Ann,\nthanks.</p><p>Bye,\nBen</p>"],
      ["## **Subject** lines\n1. One\n   - more\n2) Two\n   goes on\n\n3. Three", "<h4>Subject lines</h4><ol><li value=1>One</li><li deep>more</li><li value=2>Two\ngoes on</li><li value=3>Three</li></ol>"],
      ["* a\n* b\n---\nend", "<ul><li>a</li><li>b</li></ul><hr></hr><p>end</p>"],
      ["| Name | Price |\n|---|:-:|\n| **Oven** | 5 |\nafter", "<div><table><tr><th>Name</th><th>Price</th></tr><tr><td><b>Oven</b></td><td>5</td></tr></table></div><p>after</p>"],
      ["```\n**a**\n- b\n```", "<pre>**a**\n- b</pre>"],
      ["```\nnever closed", "<p>```\nnever closed</p>"],
      ["*Warm* rolls, 5*3*2, 2 * 3 * 4", "<p><i>Warm</i> rolls, 5*3*2, 2 * 3 * 4</p>"],
      ["a | b", "<p>a | b</p>"], ["-5 degrees\n#tag", "<p>-5 degrees\n#tag</p>"], ["", ""],
    ]) assert.equal(all(text), shown);
    const long = "**".repeat(10_000) + "a ".repeat(10_000) + "|-".repeat(5_000);
    const from = Date.now();
    all(`${long}\n${long}`);
    assert.ok(Date.now() - from < 2_000, "a long odd text doesn't hold up the page");
  });

  test("its script is valid and shows text only as text", () => {
    assert.doesNotThrow(() => new Function(page.APP_JS));
    assert.ok(!/innerHTML|insertAdjacentHTML|document\.write|eval\(/.test(page.APP_JS));
  });

  test("a page that stayed open loads again after an update, but never loses what is typed or a code", async () => {
    const me = await signIn();
    assert.equal((await send("GET", "/api/overview", { headers: me })).headers.get("X-Home"), VERSION);
    // A page from before 0.1.8 doesn't say its version. Told that it is signed out, it loads again.
    const { id } = await (await send("POST", "/api/runs", { headers: me, body: { team: 1, request: "Find 2 suppliers", once: "open-page-1" } })).json() as { id: number };
    const old = (path: string) => handle(new Request(URL_ + path, { headers: { ...me, "Sec-Fetch-Site": "same-origin" } }), { password, now: () => t.clock.now }, home);
    for (const path of ["/api/overview?work=1", `/api/runs/${id}`]) assert.equal((await old(path)).status, 401);

    // The page's own lines, with a made-up browser around them.
    const code = page.APP_JS.replace(/\r/g, ""), from = code.indexOf("/** This page was made by an older"), lines = code.slice(from, code.indexOf("let workAt", from));
    const box = { value: "", defaultValue: "", type: "text" }, kept = new Map<string, string>();
    let loads = 0;
    const p = new Function("main", "sessionStorage", "location", `let draft = "", speaking = false, added = [], pairing = null; ${lines}; return { set: (o, d, c) => { old = o; draft = d; pairing = c; }, renewed };`)(
      { querySelectorAll: () => [box] }, { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: unknown) => kept.set(k, String(v)) }, { reload: () => loads++ },
    ) as { set(old: boolean, draft: string, code: { until: number } | null): void; renewed(): boolean };
    p.set(false, "", null);
    assert.equal(p.renewed(), false);
    p.set(true, "Find ten", null);
    assert.equal(p.renewed(), false);
    p.set(true, "", { until: Date.now() + 60_000 });
    assert.equal(p.renewed(), false);
    p.set(true, "", { until: Date.now() - 1 });
    box.value = "half an answer";
    assert.equal(p.renewed(), false);
    // The team that is chosen stands in a box to type in. It counted as typed, so no open page ever loaded again.
    assert.match(code, /const settle = \(\) => \{ box\.value = box\.defaultValue = chosen\(\); \};/);
    assert.equal(code.split("box.value = chosen()").length, 1);
    box.value = box.defaultValue = "Orders, for Harbor Bakery";
    assert.deepEqual([p.renewed(), p.renewed(), loads], [true, false, 1], "once, not again and again");
  });

  test("its script uses only names that exist, and never changes a fixed one", () => {
    // The page is one long text, so the usual check of types doesn't see into it.
    const folder = mkdtempSync(join(tmpdir(), "page-"));
    const files = Object.entries({ "app.js": page.APP_JS, "alerts.js": page.ALERTS_JS }).map(([name, code]) => {
      writeFileSync(join(folder, name), code);
      return join(folder, name);
    });
    const tsc = join(import.meta.dirname, "../node_modules/typescript/bin/tsc");
    const said = files.map((f) => spawnSync(process.execPath, [tsc, "--ignoreConfig", "--noEmit", "--allowJs", "--checkJs", "--strict", "false", "--target", "es2023", "--lib", "es2023,dom,dom.iterable", "--types", "", f], { encoding: "utf8" }).stdout).join("\n");
    rmSync(folder, { recursive: true });
    // It finds much that is fine in a page. If it found nothing at all, it didn't look.
    assert.match(said, /error TS/);
    // Unknown names, a changed constant, and the same name twice.
    assert.deepEqual(said.split("\n").filter((l) => /error TS(2304|2552|2588|2451|2300|2448):/.test(l)), []);
  });

  // It once counted only the work that goes on, so in a real home, where all was done, the choice never showed.
  test("how many works are on a page can be chosen as soon as there are more than five, also when all are done", () => {
    const line = page.APP_JS.split("\n").find((l) => l.startsWith("const choice = "))!;
    const choice = new Function(`${line}; return choice;`)() as (pages: number, here: number) => boolean;
    assert.deepEqual([choice(1, 0), choice(1, 5), choice(2, 5), choice(2, 1), choice(1, 6), choice(1, 20)], [false, false, true, true, true, true]);
    assert.match(page.APP_JS, /pages\(o\.work, o\.runs\.length\)/);
    assert.match(page.APP_JS, /perPage\(w, here\)\)/);
    // On an iPhone the choice had the phone's own look, lower than the buttons beside it.
    assert.match(page.APP_JS, /el\("span", \{ class: "count" \}, box\)/);
  });

  test("projects that need the user or go on come first", () => {
    const line = page.APP_JS.split("\n").find((l) => l.startsWith("const soonest = "))!;
    const soonest = new Function(`${line}; return soonest;`)() as (p: { yours: number; state: string }) => number;
    const all = [{ yours: 0, state: "done" }, { yours: 0, state: "new" }, { yours: 0, state: "going" }, { yours: 1, state: "paused" }, { yours: 0, state: "paused" }];
    assert.deepEqual(all.toSorted((a, b) => soonest(a) - soonest(b)).map((p) => (p.yours ? "yours" : p.state)), ["yours", "going", "paused", "new", "done"]);
  });

  test("Ask a team: one box finds a team by its own name and by its client's", () => {
    const from = page.APP_JS.indexOf("const plainLetters = "), to = page.APP_JS.indexOf("/** A drop-down to type in");
    const matching = new Function(page.APP_JS.slice(from, to) + "return matching;")() as (all: { value: string; text: string; more: string }[], typed: string) => { value: string }[];
    const all = [{ value: "1", text: "Research", more: "My own work" }, { value: "2", text: "Offers", more: "Paper Bakery" }, { value: "3", text: "Research", more: "Caf\u00e9 Paper" }, { value: "new", text: "A new client\u2026", more: "" }];
    const finds = (typed: string) => matching(all, typed).map((o) => o.value).join();
    assert.equal(finds(""), "1,2,3,new");
    assert.equal(finds("res"), "1,3,new");
    assert.equal(finds(" RES cafe"), "3,new", "every word counts, in any order, without accents");
    assert.equal(finds("bakery"), "2,new");
    assert.equal(finds("zzz"), "new");
  });

  test("what an agent may ask for leaves out what only looks now", () => {
    const from = page.APP_JS.indexOf("const stillAsks = "), to = page.APP_JS.indexOf("/** What the user sees who chooses the client's tools");
    const asks = new Function(page.APP_JS.slice(from, to) + "return stillAsks;")() as (t: object, a: object) => string[];
    const offers = [{ name: "books__get_order" }, { name: "books__save_order", changes: true }];
    assert.deepEqual(asks({ offers }, { asks: ["books__get_order", "books__save_order", "books__not_there_now"] }), ["books__save_order", "books__not_there_now"]);
  });

  test("long lists show the first page, the last one and those around this one", () => {
    const from = page.APP_JS.indexOf("const pageNumbers = "), to = page.APP_JS.indexOf("/** On a phone everything fits on one line");
    const numbers = new Function(page.APP_JS.slice(from, to) + "return pageNumbers;")() as (at: number, of: number, near: number) => (number | null)[];
    const shown = (at: number, of: number, near = 2) => numbers(at, of, near).map((n) => n ?? "…").join(" ");
    assert.equal(shown(25, 50), "1 … 23 24 25 26 27 … 50");
    assert.equal(shown(1, 50), "1 2 3 … 50");
    assert.equal(shown(50, 50), "1 … 48 49 50");
    assert.equal(shown(5, 9), "1 2 3 4 5 6 7 8 9", "a gap of one page is that page");
    assert.equal(shown(25, 50, 1), "1 … 24 25 26 … 50");
    assert.equal(shown(2, 2), "1 2");
  });

  test("on a phone the pages are one line: first, back, where you are, next, last", async () => {
    type El = { tag: string; at: Record<string, any>; kids: any[] };
    const from = page.APP_JS.indexOf("const pageNumbers = "), to = page.APP_JS.indexOf("function listPage(");
    const el = (tag: string, at: object, ...kids: unknown[]): El => ({ tag, at, kids: kids.flat().filter((k) => k != null) });
    const pager = (width: number) => new Function("el", "window", page.APP_JS.slice(from, to) + "return pager;")(el, { innerWidth: width }) as (at: number, of: number, go: (n: number) => void, more?: unknown) => El | null;
    const line = (width: number, at: number, of: number) => pager(width)(at, of, () => {})!.kids.map((k: El) => (k.at.disabled ? `(${k.kids[0]})` : k.kids[0])).join(" ");
    assert.equal(line(390, 1, 5), "(«) (‹) 1/5 › »");
    assert.equal(line(390, 3, 50), "« ‹ 3/50 › »");
    assert.equal(line(390, 5, 5), "« ‹ 5/5 (›) (»)");
    assert.equal(line(1200, 3, 5), "‹ 1 2 3 4 5 ›");
    const went: number[] = [], all = pager(390)(3, 9, (n) => went.push(n))!.kids.filter((k: El) => k.tag === "button");
    for (const b of all) await b.at.onclick();
    assert.deepEqual(went, [1, 2, 4, 9]);
    assert.equal(pager(390)(1, 1, () => {}), null);
    assert.deepEqual(pager(390)(1, 1, () => {}, "how many")!.kids, ["how many"], "with one page only the choice of how many is left");
  });

  test("every link to a new name says whether it is the team's or the client's", () => {
    for (const t of ['"Rename client"', '"Rename team"', '"Rename or delete the client "', '"Rename or delete client"', '"Delete team"']) assert.ok(page.APP_JS.includes(t), t);
    // A team is renamed on its own page only, not in the list of teams as well.
    assert.ok(!page.APP_JS.includes('"Rename the team "'));
    assert.ok(!page.APP_JS.includes('"Rename"'));
  });

  test("clients fold up as soon as the list would get long, and stay as the user left them", () => {
    type El = { tag: string; at: Record<string, any>; kids: unknown[] };
    const from = page.APP_JS.indexOf("const folds = "), to = page.APP_JS.indexOf("// ---------- Setting up a team");
    const el = (tag: string, at: object, ...kids: unknown[]): El => ({ tag, at, kids: kids.flat(9) });
    const list = new Function("el", "button", "plural", page.APP_JS.slice(from, to) + "return teamList;")(el, () => null, (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`);
    const home = (...teams: number[]) => ({ clients: teams.map((_, i) => ({ id: i + 1, name: `Client ${i + 1}` })), teams: teams.flatMap((n, i) => Array.from({ length: n }, (_, k) => ({ id: i * 100 + k, clientId: i + 1, name: `Team ${k}`, members: [] }))) });
    const clients = (o: object): El[] => list(o).kids.filter((k: El | null) => k?.tag === "details"), open = (o: object) => clients(o).map((c) => c.at.open);
    assert.deepEqual([open(home(1)), open(home(3)), open(home(4)), open(home(1, 0))], [[true], [true], [false], [false, false]]);
    assert.match(JSON.stringify(clients(home(2, 1, 0)).map((c) => c.kids[0])), /2 teams.*1 team".*No team yet/);
    clients(home(1, 1))[1].at.ontoggle({ target: { open: true } });
    assert.deepEqual(open(home(1, 1)), [false, true]);
    clients(home(1, 1))[1].at.ontoggle({ target: { open: false } });
    assert.deepEqual(open(home(1, 1)), [false, false]);
  });

  test("the line about Ringkeeper Connect is closed for good", async () => {
    const me = await signIn(), connect = async () => ((await (await send("GET", "/api/overview", { headers: me })).json()) as { connect: object }).connect;
    assert.deepEqual(await connect(), { linked: false, closed: false });
    assert.equal((await send("POST", "/api/edit/close-connect", { headers: me, body: {} })).status, 200);
    assert.deepEqual(await connect(), { linked: false, closed: true });
  });

  test("uses plain words", () => {
    const all = [page.APP_JS.replaceAll("serviceWorker", ""), page.ALERTS_JS, page.homePage(), page.signInPage(), page.noPasswordPage(), page.claudePage(), page.claudeProblemPage("x"), JSON.stringify([TOOLS, SUGGESTS]),
      page.allowPage({ app: "Claude", clients: [{ id: 1, name: "x" }], fields: {}, problem: "", ticked: [], perDay: "" })].join("\n")
      // Claude Code's own commands, exactly as they have to be typed. "inputSchema" is a name Claude reads, not a person.
      .replace("claude mcp add --transport http ringkeeper-agents ", "").replace("claude mcp login ringkeeper-agents", "").replaceAll('"inputSchema"', "").replace("Workers &amp; Pages", "").replace("Workers & Pages", "")
      // The exact words on a button in ChatGPT, and OpenAI's own name for a field.
      .replace("Add custom MCP server", "")
      // Names inside the part that reads PDFs. Nobody sees them.
      .replace("GlobalWorkerOptions.workerSrc", "").replace("/pdf/pdf.worker.min.mjs", "");
    // GitHub's own address for the download isn't a text anybody reads.
    assert.ok(!/worker|runner|orchestrator|lease|checkpoint|schema|gateway|mcp/i.test(all.replaceAll(/ringkeeper-(?:agents|connect)\/releases\/latest/g, "")));
  });

  test("the part that reads PDFs is exactly Mozilla's: pdfjs-dist 6.5.438, legacy/build", () => {
    // To update it, take the three files from the npm package, look at what changed, and put the new sums here.
    const sum = (f: string) => createHash("sha256").update(readFileSync(join(import.meta.dirname, "../public/pdf", f))).digest("hex");
    assert.deepEqual(["pdf.min.mjs", "pdf.worker.min.mjs", "LICENSE"].map(sum), ["522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42", "b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31", "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594"]);
  });

  test("a picture is only ever shown as a JPEG, to the signed-in user or a computer that is at its job", async () => {
    const me = await signIn();
    const picture = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString("base64");
    const made = await send("POST", "/api/edit/save-document", { headers: me, body: { team: 1, kind: "picture", title: "Window", text: "Our window", picture } });
    const { id } = (await made.json()) as { id: number };
    const r = await send("GET", `/api/teams/1/documents/${id}/picture`, { headers: me });
    assert.deepEqual([r.status, r.headers.get("Content-Type"), r.headers.get("X-Content-Type-Options"), Buffer.from(await r.arrayBuffer()).toString("base64")], [200, "image/jpeg", "nosniff", picture]);
    assert.equal((await send("GET", "/api/teams/1/documents/99/picture", { headers: me })).status, 404);
    const { auth } = await addHelper(me);
    const asked = (headers?: Record<string, string>) => send("POST", "/helper/picture", { from: null, headers, body: { job: 1, handover: 1, n: 1 } });
    assert.equal((await asked()).status, 401);
    assert.deepEqual(await (await asked(auth)).json(), { status: "moved" });
  });

  test("every page has the icons, and each file is there, exactly as in brand/", () => {
    const read = (f: string) => readFileSync(join(import.meta.dirname, "../", f));
    const from = { "icon.svg": "svg", "mark-for-light.svg": "svg", "mark-for-dark.svg": "svg", "logo-for-light.svg": "svg", "logo-for-dark.svg": "svg", "icon-64.png": "png", "apple-touch-icon.png": "png", "icon-192.png": "png", "icon-512.png": "png", "icon-maskable-512.png": "png" };
    for (const [f, folder] of Object.entries(from)) assert.ok(read(`public/${f}`).equals(read(`../brand/${folder}/${f}`)), f);
    const manifest = JSON.parse(read("public/manifest.webmanifest").toString()) as { name: string; icons: { src: string; sizes: string }[] };
    assert.equal(manifest.name, "Ringkeeper Agents");
    for (const { src, sizes } of manifest.icons) assert.equal(`${read(`public${src}`).readUInt32BE(16)}x${read(`public${src}`).readUInt32BE(20)}`, sizes, src);
    for (const html of [page.signInPage(), page.noPasswordPage(), page.homePage(), page.notFoundPage()]) {
      for (const f of ["icon-64.png", "icon.svg", "apple-touch-icon.png", "manifest.webmanifest"]) assert.ok(html.includes(`href="/${f}"`), f);
      for (const [, f] of html.matchAll(/(?:src|srcset)="\/([\w.-]+\.(?:svg|png))"/g)) assert.ok(Object.hasOwn(from, f), f);
    }
    // The ring always stays: none of the drawings a page shows is the one without it.
    for (const f of Object.keys(from).filter((x) => x.endsWith(".svg"))) assert.match(read(`public/${f}`).toString(), /<circle [^>]*fill="none"/, f);
    assert.doesNotMatch([page.signInPage(), page.noPasswordPage(), page.homePage(), page.notFoundPage(), page.APP_JS, page.ALERTS_JS].join(), /favicon/);
    // The logo is a drawing. The name stays there as text.
    for (const html of [page.signInPage(), page.noPasswordPage(), page.homePage()]) assert.match(html.replace(/<title>.*?<\/title>/, ""), />Ringkeeper Agents</);
  });

  test("may only load and call the home itself", async () => {
    const r = await send("GET", "/");
    assert.match(r.headers.get("Content-Security-Policy")!, /^default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'$/);
  });

  test("pairing codes have no look-alike letters", () => {
    for (let i = 0; i < 200; i++) assert.match(pairingCode(), /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
  });
});

test("notes and files over the page's own addresses", async () => {
  const me = await signIn();
  const post = (what: string, body: unknown) => send("POST", `/api/edit/${what}`, { headers: me, body });
  // The longest file, in letters that take the most room.
  const text = "\u00fc".repeat(100_000);
  assert.equal((await post("save-document", { team: 1, kind: "file", title: "long.txt", text })).status, 200);
  const got = await send("GET", "/api/teams/1/documents/1", { headers: me });
  assert.equal(((await got.json()) as { text: string }).text, text);
  const team = await (await send("GET", "/api/teams/1", { headers: me })).text();
  assert.ok(team.length < 5_000, "the team's page doesn't carry the texts");
  const gone = await send("GET", "/api/teams/1/documents/2", { headers: me });
  assert.equal(gone.status, 404);
  assert.match(await gone.text(), /That note or file isn't here any more/);
  assert.equal((await post("save-document", { team: 1, kind: "note", title: "x", text: "" })).status, 400);
});

test("a team is saved as a file and read again, by the signed-in user from this page only", async () => {
  const me = await signIn();
  const { auth } = await addHelper(me);
  const r = await send("GET", "/api/teams/1/save", { headers: me });
  assert.equal(r.headers.get("Content-Disposition"), "attachment; filename*=UTF-8''first-team.team.json");
  assert.equal(r.headers.get("X-Content-Type-Options"), "nosniff");
  const text = await r.text();
  const read = await send("POST", "/api/team-file", { headers: me, body: { text } });
  assert.deepEqual([read.status, ((await read.json()) as { name: string }).name], [200, "First team"]);
  assert.equal((await send("POST", "/api/team-file", { headers: me, body: { text: "x" } })).status, 400);
  assert.equal((await send("GET", "/api/teams/9/save", { headers: me })).status, 404);
  for (const p of ["/api/team-file", "/api/new-team", "/api/edit/make-team"]) {
    assert.equal((await send("POST", p, { headers: me, from: "cross-site", body: {} })).status, 403, p);
    assert.equal((await send("POST", p, { headers: auth, from: null, body: {} })).status, 401, p);
  }
  const { id } = (await (await send("POST", "/api/new-team", { headers: me, body: { request: "Watch prices", client: 1, once: "once-once" } })).json()) as { id: number };
  assert.equal(((await (await send("GET", `/api/runs/${id}`, { headers: me })).json()) as { proposal: { team: null } }).proposal.team, null);
});
