// Which of Ringkeeper Connect's clients is probably which client of the home. It only suggests: the user confirms each one.
// With two close names, or none, it suggests nothing, because a wrong match would show one client's data to another's team.
import { hideSecrets } from "../../home/src/shared/secrets.ts";

/** The names in Connect's own list, such as "* Harbor Bakery (Airtable: ready, Shop (old)) ← active". A name can have
 * brackets too, so the last ones, with all that is inside, are the connections. */
export function namesIn(list: string): string[] {
  return list.split("\n").flatMap((line) => {
    const said = /^(?:\* | {2})(\S.*)$/.exec(line)?.[1].replace(/ (?:← active|\(switch to it first\))$/, "");
    if (!said?.endsWith(")")) return [];
    let open = 0, at = said.length;
    do {
      at--;
      if (said[at] === ")") open++;
      if (said[at] === "(") open--;
    } while (open && at);
    return at > 1 ? [said.slice(0, at).trim()] : [];
  });
}

/** What says nothing about who it is. */
const COMPANY = new Set(["llc", "inc", "ltd", "limited", "gmbh", "corp", "corporation", "company", "co", "the", "and"]);
const words = (name: string): string[] => {
  const all = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const own = all.filter((w) => !COMPANY.has(w));
  return own.length ? own : all;
};

/** 1 is the same name, 0 nothing alike. */
export function alike(a: string, b: string): number {
  const [x, y] = [words(a), words(b)];
  if (!x.length || !y.length) return 0;
  const [p, q] = [x.join(""), y.join("")];
  if (p === q) return 1;
  // "Harbor" and "Harbor Bakery".
  const [few, many] = x.length < y.length ? [x, y] : [y, x];
  const inside = few.every((w) => many.includes(w)) ? 0.8 : 0;
  // How many pairs of letters they share: "Harbour" and "Harbor".
  const pairs = (s: string) => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2));
  const left = pairs(q), all = p.length + q.length - 2;
  let shared = 0;
  for (const two of pairs(p)) {
    const i = left.indexOf(two);
    if (i >= 0) shared += left.splice(i, 1).length;
  }
  return Math.max(inside, all > 0 ? (2 * shared) / all : 0);
}

const FITS = 0.75;
/** From here on a name is close enough to be mixed up. */
const CLOSE = 0.5;

export interface Suggestion {
  /** The one name that clearly fits, or empty. */
  suggest: string;
  /** Why there is none: several are close, or nothing is. */
  why: "" | "close" | "none";
}

/** For each client that isn't chosen yet. taken: names in Connect that are another client's already. */
export function suggest(clients: { id: number; name: string; as: string }[], inConnect: string[]): Map<number, Suggestion> {
  const free = clients.filter((c) => !c.as);
  return new Map(free.map((c): [number, Suggestion] => {
    // Those that are taken count as close too: "Harbor" may well be the one the user meant there.
    const near = inConnect.map((name) => ({ name, how: alike(c.name, name) })).filter((n) => n.how >= CLOSE).toSorted((a, b) => b.how - a.how);
    if (!near.length || near[0].how < FITS) return [c.id, { suggest: "", why: near.length ? "close" : "none" }];
    const rivals = clients.some((o) => o.id !== c.id && (o.as === near[0].name || alike(o.name, near[0].name) >= CLOSE));
    return [c.id, near.length > 1 || rivals ? { suggest: "", why: "close" } : { suggest: near[0].name, why: "" }];
  }));
}

/** Actions that say whose account it is, the surest first. They only count if they look and need no details. */
const WHOSE = ["whoami", "whoiam", "getme", "getself", "getcurrentuser", "getcurrentuserinfo", "getmyprofile", "getprofile", "getuserinfo", "getaccount", "getaccountinfo", "getworkspace", "getworkspaceinfo", "getorganization",
  "listworkspaces", "listorganizations", "listaccounts", "listteams", "getteams", "listbases", "listprojects", "listwebsites"];
export function whoseIn<T extends { name: string; changes: boolean; shared: boolean; input: { required?: string[] } }>(tools: T[]): T | undefined {
  const at = (t: T) => {
    const id = t.name.split("__")[0].toLowerCase().replace(/[^a-z0-9]/g, "");
    const does = t.name.slice(t.name.indexOf("__") + 2).toLowerCase().replace(/[^a-z0-9]/g, "");
    // Some name the service again: "notion-get-self".
    return WHOSE.indexOf(does.startsWith(id) ? does.slice(id.length) : does);
  };
  return tools.filter((t) => !t.changes && !t.shared && !t.input.required?.length && at(t) >= 0).toSorted((a, b) => at(a) - at(b))[0];
}

const NAMES = ["workspacename", "organizationname", "companyname", "accountname", "teamname", "workspace", "organization", "company", "email", "emailaddress", "login", "username", "name", "displayname", "fullname", "friendlyname", "title"];
const MOST = 3;

/** Up to three names in what such an action answered, for the user to recognise. Empty if it doesn't say. */
export function whoseNames(said: string): string[] {
  const found: { rank: number; text: string }[] = [];
  const add = (rank: number, v: string) => {
    const text = hideSecrets(v).replace(/\s+/g, " ").trim().slice(0, 60);
    if (text && !found.some((f) => f.text.toLowerCase() === text.toLowerCase())) found.push({ rank, text });
  };
  const from = Math.min(...["{", "["].map((c) => said.indexOf(c)).filter((i) => i >= 0));
  let read: unknown;
  try {
    read = JSON.parse(said.slice(Number.isFinite(from) ? from : 0));
  } catch {
    for (const m of said.slice(0, 20_000).match(/[\w.+-]{1,60}@[\w-]{1,60}(?:\.[\w-]{1,30}){1,4}/g) ?? []) add(0, m);
  }
  const look = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 4 || found.length > 50) return;
    for (const [k, x] of Object.entries(v).slice(0, 100)) {
      const rank = NAMES.indexOf(k.toLowerCase().replace(/[^a-z]/g, ""));
      if (typeof x === "string") {
        if (rank >= 0) add(depth * 100 + rank, x);
      } else look(x, depth + 1);
    }
  };
  look(read, 0);
  return found.toSorted((a, b) => a.rank - b.rank).slice(0, MOST).map((f) => f.text);
}
