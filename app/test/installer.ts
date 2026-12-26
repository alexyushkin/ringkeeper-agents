// Installs, updates and removes the app for real, so it only runs on a computer that is thrown away afterwards: GitHub's. It
// uses the folders and the start with the computer that a user gets.
//   node test/installer.ts <folder with the installers 0.0.1, 0.0.2 and the newest>      (Windows)
// They were made to look for new versions at FEED, on the same computer.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { startLocalHome } from "../../home/test/local-home.ts";
import { Driven, sleep, until } from "./drive.ts";

if (process.env.GITHUB_ACTIONS !== "true" || process.platform !== "win32") throw new Error("This installs and removes the real app. It only runs on GitHub's Windows machines.");
const files = process.argv[2];
const installer = (v: string) => join(files, `Ringkeeper-Agents-Setup-${v}.exe`);
const newest = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
const FEED = 48200;
const place = join(process.env.LOCALAPPDATA!, "Programs", "ringkeeper-agents");
const exe = join(place, "Ringkeeper Agents.exe");
const folder = join(homedir(), ".ringkeeper-agents");
const say = (t: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${t}`);
const powershell = (code: string) => execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", code], { encoding: "utf8" }).trim();
/** The programs that run from the app's folder. */
const programs = () => powershell(`(Get-CimInstance Win32_Process | Where-Object { $_.Path -and $_.Path.StartsWith('${place}') } | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.Name)" }) -join ';'`).split(";").filter(Boolean);
/** Its main program: the one that none of its others started. */
const mainPid = () => {
  const all = programs().map((p) => p.split(" ")).filter((p) => p.slice(2).join(" ") === "Ringkeeper Agents.exe");
  return Number(all.find((p) => !all.some((o) => o[0] === p[1]))?.[0]);
};
const startsWithComputer = () => spawnSync("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "com.ringkeeper.agents"], { encoding: "utf8" });
const install = (file: string) => {
  const r = spawnSync(file, ["/S"], { timeout: 300_000 });
  assert.equal(r.status, 0, `the installer ended with ${r.status}`);
};
const version = () => powershell(`(Get-Item '${exe}').VersionInfo.FileVersion`);

const home = await startLocalHome();
const work = async (what: string) => {
  const run = home.core.ask(1, `Find 1 supplier of ${what} for a made-up bakery`, `installed-${what.replace(/\W/g, "-")}-x`).id;
  return () => until(`the answer about ${what}`, () => home.core.runPage(run)!.status === "done", 120);
};

say("A clean install.");
assert.ok(!existsSync(place) && !existsSync(folder));
install(installer("0.0.1"));
assert.ok(existsSync(exe));
const first = version();
const d = await Driven.start(exe, []);
await d.see(/Add this computer/);
home.core.addPairing(createHash("sha256").update("ABCDEFGH").digest("hex"));
await d.type("home", home.url);
await d.type("code", "ABCDEFGH");
await d.type("name", "Laptop A");
await d.tick("ai-Practice AI one");
const flour = await work("flour");
await d.press("Add this computer");
await flour();
say("Added, and it did its first work.");

await until("the start with the computer", () => startsWithComputer().status === 0);
assert.match(startsWithComputer().stdout, /Ringkeeper Agents\.exe"? .*--background/);
const settings = readFileSync(join(folder, "settings.json"), "utf8");
assert.ok(!("key" in (JSON.parse(settings) as object)));

say("The app crashes. The helper brings it back.");
const before = mainPid();
execFileSync("taskkill", ["/f", "/pid", String(before)]);
await until("the app to be back", () => mainPid() && mainPid() !== before, 90);
await until("its helper", () => existsSync(join(folder, "helper.lock")));
await (await work("sugar"))();

say("Another version installed by hand, while it runs.");
const asked = Date.now();
install(installer("0.0.2"));
say(`It took ${Math.round((Date.now() - asked) / 1000)} seconds.`);
assert.notEqual(version(), first);
assert.equal(readFileSync(join(folder, "settings.json"), "utf8"), settings, "what the user set is as it was");
assert.equal(startsWithComputer().status, 0, "it still starts with the computer");
const paper = await work("paper");
// As when the computer starts.
const u = await Driven.start(exe, ["--background"]);
await paper();
say("The new version goes on with the same home, without adding it again.");
assert.equal(home.core.overview().helpers.length, 1);

say("It updates itself.");
const feed = createServer((req, res) => {
  const f = join(files, decodeURIComponent((req.url ?? "").split("?")[0].slice(1)));
  say(`  asked for ${req.url?.split("?")[0]}`);
  if (!existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { "Content-Length": statSync(f).size });
  createReadStream(f).pipe(res);
});
await new Promise<void>((r) => feed.listen(FEED, "127.0.0.1", r));
// Opened by the user: the window comes up.
await (await Driven.start(exe, [])).ended;
await u.see(/Version 0\.0\.2/);
await u.press("Look for a newer version").catch(() => {});
await u.see(new RegExp(`Version ${newest.replaceAll(".", "\\.")} is ready`), 180);
const [was, pressed] = [mainPid(), Date.now()];
// The app may be gone before its page can answer. Whether the update really ran shows below.
await u.press("Update now").catch((e: Error) => {
  if (e.message !== "The window closed.") throw e;
});
await until("the newest version to run", () => version() === newest && mainPid() && mainPid() !== was && existsSync(join(folder, "helper.lock")), 240);
say(`It took ${Math.round((Date.now() - pressed) / 1000)} seconds.`);
assert.equal(readFileSync(join(folder, "settings.json"), "utf8"), settings);
await (await work("eggs"))();
assert.equal(home.core.overview().helpers.length, 1);
assert.equal(startsWithComputer().status, 0);
feed.close();

say("Removed while it runs.");
const un = spawnSync(join(place, "Uninstall Ringkeeper Agents.exe"), ["/S"], { timeout: 300_000 });
assert.equal(un.status, 0);
// The remover goes on for a moment by itself.
await until("everything to be gone", () => !existsSync(exe) && !programs().length, 120);
await until("the start with the computer to be gone", () => startsWithComputer().status !== 0, 30);
await u.ended;
await sleep(8_000);
assert.deepEqual(programs(), [], "and nothing brings it back");
assert.ok(existsSync(join(folder, "settings.json")), "what the helper kept stays for the next time");
assert.ok(!existsSync(join(folder, "helper.lock")), "the helper ended by itself");
await home.stop();
say("All well.");
process.exit(0);
