// Alerts on Cloudflare's own simulator: the home seals and sends them by itself. The phone and the place that takes its
// alerts are made up, on this computer.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { Phone } from "../../home/test/phone.ts";
import { until } from "./kit.ts";
import { SimulatedHome } from "./simulated-home.ts";

let home: SimulatedHome, phone: Phone, key: string;
const wrong: string[] = [];
const place = createServer((req, res) => {
  const parts: Buffer[] = [];
  req.on("data", (b: Buffer) => parts.push(b));
  req.on("end", () => {
    try {
      const r = phone.take(new Headers(req.headers as Record<string, string>), Buffer.concat(parts), key, Date.now());
      res.writeHead(r.status, r.headers).end();
    } catch (e) {
      wrong.push((e as Error).message);
      res.writeHead(400).end();
    }
  });
});
before(async () => {
  await new Promise<void>((done) => place.listen(0, "127.0.0.1", done));
  const address = `http://127.0.0.1:${(place.address() as AddressInfo).port}`;
  phone = new Phone(`${address}/made-up`);
  home = await new SimulatedHome(address).open();
});
after(async () => {
  await home.close();
  place.closeAllConnections();
  place.close();
});

test("an alert reaches the phone within a moment, also after the home restarted, and says nothing about the work", { timeout: 120_000 }, async (t) => {
  key = (await home.api<{ key: string }>("alerts/key", {})).key;
  const { id } = await home.api<{ id: number }>("alerts/on", { ...phone.subscription(), name: "Android phone, Chrome", before: 0 });
  await until("the first alert", () => phone.got.length === 1 || wrong.length > 0);
  assert.deepEqual(wrong, []);
  assert.equal(phone.got[0].body, "Alerts work on this device.");

  const a = await home.addComputer("Laptop A", "one");
  const A = home.start(a);
  await until("A to be online", () => home.online("Laptop A"));
  await home.restart();
  await until("A to reconnect", () => home.online("Laptop A"));
  const began = Date.now();
  // The made-up lead asks the user first when the request says so.
  const run = await home.ask("Ask me first, then find 2 suppliers for a made-up bakery");
  await until("the lead's question", async () => (await home.page(run.id)).questions.length === 1);
  await until("the alert", () => phone.got.length === 2 || wrong.length > 0);
  t.diagnostic(`From asking the team to the alert: ${Date.now() - began} ms`);
  assert.deepEqual(wrong, []);
  const { tag, ...got } = phone.got[1];
  assert.deepEqual(got, { title: (await home.page(run.id)).team, body: "Asks you a question.", to: `/#/work/${run.id}` });
  assert.ok(tag);

  // The computer is switched off, and nobody asks the home anything: its own timer has to notice.
  A.child.kill("SIGKILL");
  await A.ended;
  await until("the home to see it is off", async () => !(await home.online("Laptop A")));
  const next = await home.ask("Find 2 suppliers for a made-up bakery");
  await until("the alert about the computer", () => phone.got.length === 3 || wrong.length > 0);
  assert.deepEqual({ ...phone.got[2], tag: "" }, { title: got.title, body: "Waits for Laptop A, which is off.", to: `/#/work/${next.id}`, tag: "" });

  // The phone was reset, so its maker says there is no such device.
  phone.answer = { status: 410 };
  await home.api(`alerts/${id}/test`, {});
  await until("the page to say so", async () => (await home.api<{ phones: { problem: string }[] }>("overview")).phones[0].problem !== "");
});
