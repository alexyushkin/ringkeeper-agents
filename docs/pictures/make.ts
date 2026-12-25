// Makes the pictures in the README, from a made-up home with made-up AIs, clients and services. Nothing real is asked.
//   node docs/pictures/make.ts        (needs Microsoft Edge or Chrome; BROWSER names another one)
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PASSWORD, startLocalHome } from "../../home/test/local-home.ts";
import type { Ai } from "../../helper/src/ai.ts";
import { HomeClient } from "../../helper/src/client.ts";
import { Connect } from "../../helper/src/connect.ts";
import { Helper } from "../../helper/src/helper.ts";
import { Store } from "../../helper/src/store.ts";
import type { Offer } from "../../helper/src/tools.ts";
import { fakeConnect } from "../../helper/test/fake-connect.ts";
import { FAST, newFolder, quickAi, removeFolder, sleep, until } from "../../helper/test/kit.ts";

const HERE = import.meta.dirname;
const BROWSERS = [process.env.BROWSER, "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"];
const LIST = "airtable__list_orders", UPDATE = "airtable__update_order";
const shape = { type: "object", properties: { order: { type: "number" }, sacks: { type: "number" }, delivery: { type: "string" } } };
const ORDERS = [{ order: 7, customer: "Corner Cafe", sacks: 7, delivery: "8 January" }, { order: 8, customer: "Hill School", sacks: 4, delivery: "11 January" }];

const use = async (offer: Offer, name: string, input: object): Promise<string> => {
  const r = await fetch(offer.url, { method: "POST", headers: { Authorization: `Bearer ${offer.key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }) });
  return ((await r.json()) as { result: { content: { text: string }[] } }).result.content[0].text;
};
/** Does what a careful AI would. */
const careful = (name: string): Ai => ({ ...quickAi("one"), name, ask: async (brief, dir, signal, offer) => {
  const answer = (value: object) => ({ status: "ok" as const, value });
  if (brief.kind === "review") return quickAi("one").ask(brief, dir, signal);
  if (brief.kind === "lead") {
    if (brief.results.length) return answer({ do: "answer", text: "Paper bags for the bakery cost least at Mill and Reed: 0.04 a bag from 5,000 bags, delivered in 6 days.\n\nPalm Paper is faster, 2 days, at 0.06 a bag." });
    if (/order 7/.test(brief.goal)) return answer({ do: "give_work", jobs: [{ member: "Mia", title: "Bring order 7 up to date", instructions: "Corner Cafe wants 12 sacks.", items: 1 }] });
    return answer({ do: "give_work", jobs: [{ member: "Ben", title: "Find suppliers", instructions: "With price and delivery time.", items: 2 }] });
  }
  const result = (title: string, text: string, source: { url: string; title: string }) => answer({ title, text, points: [{ text, basis: "checked", source: 0 }], sources: [{ ...source, readAt: "2026-12-24" }], decisions: [], questions: [] });
  if (brief.member.name === "Mia") {
    await use(offer!, brief.tools[0], { order: 7 });
    await use(offer!, brief.asks[0], { why: "Corner Cafe asked for 12 sacks instead of 7. The delivery day stays the same.", change: { order: 7, sacks: 12, delivery: "8 January" }, look: { tool: brief.tools[0], input: { order: 7 } } });
    return result("Order 7", "Order 7 now has 12 sacks.", { url: "", title: brief.tools[0] });
  }
  return brief.n === 1 ? result("Mill and Reed", "0.04 a bag from 5,000 bags. Delivered in 6 days.", { url: "https://mill-and-reed.example.com/prices", title: "Mill and Reed: prices" })
    : result("Palm Paper", "0.06 a bag from 1,000 bags. Delivered in 2 days.", { url: "https://palm-paper.example.com/bags", title: "Palm Paper: bags" });
} });

const home = await startLocalHome();
const folder = newFolder(), profile = newFolder();
const fake = await fakeConnect(folder, [{ id: "harbor", name: "Harbor Bakery", tools: [
  { name: LIST, from: "Airtable", about: "Lists the orders.", input: shape, answer: () => JSON.stringify({ orders: ORDERS }) }, { name: UPDATE, from: "Airtable", about: "Changes an order.", input: shape },
] }]);
const { core } = home;
// A made-up home has no live connections, so it is told who would be connected.
const overview = core.overview.bind(core);
core.overview = () => overview(overview().helpers.map((h) => h.id));
const edit = (what: string, v: object) => core.edit(what, v as Record<string, unknown>) as { id: number };
const made = edit("add-team", { name: "Orders and suppliers", newClient: "Harbor Bakery", reviewer: true }) as unknown;
const team = typeof made === "number" ? made : (made as { id: number }).id;
edit("add-team", { name: "Newsletter", newClient: "Sunny Travel", reviewer: false });
edit("save-agent", { team, name: "Ben", instructions: "Finds suppliers and compares them. Always says where a price is from.", mainAi: "any" });
const { client, agents } = core.teamPage(team)!;
const store = new Store(folder);
core.addPairing((await import("node:crypto")).createHash("sha256").update("ABCDEFGH").digest("hex"));
await store.saveSettings({ ...(await HomeClient.pair(home.url, "ABCDEFGH", "Office PC", ["Claude", "Codex"], 2)), links: [{ client: client.id, clientName: "Harbor Bakery", id: "harbor", name: "Harbor Bakery" }] });
const helper = new Helper({ store, client: new HomeClient(store.settings()!), key: store.settings()!.key, ais: [careful("Claude"), careful("Codex")], atOnce: 2, say: () => {}, timing: FAST, connect: new Connect(() => store.settings()!.links!, folder) });
const done = helper.run();
await until("the client's tools", () => core.teamPage(team)!.offers.length);
edit("save-tools", { team, agent: agents.find((a) => a.name === "Mia")!.id, before: { tools: [], asks: [] }, tools: [LIST], asks: [UPDATE] });
const first = core.ask(team, "Find paper bags for the bakery. Which supplier is cheapest, and which is fastest?", "picture-one").id;
await until("the first answer", () => core.runPage(first)!.status === "done");
edit("save-schedule", { team, request: "Look for new orders and tell me what is missing", every: "weekdays", time: "08:00", tz: "Europe/London" });
core.ask(team, "Corner Cafe wants 12 sacks instead of 7. Bring order 7 up to date", "picture-two");
await until("the question", () => core.overview().needs.length);

const browser = spawn(BROWSERS.find((b) => b && existsSync(b))!, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const address = await new Promise<string>((ok) => browser.stderr!.setEncoding("utf8").on("data", (d: string) => /DevTools listening on ws:\/\/([^/]+)/.exec(d)?.[1] && ok(/ws:\/\/([^/]+)/.exec(d)![1])));
const page = ((await (await fetch(`http://${address}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[]).find((p) => p.type === "page")!;
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const tell = (method: string, params: object = {}) => new Promise<any>((ok) => {
  const id = ++n;
  const hear = (e: MessageEvent) => {
    const m = JSON.parse(String(e.data)) as { id?: number; result?: unknown };
    if (m.id !== id) return;
    ws.removeEventListener("message", hear);
    ok(m.result);
  };
  ws.addEventListener("message", hear);
  ws.send(JSON.stringify({ id, method, params }));
});
const run = (expression: string) => tell("Runtime.evaluate", { expression, awaitPromise: true, userGesture: true });
const go = async (to: string) => {
  await tell("Page.navigate", { url: home.url + to });
  await sleep(900);
};
const picture = async (name: string, width: number, height: number, look: "light" | "dark", to: string) => {
  await tell("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1.5, mobile: width < 500 });
  await tell("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: look }] });
  await go("/");
  await go(to);
  writeFileSync(join(HERE, `${name}.png`), Buffer.from((await tell("Page.captureScreenshot", { format: "png" })).data, "base64"));
};
await go("/");
await run(`document.querySelector("input[type=password]").value = ${JSON.stringify(PASSWORD)}; document.querySelector("form").submit()`);
await sleep(900);
await picture("home-light", 1200, 860, "light", "/#/");
await picture("home-dark", 1200, 860, "dark", "/#/");
await picture("phone-light", 390, 800, "light", `/#/work/${first}`);
await picture("phone-dark", 390, 800, "dark", `/#/work/${first}`);
ws.close();
browser.kill();
helper.stop();
await done;
await fake.close();
await home.stop();
await sleep(1000);
await Promise.all([folder, profile].map(removeFolder));
process.exit(0);
