// One tick per account: what it lets an agent look up, what the user switched off, and what is new in it.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { Problem } from "../src/shared/check.ts";
import type { Job, ToolLink } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

let home: TestHome;
let core: Core;
let team: number;
let client: number;
beforeEach(() => {
  home = testHome();
  core = home.core;
  team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
  client = core.teamPage(team)!.client.id;
});

let codes = 0;
const pair = (name: string) => {
  core.addPairing(`code-${++codes}`);
  return core.pair(`code-${codes}`, `key-${codes}`, name, ["ai-one"])!.id;
};
/** "+airtable__update_order" may change something. */
const link = (names: string[], more: Partial<ToolLink> = {}): ToolLink => ({
  client, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 },
  tools: names.map((n) => ({ name: n.replace("+", ""), from: n.includes("shop__") ? "Shop" : "Airtable", about: "Does it.", ...(n.startsWith("+") ? { changes: true as const } : {}) })), ...more,
});
const says = (helper: number, names: string[], more: Partial<ToolLink> = {}) => core.linksFrom(helper, { links: [link(names, more)] });
const agent = (name = "Mia", t = team) => core.teamPage(t)!.agents.find((a) => a.name === name)!;
const ticks = (name = "Mia") => { const a = agent(name); return { tools: a.tools, asks: a.asks, accounts: a.accounts.map(({ account, off }) => ({ account, off })) }; };
const save = (want: { tools?: string[]; asks?: string[]; accounts?: { account: string; off: string[] }[] }, name = "Mia", before: unknown = ticks(name)) => core.edit("save-tools", { team, agent: agent(name).id, before, tools: [], asks: [], accounts: [], ...want });
const refused = (why: RegExp, ...args: Parameters<typeof save>) => {
  const was = JSON.stringify(ticks());
  assert.throws(() => save(...args), (e) => e instanceof Problem && why.test(e.message));
  assert.equal(JSON.stringify(ticks()), was);
};
const all = { account: "airtable", off: [] as string[] };
const next = (helper: number): Job | null => { const a = core.next(helper); return a.status === "job" ? a.job : null; };
let asked = 0;
/** The job for Mia that comes of a question. */
const jobFor = (helper: number): Job => {
  core.ask(team, "Find the orders", `accounts-${++asked}`.padEnd(14, "x"));
  const lead = next(helper)!;
  core.finish(helper, { job: lead.id, handover: lead.handover, ai: lead.ai!, move: { do: "give_work", jobs: [{ member: "Mia", title: "Orders", instructions: "I", items: 1 }] } });
  return next(helper)!;
};
const news = () => core.overview().accounts.map(({ name, looks, changes, stricter, looser, agents }) => ({ name, looks, changes, stricter, looser, agents: agents.map((a) => a.name) }));

describe("one tick for an account", () => {
  test("covers all that only looks, less what is switched off, and nothing that changes something", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders", "airtable__get_order", "+airtable__update_order", "shop__list_items"]);
    save({ accounts: [all] });
    assert.deepEqual(agent().accounts, [{ account: "airtable", name: "Airtable", off: [] }]);
    const job = jobFor(a);
    assert.deepEqual([job.tools, job.asks ?? []], [["airtable__get_order", "airtable__list_orders"], []]);
    save({ accounts: [{ account: "airtable", off: ["airtable__get_order"] }] });
    assert.deepEqual(core.teamPage(team)!.agents.find((x) => x.name === "Mia")!.accounts[0].off, ["airtable__get_order"]);
  });

  test("there is no most for what only looks, and still one for changes", () => {
    const a = pair("Laptop A");
    says(a, [...Array.from({ length: 60 }, (_, i) => `airtable__list_${i}`), ...Array.from({ length: 21 }, (_, i) => `+airtable__update_${i}`)]);
    save({ accounts: [all] });
    assert.equal(jobFor(a).tools!.length, 60);
    refused(/at most 20/, { accounts: [all], asks: Array.from({ length: 21 }, (_, i) => `airtable__update_${i}`) });
  });

  test("a change is switched on by itself, next to the account", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders", "+airtable__update_order"]);
    save({ accounts: [all], asks: ["airtable__update_order"] });
    const job = jobFor(a);
    assert.deepEqual([job.tools, job.asks], [["airtable__list_orders"], ["airtable__update_order"]]);
  });

  test("not with the web, not for a reviewer, not one nobody has, and not over a newer page", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders"]);
    core.edit("add-reviewer", { team });
    const reviewer = core.teamPage(team)!.agents.find((x) => x.role === "reviewer")!.name;
    refused(/never both/, { tools: ["web"], accounts: [all] });
    refused(/A reviewer/, { accounts: [all] }, reviewer);
    refused(/isn't there any more/, { accounts: [{ account: "shop", off: [] }] });
    refused(/isn't there any more/, { accounts: [{ account: "airtable", off: ["airtable__made_up"] }] });
    refused(/changed/i, { accounts: [all, all] });
    save({ accounts: [all] });
    refused(/changed/i, {}, "Mia", { tools: [], asks: [], accounts: [] });
  });

  test("the lead can have one too, and is told the account's name of a member, not a long list", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    save({ accounts: [all] });
    save({ accounts: [all] }, "Lead");
    core.ask(team, "Find the orders", "accounts-lead-x");
    const lead = next(a)!;
    assert.deepEqual([lead.tools, lead.members.map((m) => m.tools)], [["airtable__get_order", "airtable__list_orders"], [["Airtable"]]]);
  });

  test("a copied agent has none, and a removed client leaves nothing", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders"]);
    save({ accounts: [all] });
    const other = core.edit("add-team", { name: "Weekly report", client }).id;
    core.edit("copy-agent", { team, id: agent().id, to: other });
    assert.deepEqual(agent("Mia (2)", other).accounts, []);
    const pine = core.edit("save-client", { name: "Pine Street Dental" }).id;
    core.linksFrom(a, { links: [link(["airtable__list_orders"]), { ...link(["shop__list_items"]), client: pine }] });
    assert.equal(home.sql("SELECT * FROM accounts WHERE client_id = ?", pine).length, 1);
    core.edit("remove-client", { id: pine });
    assert.equal(home.sql("SELECT * FROM accounts WHERE client_id = ?", pine).length, 0);
  });

  test("it stays while its computer is away, and the page still knows what is in it", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders", "+airtable__update_order"]);
    save({ accounts: [all] });
    says(a, [], { problem: "closed" });
    assert.deepEqual(core.teamPage(team)!.offers.map((o) => [o.name, !!o.changes, o.on]), [["airtable__list_orders", false, []], ["airtable__update_order", true, []]]);
    save({ accounts: [{ account: "airtable", off: ["airtable__list_orders"] }] });
    save({ accounts: [] });
    assert.deepEqual(agent().accounts, []);
  });

  test("what one computer doesn't have yet isn't in a new job, so either can do it", () => {
    const a = pair("Laptop A"), b = pair("Desk B");
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    says(b, ["airtable__list_orders"]);
    save({ accounts: [all] });
    assert.deepEqual(jobFor(a).tools, ["airtable__list_orders"]);
  });

  test("ticks from before there were accounts count as they are", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    // This is what a page from before sends.
    core.edit("save-tools", { team, agent: agent().id, before: { tools: [], asks: [] }, tools: ["airtable__list_orders"], asks: [] });
    says(a, ["airtable__list_orders", "airtable__get_order", "airtable__list_customers"]);
    assert.deepEqual(jobFor(a).tools, ["airtable__list_orders"]);
  });
});

describe("what is new in an account", () => {
  test("nothing at first sight, and nothing for an account nobody uses", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders"]);
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    assert.deepEqual(news(), []);
  });

  test("a new one that looks comes with the tick, a new one that changes something doesn't, and the user is told of both", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders"]);
    save({ accounts: [all] });
    says(a, ["airtable__list_orders", "airtable__get_order", "+airtable__delete_order"]);
    assert.deepEqual(news(), [{ name: "Airtable", looks: ["airtable__get_order"], changes: ["airtable__delete_order"], stricter: [], looser: [], agents: ["Mia"] }]);
    const job = jobFor(a);
    assert.deepEqual([job.tools, job.asks ?? []], [["airtable__get_order", "airtable__list_orders"], []]);
    assert.deepEqual(agent().asks, []);
  });

  test("OK takes away only what the user saw", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders"]);
    save({ accounts: [all] });
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    says(a, ["airtable__list_orders", "airtable__get_order", "airtable__list_customers"]);
    core.edit("seen-actions", { client, account: "airtable", names: ["airtable__get_order"] });
    assert.deepEqual(news()[0].looks, ["airtable__list_customers"]);
    core.edit("seen-actions", { client, account: "airtable", names: ["airtable__list_customers"] });
    says(a, ["airtable__list_orders", "airtable__get_order", "airtable__list_customers"]);
    assert.deepEqual(news(), []);
  });

  test("one that only looked and may change something now is taken away, also when it was ticked by itself", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    save({ accounts: [all] });
    save({ tools: ["airtable__get_order"] }, "Lead");
    says(a, ["airtable__list_orders", "+airtable__get_order"]);
    const n = news()[0];
    assert.deepEqual([n.stricter, n.agents], [["airtable__get_order"], ["Lead", "Mia"]]);
    assert.deepEqual(jobFor(a).tools, ["airtable__list_orders"]);
  });

  test("one that waited for approval and only looks now stays off until the user switches it on", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders", "+airtable__get_order"]);
    save({ accounts: [all], asks: ["airtable__get_order"] });
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    assert.deepEqual([news()[0].looser, agent().accounts[0].off], [["airtable__get_order"], ["airtable__get_order"]]);
    const job = jobFor(a);
    assert.deepEqual([job.tools, job.asks ?? []], [["airtable__list_orders"], []]);
  });

  test("where two computers don't agree, the stricter one counts", () => {
    const a = pair("Laptop A"), b = pair("Desk B");
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    save({ accounts: [all] });
    says(b, ["airtable__list_orders", "+airtable__get_order"]);
    assert.deepEqual(news()[0].stricter, ["airtable__get_order"]);
    assert.deepEqual(jobFor(a).tools, ["airtable__list_orders"]);
  });

  test("a service that is only starting takes nothing away, and one that is back isn't new", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    save({ accounts: [all] });
    says(a, ["airtable__list_orders"], { note: "Airtable is still starting." });
    says(a, ["airtable__list_orders", "airtable__get_order"]);
    assert.deepEqual(news(), []);
  });

  test("the home of before learns at once what its computers said, without news", () => {
    const a = pair("Laptop A");
    says(a, ["airtable__list_orders"]);
    home.sql("DELETE FROM accounts");
    home.sql("UPDATE settings SET value = '8' WHERE key = 'version'");
    core = home.reopen();
    assert.deepEqual([home.sql("SELECT account FROM accounts").map((r) => r.account), news()], [["airtable"], []]);
  });
});
