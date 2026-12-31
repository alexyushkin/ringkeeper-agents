// An AI that is asked directly, without a program of its own: OpenRouter or a vendor with the user's key, or
// Ollama on the same computer. The helper and the home both use this, so it needs nothing from either: whoever uses it says how to send.
// Checked on December 25, 2026 against https://openrouter.ai/docs (chat completions, tool calling, structured outputs,
// provider routing, errors, limits) and https://docs.ollama.com (api/chat, api/tags, context-length, cloud).
import { MISTRAL, upTo } from "./models.ts";
import type { Effort } from "./models.ts";
import { costOf, mostFor } from "./spend.ts";
import type { Price, Purse } from "./spend.ts";
import type { Trouble } from "./trouble.ts";
import { MAX_MADE, UNUSABLE, pictureKind } from "./types.ts";
import { vendorModel, vendorOf } from "./vendors.ts";

export const OPENROUTER = "OpenRouter";
export const OLLAMA = "Ollama";
export const OPENROUTER_URL = "https://openrouter.ai/api/v1";
/** What makes the pictures there: https://openrouter.ai/docs/features/multimodal/image-generation. Checked on December 25, 2026:
 * 3 cents for one, and its only provider keeps nothing (https://openrouter.ai/api/v1/endpoints/zdr). */
const PICTURE_MODEL = "krea/krea-2-medium";
const PICTURE_SHAPES = ["1:1", "4:3", "3:2", "16:9", "2.35:1", "4:5", "3:4", "2:3", "9:16"];
/** The second one is for when the first didn't work out. */
const MOST_PICTURES = 2;
/** What Ollama advises for work with tools. OpenRouter shortens long questions by itself for models with very little. */
export const CONTEXT = 64_000;
/** The longest answer, thinking included. It is also what one question can cost at most, apart from what goes in. */
const MOST_OUT = 16_000;
/** How often the AI may use its tools before it has to finish. */
const ROUNDS = 30;
const BUSY = 5 * 60_000;

export interface Got {
  status: number;
  /** In small letters. */
  header(name: string): string | null;
  text: string;
}
/** Sends one request and doesn't follow it anywhere else. No clear answer: it throws. */
export type Send = (url: string, how: { method: "GET" | "POST"; headers: Record<string, string>; body?: string }, signal: AbortSignal) => Promise<Got>;

export interface Service {
  /** OpenRouter, Ollama, or one from vendors.ts. */
  name: string;
  url: string;
  model: string;
  /** All but Ollama need one. */
  key?: string;
  /** Only for Ollama: how much it keeps in mind at once. */
  context?: number;
  /** How hard it thinks, only if the model knows this word. */
  effort?: Effort;
  /** For a key whose vendor can't set a limit: what the model costs, and who counts. */
  counted?: { price: Price; purse: Purse };
}

export interface ChatTool {
  name: string;
  about: string;
  input: object;
}

export interface ChatQuestion {
  text: string;
  /** Pictures as base64 JPEG, with the names the text uses. */
  pictures: { name: string; data: string }[];
  answer: { name: string; shape: object };
  tools: ChatTool[];
  /** The answer goes with a picture that the AI has made here. */
  paint?: boolean;
  /** It holds something from Google, so nobody on the way may keep it. */
  google?: boolean;
  /** Whether it has to finish now, without its tools. */
  enough?(): boolean;
  /** Does what a tool does, and gives back what the AI may see. It never throws for something the AI did wrong. */
  use(name: string, input: unknown): Promise<string>;
}

/** What the questions took. undefined: the service didn't say, so it isn't known. */
export interface Used {
  input?: number;
  cached?: number;
  output?: number;
  /** In US dollars. */
  cost?: number;
}

export type ChatEnd =
  | { status: "ok"; value: unknown; /** What was made, in base64. */ picture?: string }
  /** down: the service doesn't answer. Nothing is used up. */
  | { status: "limit"; until?: number; message: string; what?: "down" }
  | { status: "trouble"; what: Trouble; detail?: string; /** Only this model can't be used. */ model?: true }
  /** model: the chosen model can't be used here. */
  | { status: "failed"; message: string; what?: "model" };

/** Everything but an answer. */
export type ChatNo = Exclude<ChatEnd, { status: "ok" }>;

type Json = Record<string, any>;
type Call = { id?: string; name: string; input: unknown };
type Turn = { message: Json; text: string; calls: Call[]; cut: boolean; used: Used };
class Ended extends Error {
  readonly end: ChatNo;
  /** The service said no before it did anything, so nothing was charged. */
  readonly free: boolean;
  constructor(end: ChatNo, free = false) {
    super(end.status);
    this.end = end;
    this.free = free;
  }
}
const failed = (message: string) => new Ended({ status: "failed", message });
const unsafe = (detail: string): ChatNo => ({ status: "trouble", what: "unsafe", detail });
const notThis = (detail: string, what: Trouble = "unsafe"): ChatNo => ({ status: "trouble", what, detail, model: true });
const object = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const known = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isRouter = (s: Service) => s.name === OPENROUTER;
const isLocal = (s: Service) => s.name === OLLAMA;

/** MiniMax can say no inside an answer that looks all right: https://platform.minimax.io/docs/api-reference/errorcode. */
const SAID_INSIDE: Record<number, number> = { 1004: 401, 2049: 401, 1008: 402, 2053: 402, 1002: 429, 2056: 429, 2062: 429, 2064: 503 };
function saidInside(said: Json | null): number | undefined {
  const code = object(said?.base_resp)?.status_code;
  return typeof code !== "number" || code === 0 ? undefined : (SAID_INSIDE[code] ?? 400);
}
const headers = (s: Service): Record<string, string> => ({ "Content-Type": "application/json", ...(s.key ? { Authorization: `Bearer ${s.key}` } : {}) });

async function ask(s: Service, path: string, body: Json | null, send: Send, signal: AbortSignal): Promise<Json> {
  let got: Got;
  try {
    got = await send(s.url + path, { method: body ? "POST" : "GET", headers: headers(s), ...(body ? { body: JSON.stringify(body) } : {}) }, signal);
  } catch {
    if (signal.aborted) throw failed(`${s.name} took too long.`);
    // Nothing listens there: Ollama isn't running. The others can be back in a moment.
    if (isLocal(s)) throw new Ended({ status: "trouble", what: "missing", detail: "Ollama isn't running on this computer. Open it, or install it from ollama.com." });
    throw new Ended(busy(s));
  }
  const said = object(parsed(got.text));
  const inside = saidInside(said);
  // OpenRouter can answer "all good" and still report an error inside.
  if (got.status >= 200 && got.status < 300 && said && !said.error && !inside) return said;
  const no = inside && got.status < 400 ? { ...got, status: inside } : got;
  // One this app doesn't know may have come after the work, so it isn't taken for free.
  throw new Ended(wrong(s, no, said), no.status >= 400 && no.status < 500 && inside !== 400);
}

const busy = (s: Service, wait = BUSY): ChatNo => ({ status: "limit", what: "down", until: Date.now() + wait, message: `${s.name} doesn't answer right now.` });

/** Goes by the numbers the service documents, never by its words: those can hold parts of the question or the key. */
function wrong(s: Service, got: Got, said: Json | null): ChatNo {
  const error = object(said?.error);
  const inside = typeof error?.code === "number" ? error.code : undefined;
  const code = got.status >= 200 && got.status < 300 ? (inside ?? 502) : got.status;
  const seconds = Number(got.header("retry-after") ?? NaN);
  const wait = seconds > 0 ? Math.min(seconds * 1000, 24 * 3_600_000) : BUSY;
  if (vendorOf(s.name)) {
    if (code === 401 || code === 403) return { status: "trouble", what: "key_refused" };
    // OpenAI says with a 429 too that the money is gone: https://developers.openai.com/api/docs/guides/error-codes and .../spend-limits.
    // Groq says it with a 400: https://console.groq.com/docs/spend-limits. Mistral's 402 can also mean the limit there.
    const is = (...words: string[]) => words.some((x) => [error?.code, error?.type, said?.code, said?.type].includes(x));
    const spent = (code === 429 && is("credit_balance_exhausted", "insufficient_quota", "organization_spend_limit_exceeded", "project_spend_limit_exceeded", "api_key_spend_limit_exceeded"))
      || (code === 400 && is("blocked_api_access")) || (code === 402 && s.name === MISTRAL);
    if (code === 402 || spent) return { status: "limit", message: `The key for ${s.name} has no credit left${spent ? ", or it reached the limit you set there" : ""}.` };
    if (code === 429) return { status: "limit", until: Date.now() + wait, message: `${s.name} takes no more questions from this key for now.` };
    if ([408, 500, 502, 503, 504, 524, 529].includes(code)) return busy(s, wait);
    // Mistral says that with a 400: https://docs.mistral.ai/resources/error-glossary.
    if (code === 404 || (code === 400 && is("1500", "invalid_model"))) return notThis(`${s.name} doesn't have the model ${s.model}. Choose another model.`);
    return { status: "failed", message: `${s.name} didn't take the question.` };
  }
  if (isLocal(s)) {
    if (code === 404) return notThis(`Ollama doesn't have the model ${s.model} on this computer. Get it with: ollama pull ${s.model}`, "missing");
    if (code === 401 || code === 402 || code === 403) return notThis("Ollama wants a sign-in for this model, so it doesn't run on this computer. Choose one that does.");
    if (code === 429 || code === 503) return busy(s, wait);
    return { status: "failed", message: "Ollama stopped with an error." };
  }
  if (code === 401) return { status: "trouble", what: "key_refused" };
  // Out of money, or the key's own limit is used up. With a time to wait it is only money held for other questions.
  if (code === 402 || (code === 403 && object(error?.metadata)?.limit_source)) {
    return seconds > 0 ? busy(s, wait) : { status: "limit", message: "The OpenRouter key has used up its spending limit or its credit." };
  }
  if ([408, 429, 500, 502, 503, 504, 524, 529].includes(code)) return busy(s, wait);
  if (code === 404) return notThis(`OpenRouter has nobody for the model ${s.model} who keeps your data out of training, or none who keeps nothing at all, which work from Google needs. Choose another model.`);
  return { status: "failed", message: "OpenRouter didn't take the question." };
}

function callsIn(message: Json): Call[] {
  return (Array.isArray(message.tool_calls) ? message.tool_calls : []).map((c: Json) => {
    const f = object(c?.function) ?? {};
    return { ...(typeof c?.id === "string" ? { id: c.id } : {}), name: String(f.name ?? ""), input: typeof f.arguments === "string" ? parsed(f.arguments || "{}") : f.arguments };
  });
}

const toolList = (tools: ChatTool[]) => tools.map((t) => ({ type: "function", function: { name: t.name, description: t.about, parameters: t.input } }));

const shapeOf = (q: ChatQuestion) => ({ type: "json_schema", json_schema: { name: q.answer.name, strict: true, schema: q.answer.shape } });

/** What xAI counts a dollar in: https://docs.x.ai/developers/rest-api-reference/inference/chat-completions. */
const TICKS = 10_000_000_000;

/** Mistral writes its thinking and its answer as a list of pieces: https://docs.mistral.ai/capabilities/reasoning. */
const wordsIn = (content: unknown): string => (typeof content === "string" ? content : Array.isArray(content) ? content.map((c) => (c?.type === "text" && typeof c.text === "string" ? c.text : "")).join("") : "");

/** One question to a vendor. Only what their own pages name is sent. */
async function vendorTurn(s: Service, q: ChatQuestion, messages: Json[], finish: boolean, send: Send, signal: AbortSignal): Promise<Turn> {
  const { shapes, says, most = "max_completion_tokens", forgets } = vendorOf(s.name)!;
  const effort = q.tools.length && vendorModel(s.name, s.model)?.toolsUnthinking ? "none" : s.effort;
  const got = await ask(s, "/chat/completions", {
    model: s.model, messages, stream: false, [most]: MOST_OUT, ...says, ...(effort ? { reasoning_effort: effort } : {}),
    ...(q.tools.length ? { tools: toolList(q.tools), ...(shapes === true ? { tool_choice: finish ? "none" : "auto" } : {}) } : {}),
    ...(finish && (shapes === true || (shapes && !q.tools.length)) ? { response_format: shapeOf(q) } : {}),
  }, send, signal);
  const choice = object(Array.isArray(got.choices) ? got.choices[0] : null), message = object(choice?.message);
  if (!message) throw failed(`${s.name}'s answer wasn't complete.`);
  const u = object(got.usage) ?? {}, input = known(u.prompt_tokens), all = known(u.total_tokens), out = known(u.completion_tokens), ticks = known(u.cost_in_usd_ticks);
  return {
    // Whole, as it came: most want what they were thinking back when their tools have answered.
    message: { ...(forgets ? { content: message.content ?? "", ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}) } : message), role: "assistant" },
    text: wordsIn(message.content), calls: finish ? [] : callsIn(message), cut: choice!.finish_reason === "length",
    // Neither page says whether the thinking is in the number for what came out. The whole always holds it.
    used: { input, cached: known(object(u.prompt_tokens_details)?.cached_tokens), output: out === undefined ? undefined : Math.max(out, (all ?? 0) - (input ?? 0)), ...(ticks === undefined ? {} : { cost: ticks / TICKS }) },
  };
}

/** One question to the service. `finish`: no tools any more, only the answer in its shape. */
async function turn(s: Service, q: ChatQuestion, messages: Json[], finish: boolean, send: Send, signal: AbortSignal): Promise<Turn> {
  if (vendorOf(s.name)) return vendorTurn(s, q, messages, finish, send, signal);
  if (isRouter(s)) {
    const got = await ask(s, "/chat/completions", {
      model: s.model, messages, stream: false, max_completion_tokens: MOST_OUT, ...(s.effort ? { reasoning: { effort: s.effort } } : {}),
      // Every question of a talk with tools has to list them.
      ...(q.tools.length ? { tools: toolList(q.tools), tool_choice: finish ? "none" : "auto" } : {}),
      ...(finish ? { response_format: shapeOf(q) } : {}),
      // Nobody who keeps the questions or learns from them, and nobody who would leave a part of this out.
      provider: { data_collection: "deny", require_parameters: true, ...(q.google ? { zdr: true } : {}) },
    }, send, signal);
    const choice = object(Array.isArray(got.choices) ? got.choices[0] : null);
    const message = object(choice?.message);
    if (choice?.error || !message) throw new Ended(wrong(s, { status: 200, header: () => null, text: "" }, { error: choice?.error ?? {} }));
    const u = object(got.usage) ?? {};
    const { content = null, tool_calls, reasoning_details } = message;
    return {
      // Some models want their own thinking back with the next question.
      message: { role: "assistant", content, ...(tool_calls?.length ? { tool_calls } : {}), ...(reasoning_details ? { reasoning_details } : {}) },
      text: typeof content === "string" ? content : "", calls: finish ? [] : callsIn(message), cut: choice!.finish_reason === "length",
      used: { input: known(u.prompt_tokens), cached: known(object(u.prompt_tokens_details)?.cached_tokens), output: known(u.completion_tokens), cost: known(u.cost) },
    };
  }
  const context = s.context ?? CONTEXT;
  // Ollama leaves out the beginning of what doesn't fit, without a word. That is where the rules are.
  // In bytes, because a letter of most other alphabets takes more room than an English one.
  const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
  const long = messages.reduce((n, m) => n + size({ ...m, images: undefined }), size(q.tools));
  if (long / 2.5 > context - Math.min(MOST_OUT, context / 4)) throw failed("This step is too long for the local model on this computer.");
  const got = await ask(s, "/api/chat", {
    model: s.model, messages, stream: false, ...(s.effort ? { think: s.effort } : {}), options: { num_ctx: context, num_predict: Math.min(MOST_OUT, Math.floor(context / 4)) },
    // Asked for both at once, a model would have to answer instead of using a tool.
    ...(finish ? { format: q.answer.shape } : q.tools.length ? { tools: toolList(q.tools) } : {}),
  }, send, signal);
  const message = object(got.message);
  if (!message || got.done !== true) throw failed("Ollama's answer wasn't complete.");
  return {
    message, text: typeof message.content === "string" ? message.content : "", calls: finish ? [] : callsIn(message), cut: got.done_reason === "length",
    used: { input: known(got.prompt_eval_count), cached: known(got.prompt_eval_cached_count), output: known(got.eval_count), cost: 0 },
  };
}

/** The answer in a text, if it is one: JSON with everything the shape asks for. */
function answerIn(text: string, shape: object): unknown {
  const plain = /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text)?.[1] ?? text;
  const v = object(parsed(plain));
  // Without a word about it, there is more to do: that alone doesn't cost a good answer.
  const needs = ((shape as { required?: string[] }).required ?? []).filter((k) => k !== "nothing");
  return v && needs.every((k) => Object.hasOwn(v, k)) ? v : undefined;
}

const toolAnswer = (s: Service, c: Call, content: string): Json => (!isLocal(s) ? { role: "tool", tool_call_id: c.id ?? "", content } : { role: "tool", tool_name: c.name, content });

/** Sets aside the most a question can cost, or ends here when the user's limit doesn't allow it. */
function setAside(s: Service, q: ChatQuestion, messages: Json[]): string {
  const { price, purse } = s.counted!;
  // Pictures are counted by themselves: written out, they are far longer than what they count as.
  const body = JSON.stringify([messages, toolList(q.tools), q.answer.shape], (k, v) => (k === "images" || (k === "url" && typeof v === "string" && v.startsWith("data:")) ? undefined : v));
  const held = purse.hold(mostFor(price, new TextEncoder().encode(body).length, q.pictures.length, MOST_OUT + (vendorOf(s.name)?.thinking ?? 0)));
  if (typeof held === "object") return held.name;
  if (held === "lost") throw new Ended(unsafe(`What ${s.name} has spent so far can't be read. Choose its spending limit again.`));
  throw new Ended(held === "wait"
    ? { status: "limit", until: Date.now() + 60_000, message: `Other questions to ${s.name} are still open, and together they could go over your spending limit.` }
    : { status: "limit", message: `One more question could go over the spending limit you chose for ${s.name}.` });
}

/** What an answer counts as: by the price list, or what its own vendor says it cost, if that is more. */
function counts(price: Price, used: Used, said: number | undefined): number | undefined {
  const listed = costOf(price, used);
  return listed === undefined ? said : Math.max(listed, said ?? 0);
}

/** The tool that has a picture made. The model that answers only describes it: another one paints. */
function painting(s: Service, q: ChatQuestion, send: Send, signal: AbortSignal, noted: (u: Used) => void) {
  const from = q.pictures.map((p) => p.name);
  const tool: ChatTool = { name: "make_picture", about: `Makes one picture from a description and keeps it as this result. You don't see it.${from.length ? " It can start from a picture you were given, and change it." : ""}`,
    input: { type: "object", additionalProperties: false, required: ["description", "shape"], properties: {
      description: { type: "string", description: "Everything that has to be seen, the style, and any words in it exactly." },
      shape: { type: "string", enum: PICTURE_SHAPES, description: "Width to height." }, ...(from.length ? { start_from: { type: "string", enum: from, description: "Only to change this picture." } } : {}) } } };
  const made = { picture: undefined as string | undefined };
  let tries = 0;
  const use = async (input: unknown): Promise<string> => {
    const v = object(input) ?? {}, prompt = typeof v.description === "string" ? v.description.trim().slice(0, 8_000) : "";
    if (!prompt) return "Describe the picture first.";
    if (tries >= MOST_PICTURES) return "No more pictures can be made for this result. Give your answer.";
    tries++;
    const start = q.pictures.find((p) => p.name === v.start_from), used: Used = {};
    try {
      const got = await ask(s, "/images", {
        model: PICTURE_MODEL, prompt, aspect_ratio: PICTURE_SHAPES.includes(v.shape) ? v.shape : "1:1", response_format: "b64_json",
        ...(start ? { input_references: [{ type: "image_url", image_url: { url: `data:image/${pictureKind(start.data) ?? "jpeg"};base64,${start.data}` } }] } : {}),
        provider: { data_collection: "deny", zdr: true },
      }, send, signal);
      used.cost = known(object(got.usage)?.cost);
      const data: unknown = object(Array.isArray(got.data) ? got.data[0] : null)?.b64_json;
      if (typeof data !== "string" || !pictureKind(data) || data.length > (MAX_MADE / 3) * 4) return "The picture couldn't be used. Try once more with a simpler description, or say in your answer that it didn't work.";
      made.picture = data;
      return "The picture is made and is kept as this result. You haven't seen it, so describe what you asked for.";
    } catch (e) {
      if (!(e instanceof Ended) || signal.aborted) throw e;
      if (e.free) used.cost = 0;
      // What is wrong with the painting model says nothing about the one that answers.
      if (e.end.status === "trouble" && e.end.model) throw new Ended(busy(s));
      if (e.end.status !== "failed") throw e;
      return "This picture wasn't made. Describe it in another way, or say in your answer that it didn't work.";
    } finally {
      noted(used);
    }
  };
  return { tool, made, use };
}

/** Asks, lets the AI use its tools, and gives back its answer in the shape. `noted` hears what every question took. */
export async function chat(s: Service, asks: ChatQuestion, send: Send, signal: AbortSignal, noted: (u: Used) => void = () => {}): Promise<ChatEnd> {
  const paints = asks.paint && isRouter(s) ? painting(s, asks, send, signal, noted) : null;
  const q = paints ? { ...asks, tools: [...asks.tools, paints.tool], use: (name: string, input: unknown) => (name === paints.tool.name ? paints.use(input) : asks.use(name, input)) } : asks;
  const done = (value: unknown): ChatEnd => ({ status: "ok", value, ...(paints?.made.picture ? { picture: paints.made.picture } : {}) });
  if (q.pictures.length && vendorModel(s.name, s.model)?.blind) return { status: "failed", what: "model", message: `The models of ${s.name} can't look at pictures. Choose another AI for this, or add a backup.` };
  const total: Used = { input: 0, cached: 0, output: 0, cost: 0 };
  let asked = 0;
  const one = async (messages: Json[], finish: boolean): Promise<Turn> => {
    const held = s.counted ? setAside(s, q, messages) : "";
    // A question that got no answer may still have been charged.
    let used: Used = {};
    asked++;
    try {
      const t = await turn(s, q, messages, finish, send, signal);
      used = s.counted ? { ...t.used, cost: counts(s.counted.price, t.used, vendorOf(s.name) ? t.used.cost : undefined) } : t.used;
      if (t.cut) throw failed(`${UNUSABLE}${s.name}'s answer was too long and got cut off.`);
      return t;
    } catch (e) {
      if (s.counted && e instanceof Ended && e.free) used = { input: 0, cached: 0, output: 0, cost: 0 };
      throw e;
    } finally {
      s.counted?.purse.settle(held, used.cost);
      for (const k of ["input", "cached", "output", "cost"] as const) total[k] = total[k] === undefined || used[k] === undefined ? undefined : total[k]! + used[k]!;
    }
  };
  try {
    const text = `${q.text}${q.pictures.length ? `\n\nThe pictures are attached, in this order: ${q.pictures.map((p) => p.name).join(", ")}.` : ""}\n\nYour answer is one JSON object of this shape, and nothing else:\n${JSON.stringify(q.answer.shape)}`;
    const messages: Json[] = [!isLocal(s)
      ? { role: "user", content: q.pictures.length ? [{ type: "text", text }, ...q.pictures.map((p) => ({ type: "image_url", image_url: { url: `data:image/${pictureKind(p.data) ?? "jpeg"};base64,${p.data}` } }))] : text }
      : { role: "user", content: text, ...(q.pictures.length ? { images: q.pictures.map((p) => p.data) } : {}) }];
    for (let round = 0; q.tools.length && round < ROUNDS && !q.enough?.(); round++) {
      const t = await one(messages, false);
      messages.push(t.message);
      if (!t.calls.length) {
        const value = answerIn(t.text, q.answer.shape);
        if (value !== undefined) return done(value);
        break;
      }
      for (const c of t.calls) {
        const said = c.input === undefined ? "What you asked isn't readable." : await q.use(c.name, c.input);
        if (signal.aborted) throw failed(`${s.name} took too long.`);
        messages.push(toolAnswer(s, c, said));
      }
    }
    if (q.tools.length) messages.push({ role: "user", content: "Now give your answer, in the shape you were told. You have no tools any more. Say what is missing." });
    let value = answerIn((await one(messages, true)).text, q.answer.shape);
    if (value === undefined && vendorOf(s.name) && vendorOf(s.name)!.shapes !== true) {
      messages.push({ role: "user", content: "That wasn't the answer. Write only one JSON object of the shape you were told, without any other words, and use no tools." });
      value = answerIn((await one(messages, true)).text, q.answer.shape);
    }
    return value === undefined ? { status: "failed", message: `${s.name}'s answer wasn't readable.` } : done(value);
  } catch (e) {
    if (e instanceof Ended) return e.end;
    throw e;
  } finally {
    if (asked) noted(total);
  }
}

/** Whether it can be used, without asking the AI anything. null: all good. */
export async function look(s: Service, send: Send, signal: AbortSignal): Promise<ChatNo | null> {
  try {
    if (vendorOf(s.name)) {
      await ask(s, "/models", null, send, signal);
      return null;
    }
    if (isRouter(s)) {
      const key = object((await ask(s, "/key", null, send, signal)).data);
      if (!key) return busy(s);
      // The team works while nobody watches, and schedules start by themselves. Only the key can stop the spending.
      if (typeof key.limit !== "number") return unsafe("This OpenRouter key has no spending limit. Set one for it at openrouter.ai, under Keys.");
      if (typeof key.limit_remaining === "number" && key.limit_remaining <= 0) return { status: "limit", message: "The OpenRouter key has used up its spending limit." };
      return null;
    }
    const { models } = await ask(s, "/api/tags", null, send, signal);
    const full = s.model.includes(":") ? s.model : `${s.model}:latest`;
    const mine = (Array.isArray(models) ? models : []).map(object).find((m) => m?.name === full || m?.model === full);
    if (!mine) return notThis(`Ollama doesn't have the model ${s.model} on this computer. Get it with: ollama pull ${s.model}`, "missing");
    // Such a model looks like a local one, but sends everything to other computers.
    if (mine.remote_host || mine.remote_model || /[:-]cloud$/.test(full)) return notThis(`The model ${s.model} runs on Ollama's computers, not on this one. Choose one that runs here.`);
    return null;
  } catch (e) {
    if (!(e instanceof Ended)) throw e;
    // Without a question there is nothing else to say no to but the key.
    return vendorOf(s.name) && e.end.status === "failed" && !signal.aborted ? { status: "trouble", what: "key_refused" } : e.end;
  }
}

/** A model chosen for one agent that can't be used is that agent's problem. The others go on with the standard one. */
export const chosenOnly = (end: ChatNo): ChatNo => (end.status === "trouble" && end.model ? { status: "failed", what: "model", message: end.detail ?? "This model can't be used." } : end);

/** How hard the model can be told to think: the wanted effort, or the next lower one it knows. Empty: it isn't told, because
 * the model doesn't know any, or nobody can say. This costs nothing. */
export async function effortFor(s: Service, wanted: Effort, send: Send, signal: AbortSignal): Promise<Effort | ""> {
  if (vendorOf(s.name)) return upTo(wanted, vendorModel(s.name, s.model)?.efforts ?? []);
  try {
    if (isRouter(s)) {
      const id = s.model.replace(/:(nitro|floor|exacto)$/, "");
      const { data } = await ask(s, "/models", null, send, signal);
      const can = object((Array.isArray(data) ? data : []).map(object).find((x) => x?.id === id)?.reasoning);
      // null there means every one, and nothing at all that it can't be chosen.
      if (!can || can.supported_efforts === undefined) return "";
      return can.supported_efforts === null ? wanted : upTo(wanted, Array.isArray(can.supported_efforts) ? can.supported_efforts : []);
    }
    const values = object((await ask(s, "/api/show", { model: s.model }, send, signal)).thinking)?.values;
    return upTo(wanted, Array.isArray(values) ? values : []);
  } catch (e) {
    if (e instanceof Ended) return "";
    throw e;
  }
}

/** The models Ollama has on this computer. Those that run on Ollama's computers are left out. */
export async function installed(s: Service, send: Send, signal: AbortSignal): Promise<string[]> {
  const { models } = await ask(s, "/api/tags", null, send, signal);
  return (Array.isArray(models) ? models : []).map(object).flatMap((m) => (typeof m?.name === "string" && !m.remote_host && !m.remote_model && !/[:-]cloud$/.test(m.name) ? [m.name] : []));
}

/** Whether the model is right for a team, when the user chooses it. "" when it is. This costs nothing. */
export async function fits(s: Service, send: Send, signal: AbortSignal): Promise<string> {
  if (vendorOf(s.name)) return vendorModel(s.name, s.model) ? "" : `This app doesn't know what ${s.model} of ${s.name} costs, so it doesn't use it. Choose ${vendorOf(s.name)!.models.map((m) => m.id).join(" or ")}.`;
  try {
    if (isRouter(s)) {
      if (s.model.startsWith("openrouter/")) return `${s.model} picks another model each time, so nobody can tell what it costs. Choose one model.`;
      const { data } = await ask(s, "/models", null, send, signal);
      const id = s.model.replace(/:(nitro|floor|exacto)$/, "");
      const m = (Array.isArray(data) ? data : []).map(object).find((x) => x?.id === id);
      if (!m) return `OpenRouter has no model called ${s.model}. Copy its name from openrouter.ai/models, such as maker/model.`;
      const can = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
      if (!can.includes("tools") || !can.includes("structured_outputs")) return `${s.model} can't use tools or can't answer in a fixed shape, and a team needs both. Choose another one.`;
      return typeof m.context_length === "number" && m.context_length < CONTEXT ? `${s.model} can't keep enough in mind for a team's work. Choose one with a context of at least ${CONTEXT.toLocaleString("en-US")}.` : "";
    }
    const { capabilities } = await ask(s, "/api/show", { model: s.model }, send, signal);
    return Array.isArray(capabilities) && !capabilities.includes("tools") ? `${s.model} can't use tools, and a team needs that. Choose another one.` : "";
  } catch (e) {
    if (!(e instanceof Ended)) throw e;
    const { end } = e;
    if (end.status === "trouble") return end.detail ?? "OpenRouter doesn't accept this key.";
    return end.message;
  }
}
