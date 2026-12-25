// The only things the window can do. It has no access to files, programs or the network.
import { contextBridge, ipcRenderer } from "electron";
import type { Ask, Now } from "../../helper/src/desk.ts";
import type { UpdateShown } from "./updates.ts";
import type { Status } from "./words.ts";

export interface Shown {
  now: Now | null;
  status: Status;
  lines: { line: string; at: number }[];
  startWithComputer: boolean;
  version: string;
  update: UpdateShown;
  system: string;
}
const ask = async (name: string, ...a: unknown[]): Promise<any> => {
  const r = (await ipcRenderer.invoke(name, ...a)) as { value?: unknown; problem?: string };
  if (r.problem) throw new Error(r.problem);
  return r.value;
};
const agents = {
  shown: (): Promise<Shown> => ask("shown"),
  onShown: (hear: (s: Shown) => void) => void ipcRenderer.on("shown", (_, s: Shown) => hear(s)),
  ask: <T = null>(what: Ask): Promise<T> => ask("ask", what),
  startWithComputer: (on: boolean): Promise<null> => ask("start-with-computer", on),
  update: (what: "check" | "install"): Promise<null> => ask("update", what),
  go: (where: string): Promise<null> => ask("go", where),
  /** Copies the home's address, or a text for the user's AI app. The window can't copy anything else. */
  copy: (what: "for-ai" | "phone-for-ai" | "address"): Promise<null> => ask("copy", what),
};
export type Agents = typeof agents;
contextBridge.exposeInMainWorld("agents", agents);
