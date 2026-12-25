// New versions of the app, from the releases on GitHub. Checking and downloading follow Ringkeeper Connect's
// (alexyushkin/ringkeeper-connect, apps/desktop/src/updates.ts at 724613e0140c88de7da78da87a7fd12f5a85601e). It is put in when the user says
// so, or by itself while nobody looks and the helper has nothing to do. What the helper keeps isn't part of it.

export const CHECK_EVERY = 6 * 60 * 60_000;
export const CHECK_AGAIN = 15 * 60_000;
const FIRST_CHECK = 30_000;
const LOOK_EVERY = 60_000;
/** So long nothing may have been going on. */
export const QUIET_FOR = 5 * 60_000;

/** What is needed of electron-updater. */
export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  on(event: string, hear: (...a: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(silent?: boolean, startAfter?: boolean): void;
}

/** by-hand: there is a newer one, but this app can't put it in itself, such as an unsigned app on a Mac. */
export interface UpdateShown { is: "" | "looking" | "newest" | "coming" | "ready" | "by-hand" | "failed"; version: string }

export interface UpdatesParts {
  updater: Updater;
  changed: () => void;
  /** Nobody looks at the window, and the helper has nothing to do. */
  idle: () => boolean;
  /** The version that was put in by itself last. A version that didn't work out isn't tried by itself again and again. */
  tried: () => string | undefined;
  trying: (version: string, byUser: boolean) => void;
  now?: () => number;
}

export class Updates {
  shown: UpdateShown = { is: "", version: "" };
  private readonly parts: UpdatesParts;
  private readonly now: () => number;
  private idleSince: number | null = null;
  private nextCheck: number;
  private timer?: NodeJS.Timeout;

  constructor(parts: UpdatesParts) {
    this.parts = parts;
    this.now = parts.now ?? Date.now;
    this.nextCheck = this.now() + FIRST_CHECK;
    const u = parts.updater;
    u.autoDownload = true;
    // Closing the app also happens when it is being removed. It must not come back by that.
    u.autoInstallOnAppQuit = false;
    u.logger = null;
    u.on("checking-for-update", () => this.set("looking", this.shown.version));
    u.on("update-available", (i: { version: string }) => this.set("coming", i.version));
    u.on("update-not-available", () => this.set("newest", ""));
    u.on("update-downloaded", (i: { version: string }) => this.set("ready", i.version));
    u.on("error", () => this.failed());
  }

  start(): void {
    this.timer = setInterval(() => this.look(), LOOK_EVERY / 2);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  /** Every now and then: check when it is time, and put in what is ready when nothing is going on. */
  look(): void {
    if (this.now() >= this.nextCheck) this.check();
    this.idleSince = this.parts.idle() ? (this.idleSince ?? this.now()) : null;
    if (this.shown.is === "ready" && this.idleSince !== null && this.now() - this.idleSince >= QUIET_FOR && this.parts.tried() !== this.shown.version) this.install(false);
  }

  check(): void {
    if (["looking", "coming", "ready"].includes(this.shown.is)) return;
    this.nextCheck = this.now() + CHECK_EVERY;
    // It also says "error" in most cases. Either way nothing else is disturbed.
    this.parts.updater.checkForUpdates().catch(() => this.failed());
  }

  /** Closes the app, puts the new version in and starts it again. */
  install(byUser: boolean): void {
    if (this.shown.is !== "ready") return;
    this.parts.trying(this.shown.version, byUser);
    // By itself nothing is shown. When the user asked, the installer shows that it is at work.
    this.parts.updater.quitAndInstall(!byUser, true);
  }

  private failed(): void {
    if (this.shown.is === "ready" || this.shown.is === "by-hand") return;
    this.nextCheck = this.now() + (this.shown.is === "coming" ? CHECK_EVERY : CHECK_AGAIN);
    this.set(this.shown.is === "coming" ? "by-hand" : "failed", this.shown.version);
  }

  private set(is: UpdateShown["is"], version: string): void {
    this.shown = { is, version };
    this.parts.changed();
  }
}
