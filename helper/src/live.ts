// The quiet connection to the home. It only ever says "look"; the work itself goes through ordinary calls.
import type { Settings } from "./store.ts";

export interface Live {
  readonly up: boolean;
  close(): void;
}

const PING = 60_000;

export function openLive(settings: Settings, onLook: () => void): Live {
  let socket: WebSocket | null = null;
  let up = false;
  let closed = false;
  let retry = 1_000;
  let heard = Date.now();
  let timer: NodeJS.Timeout | undefined;

  const connect = () => {
    if (closed) return;
    // Node's WebSocket takes headers; its types follow the browser's, which doesn't.
    const Socket = WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => WebSocket;
    const s = new Socket(`${settings.home.replace(/^http/, "ws")}/helper/live`, { headers: { Authorization: `Bearer ${settings.key}` } });
    socket = s;
    s.onopen = () => {
      up = true;
      retry = 1_000;
      heard = Date.now();
      // Something may have happened while it was down.
      onLook();
    };
    s.onmessage = (e) => {
      heard = Date.now();
      if (e.data === "look") onLook();
    };
    s.onclose = (e) => {
      if (socket !== s) return;
      // Another copy of this helper took over the connection. Don't fight over it.
      if (e.code === 4000) retry = 60_000;
      const was = up;
      socket = null;
      up = false;
      if (was) onLook();
      timer = setTimeout(connect, retry);
      retry = Math.min(retry * 2, 60_000);
    };
    s.onerror = () => {};
  };
  const ping = setInterval(() => {
    if (!socket || !up) return;
    // A connection can die without saying so, for example when a laptop sleeps.
    if (Date.now() - heard > 2.5 * PING) socket.close();
    else socket.send("ping");
  }, PING);
  connect();
  return {
    get up() {
      return up;
    },
    close() {
      closed = true;
      clearInterval(ping);
      clearTimeout(timer);
      socket?.close();
    },
  };
}
