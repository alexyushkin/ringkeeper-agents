// Reading Word and Excel files. The files are made here, piece by piece, the way the two programs write them.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
// @ts-ignore: plain JavaScript for the browser.
import { isOffice, officeText } from "../public/office/office.mjs";

/** A ZIP file, packed or as it is. */
function zip(parts: Record<string, string>, packed = true): Uint8Array {
  const heads: Buffer[] = [], bodies: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(parts)) {
    const raw = Buffer.from(text), data = packed ? deflateRawSync(raw) : raw, n = Buffer.from(name), extra = Buffer.from([1, 2, 0, 0]);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(packed ? 8 : 0, 4);
    common.writeUInt32LE(crc32(raw), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(raw.length, 18);
    common.writeUInt16LE(n.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04"), common, n, extra, data]);
    // Only the part before the data has something extra here, as real ones may.
    local.writeUInt16LE(extra.length, 28);
    const head = Buffer.concat([Buffer.from("PK\x01\x02"), Buffer.from([20, 0]), common, Buffer.alloc(14), n]);
    head.writeUInt32LE(at, 42);
    bodies.push(local);
    heads.push(head);
    at += local.length;
  }
  const dir = Buffer.concat(heads), end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(heads.length, 8);
  end.writeUInt16LE(heads.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...bodies, dir, end]));
}
const read = (parts: Record<string, string>, packed = true): Promise<string> => officeText(zip(parts, packed), 100_000);
const p = (text: string, more = "") => `<w:p>${more}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const doc = (body: string) => ({ "word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>` });

describe("a Word file", () => {
  test("headings, lists, tabs, tables and special characters come out as text", async () => {
    const text = await read({
      ...doc(p("Opening hours", '<w:pPr><w:pStyle w:val="berschrift1"/><w:tabs><w:tab w:val="left" w:pos="1"/></w:tabs></w:pPr>') + p("Bread &amp; rolls &lt;fresh&gt; caf&#233;")
        + p("Monday", "<w:pPr><w:numPr><w:ilvl w:val='0'/></w:numPr></w:pPr>") + p("Tuesday", '<w:pPr><w:pStyle w:val="lst"/></w:pPr>') + "<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t></w:r></w:p>"
        + `<w:tbl><w:tr><w:tc>${p("Item")}</w:tc><w:tc>${p("Price")}</w:tc></w:tr><w:tr><w:tc>${p("Flour")}${p("white")}</w:tc><w:tc>${p("3")}</w:tc></w:tr></w:tbl>`),
      "word/styles.xml": '<w:styles><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="lst"><w:name w:val="List Bullet"/><w:pPr><w:numPr/></w:pPr></w:style></w:styles>',
      "word/footnotes.xml": `<w:footnotes><w:footnote>${p("Closed on holidays.")}</w:footnote></w:footnotes>`,
    });
    assert.equal(text, "# Opening hours\nBread & rolls <fresh> café\n- Monday\n- Tuesday\na\tb\nc\nItem | Price\nFlour / white | 3\n\nFootnotes:\nClosed on holidays.");
  });

  test("what was deleted, what a field is made of, and copies for older programs are left out", async () => {
    const text = await read(doc("<w:p><w:del><w:r><w:delText>old price</w:delText></w:r></w:del><w:r><w:instrText>PAGE secret</w:instrText><w:t>new price</w:t></w:r></w:p>"
      + `<mc:AlternateContent><mc:Choice>${p("Box")}</mc:Choice><mc:Fallback>${p("Box")}</mc:Fallback></mc:AlternateContent>`));
    assert.equal(text, "new price\nBox");
  });

  test("a table in a table, and one that isn't packed", async () => {
    assert.equal(await read(doc(`<w:tbl><w:tr><w:tc><w:tbl><w:tr><w:tc>${p("in")}</w:tc><w:tc>${p("side")}</w:tc></w:tr></w:tbl></w:tc><w:tc>${p("out")}</w:tc></w:tr></w:tbl>`), false), "in | side | out");
  });
});

describe("an Excel file", () => {
  const book = (sheets: string, pr = "") => ({
    "xl/workbook.xml": `<workbook>${pr}<sheets>${sheets}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId2"/></Relationships>',
    "xl/sharedStrings.xml": "<sst><si><t>Item</t></si><si><r><t>Rye </t></r><r><t>bread</t></r><rPh><t>sound</t></rPh></si></sst>",
    "xl/styles.xml": '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="[Red]0.00&quot; days&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="10"/><xf numFmtId="165"/><xf numFmtId="22"/></cellXfs></styleSheet>',
  });
  const one = '<sheet name="Prices &amp; more" sheetId="1" r:id="rId1"/>', two = '<sheet name="Stock" sheetId="2" state="visible" r:id="rId2"/>';

  test("sheets, words, numbers, days and percentages", async () => {
    const text = await read({
      ...book(one + two),
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Note
here</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><f>0.1+0.2</f><v>0.30000000000000004</v></c><c r="C2" s="3"><v>0.125</v></c><c r="D2" t="b"><v>1</v></c><c r="E2" t="e"><v>#N/A</v></c></row><row r="3"/>
        <row r="4"><c r="A4" s="1"><v>46381</v></c><c r="B4" s="2"><v>46381</v></c><c r="C4" s="4"><v>3</v></c><c r="D4" s="5"><v>46381.75</v></c><c r="E4" t="str"><v>a_x000D_b</v></c></row></sheetData></worksheet>`,
      "xl/worksheets/sheet2.xml": '<worksheet><sheetData><row><c><v>7</v></c><c t="s"><v>0</v></c></row></sheetData></worksheet>',
    });
    assert.equal(text, "[Sheet Prices & more]\nItem\t\tNote here\nRye bread\t0.3\t12.5%\tTRUE\t#N/A\n2026-12-25\t2026-12-25\t3\t2026-12-25 18:00\ta b\n\n[Sheet Stock]\n7\tItem");
  });

  test("days count from another year when the file says so", async () => {
    const sheet = '<worksheet><sheetData><row><c r="A1" s="1"><v>44919</v></c></row></sheetData></worksheet>';
    assert.match(await read({ ...book(one, '<workbookPr date1904="1"/>'), "xl/worksheets/sheet1.xml": sheet }), /2026-12-25/);
    assert.match(await read({ ...book(one), "xl/worksheets/sheet1.xml": sheet.replace("44919", "1") }), /1900-01-01/);
  });

  test("hidden sheets, rows and columns are left out, and the text says so", async () => {
    const text = await read({
      ...book(`${one}<sheet name="Wages" sheetId="2" state="veryHidden" r:id="rId2"/>`),
      "xl/worksheets/sheet1.xml": '<worksheet><cols><col min="2" max="3" hidden="1"/></cols><sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>222</v></c><c r="D1"><v>4</v></c></row><row r="2" hidden="1"><c r="A2"><v>333</v></c></row></sheetData></worksheet>',
      "xl/worksheets/sheet2.xml": '<worksheet><sheetData><row><c><v>444</v></c></row></sheetData></worksheet>',
    });
    assert.equal(text, "[Sheet Prices & more]\n1\t\t\t4\n\n[Hidden sheets, rows and columns are left out]");
  });

  test("a very long one stops soon after the limit", async () => {
    const rows = Array.from({ length: 60_000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`).join("");
    const text = await read({ ...book(one), "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${rows}</sheetData></worksheet>` });
    assert.ok(text.length > 100_000 && text.length < 101_000, String(text.length));
  });
});

describe("a file that can't be read", () => {
  test("says what is wrong and what to do", async () => {
    const say = (b: Uint8Array | Promise<string>, like: RegExp) => assert.rejects(async () => (b instanceof Uint8Array ? officeText(b, 100_000) : b), like);
    await say(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, ...Buffer.alloc(100)]), /password, or it is of the older kind/);
    await say(new Uint8Array(Buffer.from("PK\x03\x04 cut off")), /damaged/);
    await say(new Uint8Array(0), /damaged/);
    await say(zip({ "ppt/presentation.xml": "<x/>" }), /damaged, or it isn't a Word or Excel file/);
    await say(read(doc("<w:p/>")), /no text in this Word file/);
    const cut = zip(doc(p("Hello")));
    cut.fill(0xff, 50, 90);
    await say(cut, /damaged/);
  });

  test("one made to fill the memory is stopped", async () => {
    await assert.rejects(read(doc(p("a".repeat(81_000_000)))), /holds too much/);
  });

  test("goes by the name", () => {
    assert.deepEqual(["a.docx", "B.XLSX", "c.doc", "d.xls", "e.xlsm", "f.pdf", "docx", "g.txt"].map((n) => isOffice(n)), [true, true, true, true, true, false, false, false]);
  });
});
