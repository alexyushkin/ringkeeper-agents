// Pictures as a result: who may make one and on which AI, how it arrives in parts, who gets to see it, and that it goes
// when the work goes. The AI and the pictures are made up.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { handle } from "../src/app.ts";
import type { Core } from "../src/core.ts";
import { GOOGLE_KEEP } from "../src/google.ts";
import type { SavedPart } from "../src/saved.ts";
import { briefFor, filesOf } from "../src/shared/brief.ts";
import { question, shapeFor } from "../src/shared/question.ts";
import type { GivenJob, GiveBack, Item, Job } from "../src/shared/types.ts";
import { PASSWORD, plainHome } from "./local-home.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const NEW = { knows: ["events", "models", "effort", "pictures"] };
/** Two parts of a made-up picture. Only the first one begins like a PNG. */
const png = (mark: number) => [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, mark]).toString("base64"), Buffer.from([mark, mark, mark]).toString("base64")];
const whole = (mark: number) => Buffer.concat(png(mark).map((p) => Buffer.from(p, "base64"))).toString("hex");

let home: TestHome, core: Core, a: number, run: number, count = 0;
const pair = (name: string, ais = ["Claude", "Codex"], can: { knows: string[] } = NEW) => {
  core.addPairing(name);
  const id = core.pair(name, `key-${name}`, name, ais)!.id;
  core.next(id, true, [], undefined, can);
  return id;
};
const open = (reviewer = false) => {
  home = testHome(undefined, reviewer);
  core = home.core;
  a = pair("Laptop A");
};
beforeEach(() => open());

const agent = (name = "Mia", team = 1) => core.teamPage(team)!.agents.find((x) => x.name === name)!;
const set = (more: object, name = "Mia", team = 1) => { const x = agent(name, team); return core.edit("save-agent", { team, id: x.id, version: x.version, name, instructions: "Draws.", ...more }); };
const next = (h = a) => core.next(h, false, []);
const take = (h = a): Job => {
  const got = next(h);
  assert.equal(got.status, "job");
  return (got as { job: Job }).job;
};
const stamp = (j: Job) => ({ job: j.id, handover: j.handover, ai: j.ai! });
const jobOf = (more: Partial<GivenJob> = {}): GivenJob => ({ member: "Mia", title: "The sign", instructions: "A loaf on a sign.", items: 1, picture: true, ...more });
const give = (jobs: GivenJob[], h = a) => { const lead = take(h); return core.finish(h, { ...stamp(lead), move: { do: "give_work", jobs } }); };
const start = (...jobs: GivenJob[]) => {
  run = core.ask(1, "A sign for a made-up bakery", `picture-${count++}-xyz`).id;
  assert.equal(give(jobs.length ? jobs : [jobOf()]).status, "saved");
};
const part = (j: Job, n: number, i: number, data: unknown, h = a) => core.made(h, { ...stamp(j), n, part: i, data: data as string });
const item = (n: number, text = `Shows loaf ${n}.`): Item => ({ title: `Sign ${n}`, text, points: [], sources: [], decisions: [], questions: [] });
const save = (j: Job, n = 1, parts: number | null = 2, h = a, text?: string) => core.save(h, { ...stamp(j), n, item: item(n, text), ...(parts === null ? {} : { parts }) });
const paint = (j: Job, n: number, mark: number, h = a) => {
  png(mark).forEach((d, i) => assert.equal(part(j, n, i + 1, d, h).status, "saved"));
  assert.equal(save(j, n, 2, h).status, "saved");
};
const finish = (j: Job, more: object = {}, h = a) => assert.equal(core.finish(h, { ...stamp(j), ...more }).status, "saved");
const page = () => core.runPage(run, [a])!;
const shown = (n = 1) => page().jobs.find((j) => j.kind === "member")!.done.find((d) => d.n === n)!;
const bytes = (made: string | undefined) => { const p = made && core.madeShown(run, made); return p ? Buffer.from(p.data).toString("hex") : null; };
const rows = () => Number(home.sql("SELECT COUNT(*) AS n FROM made")[0].n);

describe("who may make pictures", () => {
  test("only a member the user ticked. The lead is told, and can't give a picture to anyone else", () => {
    run = core.ask(1, "A sign", "picture-first-xyz").id;
    let lead = take();
    assert.ok(!JSON.stringify(lead.members).includes("pictures") && !/"picture"/.test(question(briefFor(lead)) + JSON.stringify(shapeFor(briefFor(lead)).shape)));
    const no = core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs: [jobOf()] } });
    assert.deepEqual(no, { status: "rejected", message: "Mia can't make pictures." });
    core.giveBack(a, { ...stamp(lead), why: "failed", message: no.message });
    set({ pictures: true });
    lead = take();
    assert.equal(lead.members[0].pictures, true);
    assert.match(question(briefFor(lead)), /set "picture" to true[\s\S]*at most 10 in one job/);
    assert.match(JSON.stringify(shapeFor(briefFor(lead))), /"lead-ask-pictures".*"picture":\{"type":"boolean"\}/);
    assert.match(core.finish(a, { ...stamp(lead), move: { do: "give_work", jobs: [jobOf({ items: 11 })] } }).message, /at most 10 pictures/);
    finish(lead, { move: { do: "give_work", jobs: [jobOf({ items: 10 })] } });
    assert.equal(take().picture, true);
  });

  test("the tick stays when something else is changed, never comes along with a copy, and is only for members", () => {
    set({ pictures: true });
    set({ instructions: "Draws well." });
    assert.equal(agent().pictures, true);
    core.edit("copy-agent", { team: 1, id: agent().id, to: 1 });
    assert.equal(agent("Mia (2)").pictures, false);
    set({ pictures: true }, "Lead");
    assert.equal(agent("Lead").pictures, false);
    set({ pictures: false });
    assert.equal(agent().pictures, false);
  });

  test("it is the yes to Codex for a client's team, where it wasn't allowed before", () => {
    const team = core.edit("add-team", { name: "Shop", newClient: "Harbor Bakery" }).id;
    core.edit("save-team", { team, name: "Shop", jobs: 20, minutes: 120, waitingDays: 7, ais: ["Claude"] });
    const codex = () => core.teamPage(team)!.ais.find((x) => x.ai === "Codex")!;
    assert.deepEqual([codex().on, codex().by], [false, []]);
    set({ pictures: true }, "Mia", team);
    assert.deepEqual([codex().on, codex().by], [true, ["Mia"]]);
  });
});

describe("which AI makes it", () => {
  test("Codex, whatever the agent uses otherwise, unless OpenRouter is named", () => {
    set({ pictures: true, mainAi: "Claude", backups: [], level: "strong" });
    start(jobOf(), jobOf({ title: "A text", picture: undefined }));
    const j = take();
    assert.deepEqual([j.title, j.ai, j.model, j.effort, j.picture], ["The sign", "Codex", undefined, undefined, true]);
    const text = (core.next(a, false, [j.id]) as { job: Job }).job;
    assert.deepEqual([text.ai, text.picture], ["Claude", undefined]);
  });

  test("at Codex's limit it waits for Codex, also when the work is urgent", () => {
    set({ pictures: true, mainAi: "Claude", backups: [{ ai: "Codex" }] });
    start();
    core.setUrgent(run, true);
    const j = take();
    assert.equal(core.giveBack(a, { ...stamp(j), why: "limit", until: home.clock.now + 3_600_000, message: "Full." } as GiveBack).status, "saved");
    assert.notEqual(next().status, "job");
    assert.match(page().jobs.find((x) => x.kind === "member")!.waitingFor, /Codex is out of capacity/);
    home.clock.now += 3_700_000;
    assert.equal(take().ai, "Codex");
  });

  test("OpenRouter only where it is named or any AI may be used, on a computer that knows how, and Codex goes first", () => {
    const knows = { knows: [...NEW.knows, "painters"] }, older = a;
    const b = pair("Laptop B", ["Codex", "OpenRouter"], knows);
    set({ pictures: true, mainAi: "Claude", backups: [{ ai: "OpenRouter", model: "made-up/writer" }] });
    start();
    const j = take(b);
    assert.equal(j.ai, "Codex");
    core.giveBack(b, { ...stamp(j), why: "limit", until: home.clock.now + 3_600_000, message: "Full." } as GiveBack);
    core.giveBack(older, { ...stamp(take(older)), why: "limit", until: home.clock.now + 3_600_000, message: "Full." } as GiveBack);
    const second = take(b);
    assert.deepEqual([second.ai, second.model, second.picture], ["OpenRouter", "made-up/writer", true]);

    open();
    core.removeHelper(a);
    a = pair("Laptop C", ["Claude", "OpenRouter"]);
    set({ pictures: true, mainAi: "OpenRouter", mainModel: "made-up/writer", backups: [] });
    start();
    assert.notEqual(next().status, "job");
    assert.match(page().jobs.find((x) => x.kind === "member")!.waitingFor, /makes pictures, and that needs a newer version on Laptop C/);
    core.next(a, true, [], undefined, knows);
    assert.equal(take().ai, "OpenRouter");
  });

  test("for a client, OpenRouter makes none until it is allowed there", () => {
    const b = pair("Laptop B", ["OpenRouter", "Claude"], { knows: [...NEW.knows, "painters"] });
    const team = core.edit("add-team", { name: "Shop", newClient: "Harbor Bakery" }).id;
    core.edit("save-team", { team, name: "Shop", jobs: 20, minutes: 120, waitingDays: 7, ais: ["Claude", "Codex"] });
    set({ pictures: true, mainAi: "any" }, "Mia", team);
    run = core.ask(team, "A sign", "picture-client-xyz").id;
    give([jobOf()], b);
    assert.notEqual(next(b).status, "job");
    core.edit("save-team", { team, name: "Shop", jobs: 20, minutes: 120, waitingDays: 7, ais: ["Claude", "Codex", "OpenRouter"] });
    core.giveBack(a, { ...stamp(take(a)), why: "limit", until: home.clock.now + 3_600_000, message: "Full." } as GiveBack);
    assert.equal(take(b).ai, "OpenRouter");
  });

  test("the model the user chose for Codex counts", () => {
    core.next(a, false, [], undefined, { ...NEW, models: { Codex: [{ id: "gpt-made-up", name: "Made up" }] } });
    set({ pictures: true, mainAi: "Codex", mainModel: "gpt-made-up", mainEffort: "low" });
    start();
    const j = take();
    assert.deepEqual([j.ai, j.model, j.effort], ["Codex", "gpt-made-up", "low"]);
  });

  test("a computer with an older version gets none, and the page says what to do", () => {
    open();
    set({ pictures: true });
    start();
    core.next(a, true, [], undefined, { knows: ["events", "models", "effort"] });
    assert.notEqual(next().status, "job");
    assert.match(page().jobs.find((x) => x.kind === "member")!.waitingFor, /This work makes pictures, and that needs a newer version on Laptop A\. Update/);
  });

  test("without the tick a job that waits stays where it is, and says why", () => {
    const team = core.edit("add-team", { name: "Shop", newClient: "Harbor Bakery" }).id;
    core.edit("save-team", { team, name: "Shop", jobs: 20, minutes: 120, waitingDays: 7, ais: ["Claude"] });
    set({ pictures: true }, "Mia", team);
    run = core.ask(team, "A sign", "picture-shop-xyz").id;
    give([jobOf()]);
    set({ pictures: false }, "Mia", team);
    assert.notEqual(next().status, "job");
    assert.match(page().jobs.find((x) => x.kind === "member")!.waitingFor, /Mia may not make pictures any more\. Allow it again on the team's page/);
  });
});

describe("how it arrives", () => {
  beforeEach(() => void set({ pictures: true }));

  test("in parts, then the result. The page gets exactly what was sent, and nothing is stored twice", () => {
    start(jobOf({ items: 2 }));
    const j = take();
    const [one, two] = png(7);
    assert.equal(part(j, 1, 1, one).status, "saved");
    assert.deepEqual(save(j, 1, 2), { status: "rejected", message: "The picture didn't arrive whole." });
    assert.deepEqual([part(j, 1, 1, one).status, part(j, 1, 2, two).status, rows()], ["saved", "saved", 2]);
    assert.equal(save(j).status, "saved");
    assert.deepEqual([save(j).status, part(j, 1, 1, png(8)[0]).status], ["already", "already"]);
    assert.equal(bytes(shown().picture), whole(7));
    paint(j, 2, 9);
    finish(j);
    assert.equal(bytes(shown(2).picture), whole(9));
    // A number from other work, or one that isn't there.
    assert.deepEqual([core.madeShown(run + 1, shown().picture!), core.madeShown(run, `${j.id}/1/9`)], [null, null]);
  });

  test("nothing but a PNG in base64, only for a picture job, and only from the computer that has it", () => {
    const b = pair("Laptop B");
    start(jobOf(), jobOf({ title: "A text", picture: undefined }));
    const j = take();
    for (const bad of [undefined, 5, "", "abc", "<svg onload=x>", Buffer.from("<html>").toString("base64"), `${png(1)[0]}\n`, "A".repeat(700_004)]) assert.equal(part(j, 1, 1, bad).status, "rejected", String(bad).slice(0, 20));
    assert.equal(part(j, 1, 13, png(1)[1]).status, "rejected");
    assert.equal(part(j, 1, 1, png(1)[0], b).status, "moved");
    const text = (core.next(a, false, [j.id]) as { job: Job }).job;
    assert.deepEqual([part(text, 1, 1, png(1)[0]).status, rows()], ["rejected", 0]);
    // A result without its picture isn't one.
    assert.equal(save(j, 1, null).status, "rejected");
    assert.ok(!JSON.stringify(page()).includes('"picture":"'));
  });

  test("another computer that takes over sends its own, and nothing of the first one's is mixed in", () => {
    start();
    const j = take();
    part(j, 1, 1, png(1)[0]);
    part(j, 1, 2, png(1)[1]);
    home.clock.now += 10 * 60_000;
    const b = pair("Laptop B"), again = take(b);
    assert.equal(again.id, j.id);
    assert.equal(part(j, 1, 1, png(1)[0]).status, "moved");
    part(again, 1, 1, png(2)[0], b);
    assert.equal(save(again, 1, 2, b).status, "rejected");
    assert.equal(save(again, 1, 1, b).status, "saved");
    assert.deepEqual([bytes(shown().picture), rows()], [Buffer.from(png(2)[0], "base64").toString("hex"), 1]);
  });
});

describe("who gets to see it", () => {
  const look = (j: Job, made: string, i = 1, h = a) => core.madePicture(h, j.id, j.handover, made, i);

  test("the reviewer gets the picture itself, and nothing about who made it. Made again, the maker gets the one before", () => {
    open(true);
    set({ pictures: true });
    start();
    const j = take();
    paint(j, 1, 3);
    finish(j);
    const check = take(), made = check.check![0].picture!;
    assert.equal(check.kind, "review");
    assert.deepEqual([look(check, made), look(check, made, 2), look(check, made, 3).status], [{ status: "ok", data: png(3)[0], parts: 2 }, { status: "ok", data: png(3)[1], parts: 2 }, "gone"]);
    const brief = briefFor(check), asked = question(brief);
    assert.deepEqual(filesOf(brief), ["made-picture-1.png"]);
    assert.match(asked, /it is the result itself: look at it/);
    assert.doesNotMatch(asked + JSON.stringify(check.check), /Mia|Codex|Laptop/);
    assert.ok(!asked.includes(made));
    finish(check, { verdicts: [{ n: 1, ok: false, notes: "The loaf is cut off." }] });
    const again = take();
    assert.deepEqual([again.picture, again.fix![0].picture, look(again, made).status], [true, made, "ok"]);
    assert.match(question(briefFor(again)), /"picture": "made-picture-1\.png"[\s\S]*give it to your image tool/);
    paint(again, 1, 4);
    finish(again);
    finish(take(), { verdicts: [{ n: 1, ok: true, notes: "" }] });
    assert.deepEqual(core.versions(run, j.id, 1)!.map((v) => bytes(v.picture)), [whole(4), whole(3)]);
  });

  test("made again only for its words, it keeps its picture. So does one the user edits", () => {
    open(true);
    set({ pictures: true });
    start();
    const j = take();
    paint(j, 1, 3);
    finish(j);
    finish(take(), { verdicts: [{ n: 1, ok: false, notes: "Say that the name is made up." }] });
    const again = take();
    assert.equal(save(again, 1, null, a, "Shows a loaf. The name is made up.").status, "saved");
    finish(again);
    finish(take(), { verdicts: [{ n: 1, ok: true, notes: "" }] });
    core.decide(run, { do: "edit", job: j.id, n: 1, version: 2, title: "Our sign", text: "My words." });
    assert.deepEqual([shown().title, bytes(shown().picture), rows()], ["Our sign", whole(3), 2]);
  });

  test("a job that waited for it gets it, the lead and every other job don't", () => {
    set({ pictures: true });
    start(jobOf(), jobOf({ title: "A caption", picture: undefined, after: [1] }), jobOf({ title: "Something else", picture: undefined }));
    const j = take();
    paint(j, 1, 5);
    finish(j);
    const made = shown().picture!, caption = take(), other = (core.next(a, false, [caption.id]) as { job: Job }).job;
    assert.deepEqual([caption.title, look(caption, made).status, other.title, look(other, made).status], ["A caption", "ok", "Something else", "gone"]);
    const asked = question(briefFor(caption));
    assert.match(asked, /"picture": "made-picture-1\.png"[\s\S]*A "picture" is the file of that name/);
    assert.deepEqual(look(caption, "1/1/1").status, "gone");
    for (const x of [caption, other]) {
      assert.equal(core.save(a, { ...stamp(x), n: 1, item: item(1) }).status, "saved");
      finish(x);
    }
    const lead = take(), said = question(briefFor(lead));
    assert.deepEqual([lead.kind, look(lead, made).status, filesOf(briefFor(lead))], ["lead", "gone", []]);
    assert.match(said, /has a picture\. The user sees it with the result, and you can't see it/);
    assert.ok(!said.includes(made));
  });

  test("at most 5 at once go to the reviewer, and the rest into another check", () => {
    open(true);
    set({ pictures: true });
    start(jobOf({ items: 7 }));
    const j = take();
    for (let n = 1; n <= 7; n++) paint(j, n, n);
    finish(j);
    const first = take();
    assert.deepEqual([first.check!.length, filesOf(briefFor(first)).length], [5, 5]);
    finish(first, { verdicts: first.check!.map((c) => ({ n: c.n, ok: true, notes: "" })) });
    assert.deepEqual(take().check!.map((c) => c.n), [6, 7]);
  });
});

describe("where it goes", () => {
  const done = () => {
    set({ pictures: true });
    start();
    const j = take();
    paint(j, 1, 6);
    finish(j);
    finish(take(), { move: { do: "answer", text: "Here is your sign." } });
    return shown().picture!;
  };

  test("it is deleted with the work", () => {
    done();
    assert.equal(rows(), 2);
    core.deleteRun(run);
    assert.equal(rows(), 0);
  });

  test("it is in the file of a saved home, and there again after restoring", () => {
    const made = done();
    const parts: SavedPart[] = [];
    let at: string | null = null, head: any;
    do {
      const s = core.saveHome(at ?? undefined);
      head ??= s.head;
      if (s.part) parts.push(s.part);
      at = s.next;
    } while (at);
    const other = testHome().core;
    other.restore({ do: "start", head, parts: parts.length });
    parts.forEach((part, n) => other.restore({ do: "part", id: head.id, n, part }));
    other.restore({ do: "end", id: head.id });
    assert.equal(Buffer.from(other.madeShown(run, made)!.data).toString("hex"), whole(6));
    assert.equal(other.teamPage(1)!.agents.find((x) => x.name === "Mia")!.pictures, true);
  });

  test("in work that read from Google it is locked like every text, and deleted with them", async () => {
    const team = core.edit("add-team", { name: "Orders", newClient: "Harbor Bakery" }).id, MAIL = "mail__search_threads";
    const client = core.teamPage(team)!.client.id;
    core.linksFrom(a, { links: [{ client, as: "Harbor Bakery", problem: "", note: "", left: { google: 0, web: 0 }, tools: [{ name: MAIL, from: "Gmail", about: "Searches.", google: true }] }] });
    core.edit("save-tools", { team, agent: agent("Mia", team).id, before: { tools: [], asks: [] }, tools: [MAIL], asks: [] });
    set({ pictures: true }, "Mia", team);
    run = core.ask(team, "A sign", "picture-google-xyz").id;
    give([jobOf()]);
    const call = <T>(name: string, fn: () => T) => home.ring().call(core, name, fn);
    const got = await call("next", () => next());
    assert.equal(got.status, "job");
    const { job } = got as { job: Job };
    for (const [i, d] of png(6).entries()) assert.equal((await call("made", () => part(job, 1, i + 1, d))).status, "saved");
    await call("save", () => save(job));
    assert.ok(home.sql("SELECT data FROM made").every((r) => !png(6).includes(String(r.data))));
    const p = await call("runPage", page), made = p.jobs.find((j) => j.kind === "member")!.done[0].picture!;
    const seen = await call("madeShown", () => core.madeShown(run, made));
    assert.deepEqual([Buffer.from(seen!.data).toString("hex"), seen!.keep], [whole(6), false]);
    home.clock.now += GOOGLE_KEEP + 1;
    await call("tick", () => core.tick());
    assert.deepEqual([rows(), core.madeShown(run, made)], [0, null]);
  });
});

test("only the signed-in user gets the picture, as a PNG, and only a computer that is at its job can send one", async () => {
  const h = plainHome(testHome());
  const send = async (method: string, path: string, headers: Record<string, string> = {}, body?: unknown) =>
    handle(new Request(`https://home.example${path}`, { method, headers: { Origin: "https://home.example", "Content-Type": "application/json", ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }), { password: PASSWORD, now: Date.now }, h);
  for (const [m, p] of [["GET", "/api/runs/1/pictures/2/1/1"], ["POST", "/helper/made"], ["POST", "/helper/made-picture"]]) assert.equal((await send(m, p, {}, m === "POST" ? {} : undefined)).status, 401, p);
});
