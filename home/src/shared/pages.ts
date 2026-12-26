// Opens public web pages for an agent, never the AI's own program. A page is data: nothing in it is an instruction or an
// approval. The helper and the home both use this, so the same rules hold on a computer and without one. How the internet is
// reached differs, and each says that itself.
import { readHtml } from "./html.ts";
import { allows } from "./robots.ts";
import { hideSecrets } from "./secrets.ts";
import { ToolSays } from "./tool.ts";
import type { Tool } from "./tool.ts";
import { WEB } from "./types.ts";
import type { Job } from "./types.ts";

/** A PDF is of use only as a whole. */
const MAX_PDF = 20_000_000;
const PAGE_MS = 25_000;
const MAX_HOPS = 5;
/** What the AI gets at a time. Together with the lines above it, it stays under MAX_TOOL_TEXT. */
const PART = 30_000;
/** An address nobody gave the AI and no page showed it was put together by the AI, so it can hold what the AI knows. */
const MAX_OWN = 200;
const MAX_OWN_QUERY = 60;

/** An answer of a site, before anything of it was read. */
export interface Reply {
  status: number;
  header(name: string): string | null;
  /** Everything, or the beginning if it is too much. */
  body(most: number): Promise<{ bytes: Uint8Array; cut: boolean }>;
  /** It isn't needed. */
  drop(): void;
}
/** How the internet is reached. It says nothing that tells who asks, and never follows anything by itself. */
export interface Way {
  get(u: URL, signal: AbortSignal): Promise<Reply>;
  /** Whether an address in numbers may be opened. */
  allowed(ip: string): boolean;
  ports: string[];
  /** The most of one page, in bytes once unpacked. */
  most: number;
  /** Without it, PDFs can't be read. */
  pdf?: (bytes: Uint8Array, signal: AbortSignal) => Promise<{ title: string; text: string; cut: boolean }>;
}

export const NOT_PUBLIC = "This address isn't on the public web, so it can't be opened.";
/** Names for a computer or a home network, whatever they point to. */
const LOCAL = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\.arpa|onion)$/;

/** A URL writes every IPv4 address as four numbers, however it was typed, and has brackets only around one for IPv6. */
const IP = /^\d+(?:\.\d+){3}$|:/;

/** Whether it may be opened at all. Every address goes through here, also each one a site sends on to. */
function checked(address: string, reach: Way): URL {
  let u: URL;
  try {
    u = new URL(address);
  } catch {
    throw new ToolSays("That isn't a web address. It should begin with https://");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new ToolSays("Only web addresses that begin with https:// or http:// can be opened.");
  if (u.username || u.password) throw new ToolSays("An address with a name or password in it isn't opened.");
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (IP.test(host) ? !reach.allowed(host) : !host.includes(".") || LOCAL.test(host)) throw new ToolSays(NOT_PUBLIC);
  if (!reach.ports.includes(u.port)) throw new ToolSays("Only ordinary web pages can be opened, not other services on the same computer.");
  u.hash = "";
  return u;
}

const WESTERN = "\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178";

function words(bytes: Uint8Array, type: string): string {
  const named = /charset\s*=\s*["']?([\w-]+)/i;
  const charset = named.exec(type)?.[1] ?? named.exec(String.fromCharCode(...bytes.subarray(0, 2_048)))?.[1] ?? "utf-8";
  try {
    const d = new TextDecoder(charset);
    const text = d.decode(bytes);
    // Node reads this one as if these 32 characters didn't exist: https://encoding.spec.whatwg.org/#windows-1252
    return d.encoding === "windows-1252" ? text.replace(/[\x80-\x9f]/g, (c) => WESTERN[c.charCodeAt(0) - 0x80]) : text;
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** What each site asks of programs, for an hour. null: nothing. */
const wishes = new Map<string, { text: string | null; until: number }>();
const WISHES_MS = 60 * 60_000;

async function wishesOf(site: string, reach: Way, signal: AbortSignal): Promise<string | null> {
  const was = wishes.get(site);
  if (was && was.until > Date.now()) return was.text;
  let u = checked(`${site}/robots.txt`, reach), text: string | null = null;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const res = await reach.get(u, signal), { status } = res, to = res.header("location");
    if (status === 200) {
      text = new TextDecoder().decode((await res.body(500_000)).bytes);
      break;
    }
    res.drop();
    // A site that has a problem didn't say yes.
    if (status >= 500) throw new ToolSays(`The site had a problem (${status}). Try later, or use another source.`);
    if (status < 300 || status >= 400 || !to) break;
    u = checked(new URL(to, u).href, reach);
  }
  if (wishes.size > 500) wishes.clear();
  wishes.set(site, { text, until: Date.now() + WISHES_MS });
  return text;
}

export interface Opened {
  /** Where it was in the end. */
  url: string;
  title: string;
  text: string;
  links: string[];
  cut: boolean;
  /** The day the page says it is from. */
  date?: string;
}

/** `named`: the user gave this address, so it is opened as a browser would. */
export async function openPage(address: string, signal: AbortSignal, reach: Way, named = false): Promise<Opened & { hops: string[] }> {
  const enough = AbortSignal.any([signal, AbortSignal.timeout(PAGE_MS)]);
  const hops: string[] = [];
  let u = checked(address, reach);
  try {
    for (;;) {
      if (!named) {
        const wish = await wishesOf(u.origin, reach, enough);
        if (wish && !allows(wish, u.href)) throw new ToolSays("The site asks programs not to read this page (robots.txt). Use another source, and don't try to get around it.");
      }
      hops.push(u.href);
      const res = await reach.get(u, enough), { status } = res, to = res.header("location");
      if (status >= 300 && status < 400 && to) {
        res.drop();
        if (hops.length > MAX_HOPS) throw new ToolSays("This address keeps sending on to others, so it wasn't opened.");
        // Checked like the first one, each time.
        u = checked(new URL(to, u).href, reach);
        continue;
      }
      if (status !== 200) {
        res.drop();
        throw new ToolSays(status === 404 || status === 410 ? "There is no page at this address."
          : [401, 402, 403, 407, 429, 451, 999].includes(status) ? `The site doesn't let this page be read here (${status}). Use another source, and don't try to get around it.`
          : `The site had a problem (${status}). Try later, or use another source.`);
      }
      const type = (res.header("content-type") ?? "").toLowerCase();
      const kind = type.split(";")[0].trim();
      const html = kind === "text/html" || kind === "application/xhtml+xml";
      if (kind === "application/pdf") {
        if (!reach.pdf) {
          res.drop();
          throw new ToolSays("This is a PDF, and those can only be read while a computer is on. Use another source, or say that it is missing.");
        }
        const { bytes, cut } = await res.body(MAX_PDF);
        if (cut) throw new ToolSays("This PDF is too big to read here. Use another source.");
        return { url: u.href, ...(await reach.pdf(bytes, signal)), links: [], hops };
      }
      if (!html && kind && !kind.startsWith("text/") && !/^application\/(?:[\w.-]+\+)?(?:json|xml)$/.test(kind)) {
        res.drop();
        throw new ToolSays("This is neither a page with text nor a PDF. Pictures and other files can't be read here.");
      }
      const { bytes, cut } = await res.body(reach.most);
      if (!html && bytes.subarray(0, 4_096).includes(0)) throw new ToolSays("This isn't a page with text.");
      const text = words(bytes, type);
      const page = html || (!kind && /^\s*<(?:!doctype html|html)/i.test(text)) ? readHtml(text, u.href) : { title: "", text: text.trim(), links: [] };
      return { url: u.href, ...page, cut, hops };
    }
  } catch (e) {
    if (e instanceof ToolSays) throw e;
    if (signal.aborted) throw e;
    throw new ToolSays(enough.aborted ? "The site took too long to answer." : "The site couldn't be reached. Check the address, or use another source.");
  }
}

/** Without what follows the #, and written the one way. */
export function sameWay(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.href;
  } catch {
    return url;
  }
}
/** Whether a text or an address leads to a PDF, as far as the address shows it. */
export const toPdf = (text: string) => /https?:\/\/[^\s"'<>\\?#]+\.pdf(?![\w.-]*\w)/i.test(text);
const inText = (v: unknown) => (JSON.stringify(v) ?? "").match(/https?:\/\/[^\s"'<>\\]+/g)?.flatMap((l) => {
  // In a sentence, or in brackets as [name](address).
  const bare = l.replace(/[.,;:!?)\]}*]+$/, "");
  return [sameWay(l), sameWay(bare), sameWay(bare.split(")")[0])];
}) ?? [];

export const OPEN = "open_page";

/** The web for one step of one job. A member may open any public page. A reviewer may open the links of the results it
 * checks, and nothing else. */
export class Pages {
  readonly tool: Tool;
  /** What was read in this step, and when. */
  private readonly read = new Map<string, string>();
  /** The sources of finished results: someone in this work read them, at that time. */
  private readonly before: Map<string, { readAt: string; date?: string }>;
  private readonly known: Set<string>;
  /** Addresses in the user's own request. */
  private readonly named: Set<string>;
  private readonly pages = new Map<string, Opened>();

  constructor(job: Job, reach: Way) {
    const review = job.kind === "review";
    const links = (job.check ?? []).flatMap((c) => c.sources.map((s) => sameWay(s.url)).filter(Boolean));
    this.before = new Map([...(job.fix ?? []), ...job.results.flatMap((r) => r.items), ...job.done].flatMap((i) => i.sources.filter((s) => s.url).map((s) => [sameWay(s.url), { readAt: s.readAt, ...(s.date ? { date: s.date } : {}) }] as const)));
    this.known = review ? new Set(links) : new Set([...this.before.keys(), ...inText([job.goal, job.event, job.instructions, job.title, job.member, job.skills, job.rules, job.fix, job.reads, job.done, job.results])]);
    this.named = new Set(inText(job.goal));
    this.tool = {
      name: OPEN, web: review ? "links" : "any",
      about: `Opens a public web page${reach.pdf ? " or PDF" : ""} and returns its text with the links on it.${review ? " Only the links of the results you check can be opened." : ""} It only reads: it can't sign in, fill in a form or press a button. A long page comes in parts.`,
      input: { properties: { address: { type: "string", description: "The full address, with https://" }, part: { type: "integer", minimum: 1, description: "Which part of a long page. 1 if left out." } }, required: ["address"] },
      run: async ({ address, part }, signal) => {
        if (typeof address !== "string") throw new ToolSays("The address isn't readable.");
        const url = sameWay(address.trim());
        this.mayOpen(url, review);
        const page = this.pages.get(url) ?? (await this.open(url, signal, reach));
        const parts = Math.max(1, Math.ceil(page.text.length / PART));
        const n = part === undefined ? 1 : Number(part);
        if (!Number.isInteger(n) || n < 1 || n > parts) throw new ToolSays(`This page has ${parts === 1 ? "only one part" : `${parts} parts`}.`);
        const text = page.text.slice((n - 1) * PART, n * PART).toWellFormed();
        return [`Page: ${page.title || "(no title)"}`, `Address: ${page.url}`, ...(parts > 1 ? [`Part ${n} of ${parts}`] : []), "",
          text || "(There is no text on this page. It may only show something in a browser, or be a scan. Use another source.)", ...(page.cut && n === parts ? ["", "(The page goes on, but it is too long to read further.)"] : [])].join("\n");
      },
    };
  }

  /** What a search returned, as its provider says, or a list of the team's, as the home says: never as the AI does. Long
   * addresses of these can be opened too. A reviewer has neither. */
  found(addresses: string[]): void {
    if (this.tool.web === "any") for (const a of addresses) if (hideSecrets(a) === a) this.known.add(sameWay(a));
  }

  private mayOpen(url: string, review: boolean): void {
    if (this.known.has(url)) return;
    if (review) throw new ToolSays("You can only open the links of the results you check, exactly as they are written there.");
    if (hideSecrets(url) !== url) throw new ToolSays("This address seems to hold a key or password, so it isn't opened.");
    let query = "";
    try {
      query = new URL(url).search;
    } catch {
      // Said when it is opened.
    }
    if (url.length > MAX_OWN || query.length > MAX_OWN_QUERY) throw new ToolSays("This address is too long. Long ones are opened only if they stand in your job, on a page you opened or in what your search returned. Copy one exactly as it is there, or open a shorter one, such as the site's front page, and go on from there.");
  }

  private async open(url: string, signal: AbortSignal, reach: Way): Promise<Opened> {
    const page = await openPage(url, signal, reach, this.named.has(url));
    const at = new Date().toISOString();
    for (const u of [url, ...page.hops]) {
      // Without text nothing was read.
      if (page.text) this.read.set(u, at);
      this.pages.set(u, page);
      this.known.add(u);
    }
    if (this.tool.web === "any") for (const l of page.links) this.known.add(sameWay(l));
    return page;
  }

  /** When a source was read: now, for an earlier result, or never. Only a page somebody opened can back up a point, and
   * what the AI says about the time doesn't count. */
  readAt(url: string): string | null {
    const u = sameWay(url);
    return this.read.get(u) ?? this.before.get(u)?.readAt ?? null;
  }

  /** The day a page that was opened here says it is from. */
  dateOf(url: string): string | undefined {
    const u = sameWay(url);
    return this.read.has(u) ? this.pages.get(u)?.date : this.before.get(u)?.date;
  }
}

/** Whether this job reads the web. A reviewer does when the one who made the results did. */
export const readsWeb = (job: Job) => !!job.tools?.includes(WEB);
