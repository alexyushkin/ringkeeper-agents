// The guide for the user's own AI app, and the text that brings it there.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as page from "../src/page.ts";
import { ON_PHONE, PHONE_FOR_AI } from "../src/shared/on-phone.ts";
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

test("the steps for a phone are the same in the home and both guides, and name what is on the screen", () => {
  assert.ok(page.APP_JS.includes(JSON.stringify(ON_PHONE)) && page.APP_JS.includes(JSON.stringify(textForAi(PHONE_FOR_AI))));
  const app = read("app/src/page.ts");
  for (const [k, steps] of Object.entries(ON_PHONE)) {
    const all = steps.map((s, i) => `${i + 1}. ${s}\n`).join("");
    for (const f of ["docs/SETUP.md", "docs/SETUP-WITH-AI.md"]) assert.ok(read(f).includes(all), `${k} in ${f}`);
    assert.ok(app.includes(`ON_PHONE.${k}`) && page.APP_JS.includes(`ON_PHONE.${k}`), k);
  }
  for (const b of ["Turn on alerts on this device", "Send a test"]) assert.ok(ON_PHONE.alerts.join().includes(b) && page.APP_JS.includes(`"${b}"`), b);
  assert.ok(read("home/src/alerts.ts").includes('"Alerts work on this device."') && app.includes("Copy your home's address"));
  assert.doesNotMatch(PHONE_FOR_AI, /https?:|password/);
});

test("nothing secret goes to the AI app, and the person's own decisions stay theirs", () => {
  const text = page.APP_JS.slice(page.APP_JS.indexOf("function withAiPage"), page.APP_JS.indexOf("/** The home on a phone"));
  assert.ok(text.length > 500);
  assert.doesNotMatch(text, /pairing|location\.origin|\.name\b|clients|runs/);
  assert.match(guide, /## What only the person does[\s\S]*Choosing the password[\s\S]*\*\*Approve\*\*, \*\*Decline\*\*/);
  assert.match(guide, /Never ask for any of these/);
  assert.match(textForAi(""), /never here in the chat/);
});
