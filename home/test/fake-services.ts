// Stands in for OpenRouter and Ollama in tests, on this computer. It takes and gives the shapes their documentation
// describes, and refuses what isn't in it. It says nothing about how well a real model works.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type Json = Record<string, any>;
export const KEY = `sk-or-v1-${"ab12".repeat(16)}`;
export interface Asked {
  path: string;
  key: string | undefined;
  body: Json;
}
/** What the model does with a question. A number is the service's own refusal with that code. */
export type Does = { calls: { name: string; input: unknown }[] } | { text: string; cut?: true } | { code: number; error?: Json; after?: string; inside?: true } | "hang up" | "wait";

const PARTS = {
  openrouter: ["model", "messages", "stream", "max_completion_tokens", "tools", "tool_choice", "response_format", "provider", "reasoning"],
  ollama: ["model", "messages", "stream", "options", "tools", "format", "think"],
};

export class FakeServices {
  url = "";
  readonly asked: Asked[] = [];
  /** null: the key has none. */
  limit: number | null = 10;
  left = 5;
  /** Leaves out what a question took. */
  silent = false;
  models: Json[] = [
    { id: "made-up/writer", supported_parameters: ["tools", "structured_outputs"], context_length: 200_000 },
    { id: "made-up/other", supported_parameters: ["tools", "structured_outputs"], context_length: 200_000 },
    { id: "made-up/thinks", supported_parameters: ["tools", "structured_outputs"], context_length: 200_000, reasoning: { supported_efforts: null } },
    { id: "made-up/thinks-little", supported_parameters: ["tools", "structured_outputs"], context_length: 200_000, reasoning: { supported_efforts: ["low", "medium"] } },
    { id: "made-up/thinks-its-way", supported_parameters: ["tools", "structured_outputs"], context_length: 200_000, reasoning: { default_enabled: true } },
    { id: "made-up/plain", supported_parameters: ["max_tokens"], context_length: 200_000 },
    { id: "made-up/short", supported_parameters: ["tools", "structured_outputs"], context_length: 8_000 },
  ];
  /** What the painting model gives back: a picture in base64, or a refusal with that code. */
  draws: (body: Json) => string | number = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(600_000, 7)]).toString("base64");
  local: Json[] = [{ name: "made-up:latest", model: "made-up:latest", size: 1 }, { name: "far:cloud", model: "far:cloud" }, { name: "hidden:1", model: "hidden:1", remote_host: "https://ollama.com" }, { name: "simple:latest", model: "simple:latest" }, { name: "other:latest", model: "other:latest" }];
  does: (body: Json, nth: number) => Does = (body) => ({ text: JSON.stringify(answerFor(body)) });
  private readonly server = createServer(async (req, res) => {
    let text = "";
    for await (const part of req.setEncoding("utf8")) text += part;
    const body = (text ? JSON.parse(text) : {}) as Json;
    this.asked.push({ path: req.url!, key: req.headers.authorization, body });
    const end = (code: number, v: Json, more = {}) => res.writeHead(code, { "Content-Type": "application/json", ...more }).end(JSON.stringify(v));
    const router = !req.url!.startsWith("/api/");
    if (router && req.headers.authorization !== `Bearer ${KEY}`) return end(401, { error: { code: 401, message: `No user for ${req.headers.authorization}` } });
    if (req.url === "/key") return end(200, { data: { label: "made up", limit: this.limit, limit_remaining: this.limit === null ? null : this.left } });
    if (req.url === "/models") return end(200, { data: this.models });
    if (req.url === "/api/tags") return end(200, { models: this.local });
    if (req.url === "/api/show") return end(200, { capabilities: body.model.startsWith("simple") ? ["completion"] : ["completion", "tools"], ...(body.model.startsWith("thinks") ? { thinking: { values: ["low", "medium", "high"], default: "medium" } } : {}) });
    if (req.url === "/images") {
      const odd = Object.keys(body).find((k) => !["model", "prompt", "aspect_ratio", "response_format", "input_references", "provider"].includes(k)) ?? (body.model === "krea/krea-2-medium" ? "" : "model");
      const got = odd ? 400 : this.draws(body);
      return typeof got === "number" ? end(got, { error: { code: got, message: `Said with ${KEY}` } }) : end(200, { created: 1, data: [{ b64_json: got, media_type: "image/png" }], ...(this.silent ? {} : { usage: { cost: 0.03 } }) });
    }
    if (req.url !== "/chat/completions" && req.url !== "/api/chat") return end(404, { error: "not here" });
    const problem = this.problemWith(router ? "openrouter" : "ollama", body);
    if (problem) return end(400, router ? { error: { code: 400, message: problem } } : { error: problem });
    const did = this.does(body, this.questions.length);
    if (did === "wait") return;
    if (did === "hang up") return void res.destroy();
    if ("code" in did) return end(did.inside ? 200 : did.code, router ? { error: { code: did.code, message: `Said with ${KEY}`, ...did.error } } : { error: "said" }, did.after ? { "Retry-After": did.after } : {});
    const calls = "calls" in did ? did.calls : [], content = "text" in did ? did.text : "", cut = "cut" in did;
    if (router) {
      const id = (i: number) => `call_${this.asked.length}_${i}`;
      return end(200, {
        choices: [{ finish_reason: cut ? "length" : calls.length ? "tool_calls" : "stop", message: { role: "assistant", content, ...(calls.length ? { reasoning_details: [{ made: "up" }], tool_calls: calls.map((c, i) => ({ id: id(i), type: "function", function: { name: c.name, arguments: typeof c.input === "string" ? c.input : JSON.stringify(c.input) } })) } : {}) } }],
        ...(this.silent ? {} : { usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 10 }, cost: 0.25 } }),
      });
    }
    end(200, { message: { role: "assistant", content, ...(calls.length ? { tool_calls: calls.map((c) => ({ function: { name: c.name, arguments: c.input } })) } : {}) }, done: true, done_reason: cut ? "length" : "stop", prompt_eval_count: 100, eval_count: 20 });
  });

  get drawn(): Json[] {
    return this.asked.filter((a) => a.path === "/images").map((a) => a.body);
  }

  get questions(): Json[] {
    return this.asked.filter((a) => /chat/.test(a.path)).map((a) => a.body);
  }

  private problemWith(which: keyof typeof PARTS, b: Json): string {
    const odd = Object.keys(b).find((k) => !PARTS[which].includes(k));
    if (odd) return `Unknown: ${odd}`;
    if (b.stream !== false) return "This one only answers whole.";
    const waiting = new Set<string>();
    for (const m of b.messages as Json[]) {
      if (m.role === "tool") {
        const by = which === "openrouter" ? m.tool_call_id : m.tool_name;
        if (!waiting.delete(by) || typeof m.content !== "string") return "An answer nobody asked for.";
      } else if (waiting.size) return "A tool's answer is missing.";
      for (const c of m.tool_calls ?? []) waiting.add(which === "openrouter" ? c.id : c.function.name);
    }
    if (waiting.size) return "A tool's answer is missing.";
    if (which === "openrouter" && (b.messages as Json[]).some((m) => m.role === "tool") && !b.tools) return "The tools have to be listed.";
    return "";
  }

  async open(): Promise<this> {
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  close(): void {
    this.server.close();
    this.server.closeAllConnections();
  }
}

const textOf = (body: Json): string => {
  const c = body.messages[0].content as string | { type: string; text?: string }[];
  return typeof c === "string" ? c : (c.find((p) => p.type === "text")?.text ?? "");
};

/** As answerFor, but the lead's job is a picture, and its member has it made. */
export const paints = (body: Json): Does => {
  const text = textOf(body), last = (body.messages as Json[]).at(-1)!;
  if (text.includes("This result is a picture.") && last.role === "user" && body.messages.length === 1) return { calls: [{ name: "make_picture", input: { description: "A loaf on a sign", shape: "3:2" } }] };
  const value = answerFor(body);
  if (value.do === "give_work") value.jobs = [{ ...value.jobs[0], title: "The sign", items: 1, picture: true }];
  return { text: JSON.stringify(value) };
};

/** An answer in the right shape for whatever step is asked. */
export function answerFor(body: Json): Json {
  const text = textOf(body);
  if (text.startsWith("You lead")) {
    return text.includes('"results": []')
      ? { do: "give_work", jobs: [{ member: /"name": "([^"]+)"/.exec(text)![1], title: "Find suppliers", instructions: "Made up", items: 3, after: [], reads: [] }], text: "" }
      : { do: "answer", jobs: [], text: "Here are the made-up results." };
  }
  if (text.includes('Say about every result: "n" is its number')) {
    return { verdicts: [...new Set([...text.split("Say about every result")[1].matchAll(/^\s*"n": (\d+)/gm)].map((m) => Number(m[1])))].map((k) => ({ n: k, ok: true, notes: "" })) };
  }
  const n = text.includes("The job needs one result:") ? "1" : /Do only result (\d+) now/.exec(text)?.[1];
  return { title: `Result ${n}`, text: "Made up", points: [{ text: "A guess", basis: "assumed", source: null }], sources: [], decisions: [], questions: [], notes: [] };
}
