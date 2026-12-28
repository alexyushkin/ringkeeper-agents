// Every address the home answers, in plain web Requests and Responses, so tests run it without Cloudflare.
import { OPENROUTER } from "./shared/chat.ts";
import { NEWER_DATA } from "./core.ts";
import type { Core } from "./core.ts";
import { knownService, newAlertKey } from "./push.ts";
import { ALERTS_JS, APP_CSS, APP_JS, homePage, linkPage, noPasswordPage, notFoundPage, signInPage } from "./page.ts";
import { clearCookie, cookieValue, makeSession, randomHex, sameOrigin, samePassword, setCookie, sha256, validSession } from "./session.ts";
import type { OwnAsk } from "./own.ts";
import type { ShownUpdates, UpdatesAsk } from "./updates.ts";
import type { ShownModels } from "./model-news.ts";
import { Problem } from "./shared/check.ts";
import { VERSION } from "./shared/version.ts";
import { pictureKind } from "./shared/types.ts";
import { claudeRoute, isClaudes } from "./connector.ts";
import { MAX_SOUND, hear } from "./hear.ts";
import type { Hear } from "./hear.ts";
import { START_KEY, readEvent } from "./starts.ts";
import type { Ending, FinishJob, Found, GiveBack, MadePart, RowsAsk, SaveItem, Seen, ToolReport } from "./shared/types.ts";

/** What the app may ask of the home's logic. */
export type CallName =
  | "mayTryPassword" | "passwordWrong" | "addPairing" | "pair" | "helperByKey" | "removeHelper" | "tryAgain" | "ask" | "setUrgent" | "carryOn" | "stop"
  | "clientNames" | "linksFrom" | "next" | "save" | "finish" | "giveBack" | "alive" | "overview" | "runPage" | "projectPage" | "teamPage" | "agentPage" | "documentPage" | "listPage" | "listFile" | "rows" | "pictureShown" | "picture" | "made" | "madePicture" | "madeShown" | "edit" | "decide" | "versions" | "reply" | "changeAnswer" | "decideChange" | "startChange" | "endChange" | "foundChange" | "forgetGoogle" | "deleteRun"
  | "arrive" | "design" | "lookAtFile" | "teamFile" | "starters" | "saveHome" | "restore" | "alertsKey" | "claudeAllow" | "claudePickUp" | "claudeRenew" | "claudeAsk" | "suggestion" | "addPhone" | "removePhone" | "testAlert" | "heard";

/** The home's logic, wherever it runs. A problem in plain words comes back as { problem }. */
export interface Home {
  call<K extends CallName>(name: K, ...args: Parameters<Core[K]>): Promise<{ value: ReturnType<Core[K]> } | { problem: string }>;
  /** The key for the home's own work. */
  own(ask: OwnAsk): Promise<{ value: unknown } | { problem: string }>;
  /** New versions of the home. */
  updates(ask: UpdatesAsk): Promise<{ value: ShownUpdates } | { problem: string }>;
  /** The page about AI models. now: with the newest notes from GitHub. */
  models(now: boolean): Promise<{ value: ShownModels } | { problem: string }>;
  /** Opens the live connection: "page", or "helper:<id>". */
  live(request: Request, who: string): Promise<Response>;
}

export interface Settings {
  password: string;
  now: () => number;
  /** Waits. Tests move the clock instead. */
  pause?: (ms: number) => Promise<unknown>;
  /** Turns speech into text. Not there in a home that was put in without it. */
  hear?: Hear;
  /** For tests only: one more place that takes alerts. */
  alertsTo?: string;
}

export const KEY_PREFIX = "rah_";
export const MIN_PASSWORD = 10;
const MAX_BODY = 1_000_000;
/** The most a service may send through a private link. */
const MAX_EVENT = 100_000;
/** One part of a saved home: usually less than half of the other limit, but one result alone can be as big as that. */
const MAX_PART = 8_000_000;
// No 0, O, 1, I or L: they look alike when typed from a phone.
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const SAFE = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...SAFE, "Content-Type": "application/json", "X-Home": VERSION } });
const page = (body: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { ...SAFE, "Content-Type": "text/html; charset=utf-8", ...extra } });
const asset = (body: string, type: string) => new Response(body, { headers: { ...SAFE, "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-cache" } });
const goHome = (cookie: string, to = "/") => new Response(null, { status: 303, headers: { ...SAFE, Location: to, "Set-Cookie": cookie } });
/** Where signing in may lead besides the first page: to letting Claude in, on this home. */
const NEXT = /^\/claude\/allow\?[\w%.~+*=&-]{1,6000}$/;
const problem = (message: string, status = 400) => json({ problem: message }, status);

class Refused extends Error {
  readonly response: Response;
  constructor(response: Response) {
    super("refused");
    this.response = response;
  }
}

export function pairingCode(): string {
  let code = "";
  while (code.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && code.length < 8) code += LETTERS[b % LETTERS.length];
  return code;
}

/** As typed: any case, with or without the dash. */
const cleanCode = (typed: unknown) => String(typed ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);

async function body(request: Request, most = MAX_BODY): Promise<Record<string, unknown>> {
  if (Number(request.headers.get("Content-Length") ?? 0) > most) throw new Refused(problem("That's too big to save.", 413));
  const text = await request.text();
  if (text.length > most) throw new Refused(problem("That's too big to save.", 413));
  try {
    const v: unknown = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // Answered below.
  }
  throw new Refused(problem("That request isn't readable."));
}

export async function handle(request: Request, settings: Settings, home: Home): Promise<Response> {
  try {
    return await route(request, settings, home);
  } catch (e) {
    if (e instanceof Refused) return e.response;
    if (e instanceof Problem) return problem(e.message);
    if (e instanceof Error && e.message.includes(NEWER_DATA)) return problem(NEWER_DATA, 503);
    // The details go to the log only, without what was sent.
    console.error("The home had a problem:", e instanceof Error ? e.message.slice(0, 300) : "unknown");
    return problem("The home had a problem. Nothing was changed. Try again in a minute.", 500);
  }
}

async function route(request: Request, settings: Settings, home: Home): Promise<Response> {
  const { pathname } = new URL(request.url);
  const at = `${request.method} ${pathname}`;
  const call = async <K extends CallName>(name: K, ...args: Parameters<Core[K]>): Promise<ReturnType<Core[K]>> => {
    const r = await home.call(name, ...args);
    if ("problem" in r) throw new Problem(r.problem);
    return r.value;
  };

  if (at === "GET /app.js") return asset(APP_JS, "text/javascript");
  if (at === "GET /alerts.js") return asset(ALERTS_JS, "text/javascript");
  if (at === "GET /app.css") return asset(APP_CSS, "text/css");
  if (pathname.startsWith("/helper/")) return helperRoute(request, at, home, call);

  if (settings.password.length < MIN_PASSWORD) return page(noPasswordPage(), 503);
  if (at === "POST /sign-in") {
    if (!sameOrigin(request)) return problem("That didn't come from this page.", 403);
    if (!(await call("mayTryPassword"))) return page(signInPage("Too many wrong passwords. Wait 10 minutes, then try again."), 429);
    const form = new URLSearchParams((await request.text()).slice(0, 8_000));
    const typed = String(form.get("password") ?? ""), next = String(form.get("next") ?? "");
    if (await samePassword(typed, settings.password)) return goHome(setCookie(await makeSession(settings.password, settings.now())), NEXT.test(next) ? next : "/");
    await call("passwordWrong");
    return page(signInPage("That password isn't right. Try again.", NEXT.test(next) ? next : ""), 403);
  }

  if (pathname.startsWith("/start/")) return startRoute(request, pathname, call);

  const signedIn = await validSession(cookieValue(request), settings.password, settings.now());
  if (isClaudes(pathname)) return claudeRoute({ request, password: settings.password, signedIn, sameOrigin: sameOrigin(request), safe: SAFE, call, pause: settings.pause });
  if (at === "GET /") return page(signedIn ? homePage() : signInPage());
  if (!pathname.startsWith("/api/")) return page(notFoundPage(), 404);
  if (!signedIn) return problem("You're signed out. Reload the page and sign in.", 401);
  // Pages from before 0.1.8 don't notice that the home was updated. This answer makes them load again, as the new page.
  if (/^GET \/api\/(overview|runs\/\d+)$/.test(at) && request.headers.get("Sec-Fetch-Site") === "same-origin" && !request.headers.has("X-Page")) return problem("Your home was updated. Reload the page.", 401);
  if (at === "GET /api/live") return sameOrigin(request) ? home.live(request, "page") : problem("That didn't come from this page.", 403);
  if (request.method !== "GET" && !sameOrigin(request)) return problem("That didn't come from this page.", 403);

  if (at === "GET /api/overview") {
    const asked = new URL(request.url).searchParams;
    return json({ ...(await call("overview", undefined, Number(asked.get("work") ?? 1), Number(asked.get("show") ?? 0))), hears: !!settings.hear });
  }
  if (at === "POST /api/hear") {
    if (Number(request.headers.get("Content-Length") ?? 0) > MAX_SOUND) return problem("That's too long. Speak for at most 2 minutes at a time.", 413);
    return json(await hear(await request.text(), settings.hear, (seconds) => call("heard", seconds)));
  }
  if (at === "POST /api/runs") {
    const b = await body(request, MAX_PART);
    return json(await call("ask", Number(b.team), String(b.request ?? ""), String(b.once ?? ""), b.urgent === true, typeof b.alone === "boolean" ? b.alone : undefined, b.files ?? []));
  }
  if (at === "POST /api/home/save") return json(await call("saveHome", (await body(request)).at));
  if (at === "POST /api/home/restore") return json(await call("restore", await body(request, MAX_PART)));
  if (at === "POST /api/new-team") return json(await call("design", await body(request)));
  if (at === "POST /api/team-file") return json(await call("lookAtFile", (await body(request)).text));
  if (at === "GET /api/starters") return json(await call("starters"));
  const file = /^\/api\/teams\/(\d{1,12})\/(file|save)$/.exec(pathname);
  if (file && request.method === "GET") {
    const f = await call("teamFile", Number(file[1]));
    if (!f) return problem("That team isn't here any more.", 404);
    if (file[2] === "file") return json({ plan: f.plan });
    return new Response(f.text, { headers: { ...SAFE, "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` } });
  }
  if (at === "POST /api/pairing") {
    const code = pairingCode();
    const { until } = await call("addPairing", await sha256(code));
    return json({ code: `${code.slice(0, 4)}-${code.slice(4)}`, until });
  }
  if (at === "POST /api/sign-out") return new Response("{}", { headers: { ...SAFE, "Content-Type": "application/json", "Set-Cookie": clearCookie() } });
  if (at === "POST /api/alerts/key") return json({ key: await call("alertsKey", await newAlertKey()) });
  if (at === "POST /api/alerts/on") {
    const b = await body(request);
    const keys = (b.keys && typeof b.keys === "object" ? b.keys : {}) as Record<string, unknown>;
    const address = String(b.endpoint ?? "");
    if (!knownService(address, settings.alertsTo)) return problem("The home can't send alerts to this browser. Use Chrome, Edge, Firefox or Safari.");
    return json(await call("addPhone", { address, key: keys.p256dh, auth: keys.auth, name: b.name, before: b.before }, new URL(request.url).origin));
  }
  if (at === "POST /api/own" || at === "POST /api/own/off") {
    const b = await body(request), ai = String(b.ai ?? OPENROUTER);
    const r = await home.own(at.endsWith("off") ? { do: "off", ai } : { do: "on", ai, key: String(b.key ?? ""), model: String(b.model ?? ""), ...(b.limit ? { limit: Number(b.limit) } : {}) });
    return "problem" in r ? problem(r.problem) : json({ saved: true });
  }
  const updates = at === "GET /api/updates" ? "look" : /^POST \/api\/updates\/(link|unlink|update|look-now|close-line)$/.exec(at)?.[1] as UpdatesAsk["do"] | undefined;
  if (updates) {
    const b = updates === "link" || updates === "close-line" ? await body(request) : {};
    const r = await home.updates(updates === "link" ? { do: updates, link: String(b.link ?? "") } : updates === "close-line" ? { do: updates, keys: Array.isArray(b.keys) ? b.keys.map(String) : [] } : { do: updates });
    return "problem" in r ? problem(r.problem) : json(r.value);
  }
  if (at === "GET /api/models" || at === "POST /api/models/look") {
    const r = await home.models(request.method === "POST");
    return "problem" in r ? problem(r.problem) : json(r.value);
  }
  const alerts = /^\/api\/alerts\/(\d{1,12})\/(off|test)$/.exec(pathname);
  if (alerts && request.method === "POST") return json(await call(alerts[2] === "off" ? "removePhone" : "testAlert", Number(alerts[1])));
  const edit = /^\/api\/edit\/([a-z-]{1,30})$/.exec(pathname);
  if (edit && request.method === "POST") return json(await call("edit", edit[1], await body(request)));
  const team = /^\/api\/teams\/(\d{1,12})(?:\/(agents|documents)\/(\d{1,12}))?$/.exec(pathname);
  if (team && request.method === "GET") {
    const found = team[2] ? await call(team[2] === "agents" ? "agentPage" : "documentPage", Number(team[1]), Number(team[3])) : await call("teamPage", Number(team[1]));
    return found ? json(found) : problem(`That ${team[2] === "agents" ? "agent" : team[2] ? "note or file" : "team"} isn't here any more.`, 404);
  }
  const list = /^\/api\/teams\/(\d{1,12})\/lists\/(\d{1,12})(\/file)?$/.exec(pathname);
  if (list && request.method === "GET") {
    const gone = () => problem("That list isn't here any more.", 404), look = new URL(request.url).searchParams;
    if (!list[3]) {
      const found = await call("listPage", Number(list[1]), Number(list[2]), { only: look.get("only") ?? "", has: look.get("has") ?? "", page: Number(look.get("page") ?? 1), row: Number(look.get("row") ?? 0) });
      return found ? json(found) : gone();
    }
    const f = await call("listFile", Number(list[1]), Number(list[2]));
    return f ? new Response(f.text, { headers: { ...SAFE, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` } }) : gone();
  }
  const project = /^\/api\/projects\/(\d{1,12})$/.exec(pathname);
  if (project && request.method === "GET") {
    const found = await call("projectPage", Number(project[1]));
    return found ? json(found) : problem("That project isn't here any more.", 404);
  }
  const suggested = /^\/api\/suggestions\/(\d{1,12})$/.exec(pathname);
  if (suggested && request.method === "GET") {
    const found = await call("suggestion", Number(suggested[1]));
    return found ? json(found) : problem("This suggestion was saved or declined already, or its team is gone.", 404);
  }
  const picture = /^\/api\/teams\/(\d{1,12})\/documents\/(\d{1,12})\/picture$/.exec(pathname);
  if (picture && request.method === "GET") {
    const data = await call("pictureShown", Number(picture[1]), Number(picture[2]));
    return data ? new Response(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), { headers: { ...SAFE, "Content-Type": "image/jpeg" } }) : problem("That picture isn't here any more.", 404);
  }
  const made = /^\/api\/runs\/(\d{1,12})\/pictures\/(\d{1,12}\/\d{1,3}\/\d{1,6})$/.exec(pathname);
  if (made && request.method === "GET") {
    const found = await call("madeShown", Number(made[1]), made[2]);
    // One version never changes, so the page doesn't load it anew each time something else on it does.
    if (!found) return problem("That picture isn't here any more.", 404);
    const kind = pictureKind(btoa(String.fromCharCode(...found.data.subarray(0, 24)))) ?? "png";
    // The page names it as a PNG, which most are.
    const named: Record<string, string> = kind === "png" ? {} : { "Content-Disposition": `inline; filename="picture.${kind === "jpeg" ? "jpg" : kind}"` };
    return new Response(found.data as Uint8Array<ArrayBuffer>, { headers: { ...SAFE, "Content-Type": `image/${kind}`, ...named, ...(found.keep ? { "Cache-Control": "private, max-age=3600" } : {}) } });
  }
  const work = /^\/api\/runs\/(\d{1,12})\/(?:decide|results\/(\d{1,12})\/(\d{1,3}))$/.exec(pathname);
  if (work && !work[2] && request.method === "POST") return json(await call("decide", Number(work[1]), await body(request)));
  if (work?.[2] && request.method === "GET") {
    const all = await call("versions", Number(work[1]), Number(work[2]), Number(work[3]));
    return all?.length ? json(all) : problem("That result isn't here any more.", 404);
  }
  const change = /^\/api\/changes\/(\d{1,12})$/.exec(pathname);
  if (change && request.method === "POST") return json(await call("decideChange", Number(change[1]), await body(request)));
  const words = /^\/api\/runs\/(\d{1,12})\/(reply|answer)$/.exec(pathname);
  if (words && request.method === "POST") return json(await call(words[2] === "reply" ? "reply" : "changeAnswer", Number(words[1]), await body(request)));
  const one = /^\/api\/(runs|helpers)\/(\d{1,12})(?:\/(stop|go-on|urgent|forget-google|delete|remove|try-again))?$/.exec(pathname);
  if (one) {
    const id = Number(one[2]);
    if (one[1] === "runs" && !one[3] && request.method === "GET") {
      const run = await call("runPage", id);
      return run ? json(run) : problem("That work isn't here any more.", 404);
    }
    if (one[1] === "runs" && one[3] === "stop" && request.method === "POST") return json({ stopped: await call("stop", id) });
    if (one[1] === "runs" && one[3] === "go-on" && request.method === "POST") return json(await call("carryOn", id));
    if (one[1] === "runs" && one[3] === "urgent" && request.method === "POST") return json(await call("setUrgent", id, (await body(request)).on === true));
    if (one[1] === "runs" && one[3] === "forget-google" && request.method === "POST") return json(await call("forgetGoogle", id));
    if (one[1] === "runs" && one[3] === "delete" && request.method === "POST") return json(await call("deleteRun", id));
    if (one[1] === "helpers" && one[3] === "remove" && request.method === "POST") return json({ removed: await call("removeHelper", id) });
    if (one[1] === "helpers" && one[3] === "try-again" && request.method === "POST") return json({ ready: await call("tryAgain", id) });
  }
  return problem("Not found.", 404);
}

/** A private link: whoever has it may start its one team with its one request, and gets nothing back but that it arrived. */
async function startRoute(request: Request, path: string, call: <K extends CallName>(name: K, ...args: Parameters<Core[K]>) => Promise<ReturnType<Core[K]>>): Promise<Response> {
  // Opened in a browser, or looked at by a chat app: nothing starts, and it doesn't say whether the link is right.
  if (request.method === "GET") return page(linkPage());
  if (request.method !== "POST") return problem("Send it with POST.", 405);
  const wrong = () => problem("This link doesn't start anything. It may have been replaced: look on the team's page in the home.", 404);
  const key = path.slice("/start/".length);
  if (!new RegExp(`^${START_KEY}[0-9a-f]{64}$`).test(key)) return wrong();
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_EVENT) return problem("That's too much for one event.", 413);
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length > MAX_EVENT) return problem("That's too much for one event.", 413);
  const { mark, details } = await readEvent(request.headers, body);
  const came = await call("arrive", await sha256(key), mark, details);
  if (came === "unknown") return wrong();
  if (came === "paused") return problem("This link is paused in the home.", 409);
  if (came === "full") return problem("Too many events wait in line already. Send it again later.", 429);
  return json({ received: true }, came === "taken" ? 202 : 200);
}

async function helperRoute(
  request: Request, at: string, home: Home,
  call: <K extends CallName>(name: K, ...args: Parameters<Core[K]>) => Promise<ReturnType<Core[K]>>,
): Promise<Response> {
  if (at === "POST /helper/pair") {
    const b = await body(request);
    const ais = Array.isArray(b.ais) ? b.ais.filter((a): a is string => typeof a === "string") : [];
    const key = KEY_PREFIX + randomHex(32);
    const paired = await call("pair", await sha256(cleanCode(b.code)), await sha256(key), String(b.name ?? ""), ais);
    if (!paired) return problem("That code is wrong, already used or too old. Make a new one in the home, under Computers.", 403);
    return json({ ...paired, key });
  }
  const key = /^Bearer (rah_[0-9a-f]{64})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  const helper = key ? await call("helperByKey", await sha256(key)) : null;
  if (helper === null) return json({ problem: "This computer was removed from the home. Add it again to use it.", removed: true }, 401);
  if (at === "GET /helper/live") return home.live(request, `helper:${helper}`);
  // Shapes are checked by the logic itself, so an odd value is refused there in plain words.
  const sent = request.method === "POST" ? await body(request) : {};
  if (at === "POST /helper/next") {
    const holding = Array.isArray(sent.holding) ? sent.holding.filter((n): n is number => Number.isInteger(n)).slice(0, 50) : [];
    return json(await call("next", helper, sent.started === true, holding, undefined, { changes: sent.changes === true, full: sent.full === true, ...(Array.isArray(sent.knows) ? { knows: sent.knows.filter((k): k is string => typeof k === "string") } : {}), ...(sent.models && typeof sent.models === "object" ? { models: sent.models } : {}), ...(sent.started === true && Array.isArray(sent.ais) ? { ais: sent.ais.filter((a): a is string => typeof a === "string") } : {}) }));
  }
  if (at === "POST /helper/clients") return json(await call("clientNames"));
  if (at === "POST /helper/tools") return json(await call("linksFrom", helper, sent as unknown as ToolReport));
  if (at === "POST /helper/start") return json(await call("startChange", helper, Number(sent.change), sent.before as Seen | undefined));
  if (at === "POST /helper/changed") return json(await call("endChange", helper, sent as unknown as Ending));
  if (at === "POST /helper/found") return json(await call("foundChange", helper, sent as unknown as Found));
  if (at === "POST /helper/save") return json(await call("save", helper, sent as unknown as SaveItem));
  if (at === "POST /helper/finish") return json(await call("finish", helper, sent as unknown as FinishJob));
  if (at === "POST /helper/give-back") return json(await call("giveBack", helper, sent as unknown as GiveBack));
  if (at === "POST /helper/rows") return json(await call("rows", helper, sent as unknown as RowsAsk));
  if (at === "POST /helper/picture") return json(await call("picture", helper, Number(sent.job), Number(sent.handover), Number(sent.n)));
  if (at === "POST /helper/made") return json(await call("made", helper, sent as unknown as MadePart));
  if (at === "POST /helper/made-picture") return json(await call("madePicture", helper, Number(sent.job), Number(sent.handover), String(sent.made), Number(sent.part)));
  if (at === "POST /helper/alive") return json(await call("alive", helper, Number(sent.job), Number(sent.handover)));
  return problem("Not found.", 404);
}
