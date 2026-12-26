// The text of a Word or Excel file, read on the user's own device. The file itself never leaves it.
// Both are ZIP files with XML inside: https://learn.microsoft.com/en-us/openxml/spec. Nothing in them is ever run, macros
// neither, and nothing they link to is opened. What is hidden in a sheet is left out, because the user may not know it is there.

const MOST_FILE = 20_000_000;
/** One part, unpacked. A file made to fill the memory stops here. */
const MOST_PART = 80_000_000;
const DAMAGED = "This file is damaged, or it isn't a Word or Excel file.";

/** @param {Uint8Array} b @param {number} at */
const u16 = (b, at) => b[at] | (b[at + 1] << 8);
/** @param {Uint8Array} b @param {number} at */
const u32 = (b, at) => (u16(b, at) | (u16(b, at + 2) << 16)) >>> 0;

/** The parts of a ZIP file by name, unpacked only when asked for. @param {Uint8Array} b */
function unzip(b) {
  let end = b.length - 22;
  while (end >= 0 && end > b.length - 65_600 && u32(b, end) !== 0x06054b50) end--;
  if (end < 0 || u32(b, end) !== 0x06054b50) throw new Error(DAMAGED);
  /** @type {Map<string, { how: number, from: number, size: number }>} */
  const parts = new Map();
  for (let i = 0, at = u32(b, end + 16); i < u16(b, end + 10) && at + 46 <= b.length && u32(b, at) === 0x02014b50; i++) {
    const name = u16(b, at + 28);
    parts.set(new TextDecoder().decode(b.subarray(at + 46, at + 46 + name)), { how: u16(b, at + 10), size: u32(b, at + 20), from: u32(b, at + 42) });
    at += 46 + name + u16(b, at + 30) + u16(b, at + 32);
  }
  /** Empty when there is no such part. @param {string} name */
  return async (name) => {
    const p = parts.get(name);
    if (!p) return "";
    if (p.from + 30 > b.length || u32(b, p.from) !== 0x04034b50) throw new Error(DAMAGED);
    const from = p.from + 30 + u16(b, p.from + 26) + u16(b, p.from + 28), packed = b.slice(from, from + p.size);
    if (p.how === 0) return new TextDecoder().decode(packed);
    if (p.how !== 8) throw new Error(DAMAGED);
    const read = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), words = new TextDecoder();
    let text = "", size = 0;
    for (;;) {
      const { done, value } = await read.read().catch(() => { throw new Error(DAMAGED); });
      if (done) return text + words.decode();
      size += value.length;
      if (size > MOST_PART) {
        read.cancel().catch(() => {});
        throw new Error("This file holds too much to read here. Save only the part the team needs.");
      }
      text += words.decode(value, { stream: true });
    }
  };
}

/** @type {Record<string, string>} */
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** @param {string} s */
const plain = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex, dec, name) => {
  if (name) return NAMED[name.toLowerCase()];
  const n = hex ? parseInt(hex, 16) : Number(dec);
  return n <= 0x10ffff ? String.fromCodePoint(n) : all;
});

/** Goes through XML piece by piece. Names come without their prefix. Nothing is looked up or filled in.
 * @param {string} xml
 * @param {(name: string, at: (name: string) => string) => void} open
 * @param {(name: string) => void} close
 * @param {(text: string) => void} words */
function walk(xml, open, close, words) {
  const piece = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|([^<]+)/g;
  for (const m of xml.matchAll(piece)) {
    if (m[6] !== undefined) words(plain(m[6]));
    else if (m[5] !== undefined) words(m[5]);
    else if (m[2]) {
      const name = m[2].slice(m[2].indexOf(":") + 1);
      if (m[1]) close(name);
      else {
        open(name, (a) => plain(new RegExp(`\\s(?:[\\w.-]+:)?${a}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(m[3])?.slice(1).find((x) => x !== undefined) ?? ""));
        if (m[4]) close(name);
      }
    }
  }
}

/** Spaces at the ends and signs nobody sees are left out. @param {string} s */
const tidy = (s) => s.replace(/[\0-\x08\x0b-\x1f]/g, " ").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();

/** @param {(name: string) => Promise<string>} part @param {number} most */
async function word(part, most) {
  /** @type {Map<string, number>} */
  const heads = new Map();
  const lists = new Set();
  let style = "";
  walk(await part("word/styles.xml"), (name, at) => {
    if (name === "style") style = at("styleId");
    else if (name === "name") {
      const level = /^heading (\d)$/i.exec(at("val"));
      if (level && style) heads.set(style, Number(level[1]));
    } else if (name === "numPr" && !heads.has(style)) lists.add(style);
  }, () => {}, () => {});
  /** @param {string} xml */
  const read = (xml) => {
    // Each cell of a table is written apart, then its row is put together.
    const outs = [""], rows = /** @type {string[][]} */ ([]);
    let skip = 0, about = 0, texts = 0, long = 0, bullet = false;
    /** @param {string} s */
    const add = (s) => {
      if (long > most) return;
      outs[outs.length - 1] += s;
      long += s.length;
    };
    walk(xml, (name, at) => {
      // The same once more, for older programs.
      if (name === "Fallback") skip++;
      if (skip) return;
      if (name === "pPr") about++;
      else if (name === "t") texts++;
      else if (about) {
        if (name === "pStyle" && heads.has(at("val"))) add(`${"#".repeat(Math.min(6, heads.get(at("val")) ?? 1))} `);
        else if (name === "pStyle") bullet = lists.has(at("val"));
        else if (name === "numPr") bullet = true;
      } else if (name === "tab") add("\t");
      else if (name === "br" || name === "cr") add("\n");
      else if (name === "noBreakHyphen") add("-");
      else if (name === "tr") rows.push([]);
      else if (name === "tc" && rows.length) outs.push("");
    }, (name) => {
      if (name === "Fallback") skip--;
      if (skip) return;
      if (name === "pPr") {
        about--;
        if (bullet) add("- ");
        bullet = false;
      }
      else if (name === "t") texts--;
      else if (name === "p") add("\n");
      else if (name === "tc" && rows.length && outs.length > 1) rows.at(-1)?.push((outs.pop() ?? "").trim().replace(/\s*\n\s*/g, " / "));
      else if (name === "tr") add(`${rows.pop()?.join(" | ") ?? ""}\n`);
    }, (s) => {
      if (texts > 0 && !skip) add(s);
    });
    return tidy(outs.join("\n"));
  };
  const text = read(await part("word/document.xml")), notes = read(await part("word/footnotes.xml"));
  return notes ? `${text}\n\nFootnotes:\n${notes}` : text;
}

/** Which ways of showing a number mean a day or a time: https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.numberingformat.
 * @param {number} id @param {string} code */
const isDay = (id, code) => (code ? /[ymdhs]/i.test(code.replace(/"[^"]*"|\\.|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, "")) : (id >= 14 && id <= 22) || (id >= 45 && id <= 47));

/** @param {number} n @param {boolean} from1904 */
function dayOf(n, from1904) {
  // Excel counts a February 29, 1900 that never was.
  const days = from1904 ? n + 1462 : n < 60 ? n + 1 : n;
  const d = new Date(Math.round((days - 25_569) * 86_400) * 1000);
  if (Number.isNaN(d.getTime())) return String(n);
  const [day, time] = d.toISOString().split("T"), clock = time.slice(0, 8).replace(/:00$/, "");
  return n < 1 ? clock : clock === "00:00" ? day : `${day} ${clock}`;
}

/** "BC12" is column 54. @param {string} at */
const column = (at) => [...(/^[A-Z]+/.exec(at)?.[0] ?? "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** @param {(name: string) => Promise<string>} part @param {number} most */
async function excel(part, most) {
  const strings = /** @type {string[]} */ ([]), codes = new Map(), shown = /** @type {("" | "day" | "%")[]} */ ([]);
  let one = "", on = false, sound = 0;
  walk(await part("xl/sharedStrings.xml"), (name) => {
    if (name === "si") one = "";
    else if (name === "rPh") sound++;
    else if (name === "t") on = !sound;
  }, (name) => {
    if (name === "si") strings.push(one);
    else if (name === "rPh") sound--;
    else if (name === "t") on = false;
  }, (s) => { if (on) one += s; });
  let cells = false;
  walk(await part("xl/styles.xml"), (name, at) => {
    if (name === "numFmt") codes.set(Number(at("numFmtId")), at("formatCode"));
    else if (name === "cellXfs") cells = true;
    else if (name === "xf" && cells) {
      const id = Number(at("numFmtId")), code = codes.get(id) ?? "";
      shown.push(isDay(id, code) ? "day" : id === 9 || id === 10 || /%/.test(code) ? "%" : "");
    }
  }, (name) => { if (name === "cellXfs") cells = false; }, () => {});
  const where = new Map(), sheets = /** @type {{ name: string, id: string }[]} */ ([]);
  let from1904 = false, hidden = false;
  walk(await part("xl/_rels/workbook.xml.rels"), (name, at) => { if (name === "Relationship") where.set(at("Id"), at("Target")); }, () => {}, () => {});
  walk(await part("xl/workbook.xml"), (name, at) => {
    if (name === "workbookPr") from1904 = /^(1|true)$/.test(at("date1904"));
    else if (name === "sheet") {
      if (/hidden/i.test(at("state"))) hidden = true;
      else sheets.push({ name: at("name"), id: at("id") });
    }
  }, () => {}, () => {});

  const outs = /** @type {string[]} */ ([]);
  let long = 0;
  for (const s of sheets) {
    if (long > most) break;
    const to = String(where.get(s.id) ?? ""), xml = to ? await part(to.startsWith("/") ? to.slice(1) : `xl/${to}`) : "";
    const gone = /** @type {[number, number][]} */ ([]), lines = /** @type {string[]} */ ([]);
    let row = /** @type {string[]} */ ([]), away = false, col = -1, type = "", style = 0, value = "", reads = false, phonetic = 0;
    walk(xml, (name, at) => {
      if (name === "col" && /^(1|true)$/.test(at("hidden"))) gone.push([Number(at("min")) - 1, Number(at("max")) - 1]);
      else if (name === "row") {
        row = [];
        col = -1;
        away = /^(1|true)$/.test(at("hidden"));
      } else if (name === "c") {
        const r = at("r");
        col = r ? column(r) : col + 1;
        type = at("t");
        style = Number(at("s") || 0);
        value = "";
      } else if (name === "rPh") phonetic++;
      else if (name === "v" || name === "t") reads = !phonetic;
    }, (name) => {
      if (name === "v" || name === "t") reads = false;
      else if (name === "rPh") phonetic--;
      else if (name === "c" && value !== "" && col >= 0 && col < 16_384) {
        if (away || gone.some(([a, b]) => col >= a && col <= b)) hidden = true;
        else {
          const n = Number(value), number = (type === "" || type === "n") && Number.isFinite(n);
          const kind = number ? shown[style] : "";
          row[col] = type === "s" ? (strings[Number(value)] ?? "") : type === "b" ? (value === "1" ? "TRUE" : "FALSE")
            : kind === "day" ? dayOf(n, from1904) : kind === "%" ? `${Number((n * 100).toPrecision(12))}%` : number ? String(Number(n.toPrecision(15))) : value;
        }
      } else if (name === "row" && long <= most) {
        // In a cell a new line or a tab would look like the next one.
        const line = Array.from(row, (c) => (c ?? "").replace(/_x([0-9A-F]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\s+/g, " ").trim()).join("\t").trimEnd();
        if (line.trim()) {
          lines.push(line);
          long += line.length + 1;
        }
      }
    }, (t) => { if (reads) value += t; });
    if (lines.length) outs.push(`[Sheet ${s.name}]\n${lines.join("\n")}`);
  }
  if (outs.length && hidden) outs.push("[Hidden sheets, rows and columns are left out]");
  return outs.map((o) => o.replace(/[\0-\x08\x0b-\x1f]/g, " ")).join("\n\n");
}

/** Whether this reads such a file, by its name. @param {string} name */
export const isOffice = (name) => /\.(docx?|docm|xlsx?|xlsm)$/i.test(name);

/** The text of the file, at most a little more than `most`: whoever asks says that it is too long.
 * @param {Uint8Array} bytes @param {number} most */
export async function officeText(bytes, most) {
  if (bytes.length > MOST_FILE) throw new Error("This file is too big. At most 20 MB work.");
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error("This file has a password, or it is of the older kind (.doc or .xls). Open it in Word or Excel and save it without a password as .docx or .xlsx.");
  const part = unzip(bytes), isWord = !!(await part("word/document.xml"));
  if (!isWord && !(await part("xl/workbook.xml"))) throw new Error(DAMAGED);
  const text = await (isWord ? word : excel)(part, most);
  if (!text) throw new Error(isWord ? "There is no text in this Word file. If it only holds pictures, add those as pictures." : "There is nothing in this Excel file that isn't hidden.");
  return text;
}
