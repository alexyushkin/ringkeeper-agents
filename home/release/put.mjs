// Comes with every released home. The user's nearly empty copy (starter/ in the repo) fetches the release and calls this:
// "build" gets it ready, "deploy" puts it into the user's Cloudflare account.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = fileURLToPath(new URL("..", import.meta.url));
const READY = "wrangler.ready.json", HEARS = "wrangler.hears.json";
/** What belongs to the user. Everything else comes with the version. */
const THEIRS = ["name", "account_id", "routes", "route", "workers_dev", "preview_urls"];

/** The version's settings, with the user's name, account, addresses and stores. */
export function settingsFor(released, theirs) {
  const all = { ...released };
  delete all.$schema;
  for (const k of THEIRS) if (theirs[k] !== undefined) all[k] = theirs[k];
  all.kv_namespaces = (released.kv_namespaces ?? []).map((n) => ({ ...n, ...theirs.kv_namespaces?.find((t) => t.binding === n.binding) }));
  return all;
}

const wrangler = () => join(HOME, "node_modules/wrangler/bin/wrangler.js");

export async function run(what, copy) {
  if (what === "build") {
    // Exactly the tools this version was tested with.
    execFileSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: HOME, stdio: "inherit", shell: process.platform === "win32" });
    const { experimental_readRawConfig: read } = createRequire(join(HOME, "package.json"))("wrangler");
    const theirs = ["wrangler.jsonc", "wrangler.json", "wrangler.toml"].map((f) => join(copy, f)).find(existsSync);
    const settings = settingsFor(read({ config: join(HOME, "wrangler.jsonc") }).rawConfig, theirs ? read({ config: theirs }).rawConfig : {});
    writeFileSync(join(HOME, READY), JSON.stringify(settings, null, 2));
  } else if (what === "deploy") {
    const put = (config) => execFileSync(process.execPath, [wrangler(), "deploy", "--config", config, ...process.argv.slice(3)], { cwd: HOME, stdio: "inherit" });
    // Cloudflare's own AI, only for turning speech into text. It isn't in wrangler.jsonc, because a home on one's own computer
    // would then ask for a sign-in at Cloudflare. If the account doesn't allow it, the new version still goes in, without that.
    writeFileSync(join(HOME, HEARS), JSON.stringify({ ...JSON.parse(readFileSync(join(HOME, READY), "utf8")), ai: { binding: "AI" } }, null, 2));
    try {
      put(HEARS);
    } catch {
      console.log("That didn't work. Trying again without speech to text.");
      put(READY);
    }
  } else throw new Error("Say build or deploy.");
}
