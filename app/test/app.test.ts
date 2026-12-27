// The real app with its real window, helper and key store, on a made-up home with made-up AIs. RINGKEEPER_AGENTS_APP names an
// app that is already packaged; without it, this one runs from dist/ (npm run build).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startLocalHome } from "../../home/test/local-home.ts";
import { Driven, sleep, until } from "./drive.ts";

const APP = fileURLToPath(new URL("..", import.meta.url));
const packaged = process.env.RINGKEEPER_AGENTS_APP;
const pictures = process.env.PICTURES;
let home: Awaited<ReturnType<typeof startLocalHome>>;
let folder: string;
const running: Driven[] = [];

const start = async (...args: string[]) => {
  const command = packaged ?? (createRequire(import.meta.url)("electron") as string);
  const d = await Driven.start(command, [...(packaged ? [] : [APP]), ...args], { RINGKEEPER_AGENTS_DIR: folder, RINGKEEPER_DATA_DIR: join(folder, "no-connect"), RINGKEEPER_AGENTS_NODE: process.execPath });
  running.push(d);
  return d;
};
const quit = async (d: Driven) => {
  const asked = await start("--quit");
  await asked.ended;
  assert.equal(await d.ended, 0, d.out);
};
const picture = async (d: Driven, name: string) => {
  if (pictures) await d.picture(join(pictures, `${name}.png`));
};
const copied = () => (process.platform === "win32" ? execFileSync("powershell", ["-NoProfile", "-Command", "Get-Clipboard -Raw"], { encoding: "utf8" }) : execFileSync("pbpaste", { encoding: "utf8" })).trim();
const code = () => {
  home.core.addPairing(createHash("sha256").update("ABCDEFGH").digest("hex"));
  return "ABCDEFGH";
};
const key = () => home.core.overview().helpers;
const helperPid = () => Number(readFileSync(join(folder, "helper.lock"), "utf8").split(" ")[0]);

beforeEach(async () => {
  home = await startLocalHome();
  folder = mkdtempSync(join(tmpdir(), "agents-app-"));
  if (pictures) mkdirSync(pictures, { recursive: true });
});
afterEach(async () => {
  for (const d of running.splice(0)) {
    d.child.kill("SIGKILL");
    await d.ended;
  }
  await home.stop();
  await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }).catch(() => {});
});

test("from the first window to finished work, a crash, a quit and the next day", { timeout: 240_000 }, async () => {
  const d = await start();
  await d.see(/Add this computer/);
  await d.see(/Claude[\s\S]*Codex[\s\S]*OpenRouter[\s\S]*A model on this computer/);
  await picture(d, "add");
  // Only on GitHub's computers: here it would replace what the user has copied.
  if (process.env.GITHUB_ACTIONS) {
    await d.press("Copy the text");
    await d.see(/Copied\. Paste it into your AI app/);
    assert.match(copied(), /^Help me go on with setting up Ringkeeper Agents[\s\S]*SETUP-WITH-AI\.md[\s\S]*never here in the chat/);
  }

  // What went wrong is said, and nothing typed is lost.
  await d.type("home", home.url);
  await d.type("code", "WRONGCOD");
  await d.type("name", "Laptop A");
  await d.press("Add this computer");
  await d.see(/at least one AI/);
  await d.tick("ai-Practice AI one");
  await d.press("Add this computer");
  await d.see(/That code is wrong/);
  assert.equal(await d.run("document.getElementById('home').value"), home.url);

  const run = home.core.ask(1, "Find 2 suppliers of paper bags for a made-up bakery", "from-the-app-1").id;
  await d.type("code", code());
  await d.press("Add this computer");
  await d.see(/Laptop A, added to/);
  await until("the answer", () => home.core.runPage(run)!.status === "done");
  await d.see(/Ready/);
  await d.see(/Your home on your phone[\s\S]*How to, step by step/);
  await d.see(/Ringkeeper Connect isn't on this computer\.[\s\S]*Get Ringkeeper Connect/);
  if (process.env.GITHUB_ACTIONS) {
    await d.press("Copy your home's address");
    await until("the address", () => copied() === home.url);
    await d.press("Copy a text for your AI app");
    await until("the text", () => /^Help me open my Ringkeeper Agents home on my phone/.test(copied()));
  }
  // It stays open while the window is drawn again.
  await d.run("document.querySelector('#phone details').open = true");
  await d.see(/Add to Home Screen[\s\S]*Add to Home screen in Chrome[\s\S]*Send a test/);
  await picture(d, "ready");
  await d.run("document.querySelector('#phone').scrollIntoView()");
  await picture(d, "phone");

  // An AI with a key that is counted here says where the data goes, and asks for a limit.
  await d.press("Add or change an AI");
  await d.run("(() => { const w = document.getElementById('which'); w.value = 'MiniMax'; w.dispatchEvent(new Event('change')); w.scrollIntoView(); })()");
  await d.see(/never works for a client[\s\S]*Make a key[\s\S]*Key[\s\S]*It may spend at most, in US dollars/);
  await picture(d, "minimax");
  await d.press("Save");
  await d.see(/Choose how much MiniMax may spend/);
  await d.press("Cancel");
  assert.deepEqual(key().map((h) => h.name), ["Laptop A"]);

  // Its key is locked away, and in no file of either.
  const settings = JSON.parse(readFileSync(join(folder, "settings.json"), "utf8")) as Record<string, unknown>;
  assert.ok(!("key" in settings) && settings.kept === true);
  assert.ok(existsSync(join(folder, "app", "keys")));
  assert.ok(!readFileSync(join(folder, "app", "keys"), "latin1").includes('"home"'));

  // Only one runs. Opening it again shows the same one.
  const second = await start();
  assert.equal(await second.ended, 0);

  const before = helperPid();
  process.kill(before, "SIGKILL");
  await until("the helper to be back", () => helperPid() !== before);
  await d.see(/Ready/);

  await d.press("Stop");
  await d.see(/Off\n/);
  await quit(d);
  assert.ok(!existsSync(join(folder, "helper.lock")), "the helper ended by itself");

  const next = await start();
  await next.see(/Off\n[\s\S]*Laptop A/);
  await next.press("Start");
  await next.see(/Ready/);
  await quit(next);

  // When the computer starts there is no window, and the work goes on.
  const again = home.core.ask(1, "Find 1 supplier of paper bags for a made-up bakery", "from-the-app-2").id;
  const quiet = await start("--background");
  await until("the second answer", () => home.core.runPage(again)!.status === "done");
  await assert.rejects(quiet.text(), /isn't open/);
  // Opened by the user, it shows itself.
  await (await start()).ended;
  await quiet.see(/Ready/);

  // The window can't leave its page, open another one or reach anything.
  const tried = await quiet.run<string[]>(`(async () => {
    const out = [];
    out.push(window.open("https://example.com") === null ? "no window" : "a window");
    out.push(await fetch(${JSON.stringify(home.url)}).then(() => "reached", () => "not reached"));
    out.push(typeof require + typeof process);
    out.push(await agents.ask({ do: "end" }).then(() => "asked", (e) => e.message));
    out.push(await agents.ask({ do: "open", keys: {} }).then(() => "asked", (e) => e.message));
    out.push(await agents.copy("something else").then(() => "copied", (e) => e.message));
    setTimeout(() => (location.href = "https://example.com"), 0);
    return out;
  })()`);
  assert.deepEqual(tried, ["no window", "not reached", "undefinedundefined", "Not allowed.", "Not allowed.", "There is nothing to copy."]);
  await sleep(500);
  assert.equal(await quiet.run("location.href"), "app://agents/page.html");
  await quit(quiet);
  assert.deepEqual(readdirSync(folder).filter((f) => f.endsWith(".new")), []);
});

test("an app that crashes comes back by itself, without a window, and goes on", { timeout: 120_000, skip: !packaged && "only a packaged app starts itself again" }, async () => {
  const d = await start();
  await d.see(/Add this computer/);
  await d.type("home", home.url);
  await d.type("code", code());
  await d.tick("ai-Practice AI one");
  await d.press("Add this computer");
  await d.see(/Ready/);
  const before = helperPid();
  d.child.kill("SIGKILL");
  const run = home.core.ask(1, "Find 1 supplier of paper bags for a made-up bakery", "from-the-app-3").id;
  try {
    await until("another helper, started by another app", () => helperPid() !== before);
    await until("the answer", () => home.core.runPage(run)!.status === "done");
    assert.equal(key().length, 1);
  } finally {
    await (await start("--quit")).ended;
  }
  assert.ok(!existsSync(join(folder, "helper.lock")));
});

test("removed in the home, or keys that can't be opened any more: it says so and can be added again", { timeout: 240_000 }, async () => {
  const d = await start();
  await d.see(/Add this computer/);
  const add = async (w: Driven) => {
    await w.type("home", home.url);
    await w.type("code", code());
    await w.tick("ai-Practice AI one");
    await w.press("Add this computer");
    await w.see(/Ready/);
  };
  await add(d);
  home.core.removeHelper(key()[0].id);
  await d.press("Stop");
  await d.see(/Off\n/);
  await d.press("Start");
  await d.see(/Not added to a home\n[\s\S]*removed[\s\S]*Your home's address/);
  await add(d);
  await quit(d);

  await rm(join(folder, "app", "keys"));
  const next = await start();
  await next.see(/can't be opened on this computer any more[\s\S]*Your home's address/);
  await add(next);
  await next.press("Leave this home");
  await next.see(/forgets its key/);
  await next.press("Leave this home");
  await next.see(/Your home's address/);
  assert.ok(!existsSync(join(folder, "app", "keys")) && !existsSync(join(folder, "settings.json")));
  await quit(next);
});
