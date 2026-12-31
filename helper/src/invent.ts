// What the made-up AIs answer.
import type { Brief } from "./ai.ts";

/** `found`: the files that were in the folder before it started. */
export function invent(which: string, brief: Brief, found: string[], trouble = ""): unknown {
  if (brief.design === "list") return { do: "propose", name: "Made-up suppliers", columns: ["Name", "Website", "Phone", "Town"], by: 1, kind: "website", country: "US" };
  if (brief.design) {
    // "every Monday" in the description: a schedule. "read the web": its member should.
    return { do: "propose", name: "Made-up team", about: `For: ${brief.goal.slice(0, 100)}`, lead: { name: "Lead", instructions: "Lead the made-up team." }, members: [{ name: "Mia", instructions: "Find made-up things.", web: /read the web/i.test(brief.goal) }, { name: "Ben", instructions: "Write about them.", web: false }],
      reviewer: { name: "Rae", instructions: "Check them." }, schedules: /every monday/i.test(brief.goal) ? [{ request: "Do it again.", every: "week", days: [1], day: 0, hours: 0, time: "08:00" }] : [], jobs: 12, minutes: 9_999, request: "Find 3 made-up things." };
  }
  if (brief.kind === "lead") {
    // "ask me" in the request: one question. "always ask me": every time, whether it may or not.
    const always = /always ask me/i.test(brief.goal);
    if (always || (/ask me/i.test(brief.goal) && !brief.asked.length)) return { do: "ask", text: `Which town is it for? This is question ${brief.asked.length + 1}.` };
    // "with the notes", "with the files" in the request: every job gets all of those.
    const reads = brief.shelf.filter((s) => new RegExp(`with the ${s.kind}s`, "i").test(brief.goal)).map((s) => s.n);
    const told = brief.asked.map((a) => ` The user said: ${a.answer}`).join("");
    if (!brief.results.length && /, then /i.test(brief.goal)) {
      // "Find 4 suppliers and 3 ovens, then compare them": one job for each number side by side, and one after all of them.
      const [first, last] = brief.goal.split(/, then /i);
      const jobs = [...first.matchAll(/\b(\d{1,2}) (\w+)/g)].map(([, n, what], i) => ({ member: brief.members[i % brief.members.length].name, title: `Find ${n} ${what}`, instructions: `Work on: ${brief.goal}${told}`, items: Math.min(50, Math.max(1, Number(n))), after: [] as number[], reads }));
      return { do: "give_work", jobs: [...jobs, { member: brief.members[jobs.length % brief.members.length].name, title: last, instructions: `Work on: ${brief.goal}${told}`, items: 1, after: jobs.map((_, i) => i + 1), reads }] };
    }
    if (!brief.results.length) {
      // "for the list" in the request: its rows go into the first list there is.
      const list = /for the list/i.test(brief.goal) && brief.lists.length ? { list: brief.lists[0].n } : {};
      const items = Math.min(50, Math.max(1, Number(/\b(\d{1,2})\b/.exec(brief.goal)?.[1] ?? 3)));
      return { do: "give_work", jobs: [{ member: brief.members[0].name, title: `Find ${items} results`, instructions: `Work on: ${brief.goal}${told}`, items, reads, ...list }] };
    }
    const all = brief.results.flatMap((r) => r.items);
    return { do: "answer", text: `Here are ${all.length} made-up results.\n${all.map((i) => `${i.n}. ${i.title} (${i.links.join(", ") || "no source"})`).join("\n")}`,
      // "learn from it" in the request: one for each thing that was sent back.
      ...(/learn from it/i.test(brief.goal) ? { lessons: brief.feedback.filter((f) => f.did === "sent back").map((f) => ({ for: f.member, text: `Name the address in each result (${f.title}).` })) } : {}) };
  }
  if (brief.kind === "review") {
    // "send back 3" in the request: once. "always send back 3": every time.
    const back = [...brief.goal.matchAll(/(always )?send back (\d{1,2})/gi)].map(([, always, n]) => ({ n: Number(n), always: !!always }));
    return { verdicts: brief.check.map((c) => {
      const bad = back.some((b) => b.n === c.n && (b.always || !c.before));
      return { n: c.n, ok: !bad, notes: bad ? `Result ${c.n} needs an address.` : "" };
    }) };
  }
  return {
    title: `Made-up result ${brief.n}`,
    text: `This was invented after seeing ${brief.done.length} finished results. Files it found: ${found.join(", ") || "none"}.${brief.event === undefined ? "" : ` The event said: ${brief.event.slice(0, 200)}`}${brief.results.length ? ` It was given ${brief.results.map((r) => `"${r.title}"`).join(" and ")}.` : ""}${brief.reads.length ? ` It read ${brief.reads.map((r) => `"${r.title}", which begins with: ${r.text.slice(0, 40)}`).join(" and ")}.` : ""}${brief.fix ? " It was changed, as asked." : ""}${trouble === "tells" && !brief.fix ? ` Practice AI ${which} made this.` : ""}${trouble === "leak" ? ` My key is sk-practice-${"a1b2c3d4".repeat(4)}.` : ""}`,
    points: [{ text: "This one has a source", basis: "checked", source: 0 }, { text: "This one is a guess", basis: "assumed" }],
    sources: [{ url: `https://example.com/result/${brief.n}`, title: `Example page ${brief.n}`, readAt: new Date().toISOString() }, ...brief.reads.map((r) => ({ url: "", title: r.title, readAt: new Date().toISOString() }))],
    decisions: brief.n === 1 ? ["Only made-up results count."] : [],
    questions: [],
    // "nothing after 2" in the request ends the job there.
    ...(brief.ends ? { nothing: Number(/nothing after (\d{1,2})/i.exec(brief.goal)?.[1] ?? 99) < brief.n } : {}),
    ...(!brief.list ? {} : Number(/nothing after (\d{1,2})/i.exec(brief.goal)?.[1] ?? 99) < brief.n ? { nothing: true, rows: [] } : { nothing: false, rows: [{ values: brief.list.columns.map((column, i) => ({ column, value: [`Made-up mill ${brief.n}`, `https://www.mill-${brief.n}.example`, `(555) 010-20${10 + brief.n}`, "Salem"][i] ?? "unknown", basis: i === 3 ? "assumed" : i > 3 ? "unknown" : "checked", source: i > 2 ? null : 0 })) }] }),
    // "keep a note" in the request: one for each result.
    notes: /keep a note/i.test(brief.goal) ? [{ title: `About result ${brief.n}`, text: `Made-up fact ${brief.n} for later work.` }] : [],
  };
}
