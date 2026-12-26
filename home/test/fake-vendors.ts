// Stands in for OpenAI, Gemini, Grok, Groq, Mistral and MiniMax in tests, on this computer, by what their own pages say on December 25, 2026. It refuses
// what those pages don't name. It says nothing about how the real ones answer.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { answerFor } from "./fake-services.ts";

type Json = Record<string, any>;
export const VENDOR_KEY = `made-up-key-${"cd34".repeat(8)}`;
/** base: what MiniMax says inside an answer that looks all right. */
export type VendorDoes = { calls: { name: string; input: unknown }[] } | { text: string; cut?: true } | { code: number; after?: string; why?: string } | { base: number } | "hang up";

const BOTH = ["model", "messages", "stream", "reasoning_effort", "tools"];

export class FakeVendors {
  url = "";
  readonly asked: { path: string; key: string | undefined; body: Json }[] = [];
  usage: Json | null = { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1500, prompt_tokens_details: { cached_tokens: 400 } };
  /** What Grok says an answer cost, in its own unit. */
  ticks: number | null = null;
  does: (body: Json, nth: number) => VendorDoes = (body) => ({ text: JSON.stringify(answerFor(body)) });
  private readonly server = createServer(async (req, res) => {
    let text = "";
    for await (const part of req.setEncoding("utf8")) text += part;
    const body = (text ? JSON.parse(text) : {}) as Json;
    this.asked.push({ path: req.url!, key: req.headers.authorization, body });
    const end = (code: number, v: unknown, more = {}) => res.writeHead(code, { "Content-Type": "application/json", ...more }).end(JSON.stringify(v));
    const model = String(body.model ?? "gemini"), gemini = model.startsWith("gemini"), openai = model.startsWith("gpt"), grok = model.startsWith("grok"), groq = model.startsWith("openai/"), mistral = model.startsWith("mistral");
    // Gemini says that a key is wrong with a 400.
    if (req.headers.authorization !== `Bearer ${VENDOR_KEY}`) return end(400, [{ error: { code: 400, message: `API key not valid: ${req.headers.authorization}` } }]);
    if (req.url === "/models") return end(200, { object: "list", data: [] });
    if (req.url !== "/chat/completions") return end(404, {});
    const odd = Object.keys(body).find((k) => ![...BOTH, mistral ? "max_tokens" : "max_completion_tokens", ...(gemini || openai ? ["tool_choice", "response_format"] : []), ...(groq && !body.tools ? ["response_format"] : []), ...(openai ? ["store"] : [])].includes(k));
    if (odd) return end(400, { error: { message: `Unknown: ${odd}` } });
    if (model === "gpt-6-luna" && body.tools && body.reasoning_effort !== "none") return end(400, { error: { message: "No tools while it thinks." } });
    if (groq && (body.messages as Json[]).some((m) => Array.isArray(m.content) || "reasoning" in m)) return end(400, { error: { message: "Only words, and nothing it doesn't name." } });
    // Gemini, Mistral and MiniMax want their own thinking back with a tool's answer.
    const lost = !openai && !grok && !groq && (body.messages as Json[]).some((m) => m.tool_calls && !(mistral ? m.content?.[0]?.type === "thinking" : gemini ? m.tool_calls[0].extra_content?.google?.thought_signature : m.reasoning_content));
    if (lost) return end(400, { error: { message: "The thinking is missing." } });
    const did = this.does(body, this.questions.length);
    if (did === "hang up") return void res.destroy();
    if ("code" in did) return end(did.code, mistral ? { object: "error", message: `Said with ${VENDOR_KEY}`, type: "made_up", code: did.why } : { error: { message: `Said with ${VENDOR_KEY}`, ...(did.why ? { code: did.why } : {}) } }, did.after ? { "Retry-After": did.after } : {});
    if ("base" in did) return end(200, { choices: null, base_resp: { status_code: did.base, status_msg: `Said with ${VENDOR_KEY}` } });
    const calls = "calls" in did ? did.calls : [];
    end(200, {
      choices: [{ finish_reason: "cut" in did ? "length" : calls.length ? "tool_calls" : "stop", message: {
        role: "assistant", content: mistral ? [{ type: "thinking", thinking: [{ type: "text", text: "Thinking" }] }, ...("text" in did ? [{ type: "text", text: did.text }] : [])] : "text" in did ? did.text : "",
        ...(groq ? { reasoning: "Thinking" } : gemini || openai || grok || mistral ? {} : { reasoning_content: "Thinking" }),
        ...(calls.length ? { tool_calls: calls.map((c, i) => ({ id: `call_${this.asked.length}_${i}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input) }, ...(gemini ? { extra_content: { google: { thought_signature: "made-up" } } } : {}) })) } : {}),
      } }],
      ...(this.usage ? { usage: { ...this.usage, ...(grok && this.ticks !== null ? { cost_in_usd_ticks: this.ticks } : {}) } } : {}), ...(gemini || openai || grok || groq || mistral ? {} : { base_resp: { status_code: 0, status_msg: "" } }),
    });
  });

  get questions(): Json[] {
    return this.asked.filter((a) => a.path === "/chat/completions").map((a) => a.body);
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
