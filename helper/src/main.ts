// The helper's commands: pair and start.
import { hostname } from "node:os";
import { parseArgs } from "node:util";
import { practiceAi } from "./ai.ts";
import type { Ai } from "./ai.ts";
import { CLAUDE, claudeAi, findClaude } from "./claude.ts";
import { HomeClient, NoAnswer, Refused, Removed, homeAddress } from "./client.ts";
import { CODEX, codexAi, findCodex } from "./codex.ts";
import { Helper, TIMING } from "./helper.ts";
import { openLive } from "./live.ts";
import { NotStarted } from "./program.ts";
import { InUse, Store } from "./store.ts";
import { troubleText } from "../../home/src/shared/trouble.ts";

const HELP = `The Ringkeeper Agents helper does your team's work on this computer.

  pair <home address> <code>   Add this computer to your home. The home shows the code, under Computers.
      --name <name>            What to call this computer. Its own name if left out.
      --ai <which>             Which AI to use here:
                                 one, two   practice AIs. Made up, and they cost nothing.
                                 claude     Claude, on your own plan. Install Claude Code and sign in first.
                                 codex      Codex, on your own ChatGPT plan. Install Codex and sign in first.
  start                        Start working. Leave this window open. Ctrl+C stops it.

  --folder <folder>            Where to keep this helper's data.`;

const say = (line: string) => console.log(`${new Date().toLocaleTimeString()}  ${line}`);

/** By its name in the settings. */
function aiNamed(name: string, folder: string): Ai {
  if (name === CLAUDE) return claudeAi({ settings: folder, program: findClaude() });
  if (name === CODEX) return codexAi({ settings: folder, program: findCodex() });
  return practiceAi(name.endsWith("two") ? "two" : "one", folder);
}

/** What stands in the way of using it here, in plain words. This asks the AI nothing. */
async function inTheWay(ai: Ai): Promise<string> {
  if (!ai.ready) return "";
  try {
    const a = await ai.ready();
    return a ? (a.detail ?? `${troubleText(a.what, ai.name, "this computer")}.`) : "";
  } catch (e) {
    return e instanceof NotStarted ? `${troubleText("missing", ai.name, "this computer")}.` : `${ai.name} couldn't be checked on this computer. Try again.`;
  }
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { name: { type: "string" }, ai: { type: "string" }, folder: { type: "string" }, help: { type: "boolean" } },
  });
  const [command, address, code] = positionals;
  if (values.help || !["pair", "start"].includes(command)) {
    console.log(HELP);
    return values.help ? 0 : 1;
  }
  const store = new Store(values.folder);
  const saved = store.settings();

  if (command === "pair") {
    if (!address || !code) throw new Refused("Give your home's address and the code it shows.");
    if (saved) throw new Refused(`This computer is already added to ${saved.home}. Remove it there first, then start the helper once so it notices.`);
    const which = values.ai ?? "one";
    const name = { one: "Practice AI one", two: "Practice AI two", claude: CLAUDE, codex: CODEX }[which];
    if (!name) throw new Refused("--ai should be one, two, claude or codex.");
    const wrong = await inTheWay(aiNamed(name, store.folder));
    if (wrong) throw new Refused(wrong);
    const settings = await HomeClient.pair(homeAddress(address), code, values.name ?? hostname(), name);
    store.saveState({ job: null, unsent: [] });
    store.saveSettings(settings);
    console.log(`${settings.name} is added to your home. Now run: npm run helper -- start`);
    return 0;
  }

  if (!saved) throw new Refused("This computer isn't added to a home yet. In your home, press Add a computer, then use the pair command with the code.");
  const letGo = store.lock();
  try {
    const ai = aiNamed(saved.ai, store.folder);
    const helper = new Helper({
      store, client: new HomeClient(saved), key: saved.key, say, timing: TIMING, ai, live: (onLook) => openLive(saved, onLook),
    });
    for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => helper.stop());
    say(`${saved.name} is ready, using ${saved.ai}.`);
    const wrong = await inTheWay(ai);
    if (wrong) say(wrong);
    await helper.run();
    say("Stopped. Finished work is safe, and an unfinished job carries on next time.");
    return 0;
  } catch (e) {
    if (e instanceof Removed) store.forgetHome();
    throw e;
  } finally {
    letGo();
  }
}

try {
  process.exitCode = await main();
} catch (e) {
  const plain = e instanceof Refused || e instanceof NoAnswer || e instanceof Removed || e instanceof InUse;
  // Anything unexpected is named without details, which could hold something private.
  console.error(plain ? e.message : `Something went wrong in the helper (${e instanceof Error ? e.name : "unknown"}). Start it again. Finished work is safe.`);
  process.exitCode = e instanceof Removed ? 3 : 1;
}
