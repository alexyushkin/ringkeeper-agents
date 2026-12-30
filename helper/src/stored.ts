// Actions that take a web address only to write it down, such as the source of a fact, and never open it. Tools that take
// an address aren't offered, because one that opens it could carry client data out. That a service says it reaches nothing
// outside isn't enough: actions that make sign-in settings or call other services say so too. So each action is named here,
// with the exact fields, once somebody looked at it. An address anywhere else in it, or a word that it opens one, and it
// stays out. All of them are changes, so each one waits for the user, who sees every address before it is sent. They are
// also the only ones the user may let in without being asked: they write something down for the user's own review, and
// none of them sends, deletes, pays or approves anything. A new name here needs that looked at too.
import { addressPlaces, kindOf } from "./reads.ts";
import type { Shown } from "./reads.ts";

const STORED: Record<string, string[]> = {
  submit_prospect: ["sources.url"],
  enrich_prospect: ["updates.sources.url"],
  save_research_brief: ["brief.facts.url", "brief.demoUrl", ...["evidence", "timing", "fit", "contact"].map((s) => `brief.scoring.${s}.sourceUrl`)],
  stage_outreach_draft: ["draft.sourceUrl", "draft.demoUrl"],
};
const OPENS = /\b(?:open|fetch|visit|crawl|scrape|brows|download|load|screenshot|render|preview|ping|request|follow)(?:s|es|ing)?\b/i;

/** Whether every address this takes is only kept. */
export function onlyStores(t: Shown): boolean {
  const known = Object.hasOwn(STORED, t.name) ? STORED[t.name] : [], places = addressPlaces(t.input);
  const m = t.marks && typeof t.marks === "object" ? (t.marks as Record<string, unknown>) : {};
  return places.length > 0 && places.every((p) => known.includes(p)) && kindOf(t) === "change" && t.connect === "change"
    && m.openWorldHint === false && m.destructiveHint === false && m.readOnlyHint === false && !OPENS.test(t.about);
}
