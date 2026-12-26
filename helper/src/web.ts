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
import { NOT_PUBLIC, Pages, openPage as openAny } from "../../home/src/shared/pages.ts";
import type { Way } from "../../home/src/shared/pages.ts";
import type { Job } from "../../home/src/shared/types.ts";
import { readPdf } from "./pdf.ts";
import { ToolSays } from "./tools.ts";

const MAX_BYTES = 5_000_000;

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
async function body(res: IncomingMessage, most: number): Promise<{ bytes: Buffer; cut: boolean }> {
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

/** The internet from this computer. */
const way = (reach: Reach): Way => ({
  allowed: reach.allowed, ports: reach.ports, most: MAX_BYTES, pdf: (bytes, signal) => readPdf(Buffer.from(bytes), signal),
  async get(u, signal) {
    const res = await get(u, reach, signal);
    return { status: res.statusCode ?? 0, header: (n) => String(res.headers[n] ?? "") || null, body: (most) => body(res, most), drop: () => void res.destroy() };
  },
});

export const openPage = (address: string, signal: AbortSignal, reach: Reach = INTERNET, named = false) => openAny(address, signal, way(reach), named);

/** The web for one step of one job, from this computer. */
export class Web extends Pages {
  constructor(job: Job, reach: Reach = INTERNET) {
    super(job, way(reach));
  }
}

export { OPEN, readsWeb, sameWay } from "../../home/src/shared/pages.ts";
