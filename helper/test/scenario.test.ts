// The scenario from docs/SPEC.md in one go: the home on Cloudflare's simulator, the helpers as their own programs, and the
// calls the page makes. Only the AIs are made up. Approving a change to a live service comes with M3, so it isn't here.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { ItemVersion, RunPage } from "../../home/src/core.ts";
import type { TeamPage } from "../../home/src/teams.ts";
import { asked, setPractice, until } from "./kit.ts";
import { SimulatedHome } from "./simulated-home.ts";

let home: SimulatedHome;
before(async () => {
  home = await new SimulatedHome().open();
});
after(() => home.close());

const ONE = "Practice AI one";
const TWO = "Practice AI two";
const team = (id: number) => home.api<TeamPage>(`teams/${id}`);
const job = (p: RunPage, title: string) => p.jobs.find((j) => j.title === title)!;
const happened = (p: RunPage) => p.events.map((e) => e.text).join("\n");
const isDone = (run: number) => until("the answer", async () => (await home.page(run)).status === "done", 120);

test("a request goes from laptop to laptop and from AI to AI, is checked and put right, and ends in one answer", { timeout: 300_000 }, async (t) => {
  // What the page loads to read a PDF comes with the home, and nothing next to it does.
  const files = await Promise.all(["pdf/pdf.min.mjs", "pdf/pdf.worker.min.mjs", "src/core.ts", ".dev.vars"].map((f) => fetch(`${home.url}/${f}`)));
  assert.deepEqual(files.map((f) => [f.status, f.headers.get("content-type")?.split(";")[0]]), [[200, "text/javascript"], [200, "text/javascript"], [404, "text/html"], [404, "text/html"]]);

  // Two teams of one client, set up on the page.
  const research = await home.edit("add-team", { name: "Lead research", newClient: "Harbor Bakery", reviewer: true });
  const { client } = await team(research);
  const shop = await home.edit("add-team", { name: "Shop", client: client.id, reviewer: true });
  await home.edit("save-agent", { team: research, name: "Ben", instructions: "Finds equipment.", mainAi: "any" });
  await home.edit("save-rule", { team: research, text: "Write prices in euros." });
  await home.edit("save-document", { team: research, kind: "file", title: "prices.csv", text: "item;price\nbread;3" });
  const hours = await home.edit("save-document", { team: research, kind: "note", title: "Opening hours", text: "Open from 7" });
  await home.edit("share", { team: research, id: hours, to: shop });

  // Laptop A. The lead asks something first, and the work waits for the answer.
  const a = await home.addComputer("Laptop A", "one");
  setPractice(a, { at: { 5: "hang" } });
  const A = home.start(a);
  const { id } = await home.ask("Find 10 suppliers and 2 ovens with the files, send back 3, send back 7, keep a note, ask me first, then compare them", research);
  await until("the question", async () => (await home.page(id)).questions.length === 1);
  await home.api(`runs/${id}/reply`, { n: 1, text: "Harborville" });

  // Two jobs at the same time. The ovens are finished and checked, 4 suppliers are saved, and the laptop is gone for good.
  await until("4 suppliers and the ovens", async () => {
    // The ovens are done only once they were checked. Which of the two jobs asks last depends on the computer.
    const p = await home.page(id);
    return job(p, "Find 10 suppliers")?.done.length === 4 && job(p, "Find 2 ovens").status === "done" && asked(a).includes("5");
  });
  A.child.kill("SIGKILL");
  await A.ended;
  const onA = asked(a);
  // The home itself is updated in the middle of it.
  await home.restart();

  // Laptop B has the other AI. It carries on from the 5th. One of its results gives away who made it, and one holds a key.
  const b = await home.addComputer("Laptop B", "two");
  setPractice(b, { at: { 8: "tells", 9: "leak" } });
  home.start(b);
  // It is an AI nobody allowed for this client yet. So the work waits, and the page says what to do.
  await until("the page to ask for that AI", async () => (await home.page(id)).jobs.some((j) => /Practice AI two isn't allowed for this team/.test(j.waitingFor)));
  assert.deepEqual(asked(b), []);
  await home.edit("save-team", { team: research, name: "Lead research", jobs: 20, minutes: 120, waitingDays: 7, ais: ["Practice AI one", "Practice AI two"] });
  await isDone(id);

  const end = await home.page(id);
  const [suppliers, ovens, compare] = ["Find 10 suppliers", "Find 2 ovens", "compare them"].map((title) => job(end, title));
  const who = (j: RunPage["jobs"][number]) => j.done.map((d) => `${d.n} ${d.member} ${d.helper} ${d.ai}`);
  const mia = (from: string, ai: string, ...ns: number[]) => ns.map((n) => `${n} Mia ${from} ${ai}`);
  // 3 was sent back after the switch, so laptop B made it again.
  assert.deepEqual(who(suppliers), [...mia("Laptop A", ONE, 1, 2), ...mia("Laptop B", TWO, 3), ...mia("Laptop A", ONE, 4), ...mia("Laptop B", TWO, 5, 6, 7, 8, 9, 10)]);
  assert.deepEqual(suppliers.done.map((d) => d.version), [1, 1, 2, 1, 1, 1, 2, 2, 1, 1]);
  assert.deepEqual(who(ovens), ["1 Ben Laptop A Practice AI one", "2 Ben Laptop A Practice AI one"]);
  assert.deepEqual(who(compare), mia("Laptop B", TWO, 1));
  assert.match(compare.done[0].text, /It was given "Find 10 suppliers" and "Find 2 ovens"/);

  // Nothing finished was made again: A did two jobs side by side, B only what was left or sent back.
  assert.deepEqual(onA.toSorted(), ["1", "1", "2", "2", "3", "4", "5", "check", "lead", "lead"]);
  assert.deepEqual(asked(b), ["5", "6", "7", "8", "9", "10", "8", "check", "3", "7", "check", "1", "check", "lead"]);
  const said = async (n: number) => (await home.api<ItemVersion[]>(`runs/${id}/results/${suppliers.id}/${n}`)).flatMap((v) => v.said.map((s) => `${v.version} ${s.by} ${s.verdict}`));
  assert.deepEqual([await said(3), await said(8), await said(9)], [["2 Rae ok", "1 Rae back"], ["2 Rae ok", "1 The home back"], ["1 Rae ok"]]);

  // One answer with sources, and the page says who did what, where and on which AI.
  assert.match(end.answer!, /Here are 13 made-up results/);
  for (const source of ["https://example.com/result/10", "prices.csv"]) assert.ok(end.answer!.includes(source), source);
  assert.equal(end.answers[0].by, `Lead · Laptop B · ${TWO}`);
  assert.equal(end.questions[0].answer, "Harborville");
  assert.deepEqual([suppliers, ovens, compare].map((j) => j.reads), [["prices.csv"], ["prices.csv"], ["prices.csv"]]);
  const story = happened(end);
  for (const part of [
    'Laptop A started "Plan the work" with Practice AI one.', "You answered: Harborville", 'The lead gave "Find 2 ovens" to Ben, with "prices.csv" to read.', 'Laptop A started "Check: Find 2 ovens" with Practice AI one.',
    'Laptop B took over "Find 10 suppliers" with Practice AI two, carrying on after 4 finished.', 'Rae checked 10 results of "Find 10 suppliers" and sent back 3 and 7.', "Ben wrote 2 notes for the team.", 'Laptop B started "Put the answer together" with Practice AI two.',
  ]) assert.ok(story.includes(part), `${part}\n---\n${story}`);
  assert.equal(end.cost, null, "unknown, not zero");
  assert.ok(!JSON.stringify(end).includes("sk-practice"), "the key is nowhere on the page");
  // Only the history still says why the home sent 8 back.
  const { events, ...rest } = end;
  const told = events.filter((e) => e.text.includes("made this")).map((e) => e.text);
  assert.equal(told.length, 1);
  assert.match(told[0], /^The home checked result 8 of "Find 10 suppliers": It says who or what made it/);
  assert.ok(!JSON.stringify(rest).includes("made this"), "and what counts doesn't say who made it");
  assert.match(suppliers.done[8].text, /My key is \(hidden\)/);
  t.diagnostic(`Rows for this request: ${JSON.stringify(await (await fetch(`${home.url}/test/measure`)).json())}`);

  // The other team of the same client, on a third computer whose first AI runs out: the backup goes on.
  const c = await home.addComputer("Laptop C", "one", "two");
  const ben = (await team(shop)).agents.find((x) => x.role === "member")!;
  await home.edit("save-agent", { team: shop, id: ben.id, version: ben.version, name: ben.name, instructions: "Finds things.", mainAi: ONE, backupAi: TWO });
  setPractice(c, { at: { "one 2": "limit" } });
  home.start(c);
  const other = await home.ask("Find 3 shelves with the notes", shop);
  await isDone(other.id);
  const second = await home.page(other.id);
  const shelves = job(second, "Find 3 results");
  assert.deepEqual(shelves.done.map((d) => d.ai), [ONE, TWO, TWO]);
  assert.match(happened(second), /It uses the backup, Practice AI two, because Practice AI one is out of capacity\./);
  assert.deepEqual(shelves.reads, ["Opening hours"], "only what was shared");
  assert.doesNotMatch(JSON.stringify([second, await team(shop)]), /prices\.csv|About result|supplier|Harborville/);

  // Taken back: the next job of that team doesn't get it any more.
  await home.edit("take-back", { team: research, id: hours, to: shop });
  const third = await home.ask("Find 1 lamp with the notes", shop);
  await isDone(third.id);
  assert.deepEqual(job(await home.page(third.id), "Find 1 results").reads, []);
  assert.deepEqual((await team(research)).documents.filter((d) => d.by !== "You").length, 10, "what its own agents noted is still there");
});
