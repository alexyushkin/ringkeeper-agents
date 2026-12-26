import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

test("every word the helper says is plain", () => {
  const src = new URL("../src/", import.meta.url);
  for (const f of readdirSync(src)) {
    const strings = readFileSync(new URL(f, src), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\/?\*|import|export \{)/.test(l)).join("\n").match(/"[^"\n]*"|`[^`]*`/g) ?? [];
    // An option of the Claude or Codex program isn't something the helper says, nor is where and how Connect is reached,
    // nor the names of Mozilla's own file and of Claude's.
    const technical = (s: string) => s.startsWith('"--') || /^"Mcp-[A-Za-z-]+"$/.test(s) || s === "`${here}/mcp`" || s === '".mcp.json"' || s === "`${FROM}pdf.worker.min.mjs`";
    for (const s of strings.filter((s) => !technical(s))) assert.ok(!/\b(worker|runner|orchestrator|lease|checkpoint|schema|gateway|mcp)\b/i.test(s), `${f}: ${s}`);
  }
});
