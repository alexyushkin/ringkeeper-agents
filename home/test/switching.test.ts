// When a backup goes on, and when it doesn't: every reason, with made-up AIs. Levels, urgent work, which AIs a team may
// use, and that no change is made twice.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import type { GivenJob, GiveBack, Item, Job, Proposal } from "../src/shared/types.ts";
import { atLevel } from "../src/shared/models.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const MINUTE = 60_000;
const NEW = { knows: ["events", "models", "effort"] };
let home: TestHome;
let core: Core;
let run: number;
let count: number;
beforeEach(() => {
  home = testHome();
  core = home.core;
  run = count = 0;
});

const pair = (name: string, ...ais: string[]) => {
  core.addPairing(name);
  const id = core.pair(name, `key-${name}`, name, ais)!.id;
  core.next(id, true, [], [id], NEW);
  return id;
};
let on: number[] | undefined;
beforeEach(() => { on = undefined; });
const next = (h: number) => core.next(h, false, [], on);
const take = (h: number): Job => {
  const a = next(h);
  assert.equal(a.status, "job", waits(h));
  return (a as { job: Job }).job;
};
const nothing = (h: number) => assert.notEqual(next(h).status, "job");
const back = (h: number, j: Job, how: Partial<GiveBack>) => assert.equal(core.giveBack(h, { job: j.id, handover: j.handover, ai: j.ai!, why: "failed", message: "It broke.", ...how }).status, "saved");
const save = (h: number, j: Job, n = 1, more: { changes?: Proposal[]; effort?: Job["effort"]; model?: string } = {}) => {
  const item: Item = { title: `R${n}`, text: `TEXT-${n}`, points: [], sources: [], decisions: [], questions: [] };
  assert.equal(core.save(h, { job: j.id, handover: j.handover, ai: j.ai!, n, item, ...more }).status, "saved");
};
const finish = (h: number, j: Job, more: object = {}) => assert.equal(core.finish(h, { job: j.id, handover: j.handover, ai: j.ai!, ...more }).status, "saved");
const team = (n = 1) => core.teamPage(n)!;
const agent = (name: string, n = 1) => team(n).agents.find((x) => x.name === name)!;
const set = (name: string, ai: object, n = 1) => { const x = agent(name, n); core.edit("save-agent", { team: n, id: x.id, version: x.version, name, instructions: "x", ...ai }); };
const allow = (ais: string[], n = 1) => core.edit("save-team", { team: n, name: team(n).name, jobs: 20, minutes: 120, waitingDays: 7, ais });
/** Mia has this AI and gets one job. The lead uses any AI. */
const start = (h: number, ai: object, { urgent = false, items = 3 } = {}) => {
  set("Mia", ai);
  run = core.ask(1, "Open a bakery", `request-${count++}-xyz`, urgent).id;
  const lead = take(h);
  const jobs: GivenJob[] = [{ member: "Mia", title: "Find", instructions: "x", items, after: [] }];
  finish(h, lead, { move: { do: "give_work", jobs } });
};
const waits = (...online: number[]) => { const p = run ? core.runPage(run, on ?? online)! : undefined; return p?.jobs.find((j) => j.waitingFor)?.waitingFor ?? ""; };
const events = () => core.runPage(run)!.events.map((e) => e.text).join("\n");
const MAIN = { mainAi: "Claude", backups: [{ ai: "Codex" }] };

const REASONS: [string, Partial<GiveBack>, RegExp][] = [
  ["is down", { why: "limit", what: "down" }, /Claude doesn't answer on Laptop A/],
  ["is signed out", { why: "trouble", what: "signed_out" }, /Claude is signed out on Laptop A\. Sign in to it there/],
  ["can't be started", { why: "trouble", what: "missing" }, /Claude can't be started on Laptop A\. Install it there/],
  ["has a refused key", { why: "trouble", what: "key_refused" }, /The key for Claude on Laptop A was refused\. Put a working one there/],
  ["can't start the chosen model", { why: "failed", what: "model" }, /Claude can't start the model opus on Laptop A\. Choose another model/],
];

for (const [what, how, fix] of REASONS) describe(`the main AI ${what}`, () => {
  const ai = { ...MAIN, mainModel: "opus" };

  test("normal work tries it again for 10 minutes, then the backup goes on with what is finished", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, ai);
    const first = take(a);
    save(a, first);
    const from = home.clock.now;
    let tries = 0;
    back(a, first, how);
    assert.match(waits(a), fix);
    assert.match(waits(a), /tried again every 2 minutes for 10 minutes\. Then the backup, Codex, goes on/);
    while (home.clock.now < from + 10 * MINUTE) {
      const at = core.nextWake()!;
      assert.ok(at > home.clock.now && at <= from + 10 * MINUTE, "the home wakes by itself");
      nothing(a);
      home.clock.now = at;
      const n = next(a) as { job: Job };
      if (n.job.ai !== "Claude") return assert.fail("too early");
      tries++;
      back(a, n.job, how);
      if (tries > 9) return assert.fail("too often");
    }
    assert.equal(tries, 5);
    const j = take(a);
    assert.deepEqual([j.ai, j.done.length, j.left], ["Codex", 1, [2, 3]]);
    assert.match(events(), /with Codex, carrying on after 1 finished\. It uses the backup, Codex, because /);
    assert.equal(events().match(/waits\./g)!.length, 1, "said once, not for every try");
    assert.match(core.overview([a]).helpers[0].problem, fix, "and the user is still told what to fix");
    save(a, j, 2);
    const [one, two] = core.runPage(run)!.jobs[1].done;
    assert.deepEqual([one.ai, one.switched, two.ai], ["Claude", "", "Codex"]);
    assert.match(two.switched, /^It uses the backup, Codex, because /);
    assert.equal(core.runPage(run)!.status, "working", "nothing counted as a failure");
  });

  test("urgent work switches at once, also when it is marked later", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, ai, { urgent: true });
    back(a, take(a), how);
    assert.equal(take(a).ai, "Codex");
    core.stop(run);
    core.tryAgain(a);
    start(a, ai);
    back(a, take(a), how);
    nothing(a);
    core.setUrgent(run, true);
    assert.equal(take(a).ai, "Codex");
  });

  test("the main AI gets the next job once it works again", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, ai, { urgent: true });
    back(a, take(a), how);
    const j = take(a);
    for (const n of [1, 2, 3]) save(a, j, n);
    core.tryAgain(a);
    finish(a, j);
    core.stop(run);
    start(a, ai);
    const k = take(a);
    assert.equal(k.ai, "Claude");
    save(a, k);
    assert.equal(core.overview([a]).helpers[0].problem, "");
  });

  test("it works again within the 10 minutes: nothing switches, and the problem is gone by itself", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, ai);
    back(a, take(a), how);
    assert.notEqual(core.overview([a]).helpers[0].problem, "");
    home.clock.now += 2 * MINUTE;
    const j = take(a);
    assert.equal(j.ai, "Claude");
    save(a, j);
    assert.equal(core.overview([a]).helpers[0].problem, "");
    assert.equal(core.runPage(run)!.jobs[1].done[0].switched, "");
  });

  test("another computer that can use the main AI goes first", () => {
    const a = pair("Laptop A", "Claude", "Codex"), b = pair("Laptop B", "Claude");
    on = [a, b];
    start(a, ai, { urgent: true });
    back(a, take(a), how);
    nothing(a);
    assert.equal(take(b).ai, "Claude");
  });
});

describe("the alert about what to fix", () => {
  const phone = () => {
    home.sql("INSERT INTO phones (name, address, key, auth, added_at) VALUES ('Phone', 'https://web.push.apple.com/made-up', 'k', 'a', 0)");
    return () => home.sql("SELECT key, message FROM alerts WHERE key LIKE '%fix:%'").map((x) => JSON.parse(String(x.message)) as { title: string; body: string; to: string });
  };

  test("comes once for each problem, however many jobs a backup takes over, and not for a limit or a service that is down", () => {
    const a = pair("Laptop A", "Claude", "Codex"), alerts = phone();
    const go = (how: Partial<GiveBack>) => {
      start(a, MAIN, { urgent: true, items: 1 });
      back(a, take(a), how);
      const j = take(a);
      assert.equal(j.ai, "Codex");
      core.stop(run);
    };
    go({ why: "limit", what: "down" });
    core.tryAgain(a);
    go({ why: "limit", until: home.clock.now + MINUTE });
    assert.deepEqual(alerts(), []);
    home.clock.now += 2 * MINUTE;
    go({ why: "trouble", what: "signed_out" });
    assert.deepEqual(alerts(), [{ title: "First team", body: "Claude is signed out. Codex goes on, and that needs you.", to: `/#/work/${run}` }]);
    home.sql("DELETE FROM alerts");
    start(a, MAIN, { urgent: true });
    assert.equal(take(a).ai, "Codex");
    assert.deepEqual(alerts(), [], "it was told already");
    core.stop(run);
    core.tryAgain(a);
    go({ why: "trouble", what: "signed_out" });
    assert.equal(alerts().length, 1, "a new problem is told again");
  });
});

describe("never switched", () => {
  test("because an AI refused the job, gave something useless or isn't set up safely, urgent or not", () => {
    for (const how of [{ why: "failed", message: "It said it won't do this." }, { why: "failed" }, { why: "trouble", what: "unsafe" }] as Partial<GiveBack>[]) {
      const a = pair(`Laptop ${count}`, "Claude", "Codex");
      start(a, MAIN, { urgent: true });
      back(a, take(a), how);
      home.clock.now += 11 * MINUTE;
      const n = next(a);
      assert.ok(n.status !== "job" || n.job.ai === "Claude");
      core.stop(run);
      core.removeHelper(a);
    }
  });

  test("because a result was sent back", () => {
    home = testHome(undefined, true);
    core = home.core;
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, MAIN, { items: 1, urgent: true });
    const j = take(a);
    save(a, j);
    finish(a, j);
    const check = take(a);
    finish(a, check, { verdicts: [{ n: 1, ok: false, notes: "Too short." }] });
    const again = take(a);
    assert.deepEqual([again.ai, again.fix!.length], ["Claude", 1]);
  });

  test("because the computer with the main AI is off", () => {
    const a = pair("Laptop A", "Claude"), b = pair("Laptop B", "Codex");
    on = [a, b];
    start(a, MAIN, { urgent: true });
    on = [b];
    home.clock.now += 20 * MINUTE;
    nothing(b);
    assert.match(waits(), /Waiting for Laptop A, which is offline/);
  });
});

describe("more than one backup", () => {
  const LIST = { mainAi: "Claude", backups: [{ ai: "Codex" }, { ai: "Ollama" }] };

  test("each comes in only when the ones before it can't be used, and the result says why", () => {
    const a = pair("Laptop A", "Claude", "Codex", "Ollama");
    start(a, LIST);
    back(a, take(a), { why: "limit", until: home.clock.now + 60 * MINUTE });
    const two = take(a);
    assert.equal(two.ai, "Codex");
    back(a, two, { why: "limit", until: home.clock.now + 60 * MINUTE });
    const three = take(a);
    assert.equal(three.ai, "Ollama");
    save(a, three);
    assert.equal(core.runPage(run)!.jobs[1].done[0].switched, "It uses the backup, Ollama, because Claude is out of capacity and Codex is out of capacity.");
  });

  test("a backup on a computer that is off doesn't hold up the next one", () => {
    const a = pair("Laptop A", "Claude", "Ollama"), b = pair("Laptop B", "Codex");
    on = [a, b];
    start(a, LIST);
    const j = take(a);
    on = [a];
    back(a, j, { why: "limit", until: home.clock.now + 60 * MINUTE });
    assert.equal(take(a).ai, "Ollama");
  });

  test("with none left the user hears about each of them", () => {
    const a = pair("Laptop A", "Claude", "Codex"), b = pair("Laptop B", "Ollama");
    on = [a];
    start(a, LIST, { urgent: true });
    core.removeHelper(b);
    back(a, take(a), { why: "trouble", what: "signed_out" });
    back(a, take(a), { why: "limit", until: home.clock.now + 60 * MINUTE });
    nothing(a);
    assert.match(waits(a), /^Claude is signed out on Laptop A\. Sign in to it there, then press Try again\. No backup can be used either\. Codex is out of capacity\. .*Ollama isn't on any of your computers\.$/);
  });

  test("at most 3, each another AI", () => {
    pair("Laptop A", "Claude", "Codex", "Ollama", "One", "Two");
    const refused = (backups: object[], why: RegExp) => assert.throws(() => set("Mia", { mainAi: "Claude", backups }), why);
    refused([{ ai: "Codex" }, { ai: "Codex" }], /another AI/);
    refused([{ ai: "Claude" }], /another AI/);
    refused(["Codex", "Ollama", "One", "Two"].map((ai) => ({ ai })), /at most 3/);
    refused([{ ai: "Elsewhere" }], /from the list/);
    refused([{ ai: "Codex", effort: "ultra" }], /from the list/);
    assert.throws(() => set("Mia", { mainAi: "any", backups: [{ ai: "Codex" }] }), /no backup to choose/);
  });
});

describe("levels", () => {
  test("a level becomes a model and an effort for each AI, and the backup works at the same level", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, { ...MAIN, level: "strong" });
    const j = take(a);
    assert.deepEqual([j.model, j.effort], [atLevel("Claude", "strong").model, "high"]);
    back(a, j, { why: "limit", until: home.clock.now + 60 * MINUTE });
    const k = take(a);
    assert.deepEqual([k.ai, k.model, k.effort], ["Codex", atLevel("Codex", "strong").model, "medium"]);
    save(a, k, 1, { model: k.model, effort: k.effort });
    assert.equal(core.runPage(run)!.jobs[1].done[0].ai, `Codex (${k.model}, medium effort)`);
  });

  test("a model or an effort of the user's own wins, and choices from before stay as they were", () => {
    const a = pair("Laptop A", "Claude", "Codex");
    start(a, { mainAi: "Claude", level: "light", mainModel: "opus" });
    let j = take(a);
    assert.deepEqual([j.model, j.effort], ["opus", undefined]);
    core.stop(run);
    start(a, { mainAi: "Claude", level: "light", mainEffort: "max" });
    j = take(a);
    assert.deepEqual([j.model, j.effort], ["haiku", "max"]);
    core.stop(run);
    home.sql("UPDATE agents SET main_model = 'haiku', main_effort = '', level = 'standard', backups = '[]', backup_ai = 'Codex', backup_model = 'made-up' WHERE name = 'Mia'");
    assert.deepEqual(agent("Mia").backups, [{ ai: "Codex", model: "made-up", effort: "" }]);
    run = core.ask(1, "Open", "request-old-xyz").id;
    finish(a, take(a), { move: { do: "give_work", jobs: [{ member: "Mia", title: "Find", instructions: "x", items: 1, after: [] }] } });
    j = take(a);
    assert.deepEqual([j.model, "effort" in j], ["haiku", false]);
    back(a, j, { why: "limit", until: home.clock.now + 60 * MINUTE });
    assert.equal(take(a).model, "made-up");
  });

  test("a computer that doesn't know efforts yet does Standard work, and nothing it would do wrong", () => {
    const a = pair("Laptop A", "Claude");
    core.next(a, true, [], undefined, { knows: ["events", "models"] });
    start(a, { mainAi: "Claude" });
    assert.ok(!("effort" in take(a)));
    core.stop(run);
    start(a, { mainAi: "Claude", level: "strong" });
    nothing(a);
    assert.match(waits(a), /needs a newer version on Laptop A/);
  });

  test("nothing at its level: urgent work goes one level lower and says so, normal work waits and tells", () => {
    const a = pair("Laptop A", "Claude");
    const how = { why: "failed", what: "model" } as const;
    start(a, { mainAi: "Claude", level: "strong" });
    back(a, take(a), how);
    home.clock.now += 11 * MINUTE;
    back(a, take(a), how);
    nothing(a);
    home.clock.now += 60 * MINUTE;
    nothing(a);
    assert.match(waits(a), /Claude can't start the model opus on Laptop A/);
    core.setUrgent(run, true);
    const j = take(a);
    assert.deepEqual([j.ai, "model" in j], ["Claude", false], "Standard is the standard model");
    save(a, j);
    assert.equal(core.runPage(run)!.jobs[1].done[0].switched, "It works one level lower, Standard, because nothing could be used at its own level and the work is urgent.");
  });

  test("a level lower is no way around a limit, and never more than one", () => {
    const a = pair("Laptop A", "Claude");
    start(a, { mainAi: "Claude", level: "strong" }, { urgent: true });
    back(a, take(a), { why: "limit", until: home.clock.now + 60 * MINUTE });
    nothing(a);
    core.stop(run);
    home.clock.now += 61 * MINUTE;
    start(a, { mainAi: "Claude", level: "strong" }, { urgent: true });
    back(a, take(a), { why: "failed", what: "model" });
    back(a, take(a), { why: "failed", what: "model" });
    nothing(a);
  });
});

describe("which AIs a team may use", () => {
  test("a client's team keeps to the AIs there were, and a new one waits for the user's tick", () => {
    const a = pair("Laptop A", "Claude");
    const client = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
    const b = pair("Laptop B", "Codex");
    const ask = () => core.ask(client, "Look", `request-${count++}-abc`).id;
    run = ask();
    nothing(b);
    core.removeHelper(a);
    assert.match(waits(b), /Codex isn't allowed for this team\. You can allow it on the team's page/);
    core.takeSignals();
    allow(["Claude", "Codex"], client);
    assert.equal(core.takeSignals().look, true, "the computers hear that there is something to do now");
    assert.equal(take(b).ai, "Codex");
  });

  test("another team for the same client gets what was allowed for that client, not what was connected since", () => {
    pair("Laptop A", "Claude");
    const first = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
    pair("Laptop B", "Codex", "OpenRouter");
    const { client } = team(first);
    const ticked = (n: number) => team(n).ais.filter((x) => x.on).map((x) => x.ai);
    const second = core.edit("add-team", { name: "Prices", client: client.id }).id;
    assert.deepEqual([ticked(first), ticked(second)], [["Claude"], ["Claude"]]);
    allow(["Claude", "OpenRouter"], first);
    assert.deepEqual(ticked(second), ["Claude"], "a tick counts for its own team");
    assert.deepEqual(ticked(core.edit("add-team", { name: "News", client: client.id }).id), ["Claude", "OpenRouter"]);
    assert.deepEqual(ticked(core.edit("add-team", { name: "Orders", newClient: "Mill Street" }).id), ["Claude", "Codex"], "a new client starts with the plans there are, never with one that costs money");
  });

  test("thinking up a team for a client is work for that client too", () => {
    const a = pair("Laptop A", "Claude");
    const { client } = team(core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id);
    const b = pair("Laptop B", "Codex");
    core.removeHelper(a);
    run = core.design({ request: "A team that watches prices", client: client.id, once: "request-think-1" }).id;
    nothing(b);
    assert.match(waits(b), /Codex isn't allowed for this client\. Allow it on the page of one of its teams/);
  });

  test("the page says where each AI sends the team's data, and never guesses", () => {
    pair("Laptop A", "Claude", "Codex", "OpenRouter", "Ollama", "Practice AI one", "Something new");
    const says = (ai: string) => team().ais.find((x) => x.ai === ai)!.data;
    assert.match(says("Claude"), /Anthropic.*training unless/);
    assert.match(says("Codex"), /OpenAI.*training until.*isn't stated/);
    assert.match(says("OpenRouter"), /don't collect it or train on it/);
    assert.match(says("Ollama"), /^Stays on the computer/);
    assert.match(says("Practice AI one"), /^Made up/);
    assert.match(says("Something new"), /doesn't know/);
  });

  test("a client's team made before any computer was there keeps to the first computer's AIs", () => {
    const client = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
    pair("Laptop A", "Claude", "OpenRouter");
    pair("Laptop B", "Codex");
    assert.deepEqual(team(client).ais.map((x) => [x.ai, x.on]), [["Claude", true], ["Codex", false], ["OpenRouter", false]]);
    assert.equal(team().ais.find((x) => x.ai === "Codex")!.on, true, "the user's own work may use a new plan");
  });

  test("one that costs money needs a yes first, also for the user's own work", () => {
    const a = pair("Laptop A", "OpenRouter");
    run = core.ask(1, "Look", "request-paid-1").id;
    nothing(a);
    assert.match(waits(a), /^Waiting for an AI\. OpenRouter isn't allowed for this team/);
    allow(["OpenRouter"]);
    assert.equal(take(a).ai, "OpenRouter");
    const { data: _, ...how } = team().ais.find((x) => x.ai === "OpenRouter")!;
    assert.deepEqual(how, { ai: "OpenRouter", connected: true, paid: true, on: true, by: [] });
  });

  for (const [what, how] of [["at its limit", { why: "limit", until: 0 }], ["signed out", { why: "trouble", what: "signed_out" }]] as const) for (const mine of [true, false]) {
    test(`with "Any AI", a plan that is ${what} is no reason to use the paid one, ${mine ? "for own work" : "for a client"}, until the user allows it`, () => {
      const a = pair("Laptop A", "Claude", "OpenRouter");
      const n = mine ? 1 : core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
      run = core.ask(n, "Look", `request-any-${count++}`, true).id;
      const j = take(a);
      assert.equal(j.ai, "Claude");
      back(a, j, how.why === "limit" ? { ...how, until: home.clock.now + 60 * MINUTE } : how);
      nothing(a);
      assert.match(waits(a), /OpenRouter isn't allowed for this team/);
      home.clock.now += 20 * MINUTE;
      const later = next(a);
      if (later.status === "job") {
        assert.equal(later.job.ai, "Claude", "only the plan is tried again");
        back(a, later.job, how);
      }
      nothing(a);
      allow(["Claude", "OpenRouter"], n);
      assert.equal(take(a).ai, "OpenRouter");
    });
  }

  test("choosing an AI for a member allows it for the team, and it can't be ticked off under them", () => {
    const a = pair("Laptop A", "Claude", "OpenRouter");
    start(a, { mainAi: "Claude", backups: [{ ai: "OpenRouter" }] });
    assert.throws(() => allow(["Claude"]), /Mia works with OpenRouter\. Choose another AI there first/);
    back(a, take(a), { why: "limit", until: home.clock.now + 60 * MINUTE });
    assert.equal(take(a).ai, "OpenRouter");
    core.stop(run);
    // Everybody else, who may use any AI, may use it now as well.
    run = core.ask(1, "Look", "request-named-1").id;
    assert.equal(take(a).ai, "OpenRouter");
    core.stop(run);
    set("Mia", { mainAi: "Claude", backups: [] });
    run = core.ask(1, "Look", "request-named-2").id;
    nothing(a);
  });

  test("a home from before goes on with what its teams used", () => {
    const client = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
    pair("Laptop A", "Claude", "OpenRouter");
    home.sql("UPDATE teams SET ais = NULL");
    for (const [t, c] of [["teams", "ais"], ["runs", "urgent"], ["agents", "level"], ["agents", "backups"], ["agents", "main_effort"], ["tasks", "why"], ["tasks", "model"], ["tasks", "effort"], ["progress", "why"], ["checks", "ai"]]) home.sql(`ALTER TABLE ${t} DROP COLUMN ${c}`);
    home.sql("UPDATE settings SET value = '9' WHERE key = 'version'");
    core = home.reopen();
    const ticked = (n: number) => team(n).ais.filter((x) => x.on).map((x) => x.ai);
    assert.deepEqual([ticked(1), ticked(client)], [["Claude", "OpenRouter"], ["Claude"]]);
    assert.equal(agent("Mia").level, "standard");
  });
});

describe("a change to the client's tools, and then the main AI fails", () => {
  const LOOK = "airtable__list_records", SEND = "airtable__update_records";
  const change = (price: number): Proposal => ({ tool: SEND, input: { record: "rec1", price }, why: "The price changed." });
  /** Mia's first job asked for a change, which was sent. Her second one runs into the main AI's failure. */
  const sent = () => {
    const a = pair("Laptop A", "Claude", "Codex");
    const { client, agents } = team();
    core.linksFrom(a, { links: [{ client: client.id, as: "Mine", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: LOOK, from: "Airtable", about: "Lists." }, { name: SEND, from: "Airtable", about: "Updates.", changes: true }] }] } as never);
    core.edit("save-tools", { team: 1, agent: agents.find((x) => x.name === "Mia")!.id, before: { tools: [], asks: [] }, tools: [LOOK], asks: [SEND] });
    set("Mia", MAIN);
    run = core.ask(1, "Update the prices", "request-change", true).id;
    finish(a, take(a), { move: { do: "give_work", jobs: [{ member: "Mia", title: "First", instructions: "x", items: 1, after: [] }, { member: "Mia", title: "Second", instructions: "x", items: 1, after: [1] }] } });
    const one = take(a);
    save(a, one, 1, { changes: [change(5)] });
    finish(a, one);
    const id = Number(home.sql("SELECT id FROM actions WHERE status = 'asked'")[0].id);
    core.decideChange(id, { do: "approve" });
    const n = core.next(a, false, [], on, { changes: true });
    assert.equal(n.status, "change");
    assert.equal(core.startChange(a, id).status, "go");
    return { a, id };
  };
  const statuses = () => home.sql("SELECT status FROM actions ORDER BY id").map((x) => x.status);

  test("it is known that it was made: the backup goes on, and the same change isn't made again", () => {
    const { a, id } = sent();
    core.endChange(a, { change: id, how: "done", said: "ok" } as never);
    const two = take(a);
    assert.equal(two.ai, "Claude");
    back(a, two, { why: "trouble", what: "signed_out" });
    const k = take(a);
    assert.equal(k.ai, "Codex");
    save(a, k, 1, { changes: [change(5), change(6)] });
    finish(a, k);
    assert.deepEqual(statuses(), ["done", "dropped", "asked"], "only the other one is asked for");
    assert.match(events(), /was already made in this work, so it isn't made twice\. Airtable/);
  });

  test("it was only asked for so far: the backup doesn't ask for the same a second time", () => {
    const { a, id } = sent();
    core.endChange(a, { change: id, how: "failed", said: "" } as never);
    home.sql("UPDATE actions SET status = 'asked' WHERE id = ?", id);
    back(a, take(a), { why: "trouble", what: "signed_out" });
    const k = take(a);
    save(a, k, 1, { changes: [change(5)] });
    finish(a, k);
    assert.deepEqual(statuses(), ["asked", "dropped"]);
    assert.match(events(), /was already asked for in this work, so it isn't made twice/);
  });

  test("it isn't clear: nobody goes on until the user said whether it happened", () => {
    const { a, id } = sent();
    core.endChange(a, { change: id, how: "unsure", said: "" } as never);
    assert.deepEqual(statuses(), ["unsure"]);
    // The lead's other job is under way meanwhile.
    home.sql("UPDATE tasks SET waits_for = '[]' WHERE title = 'Second'");
    const two = take(a);
    assert.equal(two.title, "Second");
    back(a, two, { why: "trouble", what: "signed_out" });
    nothing(a);
    home.clock.now += 11 * MINUTE;
    // The main AI may be tried again: only another one has to wait.
    const again = take(a);
    assert.equal(again.ai, "Claude");
    back(a, again, { why: "trouble", what: "signed_out" });
    nothing(a);
    assert.match(waits(a), /Before another AI goes on, it has to be clear whether a change of this work was made/);
    assert.equal(core.overview([a]).needs[0].kind, "change");
    core.decideChange(id, { do: "happened" });
    assert.equal(take(a).ai, "Codex");
    assert.deepEqual(statuses(), ["done"]);
  });

  test("the backup gets exactly the same list as the main AI", () => {
    const { a, id } = sent();
    core.endChange(a, { change: id, how: "done", said: "ok" } as never);
    const two = take(a);
    back(a, two, { why: "trouble", what: "key_refused" });
    const k = take(a);
    const same = ({ ai: _a, handover: _h, model: _m, effort: _e, ...rest }: Job) => rest;
    assert.deepEqual(same(k), same(two));
    assert.deepEqual([k.tools, k.asks], [[LOOK], [SEND]]);
  });
});

test("the page says when the same AI wrote and checked a result, and the checker never hears any of it", () => {
  home = testHome(undefined, true);
  core = home.core;
  const a = pair("Laptop A", "Claude", "Codex");
  const rae = team().agents.find((x) => x.role === "reviewer")!.name;
  set(rae, { mainAi: "Codex" });
  start(a, MAIN, { items: 1, urgent: true });
  const j = take(a);
  back(a, j, { why: "trouble", what: "signed_out" });
  const k = take(a);
  save(a, k, 1, { effort: "medium" });
  finish(a, k);
  const check = take(a);
  assert.equal(check.kind, "review");
  assert.ok(!/Claude|backup|signed|level|medium effort/i.test(JSON.stringify({ ...check, ai: "", member: "" })), JSON.stringify(check));
  finish(a, check, { verdicts: [{ n: 1, ok: true, notes: "" }] });
  const [d] = core.runPage(run)!.jobs[1].done;
  assert.deepEqual([d.ai, d.sameAi], ["Codex (medium effort)", "Codex"]);
  assert.match(d.switched, /because Claude is signed out/);
});
