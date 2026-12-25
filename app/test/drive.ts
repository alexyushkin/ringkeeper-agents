// Drives the real app from outside, the way a browser's own tools do. Nothing in the app is made for tests, apart from the
// folder it works in.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { writeFileSync } from "node:fs";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until<T>(what: string, look: () => T | Promise<T>, seconds = 60): Promise<NonNullable<T>> {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    let v: T | undefined;
    try {
      v = await look();
    } catch (e) {
      if (Date.now() > end) throw e;
    }
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Waited ${seconds} seconds for: ${what}`);
    await sleep(100);
  }
}

export async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

export class Driven {
  readonly child: ChildProcess;
  readonly ended: Promise<number | null>;
  out = "";
  private readonly port: number;

  private constructor(child: ChildProcess, port: number) {
    this.child = child;
    this.port = port;
    this.ended = new Promise((r) => child.on("exit", (c) => r(c)));
    for (const s of [child.stdout, child.stderr]) s?.setEncoding("utf8").on("data", (d: string) => (this.out += d));
  }

  static async start(command: string, args: string[], env: Record<string, string> = {}): Promise<Driven> {
    const port = await freePort();
    return new Driven(spawn(command, [...args, `--remote-debugging-port=${port}`], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] }), port);
  }

  private async tell(method: string, params: object): Promise<any> {
    const pages = (await (await fetch(`http://127.0.0.1:${this.port}/json/list`)).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[];
    const page = pages.find((p) => p.type === "page" && p.url.startsWith("app://"));
    if (!page) throw new Error("The window isn't open.");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    try {
      await new Promise((done, no) => {
        ws.onopen = done;
        ws.onerror = no;
      });
      return await new Promise((done, no) => {
        ws.onmessage = (e) => {
          const m = JSON.parse(String(e.data)) as { result?: any; error?: { message: string } };
          if (m.error) no(new Error(m.error.message));
          else done(m.result);
        };
        ws.onclose = () => no(new Error("The window closed."));
        ws.send(JSON.stringify({ id: 1, method, params }));
      });
    } finally {
      ws.close();
    }
  }

  async run<T>(code: string): Promise<T> {
    const r = await this.tell("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  }

  text = () => this.run<string>("document.body.innerText");
  see = (what: RegExp, seconds?: number) => until(`"${what.source}" in the window`, async () => what.test(await this.text()), seconds).catch(async (e: Error) => {
    throw new Error(`${e.message}\nThe window says:\n${await this.text().catch(() => "nothing: it isn't open")}\n${this.out.slice(-2000)}`);
  });
  type = (id: string, value: string) => this.run(`{ const e = document.getElementById(${JSON.stringify(id)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("change")); }`);
  tick = (id: string) => this.run(`document.getElementById(${JSON.stringify(id)}).click()`);
  press = (label: string) => this.run(`{ const b = [...document.querySelectorAll("button")].find((x) => x.textContent === ${JSON.stringify(label)}); if (!b) throw new Error("There is no button " + ${JSON.stringify(label)}); b.click(); }`);
  async picture(file: string): Promise<void> {
    writeFileSync(file, Buffer.from((await this.tell("Page.captureScreenshot", { format: "png" })).data, "base64"));
  }
}
