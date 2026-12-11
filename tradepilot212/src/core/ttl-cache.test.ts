import { describe, expect, it } from "vitest";
import { TtlCache } from "./ttl-cache.js";

describe("TtlCache", () => {
  it("gives a value until it expires, and drops expired ones when another is added", () => {
    const cache = new TtlCache<string, number>();
    cache.set("a", 1, 1000, 0);
    cache.set("b", 2, 5000, 0);
    expect(cache.get("a", 999)).toBe(1);
    expect(cache.get("a", 1000)).toBeUndefined();
    cache.set("c", 3, 1000, 2000);
    expect(cache.size).toBe(2);
    expect(cache.get("b", 2000)).toBe(2);
  });

  it("keeps at most its cap, the oldest added going first", () => {
    const cache = new TtlCache<string, number>(2);
    cache.set("a", 1, 1000, 0);
    cache.set("b", 2, 1000, 0);
    cache.set("a", 3, 1000, 0);
    cache.set("c", 4, 1000, 0);
    expect([cache.get("a", 0), cache.get("b", 0), cache.get("c", 0)]).toEqual([3, undefined, 4]);
    cache.deleteWhere((key) => key === "a");
    expect(cache.get("a", 0)).toBeUndefined();
  });
});
