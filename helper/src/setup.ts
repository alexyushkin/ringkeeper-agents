// Adding this computer to a home, choosing its AIs and its clients in Connect. The command line and the app both do it here.
import { DIRECT, aiNamed, choose, inTheWay, keysOf } from "./ais.ts";
import { HomeClient, Refused, homeAddress } from "./client.ts";
import { Connect } from "./connect.ts";
import type { Link } from "./connect.ts";
import { Helper, TIMING } from "./helper.ts";
import { forgetSpent, setLimit, spentBy } from "./purse.ts";
import { isCounted, vendorOf } from "../../home/src/shared/vendors.ts";
import { openLive } from "./live.ts";
import { AT_ONCE, InUse } from "./store.ts";
import type { Settings, Store } from "./store.ts";

export interface Adding {
  home: string;
  code: string;
  name: string;
  /** By the name in the settings. */
  ais: string[];
  atOnce?: number;
  /** The model for each AI that is asked directly. */
  models?: Record<string, string>;
}

/** Everything is checked before the code is used, because a code works only once. */
export async function addComputer(store: Store, a: Adding, askKey: () => Promise<string>): Promise<Settings> {
  const saved = store.settings();
  if (saved) throw new Refused(`This computer is already added to ${saved.home}. Remove it there first, then start the helper once so it notices.`);
  const atOnce = a.atOnce ?? AT_ONCE;
  if (!Number.isInteger(atOnce) || atOnce < 1 || atOnce > 10) throw new Refused("How many jobs at the same time should be a whole number from 1 to 10.");
  if (!a.ais.length) throw new Refused("Choose at least one AI.");
  const later = a.ais.find((n) => vendorOf(n));
  if (later) throw new Refused(`Add this computer with another AI first, and ${later} afterwards.`);
  const home = homeAddress(a.home);
  const chosen: NonNullable<Settings["chosen"]> = {};
  for (const name of a.ais.filter((n) => DIRECT.includes(n))) chosen[name] = await choose(name, a.models?.[name], askKey);
  for (const name of a.ais) {
    const wrong = await inTheWay(aiNamed(name, store.folder, chosen));
    if (wrong) throw new Refused(wrong);
  }
  const settings = { ...(await HomeClient.pair(home, a.code, a.name, a.ais, atOnce)), ...(Object.keys(chosen).length ? { chosen } : {}) };
  store.saveState({ jobs: [], unsent: [] });
  await store.saveSettings(settings);
  return settings;
}

/** The most the user can choose. A typing mistake shouldn't cost more. */
const MOST_LIMIT = 1_000;

/** Adds an AI, or changes its model or key. limit: in US dollars, for one whose spending is counted here. */
export async function useAi(store: Store, saved: Settings, name: string, model: string | undefined, askKey: () => Promise<string>, newKey = false, limit?: number): Promise<Settings> {
  const before = saved.chosen?.[name];
  if (limit !== undefined && !isCounted(name)) throw new Refused(`A spending limit for ${name} can't be set here.`);
  if (limit !== undefined && !(limit >= 0.1 && limit <= MOST_LIMIT)) throw new Refused(`The spending limit should be from $0.10 to $${MOST_LIMIT.toLocaleString("en-US")}.`);
  if (limit === undefined && isCounted(name) && !spentBy(store.folder, name)) throw new Refused(`Choose how much ${name} may spend, in US dollars. This app counts it and stops before that.`);
  let chosen = { ...saved.chosen };
  if (DIRECT.includes(name)) chosen = { ...chosen, [name]: await choose(name, model, askKey, newKey && before ? { model: before.model } : before) };
  else if (model) throw new Refused(`The model of ${name} can't be chosen here.`);
  // Choosing it looked at the key already, and only the limit is missing.
  const wrong = isCounted(name) ? "" : await inTheWay(aiNamed(name, store.folder, chosen));
  if (wrong) throw new Refused(wrong);
  const now = { ...(store.settings() ?? saved), ais: [...new Set([...saved.ais, name])], chosen };
  await store.saveSettings(now);
  if (limit !== undefined) setLimit(store.folder, name, limit);
  return now;
}

/** Stops using an AI here, and deletes its key. */
export async function dropAi(store: Store, saved: Settings, name: string): Promise<Settings> {
  if (!saved.ais.includes(name)) throw new Refused(`This computer doesn't use ${name}.`);
  if (saved.ais.length === 1) throw new Refused(`${name} is the only AI of this computer. Add another one first.`);
  const chosen = { ...saved.chosen };
  delete chosen[name];
  const now = { ...(store.settings() ?? saved), ais: saved.ais.filter((a) => a !== name), chosen };
  await store.saveSettings(now);
  if (isCounted(name)) forgetSpent(store.folder, name);
  return now;
}

export const connectOf = (store: Store, say?: (line: string) => void) => new Connect(() => store.settings()?.links ?? [], undefined, say);

/** Chooses which client in Connect a client of the home is. Only here, on this computer: neither the home nor an AI can. */
export async function linkClient(store: Store, saved: Settings, connect: Connect, client: { id: number; name: string }, inConnect: string): Promise<Link> {
  const others = (saved.links ?? []).filter((l) => l.client !== client.id);
  const found = await connect.find(inConnect);
  const twice = others.find((l) => l.id === found.id);
  if (twice) throw new Refused(`"${found.name}" in Connect is already ${twice.clientName} here. Each client has its own.`);
  const chosen = { client: client.id, clientName: client.name, id: found.id, name: found.name };
  // Read again: a running helper doesn't write this file, but another window might have.
  await store.saveSettings({ ...(store.settings() ?? saved), links: [...others, chosen] });
  return chosen;
}

/** Takes it back, and deletes what was read for this client from Google here. */
export async function unlinkClient(store: Store, saved: Settings, client: number): Promise<void> {
  await store.saveSettings({ ...(store.settings() ?? saved), links: (saved.links ?? []).filter((l) => l.client !== client) });
  try {
    const letGo = store.lock();
    store.forgetGoogle(client);
    letGo();
  } catch (e) {
    // A running helper hears it from the home.
    if (!(e instanceof InUse)) throw e;
  }
}

/** The helper of this computer, ready to run. */
export function helperOf(store: Store, saved: Settings, say: (line: string) => void): Helper {
  return new Helper({
    connect: connectOf(store, say), store, client: new HomeClient(saved), key: saved.key, keys: keysOf(saved), say, timing: TIMING,
    ais: saved.ais.map((name) => aiNamed(name, store.folder, saved.chosen)), atOnce: saved.atOnce, live: (onLook) => openLive(saved, onLook),
  });
}

/** What is in the way of each AI, in plain words. Empty when all is well. */
export const inTheWayOf = (store: Store, saved: Settings): Promise<string[]> => Promise.all(saved.ais.map((name) => inTheWay(aiNamed(name, store.folder, saved.chosen))));
