// Stands in for the app in tests: it starts the same part of the helper as the app does, keeps its keys and hears what to show.
import { fork } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Ask, FromDesk, Now } from "../src/desk.ts";
import { until } from "./kit.ts";

const DESK = fileURLToPath(new URL("../src/desk.ts", import.meta.url));

export class DeskApp {
  keys: Record<string, string>;
  /** What the system's key store says when it can't keep something. */
  refuses = "";
  now: Now | null = null;
  lines: string[] = [];
  readonly child: ChildProcess;
  readonly ended: Promise<number | null>;
  private count = 0;
  private readonly waiting = new Map<number, (m: { value?: unknown; problem?: string }) => void>();

  constructor(folder: string, services = "", keys: Record<string, string> = {}, comeBack: string[] = [], connect = join(tmpdir(), "no-connect-here"), vendors = "") {
    this.keys = keys;
    this.child = fork(DESK, [folder, ...comeBack], { silent: true, env: { ...process.env, RINGKEEPER_DATA_DIR: connect, ...(services ? { RINGKEEPER_AGENTS_TEST_OPENROUTER: services, OLLAMA_HOST: services } : {}), ...(vendors ? { RINGKEEPER_AGENTS_TEST_VENDORS: vendors } : {}) } });
    this.ended = new Promise((r) => this.child.on("exit", (c) => r(c)));
    this.child.on("message", (m: FromDesk) => {
      if ("now" in m) this.now = m.now;
      else if ("line" in m) this.lines.push(m.line);
      else if ("keep" in m) {
        if (!this.refuses) this.keys = m.keys;
        this.child.send({ kept: m.keep, ...(this.refuses ? { problem: this.refuses } : {}) });
      } else this.waiting.get(m.answer)?.(m);
    });
    void this.ask({ do: "open", keys }).catch(() => {});
  }

  async ask<T>(what: Ask): Promise<T> {
    const n = ++this.count;
    const m = await new Promise<{ value?: unknown; problem?: string }>((r) => {
      this.waiting.set(n, r);
      void this.ended.then(() => r({ problem: "The program ended." }));
      this.child.send({ ask: n, what });
    });
    if (m.problem) throw new Error(m.problem);
    return m.value as T;
  }

  show = (what: string, look: (n: Now) => unknown) => until(what, () => this.now && look(this.now));
}
