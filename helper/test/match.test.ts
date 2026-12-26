// Which client in Connect is which in the home: only ever a suggestion, and none when it isn't clear.
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { Connect } from "../src/connect.ts";
import { alike, namesIn, suggest, whoseNames } from "../src/match.ts";
import { fakeConnect } from "./fake-connect.ts";
import type { FakeClient } from "./fake-connect.ts";
import { newFolder, removeFolder } from "./kit.ts";

const of = (home: (string | [string, string])[], inConnect: string[]) => {
  const all = home.map((h, id) => (typeof h === "string" ? { id, name: h, as: "" } : { id, name: h[0], as: h[1] }));
  const got = suggest(all, inConnect);
  return all.map((c) => { const s = got.get(c.id); return s ? s.suggest || s.why : "chosen"; });
};

test("the names are read from Connect's list, also with brackets in them", () => {
  assert.deepEqual(namesIn(`Clients in Ringkeeper Connect:
* Harbor Bakery (Airtable: ready, CRM (old): needs a key) ← active
  Pine Street Dental (no connections yet)
  Maple (North) (Notion) (switch to it first)
Something else entirely (not a client)`), ["Harbor Bakery", "Pine Street Dental", "Maple (North)"]);
  assert.deepEqual(namesIn("No clients are set up yet. Add one in Ringkeeper Connect."), []);
});

describe("a suggestion", () => {
  test("for the same name, however it is written, and for a small difference", () => {
    for (const [home, there] of [
      ["Harbor Bakery", "Harbor Bakery"], ["Harbor Bakery", "harbor bakery LLC"], ["Harbor Bakery", "The Harbor-Bakery"], ["Harbor & Sons", "Harbor and Sons, Inc."],
      ["Café Lumière", "Cafe Lumiere"], ["Harbor", "Harbor Bakery"], ["Harbour Bakery", "Harbor Bakery"], ["Maria's Salon", "Marias Salon"],
    ]) assert.deepEqual(of([home], [there, "Pine Street Dental"]), [there], home);
  });

  test("not when two names are close, even if one is the same", () => {
    assert.deepEqual(of(["Harbor"], ["Harbor Bakery", "Harbor Dental"]), ["close"]);
    assert.deepEqual(of(["Harbor Bakery"], ["Harbor Bakery", "Harbor Bakery 2"]), ["close"]);
    assert.deepEqual(of(["Harbor Bakery North"], ["Harbor Bakery South", "Harbor Bakery Nord"]), ["close"]);
  });

  test("not when another client of the home could be it, or already is", () => {
    assert.deepEqual(of(["Harbor", "Harbor Bakery"], ["Harbor Bakery"]), ["close", "close"]);
    assert.deepEqual(of([["Harbor Shop", "Harbor Bakery"], "Harbor Bakery"], ["Harbor Bakery"]), ["chosen", "close"]);
  });

  test("not when nothing is like it, and never for a client that is chosen", () => {
    assert.deepEqual(of(["My own work", "Oak Law"], ["Harbor Bakery", "Pine Street Dental"]), ["none", "none"]);
    assert.deepEqual(of([["Harbor Bakery", "Pine Street Dental"]], ["Harbor Bakery", "Pine Street Dental"]), ["chosen"]);
    assert.deepEqual(of(["Harbor Bakery"], []), ["none"]);
    assert.equal(alike("", "Harbor"), 0);
    assert.equal(alike("!!!", "???"), 0);
  });
});

describe("whose account it is", () => {
  test("is read from what the service answers: at most three names, the surest first, never a key", () => {
    assert.deepEqual(whoseNames('{"object":"user","id":"u1","name":"Ann Baker","bot":{"workspace_name":"Harbor Bakery HQ"},"person":{"email":"ann@harbor.example"}}'), ["Ann Baker", "Harbor Bakery HQ", "ann@harbor.example"]);
    assert.deepEqual(whoseNames('{"bases":[{"id":"app1","name":"Orders"},{"id":"app2","name":"Stock"},{"id":"app3","name":"Staff"},{"id":"app4","name":"Old"}]}'), ["Orders", "Stock", "Staff"]);
    assert.deepEqual(whoseNames("You are signed in as ann@harbor.example."), ["ann@harbor.example"]);
    assert.deepEqual(whoseNames('{"token":"sk-live-abcdefghijklmnop1234","name":"ghp_abcdefghijklmnopqrstuvwx"}').join().includes("ghp_"), false);
    for (const odd of ["", "null", "[]", "{", "42", "Nothing here."]) assert.deepEqual(whoseNames(odd), [], odd);
  });

  const folder = newFolder();
  after(() => removeFolder(folder));
  test("one look for each account of that client, nothing that changes or needs details, and nothing of what every client shares", async () => {
    const t = (name: string, from: string, about: string, said: string, more: object = {}) => ({ name, from, about, answer: () => said, input: { type: "object", properties: {} }, ...more });
    const clients: FakeClient[] = [{ id: "pine", name: "Pine Street Dental", tools: [t("airtable__list_bases", "Airtable", "Lists the bases.", '{"bases":[{"name":"Patients"}]}')] }, { id: "harbor", name: "Harbor Bakery", tools: [
      t("airtable__list_bases", "Airtable", "Lists the bases.", '{"bases":[{"name":"Orders"}]}'), t("airtable__delete_base", "Airtable", "Deletes a base.", "Gone"),
      t("crm__get_me", "CRM", "Gets the signed-in user.", '{"email":"ann@harbor.example"}'), t("crm__list_accounts", "CRM", "Lists accounts.", "{}"),
      t("shop__get_account", "Shop", "Gets an account.", "{}", { input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } }),
      t("mine__get_me", "My notes", "Gets the signed-in user.", '{"name":"Me"}', { shared: true }),
    ] }];
    const fake = await fakeConnect(folder, clients);
    try {
      const connect = new Connect(() => [], folder);
      assert.deepEqual(await connect.whose("Harbor Bakery"), [{ account: "Airtable", names: ["Orders"] }, { account: "CRM", names: ["ann@harbor.example"] }, { account: "Shop", names: [] }]);
      assert.deepEqual(fake.ran.map((r) => [r.client, r.tool]).toSorted(), [["harbor", "airtable__list_bases"], ["harbor", "crm__get_me"]]);
      fake.wrong.client = "pine";
      assert.deepEqual((await connect.whose("Harbor Bakery").catch(() => [])).flatMap((a) => a.names).includes("Orders"), false, "an answer for another client isn't shown as this one's");
      await assert.rejects(connect.whose("Nobody"), /no client called/);
    } finally {
      await fake.close();
    }
  });
});
