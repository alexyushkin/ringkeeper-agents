// A project with several teams: the home on Cloudflare's simulator, two helpers as their own programs, and the calls the page
// makes. Only the AIs are made up. One computer dies in the middle of a job, and the home restarts.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { TeamPage } from "../../home/src/teams.ts";
import type { ProjectPage } from "../../home/src/projects.ts";
import { asked, setPractice, until } from "./kit.ts";
import { SimulatedHome } from "./simulated-home.ts";

let home: SimulatedHome;
before(async () => {
  home = await new SimulatedHome().open();
});
after(() => home.close());

test("steps go from team to team, two at once, one is sent back, and nothing is done twice", { timeout: 240_000 }, async () => {
  const research = await home.edit("add-team", { name: "Bridge research", newClient: "Harbor Town", reviewer: true });
  const { client } = await home.api<TeamPage>(`teams/${research}`);
  const [model, words] = [await home.edit("add-team", { name: "Bridge model", client: client.id, reviewer: true }), await home.edit("add-team", { name: "Bridge words", client: client.id, reviewer: true })];
  const id = await home.edit("save-project", { client: client.id, name: "Footbridge", goal: "A model people can walk through", minutes: 500, questions: 200 });
  const step = (title: string, team: number, request: string, needs: number[], byReviewer = false) => home.edit("save-step", { project: id, title, team, request, doneWhen: "All of it is there", needs, byReviewer });
  const first = await step("Facts", research, "Find 5 facts", []);
  const built = await step("Model", model, "Find 3 parts", [first]), text = await step("Words", words, "Find 2 lines", [first], true);
  await step("Delivery", words, "Find 1 summary", [built, text]);
  const page = () => home.api<ProjectPage>(`projects/${id}`);
  const at = async (title: string) => (await page()).steps.find((s) => s.title === title)!;
  const comes = (title: string, state: string) => until(`${title}: ${state}`, async () => (await at(title)).state === state, 90);
  const accept = async (title: string) => { const s = await at(title); await home.edit("accept-step", { id: s.id, run: s.run }); };

  // Laptop A dies at the third fact. Laptop B carries on from there, over a restart of the home.
  const [a, b] = [await home.addComputer("Laptop A", "one"), await home.addComputer("Laptop B", "one")];
  setPractice(a, { at: { 3: "hang" } });
  const A = home.start(a);
  await home.edit("pause-project", { id, paused: false });
  await until("two facts", async () => asked(a).includes("3"));
  A.child.kill("SIGKILL");
  await A.ended;
  await home.restart();
  home.start(b);
  await comes("Facts", "check");
  const facts = await home.page((await at("Facts")).run!);
  assert.deepEqual(facts.jobs.find((j) => j.kind === "member")!.done.map((d) => `${d.n} ${d.helper}`), ["1 Laptop A", "2 Laptop A", "3 Laptop B", "4 Laptop B", "5 Laptop B"]);
  assert.deepEqual((await page()).steps.map((s) => s.state), ["check", "waits", "waits", "waits"]);

  // Two teams at the same time, on two computers.
  setPractice(a, {});
  home.start(a);
  await until("Laptop A", () => home.online("Laptop A"));
  await accept("Facts");
  await comes("Model", "check");
  await comes("Words", "accepted");
  const works = await Promise.all(["Model", "Words"].map(async (t) => home.page((await at(t)).run!)));
  assert.deepEqual(new Set(works.map((w) => /^Laptop [AB]/.exec(w.events.find((e) => /started "Plan the work"/.test(e.text))!.text)![0])).size, 2, "each computer took one team");
  assert.match(works[0].event!.details, /# The step "Facts"/);

  // Sent back with a word on why. What waits for it waits on.
  const before = await at("Model");
  await home.edit("redo-step", { id: built, run: before.run, note: "The railing is too low" });
  await comes("Model", "check");
  const again = await at("Model");
  assert.notEqual(again.run, before.run);
  assert.match((await home.page(again.run!)).request, /The railing is too low/);
  assert.equal((await home.page(before.run!)).status, "done");
  await accept("Model");
  await comes("Delivery", "check");
  await accept("Delivery");
  const end = await page();
  assert.equal(end.state, "done");
  assert.deepEqual(end.steps.map((s) => s.tries.length), [1, 2, 1, 1]);
  // Every question both computers asked is counted, but for the one that was cut off.
  assert.equal(end.used.questions, asked(a).length + asked(b).length - 1);
});
