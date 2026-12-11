import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileStateStore } from "./file-state-store.js";
import { createAuditLog } from "./private-files.js";

const posix = process.platform !== "win32";
const mode = async (file: string) => (await fs.stat(file)).mode & 0o777;

describe("file state shared between processes", () => {
  it("sees and keeps the other instance's writes, and shares counters and tokens", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-state-"));
    const file = path.join(dir, "state.json");
    const a = await FileStateStore.open(file);
    const b = await FileStateStore.open(file);

    await a.put("plan:1", { label: "A" });
    await b.put("alert:1", { ticker: "B" });
    await a.put("plan:2", { label: "A2" });
    expect((await b.list("plan:")).map((entry) => entry.key).sort()).toEqual(["plan:1", "plan:2"]);
    expect(await a.get("alert:1")).toEqual({ ticker: "B" });

    // A run lock taken by one process holds for the other.
    const [first, second] = await Promise.all([a.increment("plan-lock:1", 60_000), b.increment("plan-lock:1", 60_000)]);
    expect([first.count, second.count].sort()).toEqual([1, 2]);

    // A confirmation token is consumed once across both.
    await a.put("confirm:t", { kind: "order" });
    const consumed = await Promise.all([a.consume("confirm:t"), b.consume("confirm:t")]);
    expect(consumed.filter(Boolean)).toHaveLength(1);

    const reopened = await FileStateStore.open(file);
    expect((await reopened.list("")).map((entry) => entry.key).sort()).toEqual(["alert:1", "plan-lock:1", "plan:1", "plan:2"]);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("file state batches", () => {
  it("leave the store as it was when the file cannot be written, in memory too", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-state-"));
    const file = path.join(dir, "state.json");
    const store = await FileStateStore.open(file);
    await store.put("plan:1", { label: "A" });
    // The temporary file the write goes through is a folder: the write fails.
    const temp = `${file}.${process.pid}.tmp`;
    await fs.mkdir(temp);
    await expect(store.batch([{ key: "plan:1", value: { label: "B" } }, { key: "plan:2", value: { label: "C" } }])).rejects.toThrow();
    await fs.rm(temp, { recursive: true });
    expect(await store.list("plan:")).toEqual([{ key: "plan:1", value: { label: "A" } }]);
    // A later write does not carry the failed batch into the file either.
    await store.put("alert:1", { ticker: "X" });
    expect(Object.keys(JSON.parse(await fs.readFile(file, "utf8")) as object).sort()).toEqual(["alert:1", "plan:1"]);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("file state recovery", () => {
  it("sets an unreadable file aside and continues from the last good copy", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-state-"));
    const file = path.join(dir, "state.json");
    const store = await FileStateStore.open(file);
    await store.put("plan:1", { label: "A" });
    await store.put("plan:2", { label: "B" });
    await fs.writeFile(file, "{ not json", "utf8");

    const reopened = await FileStateStore.open(file);
    expect((await reopened.list("plan:")).map((entry) => entry.key)).toEqual(["plan:1"]);
    expect((await fs.readdir(dir)).some((name) => name.startsWith("state.json.corrupt-"))).toBe(true);
    // Writing again works and the restored file parses.
    await reopened.put("plan:3", { label: "C" });
    expect(Object.keys(JSON.parse(await fs.readFile(file, "utf8")) as object).sort()).toEqual(["plan:1", "plan:3"]);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("file state recovery that cannot be written", () => {
  it("keeps the unreadable file and the last good copy, and recovers once it can write", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-state-"));
    const file = path.join(dir, "state.json");
    const store = await FileStateStore.open(file);
    await store.put("plan:1", { label: "A" });
    await store.put("plan:2", { label: "B" });
    await fs.writeFile(file, "{ not json", "utf8");
    // The temporary file the restore goes through is a folder: the restore cannot be written.
    const temp = `${file}.${process.pid}.tmp`;
    await fs.mkdir(temp);
    await expect(FileStateStore.open(file)).rejects.toThrow();
    // Nothing was lost: the unreadable file is still there to be recovered, and the backup is untouched.
    expect(await fs.readFile(file, "utf8")).toBe("{ not json");
    expect(Object.keys(JSON.parse(await fs.readFile(`${file}.bak`, "utf8")) as object)).toEqual(["plan:1"]);
    await fs.rm(temp, { recursive: true });
    // Trying again recovers the last good copy, and writes after it keep it.
    const reopened = await FileStateStore.open(file);
    expect((await reopened.list("plan:")).map((entry) => entry.key)).toEqual(["plan:1"]);
    await reopened.put("plan:3", { label: "C" });
    await reopened.put("plan:4", { label: "D" });
    expect(Object.keys(JSON.parse(await fs.readFile(file, "utf8")) as object).sort()).toEqual(["plan:1", "plan:3", "plan:4"]);
    expect((await fs.readdir(dir)).filter((name) => name.startsWith("state.json.corrupt-"))).toHaveLength(1);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("file state permissions", () => {
  it.skipIf(!posix)("keeps the folder, the state, its backup and the audit log readable by their owner alone", async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), "tp-state-"));
    const dir = path.join(base, "data");
    const file = path.join(dir, "state.json");
    const store = await FileStateStore.open(file);
    await store.put("plan:1", { label: "A" });
    await store.put("plan:2", { label: "B" });
    expect(await mode(dir)).toBe(0o700);
    expect(await mode(file)).toBe(0o600);
    expect(await mode(`${file}.bak`)).toBe(0o600);
    // A file written before files were private is narrowed when the store opens.
    await fs.chmod(file, 0o644);
    await FileStateStore.open(file);
    expect(await mode(file)).toBe(0o600);
    const errors: unknown[] = [];
    const audit = createAuditLog(dir, (_message, error) => errors.push(error));
    await fs.writeFile(path.join(dir, "audit.jsonl"), "", { mode: 0o644 });
    await fs.chmod(path.join(dir, "audit.jsonl"), 0o644);
    await audit("order_submitted", { ticker: "AAPL_US_EQ" });
    expect(errors).toEqual([]);
    expect(await mode(path.join(dir, "audit.jsonl"))).toBe(0o600);
    expect(JSON.parse(await fs.readFile(path.join(dir, "audit.jsonl"), "utf8"))).toMatchObject({ event: "order_submitted", ticker: "AAPL_US_EQ" });
    await fs.rm(base, { recursive: true, force: true });
  });
});

describe("file state lock and backup", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  async function fresh() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-state-"));
    const file = path.join(dir, "state.json");
    return { dir, file, store: await FileStateStore.open(file) };
  }
  /** Runs `meanwhile` as the store writes its temporary file, between its read and its rename. */
  function duringWrite(file: string, meanwhile: () => Promise<void>) {
    const open = fs.open.bind(fs);
    vi.spyOn(fs, "open").mockImplementation((async (target: string, ...rest: unknown[]) => {
      if (String(target).startsWith(`${file}.`) && String(target).endsWith(".tmp")) await meanwhile();
      return (open as (...args: unknown[]) => Promise<unknown>)(target, ...rest);
    }) as typeof fs.open);
  }

  it("names its holder, removes only its own lock, and writes nothing once the lock was taken over", async () => {
    const { dir, file, store } = await fresh();
    await store.put("plan:1", { label: "A" });
    duringWrite(file, () => fs.writeFile(`${file}.lock`, "another-process"));
    await expect(store.put("plan:1", { label: "B" })).rejects.toThrow(/taken over/);
    vi.restoreAllMocks();
    // The new holder's lock stays, and the file is as it was.
    expect(await fs.readFile(`${file}.lock`, "utf8")).toBe("another-process");
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({ "plan:1": { value: { label: "A" } } });
    await fs.rm(`${file}.lock`);
    // What did not reach the file is read from it again.
    expect(await store.get("plan:1")).toEqual({ label: "A" });
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("writes nothing when another writer changed the file while it was locked", async () => {
    const { dir, file, store } = await fresh();
    await store.put("plan:1", { label: "A" });
    duringWrite(file, () => fs.writeFile(file, JSON.stringify({ "alert:1": { value: { ticker: "X" } } })));
    await expect(store.put("plan:2", { label: "B" })).rejects.toThrow(/changed by another process/);
    vi.restoreAllMocks();
    expect(Object.keys(JSON.parse(await fs.readFile(file, "utf8")) as object)).toEqual(["alert:1"]);
    expect((await store.list("")).map((entry) => entry.key)).toEqual(["alert:1"]);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("takes over a lock its holder stopped touching, but waits for one that is held", async () => {
    const { dir, file, store } = await fresh();
    const lock = `${file}.lock`;
    await fs.writeFile(lock, "crashed-process");
    const old = new Date(Date.now() - 60_000);
    await fs.utimes(lock, old, old);
    await store.put("plan:1", { label: "A" });
    await expect(fs.readFile(lock, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    // A lock just taken is waited for, not removed.
    await fs.writeFile(lock, "live-process");
    let done = false;
    const pending = store.put("plan:2", { label: "B" }).then(() => { done = true; });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(done).toBe(false);
    expect(await fs.readFile(lock, "utf8")).toBe("live-process");
    await fs.rm(lock);
    await pending;
    expect((await store.list("plan:")).map((entry) => entry.key).sort()).toEqual(["plan:1", "plan:2"]);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("keeps the replaced file as the backup without copying it", async () => {
    const { dir, file, store } = await fresh();
    await store.put("plan:1", { label: "A" });
    const first = (await fs.stat(file)).ino;
    await store.put("plan:2", { label: "B" });
    // The backup is the replaced file itself, under a second name.
    expect((await fs.stat(`${file}.bak`)).ino).toBe(first);
    expect(Object.keys(JSON.parse(await fs.readFile(`${file}.bak`, "utf8")) as object)).toEqual(["plan:1"]);
    await store.put("plan:3", { label: "C" });
    expect(Object.keys(JSON.parse(await fs.readFile(`${file}.bak`, "utf8")) as object).sort()).toEqual(["plan:1", "plan:2"]);
    expect((await fs.readdir(dir)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    await fs.rm(dir, { recursive: true, force: true });
  });
});
