// The app's window. It shows what the helper says and asks for what the user wants. Everything is put in as plain text.
import type { ClientsHere, Plan } from "../../helper/src/desk.ts";
import { dataUse } from "../../home/src/shared/data-use.ts";
import { GEMINI, GEMINI_FREE, GROK, GROQ, MINIMAX, MISTRAL, OPENAI } from "../../home/src/shared/models.ts";
import { ON_PHONE } from "../../home/src/shared/on-phone.ts";
import type { Agents, Shown } from "./preload.ts";
import { versionWords } from "./words.ts";

declare const agents: Agents;

type Child = Node | string | false | null | undefined;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, has: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(has)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v as EventListener);
    else if (k in e) (e as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, String(v));
  }
  e.append(...children.filter((c) => c !== false && c !== null && c !== undefined) as (Node | string)[]);
  return e;
}
const main = document.getElementById("main")!;
const problem = document.getElementById("problem")!;
const say = (text: string) => {
  problem.textContent = text;
  problem.hidden = !text;
  if (text) problem.scrollIntoView();
};

/** Runs what a button does, once at a time, and says what went wrong. */
async function doing(button: HTMLButtonElement, what: () => Promise<unknown>): Promise<void> {
  say("");
  button.disabled = true;
  try {
    await what();
  } catch (e) {
    say(e instanceof Error ? e.message : "Something went wrong. Try again.");
  } finally {
    button.disabled = false;
  }
}
const press = (label: string, what: () => Promise<unknown>, look = ""): HTMLButtonElement => {
  const b: HTMLButtonElement = el("button", { type: "button", className: look, onclick: () => void doing(b, what) }, label);
  return b;
};
const go = (label: string, where: string) => press(label, () => agents.go(where), "link");

let s: Shown;
let plans: Plan[] | null = null;
let clients: ClientsHere | null = null;
/** Whether Ringkeeper Connect is on this computer, and open. null: not known yet. */
let connect: "open" | "closed" | "missing" | null = null;
async function lookForConnect(): Promise<void> {
  const is = await agents.ask<typeof connect>({ do: "connect" }).catch(() => null);
  if (is === connect) return;
  connect = is;
  if (!open && s?.now?.home) draw();
}
/** What the user has open. A form is never drawn again while it is being filled in. */
let open: "" | "add" | "ai" | "clients" | "leave" = "";

const PRACTICE = "Practice AI one";
interface AiHere {
  name: string;
  say: string;
  place?: string;
  /** What to write above the field for its model. */
  model?: string;
  key?: boolean;
  /** This app counts what it spends, up to a limit the user chooses. */
  limit?: boolean;
  /** Only once the computer is added, so adding it stays short. */
  later?: boolean;
}
const AIS: AiHere[] = [
  { name: "Claude", say: "On your own Claude plan, through Claude Code.", place: "claude" },
  { name: "Codex", say: "On your own ChatGPT plan, through Codex.", place: "codex" },
  { name: "OpenRouter", say: "With a key of yours. Each question costs money, so the key needs a spending limit.", place: "openrouter", model: "Model, such as maker/model", key: true },
  { name: "Ollama", say: "A model on this computer. Free, and nothing leaves this computer.", place: "ollama", model: "Model" },
  { name: OPENAI, say: `The models of ChatGPT, apart from your ChatGPT plan. With a key of yours. Each question costs money. ${dataUse(OPENAI)}`, place: "openai", key: true, limit: true, later: true },
  { name: GEMINI, say: `With a paid key of yours. Each question costs money. ${dataUse(GEMINI)}`, place: "gemini", key: true, limit: true, later: true },
  { name: GROK, say: `With a key of yours. Each question costs money. ${dataUse(GROK)}`, place: "grok", key: true, limit: true, later: true },
  { name: GROQ, say: `Open models that answer fast. With a key of yours. Each question costs money. ${dataUse(GROQ)}`, place: "groq", key: true, limit: true, later: true },
  { name: MISTRAL, say: `With a key of yours, only for your own work. Each question costs money. ${dataUse(MISTRAL)}`, place: "mistral", key: true, limit: true, later: true },
  { name: MINIMAX, say: `With a key of yours, only for your own work. Each question costs money. ${dataUse(MINIMAX)}`, place: "minimax", key: true, limit: true, later: true },
  { name: GEMINI_FREE, say: `Free, only for your own work and for trying things out. ${dataUse(GEMINI_FREE)}`, place: "gemini", key: true, later: true },
  { name: PRACTICE, say: "Made up and free. It only shows how things work." },
];

async function lookAtPlans(): Promise<void> {
  plans = null;
  plans = await agents.ask<Plan[]>({ do: "plans" });
}

/** What the user has to do before Claude or Codex can work here. */
function planNote(name: string, place: string, again: () => void): HTMLElement | null {
  const p = plans?.find((x) => x.name === name);
  if (!["Claude", "Codex"].includes(name)) return null;
  if (!p) return el("p", { className: "soft" }, "Looking whether it is ready…");
  if (p.is === "ready") return el("p", { className: "on" }, "Ready to use here.");
  const check = press("Check again", async () => {
    await lookAtPlans();
    again();
  }, "link");
  if (p.is === "missing") return el("p", { className: "look" }, "It isn't installed on this computer. ", go("How to install it", place), " ", check);
  if (p.is === "signed_out") return el("p", { className: "look" }, "It is signed out. ", press("Sign in", () => agents.ask({ do: "sign-in", ai: name }), "link"), " opens its own window. Then ", check);
  return el("p", { className: "look" }, p.text, " ", check);
}

/** The fields for one AI, and what was put in them. */
function aiFields(a: AiHere): { box: HTMLElement; read: () => { model: string; key: string; limit: number | null } } {
  const key = el("input", { type: "password", id: `key-${a.name}`, autocomplete: "off", placeholder: a.name === "OpenRouter" ? "sk-or-…" : "" });
  const limit = el("input", { type: "number", id: `limit-${a.name}`, min: "0.1", max: "1000", step: "0.1", autocomplete: "off" });
  const model = el("input", { type: "text", id: `model-${a.name}`, autocomplete: "off", spellcheck: false });
  return {
    box: el("div", { className: "inside" },
      el("p", { className: "soft" }, a.say, " ", (!!a.model || a.key) && go(a.key ? "Make a key" : "Get Ollama", a.place!)),
      a.key && el("p", { className: "soft" }, "Once it is saved here, allow it in your home, on the page of each team that may use it."),
      a.key && el("div", {}, el("label", { htmlFor: key.id }, "Key"), key),
      a.limit && el("div", {}, el("label", { htmlFor: limit.id }, "It may spend at most, in US dollars"), limit, el("p", { className: "soft" }, "This app counts what each question costs and stops before that. A new limit starts the count again.")),
      !!a.model && el("div", {}, el("label", { htmlFor: model.id }, a.model), model, a.key && el("p", { className: "soft" }, go("Look for a model", "models")))),
    read: () => ({ model: model.value.trim(), key: key.value.trim(), limit: a.limit && limit.value ? Number(limit.value) : null }),
  };
}

/** The user's own AI app can lead them. What it gets is a text without anything secret. */
function withAi(): HTMLElement {
  const told = el("p", { className: "soft", role: "status" });
  return el("section", { id: "with-ai" }, el("h2", {}, "Set up with your AI app"),
    el("p", { className: "soft" }, "Claude, ChatGPT, Grok or another AI app can lead you. Copy a text and paste it there. Never give it a password, a key or a code. ", go("Read the guide it gets", "ai-guide")),
    el("div", { className: "buttons" }, press("Copy the text", async () => {
      await agents.copy("for-ai");
      told.textContent = "Copied. Paste it into your AI app.";
    })), told);
}

function addForm(): HTMLElement {
  const home = el("input", { type: "text", id: "home", autocomplete: "off", spellcheck: false, placeholder: "https://…" });
  const code = el("input", { type: "text", id: "code", autocomplete: "off", spellcheck: false });
  const name = el("input", { type: "text", id: "name", autocomplete: "off", value: s.system === "darwin" ? "My Mac" : "My computer" });
  const atOnce = el("select", { id: "at-once" }, ...[1, 2, 3, 4, 5].map((n) => el("option", { value: String(n), selected: n === 2 }, String(n))));
  const chosen = AIS.filter((a) => !a.later).map((a) => {
    const fields = aiFields(a);
    const note = el("div", {});
    const draw = () => note.replaceChildren(planNote(a.name, a.place ?? "", drawAll) ?? "");
    const box = el("input", { type: "checkbox", id: `ai-${a.name}` });
    fields.box.append(note);
    fields.box.hidden = true;
    box.addEventListener("change", () => (fields.box.hidden = !box.checked));
    return { a, box, fields, draw, all: el("div", {}, el("label", { className: "check" }, box, a.name === PRACTICE ? "Practice AI" : a.name === "Ollama" ? "A model on this computer" : a.name), fields.box) };
  });
  const drawAll = () => chosen.forEach((c) => c.draw());
  void lookAtPlans().then(drawAll, () => {});
  drawAll();
  const add = press("Add this computer", async () => {
    const used = chosen.filter((c) => c.box.checked);
    await agents.ask({
      do: "add", home: home.value.trim(), code: code.value.trim(), name: name.value.trim(), atOnce: Number(atOnce.value), ais: used.map((c) => c.a.name),
      models: Object.fromEntries(used.filter((c) => c.a.model).map((c) => [c.a.name, c.fields.read().model])), key: used.find((c) => c.a.key)?.fields.read().key,
    });
    open = "";
    await reload();
  }, "main");
  return el("section", {}, el("h1", {}, "Add this computer"),
    el("p", { className: "soft" }, "Open your home in the browser, press Add a computer, and copy its address and the code from there. ", press("Let your AI app lead you", async () => document.getElementById("with-ai")!.scrollIntoView(), "link")),
    el("label", { htmlFor: "home" }, "Your home's address"), home,
    el("label", { htmlFor: "code" }, "Code"), code,
    el("label", { htmlFor: "name" }, "What to call this computer"), name,
    el("h2", {}, "Which AIs may work here"), ...chosen.map((c) => c.all),
    el("p", { className: "soft" }, "OpenAI (the models of ChatGPT), Gemini, Grok, MiniMax and others: add them after this step, under Add or change an AI. Each needs a key of yours."),
    el("label", { htmlFor: "at-once" }, "Jobs at the same time"), atOnce,
    el("div", { className: "buttons" }, add));
}

const close = (label = "Cancel") => press(label, async () => {
  open = "";
  draw();
}, "quiet");

function aiSection(): HTMLElement {
  const { ais } = s.now!;
  const free = AIS.filter((a) => a.model || a.key || !ais.some((x) => x.name === a.name));
  if (open === "ai") {
    const which = el("select", { id: "which" }, ...free.map((a) => el("option", { value: a.name }, a.name === PRACTICE ? "Practice AI" : a.name)));
    const place = el("div", {});
    let fields = aiFields(free[0]);
    const change = () => {
      const a = free.find((x) => x.name === which.value)!;
      fields = aiFields(a);
      place.replaceChildren(fields.box);
      const note = el("div", {});
      const again = () => note.replaceChildren(planNote(a.name, a.place ?? "", again) ?? "");
      fields.box.append(note);
      again();
      if (!plans) void lookAtPlans().then(again, () => {});
    };
    which.addEventListener("change", change);
    change();
    return el("section", {}, el("h2", {}, "Add or change an AI"), el("label", { htmlFor: "which" }, "AI"), which, place,
      el("div", { className: "buttons" }, press("Save", async () => {
        const { model, key, limit } = fields.read();
        await agents.ask({ do: "use", ai: which.value, ...(model ? { model } : {}), ...(key ? { key } : {}), ...(limit === null ? {} : { limit }) });
        open = "";
        await reload();
      }, "main"), close()));
  }
  return el("section", {}, el("h2", {}, "AIs on this computer"),
    el("ul", {}, ...ais.map((a) => el("li", {},
      el("div", { className: "row" }, el("div", {}, el("h3", {}, a.name === PRACTICE ? "Practice AI" : a.name), !!a.model && el("p", { className: "soft" }, a.model), !!a.spent && el("p", { className: "soft" }, a.spent)),
        ais.length > 1 && press("Remove", () => agents.ask({ do: "drop", ai: a.name }), "quiet")),
      !!a.wrong && el("p", { className: "look" }, a.wrong, " ", /signed out/.test(a.wrong) && press("Sign in", () => agents.ask({ do: "sign-in", ai: a.name }), "link"))))),
    el("div", { className: "buttons" }, press("Add or change an AI", async () => {
      open = "ai";
      draw();
    }), ais.some((a) => a.wrong) && press("Check again", () => agents.ask({ do: "check" }))));
}

/** What the user chose from the list but hasn't said yes to. Empty: choosing right now. */
let picked: Record<number, string> = {};
/** Whose accounts a client in Connect has, asked once while the list is open. */
let whose: Record<string, Promise<{ account: string; names: string[] }[]>> = {};
function whoseBox(as: string): HTMLElement {
  const box = el("div", { className: "soft" }, "Looking whose accounts these are\u2026");
  whose[as] ??= agents.ask({ do: "whose", as });
  whose[as].then((all) => box.replaceChildren(...(all.length ? all.map((a) => el("p", {}, `${a.account}: ${a.names.length ? a.names.join(", ") : "this service doesn't say whose account it is"}`)) : [el("p", {}, "No accounts are connected there yet.")])),
    (e) => {
      delete whose[as];
      box.replaceChildren(el("p", {}, e instanceof Error ? e.message : "This couldn't be looked up right now."));
    });
  return box;
}

function clientSection(): HTMLElement {
  if (open !== "clients" && connect === "missing") {
    return el("section", { id: "connect" }, el("h2", {}, "Clients in Ringkeeper Connect"), el("p", {}, "Ringkeeper Connect isn't on this computer."),
      el("p", { className: "soft" }, "You only need it if your teams should look into accounts, such as Notion, Airtable or email. You sign in to each account there once, and each team only reaches its own client. Research on the public web doesn't need it."),
      el("div", { className: "buttons" }, go("Get Ringkeeper Connect", "connect")));
  }
  if (open !== "clients") {
    return el("section", {}, el("h2", {}, "Clients in Ringkeeper Connect"),
      el("p", { className: "soft" }, "Your teams can look things up for a client through Ringkeeper Connect on this computer, once you choose which client is which."),
      connect === "closed" && el("p", { className: "look" }, "Ringkeeper Connect is closed on this computer. Open it, so your teams can use it."),
      el("div", { className: "buttons" }, press("Choose clients", async () => {
        clients = await agents.ask({ do: "clients" });
        [picked, whose] = [{}, {}];
        open = "clients";
        draw();
      })));
  }
  const look = async () => {
    clients = await agents.ask({ do: "clients" });
    picked = {};
    draw();
  };
  const { names, problem } = clients!, taken = (name: string) => clients!.clients.find((c) => c.as === name);
  return el("section", {}, el("h2", {}, "Clients in Ringkeeper Connect"),
    el("p", { className: "soft" }, "A team can only reach the client you choose here. Check the accounts before you say yes: with the wrong one, a team would see another client's data."),
    !!problem && el("p", { className: "look" }, problem),
    el("ul", {}, ...clients!.clients.map((c) => {
      // Chosen by hand, suggested or already saved, in this order.
      const choosing = picked[c.id] === "", as = picked[c.id] || (choosing ? "" : c.as || c.suggest);
      const again = press(c.as ? "Choose another one" : "No, choose another one", async () => {
        picked[c.id] = "";
        draw();
      }, "quiet");
      if (!as) {
        const list = el("select", { id: `as-${c.id}` }, el("option", { value: "" }, "Choose"), ...names.map((n) => el("option", { value: n, disabled: !!taken(n) && taken(n) !== c }, taken(n) && taken(n) !== c ? `${n} (already ${taken(n)!.name})` : n)));
        const why = choosing ? "" : c.why === "close" ? "More than one name is close, so nothing is suggested." : c.why === "none" && names.length ? "No name in Connect is like this one." : "";
        return el("li", {}, el("h3", {}, c.name), !!why && el("p", { className: "soft" }, why),
          names.length ? el("label", { htmlFor: list.id }, `Which client in Connect is ${c.name}?`) : el("p", { className: "soft" }, "Not chosen."), names.length > 0 && list,
          names.length > 0 && el("div", { className: "buttons" }, press("Show its accounts", async () => {
            if (!list.value) throw new Error("Choose a client from the list first.");
            picked[c.id] = list.value;
            draw();
          })));
      }
      const saved = as === c.as;
      return el("li", {}, el("h3", {}, c.name),
        el("p", {}, saved ? `This is \u201c${as}\u201d in Connect.` : picked[c.id] ? `You chose \u201c${as}\u201d in Connect. Is it the same client?` : `This looks like \u201c${as}\u201d in Connect. Is it the same client?`),
        whoseBox(as),
        el("div", { className: "buttons" }, !saved && press("Yes, this is the one", async () => {
          await agents.ask({ do: "link", client: c.id, name: c.name, as });
          await look();
        }, "main"), names.length > 0 && again, saved && press("Take back", async () => {
          await agents.ask({ do: "unlink", client: c.id });
          await look();
        }, "quiet")));
    })),
    el("div", { className: "buttons" }, close("Done")));
}

/** Drawn again and again, like the status, so it stays open too. */
let phoneOpen = false;
function phoneSection(): HTMLElement {
  const copy = (label: string, what: "address" | "phone-for-ai") => {
    const b = press(label, async () => {
      await agents.copy(what);
      b.textContent = "Copied";
      setTimeout(() => (b.textContent = label), 3000);
    });
    return b;
  };
  const steps = (title: string, all: string[]) => el("div", {}, el("h3", {}, title), el("ol", {}, ...all.map((t) => el("li", {}, t))));
  const how = el("details", { open: phoneOpen, ontoggle: () => (phoneOpen = how.open) }, el("summary", {}, "How to, step by step"),
    steps("On an iPhone", ON_PHONE.iphone), steps("On an Android phone", ON_PHONE.android), steps("Then turn on alerts", ON_PHONE.alerts));
  return el("section", { id: "phone" }, el("h2", {}, "Your home on your phone"),
    el("p", { className: "soft" }, "Give out work, answer your teams and get alerts on your phone. This computer still does the work. Your AI app can lead you through it."),
    el("div", { className: "buttons" }, copy("Copy your home's address", "address"), copy("Copy a text for your AI app", "phone-for-ai")), how);
}

function homeSection(): HTMLElement {
  const start = el("input", { type: "checkbox", id: "start", checked: s.startWithComputer, onchange: () => void agents.startWithComputer(start.checked).catch(() => {}) });
  return el("section", {}, el("h2", {}, "This computer"),
    el("label", { className: "check" }, start, "Start when I sign in to this computer"),
    versionLine(),
    open === "leave"
      ? el("div", {}, el("p", {}, "This computer stops working for your home and forgets its key. What isn't sent yet is lost. If your home still exists, remove this computer there too."),
        el("div", { className: "buttons" }, press("Leave this home", async () => {
          await agents.ask({ do: "leave" });
          open = "";
          await reload();
        }, "main"), close()))
      : el("div", { className: "buttons" }, press("Leave this home", async () => {
        open = "leave";
        draw();
      }, "quiet")));
}

/** What there is to say about new versions. */
function updateNote(): HTMLElement | null {
  const { is, version } = s.update;
  if (is === "ready") return el("div", {}, el("p", {}, `Version ${version} is ready. Your settings stay as they are.`),
    el("div", { className: "buttons" }, press("Update now", () => agents.update("install"))),
    el("p", { className: "soft" }, "Or it is put in by itself, once this window is closed and the helper has nothing to do."));
  if (is === "by-hand") return el("p", {}, `There is a version ${version}. This one can't update itself. `, go("Get it", "newest"));
  return null;
}
/** At the bottom, where people look for a newer version. What comes of it is said and can be pressed in the same place. */
const versionLine = () => {
  const { text, press: can } = versionWords(s.version, s.update);
  return el("div", { id: "versions" }, el("p", { className: "soft", role: "status" }, text, " ",
    can === "check" ? press("Look for a newer version", () => agents.update("check"), "link") : can === "get" && go("Get it", "newest")),
  can === "install" && el("div", { className: "buttons" }, press("Update now", () => agents.update("install"))));
};

/** Drawn again and again, so the page keeps what the user opened. */
let linesOpen = false;
const statusBox = () => {
  const { now, status } = s;
  const home = now?.home;
  const details = el("details", { open: linesOpen, ontoggle: () => (linesOpen = details.open) }, el("summary", { className: "soft" }, "What happened"),
    el("pre", {}, s.lines.slice(-30).toReversed().map((l) => `${new Date(l.at).toLocaleTimeString()}  ${l.line}`).join("\n") || "Nothing yet."));
  return el("section", { id: "status" }, el("h1", { className: status.is, "data-is": status.is }, status.title), !!status.more && el("p", {}, status.more),
    !!home && el("p", { className: "soft" }, `${home.name}, added to ${home.address.replace(/^https?:\/\//, "")}`),
    !!now?.jobs.length && el("ul", {}, ...now.jobs.map((j) => el("li", {}, j.replace(/^"|"$/g, "")))),
    !!now?.unsent && el("p", { className: "soft" }, `${now.unsent} finished ${now.unsent === 1 ? "thing" : "things"} to send.`),
    !!home && el("div", { className: "buttons" },
      now!.on ? press("Stop", () => agents.ask({ do: "stop" })) : press("Start", () => agents.ask({ do: "start" }), "main"),
      press("Open your home", () => agents.go("home"))),
    updateNote(), !!home && details);
};

function draw(): void {
  document.getElementById("version")!.textContent = s.version;
  const { now } = s;
  if (!now) return main.replaceChildren(statusBox());
  if (!now.home) {
    if (open !== "add" || !main.querySelector("#home")) {
      open = "add";
      main.replaceChildren(...(s.status.is === "look" ? [statusBox()] : []), addForm(), withAi());
    }
    return;
  }
  if (open === "add") open = "";
  main.replaceChildren(statusBox(), aiSection(), clientSection(), phoneSection(), homeSection());
}
/** While a form is open only the status and the version change, so nothing typed is lost. */
function news(next: Shown): void {
  // Something new at the top moves everything below it. Whoever looks at the version at the bottom goes on seeing it.
  const place = () => main.querySelector("#versions")?.getBoundingClientRect();
  const was = place();
  show(next);
  const is = place();
  if (was && is && was.top >= 0 && was.top < innerHeight) scrollBy(0, is.top - was.top);
}
function show(next: Shown): void {
  const before = s;
  s = next;
  if (open && open !== "add" && before.now?.home && next.now?.home) {
    main.querySelector("#status")?.replaceWith(statusBox());
    main.querySelector("#versions")?.replaceWith(versionLine());
    return;
  }
  draw();
}
const reload = async () => {
  s = await agents.shown();
  draw();
};
agents.onShown((next) => news(next));
void reload().then(lookForConnect);
// Someone who installs or opens it comes back to this window afterwards.
addEventListener("focus", () => void lookForConnect());
