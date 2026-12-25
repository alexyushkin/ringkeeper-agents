// The keys, locked by the system's own key store: Windows ties them to the user's account, a Mac keeps what opens them in its
// Keychain. Nothing readable is ever written.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname } from "node:path";

/** What Electron's safeStorage does. */
export interface Lock {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(locked: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export class Keys {
  private readonly file: string;
  private readonly lock: Lock;
  constructor(file: string, lock: Lock) {
    this.file = file;
    this.lock = lock;
  }

  /** Empty when there are none, or when they can't be opened here. The file stays: the store may only be locked for now. */
  async open(): Promise<Record<string, string>> {
    try {
      const { result, shouldReEncrypt } = await this.lock.decryptStringAsync(readFileSync(this.file));
      const keys = JSON.parse(result) as Record<string, string>;
      if (shouldReEncrypt) await this.keep(keys).catch(() => {});
      return keys;
    } catch {
      return {};
    }
  }

  async keep(keys: Record<string, string>): Promise<void> {
    if (!Object.keys(keys).length) return rmSync(this.file, { force: true });
    if (!(await this.lock.isAsyncEncryptionAvailable())) throw new Error("no store");
    const locked = await this.lock.encryptStringAsync(JSON.stringify(keys));
    mkdirSync(dirname(this.file), { recursive: true });
    // Swapped in whole, so a power cut leaves the old keys or the new ones.
    const f = openSync(`${this.file}.new`, "w", 0o600);
    writeSync(f, locked);
    fsyncSync(f);
    closeSync(f);
    renameSync(`${this.file}.new`, this.file);
  }
}
