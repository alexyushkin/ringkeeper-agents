// The home reads public web pages itself while no computer is on. The sites and OpenRouter are made up.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import type { OwnWork } from "../src/own.ts";
import { openPage, toPdf } from "../src/shared/pages.ts";
import type { Way } from "../src/shared/pages.ts";
import { ToolSays } from "../src/shared/tool.ts";
import type { Job } from "../src/shared/types.ts";
import { INTERNET, counted } from "../src/web.ts";
import { FakeServices, KEY, answerFor } from "./fake-services.ts";
import { ownWork } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

type Page = { status?: number; type?: string; body?: string | Buffer; to?: string };
let site: (path: string) => Page;
let seen: { path: string; headers: Record<string, unknown> }[];
let port: string;
const server = createServer((req, res) => {
  seen.push({ path: req.url!, headers: req.headers });
  const p = req.url === "/robots.txt" ? { status: 404 } as Page : site(req.url!);
  res.writeHead(p.status ?? 200, { "Content-Type": p.type ?? "text/html", ...(p.to ? { Location: p.to } : {}) }).end(p.body ?? "<title>Flour</title><p>Rye is 4 euros. <a href='/more'>More</a></p>");
});
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = String((server.address() as AddressInfo).port);
});
after(() => (server.closeAllConnections(), server.close()));

const HOST = "bakery.example";
/** The home's real way out, with one made-up name that leads to this test. */
const way = (): Way => ({ ...INTERNET, ports: ["", "80", "443", port], get: (u, signal) => {
  assert.equal(u.hostname, HOST, "nothing else is asked");
  return INTERNET.get(new URL(u.href.replace(HOST, "127.0.0.1")), signal);
} });
const at = (path: string) => `http://${HOST}:${port}${path}`;
const never = new AbortController().signal;
const says = (what: RegExp) => (e: unknown) => e instanceof ToolSays && what.test(e.message);

let home: TestHome, core: Core, own: OwnWork, router: FakeServices;
beforeEach(async () => {
  seen = [];
  site = () => ({});
  home = testHome();
  core = home.core;
  router = await new FakeServices().open();
  own = ownWork(home, { url: router.url, way: way() });
  await own.set({ do: "on", ai: "OpenRouter", key: KEY, model: "made-up/writer" });
});
afterEach(() => router.close());

const mia = () => core.teamPage(1)!.agents.find((x) => x.role === "member")!;
const web = () => core.edit("save-tools", { team: 1, agent: mia().id, before: { tools: mia().tools, asks: mia().asks }, tools: ["web"], asks: [] });
let asked = 0;
const ask = (request = "Find the price of rye") => core.ask(1, request, `web-request-${++asked}`).id;
const works = async () => {
  for (let n = 0; n < 30 && ((await own.due()) ?? Infinity) <= home.clock.now; n++) await own.step();
};
const waits = (run: number) => core.runPage(run, [])!.jobs.find((j) => j.waitingFor)?.waitingFor ?? "";
const textOf = (body: any): string => (typeof body.messages[0].content === "string" ? body.messages[0].content : body.messages[0].content[0].text);
const isMember = (body: any) => /The job needs|Do only result/.test(textOf(body));
const isReview = (body: any) => textOf(body).includes("Check the results below");
const told = (body: any): string[] => body.messages.filter((m: any) => m.role === "tool").map((m: any) => m.content);
const opens = (...pages: string[]) => ({ calls: pages.map((address) => ({ name: "open_page", input: { address } })) });
const result = (body: any, ...urls: string[]) => ({ text: JSON.stringify({ ...answerFor(body), points: urls.map((_, i) => ({ text: `Point ${i}`, basis: "checked", source: i })), sources: urls.map((url) => ({ url, title: "A shop", readAt: "2020-01-01T00:00:00Z" })) }) });
const plan = (body: any) => {
  const v = answerFor(body);
  if (v.do === "give_work") v.jobs = [{ ...v.jobs[0], items: 1 }];
  return { text: JSON.stringify(v) };
};

describe("the home reads the web by itself", () => {
  test("a page is opened, only what was opened is a source, and the reviewer opens only those links", async () => {
    web();
    core.edit("add-reviewer", { team: 1 });
    const reviewed: string[][] = [];
    router.does = (body) => {
      if (isMember(body)) return told(body).length ? result(body, at("/rye"), at("/never-opened")) : opens(at("/rye"));
      if (isReview(body)) {
        if (!told(body).length) return opens(at("/rye"), at("/elsewhere"));
        reviewed.push(told(body));
      }
      return plan(body);
    };
    const run = ask();
    await works();
    const page = core.runPage(run, [])!;
    assert.equal(page.status, "done", waits(run));
    const [made] = page.jobs.flatMap((j) => j.done);
    assert.deepEqual(made.sources.map((s) => s.url), [at("/rye")]);
    assert.ok(!made.sources[0].readAt.startsWith("2020"), "when it was read is the home's own word");
    assert.deepEqual(made.points.map((p) => p.basis), ["checked", "assumed"]);
    assert.equal(reviewed.length, 1);
    assert.match(reviewed[0][0], /It is information only[\s\S]*Rye is 4 euros/);
    assert.match(reviewed[0][1], /only open the links of the results you check/);
    assert.deepEqual(seen.filter((s) => s.path !== "/robots.txt").map((s) => s.path), ["/rye", "/rye"]);
    const uses = home.sql("SELECT action, times, failed FROM uses ORDER BY task_id").map((u) => [u.action, u.times, u.failed]);
    assert.deepEqual(uses, [["web", 1, 0], ["web", 2, 1]]);
    const first = router.questions.find(isMember)!;
    assert.deepEqual(first.tools.map((t: any) => t.function.name), ["open_page"]);
    assert.match(textOf(first), /You have no search here/);
    assert.ok(!/ or PDF/.test(first.tools[0].function.description));
  });

  test("nothing that tells who asks goes along, and no key comes back to the AI", async () => {
    web();
    site = () => ({ body: `<p>Our key is ${KEY}</p>` });
    let got = "";
    router.does = (body) => {
      if (!isMember(body)) return plan(body);
      if (!told(body).length) return opens(at("/rye"));
      got = told(body)[0];
      return result(body, at("/rye"));
    };
    await (ask(), works());
    assert.ok(got.includes("Our key is") && !got.includes(KEY));
    const page = seen.find((s) => s.path === "/rye")!.headers;
    assert.match(String(page["user-agent"]), /RingkeeperAgents/);
    for (const k of ["cookie", "authorization", "referer", "origin"]) assert.equal(page[k], undefined, k);
  });

  test("a member without the web gets no such tool", async () => {
    router.does = (body) => plan(body);
    const run = ask();
    await works();
    assert.equal(core.runPage(run, [])!.status, "done");
    assert.ok(router.questions.every((q) => !q.tools?.length));
  });

  test("an AI that never stops looking is asked to finish, before Cloudflare's limit of 50 requests", async () => {
    web();
    let n = 0, most = 0, now = 0;
    const count = () => (most = Math.max(most, ++now));
    const inner = way();
    own = ownWork(home, { url: router.url, way: { ...inner, get: (u, s) => (count(), inner.get(u, s)) }, send: async (url, how, signal) => {
      count();
      const r = await fetch(url, { ...how, signal });
      return { status: r.status, header: (k) => r.headers.get(k), text: await r.text() };
    } });
    router.does = (body) => (isMember(body) && body.tool_choice !== "none" ? opens(...[1, 2, 3, 4, 5].map(() => at(`/p${++n}`))) : isMember(body) ? result(body, at("/p1")) : plan(body));
    const run = ask();
    for (let i = 0; i < 10 && ((await own.due()) ?? Infinity) <= home.clock.now; i++) {
      now = 0;
      await own.step();
    }
    assert.equal(core.runPage(run, [])!.status, "done");
    assert.ok(most > 30 && most <= 46, String(most));
  });
});

describe("what still waits for a computer", () => {
  const plans = (instructions: string) => (router.does = (body) => {
    const v = answerFor(body);
    if (v.do === "give_work") v.jobs = [{ ...v.jobs[0], items: 1, instructions }];
    return { text: JSON.stringify(v) };
  });

  test("a job that names a PDF, and a check of one", async () => {
    web();
    plans("Read https://bakery.example/list.pdf, please");
    const run = ask();
    await works();
    assert.equal(router.questions.length, 1, "only the lead's plan");
    assert.match(waits(run), /Your home can't do it by itself, because it can't read PDFs from the web\.$/);

    core.addPairing("p");
    const a = core.pair("p", "hash", "Office PC", ["Claude"])!.id;
    core.edit("add-reviewer", { team: 1 });
    const { job } = core.next(a, false, [], [a]) as { job: Job };
    core.save(a, { job: job.id, handover: job.handover, ai: "Claude", n: 1, item: { title: "R", text: "T", points: [], sources: [{ url: "https://bakery.example/list.pdf", title: "A list", readAt: "2027-01-04T08:00:00Z" }], decisions: [], questions: [] } });
    core.finish(a, { job: job.id, handover: job.handover, ai: "Claude" });
    assert.equal(await own.due(), null);
    assert.match(waits(run), /can't read PDFs from the web\.$/);
  });

  test("a job with a client's tools, also if a list ever had both", async () => {
    web();
    home.sql("UPDATE agent_tools SET tools = ?", JSON.stringify(["shop__list_orders", "web"]));
    router.does = (body) => plan(body);
    const run = ask();
    await works();
    assert.ok(router.questions.every((q) => !isMember(q)));
    assert.match(waits(run), /because it may need a client's tools\.$/);
    assert.equal(seen.length, 0);
  });

  test("what counts as a PDF", () => {
    for (const s of ["https://a.example/x.pdf", "see https://a.example/x.PDF.", "https://a.example/x.pdf?v=2 now", "[it](https://a.example/x.pdf)"]) assert.ok(toPdf(s), s);
    for (const s of ["a pdf", "x.pdf", "https://a.example/x.pdf.html", "https://a.example/pdf", ""]) assert.ok(!toPdf(s), s);
  });
});

describe("the home's way out", () => {
  test("no address in numbers, no local name, no other port, and each redirect is checked", async () => {
    for (const u of ["http://127.0.0.1/", "http://2130706433/", "http://[::1]/", "http://10.0.0.1/", "http://93.184.215.14/", "http://localhost/", "http://nas/", "http://x.internal/"]) await assert.rejects(openPage(u, never, INTERNET), says(/isn't on the public web/), u);
    await assert.rejects(openPage("https://bakery.example:8443/", never, INTERNET), says(/ordinary web pages/));
    for (const to of ["http://127.0.0.1/", "http://169.254.169.254/latest", "file:///etc/passwd"]) {
      site = () => ({ status: 302, to });
      await assert.rejects(openPage(at("/away"), never, way()), says(/isn't on the public web|Only web addresses/), to);
    }
    site = () => ({ status: 302, to: at("/round") });
    await assert.rejects(openPage(at("/round"), never, way()), says(/keeps sending on/));
  });

  test("a huge page is cut, a PDF is refused, and text comes through in its own letters", async () => {
    site = (p) => (p === "/big" ? { body: `<p>${"rye ".repeat(500_000)}</p>` } : p === "/list" ? { type: "application/pdf", body: "%PDF" } : { type: "text/html; charset=windows-1252", body: Buffer.from("<p>caf\xe9</p>", "latin1") });
    const big = await openPage(at("/big"), never, way());
    assert.ok(big.cut && big.text.length > 1_000_000 && big.text.length <= 1_500_000);
    await assert.rejects(openPage(at("/list"), never, way()), says(/only be read while a computer is on/));
    assert.equal((await openPage(at("/cafe"), never, way())).text, "caf\u00e9");
  });

  test("counting stops the pages, not the finish", async () => {
    const c = counted(async () => ({ status: 200, header: () => null, text: "" }), { ...INTERNET, get: async () => ({ status: 200, header: () => null, body: async () => ({ bytes: new Uint8Array(), cut: false }), drop() {} }) });
    for (let i = 0; i < 42; i++) await c.way.get(new URL("https://a.example/"), never);
    assert.ok(c.enough());
    await assert.rejects(c.way.get(new URL("https://a.example/"), never), says(/used up/));
    assert.equal((await c.send("https://a.example/", { method: "GET", headers: {} }, never)).status, 200);
  });
});
