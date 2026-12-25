// The guide for the user's own AI app, and the text that brings it there.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as page from "../src/page.ts";
import { AI_GUIDE, FROM_THE_START, textForAi } from "../src/shared/with-ai.ts";

const read = (f: string) => readFileSync(join(import.meta.dirname, "../..", f), "utf8").replaceAll("\r\n", "\n");
const guide = read("docs/SETUP-WITH-AI.md");

test("the guide is where the text says, and holds exactly the same text", () => {
  assert.ok(AI_GUIDE.endsWith("/blob/main/docs/SETUP-WITH-AI.md"));
  assert.ok(guide.includes("```text\n" + textForAi(FROM_THE_START) + "\n```"));
  assert.ok(page.APP_JS.includes(JSON.stringify(textForAi("@"))));
});

test("what the guide says to press is there, in the home or the app", () => {
  const all = page.APP_JS + page.noPasswordPage() + ["page.ts", "words.ts"].map((f) => read(`app/src/${f}`)).join("");
  for (const b of ["Add a computer", "Add this computer", "Ask a team", "Ask the team", "Clients and their teams", "Add a team", "New client or project", "Updates", "Alerts", "When no computer is on", "Add a key", "Choose clients", "Set a password first", "Set up with your AI app", "Approve", "Decline", "Practice AI", "A model on this computer", "Ready", "Online", "Code"]) {
    assert.ok(guide.includes(b), `the guide has ${b}`);
    assert.ok(all.includes(`"${b}`) || all.includes(`>${b}`), `${b} is on the screen`);
  }
  // The same address as the button in the setup guide.
  const deploy = /https:\/\/deploy\.workers\.cloudflare\.com\/\?url=[^\s)]+/;
  assert.equal(deploy.exec(guide)![0], deploy.exec(read("docs/SETUP.md"))![0]);
});

test("nothing secret goes to the AI app, and the person's own decisions stay theirs", () => {
  const text = page.APP_JS.slice(page.APP_JS.indexOf("function withAiPage"), page.APP_JS.indexOf("/** The home's own work"));
  assert.doesNotMatch(text, /pairing|location\.origin|\.name\b|clients|runs/);
  assert.match(guide, /## What only the person does[\s\S]*Choosing the password[\s\S]*\*\*Approve\*\*, \*\*Decline\*\*/);
  assert.match(guide, /Never ask for any of these/);
  assert.match(textForAi(""), /never here in the chat/);
});
