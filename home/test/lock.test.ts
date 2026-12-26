// A saved home locked with a password, as the page does it on the user's device.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
// @ts-ignore: plain JavaScript for the browser.
import { lockHome, openHome } from "../public/lock/lock.mjs";

const head = { id: "home-1", savedAt: 5 }, parts = [{ table: "clients", rows: [["Müller Bäckerei"]] }, { table: "teams", rows: [["x".repeat(100_000)]] }];
const pieces = [head, ...parts].map((p) => JSON.stringify(p));
const PASSWORD = "five loaves é";
const text: string = await lockHome(pieces, PASSWORD);
const file = () => JSON.parse(text) as { locked: Record<string, unknown>; pieces: string[][] };

describe("a locked home file", () => {
  test("opens with its password, also typed another way, and holds nothing readable", async () => {
    assert.deepEqual(await openHome(file(), PASSWORD), { head, parts });
    assert.deepEqual(await openHome(file(), ` ${PASSWORD.normalize("NFD")} `), { head, parts }, "a phone may write é as two signs");
    for (const s of ["clients", "teams", "home-1", "Bäckerei", PASSWORD]) assert.ok(!text.includes(s), s);
  });

  test("is another file each time", async () => {
    const again = JSON.parse(await lockHome(pieces, PASSWORD));
    assert.notEqual(again.locked.salt, file().locked.salt);
    assert.notEqual(again.pieces[0][1], file().pieces[0][1]);
    assert.equal(new Set(file().pieces.map((p) => p[0])).size, 3);
  });

  test("a wrong password says so, and a short one isn't taken", async () => {
    await assert.rejects(openHome(file(), "five loaves e"), /password doesn't open/);
    await assert.rejects(openHome(file(), ""), /password doesn't open/);
    await assert.rejects(lockHome(pieces, "  short  "), /at least 10/);
  });

  test("a changed file isn't opened", async () => {
    const broken = async (change: (f: ReturnType<typeof file>) => void, why = /damaged/) => {
      const f = file();
      change(f);
      await assert.rejects(openHome(f, PASSWORD), why);
    };
    await broken((f) => ([f.pieces[1], f.pieces[2]] = [f.pieces[2], f.pieces[1]]));
    await broken((f) => (f.pieces[2] = f.pieces[1]));
    await broken((f) => (f.pieces[1][1] = f.pieces[1][1].replace(/^./, (c) => (c === "A" ? "B" : "A"))));
    await broken((f) => (f.pieces[1] = ["%", "%"]));
    await broken((f) => (f.pieces = []));
    await broken((f) => (f.locked.rounds = 1e12));
    // Without its last piece the count is another one, so not even the first opens.
    await broken((f) => f.pieces.pop(), /doesn't open/);
  });
});
