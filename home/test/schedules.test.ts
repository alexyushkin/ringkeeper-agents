// When a team runs by itself. The clock is the test's own, so months pass at once.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { Core } from "../src/core.ts";
import { nextAfter } from "../src/shared/picked.ts";
import type { Picked } from "../src/shared/picked.ts";
import { Problem } from "../src/shared/check.ts";
import type { Job } from "../src/shared/types.ts";
import { testHome } from "./memory.ts";
import type { TestHome } from "./memory.ts";

const NY = "America/New_York";
/** The next few times, as the clock in UTC shows them. */
const times = (p: Picked, from: string, n = 3) => {
  const out: string[] = [];
  for (let at = Date.parse(from); out.length < n; ) out.push(new Date((at = nextAfter(p, at))).toISOString().slice(0, 16));
  return out;
};

describe("the calendar", () => {
  test("every day at a time stays at that time when the clocks change", () => {
    assert.deepEqual(times({ every: "day", time: "08:00", tz: NY }, "2027-03-12T20:00Z"), ["2027-03-13T13:00", "2027-03-14T12:00", "2027-03-15T12:00"]);
    assert.deepEqual(times({ every: "day", time: "08:00", tz: "Asia/Kolkata" }, "2027-03-12T20:00Z", 1), ["2027-03-13T02:30"]);
  });

  test("a time that is skipped in spring comes an hour later, and one that comes twice in autumn runs once", () => {
    assert.deepEqual(times({ every: "day", time: "02:30", tz: NY }, "2027-03-13T12:00Z", 2), ["2027-03-14T07:30", "2027-03-15T06:30"]);
    assert.deepEqual(times({ every: "day", time: "01:30", tz: NY }, "2027-11-06T12:00Z", 2), ["2027-11-07T05:30", "2027-11-08T06:30"]);
  });

  test("a time is never given twice: the next one is always later", () => {
    const p: Picked = { every: "day", time: "08:00", tz: NY };
    assert.deepEqual(times(p, "2027-01-04T13:00:00.000Z", 1), ["2027-01-05T13:00"]);
    assert.deepEqual(times(p, "2027-01-04T12:59:59.999Z", 1), ["2027-01-04T13:00"]);
  });

  test("weekdays, chosen days, and the days of a month", () => {
    assert.deepEqual(times({ every: "weekdays", time: "09:00", tz: "UTC" }, "2027-01-07T10:00Z"), ["2027-01-08T09:00", "2027-01-11T09:00", "2027-01-12T09:00"]);
    assert.deepEqual(times({ every: "week", days: [1, 7], time: "09:00", tz: "UTC" }, "2027-01-04T10:00Z"), ["2027-01-10T09:00", "2027-01-11T09:00", "2027-01-17T09:00"]);
    assert.deepEqual(times({ every: "month", day: 31, time: "09:00", tz: "UTC" }, "2028-01-31T10:00Z"), ["2028-02-29T09:00", "2028-03-31T09:00", "2028-04-30T09:00"]);
    assert.deepEqual(times({ every: "month", day: 1, time: "09:00", tz: "UTC" }, "2027-01-01T10:00Z", 1), ["2027-02-01T09:00"]);
  });

  test("the day counts where the user is, not where the home is", () => {
    // Monday 23:00 in New York is Tuesday in UTC.
    assert.deepEqual(times({ every: "week", days: [1], time: "23:00", tz: NY }, "2027-01-04T00:00Z", 2), ["2027-01-05T04:00", "2027-01-12T04:00"]);
  });

  test("every few hours, on the hour from midnight", () => {
    assert.deepEqual(times({ every: "hours", hours: 6, tz: NY }, "2027-01-04T12:10Z"), ["2027-01-04T17:00", "2027-01-04T23:00", "2027-01-05T05:00"]);
    // On the day with 25 hours, the hour that comes twice counts once.
    assert.deepEqual(times({ every: "hours", hours: 1, tz: NY }, "2027-11-07T04:30Z"), ["2027-11-07T05:00", "2027-11-07T07:00", "2027-11-07T08:00"]);
  });
});

describe("in the home", () => {
  let home: TestHome, core: Core, helper: number;
  beforeEach(() => {
    home = testHome();
    core = home.core;
    core.addPairing("code");
    helper = core.pair("code", "key", "Laptop A", ["ai-one"])!.id;
  });
  // The test's clock starts on Monday 4 January 2027 at 9:00 UTC.
  const DAILY = { request: "Look for new prices", every: "day", time: "10:00", tz: "UTC" };
  const edit = (what: string, sent: object) => core.edit(what, sent as Record<string, unknown>).id;
  const add = (more: object = {}, team = 1) => edit("save-schedule", { team, ...DAILY, ...more });
  const shown = (team = 1) => core.teamPage(team)!.schedules;
  const runs = () => core.overview().runs.toReversed();
  const at = (iso: string) => {
    home.clock.now = Date.parse(iso);
    core.tick();
  };
  const refused = (what: string, sent: object, why: RegExp) => {
    const all = () => JSON.stringify(home.sql("SELECT * FROM schedules"));
    const before = all();
    assert.throws(() => core.edit(what, sent as Record<string, unknown>), (e) => e instanceof Problem && why.test(e.message), JSON.stringify(sent));
    assert.equal(all(), before);
  };
  const take = () => (core.next(helper) as { job: Job }).job;
  const answer = () => {
    const lead = take();
    assert.equal(core.finish(helper, { job: lead.id, handover: lead.handover, ai: "ai-one", move: { do: "answer", text: "Nothing new." } }).status, "saved");
  };

  test("it starts the team at its time, once, and a computer is told", () => {
    add();
    assert.equal(core.nextWake(), Date.parse("2027-01-04T10:00Z"));
    at("2027-01-04T09:59:59Z");
    assert.equal(runs().length, 0);
    core.takeSignals();
    at("2027-01-04T10:00Z");
    core.tick();
    assert.deepEqual(runs().map((r) => [r.request, r.scheduled, r.status]), [["Look for new prices", true, "working"]]);
    assert.deepEqual(core.takeSignals(), { look: true, news: true });
    assert.equal(core.runPage(runs()[0].id)!.events[0].text, "Started by its schedule.");
    assert.equal(core.nextWake(), Date.parse("2027-01-05T10:00Z"));
    assert.equal(take().goal, "Look for new prices");
    core.ask(1, "By hand", "once-by-hand");
    assert.equal(runs()[1].scheduled, false);
  });

  test("times that were missed are made up for by one start, and it says so", () => {
    add();
    at("2027-01-07T15:00Z");
    assert.equal(runs().length, 1);
    assert.match(core.runPage(runs()[0].id)!.events[0].text, /also makes up for the times that were missed before/);
    assert.equal(shown()[0].nextAt, Date.parse("2027-01-08T10:00Z"));
  });

  test("while its work before isn't finished, a time is skipped and the page says so. Afterwards it goes on", () => {
    add();
    at("2027-01-04T10:00Z");
    at("2027-01-05T10:00Z");
    at("2027-01-06T10:00Z");
    assert.deepEqual([runs().length, shown()[0].skipped, shown()[0].last!.status], [1, 2, "working"]);
    answer();
    at("2027-01-06T12:00Z");
    assert.equal(runs().length, 1, "what was skipped isn't started later");
    at("2027-01-07T10:00Z");
    assert.deepEqual([runs().length, shown()[0].skipped], [2, 0]);
  });

  test("other work of the team doesn't hold up a schedule, and neither does another schedule", () => {
    core.ask(1, "By hand", "once-by-hand");
    add();
    add({ request: "Second" });
    at("2027-01-04T10:00Z");
    assert.deepEqual(runs().map((r) => r.request).toSorted(), ["By hand", "Look for new prices", "Second"]);
  });

  test("work that reached its days of waiting at that very moment doesn't hold up the next", () => {
    add();
    at("2027-01-04T10:00Z");
    at("2027-01-11T10:00Z");
    assert.deepEqual(runs().map((r) => r.status), ["limit", "working"]);
  });

  test("paused, nothing starts, and nothing is made up for when it is turned on again", () => {
    const id = add();
    edit("pause-schedule", { team: 1, id, paused: true });
    assert.deepEqual([core.nextWake(), shown()[0].paused, shown()[0].nextAt], [null, true, null]);
    at("2027-01-06T15:00Z");
    edit("save-schedule", { team: 1, id, ...DAILY, request: "Changed" });
    assert.equal(shown()[0].paused, true, "changing it doesn't turn it on");
    edit("pause-schedule", { team: 1, id, paused: false });
    core.tick();
    assert.equal(runs().length, 0);
    at("2027-01-07T10:00Z");
    assert.deepEqual(runs().map((r) => r.request), ["Changed"]);
    assert.doesNotMatch(core.runPage(runs()[0].id)!.events[0].text, /missed/);
  });

  test("turning on one that is on changes nothing, also not a time that is due", () => {
    const id = add();
    home.clock.now = Date.parse("2027-01-04T10:00:01Z");
    edit("pause-schedule", { team: 1, id, paused: false });
    core.tick();
    assert.equal(runs().length, 1);
  });

  test("another team can't see, change, pause or remove it, and it goes with its team", () => {
    const other = edit("add-team", { name: "Garage", newClient: "Garage Meyer" });
    const id = add();
    assert.deepEqual(shown(other), []);
    refused("save-schedule", { team: other, id, ...DAILY, request: "Mine now" }, /isn't here any more/);
    refused("pause-schedule", { team: other, id, paused: true }, /isn't here any more/);
    refused("remove-schedule", { team: other, id }, /isn't here any more/);
    const theirs = add({}, other);
    edit("remove-team", { team: other });
    assert.deepEqual(home.sql("SELECT id FROM schedules").map((s) => s.id), [id]);
    assert.notEqual(theirs, id);
    edit("remove-schedule", { team: 1, id });
    assert.equal(core.nextWake(), null);
  });

  test("what can't be right is refused in plain words", () => {
    refused("save-schedule", { team: 1, ...DAILY, request: "  " }, /what the team should do/);
    refused("save-schedule", { team: 1, ...DAILY, request: "x".repeat(10_001) }, /too long/);
    refused("save-schedule", { team: 1, ...DAILY, time: "25:00" }, /Choose a time/);
    refused("save-schedule", { team: 1, ...DAILY, tz: "Moon/Base" }, /time zone/);
    refused("save-schedule", { team: 1, ...DAILY, tz: undefined }, /time zone/);
    refused("save-schedule", { team: 1, ...DAILY, every: "minute" }, /how often/);
    refused("save-schedule", { team: 1, ...DAILY, every: "week", days: [0, 8, "1"] }, /at least one day/);
    refused("save-schedule", { team: 1, ...DAILY, every: "month", day: 32 }, /from 1 to 31/);
    refused("save-schedule", { team: 1, ...DAILY, every: "hours", hours: 5 }, /Choose every/);
    refused("pause-schedule", { team: 1, id: add(), paused: "yes" }, /went wrong/);
    for (let i = 2; i <= 10; i++) add();
    refused("save-schedule", { team: 1, ...DAILY }, /at most 10/);
  });

  test("a key typed into the request isn't kept", () => {
    add({ request: "Use sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 for it" });
    assert.doesNotMatch(JSON.stringify(home.sql("SELECT * FROM schedules")), /abcdefghijklmnop/);
  });

  test("nobody but its schedule can use its name for a request", () => {
    assert.throws(() => core.ask(1, "x", `schedule:1:${Date.parse("2027-01-04T10:00Z")}`), Problem);
  });

  test("the limits are the team's at the time it starts, and it survives an update of the home", () => {
    add();
    const { name } = core.teamPage(1)!;
    edit("save-team", { team: 1, name, jobs: 3, minutes: 10, waitingDays: 2 });
    core = home.reopen();
    at("2027-01-04T10:00Z");
    assert.equal(core.runPage(runs()[0].id)!.limits.jobs, 3);
  });

  test("a home from before there were schedules gets them", () => {
    home.sql("DROP TABLE schedules");
    core = home.reopen();
    add();
    at("2027-01-04T10:00Z");
    assert.equal(runs().length, 1);
  });
});
