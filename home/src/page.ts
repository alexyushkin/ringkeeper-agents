// The home's page. Everything shown comes in as text and is set as text, never as HTML, so nothing an AI or a web page
// wrote can run here or draw a button.

import { ON_PHONE, PHONE_FOR_AI } from "./shared/on-phone.ts";
import { COUNTRIES } from "./shared/rows.ts";
import { VERSION } from "./shared/version.ts";
import { AI_GUIDE, textForAi } from "./shared/with-ai.ts";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The files in public/ are exact copies from brand/, and are never redrawn or recolored. Cloudflare serves them before the
// home is asked, so they load without a sign-in.
const ICONS = `<link rel="icon" href="/icon-64.png" sizes="64x64" type="image/png"><link rel="icon" href="/icon.svg" type="image/svg+xml">` +
  `<link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest">`;

/** The ring with the lead and three members in it. The ring always stays, at every size. */
const mark = (size: number) => `<picture><source srcset="/mark-for-dark.svg" media="(prefers-color-scheme:dark)"><img src="/mark-for-light.svg" alt="" width="${size}" height="${size}"></picture>`;

/** The logo holds the name as a drawing, so the name is there as text too, for screen readers. On a very narrow screen the
 * drawn name would be too small to read. There the mark takes its place, next to that text. */
const LOGO = `<span class="logo"><span class="wide"><picture><source srcset="/logo-for-dark.svg" media="(prefers-color-scheme:dark)"><img src="/logo-for-light.svg" alt="" width="2184" height="512"></picture></span>` +
  `<span class="small">${mark(48)}</span><span class="name">Ringkeeper Agents</span></span>`;

const shell = (title: string, body: string, script = false) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
  `<title>${escape(title)}</title>${ICONS}<link rel="stylesheet" href="/app.css">${script ? '<script src="/app.js" defer></script>' : ""}<body>${body}</body></html>`;

/** next: where to go after that, if not to the first page. */
export const signInPage = (error = "", next = "") =>
  shell("Ringkeeper Agents", `<main class="narrow"><h1>${LOGO}</h1>${error ? `<p class="problem" role="alert">${escape(error)}</p>` : ""}
<form method="post" action="/sign-in">${next ? `<input type="hidden" name="next" value="${escape(next)}">` : ""}<label for="password">Your home's password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus><button class="main">Sign in</button></form></main>`);

export const noPasswordPage = () =>
  shell("Ringkeeper Agents", `<main class="narrow">${LOGO}<h1>Set a password first</h1><p>This home has no password yet, or it's shorter than 10 characters, so it stays closed.</p>
<p>In Cloudflare, open Workers &amp; Pages, choose this home, then Settings, then Variables and Secrets. Add a secret named HOME_PASSWORD, then reload this page.</p>
<p>Your AI app, such as Claude or ChatGPT, can lead you through it: give it <a href="${AI_GUIDE}" target="_blank" rel="noreferrer">this guide</a>, but never the password.</p></main>`);

export const notFoundPage = () => shell("Not found", `<main class="narrow"><h1>Not found</h1><p><a href="/">Go to your home</a></p></main>`);

/** What a private link shows when somebody opens it. It never says whether the link is right. */
export const linkPage = () => shell("A private link", `<main class="narrow"><h1>Nothing was started</h1><p>A link like this one starts a team when a service sends something to it. Opening it does nothing.</p><p>Put it into the service that should start the team, such as your form or Zapier, where it asks for a webhook address. Whoever has the link can start the team, so don't pass it on.</p></main>`);

/** On which the user lets their AI app in, and says how far. */
export const allowPage = (o: { app: string; openai?: boolean; clients: { id: number; name: string }[]; fields: Record<string, string>; problem: string; ticked: number[]; perDay: string; suggest?: boolean }) =>
  shell(`Connect ${o.app}`, `<main class="narrow form"><section>${mark(48)}<h1>Connect ${escape(o.app)} to your home</h1>${o.problem ? `<p class="problem" role="alert">${escape(o.problem)}</p>` : ""}
<p>Go on only if you have just started this in ${escape(o.app)} yourself.</p>
<form method="post" action="/claude/allow">${Object.entries(o.fields).map(([k, v]) => `<input type="hidden" name="${escape(k)}" value="${escape(v)}">`).join("")}
<fieldset><legend>Which clients may it see?</legend>${o.clients.map((c) => `<label class="check"><input type="checkbox" name="client" value="${c.id}"${o.ticked.includes(c.id) ? " checked" : ""}>${escape(c.name)}</label>`).join("")}</fieldset>
<p>For these clients it can see your teams, give them work, see how that goes and read results. All of that then also goes to ${o.openai ? "OpenAI, the maker of ChatGPT. With a personal ChatGPT plan, OpenAI may train its models with it unless you turned that off in ChatGPT's settings. Until then, tick only your own work, never a client. With Business, Enterprise and Edu it doesn't, unless somebody there turned it on" : "Anthropic, the maker of Claude"}.</p>
<p>It can't approve anything, answer a team's question, or change your teams and rules. What a team read from Google stays in your home.</p>
<label class="check"><input type="checkbox" name="suggest" value="yes"${o.suggest ? " checked" : ""}>It may suggest teams and changes to them</label><p class="hint">Then it can also see how these clients' teams are set up. A suggestion changes nothing until you save it in your home.</p>
<label for="perDay">Pieces of work it may give in 24 hours</label><input id="perDay" name="perDay" type="number" min="1" max="100" required value="${escape(o.perDay) || "10"}"><p class="hint">Each one uses your AI plans or keys.</p>
<div class="buttons"><button class="main" name="do" value="allow">Allow</button><button name="do" value="no" formnovalidate>Don't allow</button></div></form></section></main>`);

export const claudeProblemPage = (problem: string) => shell("Not connected", `<main class="narrow"><h1>Nothing was connected</h1><p>${escape(problem)}</p><p><a href="/">Go to your home</a></p></main>`);

/** What the address for AI apps shows when somebody opens it in a browser. */
export const claudePage = () => shell("For your AI app", `<main class="narrow"><h1>This address is for Claude or ChatGPT</h1><p>Add it there, and that app can give your teams work. Your home shows how, under Give work from your AI app.</p><p><a href="/">Go to your home</a></p></main>`);

export const homePage = () =>
  shell("Ringkeeper Agents", `<header><a href="#/">${mark(36)}Ringkeeper Agents</a><button id="out" class="quiet">Sign out</button></header>
<div id="jump"><button id="top" hidden aria-label="Back to the top of the page">↑ Top</button><button id="down" hidden aria-label="Down to the bottom of the page">↓ Bottom</button></div>
<p id="problem" class="problem" role="alert" hidden></p><main id="main" aria-live="polite"><p>Loading…</p></main>`, true);

// The colors are Ringkeeper Connect's, which come from the Ringkeeper logo: alexyushkin/ringkeeper-connect,
// apps/desktop/src/renderer/styles.css at 724613e0140c88de7da78da87a7fd12f5a85601e. In light, links and buttons have its
// darker blue, so they are easy to read. Light or dark goes by the device's setting.
export const APP_CSS = `
:root{--bg:#f4f7fc;--card:#fff;--ink:#0b1733;--soft:#56647f;--line:#d5deee;--main:#035bd0;--good:#0f7a4d;--warn:#9a5b00;--bad:#c0262d;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--bg:#081127;--card:#0f1c3a;--ink:#e7eefb;--soft:#94a5c6;--line:#213460;--main:#3aa6ff;--good:#4ad7a0;--warn:#f3bb55;--bad:#ff8a85}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
html{scroll-padding:4.5rem 0 5rem}header{position:sticky;top:0;z-index:2;display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.75rem 1rem;border-bottom:1px solid var(--line);background:var(--card)}
#jump{position:fixed;right:1rem;bottom:1rem;z-index:2;display:flex;gap:.5rem}#jump button{background:var(--card);box-shadow:0 2px 10px #0005}#jump~main{padding-bottom:5rem}
.start{overflow:hidden;max-height:4.5rem;-webkit-mask-image:linear-gradient(#000 55%,#0000);mask-image:linear-gradient(#000 55%,#0000)}.all{padding-left:0}.start.more{max-height:15rem;-webkit-mask-image:linear-gradient(#000 80%,#0000);mask-image:linear-gradient(#000 80%,#0000)}
header a{display:flex;align-items:center;gap:.6rem;font-weight:600;color:inherit;text-decoration:none}
header img,.logo img{border-radius:0}.logo{display:block}.logo .small{display:none}
.logo .name{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(max-width:359px){.logo{display:flex;align-items:center;gap:.6rem;margin-bottom:1rem;font-size:1.35rem;font-weight:700}.logo .wide{display:none}.logo .small{display:block}.logo .name{position:static;width:auto;height:auto;clip-path:none}}
main{max-width:70rem;margin:0 auto;padding:1rem;display:grid;gap:1rem}
main.narrow{max-width:26rem;padding-top:4rem;display:block}
@media(min-width:56rem){main.two{grid-template-columns:minmax(0,2fr) minmax(0,1fr);align-items:start}}
.col{display:grid;gap:1rem;min-width:0}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:1rem;min-width:0}
h1{font-size:1.35rem;margin:0 0 .5rem}h2{font-size:1rem;margin:0 0 .5rem}h3{font-size:1rem;margin:0}
p{margin:.25rem 0}ul{list-style:none;margin:0;padding:0}
li{padding:.7rem 0;border-top:1px solid var(--line)}li:first-child{border-top:0;padding-top:0}
label{display:block;margin-bottom:.25rem}
input,textarea,select{width:100%;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--soft);border-radius:8px;padding:.6rem;margin-bottom:.75rem}
select{height:2.75rem}textarea{min-height:5.5rem;resize:vertical}textarea.tall{min-height:14rem}
.buttons{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.5rem}.buttons+h2{margin-top:1.25rem}.finder{position:relative}.finder::after,.count::after{content:"";position:absolute;right:1rem;top:1.1rem;width:.5rem;height:.5rem;border:solid var(--soft);border-width:0 2px 2px 0;transform:rotate(45deg);pointer-events:none}.finder input{padding-right:2.5rem;min-height:2.75rem}.finder ul{position:absolute;z-index:1;left:0;right:0;top:3rem;max-height:17rem;overflow:auto;background:var(--card);border:1px solid var(--soft);border-radius:8px;box-shadow:0 4px 14px #0005}.finder li,.finder li:first-child{display:flex;justify-content:space-between;gap:.75rem;align-items:center;min-height:2.75rem;padding:.4rem .7rem;cursor:pointer}.finder li[aria-selected=true],.finder li[role]:hover{background:var(--bg)}.hint{margin:-.5rem 0 .75rem;color:var(--soft);font-size:.9rem}main.form{max-width:44rem}fieldset{border:1px solid var(--line);border-radius:.6rem;margin:0 0 .75rem;padding:.25rem .9rem .5rem}
.field{background:var(--bg);border:1px solid var(--soft);border-radius:8px}.field textarea{display:block;border:0;margin:0;background:none}.field textarea:focus-visible{outline:none}.field:has(textarea:focus-visible){outline:3px solid var(--main);outline-offset:2px}.field+.hint{margin:.35rem 0 .5rem}
.tools{display:flex;align-items:center;justify-content:flex-end;gap:.5rem;padding:0 .4rem .4rem .7rem}.tools button{flex:none;display:grid;place-items:center;width:2.75rem;padding:0;border-radius:50%;border-color:transparent}.tools button:hover{background:var(--card)}.tools svg{width:1.5rem;height:1.5rem;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.tools .drop,.bars{display:none}
.hears .drop{display:grid}.hears .mic,.hears .mic:hover{background:var(--main);color:var(--card)}.hears .mic svg{fill:currentColor}.hears .bars,.works .bars{display:flex}.bars{flex:1;min-width:0;height:1.9rem;overflow:hidden;align-items:center;justify-content:flex-end;gap:3px}.bars i{flex:none;width:3px;height:100%;border-radius:2px;background:var(--main);transform:scaleY(.1)}
.hears .clip,.works .clip{display:none}.field.over{outline:3px dashed var(--main);outline-offset:2px}.chips{display:flex;flex-wrap:wrap;gap:.4rem;padding:0 .6rem}.chips:empty{display:none}.chips p{flex-basis:100%;margin:0}.chip{display:flex;align-items:center;gap:.4rem;max-width:100%;padding-left:.7rem;border:1px solid var(--line);border-radius:8px;background:var(--card)}.chip .name{min-width:0;max-width:14rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chip .soft{flex:none}.chip button{flex:none;display:grid;place-items:center;width:2.75rem;padding:0;border-color:transparent}.chip svg{width:1.1rem;height:1.1rem;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}.chip.bad{flex-wrap:wrap;border-color:var(--bad)}.chip .why{flex-basis:100%;padding:0 .7rem .5rem 0;color:var(--bad)}
.works .bars i{animation:works 1.2s ease-in-out infinite}.works .bars i:nth-child(4n+1){animation-delay:.15s}.works .bars i:nth-child(4n+2){animation-delay:.3s}.works .bars i:nth-child(4n+3){animation-delay:.45s}@keyframes works{50%{transform:scaleY(.6)}}@media(prefers-reduced-motion:reduce){.works .bars i{animation:none}}
.check{display:flex;gap:.6rem;align-items:center;min-height:2.75rem;margin:0}.check input{width:1.3rem;height:1.3rem;margin:0;flex:none;accent-color:var(--main)}.check+.hint{margin-top:0}
.decide{border-left:4px solid var(--bad);padding-left:.75rem;margin:.5rem 0}
a.button{display:inline-flex;align-items:center;min-height:2.75rem;padding:.4rem 1rem;border-radius:8px;border:1px solid var(--soft);color:inherit;text-decoration:none}
button{font:inherit;min-height:2.75rem;padding:.4rem 1rem;border-radius:8px;border:1px solid var(--soft);background:transparent;color:inherit;cursor:pointer}
button.main{background:var(--main);border-color:var(--main);color:var(--card);font-weight:600}
button.quiet{border-color:transparent;color:var(--soft)}
button:disabled{opacity:.5;cursor:default}
a{color:var(--main)}:focus-visible{outline:3px solid var(--main);outline-offset:2px}
.soft{color:var(--soft);font-size:.9rem}.pages{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:.25rem;margin-top:.75rem}.pages button,.pages .at{min-width:2.25rem;padding-left:.3rem;padding-right:.3rem}.pages span{white-space:nowrap}.pages .at{display:inline-flex;align-items:center;justify-content:center;min-height:2.75rem;border:1px solid;border-radius:8px}.count{position:relative;margin-left:.25rem}.count select{-webkit-appearance:none;appearance:none;width:auto;margin:0;padding:.4rem 1.5rem .4rem .6rem;background:var(--card);cursor:pointer}.count::after{right:.65rem;top:1rem;width:.4rem;height:.4rem}@media(max-width:400px){.pages{gap:.15rem}.pages button,.pages .at{min-width:2rem;padding-left:.2rem;padding-right:.2rem}.count{margin-left:0}.count select{padding-left:.4rem;padding-right:1.25rem}.count::after{right:.5rem}}.pages [aria-current],.pages .at{border-color:var(--main);color:var(--main);font-weight:700}.row{display:flex;justify-content:space-between;align-items:center;gap:.75rem;flex-wrap:wrap}
.tag{font-size:.85rem;font-weight:600;color:var(--soft)}.tag.done,.tag.online{color:var(--good)}.tag.working{color:var(--main)}.tag.waiting,.tag.limit,.tag.changing,.tag.approved,.tag.started{color:var(--warn)}.tag.stuck,.tag.asking,.tag.user,.tag.back,.tag.asked,.tag.unsure,.tag.failed{color:var(--bad)}.tag.checking{color:var(--main)}
.problem{background:var(--card);border:1px solid var(--bad);border-left-width:5px;border-radius:8px;padding:.6rem .8rem;margin:1rem}
.narrow .problem{margin:0 0 1rem}
.code{font:600 1.8rem/1.3 ui-monospace,monospace;letter-spacing:.12em}
pre{white-space:pre-wrap;background:var(--bg);border-radius:8px;padding:.6rem;margin:.5rem 0;font-size:.85rem}
.answer{white-space:pre-wrap}img{display:block;max-width:100%;height:auto;border-radius:.4rem}.made{margin:.5rem 0}.made>a{display:inline-block}.made img{max-height:30rem;width:auto}details{margin-top:.35rem}summary{cursor:pointer}.written p,.written li{white-space:pre-wrap}.written ul,.written ol{padding-left:1.4rem;margin:.25rem 0 .75rem}.written ul{list-style:disc}.written li,.written li:first-child{border:0;padding:.2rem 0}.written .deep{margin-left:1.2rem;list-style:circle}.written h4{margin:1rem 0 .25rem}.written hr{border:0;border-top:1px solid var(--line)}.wide{overflow-x:auto}table{border-collapse:collapse;margin:.5rem 0}th,td{border:1px solid var(--line);padding:.3rem .5rem;text-align:left;vertical-align:top}.group{margin:0 0 1rem;padding-left:.25rem}.group>summary{color:var(--main);min-height:2rem}
.details{margin:.5rem 0;padding:.6rem;background:var(--bg);border-radius:8px}.details dt{color:var(--soft);font-size:.9rem}.details dd{margin:0 0 .5rem;white-space:pre-wrap}.details dd:last-child{margin-bottom:0}
.client{margin:0;border-top:1px solid var(--line)}h2+.client{border-top:0}.client>summary{padding:.65rem 0}.client>summary h3{display:inline;margin-right:.6rem}.client>.under{margin-bottom:.9rem}.under{border-left:2px solid var(--line);margin:.4rem 0 0 .2rem;padding-left:.9rem}
ol{margin:.25rem 0 .75rem;padding-left:1.4rem}ol li,ol li:first-child{border:0;padding:.25rem 0}
.item{padding-top:.5rem;padding-bottom:.5rem}.item+.item{border-top:1px dashed var(--line)}
progress{width:100%;height:.6rem;accent-color:var(--main)}
`;

// Runs in the browser also while the page is closed, only to show an alert and to open the page from it. What comes in was
// sealed by this home, and is still only shown as text.
export const ALERTS_JS = String.raw`
"use strict";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(String(d.title || "Ringkeeper Agents"), { body: String(d.body || "Something needs you."), icon: "/icon-192.png", data: { to: String(d.to || "/") }, ...(d.tag ? { tag: String(d.tag), renotify: true } : {}) }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const to = self.location.origin + (/^\/#\/(?:work\/\d+|team\/\d+\/list\/\d+)$/.test(e.notification.data.to) ? e.notification.data.to : "/");
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    try { if (open) { await open.focus(); await open.navigate(to); return; } } catch {}
    await self.clients.openWindow(to);
  })());
});
`;

// Plain browser JavaScript, kept small. String.raw so backslashes stay as written.
export const APP_JS = `/** The version this page belongs to. */\nconst PAGE = "${VERSION}";` + String.raw`
"use strict";
const main = document.getElementById("main");
const problemBox = document.getElementById("problem");
const words = { waiting: "Waiting", working: "Working", checking: "Being checked", asking: "Needs you", changing: "Making a change", done: "Done", stopped: "Stopped", stuck: "Needs you", limit: "Reached its limit" };
/** This page was made by an older version of the home than the one that answers now. */
let old = false;
/** Something typed here, or a code to copy, would be lost by loading the page again. */
const keeps = () => speaking || added.length || draft.trim() || (pairing && pairing.until > Date.now()) || [...main.querySelectorAll("textarea, input")].some((i) => i.type === "checkbox" || i.type === "radio" ? i.checked !== i.defaultChecked : i.value !== i.defaultValue);
/** After an update, an open page would go on as the old one. At most once a minute, in case both versions answer for a moment. */
function renewed() {
  if (!old || keeps() || Date.now() - Number(sessionStorage.getItem("renewed") || 0) < 60000) return false;
  sessionStorage.setItem("renewed", Date.now());
  location.reload();
  return true;
}
let workAt = 1, shareWith = 0, pairing = null, draft = "", teamId = null, once = newOnce(), opened = new Set();

function newOnce() { return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2); }
function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "class") node.className = v;
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false && kid !== "") node.append(kid);
  return node;
}
/** Pairs of ** around words, as AIs write them, are bold, and pairs of * are slanted. One alone stays as it is. */
const slanted = (s) => s.split(/(?<![\w*])\*(?=[^\s*])([^*\n]{0,300}[^\s*])\*(?![\w*])/).map((part, i) => i % 2 ? el("i", {}, part) : part);
const bold = (s) => s.split(/\*\*(?=\S)((?:(?!\*\*).)*\S)\*\*/).flatMap((part, i) => i % 2 ? el("b", {}, part) : slanted(part));
/** Text the way AIs write it: headings, lists, tables and bold words. Only that is read. The rest stays plain text, line by line. */
function formatted(text) {
  const parts = [], lines = text.replace(/\r/g, "").split("\n"), last = () => parts.at(-1), cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  let open = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], head = /^#{1,6}\s+(.+?)\s*#*$/.exec(line), item = /^(\s*)(?:[-*•]|(\d{1,4})[.)])\s+(.*)$/.exec(line);
    if (/^\s*\x60{3}/.test(line)) {
      const end = lines.findIndex((l, k) => k > i && /^\s*\x60{3}\s*$/.test(l));
      if (end > 0) { parts.push(el("pre", {}, lines.slice(i + 1, end).join("\n"))); open = ""; i = end; continue; }
    }
    if (!line.trim()) { if (open === "P") open = ""; }
    else if (head) { parts.push(el("h4", {}, bold(head[1].replace(/\*\*/g, "")))); open = ""; }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { parts.push(el("hr", {})); open = ""; }
    else if (line.includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(lines[i + 1] || "")) {
      const rows = [cells(line)];
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) rows.push(cells(lines[i]));
      i--; open = "";
      parts.push(el("div", { class: "wide" }, el("table", {}, rows.map((r, k) => el("tr", {}, r.map((c) => el(k ? "td" : "th", {}, bold(c))))))));
    } else if (item) {
      const kind = item[2] && !(item[1] && open === "ul") ? "ol" : "ul";
      if (open !== kind && !(item[1] && open === "ol")) { parts.push(el(kind, {})); open = kind; }
      last().append(el("li", { class: item[1] ? "deep" : null, value: open === "ol" && item[2] ? item[2] : null }, bold(item[3])));
    } else if (open === "P") last().append("\n", ...bold(line));
    else if (/^\s/.test(line) && open) last().lastChild.append("\n", ...bold(line.trim()));
    else { parts.push(el("p", {}, bold(line))); open = "P"; }
  }
  return el("div", { class: "written" }, parts);
}
const tag = (status, text) => el("span", { class: "tag " + status }, text || words[status]);
const time = (ms) => new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const long = (ms) => ms < 3600000 ? Math.floor(ms / 60000) + " min" : ms < 86400000 ? Math.floor(ms / 3600000) + " h" : (Math.floor(ms / 8640000) / 10) + " days";
/** "airtable__list_bases" is "airtable: list bases". */
const toolWords = (name) => name.replace("__", ": ").replace(/[_-]+/g, " ");
const lookUpWords = (tools) => tools.includes("web") ? "Can search the web and open public pages" : tools.length < 5 ? "Can look up: " + tools.map(toolWords).join(", ")
  : "Can look things up in: " + [...new Set(tools.map((t) => toolWords(t.split("__")[0])))].join(", ") + " (" + tools.length + " actions)";
const link = (s, tools) => /^https?:\/\//.test(s.url) ? el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, s.title) : s.url ? s.title : tools && tools.includes(s.title) ? "Looked up in Ringkeeper Connect: " + toolWords(s.title) : "\u201c" + s.title + "\u201d, from the team's notes and files";
function say(text) { problemBox.textContent = text; problemBox.hidden = !text; }

async function api(path, body) {
  let r;
  try {
    r = await fetch("/api/" + path, body === undefined ? { headers: { "X-Page": PAGE } } : { method: "POST", headers: { "X-Page": PAGE, "Content-Type": typeof body === "string" ? "text/plain" : "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  } catch { throw new Error("Can't reach your home. Check this device's internet connection."); }
  if (r.headers.get("X-Home")) old = r.headers.get("X-Home") !== PAGE;
  if (r.status === 401) { location.reload(); throw new Error("You're signed out."); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.problem || "The home had a problem. Try again in a minute.");
  return data;
}
/** Shows only the start of a long text, until the user wants all of it. more: a bigger start, for what is read most. */
function start(key, text, node, more) {
  if (text.length <= (more ? 1000 : 300) && text.split("\n").length <= (more ? 14 : 4)) return node;
  const box = el("div", {}, node), press = el("button", { class: "quiet all", onclick: () => { opened.has(key) ? opened.delete(key) : opened.add(key); set(); if (!opened.has(key)) box.scrollIntoView({ block: "nearest" }); } });
  const set = () => { const all = opened.has(key); box.className = all ? "" : "start" + (more ? " more" : ""); press.textContent = all ? "Show less" : "Show all of it"; press.setAttribute("aria-expanded", all); };
  set();
  return [box, press];
}
/** A made result that nobody checked yet isn't done: it may still be sent back. */
const doneWords = (done, items, unchecked) => done + " of " + items + (unchecked ? " made, " + unchecked + " not checked yet" : " done");
const act = (fn) => async () => { try { say(""); await fn(); } catch (e) { say(e.message); } await show(); };

function runRow(r) {
  return el("li", {},
    el("div", { class: "row" }, el("a", { href: "#/work/" + r.id }, r.request.length > 120 ? r.request.slice(0, 120) + "…" : r.request), tag(r.needsYou || r.asksYou || r.changes ? "asking" : r.waitingFor ? "waiting" : r.status)),
    r.items ? el("progress", { max: r.items, value: r.itemsDone, "aria-label": doneWords(r.itemsDone, r.items, r.unchecked) }) : null,
    el("div", { class: "row" }, el("p", { class: "soft" }, r.items ? doneWords(r.itemsDone, r.items, r.unchecked) + " · " : "", r.team + " · " + time(r.startedAt) + (r.scheduled ? " · by its schedule" : r.byEvent ? " · " + r.byEvent : "")),
      r.status === "working" ? null : el("button", { class: "quiet", "aria-label": "Delete this work: " + r.request.slice(0, 60), onclick: ask(DELETE_WORK, () => api("runs/" + r.id + "/delete", {})) }, "Delete")),
    r.needsYou ? el("p", {}, needYou(r.needsYou)) : null, r.asksYou ? el("p", {}, "The lead has a question for you.") : null, r.changes ? el("p", {}, needChange(r.changes)) : null,
    r.now || r.waitingFor || r.note ? el("p", {}, r.now || r.waitingFor || r.note) : null);
}
const DELETE_WORK = "Delete this work for good? Its results, answer and history go too, and it can't be undone. Rules and notes your team kept from it stay.";
const needYou = (n) => n === 1 ? "One result needs your decision." : n + " results need your decision.";
const needChange = (n) => n === 1 ? "One change needs your decision." : n + " changes need your decision.";

// ---------- What waits for the user ----------

/** Text exactly as it will be sent: signs that can't be seen, or that turn the text around, are named. */
const seen = (s) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]|\udb40[\udc00-\uddef]/g, (c) => "[hidden sign " + c.codePointAt(0).toString(16) + "]");
function details(c) {
  const all = Object.entries(c.details);
  if (!all.length) return el("p", { class: "soft" }, "It is sent without details.");
  return el("dl", { class: "details" }, all.flatMap(([k, v]) => {
    const text = seen(typeof v === "string" ? v : JSON.stringify(v, null, 2)), key = "change/" + c.id + "/" + k;
    return [el("dt", {}, seen(k)), el("dd", {}, text.length <= 1500 ? text || "(empty)" : [text.slice(0, 1000) + "…",
      el("details", { open: opened.has(key), ontoggle: (e) => { e.target.open ? opened.add(key) : opened.delete(key); } }, el("summary", {}, "All of it, " + text.length + " characters"), text)])];
  }));
}

// When something in the list was decided, the next one moves up. A second tap must not decide that one.
let listed = "", movedAt = 0, deciding = false;
function moved(ids) { const now = ids.join(); if (now !== listed) { listed = now; movedAt = Date.now(); } }
const decide = (fn) => async () => {
  if (deciding || Date.now() - movedAt < 800) return;
  deciding = true;
  try { say(""); await fn(); } catch (e) { say(e.message); window.scrollTo(0, 0); }
  await show();
  deciding = false;
};
const changeWords = { asked: "Needs you", unsure: "Needs you", approved: "Approved", started: "Being made", done: "Made", failed: "Not made", declined: "Declined", dropped: "Not made", planned: "Not asked yet" };

function changeBox(c, more) {
  const go = (text, how, kind) => el("button", { class: kind, onclick: decide(() => api("changes/" + c.id, { do: how })) }, text);
  return el("div", { class: "item" + (c.state === "asked" || c.state === "unsure" ? " decide" : "") }, el("div", { class: "row" }, el("h3", {}, c.what), tag(c.state, c.alone && c.state === "approved" ? "Goes in" : changeWords[c.state])),
    el("p", { class: "soft" }, c.member + " asks for this" + (more ? "" : ", for " + c.client) + (c.alone ? ". You weren't asked, because you ticked this save to go in once the reviewer passed it." : "")), more,
    c.state === "asked" ? null : el("p", {}, c.outcome), c.state === "asked" && c.note ? el("p", {}, c.note) : null, c.same ? el("p", {}, c.same) : null, c.look && c.state === "unsure" ? el("p", {}, c.look) : null,
    c.found ? el("details", { open: true }, el("summary", {}, "What was found"), el("p", { class: "answer" }, seen(c.found))) : null,
    el("p", { class: "answer" }, "Why: " + seen(c.why)), el("p", { class: "soft" }, c.state === "asked" ? "Exactly this will be sent:" : "The details:"), details(c), c.look && c.state === "asked" ? el("p", { class: "soft" }, c.look) : null,
    c.said ? el("details", {}, el("summary", {}, "What the tool answered"), el("p", { class: "answer" }, c.said)) : null,
    c.state === "asked" ? el("div", { class: "buttons" }, c.locked ? null : go("Approve", "approve", "main"), go("Decline", "decline")) : null,
    c.state === "unsure" ? el("div", { class: "buttons" }, go("It happened", "happened"), go("It didn't", "not")) : null);
}

/** One list for all teams, the oldest first. Changes of one team with the same tool stand together, each with its own buttons. */
const aboutWords = { request: "what you asked for", result: "what you said about a result", question: "your answer to the lead", work: "what you wrote for next time", lesson: "what the lead suggests after this work" };

/** What the user said that is a rule now, or may be one. Without a title it is part of another box. */
function learnedBox(list, title, where) {
  if (!list.length) return null;
  const edit = (what, x, more) => act(() => api("edit/" + what, { team: x.team.id, id: x.id, ...more }));
  const rows = list.map((x) => {
    const from = el("p", { class: "soft" }, where ? x.team.name + " · " : "", x.suggested ? "From " : "Your own words, from ", where === false ? aboutWords[x.about] : el("a", { href: "#/work/" + x.run }, aboutWords[x.about]), " · " + time(x.at));
    if (x.state === "asked") return el("li", { class: "decide" }, el("p", {}, el("strong", {}, x.suggested ? "The lead suggests a rule: " : "Is this a rule for later work too? "), x.text), from,
      x.google ? el("p", {}, "This work read from Google. A rule is kept for good, so say yes only if it holds nothing that came from there.") : null,
      el("div", { class: "buttons" }, el("button", { onclick: edit("keep-rule", x, { keep: true }) }, "Yes, for the whole team"),
        x.agent ? el("button", { onclick: edit("keep-rule", x, { keep: true, agent: x.agent.id }) }, "Yes, only for " + x.agent.name) : null,
        button("#/team/" + x.team.id + "/rule/" + x.id, "Change it first"), el("button", { class: "quiet", onclick: edit("keep-rule", x, { keep: false }) }, x.suggested ? "No" : "Only this time")));
    return el("li", {}, el("p", {}, el("strong", {}, "Learned: "), x.text), x.said ? el("p", {}, "You wrote: “" + x.said + "”") : null, from,
      el("p", { class: "soft" }, x.code ? "From now on your home checks this in every new result of this team, without an AI." : "It goes along with every new job of " + (x.agent ? x.agent.name : "this team") + "."), x.suggested ? el("p", { class: "soft" }, "Worded by the lead. You said yes to it.") : null,
      x.against ? el("p", {}, "There is an older rule about the same thing: " + x.against.text) : null,
      el("div", { class: "buttons" }, x.against ? el("button", { onclick: edit("replace-rule", x, { old: x.against.id }) }, "Drop the older one") : null, el("button", { onclick: edit("undo-rule", x) }, "Undo")));
  });
  const about = list.some((x) => x.state === "used") ? "A rule comes only from something you typed, or from a suggestion you said yes to. It counts for new jobs. Nothing waits for you here. If one is wrong, press Undo." : "";
  const open = list.some((x) => x.state === "asked") ? "A question here holds no work up. Until you answer, nothing changes." : "";
  return title ? el("section", {}, el("h2", {}, title), el("p", { class: "soft" }, [about, open].filter(Boolean).join(" ")), el("ul", {}, rows)) : el("ul", {}, rows);
}

/** What is new in the accounts the agents use. It stays until the user presses OK. */
function accountsBox(list) {
  if (!list.length) return null;
  const words = (names) => names.slice(0, 6).map((n) => toolWords(n.slice(n.indexOf("__") + 2))).join(", ") + (names.length > 6 ? " and " + (names.length - 6) + " more" : "");
  const line = (names, before) => names.length ? el("p", {}, el("strong", {}, before + " "), words(names) + ".") : null;
  return el("section", {}, el("h2", {}, "New in your clients' tools"), el("ul", {}, list.map((x) => el("li", {}, el("h3", {}, x.name + ", for " + x.client.name),
    line(x.looks, "Only look something up, and come with the tick for " + x.name + ":"), line(x.changes, "Can change something. Off until you switch them on:"),
    line(x.stricter, "Only looked before and may change something now, so they were taken away:"), line(x.looser, "Only look something up now. They stay off until you switch them on:"),
    el("div", { class: "buttons" }, el("button", { onclick: act(() => api("edit/seen-actions", { client: x.client.id, account: x.account, names: [...x.looks, ...x.changes, ...x.stricter, ...x.looser] })) }, "OK"),
      x.agents.slice(0, 4).map((a) => button("#/team/" + a.team + "/agent/" + a.id + "/tools", "What " + a.name + " can use")))))));
}

function needsBox(o) {
  const groups = [];
  for (const n of o.needs) {
    const same = n.kind === "change" && groups.find((g) => g[0].kind === "change" && g[0].team === n.team && g[0].client === n.client && g[0].change.what === n.change.what && g[0].change.state === n.change.state);
    if (same) same.push(n); else groups.push([n]);
  }
  moved(o.needs.map((n) => n.kind + (n.kind === "suggested" ? n.id : n.change ? n.change.id : n.run + "/" + (n.job || "") + "/" + (n.item ? n.item.n : n.n) + (n.pair ? pairKey(n.pair) : ""))));
  const about = (n) => [el("p", { class: "soft" }, n.team + ", for " + n.client + " · since " + time(n.at) + " · ", el("a", { href: "#/work/" + n.run }, "Open the work")),
    n.holds ? el("p", {}, el("strong", {}, "Holds up other work. "), n.holds) : null];
  const one = (n) => {
    if (n.kind === "change") return changeBox(n.change, about(n));
    if (n.kind === "same") return pairBox(n.pair, el("p", { class: "soft" }, n.team + ", for " + n.client + " · since " + time(n.at) + " · ", el("a", { href: "#/team/" + n.pair.team.id + "/list/" + n.pair.list.id }, "Open the list")));
    if (n.kind === "step") return el("div", { class: "item decide" }, el("div", { class: "row" }, el("h3", {}, n.early ? "A step stopped early: " + n.step.title : "A step is ready: " + n.step.title), tag("asking")), el("p", { class: "soft" }, n.project.name + ", " + n.team + ", for " + n.client + " · since " + time(n.at)),
      n.holds ? el("p", {}, el("strong", {}, "Holds up other work. "), n.holds) : null, el("div", { class: "buttons" }, button("#/project/" + n.project.id + "/at/" + n.step.id, "Look at it")));
    if (n.kind === "suggested") return el("div", { class: "item decide" }, el("div", { class: "row" }, el("h3", {}, n.app + (n.change ? " suggests a change to " : " suggests a team: ") + n.team), tag("asking")),
      el("p", { class: "soft" }, "For " + n.client + " · since " + time(n.at)), el("p", {}, n.why), el("div", { class: "buttons" }, button("#/suggestion/" + n.id, "Look at it"), declineButton(n.id)));
    if (n.kind === "question") return el("div", { class: "item decide" }, el("div", { class: "row" }, el("h3", {}, "A question from the lead"), tag("asking")), about(n), formatted(n.question),
      el("div", { class: "buttons" }, button("#/work/" + n.run + "/reply", "Answer"), el("button", { class: "quiet", onclick: decide(() => api("runs/" + n.run + "/reply", { n: n.n, decide: true })) }, "Let the lead decide")));
    return el("div", { class: "item" }, about(n), el("ul", {}, result({ id: n.run }, { id: n.job, status: "asking", tools: n.item.sources.filter((s) => !s.url).map((s) => s.title).filter((t) => t.includes("__")) }, n.item)));
  };
  return el("section", {}, el("h2", {}, "Needs you" + (o.needs.length ? " (" + o.needs.length + ")" : "")),
    groups.length ? el("ul", {}, groups.map((g) => el("li", {}, g.length > 1 ? el("p", { class: "soft" }, g.length + " similar changes. Each one is decided by itself.") : null, g.map(one)))) : el("p", {}, "Nothing right now."));
}

/** Copies a text that is shown. Where the browser doesn't allow that, the shown text is marked, so it can be copied by hand. */
function copyButton(label, text, shown, kind) {
  const b = el("button", { class: kind, "aria-live": "polite", onclick: async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = "Copied"; }
    catch { getSelection().selectAllChildren(shown); b.textContent = "Marked. Copy it yourself"; }
    setTimeout(() => { b.textContent = label; }, 3000);
  } }, label);
  return b;
}

function computers(o) {
  const address = el("pre", {}, location.origin), typed = el("p", { class: "code" }, pairing && pairing.code);
  const code = pairing && pairing.until > o.now ? el("div", {},
    el("p", {}, "On the computer that should work for your teams, open the Ringkeeper Agents app and put in these two:"),
    el("p", { class: "soft" }, "Your home's address"), address, copyButton("Copy the address", location.origin, address), el("p", { class: "soft" }, "Code"), typed, copyButton("Copy the code", pairing.code, typed),
    el("p", { class: "soft" }, "It works once, until " + time(pairing.until) + "."),
    el("p", {}, el("a", { href: "https://github.com/alexyushkin/ringkeeper-agents/releases/latest", target: "_blank", rel: "noreferrer" }, "Get the app"), " for Windows."),
    el("details", {}, el("summary", {}, "On a server, without the app"), el("pre", {}, "npm run helper -- pair " + location.origin + " " + pairing.code))) : null;
  return el("section", {}, el("h2", {}, "Computers"),
    o.helpers.length ? el("ul", {}, o.helpers.map((h) => el("li", {},
      el("div", { class: "row" }, el("h3", {}, h.name), h.problem ? tag("stuck", "Needs attention") : tag(h.online ? "online" : "offline", h.online ? "Online" : "Offline")),
      el("p", { class: "soft" }, h.ais.join(", ") + (h.online || !h.seenAt ? "" : " · last seen " + time(h.seenAt))),
      h.links.map((l) => el("p", { class: l.problem ? "" : "soft" }, l.problem || l.client + " is \u201c" + l.as + "\u201d in Ringkeeper Connect here")),
      h.doing ? el("p", {}, h.doing) : null,
      h.problem ? el("p", {}, h.problem) : null,
      h.problem ? el("button", { onclick: act(() => api("helpers/" + h.id + "/try-again", {})) }, "Try again") : null,
      el("button", { class: "quiet", onclick: () => { if (confirm("Remove " + h.name + "? It stops at once. Its unfinished work goes to another computer. If no other computer has a client's Google, what was read there is deleted.")) act(() => api("helpers/" + h.id + "/remove", {}))(); } }, "Remove"))))
      : el("p", {}, "No computer is added yet. Your team's work runs on a computer you add."),
    code, el("button", { onclick: act(async () => { pairing = await api("pairing", {}); }) }, "Add a computer"),
    o.helpers.length ? null : el("p", {}, "Not sure how? ", el("a", { href: "#/with-ai" }, "Let your AI app lead you"), "."));
}

/** A text for the user's own AI app. It says how far they are, and nothing secret: no address, code, name or work. */
const AI_TEXT = ${JSON.stringify(textForAi("@"))};
function withAiPage(o) {
  main.className = "form";
  const text = AI_TEXT.replace("@", "Help me go on with setting up Ringkeeper Agents. My home is ready, version " + o.updates.version + ". " + (o.helpers.length ? plural(o.helpers.length, "computer") + " added, " + o.helpers.filter((h) => h.online).length + " online now." : "No computer is added yet, so that is next."));
  const shown = el("pre", { id: "for-ai" }, text);
  main.replaceChildren(el("section", {}, el("h1", {}, "Set up with your AI app"),
    el("p", {}, "Claude, ChatGPT, Grok or another AI app can lead you through the setup: adding a computer, alerts, updates and the rest. Copy this text and paste it there."),
    shown, el("div", { class: "buttons" }, copyButton("Copy the text", text, shown, "main"), button("#/", "Back")),
    el("p", {}, el("strong", {}, "Never give it a password, a key, a code or a private link."), " It tells you where to copy each one and where to paste it."),
    el("p", { class: "soft" }, "If it can use your browser, it can also press buttons in your home. Whether a change is approved stays your decision."),
    el("p", {}, el("a", { href: "${AI_GUIDE}", target: "_blank", rel: "noreferrer" }, "Read the guide it gets"))));
}

/** The home on a phone, with alerts. The app and the guides say the same. */
const ON_PHONE = ${JSON.stringify(ON_PHONE)}, PHONE_FOR_AI = ${JSON.stringify(textForAi(PHONE_FOR_AI))};
function phonePage() {
  main.className = "form";
  const address = el("pre", {}, location.origin), text = el("pre", {}, PHONE_FOR_AI);
  const steps = (title, all) => [el("h2", {}, title), el("ol", {}, all.map((s) => el("li", {}, s)))];
  main.replaceChildren(el("section", {}, el("h1", {}, "Your home on your phone"),
    el("p", {}, "Give out work, answer your teams and get alerts on your phone. A computer still does the work."),
    el("p", { class: "soft" }, "Your home's address"), address, copyButton("Copy the address", location.origin, address),
    steps("On an iPhone", ON_PHONE.iphone), steps("On an Android phone", ON_PHONE.android), steps("Then turn on alerts", ON_PHONE.alerts)),
  el("section", {}, el("h2", {}, "Or let your AI app lead you"), el("p", {}, "Copy this text and paste it into Claude, ChatGPT, Grok or another AI app. Never give it a password, a key or a code."),
    text, el("div", { class: "buttons" }, copyButton("Copy the text", PHONE_FOR_AI, text, "main"), button("#/", "Back"))));
}

/** The user's own Claude or ChatGPT: where it is connected, and what it may see. */
function claudeBox(o) {
  return el("section", {}, el("h2", {}, "Give work from your AI app"),
    el("p", { class: o.claude.length ? "soft" : "" }, "Give your teams work and read results from your own Claude or ChatGPT. That app doesn't do the work: your computers do, or your home with a key of its own when none is on."),
    o.claude.length ? el("ul", {}, o.claude.map((a) => el("li", {}, el("div", { class: "row" }, el("h3", {}, a.name), tag("online", "Connected")),
    el("p", {}, a.clients.length ? "Sees " + list(o.clients.filter((c) => a.clients.includes(c.id)).map((c) => c.name)) + "." : "Sees no client.", a.suggest ? " May suggest teams." : ""),
    el("p", { class: "soft" }, "Gave " + a.today + " of at most " + plural(a.perDay, "piece") + " of work in 24 hours · " + (a.usedAt ? "last used " + time(a.usedAt) : "connected " + time(a.madeAt))),
    el("div", { class: "buttons" }, button("#/claude/" + a.id, "Change"),
      el("button", { class: "quiet", onclick: ask("Disconnect " + a.name + "? It can't see your teams any more. Work it gave goes on.", () => api("edit/remove-claude", { id: a.id })) }, "Disconnect"))))) : null,
    el("div", { class: "buttons" }, button("#/claude", "Connect Claude"), button("#/chatgpt", "Connect ChatGPT")));
}
function connectClaudePage() {
  main.className = "form";
  const b = (s) => el("strong", {}, s), at = location.origin + "/claude", address = el("pre", {}, at), line = "claude mcp add --transport http ringkeeper-agents " + at, command = el("pre", {}, line), then = "claude mcp login ringkeeper-agents", login = el("pre", {}, then);
  main.replaceChildren(el("section", {}, el("h1", {}, "Connect Claude"),
    el("p", {}, "Then you can ask Claude to give a team work, to see how it goes, and to read what the team made."),
    el("p", { class: "soft" }, "Your home's address for Claude"), address, copyButton("Copy the address", at, address, "main"),
    el("ol", {}, [
      [el("a", { href: "https://claude.ai/customize/connectors", target: "_blank", rel: "noreferrer" }, "Open Claude's connector page"), ". Sign in there if it asks."],
      ["Press ", b("+ Add"), ", then ", b("Add custom connector"), "."],
      ["Paste the address and press ", b("Continue"), ". Name it Ringkeeper Agents."],
      ["For the sign-in, choose ", b("OAuth"), " and ", b("Automatic registration (DCR)"), ". Press ", b("Add"), "."],
      ["Press ", b("Connect"), ". Your home opens: sign in, tick the clients Claude may see, and press ", b("Allow"), "."],
      ["In a new chat, ask: Which Ringkeeper teams do I have?"],
    ].map((s) => el("li", {}, ...s))),
    el("p", { class: "soft" }, "If Claude doesn't see your teams, press + in the chat, then Connectors, and turn on Ringkeeper Agents. On a Team or Enterprise plan an owner adds the connector first."),
    el("p", {}, "It then works in Claude in the browser, on the computer and on the phone. When Claude asks whether it may give a team work, read first what it wants to send."),
    el("details", {}, el("summary", {}, "In Claude Code"), el("p", {}, "Run these two in a terminal, one after the other. The second one opens your home, to sign in and choose the clients."), command, copyButton("Copy the first", line, command), login, copyButton("Copy the second", then, login)),
    el("div", { class: "buttons" }, button("#/", "Back"))));
}
function connectChatgptPage() {
  main.className = "form";
  const b = (s) => el("strong", {}, s), at = location.origin + "/claude", address = el("pre", {}, at);
  main.replaceChildren(el("section", {}, el("h1", {}, "Connect ChatGPT"),
    el("p", {}, "Then you can ask ChatGPT to give a team work, to see how it goes, and to read what the team made."),
    el("p", {}, "OpenAI describes this for the Business, Enterprise and Edu plans, in the browser. On Business an owner or admin does it. For other plans it doesn't say. This hasn't been tried with the real ChatGPT yet."),
    el("p", { class: "soft" }, "Your home's address. It is the same one as for Claude"), address, copyButton("Copy the address", at, address, "main"),
    el("ol", {}, [
      [el("a", { href: "https://chatgpt.com/plugins", target: "_blank", rel: "noreferrer" }, "Open ChatGPT's page for plugins"), ". Sign in there if it asks."],
      ["Press the ", b("plus"), " button, then ", b("Add custom MCP server"), "."],
      ["Name it Ringkeeper Agents. Under ", b("Connection"), ", paste the address."],
      ["For the sign-in, choose ", b("OAuth"), "."],
      ["Tick ", b("I understand and want to continue"), " and press ", b("Create as a plugin"), "."],
      ["When your home opens, sign in, tick the clients ChatGPT may see, and press ", b("Allow"), "."],
      ["In a new chat, type @, choose Ringkeeper Agents, and ask: Which teams do I have?"],
    ].map((s) => el("li", {}, ...s))),
    el("p", {}, "Choose it with @ in each message that needs it. When ChatGPT asks whether it may give a team work, read first what it wants to send."),
    el("div", { class: "buttons" }, button("#/", "Back"))));
}
function claudeForm(o, id) {
  const a = o.claude.find((x) => x.id === id);
  if (!a) throw new Error("That isn't connected any more.");
  form("What " + a.name + " may see", "#/", "Save", [
    { note: "It can see these clients' teams, give them work and read results, also of work it didn't give." },
    ...o.clients.map((c) => ({ name: "c" + c.id, type: "checkbox", label: c.name, value: a.clients.includes(c.id) })),
    { name: "suggest", type: "checkbox", label: "It may suggest teams and changes to them", value: a.suggest, hint: "Then it can also see how these clients' teams are set up. A suggestion changes nothing until you save it here. If it isn't offered there, start a new chat." },
    { name: "perDay", label: "Pieces of work it may give in 24 hours", type: "number", min: 1, most: 100, value: a.perDay, hint: "Each one uses your AI plans or keys." },
  ], (v) => api("edit/save-claude", { id, clients: o.clients.filter((c) => v["c" + c.id]).map((c) => c.id), perDay: v.perDay, suggest: v.suggest }));
}

/** The home's own work: only with keys the user added, and only while no computer could do it. */
function ownBox(o) {
  const w = o.own, words = (k) => [k.model, k.spent].filter(Boolean).join(" · ");
  const paid = w && (w.dollars >= 0.01 || !w.dollars ? "$" + w.dollars.toFixed(2) : "less than $0.01");
  const cost = w && w.questions ? "This month: " + plural(w.questions, "question") + ", " + (w.unknown === w.questions ? "cost unknown" : paid + (w.unknown ? ", and " + w.unknown + " more with an unknown cost" : "")) + "." : "";
  return el("section", {}, el("h2", {}, "When no computer is on"), w ? [
    el("div", { class: "row" }, el("h3", {}, "Your home works by itself"), w.problem ? tag("stuck", "Needs attention") : tag("online", w.doing.startsWith("Working") ? "Working" : "Ready")),
    w.doing ? el("p", {}, w.doing) : null, cost ? el("p", {}, cost) : null, w.problem ? el("p", {}, w.problem) : null,
    w.problem ? el("button", { onclick: act(() => api("helpers/" + w.id + "/try-again", {})) }, "Try again") : null,
    el("ul", {}, w.keys.map((k) => el("li", {}, el("h3", {}, k.ai), words(k) ? el("p", { class: "soft" }, words(k)) : null,
      el("div", { class: "buttons" }, button("#/own/" + encodeURIComponent(k.ai), "Change"),
        el("button", { class: "quiet", onclick: () => { if (confirm("Delete the " + k.ai + " key from your home?" + (w.keys.length > 1 ? "" : " Work then waits for a computer."))) act(() => api("own/off", { ai: k.ai }))(); } }, "Delete the key"))))),
    w.keys.length < o.ownAis.length ? el("div", { class: "buttons" }, button("#/own", "Add another key")) : null,
  ] : [el("p", {}, "Work waits until one is on. Or your home can go on by itself, with a key of yours for " + either(o.ownAis.filter((a) => !a.ai.endsWith("free key")).map((a) => a.ai)) + ". You pay that company for each question."), el("div", { class: "buttons" }, button("#/own", "Add a key"))]);
}
const either = (all) => all.length < 2 ? all.join("") : all.slice(0, -1).join(", ") + " or " + all.at(-1);
const OWN_NAMES = { OpenAI: "OpenAI, the models of ChatGPT", OpenRouter: "OpenRouter, one key for many AIs" };
/** ai: the one whose key is changed. Without it, one is added. */
function ownForm(o, ai) {
  const has = o.own ? o.own.keys : [], now = has.find((k) => k.ai === ai), all = o.ownAis.filter((a) => now ? a.ai === ai : !has.some((k) => k.ai === a.ai));
  if ((ai && !now) || !all.length) { location.hash = "#/"; return; }
  const seen = (which) => now ? {} : { after: "ai", when: (i) => all.some((a) => a.ai === i.ai.value && which(a)) }, some = (which) => all.some(which);
  const router = (a) => a.ai === "OpenRouter", counted = (a) => a.counted, clients = (a) => !a.learns;
  form(now ? "The " + ai + " key" : "Work without a computer", "#/", now ? "Save" : "Add the key", [
    { note: "When no computer that could do a job is on for a minute, your home asks the AI itself. A member who may use the web can then open public pages too, but not search or read PDFs there, and a site can see the address of your home. Work that needs a client's tools, or changes something, still waits for a computer." },
    now ? null : { name: "ai", label: "AI", value: all[0].ai, options: all.map((a) => ({ value: a.ai, text: OWN_NAMES[a.ai] || a.ai })), hint: "A ChatGPT or Claude plan can't do this: each works only in its own program on a computer. A key is paid for by use, apart from any plan." },
    ...all.map((a) => ({ note: [a.data + " ", el("a", { href: a.page, target: "_blank", rel: "noopener noreferrer" }, "Make a key")], ...seen((x) => x === a) })),
    { name: "key", label: "Key", type: "password", max: 1000, optional: !!now, hint: (now ? "Leave this empty to keep the one that is there. " : "Make one just for this. ") + "Your home keeps it locked and never shows it again." },
    some(router) && { name: "model", label: "Model", max: 120, optional: true, value: now ? now.model : "", hint: "Its name on openrouter.ai/models, such as maker/model. Each question costs what that page says. Give the key a spending limit there too: without one it isn't taken.", ...seen(router) },
    some(counted) && { name: "limit", label: "It may spend at most, in US dollars", type: "number", min: 1, most: 1000, optional: true, value: "", hint: (now && now.limit ? "Leave this empty to keep the limit of $" + now.limit.toFixed(2) + ". A new one starts the count again. " : "") + "Your home counts what each question costs and stops before that.", ...seen(counted) },
    some(clients) && { note: "With the key here, teams for your own work may use it. A client's team may only once you tick this AI there, under Change name, limits and AIs.", ...seen(clients) },
  ], (v) => api("own", { ai: now ? ai : v.ai, key: v.key, model: v.model || "", limit: v.limit || 0 }).then(() => "#/"));
}

/** From the bottom of the page to the card at the top, opened. */
function showNews() {
  const card = document.getElementById("new-version");
  if (!card) return;
  const about = card.querySelector("details");
  if (about) about.open = true;
  card.scrollIntoView({ block: "center" });
  card.focus({ preventScroll: true });
}
/** Only while there is a newer version. */
function updateBox(u) {
  if (!u.newest) return null;
  const about = u.newest.about ? el("details", {}, el("summary", {}, "What is new"), formatted(u.newest.about)) : null;
  if (u.doing === "updating") return el("section", {}, el("h2", {}, "Updating your home"), el("p", {}, "Version " + u.newest.version + " is on its way. It takes a few minutes. Your teams go on, and nothing is lost. Reload this page then."));
  return el("section", { id: "new-version", tabindex: "-1" }, el("h2", {}, "Version " + u.newest.version + " is ready"), about,
    u.doing === "late" ? el("p", {}, "The last update didn't arrive. Your home goes on as it is. In Cloudflare, open your home, then Deployments, and press Build next to the newest one to see why. Or try again.") : el("p", {}, "Your teams, work and settings stay as they are."),
    el("div", { class: "buttons" }, updateButton(u)));
}
const updateButton = (u) => u.linked ? el("button", { class: "main", onclick: act(() => api("updates/update", {})) }, "Update") : button("#/updates", "How to update");
/** What the user was told after asking for a newer version. It stays while the page refreshes. */
let heard = "";
async function lookNow(e) {
  // A newer version also shows at the top, which moves everything below it. The user goes on seeing what was pressed.
  const place = () => document.getElementById("this-home").getBoundingClientRect().top, was = place();
  e.target.disabled = true;
  e.target.textContent = "Looking…";
  heard = "";
  await act(async () => {
    const u = await api("updates/look-now", {});
    if (!u.newest) heard = "It is the newest.";
  })();
  if (document.getElementById("this-home")) scrollBy(0, place() - was);
}
const homeBox = (u) => el("section", { id: "this-home" }, el("h2", {}, "This home"), el("p", {}, "Save everything in one file, or restore it."), el("div", { class: "buttons" }, button("#/home-file", "Save or restore")),
  el("p", { class: "soft", role: "status" }, "Version " + u.version + ". " + (u.newest ? "Version " + u.newest.version + (u.doing === "updating" ? " is on its way." : " is ready.") : heard || "A newer one shows up here by itself.")),
  u.newest && u.doing === "updating" ? null : el("div", { class: "buttons" }, u.newest ? updateButton(u) : el("button", { onclick: lookNow }, "Look for a newer version"), u.newest && u.newest.about ? el("button", { onclick: showNews }, "See what is new") : null), el("p", {}, el("a", { href: "#/updates" }, "Updates")), el("p", {}, el("a", { href: "#/with-ai" }, "Set up with your AI app")), el("p", {}, el("a", { href: "#/models" }, "AI models")));
const updatesPage = (u) => form("Updates", "#/", u.linked ? "Replace the link" : "Add the link", [
  { note: "Your home has version " + u.version + ". " + (u.newest ? "Version " + u.newest.version + " is ready." : "No newer one is known.") + (u.linked ? " A build link is added, so you can update from the first page." : "") },
  { note: "To update with one button, make a private build link once. In Cloudflare open Workers & Pages, choose your home, then Settings, Builds, Deploy Hooks. Press Add, give it any name, choose the branch main, press Save and copy the link." },
  { name: "link", label: "The build link", type: "password", max: 400, hint: "It can only build your home again, nothing else. Your home keeps it locked and never shows it again." },
  { note: "Without a link: on GitHub open your own copy of the home, open README.md, press the pencil, add a word and press Commit changes. Cloudflare then builds your home again, with the newest version. Leave the other files as they are." },
], (v) => api("updates/link", v).then(() => "#/"));

// ---------- The page about AI models ----------

/** Which kind of job the user filters by. Empty: all. */
let jobKind = "", modelsDrawn = "", modelsHeard = "";
const cents = (d) => d >= 1 ? "$" + d.toFixed(2) : (d < 0.1 ? Number((d * 100).toFixed(1)) : Math.round(d * 100)) + " cents";
const money = (d) => "$" + (Number.isInteger(d) || !Number.isInteger(Math.round(d * 1e6) / 1e4) ? d : d.toFixed(2));
const perMillion = (p) => money(p.in) + " in and " + money(p.out) + " out for a million tokens";
const dayOf = (day) => new Date(day + "T12:00:00").toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
const FITS = { good: "Good fit", could: "Could work", no: "Not a fit", "not known": "Not known" };
const WAYS = { plan: "With your plan, through ", key: "With a key for ", OpenRouter: "With a key for ", computer: "On your computer, with " };
const HAPPENED = { new: "New", price: "Price changed", ending: "Being shut down", data: "Data rules changed" };
/** Who says it, each with a link to where. */
const whoSays = (n, from) => from.map((k) => [" ", el("a", { class: "soft", href: n.sources[k].url, target: "_blank", rel: "noopener noreferrer" }, n.sources[k].by === "vendor" ? "the vendor says" : "tested by others")]).flat();
const byWhom = (x) => [x.by.length ? "Used by " + x.by.join(", ") + "." : "", x.backup.length ? "A backup for " + x.backup.join(", ") + "." : ""].filter(Boolean).join(" ");

/** What a typical job costs with a new model, next to what the agents use now. */
function costLines(m, n) {
  const mine = n.ways.map((w) => w.cost !== null ? "about " + cents(w.cost) + " with " + w.ai : w.by === "plan" ? "a part of your " + w.ai + " plan's limit, no dollars" : w.by === "computer" ? "nothing on your computer" : "an unknown amount with " + w.ai);
  const now = m.used.filter((u) => u.by.length), name = (u) => u.name, on = (paid) => now.filter((u) => u.paid === paid), all = (list) => list.length > 1 ? list.slice(0, -1).join(", ") + " and " + list.at(-1) : list.join("");
  const plan = on("plan"), key = on("key"), here = on("computer");
  return [el("p", {}, el("strong", {}, "A typical job costs " + either(mine) + ".")),
    now.length ? el("p", { class: "soft" }, "Your agents now: " + [
      plan.length ? all(plan.map(name)) + (plan.length > 1 ? " run" : " runs") + " on your plan. There a cheaper model saves a part of the limit, not dollars" : "",
      ...key.map((u) => name(u) + " costs " + (u.cost === null ? "an unknown amount" : "about " + cents(u.cost)) + " with " + u.ai),
      here.length ? all(here.map(name)) + " on your computer, for nothing" : ""].filter(Boolean).join(". ") + ".") : null];
}

function modelCard(m, n) {
  const key = "model/" + n.id, known = { yes: "yes", no: "no", "not known": "not known" };
  const line = (title, ...rest) => [el("dt", {}, title), ...rest.filter(Boolean).map((r) => el("dd", {}, r))];
  const events = n.happened.filter((h) => h.what !== "new" || n.fresh);
  const job = (k) => [el("strong", {}, FITS[n.jobs[k].fit] + ". "), n.jobs[k].why, ...whoSays(n, n.jobs[k].from)];
  return el("li", { id: key }, el("div", { class: "row" }, el("h3", {}, n.model), el("span", {}, events.map((h) => [tag(h.what === "new" ? "online" : "asking", HAPPENED[h.what]), " "]).flat())),
    el("p", { class: "soft" }, n.vendor + (byWhom(n) ? " · " + byWhom(n) : "")), el("p", {}, n.advice),
    n.unsure ? el("p", { class: "soft" }, "Claude's program on your computer picks the version. Which one it was shows here after the next work.") : null,
    events.filter((h) => h.what !== "new").map((h) => el("p", {}, h.text, whoSays(n, h.from))),
    jobKind ? el("p", {}, job(jobKind)) : null, n.group === "new" ? costLines(m, n) : null,
    n.old ? el("p", {}, "This note was last checked on " + dayOf(n.checked) + ". It may be out of date.") : null,
    el("details", { open: opened.has(key), ontoggle: (e) => { e.target.open ? opened.add(key) : opened.delete(key); } }, el("summary", {}, "More about " + n.model), el("dl", { class: "details" },
      line("How you get it", ...n.ways.map((w) => WAYS[w.by] + w.ai + ". " + (w.can === "yes" ? "This app can use it." : w.can === "no" ? "This app can't use it yet." : "Whether this app can use it isn't known."))),
      line("What happened", ...(n.happened.length ? n.happened.map((h) => [h.text, ...whoSays(n, h.from)]) : ["When it came out isn't known."])),
      line("Price", n.price ? [perMillion(n.price) + "." + (n.price.more && " " + n.price.more), ...whoSays(n, n.price.from)] : "Not known.", ...n.ways.filter((w) => w.counts).map((w) => "With " + w.ai + " this app counts " + perMillion(w.counts) + ", to be on the safe side.")),
      line("How much text at once", n.size ? [n.size.in.toLocaleString() + " tokens in, " + (n.size.out ? n.size.out.toLocaleString() + " out." : "how much out isn't known."), ...whoSays(n, n.size.from)] : "Not known."),
      line("What it can do", n.can ? ["Use tools: " + known[n.can.tools] + ". Answers in a fixed form: " + known[n.can.shape] + ". Look at pictures: " + known[n.can.pictures] + ". How hard it thinks: " + n.can.efforts + ".", ...whoSays(n, n.can.from)] : "Not known."),
      line("Good at", ...(n.good.length ? n.good.map((x) => [x.text, ...whoSays(n, x.from)]) : ["Not known."])), line("Weak at", ...(n.weak.length ? n.weak.map((x) => [x.text, ...whoSays(n, x.from)]) : ["Not known."])),
      Object.entries(m.jobs).map(([k, name]) => line(name, job(k))).flat(),
      n.ways.map((w) => line("Your data with " + w.ai, w.data, w.clients)).flat(),
      line("Where this comes from", ...Object.values(n.sources).map((s) => [el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, s.url.replace(/^https:\/\/(www\.)?/, "")), " " + (s.by === "vendor" ? "The vendor." : "Others, who tested it.") + " Read on " + dayOf(s.day) + "."])))));
}

/** It only informs: nothing here changes a model. */
function modelsPage(m) {
  const now = JSON.stringify([m, jobKind, modelsHeard]);
  // A redraw would close the list the user is choosing from.
  if (now === modelsDrawn && document.getElementById("models")) return;
  modelsDrawn = now;
  main.className = "form";
  const fits = (n) => !jobKind || ["good", "could"].includes(n.jobs[jobKind].fit);
  const group = (name, title, more) => {
    const all = m.notes.filter((n) => n.group === name), left = all.filter((n) => !fits(n)).map((n) => n.model + " (" + FITS[n.jobs[jobKind].fit].toLowerCase() + ")");
    return all.length || more.length ? el("section", {}, el("h2", {}, title), el("ul", {}, all.filter(fits).map((n) => modelCard(m, n)), more), left.length ? el("p", { class: "soft" }, "Left out for this kind of job: " + left.join(", ") + ".") : null) : null;
  };
  const bare = m.used.filter((u) => !u.noted).map((u) => el("li", {}, el("h3", {}, u.name), el("p", { class: "soft" }, u.ai + " · " + byWhom(u)), el("p", {}, u.why)));
  const pick = el("select", { id: "job-kind", onchange: (e) => { jobKind = e.target.value; modelsPage(m); document.getElementById("job-kind").focus(); } }, el("option", { value: "" }, "All"), Object.entries(m.jobs).map(([k, name]) => el("option", { value: k, selected: k === jobKind }, name)));
  const trouble = { down: "GitHub couldn't be reached last time, so these are the ones from before.", broken: "The newest ones can't be read, so these are the ones from before.", newer: "The newest ones need a newer version of your home. Until then these stay." }[m.trouble] || "";
  const look = el("button", { onclick: async () => {
    look.disabled = true; look.textContent = "Looking…"; modelsHeard = "";
    try { say(""); await api("models/look", {}); modelsHeard = "You have the newest notes."; } catch (e) { say(e.message); window.scrollTo(0, 0); }
    modelsDrawn = "";
    await show();
  } }, "Look for newer notes");
  main.replaceChildren(el("section", { id: "models" }, el("h1", {}, "AI models"),
    el("p", {}, "These notes come from documentation and published tests, not from your own work."),
    el("p", {}, "Nothing changes here. To change a model, open the team's page and press Change next to the agent."),
    el("p", { class: "soft" }, "\u201cThe vendor says\u201d is what the maker claims, and no proof. Most tests by others let the model think harder than this app does. A typical job here is " + m.typical.in.toLocaleString() + " tokens in and " + m.typical.out.toLocaleString() + " out, with the thinking counted."),
    m.notes.length ? [el("label", { for: "job-kind" }, "Kind of job"), pick] : null,
    el("p", { class: "soft", role: "status" }, m.at ? "Read from GitHub on " + time(m.at) + ". " + trouble : trouble ? "No notes yet. GitHub couldn't be reached, or the notes can't be read." : "No notes yet. Your home is getting them from GitHub.", modelsHeard ? " " + modelsHeard : ""),
    el("div", { class: "buttons" }, look, button("#/", "Back"))),
  ...[group("used", "Your agents use now", bare), group("new", "New", []), group("other", "Others", [])].filter(Boolean));
}

/** One line on the first page, only when it matters to this user. */
const modelLineBox = (l) => l ? el("section", {}, el("p", {}, l.text), el("div", { class: "buttons" }, button("#/models", "AI models"), el("button", { onclick: act(() => api("updates/close-line", { keys: l.keys })) }, "OK"))) : null;

const plural = (n, one) => n + " " + one + (n === 1 ? "" : "s");
const modelName = (models, ai, id) => id ? " (" + (((models[ai] || []).find((m) => m.id === id) || {}).name || id) + ")" : "";
const aiWords = (a, models) => a.mainAi === "any" ? "any AI" : a.mainAi + modelName(models, a.mainAi, a.mainModel) + a.backups.map((b) => ", then " + b.ai + modelName(models, b.ai, b.model)).join("");
const LEVELS = { light: "Light", standard: "Standard", strong: "Strong" };
const sendBackWords = ({ sendBacks: n, alone }) => n ? "A result is sent back at most " + plural(n, "time") + ", then " + (alone ? "it is used and the answer says so" : "you decide") : alone ? "A result that isn't right is used, and the answer says so" : "You decide about each result that isn't right";
const button = (href, text) => el("a", { class: "button", href }, text);

const URGENT = "If an AI has a problem, its backup goes on at once. Otherwise that AI is tried again for 10 minutes first.";
const ALONE = "If a result is still sent back after the last try, the team uses it and goes on, and the answer says so. The lead asks you nothing. A change to a client's tools still waits for you then.";
let urgent = false;
/** The user's choice for this one request. null: as the team does it. */
let alone = null;
/** Which team to ask. With more than one client, the client is picked first, and only its teams are offered. */
const plainLetters = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** What has every typed word in its name or in the client's. A choice such as "A new client" is always there. */
const matching = (all, typed) => { const words = plainLetters(typed).split(/\s+/).filter(Boolean); return all.filter((o) => o.value === "new" || words.every((w) => plainLetters(o.text + " " + o.more).includes(w))); };

/** A drop-down to type in: it shows only what fits. The list itself stays behind it, so whoever reads its value finds it as before. */
function finder(pick) {
  const all = [...pick.options].map((o) => ({ value: o.value, text: o.text, more: o.dataset.more || "" })), id = pick.id;
  const chosen = () => { const o = all.find((x) => x.value === pick.value); return o ? o.text + (o.more ? ", for " + o.more : "") : ""; };
  let fits = [], at = -1;
  const box = el("input", { id, type: "text", role: "combobox", autocomplete: "off", spellcheck: "false", "aria-expanded": "false", "aria-controls": id + "-list", "aria-autocomplete": "list" });
  // What is chosen isn't something typed. Without the second value, a page with this box never loaded again after an update.
  const settle = () => { box.value = box.defaultValue = chosen(); };
  const menu = el("ul", { id: id + "-list", role: "listbox", hidden: true, onmousedown: (e) => e.preventDefault() });
  const mark = (n) => {
    at = n;
    [...menu.children].forEach((li, k) => { if (li.id) li.setAttribute("aria-selected", String(k === n)); });
    if (n < 0) return box.removeAttribute("aria-activedescendant");
    box.setAttribute("aria-activedescendant", id + "-" + n);
    menu.children[n].scrollIntoView({ block: "nearest" });
  };
  const close = () => { menu.hidden = true; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); settle(); };
  const take = (o) => { pick.value = o.value; close(); pick.dispatchEvent(new Event("change")); };
  const open = (typed) => {
    fits = matching(all, typed);
    menu.replaceChildren(...fits.map((o, n) => el("li", { id: id + "-" + n, role: "option", onclick: () => take(o) }, o.text, o.more ? el("span", { class: "soft" }, o.more) : null)), ...(fits.length ? [] : [el("li", { class: "soft" }, "Nothing fits. Type less, or another name.")]));
    menu.hidden = false;
    box.setAttribute("aria-expanded", "true");
    mark(typed ? (fits.length ? 0 : -1) : fits.findIndex((o) => o.value === pick.value));
  };
  box.addEventListener("focus", () => { open(""); box.select(); });
  box.addEventListener("click", () => { if (menu.hidden) { open(""); box.select(); } });
  box.addEventListener("input", () => open(box.value));
  box.addEventListener("blur", close);
  box.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (menu.hidden) open(""); else if (fits.length) mark((at + (e.key === "ArrowDown" ? 1 : -1) + fits.length) % fits.length); }
    else if (e.key === "Enter" && !menu.hidden) { e.preventDefault(); if (fits[at]) take(fits[at]); }
    else if (e.key === "Escape" && !menu.hidden) { e.preventDefault(); close(); }
  });
  pick.removeAttribute("id");
  pick.hidden = true;
  settle();
  return el("div", { class: "finder" }, box, menu, pick);
}

/** One box for all teams. It finds them by their own name and by their client's. */
function teamPick(teams, id, changed) {
  const several = new Set(teams.map((t) => t.clientId)).size > 1;
  const team = el("select", { id: "team", onchange: () => changed(Number(team.value)) }, teams.map((t) => el("option", { value: t.id, selected: t.id === id, "data-more": several ? t.client : null }, t.name)));
  return [el("label", { for: "team" }, several ? "Team. Type a part of its name or its client's" : "Team"), finder(team)];
}

const SPEAK = "Type, or press the microphone and speak. Your own Cloudflare account turns it into text and keeps no recording.";
/** A recording is going on, or its text is on the way. */
let speaking = false;
/** Files and pictures for the next request: { name, kind, text or picture, reading, why }. why: it can't be read. */
let added = [];
const TAKES = ".pdf,.docx,.xlsx,.docm,.xlsm,.txt,.md,.csv,.tsv,.json,.html,.xml,.yaml,.yml,.log,text/*,image/jpeg,image/png,image/webp,image/gif,image/heic";
/** What was recorded, as the home takes it: a WAV file with one channel at 16,000 a second, in base64. At most two minutes. */
async function soundOf(blob) {
  const s = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer());
  const n = Math.min(s.length, 120 * 16000), v = new DataView(new ArrayBuffer(44 + n * 2)), all = Array.from({ length: s.numberOfChannels }, (_, i) => s.getChannelData(i));
  const word = (at, w) => [...w].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); word(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { let x = 0; for (const c of all) x += c[i]; v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x / all.length)) * 32767, true); }
  return new Promise((done, no) => { const r = new FileReader(); r.onload = () => done(r.result.slice(r.result.indexOf(",") + 1)); r.onerror = no; r.readAsDataURL(new Blob([v.buffer])); });
}
/** The microphone, the square and the cross: lines on a field of 24 by 24. */
const icon = (lines) => {
  const make = (tag, all) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(all)) n.setAttribute(k, v); return n; };
  const s = make("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  s.append(make("path", { d: lines }));
  return s;
};
const MIC = "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3", SQUARE = "M7 7h10v10H7z", CROSS = "M6 6l12 12M18 6L6 18", CLIP = "M19.5 11.5l-7.6 7.6a4.6 4.6 0 0 1-6.5-6.5l8.1-8.1a3.1 3.1 0 0 1 4.4 4.4l-8 8a1.6 1.6 0 0 1-2.3-2.3l7.2-7.2";
/** The paperclip: a button, the line with what was added, and what takes files that are dropped or pasted. changed: called after each change. */
function clip(changed) {
  const row = el("div", { class: "chips" }), pick = el("input", { type: "file", multiple: true, accept: TAKES, hidden: true, "aria-label": "Add files or pictures" });
  const show = () => {
    row.replaceChildren(...added.map((f) => el("span", { class: f.why ? "chip bad" : "chip" }, el("span", { class: "name", title: f.name }, f.name), el("span", { class: "soft" }, f.reading ? "Reading\u2026" : f.why ? "" : f.kind === "picture" ? "Picture" : size(f.text.length)),
      el("button", { type: "button", "aria-label": "Take out " + f.name, title: "Take out", onclick: () => { added = added.filter((x) => x !== f); show(); } }, icon(CROSS)), f.why ? el("span", { class: "why" }, f.why) : null)),
      added.length ? el("p", { class: "soft" }, "Only for this request. Of a document, only the text is sent. A key or password in a picture isn't noticed, so look first.") : "");
    changed();
  };
  const take = async (files) => {
    const free = 10 - added.length, fresh = files.slice(0, Math.max(free, 0)).map((from) => ({ from, name: from.name || "Picture", kind: /^image\/(?!svg)/.test(from.type) || /\.(jpe?g|png|webp|gif|heic)$/i.test(from.name) ? "picture" : "file", reading: true }));
    say(files.length > free ? "At most 10 files and pictures can go with one request." : "");
    added = added.concat(fresh); show();
    // One after the other: a phone has little memory.
    for (const f of fresh) {
      try {
        if (f.kind === "picture") f.picture = await readPicture(f.from); else { f.text = await readFile(f.from); if (!f.text.trim()) throw new Error("This file is empty."); if (f.text.length > 100000) throw new Error("This file holds more than 100,000 characters of text. Split it up, or save only the part the team needs."); }
      } catch (e) { f.why = e.message; }
      f.reading = false; delete f.from; show();
    }
  };
  pick.addEventListener("change", () => { const all = [...pick.files]; pick.value = ""; take(all); });
  const b = el("button", { type: "button", class: "clip", "aria-label": "Add files or pictures", title: "Add files or pictures", onclick: () => pick.click() }, icon(CLIP));
  const over = (field) => {
    const files = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    field.addEventListener("dragover", (e) => { if (files(e)) { e.preventDefault(); field.classList.add("over"); } });
    field.addEventListener("dragleave", (e) => { if (!field.contains(e.relatedTarget)) field.classList.remove("over"); });
    field.addEventListener("drop", (e) => { if (files(e)) { e.preventDefault(); field.classList.remove("over"); take([...e.dataTransfer.files]); } });
    // A copied table comes as text and as a picture: then the text counts.
    field.addEventListener("paste", (e) => { const c = e.clipboardData; if (c && c.files.length && !c.getData("text/plain")) { e.preventDefault(); take([...c.files]); } });
  };
  show();
  return { b: [pick, b], row, over };
}
/** The box with a paperclip and a microphone in it. hears: the home can turn speech into text. While the user talks, bars show how loud it is. The text goes to the end of what is in the box. Nothing is sent to a team by that. busy: hears when a recording starts and ends. */
function talkField(box, hears, changed) {
  const files = clip(changed), busy = changed;
  if (!hears || !navigator.mediaDevices || !window.MediaRecorder || !window.OfflineAudioContext) {
    const plain = el("div", { class: "field" }, box, files.row, el("div", { class: "tools" }, files.b));
    files.over(plain);
    return plain;
  }
  const line = el("p", { class: "hint", role: "status" }, SPEAK), bars = el("span", { class: "bars", "aria-hidden": "true" }, Array.from({ length: 120 }, () => el("i"))), time = el("span", { class: "soft", "aria-hidden": "true" });
  const mic = el("button", { type: "button", class: "mic" }), drop = el("button", { type: "button", class: "drop", "aria-label": "Throw the recording away", title: "Throw the recording away" }, icon(CROSS));
  const field = el("div", { class: "field" }, box, files.row, el("div", { class: "tools" }, bars, time, drop, files.b, mic));
  files.over(field);
  let going = null, thrown = false;
  // "": waiting for a press. hears: recording. works: the text is on its way.
  const turn = (to, said, clock) => {
    field.className = "field " + to; line.textContent = said; time.textContent = clock || "";
    const name = to === "hears" ? "Done speaking" : "Speak instead of typing";
    mic.replaceChildren(icon(to === "hears" ? SQUARE : MIC)); mic.setAttribute("aria-label", name); mic.title = name;
  };
  const over = (text) => { going = null; speaking = false; mic.disabled = false; turn("", text); busy(); };
  turn("", SPEAK);
  drop.onclick = () => { if (!going) return; thrown = true; going.stop(); mic.focus(); };
  field.addEventListener("keydown", (e) => { if (e.key === "Escape" && going) drop.onclick(); });
  mic.onclick = async () => {
    if (going) return going.stop();
    if (speaking) return;
    speaking = true; thrown = false; mic.disabled = true; busy(); line.textContent = "Allow the microphone if your browser asks.";
    let sound;
    try { sound = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { return over(e.name === "NotFoundError" ? "No microphone was found on this device." : "This page may not use the microphone. Allow it for this address in your browser's settings, then press the microphone again."); }
    const parts = [], began = Date.now(), r = new MediaRecorder(sound), loud = Array(120).fill(0);
    // Only for the bars. Where this doesn't work, they stay flat and the recording goes on.
    let ears = null, meter = null, wave = null, most = 0, silent = false;
    try { ears = new AudioContext(); meter = ears.createAnalyser(); meter.fftSize = 1024; wave = new Float32Array(1024); ears.createMediaStreamSource(sound).connect(meter); ears.resume().catch(() => {}); } catch { meter = null; }
    const LISTENS = "Listening. Press the square when you are done, or the cross to throw it away.";
    const tell = () => {
      const gone = Date.now() - began, s = Math.floor(gone / 1000);
      // The user went to another page, or it was two minutes.
      if (!mic.isConnected || s >= 120) return r.state === "recording" && r.stop();
      time.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
      if (!meter || ears.state !== "running") return;
      meter.getFloatTimeDomainData(wave);
      let sum = 0;
      for (const x of wave) sum += x * x;
      const now = Math.sqrt(sum / wave.length);
      most = Math.max(most, now); loud.shift(); loud.push(now);
      loud.forEach((x, i) => { bars.children[i].style.transform = "scaleY(" + Math.max(.1, Math.min(1, Math.sqrt(x) * 2.2)).toFixed(2) + ")"; });
      if (silent !== (gone > 3000 && most < .002)) { silent = !silent; line.textContent = silent ? "No sound is coming in. Check your microphone." : LISTENS; }
    };
    const tick = setInterval(tell, 80);
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = async () => {
      clearInterval(tick);
      for (const t of sound.getTracks()) t.stop();
      if (ears) ears.close().catch(() => {});
      for (const b of bars.children) b.style.transform = "";
      going = null;
      if (thrown || !mic.isConnected) return over(SPEAK);
      mic.disabled = true; turn("works", "Your words will be in the box in a moment.", "Turning it into text\u2026");
      try {
        const { text } = await api("hear", await soundOf(new Blob(parts, { type: r.mimeType })));
        draft = ((draft.trim() ? draft.trimEnd() + " " : "") + text).slice(0, 10000);
        const now = document.getElementById("ask");
        if (now) { now.value = draft; now.scrollTop = now.scrollHeight; }
        over("Look the text over before you ask the team.");
      } catch (e) { over(e.message); }
    };
    going = r; r.start(); mic.disabled = false; turn("hears", LISTENS); tell();
  };
  return el("div", {}, field, line);
}

function askBox(o) {
  if (!o.teams.length) return el("section", {}, el("h2", {}, "Ask a team"), el("p", {}, "You have no team yet."), button("#/new-team", "New team"));
  if (!o.teams.some((t) => t.id === teamId)) teamId = o.teams[0].id;
  const about = el("p", { class: "soft" });
  const tell = () => {
    const t = o.teams.find((x) => x.id === teamId);
    about.textContent = t.members.map((m) => m.name + (m.role === "reviewer" || (m.role === "lead" && m.name !== "Lead") ? " (" + m.role + ")" : "")).join(", ") +
      " · up to " + plural(t.limits.atOnce, "job") + " at the same time · stops after " + plural(t.limits.jobs, "job") + ", " + plural(t.limits.minutes, "minute") + " of work or " + plural(t.limits.waitingDays, "day") + " of waiting · " + sendBackWords({ ...t.limits, alone: alone === null ? t.limits.alone : alone }).toLowerCase();
    self.checked = alone === null ? !!t.limits.alone : alone;
  };
  const self = el("input", { id: "alone", type: "checkbox", onchange: () => { alone = self.checked; tell(); } });
  tell();
  const pick = teamPick(o.teams, teamId, (id) => { teamId = id; alone = null; once = newOnce(); tell(); });
  const box = el("textarea", { id: "ask", maxlength: 10000, placeholder: "For example: find 10 suppliers of paper bags" });
  box.value = draft;
  box.addEventListener("input", () => { draft = box.value; });
  const hurry = el("input", { id: "urgent", type: "checkbox", checked: urgent, onchange: () => { urgent = hurry.checked; } });
  const go = el("button", { class: "main", onclick: async () => {
    if (go.disabled) return;
    go.disabled = true;
    try {
      say("");
      const bad = added.find((f) => f.why);
      if (bad) throw new Error("Take out " + bad.name + " first: it couldn't be read.");
      const r = await api("runs", { team: teamId, request: draft, once, urgent, alone: self.checked, files: added.map((f) => ({ kind: f.kind, title: f.name, text: f.text, picture: f.picture })) }); draft = ""; added = []; urgent = false; alone = null; box.value = ""; once = newOnce(); location.hash = "#/work/" + r.id; }
    catch (e) { say(e.message); }
    go.disabled = false;
  } }, "Ask the team");
  return el("section", {}, el("h2", {}, "Ask a team"), ...pick, about,
    el("label", { for: "ask" }, "What should the team do?"), talkField(box, o.hears, () => { go.disabled = speaking || added.some((f) => f.reading); }),
    el("label", { class: "check", for: "urgent" }, hurry, "This is urgent"), el("p", { class: "hint" }, URGENT),
    el("label", { class: "check", for: "alone" }, self, "Finish without me"), el("p", { class: "hint" }, ALONE), go);
}

/** What the user folded or unfolded, by client. Without that, only a short list is open: one client with up to three teams. */
const folds = new Map();

/** Each client, and its teams folded under it. Every link says which of the two it is about. */
function teamList(o) {
  const few = o.clients.length === 1 && o.teams.length <= 3;
  return el("section", {}, el("h2", {}, "Clients and their teams"),
    o.clients.map((c) => {
      const mine = o.teams.filter((t) => t.clientId === c.id);
      const open = folds.has(c.id) ? folds.get(c.id) : few;
      return el("details", { class: "client", open, ontoggle: (e) => { if (e.target.open !== open || folds.has(c.id)) folds.set(c.id, e.target.open); } },
        el("summary", {}, el("h3", {}, c.name), el("span", { class: "soft" }, mine.length ? plural(mine.length, "team") : "No team yet")),
        el("div", { class: "under" }, mine.length ? el("ul", {}, mine.map((t) => el("li", {}, el("a", { href: "#/team/" + t.id }, t.name), el("p", { class: "soft" }, plural(t.members.filter((m) => m.role === "member").length, "member") + (t.members.some((m) => m.role === "reviewer") ? ", a lead and a reviewer" : " and a lead"))))) : el("p", { class: "soft" }, "No team yet."),
        el("div", { class: "row" }, el("a", { class: "button", href: "#/new-team/for/" + c.id, "aria-label": "Add a team for " + c.name }, "Add a team"), el("a", { href: "#/client/" + c.id, "aria-label": "Rename or delete the client " + c.name }, "Rename or delete client"))));
    }),
    el("div", { class: "buttons" }, button("#/new-team/for/new", "New client")));
}

// ---------- Projects ----------

const STEPS = { accepted: ["done", "Accepted"], check: ["asking", "Ready for you"], asks: ["asking", "Needs you"], working: ["working", "Working"], early: ["asking", "Stopped early"], waits: ["waiting", "Waits"], next: ["waiting", "Next"] };
const PROJECT = { new: ["waiting", "Not started"], going: ["working", "Going on"], paused: ["waiting", "Paused"], done: ["done", "Done"] };
const stepsDone = (n, all) => all ? n + " of " + plural(all, "step") + " accepted" : "No step yet";

/** How many projects the first page lists. The others are found by typing. */
const LISTED = 5;
/** Those that need the user or go on come first. The home sends the newest first, and that order stays among equals. */
const soonest = (p) => p.yours ? 0 : ["going", "paused", "new", "done"].indexOf(p.state) + 1;

/** All projects in a field to type in. The one that is picked opens. */
function projectPick(projects) {
  const pick = el("select", { id: "project", onchange: () => { location.hash = "#/project/" + pick.value; } }, projects.map((p) => el("option", { value: p.id, "data-more": p.client }, p.name)));
  pick.selectedIndex = -1;
  return [el("label", { for: "project" }, "Find a project. Type a part of its name or its client's"), finder(pick)];
}

/** Without a project it is only a word on what one is for. */
function projectList(o) {
  const add = o.teams.length ? el("div", { class: "buttons" }, button("#/new-project", "New project")) : null;
  if (!o.projects.length) return el("section", {}, el("h2", {}, "Projects"), el("p", {}, "For a goal that takes several teams of one client. You write the steps, and your home starts each one when the steps before it are accepted."), add);
  const sorted = o.projects.toSorted((a, b) => soonest(a) - soonest(b)), more = sorted.length > LISTED;
  return el("section", {}, el("h2", {}, "Projects"), more ? projectPick(sorted) : null, el("ul", {}, sorted.slice(0, LISTED).map((p) => el("li", {},
    el("div", { class: "row" }, el("a", { href: "#/project/" + p.id }, p.name), p.yours ? tag("asking") : tag(...PROJECT[p.state])),
    p.steps ? el("progress", { max: p.steps, value: p.accepted, "aria-label": stepsDone(p.accepted, p.steps) }) : null,
    el("p", { class: "soft" }, stepsDone(p.accepted, p.steps) + " · " + p.client + (p.yours ? " · " + (p.yours === 1 ? "one step needs you" : p.yours + " steps need you") : "")),
    p.state === "paused" && p.why ? el("p", {}, p.why) : null))), more ? el("p", { class: "soft" }, LISTED + " of " + sorted.length + " projects are shown. Find the others by name above.") : null, add);
}

/** What goes on without a step that never started. */
function cancelWords(p, s) {
  const later = p.steps.filter((x) => x.needs.includes(s.id)).map((x) => '"' + x.title + '"');
  return 'Cancel the step "' + s.title + '"? It is taken out of the project.' + (later.length ? " " + list(later) + (later.length > 1 ? " go" : " goes") + " on without it" + (p.state === "going" ? ", and may start right away." : ".") : "");
}

function stepBox(p, s, i) {
  const at = "#/project/" + p.id + "/step/" + s.id, name = (id) => p.steps.find((x) => x.id === id).title, send = (what, more) => act(() => api("edit/" + what, { id: s.id, ...more }));
  const key = "step:" + s.id, over = s.state === "check" || s.state === "early", old = s.tries.filter((t) => t.run !== s.run);
  return el("section", { id: "step-" + s.id }, el("div", { class: "row" }, el("h2", {}, (i + 1) + ". " + s.title), s.state === "working" && s.paused ? tag("waiting", "Paused") : tag(...STEPS[s.state])),
    el("p", { class: "soft" }, el("a", { href: "#/team/" + s.team.id }, s.team.name), s.needs.length ? " · after " + s.needs.map((n) => p.steps.findIndex((x) => x.id === n) + 1).join(", ") : "", s.byReviewer ? " · the reviewer's OK is enough" : ""),
    el("p", {}, s.says),
    s.run ? null : el("div", { class: "buttons" }, el("button", { onclick: ask(cancelWords(p, s), () => api("edit/remove-step", { id: s.id })) }, "Cancel this step")),
    over ? el("p", {}, el("strong", {}, "Done when: "), s.doneWhen) : null,
    s.answer ? start("answer:" + key + ":" + s.run, s.answer, formatted(s.answer), true) : null,
    over || s.state === "asks" || s.run ? el("div", { class: "buttons" },
      over && s.answer ? el("button", { class: "main", onclick: send("accept-step", { run: s.run }) }, "Accept") : null,
      s.run && s.state !== "working" && s.state !== "asks" ? button(at + "/back", "Send back") : null,
      button("#/work/" + s.run, s.state === "early" ? "Open its work, to let it go on" : "Open its work")) : null,
    el("details", { open: opened.has(key), ontoggle: (e) => { e.target.open ? opened.add(key) : opened.delete(key); } }, el("summary", {}, "The task and changes"),
      el("p", { class: "answer" }, s.request), over ? null : el("p", {}, el("strong", {}, "Done when: "), s.doneWhen),
      s.needs.length ? el("p", { class: "soft" }, "Waits for: " + s.needs.map(name).join(", ")) : null,
      old.length ? [el("p", { class: "soft" }, "Earlier times:"), el("ul", {}, old.map((t) => el("li", {}, el("a", { href: "#/work/" + t.run }, time(t.at)))))] : null,
      el("div", { class: "buttons" }, button(at, "Change"), i ? el("button", { onclick: send("move-step", { up: true }) }, "Move up") : null, i < p.steps.length - 1 ? el("button", { onclick: send("move-step", { up: false }) }, "Move down") : null,
        !s.run || s.state === "working" || s.state === "asks" ? null : el("button", { class: "quiet", onclick: ask("Remove this step? Its finished work stays in your home.", () => api("edit/remove-step", { id: s.id })) }, "Remove"))));
}

function projectPage(p) {
  const at = "#/project/" + p.id, done = p.steps.filter((s) => s.state === "accepted").length, u = p.used, mine = p.teams.filter((t) => t.used);
  const pause = (paused) => act(() => api("edit/pause-project", { id: p.id, paused }));
  const cost = !u.questions ? "" : u.unknown === u.questions ? "What they cost isn't known: a plan doesn't say it." : "Known cost: $" + u.dollars.toFixed(2) + (u.unknown ? ", without " + plural(u.unknown, "question") + " whose cost isn't known." : ".");
  main.className = "two";
  main.replaceChildren(
    el("div", { class: "col" },
      el("section", {}, el("div", { class: "row" }, el("h1", {}, p.name), tag(...PROJECT[p.state])), el("p", { class: "soft" }, "For " + p.client.name), start("goal:" + p.id, p.goal, el("p", { class: "answer" }, p.goal)),
        p.steps.length ? el("progress", { max: p.steps.length, value: done, "aria-label": stepsDone(done, p.steps.length) }) : null, el("p", {}, stepsDone(done, p.steps.length) + "."),
        p.state === "paused" && p.why ? el("p", {}, p.why) : null,
        el("p", { class: "soft" }, "Used so far: " + u.questions + " of " + plural(p.limits.questions, "question") + " to AIs, " + u.minutes + " of " + plural(p.limits.minutes, "minute") + " of work. " + cost),
        el("div", { class: "buttons" }, p.state === "going" ? el("button", { onclick: pause(true) }, "Pause") : p.state === "done" || !p.steps.length ? null : el("button", { class: "main", onclick: pause(false) }, p.state === "new" ? "Start" : "Go on"), button(at + "/change", "Change goal and limits"))),
      p.steps.map((s, i) => stepBox(p, s, i)),
      el("section", {}, p.steps.length ? null : el("p", {}, "Add the first step. A step is one piece of work for one team, and it can wait for others. Nothing starts before you press Start."), el("div", { class: "buttons" }, button(at + "/step/new", "Add a step")))),
    el("div", { class: "col" },
      mine.length ? el("section", {}, el("h2", {}, "Teams in this project"), el("ul", {}, mine.map((t) => el("li", {}, el("div", { class: "row" }, el("a", { href: "#/team/" + t.id }, t.name), t.paused ? tag("waiting", "Paused") : null),
        el("button", { class: "quiet", onclick: act(() => api("edit/pause-project-team", { id: p.id, team: t.id, paused: !t.paused })) }, t.paused ? "Let it go on" : "Pause it here")))),
        el("p", { class: "soft" }, "A pause lets a computer finish the job it is at. Then nothing new starts.")) : "",
      el("section", {}, el("h2", {}, "How it goes on"), el("p", { class: "soft" }, "Your home starts a step by itself once every step it waits for is accepted, and their results go along. That costs no question to an AI. One computer works for one team at a time, so two teams work at once only with two computers."),
        el("p", { class: "soft" }, "A change to anything outside always waits for your yes, also where the reviewer's OK is enough for the step.")),
      el("section", {}, el("h2", {}, "Delete this project"), el("p", {}, "Its goal and steps go. The finished work stays in your home."),
        el("button", { class: "quiet", onclick: ask("Delete the project " + p.name + "? That can't be undone.", async () => { await api("edit/remove-project", { id: p.id }); location.hash = "#/"; }) }, "Delete project"))));
}

/** Of the clients, only those with a team: a project needs one. */
function projectForm(o, p) {
  const can = o ? o.clients.filter((c) => o.teams.some((t) => t.clientId === c.id)) : [];
  form(p ? "Goal and limits" : "New project", p ? "#/project/" + p.id : "#/", p ? "Save" : "Next: the steps", [
    { name: "name", label: "Name of the project", max: 80, value: p && p.name },
    p ? null : { name: "client", find: true, label: "Which client is it for?", hint: "Only teams of this client can work on it.", value: String(can[0].id), options: can.map((c) => ({ value: String(c.id), text: c.name })) },
    { name: "goal", label: "What should be there at the end?", long: true, max: 4000, value: p && p.goal, hint: "Every team gets this with its step." },
    { name: "questions", label: "Most questions to AIs, for all teams together", type: "number", min: 1, most: 100000, value: p ? p.limits.questions : 100, hint: "A small step takes about 5 to 15. At the limit the project pauses. A job that is being worked on is still finished, so it can end a few questions higher." },
    { name: "minutes", label: "Most minutes of work, for all teams together", type: "number", min: 1, most: 100000, value: p ? p.limits.minutes : 300 },
  ], async (v) => "#/project/" + (await api("edit/save-project", { ...v, ...(p ? { id: p.id } : { client: Number(v.client) }) })).id);
}

function stepForm(p, id) {
  const s = p.steps.find((x) => x.id === id), all = p.steps.filter((x) => !s || (x.id !== s.id && !x.before.includes(s.id)));
  if (id !== null && !s) throw new Error("That step isn't here any more.");
  form(s ? "Change this step" : "Add a step", "#/project/" + p.id, "Save", [
    s && s.run && s.state !== "accepted" ? { note: "The work it has now goes on as it began. What you change counts from the next time." } : !s && p.state === "going" ? { note: "This project is going on, so the step starts as soon as you save it, unless it waits for another one." } : null,
    { name: "title", label: "Name of the step", max: 100, value: s && s.title },
    { name: "team", find: true, label: "Which team does it?", value: String(s ? s.team.id : p.teams[0].id), options: p.teams.map((t) => ({ value: String(t.id), text: t.name })) },
    { name: "request", label: "What should the team do?", long: true, max: 6000, value: s && s.request },
    { name: "doneWhen", label: "When does it count as done?", long: true, max: 3000, value: s && s.doneWhen, hint: "Write what you can check. The team and its reviewer get it too." },
    all.length ? { heading: "It waits for" } : null, all.length ? { note: "It starts when these are accepted, and gets their results. Without a tick it starts with the project." } : null,
    ...all.map((x) => ({ name: "need" + x.id, label: x.title, type: "checkbox", value: !!s && s.needs.includes(x.id) })),
    { heading: "Who accepts it" },
    { name: "byReviewer", label: "The reviewer's OK is enough", type: "checkbox", value: !!s && s.byReviewer, hint: "Without the tick, you look at it first. Leave it off for a step that checks another one: a good report can still say that something is wrong. A change to anything outside waits for you in any case." },
  ], (v) => api("edit/save-step", { ...(s ? { id: s.id } : { project: p.id }), title: v.title, team: Number(v.team), request: v.request, doneWhen: v.doneWhen, byReviewer: v.byReviewer, needs: all.filter((x) => v["need" + x.id]).map((x) => x.id) }));
}

/** What is wrong can lie in this step or in one it builds on. */
function backForm(p, id) {
  const s = p.steps.find((x) => x.id === id);
  if (!s || !s.run) throw new Error("There is nothing to send back any more.");
  const can = [s, ...p.steps.filter((x) => s.before.includes(x.id) && x.run)], later = (x) => p.steps.filter((y) => x.after.includes(y.id)).map((y) => y.title);
  form("Send back", "#/project/" + p.id, "Send back", [
    { name: "step", label: "Which step should be done again?", value: String(s.id), options: can.map((x) => ({ value: String(x.id), text: x.title + (x.id === s.id ? " (this one)" : "") + (later(x).length ? ". Then also: " + later(x).join(", ") : "") })), hint: "Steps built on it are done again after it. Every version stays in your home." },
    { name: "note", label: "What should be different?", long: true, max: 4000, hint: "The team gets this, its last version, and what this step said about it." },
  ], (v) => { const x = p.steps.find((y) => y.id === Number(v.step)); return api("edit/redo-step", { id: x.id, run: x.run, note: v.note, ...(x.id === s.id ? {} : { from: s.id }) }); });
}

// ---------- Setting up a team ----------

const size = (n) => n < 1000 ? plural(n, "character") : "about " + Math.round(n / 1000) + ",000 characters";
const ask = (question, fn) => () => { if (confirm(question)) act(fn)(); };

const ruleFrom = (r) => r.from ? el("p", { class: "soft" }, "From ", el("a", { href: "#/work/" + r.from.run }, aboutWords[r.from.about]), " · " + time(r.madeAt)) : null;
const ruleRow = (t, r) => el("li", {}, r.agent ? el("h3", {}, r.agent.name) : null, el("p", {}, r.text), ruleFrom(r), el("div", { class: "buttons" }, button("#/team/" + t.id + "/rule/" + r.id, "Change"),
  el("button", { class: "quiet", onclick: ask("Remove this rule?", () => api("edit/remove-rule", { team: t.id, id: r.id })) }, "Remove")));

function teamPage(t) {
  const at = "#/team/" + t.id;
  main.className = "two";
  main.replaceChildren(
    el("div", { class: "col" },
      el("section", {}, el("h1", {}, t.name), el("p", { class: "soft" }, "Client: " + t.client.name),
        t.mixed ? el("p", {}, el("strong", {}, "Good to know: "), list(t.mixed.web) + (t.mixed.web.length > 1 ? " read" : " reads") + " the web, and " + (t.mixed.client.length ? list(t.mixed.client) + " can look into the client's tools." : "a list of this team holds the client's data.") + " Your home never gives results, notes or rows with the client's data to who reads the web. But the lead sees both and writes the jobs in its own words, so it could still pass something on. Two teams keep it fully apart.") : null,
        el("div", { class: "buttons" }, el("button", { class: "main", onclick: () => { teamId = t.id; location.hash = "#/"; } }, "Ask this team"), button(at + "/name", "Rename team"),
          el("button", { class: "quiet", onclick: ask("Delete the team " + t.name + "? Its schedules, notes, files and lists are deleted too, and that can't be undone. Its finished work stays in your home, and you can delete that work by itself.", async () => { await api("edit/remove-team", { team: t.id }); location.hash = "#/"; }) }, "Delete team"))),
      el("section", {}, el("h2", {}, "Who is in it"), el("ul", {}, t.agents.map((a) => el("li", {},
        el("div", { class: "row" }, el("h3", {}, a.name), el("span", { class: "soft" }, ({ lead: "Lead", reviewer: "Reviewer" })[a.role] || "Member")),
        el("p", {}, a.instructions + (a.instructions.length === 300 ? "…" : "")),
        el("p", { class: "soft" }, LEVELS[a.level] + " · uses " + aiWords(a, t.models) + " · " + (a.skills.length ? "Skills: " + a.skills.join(", ") : "No skills") + " · version " + a.version),
        a.accounts.length ? el("p", { class: "soft" }, "Can look things up in: " + a.accounts.map((x) => x.name + (x.off.length ? " (" + x.off.length + " switched off)" : "")).join(", ")) : null,
        a.tools.length ? el("p", { class: "soft" }, lookUpWords(a.tools)) : null,
        a.pictures ? el("p", { class: "soft" }, "Can make pictures, with " + (a.mainAi === "OpenRouter" ? "OpenRouter" : "Codex")) : null,
        a.saves.length ? el("p", { class: "soft" }, "Saves without asking you: " + a.saves.map(toolWords).join(", ")) : null,
        stillAsks(t, a).some((n) => !a.saves.includes(n)) ? el("p", { class: "soft" }, "Can ask you to approve: " + stillAsks(t, a).filter((n) => !a.saves.includes(n)).map(toolWords).join(", ")) : null,
        a.tied ? el("p", {}, "Works only on " + tiedWords(a.tied)) : null,
        el("div", { class: "buttons" }, button(at + "/agent/" + a.id, "Change"), button(at + "/copy/" + a.id, "Copy to a team"),
          a.role !== "reviewer" && (a.role !== "lead" || t.offers.length || a.tools.length || a.asks.length || a.accounts.length) ? button(at + "/agent/" + a.id + "/tools", "What it can use") : null,
          t.computers.length || a.tied ? el("a", { class: "button", href: at + "/agent/" + a.id + "/where", "aria-label": "Where " + a.name + " works" }, "Where it works") : null,
          a.role === "lead" ? null : el("button", { class: "quiet", onclick: ask("Remove " + a.name + " from this team? Jobs already given to " + a.name + " are still finished.", () => api("edit/remove-agent", { team: t.id, id: a.id })) }, "Remove"))))),
        el("div", { class: "buttons" }, button(at + "/agent/new", "Add a member"),
          t.agents.some((a) => a.role === "reviewer") ? null : el("button", { onclick: act(() => api("edit/add-reviewer", { team: t.id })) }, "Add a reviewer")),
        t.agents.some((a) => a.role === "reviewer") ? null : el("p", { class: "soft" }, "A reviewer checks each result before you get the answer, without knowing who made it. " + moreQuestions)),
      listsBox(t, at), documentsBox(t, at), connectBox(t)),
    el("div", { class: "col" }, schedulesBox(t, at), startsBox(t, at),
      learnedBox(t.asked, "Is this a rule?") || "",
      el("section", {}, el("h2", {}, "Rules for everyone in the team"), el("p", { class: "soft" }, "Style, preferences and facts about the client. They go along with every new job. If two go against each other, the lower one counts."),
        t.rules.some((r) => !r.code) ? el("ul", {}, t.rules.filter((r) => !r.code).map((r) => ruleRow(t, r))) : el("p", {}, "No rules yet."),
        el("div", { class: "buttons" }, button(at + "/rule/new", "Add a rule"))),
      t.lessons.length ? el("section", {}, el("h2", {}, "Rules for one member"), el("ul", {}, t.lessons.map((r) => ruleRow(t, r)))) : "",
      el("section", {}, el("h2", {}, "Writing rules"), el("p", { class: "soft" }, "Your home checks these itself, without an AI. Quoted text, links and code are left alone."),
        t.rules.some((r) => r.code) ? el("ul", {}, t.rules.filter((r) => r.code).map((r) => el("li", {}, r.text, ruleFrom(r)))) : el("p", {}, "None yet."),
        el("div", { class: "buttons" }, button(at + "/writing", "Change writing rules"))),
      el("section", {}, el("h2", {}, "Limits for each request"), el("p", {}, plural(t.limits.jobs, "job") + ", up to " + t.limits.atOnce + " at the same time"), el("p", {}, plural(t.limits.minutes, "minute") + " of work"), el("p", {}, plural(t.limits.waitingDays, "day") + " of waiting"), el("p", {}, sendBackWords(t.limits)),
        el("h2", {}, "AIs this team may use"), el("p", {}, t.ais.filter((x) => x.on || x.by.length).map((x) => x.ai).join(", ") || "None yet."),
        t.ais.some((x) => x.connected && !x.on && !x.by.length) ? el("p", { class: "soft" }, "Not allowed yet: " + t.ais.filter((x) => x.connected && !x.on && !x.by.length).map((x) => x.ai).join(", ") + ".") : null,
        t.notHere.length ? el("p", { class: "soft" }, "Never for a client: " + t.notHere.join(", ") + ". They may learn from what they get.") : null,
        t.ais.some((x) => x.on || x.by.length) ? el("details", {}, el("summary", {}, "Where the team's data goes"), t.ais.filter((x) => x.on || x.by.length).map((x) => el("p", {}, el("b", {}, x.ai + ". "), x.data)), el("p", { class: "soft" }, "By the vendors' own pages, checked on " + t.dataChecked + ".")) : null,
        el("div", { class: "buttons" }, button(at + "/settings", "Change name, limits and AIs"),
          button(at + "/file", "Save as a file")))));
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zone = (tz) => tz.includes("/") ? tz.split("/").slice(-1)[0].replace(/_/g, " ") + " time" : tz;
const list = (l) => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " and " + l[l.length - 1];
function whenWords(p) {
  if (p.every === "hours") return (p.hours === 1 ? "Every hour, on the hour" : "Every " + p.hours + " hours, counted from midnight") + (p.tz === HERE ? "" : ", " + zone(p.tz));
  const [h, m] = p.time.split(":").map(Number);
  return (p.every === "day" ? "Every day" : p.every === "weekdays" ? "Monday to Friday" : p.every === "week" ? "Every " + list(p.days.map((d) => DAYS[d - 1])) : p.day === 31 ? "On the last day of every month" : "On day " + p.day + " of every month") +
    " at " + new Date(2027, 0, 1, h, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + (p.tz === HERE ? "" : ", " + zone(p.tz));
}
const day = (ms) => new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function schedulesBox(t, at) {
  const send = (what, s, more) => () => api("edit/" + what, { team: t.id, id: s.id, ...more });
  return el("section", {}, el("h2", {}, "Schedules"), el("p", { class: "soft" }, "The team starts by itself, with the limits below. A change still waits for your approval each time."),
    t.schedules.length ? el("ul", {}, t.schedules.map((s) => el("li", {},
      el("div", { class: "row" }, el("h3", {}, whenWords(s.picked)), s.paused ? tag("waiting", "Paused") : null),
      el("p", { class: "answer" }, s.request.length > 300 ? s.request.slice(0, 300) + "…" : s.request),
      el("p", { class: "soft" }, s.paused ? "Doesn't start until you turn it on again." : "Next: " + day(s.nextAt),
        s.last ? [" · ", el("a", { href: "#/work/" + s.last.run }, "Last: " + day(s.last.at)), " (" + words[s.last.status].toLowerCase() + ")"] : null),
      s.skipped ? el("p", {}, "Skipped " + (s.skipped === 1 ? "once" : s.skipped + " times in a row") + ", because the work before isn't finished.") : null,
      el("div", { class: "buttons" }, button(at + "/schedule/" + s.id, "Change"), el("button", { onclick: act(send("pause-schedule", s, { paused: !s.paused })) }, s.paused ? "Turn on" : "Pause"),
        el("button", { class: "quiet", onclick: ask("Remove this schedule? Work it already started goes on.", send("remove-schedule", s)) }, "Remove"))))) : el("p", {}, "None yet."),
    el("div", { class: "buttons" }, button(at + "/schedule/new", "Add a schedule")));
}

/** The private link that was just made. It is only here, until the page is loaded again: the home keeps no copy. */
let madeLink = null;
const showLink = (t, r) => { madeLink = { team: t.id, id: r.id, link: location.origin + "/start/" + r.key }; return "#/team/" + t.id + "/start/" + r.id + "/link"; };

function startsBox(t, at) {
  const send = (what, s, more) => () => api("edit/" + what, { team: t.id, id: s.id, ...more });
  return el("section", {}, el("h2", {}, "Start on an event"), el("p", { class: "soft" }, "A service calls a private link, such as your website's form or Zapier, and the team starts. Or it starts when another team of the same client is done. What comes in is information for the team, never an instruction. A change still waits for your approval each time."),
    t.starts.length ? el("ul", {}, t.starts.map((s) => el("li", {},
      el("div", { class: "row" }, el("h3", {}, s.after ? "After " + s.after.name : "By a private link"), s.paused || !(s.hasLink || s.after) ? tag("waiting", s.paused ? "Paused" : "Needs a new link") : null),
      el("p", { class: "answer" }, s.request.length > 300 ? s.request.slice(0, 300) + "…" : s.request),
      el("p", { class: "soft" }, s.after ? (s.handOver ? "Its answer goes along" : "Its answer doesn't go along") + " · " : "", "At most " + plural(s.perDay, "start") + " in 24 hours", s.last ? [" · ", el("a", { href: "#/work/" + s.last.run }, "Last: " + day(s.last.at)), " (" + words[s.last.status].toLowerCase() + ")"] : null),
      s.waiting ? el("p", {}, plural(s.waiting, "event") + (s.waiting === 1 ? " waits" : " wait") + " in line." + (s.paused ? "" : s.fullUntil ? " It has used up its starts. The next one is on " + day(s.fullUntil) + "." : " One is done at a time.")) : null,
      el("div", { class: "buttons" }, button(at + "/start/" + s.id, "Change"), el("button", { onclick: act(send("pause-start", s, { paused: !s.paused })) }, s.paused ? "Turn on" : "Pause"),
        s.after ? null : el("button", { onclick: () => { if (confirm((s.hasLink ? "Make a new link? The old one stops working at once." : "Make a new link?") + (s.waiting ? " What waits in line is deleted." : ""))) act(async () => { location.hash = showLink(t, await api("edit/new-link", { team: t.id, id: s.id })); })(); } }, "New link"),
        el("button", { class: "quiet", onclick: ask((s.after ? "Remove this? The team won't start after " + s.after.name + " any more." : "Remove this link? It stops working at once.") + " Work it already started goes on.", send("remove-start", s)) }, "Remove"))))) : el("p", {}, "None yet."),
    t.following.length ? el("p", {}, "When " + t.name + " is done, this starts: ", t.following.flatMap((f, i) => [i ? ", " : "", el("a", { href: "#/team/" + f.id }, f.name), f.paused ? " (paused)" : f.handOver ? " (gets the answer)" : ""]), ".") : null,
    el("div", { class: "buttons" }, button(at + "/start/new", "Add a private link"), t.sisters.length ? button(at + "/start/after", "Start after another team") : null));
}

function startForm(t, id) {
  const s = t.starts.find((x) => x.id === id);
  if (id !== null && !s) throw new Error("That isn't here any more.");
  if (s && s.after) { afterForm(t, s); return; }
  form(s ? "Change what the event starts" : "Start " + t.name + " on an event", "#/team/" + t.id, s ? "Save" : "Make the link", [
    { name: "request", label: "What should the team do each time?", long: true, max: 10000, value: s && s.request, hint: "For example: this is a new inquiry from our website. Look up what they need and draft an answer for me." },
    { name: "perDay", label: "Most starts in 24 hours", type: "number", min: 1, most: 100, value: s ? s.perDay : 10, hint: "Each start uses up your AI plan. More events wait in line for the next day." },
    { note: "One event is done at a time. The others wait in line, at most 20." },
  ], async (v) => { const r = await api("edit/save-start", { team: t.id, ...(s ? { id } : {}), request: v.request, perDay: v.perDay }); if (r.key) return showLink(t, r); });
}

function afterForm(t, s) {
  form(s ? "Change what starts " + t.name : "Start " + t.name + " after another team", "#/team/" + t.id, "Save", [
    { name: "after", find: true, label: "Start when this team is done", value: s ? String(s.after.id) : "", options: t.sisters.map((x) => ({ value: String(x.id), text: x.name })), hint: "Only teams of " + t.client.name + ". It counts when that team gives its answer, not when it is stopped or reaches a limit." },
    { name: "handOver", type: "checkbox", label: "Its answer goes along", value: s ? s.handOver : false, hint: "Then this team reads what that one was asked and its final answer, and nothing else of its work. If that work read from Google, its answer has to stay there, and this team doesn't start." },
    { name: "request", label: "What should " + t.name + " do each time?", long: true, max: 10000, value: s && s.request, hint: "For example: write a post from what the research found." },
    { name: "perDay", label: "Most starts in 24 hours", type: "number", min: 1, most: 100, value: s ? s.perDay : 10, hint: "Each start uses up your AI plan. More wait in line for the next day." },
  ], (v) => api("edit/save-start", { team: t.id, ...(s ? { id: s.id } : {}), request: v.request, perDay: v.perDay, after: Number(v.after), handOver: v.handOver }).then(() => {}));
}

function linkForStart(t, id) {
  if (!madeLink || madeLink.team !== t.id || madeLink.id !== id) { location.hash = "#/team/" + t.id; return; }
  const shown = el("pre", { id: "private-link" }, madeLink.link);
  main.className = "form";
  main.replaceChildren(el("section", {}, el("h1", {}, "The private link"),
    el("p", {}, el("strong", {}, "Copy it now: it is shown only this once. "), "If you lose it, make a new one on the team's page."),
    shown, el("div", { class: "buttons" }, copyButton("Copy the link", madeLink.link, shown, "main"), button("#/team/" + t.id, "Done")),
    el("h2", {}, "Where it goes"), el("ol", {},
      el("li", {}, "Open the service that should start the team, such as your form, Zapier or n8n."),
      el("li", {}, "Find where it can call an address, often called a webhook, and paste the link there. If it asks how to send, choose POST, and JSON if you can."),
      el("li", {}, "Send a test from there. The team starts, and its work shows on your home's first page.")),
    el("p", { class: "soft" }, "Whoever has the link can start this team, but can't see anything or approve anything. So give it only to that service, and never put it into a public web page.")));
}

function scheduleForm(t, id) {
  const s = t.schedules.find((x) => x.id === id);
  if (id !== null && !s) throw new Error("That schedule isn't here any more.");
  const p = s ? s.picked : { every: "weekdays", time: "08:00", tz: HERE };
  const only = (...of) => ({ after: "every", when: (i) => of.includes(i.every.value) });
  const opts = (l) => l.map(([value, text]) => ({ value: String(value), text }));
  form(s ? "Change schedule" : "Add a schedule for " + t.name, "#/team/" + t.id, "Save", [
    { name: "request", label: "What should the team do each time?", long: true, max: 10000, value: s && s.request, hint: "For example: look what changed on our suppliers' price pages since the last time." },
    { name: "every", label: "How often", value: p.every, options: opts([["day", "Every day"], ["weekdays", "Monday to Friday"], ["week", "On some days of the week"], ["month", "Once a month"], ["hours", "Every few hours"]]) },
    ...DAYS.map((d, i) => ({ name: "d" + (i + 1), type: "checkbox", label: d, value: p.days ? p.days.includes(i + 1) : i === 0, ...only("week") })),
    { name: "day", label: "Day of the month", value: String(p.day || 1), options: opts([...Array(31).keys()].map((i) => [i + 1, i === 30 ? "The last day" : String(i + 1)])), hint: "In a month without that day, it's the last one.", ...only("month") },
    { name: "hours", label: "Every", value: String(p.hours || 4), options: opts([1, 2, 3, 4, 6, 8, 12].map((h) => [h, plural(h, "hour")])), hint: "On the hour, counted from midnight. Each time uses up your AI plan.", ...only("hours") },
    { name: "time", type: "time", label: "At", value: p.time || "08:00", ...only("day", "weekdays", "week", "month") },
    ...(p.tz === HERE ? [{ note: "In " + zone(HERE) + ", also when you travel or the clocks change." }] : [{ name: "tz", label: "Time zone", value: p.tz, options: opts([[p.tz, zone(p.tz)], [HERE, zone(HERE) + ", as on this device"]]) }]),
    { note: "If the work before isn't finished yet, that time is skipped. If your home couldn't start some, it starts once, not once for each." },
  ], (v) => api("edit/save-schedule", { team: t.id, ...(s ? { id } : {}), request: v.request, every: v.every, tz: v.tz || HERE, time: v.time, day: Number(v.day), hours: Number(v.hours), days: DAYS.map((_, i) => i + 1).filter((d) => v["d" + d]) }));
}

const tiedWords = (tied) => tied.map((h) => h.name + (h.removed ? " (removed)" : "")).join(" or ") + (tied.every((h) => h.removed) ? ". Choose another computer, or this waits." : "");

/** What the client's connections are, computer by computer. The choice itself is made on that computer. */
function connectBox(t) {
  const soft = (s) => el("p", { class: "soft" }, s);
  const more = (l) => [l.left.google ? plural(l.left.google, "tool") + " for Google (only its own tools that just read are offered)" : "", l.left.web ? plural(l.left.web, "tool") + " that can open any web address" : "", l.left.keys ? plural(l.left.keys, "tool") + " that can show or make keys, passwords or sign-in settings" : ""].filter(Boolean);
  return el("section", {}, el("h2", {}, "The client's tools"), soft("Your agents can look things up in the tools you connected in Ringkeeper Connect, for this client only. They can also ask you for a change there: nothing is changed or sent until you approve exactly that. You choose what each agent gets."),
    t.links.length ? el("ul", {}, t.links.map((l) => el("li", {}, el("h3", {}, l.computer), el("p", {}, l.problem ? l.problem + "." : "\u201c" + l.as + "\u201d in Ringkeeper Connect, with " + plural(l.tools, "tool") + " to look things up" + (l.changes ? " and " + l.changes + " that can change something" : "")),
      l.note ? el("p", {}, "Connect says: " + l.note) : null, more(l).length ? soft("Not offered: " + more(l).join(", ") + ".") : null))) : null,
    t.connections.length ? [el("h3", {}, "Where each one is used"), soft("For all teams of " + t.client.name + "."), el("ul", {}, t.connections.map((c) => el("li", {}, el("div", { class: "row" },
      el("span", {}, c.name + ": " + (c.tied ? "only on " + tiedWords(c.tied) : "any computer that has it")), el("a", { href: "#/team/" + t.id + "/connection/" + encodeURIComponent(c.id) + "/where", "aria-label": "Choose computers for " + c.name }, "Choose")))))] : null,
    el("details", { open: !t.links.length }, el("summary", {}, t.links.length ? "Connect another computer, or choose another client" : "How to connect a computer"),
      el("p", {}, "It needs ", el("a", { href: CONNECT, target: "_blank", rel: "noreferrer" }, "Ringkeeper Connect"), " on that computer. You only need it for a client's accounts, never for the public web."), el("p", {}, "On the computer with Ringkeeper Connect, open the Ringkeeper Agents app, press Choose clients and choose what " + t.client.name + " is called in Connect. Without the app, type this in the helper's folder:"),
      el("pre", {}, 'npm run helper -- link "' + t.client.name + '" "' + (t.links.length ? t.links[0].as : t.client.name) + '"'),
      soft("It can only be chosen there, so nothing on the web can point a team at another client. New tools in Connect show up here within an hour, or when the helper is started again.")));
}

// ---------- Lists ----------

const MARKS = { source: ["done", "From a source"], assumed: ["waiting", "Assumed"], unknown: ["", "Unknown"], you: ["done", "Checked by you"] };
const ROW_KINDS = [["website", "A website"], ["phone", "A phone number"], ["name", "A name"], ["other", "Something else, such as a number"]].map(([value, text]) => ({ value, text }));
const COUNTRIES = ${JSON.stringify(COUNTRIES)}.map((value) => ({ value, text: new Intl.DisplayNames(["en"], { type: "region" }).of(value) })).sort((a, b) => a.text < b.text ? -1 : 1);
const pairKey = (p) => ["", p.team.id, p.list.id, p.a.id, p.b.id].join("/");
const rowSource = (c) => c.url ? el("a", { href: c.url, target: "_blank", rel: "noopener noreferrer" }, c.title || c.url) : c.title ? link({ url: "", title: c.title }, c.title.includes("__") ? [c.title] : []) : null;
const dayOnly = (s) => new Date(s).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });

function listsBox(t, at) {
  return el("section", {}, el("h2", {}, "Lists"), el("p", { class: "soft" }, "One row for each thing your team finds, such as a supplier. Your home adds nothing twice, and the rows stay for the next work."),
    t.lists.length ? el("ul", {}, t.lists.map((l) => el("li", {}, el("a", { href: at + "/list/" + l.id }, l.name), el("p", { class: "soft" }, plural(l.rows, "row") + (l.client ? " · holds the client's data" : ""))))) : el("p", {}, "None yet."),
    el("div", { class: "buttons" }, button(at + "/list/new", "Add a list")));
}

/** Two rows with the same name. Only the user knows whether they are one thing. */
function pairBox(p, about) {
  const say = (same) => decide(() => api("edit/same-rows", { team: p.team.id, list: p.list.id, a: p.a.id, b: p.b.id, same }));
  const side = (title, r) => [el("p", {}, el("strong", {}, title)), el("dl", { class: "details" }, r.values.flatMap((v) => [el("dt", {}, v.column), el("dd", {}, v.text)]))];
  return el("div", { class: "item decide" }, el("div", { class: "row" }, el("h3", {}, "Are these two the same?"), tag("asking")), about || null, el("p", { class: "soft" }, "Both are in the list \u201c" + p.list.name + "\u201d. Your answer is remembered."),
    side("In the list before", p.a), side("Came later", p.b), el("div", { class: "buttons" }, el("button", { onclick: say(true) }, "Yes, make them one row"), el("button", { onclick: say(false) }, "No, keep both")));
}

let rowsLook = { of: "", only: "all", has: "", page: 1 };
const rowsQuery = (key) => { if (rowsLook.of !== key) rowsLook = { of: key, only: "all", has: "", page: 1 }; return "?only=" + rowsLook.only + "&page=" + rowsLook.page + "&has=" + encodeURIComponent(rowsLook.has); };

function rowItem(l, r) {
  const key = "row:" + l.team.id + "/" + l.id + "/" + r.id, at = "#/team/" + l.team.id + "/list/" + l.id, send = (what, more) => api("edit/" + what, { team: l.team.id, list: l.id, id: r.id, version: r.version, ...more });
  const name = (r.cells[l.columns[0].id] || {}).text || "(no name)", also = r.values.filter((v) => v.what === "also"), was = r.values.filter((v) => v.what === "was");
  const cell = (c) => [rowSource(c), c.date ? ", from " + dayOnly(c.date) : c.readAt && c.url ? ", read " + dayOnly(c.readAt) : ""];
  const other = (v, buttons) => el("div", {}, el("p", {}, v.cell.text, " ", tag(...MARKS[v.cell.mark])), el("p", { class: "soft" }, cell(v.cell)), el("div", { class: "buttons" }, buttons));
  return el("li", {}, el("details", { open: opened.has(key), ontoggle: (e) => { e.target.open ? opened.add(key) : opened.delete(key); } },
    el("summary", {}, el("strong", {}, name), " ", r.asked ? tag("asking", "Maybe there twice") : null, also.length ? tag("waiting", " Another value was found") : null, r.reviewed ? null : tag("waiting", " Not reviewed"),
      el("p", { class: "soft" }, l.columns.slice(1).map((c) => (r.cells[c.id] || {}).text).filter(Boolean).slice(0, 3).join(" · "))),
    el("dl", { class: "details" }, l.columns.flatMap((c) => {
      const v = r.cells[c.id], known = v && v.text;
      return [el("dt", {}, c.name), el("dd", {}, known ? v.text + " " : "", tag(...MARKS[known ? v.mark : "unknown"]), known ? el("p", { class: "soft" }, cell(v)) : null,
        also.filter((x) => x.column === c.id).map((x) => el("div", { class: "decide" }, el("p", { class: "soft" }, "Also found:"), other(x, [el("button", { onclick: act(() => send("choose-value", { n: x.n, use: true })) }, "Use this one"), el("button", { class: "quiet", onclick: act(() => send("choose-value", { n: x.n, use: false })) }, "Keep what is there")]))),
        was.some((x) => x.column === c.id) ? el("details", {}, el("summary", {}, "Earlier values"), was.filter((x) => x.column === c.id).map((x) => other(x, [el("button", { class: "quiet", onclick: act(() => send("choose-value", { n: x.n, use: true })) }, "Take this one back")]))) : null)];
    })),
    el("p", { class: "soft" }, "Changed " + time(r.changedAt), r.run ? [" · ", el("a", { href: "#/work/" + r.run }, "The work it comes from")] : null),
    el("div", { class: "buttons" }, button(at + "/row/" + r.id, "Change"), l.columns.some((c) => (r.cells[c.id] || {}).text && r.cells[c.id].mark !== "you") || !r.reviewed ? el("button", { onclick: act(() => send("check-row", {})) }, "I checked this row") : null,
      el("button", { class: "quiet", "aria-label": "Delete the row " + name, onclick: ask("Delete the row \u201c" + name + "\u201d? It can't be undone, and your team won't add it again.", () => send("remove-row", {})) }, "Delete"))));
}

/** The first page, the last one, and those around this one. null: some are left out there. One alone is never left out. */
const pageNumbers = (at, of, near) => {
  const all = [];
  for (let n = 1; n <= of; n++) if (n === 1 || n === of || Math.abs(n - at) <= near) {
    const before = all.at(-1) || 0;
    if (n - before === 2) all.push(n - 1);
    else if (n - before > 2) all.push(null);
    all.push(n);
  }
  return all;
};
/** On a phone everything fits on one line: first, back, "2/9", next, last. more: what else stands in that line. */
const narrow = () => window.innerWidth < 600;
function pager(at, of, go, more) {
  if (of < 2 && !more) return null;
  const to = (n, text, label, off) => el("button", { disabled: off, "aria-label": label, "aria-current": !off && n === at ? "page" : null, onclick: () => { if (n !== at) return go(n); } }, text);
  const back = to(at - 1, "‹", "Previous page", at <= 1), next = to(at + 1, "›", "Next page", at >= of);
  const steps = of < 2 ? [] : narrow() ? [to(1, "«", "First page", at <= 1), back, el("span", { class: "at", role: "img", "aria-label": "Page " + at + " of " + of }, at + "/" + of), next, to(of, "»", "Last page", at >= of)]
    : [back, ...pageNumbers(at, of, 2).map((n) => n ? to(n, String(n), "Page " + n + " of " + of) : el("span", { class: "soft" }, "…")), next];
  return el("nav", { class: "pages", "aria-label": "Pages" }, steps, more);
}

function listPage(l) {
  const back = "#/team/" + l.team.id, at = back + "/list/" + l.id;
  moved(l.pairs.map(pairKey));
  const go = (more) => async () => { Object.assign(rowsLook, more()); await show(); };
  const typing = document.activeElement && document.activeElement.id === "rows-has", typed = typing ? document.activeElement.value : rowsLook.has;
  const box = el("input", { id: "rows-has", maxlength: 200, value: rowsLook.has, onchange: go(() => ({ has: box.value.trim(), page: 1 })) });
  box.value = typed;
  const which = el("select", { id: "rows-only" }, [["all", "All rows"], ["new", "Not reviewed"], ["also", "With another value found"], ["asked", "Maybe there twice"], ["assumed", "With something assumed"]].map(([value, text]) => el("option", { value, selected: value === rowsLook.only }, text + " (" + l.counts[value] + ")")));
  which.addEventListener("change", go(() => ({ only: which.value, page: 1 })));
  main.className = "form";
  main.replaceChildren(
    el("section", {}, el("h1", {}, l.name), el("p", { class: "soft" }, "List of " + l.team.name + ", for " + l.team.client + " · " + plural(l.rows, "row") + (l.client ? " · holds the client's data, so members who read the web never see its rows" : "")),
      el("div", { class: "buttons" }, button(at + "/row/new", "Add a row"), button(at + "/change", "Change the list"), l.rows ? el("a", { class: "button", href: "/api/teams/" + l.team.id + "/lists/" + l.id + "/file", download: "" }, "Save as a table (CSV)") : null, button(back, "Back to the team"))),
    l.pairs.length ? el("section", {}, el("h2", {}, "Needs you (" + l.pairs.length + ")"), l.pairs.map((p) => pairBox(p))) : "",
    el("section", { id: "rows" }, el("h2", {}, "Rows"),
      l.rows ? [el("label", { for: "rows-has" }, "Find"), box, el("label", { for: "rows-only" }, "Show"), which] : null,
      l.shown.length ? el("ul", {}, l.shown.map((r) => rowItem(l, r))) : el("p", {}, l.rows ? "Nothing fits." : "None yet. Ask the team to find something for this list, or add a row yourself."),
      pager(l.page, l.pages, async (page) => { await go(() => ({ page }))(); const top = document.getElementById("rows"); if (top) top.scrollIntoView(); })));
  if (typing) box.focus();
}

let listWish = { of: 0, request: "", once: newOnce() };
/** A new list: described, or written by hand. Both end in the form where the user looks it over. */
function newListPage(t) {
  const back = "#/team/" + t.id;
  if (listWish.of !== t.id) listWish = { of: t.id, request: "", once: newOnce() };
  const box = el("textarea", { id: "described", maxlength: 10000, placeholder: "For example: suppliers of flour near us, with their website, phone number and prices" });
  box.value = listWish.request;
  box.addEventListener("input", () => { listWish.request = box.value; });
  const go = el("button", { class: "main", onclick: async () => {
    if (go.disabled) return;
    go.disabled = true;
    try { say(""); const r = await api("new-team", { request: box.value, list: t.id, once: listWish.once }); listWish = { of: 0, request: "", once: newOnce() }; location.hash = "#/work/" + r.id; }
    catch (e) { say(e.message); window.scrollTo(0, 0); }
    go.disabled = false;
  } }, "Propose the columns");
  main.className = "form";
  main.replaceChildren(el("section", {}, el("h1", {}, "New list"), el("label", { for: "described" }, "What should be in it?"), box, el("p", { class: "hint" }, "An AI is asked once and proposes the columns. You change what you like and save it."), el("div", { class: "buttons" }, go)),
    el("section", {}, el("h2", {}, "Or write the columns yourself"), el("div", { class: "buttons" }, button(back + "/list/empty", "Write them"), button(back, "Cancel"))));
}

/** l: the list to change. p: a proposed one, from the work with the number run. */
function listForm(t, l, p, run) {
  const at = "#/team/" + t.id, was = l || p, old = l ? l.columns : [], theirs = t.agents.some((a) => a.accounts.length || a.asks.length || a.tools.some((x) => x !== "web"));
  const typed = () => [...old.map((c) => ({ key: "c" + c.id, id: c.id, name: document.getElementById("f-c" + c.id).value.trim() })),
    ...document.getElementById("f-more").value.split("\n").map((s) => s.trim()).filter(Boolean).map((name, i) => ({ key: "n" + i, name }))].filter((c) => c.name);
  let chosen = null;
  form(l ? "Change the list" : "New list", l ? at + "/list/" + l.id : at, "Save", [
    { name: "name", label: "Name of the list", max: 60, value: was && was.name },
    ...old.map((c, i) => ({ name: "c" + c.id, label: i ? "Column " + (i + 1) : "First column: what a row is called by", max: 60, optional: i > 0, value: c.name, hint: i === 1 ? "Empty a column to delete it and all its values." : null })),
    { name: "more", label: l ? "More columns, one on each line" : "Columns, one on each line", long: true, optional: !!l, max: 2000, value: p ? p.columns.join("\n") : "", hint: l ? null : "The first one is what a row is called by, such as the name." },
    { name: "by", label: "Which column tells that two rows are the same thing?", options: [], hint: "Your home compares it and adds nothing twice. For companies, the website is best. If only the name is the same, you are asked." },
    { name: "kind", label: "What is in that column?", options: ROW_KINDS, value: was ? was.kind : "website" },
    { name: "country", label: "Country of phone numbers without a country code", options: COUNTRIES, value: was ? was.country : "US", after: "kind", when: (i) => i.kind.value === "phone" },
    { name: "client", type: "checkbox", value: l ? l.client : theirs, label: "It can hold the client's own data", hint: "Then members who read the web never see its rows. They can still add to it." },
  ], async (v) => {
    const columns = typed(), gone = old.filter((c) => !columns.some((x) => x.id === c.id)).map((c) => c.name);
    if (gone.length && l.rows && !confirm("Delete " + list(gone) + " with all the values in it? It can't be undone.")) throw new Error("Nothing was changed.");
    const by = columns.findIndex((c) => c.key === v.by);
    const { id } = await api("edit/save-list", { team: t.id, name: v.name, columns: columns.map((c) => c.id ? { id: c.id, name: c.name } : { name: c.name }), by, kind: v.kind, country: v.country, client: v.client, ...(l ? { id: l.id, version: l.version } : {}), ...(run ? { run } : {}) });
    return at + "/list/" + id;
  }, l ? [el("section", {}, el("button", { class: "quiet", onclick: ask("Delete the list \u201c" + l.name + "\u201d with " + plural(l.rows, "row") + "? It can't be undone.", async () => { await api("edit/remove-list", { team: t.id, id: l.id }); location.hash = at; }) }, "Delete this list"))] : []);
  const by = document.getElementById("f-by");
  // The lines move while the user types, so the choice goes by the name. A name that is being changed keeps its place.
  const refill = () => {
    const all = typed(), now = chosen && (all.find((c) => c.id ? c.key === chosen.key : c.name === chosen.name) || (all.length === chosen.of ? all.find((c) => c.key === chosen.key) : null));
    chosen = now ? { key: now.key, name: now.name, of: all.length } : null;
    by.replaceChildren(now ? "" : el("option", { value: "" }, "Choose a column"), ...all.map((c) => el("option", { value: c.key, selected: c === now }, c.name)));
  };
  const start = typed(), at0 = start.find((c) => c.key === (l ? "c" + l.by : p ? "n" + p.by : ""));
  if (at0) chosen = { key: at0.key, name: at0.name, of: start.length };
  by.addEventListener("change", () => { const all = typed(), c = all.find((x) => x.key === by.value); chosen = c ? { key: c.key, name: c.name, of: all.length } : null; });
  for (const id of ["f-more", ...old.map((c) => "f-c" + c.id)]) document.getElementById(id).addEventListener("input", refill);
  refill();
}

function rowForm(l, id) {
  const r = id === null ? null : l.shown[0], at = "#/team/" + l.team.id + "/list/" + l.id;
  if (id !== null && !r) throw new Error("That row isn't here any more.");
  form(r ? "Change the row" : "Add a row", at, "Save", [
    { note: "What you type counts as checked by you. Your team never replaces it." },
    ...l.columns.map((c, i) => { const now = r && r.cells[c.id] ? r.cells[c.id].text : ""; return { name: "c" + c.id, label: c.name, max: 1000, optional: i > 0, long: now.length > 100, value: now }; }),
  ], (v) => api("edit/save-row", { team: l.team.id, list: l.id, cells: Object.fromEntries(l.columns.map((c) => [c.id, v["c" + c.id]])), ...(r ? { id: r.id, version: r.version } : {}) }));
}

const KINDS = { note: "Note", file: "File", picture: "Picture" };

function documentsBox(t, at) {
  const soft = (...x) => el("p", { class: "soft" }, x.filter(Boolean).join(" \u00b7 "));
  return el("section", {}, el("h2", {}, "Notes and files"), el("p", { class: "soft" }, "The lead sees what is here and gives each job what it needs. Other teams see nothing of it, unless you share it."),
    t.documents.length ? el("ul", {}, t.documents.map((d) => el("li", {}, el("a", { href: at + "/document/" + d.id }, d.title),
      soft(KINDS[d.kind], d.kind === "picture" ? "" : size(d.size), d.by === "You" ? "" : "written by " + d.by, time(d.changedAt), d.sharedWith.length ? "shared with " + d.sharedWith.join(", ") : "")))) : el("p", {}, "Nothing yet."),
    el("div", { class: "buttons" }, button(at + "/document/new-note", "Add a note"), button(at + "/document/new-file", "Add a file"), button(at + "/document/new-picture", "Add a picture")),
    t.shared.length ? [el("h3", {}, "Shared by other teams"), el("ul", {}, t.shared.map((d) => el("li", {}, el("a", { href: "#/team/" + d.team + "/document/" + d.id }, d.title),
      soft(KINDS[d.kind], d.kind === "picture" ? "" : size(d.size), "belongs to " + d.teamName))))] : null);
}

function documentPage(d) {
  const back = "#/team/" + d.team.id, what = d.kind;
  const pick = el("select", { id: "share-with" }, d.canShareWith.map((t) => el("option", { value: t.id, selected: t.id === shareWith }, t.name)));
  // The page is drawn again when something changes: the choice stays.
  pick.addEventListener("change", () => { shareWith = Number(pick.value); });
  main.className = "form";
  main.replaceChildren(
    el("section", {}, el("h1", {}, d.title), el("p", { class: "soft" }, KINDS[what] + " of " + d.team.name + " \u00b7 " + (what === "picture" ? "" : size(d.size) + " \u00b7 ") + (d.by === "You" ? "added by you" : "written by " + d.by) + " \u00b7 " + time(d.changedAt)),
      d.run ? el("p", {}, el("a", { href: "#/work/" + d.run }, "The work it comes from")) : null,
      d.forWork ? [el("p", {}, "It came with one request. Only that work can use it, and it is deleted together with the work."), button("#/work/" + d.forWork, "Back to the work")] : el("div", { class: "buttons" }, button(back + "/document/" + d.id + "/change", what === "file" ? "Replace the file" : "Change"), button(back, "Back to the team"),
        el("button", { class: "quiet", onclick: ask("Remove this " + what + "? " + (what === "picture" ? "It" : "Its text") + " is deleted" + (d.sharedTeams.length ? ", also for the teams you shared it with" : "") + ". Finished results stay.", async () => { await api("edit/remove-document", { team: d.team.id, id: d.id }); location.hash = back; }) }, "Remove"))),
    d.forWork ? "" : el("section", {}, el("h2", {}, "Sharing"),
      d.sharedTeams.length ? el("ul", {}, d.sharedTeams.map((t) => el("li", {}, el("div", { class: "row" }, el("span", {}, t.name + " can read it"),
        el("button", { onclick: ask("Take this back from " + t.name + "? No job gets it from now on. One that is being worked on right now may have read it.", () => api("edit/take-back", { team: d.team.id, id: d.id, to: t.id })), "aria-label": "Take back from " + t.name }, "Take back"))))) : el("p", {}, "Only " + d.team.name + " can read it."),
      d.canShareWith.length ? [el("label", { for: "share-with" }, "Share with another team of the same client"), finder(pick),
        el("button", { onclick: act(() => api("edit/share", { team: d.team.id, id: d.id, to: Number(pick.value) })) }, "Share"),
        el("p", { class: "soft" }, "It can read this " + what + ", also after you change it. It can't change it or pass it on.")] : d.sharedTeams.length ? null : el("p", { class: "soft" }, "This client has no other team to share it with.")),
    what === "picture" ? el("section", {}, el("h2", {}, "The picture"), el("p", { class: "answer" }, d.text), el("img", { src: "/api/teams/" + d.team.id + "/documents/" + d.id + "/picture?v=" + d.version, alt: d.text }))
      : el("section", {}, el("h2", {}, "Text"), el("p", { class: "answer" }, d.text)));
}

/** The text of a chosen file. Many programs on Windows still save text the older way, which isn't UTF-8. */
async function readFile(f) {
  if (!f) throw new Error("Choose a file first.");
  if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") return readPdf(f);
  if (/\.(docx?|docm|xlsx?|xlsm)$/i.test(f.name)) return readOffice(f);
  if (f.size > 400000) throw new Error("This file is too big. A file can hold at most 100,000 characters of text.");
  const bytes = new Uint8Array(await f.arrayBuffer());
  const as = (kind, strict) => new TextDecoder(kind, { fatal: strict }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return as("utf-16le", false);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return as("utf-16be", false);
  try { return as("utf-8", true); } catch { return as("windows-1252", false); }
}

/** The text of a PDF, read right here: the PDF itself never leaves this device. */
async function readPdf(f) {
  if (f.size > 50000000) throw new Error("This PDF is too big. At most 50 MB work.");
  let pdf, doc;
  const parts = [];
  try {
    pdf = await import("/pdf/pdf.min.mjs");
    pdf.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs";
  } catch { throw new Error("The part that reads PDFs didn't load. Check your connection and reload the page."); }
  const task = pdf.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  try {
    doc = await task.promise;
    let long = 0;
    // One character too many is enough: the home then says that it is too long, and how long at least.
    for (let i = 1; i <= doc.numPages && long <= 100000; i++) {
      const page = await doc.getPage(i);
      const text = (await page.getTextContent()).items.map((x) => (x.str || "") + (x.hasEOL ? "\n" : "")).join("").replace(/[\0-\x08\x0b-\x1f]/g, " ").trim();
      page.cleanup();
      if (!text) continue;
      parts.push("[Page " + i + "]\n" + text);
      long += text.length;
    }
    if (long > 100000) throw new Error("This PDF holds more than 100,000 characters of text. Split it up, or save only the pages the team needs.");
  } catch (e) {
    if (e.name === "PasswordException") throw new Error("This PDF has a password. Save it without one first.");
    if (e.name === "InvalidPDFException") throw new Error("This PDF is damaged, or it isn't a PDF.");
    throw e;
  } finally { task.destroy(); }
  if (!parts.length) throw new Error("There is no text in this PDF. It is probably a scan. Add its pages as pictures instead.");
  return parts.join("\n\n");
}

/** The text of a Word or Excel file, read right here as well. */
async function readOffice(f) {
  let office;
  try { office = await import("/office/office.mjs"); } catch { throw new Error("The part that reads Word and Excel files didn't load. Check your connection and reload the page."); }
  const text = await office.officeText(new Uint8Array(await f.arrayBuffer()), 100000);
  if (text.length > 100000) throw new Error("This file holds more than 100,000 characters of text. Split it up, or save only the part the team needs.");
  return text;
}

/** A picture, made small enough for an AI. Drawing it anew also leaves out where and when a photo was taken. */
async function readPicture(f) {
  if (!f) throw new Error("Choose a picture first.");
  let from;
  try { from = await createImageBitmap(f); } catch { throw new Error("This picture can't be read here. Save it as JPEG or PNG and try again."); }
  for (let most = 1568; most > 300; most *= 0.8) {
    const by = Math.min(1, most / Math.max(from.width, from.height));
    const c = el("canvas", { width: Math.max(1, Math.round(from.width * by)), height: Math.max(1, Math.round(from.height * by)) });
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(from, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", 0.85).split(",")[1];
    if (data && data.length <= 600000) return data;
  }
  throw new Error("This picture couldn't be made small enough. Show only the part that matters.");
}

function pictureForm(t, d) {
  const at = "#/team/" + (d ? d.team.id : t.id), back = d ? at + "/document/" + d.id : at;
  form(d ? "Change " + d.title : "Add a picture", back, "Save", [
    { name: "file", type: "file", label: d ? "Another picture" : "Picture", accept: "image/jpeg,image/png,image/webp,image/gif", optional: !!d, hint: (d ? "Empty: it stays as it is. " : "") + "It is made smaller on this device, and where a photo was taken is left out. A key or password that can be seen in it isn't noticed, so look first." },
    { name: "title", label: "Name", max: 120, optional: !d, value: d && d.title, hint: d ? null : "Empty: the file's own name." },
    { name: "text", label: "What it shows", max: 1000, long: true, value: d && d.text, hint: "The lead can't look at it, and chooses by this. For example: our shop window in May, for the colors." },
  ], async (v) => {
    const { id } = await api("edit/save-document", { team: d ? d.team.id : t.id, kind: "picture", title: v.title.trim() || (v.file ? v.file.name : ""), text: v.text, ...(v.file || !d ? { picture: await readPicture(v.file) } : {}), ...(d ? { id: d.id, version: d.version } : {}) });
    return at + "/document/" + id;
  });
}

function documentForm(t, d, kind) {
  if (kind === "picture") return pictureForm(t, d);
  const file = kind === "file", at = "#/team/" + (d ? d.team.id : t.id);
  const back = d ? at + "/document/" + d.id : at;
  form(d ? (file ? "Replace " : "Change ") + d.title : file ? "Add a file" : "Add a note", back, "Save", [
    file ? { name: "file", type: "file", label: d ? "The new file" : "File", accept: ".pdf,.docx,.xlsx,.docm,.xlsm,.txt,.md,.csv,.tsv,.json,.html,.xml,.yaml,.yml,.log,text/*", hint: "Word and Excel files, PDFs with text in them, and text files such as .txt, .md and .csv, up to 100,000 characters. Only the text is kept, and you see it after saving. What is hidden in an Excel file is left out. All of it goes along with every question of a job that gets it, so leave out what isn't needed." } : null,
    { name: "title", label: "Name", max: 120, optional: file, value: d && d.title, hint: file ? "Empty: the file's own name." : "The lead chooses by the name and the first words. For example: opening hours." },
    file ? null : { name: "text", label: "Note", max: 10000, long: true, value: d && d.text, hint: "Facts the team may need. Something everyone must always keep to is a rule." },
  ], async (v) => {
    const text = file ? await readFile(v.file) : v.text;
    const { id } = await api("edit/save-document", { team: d ? d.team.id : t.id, kind, title: v.title.trim() || (v.file ? v.file.name : ""), text, ...(d ? { id: d.id, version: d.version } : {}) });
    return at + "/document/" + id;
  });
}

const moreQuestions = "Each check is one more question to an AI, and so is each result that is made again.";

/** One page with fields. Nothing redraws it while someone types; a problem keeps what was typed. */
// What this device can do about alerts: "" is not known yet, "no", "screen" (an iPhone page that isn't on the Home Screen),
// "blocked", "off" or "on". Which one it is in the home's list is kept in this browser.
let alertsHere = "", alertKey = "", alertsReady = null;
const kept = () => { try { return Number(localStorage.getItem("alerts")) || 0; } catch { return 0; } };
const keep = (id) => { try { if (id) localStorage.setItem("alerts", id); else localStorage.removeItem("alerts"); } catch {} };
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
async function lookAtAlerts() {
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return apple() && !navigator.standalone ? "screen" : "no";
  if (Notification.permission === "denied") return "blocked";
  // All of this is done before the button is pressed: a browser wants the question to come right from the press.
  alertsReady = await navigator.serviceWorker.register("/alerts.js");
  if (!alertKey) alertKey = (await api("alerts/key", {})).key;
  return Notification.permission === "granted" && kept() && await alertsReady.pushManager.getSubscription() ? "on" : "off";
}
async function setAlertsHere() { try { alertsHere = await lookAtAlerts(); } catch { alertsHere = "no"; } }
function deviceName() {
  const ua = navigator.userAgent;
  const what = /iPhone|iPod/.test(ua) ? "iPhone" : apple() ? "iPad" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android phone" : "Android tablet") : /Windows/.test(ua) ? "Windows computer" : /Mac/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : "Computer";
  const by = /Edg/.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return what + (by ? ", " + by : "");
}
async function alertsOn() {
  if ((await Notification.requestPermission()) !== "granted") { await setAlertsHere(); throw new Error("Alerts stay off, because this browser wasn't allowed to show them."); }
  let s;
  try {
    const old = await alertsReady.pushManager.getSubscription();
    if (old) await old.unsubscribe();
    s = await alertsReady.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(alertKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)) });
  } catch { throw new Error("This browser couldn't turn alerts on. Check that it may show notifications and is online, or use another browser."); }
  try { keep((await api("alerts/on", { ...s.toJSON(), name: deviceName(), before: kept() })).id); } catch (e) { await s.unsubscribe(); throw e; }
  await setAlertsHere();
}
async function alertsOff(id) {
  await api("alerts/" + id + "/off", {});
  if (id !== kept()) return;
  keep(0);
  const s = alertsReady && await alertsReady.pushManager.getSubscription();
  if (s) await s.unsubscribe();
  await setAlertsHere();
}
function alertsBox(o) {
  const mine = o.phones.find((p) => p.id === kept()), works = alertsHere === "on" && mine && !mine.problem;
  const how = { screen: "On an iPhone or iPad, put this page on your Home Screen first. Open it from there and turn alerts on.",
    no: "This browser can't show alerts. Open this page on your phone in Chrome, Edge, Firefox or Safari.", blocked: "This browser blocks alerts from this page. Allow notifications for it in the browser's settings, then reload the page." }[alertsHere];
  return el("section", {}, el("h2", {}, "Alerts"),
    el("p", { class: "soft" }, "A device with alerts tells you when a team needs you, and when work has waited 15 minutes for a computer. An alert shows only the team's name and what it needs."),
    o.phones.length ? el("ul", {}, o.phones.map((p) => el("li", {},
      el("div", { class: "row" }, el("h3", {}, p.name + (p === mine ? " (this one)" : "")), p.problem ? tag("stuck", "Needs attention") : tag("online", "On")),
      p.problem ? el("p", {}, p.problem) : null,
      el("div", { class: "buttons" }, p.problem ? null : el("button", { onclick: act(() => api("alerts/" + p.id + "/test", {})) }, "Send a test"),
        el("button", { class: "quiet", onclick: act(() => alertsOff(p.id)) }, p.problem ? "Remove" : "Turn off"))))) : null,
    works ? null : how ? el("p", {}, how) : alertsHere ? el("button", { onclick: act(alertsOn) }, "Turn on alerts on this device") : null,
    el("p", {}, el("a", { href: "#/phone" }, "Set up your phone, step by step")));
}

function form(title, back, saveText, fields, save, more) {
  const inputs = {};
  // A field that is there only with a certain choice in another one, or in one of several.
  const seen = (f, line) => { line.see = () => { line.hidden = !f.when(inputs); }; for (const n of [f.after].flat()) inputs[n].addEventListener("change", line.see); };
  // A group is folded away until the user opens it. What says it is "in" one goes there.
  const lines = [], groups = {};
  const place = (f, line) => { lines.push(line); if (!f.in) return [line]; groups[f.in].append(line); return []; };
  const kids = fields.filter(Boolean).flatMap((f) => {
    if (f.group) {
      const line = groups[f.group] = el("details", { class: "group" }, el("summary", {}, f.title));
      if (f.when) seen(f, line);
      return place(f, line);
    }
    if (f.show) { if (f.when) seen(f, f.show); return place(f, f.show); }
    if (f.heading || f.note) {
      const line = f.heading ? el("h2", {}, f.heading) : el("p", { class: "soft" }, f.note);
      if (f.when) seen(f, line);
      return place(f, line);
    }
    if (f.button) {
      const line = el("div", {}, el("button", { type: "button", onclick: () => f.press(inputs) }, f.button), f.hint ? el("p", { class: "hint" }, f.hint) : null);
      if (f.when) seen(f, line);
      return place(f, line);
    }
    const id = "f-" + f.name;
    const props = { id, maxlength: f.max, min: f.min, max: f.most, required: !f.optional && f.type !== "checkbox", type: f.type, accept: f.accept, checked: f.type === "checkbox" && f.value === true, autocomplete: f.type === "password" ? "new-password" : null };
    const node = f.options ? el("select", { id }, f.options.map((o) => el("option", { value: o.value, selected: o.value === f.value }, o.text)))
      : el(f.long ? "textarea" : "input", f.long ? { ...props, type: null, class: "tall" } : props);
    if (!f.options && f.type !== "checkbox" && f.type !== "file") node.value = f.value == null ? "" : f.value;
    inputs[f.name] = node;
    const line = el("div", {}, f.type === "checkbox" ? el("label", { class: "check", for: id }, node, f.label) : [el("label", { for: id }, f.label), f.find ? finder(node) : node], f.hint ? el("p", { class: "hint" }, f.hint) : null);
    if (f.when) seen(f, line);
    return place(f, line);
  });
  const go = el("button", { class: "main" }, saveText);
  main.className = "form";
  main.replaceChildren(el("section", {}, el("h1", {}, title), el("form", { onsubmit: async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    go.disabled = true;
    try { say(""); const to = await save(Object.fromEntries(Object.entries(inputs).map(([k, n]) => [k, n.type === "checkbox" ? n.checked : n.type === "file" ? n.files[0] : n.type === "number" ? Number(n.value) : n.value]))); location.hash = typeof to === "string" ? to : back; }
    catch (err) { say(err.message); window.scrollTo(0, 0); }
    go.disabled = false;
  } }, kids, el("div", { class: "buttons" }, go, button(back, "Cancel")))), ...(more || []));
  for (const k of lines) if (k.see) k.see();
}

/** Which client the user pressed "Add a team" under. */
let addFor = null;
const teamFor = (o) => addFor === "new" || o.clients.some((c) => c.id === addFor) ? addFor : o.clients.length ? o.clients[0].id : "new";
/** Asked only while there is no place for the user's own work, because there is at most one. */
const OWN_LABEL = "This is my own work, not a client's", OWN_HINT = "Some AIs, such as MiniMax, only do your own work, never a client's.";
const noOwn = (o) => !o.clients.some((c) => c.own);
const clientFields = (o) => [
  { name: "client", find: true, label: "Which client is it for?", hint: "A team works for one client, and that can't be changed later.", value: String(teamFor(o)), options: [...o.clients.map((c) => ({ value: String(c.id), text: c.name })), { value: "new", text: "A new client…" }] },
  { name: "newClient", label: "The new client's name", max: 60, optional: true, after: "client", when: (i) => i.client.value === "new" },
  ...(noOwn(o) ? [{ name: "own", type: "checkbox", label: OWN_LABEL, hint: OWN_HINT, after: "client", when: (i) => i.client.value === "new" }] : []),
];
const forClient = (v) => v.client === "new" ? { newClient: v.newClient, own: v.own === true } : { client: Number(v.client) };
const emptyTeamForm = (o) => form("New team", "#/new-team", "Make the team", [
  { name: "name", label: "Team name", max: 60 },
  ...clientFields(o),
  { name: "reviewer", type: "checkbox", value: true, label: "With a reviewer", hint: "Checks each result before you get the answer. " + moreQuestions },
], async (v) => "#/team/" + (await api("edit/add-team", { name: v.name, reviewer: v.reviewer, ...forClient(v) })).id);

// ---------- A team from a description, a file or a ready one ----------

let looked = null, thought = { request: "", once: newOnce() };
const agentText = (a, more) => el("li", {}, el("h3", {}, a.name + more), el("p", { class: "answer" }, a.instructions), a.web ? el("p", { class: "soft" }, "Reads the web") : null, a.skills.map((s) => el("details", {}, el("summary", {}, "Skill: " + s.title), el("p", { class: "answer" }, s.text))));
const planText = (p) => [p.about ? el("p", {}, p.about) : null, el("ul", {}, agentText(p.lead, p.lead.name === "Lead" ? "" : " (lead)"), p.members.map((m) => agentText(m, "")), p.reviewer ? agentText(p.reviewer, " (reviewer)") : null),
  p.lists.length ? el("div", {}, el("h3", {}, "Lists"), p.lists.map((l) => el("p", {}, l.name + ": " + l.columns.join(", ")))) : null,
  p.schedules.length ? el("div", {}, el("h3", {}, "Schedules"), p.schedules.map((s) => el("p", { class: "answer" }, whenWords({ ...s.picked, tz: HERE }) + ": " + s.request))) : null,
  el("p", { class: "soft" }, "Up to " + plural(p.limits.jobs, "job") + " and " + plural(p.limits.minutes, "minute") + " of work for one request")];

/** All the ways to a new team. Each one but the empty one ends in the form where the user looks it over. */
function newTeamPage(o, ready) {
  main.className = "two";
  const box = el("textarea", { id: "described", maxlength: 10000, placeholder: "For example: every Monday, look at the prices of three garden shops and tell me what changed" });
  box.value = thought.request;
  box.addEventListener("input", () => { thought.request = box.value; });
  const fresh = el("input", { id: "fresh", maxlength: 60 }), mine = el("input", { id: "mine", type: "checkbox" });
  const freshLine = el("div", { hidden: true }, el("label", { for: "fresh" }, "The new client's name"), fresh, noOwn(o) ? [el("label", { class: "check", for: "mine" }, mine, OWN_LABEL), el("p", { class: "hint" }, OWN_HINT)] : null);
  const who = el("select", { id: "for", onchange: () => { addFor = who.value === "new" ? "new" : Number(who.value); freshLine.hidden = who.value !== "new"; } }, o.clients.map((c) => el("option", { value: c.id }, c.name)), el("option", { value: "new" }, "A new client…"));
  who.value = String(teamFor(o));
  freshLine.hidden = who.value !== "new";
  const go = el("button", { class: "main", onclick: async () => {
    if (go.disabled) return;
    go.disabled = true;
    try { say(""); const r = await api("new-team", { request: box.value, ...forClient({ client: who.value, newClient: fresh.value, own: mine.checked }), once: thought.once }); thought = { request: "", once: newOnce() }; location.hash = "#/work/" + r.id; }
    catch (e) { say(e.message); window.scrollTo(0, 0); }
    go.disabled = false;
  } }, "Propose a team");
  const file = el("input", { id: "file", type: "file", accept: ".json,application/json", onchange: async () => {
    try { say(""); if (file.files[0].size > 900000) throw new Error("This file is too big for a team."); looked = await api("team-file", { text: await file.files[0].text() }); location.hash = "#/new-team/file"; }
    catch (e) { say(e.message); file.value = ""; window.scrollTo(0, 0); }
  } });
  main.replaceChildren(el("div", { class: "col" },
    el("section", {}, el("h1", {}, "New team"), el("h2", {}, "Describe what you want"), el("label", { for: "described" }, "What should the team do for you?"), box, el("label", { for: "for" }, "Which client is it for?"), finder(who), freshLine,
      el("p", { class: "hint" }, "One of your computers asks its AI once and proposes the lead, the members, their jobs and the limits. You change what you like and save it."), el("div", { class: "buttons" }, go)),
    el("section", {}, el("h2", {}, "Start empty"), el("p", {}, "A lead and one member. You write the rest."), el("div", { class: "buttons" }, button("#/new-team/empty", "Start empty")))),
  el("div", { class: "col" }, el("section", {}, el("h2", {}, "Start with a ready team"), el("ul", {}, Object.entries(ready).map(([id, p]) => el("li", {}, el("h3", {}, p.name), el("p", {}, p.about), el("div", { class: "buttons" }, el("a", { class: "button", href: "#/new-team/ready/" + id, "aria-label": "Look at " + p.name }, "Look at it")))))),
    el("section", {}, el("h2", {}, "From a file"), el("p", {}, "A team that was saved as a file, by you or by someone else. You see all of it before anything is made."), el("label", { for: "file" }, "The team's file"), file)));
}

/** Everything a proposed team has, to change and save. from: what it comes from, for the server and for the words. */
const declineButton = (id) => el("button", { type: "button", class: "quiet", onclick: () => { if (confirm("Decline this suggestion? Nothing is changed, and it goes away.")) act(async () => { await api("edit/decline-suggestion", { id }); openForm = ""; location.hash = "#/"; })(); } }, "Decline");
const EITHER = " can read the web or use the client's tools, never both. Use two members for that.";
/** What an agent would need, by the app that suggested it. Nothing is ticked: only the user gives access. */
const wantFields = (k, name, w, app) => [
  w && w.web ? { name: k + "-web", type: "checkbox", value: false, label: name + " can search the web and open public pages", hint: app + " says why: " + w.web } : null,
  w && w.tools ? { name: k + "-tools", type: "checkbox", value: false, label: name + " can use the client's tools", hint: app + " says why: " + w.tools + " This tick alone gives no access: you choose the accounts on the next page." } : null,
];
/** Where to go after saving: to the first one whose accounts are still to be chosen. */
async function afterSaving(id, names) {
  const t = names.length ? await api("teams/" + id) : null, a = t && t.agents.find((x) => names.includes(x.name.trim()));
  return "#/team/" + id + (a ? "/agent/" + a.id + "/tools" : "");
}
function planForm(o, p, from) {
  const s = from.suggested, want = (a) => s && s.wants[a.name];
  const people = [["lead", p.lead, "The lead"], ...p.members.map((m, i) => ["m" + i, m, "Member " + (i + 1)]), ...(p.reviewer ? [["reviewer", p.reviewer, "The reviewer"]] : [])];
  const read = (v, k, a) => ({ name: v[k + "-name"], instructions: v[k + "-how"], skills: a.skills.map((s, i) => ({ title: s.title, text: v[k + "-skill" + i] })).filter((s) => s.text.trim()) });
  form("Look the team over", from.back, "Make the team", [
    ...(s ? [{ note: s.app + " suggests this team for " + s.client.name + ": " + s.why }] : []),
    { note: (p.about ? p.about + " " : "") + "Change what you like. Nothing is made until you save." + (from.file ? " It comes from a file, so read what each one is told to do." : "") },
    { name: "name", label: "Team name", max: 60, value: p.name },
    ...(from.client ? [] : clientFields(o)),
    ...people.flatMap(([k, a, title]) => [{ heading: title },
      ...(k[0] === "m" && p.members.length > 1 || k === "reviewer" ? [{ name: k + "-in", type: "checkbox", value: true, label: "Take " + a.name + " into the team" }] : []),
      { name: k + "-name", label: "Name", max: 60, value: a.name }, { name: k + "-how", label: "What " + a.name + " does", long: true, max: 10000, value: a.instructions },
      ...a.skills.map((s, i) => ({ name: k + "-skill" + i, label: "Skill: " + s.title, long: true, optional: true, max: 10000, value: s.text, hint: "Empty: left out." })),
      ...(s && k !== "reviewer" ? wantFields(k, a.name, want(a), s.app) : []),
      ...(k[0] === "m" && !(want(a) && want(a).web) ? [{ name: k + "-web", type: "checkbox", value: a.web && !from.file, label: "Can search the web and open public pages", hint: a.web && from.file ? "The file says that " + a.name + " needs it. Tick it only if you want that." : "Whoever reads the web can't use the client's tools." }] : [])]),
    ...(p.schedules.length ? [{ heading: "Schedules" }, { note: "They are paused at first. Turn them on, on the team's page, when you have seen its work." }] : []),
    ...p.schedules.flatMap((s, i) => [{ name: "s" + i + "-in", type: "checkbox", value: true, label: whenWords({ ...s.picked, tz: HERE }) }, { name: "s" + i, label: "What to ask each time", long: true, max: 10000, optional: true, value: s.request }]),
    ...(p.lists.length ? [{ heading: "Lists" }, ...p.lists.map((l) => ({ note: l.name + ": " + l.columns.join(", ") + ". You can change it on the team's page." }))] : []),
    { heading: "Limits for each request" },
    { name: "jobs", label: "Most jobs", type: "number", min: 1, most: 200, value: p.limits.jobs }, { name: "minutes", label: "Most minutes of work", type: "number", min: 1, most: 1440, value: p.limits.minutes },
  ], async (v) => {
    const chosen = people.filter(([k]) => v[k + "-in"] !== false && v[k + "-tools"]), both = chosen.find(([k]) => v[k + "-web"]);
    if (both) throw new Error(v[both[0] + "-name"] + EITHER);
    const plan = { name: v.name, lead: read(v, "lead", p.lead), members: p.members.map((m, i) => ({ ...read(v, "m" + i, m), web: v["m" + i + "-web"], in: v["m" + i + "-in"] !== false })).filter((m) => m.in),
      reviewer: p.reviewer && v["reviewer-in"] ? read(v, "reviewer", p.reviewer) : null, schedules: p.schedules.map((s, i) => ({ ...s, request: v["s" + i], in: v["s" + i + "-in"] })).filter((s) => s.in), lists: p.lists, limits: { ...p.limits, jobs: v.jobs, minutes: v.minutes } };
    const { id } = await api("edit/make-team", { plan, tz: HERE, ...(s ? { suggestion: s.id } : from.client ? { client: from.client, run: from.run } : forClient(v)) });
    // A first request to try waits in the box on the first page. Nothing is asked until the user presses the button.
    if (p.request && !draft) { draft = p.request; teamId = id; parts = null; }
    looked = null;
    return afterSaving(id, chosen.map(([k]) => v[k + "-name"].trim()));
  }, s ? [el("section", {}, el("p", {}, "Don't want this team?"), el("div", { class: "buttons" }, declineButton(s.id)))] : null);
}

/** What is different between two texts, sentence by sentence. */
function difference(was, now) {
  const cut = (t) => t.split(/\n+|(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean), a = cut(was), b = cut(now);
  const goes = a.filter((x) => !b.includes(x)), comes = b.filter((x) => !a.includes(x));
  return el("div", { class: "item" }, goes.length ? [el("p", {}, el("strong", {}, "Goes")), el("p", { class: "answer" }, el("s", {}, goes.join("\n")))] : null, comes.length ? [el("p", {}, el("strong", {}, "New")), el("p", { class: "answer" }, comes.join("\n"))] : null,
    goes.length || comes.length ? null : el("p", {}, "Only the order or the spaces are different."));
}
/** What an app would change in a team: each thing with its own tick. */
function changeTeamForm(s) {
  const text = (k, label, value) => ({ name: k + "-text", label, long: true, max: 10000, value });
  const late = "You changed this after it was suggested, so it isn't ticked. Taking it replaces your newer text.", gone = "This can't be done any more, because the team was changed.";
  const fields = s.parts.flatMap((p, i) => {
    const k = "p" + i, tick = (label, hint) => ({ name: k, type: "checkbox", value: !p.since, label, hint: p.since ? late : hint });
    const title = { name: "The team's name", agent: p.now && p.now.name, skill: p.who + ": skill " + p.title, add: "New " + (p.reviewer ? "reviewer" : "member"), wants: p.who, remove: p.who, schedule: "New schedule", list: "New list" }[p.do] || (p.was && p.was.name);
    if (p.gone) return [{ heading: title }, { note: gone }];
    if (p.do === "name") return [{ heading: title }, tick("Rename the team", "Now: " + p.now.text), { name: k + "-name", label: "Team name", max: 60, value: p.to }];
    if (p.do === "agent") return [{ heading: title }, { show: difference(p.now.text, p.to.instructions) }, tick("Change " + p.now.name), { name: k + "-name", label: "Name", max: 60, value: p.to.name }, text(k, "What " + p.to.name + " does", p.to.instructions)];
    if (p.do === "skill") return [{ heading: title }, { show: difference(p.now ? p.now.text : "", p.to) }, tick(p.now ? "Change this skill" : "Add this skill"), text(k, "The skill", p.to)];
    if (p.do === "add") return [{ heading: title + ": " + p.agent.name }, tick("Take " + p.agent.name + " into the team"), { name: k + "-name", label: "Name", max: 60, value: p.agent.name }, text(k, "What " + p.agent.name + " does", p.agent.instructions),
      ...p.agent.skills.map((x) => ({ show: el("details", {}, el("summary", {}, "Skill: " + x.title), el("p", { class: "answer" }, x.text)) })), ...wantFields(k, p.agent.name, p.wants, s.app)];
    if (p.do === "wants") return [{ heading: title }, ...wantFields(k, p.who, p.wants, s.app)];
    if (p.do === "remove") return [{ heading: title }, tick("Remove " + p.who + " from the team", "Jobs already given to " + p.who + " are still finished.")];
    if (p.do === "schedule") return [{ heading: title }, tick(whenWords({ ...p.schedule.picked, tz: HERE }), "Paused at first. You turn it on, on the team's page."), text(k, "What to ask each time", p.schedule.request)];
    return [{ heading: title }, tick("Add the list " + p.list.name, p.list.columns.join(", "))];
  });
  form("A change to " + s.team.name, "#/", "Save what is ticked", [{ note: s.app + " suggests this for " + s.client.name + ": " + s.why }, { note: "Nothing is changed until you save. Only what is ticked is taken." }, ...fields], async (v) => {
    const names = [], take = s.parts.flatMap((p, i) => {
      const k = "p" + i, web = v[k + "-web"] === true, tools = v[k + "-tools"] === true, name = v[k + "-name"] || p.who;
      if (p.gone || (p.do === "wants" ? !web && !tools : !v[k])) return [];
      if (web && tools) throw new Error(name + EITHER);
      if (tools) names.push(name.trim());
      return [{ part: i, version: p.now && p.now.version, name: v[k + "-name"], text: v[k + "-text"], web }];
    });
    const { id } = await api("edit/save-suggestion", { id: s.id, take, tz: HERE });
    return afterSaving(id, names);
  }, [el("section", {}, el("p", {}, "Don't want any of this?"), el("div", { class: "buttons" }, declineButton(s.id)))]);
}

function proposalBox(r) {
  const p = r.proposal;
  if (p && p.list && p.list.plan) {
    const l = p.list.plan, at = "#/team/" + p.list.team;
    return el("section", {}, el("h2", {}, "The proposed list: " + l.name), el("p", { class: "soft" }, "For the team " + p.list.name), el("ul", {}, l.columns.map((c, i) => el("li", {}, c, i === l.by ? el("p", { class: "soft" }, "By this one, your home sees that something is there already.") : null))),
      el("div", { class: "buttons" }, p.saved ? button(at, "Open the team") : button(at + "/list/from/" + r.id, "Change it and save")));
  }
  if (!p || !p.team) return null;
  return el("section", {}, el("h2", {}, p.saved ? "The team that was proposed" : "The proposed team: " + p.team.name), planText(p.team),
    el("div", { class: "buttons" }, p.saved ? button("#/team/" + p.saved, "Open the team") : el("a", { class: "button", href: "#/new-team/work/" + r.id }, "Change it and save")));
}

function filePage(id, plan) {
  main.className = "form";
  main.replaceChildren(el("section", {}, el("h1", {}, "Save as a file"), el("p", {}, "This is everything the file holds. Anyone who has it can make the same team in their own home."),
    el("p", {}, "Left out: the client, the connections and tools, the rules, notes, files, the rows of lists and work, and which AI each one uses. Your clients' names, links and email addresses in the text below were replaced. Read it once before you give it to someone: your home can't know every detail that points at a client."),
    el("h2", {}, plan.name), planText(plan), el("div", { class: "buttons" }, el("a", { class: "button", href: "/api/teams/" + id + "/save", download: "" }, "Save the file"), button("#/team/" + id, "Back"))));
}

function clientForm(o, id) {
  const c = o.clients.find((x) => x.id === id);
  if (!c) throw new Error("That client isn't here any more.");
  const n = o.teams.filter((t) => t.clientId === id).length;
  form("Rename client", "#/", "Save", [{ name: "name", label: "Name of the client", max: 60, value: c.name, hint: c.own ? "This one is for your own work. Some AIs, such as MiniMax, only work here. If you delete it, you can make one again with New client." : "Its teams keep their own names." }], (v) => api("edit/save-client", { id, name: v.name }),
    [el("section", {}, el("h2", {}, "Delete this client"), el("p", {}, (n ? "This also deletes its " + plural(n, "team") + ", with " + (n > 1 ? "their" : "its") + " schedules, notes, files and lists. " : "") + "Finished work stays in your home, and you can delete that work by itself."),
      el("div", { class: "buttons" }, el("button", { onclick: ask("Delete " + c.name + (n ? " and its " + plural(n, "team") : "") + "? That can't be undone.", async () => { await api("edit/remove-client", { id }); location.hash = "#/"; }) }, "Delete " + c.name)))]);
}

const teamNameForm = (t) => form("Rename team", "#/team/" + t.id, "Save", [
  { name: "name", label: "Team name", max: 60, value: t.name, hint: "This team works for " + t.client.name + ". The client's own name is changed on the first page." },
], (v) => api("edit/save-team", { team: t.id, ...t.limits, name: v.name }));

const settingsForm = (t) => form("Name and limits", "#/team/" + t.id, "Save", [
  { name: "name", label: "Team name", max: 60, value: t.name },
  { name: "jobs", label: "Most jobs for one request", type: "number", min: 1, value: t.limits.jobs },
  { name: "atOnce", label: "Most jobs at the same time", type: "number", min: 1, value: t.limits.atOnce, hint: "On all computers together. More at once is faster, but uses up an AI plan faster too." },
  { name: "minutes", label: "Most minutes of work for one request", type: "number", min: 1, value: t.limits.minutes, hint: "Only time in which a computer works counts." },
  { name: "sendBacks", label: "How often a result may be sent back", type: "number", min: 0, most: 5, value: t.limits.sendBacks, hint: "By the reviewer or your writing rules." },
  { name: "alone", label: "When a result is still sent back after the last try", value: t.limits.alone ? "yes" : "no", options: [{ value: "no", text: "Wait for me" }, { value: "yes", text: "Finish without me: use it and go on" }], hint: "Finish without me is for work at night. The answer names every such result and what was wrong with it, and the lead asks you nothing. A change to a client's tools, spending money and writing to people still wait for your button." },
  { name: "waitingDays", label: "Most days of waiting", type: "number", min: 1, value: t.limits.waitingDays, hint: "For example for a computer that is off. New limits count for new requests." },
  ...(t.ais.length ? [{ heading: "AIs this team may use" }, { note: "What the team works with is sent to these AIs. A new one stays off for a client's team until you tick it. An AI you choose for a member counts as allowed. What each one does with it was checked on " + t.dataChecked + "." }] : []),
  ...t.ais.map((x, n) => ({ name: "ai" + n, type: "checkbox", value: x.on || x.by.length > 0, label: x.ai, hint: [x.data, x.paid ? "Costs money for each question, up to the spending limit you chose." : "", x.by.length ? x.by.join(" and ") + (x.by.length > 1 ? " work with it." : " works with it.") : "", x.connected ? "" : "On no computer right now."].filter(Boolean).join(" ") })),
], (v) => {
  const { name, jobs, atOnce, minutes, sendBacks, waitingDays } = v, ticked = t.ais.filter((x, n) => v["ai" + n]).map((x) => x.ai);
  const same = t.ais.every((x, n) => v["ai" + n] === (x.on || x.by.length > 0));
  return api("edit/save-team", { team: t.id, name, jobs, atOnce, minutes, sendBacks, waitingDays, alone: v.alone === "yes", ...(same ? {} : { ais: ticked }) });
});

/** Who keeps to a rule. A reviewer works from the team's rules alone. */
const keeperField = (t, agent) => ({ name: "agent", label: "Who keeps to it?", value: agent ? String(agent.id) : "", hint: "The reviewer checks by the rules for the whole team only.",
  options: [{ value: "", text: "Everyone in " + t.name }, ...t.agents.filter((a) => a.role !== "reviewer").map((a) => ({ value: String(a.id), text: "Only " + a.name }))] });
const keeperOf = (v) => v.agent ? Number(v.agent) : null;

function nextTimeForm(t, r) {
  form("For next time", "#/work/" + r.id, "Save the rule", [
    { name: "text", label: "What should your team keep doing, or do differently?", max: 500, long: true, hint: "For example: comparing the prices in a list was good, do that every time. It becomes a rule for all later work, and you can take it back." },
    { ...keeperField(t, null), value: "" },
    r.google ? { note: "This work read from Google. A rule is kept for good, so write nothing in it that came from there." } : null,
  ], (v) => api("edit/teach", { team: t.id, run: r.id, text: v.text, agent: keeperOf(v) }));
}

function ruleForm(t, id) {
  const r = [...t.rules, ...t.lessons, ...t.asked].find((x) => x.id === id);
  if (id !== null && !r) throw new Error("That rule isn't here any more.");
  form(r ? "Change rule" : "Add a rule", "#/team/" + t.id, "Save", [{ name: "text", label: "Rule", max: 500, long: true, value: r && r.text, hint: "For example: write prices in euros. A rule never gives anyone more access." }, keeperField(t, r && r.state !== "asked" ? r.agent : null)],
    (v) => api("edit/save-rule", { team: t.id, text: v.text, agent: keeperOf(v), ...(r ? { id } : {}) }));
}

const writingForm = (t) => form("Writing rules", "#/team/" + t.id, "Save", [
  { name: "dashes", type: "checkbox", value: !!t.writing.dashes, label: "No long dashes", hint: "A result with one is sent back. Ranges such as 9\u201317 are fine." },
  { name: "quotes", type: "checkbox", value: !!t.writing.quotes, label: "Straight quotes, not curly ones", hint: "Your home puts these right by itself. Nothing is sent back." },
  { name: "length", type: "number", min: 0, most: 20000, value: t.writing.length || 0, label: "Longest text for one result, in characters", hint: "0 means no limit." },
  { name: "words", long: true, optional: true, max: 2000, value: (t.writing.words || []).join("\n"), label: "Words that may not be used", hint: "One word or phrase on each line. New rules count for new jobs." },
], (v) => api("edit/save-writing", { team: t.id, ...v }));

/** One field for each AI, because each has its own models. Only the one of the chosen AI shows. */
const MODELS = {
  Claude: ["The one for the level", "Opus uses more of your plan than Sonnet, and Haiku less."],
  Codex: ["The one for the level", "The ones your computers say your plan has. A new one shows up within a few hours, or when Ringkeeper Agents starts there."],
  Ollama: ["The one chosen on the computer", "The ones on your computers."],
  MiniMax: ["The one for the level", "MiniMax-M4 costs about five times as much as the Flash one."],
  ...Object.fromEntries(["OpenAI", "Gemini", "Grok", "Groq", "Mistral"].map((ai) => [ai, ["The one for the level", "The ones this app knows the price of."]])),
  "Gemini free key": ["The one for the level", "The ones that are free to use."],
  OpenRouter: ["", "Its name on openrouter.ai/models, such as maker/model. Each question costs what that page says. Empty means the one you chose with the key."],
};
const EFFORTS = [["", "As the level says"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra high"], ["max", "Highest"]].map(([value, text]) => ({ value, text }));
/** Which model and how hard it thinks, for the main AI and each backup. Folded away: the level is enough for most. */
const exactFields = (t, which, label, was) => [
  ...Object.entries(MODELS).map(([ai, [standard, hint]]) => {
    const now = was && was.ai === ai ? was.model : "", all = t.models[ai] || [];
    return { in: "exact", name: which + "Model" + ai, label: "Model of " + label, value: now, hint, after: ["ai0", which], when: (i) => i[which].value === ai && i.ai0.value !== "any",
      ...(ai === "OpenRouter" ? { optional: true, max: 120 }
        : { options: [{ value: "", text: standard }, ...all.map((m) => ({ value: m.id, text: m.name })), ...(now && !all.some((m) => m.id === now) ? [{ value: now, text: now + ", which no computer has now" }] : [])] }) };
  }),
  { in: "exact", name: which + "Effort", label: "How hard " + label + " thinks", value: (was && was.effort) || "", options: EFFORTS, after: ["ai0", which], when: (i) => i.ai0.value !== "any" && i[which].value !== "" },
];
const BACKUPS = ["the first backup", "the second backup", "the third backup"];

function agentForm(t, a, o) {
  const back = "#/team/" + t.id, at = back + "/agent/" + (a && a.id);
  const had = a && a.mainAi !== "any" ? [{ ai: a.mainAi, model: a.mainModel, effort: a.mainEffort }, ...a.backups] : [];
  const ais = t.ais.map((x) => x.ai).map((x) => ({ value: x, text: x }));
  // Plans first, then what costs money, then the model on a computer. Only what this team may use already.
  const good = t.ais.filter((x) => x.connected && (x.on || x.by.length)).map((x) => x.ai).sort((x, y) => ["OpenRouter", "OpenAI", "Gemini", "Grok", "Groq", "Mistral", "MiniMax", "Gemini free key", "Ollama"].indexOf(x) - ["OpenRouter", "OpenAI", "Gemini", "Grok", "Groq", "Mistral", "MiniMax", "Gemini free key", "Ollama"].indexOf(y));
  const one = (i) => i.ai0.value !== "any";
  const suggest = (i) => {
    const list = good.filter((x) => x !== i.ai0.value);
    say(list.length ? "" : "No other AI that this team may use is connected.");
    // From the last to the first, because an empty one hides those after it.
    for (const n of [1, 2, 3]) { i["ai" + n].value = list[n - 1] || ""; i["ai" + n].dispatchEvent(new Event("change")); }
  };
  form(a ? "Change " + a.name : "Add a member", back, "Save", [
    { name: "name", label: "Name", max: 60, value: a && a.name },
    { name: "instructions", label: "What this agent does and how", max: 10000, long: true, value: a && a.instructions, hint: "Jobs already given out keep the instructions they started with. Another level or AI counts for everything that starts from now on." },
    { name: "level", label: "Level", value: a ? a.level : "standard", options: [{ value: "light", text: "Light: simple, repeated work" }, { value: "standard", text: "Standard: everyday work" }, { value: "strong", text: "Strong: the hardest work, uses more of your plan" }], hint: "Decides which model works and how hard it thinks. A backup works at the same level." },
    { name: "ai0", label: "AI", value: a ? a.mainAi : "any", options: [{ value: "any", text: "Any AI this team may use" }, ...ais], hint: "Any means your plans first, then a paid key, then a model on the computer. Choosing one here also allows it for this team." + (t.ais.some((x) => x.paid && x.connected) ? " " + t.ais.filter((x) => x.paid && x.connected).map((x) => x.ai).join(", ") + ": each question costs money, up to the spending limit you chose." : "") },
    ...BACKUPS.map((label, n) => ({ name: "ai" + (n + 1), label: ["If it can't go on, use", "Then", "Then"][n], value: had[n + 1] ? had[n + 1].ai : "", options: [{ value: "", text: "No backup" }, ...ais], after: ["ai0", "ai1", "ai2"].slice(0, n + 1), when: (i) => one(i) && (!n || (i.ai1.value !== "" && (n < 2 || i.ai2.value !== ""))),
      hint: n ? "" : "It goes on when the AI is at its limit, down, signed out, has a refused key or can't start its model. Never because an AI refused a job or a check failed. You are still told what to fix." })),
    { button: "Suggest backups", press: suggest, after: "ai0", when: one },
    ...(!a || a.role === "member") && ((a && a.pictures) || t.ais.some((x) => (x.ai === "Codex" || x.ai === "OpenRouter") && x.connected)) ? [{ name: "pictures", type: "checkbox", value: !!(a && a.pictures), label: "Can make pictures",
      hint: "Codex makes them, so this also allows Codex for this team. One picture uses about 3 to 5 times as much of your ChatGPT plan as other questions do, and the free plan can't make any. OpenRouter makes them if you choose it above, as the AI or as a backup, or if any AI may be used and Codex can't: about 3 cents each, also with every computer off." }] : [],
    { group: "exact", title: "Choose exact models" },
    { in: "exact", note: "Light is " + t.levels.words.light + ".", after: "level", when: (i) => i.level.value === "light" }, { in: "exact", note: "Standard is " + t.levels.words.standard + ".", after: "level", when: (i) => i.level.value === "standard" }, { in: "exact", note: "Strong is " + t.levels.words.strong + ".", after: "level", when: (i) => i.level.value === "strong" },
    { in: "exact", note: "Checked on " + t.levels.checked + ". With a model of your own, the level no longer counts for that AI.", after: "ai0", when: one }, { in: "exact", note: "Choose one AI above to pick its model yourself.", after: "ai0", when: (i) => !one(i) },
    ...["the AI", ...BACKUPS].flatMap((label, n) => exactFields(t, "ai" + n, label, had[n])),
  ], (v) => {
    const chosen = (n) => { const ai = v["ai" + n]; return { ai, model: v["ai" + n + "Model" + ai] || "", effort: v["ai" + n + "Effort"] || "" }; }, any = v.ai0 === "any", main = chosen(0), backups = [];
    for (const n of [1, 2, 3]) { if (any || !v["ai" + n]) break; backups.push(chosen(n)); }
    return api("edit/save-agent", { team: t.id, name: v.name, instructions: v.instructions, level: v.level, mainAi: v.ai0, mainModel: any ? "" : main.model, mainEffort: any ? "" : main.effort, backups, ...("pictures" in v ? { pictures: v.pictures } : {}), ...(a ? { id: a.id, version: a.version } : {}) });
  },
  a ? [el("section", {}, el("h2", {}, "Skills"), el("p", { class: "soft" }, "Written instructions for one kind of work, usable on any AI. A skill never gives more access. All of them go along with every question, so keep them short."),
    a.skills.length ? el("ul", {}, a.skills.map((s) => el("li", {}, el("h3", {}, s.title), el("p", { class: "soft" }, s.text.length > 200 ? s.text.slice(0, 200) + "…" : s.text),
      el("div", { class: "buttons" }, button(at + "/skill/" + s.id, "Change"),
        el("button", { class: "quiet", onclick: ask("Remove the skill " + s.title + "?", async () => { await api("edit/remove-skill", { team: t.id, agent: a.id, id: s.id }); location.hash = back; }) }, "Remove"))))) : el("p", {}, "No skills yet."),
    el("div", { class: "buttons" }, button(at + "/skill/new", "Add a skill")))] : [el("p", { class: "soft" }, "You can add skills once the member is saved.")]);
}

const CONNECT = "https://github.com/alexyushkin/ringkeeper-connect/releases/latest";
const getConnect = () => el("a", { class: "button", href: CONNECT, target: "_blank", rel: "noreferrer" }, "Get Ringkeeper Connect");
/** Once there is a second client. It is one line, and gone for good once the user closes it. */
const connectLine = (o) => o.connect.linked || o.connect.closed || o.clients.filter((c) => !c.own).length < 2 ? null : el("section", {},
  el("p", {}, "Should your teams look into your clients' accounts, such as Notion or email? Ringkeeper Connect does that, and keeps each client apart. It's optional: the public web doesn't need it."),
  el("div", { class: "buttons" }, getConnect(), el("button", { class: "quiet", onclick: act(() => api("edit/close-connect", {})) }, "Don't show this again")));
/** What it may ask for. One that was ticked as a change and only looks now is no longer among them. */
const stillAsks = (t, a) => a.asks.filter((n) => !t.offers.some((o) => o.name === n && !o.changes));

/** What the user sees who chooses the client's tools while there are none. */
function noToolsYet(t, connect) {
  if (t.links.length) return el("p", {}, "Ringkeeper Connect has nothing for " + t.client.name + " that can be offered here. Connect an account for this client there first.");
  if (connect.linked || connect.closed) return el("p", {}, "No computer reaches the tools of " + t.client.name + " yet. The team's page says how, under The client's tools.");
  const box = el("div", { class: "item" }, el("p", {}, "This needs Ringkeeper Connect on one of your computers. You sign in to each account there once, and each team only reaches its own client. It works while that computer is on."),
    el("p", { class: "soft" }, "It's optional: research on the public web doesn't need it."),
    el("div", { class: "buttons" }, getConnect(), el("button", { type: "button", class: "quiet", onclick: async () => { try { await api("edit/close-connect", {}); box.replaceWith(el("p", {}, "This won't be shown again.")); } catch (e) { say(e.message); } } }, "Don't show this again")));
  return box;
}
function toolsForm(t, a, connect) {
  const rest = (o) => { const w = toolWords(o.name.slice(o.name.indexOf("__") + 2)); return w[0].toUpperCase() + w.slice(1); }, key = (n) => n.slice(0, Math.max(0, n.indexOf("__")));
  // The lead makes no results, and a change always belongs to one.
  const all = t.offers.filter((o) => !o.changes || a.role !== "lead").toSorted((x, y) => x.name < y.name ? -1 : 1).map((o, n) => ({ ...o, field: "o" + n }));
  const accounts = [...new Set([...all.map((o) => key(o.name)), ...a.accounts.map((x) => x.account)])].map((id, n) => {
    const mine = all.filter((o) => key(o.name) === id), had = a.accounts.find((x) => x.account === id), one = a.tools.filter((x) => key(x) === id);
    return { id, field: "a" + n, name: mine.length ? mine[0].from : had.name, had, on: !!had || one.length > 0, looks: mine.filter((o) => !o.changes), changes: mine.filter((o) => o.changes), asks: mine.filter((o) => o.changes && a.asks.includes(o.name)).length,
      // One that was ticked by itself before stays the only one, until the user says otherwise.
      has: (o) => had ? !had.off.includes(o.name) : !one.length || one.includes(o.name) };
  });
  const missing = stillAsks(t, a).filter((x) => !all.some((o) => o.name === x)).map((x, n) => ({ name: x, field: "g" + n }));
  const hidden = Math.max(0, ...t.links.map((l) => l.left.keys || 0));
  const web = a.tools.includes("web"), some = accounts.length + missing.length > 0;
  const kinds = [{ value: "none", text: "Nothing: only what is in the job" }, ...(a.role === "lead" ? [] : [{ value: "web", text: "The web" }]), { value: "client", text: "The client's tools" }];
  const client = (i) => i.use.value === "client", later = { after: "use", when: client };
  const about = (o, more) => [o.google ? "Google's own tool." : "", more, o.about, o.shared ? "Added in Connect for every client: check that it holds nothing of another client." : "", t.links.length > 1 && o.on.length ? "On " + o.on.join(", ") + "." : ""].filter(Boolean).join(" ");
  form("What " + a.name + " can use", "#/team/" + t.id, "Save", [
    { name: "use", label: "Where " + a.name + " looks things up", value: web ? "web" : a.tools.length + a.asks.length + a.accounts.length ? "client" : "none", options: kinds,
      hint: a.role === "lead" ? "The lead sees everything the team finds, so it can't read the web." : "Never both the web and the client's tools: a web page could talk an agent into giving away what it found there. Use two members for that." + (some ? "" : " This client has no tools connected yet.") },
    { note: "Searches the web and opens public pages, on whichever computer does the job. While none is on, your home can open pages with a key of its own. It can't sign in, fill in forms or buy anything. Only Claude can search for now. Codex opens addresses it is given and follows links, so choose Claude for " + a.name + " if it has to search.", after: "use", when: (i) => i.use.value === "web" },
    ...(some ? [] : [{ show: el("div", {}, noToolsYet(t, connect)), ...later }]),
    some && { note: "Tick what " + a.name + " may look things up in." + (a.role === "lead" ? "" : " Nothing is changed or sent without your approval, unless you tick a save to go in by itself."), ...later },
    ...(all.some((o) => o.google) ? [{ note: "Google allows keeping what its tools find for 30 days at most. So 30 days after a work first gets one of them, your home deletes everything that work wrote since, also the final answer. The same happens when Google is disconnected. Copy what you need before.", ...later }] : []),
    ...accounts.flatMap((x) => [
      x.looks.length || x.had ? { name: x.field, type: "checkbox", value: x.on, label: x.name + ": look things up", ...later } : null,
      { group: x.id, title: (x.looks.length ? "See what's included in " + x.name : x.name + ": what " + a.name + " may ask you to change") + (x.asks ? " (may ask for " + plural(x.asks, "change") + ")" : ""), ...later },
      x.looks.length ? { in: x.id, note: "These only look something up. If " + x.name + " gets a new one later, it is included and your home tells you." } : x.had ? { in: x.id, note: "No computer has anything of this at the moment." } : null,
      ...x.looks.map((o) => ({ in: x.id, name: o.field, type: "checkbox", value: x.has(o), label: rest(o), hint: about(o), after: x.field, when: (i) => i[x.field].checked })),
      ...(x.changes.length ? [{ in: x.id, heading: "Can change something" }, { in: x.id, note: "Off until you switch it on, at most 20 for one agent. " + a.name + " can then ask for it, and nothing happens until you approve that exact change." },
        ...(x.changes.some((o) => o.saves) ? [{ in: x.id, note: "Some only write something down for you to look at. Those can go in without asking you, once the team's reviewer passed the result. Anything unclear still asks you, and so does work that began with a private link." + (t.agents.some((y) => y.role === "reviewer") ? "" : " This team has no reviewer, so they all ask you.") }] : [])] : []),
      ...x.changes.map((o) => ({ in: x.id, name: o.field, type: "checkbox", value: a.asks.includes(o.name), label: rest(o), hint: about(o, o.unsure ? "It doesn't say clearly that it only looks, so it waits for your approval too." : "") })).flatMap((f, n) => { const o = x.changes[n]; return o.saves || a.saves.includes(o.name)
        ? [f, { in: x.id, name: o.field + "s", type: "checkbox", value: a.saves.includes(o.name), label: rest(o) + " without asking me", after: o.field, when: (i) => i[o.field].checked }] : [f]; }),
    ]),
    ...(hidden ? [{ note: "Never offered: " + plural(hidden, "action") + " that can show or make keys, passwords or sign-in settings.", ...later }] : []),
    ...(missing.length ? [{ heading: "Not there right now", ...later }] : []), ...missing.map((o) => ({ name: o.field, type: "checkbox", value: true, label: toolWords(o.name), hint: "No computer has this at the moment.", ...later })),
  ], (v) => {
    const on = v.use === "client";
    if (on && !some) throw new Error("Nothing of " + t.client.name + " is connected yet, so there is nothing to choose.");
    return api("edit/save-tools", { team: t.id, agent: a.id, before: { tools: a.tools, asks: a.asks, saves: a.saves, accounts: a.accounts.map(({ account, off }) => ({ account, off })) },
      tools: v.use === "web" ? ["web"] : [], asks: on ? [...all.filter((o) => o.changes && v[o.field]), ...missing.filter((o) => v[o.field])].map((o) => o.name) : [],
      saves: on ? [...all.filter((o) => o.changes && v[o.field] && v[o.field + "s"]).map((o) => o.name), ...missing.filter((o) => v[o.field] && a.saves.includes(o.name)).map((o) => o.name)] : [],
      accounts: on ? accounts.filter((x) => v[x.field] && (x.had || x.looks.some((o) => v[o.field]))).map((x) => ({ account: x.id,
        off: [...x.looks.filter((o) => !v[o.field]).map((o) => o.name), ...(x.had ? x.had.off.filter((n) => !x.looks.some((o) => o.name === n)) : [])] })) : [] });
  });
  main.firstChild.querySelector("h1").after(el("p", { class: "soft" }, "For " + t.client.name + ". What you add counts for new jobs. What you take away also counts for jobs that haven't started, and for changes that aren't made yet."));
}

/** For an agent, or for a connection of the client. */
function whereForm(t, name, tied, whose) {
  const on = (tied || []).map((h) => h.id);
  form("Where " + name + (whose.agent ? " works" : " is used"), "#/team/" + t.id, "Save", [
    { name: "only", label: "Computers", value: tied ? "only" : "any", options: [{ value: "any", text: "Any computer" }, { value: "only", text: "Only the ones I tick" }],
      hint: whose.agent ? "For example when the files or sign-ins " + name + " needs are only on one of them." : "Counts for every team of " + t.client.name + ", for looking things up and for changes you approve." },
    ...t.computers.map((h) => ({ name: "h" + h.id, type: "checkbox", value: on.includes(h.id), label: h.name, after: "only", when: (i) => i.only.value === "only" })),
  ], (v) => api("edit/save-tie", { team: t.id, ...whose, before: tied && on, only: v.only === "only", helpers: t.computers.filter((h) => v["h" + h.id]).map((h) => h.id) }));
  main.firstChild.querySelector("h1").after(el("p", { class: "soft" }, "While none of the ticked computers is on, the work waits. A backup AI doesn't move it to another computer either. This counts at once, also for jobs that wait now. One that is being worked on is finished where it is."));
}

function skillForm(t, a, id) {
  const s = a.skills.find((x) => x.id === id);
  if (id !== null && !s) throw new Error("That skill isn't here any more.");
  form(s ? "Change skill" : "Add a skill for " + a.name, "#/team/" + t.id + "/agent/" + a.id, "Save", [
    { name: "title", label: "Skill name", max: 60, value: s && s.title, hint: "For example: compare prices" },
    { name: "text", label: "How to do it", max: 10000, long: true, value: s && s.text },
  ], (v) => api("edit/save-skill", { team: t.id, agent: a.id, ...v, ...(s ? { id, version: s.version } : {}) }));
}

function copyForm(t, a, o) {
  form("Copy " + a.name, "#/team/" + t.id, "Copy", [{ name: "to", find: true, label: "To which team?", value: String(t.id), options: o.teams.map((x) => ({ value: String(x.id), text: x.name + ", for " + x.client })),
    hint: "Copies the instructions and skills, nothing else. Look through them first if the other team is for another client." }],
  async (v) => { await api("edit/copy-agent", { team: t.id, id: a.id, to: Number(v.to) }); return "#/team/" + v.to; });
}

const decided = (r, j, d, how) => act(() => api("runs/" + r.id + "/decide", { job: j.id, n: d.n, version: d.version, do: how }));
const stateWords = { back: "Sent back", user: "Needs you", dropped: "Dropped" };

const madeHow = (d) => d.switched || d.sameAi ? el("p", { class: "soft" }, [d.switched, d.sameAi ? "Written and checked by the same AI, " + d.sameAi + "." : ""].filter(Boolean).join(" ")) : null;
function result(r, j, d) {
  const key = j.id + "/" + d.n, at = "#/work/" + r.id + "/job/" + j.id + "/result/" + d.n;
  // The buttons come when the job has nothing else to wait for: the last decision is what sends it on.
  const mine = d.state === "user" && j.status === "asking";
  const more = el("details", { open: opened.has(key), ontoggle: (e) => { e.target.open ? opened.add(key) : opened.delete(key); } },
    el("summary", {}, "Details and sources"), formatted(d.text),
    el("ul", {}, d.points.map((p) => el("li", {}, bold(p.text), " ", tag(p.basis === "checked" ? "done" : "waiting", p.basis === "checked" ? "Checked" : "Assumed")))),
    (d.rows || []).map((row) => el("dl", { class: "details" }, row.filter((v) => v.value).flatMap((v) => [el("dt", {}, v.column), el("dd", {}, v.value + " ", tag(...MARKS[v.basis === "checked" ? "source" : "assumed"]))]))),
    d.sources.length ? d.sources.map((s) => el("p", { class: "soft" }, link(s, j.tools), ", read " + time(Date.parse(s.readAt)))) : el("p", { class: "soft" }, "No sources."));
  return el("li", {}, el("div", { class: "row" }, el("h3", {}, d.n + ". ", bold(d.title)), stateWords[d.state] ? tag(d.state, stateWords[d.state]) : d.open ? tag("back", "Without the reviewer's OK") : null),
    el("p", { class: "soft" }, [d.member, d.helper, d.ai, time(d.savedAt)].filter(Boolean).join(" · ")), madeHow(d), madeBox(r.id, d),
    d.open ? formatted("Still open: " + d.open) : null,
    d.long ? el("p", { class: "soft" }, "Kept, though it is long. " + d.long) : null,
    d.why && (d.state === "back" || d.state === "user") ? el("div", { class: mine ? "decide" : "" }, formatted("To change: " + d.why),
      mine ? el("div", { class: "buttons" }, el("button", { onclick: decided(r, j, d, "accept") }, "Accept as it is"), button(at + "/edit", "Edit it"), button(at + "/back", "Send back"),
        el("button", { class: "quiet", onclick: () => { if (confirm("Drop this result? The team goes on without it.")) decided(r, j, d, "drop")(); } }, "Drop it")) : null) : null,
    more, d.version > 1 || d.why || d.canEdit ? el("p", { class: "soft" }, d.version > 1 || d.why ? el("a", { href: at }, plural(d.version, "version") + " and what was said") : null, d.canEdit && (d.version > 1 || d.why) ? " · " : null,
      d.canEdit ? el("a", { href: at + "/edit", "aria-label": "Edit result " + d.n }, "Edit") : null) : null,
    d.asks.map((c) => changeBox(c)));
}

/** The picture of a result, with a button to keep it. */
const madeBox = (run, d) => {
  if (!d.picture) return null;
  const src = "/api/runs/" + run + "/pictures/" + d.picture, name = (d.title.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "picture") + ".png";
  return el("div", { class: "made" }, el("a", { href: src, target: "_blank", rel: "noopener" }, el("img", { src, alt: d.text.replaceAll("**", ""), loading: "lazy" })), el("div", { class: "buttons" }, el("a", { class: "button", href: src, download: name }, "Save the picture")));
};

const said = { ok: "is fine with it", back: "sent it back", shorten: "asked for a shorter text", used: "used it all the same, because the team finishes without you", long: "kept it, though it is long", dropped: "dropped it", edited: "edited it" };
function versionsPage(run, all) {
  main.className = "form";
  main.replaceChildren(el("section", {}, el("h1", {}, bold(all[0].title)), el("p", { class: "soft" }, "Every version of this result, the newest first."), button("#/work/" + run, "Back to the work")),
    ...all.map((v) => el("section", {}, el("h2", {}, "Version " + v.version), el("p", { class: "soft" }, v.by + " · " + time(v.savedAt)), madeHow(v),
      v.title === all[0].title ? null : el("h3", {}, bold(v.title)), madeBox(run, v), formatted(v.text),
      v.said.length ? el("ul", {}, v.said.map((s) => el("li", {}, el("p", { class: "answer" }, (s.by === "You" ? { ok: "You accepted it" }[s.verdict] || "You " + said[s.verdict] : s.by + " " + said[s.verdict]) + (s.notes ? ": " + s.notes : ".")), el("p", { class: "soft" }, time(s.at))))) : null)));
}

/** Back to the list on the front page, if that is where the user came from. */
const backTo = (run) => fromHome ? "#/" : "#/work/" + run;

function decideForm(run, job, n, how, all) {
  const v = all[0], back = backTo(run);
  const send = (more) => api("runs/" + run + "/decide", { job, n, version: v.version, do: how, ...more });
  if (how === "edit") return form("Edit result " + n, back, "Save as the new version", [
    { name: "title", label: "Name", max: 500, value: v.title },
    { name: "text", label: "Text", max: 20000, long: true, value: v.text, hint: "Your version counts as it is: nobody checks it again. The one before is kept. Work already going on keeps the old text, but a final answer being written starts again with yours." },
  ], send);
  form("Send back result " + n, back, "Send back", [{ name: "comment", label: "What should change?", max: 2000, long: true, hint: "The one who makes it again gets your words, and so does the reviewer." }], send);
}

const answerForm = (r) => form("Edit the final answer", "#/work/" + r.id, "Save as the new version", [
  { name: "text", label: "Answer", max: 20000, long: true, value: r.answers[0].text, hint: "The version before is kept." },
], (v) => api("runs/" + r.id + "/answer", { version: r.answers[0].version, text: v.text }));

const replyForm = (r, q) => form("Answer the lead", backTo(r.id), "Send the answer", [
  { name: "text", label: "Your answer", max: 4000, long: true, hint: "The lead uses it for the rest of this work. It doesn't approve any change." },
], (v) => api("runs/" + r.id + "/reply", { n: q.n, text: v.text }), [el("section", {}, el("h2", {}, "The question"), formatted(q.question))]);

function questionBox(r) {
  const q = r.status === "working" && r.questions.find((x) => x.answer === null);
  const before = r.questions.filter((x) => x.answer !== null);
  return [q ? el("section", { class: "decide" }, el("h2", {}, "The lead asks you"), formatted(q.question), el("p", { class: "soft" }, "The work waits for your answer."),
    el("div", { class: "buttons" }, button("#/work/" + r.id + "/reply", "Answer"), el("button", { class: "quiet", onclick: act(() => api("runs/" + r.id + "/reply", { n: q.n, decide: true })) }, "Let the lead decide"))) : null,
  before.length ? el("section", {}, el("h2", {}, "What the lead asked you"), el("ul", {}, before.map((x) => el("li", {}, formatted(x.question), el("p", { class: "answer" }, "You: " + x.answer))))) : null];
}

function answerBox(r) {
  if (!r.answers.length) return null;
  const [now, ...old] = r.answers;
  return el("section", {}, el("h2", {}, now.by === "You" ? "The final answer, changed by you" : now.by === "Your home" ? "What there is, put together by your home" : "The lead's answer"),
    r.answerIsOlder ? el("p", {}, "You changed a result after this answer was written, so it may still hold the old text.") : null,
    start("answer:" + r.id, now.text, formatted(now.text), true), r.google && r.google.gone ? null : el("div", { class: "buttons" }, button("#/work/" + r.id + "/answer", "Edit the answer")),
    old.length ? el("details", {}, el("summary", {}, "Earlier versions"), old.map((v) => el("div", {}, el("p", { class: "soft" }, v.by + " · " + time(v.at)), formatted(v.text)))) : null);
}

/** Every action the work looked something up with, and what the filter kept from the AI. */
function usedBox(r) {
  const did = r.jobs.filter((j) => j.used.length);
  if (!did.length) return "";
  const times = (n) => n === 1 ? "once" : n + " times";
  const hid = (u) => Object.entries(u.hidden).map(([kind, n]) => kind + (n > 1 ? " (" + n + " times)" : "")).join(", ");
  return el("section", {}, el("h2", {}, "What it looked up with"), did.map((j) => el("div", {}, el("h3", {}, j.member + ": " + j.title), el("ul", {}, j.used.map((u) => el("li", {},
    (u.action === "web" ? "Opened public web pages" : toolWords(u.action)) + ", " + times(u.times) + (u.failed ? ", and " + (u.failed === u.times ? "it didn't work" : u.failed + " of them didn't work") : "") + ".",
    el("p", { class: "soft" }, hid(u) ? "Hidden from the AI: " + hid(u) + "." : "Nothing had to be hidden from the AI.")))))),
    el("p", { class: "hint" }, "The filter knows many kinds of keys and passwords, but it can't catch everything." + (did.some((j) => j.used.some((u) => u.action === "web")) ? " Searches an AI makes on the web by itself aren't counted here." : "")));
}

function workPage(r) {
  const jobs = r.jobs.filter((j) => j.kind === "member");
  // While something is being worked on, only the job itself says what it waits for.
  const needs = r.status === "working" ? jobs.filter((j) => j.status === "asking").flatMap((j) => j.done).filter((d) => d.state === "user").length : 0;
  const changes = jobs.flatMap((j) => j.done).flatMap((d) => d.asks).filter((c) => c.state === "asked" || c.state === "unsure");
  moved(changes.map((c) => c.id));
  const asks = r.status === "working" && r.questions.some((q) => q.answer === null);
  const waiting = r.jobs.some((j) => j.status === "working") ? null : r.jobs.find((j) => j.waitingFor);
  // With many results, those of finished jobs fold up. What needs the user or is still being made never does.
  const many = jobs.reduce((n, j) => n + j.done.length, 0) > 3, happened = r.events.slice().reverse().map((e) => el("li", {}, e.text, el("p", { class: "soft" }, time(e.at))));
  const fold = (key, title, node) => el("details", { open: opened.has(key), ontoggle: (e) => { e.target.open ? opened.add(key) : opened.delete(key); } }, el("summary", {}, title), node);
  main.className = "two";
  main.replaceChildren(
    el("div", { class: "col" },
      el("section", {}, el("div", { class: "row" }, el("h1", {}, r.team), tag(needs || asks || changes.length ? "asking" : waiting ? "waiting" : r.status)), start("request:" + r.id, r.request, el("p", { class: "answer" }, r.request)),
        r.files.length ? el("p", {}, "With it: ", r.files.flatMap((f, i) => [i ? ", " : "", el("a", { href: "#/team/" + r.teamId + "/document/" + f.id }, f.title)])) : null,
        r.step ? el("p", {}, "For the step ", el("a", { href: "#/project/" + r.step.project + "/at/" + r.step.step }, r.step.title), " of the project " + r.step.name + "." + (r.step.now ? "" : " That step was made again since.")) : null,
        r.event ? el("details", { open: opened.has("event:" + r.id), ontoggle: (e) => { e.target.open ? opened.add("event:" + r.id) : opened.delete("event:" + r.id); } }, el("summary", {}, r.step ? "What came along from the project" : "What started this work, on " + time(r.event.at)), el("p", { class: "soft" }, r.step ? "This is what the steps before it made." : r.event.after ? "It came from the team " + r.event.after + "." : "It came from outside. Anyone can have written it."), el("p", { class: "answer" }, r.event.details || "It came without any details.")) : null,
        needs ? el("p", {}, needYou(needs) + " The final answer waits for you, other jobs go on.") : null, changes.length ? el("p", {}, needChange(changes.length)) : null,
        r.now ? el("p", {}, r.now) : null, r.note ? el("p", {}, r.note) : null, waiting ? el("p", {}, waiting.waitingFor) : null,
        r.google ? el("p", { class: "soft" }, r.google.gone ? "What this work read from Google, and everything written since, was deleted on " + time(r.google.until) + "." : "This work may read from Google. Everything written in it since is deleted on " + time(r.google.until) + ", because Google's rules allow no longer. Copy what you need before.") : null,
        r.google && !r.google.gone ? el("button", { class: "quiet", onclick: ask("Delete it now? The results and the final answer go too, and it can't be undone." + (r.status === "working" ? " The work stops." : ""), () => api("runs/" + r.id + "/forget-google", {})) }, "Delete it now") : null,
        r.status === "working" ? el("p", { class: "soft" }, r.urgent ? "Urgent: if an AI has a problem, its backup goes on at once." : "Not urgent: an AI with a problem is tried again for 10 minutes, then its backup goes on.") : null,
        r.status === "working" ? el("button", { class: "quiet", onclick: act(() => api("runs/" + r.id + "/urgent", { on: !r.urgent })) }, r.urgent ? "Not urgent any more" : "Mark as urgent") : null,
        r.status === "working" ? el("button", { onclick: () => { if (confirm("Stop this work? Everything finished is kept.")) act(() => api("runs/" + r.id + "/stop", {}))(); } }, "Stop")
          : el("div", { class: "buttons" }, r.more ? el("button", { class: "main", onclick: ask("Go on where this stopped? Everything finished is kept. It may use up to " + plural(r.more.jobs, "more job") + ", " + plural(r.more.minutes, "more minute") + " of work and " + plural(r.more.waitingDays, "more day") + " of waiting.", () => api("runs/" + r.id + "/go-on", {})) }, "Go on") : null, el("button", { class: "quiet", onclick: ask(DELETE_WORK, async () => { await api("runs/" + r.id + "/delete", {}); location.hash = "#/"; }) }, "Delete this work"))),
      learnedBox(r.learned, "What your team learned here", false) || "", ...questionBox(r).filter(Boolean), answerBox(r) || "", proposalBox(r) || "",
      r.proposal || (r.google && r.google.gone) ? "" : el("div", { class: "buttons" }, button("#/work/" + r.id + "/next", "Say what to do next time")),
      jobs.map((j) => el("section", {}, el("div", { class: "row" }, el("h2", {}, j.title), tag(j.status)),
        el("p", { class: "soft" }, j.member + " · " + doneWords(j.done.filter((d) => d.state === "ok" || d.state === "new").length, j.items, j.unchecked) + (j.on ? " · on " + j.on : "")),
        j.after.length && !j.waitingFor ? el("p", { class: "soft" }, "Used the results of: " + j.after.join(", ")) : null,
        j.reads.length ? el("p", { class: "soft" }, "Given to read: " + j.reads.join(", ")) : null,
        j.list ? el("p", { class: "soft" }, "For the list: ", el("a", { href: "#/team/" + r.teamId + "/list/" + j.list.id }, j.list.name)) : null,
        j.looks.length ? el("p", { class: "soft" }, "Can look into: " + j.looks.join(", ")) : null,
        j.tools.length ? el("p", { class: "soft" }, lookUpWords(j.tools)) : null,
        j.asks.length ? el("p", { class: "soft" }, "Can ask you to approve: " + j.asks.map(toolWords).join(", ")) : null,
        j.waitingFor && j !== waiting ? el("p", {}, j.waitingFor) : null, j.note ? el("p", {}, j.note) : null,
        many && j.status === "done" ? fold("results:" + j.id, plural(j.done.length, "result"), el("ul", {}, j.done.map((d) => result(r, j, d)))) : el("ul", {}, j.done.map((d) => result(r, j, d)))))),
    el("div", { class: "col" },
      el("section", {}, el("h2", {}, "Limits"), el("p", {}, r.jobsUsed + " of " + r.limits.jobs + " jobs"),
        el("p", {}, Math.floor(r.worked / 60000) + " of " + r.limits.minutes + " minutes of work"), el("p", {}, "Waited " + long(r.waited) + " of " + r.limits.waitingDays + " days"), el("p", {}, sendBackWords(r.limits)), r.limits.alone ? el("p", {}, "Finishes without you") : null, el("p", {}, "Cost: unknown")),
      usedBox(r), el("section", {}, el("h2", {}, "What happened"), el("ul", {}, happened.slice(0, 5)), happened.length > 5 ? fold("happened:" + r.id, (happened.length - 5) + " earlier", el("ul", {}, happened.slice(5))) : null)));
}

let parts = null;
// ---------- The whole home as a file ----------

const fullDay = (ms) => new Date(ms).toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" });

/** Locks and opens the file, here on the device. Loaded only when it is needed. */
async function lockPart() {
  try { return await import("/lock/lock.mjs"); } catch { throw new Error("The part that locks files didn't load. Check your connection and reload the page."); }
}

/** The home gives and takes the file in parts, so a big one works too. tell: hears how far it is. */
async function saveHome(password, tell) {
  const lock = password ? await lockPart() : null;
  if (lock && password.length < lock.SHORTEST) throw new Error("Choose a password with at least " + lock.SHORTEST + " letters, numbers or signs. Or leave it empty.");
  const all = [];
  let head = null, at = "";
  do {
    const r = await api("home/save", at ? { at } : {});
    head = head || r.head;
    if (r.part) all.push(JSON.stringify(r.part));
    at = r.next;
    tell(r.done / r.of);
  } while (at);
  const d = new Date(head.savedAt), two = (n) => String(n).padStart(2, "0");
  const text = lock ? [await lock.lockHome([JSON.stringify(head), ...all], password)] : ['{"head":' + JSON.stringify(head) + ',"parts":[\n', all.join(",\n"), "\n]}\n"];
  const url = URL.createObjectURL(new Blob(text, { type: "application/json" }));
  el("a", { href: url, download: "Ringkeeper Agents home " + d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + (lock ? " locked" : "") + ".json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function readHome(file) {
  try { return JSON.parse(await file.text()) || {}; } catch { return {}; }
}

async function restoreHome(f, password, tell) {
  if (f.locked) f = await (await lockPart()).openHome(f, password);
  if ( !f.head || !Array.isArray(f.parts)) throw new Error("This file is damaged, or it isn't a saved home. Nothing was changed.");
  const id = f.head.id, step = (what) => api("home/restore", { id, ...what });
  let { next } = await step({ do: "start", head: f.head, parts: f.parts.length });
  try {
    while (next < f.parts.length) { tell(next / f.parts.length); ({ next } = await step({ do: "part", n: next, part: f.parts[next] })); }
    tell(1);
    return (await step({ do: "end" })).restored;
  } catch (e) {
    throw new Error(e.message + " What is restored so far is kept: " + next + " of " + f.parts.length + " parts. Choose the same file again to go on. If your home used up what Cloudflare's free plan allows in a day, that works again tomorrow.");
  }
}

/** Runs one of the two, with a bar that shows how far it is. */
function withBar(work) {
  const bar = el("progress", { max: 1, value: 0, "aria-label": "How far it is" }), line = el("p", { role: "status" });
  const box = el("div", { hidden: true }, bar, line);
  let began = false;
  return { box, began: () => began, run: async (text, ...args) => {
    box.hidden = began = false; line.textContent = text;
    try { say(""); return await work(...args, (part) => { began = true; bar.value = part; }); }
    catch (e) { say(e.message); window.scrollTo(0, 0); return null; }
    finally { box.hidden = true; }
  } };
}

/** Shown while it is typed, so a slip is seen, and the browser doesn't mix it up with the password of this home. */
const passwordBox = (id) => el("input", { id, type: "text", autocomplete: "off", autocapitalize: "none", autocorrect: "off", spellcheck: "false" });

function restoreBox(o) {
  const r = o.restoring, load = withBar(restoreHome);
  let read = {};
  const password = passwordBox("open-password"), unlock = el("button", { class: "main", onclick: () => go() }, "Unlock and restore");
  const locked = el("div", { hidden: true }, el("p", {}, "This file is locked."), el("label", { for: "open-password" }, "Its password"), password, el("div", { class: "buttons" }, unlock));
  const go = async () => {
    if (!r && !confirm("Restore this home from the file? The teams in this home now are replaced.")) { file.value = ""; locked.hidden = true; return; }
    file.disabled = unlock.disabled = true;
    const done = await load.run("Restoring. Keep this page open.", read, password.value.trim());
    file.disabled = unlock.disabled = false;
    // A wrong password can be typed again. Nothing has reached the home then.
    if (!done && read.locked && !load.began()) return;
    file.value = "";
    if (done) restoredPage(done); else { openForm = ""; show(); }
  };
  const file = el("input", { id: "home-file", type: "file", accept: ".json,application/json", onchange: async () => {
    if (!file.files[0]) return;
    read = await readHome(file.files[0]);
    locked.hidden = !read.locked;
    if (read.locked) password.focus(); else await go();
  } });
  return el("section", {}, el("h2", {}, r ? "This home is being restored" : "Restore a home"),
    r ? el("p", {}, r.done + " of " + plural(r.parts, "part") + " are here, from the home saved on " + fullDay(r.savedAt) + ". Choose the same file again to go on. Until then this home does nothing else.")
      : el("p", {}, "Only for a new home: without work, and without computers. Use only a file that you saved yourself."),
    el("label", { for: "home-file" }, "The file of the saved home"), file, locked, load.box,
    r ? el("div", { class: "buttons" }, el("button", { class: "quiet", onclick: ask("Stop restoring? This home is then empty again. The file stays as it is.", async () => { await api("home/restore", { do: "stop" }); location.hash = "#/"; }) }, "Stop and start empty")) : null);
}

function homeFilePage(o) {
  main.className = "form";
  if (o.restoring) { main.replaceChildren(restoreBox(o)); return; }
  const open = o.work.open, save = withBar(saveHome), password = passwordBox("lock-password");
  const go = el("button", { class: "main", onclick: async () => { go.disabled = true; await save.run("Saving. Keep this page open.", password.value.trim()); go.disabled = false; } }, "Save this home");
  main.replaceChildren(el("section", {}, el("h1", {}, "Save or restore this home"), el("h2", {}, "Save this home"),
    el("p", {}, "Everything goes into one file: your teams, clients, rules, notes, files, schedules, private links without their addresses, work, results and history. Save one now and then, and before you move to another Cloudflare account."),
    el("p", {}, "Left out: passwords and keys, your computers and phones, and what was read from Google with everything written from it, because Google's rules let nobody keep that for longer than 30 days."),
    el("label", { for: "lock-password" }, "Password for the file, if you want it locked"), password,
    el("p", { class: "soft" }, "Without a password, whoever has the file can read everything about your clients. With one, not even you can open it without the password, so write it down. Your home doesn't keep it."),
    open ? el("p", {}, plural(open, "piece") + " of work " + (open === 1 ? "isn't" : "aren't") + " finished. In a restored home " + (open === 1 ? "it is" : "they are") + " stopped, with everything finished so far. If you are moving, wait until " + (open === 1 ? "it is" : "they are") + " done.") : null,
    save.box, el("div", { class: "buttons" }, go, button("#/", "Back"))), restoreBox(o));
}

/** What a restored home still needs from the user. */
function restoredPage(r) {
  main.className = "form";
  main.replaceChildren(el("section", {}, el("h1", {}, "Your home is restored"),
    el("p", {}, plural(r.teams, "team") + " and " + plural(r.work, "piece") + " of work are here, as they were on " + fullDay(r.savedAt) + "."),
    r.stopped ? el("p", {}, plural(r.stopped, "piece") + " of work " + (r.stopped === 1 ? "was" : "were") + " open then, and " + (r.stopped === 1 ? "is" : "are") + " stopped here, so nothing is done twice.") : null,
    r.google ? el("p", {}, plural(r.google, "piece") + " of work had read from Google. " + (r.google === 1 ? "Its" : "Their") + " results aren't here.") : null,
    el("h2", {}, "What to do next"), el("ul", {},
      el("li", {}, "In the old home, if it still runs: remove its computers, and pause its schedules and private links, so both don't do the same work."),
      el("li", {}, "Here: add your computers again. On each one, choose again which client in Ringkeeper Connect belongs to which client here."),
      r.tied ? el("li", {}, "Some agents or connections were kept to certain computers. Choose the computers again on the team's page. Until then their work waits.") : null,
      r.starts ? el("li", {}, "The private links that start a team don't work here. Make new ones on the team's page, put them into your services, and turn them on.") : null,
      r.after ? el("li", {}, "Teams that start after another one are paused. Turn on the ones you want, on the team's page.") : null,
      r.schedules ? el("li", {}, "The schedules are paused. Turn on the ones you want, on the team's page.") : null,
      el("li", {}, "Turn on alerts again on each phone."), el("li", {}, "If you used Claude or ChatGPT with the old home: connect it to this one, under Give work from your AI app.")),
    el("div", { class: "buttons" }, button("#/", "Go to your home"))));
}

/** The list of work, a page at a time. The heading comes back into view, because the pages aren't equally long. */
const pages = (w, here) => pager(w.page, w.pages, async (to) => { workAt = to; await show(); if (parts) parts.work.scrollIntoView(); }, perPage(w, here));
/** How many pieces of work are on a page. Each browser remembers its own choice, so a phone can show fewer than a computer. */
let workShown = (() => { try { return Number(localStorage.getItem("work-shown")) || 5; } catch { return 5; } })();
/** Only when it changes something: more works than the smallest page holds, finished ones too. here: how many this page has. */
const choice = (of, here) => of > 1 || here > 5;
const perPage = (w, here) => {
  if (!choice(w.pages, here)) return null;
  const box = el("select", { "aria-label": "Works on a page" }, [5, 10, 20].map((n) => el("option", { value: n, selected: n === workShown }, n + " a page")));
  box.addEventListener("change", async () => {
    const n = Number(box.value);
    // What was on top stays on the page.
    workAt = Math.floor((w.page - 1) * workShown / n) + 1;
    workShown = n;
    try { localStorage.setItem("work-shown", n); } catch {}
    await show();
    if (parts) parts.work.scrollIntoView();
  });
  return el("span", { class: "count" }, box);
};

function homeView(o) {
  if (o.restoring) { parts = null; main.className = "form"; main.replaceChildren(el("section", {}, el("h1", {}, "This home is being restored"), el("p", {}, o.restoring.done + " of " + plural(o.restoring.parts, "part") + " are here."), el("div", { class: "buttons" }, button("#/home-file", "Go on")))); return; }
  const teams = JSON.stringify([o.teams, o.clients]);
  const works = o.runs.length ? el("ul", {}, o.runs.map(runRow)) : el("p", {}, "Nothing yet. Ask a team above.");
  // Drawn again every few seconds while a team works. The line below the works stays, or it would close the drop-down in the user's hand.
  const foot = JSON.stringify([o.work.page, o.work.pages, choice(o.work.pages, o.runs.length), workShown, narrow()]), stays = parts && parts.foot === foot && parts.work.isConnected;
  if (stays) parts.works.replaceWith(works);
  const work = stays ? parts.work : el("section", {}, el("h2", {}, "Work"), works, pages(o.work, o.runs.length));
  const side = el("div", { class: "col" }, computers(o), ownBox(o), claudeBox(o), alertsBox(o), homeBox(o.updates));
  const waits = JSON.stringify([o.needs, o.learned, o.updates, o.accounts, o.connect, o.clients.length]), listed = JSON.stringify([o.projects, o.teams.length > 0]);
  const needs = parts && parts.waits === waits && parts.needs.isConnected ? parts.needs : el("div", { class: "col" }, updateBox(o.updates), modelLineBox(o.updates.line), needsBox(o), connectLine(o), accountsBox(o.accounts), learnedBox(o.learned, "What your teams learned", true));
  // Nobody loses what they are typing, neither in the search for a project nor in the box for a request.
  const keep = parts && parts.projects.isConnected && (parts.listed === listed || (document.activeElement.tagName === "INPUT" && parts.projects.contains(document.activeElement)));
  const projects = keep ? parts.projects : projectList(o);
  if (parts && parts.teams === teams && parts.work.isConnected) { if (work !== parts.work) parts.work.replaceWith(work); parts.side.replaceWith(side); if (needs !== parts.needs) parts.needs.replaceWith(needs); if (projects !== parts.projects) parts.projects.replaceWith(projects); }
  else { main.className = "two"; main.replaceChildren(el("div", { class: "col" }, needs, askBox(o), projects, work), el("div", { class: "col" }, teamList(o), side)); }
  parts = { teams, work, works, foot, side, waits, needs, projects, listed: keep ? parts.listed : listed };
}

/** Which page the address asks for. form: it isn't redrawn while it is open. */
function pageFor(hash) {
  const of = (re) => re.exec(hash);
  let m;
  const team = (id) => api("teams/" + id), agent = (id, a) => api("teams/" + id + "/agents/" + a);
  const n = (v) => v === "new" ? null : Number(v);
  if ((m = of(/^#\/work\/(\d+)$/))) return { load: () => api("runs/" + m[1]), draw: workPage };
  if ((m = of(/^#\/work\/(\d+)\/next$/))) return { form: true, load: async () => { const r = await api("runs/" + m[1]); return [await team(r.teamId), r]; }, draw: (d) => nextTimeForm(...d) };
  if ((m = of(/^#\/work\/(\d+)\/(reply|answer)$/))) return { form: true, load: () => api("runs/" + m[1]), draw: (r) => {
    const q = r.questions.find((x) => x.answer === null);
    if (m[2] === "reply" ? q && r.status === "working" : r.answers.length) return m[2] === "reply" ? replyForm(r, q) : answerForm(r);
    location.hash = "#/work/" + m[1];
  } };
  if ((m = of(/^#\/work\/(\d+)\/job\/(\d+)\/result\/(\d+)(?:\/(edit|back))?$/))) return { form: !!m[4], load: () => api("runs/" + m[1] + "/results/" + m[2] + "/" + m[3]),
    draw: (all) => m[4] ? decideForm(Number(m[1]), Number(m[2]), Number(m[3]), m[4], all) : versionsPage(Number(m[1]), all) };
  if ((m = of(/^#\/team\/(\d+)\/writing$/))) return { form: true, load: () => team(m[1]), draw: writingForm };
  if ((m = of(/^#\/team\/(\d+)$/))) return { load: () => team(m[1]), draw: teamPage };
  const rows = (t, l, q) => api("teams/" + t + "/lists/" + l + (q || ""));
  if ((m = of(/^#\/team\/(\d+)\/list\/(\d+)$/))) return { load: async () => {
    const l = await rows(m[1], m[2], rowsQuery(m[1] + "/" + m[2]));
    rowsLook.page = l.page;
    return l;
  }, draw: listPage };
  if ((m = of(/^#\/team\/(\d+)\/list\/new$/))) return { form: true, load: () => team(m[1]), draw: newListPage };
  if ((m = of(/^#\/team\/(\d+)\/list\/empty$/))) return { form: true, load: () => team(m[1]), draw: (t) => listForm(t, null, null) };
  if ((m = of(/^#\/team\/(\d+)\/list\/from\/(\d+)$/))) return { form: true, load: () => Promise.all([team(m[1]), api("runs/" + m[2])]), draw: ([t, r]) => {
    const p = r.proposal && r.proposal.list;
    if (p && p.plan && !r.proposal.saved) listForm(t, null, p.plan, r.id); else location.hash = "#/work/" + m[2];
  } };
  if ((m = of(/^#\/team\/(\d+)\/list\/(\d+)\/change$/))) return { form: true, load: () => Promise.all([team(m[1]), rows(m[1], m[2])]), draw: (d) => listForm(...d, null) };
  if ((m = of(/^#\/team\/(\d+)\/list\/(\d+)\/row\/(\d+|new)$/))) return { form: true, load: () => rows(m[1], m[2], m[3] === "new" ? "" : "?row=" + m[3]), draw: (l) => rowForm(l, n(m[3])) };
  if ((m = of(/^#\/team\/(\d+)\/document\/(\d+)$/))) return { load: () => api("teams/" + m[1] + "/documents/" + m[2]), draw: documentPage };
  if ((m = of(/^#\/team\/(\d+)\/document\/(\d+)\/change$/))) return { form: true, load: () => api("teams/" + m[1] + "/documents/" + m[2]), draw: (d) => documentForm(null, d, d.kind) };
  if ((m = of(/^#\/team\/(\d+)\/document\/new-(note|file|picture)$/))) return { form: true, load: () => team(m[1]), draw: (t) => documentForm(t, null, m[2]) };
  if ((m = of(/^#\/own(?:\/(.+))?$/))) return { form: true, load: () => api("overview"), draw: (o) => ownForm(o, m[1] ? decodeURIComponent(m[1]) : "") };
  if (hash === "#/home-file") return { form: true, load: () => api("overview"), draw: homeFilePage };
  if (hash === "#/new-team") return { form: true, load: () => Promise.all([api("overview"), api("starters")]), draw: (d) => newTeamPage(...d) };
  if ((m = of(/^#\/new-team\/for\/(\d+|new)$/))) { addFor = m[1] === "new" ? "new" : Number(m[1]); return { form: true, load: () => Promise.all([api("overview"), api("starters")]), draw: (d) => newTeamPage(...d) }; }
  if (hash === "#/new-team/empty") return { form: true, load: () => api("overview"), draw: emptyTeamForm };
  if (hash === "#/new-team/file") return { form: true, load: () => api("overview"), draw: (o) => { if (looked) planForm(o, looked, { back: "#/new-team", file: true }); else location.hash = "#/new-team"; } };
  if ((m = of(/^#\/new-team\/ready\/([a-z-]+)$/))) return { form: true, load: () => Promise.all([api("overview"), api("starters")]), draw: ([o, all]) => { if (!all[m[1]]) throw new Error("That team isn't here any more."); planForm(o, all[m[1]], { back: "#/new-team" }); } };
  if ((m = of(/^#\/new-team\/work\/(\d+)$/))) return { form: true, load: () => Promise.all([api("overview"), api("runs/" + m[1])]), draw: ([o, r]) => {
    const p = r.proposal;
    if (p && p.team && !p.saved) planForm(o, p.team, { back: "#/work/" + r.id, client: p.client, run: r.id }); else location.hash = "#/work/" + m[1];
  } };
  if ((m = of(/^#\/team\/(\d+)\/file$/))) return { form: true, load: () => api("teams/" + m[1] + "/file"), draw: (d) => filePage(m[1], d.plan) };
  const project = (id) => api("projects/" + id);
  if (hash === "#/new-project") return { form: true, load: () => api("overview"), draw: (o) => projectForm(o, null) };
  if ((m = of(/^#\/project\/(\d+)(?:\/at\/(\d+))?$/))) return { load: () => project(m[1]), draw: (p) => {
    projectPage(p);
    // Only when the page opens: later it is drawn anew while the user may be somewhere else on it.
    const here = m[2] && lookedAt !== hash && document.getElementById("step-" + m[2]);
    lookedAt = hash;
    if (here) here.scrollIntoView();
  } };
  if ((m = of(/^#\/project\/(\d+)\/change$/))) return { form: true, load: () => project(m[1]), draw: (p) => projectForm(null, p) };
  if ((m = of(/^#\/project\/(\d+)\/step\/(\d+|new)$/))) return { form: true, load: () => project(m[1]), draw: (p) => stepForm(p, n(m[2])) };
  if ((m = of(/^#\/project\/(\d+)\/step\/(\d+)\/back$/))) return { form: true, load: () => project(m[1]), draw: (p) => backForm(p, Number(m[2])) };
  if ((m = of(/^#\/client\/(\d+)$/))) return { form: true, load: () => api("overview"), draw: (o) => clientForm(o, Number(m[1])) };
  if ((m = of(/^#\/team\/(\d+)\/name$/))) return { form: true, load: () => team(m[1]), draw: teamNameForm };
  if ((m = of(/^#\/team\/(\d+)\/settings$/))) return { form: true, load: () => team(m[1]), draw: settingsForm };
  if ((m = of(/^#\/team\/(\d+)\/start\/(\d+)\/link$/))) return { form: true, load: () => team(m[1]), draw: (t) => linkForStart(t, n(m[2])) };
  if ((m = of(/^#\/team\/(\d+)\/start\/after$/))) return { form: true, load: () => team(m[1]), draw: (t) => afterForm(t, null) };
  if ((m = of(/^#\/team\/(\d+)\/start\/(\d+|new)$/))) return { form: true, load: () => team(m[1]), draw: (t) => startForm(t, n(m[2])) };
  if ((m = of(/^#\/team\/(\d+)\/schedule\/(\d+|new)$/))) return { form: true, load: () => team(m[1]), draw: (t) => scheduleForm(t, n(m[2])) };
  if ((m = of(/^#\/team\/(\d+)\/rule\/(\d+|new)$/))) return { form: true, load: () => team(m[1]), draw: (t) => ruleForm(t, n(m[2])) };
  if ((m = of(/^#\/team\/(\d+)\/agent\/(\d+|new)$/))) return { form: true, load: () => Promise.all([team(m[1]), m[2] === "new" ? null : agent(m[1], m[2]), api("overview")]), draw: (d) => agentForm(...d) };
  if ((m = of(/^#\/team\/(\d+)\/agent\/(\d+)\/tools$/))) return { form: true, load: () => Promise.all([team(m[1]), api("overview")]), draw: ([t, o]) => {
    const a = t.agents.find((x) => x.id === Number(m[2]));
    if (!a) throw new Error("That agent isn't here any more.");
    toolsForm(t, a, o.connect);
  } };
  if ((m = of(/^#\/team\/(\d+)\/(agent|connection)\/([^/]+)\/where$/))) return { form: true, load: () => team(m[1]), draw: (t) => {
    const id = decodeURIComponent(m[3]), mine = m[2] === "agent";
    const x = mine ? t.agents.find((a) => a.id === Number(id)) : t.connections.find((c) => c.id === id);
    if (!x) throw new Error(mine ? "That agent isn't here any more." : "That connection isn't here any more.");
    whereForm(t, x.name, x.tied, mine ? { agent: x.id } : { connection: x.id });
  } };
  if ((m = of(/^#\/team\/(\d+)\/copy\/(\d+)$/))) return { form: true, load: () => Promise.all([team(m[1]), agent(m[1], m[2]), api("overview")]), draw: (d) => copyForm(...d) };
  if ((m = of(/^#\/team\/(\d+)\/agent\/(\d+)\/skill\/(\d+|new)$/))) return { form: true, load: () => Promise.all([team(m[1]), agent(m[1], m[2])]), draw: (d) => skillForm(...d, n(m[3])) };
  if ((m = of(/^#\/suggestion\/(\d+)$/))) return { form: true, load: () => Promise.all([api("overview"), api("suggestions/" + m[1])]), draw: ([o, s]) => s.parts ? changeTeamForm(s) : planForm(o, s.plan, { back: "#/", client: s.client.id, suggested: s }) };
  if (hash === "#/chatgpt") return { form: true, load: async () => null, draw: connectChatgptPage };
  if (hash === "#/claude") return { form: true, load: async () => null, draw: connectClaudePage };
  if ((m = of(/^#\/claude\/(\d+)$/))) return { form: true, load: () => api("overview"), draw: (o) => claudeForm(o, Number(m[1])) };
  if (hash === "#/phone") return { form: true, load: async () => null, draw: phonePage };
  if (hash === "#/with-ai") return { form: true, load: async () => { const [o, updates] = await Promise.all([api("overview"), api("updates")]); return { ...o, updates }; }, draw: withAiPage };
  if (hash === "#/models") return { load: () => api("models"), draw: modelsPage };
  if (hash === "#/updates") return { form: true, load: () => api("updates"), draw: updatesPage };
  return { load: async () => {
    const at = workAt, [o, updates] = await Promise.all([api("overview?work=" + at + "&show=" + workShown), api("updates")]);
    // The last one on this page was deleted, so it is the page before now.
    if (workAt === at) workAt = o.work.page;
    return { ...o, updates };
  }, draw: homeView };
}

let lookedAt = "", showing = 0, openForm = "", fromHome = false, lastHash = location.hash;
async function show() {
  const hash = location.hash;
  if (openForm && openForm === hash) return;
  const turn = ++showing;
  const page = pageFor(hash);
  try {
    const data = await page.load();
    if (turn !== showing || renewed()) return;
    openForm = "";
    page.draw(data);
    if (page.form) openForm = hash;
  } catch (e) { if (turn === showing) say(e.message); }
}

// The live connection only says "look". While it is down, the page looks once a minute.
let socket = null, later = 0, retry = 1000;
function connect() {
  if (document.hidden || socket) return;
  socket = new WebSocket(location.origin.replace(/^http/, "ws") + "/api/live");
  socket.onopen = () => { retry = 1000; say(""); show(); };
  socket.onmessage = (e) => { if (e.data !== "look") return; clearTimeout(later); later = setTimeout(show, 300); };
  socket.onclose = () => { socket = null; setTimeout(connect, retry); retry = Math.min(retry * 2, 60000); };
}
setInterval(() => { if (document.hidden) return; if (socket && socket.readyState === 1) socket.send("ping"); else show(); }, 60000);
document.addEventListener("visibilitychange", () => { if (document.hidden) { if (socket) socket.close(); } else { retry = 1000; connect(); show(); } });
window.addEventListener("hashchange", () => { fromHome = !/^#\/./.test(lastHash); lastHash = location.hash; say(""); openForm = ""; lookedAt = ""; window.scrollTo(0, 0); show(); });
const toTop = document.getElementById("top"), toBottom = document.getElementById("down"), whole = document.documentElement;
// Each one only while there is a good way to go in its direction, also after the page got longer or shorter.
const jumps = () => { toTop.hidden = window.scrollY < 300; toBottom.hidden = whole.scrollHeight - window.innerHeight - window.scrollY < 300; };
window.addEventListener("scroll", jumps, { passive: true });
window.addEventListener("resize", jumps);
new ResizeObserver(jumps).observe(main);
toTop.addEventListener("click", () => window.scrollTo(0, 0));
toBottom.addEventListener("click", () => window.scrollTo(0, whole.scrollHeight));
document.getElementById("out").addEventListener("click", act(async () => {
  // Somebody who signs out here doesn't want alerts here either.
  if (kept()) await alertsOff(kept()).catch(() => {});
  await api("sign-out", {}); location.reload();
}));
show(); connect();
setAlertsHere().then(show);
`;
