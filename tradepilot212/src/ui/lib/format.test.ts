import { afterEach, describe, expect, it, vi } from "vitest";
import { accountCurrency, money, numberFormat, rememberAccountCurrency, whenText } from "./format";
import { readStored, readSwitch, saveStored, saveSwitch } from "./storage";

describe("figures and times", () => {
  it("builds each number format once for its locale and options", () => {
    expect(numberFormat("en", { maximumFractionDigits: 2 })).toBe(numberFormat("en", { maximumFractionDigits: 2 }));
    expect(numberFormat("en", { maximumFractionDigits: 2 })).not.toBe(numberFormat("zh-CN", { maximumFractionDigits: 2 }));
  });

  it("gives the time alone today and the date with it on any other day", () => {
    const now = new Date(2026, 9, 12, 15, 0);
    const today = new Date(2026, 9, 12, 9, 5).toISOString();
    const yesterday = new Date(2026, 9, 11, 9, 5).toISOString();
    expect(whenText(today, "en", now)).toBe(new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(new Date(today)));
    expect(whenText(yesterday, "en", now)).toMatch(/Oct 11/);
    expect(whenText(undefined, "en", now)).toBe("—");
  });

  it("shows an account amount in the account's currency once read, and as a plain number before", () => {
    expect(money(1234.5, undefined, "en")).toBe("1,234.5");
    expect(accountCurrency("USD")).toBe("USD");
    rememberAccountCurrency({ kind: "portfolio", account: { currency: "GBP" } });
    expect(accountCurrency(undefined)).toBe("GBP");
    rememberAccountCurrency({ kind: "holding", accountCurrency: "nonsense" });
    expect(accountCurrency(null)).toBe("GBP");
    expect(money(10, accountCurrency(undefined), "en")).toBe("£10.00");
  });

  it("keeps each account's currency apart, so switching account never shows the other one's", () => {
    rememberAccountCurrency({ kind: "portfolio", environment: "demo", account: { currency: "EUR" } });
    rememberAccountCurrency({ kind: "portfolio", environment: "live", account: { currency: "GBP" } });
    expect(accountCurrency(undefined)).toBe("GBP");
    rememberAccountCurrency({ kind: "history", environment: "demo" });
    expect(accountCurrency(undefined)).toBe("EUR");
    rememberAccountCurrency({ kind: "history", environment: "paper" });
    expect(accountCurrency(undefined)).toBeUndefined();
  });
});

describe("choices kept in the browser", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the default and keeps nothing where the host's storage throws", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(readStored("key")).toBeNull();
    expect(readSwitch("key")).toBe(true);
    expect(() => saveSwitch("key", false)).not.toThrow();
  });

  it("keeps a switch turned off", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
    saveSwitch("tradepilot212.test", false);
    expect(readSwitch("tradepilot212.test")).toBe(false);
    saveStored("tradepilot212.other", "x");
    expect(readStored("tradepilot212.other")).toBe("x");
  });
});
