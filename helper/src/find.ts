// Finds an AI's own program where the user installed it. Always a full path, never a bare name: Windows would also look
// in the folder the AI works in, where the AI itself could have put a program.
import { accessSync, constants, existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

/** The command to run, first the program and then what always follows it. null: it isn't installed. */
export type Program = string[];

/** Where the official installers of Claude and Codex, npm, winget and Homebrew put programs. One started from a window, or
 * when the computer starts, often doesn't get the list of folders a terminal has. */
export function usualPlaces(env: NodeJS.ProcessEnv = process.env, windows = process.platform === "win32", home = homedir()): string[] {
  if (!windows) return [join(home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
  const [local, roaming] = [env.LOCALAPPDATA ?? join(home, "AppData", "Local"), env.APPDATA ?? join(home, "AppData", "Roaming")];
  return [join(home, ".local", "bin"), join(local, "Programs", "OpenAI", "Codex", "bin"), join(roaming, "npm"), join(local, "Microsoft", "WinGet", "Links")];
}

/** The user's own list comes first, so what a terminal would start is what the helper starts. */
export function widerPath(path = process.env.PATH ?? "", places = usualPlaces()): string {
  const have = path.split(delimiter).filter(Boolean);
  return [...have, ...places.filter((p) => !have.includes(p))].join(delimiter);
}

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
