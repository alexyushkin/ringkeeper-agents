// The home on Cloudflare's own simulator (on this computer, no account), and the calls the page makes.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import type { Overview, RunPage } from "../../home/src/core.ts";
import { everything, newFolder, removeFolder, runHelper, until } from "./kit.ts";

const HOME = fileURLToPath(new URL("../../home/", import.meta.url));
export const PASSWORD = "a-made-up-password";
/** How long this home waits for a silent helper. The real one waits 5 minutes. */
export const HOLD_SECONDS = 6;

const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = (s.address() as AddressInfo).port;
    s.close(() => done(p));
  });
});

export class SimulatedHome {
  url = "";
  private cookie = "";
  private simulator!: ChildProcess;
  private readonly folders: string[] = [];
  private readonly children: ChildProcess[] = [];
  private readonly data = this.folder();
  private readonly alertsTo: string;
  private readonly router: string;
  private readonly updates: string;
  /** Where the home's code is. An update moves it to a newer one. */
  private code: { folder: string; settings: string };

  /** alertsTo: a made-up place that takes alerts for phones. router: a made-up OpenRouter for the home itself.
   * updates: a made-up GitHub and Cloudflare. code: a built copy of a released home, in place of this repo's. */
  constructor(alertsTo = "", router = "", updates = "", code = { folder: HOME, settings: "wrangler.jsonc" }) {
    this.alertsTo = alertsTo;
    this.router = router;
    this.updates = updates;
    this.code = code;
  }

  async open(): Promise<this> {
    this.url = `http://127.0.0.1:${await freePort()}`;
    await this.startHome();
    const r = await fetch(`${this.url}/sign-in`, { method: "POST", redirect: "manual", headers: { Origin: this.url }, body: new URLSearchParams({ password: PASSWORD }) });
    assert.equal(r.status, 303);
    this.cookie = r.headers.get("set-cookie")!.split(";")[0];
    return this;
  }

  /** Stops the home and starts it on the same data, as an update does. */
  async restart(): Promise<void> {
    await this.stopHome();
    await this.startHome();
  }

  /** Another version starts on the same data, as when Cloudflare has built one. */
  async moveTo(code: { folder: string; settings: string }): Promise<void> {
    await this.stopHome();
    this.code = code;
    await this.startHome();
  }

  async close(): Promise<void> {
    for (const c of this.children) c.kill("SIGKILL");
    if (this.simulator?.exitCode === null) await this.stopHome();
    await Promise.all(this.folders.map(removeFolder));
  }

  async api<T>(path: string, body?: unknown): Promise<T> {
    const r = await fetch(`${this.url}/api/${path}`, { headers: { Cookie: this.cookie, Origin: this.url }, ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });
    assert.equal(r.status, 200, path);
    return (await r.json()) as T;
  }

  /** Pairs a computer with the real program and gives back its folder. */
  async addComputer(name: string, ...ais: ("one" | "two")[]): Promise<string> {
    const f = this.folder();
    const { code } = await this.api<{ code: string }>("pairing", {});
    const p = runHelper(["pair", this.url, code, "--name", name, ...ais.flatMap((a) => ["--ai", a]), "--folder", f]);
    assert.equal(await p.ended, 0, p.out());
    return f;
  }

  start(folder: string): ReturnType<typeof runHelper> {
    const h = runHelper(["start", "--folder", folder]);
    this.children.push(h.child);
    return h;
  }

  ask = (request: string, team = 1) => this.api<{ id: number }>("runs", { team, request, once: crypto.randomUUID() });
  page = (run: number) => this.api<RunPage>(`runs/${run}`);
  edit = async (what: string, sent: Record<string, unknown>) => (await this.api<{ id: number }>(`edit/${what}`, sent)).id;
  helper = async (name: string) => (await this.api<Overview>("overview")).helpers.find((h) => h.name === name);
  online = async (name: string) => !!(await this.helper(name))?.online;

  /** Everything Cloudflare's simulator keeps on disk for this home, as it is there. The home is stopped meanwhile:
   * Windows doesn't let anybody read a file the simulator is writing, also for a moment after it ended. */
  async stored(): Promise<string> {
    await this.stopHome();
    const all = await until("the simulator to let go of its files", () => {
      try {
        return [everything(this.data)];
      } catch (e) {
        if (["EBUSY", "EPERM", "ENOENT"].includes((e as NodeJS.ErrnoException).code ?? "")) return null;
        throw e;
      }
    });
    await this.startHome();
    return all[0];
  }

  private folder(): string {
    const f = newFolder();
    this.folders.push(f);
    return f;
  }

  private async startHome(): Promise<void> {
    const { port } = new URL(this.url);
    const simulator = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--config", this.code.settings, "--local", "--ip", "127.0.0.1", "--port", port, "--inspector-port", "0", "--persist-to", this.data,
      "--var", `HOME_PASSWORD:${PASSWORD}`, "--var", `TEST_HOLD_SECONDS:${HOLD_SECONDS}`, "--var", "TEST_MEASURE:1", ...(this.router ? ["--var", `TEST_OPENROUTER:${this.router}`] : []), ...(this.updates ? ["--var", `TEST_UPDATES:${this.updates}`] : []), ...(this.alertsTo ? ["--var", `TEST_ALERTS_TO:${this.alertsTo}`, "--var", "TEST_TOLD_SECONDS:3"] : [])], {
      cwd: this.code.folder, windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"],
      // The simulator keeps traces of its own next to the home's data, whatever the home's settings say. Real homes have none.
      env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", NO_COLOR: "1", X_LOCAL_OBSERVABILITY: "false" },
    });
    this.simulator = simulator;
    let out = "";
    simulator.stdout!.on("data", (d) => (out += d));
    simulator.stderr!.on("data", (d) => (out += d));
    await until("the simulator", async () => {
      if (simulator.exitCode !== null) throw new Error(`The simulator stopped:\n${out}`);
      return fetch(this.url).then((r) => r.ok, () => false);
    }, 60);
  }

  private async stopHome(): Promise<void> {
    const gone = new Promise((r) => this.simulator.once("close", r));
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(this.simulator.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-this.simulator.pid!, "SIGKILL");
    await gone;
  }
}
