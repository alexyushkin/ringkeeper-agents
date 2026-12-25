// What the filter hides, and what it must leave alone. Every key here is made up, and put together from parts, so that
// nothing in this file looks like a real one to the services that search public code for them.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { HIDDEN, findSecrets, hideSecrets, hideSecretsIn, holdsSecret } from "../src/shared/secrets.ts";

const mixed = "aB3dE5gH7jK9mN2pQ4sT6vX8zA1cF0bD5rU7wY9eG3hJ6kL8";
const hex = "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0";
const m = (n: number) => mixed.repeat(3).slice(0, n);
const h = (n: number) => hex.slice(0, n);
const j = (...parts: string[]) => parts.join("");

/** What it is, the text it stands in, and the part that must be gone. */
const SECRETS: [what: string, text: string, gone: string][] = [
  ["an SSH key", `Here:\n${j("-----BEGIN OPENSSH ", "PRIVATE KEY-----")}\n${m(60)}\n${j("-----END OPENSSH ", "PRIVATE KEY-----")}\nDone`, m(60)],
  ["a private key that is cut off", `${j("-----BEGIN RSA ", "PRIVATE KEY-----")}\n${m(40)}`, m(40)],
  ["a PGP key", `${j("-----BEGIN PGP ", "PRIVATE KEY BLOCK-----")}\n${m(50)}\n${j("-----END PGP ", "PRIVATE KEY BLOCK-----")}`, m(50)],
  ["Ringkeeper", `use ${j("rah", "_", h(32))} now`, h(32)],
  ["OpenAI", `key ${j("sk", "-proj-", m(40))}`, m(40)],
  ["Anthropic", `key ${j("sk", "-ant-api03-", m(40))}`, m(40)],
  ["OpenRouter", `key ${j("sk", "-or-v1-", h(64))}`, h(64)],
  ["Stripe", `key ${j("sk", "_live_", m(24))}`, m(24)],
  ["Stripe, limited", `key ${j("rk", "_live_", m(24))}`, m(24)],
  ["Stripe, for messages", `${j("whsec", "_", m(32))}`, m(32)],
  ["GitHub", `${j("ghp", "_", m(36))}`, m(36)],
  ["GitHub, newer", `${j("github", "_pat_", m(40))}`, m(40)],
  ["GitLab", `${j("glpat", "-", m(20))}`, m(20)],
  ["Slack", `${j("xoxb", "-", "1234567890-", m(24))}`, m(24)],
  ["a Slack address", `post to https://hooks.slack.com/${j("services", "/T0AAAAAAA/B0AAAAAAA/", m(24))}`, m(24)],
  ["a Discord address", `https://discord.com/api/${j("webhooks", "/123456789012345678/", m(40))}`, m(40)],
  ["AWS", `${j("AKIA", "ABCDEFGH12345678")}`, "ABCDEFGH12345678"],
  ["AWS, the secret part", `aws_secret_access_key = ${m(40)}`, m(40)],
  ["Google", `${j("AIza", m(35))}`, m(35)],
  ["Google, a sign-in", `${j("ya29", ".", m(40))}`, m(40)],
  ["Google, a lasting sign-in", `${j("1//0", "4", m(40))}`, m(40)],
  ["Google, an app", `${j("GOCSPX", "-", m(28))}`, m(28)],
  ["Airtable", `${j("pat", m(14), ".", h(64))}`, h(64)],
  ["Notion", `${j("ntn", "_", m(44))}`, m(44)],
  ["Notion, older", `${j("secret", "_", m(43))}`, m(43)],
  ["Twilio", `${j("SK", h(32))}`, h(32)],
  ["SendGrid", `${j("SG", ".", m(22), ".", m(43))}`, m(43)],
  ["npm", `${j("npm", "_", m(36))}`, m(36)],
  ["PyPI", `${j("pypi", "-", m(60))}`, m(60)],
  ["Hugging Face", `${j("hf", "_", m(34))}`, m(34)],
  ["DigitalOcean", `${j("dop", "_v1_", h(64))}`, h(64)],
  ["Shopify", `${j("shpat", "_", h(32))}`, h(32)],
  ["Telegram", `${j("1234567890", ":AA", m(33))}`, m(33)],
  ["Mailgun", `${j("key", "-", h(32))}`, h(32)],
  ["Mailchimp", `${j(h(32), "-us14")}`, h(32)],
  ["Groq", `${j("gsk", "_", m(48))}`, m(48)],
  ["xAI", `${j("xai", "-", m(48))}`, m(48)],
  ["Linear", `${j("lin", "_api_", m(40))}`, m(40)],
  ["Figma", `${j("figd", "_", m(40))}`, m(40)],
  ["Supabase", `${j("sbp", "_", h(40))}`, h(40)],
  ["Postman", `${j("PMAK", "-", h(24), "-", h(34))}`, h(34)],
  ["HubSpot", `${j("pat", "-na1-", "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0")}`, "a5b4c3d2e1f0"],
  ["Square", `${j("sq0atp", "-", m(22))}`, m(22)],
  ["Atlassian", `${j("ATATT3", m(50))}`, m(50)],
  ["a signed sign-in", `${j("eyJ", "hbGciOiJIUzI1", ".", "eyJzdWIiOiIxMjM0", ".", m(30))}`, m(30)],
  ["a stored password", `${j("$2b", "$12$", mixed.repeat(2).slice(0, 53))}`, mixed.slice(0, 40)],
  ["a database address", "postgresql://anna:hunter2@db.example/shop", "hunter2"],
  ["a database address without a name", "redis://:hunter2pass@cache.example:6379", "hunter2pass"],
  ["a header", `Authorization: Bearer ${m(30)}`, m(30)],
  ["a header with a name and password", "Authorization: Basic YW5uYTpodW50ZXIy", "YW5uYTpodW50ZXIy"],
  ["a cookie", "Set-Cookie: sid=s%3Aabc123def456; Path=/", "abc123def456"],
  ["a signed link", `https://files.example/a.pdf?X-Amz-Date=20260101&X-Amz-Signature=${h(64)}`, h(64)],
  ["a storage link", `https://box.example/f?sv=2024&sig=${m(40)}`, m(40)],
  ["a storage account", `DefaultEndpointsProtocol=https;AccountName=shop;AccountKey=${m(44)}==;EndpointSuffix=x`, m(44)],
  ["a connection text", "Server=db.example;Database=shop;User Id=anna;Password=hunter2pass;", "hunter2pass"],
  ["a setting", "SHOP_PASSWORD=correct-horse", "correct-horse"],
  ["a list of settings", '{"name":"API_TOKEN","value":"hunter2pass"}', "hunter2pass"],
  ["a list of settings, with more", '{"key": "SHOP_SECRET", "type": "encrypted", "value": "hunter2pass"}', "hunter2pass"],
  ["a list of settings, the other way round", '{"value":"hunter2pass","name":"DB_PASSWORD"}', "hunter2pass"],
  ["a field", '{"clientSecret":"abc 123 def"}', "abc 123 def"],
  ["a field inside a text", '"{\\"api_key\\":\\"hunter2pass\\"}"', "hunter2pass"],
  ["a field with a short password", '{"password":"cat7"}', "cat7"],
  ["a line in a settings file", "  password: hunter2pass", "hunter2pass"],
  ["a sentence", "The password is hunter2pass.", "hunter2pass"],
  ["a sign-in code", "Your verification code is 482913. It works for 10 minutes.", "482913"],
  ["a sign-in code in two parts", "Login code: 482 913", "482 913"],
];

/** What an agent needs for its work. */
const ORDINARY = [
  "Order 1042 from Harbor Bakery: 12 loaves at $4.50, paid on 2026-03-04.",
  "Reset your password in the settings. The password must have 12 characters.",
  "Password: required", "Password: optional.", "The token is expired, so sign in again.", "Your password was changed yesterday.",
  "The secret of good bread is time.", "Secret: patience and flour", "Ask the secretary, Ada Example.",
  "We used 48213 tokens of 100000.", '{"tokens":1200,"max_tokens":4000}', '{"input_tokens":120000,"output_tokens":350000}',
  '{"next_page_token":"CAUQAAabc123def456ghi789"}', '{"nextPageToken":"CAUQAAabc123def456ghi789","pageToken":"abcdef123456"}', "?pageToken=CAUQAAabc123def456",
  "The sync_token: CPDAlvWDx70CEPDAlvWDx70CGAU= continues the list.",
  "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c", "commit 4812f9f15e9d23195edb73736e6b390ced2de090", "sha256 " + hex,
  "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0", "https://www.notion.so/Orders-0f1e2d3c4b5a69788796a5b4c3d2e1f0",
  "https://docs.example/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefg/edit", "appA1b2C3d4E5f6G7", "recA1b2C3d4E5f6G7 tblA1b2C3d4E5f6G7",
  "anna@bakery.example, +1 555 010 9999, 12 Pier Road", "https://shop.example:8443/orders?id=42&sort=new", "http://localhost:8787/#/work/12",
  "Meeting at 10:30: bring the key figures and the key to the storeroom.", "Keywords: bread, sourdough, rolls", "The key point: prices went up 4%.",
  "Basic bread, 500 g", "Bearer of good news", "Cookie dough: 2 kg", "Cookies: chocolate chip, oatmeal", "pin: 4 pieces, session 3 at noon",
  "The promo code is SPRING20", "Postal code: 02110", "Error code: 500", "Access code of conduct", "Zip code 02110-1234", "risk-management-and-insurance-overview", "task-list-for-the-week-of-monday",
  "**Key:** green means done", "PIN is required at the door", "Token ring networks are old", '{"name":"Total","value":"1200.50"}', '{"name":"Status","value":"Waiting for the mill"}',
  "Credentials: ask the office", "password: ********", '{"has_password":true,"password":null,"token":""}', '{"api_key_required":"yes, for the shop"}',
];

describe("what looks like a key or password", () => {
  test(`${SECRETS.length} kinds are hidden, and nothing around them`, () => {
    assert.ok(SECRETS.length >= 30);
    for (const [what, text, gone] of SECRETS) {
      const found = findSecrets(text);
      assert.ok(!found.text.includes(gone), `${what}: ${found.text}`);
      assert.ok(found.text.includes(HIDDEN), what);
      assert.ok(Object.values(found.hidden).reduce((a, b) => a + b, 0) >= 1, `${what} is counted`);
      assert.ok(!JSON.stringify(found.hidden).includes(gone.slice(0, 6)), `${what}: the count names only the kind`);
      assert.equal(hideSecrets(found.text), found.text, `${what}: a second time changes nothing`);
      const around = findSecrets(`Order 12 is ready. ${text}\nThe mill opens at 9.`).text;
      assert.ok(around.startsWith("Order 12 is ready.") && !around.includes(gone), `${what}: ${around}`);
      if (!/cut off/.test(what)) assert.ok(around.endsWith("The mill opens at 9."), `${what}: ${around}`);
    }
  });

  test(`${ORDINARY.length} ordinary texts stay as they are`, () => {
    assert.deepEqual(ORDINARY.map((t) => findSecrets(t).text).filter((t, i) => t !== ORDINARY[i]), []);
    assert.deepEqual(ORDINARY.flatMap((t) => Object.keys(findSecrets(t).hidden)), []);
  });

  test("what stands around a hidden one can still be read", () => {
    assert.equal(hideSecrets("postgresql://anna:hunter2@db.example/shop"), "postgresql://anna:(hidden)@db.example/shop");
    assert.equal(hideSecrets('{"name":"API_TOKEN","value":"hunter2pass","id":7}'), '{"name":"API_TOKEN","value":"(hidden)","id":7}');
    assert.deepEqual(JSON.parse(hideSecrets('{"password":"hunter2pass","order":12}')), { password: HIDDEN, order: 12 });
    assert.equal(hideSecrets("The password is hunter2pass."), "The password is (hidden)");
  });

  test("how many of which kind is counted, also of one that is known by heart", () => {
    const { text, hidden } = findSecrets("a made-up-own-key b made-up-own-key password=hunter2pass", ["made-up-own-key"]);
    assert.deepEqual([text, hidden], ["a (hidden) b (hidden) password=(hidden)", { "a key": 2, "a password": 1 }]);
  });

  test("inside a value, and by the name of its field", () => {
    assert.deepEqual(hideSecretsIn({ a: ["password=hunter2pass", 3], b: { c: "bread" } }), { a: ["password=(hidden)", 3], b: { c: "bread" } });
    assert.ok(holdsSecret({ clientSecret: "abcdef" }) && holdsSecret({ DB_PASSWORD: "abcdef" }) && holdsSecret({ x: "postgresql://a:bcd@e.example" }));
    assert.ok(!holdsSecret({ pageToken: "abcdef123" }) && !holdsSecret({ next_page_token: "abcdef123" }));
  });

  test("a long text doesn't take long, whatever is in it", () => {
    const started = performance.now();
    for (const part of ["a_", "password", "token: ", '{"name":"', "x-", "://a:", "sk-", "a.b-c_"]) findSecrets(part.repeat(Math.ceil(200_000 / part.length)));
    assert.ok(performance.now() - started < 8_000, `${Math.round(performance.now() - started)} ms`);
  });
});
