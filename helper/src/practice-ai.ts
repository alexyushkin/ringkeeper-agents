// A made-up AI, as its own program: a question in, an answer out. It invents results and never goes online.
import { readdirSync, writeFileSync } from "node:fs";
import type { Brief } from "./ai.ts";
import { invent } from "./invent.ts";

const [which, slow, trouble] = process.argv.slice(2);
let input = "";
for await (const part of process.stdin.setEncoding("utf8")) input += part;
const brief = JSON.parse(input) as Brief;
// Like a real one, it can leave files behind and look at what is there.
const found = readdirSync(".");
writeFileSync(`${brief.kind}-${brief.n}.txt`, input);
if (trouble === "hang") writeFileSync("practice.pid", String(process.pid));
await new Promise((r) => setTimeout(r, trouble === "hang" ? 3_600_000 : Number(slow)));

const print = (v: unknown) => console.log(JSON.stringify(v));
if (trouble === "nonsense") console.log("I think the answer is probably fine {");
else if (which === "one") {
  print(trouble === "limit" ? { ended: "usage_limit", again_at: Date.now() + 3_600_000 } : trouble === "signed_out" || trouble === "key_refused" ? { ended: trouble } : trouble === "down" ? { ended: "overloaded" } : trouble === "model" ? { ended: "no_such_model" } : trouble === "failed" ? { ended: "error" } : { ended: "ok", answer: invent(which, brief, found, trouble) });
} else {
  print({ event: "started" });
  print(trouble === "limit" ? { event: "rate_limited", retry_after_seconds: 3600 } : trouble === "signed_out" ? { event: "error", code: "login_required" } : trouble === "key_refused" ? { event: "error", code: "invalid_key" } : trouble === "down" ? { event: "error", code: "unavailable" } : trouble === "model" ? { event: "error", code: "unknown_model" } : trouble === "failed" ? { event: "error" } : { event: "final", text: JSON.stringify(invent(which, brief, found, trouble)) });
}
