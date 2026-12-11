import { describe, expect, it } from "vitest";
import { currencyOfAccount, isPence, unitsPerMajor } from "./currency.js";

describe("currency codes", () => {
  it("knows pence as GBX in any case or as GBp, and never mistakes GBP for them", () => {
    for (const code of ["GBX", "gbx", "GBp"]) expect(isPence(code)).toBe(true);
    for (const code of ["GBP", "gbp", "USD", "", undefined, null]) expect(isPence(code)).toBe(false);
  });

  it("holds pence as pounds, a hundred to one, and everything else as itself in upper case", () => {
    expect(currencyOfAccount("GBX")).toBe("GBP");
    expect(currencyOfAccount("GBp")).toBe("GBP");
    expect(currencyOfAccount("usd")).toBe("USD");
    expect(currencyOfAccount(undefined)).toBeUndefined();
    expect(unitsPerMajor("GBp")).toBe(100);
    expect(unitsPerMajor("GBX")).toBe(100);
    expect(unitsPerMajor("GBP")).toBe(1);
    expect(unitsPerMajor(undefined)).toBe(1);
  });
});
