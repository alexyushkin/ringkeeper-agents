// Which model of an AI each agent uses: what can be chosen, which computer gets the work, and what the pages say.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { readModels, withModel } from "../src/shared/models.ts";
import type { Job } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

let home: TestHome;
let core: Core;
beforeEach(() => {
  home = testHome();
  core = home.core;
});

const NEW = { knows: ["events", "models"] };
const list = (...ids: string[]) => ids.map((id) => ({ id, name: id.toUpperCase() }));
const pair = (name: string, ais: string[], can: object = NEW) => {
  core.addPairing(name);
  const id = core.pair(name, `key-${name}`, name, ais)!.id;
  core.next(id, true, [], undefined, { ais, ...can });
  return id;
};
const lead = () => core.teamPage(1)!.agents.find((a) => a.role === "lead")!;
const choose = (v: Record<string, unknown>) => core.edit("save-agent", { team: 1, id: lead().id, version: lead().version, name: "Lead", instructions: "You lead", ...v });
const refused = (v: Record<string, unknown>, why: RegExp) => assert.throws(() => choose(v), why);
const ask = () => core.ask(1, "Find flour", `request-${home.clock.now++}`).id;
const take = (helper: number): Job | null => {
  const a = core.next(helper);
  return a.status === "job" ? a.job : null;
};
const waits = (run: number, ...on: number[]) => core.runPage(run, on)!.jobs[0].waitingFor;
const answer = (helper: number, j: Job, model?: string) => core.finish(helper, { job: j.id, handover: j.handover, ai: j.ai!, model, move: { do: "answer", text: "Done." } });

describe("what can be chosen", () => {
  test("Claude's, what a computer says its AIs have, and any single model of OpenRouter", () => {
    const a = pair("Laptop A", ["Claude", "Codex", "Ollama"]);
    assert.deepEqual(Object.keys(core.teamPage(1)!.models), ["Claude"]);
    refused({ mainAi: "Codex", mainModel: "made-up-big" }, /from the list/);
    core.next(a, false, [], undefined, { models: { Codex: list("made-up-big"), Ollama: list("tiny:latest"), Claude: list("fable") } });
    const { models } = core.teamPage(1)!;
    assert.deepEqual([models.Claude.map((m) => m.id), models.Codex, models.Ollama[0].id], [["opus", "sonnet", "haiku"], list("made-up-big"), "tiny:latest"]);
    for (const [ai, model] of [["Claude", "opus"], ["Codex", "made-up-big"], ["Ollama", "tiny:latest"]]) {
      choose({ mainAi: ai, mainModel: model });
      assert.deepEqual([lead().mainAi, lead().mainModel], [ai, model]);
    }
    for (const model of ["fable", "made-up-big", "--help"]) refused({ mainAi: "Claude", mainModel: model }, /from the list/);
  });

  test("OpenRouter by name, but none that picks another one each time", () => {
    pair("Laptop A", ["OpenRouter"]);
    choose({ mainAi: "OpenRouter", mainModel: "maker/writer:free" });
    assert.equal(lead().mainModel, "maker/writer:free");
    refused({ mainAi: "OpenRouter", mainModel: "openrouter/auto" }, /another model each time/);
    for (const m of ["writer", "-maker/x", "maker/a b"]) refused({ mainAi: "OpenRouter", mainModel: m }, /openrouter\.ai\/models/);
  });

  test("the backup has its own. With another AI, or any, the old model is gone; saved twice it is one change", () => {
    pair("Laptop A", ["Claude", "OpenRouter"]);
    choose({ mainAi: "Claude", mainModel: "opus", backupAi: "OpenRouter", backupModel: "maker/writer" });
    const v = lead();
    assert.deepEqual([v.mainModel, v.backups[0].model], ["opus", "maker/writer"]);
    choose({ mainAi: "Claude", mainModel: "opus", backupAi: "OpenRouter", backupModel: "maker/writer" });
    assert.equal(lead().version, v.version);
    choose({ mainAi: "any", mainModel: "opus", backupModel: "maker/writer" });
    assert.deepEqual([lead().mainModel, lead().backups], ["", []]);
  });

  test("a chosen one stays when no computer has it any more, so the rest can still be changed", () => {
    const a = pair("Laptop A", ["Codex"], { ...NEW, models: { Codex: list("made-up-big") } });
    choose({ mainAi: "Codex", mainModel: "made-up-big" });
    core.next(a, false, [], undefined, { models: { Codex: list("made-up-new") } });
    choose({ mainAi: "Codex", mainModel: "made-up-big", instructions: "Another way" });
    assert.equal(lead().mainModel, "made-up-big");
    core.removeHelper(a);
    assert.equal(core.teamPage(1)!.models.Codex, undefined);
  });

  test("what a computer sends as its models is read with care", () => {
    assert.deepEqual(readModels({ Codex: [{ id: "good", name: " A \n name " }, { id: "--bad" }, { id: 5 }, null, { id: "plain" }], "<b>": list("x"), Other: "no" }), { Codex: [{ id: "good", name: "A name" }, { id: "plain", name: "plain" }] });
    for (const v of [null, [], "x", 5]) assert.deepEqual(readModels(v), {});
    assert.equal(readModels({ Codex: list(...Array.from({ length: 500 }, (_, i) => `m${i}`)) }).Codex.length, 100);
    assert.deepEqual([withModel("Claude", "opus"), withModel("Codex", "made-up"), withModel("Codex", ""), withModel("Codex", "a\nb")], ["Claude (Opus)", "Codex (made-up)", "Codex", "Codex"]);
  });
});

describe("who gets the work", () => {
  test("the job says which model, the history too, and the answer says what made it", () => {
    const a = pair("Laptop A", ["Claude"]);
    choose({ mainAi: "Claude", mainModel: "opus" });
    const run = ask();
    const j = take(a)!;
    assert.deepEqual([j.ai, j.model], ["Claude", "opus"]);
    assert.equal(answer(a, j, "claude-opus-5-6").status, "saved");
    const p = core.runPage(run)!;
    assert.match(p.events.map((e) => e.text).join("\n"), /started .* with Claude \(Opus\)/);
    assert.match(JSON.stringify(home.sql("SELECT ai FROM results")), /Claude \(claude-opus-5-6\)/);
  });

  test("without a choice the job says none, so every version of the helper can do it", () => {
    const old = pair("Laptop A", ["Claude"], {});
    choose({ mainAi: "Claude" });
    ask();
    const j = take(old)!;
    assert.equal("model" in j, false);
  });

  test("a computer with an older version gets no job with a chosen model, and the page says what to do", () => {
    const old = pair("Laptop A", ["Claude"], { knows: ["events"] });
    choose({ mainAi: "Claude", mainModel: "opus" });
    const run = ask();
    assert.equal(take(old), null);
    assert.match(waits(run, old), /^A model is chosen for Lead, and that needs a newer version on Laptop A\. Update Ringkeeper Agents there\./);
    core.next(old, true, [], undefined, NEW);
    assert.match(waits(run, old), /start|done|^$/i);
  });

  test("only a computer whose AI has the model. When none has it, the page says so, and another choice helps at once", () => {
    const a = pair("Laptop A", ["Ollama"], { ...NEW, models: { Ollama: list("tiny:latest") } });
    const b = pair("Laptop B", ["Ollama"], { ...NEW, models: { Ollama: list("big:latest") } });
    choose({ mainAi: "Ollama", mainModel: "big:latest" });
    const run = ask();
    assert.equal(take(a), null);
    core.next(b, false, [], undefined, { full: true, models: { Ollama: list("other:latest") } });
    assert.equal(take(b), null);
    assert.match(waits(run, a, b), /Laptop [AB] or Laptop [AB] don't have the model big:latest for Ollama\. Choose another one for Lead on the team's page, under Change\./);
    // The job was given out before, and still goes on with the new choice. Its instructions stay the old ones.
    choose({ mainAi: "Ollama", mainModel: "tiny:latest", instructions: "NEW-WAY" });
    const j = take(a)!;
    assert.equal(j.model, "tiny:latest");
    assert.notEqual(j.member.instructions, "NEW-WAY");
  });

  test("the backup gets its own model, and only when the main AI is out of capacity", () => {
    const a = pair("Laptop A", ["Claude", "Codex"], { ...NEW, models: { Codex: list("made-up-big") } });
    choose({ mainAi: "Claude", mainModel: "haiku", backupAi: "Codex", backupModel: "made-up-big" });
    const run = ask();
    const j = take(a)!;
    core.giveBack(a, { job: j.id, handover: j.handover, ai: "Claude", why: "limit", until: home.clock.now + 9e6, message: "" });
    const k = take(a)!;
    assert.deepEqual([k.ai, k.model], ["Codex", "made-up-big"]);
    assert.match(core.runPage(run)!.events.map((e) => e.text).join("\n"), /with Codex \(made-up-big\)\. It uses the backup, Codex, because Claude is out of capacity/);
  });

  test("an answer that failed for another reason isn't made by the backup: the work stops and says so", () => {
    const a = pair("Laptop A", ["Claude", "Codex"]);
    choose({ mainAi: "Claude", mainModel: "opus", backupAi: "Codex" });
    const run = ask();
    for (let i = 0; i < 3; i++) {
      const j = take(a)!;
      assert.equal(j.ai, "Claude");
      core.giveBack(a, { job: j.id, handover: j.handover, ai: "Claude", why: "failed", message: "Claude said nothing that can be used." });
    }
    assert.equal(take(a), null);
    assert.match(core.runPage(run)!.note, /nothing that can be used/);
  });
});

test("a reviewer never hears which AI or model made what it checks", () => {
  home = testHome(undefined, true);
  core = home.core;
  const a = pair("Laptop A", ["Claude"]);
  const mia = core.teamPage(1)!.agents.find((x) => x.role === "member")!;
  core.edit("save-agent", { team: 1, id: mia.id, version: mia.version, name: mia.name, instructions: "x", mainAi: "Claude", mainModel: "opus" });
  ask();
  const l = take(a)!;
  core.finish(a, { job: l.id, handover: l.handover, ai: "Claude", move: { do: "give_work", jobs: [{ member: mia.name, title: "Find", instructions: "x", items: 1, after: [] }] } as never });
  const j = take(a)!;
  assert.equal(j.model, "opus");
  const item = { title: "R", text: "TEXT", points: [], sources: [], decisions: [], questions: [] };
  assert.equal(core.save(a, { job: j.id, handover: j.handover, ai: "Claude", model: "claude-opus-5-6", n: 1, item }).status, "saved");
  core.finish(a, { job: j.id, handover: j.handover, ai: "Claude" });
  const r = take(a)!;
  assert.equal(r.kind, "review");
  assert.doesNotMatch(JSON.stringify({ ...r, ai: "" }), /opus|claude/i);
});

test("a home from before this keeps its agents, on the standard model", () => {
  for (const [t, c] of [["agents", "main_model"], ["agents", "backup_model"], ["helpers", "models"], ["helpers", "knows"]]) home.sql(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  home.sql("UPDATE settings SET value = '7' WHERE key = 'version'");
  core = home.reopen();
  assert.deepEqual([lead().mainModel, lead().backups], ["", []]);
  const a = pair("Laptop A", ["Claude"]);
  choose({ mainAi: "Claude", mainModel: "opus" });
  ask();
  assert.equal(take(a)!.model, "opus");
});
