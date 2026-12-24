// Sits between the helper and an AI's program. If the helper is killed or crashes, this notices and stops the AI and
// everything it started, so no AI keeps working, and using the user's plan, for a result nobody will receive.
import { spawn } from "node:child_process";
import { NOT_STARTED, stopTree } from "./program.ts";

const [command, ...args] = process.argv.slice(2);
const child = spawn(command, args, { stdio: ["inherit", "inherit", "ignore"], windowsHide: true });

process.on("disconnect", () => {
  // Elsewhere than on Windows both are in one group, led by this program.
  if (process.platform !== "win32") stopTree(process.pid);
  else if (child.pid) stopTree(child.pid);
  process.exit(1);
});
child.on("error", () => process.exit(NOT_STARTED));
child.on("close", (code) => process.exit(code ?? 1));
