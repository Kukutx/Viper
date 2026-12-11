import { describe, expect, it } from "vitest";
import { isSell } from "./side.js";

describe("isSell", () => {
  it("is told by the side, in any case, or by shares fewer than 0", () => {
    expect(isSell("SELL", 5)).toBe(true);
    expect(isSell("sell", undefined)).toBe(true);
    expect(isSell(undefined, -2)).toBe(true);
    expect(isSell("BUY", -2)).toBe(true);
    expect(isSell("BUY", 2)).toBe(false);
    expect(isSell(undefined, undefined)).toBe(false);
    expect(isSell(null, 0)).toBe(false);
    expect(isSell("", Number.NaN)).toBe(false);
  });
});
