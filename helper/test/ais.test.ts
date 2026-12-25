// Whether an AI can be used here: a check that got no answer is made again, and never stays on the screen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { inTheWay, lookUntilKnown } from "../src/ais.ts";
import type { Ai } from "../src/ai.ts";
import { until } from "./kit.ts";

const ai = (ready: Ai["ready"]): Ai => ({ name: "Claude", ready, ask: async () => assert.fail("no AI is asked") }) as unknown as Ai;
const slow = ai(async () => { throw new Error("too slow"); });

test("an AI that gave no answer in time is looked at again until it does", async () => {
  let n = 0;
  const said: string[][] = [];
  const l = lookUntilKnown(async () => [await inTheWay(++n < 3 ? slow : ai(async () => null)), "Codex is signed out."], (w) => said.push(w), 5);
  await l.first;
  assert.match(said[0][0], /^Claude couldn't be checked on this computer\. It is looked at again every minute\.$/);
  await until("the answer", () => said.length === 3);
  assert.equal(said[2][0], "");
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(n, 3, "what is known isn't looked at again and again");
});

test("it ends when the helper stops, also in the middle of a look", async () => {
  let n = 0;
  const said: string[][] = [];
  const l = lookUntilKnown(async () => { n++; return [await inTheWay(slow)]; }, (w) => said.push(w), 5);
  l.stop();
  await l.first;
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual([n, said], [1, []]);
});
