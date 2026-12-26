/** The version of the home, the helper and the app: they are always released together. A test compares it with package.json. */
export const VERSION = "0.1.13";

/** Is a a newer version than b? */
export function newer(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
