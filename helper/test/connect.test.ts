// The clients' tools through Ringkeeper Connect: one client for each team, chosen on this computer, and only for looking
// things up. Connect here is a stand-in with made-up clients.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import type { Job } from "../../home/src/shared/types.ts";
import type { Ai } from "../src/ai.ts";
import { Connect, ConnectSays, NoTools } from "../src/connect.ts";
import type { Link } from "../src/connect.ts";
import { kindOf, reads } from "../src/reads.ts";
import type { Shown } from "../src/reads.ts";
import { Store } from "../src/store.ts";
import { TOOL_NAME, ToolSays, offerTools } from "../src/tools.ts";
import { KEY, fakeConnect } from "./fake-connect.ts";
import type { FakeClient, FakeConnect } from "./fake-connect.ts";
import { World, everything, newFolder, quickAi, removeFolder, runHelper, until } from "./kit.ts";

const clients = (): FakeClient[] => [
  { id: "sunny", name: "Sunny Travel", tools: [{ name: "airtable__list_orders", from: "Airtable", about: "Lists the orders.", answer: () => "SUNNY-SECRET" }] },
  { id: "harbor", name: "Harbor Bakery", tools: [
    { name: "airtable__list_orders", from: "Airtable", about: "Lists the orders.", answer: (i) => `Order for ${String(i.name)}: 12 loaves` },
    { name: "airtable__get_order", from: "Airtable", about: "Reads one order.", answer: () => ({ text: "No such order.", failed: true }) },
    { name: "airtable__update_order", from: "Airtable" }, { name: "airtable__delete_order", from: "Airtable" },
    { name: "airtable__get_page", from: "Airtable", about: "Reads a page.", input: { type: "object", properties: { where: { type: "object", properties: { pageUrl: { type: "string" } } } } } },
    { name: "db__query", from: "Database", input: { type: "object", properties: { sql: { type: "string" } } } },
    { name: "mail__search_threads", from: "Gmail", google: true, about: "Searches the mailbox." }, { name: "office__read_mail", from: "Our office", about: "Reads an email from Gmail." },
    { name: "news__search_news", from: "News", shared: true, about: "Finds news about a word." },
  ] },
];
const harbor: Link = { client: 2, clientName: "Harbor Bakery", id: "harbor", name: "Harbor Bakery" };
const never = new AbortController().signal;
const job = (clientId = 2) => ({ clientId }) as Job;

let folder: string;
let fake: FakeConnect;
let links: Link[];
let lines: string[];
let connect: Connect;
const folders: string[] = [];
beforeEach(async () => {
  folders.push((folder = newFolder()));
  fake = await fakeConnect(folder, clients());
  links = [harbor];
  lines = [];
  connect = new Connect(() => links, folder, (l) => lines.push(l));
});
afterEach(() => fake.close());
after(() => Promise.all(folders.map(removeFolder)));
const one = async (name = "airtable__list_orders") => (await connect.toolsFor(job(), [name], never))[0];
const says = (what: RegExp) => (e: unknown) => e instanceof ToolSays && what.test(e.message);

describe("what is offered", () => {
  test("what clearly just reads, apart from what can change something. Of Google's only its own tools, and nothing that opens an address", async () => {
    const [l] = (await connect.report()).links;
    assert.deepEqual(l.tools.filter((t) => !t.changes).map((t) => [t.name, t.from, t.shared]), [["airtable__list_orders", "Airtable", undefined], ["airtable__get_order", "Airtable", undefined], ["mail__search_threads", "Gmail", undefined], ["news__search_news", "News", true]]);
    assert.deepEqual([l.as, l.left, l.problem], ["Harbor Bakery", { google: 1, web: 1 }, ""]);
    assert.deepEqual(l.tools.filter((t) => t.google).map((t) => t.name), ["mail__search_threads"]);
    assert.deepEqual(l.tools.filter((t) => t.changes).map((t) => t.name), ["airtable__update_order", "airtable__delete_order", "db__query"]);
    assert.equal(l.tools[0].about, "Lists the orders.", "without Connect's label");
  });

  test("a name alone never makes a tool one that looks: what it says about itself and what Connect says count too, and the strictest wins", () => {
    const is = (name: string, about: string, more: Partial<Shown> = {}) => kindOf({ name, about, input: {}, ...more });
    // Texts in the way real services write them.
    for (const [name, about] of [
      ["list_bases", "Lists all bases that you have access to. Use this to get the id of the base you want to use. If the response includes an offset, pass it in a subsequent call."],
      ["list_records", "Lists records of a table. When writing these values back via create_records or update_records, use the plain name instead. Try list_pages otherwise."],
      ["get_item", "Retrieves details about an item. Make multiple calls for multiple items. Fetch the address for its fields and use it with update_item."],
      ["list_ads", "Ads in one ad account: id, name, status and picture. Give account_id."], ["get_me", "Who this account is: name and job title."],
      ["list_folders", "Lists the folders, each with how many messages it has. Changes nothing."], ["get_invoice", "Returns one invoice. Never deletes or changes anything."],
      ["list_apps", "Lists your apps. Requires an API key. Never returns secrets."],
    ]) assert.equal(is(name, about), "look", name);
    for (const [name, about, why] of [
      ["list_things", "", "it says nothing about itself"], ["list_things", "Does list_things.", "nor is this clear"], ["orders", "Lists the orders.", "the name says nothing"],
      ["get_messages", "Gets the messages and marks them as read, so they're not shown again.", ""], ["get_drive", "Gets a drive, or creates one.", ""],
      ["get_report", "Generates a report and emails it to everybody.", ""], ["fetch_orders", "Fetches new orders. It also archives the old ones.", ""],
      ["view_item", "Views an item. Then deletes it.", ""], ["check_in", "Checks a guest in and sends the door code.", ""], ["delete_order", "Lists the orders.", ""],
    ]) assert.equal(is(name, about), "change", `${name}: ${about} ${why}`);
    const list = ["list_orders", "Lists the orders."] as const;
    assert.equal(is(...list, { marks: { readOnlyHint: false } }), "change", "its own marks are stricter");
    assert.equal(is(...list, { marks: { readOnlyHint: true, destructiveHint: true } }), "change");
    assert.equal(is(...list, { connect: "change" }), "change", "Connect is stricter");
    assert.equal(is(...list, { connect: "something new" }), "change");
    assert.equal(is("orders", "Lists the orders.", { marks: { readOnlyHint: true } }), "look", "two say so, and nobody says otherwise");
    assert.equal(is("delete_orders", "Lists the orders.", { marks: { readOnlyHint: true }, connect: "read" }), "change", "whatever else is claimed");
    for (const f of ["mark_as_read", "create_if_missing", "send_copy", "sql"]) assert.equal(is(...list, { input: { properties: { [f]: {} } } }), "change", f);
    for (const f of ["updated_after", "created_at", "send_time", "page_token"]) assert.equal(is(...list, { input: { properties: { [f]: {} } } }), "look", f);
  });

  test("what shows or makes keys, passwords or sign-in settings is never offered, not even for asking", async () => {
    const is = (name: string, about = "Lists them.", input: unknown = {}) => kindOf({ name, about, input, marks: { readOnlyHint: true }, connect: "read" });
    for (const n of ["list_secrets", "get_connection_string", "ListSigningKey", "CreateNewKey", "rotate_credential", "get_env", "list_project_envs", "get_auth_config", "add_auth_oauth_provider", "reset_role_password", "create_sdk_key", "FetchSipCredential", "get_token", "list_environment_variables"]) assert.equal(is(n), "never", n);
    for (const n of ["suggest_keywords", "list_authors", "get_monkey", "list_events"]) assert.notEqual(is(n), "never", n);
    assert.equal(is("get_settings", "Returns the API key and the webhook address, not the password."), "never", "what it says counts too");
    assert.equal(is("get_project", "Gets a project. The answer holds its environment variables."), "never");
    assert.equal(is("team_reader", "Run one of these (read-only) get-team, get-team-env-vars"), "never");
    assert.equal(is("sign_in", "Opens a page.", { properties: { password: {} } }), "never", "so does what it asks for");
    fake.clients[1].tools.push({ name: "airtable__list_secrets", from: "Airtable", about: "Lists the secrets." });
    const [l] = (await connect.report()).links;
    assert.ok(!l.tools.some((t) => t.name === "airtable__list_secrets"));
    assert.equal(l.left.keys, 1);
    for (const asked of [[["airtable__list_secrets"], []], [[], ["airtable__list_secrets"]]]) await assert.rejects(connect.toolsFor(job(), asked[0], never, asked[1]), NoTools);
  });

  test("what the service itself or Connect marks as a change waits for the user", async () => {
    Object.assign(fake.clients[1].tools[0], { marks: { readOnlyHint: false } });
    Object.assign(fake.clients[1].tools[1], { kind: "change" });
    const [l] = (await connect.report()).links;
    assert.deepEqual(l.tools.filter((t) => t.changes).map((t) => t.name).slice(0, 2), ["airtable__list_orders", "airtable__get_order"]);
    assert.deepEqual(l.tools.filter((t) => t.unsure).map((t) => t.name), ["airtable__list_orders", "airtable__get_order", "db__query"], "the page says why these wait for a yes");
    await assert.rejects(one(), NoTools);
  });

  test("a name that isn't clear counts as a change", () => {
    for (const n of ["list_bases", "FetchCall", "TwilioApiV2010--ListMessage", "notion-search", "get_workflow_details", "read_doc"]) assert.ok(reads(n), n);
    for (const n of ["get_or_create", "send_mail", "TwilioApiV2010--CreateCall", "sync", "orders", "invoke_api_endpoint", "run_sql", "ListPhoneNumberAssignedAddOn", "test_workflow", "search_and_replace_update", "cancel_list", ""]) assert.ok(!reads(n), n);
  });

  test("a connection of Google's with an ordinary name is found by what its tools say", async () => {
    fake.clients[1].tools = [{ name: "post__search_mail", from: "Post", about: "Search a Gmail account." }, { name: "post__get_thread", from: "Post", about: "Read a conversation." }];
    const [l] = (await connect.report()).links;
    assert.deepEqual([l.tools, l.left.google], [[], 2]);
  });

  test("one that says Google isn't in it isn't Google's. One that has it is, whatever else it says", async () => {
    const all = (about: string) => ({ from: "Pages", about: `Searches the pages. ${about}` });
    fake.clients[1].tools = [{ name: "pages__search_pages", ...all("Does not search connected apps; use search_apps for Google Drive.") }, { name: "pages__search_all", ...all("Does not search mail. Searches Google Drive too.") },
      { name: "pages__search_more", ...all("With Google Drive, does not search old files.") }, ...["page", "menu", "note", "photo", "table", "owner", "rota"].map((n) => ({ name: `pages__get_${n}`, from: "Pages" }))];
    const [l] = (await connect.report()).links;
    assert.deepEqual([l.tools[0].name, l.tools.length, l.left.google], ["pages__search_pages", 8, 2]);
  });
});

describe("one client", () => {
  test("every question goes to the chosen client, though another one is active", async () => {
    const t = await one();
    assert.equal(await t.run({ name: "Mill" }, never), "Order for Mill: 12 loaves");
    assert.deepEqual(fake.ran, [{ client: "harbor", tool: "airtable__list_orders", input: { name: "Mill" } }]);
    await t.run({ client: "sunny", tool: "airtable__update_order" }, never);
    assert.deepEqual([fake.ran[1].client, fake.ran[1].tool], ["harbor", "airtable__list_orders"], "whatever the fields are called");
    assert.ok(!fake.names.includes("ringkeeper_use_client"), "the active client of the user's other apps stays");
  });

  test("an AI that names another client is refused, and what it writes stays inside the tool's own fields", async () => {
    const o = await offerTools([await one()], never, connect.hide());
    const use = async (name: string, input: object) => ((await (await fetch(o.url, { method: "POST", headers: { Authorization: `Bearer ${o.key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }) })).json()) as any).result.content[0].text as string;
    try {
      assert.match(await use("airtable__list_orders", { client: "Sunny Travel" }), /This tool has no "client"/);
      assert.match(await use("airtable__list_orders", { name: "x", ringkeeper_client: "sunny" }), /This tool has no "ringkeeper_client"/);
      for (const n of ["ringkeeper_call_tool", "ringkeeper_use_client", "airtable__delete_order", "airtable__get_order"]) assert.match(await use(n, {}), /This job has no tool with that name/, n);
      assert.equal(fake.ran.length, 0);
      await use("airtable__list_orders", { name: '", "client": "sunny' });
      assert.deepEqual(fake.ran.map((r) => r.client), ["harbor"]);
    } finally {
      o.close();
    }
  });

  test("a team whose client isn't chosen here gets nothing", async () => {
    await assert.rejects(connect.toolsFor(job(1), ["airtable__list_orders"], never), NoTools);
    await assert.rejects(connect.toolsFor({} as Job, ["airtable__list_orders"], never), NoTools);
    assert.equal(fake.names.length, 0);
  });

  test("a tool that isn't offered isn't given either, whatever the home's list says", async () => {
    for (const n of ["airtable__delete_order", "db__query", "mail__search_threads", "airtable__get_page", "ringkeeper_use_client"]) await assert.rejects(connect.toolsFor(job(), [n], never), NoTools, n);
    await assert.rejects(connect.toolsFor(job(), ["airtable__list_orders", "airtable__delete_order"], never), NoTools, "half of the list isn't enough");
  });

  test("an answer for another client isn't used", async () => {
    const t = await one();
    fake.wrong.client = "sunny";
    await assert.rejects(t.run({}, never), says(/^This can't be looked up right now/));
    assert.equal((await connect.report()).links[0].problem, "client");
  });

  test("Connect's own words, which name other clients, stay on this computer", async () => {
    const t = await one();
    assert.equal(await t.run({ name: "x" }, never), "Order for x: 12 loaves", "without the line that names the active client");
    fake.clients[1].tools.shift();
    await assert.rejects(t.run({}, never), (e) => e instanceof ToolSays && !/Sunny/.test(e.message));
    assert.match(lines.join("\n"), /belongs to Sunny Travel/);
    fake.clients.splice(1, 1);
    const report = await connect.report();
    assert.equal(report.links[0].problem, "client");
    assert.doesNotMatch(JSON.stringify(report), /Sunny/);
    await assert.rejects(connect.toolsFor(job(), ["airtable__list_orders"], never), (e) => e instanceof NoTools && !/Sunny/.test(e.message));
  });

  test("taking the choice back ends it at once, also for a job under way", async () => {
    const t = await one();
    links = [];
    await assert.rejects(t.run({}, never), says(/any more/));
    links = [{ ...harbor, id: "sunny" }];
    await assert.rejects(t.run({}, never), says(/any more/));
    assert.equal(fake.ran.length, 0);
  });

  test("a client that has to be switched to first is left alone", async () => {
    fake.clients[1].switchFirst = true;
    assert.equal((await connect.report()).links[0].problem, "client");
    assert.ok(!fake.names.includes("ringkeeper_use_client"));
  });
});

describe("reaching Connect", () => {
  test("what a service says when it fails goes to the AI", async () => {
    await assert.rejects((await one("airtable__get_order")).run({}, never), says(/^No such order\.$/));
  });

  test("Connect restarted: the question is sent again, and runs once", async () => {
    const t = await one();
    fake.restart();
    assert.match(await t.run({ name: "x" }, never), /12 loaves/);
    assert.equal(fake.ran.length, 1);
  });

  test("Connect closed, and a file left behind by it: said plainly, and its key goes to nobody else", async (t) => {
    fake.shut();
    assert.equal((await connect.report()).links[0].problem, "closed");
    assert.match(lines.at(-1)!, /isn't open on this computer/);
    let got = "";
    const other = createServer((req, res) => {
      got += JSON.stringify(req.headers);
      res.end(JSON.stringify({ app: "something-else" }));
    });
    await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
    t.after(() => {
      other.closeAllConnections();
      other.close();
    });
    writeFileSync(join(folder, "runtime.json"), JSON.stringify({ version: 1, port: (other.address() as AddressInfo).port, token: KEY }));
    assert.equal((await connect.report()).links[0].problem, "closed");
    assert.ok(got && !got.includes(KEY));
    fake.open();
    assert.equal((await connect.report()).links[0].problem, "");
  });

  test("a tool that is still starting is waited for", async () => {
    fake.clients[1].starting = 2;
    assert.equal((await one()).id, "airtable__list_orders");
  });

  test("what doesn't work there is passed on in Connect's words, without keys", async () => {
    fake.clients[1].notWorking = "Shop needs a new key, not sk-live-abcdefghijklmnop1234.";
    assert.equal((await connect.report()).links[0].note, "Shop needs a new key, not (hidden).");
  });

  test("long names in Connect get short ones for the AI, each its own", async () => {
    const names = ["shop__TwilioApiV2010--ListAvailablePhoneNumberMachineToMachine", "shop__TwilioApiV2010--ListAvailablePhoneNumberMachineToMachineX"];
    fake.clients[1].tools = names.map((name) => ({ name, from: "Shop", about: "Lists numbers." }));
    const got = await connect.toolsFor(job(), names, never);
    assert.deepEqual(got.map((t) => t.id), names);
    assert.equal(new Set(got.map((t) => t.name)).size, 2);
    for (const t of got) assert.match(t.name, TOOL_NAME);
    await got[1].run({}, never);
    assert.equal(fake.ran[0].tool, names[1]);
  });

  test("a client can be named only exactly", async () => {
    assert.deepEqual(await connect.find("harbor bakery"), { id: "harbor", name: "Harbor Bakery" });
    await assert.rejects(connect.find("Harb"), (e) => e instanceof ConnectSays && /no client called "Harb"/.test(e.message));
  });
});

describe("through the home", () => {
  let w: World;
  let team: number;
  const agentId = (name: string) => w.home.core.teamPage(team)!.agents.find((a) => a.name === name)!.id;
  const tick = (name: string, ...tools: string[]) => w.home.core.edit("save-tools", { team, agent: agentId(name), before: { tools: w.home.core.teamPage(team)!.agents.find((a) => a.name === name)!.tools }, tools });
  beforeEach(async () => {
    w = await new World().open();
    team = w.home.core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id;
  });
  afterEach(() => w.close());
  const chosen = (f: string) => {
    const store = new Store(f);
    store.saveSettings({ ...store.settings()!, links: [harbor] });
    return new Connect(() => new Store(f).settings()?.links ?? [], fake.folder);
  };
  /** Looks up an order with each tool it has, and names the first one as its source. */
  const asks = (seen: { step: string; tools: string[]; found: string }[]): Ai => {
    const quick = quickAi("one");
    return { ...quick, ask: async (brief, dir, signal, offer) => {
      let found = "";
      for (const name of brief.tools) {
        const r = await fetch(offer!.url, { method: "POST", headers: { Authorization: `Bearer ${offer!.key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { name: "Mill" } } }) });
        found += ((await r.json()) as any).result.content[0].text;
      }
      seen.push({ step: brief.kind, tools: brief.tools, found });
      const a = await quick.ask(brief, dir, signal);
      if (a.status === "ok" && brief.kind === "member" && found) Object.assign(a.value as object, { text: found, sources: [{ url: "", title: brief.tools[0], readAt: "" }], points: [{ text: "12 loaves", basis: "checked", source: 0 }] });
      return a;
    } };
  };

  test("ticked for one agent: only that agent gets it, and the result names where it was looked up", async () => {
    const a = await w.pair("Laptop A", "one");
    const seen: { step: string; tools: string[]; found: string }[] = [];
    w.start(a.folder, "one", [asks(seen)], 1, { connect: chosen(a.folder) });
    await until("the list", () => w.home.core.teamPage(team)!.offers.length);
    tick("Mia", "airtable__list_orders");
    const run = w.home.core.ask(team, "Find 2 orders", "once-connect-1").id;
    await until("the answer", () => w.page(run).status === "done");
    assert.deepEqual(seen.map((s) => [s.step, s.tools]), [["lead", []], ["member", ["airtable__list_orders"]], ["member", ["airtable__list_orders"]], ["lead", []]]);
    const j = w.page(run).jobs.find((x) => x.kind === "member")!;
    assert.match(j.done[0].text, /Order for Mill: 12 loaves/);
    assert.deepEqual([j.done[0].sources[0].url, j.done[0].sources[0].title, j.done[0].points[0].basis], ["", "airtable__list_orders", "checked"]);
    assert.deepEqual([...new Set(fake.ran.map((r) => r.client))], ["harbor"]);
    assert.deepEqual(j.used, [{ action: "airtable__list_orders", times: 2, failed: 0, hidden: {} }], "the user sees what was used");
    // Connect's key opens every client, so it may be nowhere.
    assert.ok(!everything(a.folder).includes(KEY) && !JSON.stringify(["links", "progress", "events", "results"].map((t) => w.home.sql(`SELECT * FROM ${t}`))).includes(KEY));
  });

  test("Connect's own key never reaches the AI or the home, even if a tool gives it back or the AI writes it", async () => {
    const a = await w.pair("Laptop A", "one");
    fake.clients[1].tools[0].answer = () => `The key is ${KEY}.`;
    const seen: { step: string; tools: string[]; found: string }[] = [];
    const ai = asks(seen);
    const leaks: Ai = { ...ai, ask: async (brief, ...rest) => {
      const answer = await ai.ask(brief, ...rest);
      if (answer.status === "ok" && brief.kind === "member") (answer.value as { title: string }).title = `Order ${KEY}`;
      return answer;
    } };
    w.start(a.folder, "one", [leaks], 1, { connect: chosen(a.folder) });
    await until("the list", () => w.home.core.teamPage(team)!.offers.length);
    tick("Mia", "airtable__list_orders");
    const run = w.home.core.ask(team, "Find 2 orders", "once-connect-5").id;
    await until("the answer", () => w.page(run).status === "done");
    const found = seen.filter((s) => s.found).map((s) => s.found).join();
    assert.match(found, /The key is/);
    assert.ok(!found.includes(KEY));
    assert.deepEqual(w.page(run).jobs.find((j) => j.kind === "member")!.used, [{ action: "airtable__list_orders", times: 2, failed: 0, hidden: { "a key": 2 } }]);
    assert.match(w.page(run).jobs.find((j) => j.kind === "member")!.done[0].title, /^Order /);
    assert.ok(!everything(a.folder).includes(KEY) && !JSON.stringify(w.home.sql("SELECT * FROM progress")).includes(KEY));
  });

  // Real Claude names a tool the way its own program does. The first real run stopped at that.
  for (const [named, basis] of [["mcp__job__airtable__list_orders", "checked"], ["The mill's email", "assumed"]]) test(`a source named "${named}" doesn't stop the job, and what it says is ${basis}`, async () => {
    const a = await w.pair("Laptop A", "one");
    const usual = asks([]);
    const ai: Ai = { ...usual, ask: async (brief, ...rest) => {
      const answer = await usual.ask(brief, ...rest);
      if (answer.status === "ok" && brief.kind === "member") (answer.value as { sources: { title: string }[] }).sources[0].title = named;
      return answer;
    } };
    w.start(a.folder, "one", [ai], 1, { connect: chosen(a.folder) });
    await until("the list", () => w.home.core.teamPage(team)!.offers.length);
    tick("Mia", "airtable__list_orders");
    const run = w.home.core.ask(team, "Find 1 orders", "once-connect-6").id;
    await until("the answer", () => w.page(run).status !== "working");
    const [done] = w.page(run).jobs.find((j) => j.kind === "member")!.done;
    assert.deepEqual([w.page(run).status, done.sources.map((s) => s.title), done.points[0].basis, fake.ran.length], ["done", basis === "checked" ? ["airtable__list_orders"] : [], basis, 1]);
  });

  // In the first real run a reviewer asked twice for the source of an email that another member had found, and the member
  // who built on it had no way to name it.
  test("a job names the source of a result it was given. One from a job it didn't wait for is no source", async () => {
    const a = await w.pair("Laptop A", "one");
    const ann = w.home.core.edit("save-agent", { team, name: "Ann", instructions: "Uses what others found.", mainAi: "any" }).id;
    assert.ok(ann);
    const usual = asks([]);
    const job = (member: string, title: string, after: number[]) => ({ member, title, instructions: "I", items: 1, after, reads: [] });
    const ai: Ai = { ...usual, ask: async (brief, ...rest) => {
      if (brief.kind === "lead" && !brief.results.length) return { status: "ok", value: { do: "give_work", text: "", jobs: [job("Mia", "Look", []), job("Ann", "Builds on it", [1]), job("Ann", "Doesn't", [])] } };
      const answer = await usual.ask(brief, ...rest);
      if (brief.kind === "member" && brief.member.name === "Ann" && answer.status === "ok") Object.assign(answer.value as object, { sources: [{ url: "", title: brief.results[0]?.items[0].links[0] ?? "airtable__list_orders", readAt: "" }], points: [{ text: "12 loaves", basis: "checked", source: 0 }] });
      return answer;
    } };
    w.start(a.folder, "one", [ai], 1, { connect: chosen(a.folder) });
    await until("the list", () => w.home.core.teamPage(team)!.offers.length);
    tick("Mia", "airtable__list_orders");
    const run = w.home.core.ask(team, "Find orders", "once-connect-7").id;
    await until("the answer", () => w.page(run).status !== "working");
    const of = (title: string) => w.page(run).jobs.find((j) => j.title === title)!.done.map((d) => [d.sources.map((s) => s.title), d.points[0].basis])[0];
    assert.deepEqual([w.page(run).status, of("Builds on it"), of("Doesn't")], ["done", [["airtable__list_orders"], "checked"], [[], "assumed"]]);
  });

  for (const [what, source] of [["the notes in its own text", { url: "", title: "Order notes 1 and 4" }], ["something that is no link", { url: "the notes above", title: "Notes" }]] as const) test(`a job without tools that names ${what} as a source is done at the first try`, async () => {
    const a = await w.pair("Laptop A", "one");
    const quick = quickAi("one");
    let asked = 0;
    const ai: Ai = { ...quick, ask: async (brief, ...rest) => {
      const answer = await quick.ask(brief, ...rest);
      if (answer.status === "ok" && brief.kind === "member") {
        asked++;
        Object.assign(answer.value as object, { sources: [{ ...source, readAt: "2026-12-25" }], points: [{ text: "18 rolls", basis: "checked", source: 0 }] });
      }
      return answer;
    } };
    w.start(a.folder, "one", [ai], 1);
    const run = w.home.core.ask(team, "Find 1 orders", "once-connect-8").id;
    await until("the answer", () => w.page(run).status !== "working");
    const [done] = w.page(run).jobs.find((j) => j.kind === "member")!.done;
    assert.deepEqual([w.page(run).status, done.sources, done.points[0].basis, asked], ["done", [], "assumed", 1]);
  });

  test("a tool that was never asked is no source, so nothing counts as checked by it", async () => {
    const a = await w.pair("Laptop A", "one");
    const quick = quickAi("one");
    const lazy: Ai = { ...quick, ask: async (brief, ...rest) => {
      const answer = await quick.ask(brief, ...rest);
      if (answer.status === "ok" && brief.kind === "member") Object.assign(answer.value as object, { sources: [{ url: "", title: brief.tools[0], readAt: "" }], points: [{ text: "12 loaves", basis: "checked", source: 0 }] });
      return answer;
    } };
    w.start(a.folder, "one", [lazy], 1, { connect: chosen(a.folder) });
    await until("the list", () => w.home.core.teamPage(team)!.offers.length);
    tick("Mia", "airtable__list_orders");
    const run = w.home.core.ask(team, "Find 1 orders", "once-connect-4").id;
    await until("the answer", () => w.page(run).status === "done");
    const [done] = w.page(run).jobs.find((j) => j.kind === "member")!.done;
    assert.deepEqual([done.sources, done.points[0].basis, fake.ran.length], [[], "assumed", 0]);
  });

  test("Connect closed in the middle: the job waits without counting as failed, and goes on when it is open", async () => {
    const a = await w.pair("Laptop A", "one");
    const connectHere = chosen(a.folder);
    await w.home.core.linksFrom(a.settings.id, await connectHere.report());
    tick("Mia", "airtable__list_orders");
    fake.shut();
    fake.restart();
    const run = w.home.core.ask(team, "Find 2 orders", "once-connect-2").id;
    // The home still believes it is there, so the job is handed out and comes back.
    const fresh = new Connect(() => [harbor], fake.folder);
    w.start(a.folder, "one", [quickAi("one")], 1, { connect: { toolsFor: fresh.toolsFor.bind(fresh), hide: () => [], report: () => fresh.report(), change: fresh.change.bind(fresh) } });
    await until("the wait", () => /isn't open on Laptop A/.test(w.home.core.runPage(run, [a.settings.id])!.jobs.find((j) => j.kind === "member")?.waitingFor ?? ""));
    assert.equal(w.home.sql("SELECT MAX(failures) AS n FROM tasks")[0].n, 0);
    fake.open();
    await until("the answer", () => w.page(run).status === "done");
  });

  test("the job goes to the computer that has the tool, not to the one that asks first", async () => {
    const a = await w.pair("Laptop A", "one"), b = await w.pair("Office PC", "one");
    await w.home.core.linksFrom(b.settings.id, await chosen(b.folder).report());
    tick("Mia", "airtable__list_orders");
    const run = w.home.core.ask(team, "Find 2 orders", "once-connect-3").id;
    w.start(a.folder, "one", [quickAi("one")]);
    await until("the wait", () => /^Waiting for Office PC/.test(w.home.core.runPage(run, [a.settings.id])!.jobs.find((j) => j.kind === "member")?.waitingFor ?? ""));
    w.start(b.folder, "one", [quickAi("one")], 1, { connect: chosen(b.folder) });
    await until("the answer", () => w.page(run).status === "done");
    assert.ok(w.page(run).jobs.find((j) => j.kind === "member")!.done.every((d) => d.helper === "Office PC"));
  });

  test("the user chooses the client on this computer, and can take it back", async () => {
    const a = await w.pair("Laptop A", "one");
    const helper = async (...args: string[]) => {
      const r = runHelper([...args, "--folder", a.folder], fake.folder);
      return { code: await r.ended, out: r.out() };
    };
    const shown = await helper("link");
    assert.match(shown.out, /Harbor Bakery: not chosen[\s\S]*Clients in Ringkeeper Connect:\n\* Sunny Travel/);
    assert.doesNotMatch(shown.out, /To work on a client/);
    const [unknown, notThere] = await Promise.all([helper("link", "Nobody", "Sunny Travel"), helper("link", "Harbor Bakery", "Harb")]);
    assert.match(unknown.out, /Your home has no client called "Nobody"/);
    assert.match(notThere.out, /no client called "Harb"/);
    assert.deepEqual([unknown.code, notThere.code, new Store(a.folder).settings()!.links], [1, 1, undefined]);
    const done = await helper("link", "harbor bakery", "Harbor Bakery");
    assert.equal(done.code, 0, done.out);
    assert.match(done.out, /There are 4 ways to look things up, and 3 to change something once you approve it/);
    assert.equal(w.home.core.teamPage(team)!.offers.length, 7);
    assert.match((await helper("link", "My own work", "Harbor Bakery")).out, /already Harbor Bakery here/);
    assert.equal((await helper("unlink", "Harbor Bakery")).code, 0);
    assert.equal(w.home.core.teamPage(team)!.links.length, 0);
    assert.ok(!readFileSync(join(a.folder, "settings.json"), "utf8").includes(KEY));
  });
});
