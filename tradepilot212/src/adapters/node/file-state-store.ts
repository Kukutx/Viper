import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { MemoryStateStore, type StoredValue } from "../../core/state-store.js";
import { narrowFile, PRIVATE_DIR_MODE, PRIVATE_FILE_MODE } from "./private-files.js";

const LOCK_STALE_MS = 10_000;
// Longer than the stale threshold, so a waiter outlives a lock left by a crashed process and takes it over.
const LOCK_WAIT_MS = 15_000;
/** How often a holder touches its lock while it works, well inside the stale threshold, so a long write keeps it. */
const LOCK_HEARTBEAT_MS = 2_000;
/** A loaded version no file has: what is in memory is read from the file again before the next operation. */
const RELOAD = "reload";
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * JSON-file state shared safely between processes, for example Claude Desktop and Claude Code both
 * running the stdio server on one data directory. Every operation takes an exclusive lock file,
 * reloads the file when another process changed it, and writes atomically, so plan locks and
 * confirmation tokens hold across processes and one process never overwrites another's changes.
 * The lock names its holder, who touches it while working and removes it only while it is still theirs; a write
 * replaces the file only while its lock is held and the file is the one it read. The previous good file is kept as
 * `.bak`; an unreadable file is set aside and the backup loaded. Every file is readable by its owner alone.
 */
export class FileStateStore extends MemoryStateStore {
  private loadedVersion = "";
  /** The holder id of the lock this store holds while an operation runs. */
  private lockOwner: string | undefined;
  private readonly lock: string;
  private constructor(private readonly file: string) {
    super();
    this.lock = `${file}.lock`;
  }

  static async open(file: string): Promise<FileStateStore> {
    const store = new FileStateStore(file);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: PRIVATE_DIR_MODE });
    // Files written before they were private are narrowed; the next write replaces the state file with a private one.
    await narrowFile(file);
    await narrowFile(`${file}.bak`);
    await store.withFileLock(() => store.reloadIfChanged());
    return store;
  }

  private async version(): Promise<string> {
    try {
      const stat = await fs.stat(this.file);
      return `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    }
  }

  private async reloadIfChanged(): Promise<void> {
    const version = await this.version();
    if (version === this.loadedVersion) return;
    this.values.clear();
    if (version) {
      const parsed = await this.read(this.file) ?? await this.recover();
      for (const [key, value] of Object.entries(parsed)) this.values.set(key, value);
    }
    this.loadedVersion = await this.version();
  }

  private async read(file: string): Promise<Record<string, StoredValue<unknown>> | undefined> {
    try {
      const parsed = JSON.parse(await fs.readFile(file, "utf8")) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, StoredValue<unknown>> : undefined;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      if (error instanceof SyntaxError) return undefined;
      throw error;
    }
  }

  /** The state file cannot be parsed: keep it for inspection and continue from the last good copy. */
  private async recover(): Promise<Record<string, StoredValue<unknown>>> {
    // Copied aside rather than moved, and written over only once the backup is in its place: a write that fails here,
    // or a crash, leaves the unreadable file to be recovered again. Moved, it left no state file, so the store went on
    // empty and its next writes made that empty state the backup, losing the last good copy. Named by the file's
    // time, so trying again does not add a copy each time.
    const unreadable = await fs.stat(this.file);
    const aside = `${this.file}.corrupt-${Math.round(unreadable.mtimeMs)}`;
    await fs.copyFile(this.file, aside);
    const backup = await this.read(`${this.file}.bak`);
    console.error(JSON.stringify({ message: "TradePilot state file was unreadable", movedTo: aside, restored: backup ? "backup" : "empty" }));
    // The unreadable file is not made the backup: the last good copy stays one.
    await this.write(backup ?? {}, await this.version(), { keepBackup: false });
    return backup ?? {};
  }

  /**
   * Writes `values` to a temporary file and moves it over the state file, but only while this store still holds the
   * lock and the state file is still `expected` (the version read, "" for none): otherwise another process holds
   * it or wrote in between, and its changes would be lost. Nothing is replaced then, and the write fails.
   */
  private async write(values: Record<string, StoredValue<unknown>>, expected: string, { keepBackup = true } = {}): Promise<void> {
    const temp = `${this.file}.${process.pid}.tmp`;
    const handle = await fs.open(temp, "w", PRIVATE_FILE_MODE);
    try {
      // One left by a crashed write keeps its permissions when opened again, so they are set before anything goes in.
      await handle.chmod(PRIVATE_FILE_MODE).catch(() => {});
      await handle.writeFile(JSON.stringify(values), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      if (this.lockOwner && !(await this.holdsLock(this.lockOwner)))
        throw new Error(`TradePilot state lock was taken over by another process; nothing was written (${this.lock})`);
      if ((await this.version()) !== expected)
        throw new Error(`TradePilot state was changed by another process while locked; nothing was written (${this.file})`);
      // The file being replaced was read successfully, so it is the backup for the next failure.
      if (expected && keepBackup) await this.keepBackup();
      await fs.rename(temp, this.file);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }

  /**
   * Makes the state file about to be replaced the backup: a second name for it (a hard link), so a file of several
   * megabytes (the history ledger) is not copied on every write. Where hard links are not supported it is copied. The
   * old backup is replaced in one step, so a crash leaves either backup in place.
   */
  private async keepBackup(): Promise<void> {
    const backup = `${this.file}.bak`;
    const next = `${backup}.${process.pid}.tmp`;
    try {
      await fs.rm(next, { force: true });
      await fs.link(this.file, next);
      await fs.rename(next, backup);
    } catch {
      await fs.rm(next, { force: true }).catch(() => {});
      await fs.copyFile(this.file, backup).catch(() => {});
    }
  }

  private async holdsLock(owner: string): Promise<boolean> {
    return (await fs.readFile(this.lock, "utf8").catch(() => "")) === owner;
  }

  /**
   * Removes a lock whose holder stopped touching it (a crashed process) and says whether taking it should be tried
   * again at once. A live holder touches its lock every few seconds, so it is never taken from one. Should two waiters
   * take over one dead lock together, the write of the one whose lock was replaced fails rather than overwriting.
   */
  private async takeOverStale(): Promise<boolean> {
    const stat = await fs.stat(this.lock).catch(() => undefined);
    if (!stat) return true;
    if (Date.now() - stat.mtimeMs <= LOCK_STALE_MS) return false;
    await fs.rm(this.lock, { force: true });
    return true;
  }

  private async withFileLock<T>(operation: () => Promise<T>): Promise<T> {
    const owner = `${process.pid}:${randomUUID()}`;
    const deadline = Date.now() + LOCK_WAIT_MS;
    for (;;) {
      try {
        await fs.writeFile(this.lock, owner, { flag: "wx", mode: PRIVATE_FILE_MODE });
        break;
      } catch (error) {
        // Windows answers EPERM or EBUSY for a lock file that another process is deleting: taken as held, as EEXIST.
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "EEXIST" && !(process.platform === "win32" && (code === "EPERM" || code === "EBUSY"))) throw error;
        if (await this.takeOverStale()) continue;
        if (Date.now() > deadline) throw new Error(`TradePilot state is locked by another process (${this.lock})`);
        await sleep(15);
      }
    }
    this.lockOwner = owner;
    // Touched while the operation runs, so a long one is never taken for a crashed process's; only while still held.
    const heartbeat = setInterval(() => {
      void this.holdsLock(owner).then((held) => {
        if (held) { const now = new Date(); return fs.utimes(this.lock, now, now); }
      }).catch(() => {});
    }, LOCK_HEARTBEAT_MS);
    heartbeat.unref();
    try {
      return await operation();
    } finally {
      clearInterval(heartbeat);
      this.lockOwner = undefined;
      // A lock taken over meanwhile is its new holder's, and stays.
      if (await this.holdsLock(owner)) await fs.rm(this.lock, { force: true });
    }
  }

  protected override serialize<T>(operation: () => Promise<T>): Promise<T> {
    return super.serialize(() => this.withFileLock(async () => {
      await this.reloadIfChanged();
      return operation();
    }));
  }

  protected override async changed(): Promise<void> {
    try {
      await this.write(Object.fromEntries(this.values), this.loadedVersion);
    } catch (error) {
      // What is in memory did not reach the file: it is read from the file again before the next operation.
      this.loadedVersion = RELOAD;
      throw error;
    }
    this.loadedVersion = await this.version();
  }
}
