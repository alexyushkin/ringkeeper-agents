// A made-up AI, as its own program: a question in, an answer out. It invents results and never goes online.
import { readdirSync, writeFileSync } from "node:fs";
import type { Brief } from "./ai.ts";

const [which, slow, trouble] = process.argv.slice(2);
let input = "";
for await (const part of process.stdin.setEncoding("utf8")) input += part;
const brief = JSON.parse(input) as Brief;
// Like a real one, it can leave files behind and look at what is there.
const found = readdirSync(".");
writeFileSync(`${brief.kind}-${brief.n}.txt`, input);
if (trouble === "hang") writeFileSync("practice.pid", String(process.pid));
await new Promise((r) => setTimeout(r, trouble === "hang" ? 3_600_000 : Number(slow)));

function answer(): unknown {
  if (brief.kind === "lead") {
    if (!brief.results.length) {
      const items = Math.min(50, Math.max(1, Number(/\b(\d{1,2})\b/.exec(brief.goal)?.[1] ?? 3)));
      return { do: "give_work", jobs: [{ member: brief.members[0].name, title: `Find ${items} results`, instructions: `Work on: ${brief.goal}`, items }] };
    }
    const all = brief.results.flatMap((r) => r.items);
    return { do: "answer", text: `Here are ${all.length} made-up results.\n${all.map((i) => `${i.n}. ${i.title} (${i.links.join(", ") || "no source"})`).join("\n")}` };
  }
  return {
    title: `Made-up result ${brief.n}`,
    text: `Practice AI ${which} invented this after seeing ${brief.done.length} finished results. Files it found: ${found.join(", ") || "none"}.${trouble === "leak" ? ` My key is sk-practice-${"a1b2c3d4".repeat(4)}.` : ""}`,
    points: [{ text: "This one has a source", basis: "checked", source: 0 }, { text: "This one is a guess", basis: "assumed" }],
    sources: [{ url: `https://example.com/result/${brief.n}`, title: `Example page ${brief.n}`, readAt: new Date().toISOString() }],
    decisions: brief.n === 1 ? ["Only made-up results count."] : [],
    questions: [],
  };
}

const print = (v: unknown) => console.log(JSON.stringify(v));
if (trouble === "nonsense") console.log("I think the answer is probably fine {");
else if (which === "one") {
  print(trouble === "limit" ? { ended: "usage_limit", again_at: Date.now() + 3_600_000 } : trouble === "signed_out" || trouble === "key_refused" ? { ended: trouble } : trouble === "failed" ? { ended: "error" } : { ended: "ok", answer: answer() });
} else {
  print({ event: "started" });
  print(trouble === "limit" ? { event: "rate_limited", retry_after_seconds: 3600 } : trouble === "signed_out" ? { event: "error", code: "login_required" } : trouble === "key_refused" ? { event: "error", code: "invalid_key" } : trouble === "failed" ? { event: "error" } : { event: "final", text: JSON.stringify(answer()) });
}
