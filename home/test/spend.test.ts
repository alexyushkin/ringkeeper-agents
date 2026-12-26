import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { costOf, hold, mostFor, nothingSpent, settle, spentWords } from "../src/shared/spend.ts";
import type { Spent } from "../src/shared/spend.ts";

const price = { input: 1, cached: 0.1, output: 10, picture: 2_000 };
const held = (s: Spent, name: string, most: number): Spent => {
  const x = hold(s, name, most);
  assert.ok(typeof x === "object", String(x));
  return x;
};
const near = (a: number | undefined, b: number) => assert.ok(a !== undefined && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

describe("a spending limit the app counts by itself", () => {
  test("the most a question can cost is never less than what it costs", () => {
    const text = "Zwölf Brötchen für 3 €, 面包 🍞".repeat(500), bytes = new TextEncoder().encode(text).length;
    // Even if every byte were a token of its own.
    assert.ok(mostFor(price, bytes, 1, 16_000) >= costOf(price, { input: bytes + 2_000, output: 16_000 })!);
  });

  test("an answer costs what the price list says, with what was remembered at its own price", () => {
    near(costOf(price, { input: 1_000_000, cached: 400_000, output: 100_000 }), 0.6 + 0.04 + 1);
    near(costOf(price, { input: 10, cached: 50, output: 0 }), 0.000001);
    assert.equal(costOf(price, { input: 10 }), undefined);
    assert.equal(costOf(price, { output: 10 }), undefined);
  });

  test("a long question has its own prices, also for the most it can cost", () => {
    const long = { ...price, long: { from: 1_000, input: 2, cached: 0.2, output: 20 } };
    near(costOf(long, { input: 999, output: 1_000 }), (999 + 10_000) / 1e6);
    near(costOf(long, { input: 1_000, cached: 500, output: 1_000 }), (500 * 2 + 500 * 0.2 + 20_000) / 1e6);
    near(mostFor(long, 0, 0, 1_000), (2_000 * 2 + 20_000) / 1e6);
  });

  test("it stops before the limit, not after it", () => {
    let s = held(nothingSpent(1), "a", 0.6);
    assert.equal(hold(s, "b", 0.6), "wait", "the first one may turn out cheaper");
    s = settle(s, "a", 0.5);
    assert.equal(hold(s, "b", 0.6), "full");
    s = settle(held(s, "b", 0.5), "b", 0.5);
    assert.equal(s.dollars, 1);
    assert.equal(hold(s, "c", 0.0001), "full");
  });

  test("what nobody can say counts in full, and the words say so", () => {
    let s = settle(held(nothingSpent(5), "a", 0.25), "a", undefined);
    assert.deepEqual([s.dollars, s.unknown], [0, { questions: 1, dollars: 0.25 }]);
    s = settle(held(s, "b", 1), "b", 1);
    assert.equal(spentWords(s), "$1.00 of $5.00 spent, counted by this app. For 1 question the cost isn't known: at most $0.25, and that counts too.");
    assert.equal(hold(s, "c", 3.8), "full");
    assert.match(spentWords(settle(held(nothingSpent(5), "a", 1), "a", 0.001)), /^less than \$0\.01 of \$5\.00/);
  });

  test("nothing is settled twice", () => {
    const s = settle(held(nothingSpent(5), "a", 1), "a", 0.5);
    assert.equal(settle(s, "a", 0.5), s);
  });

  test("a cost that isn't a number never gets through", () => {
    for (const x of [NaN, Infinity, -1]) assert.equal(hold(nothingSpent(5), "a", x), "full");
  });
});
