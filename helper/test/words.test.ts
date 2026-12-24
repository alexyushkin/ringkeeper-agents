import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

test("every word the helper says is plain", () => {
  const src = new URL("../src/", import.meta.url);
  for (const f of readdirSync(src)) {
    const strings = readFileSync(new URL(f, src), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\/?\*|import|export \{)/.test(l)).join("\n").match(/"[^"\n]*"|`[^`]*`/g) ?? [];
    for (const s of strings) assert.ok(!/\b(worker|runner|orchestrator|lease|checkpoint|schema|gateway|mcp)\b/i.test(s), `${f}: ${s}`);
  }
});
