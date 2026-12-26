// The rules for the values of a list, by code alone: when two mean the same thing, and which one counts.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cleaned, csv, fitting, noValue, readListPlan, weigh } from "../src/shared/rows.ts";
import type { Cell } from "../src/shared/rows.ts";
import { readHtml } from "../src/shared/html.ts";

describe("values are cleaned to compare them", () => {
  const same = (kind: Parameters<typeof cleaned>[0], country: string, ...all: string[]) => {
    const [first, ...rest] = all.map((v) => cleaned(kind, v, country));
    assert.ok(first, all[0]);
    for (const [i, r] of rest.entries()) assert.equal(r, first, all[i + 1]);
  };

  test("a website is its domain", () => {
    same("website", "US", "https://www.golden-flour.example/about?x=1", "golden-flour.example", "http://GOLDEN-FLOUR.example/", "www.golden-flour.example");
    assert.notEqual(cleaned("website", "golden-flour.example", "US"), cleaned("website", "shop.golden-flour.example", "US"));
  });

  test("a page on a social network or in a directory is nobody's website", () => {
    for (const v of ["https://www.facebook.com/goldenflour", "instagram.com/goldenflour", "https://linkedin.com/company/x", "yelp.com/biz/x", "https://www.yelp.co.uk/biz/x", "https://www.europages.co.uk/GOLDEN-FLOUR/1.html", "info@golden-flour.example", "none", ""]) assert.equal(cleaned("website", v, "US"), "", v);
  });

  test("a phone number is its digits with the country's code", () => {
    same("phone", "US", "(555) 010-2030", "+1 555 010 2030", "1-555-010-2030", "555.010.2030 ext. 12");
    same("phone", "DE", "030 1234567", "+49 30 1234567", "0049 30 1234567", "+49 (0)30 1234567");
    same("phone", "GB", "020 7946 0000", "+44 (0)20 7946 0000", "0044 (0) 20 7946 0000");
    assert.equal(cleaned("phone", "12", "US"), "");
  });

  test("a name goes without capitals, spaces and what kind of company it is", () => {
    same("name", "US", "Golden Flour, Inc.", "golden  flour", "GOLDEN FLOUR LLC", "Golden Flour Co., Inc");
    same("name", "US", "Bread & Co Mill", "Bread and Co Mill");
    assert.notEqual(cleaned("name", "Golden Flour", "US"), cleaned("name", "Golden Flower", "US"));
  });

  test("words for not knowing are no value", () => {
    for (const v of ["", " ", "Unknown", "n/a", "not found", "-", "?"]) assert.ok(noValue(v), v);
    for (const v of ["0", "No", "Nantes"]) assert.ok(!noValue(v), v);
  });
});

describe("which value counts", () => {
  const A = "https://a.example/", B = "https://b.example/";
  const cell = (more: Partial<Cell>): Cell => ({ text: "x", mark: "source", url: A, readAt: "2027-01-04T09:00:00.000Z", ...more });
  const rule = (now: Partial<Cell> | null, came: Partial<Cell>, equal = false) => weigh(now ? cell(now) : undefined, cell(came), equal);

  test("newer from a source replaces older, and never the other way round", () => {
    assert.equal(rule(null, {}), "take");
    assert.equal(rule({}, { url: B, date: "2027-02-01T00:00:00.000Z" }), "take");
    assert.equal(rule({ date: "2026-12-01T00:00:00.000Z" }, { url: B, date: "2026-11-01T00:00:00.000Z" }), "beside", "older");
    assert.equal(rule({}, { url: B }), "beside", "no date");
    assert.equal(rule({}, { url: B, date: "2026-11-01T00:00:00.000Z" }), "beside", "older than the day the first was read");
    assert.equal(rule({}, { readAt: "2027-01-05T09:00:00.000Z" }), "take", "the same page, read again later");
    assert.equal(rule({}, {}), "beside", "the same page at the same time");
    assert.equal(rule({ readAt: undefined }, { url: B, date: "2009-01-01T00:00:00.000Z" }), "beside", "nobody knows when the first one was read");
  });

  test("an assumed one never takes the place of one from a source", () => {
    assert.equal(rule({ mark: "assumed", url: undefined }, { url: B }), "take");
    assert.equal(rule({}, { mark: "assumed", url: undefined }), "leave");
    assert.equal(rule({ mark: "assumed" }, { mark: "assumed" }), "leave");
  });

  test("nothing takes the place of what the user checked", () => {
    const late = { url: B, date: "2028-01-01T00:00:00.000Z" };
    assert.equal(rule({ mark: "you" }, late), "beside");
    assert.equal(rule({ mark: "you" }, late, true), "leave");
    assert.equal(rule({ mark: "you" }, { mark: "assumed" }), "leave");
  });

  test("the same again changes nothing", () => {
    assert.equal(rule({}, {}, true), "leave");
    assert.equal(rule({}, { url: B }, true), "leave");
    assert.equal(rule({ mark: "assumed" }, {}, true), "again");
  });
});

test("a job hears of the rows its words are about", () => {
  const row = (name: string, town: string) => ({ cells: { 1: { text: name, mark: "source" as const }, 2: { text: town, mark: "source" as const } } });
  const rows = [row("Golden Flour", "Salem"), row("Hill Mill", "Dover"), row("Old Mill", "")];
  const names = (words: string) => fitting(rows, [1, 2], words).map((r) => r.cells[1].text);
  assert.deepEqual(names("Find millers in Salem"), ["Golden Flour", "Old Mill"], "where the town isn't known, it stays");
  assert.deepEqual(names("Find more millers"), ["Golden Flour", "Hill Mill", "Old Mill"]);
});

test("a table for other programs can't hold a formula", () => {
  assert.equal(csv([["Name", "Phone"], ["=1+1", "+1 555 010 2030"], ['A "good", mill', "-5"]]), '\ufeffName,Phone\r\n\'=1+1,+1 555 010 2030\r\n"A ""good"", mill",-5\r\n');
});

test("a proposed list is read with care", () => {
  assert.deepEqual(readListPlan({ name: " Suppliers ", columns: ["Name", "Website"], by: 9, kind: "odd", country: "XX", rows: [1] }), { name: "Suppliers", columns: ["Name", "Website"], by: 0, kind: "other", country: "US", client: false });
  for (const [bad, why] of [[{ name: "S", columns: [] }, /at least one column/], [{ name: "S", columns: ["A", "a"] }, /same name/], [{ name: "", columns: ["A"] }, /name/], [{ name: "S", columns: Array.from({ length: 21 }, (_, i) => `C${i}`) }, /at most 20/]] as const) assert.throws(() => readListPlan(bad), why);
});

test("a page's own day is read from what it tells programs", () => {
  const day = (head: string) => readHtml(`<html><head>${head}</head><body><p>Flour</p></body></html>`, "https://a.example/").date;
  assert.equal(day('<meta property="article:published_time" content="2026-03-01T08:00:00Z"><meta property="article:modified_time" content="2026-05-02T08:00:00Z">'), "2026-05-02T08:00:00.000Z");
  assert.equal(day('<script type="application/ld+json">{"@type":"Article","datePublished":"2026-03-01"}</script>'), "2026-03-01T00:00:00.000Z");
  for (const none of ["", '<meta name="date" content="03/04/2026">', '<meta name="date" content="2999-01-01">', '<script>var x = {"dateModified":"2026-03-01"}</script>']) assert.equal(day(none), undefined, none);
});
