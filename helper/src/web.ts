// Opens public web pages for an agent. The helper does it, never the AI's own program, so three things hold whatever a page
// or an AI says: nothing on this computer or its network can be reached, nothing is sent along that says who asks, and
// nothing is opened with more than reading. A page is data: nothing in it is an instruction or an approval.
import { lookup as ask } from "node:dns/promises";
import { request as plain } from "node:http";
import type { IncomingMessage } from "node:http";
import { request as secure } from "node:https";
import { BlockList, isIP } from "node:net";
import type { LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { hideSecrets } from "../../home/src/shared/secrets.ts";
import { WEB } from "../../home/src/shared/types.ts";
import type { Job } from "../../home/src/shared/types.ts";
import { readHtml } from "./html.ts";
import { readPdf } from "./pdf.ts";
import { allows } from "./robots.ts";
import { ToolSays } from "./tools.ts";
import type { Tool } from "./tools.ts";

const MAX_BYTES = 5_000_000;
/** A PDF is of use only as a whole. */
const MAX_PDF = 20_000_000;
const PAGE_MS = 25_000;
const MAX_HOPS = 5;
/** What the AI gets at a time. Together with the lines above it, it stays under MAX_TOOL_TEXT. */
const PART = 30_000;
/** An address nobody gave the AI and no page showed it was put together by the AI, so it can hold what the AI knows. */
const MAX_OWN = 200;
const MAX_OWN_QUERY = 60;

/** What isn't the public internet, from https://www.iana.org/assignments/iana-ipv4-special-registry and the one for IPv6. */
const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) PRIVATE.addSubnet(net, bits, "ipv4");
/** Only this is public in IPv6, less what stands for an IPv4 address or is set aside. */
const PUBLIC6 = new BlockList();
PUBLIC6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) PRIVATE.addSubnet(net, bits, "ipv6");

export function isPublic(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !PRIVATE.check(ip, "ipv4");
  return kind === 6 && !ip.includes("%") && PUBLIC6.check(ip, "ipv6") && !PRIVATE.check(ip, "ipv6");
}

/** How the internet is reached. Tests put a made-up one here. */
export interface Reach {
  find(host: string): Promise<{ address: string; family: number }[]>;
  allowed(ip: string): boolean;
  ports: string[];
}
export const INTERNET: Reach = { find: (host) => ask(host, { all: true, verbatim: true }), allowed: isPublic, ports: ["", "80", "443"] };

const NOT_PUBLIC = "This address isn't on the public web, so it can't be opened.";
/** Names for a computer or a home network, whatever they point to. */
const LOCAL = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\.arpa|onion)$/;

function check(address: string, reach: Reach): URL {
  let u: URL;
  try {
    u = new URL(address);
  } catch {
    throw new ToolSays("That isn't a web address. It should begin with https://");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new ToolSays("Only web addresses that begin with https:// or http:// can be opened.");
  if (u.username || u.password) throw new ToolSays("An address with a name or password in it isn't opened.");
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host) ? !reach.allowed(host) : !host.includes(".") || LOCAL.test(host)) throw new ToolSays(NOT_PUBLIC);
  if (!reach.ports.includes(u.port)) throw new ToolSays("Only ordinary web pages can be opened, not other services on the same computer.");
  u.hash = "";
  return u;
}

/** Goes to exactly the computer that was checked: the name isn't looked up a second time, when it could point elsewhere. */
const finder = (reach: Reach): LookupFunction => (host, options, done) => {
  reach.find(host).then((all) => {
    if (!all.length || all.some((a) => !reach.allowed(a.address))) throw new ToolSays(all.length ? NOT_PUBLIC : "There is no site at this address.");
    if (options.all) done(null, all);
    else done(null, all[0].address, all[0].family);
  }).catch((e: Error) => done(e as NodeJS.ErrnoException, "", 0));
};

function get(u: URL, reach: Reach, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((done, failed) => {
    const how = u.protocol === "https:" ? secure : plain;
    // agent: false, so no connection is kept and no other setting of this computer comes into it.
    const req = how(u, { method: "GET", agent: false, lookup: finder(reach), signal, headers: {
      "User-Agent": "Mozilla/5.0 (compatible; RingkeeperAgents/0.1)", Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,application/pdf;q=0.8,*/*;q=0.5", "Accept-Language": "en,*;q=0.5", "Accept-Encoding": "gzip, br, deflate",
    } }, done);
    req.on("error", failed).end();
  });
}

/** Everything, or the beginning if it is too much. Counted after unpacking, so a small file can't turn into a huge one. */
async function body(res: IncomingMessage, most = MAX_BYTES): Promise<{ bytes: Buffer; cut: boolean }> {
  const how = (res.headers["content-encoding"] ?? "").trim().toLowerCase();
  const unpack = how === "gzip" || how === "x-gzip" ? createGunzip() : how === "br" ? createBrotliDecompress() : how === "deflate" ? createInflate() : null;
  if (!unpack && how && how !== "identity") throw new ToolSays("The page came in a form that can't be read.");
  if (unpack) res.on("error", (e) => unpack.destroy(e)).pipe(unpack);
  const parts: Buffer[] = [];
  let size = 0;
  try {
    for await (const p of (unpack ?? res) as AsyncIterable<Buffer>) {
      parts.push(p);
      if ((size += p.length) > most) return { bytes: Buffer.concat(parts).subarray(0, most), cut: true };
    }
  } finally {
    res.destroy();
    unpack?.destroy();
  }
  return { bytes: Buffer.concat(parts), cut: false };
}

const WESTERN = "\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178";

function words(bytes: Buffer, type: string): string {
  const named = /charset\s*=\s*["']?([\w-]+)/i;
  const charset = named.exec(type)?.[1] ?? named.exec(bytes.subarray(0, 2_048).toString("latin1"))?.[1] ?? "utf-8";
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

async function wishesOf(site: string, reach: Reach, signal: AbortSignal): Promise<string | null> {
  const was = wishes.get(site);
  if (was && was.until > Date.now()) return was.text;
  let u = check(`${site}/robots.txt`, reach), text: string | null = null;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const res = await get(u, reach, signal), status = res.statusCode ?? 0;
    if (status === 200) {
      text = (await body(res, 500_000)).bytes.toString("utf8");
      break;
    }
    res.destroy();
    // A site that has a problem didn't say yes.
    if (status >= 500) throw new ToolSays(`The site had a problem (${status}). Try later, or use another source.`);
    if (status < 300 || status >= 400 || !res.headers.location) break;
    u = check(new URL(res.headers.location, u).href, reach);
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
}

/** `named`: the user gave this address, so it is opened as a browser would. */
export async function openPage(address: string, signal: AbortSignal, reach: Reach = INTERNET, named = false): Promise<Opened & { hops: string[] }> {
  const enough = AbortSignal.any([signal, AbortSignal.timeout(PAGE_MS)]);
  const hops: string[] = [];
  let u = check(address, reach);
  try {
    for (;;) {
      if (!named) {
        const wish = await wishesOf(u.origin, reach, enough);
        if (wish && !allows(wish, u.href)) throw new ToolSays("The site asks programs not to read this page (robots.txt). Use another source, and don't try to get around it.");
      }
      hops.push(u.href);
      const res = await get(u, reach, enough);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        if (hops.length > MAX_HOPS) throw new ToolSays("This address keeps sending on to others, so it wasn't opened.");
        // Checked like the first one, each time.
        u = check(new URL(res.headers.location, u).href, reach);
        continue;
      }
      if (status !== 200) {
        res.destroy();
        throw new ToolSays(status === 404 || status === 410 ? "There is no page at this address."
          : [401, 402, 403, 407, 429, 451, 999].includes(status) ? `The site doesn't let this page be read here (${status}). Use another source, and don't try to get around it.`
          : `The site had a problem (${status}). Try later, or use another source.`);
      }
      const type = (res.headers["content-type"] ?? "").toLowerCase();
      const kind = type.split(";")[0].trim();
      const html = kind === "text/html" || kind === "application/xhtml+xml";
      if (kind === "application/pdf") {
        const { bytes, cut } = await body(res, MAX_PDF);
        if (cut) throw new ToolSays("This PDF is too big to read here. Use another source.");
        return { url: u.href, ...(await readPdf(bytes, signal)), links: [], hops };
      }
      if (!html && kind && !kind.startsWith("text/") && !/^application\/(?:[\w.-]+\+)?(?:json|xml)$/.test(kind)) {
        res.destroy();
        throw new ToolSays("This is neither a page with text nor a PDF. Pictures and other files can't be read here.");
      }
      const { bytes, cut } = await body(res);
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
const inText = (v: unknown) => (JSON.stringify(v) ?? "").match(/https?:\/\/[^\s"'<>\\]+/g)?.flatMap((l) => {
  // In a sentence, or in brackets as [name](address).
  const bare = l.replace(/[.,;:!?)\]}*]+$/, "");
  return [sameWay(l), sameWay(bare), sameWay(bare.split(")")[0])];
}) ?? [];

export const OPEN = "open_page";

/** The web for one step of one job. A member may open any public page. A reviewer may open the links of the results it
 * checks, and nothing else. */
export class Web {
  readonly tool: Tool;
  /** What was read in this step, and when. */
  private readonly read = new Map<string, string>();
  /** The sources of finished results: someone in this work read them. */
  private readonly before: Set<string>;
  private readonly known: Set<string>;
  /** Addresses in the user's own request. */
  private readonly named: Set<string>;
  private readonly pages = new Map<string, Opened>();

  constructor(job: Job, reach: Reach = INTERNET) {
    const review = job.kind === "review";
    const links = (job.check ?? []).flatMap((c) => c.sources.map((s) => sameWay(s.url)).filter(Boolean));
    this.before = new Set([...job.done, ...job.results.flatMap((r) => r.items), ...(job.fix ?? [])].flatMap((i) => i.sources.map((s) => sameWay(s.url)).filter(Boolean)));
    this.known = review ? new Set(links) : new Set([...this.before, ...inText([job.goal, job.event, job.instructions, job.title, job.member, job.skills, job.rules, job.fix, job.reads, job.done, job.results])]);
    this.named = new Set(inText(job.goal));
    this.tool = {
      name: OPEN, web: review ? "links" : "any",
      about: `Opens a public web page or PDF and returns its text with the links on it.${review ? " Only the links of the results you check can be opened." : ""} It only reads: it can't sign in, fill in a form or press a button. A long page comes in parts.`,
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
    if (url.length > MAX_OWN || query.length > MAX_OWN_QUERY) throw new ToolSays("This address is too long. Long ones are opened only if they stand in your job or on a page you opened. Open a shorter one, such as the site's front page, and go on from there.");
  }

  private async open(url: string, signal: AbortSignal, reach: Reach): Promise<Opened> {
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

  /** When a source was read: now, at the time it says, or never. Only a page somebody opened can back up a point. */
  readAt(url: string, says: string): string | null {
    const u = sameWay(url);
    return this.read.get(u) ?? (this.before.has(u) ? says : null);
  }
}

/** Whether this job reads the web. A reviewer does when the one who made the results did. */
export const readsWeb = (job: Job) => !!job.tools?.includes(WEB);
