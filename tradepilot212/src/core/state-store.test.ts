import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MemoryStateStore, prefixRange, writeAll, type StateStore } from "./state-store.js";

describe("StateStore", () => {
  it("expires values", async () => {
    const store = new MemoryStateStore();
    await store.put("short", { ok: true }, Date.now() - 1);
    expect(await store.get("short")).toBeUndefined();
  });
  it("consumes a token exactly once under concurrency", async () => {
    const store = new MemoryStateStore(); await store.put("token", "payload", Date.now() + 1000);
    const values = await Promise.all([store.consume("token"), store.consume("token"), store.consume("token")]);
    expect(values.filter((value) => value === "payload")).toHaveLength(1);
    expect(values.filter((value) => value === undefined)).toHaveLength(2);
  });
  it("leaves a batch out whole when its write fails, as it says: all or none", async () => {
    class Failing extends MemoryStateStore {
      fail = false;
      protected override async changed(): Promise<void> { if (this.fail) throw new Error("disk full"); }
    }
    const store = new Failing();
    await store.put("kept", 1);
    await store.put("gone", 2);
    store.fail = true;
    await expect(store.batch([{ key: "kept", value: 10 }, { key: "new", value: 3 }, { key: "gone", delete: true }, { key: "kept", value: 11 }])).rejects.toThrow("disk full");
    store.fail = false;
    expect((await store.list("")).sort((a, b) => a.key.localeCompare(b.key))).toEqual([{ key: "gone", value: 2 }, { key: "kept", value: 1 }]);
  });
  it("writes a batch in order, and one by one where a store has none", async () => {
    const store = new MemoryStateStore();
    await store.put("gone", 1);
    await writeAll(store, [{ key: "a", value: 1 }, { key: "a", value: 2, expiresAt: Date.now() + 1000 }, { key: "gone", delete: true }]);
    expect(await store.list("")).toEqual([{ key: "a", value: 2 }]);
    const plain = new MemoryStateStore();
    const without: StateStore = { put: (k, v, e) => plain.put(k, v, e), get: (k) => plain.get(k), consume: (k) => plain.consume(k), delete: (k) => plain.delete(k), list: (p) => plain.list(p), increment: (k, w, n) => plain.increment(k, w, n) };
    await writeAll(without, [{ key: "b", value: 1 }, { key: "b", delete: true }, { key: "c", value: 3 }]);
    expect(await plain.list("")).toEqual([{ key: "c", value: 3 }]);
  });

  it("covers exactly the keys starting with a prefix as a range of the key, as the Durable Object's SQLite reads it", () => {
    // The same table and query as the Worker's store (src/adapters/cloudflare/index.ts).
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER)");
    const keys = ["journal:demo:AAPL_US_EQ:1", "journal:demo:aapl_us_eq:2", "journal:demo:AAPLXUSXEQ:3", "journal:demo:AAPL_US_EQ", "journal:demo:AAPL_US_EQ\u{1F600}",
      "journal:demo:AAPL_US_ER", "journal:demo:AAPL_US_E", "journal:live:AAPL_US_EQ:1", "activity:x", "", "\u{10FFFF}", "\u{10FFFF}\u{10FFFF}a", "a\u{10FFFF}", "b"];
    const insert = db.prepare("INSERT INTO state(key,value) VALUES(?,'1')");
    for (const key of keys) insert.run(key);
    const read = (prefix: string) => {
      const { from, to } = prefixRange(prefix);
      const rows = to === undefined
        ? db.prepare("SELECT key FROM state WHERE key>=?").all(from)
        : db.prepare("SELECT key FROM state WHERE key>=? AND key<?").all(from, to);
      return rows.map((row) => String(row.key)).sort();
    };
    for (const prefix of ["journal:demo:AAPL_US_EQ", "journal:demo:", "journal:", "a", "\u{10FFFF}", "a\u{10FFFF}", ""])
      expect(read(prefix), prefix).toEqual(keys.filter((key) => key.startsWith(prefix)).sort());
    // LIKE would have taken the lower-case key and the X in place of each _.
    expect(read("journal:demo:AAPL_US_EQ")).not.toContain("journal:demo:aapl_us_eq:2");
  });
});
