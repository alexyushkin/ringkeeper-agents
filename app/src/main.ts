// The Ringkeeper Agents app: one window, an icon in the tray, and the helper behind it. All work is done by the helper, which is
// a program of its own (helper/src/desk.ts). This only starts it, keeps its keys and shows how it is.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { BrowserWindow, Menu, Notification, Tray, app, clipboard, ipcMain, nativeImage, protocol, safeStorage, session, shell } from "electron";
import type { MenuItemConstructorOptions } from "electron";
import electronUpdater from "electron-updater";
import type { Ask } from "../../helper/src/desk.ts";
import { PHONE_FOR_AI } from "../../home/src/shared/on-phone.ts";
import { AI_GUIDE, textForAi } from "../../home/src/shared/with-ai.ts";
import { Keeper } from "./keeper.ts";
import { Keys } from "./keys.ts";
import type { Shown } from "./preload.ts";
import { Updates } from "./updates.ts";
import { aiStage, statusOf } from "./words.ts";

const NAME = "Ringkeeper Agents";
const ID = "com.ringkeeper.agents";
const PAGE = "app://agents/page.html";
/** Asked with this, it opens without its window: when the computer starts, and after a crash. */
const QUIET = "--background";
/** The installer asks a running app to close, so no work is cut off. */
const QUIT = "--quit";
/** The installer starts it with this after an update. */
const UPDATED = "--updated";
/** Where the window's links may go. The window only names one. */
const PLACES: Record<string, string> = {
  claude: "https://code.claude.com/docs/en/setup",
  codex: "https://learn.chatgpt.com/docs/codex/cli",
  openrouter: "https://openrouter.ai/settings/keys",
  models: "https://openrouter.ai/models",
  openai: "https://platform.openai.com/api-keys",
  gemini: "https://aistudio.google.com/apikey",
  grok: "https://console.x.ai/team/default/api-keys",
  groq: "https://console.groq.com/keys",
  mistral: "https://console.mistral.ai/api-keys",
  minimax: "https://platform.minimax.io/console/keys",
  ollama: "https://ollama.com/download",
  connect: "https://github.com/alexyushkin/ringkeeper-connect/releases/latest",
  guide: "https://github.com/alexyushkin/ringkeeper-agents#readme",
  "ai-guide": AI_GUIDE,
  newest: "https://github.com/alexyushkin/ringkeeper-agents/releases/latest",
};
/** What the window may ask the helper. The rest is between the app and the helper. */
const MAY = ["add", "start", "stop", "check", "leave", "clients", "connect", "plans", "use", "drop", "sign-in", "link", "unlink", "whose"];

// Tests use a folder of their own, and then nothing of the user's is touched.
const own = process.env.RINGKEEPER_AGENTS_DIR;
const folder = own || join(homedir(), ".ringkeeper-agents");
app.setName(NAME);
app.setAppUserModelId(ID);
if (own) app.setPath("userData", join(own, "app"));
const data = app.getPath("userData");

const parts = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "..");
const node = app.isPackaged ? join(process.resourcesPath, "node", process.platform === "win32" ? "node.exe" : "node") : (process.env.RINGKEEPER_AGENTS_NODE ?? "node");

interface Saved {
  startWithComputer: boolean;
  on: boolean;
  told?: true;
  /** The version that was put in last, and if the user asked for it and so wants to see the window again. */
  updated?: { version: string; show: boolean };
}
const savedFile = join(data, "app.json");
let saved: Saved = { startWithComputer: true, on: true };
try {
  saved = { ...saved, ...(JSON.parse(readFileSync(savedFile, "utf8")) as Partial<Saved>) };
} catch {
  // The first time, or not readable: the usual way.
}
function save(change: Partial<Saved>): void {
  saved = { ...saved, ...change };
  writeFileSync(`${savedFile}.new`, JSON.stringify(saved));
  renameSync(`${savedFile}.new`, savedFile);
}

/** Electron keeps what opens the keys in this file of its own, locked by Windows. A Mac has it in its Keychain. */
function opensKeys(): boolean {
  try {
    return process.platform !== "win32" || readFileSync(join(data, "Local State"), "utf8").includes('"encrypted_key"');
  } catch {
    return false;
  }
}

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let closed = false;
const lines: { line: string; at: number }[] = [];
const keeper = new Keeper({
  node, desk: join(parts, "helper", "src", "desk.ts"), folder,
  comeBack: app.isPackaged ? [process.execPath, QUIET] : [],
  keys: new Keys(join(data, "keys"), safeStorage, opensKeys),
  onNow: () => {
    startWithComputer();
    refresh();
  },
  onLine: (line, at) => {
    lines.push({ line, at });
    if (lines.length > 100) lines.shift();
    refresh();
  },
  onWanted: (on) => save({ on }),
}, saved.on);

/** Only for an installed app. */
const updates = app.isPackaged && !own ? new Updates({
  updater: electronUpdater.autoUpdater, changed: () => refresh(),
  idle: () => !window && (!keeper.now || (!keeper.now.jobs.length && !keeper.now.change && !keeper.now.unsent)),
  tried: () => saved.updated?.version, trying: (version, show) => save({ updated: { version, show } }),
}) : null;

const shown = (): Shown => ({ update: updates?.shown ?? { is: "", version: "" }, now: keeper.now, status: statusOf(keeper.now, keeper.failed), lines, startWithComputer: saved.startWithComputer, version: app.getVersion(), system: process.platform });

const icon = (is: string) => {
  const image = nativeImage.createFromPath(join(app.getAppPath(), "icons", `tray-${is}.png`));
  return image;
};

function refresh(): void {
  window?.webContents.send("shown", shown());
  if (!tray) return;
  const s = statusOf(keeper.now, keeper.failed);
  tray.setImage(icon(s.is));
  tray.setToolTip(`${NAME}: ${s.title}`.slice(0, 120));
  const home = keeper.now?.home?.address;
  const items: MenuItemConstructorOptions[] = [
    { label: s.title, enabled: false },
    { type: "separator" },
    { label: "Open", click: show },
    { label: "Open your home in the browser", visible: !!home, click: () => void shell.openExternal(home!) },
    { label: keeper.wanted ? "Stop working here" : "Start working here", visible: !!home, click: () => void keeper.do({ do: keeper.wanted ? "stop" : "start" }).catch(() => show()) },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

/** Only for an installed app: anything else would start with the user's computer without being asked. */
let decided: boolean | undefined;
function startWithComputer(): void {
  // Until the helper has said whether it has a home, nothing is decided.
  if (!app.isPackaged || own || !keeper.now) return;
  const openAtLogin = saved.startWithComputer && !!keeper.now.home;
  if (openAtLogin === decided) return;
  decided = openAtLogin;
  if (app.getLoginItemSettings({ args: [QUIET] }).openAtLogin !== openAtLogin) app.setLoginItemSettings({ openAtLogin, args: [QUIET], name: ID });
}

function show(): void {
  if (window) {
    if (window.isMinimized()) window.restore();
    window.show();
    return window.focus();
  }
  window = new BrowserWindow({
    width: 480, height: 720, minWidth: 360, minHeight: 480, title: NAME, autoHideMenuBar: true, show: false, icon: join(app.getAppPath(), "icons", "app.ico"),
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (e) => e.preventDefault());
  window.once("ready-to-show", () => window?.show());
  window.on("closed", () => {
    window = null;
    if (quitting || saved.told || !keeper.now?.home || !Notification.isSupported()) return;
    save({ told: true });
    new Notification({ title: "The helper goes on working", body: `${NAME} stays in the ${process.platform === "darwin" ? "menu bar" : "tray"}. Choose Quit there to stop it.` }).show();
  });
  void window.loadURL(PAGE);
}

const TYPES: Record<string, string> = { "page.html": "text/html", "page.js": "text/javascript", "page.css": "text/css", "icon.svg": "image/svg+xml" };
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true } }]);

function answerPage(): void {
  // Only these four files, and nothing from anywhere else.
  protocol.handle("app", (request) => {
    const name = new URL(request.url).pathname.slice(1);
    if (!Object.hasOwn(TYPES, name)) return new Response("Not here.", { status: 404 });
    return new Response(readFileSync(join(__dirname, name)), {
      headers: { "Content-Type": `${TYPES[name]}; charset=utf-8`, "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" },
    });
  });
  session.defaultSession.setPermissionRequestHandler((_, __, done) => done(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

function answerWindow(): void {
  const handle = (name: string, does: (...a: unknown[]) => unknown) => ipcMain.handle(name, async (e, ...a: unknown[]) => {
    if (e.senderFrame?.url !== PAGE) return { problem: "Not allowed." };
    try {
      return { value: (await does(...a)) ?? null };
    } catch (x) {
      return { problem: x instanceof Error ? x.message : "Something went wrong. Try again." };
    }
  });
  handle("shown", () => shown());
  handle("ask", async (what) => {
    if (!MAY.includes((what as Ask | null)?.do ?? "")) throw new Error("Not allowed.");
    const v = await keeper.do(what as Ask);
    refresh();
    return v;
  });
  handle("start-with-computer", (on) => {
    save({ startWithComputer: on === true });
    startWithComputer();
    refresh();
  });
  handle("update", (what) => (what === "install" ? updates?.install(true) : updates?.check()));
  handle("copy", (what) => {
    const text = what === "address" ? keeper.now?.home?.address : what === "phone-for-ai" ? textForAi(PHONE_FOR_AI) : what === "for-ai" ? textForAi(aiStage(keeper.now, process.platform)) : undefined;
    if (!text) throw new Error("There is nothing to copy.");
    clipboard.writeText(text);
  });
  handle("go", (where) => {
    const url = where === "home" ? keeper.now?.home?.address : Object.hasOwn(PLACES, String(where)) ? PLACES[String(where)] : undefined;
    if (url) return shell.openExternal(url);
  });
}

/** Waits until the running one is closed, so the installer can go on. */
async function waitUntilClosed(): Promise<void> {
  for (let i = 0; i < 120 && !app.requestSingleInstanceLock(); i++) await new Promise((r) => setTimeout(r, 500));
  app.quit();
}

// Asked first, whatever this one was started for: that is how the running one hears of it.
const first = app.requestSingleInstanceLock();
if (process.argv.includes(QUIT)) void waitUntilClosed();
else if (!first) app.quit();
else {
  app.on("second-instance", (_, argv) => {
    if (argv.includes(QUIT)) app.quit();
    else if (!argv.includes(QUIET)) show();
  });
  app.on("activate", show);
  // It goes on in the tray.
  app.on("window-all-closed", () => {});
  app.on("before-quit", (e) => {
    if (closed) return;
    e.preventDefault();
    // Asked again while the helper is still ending: it is on its way.
    if (quitting) return;
    quitting = true;
    window?.close();
    void keeper.quit().then(() => {
      closed = true;
      app.quit();
    });
  });
  void app.whenReady().then(async () => {
    if (process.platform === "darwin") app.dock?.hide();
    Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]) : null);
    answerPage();
    answerWindow();
    tray = new Tray(icon("off"));
    tray.on("click", () => {
      if (process.platform !== "darwin") show();
    });
    refresh();
    await keeper.start();
    updates?.start();
    // Opened by hand, or not set up yet. After an update only if the user asked for that.
    const quiet = process.argv.includes(QUIET) || (process.argv.includes(UPDATED) && !saved.updated?.show);
    if (!quiet || !existsSync(join(folder, "settings.json"))) show();
  });
}
