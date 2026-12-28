// The lists of a team: rows its agents found, which stay from one piece of work to the next. An agent brings a row, and code
// alone decides what becomes of it: a new row, news for one that is there, or a question to the user. The rules for that are
// in shared/rows.ts. Everything is stored under its team, and every read names the team: docs/TABLES.md.
import type { Row, Sql, Value } from "./core.ts";
import { Problem } from "./shared/check.ts";
import { COUNTRIES, alike, inside, KEY_KINDS, MAX_ALREADY, MAX_COLUMN, MAX_COLUMNS, MAX_VALUE, cleanName, cleaned, csv, fitting, noValue, weigh } from "./shared/rows.ts";
import type { Cell, KeyKind, ListPlan } from "./shared/rows.ts";
import { hideSecrets } from "./shared/secrets.ts";
import type { FillList, InList, Item, JobList, RowsAnswer, RowsAsk, RowValue } from "./shared/types.ts";

export const LIST_TABLES = [
  // columns: a removed one stays as a number without a name, so its number never comes back. by_column: by which the same
  // thing is known again. client: it can hold the client's own data. A removed list keeps only its number.
  `CREATE TABLE IF NOT EXISTS lists (team_id INTEGER NOT NULL, id INTEGER NOT NULL, name TEXT NOT NULL, columns TEXT NOT NULL, by_column INTEGER NOT NULL, kind TEXT NOT NULL,
    country TEXT NOT NULL, client INTEGER NOT NULL, removed INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, made_at INTEGER NOT NULL, PRIMARY KEY (team_id, id)) WITHOUT ROWID`,
  // cells: the values by column, each with its mark and source. same_key, name_key: cleaned, only to compare them.
  // into_row: the user said it is the same as that one. A removed one keeps only what it is known by, so nobody adds it again.
  `CREATE TABLE IF NOT EXISTS list_rows (team_id INTEGER NOT NULL, list_id INTEGER NOT NULL, id INTEGER NOT NULL, cells TEXT NOT NULL, same_key TEXT NOT NULL, name_key TEXT NOT NULL,
    reviewed INTEGER NOT NULL, into_row INTEGER, removed INTEGER NOT NULL DEFAULT 0, run_id INTEGER, version INTEGER NOT NULL DEFAULT 1, changed_at INTEGER NOT NULL, PRIMARY KEY (team_id, list_id, id)) WITHOUT ROWID`,
  // Values that aren't the row's own. was: an old one. also: another source says this, and the user hasn't said which counts.
  `CREATE TABLE IF NOT EXISTS list_values (team_id INTEGER NOT NULL, list_id INTEGER NOT NULL, row_id INTEGER NOT NULL, n INTEGER NOT NULL, column_id INTEGER NOT NULL, what TEXT NOT NULL,
    cell TEXT NOT NULL, run_id INTEGER, at INTEGER NOT NULL, PRIMARY KEY (team_id, list_id, row_id, n)) WITHOUT ROWID`,
  // Two rows with the same name that may be one thing. answer: empty until the user says "same" or "other".
  `CREATE TABLE IF NOT EXISTS list_pairs (team_id INTEGER NOT NULL, list_id INTEGER NOT NULL, a INTEGER NOT NULL, b INTEGER NOT NULL, answer TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL,
    PRIMARY KEY (team_id, list_id, a, b)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS pairs_open ON list_pairs (team_id, list_id) WHERE answer = ''`,
];

const MAX_LISTS = 10;
export const MAX_LIST_ROWS = 2_000;
/** Old values and other findings kept for one row. */
const MAX_KEPT = 60;
/** With how many others of the same name a new row is compared by the user. */
const MAX_PAIRS = 3;
/** What the page shows at once, and what an agent gets at once. */
export const ROWS_SHOWN = 20;
const ROWS_ASKED = 50;
const ROWS_TEXT = 20_000;

type Sent = Record<string, unknown>;
type Cells = Record<string, Cell>;
interface Column {
  id: number;
  name: string;
  gone?: true;
}
interface List {
  team: number;
  id: number;
  name: string;
  /** Without those that are gone. */
  columns: Column[];
  by: number;
  kind: KeyKind;
  country: string;
  client: boolean;
  version: number;
}

/** What a job that fills a list remembers of it: its columns can get another name meanwhile. */
export interface Filling {
  id: number;
  columns: [id: number, name: string][];
}

/** What became of one result's rows. */
export interface Added {
  list: string;
  /** What became of the result's own row. null: it had none, or the list is full. */
  own: InList | null;
  added: number;
  updated: number;
  /** New rows that may be there already under the same name. */
  asked: number;
  /** Values that differ from what is there, for the user to look at. */
  beside: number;
  /** Not added again, because the user deleted it. */
  gone: number;
  full: boolean;
}

export interface ShownValue {
  n: number;
  column: number;
  what: "was" | "also";
  cell: Cell;
  at: number;
}
export interface ShownRow {
  id: number;
  version: number;
  cells: Cells;
  reviewed: boolean;
  /** The work it came from last. */
  run: number | null;
  changedAt: number;
  values: ShownValue[];
  /** The user is asked whether it is the same as another one. */
  asked: boolean;
}

export interface ListLine {
  id: number;
  name: string;
  columns: Column[];
  by: number;
  kind: KeyKind;
  country: string;
  client: boolean;
  version: number;
  rows: number;
}
export interface ListPage extends ListLine {
  team: { id: number; name: string; client: string };
  countries: string[];
  /** Those that fit what was looked for, the newest first, one page of them. */
  shown: ShownRow[];
  page: number;
  pages: number;
  matching: number;
  counts: Record<Only, number>;
  pairs: Pair[];
}
/** Which rows the user wants to see. */
export type Only = "all" | "new" | "also" | "assumed" | "asked";

/** Two rows that may be the same thing. */
export interface Pair {
  at: number;
  team: { id: number; name: string };
  client: string;
  list: { id: number; name: string };
  a: PairRow;
  b: PairRow;
}
interface PairRow {
  id: number;
  values: { column: string; text: string }[];
}

const CHANGED = "This was changed in the meantime, maybe on another device. Reload the page, then make your change again.";
const like = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
/** For the page, which has no use for the number of the result. */
const shownCell = ({ from: _, ...cell }: Cell): Cell => cell;
const cellsOf = (r: Row) => JSON.parse(String(r.cells)) as Cells;
/** What a row that is gone is known by: which column, what was in it, and the text. */
type Known = [column: number, kind: KeyKind, text: string][];
const knownOf = (r: Row) => (JSON.parse(String(r.cells)) as { known?: Known }).known ?? [];
const has = (c: Cell | undefined): c is Cell => !!c && c.mark !== "unknown" && c.text !== "";

export class Lists {
  private readonly sql: Sql;
  private readonly now: () => number;

  constructor(sql: Sql, now: () => number) {
    this.sql = sql;
    this.now = now;
  }

  // ---------- What a job is given ----------

  all(team: number): List[] {
    return this.sql("SELECT * FROM lists WHERE team_id = ? AND removed = 0 ORDER BY id", team).map(listOf);
  }

  get(team: number, id: unknown): List | undefined {
    const r = this.sql("SELECT * FROM lists WHERE team_id = ? AND id = ? AND removed = 0", team, Number(id))[0];
    return r && listOf(r);
  }

  /** What an agent is told about the lists it may ask. names: also what is in those without the client's data. */
  told(lists: List[], names = false): JobList[] {
    return lists.map((l) => ({ ...(names && !l.client ? { names: this.names(l) } : {}), n: l.id, name: l.name, columns: l.columns.map((c) => c.name), rows: this.count(l), by: nameOf(l, l.by), ...(l.client ? { client: true as const } : {}) }));
  }

  private names(l: List): string[] {
    return this.live(l).toReversed().map((r) => cellsOf(r)[l.columns[0].id]).filter(has).slice(0, MAX_ALREADY).map((c) => c.text.slice(0, 200));
  }

  filling = (l: List): Filling => ({ id: l.id, columns: l.columns.map((c) => [c.id, c.name]) });

  /** For a job that adds rows. words: what the job is about. bare: say nothing of what is there. */
  fill(team: number, f: Filling, words: string, bare: boolean): FillList | undefined {
    const l = this.get(team, f.id);
    if (!l) return undefined;
    const by = f.columns.find(([id]) => id === l.by)?.[1] ?? nameOf(l, l.by);
    const about = { name: l.name, columns: f.columns.map(([, name]) => name), by, already: [] as string[], more: 0 };
    if (bare) return about;
    const live = this.live(l).map((r) => ({ cells: cellsOf(r) }));
    // What the user deleted isn't wanted again, so nobody should look for it.
    const gone = this.sql("SELECT same_key, name_key FROM list_rows WHERE team_id = ? AND list_id = ? AND removed = 1 ORDER BY id DESC LIMIT ?", team, l.id, MAX_ALREADY).map((r) => String(r.same_key || r.name_key));
    const first = l.columns[0].id;
    const known = [...new Set([...fitting(live, l.columns.map((c) => c.id), words).toReversed().map((r) => (has(r.cells[l.by]) ? r.cells[l.by].text : r.cells[first]?.text ?? "")), ...gone])].filter(Boolean);
    const already = known.slice(0, MAX_ALREADY).map((v) => v.slice(0, 200));
    return { ...about, already, more: Math.max(0, live.length + gone.length - already.length) };
  }

  /** An agent's question. The caller has checked that this job may ask this list. */
  ask(l: List, q: Pick<RowsAsk, "where" | "from">): RowsAnswer {
    const wrong = (message: string): RowsAnswer => ({ status: "no", message });
    const where = Array.isArray(q.where) ? q.where.slice(0, 5) : [];
    const wanted: { column: Column; text: string }[] = [];
    for (const w of where) {
      const column = l.columns.find((c) => like(c.name) === like(String(w?.column ?? "")));
      if (!column) return wrong(`This list has no column "${String(w?.column ?? "").slice(0, 60)}". Its columns: ${l.columns.map((c) => c.name).join(", ")}.`);
      wanted.push({ column, text: String(w.has ?? "") });
    }
    const found = this.live(l).filter((r) => {
      const cells = cellsOf(r);
      return wanted.every(({ column, text }) => holds(l, cells[column.id], column.id, text));
    });
    const from = Number.isInteger(q.from) && Number(q.from) > 0 ? Number(q.from) : 1;
    const rows: Record<string, unknown>[] = [];
    let size = 0;
    for (const r of found.slice(from - 1, from - 1 + ROWS_ASKED)) {
      const row = this.forAgent(l, r);
      size += JSON.stringify(row).length;
      if (rows.length && size > ROWS_TEXT) break;
      rows.push(row);
    }
    return { status: "ok", rows, from, of: found.length, more: Math.max(0, found.length - (from - 1) - rows.length) };
  }

  private forAgent(l: List, r: Row): Record<string, unknown> {
    const cells = cellsOf(r), some = l.columns.filter((c) => has(cells[c.id]));
    const names = (mark: Cell["mark"]) => some.filter((c) => cells[c.id].mark === mark).map((c) => c.name);
    // Only pages that code opened: an address an agent made up doesn't become one to open by standing in a list.
    const links = Object.fromEntries(some.flatMap((c) => (cells[c.id].url && cells[c.id].readAt ? [[c.name, cells[c.id].url]] : [])));
    return {
      values: Object.fromEntries(some.map((c) => [c.name, cells[c.id].text])), ...(Object.keys(links).length ? { links } : {}),
      ...(names("assumed").length ? { assumed: names("assumed") } : {}), ...(names("you").length ? { checkedByTheUser: names("you") } : {}),
    };
  }

  // ---------- What a passed result adds ----------

  /** The rows of one result that passed. The first is its own and can be new. The others only add to what is there.
   * guess: nothing in it counts as from a source. null: the list isn't there any more. */
  add(team: number, f: Filling, item: Item, how: { run: number; reviewed: boolean; /** Its pages were opened by code, which wrote down when. */ web: boolean; guess?: boolean; from?: number[] }): Added | null {
    const l = this.get(team, f.id);
    if (!l) return null;
    const out: Added = { list: l.name, own: null, added: 0, updated: 0, asked: 0, beside: 0, gone: 0, full: false };
    (item.rows ?? []).forEach((values, i) => {
      const cells = this.cells(l, f, values, item, how);
      const place = this.place(l, cells);
      if (place === "gone") {
        if (!i) out.gone++, out.own = "deleted";
      } else if (typeof place === "number") {
        const { changed, beside } = this.update(l, place, cells, how);
        if (changed) out.updated++;
        if (!i) out.own = changed || beside ? "updated" : "there";
        out.beside += beside;
      } else if (!i && has(cells[l.columns[0].id])) {
        if (this.count(l) >= MAX_LIST_ROWS) return void (out.full = true);
        const id = this.insert(l, cells, how.run, how.reviewed);
        out.added++;
        out.own = "added";
        if (place.length) out.asked++;
        for (const other of place) this.pair(l, other, id);
      }
    });
    return out;
  }

  /** What an agent brought, by column. A name that isn't a column is left out. */
  private cells(l: List, f: Filling, values: RowValue[], item: Item, how: { web: boolean; guess?: boolean; from?: number[] }): Cells {
    const out: Cells = {}, now = new Date(this.now()).toISOString();
    for (const v of values) {
      const id = (f.columns.find(([, name]) => like(name) === like(v.column)) ?? [])[0];
      if (id === undefined || !l.columns.some((c) => c.id === id) || noValue(v.value) || v.basis === "unknown") continue;
      const s = v.basis === "checked" && !how.guess && v.source !== undefined ? item.sources[v.source] : undefined;
      // Only code says when a page was read and what day it is from. Of a link nobody opened, neither is known.
      out[id] = !s ? { text: v.value, mark: "assumed", readAt: now } : { text: v.value, mark: "source", title: s.title,
        ...(s.url ? { url: s.url, ...(how.web ? { readAt: s.readAt < now ? s.readAt : now, ...(s.date ? { date: s.date } : {}) } : {}) } : { readAt: now }) };
      if (how.from) out[id].from = how.from;
    }
    return out;
  }

  private keys(l: List, cells: Cells): { same: string; name: string } {
    const by = cells[l.by], first = cells[l.columns[0].id];
    return { same: has(by) ? cleaned(l.kind, by.text, l.country) : "", name: has(first) ? cleanName(first.text) || like(first.text) : "" };
  }

  /** Where these values belong: the number of a row, "gone" if the user deleted it, or nowhere yet, with the rows that have
   * the same name, about which the user is asked. */
  private place(l: List, cells: Cells): number | "gone" | number[] {
    const { same, name } = this.keys(l, cells);
    const rows = this.sql("SELECT id, cells, same_key, name_key, into_row, removed FROM list_rows WHERE team_id = ? AND list_id = ? AND ((same_key <> '' AND same_key = ?) OR (name_key <> '' AND name_key = ?)) ORDER BY removed, id", l.team, l.id, same, name);
    const end = (r: Row): number | "gone" => {
      let at = r;
      while (at.into_row !== null) at = this.sql("SELECT id, into_row, removed FROM list_rows WHERE team_id = ? AND list_id = ? AND id = ?", l.team, l.id, at.into_row)[0];
      return at.removed ? "gone" : Number(at.id);
    };
    const sames = same ? rows.filter((r) => r.same_key === same) : [];
    if (sames.length) {
      const sure = this.sure(l, sames, cells);
      return sure ? end(sure) : [...new Set(sames.map(end))].filter((id): id is number => id !== "gone").slice(0, MAX_PAIRS);
    }
    // One that is gone, from a time when something else told what is the same.
    for (const r of this.sql("SELECT id, cells, name_key, into_row, removed FROM list_rows WHERE team_id = ? AND list_id = ? AND (removed = 1 OR into_row IS NOT NULL)", l.team, l.id)) {
      for (const [column, kind, text] of knownOf(r)) {
        const now = cells[column], key = column !== l.by && kind !== "name" && has(now) ? cleaned(kind, now.text, l.country) : "";
        // Again not two that only share a site which lists many.
        if (key && key === cleaned(kind, text, l.country) && (kind !== "website" || !inside(cells[column].text) || alike(String(r.name_key), name))) return end(r);
      }
    }
    const twins = rows.filter((r) => name && r.name_key === name);
    if (!same) {
      const pages = new Set(Object.values(cells).flatMap((c) => c.url ?? []));
      // The same finding again, and not only the same name: the user answered about it before, or it is from the same page.
      for (const r of twins) {
        if (r.same_key) continue;
        if (r.removed || r.into_row !== null || this.sql("SELECT 1 FROM list_pairs WHERE team_id = ? AND list_id = ? AND (a = ? OR b = ?) AND answer <> '' LIMIT 1", l.team, l.id, r.id, r.id).length
          || Object.values(cellsOf(this.row(l, r.id)!)).some((c) => c.url && pages.has(c.url))) return end(r);
      }
    }
    // A deleted one is meant as far as anyone can tell. One with only a name says nothing about a new one that has more.
    if (twins.some((r) => r.removed && (!same || (!r.same_key && knownOf(r).some(([c, kind]) => kind !== "name" && c !== l.by && !has(cells[c])))))) return "gone";
    // By its own first column, two that differ there are two.
    const open = twins.filter((r) => !(l.by === l.columns[0].id && same && r.same_key));
    return [...new Set(open.map(end))].filter((id): id is number => id !== "gone").slice(0, MAX_PAIRS);
  }

  /** Which of the rows with the same key it is. None: they may be different things on one site that lists many, such as a
   * directory nobody told this home about. Then their names differ, and the address leads to a page inside the site. */
  private sure(l: List, sames: Row[], cells: Cells): Row | undefined {
    const first = l.columns[0].id, { name } = this.keys(l, cells);
    if (l.kind !== "website" || l.by === first) return sames[0];
    const key = cells[l.by]?.text ?? "";
    const text = (r: Row) => (r.removed || r.into_row !== null ? knownOf(r).find(([c]) => c === l.by)?.[2] : cellsOf(r)[l.by]?.text) ?? "";
    return sames.find((r) => r.name_key === name) ?? sames.find((r) => alike(String(r.name_key), name)) ?? sames.find((r) => !inside(key) && !inside(text(r)));
  }

  /** What stays of a row that is deleted or put into another one, so it is known when it is found again. */
  private known(l: List, cells: Cells): string {
    const first = l.columns[0].id, all: Known = has(cells[first]) ? [[first, "name", cells[first].text]] : [];
    if (has(cells[l.by])) all.push([l.by, l.kind, cells[l.by].text]);
    return JSON.stringify({ known: all });
  }

  private insert(l: List, cells: Cells, run: number | null, reviewed: boolean): number {
    const { same, name } = this.keys(l, cells);
    return Number(this.sql(`INSERT INTO list_rows (team_id, list_id, id, cells, same_key, name_key, reviewed, run_id, changed_at)
      SELECT ?, ?, COALESCE(MAX(id), 0) + 1, ?, ?, ?, ?, ?, ? FROM list_rows WHERE team_id = ? AND list_id = ? RETURNING id`, l.team, l.id, JSON.stringify(cells), same, name, Number(reviewed), run, this.now(), l.team, l.id)[0].id);
  }

  /** News for a row that is there. */
  private update(l: List, id: number, came: Cells, how: { run: number | null; reviewed: boolean }): { changed: boolean; beside: number } {
    const r = this.row(l, id)!, cells = cellsOf(r);
    let changed = false, beside = 0;
    for (const c of l.columns) {
      const next = came[c.id], now = cells[c.id];
      if (!next) continue;
      const equal = !!now && this.equal(l, c.id, now.text, next.text);
      const what = weigh(now, next, equal);
      if (what === "leave") continue;
      if (what === "beside") {
        // One the row had before, or that was found before, is there to see already.
        if (this.values(l, id).some((v) => v.column === c.id && this.equal(l, c.id, v.cell.text, next.text))) continue;
        this.keepValue(l, id, c.id, "also", next, how.run);
        beside++;
        continue;
      }
      if (what === "take" && has(now)) this.keepValue(l, id, c.id, "was", now, how.run);
      cells[c.id] = next;
      changed = true;
    }
    if (changed) {
      const was = cellsOf(r);
      this.write(l, r, cells, { run: how.run, reviewed: how.reviewed && !!r.reviewed });
      this.alias(l, r, was, cells);
    }
    return { changed, beside };
  }

  /** Two rows become one. Nothing either of them had is lost, and what the user typed or checked counts most. */
  private join(l: List, to: Row, from: Row): void {
    const cells = cellsOf(to), other = cellsOf(from), was = cellsOf(to);
    for (const c of l.columns) {
      const now = cells[c.id], next = other[c.id];
      if (!has(next)) continue;
      if (!has(now)) {
        cells[c.id] = next;
        continue;
      }
      const equal = this.equal(l, c.id, now.text, next.text), mine = now.mark === "you", theirs = next.mark === "you", what = weigh(now, next, equal);
      const wins = theirs ? !mine : what === "take" || what === "again";
      if (wins) cells[c.id] = next;
      if (equal) continue;
      const rest = wins ? now : next;
      this.keepValue(l, to.id, c.id, wins || rest.mark === "assumed" ? "was" : "also", rest, (wins ? to : from).run_id as number | null);
    }
    this.write(l, to, cells, { reviewed: !!from.reviewed && !!to.reviewed });
    this.alias(l, to, was, cells);
  }

  /** If a row is known by something else now, what it was known by before leads to it too. Not when the user typed the new
   * one: the old one may have been wrong. */
  private alias(l: List, r: Row, was: Cells, now: Cells): void {
    const { same, name } = this.keys(l, was);
    if (!same || same === this.keys(l, now).same || this.sql("SELECT 1 FROM list_rows WHERE team_id = ? AND list_id = ? AND same_key = ? AND into_row = ? LIMIT 1", l.team, l.id, same, r.id).length) return;
    this.sql(`INSERT INTO list_rows (team_id, list_id, id, cells, same_key, name_key, reviewed, into_row, changed_at)
      SELECT ?, ?, MAX(id) + 1, ?, ?, ?, 0, ?, ? FROM list_rows WHERE team_id = ? AND list_id = ?`, l.team, l.id, this.known(l, was), same, name, r.id, this.now(), l.team, l.id);
  }

  private equal(l: List, column: number, a: string, b: string): boolean {
    if (like(a) === like(b)) return true;
    const kind = column === l.by ? l.kind : column === l.columns[0].id ? "name" : null;
    const one = kind && cleaned(kind, a, l.country);
    return !!one && one === cleaned(kind!, b, l.country);
  }

  private write(l: List, r: Row, cells: Cells, how: { run?: number | null; reviewed: boolean }): void {
    const { same, name } = this.keys(l, cells);
    this.sql("UPDATE list_rows SET cells = ?, same_key = ?, name_key = ?, reviewed = ?, run_id = ?, version = version + 1, changed_at = ? WHERE team_id = ? AND list_id = ? AND id = ?",
      JSON.stringify(cells), same, name, Number(how.reviewed), how.run === undefined ? r.run_id : how.run, this.now(), l.team, l.id, r.id);
  }

  private keepValue(l: List, row: Value, column: number, what: "was" | "also", cell: Cell, run: number | null, at = this.now()): void {
    this.sql("INSERT INTO list_values (team_id, list_id, row_id, n, column_id, what, cell, run_id, at) SELECT ?, ?, ?, COALESCE(MAX(n), 0) + 1, ?, ?, ?, ?, ? FROM list_values WHERE team_id = ? AND list_id = ? AND row_id = ?",
      l.team, l.id, row, column, what, JSON.stringify(cell), run, at, l.team, l.id, row);
    this.sql("DELETE FROM list_values WHERE team_id = ? AND list_id = ? AND row_id = ? AND n <= (SELECT MAX(n) FROM list_values WHERE team_id = ? AND list_id = ? AND row_id = ?) - ?", l.team, l.id, row, l.team, l.id, row, MAX_KEPT);
  }

  private pair(l: List, a: number, b: number): void {
    if (a !== b) this.sql("INSERT OR IGNORE INTO list_pairs (team_id, list_id, a, b, at) VALUES (?, ?, ?, ?, ?)", l.team, l.id, Math.min(a, b), Math.max(a, b), this.now());
  }

  // ---------- What the pages show ----------

  lines(team: number): ListLine[] {
    return this.all(team).map(({ team: _, ...l }) => ({ ...l, rows: this.count({ team, id: l.id }) }));
  }

  /** only: which rows. has: a piece of any value. row: just this one. */
  page(team: number, id: number, look: { only?: string; has?: string; page?: number; row?: number } = {}): ListPage | null {
    const l = this.get(team, id);
    if (!l) return null;
    const t = this.sql("SELECT t.name, c.name AS client FROM teams t JOIN clients c ON c.id = t.client_id WHERE t.id = ? AND t.removed = 0", team)[0];
    if (!t) return null;
    const also = new Set(this.sql("SELECT DISTINCT row_id FROM list_values WHERE team_id = ? AND list_id = ? AND what = 'also'", team, id).map((r) => Number(r.row_id)));
    const pairs = this.pairs(team, id), asked = new Set(pairs.flatMap((p) => [p.a.id, p.b.id]));
    const rows = this.live(l).toReversed().map((r) => ({ r, cells: cellsOf(r) }));
    const is: Record<Only, (x: (typeof rows)[number]) => boolean> = {
      all: () => true, new: (x) => !x.r.reviewed, also: (x) => also.has(Number(x.r.id)), asked: (x) => asked.has(Number(x.r.id)), assumed: (x) => l.columns.some((c) => x.cells[c.id]?.mark === "assumed"),
    };
    const only: Only = Object.hasOwn(is, String(look.only)) ? (look.only as Only) : "all", words = like(String(look.has ?? "").slice(0, 200));
    const fits = rows.filter((x) => (look.row ? x.r.id === look.row : is[only](x)) && (!words || l.columns.some((c) => has(x.cells[c.id]) && like(x.cells[c.id].text).includes(words))));
    const pages = Math.max(1, Math.ceil(fits.length / ROWS_SHOWN)), page = Math.min(pages, Math.max(1, Math.trunc(Number(look.page)) || 1));
    const { team: _, ...line } = l;
    return {
      ...line, rows: rows.length, team: { id: team, name: String(t.name), client: String(t.client) }, countries: COUNTRIES, page, pages, matching: fits.length, pairs,
      counts: Object.fromEntries((Object.keys(is) as Only[]).map((k) => [k, rows.filter(is[k]).length])) as Record<Only, number>,
      shown: fits.slice((page - 1) * ROWS_SHOWN, page * ROWS_SHOWN).map(({ r, cells }) => ({
        id: Number(r.id), version: Number(r.version), cells: Object.fromEntries(Object.entries(cells).filter(([c]) => l.columns.some((x) => String(x.id) === c)).map(([c, cell]) => [c, shownCell(cell)])), reviewed: !!r.reviewed, run: r.run_id === null ? null : Number(r.run_id), changedAt: Number(r.changed_at),
        values: this.values(l, Number(r.id)).toReversed().map((v) => ({ ...v, cell: shownCell(v.cell) })), asked: asked.has(Number(r.id)),
      })),
    };
  }

  /** The whole list for a table program: each value with how sure it is and where it is from. */
  file(team: number, id: number): { name: string; text: string } | null {
    const l = this.get(team, id);
    if (!l) return null;
    const words: Record<Cell["mark"], string> = { source: "From a source", assumed: "Assumed", unknown: "Unknown", you: "Checked by you" };
    const head = [...l.columns.map((c) => c.name), "Reviewed", ...l.columns.flatMap((c) => [`${c.name}: how sure`, `${c.name}: source`])];
    const rows = this.live(l).map((r) => {
      const cells = cellsOf(r);
      return [...l.columns.map((c) => cells[c.id]?.text ?? ""), r.reviewed ? "Yes" : "Not reviewed", ...l.columns.flatMap((c) => [words[has(cells[c.id]) ? cells[c.id].mark : "unknown"], cells[c.id]?.url ?? cells[c.id]?.title ?? ""])];
    });
    return { name: `${l.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "list"}.csv`, text: csv([head, ...rows]) };
  }

  /** The columns alone, for a team's file. */
  plans(team: number): ListPlan[] {
    return this.all(team).map((l) => ({ name: l.name, columns: l.columns.map((c) => c.name), by: Math.max(0, l.columns.findIndex((c) => c.id === l.by)), kind: l.kind, country: l.country, client: l.client }));
  }

  /** Two rows that may be the same thing, for the user to say. Without a team: in all of them. */
  pairs(team?: number, list?: number): Pair[] {
    return this.sql(`SELECT p.*, t.name AS team, c.name AS client FROM list_pairs p JOIN teams t ON t.id = p.team_id AND t.removed = 0 JOIN clients c ON c.id = t.client_id
      WHERE p.answer = '' ${team === undefined ? "" : "AND p.team_id = ? AND p.list_id = ?"} ORDER BY p.at, p.team_id, p.list_id, p.a, p.b LIMIT 100`, ...(team === undefined ? [] : [team, list!])).flatMap((p) => {
      const l = this.get(Number(p.team_id), p.list_id);
      const [a, b] = l ? [this.row(l, p.a), this.row(l, p.b)] : [];
      const short = (r: Row): PairRow => {
        const cells = cellsOf(r);
        return { id: Number(r.id), values: l!.columns.filter((c) => has(cells[c.id])).map((c) => ({ column: c.name, text: cells[c.id].text })) };
      };
      return l && a && b ? [{ at: Number(p.at), team: { id: l.team, name: String(p.team) }, client: String(p.client), list: { id: l.id, name: l.name }, a: short(a), b: short(b) }] : [];
    });
  }

  // ---------- What the user changes. The team was looked up by the caller ----------

  save(team: number, sent: Sent): { id: number } {
    const old = sent.id === undefined ? undefined : this.must(team, sent.id);
    const name = clean(sent.name, "The list's name", MAX_COLUMN), all = this.all(team);
    if (all.some((l) => like(l.name) === like(name) && l.id !== old?.id)) throw new Problem(`This team already has a list called ${name}.`);
    const wanted = (Array.isArray(sent.columns) ? sent.columns : []) as { id?: unknown; name?: unknown }[];
    if (!wanted.length) throw new Problem("A list needs at least one column.");
    if (wanted.length > MAX_COLUMNS) throw new Problem(`A list can have at most ${MAX_COLUMNS} columns.`);
    const before = old ? (JSON.parse(String(this.sql("SELECT columns FROM lists WHERE team_id = ? AND id = ?", team, old.id)[0].columns)) as Column[]) : [];
    let next = before.reduce((n, c) => Math.max(n, c.id), 0);
    const columns = wanted.map((c): Column => {
      const text = clean(c?.name, "A column's name", MAX_COLUMN);
      if (c.id !== undefined && !old?.columns.some((x) => x.id === c.id)) throw new Problem(CHANGED);
      return { id: c.id === undefined ? ++next : Number(c.id), name: text };
    });
    if (new Set(columns.map((c) => like(c.name))).size < columns.length) throw new Problem("Two columns have the same name.");
    if (new Set(columns.map((c) => c.id)).size < columns.length) throw new Problem(CHANGED);
    const kind = KEY_KINDS.find((k) => k === sent.kind), country = COUNTRIES.find((c) => c === (sent.country ?? "US")), by = columns[Number(sent.by)]?.id, client = sent.client === true;
    if (!kind || by === undefined) throw new Problem("Choose the column by which the same thing is known again, and what is in it.");
    if (!country) throw new Problem("Choose the country from the list.");
    if (!old) {
      if (all.length >= MAX_LISTS) throw new Problem(`A team can have at most ${MAX_LISTS} lists. Delete one first.`);
      const id = Number(this.sql("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM lists WHERE team_id = ?", team)[0].id);
      this.sql("INSERT INTO lists (team_id, id, name, columns, by_column, kind, country, client, made_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", team, id, name, JSON.stringify(columns), by, kind, country, Number(client), this.now());
      return { id };
    }
    const same = old.name === name && JSON.stringify(old.columns) === JSON.stringify(columns) && old.by === by && old.kind === kind && old.country === country && old.client === client;
    if (same) return { id: old.id };
    if (old.version !== sent.version) throw new Problem(CHANGED);
    // A member with the web could get what came into it while it was closed.
    // That goes for deleted rows too: what they were called is still known.
    if (old.client && !client && this.sql("SELECT 1 FROM list_rows WHERE team_id = ? AND list_id = ? LIMIT 1", team, old.id).length) throw new Problem("This list has or had rows that can hold the client's data, so it stays closed to members who read the web. Make a new list for them.");
    const gone = old.columns.filter((c) => !columns.some((x) => x.id === c.id));
    this.sql("UPDATE lists SET name = ?, columns = ?, by_column = ?, kind = ?, country = ?, client = ?, version = version + 1 WHERE team_id = ? AND id = ?",
      name, JSON.stringify([...columns, ...before.filter((c) => c.gone).map((c) => ({ ...c })), ...gone.map((c) => ({ id: c.id, name: "", gone: true }))]), by, kind, country, Number(client), team, old.id);
    for (const c of gone) this.sql("DELETE FROM list_values WHERE team_id = ? AND list_id = ? AND column_id = ?", team, old.id, c.id);
    this.compareAgain(this.get(team, old.id)!, gone.map((c) => c.id));
    return { id: old.id };
  }

  /** After the columns, or what the same thing is known by, have changed. */
  private compareAgain(l: List, gone: number[]): void {
    const seen = new Map<string, number>();
    for (const r of this.live(l)) {
      const cells = cellsOf(r), had = gone.filter((c) => cells[c]);
      for (const c of had) delete cells[c];
      const { same, name } = this.keys(l, cells);
      if (had.length || same !== r.same_key || name !== r.name_key) this.sql("UPDATE list_rows SET cells = ?, same_key = ?, name_key = ?, version = version + 1 WHERE team_id = ? AND list_id = ? AND id = ?", JSON.stringify(cells), same, name, l.team, l.id, r.id);
      const twin = same ? seen.get(same) : undefined;
      if (twin !== undefined) this.pair(l, twin, Number(r.id));
      else if (same) seen.set(same, Number(r.id));
    }
    // Those that are gone stay known by what there is of them.
    for (const r of this.sql("SELECT * FROM list_rows WHERE team_id = ? AND list_id = ? AND (removed = 1 OR into_row IS NOT NULL)", l.team, l.id)) {
      const known = knownOf(r).filter(([c]) => !gone.includes(c)), of = (column: number) => known.findLast(([c]) => c === column)?.[2] ?? "";
      const same = of(l.by) && cleaned(l.kind, of(l.by), l.country), name = of(l.columns[0].id) && (cleanName(of(l.columns[0].id)) || like(of(l.columns[0].id)));
      this.sql("UPDATE list_rows SET cells = ?, same_key = ?, name_key = ? WHERE team_id = ? AND list_id = ? AND id = ?", JSON.stringify({ ...JSON.parse(String(r.cells)), known }), same, name, l.team, l.id, r.id);
    }
  }

  remove(team: number, id: unknown): { id: number } {
    for (const t of ["list_rows", "list_values", "list_pairs"]) this.sql(`DELETE FROM ${t} WHERE team_id = ? AND list_id = ?`, team, Number(id));
    this.sql("UPDATE lists SET removed = 1, name = '', columns = '[]' WHERE team_id = ? AND id = ?", team, Number(id));
    return { id: Number(id) };
  }

  /** A row the user adds or changes. What they typed counts as checked, and nothing an agent finds takes its place. */
  saveRow(team: number, sent: Sent): { id: number } {
    const l = this.must(team, sent.list), old = sent.id === undefined ? undefined : this.mustRow(l, sent.id, sent.version);
    const typed = (sent.cells && typeof sent.cells === "object" ? sent.cells : {}) as Record<string, unknown>;
    const cells = old ? cellsOf(old) : {}, was: [number, Cell][] = [];
    let changed = false;
    for (const c of l.columns) {
      if (typed[c.id] === undefined) continue;
      const text = clean(typed[c.id], c.name, MAX_VALUE, true), now = cells[c.id];
      if (text === (has(now) ? now.text : "")) continue;
      if (has(now)) was.push([c.id, now]);
      cells[c.id] = { text, mark: "you", readAt: new Date(this.now()).toISOString() };
      changed = true;
    }
    if (!has(cells[l.columns[0].id])) throw new Problem(`Fill in "${l.columns[0].name}": a row is called by it.`);
    if (!changed) return { id: Number(old?.id ?? 0) };
    this.free(l, cells, old?.id);
    if (!old) {
      if (this.count(l) >= MAX_LIST_ROWS) throw new Problem(`A list can have at most ${MAX_LIST_ROWS} rows. Delete some first.`);
      return { id: this.insert(l, cells, null, true) };
    }
    for (const [c, cell] of was) this.keepValue(l, old.id, c, "was", cell, null);
    this.write(l, old, cells, { reviewed: !!old.reviewed });
    return { id: Number(old.id) };
  }

  /** The user looked at the whole row, and it is right. */
  checkRow(team: number, sent: Sent): { id: number } {
    const l = this.must(team, sent.list), r = this.mustRow(l, sent.id, sent.version), cells = cellsOf(r);
    for (const c of Object.values(cells)) if (has(c)) c.mark = "you";
    this.write(l, r, cells, { reviewed: true });
    return { id: Number(r.id) };
  }

  removeRow(team: number, sent: Sent): { id: number } {
    const l = this.must(team, sent.list), id = Number(sent.id);
    const r = this.row(l, id);
    // Which result brought it stays with it: the user didn't want what that result found.
    if (r) this.sql("UPDATE list_rows SET removed = 1, cells = ?, run_id = NULL, version = version + 1 WHERE team_id = ? AND list_id = ? AND id = ?", JSON.stringify({ ...JSON.parse(this.known(l, cellsOf(r))), from: cellsOf(r)[l.columns[0].id]?.from }), team, l.id, id);
    this.sql("DELETE FROM list_values WHERE team_id = ? AND list_id = ? AND row_id = ?", team, l.id, id);
    this.sql("DELETE FROM list_pairs WHERE team_id = ? AND list_id = ? AND (a = ? OR b = ?)", team, l.id, id, id);
    return { id };
  }

  /** The user takes an old value back, or the other one that was found. use: false leaves it as it is, and only in the past. */
  chooseValue(team: number, sent: Sent): { id: number } {
    const l = this.must(team, sent.list), r = this.mustRow(l, sent.id, sent.version), v = this.values(l, Number(r.id)).find((x) => x.n === sent.n);
    if (!v) throw new Problem(CHANGED);
    if (sent.use !== true) {
      this.sql("UPDATE list_values SET what = 'was' WHERE team_id = ? AND list_id = ? AND row_id = ? AND n = ?", team, l.id, r.id, v.n);
      return { id: Number(r.id) };
    }
    const cells = cellsOf(r), now = cells[v.column];
    cells[v.column] = { ...v.cell, mark: "you" };
    this.free(l, cells, r.id);
    this.sql("DELETE FROM list_values WHERE team_id = ? AND list_id = ? AND row_id = ? AND n = ?", team, l.id, r.id, v.n);
    if (has(now)) this.keepValue(l, r.id, v.column, "was", now, null);
    this.write(l, r, cells, { reviewed: !!r.reviewed });
    return { id: Number(r.id) };
  }

  /** The user says whether two rows are the same thing. It is remembered, so it isn't asked again. */
  answer(team: number, sent: Sent): { id: number } {
    const l = this.must(team, sent.list), a = Number(sent.a), b = Number(sent.b);
    if (typeof sent.same !== "boolean") throw new Problem("Something went wrong on this page. Reload it and try again.");
    if (!this.sql("SELECT 1 FROM list_pairs WHERE team_id = ? AND list_id = ? AND a = ? AND b = ? AND answer = ''", team, l.id, a, b).length) throw new Problem("This was already decided, maybe on another device. Reload the page.");
    this.sql("UPDATE list_pairs SET answer = ? WHERE team_id = ? AND list_id = ? AND a = ? AND b = ?", sent.same ? "same" : "other", team, l.id, a, b);
    if (!sent.same) return { id: a };
    const [to, from] = [this.row(l, a)!, this.row(l, b)!];
    this.sql("UPDATE list_rows SET cells = ?, into_row = ?, run_id = NULL, version = version + 1 WHERE team_id = ? AND list_id = ? AND id = ?", this.known(l, cellsOf(from)), a, team, l.id, b);
    this.join(l, to, from);
    for (const v of this.values(l, b)) this.keepValue(l, a, v.column, v.what, v.cell, null, v.at);
    this.sql("DELETE FROM list_values WHERE team_id = ? AND list_id = ? AND row_id = ?", team, l.id, b);
    // What was open about the second is open about the first now.
    for (const p of this.sql("SELECT a, b FROM list_pairs WHERE team_id = ? AND list_id = ? AND (a = ? OR b = ?) AND answer = ''", team, l.id, b, b)) {
      this.sql("DELETE FROM list_pairs WHERE team_id = ? AND list_id = ? AND a = ? AND b = ?", team, l.id, p.a, p.b);
      this.pair(l, a, Number(p.a) === b ? Number(p.b) : Number(p.a));
    }
    return { id: a };
  }

  /** That work is deleted. The rows stay, without saying where they are from. */
  runDeleted(run: number): void {
    for (const t of ["list_rows", "list_values"]) this.sql(`UPDATE ${t} SET run_id = NULL WHERE run_id = ?`, run);
  }

  // ---------- Inside ----------

  /** The rows there are, without those that were put into another one or deleted. */
  private live(l: Pick<List, "team" | "id">): Row[] {
    return this.sql("SELECT * FROM list_rows WHERE team_id = ? AND list_id = ? AND removed = 0 AND into_row IS NULL ORDER BY id", l.team, l.id);
  }

  private count(l: Pick<List, "team" | "id">): number {
    return Number(this.sql("SELECT COUNT(*) AS n FROM list_rows WHERE team_id = ? AND list_id = ? AND removed = 0 AND into_row IS NULL", l.team, l.id)[0].n);
  }

  private row(l: List, id: Value): Row | undefined {
    return this.sql("SELECT * FROM list_rows WHERE team_id = ? AND list_id = ? AND id = ? AND removed = 0 AND into_row IS NULL", l.team, l.id, id)[0];
  }

  private values(l: List, row: number): ShownValue[] {
    return this.sql("SELECT * FROM list_values WHERE team_id = ? AND list_id = ? AND row_id = ? ORDER BY n", l.team, l.id, row).map((v) => ({ n: Number(v.n), column: Number(v.column_id), what: v.what as ShownValue["what"], cell: JSON.parse(String(v.cell)) as Cell, at: Number(v.at) }));
  }

  private must(team: number, id: unknown): List {
    const l = typeof id === "number" ? this.get(team, id) : undefined;
    if (!l) throw new Problem("That list isn't here any more. Reload the page.");
    return l;
  }

  private mustRow(l: List, id: unknown, version: unknown): Row {
    const r = typeof id === "number" ? this.row(l, id) : undefined;
    if (!r) throw new Problem("That row isn't here any more. Reload the page.");
    if (r.version !== version) throw new Problem(CHANGED);
    return r;
  }

  /** The user can't make two rows of one thing by mistake. */
  private free(l: List, cells: Cells, but: Value | undefined): void {
    const { same } = this.keys(l, cells);
    const sames = same ? this.live(l).filter((r) => r.same_key === same && r.id !== but) : [], twin = sames.length ? this.sure(l, sames, cells) : undefined;
    if (twin) throw new Problem(`"${cellsOf(twin)[l.columns[0].id]?.text ?? "Another row"}" already has this ${nameOf(l, l.by)}. Change that row instead.`);
  }
}

function listOf(r: Row): List {
  return {
    team: Number(r.team_id), id: Number(r.id), name: String(r.name), columns: (JSON.parse(String(r.columns)) as Column[]).filter((c) => !c.gone).map(({ id, name }) => ({ id, name })), by: Number(r.by_column),
    kind: r.kind as KeyKind, country: String(r.country), client: !!r.client, version: Number(r.version),
  };
}

const nameOf = (l: List, column: number) => l.columns.find((c) => c.id === column)?.name ?? "";

/** Whether a value has this piece in it. Empty: whether there is none. */
function holds(l: List, c: Cell | undefined, column: number, text: string): boolean {
  if (!text.trim()) return !has(c);
  if (!has(c)) return false;
  if (like(c.text).includes(like(text))) return true;
  const key = column === l.by ? cleaned(l.kind, text, l.country) : "";
  return !!key && key === cleaned(l.kind, c.text, l.country);
}

/** Text from the user. A key in it is refused rather than hidden, so nobody relies on a value with a hole in it. */
function clean(v: unknown, what: string, max: number, empty = false): string {
  const said = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  if (!said && !empty) throw new Problem(`${what} is empty.`);
  if (said.length > max) throw new Problem(`${what} is too long (${said.length} characters, at most ${max}).`);
  if (hideSecrets(said) !== said) throw new Problem(`${what} seems to hold a key or password. Take it out: an agent never needs one.`);
  return said;
}
