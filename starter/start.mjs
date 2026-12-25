// This copy is nearly empty on purpose: every build fetches the newest released home, checks it, and lets it do the rest.
// So your home can always be updated by building again, and this file never has to change.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const RELEASES = process.env.RINGKEEPER_RELEASES || "https://github.com/alexyushkin/ringkeeper-agents/releases/latest/download";
const here = fileURLToPath(new URL(".", import.meta.url));
process.chdir(here);

async function get(name) {
  const r = await fetch(`${RELEASES}/${name}`);
  if (!r.ok) throw new Error(`Couldn't fetch ${name}: ${r.status}. Your home stays as it is. Build again later.`);
  return Buffer.from(await r.arrayBuffer());
}

const what = process.argv[2];
if (what === "build") {
  const release = JSON.parse((await get("home.json")).toString("utf8"));
  if (!/^[\w.-]+$/.test(release.file)) throw new Error("The release isn't readable. Your home stays as it is.");
  const data = await get(release.file);
  if (createHash("sha256").update(data).digest("hex") !== release.sha256) throw new Error("The new version didn't arrive whole. Your home stays as it is. Build again.");
  rmSync("home", { recursive: true, force: true });
  mkdirSync("home");
  writeFileSync("home.tar.gz", data);
  execFileSync("tar", ["-xzf", "home.tar.gz", "-C", "home"], { stdio: "inherit" });
  rmSync("home.tar.gz");
  console.log(`Ringkeeper Agents ${release.version}`);
}
const { run } = await import(pathToFileURL(`${here}home/release/put.mjs`).href);
await run(what, here);
