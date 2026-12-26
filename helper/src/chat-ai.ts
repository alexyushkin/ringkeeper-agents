// OpenRouter and the vendors with the user's key, and Ollama on this computer. A key is kept here and goes to its own
// vendor only.
import { readFileSync } from "node:fs";
import { request as plain } from "node:http";
import { request as locked } from "node:https";
import { join } from "node:path";
import { OLLAMA, OPENROUTER, OPENROUTER_URL, chat, chosenOnly, effortFor, fits, installed, look } from "../../home/src/shared/chat.ts";
import type { ChatTool, Send, Service } from "../../home/src/shared/chat.ts";
import { filesOf, stepName } from "./ai.ts";
import type { Ai, Answer } from "./ai.ts";
import { isEffort, isModel } from "../../home/src/shared/models.ts";
import type { Effort } from "../../home/src/shared/models.ts";
import { question, shapeFor } from "../../home/src/shared/question.ts";
import { isCounted, vendorModel, vendorOf } from "../../home/src/shared/vendors.ts";
import { purse, spentBy } from "./purse.ts";
import { noteUse } from "./real-ai.ts";
import type { Offer } from "./tools.ts";

/** What the user chose for one of them on this computer. */
export interface Chosen {
  model: string;
  key?: string;
  context?: number;
}

const MOST = 20_000_000;
const MINUTES = 20;

/** A local model can think for longer than fetch waits. This one waits until the signal says stop, and follows no
 * other address, so a key never goes anywhere else. */
export const send: Send = (url, { method, headers, body }, signal) => new Promise((done, no) => {
  const req = (url.startsWith("https:") ? locked : plain)(url, { method, headers: { ...headers, ...(body === undefined ? {} : { "Content-Length": String(Buffer.byteLength(body)) }) }, signal }, (res) => {
    let text = "";
    res.setEncoding("utf8").on("data", (d: string) => {
      if ((text += d).length > MOST) req.destroy(new Error("Too much."));
    });
    res.on("error", no).on("end", () => {
      const header = (n: string) => String(res.headers[n] ?? "") || null;
      done({ status: res.statusCode ?? 0, header, text });
    });
    // Cut off in the middle.
    res.on("close", () => no(new Error("No whole answer.")));
  });
  req.on("error", no).end(body);
});

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** Ollama's own setting for another port. Another computer isn't a local model, so that is never used. */
function ollamaUrl(set = process.env.OLLAMA_HOST ?? ""): string {
  const port = /^(?:https?:\/\/)?[^/]*?:(\d{1,5})\/?$/.exec(set)?.[1] ?? "11434";
  return `http://127.0.0.1:${port}`;
}
/** Tests use made-up services on this computer. Nowhere else can be set, because the key would go there. */
const testUrl = (name: string, real: string) => { const set = process.env[name] ?? ""; return LOCAL.test(set) ? set : real; };

export const serviceOf = (name: string, c: Chosen): Service => (name === OPENROUTER
  ? { name: OPENROUTER, url: testUrl("RINGKEEPER_AGENTS_TEST_OPENROUTER", OPENROUTER_URL), model: c.model, key: c.key ?? "" }
  : vendorOf(name) ? { name, url: testUrl("RINGKEEPER_AGENTS_TEST_VENDORS", vendorOf(name)!.url), model: c.model || vendorOf(name)!.models[0].id, key: c.key ?? "" }
  : { name: OLLAMA, url: ollamaUrl(), model: c.model, ...(c.context ? { context: c.context } : {}) });

/** The step's tools, reached the same way as by the other AIs' programs, so the same limits hold. */
async function reach(offer: Offer, signal: AbortSignal): Promise<{ tools: ChatTool[]; use(name: string, input: unknown): Promise<string> }> {
  const call = async (method: string, params: object) => {
    const r = await send(offer.url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${offer.key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, signal);
    return (JSON.parse(r.text) as { result: any }).result;
  };
  const { tools } = await call("tools/list", {});
  return {
    tools: tools.map((t: { name: string; description: string; inputSchema: object }) => ({ name: t.name, about: t.description, input: t.inputSchema })),
    use: async (name, input) => {
      try {
        return String((await call("tools/call", { name, arguments: input })).content[0].text);
      } catch {
        return "It didn't work this time.";
      }
    },
  };
}

export function chatAi(standard: Service, settings: string): Ai {
  /** The chosen models that were looked at and are right for a team. */
  const good = new Set<string>();
  /** How hard each model can be told to think, by the model and what was wanted. */
  const efforts = new Map<string, Effort | "">();
  const vendor = vendorOf(standard.name), counted = isCounted(standard.name);
  const noLimit = { status: "trouble", what: "unsafe", detail: `${standard.name} has no spending limit on this computer, or what it spent so far can't be read. Choose its limit again.` } as const;
  return {
    name: standard.name,
    ...(standard.name === OLLAMA ? { models: async () => (await installed(standard, send, AbortSignal.timeout(30_000))).filter(isModel).map((id) => ({ id, name: id })) } : {}),
    ...(vendor ? { models: async () => vendor.models.map(({ id, name }) => ({ id, name })) } : {}),
    async ready() {
      if (counted && !spentBy(settings, standard.name)) return noLimit;
      const wrong = await look(standard, send, AbortSignal.timeout(30_000));
      return wrong?.status === "trouble" ? wrong : null;
    },
    async ask(brief, folder, asked, offer, model = "", wanted) {
      if (model && !isModel(model)) return { status: "failed", what: "model", message: "That isn't the name of a model." };
      const s = { ...standard, ...(model ? { model } : {}) };
      const signal = AbortSignal.any([asked, AbortSignal.timeout(MINUTES * 60_000)]);
      // A vendor says with its answer what is wrong.
      const wrong = vendor ? null : await look(s, send, signal);
      if (wrong) return model ? chosenOnly(wrong) : wrong;
      // The standard one was looked at when it was chosen on this computer.
      const not = vendor || (model && !good.has(model)) ? await fits(s, send, signal) : "";
      if (not) return model ? { status: "failed", what: "model", message: not } : { status: "trouble", what: "unsafe", detail: not };
      if (model) good.add(model);
      if (counted) s.counted = { price: vendorModel(s.name, s.model)!.price, purse: purse(settings, s.name) };
      if (isEffort(wanted)) {
        const key = `${wanted} ${s.model}`;
        if (!efforts.has(key)) efforts.set(key, await effortFor(s, wanted, send, signal));
        const effort = efforts.get(key);
        if (effort) s.effort = effort;
      }
      const { name, shape } = shapeFor(brief);
      const { tools, use } = offer ? await reach(offer, signal) : { tools: [], use: async () => "" };
      const pictures = filesOf(brief).map((name) => ({ name, data: readFileSync(join(folder, name)).toString("base64") }));
      let took: Answer["took"] = {};
      const end = await chat(s, { text: question(brief), pictures, answer: { name, shape }, google: !!brief.google, paint: !!brief.picture, tools, use }, send, signal, (u) => void (took = noteUse(settings, `${s.name} ${s.model}`, brief.kind === "member" ? `result-${brief.n}` : stepName(brief), u)));
      return { ...(end.status === "ok" ? { status: "ok", value: end.value, ...(end.picture ? { picture: Buffer.from(end.picture, "base64") } : {}), model: s.model, ...(s.effort ? { effort: s.effort } : {}) } : model ? chosenOnly(end) : end) as Answer, took };
    },
  };
}
