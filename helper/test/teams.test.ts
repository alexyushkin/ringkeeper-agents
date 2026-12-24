import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import type { Brief } from "../src/ai.ts";
import { practiceAi } from "../src/ai.ts";
import { HomeClient } from "../src/client.ts";
import { Helper } from "../src/helper.ts";
import { Store } from "../src/store.ts";
import { FAST, World, everything, until } from "./kit.ts";

let w: World;
beforeEach(async () => {
  w = await new World().open();
  w.home.sql("INSERT INTO clients (id, name) VALUES (21, 'Harbor Bakery'), (22, 'Pine Street Dental')");
  for (const { id, client, mark } of TEAMS) {
    w.home.sql("INSERT INTO teams (id, client_id, name, limits) VALUES (?, ?, ?, ?)", id, client, `${mark} team`, JSON.stringify({ jobs: 20, minutes: 120 }));
    for (const [n, name, role] of [[0, "Lead", "lead"], [1, "Mia", "member"]] as const) {
      w.home.sql("INSERT INTO agents (id, version, team_id, name, role, current, instructions, main_ai) VALUES (?, 1, ?, ?, ?, 1, ?, 'any')", id * 10 + n, id, name, role, `${mark} instructions`);
    }
  }
});
afterEach(() => w.close());

/** Two teams of one client, and one of another. */
const TEAMS = [{ id: 11, client: 21, mark: "MARK-NORTH" }, { id: 12, client: 21, mark: "MARK-SOUTH" }, { id: 13, client: 22, mark: "MARK-OTHER" }];

test("three teams on one helper: no AI is told or finds anything of another team, and nothing stays behind", async () => {
  const { folder, settings } = await w.pair("Laptop A", "one");
  const store = new Store(folder);
  const real = practiceAi("one", folder);
  const seen: { brief: Brief; files: string }[] = [];
  const helper = new Helper({
    store, client: new HomeClient(settings), key: settings.key, say: () => {}, timing: FAST,
    ai: {
      name: real.name,
      async ask(brief, own, signal) {
        assert.ok(own.startsWith(join(folder, "jobs")), "it works in the job's folder");
        const answer = await real.ask(brief, own, signal);
        // Every job folder on this computer, right after the AI worked and left its files.
        seen.push({ brief, files: everything(join(folder, "jobs")) });
        return answer;
      },
    },
  });
  const runs = TEAMS.map(({ id, mark }) => ({ mark, id: w.home.core.ask(id, `${mark}: find 2 results`, `request-${mark}`).id }));
  const done = helper.run();
  await until("all three answers", () => runs.every((r) => w.page(r.id).status === "done"), 40);
  helper.stop();
  await done;

  assert.equal(seen.length, 12, "four steps for each team");
  for (const s of seen) {
    const all = JSON.stringify(s.brief) + s.files;
    const mine = TEAMS.filter((t) => all.includes(t.mark));
    assert.equal(mine.length, 1, `one team only, not ${mine.map((t) => t.mark).join(" and ")}`);
    assert.ok(!all.includes(settings.key), "the helper's key is never there");
  }
  for (const r of runs) {
    // The first result of each team's job found an empty folder, the second only the first one's file.
    const texts = w.page(r.id).jobs[1].done.map((d) => /Files it found: (.*)\./.exec(d.text)![1]);
    assert.deepEqual(texts, ["none", "member-1.txt"]);
  }
  const left = everything(folder);
  for (const t of TEAMS) assert.ok(!left.includes(t.mark), `${t.mark} is still on the helper`);
});
