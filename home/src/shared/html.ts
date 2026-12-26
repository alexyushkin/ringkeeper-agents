// Turns a web page into plain text for an AI, with its links. It goes through the page once from start to end and runs
// nothing in it.
const SKIP = new Set(["script", "style", "noscript", "template", "svg", "math", "iframe", "object", "canvas", "audio", "video", "textarea", "select"]);
/** What is inside them is text up to their own end, whatever it looks like. */
const RAW = new Set(["script", "style", "textarea", "title", "iframe", "noscript"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const BLOCK = new Set(["address", "article", "aside", "blockquote", "body", "br", "dd", "details", "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "header", "hr", "legend", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "tr", "ul"]);

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d", hellip: "\u2026",
  bull: "\u2022", middot: "\u00b7", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", deg: "\u00b0", euro: "\u20ac", pound: "\u00a3", yen: "\u00a5", cent: "\u00a2", sect: "\u00a7", times: "\u00d7", divide: "\u00f7",
  plusmn: "\u00b1", frac12: "\u00bd", frac14: "\u00bc", frac34: "\u00be", sup2: "\u00b2", sup3: "\u00b3", laquo: "\u00ab", raquo: "\u00bb", shy: "", zwnj: "", szlig: "\u00df",
  auml: "\u00e4", ouml: "\u00f6", uuml: "\u00fc", Auml: "\u00c4", Ouml: "\u00d6", Uuml: "\u00dc", eacute: "\u00e9", egrave: "\u00e8", ecirc: "\u00ea", aacute: "\u00e1", agrave: "\u00e0", acirc: "\u00e2",
  iacute: "\u00ed", oacute: "\u00f3", ocirc: "\u00f4", uacute: "\u00fa", ntilde: "\u00f1", ccedil: "\u00e7", aring: "\u00e5", oslash: "\u00f8", aelig: "\u00e6", Eacute: "\u00c9",
};

export const decode = (s: string) => s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,10}));?/g, (all, dec?: string, hex?: string, name?: string) => {
  if (name) return Object.hasOwn(NAMED, name) ? NAMED[name] : all;
  const n = dec ? Number(dec) : parseInt(hex!, 16);
  return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : "";
});

const attribute = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`[\\s"'/]${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? "") : undefined;
};
/** Not shown to a person, so an AI doesn't get it either. A style sheet can hide more than this sees. */
const hidden = (tag: string) => /\shidden(?=[\s=>/]|$)/i.test(tag) || /^true$/i.test(attribute(tag, "aria-hidden") ?? "") || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attribute(tag, "style") ?? "");

/** The end of a tag: the first > that isn't inside quotes. */
function tagEnd(html: string, from: number): number {
  let quote = "";
  // Nobody writes a longer one, and a quote that is never closed shouldn't swallow the page.
  for (let i = from, most = Math.min(html.length, from + 20_000); i < most; i++) {
    const c = html[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === ">") return i;
    else if ((c === '"' || c === "'") && /=\s*$/.test(html.slice(Math.max(from, i - 5), i))) quote = c;
  }
  return html.indexOf(">", from);
}

export interface Page {
  title: string;
  text: string;
  /** Full addresses, as they stand in the text. */
  links: string[];
  /** The day it says it is from, in what it tells programs. Most say none. */
  date?: string;
}

/** What a page calls the day it was changed last, and the day it came out. */
const CHANGED_ON = ["article:modified_time", "og:updated_time", "last-modified", "datemodified", "dcterms.modified"];
const OUT_ON = ["article:published_time", "datepublished", "date", "dc.date", "dcterms.created", "pubdate", "publishdate"];

/** A day written so that it can't be misread, and not one that is still to come. */
export function dayOf(v: string | undefined): string | undefined {
  const at = /^\d{4}-\d{2}-\d{2}/.test(v?.trim() ?? "") ? Date.parse(v!.trim()) : NaN;
  return at > Date.UTC(1995, 0) && at < Date.now() + 24 * 60 * 60_000 ? new Date(at).toISOString() : undefined;
}

export function readHtml(html: string, address: string): Page {
  let title = "";
  /** In pieces, with the last character by itself: looking at the end of one long text again and again takes for ever. */
  const out: string[] = [];
  let last = "";
  const add = (s: string) => {
    if (!s) return;
    out.push(s);
    last = s.at(-1)!;
  };
  let base = address;
  const links = new Set<string>();
  const days = new Map<string, string>();
  const day = (name: string, v: string | undefined) => {
    const d = dayOf(v), key = name.toLowerCase();
    if (d && !days.has(key)) days.set(key, d);
  };
  /** What is being left out: up to the end of this element, which can hold others of its kind. */
  let skip: { name: string; deep: number } | null = null;
  let open: { url: string; at: number } | null = null;
  const line = () => {
    if (last && last !== "\n") add("\n");
  };
  const say = (raw: string) => {
    if (skip) return;
    const s = decode(raw.replace(/[\s\u200b]+/g, " "));
    if (s.trim()) add(!last || /[\s([]/.test(last) ? s.trimStart() : s);
    else if (s && /\S/.test(last)) add(" ");
  };
  const closeLink = () => {
    if (!open) return;
    const words = out.splice(open.at).join("").trim();
    if (words) {
      add(`[${words.replace(/\s+/g, " ")}](${open.url})`);
      links.add(open.url);
    } else last = out.at(-1)?.at(-1) ?? "";
    open = null;
  };
  let i = 0;
  while (i < html.length) {
    const at = html.indexOf("<", i);
    if (at < 0) {
      say(html.slice(i));
      break;
    }
    if (at > i) say(html.slice(i, at));
    if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(at, at + 60));
    if (!m) {
      const other = html[at + 1] === "!" || html[at + 1] === "?" || html[at + 1] === "/";
      if (!other) say("<");
      i = other ? html.indexOf(">", at) + 1 || html.length : at + 1;
      continue;
    }
    const end = tagEnd(html, at + m[0].length);
    if (end < 0) break;
    const tag = html.slice(at, end + 1);
    const name = m[2].toLowerCase();
    const closing = !!m[1];
    i = end + 1;
    if (skip) {
      if (name === skip.name && !tag.endsWith("/>")) skip.deep += closing ? -1 : 1;
      if (!skip.deep) skip = null;
      continue;
    }
    if (!closing && RAW.has(name)) {
      const ends = new RegExp(`</${name}`, "gi");
      ends.lastIndex = i;
      const stop = ends.exec(html)?.index ?? -1;
      const inside = html.slice(i, stop < 0 ? html.length : stop);
      if (name === "script" && /ld\+json/i.test(attribute(tag, "type") ?? "")) for (const [, what, v] of inside.slice(0, 200_000).matchAll(/"(dateModified|datePublished)"\s*:\s*"([^"]{10,40})"/g)) day(what, v);
      if (name === "title") title ||= decode(inside).replace(/\s+/g, " ").trim().slice(0, 300);
      i = stop < 0 ? html.length : html.indexOf(">", stop) + 1 || html.length;
      continue;
    }
    if (!closing && !VOID.has(name) && !tag.endsWith("/>") && (SKIP.has(name) || (name !== "body" && name !== "html" && hidden(tag)))) {
      skip = { name, deep: 1 };
      continue;
    }
    if (name === "meta") {
      day(attribute(tag, "property") ?? attribute(tag, "name") ?? attribute(tag, "itemprop") ?? attribute(tag, "http-equiv") ?? "", attribute(tag, "content"));
    } else if (name === "base" && !closing) {
      base = whole(attribute(tag, "href"), address) ?? address;
    } else if (name === "a") {
      closeLink();
      const url = closing ? undefined : whole(attribute(tag, "href"), base);
      if (!closing && /\S/.test(last)) add(" ");
      if (url) {
        open = { url, at: out.length };
      }
    } else if (name === "img" && !closing) {
      const alt = attribute(tag, "alt")?.trim();
      if (alt) say(` (picture: ${alt.slice(0, 200)}) `);
    } else if (/^h[1-6]$/.test(name)) {
      closeLink();
      line();
      if (!closing) add(`\n${"#".repeat(Number(name[1]))} `);
    } else if (name === "li") {
      if (!open) line();
      if (!closing && !open) add("- ");
    } else if (name === "td" || name === "th") {
      if (closing) add(" | ");
    } else if (BLOCK.has(name)) {
      // A link can hold whole blocks. Its words stay on one line.
      if (open) say(" ");
      else line();
    }
  }
  closeLink();
  const text = out.join("").replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const date = [...CHANGED_ON, ...OUT_ON].map((n) => days.get(n)).find(Boolean);
  return { title, text, links: [...links], ...(date ? { date } : {}) };
}

/** A web address as the page means it, or nothing if it is something else. */
function whole(href: string | undefined, base: string): string | undefined {
  if (!href || href.length > 2_000 || href.trim().startsWith("#")) return undefined;
  try {
    const u = new URL(href.trim(), base);
    u.hash = "";
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}
