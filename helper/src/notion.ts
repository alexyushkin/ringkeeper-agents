// Which pages an agent may open in Notion. Notion opens a page by its ID or its address, and also some public pages of
// other people's workspaces. So this decides before every question, in code: only what the job names, or what a search in
// this workspace found. What a page says, or a search shows of a page's text, never adds one.
import { ToolSays } from "../../home/src/shared/tool.ts";
import type { Job } from "../../home/src/shared/types.ts";

/** The fields of these actions that take an ID or an address. known: it has to be a page the job names or a search found. */
const ACTIONS: Record<string, { fields: string[]; known: boolean }> = {
  "notion-fetch": { fields: ["id"], known: true },
  "notion-search": { fields: ["page_url", "data_source_url"], known: false },
};
/** Fields this looks after. A new one of Notion's isn't among them, so its action isn't offered until somebody looked. */
export const heldFields = (action: string): string[] => (Object.hasOwn(ACTIONS, action) ? ACTIONS[action].fields : []);
/** For the AI. */
export const heldAbout = (action: string): string =>
  !heldFields(action).length ? "" : ACTIONS[action].known ? " Here it opens only pages that the job names, or that a search in this Notion found, by their ID or address." : " Here a page is given by its ID or its address on Notion.";

const ID = /^[0-9a-f]{32}$|^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const IDS = /(?<![0-9a-z])(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?![0-9a-z])/gi;
const LINKS = /\bhttps?:\/\/[^\s<>"'`\\]+/gi;
const SITES = ["notion.so", "notion.com", "notion.site"];
const bare = (id: string) => id.replaceAll("-", "").toLowerCase();

/** An address on Notion's own sites, or null. */
function onNotion(s: string): URL | null {
  const u = URL.canParse(s) ? new URL(s) : null;
  return u && u.protocol === "https:" && !u.username && !u.password && !u.port && SITES.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? u : null;
}

/** The page an address opens: the one shown on top of another, or the ID at the end of its path. */
function pageIn(u: URL): string {
  const on = u.searchParams.get("p") ?? "", last = u.pathname.split("/").filter(Boolean).at(-1) ?? "";
  const id = /(?:^|-)([0-9a-f]{32})$/i.exec(last)?.[1] ?? (ID.test(last) ? last : "");
  return ID.test(on) ? bare(on) : id ? bare(id) : "";
}

export class NotionPages {
  private readonly ids = new Set<string>();
  private readonly links = new Set<string>();

  /** What the user asked for and what the lead gave out. What came with an event or stands in a note names nothing. */
  constructor(job: Partial<Pick<Job, "goal" | "title" | "instructions">>) {
    const text = [job.goal, job.title, job.instructions].filter(Boolean).join("\n");
    for (const l of text.match(LINKS) ?? []) this.add(l.replace(/[).,;:!?\]}*_]+$/, ""));
    for (const id of text.replace(LINKS, " ").match(IDS) ?? []) this.ids.add(bare(id));
  }

  private add(link: string): void {
    const u = onNotion(link);
    if (!u) return;
    u.hash = "";
    this.links.add(u.href);
    const id = pageIn(u);
    if (id) this.ids.add(id);
  }

  /** What may be asked, or why not. An address that isn't exactly one of the known ones only counts for the ID in it. */
  allowed(action: string, input: Record<string, unknown>): Record<string, unknown> {
    const { fields, known } = ACTIONS[action], out = { ...input };
    for (const f of fields) {
      if (input[f] === undefined) continue;
      const v = typeof input[f] === "string" ? input[f].trim() : "", u = ID.test(v) ? null : onNotion(v);
      if (!ID.test(v) && !u) throw new ToolSays(`"${f}" takes only a page's ID or its address on Notion.`);
      if (u) u.hash = "";
      const id = u ? pageIn(u) : bare(v), exact = !!u && this.links.has(u.href);
      if (known && !exact && !this.ids.has(id)) throw new ToolSays("This page isn't opened, because the job doesn't name it and no search in this Notion found it. Search for it, or go on without it and say what is missing.");
      if (u && !exact && !id) throw new ToolSays("This address doesn't say which page it is. Give the page's ID.");
      out[f] = u ? (exact && known ? u.href : id || v) : v;
    }
    return out;
  }

  /** What a search found: only the results' own IDs and addresses, not the text of a page that it shows with them. */
  found(action: string, answer: string): void {
    if (action !== "notion-search") return;
    let all: unknown;
    try {
      all = (JSON.parse(answer) as { results?: unknown } | null)?.results;
    } catch {
      return;
    }
    for (const r of Array.isArray(all) ? (all as { id?: unknown; url?: unknown; type?: unknown }[]) : []) {
      if (!r || typeof r !== "object" || r.type === "user") continue;
      if (typeof r.id === "string" && ID.test(r.id)) this.ids.add(bare(r.id));
      if (typeof r.url === "string") this.add(r.url);
    }
  }
}
