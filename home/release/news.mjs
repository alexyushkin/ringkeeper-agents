// Prints what is new in this version, from CHANGELOG.md, and stops if the tag, the version or that text don't fit together.
//   node home/release/news.mjs v0.2.0
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const { version } = JSON.parse(read("home/package.json"));
if (process.argv[2] !== `v${version}`) throw new Error(`The tag ${process.argv[2]} doesn't fit version ${version}.`);
const news = read("CHANGELOG.md").split(/^## /m).find((s) => s.startsWith(`${version}\n`))?.slice(version.length).trim();
if (!news) throw new Error(`CHANGELOG.md has nothing about ${version}.`);
console.log(news);
