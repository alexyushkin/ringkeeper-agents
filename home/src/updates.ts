// New versions of the home. The home looks if there is one, at most twice a day and only while somebody has the page open,
// or when the user asks it to.
// It says nothing about itself when it looks. When the user presses Update, it calls the private link the user made in
// Cloudflare. That link can only do one thing: build the home again, from the newest version. Nothing in the storage changes.
import type { Core } from "./core.ts";
import type { KeyStore } from "./google.ts";
import { webSend } from "./own.ts";
import { seal, unseal, unsealable } from "./sealed.ts";
import type { Send } from "./shared/chat.ts";
import { Problem } from "./shared/check.ts";
import { VERSION, newer } from "./shared/version.ts";

export const RELEASES = "https://github.com/alexyushkin/ringkeeper-agents/releases/latest/download";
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
}

export interface ShownUpdates {
  version: string;
  /** Only when it is newer than this home. */
  newest: { version: string; about: string } | null;
  /** The user has made a link. The link itself is never shown. */
  linked: boolean;
  doing: "" | "updating" | "late";
}

export type UpdatesAsk = { do: "look" } | { do: "look-now" } | { do: "link"; link: string } | { do: "unlink" } | { do: "update" };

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

export class Updates {
  private readonly parts: UpdatesParts;
  private readonly send: Send;
  private readonly version: string;
  private looking: Promise<boolean> | null = null;

  constructor(parts: UpdatesParts) {
    this.parts = parts;
    this.send = parts.send ?? (async (url, how, signal) => {
      // GitHub answers from another address of its own. Nothing private is sent there. The link is only ever followed directly.
      if (how.method === "POST") return webSend(url, how, signal);
      const r = await fetch(url, { ...how, signal });
      return { status: r.status, header: (n) => r.headers.get(n), text: await r.text() };
    });
    this.version = parts.version ?? VERSION;
  }

  /** What the page shows. It never waits for anybody else. */
  shown(): ShownUpdates {
    const k = this.parts.core.updatesKept();
    const newest = k.newest && newer(k.newest.version, this.version) ? k.newest : null;
    const open = k.asked && newer(k.asked.to, this.version) ? k.asked : null;
    return { version: this.version, newest, linked: !!k.link, doing: !open ? "" : this.parts.now() - open.at < ARRIVES ? "updating" : "late" };
  }

  async ask(ask: UpdatesAsk): Promise<ShownUpdates> {
    if (ask.do === "link") await this.link(ask.link);
    if (ask.do === "unlink") await this.replace(undefined);
    if (ask.do === "update") await this.update();
    if (ask.do === "look-now" && !(await this.lookNow())) throw new Problem("Couldn't look for a newer version. Your home goes on as it is. Try again in a few minutes.");
    return this.shown();
  }

  /** Looks if there is a newer version, when it is time. It never throws: the home works without it. */
  async look(): Promise<void> {
    if (this.parts.now() >= (this.parts.core.updatesKept().lookAt ?? 0)) await this.lookOnce();
  }

  /** The user asks. What was heard less than a minute ago still counts, so pressing often doesn't ask GitHub often. */
  private async lookNow(): Promise<boolean> {
    const heard = (this.parts.core.updatesKept().lookAt ?? 0) - LOOK_EVERY;
    return this.parts.now() - heard < MINUTE || this.lookOnce();
  }

  /** Whoever comes while it is looking waits for the same answer. */
  private lookOnce(): Promise<boolean> {
    return (this.looking ??= this.lookAtGitHub().finally(() => { this.looking = null; }));
  }

  /** Says if there was an answer. */
  private async lookAtGitHub(): Promise<boolean> {
    const { core, now, news } = this.parts;
    let newest: UpdatesKept["newest"];
    try {
      const r = await this.send(`${this.place() ?? RELEASES}/home.json`, { method: "GET", headers: { Accept: "application/json" } }, AbortSignal.timeout(MINUTE / 4));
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
