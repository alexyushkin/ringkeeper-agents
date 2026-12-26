// Makes the released home: one file with everything a user's copy needs, and home.json, which says its version and checksum.
//   node release/make.mjs <folder to write to> [what is new, as a text file]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = fileURLToPath(new URL("..", import.meta.url));
const [to, news] = process.argv.slice(2);
if (!to) throw new Error("Say where to write it.");
const out = resolve(to);
mkdirSync(out, { recursive: true });
const { version } = JSON.parse(readFileSync(join(HOME, "package.json"), "utf8"));
const file = `home-${version}.tar.gz`;
// From inside the folder, and with a short name: some tars take "C:" for another computer.
execFileSync("tar", ["-czf", relative(HOME, join(out, file)).replaceAll("\\", "/"), "package.json", "package-lock.json", "wrangler.jsonc", "tsconfig.json", "src", "public", "release/put.mjs"], { cwd: HOME, stdio: "inherit" });
const sha256 = createHash("sha256").update(readFileSync(join(out, file))).digest("hex");
const told = news && existsSync(news) ? readFileSync(news, "utf8").trim() : "";
// A home up to 0.1.4 shows "about" as it is, so its marks for bold text and lists would be seen there.
const about = told.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^- /gm, "\u2022 ");
writeFileSync(join(out, "home.json"), `${JSON.stringify({ version, about, news: told, file, sha256 }, null, 2)}\n`);
console.log(`${file}  ${sha256}`);
