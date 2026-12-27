// A team's notes and files. Everything is stored under its team, and every read names the team that wants to read.
// Another team's note or file is reached only through a share, which only the signed-in user can make, and whose two
// teams are compared again at each read: docs/TABLES.md. To an AI all of it is data, never an instruction or a rule.
import type { Row, Sql } from "./core.ts";
import { Problem } from "./shared/check.ts";
import { hideSecrets } from "./shared/secrets.ts";
import { MAX_JOB_PICTURES, MAX_JOB_TEXT, MAX_PICTURE } from "./shared/types.ts";
import type { DocumentKind, NewNote, Reading, Shelf } from "./shared/types.ts";

/** All of it goes along with every question to the AI, so a file is text and not too long. */
export const MAX_FILE = 100_000;
const MAX_NOTE = 10_000;
const MAX_SHOWS = 1_000;
const MAX_TITLE = 120;
/** For one team. The agents may fill only half of it, so there is always room for the user. */
const MAX_DOCUMENTS = 100;
const MAX_BY_AGENTS = 50;
const MAX_SHARED = 50;
/** What the lead sees of each one, to decide who needs it. */
const START = 200;
/** Files and pictures that come with one request. */
export const MAX_WITH_REQUEST = 10;
const WITH_REQUEST = "A picture that came with this request.";

export const DOCUMENT_TABLES = [
  // agent_id and run_id say who wrote a note and in which work. Without them the user did.
  // A removed one keeps its number and loses its text, so a job that lists it can never be given something else.
  // only_run: it came with one request. Only that work gets it, and it goes when the work is deleted.
  // client: whether the job an agent wrote it in had the client's data. Empty: the user wrote it, or it is from before.
  `CREATE TABLE IF NOT EXISTS documents (team_id INTEGER NOT NULL, id INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
    text TEXT NOT NULL, version INTEGER NOT NULL, removed INTEGER NOT NULL DEFAULT 0, agent_id INTEGER, run_id INTEGER,
    changed_at INTEGER NOT NULL, client INTEGER, only_run INTEGER, PRIMARY KEY (team_id, id)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS shares (to_team INTEGER NOT NULL, from_team INTEGER NOT NULL, id INTEGER NOT NULL,
    made_at INTEGER NOT NULL, PRIMARY KEY (to_team, from_team, id)) WITHOUT ROWID`,
  // Apart from documents, whose text says what a picture shows: only somebody who looks at one loads it.
  `CREATE TABLE IF NOT EXISTS pictures (team_id INTEGER NOT NULL, id INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (team_id, id))`,
];

/** One line on a job's list: whose it is, its number there, and its name for the pages. */
export type Listed = [team: number, id: number, title: string];

export interface DocumentLine {
  id: number;
  kind: DocumentKind;
  title: string;
  size: number;
  /** Who wrote it: "You", or the agent's name. */
  by: string;
  /** The work it was written in. */
  run: number | null;
  changedAt: number;
  sharedWith: string[];
}

export interface TeamDocuments {
  documents: DocumentLine[];
  /** What other teams' notes and files this one may read. */
  shared: { team: number; teamName: string; id: number; kind: DocumentKind; title: string; size: number }[];
}

export interface DocumentPage extends DocumentLine {
  text: string;
  version: number;
  /** The work it came with. Then it can't be shared or changed. */
  forWork: number | null;
  team: { id: number; name: string };
  sharedTeams: { id: number; name: string }[];
  /** The other teams of the same client that can't read it yet. */
  canShareWith: { id: number; name: string }[];
}

type Sent = Record<string, unknown>;
/** Everything but the text, which can be long: a page or a list never loads it. */
const LINE = "d.team_id, d.id, d.kind, d.title, d.version, d.agent_id, d.run_id, d.changed_at, d.client, d.only_run, LENGTH(d.text) AS size";
const kindOf = (r: Row) => r.kind as DocumentKind;
const CHANGED = "This was changed in the meantime, maybe on another device. Reload the page, then make your change again.";

/** A shared one, seen from the team it was shared with. Both teams must still have the same client. */
const SHARED = `FROM shares s JOIN teams t ON t.id = s.to_team JOIN teams f ON f.id = s.from_team AND f.client_id = t.client_id AND f.removed = 0
  JOIN documents d ON d.team_id = s.from_team AND d.id = s.id AND d.removed = 0 AND d.only_run IS NULL WHERE s.to_team = ?`;

export class Documents {
  private readonly sql: Sql;
  private readonly now: () => number;

  constructor(sql: Sql, now: () => number) {
    this.sql = sql;
    this.now = now;
  }

  // ---------- What a job is given ----------

  /** Everything this team may read now for one work: what came with the request, its own, then what was shared with it. */
  listAll(team: number, run: number): Listed[] {
    return [...this.withRun(team, run), ...this.own(team), ...this.shared(team)].map((d) => [Number(d.team_id), Number(d.id), String(d.title)]);
  }

  /** What the lead chose from its own list, by place. One that was removed or taken back since is left out.
   * A name stays as the lead saw it, so its instructions, the job and the sources all say the same. */
  choose(team: number, list: Listed[], places: number[]): Listed[] {
    const chosen = places.map((n) => list[n - 1]);
    if (chosen.some((c) => !c)) throw new Problem("The lead named a note or file that isn't on its list.");
    const found = chosen.filter((c) => this.readable(team, c));
    const size = found.reduce((n, c) => n + Number(this.readable(team, c)!.size), 0);
    if (size > MAX_JOB_TEXT) throw new Problem(`The lead gave one job ${size} characters of notes and files, and at most ${MAX_JOB_TEXT} fit.`);
    if (found.filter((c) => this.readable(team, c)!.kind === "picture").length > MAX_JOB_PICTURES) throw new Problem(`The lead gave one job more than ${MAX_JOB_PICTURES} pictures.`);
    return found;
  }

  /** For the reviewer: what the job was given, without notes an agent wrote. Those are a maker's notes. */
  forReviewer(team: number, list: Listed[]): Listed[] {
    return list.filter((l) => this.readable(team, l)?.agent_id === null);
  }

  /** The texts on a job's list, as they are now. Read for the job's own team. */
  read(team: number, list: Listed[]): Reading[] {
    return list.flatMap((l, i) => {
      const d = this.readable(team, l, ", d.text");
      return d ? [{ kind: kindOf(d), title: l[2], text: String(d.text), ...(d.kind === "picture" ? { n: i + 1 } : {}) }] : [];
    });
  }

  /** Who wrote one, and whether from the client's data. */
  from(team: number, listed: Listed): { team: number; byAgent: boolean; client: boolean | null } | null {
    const d = this.readable(team, listed);
    return d ? { team: Number(d.team_id), byAgent: d.agent_id !== null, client: d.client === null ? null : !!d.client } : null;
  }

  /** One picture, if this team may still look at it. */
  picture(team: number, listed: Listed | undefined): string | null {
    const d = listed && this.readable(team, listed);
    return d?.kind === "picture" ? String(this.sql("SELECT data FROM pictures WHERE team_id = ? AND id = ?", d.team_id, d.id)[0].data) : null;
  }

  /** What the lead sees: the beginning of each. n is its place on the lead's list. */
  shelf(team: number, list: Listed[]): Shelf[] {
    return list.flatMap((l, i) => {
      const d = this.readable(team, l, `, SUBSTR(d.text, 1, ${START}) AS start`);
      return d ? [{ n: i + 1, kind: kindOf(d), title: l[2], size: Number(d.size), start: String(d.start), ...(d.agent_id === null ? {} : { byAgent: true as const }), ...(d.only_run === null ? {} : { withRequest: true as const }) }] : [];
    });
  }

  /** One note or file, if this team may read it now: its own, or shared by a team of the same client. */
  private readable(team: number, [from, id]: Listed, more = ""): Row | undefined {
    if (from === team) return this.sql(`SELECT ${LINE}${more} FROM documents d WHERE d.team_id = ? AND d.id = ? AND d.removed = 0`, team, id)[0];
    return this.sql(`SELECT ${LINE}${more} ${SHARED} AND s.from_team = ? AND s.id = ?`, team, from, id)[0];
  }

  /** Keeps what an agent noted in the finished results of one job. Under one name only the last counts: each result is made
   * by itself, so real Claude and Codex noted a new "Running total" with every result. Returns how many were kept, and how many didn't fit. */
  keep(team: number, agent: number, run: number, notes: NewNote[], client: boolean): { kept: number; full: number } {
    const all = this.own(team);
    let mine = all.filter((d) => d.agent_id !== null).length;
    const out = { kept: 0, full: 0 };
    for (const n of new Map(notes.map((n) => [n.title.toLowerCase(), n])).values()) {
      if (this.sql("SELECT 1 FROM documents WHERE team_id = ? AND removed = 0 AND only_run IS NULL AND text = ? LIMIT 1", team, n.text).length) continue;
      if (all.length >= MAX_DOCUMENTS || mine >= MAX_BY_AGENTS) {
        out.full++;
        continue;
      }
      const title = this.freeTitle(all, n.title);
      this.add(team, "note", title, n.text, agent, run, client);
      all.push({ title });
      mine++;
      out.kept++;
    }
    return out;
  }

  // ---------- What the pages show ----------

  lines(team: number): TeamDocuments {
    return {
      documents: this.own(team).map((d) => this.line(d)),
      shared: this.shared(team).map((d) => ({ team: Number(d.team_id), teamName: String(d.team), id: Number(d.id), kind: kindOf(d), title: String(d.title), size: Number(d.size) })),
    };
  }

  page(team: Row, id: number): DocumentPage | null {
    const d = this.readable(Number(team.id), [Number(team.id), id, ""], ", d.text");
    if (!d) return null;
    const sharedTeams = this.readers(d);
    const others = this.sql("SELECT id, name FROM teams WHERE client_id = ? AND removed = 0 AND id <> ? ORDER BY name", team.client_id, team.id).map((t) => ({ id: Number(t.id), name: String(t.name) }));
    return {
      ...this.line(d), text: String(d.text), version: Number(d.version), forWork: d.only_run === null ? null : Number(d.only_run), team: { id: Number(team.id), name: String(team.name) },
      sharedTeams, canShareWith: d.only_run !== null ? [] : others.filter((o) => !sharedTeams.some((s) => s.id === o.id)),
    };
  }

  private line(d: Row): DocumentLine {
    const by = d.agent_id === null ? "You" : String(this.sql("SELECT name FROM agents WHERE id = ? ORDER BY version DESC LIMIT 1", d.agent_id)[0].name);
    return { id: Number(d.id), kind: kindOf(d), title: String(d.title), size: Number(d.size), by, run: d.run_id === null ? null : Number(d.run_id), changedAt: Number(d.changed_at), sharedWith: this.readers(d).map((r) => r.name) };
  }

  private readers(d: Row): { id: number; name: string }[] {
    return this.sql("SELECT t.id, t.name FROM shares s JOIN teams t ON t.id = s.to_team WHERE s.from_team = ? AND s.id = ? AND t.removed = 0 ORDER BY t.name", d.team_id, d.id).map((t) => ({ id: Number(t.id), name: String(t.name) }));
  }

  // ---------- What the user changes. The team was looked up by the caller ----------

  save(team: Row, sent: Sent): { id: number } {
    const kind = sent.kind === "file" || sent.kind === "picture" ? sent.kind : "note";
    const what = `The ${kind}`;
    const title = this.clean(typeof sent.title === "string" ? sent.title.replace(/\s+/g, " ") : sent.title, `${what}'s name`, MAX_TITLE);
    const written = kind === "picture" ? this.clean(sent.text, "What the picture shows", MAX_SHOWS) : this.clean(sent.text, what, kind === "file" ? MAX_FILE : MAX_NOTE);
    const all = this.own(Number(team.id));
    const before = sent.id === undefined ? null : all.find((d) => d.id === sent.id && d.kind === kind);
    if (before === undefined) throw new Problem(`That ${kind} isn't here any more. Reload the page.`);
    // Without a new one, a picture that is changed stays as it is.
    const data = kind !== "picture" || (before && sent.picture === undefined) ? null : this.jpeg(sent.picture);
    // The same again, for example because our answer was lost: nothing to do.
    const twin = all.find((d) => String(d.title).toLowerCase() === title.toLowerCase());
    const same = () => this.sql("SELECT text FROM documents WHERE team_id = ? AND id = ?", team.id, twin!.id)[0].text === written
      && (data === null || this.sql("SELECT data FROM pictures WHERE team_id = ? AND id = ?", team.id, twin!.id)[0].data === data);
    if (twin && twin.title === title && twin.kind === kind && (!before || twin === before) && same()) return { id: Number(twin.id) };
    if (twin && twin !== before) throw new Problem(`This team already has a ${twin.kind} called ${twin.title}. Choose another name, or change that one.`);
    if (!before) {
      if (all.length >= MAX_DOCUMENTS) throw new Problem(`A team can have at most ${MAX_DOCUMENTS} notes and files. Remove one first.`);
      const id = this.add(Number(team.id), kind, title, written, null, null);
      if (data !== null) this.sql("INSERT INTO pictures (team_id, id, data) VALUES (?, ?, ?)", team.id, id, data);
      return { id };
    }
    if (before.version !== sent.version) throw new Problem(CHANGED);
    this.sql("UPDATE documents SET title = ?, text = ?, version = version + 1, changed_at = ? WHERE team_id = ? AND id = ?", title, written, this.now(), team.id, before.id);
    if (data !== null) this.sql("UPDATE pictures SET data = ? WHERE team_id = ? AND id = ?", data, team.id, before.id);
    return { id: Number(before.id) };
  }

  /** What the user added to one request. Called before its first job is made. */
  addToRun(team: number, run: number, sent: unknown[]): void {
    if (sent.length > MAX_WITH_REQUEST) throw new Problem(`At most ${MAX_WITH_REQUEST} files and pictures can go with one request.`);
    // A name says where something is from, so no two are the same.
    const all = [...this.own(team), ...this.shared(team)];
    for (const s of sent as Sent[]) {
      const picture = s?.kind === "picture", name = this.clean(typeof s?.title === "string" ? s.title.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE - 5) : null, "A file's name", MAX_TITLE);
      const written = picture ? WITH_REQUEST : this.clean(s.text, name, MAX_FILE), data = picture ? this.jpeg(s.picture) : null;
      const title = this.freeTitle(all, name), id = this.add(team, picture ? "picture" : "file", title, written, null, null, null, run);
      if (data !== null) this.sql("INSERT INTO pictures (team_id, id, data) VALUES (?, ?, ?)", team, id, data);
      all.push({ title });
    }
  }

  /** What came with the request of one work, for its page. */
  ofRun(team: number, run: number): { id: number; kind: DocumentKind; title: string; size: number }[] {
    return this.withRun(team, run).map((d) => ({ id: Number(d.id), kind: kindOf(d), title: String(d.title), size: Number(d.size) }));
  }

  runDeleted(run: number): void {
    for (const d of this.sql("SELECT team_id AS id, id AS n FROM documents WHERE only_run = ? AND removed = 0", run)) this.remove(d, d.n);
  }

  remove(team: Row, id: unknown): { id: number } {
    this.sql("UPDATE documents SET removed = 1, title = '', text = '' WHERE team_id = ? AND id = ?", team.id, Number(id));
    this.sql("DELETE FROM pictures WHERE team_id = ? AND id = ?", team.id, Number(id));
    this.sql("DELETE FROM shares WHERE from_team = ? AND id = ?", team.id, Number(id));
    return { id: Number(id) };
  }

  removeAll(team: Row): void {
    for (const d of this.sql("SELECT id FROM documents WHERE team_id = ? AND removed = 0", team.id)) this.remove(team, d.id);
  }

  share(team: Row, id: unknown, to: Row): { id: number } {
    const d = this.own(Number(team.id)).find((x) => x.id === id);
    if (!d) throw new Problem("That isn't here any more. Reload the page.");
    if (to.id === team.id) throw new Problem("It already belongs to this team.");
    if (to.client_id !== team.client_id) throw new Problem("That team works for another client. Notes and files are never shared between clients.");
    if (this.readers(d).some((r) => r.id === to.id)) return { id: Number(id) };
    if (this.shared(Number(to.id)).length >= MAX_SHARED) throw new Problem(`${to.name} can already read ${MAX_SHARED} notes and files of other teams. Take one back first.`);
    this.sql("INSERT INTO shares (to_team, from_team, id, made_at) VALUES (?, ?, ?, ?)", to.id, team.id, d.id, this.now());
    return { id: Number(id) };
  }

  takeBack(team: Row, id: unknown, to: unknown): { id: number } {
    this.sql("DELETE FROM shares WHERE to_team = ? AND from_team = ? AND id = ?", Number(to), team.id, Number(id));
    return { id: Number(id) };
  }

  /** A removed team shares nothing any more, and reads nothing. */
  teamRemoved(team: number): void {
    this.sql("DELETE FROM shares WHERE from_team = ? OR to_team = ?", team, team);
  }

  // ---------- Inside ----------

  /** Text from the user. A key in it is refused rather than hidden: nobody should think the agents have it. */
  private clean(v: unknown, what: string, max: number): string {
    if (typeof v !== "string" || !v.trim()) throw new Problem(`${what} is empty.`);
    // A Word file, a picture or a PDF holds these. Text never does.
    if (/[\0-\x08\x0e-\x1f]/.test(v) || /^(?:%PDF|\{\\rtf)/.test(v)) throw new Problem(`${what} isn't plain text. Word and Excel files (.docx and .xlsx), PDFs with text in them, and text files such as .txt, .md and .csv work.`);
    if (v.length > max) throw new Problem(`${what} is too long (${v.length} characters, at most ${max}). ${max === MAX_FILE ? "Split it up, or leave out what the team doesn't need." : "Shorten it."}`);
    if (hideSecrets(v) !== v) throw new Problem(`${what} seems to hold a key or password. Take it out: an agent never needs one.`);
    return v.trim();
  }

  /** What the page made of the chosen picture. It is always shown and sent on as a JPEG, so nothing else is taken. */
  private jpeg(v: unknown): string {
    if (typeof v !== "string" || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v) || v.length % 4) throw new Problem("This picture isn't readable. Choose a JPEG or PNG.");
    if (v.length > MAX_PICTURE) throw new Problem("This picture is too big. Make it smaller, or show only the part that matters.");
    return v;
  }

  private own(team: number): Row[] {
    return this.sql(`SELECT ${LINE} FROM documents d WHERE d.team_id = ? AND d.removed = 0 AND d.only_run IS NULL ORDER BY d.id`, team);
  }

  private withRun(team: number, run: number): Row[] {
    return this.sql(`SELECT ${LINE} FROM documents d WHERE d.team_id = ? AND d.removed = 0 AND d.only_run = ? ORDER BY d.id`, team, run);
  }

  private shared(team: number): Row[] {
    return this.sql(`SELECT ${LINE}, f.name AS team ${SHARED} ORDER BY s.from_team, s.id`, team);
  }

  private freeTitle(all: Row[], title: string): string {
    let free = title;
    for (let i = 2; all.some((d) => String(d.title).toLowerCase() === free.toLowerCase()); i++) free = `${title} (${i})`;
    return free;
  }

  private add(team: number, kind: DocumentKind, title: string, written: string, agent: number | null, run: number | null, client: boolean | null = null, only: number | null = null): number {
    // Counted over removed ones too, so a number never comes back.
    const id = Number(this.sql("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM documents WHERE team_id = ?", team)[0].id);
    this.sql("INSERT INTO documents (team_id, id, kind, title, text, version, agent_id, run_id, changed_at, client, only_run) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)", team, id, kind, title, written, agent, run, this.now(), client === null ? null : Number(client), only);
    return id;
  }
}
