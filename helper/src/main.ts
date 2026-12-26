// The helper's commands.
import { hostname } from "node:os";
import { parseArgs } from "node:util";
import { DIRECT, named, readKey } from "./ais.ts";
import { spentBy } from "./purse.ts";
import { spentWords } from "../../home/src/shared/spend.ts";
import { isCounted } from "../../home/src/shared/vendors.ts";
import { HomeClient, NoAnswer, Refused, Removed } from "./client.ts";
import { ConnectSays } from "./connect.ts";
import { widerPath } from "./find.ts";
import { namesIn, suggest } from "./match.ts";
import { addComputer, connectOf, dropAi, helperOf, inTheWayOf, linkClient, unlinkClient, useAi } from "./setup.ts";
import { InApp, InUse, Store } from "./store.ts";
import type { Settings } from "./store.ts";

const HELP = `The Ringkeeper Agents helper does your team's work on this computer.

  pair <home address> <code>   Add this computer to your home. The home shows the code, under Computers.
      --name <name>            What to call this computer. Its own name if left out.
      --ai <which>             Which AI to use here. Give it twice to use both, such as --ai claude --ai codex:
                                 one, two   practice AIs. Made up, and they cost nothing.
                                 claude     Claude, on your own plan. Install Claude Code and sign in first.
                                 codex      Codex, on your own ChatGPT plan. Install Codex and sign in first.
                                 openrouter OpenRouter, with a key of yours that has a spending limit. Each question costs money.
                                 ollama     A model on this computer, through Ollama. Free, and nothing leaves this computer.
                               Afterwards, with the ai command: openai, gemini, grok, groq, mistral,
                                 minimax, gemini-free.
      --model <name>           Which model, for openrouter or ollama.
      --at-once <number>       How many jobs to do here at the same time, 1 to 10. 2 if left out.
  ai                           Show the AIs this computer uses.
  ai <which> [--model <name>]  Use this one too, or change its model. For openrouter it asks for the key.
      --new-key                Ask for another key.
      --limit <dollars>        For those but gemini-free: the most it may spend from now on. Counted here.
  ai remove <which>            Stop using it here. This also deletes its key from this computer.
  link                         Show your clients in the home and in Ringkeeper Connect on this computer.
  link <client> <its name in Connect>
                               Let the teams of this client look things up in Connect, as that client only.
                               Put a name with spaces in quotes.
  unlink <client>              Take that back.
  start                        Start working. Leave this window open. Ctrl+C stops it.

  --folder <folder>            Where to keep this helper's data.`;

const say = (line: string) => console.log(`${new Date().toLocaleTimeString()}  ${line}`);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Shows, chooses or takes back which client in Connect a client of the home is. */
async function link(store: Store, saved: Settings, off: boolean, name?: string, inConnect?: string): Promise<void> {
  const home = new HomeClient(saved);
  const connect = connectOf(store, (l) => console.log(l));
  const links = saved.links ?? [];
  const { clients } = await home.clients();
  if (!name) {
    console.log(`Clients in your home:\n${clients.map((c) => {
      const l = links.find((x) => x.client === c.id);
      return `  ${c.name}: ${l ? `"${l.name}" in Connect` : "not chosen"}`;
    }).join("\n")}\n`);
    const list = await connect.clients();
    console.log(list);
    const fits = suggest(clients.map((c) => ({ ...c, as: links.find((l) => l.client === c.id)?.name ?? "" })), namesIn(list));
    const some = clients.filter((c) => fits.get(c.id)?.suggest);
    if (some.length) console.log(`\nThese look like the same client. Check each one, and choose it yourself:\n${some.map((c) => `  npm run helper -- link "${c.name}" "${fits.get(c.id)!.suggest}"`).join("\n")}`);
    return console.log('\nTo choose: npm run helper -- link "<client in your home>" "<its name in Connect>"');
  }
  // Taking back works also for a client that is gone from the home.
  const client = clients.find((c) => same(c.name, name)) ?? (off ? links.filter((l) => same(l.clientName, name)).map((l) => ({ id: l.client, name: l.clientName }))[0] : undefined);
  if (!client) throw new Refused(`Your home has no client called "${name}". It has: ${clients.map((c) => c.name).join(", ")}.`);
  if (off) {
    await unlinkClient(store, saved, client.id);
    console.log(`${client.name}'s teams can't look anything up in Connect on this computer any more. If no other computer has ${client.name}'s Google, your home deletes what they read there.`);
    await home.tell(await connect.report());
    return;
  }
  if (!inConnect) throw new Refused(`Say also what ${client.name} is called in Ringkeeper Connect.`);
  const chosen = await linkClient(store, saved, connect, client, inConnect);
  const report = await connect.report();
  await home.tell(report);
  const mine = report.links.find((l) => l.client === client.id)!;
  console.log(`On this computer, ${client.name} is now "${chosen.name}" in Ringkeeper Connect. Its teams can never reach another client there.`);
  const changes = mine.tools.filter((t) => t.changes).length;
  console.log(mine.problem ? "It can't be used right now." : `There are ${mine.tools.length - changes} ways to look things up${changes ? `, and ${changes} to change something once you approve it` : ""}. In your home, open the team and choose which of them each agent gets.`);
}

const askKey = (name = "OpenRouter") => readKey(`Paste your ${name.replace(" free key", "")} key and press Enter. It stays on this computer, and you won't see it here: `);

/** Shows, adds or takes away an AI of this computer. */
async function ownAis(store: Store, saved: Settings, which: string | undefined, other: string | undefined, model: string | undefined, newKey: boolean, limit?: number): Promise<void> {
  const spent = (n: string) => { const c = isCounted(n) ? spentBy(store.folder, n) : null; return c ? `. ${spentWords(c)}` : ""; };
  const list = (s: Settings) => s.ais.map((n) => `  ${n}${s.chosen?.[n] ? `, model ${s.chosen[n].model}` : ""}${spent(n)}`).join("\n");
  if (!which) return console.log(`This computer uses:\n${list(saved)}`);
  const off = which === "remove";
  if (off && !other) throw new Refused("Say which AI to remove.");
  const name = named(off ? other! : which);
  const now = off ? await dropAi(store, saved, name) : await useAi(store, saved, name, model, () => askKey(name), newKey, limit);
  console.log(`This computer now uses:\n${list(now)}\nIf the helper is running, stop it and start it again.`);
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { name: { type: "string" }, ai: { type: "string", multiple: true }, "at-once": { type: "string" }, folder: { type: "string" }, model: { type: "string" }, "new-key": { type: "boolean" }, limit: { type: "string" }, help: { type: "boolean" } },
  });
  const [command, address, code] = positionals;
  if (values.help || !["pair", "ai", "link", "unlink", "start"].includes(command)) {
    console.log(HELP);
    return values.help ? 0 : 1;
  }
  process.env.PATH = widerPath();
  const store = new Store(values.folder);
  const saved = store.settings();

  if (command === "pair") {
    if (!address || !code) throw new Refused("Give your home's address and the code it shows.");
    const ais = [...new Set((values.ai ?? ["one"]).map(named))];
    const direct = ais.filter((n) => DIRECT.includes(n));
    if (direct.length > 1) throw new Refused("Start with one of openrouter and ollama, and add the other one afterwards with the ai command.");
    const settings = await addComputer(store, {
      home: address, code, name: values.name ?? hostname(), ais, ...(values["at-once"] ? { atOnce: Number(values["at-once"]) } : {}), models: values.model && direct.length ? { [direct[0]]: values.model } : {},
    }, askKey);
    console.log(`${settings.name} is added to your home. Now run: npm run helper -- start`);
    return 0;
  }

  if (!saved) throw new Refused("This computer isn't added to a home yet. In your home, press Add a computer, then use the pair command with the code.");
  if (command === "ai") {
    await ownAis(store, saved, address, code, values.model, values["new-key"] === true, values.limit === undefined ? undefined : Number(values.limit));
    return 0;
  }
  if (command !== "start") {
    if (command === "unlink" && !address) throw new Refused("Say which client.");
    await link(store, saved, command === "unlink", address, code);
    return 0;
  }
  const letGo = store.lock();
  try {
    const helper = helperOf(store, saved, say);
    for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => helper.stop());
    say(`${saved.name} is ready, using ${saved.ais.join(" and ")}, up to ${saved.atOnce === 1 ? "one job" : `${saved.atOnce} jobs`} at a time.`);
    for (const wrong of await inTheWayOf(store, saved)) if (wrong) say(wrong);
    await helper.run();
    say("Stopped. Finished work is safe, and unfinished jobs are back with your home.");
    return 0;
  } catch (e) {
    if (e instanceof Removed) {
      await store.forgetHome();
      store.forgetGoogle();
    }
    throw e;
  } finally {
    letGo();
  }
}

try {
  process.exitCode = await main();
} catch (e) {
  const plain = e instanceof Refused || e instanceof NoAnswer || e instanceof Removed || e instanceof InUse || e instanceof InApp || e instanceof ConnectSays;
  // Anything unexpected is named without details, which could hold something private.
  console.error(plain ? e.message : `Something went wrong in the helper (${e instanceof Error ? e.name : "unknown"}). Start it again. Finished work is safe.`);
  process.exitCode = e instanceof Removed ? 3 : 1;
}
