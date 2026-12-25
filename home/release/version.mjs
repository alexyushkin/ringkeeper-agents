// Gives the home, the helper and the app their next version. They are always released together.
//   node home/release/version.mjs 0.2.0
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("Say the version, such as 0.2.0.");
const at = (f) => fileURLToPath(new URL(`../../${f}`, import.meta.url));
for (const part of ["home", "helper", "app"]) {
  for (const f of ["package.json", "package-lock.json"]) {
    const p = JSON.parse(readFileSync(at(`${part}/${f}`), "utf8"));
    p.version = version;
    if (p.packages?.[""]) p.packages[""].version = version;
    writeFileSync(at(`${part}/${f}`), `${JSON.stringify(p, null, 2)}\n`);
  }
}
const f = at("home/src/shared/version.ts");
writeFileSync(f, readFileSync(f, "utf8").replace(/VERSION = "[^"]*"/, `VERSION = "${version}"`));
if (!readFileSync(at("CHANGELOG.md"), "utf8").includes(`\n## ${version}\n`)) console.log(`Now write in CHANGELOG.md what is new, under "## ${version}".`);
