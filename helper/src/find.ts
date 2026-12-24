// Finds an AI's own program where the user installed it. Always a full path, never a bare name: Windows would also look
// in the folder the AI works in, where the AI itself could have put a program.
import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

/** The command to run, first the program and then what always follows it. null: it isn't installed. */
export type Program = string[];

/** `inNpm` is where npm puts the real program: on Windows the command itself is only a script, which can't be run
 * without a command line. */
export function findProgram(name: string, inNpm: string, path = process.env.PATH ?? ""): Program | null {
  for (const dir of path.split(delimiter).filter(isAbsolute)) {
    if (process.platform === "win32") {
      if (existsSync(join(dir, `${name}.exe`))) return [join(dir, `${name}.exe`)];
      const real = join(dir, "node_modules", inNpm);
      if (existsSync(join(dir, `${name}.cmd`)) && existsSync(real)) return real.endsWith(".js") ? [process.execPath, real] : [real];
    } else {
      try {
        accessSync(join(dir, name), constants.X_OK);
        return [join(dir, name)];
      } catch {
        // Not here.
      }
    }
  }
  return null;
}
