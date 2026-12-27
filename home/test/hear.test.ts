// Speaking instead of typing. What turns the sound into text is made up here.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { handle } from "../src/app.ts";
import { MAX_SOUND, secondsOf } from "../src/hear.ts";
import type { Hear } from "../src/hear.ts";
import { APP_JS } from "../src/page.ts";
import { PASSWORD, plainHome } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const AT = "https://home.example.test";
let t: TestHome, cookie: string, heard: string[];
const says: Hear = async (s) => { heard.push(s); return { text: "  Find ten\n suppliers of paper bags. " }; };

/** A recording as the page makes it. change: spoils its head. */
const sound = (seconds: number, change: (v: DataView) => void = () => {}) => {
  const n = Math.round(seconds * 16_000), b = Buffer.alloc(44 + n * 2), v = new DataView(b.buffer, b.byteOffset, b.length);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16_000, 24); b.writeUInt32LE(32_000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  change(v);
  return b.toString("base64");
};
const send = (method: string, path: string, body?: string, hear: Hear | undefined = says, headers: Record<string, string> = {}) =>
  handle(new Request(AT + path, { method, body, headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin", "X-Page": "x", ...headers } }), { password: PASSWORD, now: () => t.clock.now, hear }, plainHome(t));
const speak = async (s: string, hear?: Hear) => {
  const r = await send("POST", "/api/hear", s, hear);
  return { status: r.status, ...((await r.json()) as { text?: string; problem?: string }) };
};

beforeEach(async () => {
  t = testHome();
  heard = [];
  cookie = "";
  const r = await send("POST", "/sign-in", new URLSearchParams({ password: PASSWORD }).toString(), says, { "Content-Type": "application/x-www-form-urlencoded" });
  cookie = r.headers.get("Set-Cookie")!.split(";")[0];
});

describe("speaking instead of typing", () => {
  test("the text comes back, and nothing is asked or kept but how long it was", async () => {
    const s = sound(3);
    assert.deepEqual(await speak(s), { status: 200, text: "Find ten suppliers of paper bags." });
    assert.deepEqual(heard, [s]);
    assert.deepEqual(t.core.overview().runs, []);
    assert.equal(String(t.sql("SELECT value FROM settings WHERE key = 'heard'")[0].value), JSON.stringify({ day: Math.floor(t.clock.now / 86_400_000), seconds: 3 }));
  });

  test("only the user, signed in and on this page", async () => {
    assert.equal((await send("POST", "/api/hear", sound(1), says, { Cookie: "" })).status, 401);
    assert.equal((await send("POST", "/api/hear", sound(1), says, { "Sec-Fetch-Site": "cross-site" })).status, 403);
    assert.deepEqual(heard, []);
  });

  test("only the one kind of recording, and its size says how long it is", async () => {
    assert.ok(Math.abs(secondsOf(sound(90)) - 90) < 0.001);
    for (const bad of ["", "not a sound", sound(1, (v) => v.setUint32(24, 8_000, true)), sound(1, (v) => v.setUint16(22, 2, true)), sound(1, (v) => v.setUint8(0, 0))]) {
      assert.match((await speak(bad)).problem!, /isn't readable/);
    }
    // It claims to be short, and is counted as long as it is.
    assert.ok(secondsOf(sound(60, (v) => v.setUint32(40, 10, true))) > 59);
    assert.match((await speak(sound(0.1))).problem!, /too short/);
    assert.ok(sound(120).length <= MAX_SOUND);
    assert.match((await speak(sound(125))).problem!, /at most 2 minutes/);
    assert.deepEqual(heard, []);
  });

  test("30 minutes a day, then it says when it goes on", async () => {
    for (let i = 0; i < 15; i++) assert.equal((await speak(sound(120))).status, 200);
    assert.match((await speak(sound(1))).problem!, /enough speaking for today: 30 minutes a day/);
    assert.equal(heard.length, 15);
    t.clock.now += 86_400_000;
    assert.equal((await speak(sound(1))).status, 200);
  });

  test("Cloudflare's own limit, a failure and silence are said in plain words", async () => {
    const fails = (m: string): Hear => async () => { throw new Error(m); };
    assert.match((await speak(sound(1), fails("4006: you have used up your daily free allocation of 10,000 neurons"))).problem!, /used up what it gives for free today/);
    const other = (await speak(sound(1), fails("secret inner words"))).problem!;
    assert.match(other, /didn't work\. Try again, or type/);
    assert.doesNotMatch(other, /secret/);
    assert.match((await speak(sound(1), async () => ({ text: "  " }))).problem!, /Nothing was heard/);
  });

  test("a home without it has no button and says so", async () => {
    const none = (path: string, method = "GET", body?: string) => handle(new Request(AT + path, { method, body, headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin", "X-Page": "x" } }), { password: PASSWORD, now: () => t.clock.now }, plainHome(t));
    assert.equal(((await (await none("/api/overview")).json()) as { hears: boolean }).hears, false);
    assert.equal(((await (await send("GET", "/api/overview")).json()) as { hears: boolean }).hears, true);
    assert.match(((await (await none("/api/hear", "POST", sound(1))).json()) as { problem: string }).problem, /can't turn speech into text/);
    assert.match(APP_JS, /o\.hears \? talkField\(box, .+\) : box/);
  });
});
