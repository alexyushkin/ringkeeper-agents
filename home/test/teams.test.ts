// Setting up clients, teams and agents, and what a job is given of it.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { Problem } from "../src/shared/check.ts";
import type { Job } from "../src/shared/types.ts";
import { backToVersion4, testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

let home: TestHome;
let core: Core;
let helper: number;
beforeEach(() => {
  home = testHome();
  core = home.core;
  core.addPairing("code");
  helper = core.pair("code", "key", "Laptop A", ["ai-one"])!.id;
});

const edit = (what: string, sent: Record<string, unknown>) => core.edit(what, sent).id;
/** The change is refused in plain words, and nothing in the home is different. */
const refused = (what: string, sent: Record<string, unknown>, why: RegExp) => {
  const all = () => JSON.stringify(["clients", "teams", "agents", "skills", "rules"].map((t) => home.sql(`SELECT * FROM ${t}`)));
  const before = all();
  assert.throws(() => core.edit(what, sent), (e) => e instanceof Problem && why.test(e.message), `${what} ${JSON.stringify(sent).slice(0, 80)}`);
  assert.equal(all(), before);
};
const bakery = () => edit("add-team", { name: "Lead research", newClient: "Harbor Bakery" });
const agents = (team: number) => core.teamPage(team)!.agents;
const idOf = (team: number, name: string) => agents(team).find((a) => a.name === name)!.id;
const agent = (team: number, name: string) => core.agentPage(team, idOf(team, name))!;
let asked = 0;
const ask = (team: number) => core.ask(team, "Find suppliers", `request-${++asked}`.padEnd(12, "x")).id;
const take = (): Job => {
  const a = core.next(helper);
  assert.equal(a.status, "job");
  return (a as { job: Job }).job;
};
const give = (member: string, items = 1) => {
  const lead = take();
  assert.equal(core.finish(helper, { job: lead.id, handover: lead.handover, ai: "ai-one", move: { do: "give_work", jobs: [{ member, title: "T", instructions: "I", items }] } }).status, "saved");
  return lead;
};

describe("clients and teams", () => {
  test("a new team for a new client can work at once", () => {
    const team = bakery();
    assert.deepEqual([core.teamPage(team)!.client.name, agents(team).map((a) => `${a.name} ${a.role}`)], ["Harbor Bakery", ["Lead lead", "Mia member"]]);
    ask(team);
    give("Mia");
    assert.equal(take().team, "Lead research");
  });

  test("a client can have several teams, and two clients a team of the same name", () => {
    const client = core.teamPage(bakery())!.client.id;
    edit("add-team", { name: "Weekly report", client });
    refused("add-team", { name: "weekly REPORT", client }, /already has a team/);
    edit("add-team", { name: "Weekly report", client: 1 });
    assert.equal(core.overview().teams.filter((t) => t.clientId === client).length, 2);
  });

  test("a problem with the team keeps the new client out too", () => {
    refused("add-team", { name: " ", newClient: "Pine Street Dental" }, /team's name is missing/);
    refused("add-team", { name: "x".repeat(61), newClient: "Pine Street Dental" }, /too long/);
    refused("add-team", { name: "T", client: 99 }, /doesn't exist/);
    refused("add-team", { name: "T", newClient: "my own WORK" }, /already a client/);
  });

  test("a client can be renamed, and deleted with its teams, their lists and notes; its finished work stays", () => {
    const team = bakery();
    const { id } = core.teamPage(team)!.client;
    edit("save-client", { id, name: "Harbor Bakery and Caf\u00e9" });
    assert.equal(core.teamPage(team)!.client.name, "Harbor Bakery and Caf\u00e9");
    edit("save-document", { team, kind: "note", title: "Opening times", text: "Mondays closed" });
    edit("save-list", { team, name: "Flour", columns: [{ name: "Name" }], by: 0, kind: "name", country: "US", client: false });
    const run = core.ask(team, "Find flour", "a-made-up-request").id;
    refused("remove-client", { id }, /still working\. Stop its work first/);
    assert.ok(core.teamPage(team), "nothing is half deleted");
    core.stop(run);
    edit("remove-client", { id });
    assert.ok(!core.overview().clients.some((c) => c.id === id));
    assert.equal(core.teamPage(team), null);
    assert.ok(!core.clientNames().clients.some((c) => c.id === id), "a computer hears nothing of it any more");
    assert.equal(core.runPage(run)!.request, "Find flour");
    assert.equal(String(home.sql("SELECT c.name FROM clients c JOIN teams t ON t.client_id = c.id WHERE t.id = ?", team)[0].name), "Harbor Bakery and Caf\u00e9");
    assert.doesNotMatch(JSON.stringify([home.sql("SELECT * FROM documents"), home.sql("SELECT * FROM lists")]), /Mondays|Flour/);
    refused("add-team", { name: "New", client: id }, /doesn't exist/);
    refused("remove-client", { id }, /doesn't exist/);

    // Its name is free again, and the new one is another client.
    const again = edit("save-client", { name: "Harbor Bakery and Caf\u00e9" });
    assert.notEqual(again, id);
    edit("remove-client", { id: again });
    assert.ok(!core.overview().clients.some((c) => c.id === again));
  });

  test("the place a home comes with can be deleted too, also as the last one, and the user can make one again", () => {
    const team = bakery();
    refused("add-team", { name: "T", newClient: "Me", own: true }, /already a place for your own work: My own work/);
    edit("remove-client", { id: 1 });
    assert.deepEqual(core.overview().clients.map((c) => [c.name, c.own]), [["Harbor Bakery", false]]);
    edit("remove-client", { id: core.teamPage(team)!.client.id });
    core = home.core = home.reopen();
    assert.deepEqual([core.overview().clients, core.overview().teams, core.clientNames().clients], [[], [], []], "it doesn't come back by itself");

    const mine = edit("add-team", { name: "Reports", newClient: "My company", own: true });
    const other = edit("add-team", { name: "Orders", newClient: "Pine Street Dental", own: false });
    assert.deepEqual(core.overview().clients.map((c) => [c.name, c.own]), [["My company", true], ["Pine Street Dental", false]]);
    refused("save-client", { name: "Me too", own: true }, /already a place for your own work: My company/);
    // What only does the user's own work is offered there, and still never to a client.
    const offered = (id: number) => core.teamPage(id)!.ais.some((a) => a.ai === "MiniMax");
    core.addPairing("Laptop A");
    core.pair("Laptop A", "key-a", "Laptop A", ["Claude", "MiniMax"]);
    assert.deepEqual([offered(mine), offered(other)], [true, false]);
  });

  test("a home from before clients could be deleted keeps all of them", () => {
    const team = bakery();
    home.sql("ALTER TABLE clients DROP COLUMN removed");
    home.sql("UPDATE settings SET value = '14' WHERE key = 'version'");
    core = home.core = home.reopen();
    const { id } = core.teamPage(team)!.client;
    assert.ok(core.overview().clients.some((c) => c.id === id));
    edit("remove-client", { id });
    assert.ok(!core.overview().clients.some((c) => c.id === id));
  });

  test("a team's new name leaves its limits and its client's name alone, and the other way round", () => {
    const team = bakery();
    const limits = { jobs: 7, atOnce: 3, minutes: 45, waitingDays: 4, sendBacks: 1 };
    edit("save-team", { team, name: "Lead research", ...limits });
    // As the page's form Rename team sends it.
    edit("save-team", { team, ...core.teamPage(team)!.limits, name: "Suppliers" });
    const t = core.teamPage(team)!;
    assert.deepEqual([t.name, t.client.name, t.limits], ["Suppliers", "Harbor Bakery", limits]);
    edit("save-client", { id: t.client.id, name: "Harbor Bakery and Café" });
    assert.deepEqual([core.teamPage(team)!.name, core.teamPage(team)!.limits], ["Suppliers", limits]);
  });

  test("a team can't be moved to another client", () => {
    const team = bakery();
    const before = core.teamPage(team)!.client.id;
    edit("save-team", { team, name: "New name", jobs: 5, minutes: 30, waitingDays: 2, client: 1, client_id: 1, clientId: 1 });
    assert.deepEqual([core.teamPage(team)!.client.id, core.teamPage(team)!.name], [before, "New name"]);
  });

  test("limits are whole numbers in a sensible range, and count for new requests", () => {
    const old = ask(1);
    const ok = { team: 1, name: "First team", jobs: 5, minutes: 30, waitingDays: 2 };
    for (const [k, v] of [["jobs", 0], ["jobs", 201], ["jobs", "5"], ["minutes", 1.5], ["minutes", 1441], ["waitingDays", 31], ["waitingDays", null], ["atOnce", 0], ["atOnce", 11]] as const) refused("save-team", { ...ok, [k]: v }, /whole number/);
    edit("save-team", ok);
    assert.deepEqual(core.runPage(ask(1))!.limits, { jobs: 5, atOnce: 2, minutes: 30, waitingDays: 2, sendBacks: 2 });
    assert.equal(core.runPage(old)!.limits.jobs, 20);
  });

  test("a removed team takes no new work, and its finished work stays", () => {
    const team = bakery();
    const run = ask(team);
    refused("remove-team", { team }, /still working/);
    core.stop(run);
    edit("remove-team", { team });
    assert.throws(() => ask(team), /doesn't exist/);
    assert.equal(core.teamPage(team), null);
    assert.ok(!core.overview().teams.some((t) => t.id === team));
    assert.equal(core.runPage(run)!.team, "Lead research");
  });
});

describe("agents", () => {
  const mia = (v: Record<string, unknown> = {}) => ({ team: 1, id: 2, version: 1, name: "Mia", instructions: "New way", mainAi: "any", backupAi: null, ...v });

  test("a change is a new version, and a job keeps the one it was given", () => {
    ask(1);
    give("Mia");
    edit("save-agent", mia());
    assert.equal(agent(1, "Mia").version, 2);
    const job = take();
    assert.equal(job.member.version, 1);
    assert.notEqual(job.member.instructions, "New way");
  });

  test("two devices can't overwrite each other, and the same change twice is one", () => {
    edit("save-agent", mia());
    edit("save-agent", mia());
    assert.equal(agent(1, "Mia").version, 2);
    refused("save-agent", mia({ instructions: "From the other device" }), /changed in the meantime/);
  });

  test("names are unique in a team, because the lead gives work by name", () => {
    refused("save-agent", { team: 1, name: "mia", instructions: "x", mainAi: "any" }, /already someone called/);
    refused("save-agent", mia({ name: "LEAD" }), /already someone called/);
  });

  test("main and backup AI come from the list and differ", () => {
    edit("save-agent", mia({ mainAi: "Claude", backupAi: "Codex" }));
    assert.deepEqual([agent(1, "Mia").mainAi, agent(1, "Mia").backups.map((b) => b.ai)], ["Claude", ["Codex"]]);
    assert.deepEqual(core.overview().ais, ["Claude", "Codex", "ai-one"]);
    for (const v of [{ mainAi: "Claude", backupAi: "Claude" }, { mainAi: "Other" }, { mainAi: "any", backupAi: "Codex" }, { mainAi: "Claude", backupAi: "Other" }]) refused("save-agent", mia({ version: 2, ...v }), /AI/);
  });

  test("the lead stays, and so does at least one member", () => {
    refused("remove-agent", { team: 1, id: 1 }, /needs its lead/);
    refused("remove-agent", { team: 1, id: 2 }, /at least one member/);
    edit("save-agent", { team: 1, name: "Noah", instructions: "You write.", mainAi: "any" });
    ask(1);
    give("Mia");
    edit("remove-agent", { team: 1, id: 2 });
    assert.deepEqual(agents(1).map((a) => a.name), ["Lead", "Noah"]);
    // What Mia was given is still finished.
    assert.equal(take().member.name, "Mia");
    // Her number is never used again.
    assert.ok(edit("save-agent", { team: 1, name: "Mia", instructions: "New", mainAi: "any" }) > 3);
  });

  test("a team has room for 12 members", () => {
    for (let i = 2; i <= 12; i++) edit("save-agent", { team: 1, name: `M${i}`, instructions: "x", mainAi: "any" });
    refused("save-agent", { team: 1, name: "One more", instructions: "x", mainAi: "any" }, /at most 12/);
  });

  test("a key in what the user types is refused", () => {
    const key = `sk-made-up-${"a1b2c3d4".repeat(3)}`;
    refused("save-agent", mia({ instructions: `Use ${key}` }), /key or password/);
    refused("save-skill", { team: 1, agent: 2, title: "T", text: `Use ${key}` }, /key or password/);
    refused("save-rule", { team: 1, text: `Use ${key}` }, /key or password/);
  });
});

describe("skills and team rules", () => {
  test("each agent's job holds its own skills and the team's rules, nothing of another agent", () => {
    edit("save-agent", { team: 1, name: "Noah", instructions: "You write.", mainAi: "any" });
    edit("save-skill", { team: 1, agent: 1, title: "Split work", text: "LEAD-SKILL" });
    edit("save-skill", { team: 1, agent: 2, title: "Compare prices", text: "MIA-SKILL" });
    edit("save-skill", { team: 1, agent: 3, title: "Write short", text: "NOAH-SKILL" });
    edit("save-rule", { team: 1, text: "Prices in euros." });
    ask(1);
    const lead = give("Mia");
    const job = take();
    assert.deepEqual([lead.skills, lead.rules], [[{ title: "Split work", text: "LEAD-SKILL" }], ["Prices in euros."]]);
    assert.deepEqual([job.skills, job.rules], [[{ title: "Compare prices", text: "MIA-SKILL" }], ["Prices in euros."]]);
    assert.doesNotMatch(JSON.stringify(job), /LEAD-SKILL|NOAH-SKILL/);
  });

  test("a job keeps the skills and rules it was given, also when they are changed or removed", () => {
    const skill = edit("save-skill", { team: 1, agent: 2, title: "Compare prices", text: "old" });
    const rule = edit("save-rule", { team: 1, text: "Old rule." });
    const gone = edit("save-rule", { team: 1, text: "Removed rule." });
    ask(1);
    give("Mia");
    edit("save-skill", { team: 1, agent: 2, id: skill, version: 1, title: "Compare prices", text: "new" });
    edit("save-rule", { team: 1, id: rule, text: "New rule." });
    edit("remove-rule", { team: 1, id: gone });
    const job = take();
    assert.deepEqual([job.skills[0].text, job.rules], ["old", ["Old rule.", "Removed rule."]]);
    core.finish(helper, { job: job.id, handover: job.handover, ai: "ai-one" });
    core.stop(core.overview().runs[0].id);
    ask(1);
    give("Mia");
    const next = take();
    assert.deepEqual([next.skills[0].text, next.rules], ["new", ["New rule."]]);
    edit("remove-skill", { team: 1, agent: 2, id: skill });
    assert.deepEqual(agent(1, "Mia").skills, []);
    assert.equal(take().skills[0].text, "new", "handed out again, it is the same job");
  });

  test("a rule kept for one agent never goes to the team", () => {
    edit("save-rule", { team: 1, text: "For all." });
    edit("save-rule", { team: 1, agent: 2, text: "For Mia only." });
    ask(1);
    assert.deepEqual(give("Mia").rules, ["For all."]);
    assert.deepEqual(core.teamPage(1)!.rules.map((r) => r.text), ["For all."]);
    assert.deepEqual([take()].map((j) => [j.rules, j.lessons]), [[["For all."], ["For Mia only."]]]);
  });

  test("a rule remembers which one it replaced; the same rule twice is one", () => {
    const first = edit("save-rule", { team: 1, text: "Short answers." });
    assert.equal(edit("save-rule", { team: 1, text: "short  answers." }), first);
    const second = edit("save-rule", { team: 1, id: first, text: "Very short answers." });
    assert.deepEqual(home.sql("SELECT id, status, replaces, source FROM rules ORDER BY id").map((r) => ({ ...r })), [
      { id: first, status: "replaced", replaces: null, source: "user" }, { id: second, status: "used", replaces: first, source: "user" }]);
    refused("save-rule", { team: 1, id: first, text: "From an old page." }, /changed in the meantime/);
    const other = edit("save-rule", { team: 1, text: "Prices in euros." });
    refused("save-rule", { team: 1, id: other, text: "very short answers." }, /already has that rule/);
  });

  test("there is a limit on how much goes along with every question", () => {
    for (let i = 0; i < 30; i++) edit("save-rule", { team: 1, text: `Rule ${i}` });
    refused("save-rule", { team: 1, text: "One more" }, /at most 30/);
    refused("save-rule", { team: 1, text: "x".repeat(501) }, /too long/);
    for (let i = 0; i < 4; i++) edit("save-skill", { team: 1, agent: 2, title: `Long ${i}`, text: "x".repeat(10_000) });
    refused("save-skill", { team: 1, agent: 2, title: "More", text: "x" }, /at most 40000/);
    for (let i = 0; i < 10; i++) edit("save-skill", { team: 1, agent: 1, title: `Short ${i}`, text: "x" });
    refused("save-skill", { team: 1, agent: 1, title: "More", text: "x" }, /at most 10/);
  });

  test("two devices can't overwrite each other's skill", () => {
    const id = edit("save-skill", { team: 1, agent: 2, title: "S", text: "one" });
    edit("save-skill", { team: 1, agent: 2, id, version: 1, title: "S", text: "two" });
    refused("save-skill", { team: 1, agent: 2, id, version: 1, title: "S", text: "three" }, /changed in the meantime/);
    refused("save-skill", { team: 1, agent: 2, title: "s", text: "x" }, /already a skill/);
  });
});

describe("teams are kept apart", () => {
  test("nothing of a team can be read or changed by naming another one, also of the same client", () => {
    const a = bakery();
    const b = edit("add-team", { name: "Weekly report", client: core.teamPage(a)!.client.id });
    const mia = idOf(a, "Mia");
    const skill = edit("save-skill", { team: a, agent: mia, title: "S", text: "A-SKILL" });
    const rule = edit("save-rule", { team: a, text: "A-RULE" });
    const before = JSON.stringify([core.teamPage(a), core.agentPage(a, mia)]);
    assert.equal(core.agentPage(b, mia), null);
    for (const [what, sent] of [
      ["save-agent", { id: mia, version: 1, name: "X", instructions: "X", mainAi: "any" }], ["remove-agent", { id: mia }], ["copy-agent", { id: mia, to: b }],
      ["save-skill", { agent: mia, id: skill, version: 1, title: "X", text: "X" }], ["remove-skill", { agent: mia, id: skill }],
    ] as const) refused(what, { team: b, ...sent }, /isn't in this team/);
    refused("save-rule", { team: b, id: rule, text: "X" }, /changed in the meantime/);
    edit("remove-rule", { team: b, id: rule });
    assert.equal(JSON.stringify([core.teamPage(a), core.agentPage(a, mia)]), before);
    ask(b);
    assert.doesNotMatch(JSON.stringify([give("Mia"), take()]), /A-SKILL|A-RULE/);
  });

  test("a copied agent takes its instructions and skills, and nothing else", () => {
    const a = bakery();
    const b = edit("add-team", { name: "Reports", newClient: "Pine Street Dental" });
    const mia = idOf(a, "Mia");
    edit("save-skill", { team: a, agent: mia, title: "Compare prices", text: "Per kilo" });
    edit("save-rule", { team: a, text: "A-RULE" });
    // A lesson of hers, as M4 will keep it.
    home.sql("INSERT INTO rules (team_id, id, agent_id, text, source, status, made_at) VALUES (?, 99, ?, 'A-LESSON', 'user', 'used', 0)", a, mia);
    const run = ask(a);
    give("Mia");
    const job = take();
    core.save(helper, { job: job.id, handover: job.handover, ai: "ai-one", n: 1, item: { title: "A-RESULT", text: "A-RESULT", points: [], sources: [], decisions: [], questions: [] } });
    core.stop(run);
    edit("save-agent", { team: a, id: mia, version: 1, name: "Mia", instructions: "The newest way", mainAi: "Claude", backupAi: "Codex", mainModel: "opus" });

    const id = edit("copy-agent", { team: a, id: mia, to: b });
    const copy = core.agentPage(b, id)!;
    assert.deepEqual({ ...copy, id: 0 }, {
      id: 0, name: "Mia (2)", role: "member", version: 1, instructions: "The newest way", level: "standard", mainAi: "any", mainModel: "", mainEffort: "", backups: [], pictures: false, skills: [{ id: 1, version: 1, title: "Compare prices", text: "Per kilo" }],
    });
    // From now on they are two: a change to one leaves the other alone.
    edit("save-skill", { team: b, agent: id, id: 1, version: 1, title: "Compare prices", text: "Per box" });
    assert.equal(core.agentPage(a, mia)!.skills[0].text, "Per kilo");
    ask(b);
    assert.doesNotMatch(JSON.stringify([give("Mia (2)"), take()]), /A-RULE|A-LESSON|A-RESULT|Harbor/);
  });

  test("a copied lead becomes a member", () => {
    const a = bakery();
    edit("copy-agent", { team: a, id: idOf(a, "Lead"), to: 1 });
    assert.deepEqual(agents(1).map((x) => `${x.name} ${x.role}`), ["Lead lead", "Mia member", "Lead (2) member"]);
  });
});

test("a home from M1 is updated: its team, work and answers stay, and it can be changed", () => {
  const run = ask(1);
  give("Mia", 2);
  backToVersion4(home.sql);
  for (const t of ["skills", "rules"]) home.sql(`DROP TABLE ${t}`);
  home.sql("ALTER TABLE teams DROP COLUMN removed");
  for (const c of ["gets", "waits_for", "ai"]) home.sql(`ALTER TABLE tasks DROP COLUMN ${c}`);
  home.sql("ALTER TABLE helpers DROP COLUMN rests");
  home.sql("UPDATE settings SET value = '2' WHERE key = 'version'");
  core = home.reopen();
  core = home.reopen();
  const job = take();
  assert.deepEqual([job.left, job.skills, job.rules, core.runPage(run)!.status], [[1, 2], [], [], "working"]);
  edit("save-rule", { team: 1, text: "Prices in euros." });
  assert.equal(core.teamPage(1)!.rules.length, 1);
});
