import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FILL_KINDS, fillKind, fillRule, historyActionFill, isTradeType, readCorporateActions, scripDividendEntries, scripValue, type ActionFill, type CloseOn } from "./corporate-actions";
import type { HistoryOrderItem } from "./history";

const api = JSON.parse(readFileSync(new URL("../../docs/api/trading212-public-api-v0.json", import.meta.url), "utf8")) as { enums: Record<string, string[]> };
const row = (key: string, quantity: number, at: string, type: string, value?: number): ActionFill => ({ key, ticker: key, time: Date.parse(at), quantity, type, ...(value === undefined ? {} : { value }) });

describe("the kinds of fill", () => {
  it("give every Fill.type Trading 212 documents a rule, and nothing else", () => {
    expect(Object.keys(FILL_KINDS).sort()).toEqual([...api.enums["Fill.type"]!].sort());
  });

  it("count only trades as buys and sells, and a kind not listed as a trade that marks its instrument", () => {
    expect(isTradeType(undefined)).toBe(true);
    expect(isTradeType("trade")).toBe(true);
    expect(Object.entries(FILL_KINDS).filter(([, kind]) => kind.trade).map(([type]) => type)).toEqual(["TRADE"]);
    expect(fillRule("STOCK_SPLIT")).toBe("split");
    expect(fillRule("stock_dividends")).toBe("free");
    expect(fillRule("SCRIP_STOCK_DIVIDENDS")).toBe("scrip");
    expect(fillRule("SPIN_OFF")).toBe("spinOff");
    expect(fillRule("STOCK_ACQUISITION")).toBe("exchange");
    expect(fillRule("FOP_CORRECTION")).toBe("transfer");
    expect(fillRule("EQUITY_RIGHTS")).toBe("undecided");
    expect(fillKind("SOMETHING_NEW")).toEqual({ rule: "undecided", trade: false, quantity: "signed", costIn: "paid", out: "sale" });
  });

  it("dispose of shares only by a trade, or by a kind no rule fits, counted as one", () => {
    const disposals = Object.entries(FILL_KINDS).filter(([, kind]) => kind.out === "sale").map(([type]) => type).sort();
    expect(disposals).toEqual(["CASH_AND_STOCK_ACQUISITION", "EQUITY_RIGHTS", "TRADE"]);
    expect(FILL_KINDS.FOP.out).toBe("atCost");
    expect(FILL_KINDS.STOCK_ACQUISITION.out).toBe("carried");
  });
});

describe("the reading of corporate actions", () => {
  it("makes one event of an instrument's fills of one kind within a day, with its side", () => {
    const read = readCorporateActions([
      row("A", 2, "2026-03-01T08:00:00Z", "STOCK_DIVIDENDS"),
      row("A", 1, "2026-03-01T20:00:00Z", "STOCK_DIVIDENDS"),
      row("A", 1, "2026-05-01T08:00:00Z", "STOCK_DIVIDENDS"),
      row("B", 5, "2026-03-02T08:00:00Z", "FOP"),
      row("B", -2, "2026-04-02T08:00:00Z", "FOP_CORRECTION"),
      row("C", 4, "2026-03-03T08:00:00Z", "TRADE"),
    ], (fill) => fill);
    expect(read.events.map((event) => [event.ticker, event.type, event.rule, event.role, event.quantity, event.problem])).toEqual([
      ["A", "STOCK_DIVIDENDS", "free", undefined, 3, undefined],
      ["B", "FOP", "transfer", "in", 5, "cost"],
      ["B", "FOP_CORRECTION", "transfer", "out", -2, undefined],
      ["A", "STOCK_DIVIDENDS", "free", undefined, 1, undefined],
    ]);
    expect(read.eventOf.size).toBe(5);
  });

  it("counts a kind that takes away shares it should add as a trade, and one with no rule likewise", () => {
    const read = readCorporateActions([row("A", -3, "2026-03-01T08:00:00Z", "STOCK_DISTRIBUTION"), row("B", 3, "2026-03-01T08:00:00Z", "EQUITY_RIGHTS"), row("C", 3, "2026-03-01T08:00:00Z", "NEW_KIND")], (fill) => fill);
    expect(read.events.map((event) => [event.ticker, event.rule, event.problem])).toEqual([["A", "undecided", "sign"], ["B", "undecided", "type"], ["C", "undecided", "type"]]);
  });

  it("pairs a spin-off's new line with the parent whose shares closed and reopened, and splits the cost by first-day values", () => {
    const fills = [
      row("P", -40, "2026-03-02T07:00:00Z", "SPIN_OFF"),
      row("P", 40, "2026-03-02T07:00:01Z", "SPIN_OFF"),
      row("K", 10, "2026-03-02T07:00:02Z", "SPIN_OFF"),
    ];
    // 40 parent shares at 900 pence and 10 new ones at 6 pounds: 360 and 60 pounds, so the new line has a seventh.
    const read = readCorporateActions(fills, (fill) => fill, { closeOn: (ticker) => (ticker === "P" ? { close: 900, currency: "GBX" } : { close: 6, currency: "GBP" }) });
    const [parent, child] = [read.events.find((event) => event.ticker === "P")!, read.events.find((event) => event.ticker === "K")!];
    expect(parent).toMatchObject({ role: "parent", quantity: 0, opened: 40, closed: 40, costShare: 0.142857, counterparts: [{ ticker: "K" }] });
    expect(child).toMatchObject({ role: "child", quantity: 10, costShare: 0.142857, counterparts: [{ ticker: "P" }] });
    expect(parent.problem).toBeUndefined();
    // A parent listed with one fill of no shares takes its shares from what was held before.
    const single = readCorporateActions([row("P", 0, "2026-03-02T07:00:00Z", "SPIN_OFF"), fills[2]!], (fill) => fill, { closeOn: () => ({ close: 6 }), held: () => 50 });
    expect(single.events.find((event) => event.ticker === "K")).toMatchObject({ costShare: 0.166667 });
    // Closes in currencies that do not compare, or none, leave both marked.
    const apart = readCorporateActions(fills, (fill) => fill, { closeOn: (ticker) => ({ close: 6, currency: ticker === "P" ? "USD" : "EUR" }) });
    expect(apart.events.map((event) => event.problem)).toEqual(["closes", "closes"]);
    expect(readCorporateActions(fills, (fill) => fill).events.every((event) => event.problem === "closes" && event.costShare === undefined)).toBe(true);
  });

  it("takes a spin-off stamped the evening before its first day at the next day's closes", () => {
    // The parent closed at 10 until the 2nd and at 8 from the 3rd; the new line first traded on the 3rd at 4.
    const closes: Record<string, Array<{ date: string; close: number }>> = {
      P: [{ date: "2026-03-01", close: 10 }, { date: "2026-03-02", close: 10 }, { date: "2026-03-03", close: 8 }, { date: "2026-03-04", close: 8 }],
      K: [{ date: "2026-03-03", close: 4 }, { date: "2026-03-04", close: 4 }],
    };
    const closeOn: CloseOn = (ticker, day, side = "from") => {
      const points = closes[ticker] ?? [];
      const point = side === "before" ? points.filter((item) => item.date < day).at(-1) : points.find((item) => item.date >= day);
      return point ? { close: point.close, currency: "USD" } : undefined;
    };
    const fills = (at: string) => [row("P", -40, at, "SPIN_OFF"), row("P", 40, at, "SPIN_OFF"), row("K", 20, at, "SPIN_OFF")];
    // Stamped at 22:00 on the 2nd: the 2nd's parent close (10, the new line still in it) would give the new line 80 of 480.
    const evening = readCorporateActions(fills("2026-03-02T22:00:00Z"), (fill) => fill, { closeOn });
    // The 3rd's closes: 40 at 8 and 20 at 4, so the new line has 80 of 400, a fifth, and the value before (400) is kept.
    expect(evening.events.find((event) => event.ticker === "K")).toMatchObject({ costShare: 0.2 });
    // Stamped on its first day, its own day's closes.
    const morning = readCorporateActions(fills("2026-03-03T07:00:00Z"), (fill) => fill, { closeOn });
    expect(morning.events.find((event) => event.ticker === "K")).toMatchObject({ costShare: 0.2 });
  });

  it("finds the dividend entry that is a scrip dividend's own record, once", () => {
    const scrip: HistoryOrderItem = { order: { ticker: "KO", side: "BUY", currency: "GBP" }, fill: { filledAt: "2026-03-02T09:00:00Z", quantity: 0.2, price: 60, type: "SCRIP_STOCK_DIVIDENDS", walletImpact: { currency: "GBP", netValue: 12 } } };
    const own = { ticker: "KO", amount: 12.05, paidOn: "2026-03-02T08:00:00Z" };
    const twice = { ticker: "KO", amount: 12, paidOn: "2026-03-02T10:00:00Z" };
    const other = { ticker: "KO", amount: 30, paidOn: "2026-03-02T08:00:00Z" };
    const elsewhere = { ticker: "PEP", amount: 12, paidOn: "2026-03-02T08:00:00Z" };
    expect([...scripDividendEntries([own, twice, other, elsewhere], [scrip])]).toEqual([own]);
    expect(scripDividendEntries([own], []).size).toBe(0);
  });

  it("marks a spin-off's new line without one parent, and a share exchange without one side on each", () => {
    const orphan = readCorporateActions([row("K", 10, "2026-03-02T07:00:00Z", "SPIN_OFF")], (fill) => fill);
    expect(orphan.events[0]).toMatchObject({ role: "child", problem: "parent" });
    const two = readCorporateActions([row("P", 0, "2026-03-02T07:00:00Z", "SPIN_OFF"), row("Q", 0, "2026-03-02T07:00:00Z", "SPIN_OFF"), row("K", 10, "2026-03-02T07:00:00Z", "SPIN_OFF")], (fill) => fill);
    expect(two.events.map((event) => event.problem)).toEqual(["parent", "counterpart", "counterpart"]);
    const exchange = readCorporateActions([row("OLD", -10, "2026-03-02T07:00:00Z", "STOCK_ACQUISITION"), row("NEW", 20, "2026-03-02T09:00:00Z", "STOCK_ACQUISITION")], (fill) => fill);
    expect(exchange.events.map((event) => [event.ticker, event.role, event.counterparts?.[0]?.ticker, event.problem])).toEqual([["OLD", "from", "NEW", undefined], ["NEW", "to", "OLD", undefined]]);
    const alone = readCorporateActions([row("NEW", 20, "2026-03-02T09:00:00Z", "STOCK_ACQUISITION")], (fill) => fill);
    expect(alone.events[0]).toMatchObject({ role: "to", problem: "counterpart" });
  });

  it("reads a scrip dividend's cash dividend from its netValue, else its shares and price in the account's currency", () => {
    expect(scripValue({ quantity: 2, price: 10, netValue: -21.5, priceCurrency: "USD", accountCurrency: "EUR" })).toBe(21.5);
    expect(scripValue({ quantity: 2, price: 10, netValue: 0, priceCurrency: "EUR", accountCurrency: "EUR" })).toBe(20);
    expect(scripValue({ quantity: 2, price: 1000, priceCurrency: "GBX", accountCurrency: "GBP" })).toBe(20);
    expect(scripValue({ quantity: 2, price: 10, priceCurrency: "USD", accountCurrency: "EUR" })).toBeUndefined();
    const item: HistoryOrderItem = { order: { ticker: "S", side: "BUY", currency: "EUR" }, fill: { filledAt: "2026-03-01T08:00:00Z", quantity: 0.5, price: 30, type: "SCRIP_STOCK_DIVIDENDS", walletImpact: { currency: "EUR", netValue: 0 } } };
    expect(historyActionFill(item)).toMatchObject({ key: "S", quantity: 0.5, value: 15 });
    const read = readCorporateActions([item], (fill) => historyActionFill(fill));
    expect(read.events[0]).toMatchObject({ rule: "scrip", value: 15 });
    expect(read.events[0]!.problem).toBeUndefined();
  });
});
