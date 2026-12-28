// Several teams on one project: a made-up 3D model of a footbridge, with made-up AIs and two computers. The home moves the
// steps along by itself; nothing is ever done twice, and nothing goes on without what it waits for.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { HOLD } from "../src/core.ts";
import type { Core } from "../src/core.ts";
import { withoutBefore, withoutMade } from "../src/projects.ts";
import type { ShownStep } from "../src/projects.ts";
import type { Job, Verdict } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const MINUTE = 60_000, DAY = 86_400_000;
let home: TestHome, core: Core, client: number, a: number, b: number, project: number;
let teams: Record<"research" | "model" | "check" | "delivery", number>, ids: Record<string, number>;

const edit = (what: string, sent: object) => core.edit(what, sent as Record<string, unknown>).id;
const pair = (name: string) => {
  core.addPairing(name);
  const id = core.pair(name, `key-${name}`, name, ["Claude"])!.id;
  core.next(id, true, [], undefined, { knows: ["events", "models", "effort"] });
  return id;
};
const addTeam = (name: string, reviewer = true) => edit("add-team", { name, client, reviewer });
const addStep = (title: string, team: number, needs: string[] = [], more: object = {}) => (ids[title] = edit("save-step", { project, title, team, request: `Do: ${title}`, doneWhen: `${title} is right`, needs: needs.map((n) => ids[n]), byReviewer: false, ...more }));
const page = () => core.projectPage(project)!;
const step = (title: string): ShownStep => page().steps.find((s) => s.title === title)!;
const states = () => page().steps.map((s) => s.state).join(" ");
const start = () => edit("pause-project", { id: project, paused: false });
const pause = () => edit("pause-project", { id: project, paused: true });
const accept = (title: string) => edit("accept-step", { id: ids[title], run: step(title).run });
const redo = (title: string, note: string, from?: string) => edit("redo-step", { id: ids[title], run: step(title).run, note, ...(from ? { from: ids[from] } : {}) });
const runs = () => home.sql("SELECT id, once, status FROM runs ORDER BY id");

const got = (helper: number, ...holding: Job[]): Job | null => {
  const n = core.next(helper, false, holding.map((j) => j.id));
  return n.status === "job" ? n.job : null;
};
const take = (helper = a, ...holding: Job[]): Job => { const j = got(helper, ...holding); assert.ok(j, "there is a job"); return j; };
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai!, took: { ms: 1_000 } });
/** What a made-up AI does with a job. */
const does = (j: Job, helper: number, text: string, bad = false) => {
  const ok = (r: { status: string }) => assert.equal(r.status, "saved");
  if (j.kind === "review") return ok(core.finish(helper, { ...stamp(j), verdicts: j.check!.map((c): Verdict => ({ n: c.n, ok: !bad, notes: bad ? "Not right yet." : "" })) }));
  if (j.kind === "lead") return ok(core.finish(helper, { ...stamp(j), move: j.results.length ? { do: "answer", text: `ANSWER ${text}` } : { do: "give_work", jobs: [{ member: "Mia", title: `Job for ${text}`, instructions: "I", items: 1, after: [] }] } }));
  for (const n of j.left) ok(core.save(helper, { ...stamp(j), n, item: { title: `Result of ${text}`, text: `TEXT ${text}, by Mia`, points: [], sources: [{ url: "https://example.com/plan", title: "Plan", readAt: "2027-01-04T09:00:00.000Z" }], decisions: [], questions: [] } }));
  ok(core.finish(helper, { job: j.id, handover: j.handover, ai: j.ai! }));
};
/** One computer works until the step's work is over. Returns every job it saw. */
const work = (title: string, text = title, helper = a): Job[] => {
  const seen: Job[] = [], run = step(title).run;
  for (let i = 0; i < 12 && core.runPage(run!)!.status === "working"; i++) { const j = take(helper); seen.push(j); does(j, helper, text); }
  assert.equal(core.runPage(run!)!.status, "done");
  return seen;
};

beforeEach(() => {
  home = testHome();
  core = home.core;
  client = core.teamPage(edit("add-team", { name: "First", newClient: "Harbor Town", reviewer: true }))!.client.id;
  teams = { research: addTeam("Bridge research"), model: addTeam("Bridge model"), check: addTeam("Bridge check"), delivery: addTeam("Bridge delivery", false) };
  a = pair("Laptop A");
  b = pair("Laptop B");
  project = edit("save-project", { client, name: "Footbridge in 3D", goal: "GOAL: a 3D model people can walk through", minutes: 600, questions: 200 });
  ids = {};
  addStep("Verify the proposal", teams.research);
  addStep("Build the model", teams.model, ["Verify the proposal"]);
  addStep("Check accuracy and looks", teams.check, ["Verify the proposal", "Build the model"]);
  addStep("Write the page text", teams.delivery, ["Verify the proposal"]);
  addStep("Prepare the delivery", teams.delivery, ["Check accuracy and looks", "Write the page text"]);
});

describe("a whole project", () => {
  test("goes from step to step, with two teams at once, and each step starts exactly once", () => {
    assert.equal(states(), "next waits waits waits waits");
    assert.equal(runs().length, 0, "nothing starts before the user says so");
    start();
    assert.equal(states(), "working waits waits waits waits");
    const first = work("Verify the proposal");
    assert.match(first[0].goal, /^Do: Verify the proposal\n\n.*GOAL: a 3D model.*\n\n.*Verify the proposal is right/s);
    assert.equal(states(), "check waits waits waits waits");
    assert.equal(runs().length, 1, "nothing goes on before the step is accepted");
    assert.deepEqual(core.overview().needs.map((n) => n.kind === "step" && [n.step.title, n.holds, n.early]), [["Verify the proposal", '"Build the model", "Check accuracy and looks" and "Write the page text" wait for this.', false]]);

    accept("Verify the proposal");
    assert.equal(states(), "accepted working waits working waits");
    // Two computers, two teams, at the same time.
    const m = take(a), w = take(b);
    assert.notEqual(m.teamId, w.teamId);
    assert.match(m.event!, /# The step "Verify the proposal"\n\nANSWER Verify the proposal.*TEXT Verify the proposal, by the member.*example\.com\/plan/s);
    assert.ok(!m.event!.includes("Mia"), "who made it isn't named");
    does(m, a, "Build the model");
    does(w, b, "Write the page text");
    work("Build the model");
    work("Write the page text", undefined, b);
    accept("Build the model");
    accept("Write the page text");
    work("Check accuracy and looks");
    accept("Check accuracy and looks");
    const last = work("Prepare the delivery");
    assert.match(last[0].event!, /# The step "Check accuracy and looks".*# The step "Write the page text"/s);
    accept("Prepare the delivery");
    assert.equal(page().state, "done");
    for (let i = 0; i < 3; i++) core.tick();
    assert.deepEqual(runs().map((r) => r.once), [1, 2, 4, 3, 5].map((n) => `step:${n}:1`));
    assert.ok(page().used.questions > 10);
    assert.equal(page().used.unknown, page().used.questions, "a cost nobody told stays unknown");
    assert.equal(core.overview().projects[0].accepted, 5);
  });

  test("the reviewer's OK is enough where the user ticked it, and only if the reviewer passed everything", () => {
    edit("save-step", { id: ids["Verify the proposal"], title: "Verify the proposal", request: "R", doneWhen: "D", team: teams.research, needs: [], byReviewer: true });
    start();
    work("Verify the proposal");
    assert.deepEqual([step("Verify the proposal").state, step("Verify the proposal").acceptedBy], ["accepted", "reviewer"]);
    assert.equal(step("Build the model").state, "working");
    // The other way: the reviewer never passes it, and the user lets it be used all the same.
    edit("save-step", { id: ids["Build the model"], title: "Build the model", request: "R", doneWhen: "D", team: teams.model, needs: [ids["Verify the proposal"]], byReviewer: true });
    edit("pause-project-team", { id: project, team: teams.delivery, paused: true });
    for (let i = 0; i < 20 && core.overview().needs.length === 0; i++) { const j = take(); does(j, a, "model", j.kind === "review"); }
    const n = core.overview().needs[0];
    assert.ok(n.kind === "result");
    core.decide(n.run, { job: n.job, n: n.item.n, version: n.item.version, do: "accept" });
    does(take(), a, "model");
    assert.equal(step("Build the model").state, "check");
    assert.throws(() => edit("save-step", { project, title: "X", request: "R", doneWhen: "D", team: teams.delivery, needs: [], byReviewer: true }), /has no reviewer/);
  });
});

describe("sent back", () => {
  const untilCheck = () => {
    start();
    work("Verify the proposal");
    accept("Verify the proposal");
    edit("pause-project-team", { id: project, team: teams.delivery, paused: true });
    work("Build the model", "MODEL-ONE");
    accept("Build the model");
    work("Check accuracy and looks", "RAILING-TOO-LOW");
  };

  test("a check that finds something sends the earlier step back, and what was built on it is done again after it", () => {
    untilCheck();
    const model = step("Build the model").run!, check = step("Check accuracy and looks").run!;
    redo("Build the model", "Raise the railing to 1.1 m", "Check accuracy and looks");
    assert.equal(states(), "accepted working waits working waits");
    assert.equal(core.runPage(model)!.status, "done", "finished work stays");
    const seen = work("Build the model", "MODEL-TWO");
    assert.match(seen[0].goal, /The user sent this step back: Raise the railing/);
    assert.match(seen[0].event!, /TEXT Verify the proposal.*From the time before:.*TEXT MODEL-ONE.*TEXT RAILING-TOO-LOW/s);
    const review = seen.find((j) => j.kind === "review")!;
    assert.match(review.event!, /TEXT Verify the proposal/);
    assert.ok(!/MODEL-ONE|RAILING/.test(review.event!), "the reviewer hears nothing of the time before");
    accept("Build the model");
    const again = work("Check accuracy and looks", "FINE-NOW");
    assert.match(again[0].goal, /was made again, so look at this step again/);
    assert.match(again[0].event!, /TEXT MODEL-TWO/);
    assert.deepEqual(step("Build the model").tries.map((t) => t.run), [model, step("Build the model").run]);
    assert.notEqual(step("Check accuracy and looks").run, check);
    // The work of the first time is over for good.
    assert.equal(core.runPage(model)!.more, null);
  });

  test("work on a later step stops when an earlier one is made again, and starts anew after it", () => {
    start();
    work("Verify the proposal");
    accept("Verify the proposal");
    const j = take(a), run = step("Build the model").run!;
    assert.equal(j.teamId, teams.model);
    redo("Verify the proposal", "The span is 40 m");
    assert.equal(states(), "working waits waits waits waits");
    assert.equal(core.runPage(run)!.status, "stopped");
    assert.equal(core.finish(a, { ...stamp(j), move: { do: "answer", text: "late" } }).status, "moved");
    assert.throws(() => core.carryOn(run), /can't go on/);
    work("Verify the proposal");
    accept("Verify the proposal");
    assert.deepEqual(runs().map((r) => r.once), ["step:1:1", "step:2:1", "step:4:1", "step:1:2", "step:2:2", "step:4:2"]);
  });

  test("an old page can't decide about something newer, and pressing twice does nothing twice", () => {
    start();
    assert.throws(() => accept("Verify the proposal"), /works on this step right now/);
    work("Verify the proposal");
    const old = step("Verify the proposal").run;
    accept("Verify the proposal");
    accept("Verify the proposal");
    assert.equal(runs().length, 3);
    redo("Verify the proposal", "Again");
    assert.throws(() => edit("redo-step", { id: ids["Verify the proposal"], run: old, note: "Again" }), /has changed/);
    assert.throws(() => edit("accept-step", { id: ids["Verify the proposal"], run: old }), /has changed/);
    assert.throws(() => redo("Build the model", "x", "Verify the proposal"), /has changed|went wrong/);
  });
});

describe("pausing", () => {
  test("a paused project gives out nothing new, finishes what was begun, and doesn't count the time", () => {
    start();
    const lead = take();
    pause();
    does(lead, a, "x");
    assert.equal(got(a), null);
    assert.equal(got(b), null);
    assert.equal(page().state, "paused");
    assert.match(step("Verify the proposal").says, /^Paused/);
    assert.equal(step("Verify the proposal").paused, true);
    assert.match(core.runPage(1)!.jobs.find((j) => j.kind === "member")!.waitingFor, /project .*is paused/);
    home.clock.now += 30 * DAY;
    core.tick();
    assert.equal(core.runPage(1)!.status, "working", "a pause is no waiting");
    assert.equal(core.runPage(1)!.waited, 0);
    start();
    assert.equal(core.runPage(1)!.waited, 0);
    work("Verify the proposal");
    pause();
    accept("Verify the proposal");
    assert.equal(states(), "accepted next waits next waits");
    start();
    assert.equal(states(), "accepted working waits working waits");
    assert.equal(runs().length, 3);
  });

  test("only one team is paused, the others go on", () => {
    start();
    work("Verify the proposal");
    accept("Verify the proposal");
    edit("pause-project-team", { id: project, team: teams.model, paused: true });
    assert.equal(take(a).teamId, teams.delivery);
    assert.equal(got(b), null);
    // Its other work isn't touched.
    core.ask(teams.model, "Something else", "by-hand-0001");
    assert.equal(take(b).goal, "Something else");
    edit("pause-project-team", { id: project, team: teams.model, paused: false });
    assert.equal(step("Build the model").says, "The team is planning.");
  });

  test("the order says which step goes first", () => {
    start();
    work("Verify the proposal");
    accept("Verify the proposal");
    for (let i = 0; i < 2; i++) edit("move-step", { id: ids["Write the page text"], up: true });
    assert.equal(take(a).teamId, teams.delivery);
  });
});

describe("interrupted", () => {
  test("a computer that goes quiet: the other one carries on with the same work, and nothing starts twice", () => {
    start();
    does(take(a), a, "plan");
    const j = take(a);
    assert.equal(j.kind, "member");
    home.clock.now += HOLD + 1;
    core.tick();
    const k = take(b);
    assert.equal(k.id, j.id);
    does(k, b, "x");
    assert.equal(core.finish(a, { job: j.id, handover: j.handover, ai: "Claude" }).status, "moved");
    work("Verify the proposal", undefined, b);
    assert.equal(runs().length, 1);
  });

  test("the home restarts in the middle, before and after each step", () => {
    start();
    work("Verify the proposal");
    core = home.reopen();
    assert.equal(step("Verify the proposal").state, "check");
    accept("Verify the proposal");
    core = home.reopen();
    for (let i = 0; i < 3; i++) core.tick();
    assert.equal(runs().length, 3);
  });

  test("a step that stopped early waits for the user, and goes on where it stopped", () => {
    start();
    does(take(), a, "plan");
    const run = step("Verify the proposal").run!;
    core.stop(run);
    assert.equal(step("Verify the proposal").state, "early");
    assert.equal(core.overview().needs[0].kind, "step");
    core.tick();
    assert.equal(runs().length, 1);
    core.carryOn(run);
    work("Verify the proposal");
    assert.equal(step("Verify the proposal").run, run);
  });
});

test("the common budget pauses the project, keeps what is finished, and goes on once the user raises it", () => {
  const limit = (questions: number, minutes = 600) => edit("save-project", { id: project, name: "Footbridge in 3D", goal: "G", minutes, questions });
  limit(2);
  start();
  does(take(), a, "x");
  const j = take();
  does(j, a, "x");
  assert.equal(got(a), null);
  assert.match(page().why, /limit of 2 questions/);
  assert.equal(core.runPage(1)!.jobs.find((x) => x.id === j.id)!.done.length, 1);
  assert.throws(start, /Raise the limit first/);
  limit(100);
  start();
  work("Verify the proposal");
  home.sql("UPDATE runs SET worked = ?", 601 * MINUTE);
  accept("Verify the proposal");
  assert.match(page().why, /600 minutes/);
  assert.equal(runs().length, 1);
});

describe("who may see what", () => {
  test("only teams of the project's client can have a step", () => {
    const other = edit("add-team", { name: "Other", newClient: "Hill Farm", reviewer: true });
    assert.throws(() => addStep("X", other), /team of this project's client/);
    assert.ok(!page().teams.some((t) => t.id === other));
  });

  test("a member who reads the web hears what came before, but not what was made with the client's data", () => {
    start();
    work("Verify the proposal");
    // As if that work had looked into the client's tools.
    home.sql("UPDATE tasks SET gets = json_set(gets, '$.client', json('true')) WHERE run_id = 1");
    const mia = core.teamPage(teams.model)!.agents.find((x) => x.name === "Mia")!;
    edit("save-tools", { team: teams.model, agent: mia.id, before: { tools: mia.tools, asks: mia.asks }, tools: ["web"], asks: [] });
    edit("pause-project-team", { id: project, team: teams.delivery, paused: true });
    accept("Verify the proposal");
    const seen = work("Build the model");
    const web = seen.find((j) => j.kind === "member")!;
    if (!web.event!.includes("isn't given here")) assert.fail(web.event);
    assert.ok(!web.event!.includes("TEXT"));
    assert.ok(seen[0].event!.includes("TEXT"), "the lead gets it");
  });

  test("what is taken out can't be put back by what was written", () => {
    const d = "Intro\n\nWhat was made:\nA\n\nFrom the time before:\nB";
    assert.ok(!/A\b|B/.test(withoutMade(d).replace("What was made isn't given", "")));
    assert.equal(withoutBefore(d), "Intro\n\nWhat was made:\nA");
    assert.equal(withoutMade("Intro"), "Intro");
  });
});

describe("changing and deleting", () => {
  test("a step that hasn't started is cancelled, and what waited for it waits for what it waited for", () => {
    const cancel = (title: string) => edit("remove-step", { id: ids[title] }), needs = (title: string) => step(title).needs.map((n) => page().steps.find((s) => s.id === n)!.title);
    cancel("Check accuracy and looks");
    assert.deepEqual(needs("Prepare the delivery"), ["Write the page text", "Verify the proposal", "Build the model"]);
    assert.equal(runs().length, 0, "nothing starts in a project that hasn't started");
    cancel("Verify the proposal");
    assert.equal(states(), "next next waits");
    start();
    const open = runs().length;
    assert.throws(() => cancel("Build the model"), /works on this step right now/);
    assert.equal(runs().length, open);
    work("Write the page text");
    accept("Write the page text");
    // Only the last one is left to start. Without it the project ends with what is being worked on.
    cancel("Prepare the delivery");
    work("Build the model");
    accept("Build the model");
    assert.equal(page().state, "done");
    assert.equal(runs().length, 2);
  });

  test("in a project that goes on, the next step starts at once, and only once", () => {
    start();
    work("Verify the proposal");
    accept("Verify the proposal");
    for (const t of ["Build the model", "Write the page text"]) { work(t); accept(t); }
    work("Check accuracy and looks");
    // Sent back to the start: the check waits again, and nobody needs it any more.
    redo("Verify the proposal", "Another length");
    const before = runs().length;
    edit("remove-step", { id: ids["Check accuracy and looks"] });
    assert.equal(runs().length, before, "what comes after still waits for the rest");
    work("Verify the proposal");
    accept("Verify the proposal");
    edit("remove-step", { id: addStep("One more", teams.check, ["Build the model"]) });
    for (const t of ["Build the model", "Write the page text"]) { work(t); accept(t); }
    assert.equal(step("Prepare the delivery").state, "working");
    core.tick();
    assert.equal(runs().filter((r) => r.once === `step:${ids["Prepare the delivery"]}:1`).length, 1);
  });

  test("no circle, no missing parts, and nothing a project needs is deleted", () => {
    const change = (title: string, needs: string[]) => edit("save-step", { id: ids[title], title, request: "R", doneWhen: "D", team: step(title).team.id, needs: needs.map((n) => ids[n]) });
    assert.throws(() => change("Verify the proposal", ["Prepare the delivery"]), /waits for this step already/);
    assert.throws(() => change("Build the model", ["Build the model"]), /waits for this step already/);
    assert.throws(() => edit("remove-team", { team: teams.model }), /has a step for this team/);
    start();
    assert.throws(() => edit("remove-project", { id: project }), /still being worked on/);
    work("Verify the proposal");
    assert.throws(() => core.deleteRun(1), /still needs it/);
    accept("Verify the proposal");
    assert.throws(() => edit("remove-step", { id: ids["Verify the proposal"] }), /build on what this step made/);
    for (const t of ["Build the model", "Write the page text"]) core.stop(step(t).run!);
    edit("remove-project", { id: project });
    assert.equal(core.projectPage(project), null);
    assert.deepEqual(core.overview().projects, []);
    assert.equal(core.overview().needs.length, 0);
    assert.equal(core.runPage(1)!.status, "done", "the finished work stays");
    core.deleteRun(1);
    assert.equal(home.sql("SELECT details FROM step_tries WHERE run_id = 1")[0].details, "");
    // A new project gets new numbers.
    project = edit("save-project", { client, name: "Second", goal: "G", minutes: 10, questions: 10 });
    assert.equal(project, 2);
  });

  test("deleting the client deletes its projects", () => {
    edit("remove-client", { id: client });
    assert.equal(core.projectPage(project), null);
    assert.equal(home.sql("SELECT goal FROM projects")[0].goal, "");
  });

  test("a saved home brings its projects back paused, and a step that was open waits for the user", () => {
    start();
    work("Verify the proposal");
    accept("Verify the proposal");
    const parts = [];
    let at: string | undefined, head = null;
    do { const p = core.saveHome(at); head ??= p.head; if (p.part) parts.push(p.part); at = p.next ?? undefined; } while (at);
    home = testHome();
    core = home.core;
    core.restore({ do: "start", head, parts: parts.length });
    parts.forEach((part, n) => core.restore({ do: "part", id: head!.id, n, part }));
    core.restore({ do: "end", id: head!.id });
    assert.equal(page().state, "paused");
    assert.match(page().why, /restored/);
    assert.equal(states(), "accepted early waits early waits");
    core.tick();
    assert.equal(runs().length, 3);
  });
});

describe("changes outside", () => {
  const UPDATE = "site__update_page";
  const untilAsked = () => {
    edit("save-step", { id: ids["Verify the proposal"], title: "Verify the proposal", request: "R", doneWhen: "D", team: teams.research, needs: [], byReviewer: true });
    core.linksFrom(a, { links: [{ client, as: "Harbor Town", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: UPDATE, from: "Site", about: "Changes.", changes: true }] }] });
    const mia = core.teamPage(teams.research)!.agents.find((x) => x.name === "Mia")!;
    edit("save-tools", { team: teams.research, agent: mia.id, before: { tools: mia.tools, asks: mia.asks }, tools: [], asks: [UPDATE] });
    start();
    does(take(), a, "x");
    const j = take();
    core.save(a, { ...stamp(j), n: 1, item: { title: "T", text: "X", points: [], sources: [], decisions: [], questions: [] }, changes: [{ tool: UPDATE, input: { page: 1 }, why: "It is right now." }] });
    core.finish(a, { job: j.id, handover: j.handover, ai: "Claude" });
    does(take(), a, "x");
    const n = core.overview().needs.find((x) => x.kind === "change");
    assert.ok(n?.kind === "change", "only the user can approve it");
    assert.equal(step("Verify the proposal").state, "asks");
    core.decideChange(n.change.id, { do: "approve" });
    return n.change.id;
  };

  test("wait for the user, also where the reviewer's OK is enough, and then the user accepts the step too", () => {
    const id = untilAsked();
    pause();
    assert.equal(core.next(a, false, [], undefined, { changes: true }).status, "nothing", "not even an approved change is made in a pause");
    assert.equal(core.startChange(a, id).status, "moved");
    start();
    assert.equal(core.next(a, false, [], undefined, { changes: true }).status, "change");
    assert.equal(core.startChange(a, id).status, "go");
    assert.equal(core.endChange(a, { change: id, how: "done", said: "OK" }).status, "saved");
    for (let i = 0; i < 4 && core.runPage(1)!.status === "working"; i++) does(take(), a, "x");
    assert.equal(core.runPage(1)!.status, "done");
    assert.equal(step("Verify the proposal").state, "check");
    assert.equal(runs().length, 1);
  });

  test("one that may have been made has to be cleared up before the step is accepted or made again", () => {
    const id = untilAsked();
    core.startChange(a, id);
    core.stop(1);
    home.clock.now += 60 * MINUTE;
    core.tick();
    assert.throws(() => redo("Verify the proposal", "Again"), /Nobody knows yet/);
    assert.throws(() => accept("Verify the proposal"), /Nobody knows yet/);
    core.decideChange(id, { do: "not" });
    redo("Verify the proposal", "Again");
    assert.equal(runs().length, 2);
  });
});
