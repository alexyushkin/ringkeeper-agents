// Talks to the home. Every call either has the home's clear answer, or counts as not answered and is sent again later.
import type { Ending, FinishJob, Found, GiveBack, MadePart, NextAnswer, RowsAnswer, RowsAsk, SaveAnswer, SaveItem, Seen, StartAnswer, ToolReport } from "../../home/src/shared/types.ts";
import type { Model } from "../../home/src/shared/models.ts";
import { AT_ONCE } from "./store.ts";
import type { Settings } from "./store.ts";

/** No clear answer: no internet, the home is down or over a daily limit, or something else answered. Try again later. */
export class NoAnswer extends Error {}
/** The user removed this computer in the home. */
export class Removed extends Error {}
/** The home said no, in plain words. */
export class Refused extends Error {}

const WAIT = 30_000;

/** The home's address, or a problem in plain words. The key is only ever sent encrypted, except to this same computer. */
export function homeAddress(typed: string): string {
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`);
  } catch {
    throw new Refused(`"${typed}" isn't a web address. Copy it from the browser where your home is open.`);
  }
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && here)) throw new Refused("Your home's address should start with https://.");
  return url.origin;
}

async function post(home: string, path: string, body: unknown, key?: string, cancel?: AbortSignal): Promise<unknown> {
  let r: Response;
  let data: unknown;
  try {
    r = await fetch(home + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
      redirect: "error",
      signal: cancel ? AbortSignal.any([cancel, AbortSignal.timeout(WAIT)]) : AbortSignal.timeout(WAIT),
    });
    data = await r.json();
  } catch {
    throw new NoAnswer("Can't reach your home.");
  }
  const said = (data && typeof data === "object" ? data : {}) as { problem?: unknown; removed?: unknown };
  if (r.ok) return data;
  if (r.status === 401 && said.removed === true) throw new Removed(String(said.problem));
  if (r.status >= 400 && r.status < 500 && r.status !== 429 && typeof said.problem === "string") throw new Refused(said.problem);
  throw new NoAnswer("Your home isn't answering properly.");
}

const STATUSES = { next: ["job", "change", "look", "nothing", "resting"], save: ["saved", "already", "moved", "rejected"] };

export class HomeClient {
  private readonly settings: Settings;
  private readonly cancel = new AbortController();
  constructor(settings: Settings) {
    this.settings = settings;
  }

  static async pair(home: string, code: string, name: string, ais: string[], atOnce = AT_ONCE): Promise<Settings> {
    const got = (await post(home, "/helper/pair", { code, name, ais })) as { id?: unknown; name?: unknown; key?: unknown };
    if (typeof got.key !== "string" || typeof got.id !== "number") throw new NoAnswer("That address answered, but it isn't a Ringkeeper Agents home.");
    return { home, key: got.key, id: got.id, name: String(got.name), ais, atOnce };
  }

  /** Cancels a "still working" on its way, so a stopped helper doesn't go on holding its job. Every other call is
   * left to finish: its answer has to be written down. */
  close(): void {
    this.cancel.abort();
  }

  /** `started`: the first time since this helper started, so the home forgets what was wrong with its AIs
   * and hears which it has now.
   * `holding`: the jobs it is at. Any other the home thinks it has, it gets again.
   * `can`: changes: it can make an approved change now. full: it has no room for another job. models: which models its AIs have. */
  next = (started = false, holding: number[] = [], can: { changes?: boolean; full?: boolean; models?: Record<string, Model[]> } = {}) => this.ask<NextAnswer>("next", { started, holding, ...(started ? { ais: this.settings.ais } : {}), knows: ["events", "models", "effort", "pictures", "painters", "lists"], ...can }, STATUSES.next);
  /** Writes down in the home that this computer makes a change now, and gets its details. `before`: whether it was there already. */
  start = (change: number, before?: Seen) => this.ask<StartAnswer>("start", { change, ...(before ? { before } : {}) }, ["go", "moved"]);
  /** What it found when it looked for a change that may have gone through. */
  found = (b: Found) => this.ask<SaveAnswer>("found", b, STATUSES.save);
  changed = (b: Ending) => this.ask<SaveAnswer>("changed", b, STATUSES.save);
  save = (b: SaveItem) => this.ask<SaveAnswer>("save", b, STATUSES.save);
  finish = (b: FinishJob) => this.ask<SaveAnswer>("finish", b, STATUSES.save);
  giveBack = (b: GiveBack, cancel?: AbortSignal) => this.ask<SaveAnswer>("give-back", b, STATUSES.save, cancel);
  /** What this computer can reach in Ringkeeper Connect. */
  tell = (b: ToolReport) => this.ask<{ status: "saved" }>("tools", b, ["saved"]);
  /** Rows of a list this job may ask. */
  rows = (b: RowsAsk, cancel?: AbortSignal) => this.ask<RowsAnswer>("rows", b, ["ok", "no", "moved"], cancel);
  /** A picture this job was given. gone: the user removed it or took it back. */
  picture = (job: number, handover: number, n: number) => this.ask<{ status: "ok"; data: string } | { status: "gone" | "moved" }>("picture", { job, handover, n }, ["ok", "gone", "moved"]);
  /** One part of a picture an AI made here, and one of a picture made for another job. */
  made = (b: MadePart) => this.ask<SaveAnswer>("made", b, STATUSES.save);
  madePicture = (job: number, handover: number, made: string, part: number) => this.ask<{ status: "ok"; data: string; parts: number } | { status: "gone" | "moved" }>("made-picture", { job, handover, made, part }, ["ok", "gone", "moved"]);
  clients = () => this.ask<{ status: "ok"; clients: { id: number; name: string }[] }>("clients", {}, ["ok"]);
  alive = (job: number, handover: number) => this.ask<SaveAnswer>("alive", { job, handover }, STATUSES.save, this.cancel.signal);

  private async ask<T extends { status: string }>(path: string, body: unknown, statuses: string[], cancel?: AbortSignal): Promise<T> {
    const data = (await post(this.settings.home, `/helper/${path}`, body, this.settings.key, cancel)) as T | null;
    // A hotel's sign-in page can answer 200 too. Only the home's own answers count.
    if (!data || typeof data !== "object" || !statuses.includes(data.status)) throw new NoAnswer("Something other than your home answered.");
    return data;
  }
}
