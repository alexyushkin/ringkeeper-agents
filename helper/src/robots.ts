// What a site asks of programs in its robots.txt, read as https://www.rfc-editor.org/rfc/rfc9309 says. A wish, not a lock:
// a page the user named in the request is opened anyway, as a browser would.
/** The name a site can use for this program, or it means all with a star. */
const NAME = "ringkeeperagents";

/** Letters outside of ASCII are written the way an address has them. */
const written = (path: string) => path.replace(/[^\x21-\x7e]+/g, (s) => encodeURIComponent(s.toWellFormed())).replace(/%[0-9a-f]{2}/gi, (c) => c.toUpperCase());

/** * stands for anything, and $ at the end for the end. Without either it is how the path begins. */
function fits(rule: string, path: string): boolean {
  const whole = rule.endsWith("$"), parts = (whole ? rule.slice(0, -1) : rule).split("*");
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const p of parts.slice(1, whole ? -1 : undefined)) {
    const found = path.indexOf(p, at);
    if (found < 0) return false;
    at = found + p.length;
  }
  if (!whole) return true;
  const last = parts.length > 1 ? parts.at(-1)! : "";
  return parts.length > 1 ? path.length - last.length >= at && path.endsWith(last) : path.length === at;
}

/** Whether the site lets programs like this one read an address of it. The longest rule that fits counts, and of two the one that allows. */
export function allows(robots: string, address: string): boolean {
  const u = new URL(address), path = written(u.pathname + u.search);
  const groups: { names: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let naming = false;
  for (const line of robots.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*([^#]*)/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2].trim();
    if (key === "user-agent") {
      if (!naming) groups.push({ names: [], rules: [] });
      groups.at(-1)!.names.push(value.split(/[/\s]/)[0].toLowerCase());
      naming = true;
    } else if (key === "allow" || key === "disallow") {
      naming = false;
      if (value) groups.at(-1)?.rules.push({ allow: key === "allow", path: written(value) });
    }
  }
  const named = groups.filter((g) => g.names.includes(NAME)), mine = named.length ? named : groups.filter((g) => g.names.includes("*"));
  const best = mine.flatMap((g) => g.rules).filter((r) => fits(r.path, path)).toSorted((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
  return !best || best.allow;
}
