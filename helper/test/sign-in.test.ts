import assert from "node:assert/strict";
import { test } from "node:test";
import { openSignIn, signInWindow } from "../src/sign-in.ts";

test("the sign-in is the official program's own, in a window of its own", () => {
  assert.deepEqual(signInWindow("Claude", ["C:\\Users\\Ann & Bo\\claude.exe"], "F", "win32"), { command: "cmd.exe", args: ["/d", "/c", "start", '"Sign in to Claude"', '"C:\\Users\\Ann & Bo\\claude.exe"', '"auth"', '"login"'], asIs: true });
  assert.throws(() => signInWindow("Claude", ["C:\\%PATH%\\claude.exe"], "F", "win32"), /in a terminal/);
  const mac = signInWindow("Codex", ["/node", "/it's/codex.js"], "/f", "darwin");
  assert.deepEqual([mac.command, mac.file!.text], ["/usr/bin/open", "#!/bin/sh\nexec '/node' '/it'\\''s/codex.js' 'login'\n"]);
  assert.throws(() => signInWindow("Codex", ["/codex"], "/f", "linux"), /in a terminal/);
});

test("nothing else can be opened with it", async () => {
  await assert.rejects(openSignIn("OpenRouter", "F"), /no sign-in here/);
  await assert.rejects(openSignIn("toString", "F"), /no sign-in here/);
});
