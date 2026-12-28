import assert from "node:assert/strict";
import { test } from "node:test";
import { question } from "../src/shared/question.ts";
import type { Brief } from "../src/shared/brief.ts";
import { MAX_TEXT, TOLD_TEXT } from "../src/shared/types.ts";

const member: Brief = {
  kind: "member", n: 1, goal: "Check a made-up menu", member: { name: "Mia", instructions: "You check.", version: 1 }, skills: [], rules: [], lessons: [], feedback: [], title: "Check all of it", instructions: "All pages", items: 1,
  done: [], decisions: [], questions: [], members: [], jobsLeft: 0, results: [], fix: null, check: [], others: [], asked: [], asksLeft: 0, reads: [], shelf: [], lists: [], list: null, wrong: "", tools: [], asks: [], web: { open: "", search: false },
};
const lead: Brief = { ...member, kind: "lead", members: [{ name: "Mia", instructions: "You check." }], jobsLeft: 5 };
const review: Brief = { ...member, kind: "review", check: [{ n: 1, title: "t", text: "x", points: [], sources: [], before: "", user: "" }] };

test("a member and the lead are told how long a text may be, with room to spare", () => {
  assert.ok(TOLD_TEXT < MAX_TEXT);
  for (const b of [member, lead]) assert.match(question(b), /at most 15,000 characters/);
  assert.match(question(lead), /split it by part or by question into several results/);
});

// A real request listed nine things. The lead gave each to a job of its own, and three of the first eight members did all nine.
test("a member and the reviewer hear that the rest of the request is for other jobs", () => {
  assert.match(question(member), /Do only your job: the lead gives the rest to other jobs/);
  assert.match(question(review), /never send a result back because that is missing/);
  assert.doesNotMatch(question(lead), /for other jobs|to other jobs/);
});

// A real team allowed 12,000 characters. Its member also heard 15,000, wrote about 13,600 three times, and the user had to decide.
test("the user's own limit for a text takes the place of the usual one", () => {
  for (const b of [{ ...member, longest: 12_000 }, { ...lead, longest: 12_000 }]) assert.match(question(b), /at most 12,000 characters, so aim for about 9,600/);
  assert.doesNotMatch(question({ ...member, longest: 12_000 }), /15,000/);
  assert.match(question({ ...member, longest: 18_000 }), /at most 15,000 characters/);
});

test("the lead is told that what was sent back is settled, so it isn't given out again", () => {
  const fed = question({ ...lead, results: [{ title: "Check", member: "Mia", items: [{ n: 1, title: "Page 1", text: "Fine.", links: [] }], questions: [], dropped: [] }], feedback: [{ member: "Mia", title: "Page 1", by: "reviewer", did: "sent back", said: "Name the page." }] });
  assert.match(fed, /what was sent back was made again since, and the results below are the last versions\. Never give anything out again because of it\./);
  assert.doesNotMatch(question(lead), /sent back was made again/);
});

test("whoever does a step again hears why the last answer couldn't be used", () => {
  const wrong = "The result's text is too long (22000 characters, at most 20000).";
  for (const b of [member, lead, review]) {
    assert.doesNotMatch(question(b), /couldn't be used/);
    assert.ok(question({ ...b, wrong }).includes(`couldn't be used, and nothing of it was ${b.kind === "lead" ? "done" : "kept"}: ${wrong}`), b.kind);
  }
});
