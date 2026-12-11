import { describe, expect, it } from "vitest";
import { MemoryStateStore, writeAll, type StateStore } from "./state-store.js";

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
});
