// Fetches the Node that comes with the app, from nodejs.org, and checks it against runtimes.json. Only the program itself and
// its license are kept: the helper needs nothing else.
//   node scripts/node.mjs [win32-x64] [darwin-arm64] [darwin-x64]      (this computer's own if left out)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const { version, files } = JSON.parse(readFileSync("runtimes.json", "utf8"));
const wanted = process.argv.slice(2);
for (const which of wanted.length ? wanted : [`${process.platform}-${process.arch}`]) {
  const file = files[which];
  if (!file) throw new Error(`There is no Node chosen for ${which}.`);
  const to = join("node", which);
  const stamp = join(to, ".sha256");
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === file.sha256) continue;
  const r = await fetch(`https://nodejs.org/dist/v${version}/${file.name}`);
  if (!r.ok) throw new Error(`nodejs.org answered ${r.status} for ${file.name}.`);
  const data = Buffer.from(await r.arrayBuffer());
  const is = createHash("sha256").update(data).digest("hex");
  if (is !== file.sha256) throw new Error(`${file.name} isn't the one that was chosen: ${is}. It isn't used.`);
  const work = mkdtempSync(join(tmpdir(), "agents-node-"));
  writeFileSync(join(work, file.name), data);
  // Windows brings a tar that reads zip files too. Another one may come first in the list of folders and can't.
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  execFileSync(tar, ["-xf", file.name], { cwd: work });
  const from = join(work, file.name.replace(/\.(zip|tar\.gz)$/, ""));
  const program = which.startsWith("win32") ? "node.exe" : join("bin", "node");
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const kept = join(to, which.startsWith("win32") ? "node.exe" : "node");
  copyFileSync(join(from, program), kept);
  chmodSync(kept, 0o755);
  copyFileSync(join(from, "LICENSE"), join(to, "LICENSE"));
  writeFileSync(stamp, file.sha256);
  rmSync(work, { recursive: true, force: true });
  console.log(`Node ${version} for ${which}, checked.`);
}
