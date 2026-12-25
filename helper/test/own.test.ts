// The home on Cloudflare's own simulator doing a team's work by itself, with no computer on. OpenRouter is made up.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Overview } from "../../home/src/core.ts";
import { FakeServices, KEY, answerFor } from "../../home/test/fake-services.ts";
import { asked, until } from "./kit.ts";
import { SimulatedHome } from "./simulated-home.ts";

let home: SimulatedHome, router: FakeServices;
before(async () => {
  router = await new FakeServices().open();
  home = await new SimulatedHome("", router.url).open();
});
after(async () => {
  await home.close();
  router.close();
});
const measure = async () => (await (await fetch(`${home.url}/test/measure`)).json()) as { rowsRead: number; rowsWritten: number; timers: number };

test("the home does a whole piece of work by itself, is updated in the middle, and leaves the next one to a computer", { timeout: 200_000 }, async (t) => {
  assert.deepEqual(await home.api("own", { key: KEY, model: "made-up/writer" }), { saved: true });
  const before = await measure();
  // The second result never comes: the home is updated while it waits for it.
  router.does = (body, nth) => (nth === 3 ? "wait" : { text: JSON.stringify(answerFor(body)) });
  const began = Date.now();
  const { id } = await home.ask("Find three suppliers of paper bags for a made-up bakery");
  await until("the first question", () => router.questions.length > 0);
  t.diagnostic(`From asking to the first question: ${Date.now() - began} ms`);
  await until("the question that hangs", () => router.questions.length === 3);
  const used = await measure();
  t.diagnostic(`For the plan and one result: ${used.rowsWritten - before.rowsWritten} rows written, ${used.rowsRead - before.rowsRead} read, ${used.timers - before.timers} timers`);
  assert.equal((await home.page(id)).jobs[1].done.length, 1);

  const disk = await home.stored();
  assert.ok(!disk.includes(KEY) && !disk.includes(Buffer.from(KEY).toString("base64")), "the key isn't on the disk as it is");
  // Nobody asks the home for anything but its page.
  const again = Date.now();
  await until("the answer", async () => (await home.page(id)).status === "done", 60);
  t.diagnostic(`From the update to the answer: ${Date.now() - again} ms`);
  const p = await home.page(id);
  assert.deepEqual(p.jobs[1].done.map((d) => `${d.n} ${d.helper} ${d.ai}`), [1, 2, 3].map((n) => `${n} Your home OpenRouter (made-up/writer)`));
  assert.equal(router.questions.length, 7, "the plan, the three results, the check, the answer, and the one that hung");
  const { own } = await home.api<Overview>("overview");
  assert.equal(own!.problem, "");

  const a = await home.addComputer("Office PC", "one");
  home.start(a);
  await until("the computer to be online", () => home.online("Office PC"));
  const next = await home.ask("Another made-up request");
  await until("the computer's answer", async () => (await home.page(next.id)).status === "done", 60);
  assert.ok(asked(a).length > 0);
  assert.equal(router.questions.length, 7, "the home asked nothing");

  assert.deepEqual(await home.api("own/off", {}), { saved: true });
  assert.equal((await home.api<Overview>("overview")).own, null);
});
