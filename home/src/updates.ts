// New versions of the home, and the notes about AI models. The home looks for both at GitHub, at most twice a day and only while
// somebody has the page open, or when the user asks it to.
// It says nothing about itself when it looks. When the user presses Update, it calls the private link the user made in
// Cloudflare. That link can only do one thing: build the home again, from the newest version. Nothing in the storage changes.
import type { Core } from "./core.ts";
import type { KeyStore } from "./google.ts";
import { modelLine, shownModels } from "./model-news.ts";
import type { ModelLine, NotesTrouble, ShownModels } from "./model-news.ts";
import { webSend } from "./own.ts";
import { seal, unseal, unsealable } from "./sealed.ts";
import type { Send } from "./shared/chat.ts";
import { Problem } from "./shared/check.ts";
import { MOST_NOTES_TEXT, readNotes } from "./shared/model-notes.ts";
import { VERSION, newer } from "./shared/version.ts";

export const RELEASES = "https://github.com/alexyushkin/ringkeeper-agents/releases/latest/download";
/** A change to this file reaches every home without a new version. */
export const NOTES = "https://raw.githubusercontent.com/alexyushkin/ringkeeper-agents/main/models/notes.json";
const LINK = /^https:\/\/api\.cloudflare\.com\/client\/v4\/workers\/builds\/deploy_hooks\/[\w-]{8,200}$/;
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+$/;
const MINUTE = 60_000;
const LOOK_EVERY = 12 * 60 * MINUTE;
const LOOK_AGAIN = 15 * MINUTE;
/** A build has at most 20 minutes in Cloudflare, and may wait for another one. */
const ARRIVES = 25 * MINUTE;

/** What the home keeps about it. */
export interface UpdatesKept {
  newest?: { version: string; about: string };
  /** When to look again. */
  lookAt?: number;
  /** The private link, locked. */
  link?: string;
  /** The user pressed Update. */
  asked?: { at: number; to: string };
  /** The notes about models. at: when they were last read, tried: when that was last tried. */
  notes?: { at?: number; tried: number; trouble: NotesTrouble };
  /** Lines about models the user closed with OK. */
  closed?: string[];
}

export interface ShownUpdates {
  version: string;
  /** Only when it is newer than this home. */
  newest: { version: string; about: string } | null;
  /** The user has made a link. The link itself is never shown. */
  linked: boolean;
  doing: "" | "updating" | "late";
  /** Something about AI models that matters to this user. */
  line: ModelLine | null;
}

export type UpdatesAsk = { do: "look" } | { do: "look-now" } | { do: "link"; link: string } | { do: "unlink" } | { do: "update" } | { do: "close-line"; keys: string[] };

export interface UpdatesParts {
  core: Core;
  store: KeyStore | undefined;
  now: () => number;
  /** Something the page shows is different. */
  news: () => void;
  send?: Send;
  version?: string;
  /** For tests only: a made-up GitHub and Cloudflare on the same computer. */
  url?: string;
}

/** What a look brought. */
interface Heard { version: boolean; notes: boolean }

/** Stops reading what is far too long, so it never fills the home's memory. Such an answer counts as empty. */
async function upTo(r: Response, most: number): Promise<string> {
  const reader = r.body?.getReader(), decoder = new TextDecoder();
  let text = "", size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) { await reader.cancel(); return ""; }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export class Updates {
  private readonly parts: UpdatesParts;
  private readonly send: Send;
  private readonly version: string;
  private looking: { what: Heard; done: Promise<Heard> } | null = null;

  constructor(parts: UpdatesParts) {
    this.parts = parts;
    this.send = parts.send ?? (async (url, how, signal) => {
      // GitHub answers from another address of its own. Nothing private is sent there. The link is only ever followed directly.
      if (how.method === "POST") return webSend(url, how, signal);
      const r = await fetch(url, { ...how, signal });
      return { status: r.status, header: (n) => r.headers.get(n), text: await upTo(r, MOST_NOTES_TEXT * 4) };
    });
    this.version = parts.version ?? VERSION;
  }

  /** What the page shows. It never waits for anybody else. */
  shown(): ShownUpdates {
    const k = this.parts.core.updatesKept();
    const newest = k.newest && newer(k.newest.version, this.version) ? k.newest : null;
    const open = k.asked && newer(k.asked.to, this.version) ? k.asked : null;
    return { version: this.version, newest, linked: !!k.link, doing: !open ? "" : this.parts.now() - open.at < ARRIVES ? "updating" : "late", line: this.line() };
  }

  private line(): ModelLine | null {
    const { core, now } = this.parts;
    return modelLine(core.modelNotes(), core.modelsUsed(), core.aisConnected(), core.updatesKept().closed ?? [], now());
  }

  /** The page about AI models. now: the user asks for the newest notes. */
  async models(now: boolean): Promise<ShownModels> {
    if (now && !(await this.lookNow("notes"))) {
      const why = this.parts.core.updatesKept().notes?.trouble;
      throw new Problem(why === "newer" ? "The newest notes need a newer version of your home. Update it, then look again." : why === "broken" ? "The newest notes can't be read. The ones you have stay." : "Couldn't reach GitHub. The notes you have stay. Try again in a few minutes.");
    }
    const { core } = this.parts, read = core.updatesKept().notes;
    return shownModels(core.modelNotes(), core.modelsUsed(), this.parts.now(), { at: read?.at ?? null, trouble: read?.trouble ?? "" });
  }

  async ask(ask: UpdatesAsk): Promise<ShownUpdates> {
    if (ask.do === "link") await this.link(ask.link);
    if (ask.do === "unlink") await this.replace(undefined);
    if (ask.do === "update") await this.update();
    if (ask.do === "close-line") this.close(ask.keys);
    if (ask.do === "look-now" && !(await this.lookNow("version"))) throw new Problem("Couldn't look for a newer version. Your home goes on as it is. Try again in a few minutes.");
    return this.shown();
  }

  /** Looks for a newer version and newer notes, each when it is time. It never throws: the home works without them. */
  async look(): Promise<void> {
    const due = this.due();
    if (due.version || due.notes) await this.lookOnce(due);
  }

  private due(): Heard {
    const k = this.parts.core.updatesKept(), now = this.parts.now();
    // Also after a failure the notes wait for their time. The user has a button.
    return { version: now >= (k.lookAt ?? 0), notes: now >= (k.notes ? k.notes.tried + LOOK_EVERY : 0) };
  }

  /** The user asks. What was heard less than a minute ago still counts, so pressing often doesn't ask GitHub often. */
  private async lookNow(what: keyof Heard): Promise<boolean> {
    const k = this.parts.core.updatesKept(), heard = what === "version" ? (k.lookAt ?? 0) - LOOK_EVERY : k.notes && !k.notes.trouble ? k.notes.tried : 0;
    return this.parts.now() - heard < MINUTE || (await this.lookOnce({ version: true, notes: true }))[what];
  }

  /** Whoever comes while it is looking waits for the same answer, unless that look leaves out what they want. */
  private async lookOnce(what: Heard): Promise<Heard> {
    const on = this.looking;
    if (on) {
      const got = await on.done;
      return (what.version && !on.what.version) || (what.notes && !on.what.notes) ? this.lookOnce(what) : got;
    }
    const done = this.lookAtGitHub(what).finally(() => { this.looking = null; });
    this.looking = { what, done };
    return done;
  }

  private async lookAtGitHub(what: Heard): Promise<Heard> {
    const [version, notes] = await Promise.all([what.version && this.lookForVersion(), what.notes && this.lookForNotes()]);
    return { version, notes };
  }

  private get(address: string): ReturnType<Send> {
    return this.send(address, { method: "GET", headers: { Accept: "application/json" } }, AbortSignal.timeout(MINUTE / 4));
  }

  /** Says if there was an answer. */
  private async lookForVersion(): Promise<boolean> {
    const { core, now, news } = this.parts;
    let newest: UpdatesKept["newest"];
    try {
      const r = await this.get(`${this.place() ?? RELEASES}/home.json`);
      const v = r.status === 200 && r.text.length < 100_000 ? (JSON.parse(r.text) as Record<string, unknown>) : null;
      if (v && typeof v.version === "string" && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v.version)) newest = { version: v.version, about: String(v.news ?? v.about ?? "").slice(0, 3_000) };
    } catch {
      // Not there, or not readable: it looks again later.
    }
    const before = core.updatesKept();
    core.keepUpdates({ ...before, newest: newest ?? before.newest, lookAt: now() + (newest ? LOOK_EVERY : LOOK_AGAIN) });
    if (newest && newest.version !== before.newest?.version) news();
    return !!newest;
  }

  /** Says if they could be read. If not, the ones from before stay. */
  private async lookForNotes(): Promise<boolean> {
    const { core, now, news } = this.parts;
    let trouble: NotesTrouble = "down", changed = false;
    try {
      const place = this.place(), r = await this.get(place ? `${place}/notes.json` : NOTES);
      if (r.status === 200) {
        const read = readNotes(r.text);
        trouble = read === "newer" ? "newer" : read ? "" : "broken";
        if (read && read !== "newer") changed = core.keepModelNotes(read.notes);
      }
    } catch {
      // Not there: it looks again later.
    }
    const before = core.updatesKept();
    core.keepUpdates({ ...before, notes: { at: trouble ? before.notes?.at : now(), tried: now(), trouble } });
    if (changed) news();
    return !trouble;
  }

  /** Only what is in the notes now is remembered, so this never grows. */
  private close(keys: string[]): void {
    const { core } = this.parts, before = core.updatesKept();
    const real = core.modelNotes().flatMap((n) => n.happened.map((h) => `${n.id}|${h.what}|${h.day}`));
    core.keepUpdates({ ...before, closed: real.filter((k) => keys.includes(k) || before.closed?.includes(k)) });
    this.parts.news();
  }

  private place(): string | null {
    return this.parts.url && LOCAL.test(this.parts.url) ? this.parts.url : null;
  }

  private async link(typed: string): Promise<void> {
    const link = typed.trim(), test = this.place();
    if (!LINK.test(link) && !(test && link.startsWith(`${test}/`))) throw new Problem("That isn't a build link from Cloudflare. It starts with https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/.");
    await this.replace(await seal(this.parts.store, "build", link));
  }

  private async replace(link: string | undefined): Promise<void> {
    const { core, store } = this.parts;
    const before = core.updatesKept();
    core.keepUpdates({ ...before, link });
    await unsealable(store, before.link ?? null);
  }

  private async update(): Promise<void> {
    const { core, store, now } = this.parts;
    const shown = this.shown(), k = core.updatesKept();
    if (!shown.newest) throw new Problem("Your home already has the newest version.");
    // Pressed twice, or on two devices: one build is enough.
    if (shown.doing === "updating") return;
    if (!k.link) throw new Problem("Your home has no build link yet. Add it first.");
    const link = await unseal(store, k.link);
    if (!link) throw new Problem("The build link can't be opened any more. Make a new one in Cloudflare and add it here.");
    // Kept before it is sent, so nothing is asked for twice.
    core.keepUpdates({ ...k, asked: { at: now(), to: shown.newest.version } });
    let r: Awaited<ReturnType<Send>>;
    try {
      r = await this.send(link, { method: "POST", headers: {} }, AbortSignal.timeout(MINUTE / 2));
    } catch {
      // It may have arrived. A second build of the same version changes nothing, so the user can press again later.
      return;
    }
    if (r.status >= 200 && r.status < 300) return;
    core.keepUpdates({ ...core.updatesKept(), asked: undefined });
    throw new Problem(r.status === 429 ? "Cloudflare has too many builds to do right now. Try again in a few minutes."
      : r.status >= 500 ? "Cloudflare can't build right now. Your home goes on as it is. Try again later."
      : "Cloudflare doesn't take this build link any more. Make a new one there and add it here.");
  }
}
