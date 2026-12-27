import assert from "node:assert/strict";
import { test } from "node:test";
import { broken, givesAway, straighten, tooLong, without } from "../src/shared/writing.ts";

test("curly quotes become straight, except inside quoted text, links and code", () => {
  const same = (from: string, to: string) => assert.equal(straighten(from), to);
  same("It’s ‘fine’, she’s sure", "It's 'fine', she's sure");
  same("He said “it’s ours — all of it” today, didn’t he", "He said \"it’s ours — all of it\" today, didn't he");
  same("See https://example.com/it’s and `it’s` here’s", "See https://example.com/it’s and `it’s` here's");
  same("```\n“a”\n```\n“b”", "```\n“a”\n```\n\"b\"");
  same("> “as it’s written”\nIt’s", "> “as it’s written”\nIt's");
  same("“a \"b\" c”", "“a \"b\" c”");
  same("Nothing curly", "Nothing curly");
  same("", "");
});

test("long dashes count, except in quotes, links and code, and ranges are fine", () => {
  const bad = (t: string) => broken([t], { dashes: true }).length > 0;
  for (const t of ["Good — and cheap", "Good—cheap", "Good – cheap", "\"fine\" — he said"]) assert.ok(bad(t), t);
  for (const t of ["Open 9–17", "2010–2020", "A well-known shop", "He said \"good — cheap\"", "“a — b”", "«a — b»", "https://example.com/a—b", "`a — b`", "> a — b", "a - b"]) assert.ok(!bad(t), t);
  assert.match(broken(["We like it — a lot"], { dashes: true })[0], /near: We like it — a lot/);
  assert.deepEqual(broken(["a — b"], {}), [], "not switched on: not checked");
});

test("banned words are whole words in any case and alphabet, and the length counts the text", () => {
  const w = { words: ["cheap", "best in class", "лучший"], length: 60 };
  const said = (t: string) => broken([t], w);
  for (const t of ["Cheap bags", "so CHEAP.", "Best  in\nclass", "Самый лучший."]) assert.equal(said(t).length, 1, t);
  for (const t of ["cheaper bags", "He wrote \"cheap\"", "лучшийх", "best in a class", "https://cheap.example.com/cheap"]) assert.deepEqual(said(t), [], t);
  assert.deepEqual([tooLong("x".repeat(60), false, w), tooLong("x".repeat(20_000), false, {})], ["", ""]);
  assert.match(tooLong("x".repeat(61), false, w), /61 characters long, and at most 60/);
  assert.match(tooLong("x", true, {}), /over 20000 characters long, so its end was cut off/);
  assert.deepEqual(broken(["cheap title", "fine"], w).length, 1, "every text is looked at, also a title");
  assert.deepEqual(broken(["a.b"], { words: ["a+b", "a.b"] }).length, 1, "a word is a word, not a pattern");
});

test("a text that says who made it is noticed, one about an AI isn't", () => {
  const names = ["Claude", "Codex", "ChatGPT", "Mia", "Laptop A"];
  for (const t of [
    "I checked this on Claude.", "I've verified the prices using Codex", "As Claude, I can't open it", "I'm Claude, and I found 3.", "I am Mia.",
    "This result was made by Codex.", "This was written with ChatGPT", "Good shop.\nWritten by Mia", "Good shop.\n— Mia", "Mia checked this", "Prices are fine. Checked on Laptop A.",
    "As an AI language model, I can't browse", "I’m an AI, so I can't call them", "codex wrote this",
  ]) assert.ok(givesAway([t], names), t);
  for (const t of [
    "Claude costs 20 dollars a month", "The shop uses Codex for its site", "I compared Claude and Codex", "Companies using Claude", "Mia Bakery sells bread", "A logo made by ChatGPT won a prize",
    "They said \"I made this with Claude\"", "I checked the prices on their site", "An AI company", "As an AI company, it sells tools", "Miami", "I found a review of ChatGPT", "https://example.com/written-by-Mia",
  ]) assert.equal(givesAway([t], names), null, t);
  assert.equal(givesAway(["Anything"], []), null);
  assert.ok(givesAway(["fine", "Made with Codex"], names), "every text is looked at");
});

test("slow or odd text doesn't hold the home up", () => {
  for (const t of ["\"".repeat(19_999), "`".repeat(19_999), "“".repeat(19_999), "I checked ".repeat(2_000), "this ".repeat(4_000), "— ".repeat(9_999), "\n> ".repeat(6_000), " ".repeat(20_000), "\n".repeat(20_000)]) {
    const start = performance.now();
    straighten(t);
    broken([t], { dashes: true, words: ["cheap", "a b"], length: 10 });
    givesAway([t], ["Claude", "Mia"]);
    // A busy computer may take 10 times as long as usual. A pattern that runs away takes far longer.
    const took = performance.now() - start;
    assert.ok(took < 1_000, `${JSON.stringify(t.slice(0, 12))} took ${took} ms`);
  }
});

test("the maker's name is left out, other words aren't", () => {
  assert.equal(without("Mia, find 3. Ask Mia's friend in Miami. mia", "Mia"), "the member, find 3. Ask the member's friend in Miami. mia");
  assert.equal(without("a+b c", "a+b"), "the member c");
});
