// Puts the app's own code together in dist/. The helper isn't built: it runs as it is, on the Node that comes with the app.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
const same = { bundle: true, logLevel: "warning", target: "node24", external: ["electron"] };
await Promise.all([
  build({ ...same, entryPoints: ["src/main.ts"], outfile: "dist/main.cjs", platform: "node", format: "cjs" }),
  build({ ...same, entryPoints: ["src/preload.ts"], outfile: "dist/preload.cjs", platform: "node", format: "cjs" }),
  build({ ...same, entryPoints: ["src/page.ts"], outfile: "dist/page.js", platform: "browser", target: "chrome140", format: "iife" }),
]);
for (const f of ["page.html", "page.css"]) cpSync(`src/${f}`, `dist/${f}`);
cpSync("../brand/svg/icon.svg", "dist/icon.svg");
