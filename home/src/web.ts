// The internet from the home itself, for reading public pages while no computer is on. What may be opened is in shared/pages.ts.
// Checked on December 25, 2026 against https://developers.cloudflare.com/workers/runtime-apis/fetch and /workers/platform/limits:
// Cloudflare never lets a request reach a private address, whatever a name points to, and refuses an address in numbers.
// Every redirect counts as a request of its own, and one step may make 50 on the free plan.
import type { Send } from "./shared/chat.ts";
import type { Way } from "./shared/pages.ts";
import { ToolSays } from "./shared/tool.ts";

/** Less than on a computer: the home has little room, and shares it. */
const MOST = 1_500_000;
/** After these many requests the AI gets no more tools and is asked to finish. */
const ENOUGH = 36;
/** After these no page is opened. The rest is for finishing. */
const LAST = 42;

export const INTERNET: Way = {
  // An address in numbers never works here, public or not.
  allowed: () => false, ports: ["", "80", "443"], most: MOST,
  async get(u, signal) {
    // No cookies, and nothing of the user. Cloudflare itself adds a line (CF-Worker) that names where the home runs.
    const r = await fetch(u.href, { redirect: "manual", signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; RingkeeperAgents/0.1)", Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5", "Accept-Language": "en,*;q=0.5" } });
    return {
      status: r.status, header: (n) => r.headers.get(n), drop: () => void r.body?.cancel().catch(() => {}),
      async body(most) {
        const parts: Uint8Array[] = [];
        let size = 0;
        const from = r.body?.getReader();
        while (from && size <= most) {
          const { done, value } = await from.read();
          if (done) break;
          parts.push(value);
          size += value.length;
        }
        const cut = size > most;
        if (cut) void from!.cancel().catch(() => {});
        const bytes = new Uint8Array(Math.min(size, most));
        let at = 0;
        for (const p of parts) {
          bytes.set(p.subarray(0, bytes.length - at), at);
          at = Math.min(bytes.length, at + p.length);
        }
        return { bytes, cut };
      },
    };
  },
};

/** Counts what one step sends, so that it never runs into Cloudflare's limit in the middle of an answer. */
export function counted(send: Send, way: Way): { send: Send; way: Way; enough(): boolean } {
  let n = 0;
  return {
    enough: () => n >= ENOUGH,
    send: (...a) => (n++, send(...a)),
    way: { ...way, get: async (u, signal) => {
      if (n >= LAST) throw new ToolSays("You have used up what one step can look up. Finish with what you have, and say what is missing.");
      n++;
      return way.get(u, signal);
    } },
  };
}
