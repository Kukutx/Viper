import { describe, expect, it, vi } from "vitest";
import { createServices } from "../app/services.js";
import type { HistoryOrderItem, PerformanceSummary, ValuePoint } from "../shared/history.js";
import type { PricePoint } from "../shared/prices.js";
import { timeWeightedReturn } from "./analytics.js";
import { createConfig, type RuntimeEnv } from "./config.js";
import { MemoryStateStore } from "./state-store.js";
import { describePayload } from "./text-summary.js";
import type { Position } from "../shared/contracts.js";
import { checkEstimates, estimatesDue, estimateValues, everyDay, fillRate, onOrBefore, rateSeries, ValueBackfill, type EstimateInput, type EstimateRun, type ValueBackfillDeps } from "./value-backfill.js";

const trade = (ticker: string, side: "BUY" | "SELL", quantity: number, price: number, filledAt: string, netValue?: number, fxRate?: number): HistoryOrderItem => ({
  order: { ticker, side, filledQuantity: quantity },
  fill: { filledAt, quantity: side === "SELL" ? -quantity : quantity, price, type: "TRADE", ...(netValue === undefined ? {} : { walletImpact: { netValue, ...(fxRate === undefined ? {} : { fxRate }) } }) },
});
const split = (ticker: string, side: "BUY" | "SELL", quantity: number, price: number, filledAt: string): HistoryOrderItem => ({
  order: { ticker, side, filledQuantity: quantity },
  fill: { filledAt, quantity: side === "SELL" ? -quantity : quantity, price, type: "STOCK_SPLIT" },
});
/** A close on every day from `first` to `last`, as `close(date)` gives it. */
const closes = (first: string, last: string, close: (date: string) => number): PricePoint[] => everyDay(first, last).map((date) => ({ date, close: close(date) }));
const NOW = Date.parse("2026-06-10T12:00:00Z");
const DAYS = everyDay("2026-06-01", "2026-06-09");

function input(overrides: Partial<EstimateInput>): EstimateInput {
  return {
    accountCurrency: "EUR", now: NOW, holdings: new Map(), cash: 0, orders: [], dividends: [], transactions: [],
    closes: new Map(), currencies: new Map(), rates: new Map(), days: DAYS, ...overrides,
  };
}
const valueOn = (result: ReturnType<typeof estimateValues>, date: string) => result.days.find((day) => day.date === date);

describe("rebuilding earlier days from the history", () => {
  it("takes each fill after a day back out of today's holdings and cash, and values the rest at that day's close and rate", () => {
    const result = estimateValues(input({
      holdings: new Map([["AAPL", 10]]), cash: 1000,
      // Bought 4 on the 3rd for 400 EUR, sold 2 on the 5th for 210 EUR.
      orders: [trade("AAPL", "SELL", 2, 130, "2026-06-05T14:00:00Z", 210), trade("AAPL", "BUY", 4, 125, "2026-06-03T14:00:00Z", -400)],
      closes: new Map([["AAPL", closes("2026-05-25", "2026-06-10", () => 100)]]),
      currencies: new Map([["AAPL", "USD"]]),
      // 1.25 dollars a euro: a share is worth 80 EUR.
      rates: new Map([["USD", closes("2026-05-25", "2026-06-10", () => 1.25)]]),
    }));
    expect(result.gaps).toEqual([]);
    // After the sale: 10 shares and today's cash.
    expect(valueOn(result, "2026-06-09")).toEqual({ date: "2026-06-09", totalValue: 1800, invested: 800, cash: 1000 });
    expect(valueOn(result, "2026-06-05")?.totalValue).toBe(1800);
    // Before the sale: 12 shares, 210 less cash.
    expect(valueOn(result, "2026-06-04")).toEqual({ date: "2026-06-04", totalValue: 1750, invested: 960, cash: 790 });
    expect(valueOn(result, "2026-06-03")?.totalValue).toBe(1750);
    // Before the buy: 8 shares, and the 400 it cost still in cash.
    expect(valueOn(result, "2026-06-02")).toEqual({ date: "2026-06-02", totalValue: 1830, invested: 640, cash: 1190 });
    expect(result.days.map((day) => day.date)).toEqual(DAYS);
  });

  it("counts fills before a split in today's shares, and puts closes from before it in today's units", () => {
    const orders = [
      split("NVDA", "BUY", 100, 100, "2026-06-04T08:00:00Z"),
      split("NVDA", "SELL", 10, 1000, "2026-06-04T08:00:00Z"),
      trade("NVDA", "BUY", 10, 1000, "2026-06-02T14:00:00Z", -10_000),
    ];
    const base = { holdings: new Map([["NVDA", 100]]), cash: 0, orders, currencies: new Map([["NVDA", "EUR"]]) };
    // Closes as they were quoted (1000 before the split), and as a provider that restates them gives them.
    for (const series of [closes("2026-05-25", "2026-06-10", (date) => (date < "2026-06-04" ? 1000 : 100)), closes("2026-05-25", "2026-06-10", () => 100)]) {
      const result = estimateValues(input({ ...base, closes: new Map([["NVDA", series]]) }));
      expect(result.splits.map((item) => [item.ticker, item.ratio])).toEqual([["NVDA", 10]]);
      expect(result.gaps).toEqual([]);
      expect(result.days).toHaveLength(9);
      expect(new Set(result.days.map((day) => day.totalValue))).toEqual(new Set([10_000]));
      // Before the buy the 10,000 was cash.
      expect(valueOn(result, "2026-06-01")).toEqual({ date: "2026-06-01", totalValue: 10_000, invested: 0, cash: 10_000 });
      expect(valueOn(result, "2026-06-03")).toEqual({ date: "2026-06-03", totalValue: 10_000, invested: 10_000, cash: 0 });
    }
  });

  it("tells a split listed as the shares added from today's holding, takes corporate actions with a rule back out, and stops before one with none", () => {
    // 30 added on the 5th to the 10 held then: 4 for 1, read from the 40 held now. The sale before it is in today's shares.
    const resolved = estimateValues(input({
      holdings: new Map([["X", 40]]), cash: 500,
      orders: [split("X", "BUY", 30, 0, "2026-06-05T08:00:00Z"), trade("X", "SELL", 5, 40, "2026-06-03T14:00:00Z", 200)],
      closes: new Map([["X", closes("2026-05-25", "2026-06-10", (date) => (date < "2026-06-05" ? 40 : 10))]]),
      currencies: new Map([["X", "EUR"]]),
    }));
    expect(resolved.splits.map((item) => item.ratio)).toEqual([4]);
    // At a close that did not move across the split, the value does not move either.
    expect(new Set(resolved.days.map((day) => day.totalValue))).toEqual(new Set([900]));
    expect(resolved.days).toHaveLength(9);
    // Before the sale: the 5 shares sold are 20 of today's, and the 200 they brought is not in the cash yet.
    expect(valueOn(resolved, "2026-06-02")).toEqual({ date: "2026-06-02", totalValue: 900, invested: 600, cash: 300 });
    // Shares that came by a corporate action with a rule (a spin-off) are taken back out with no cash.
    const spun = estimateValues(input({
      holdings: new Map([["Y", 12]]),
      orders: [{ order: { ticker: "Y", side: "BUY", filledQuantity: 2 }, fill: { filledAt: "2026-06-05T08:00:00Z", quantity: 2, price: 0, type: "SPIN_OFF" } }],
      closes: new Map([["Y", closes("2026-05-25", "2026-06-10", () => 10)]]),
      currencies: new Map([["Y", "EUR"]]),
    }));
    expect(spun.stop).toBeUndefined();
    expect(valueOn(spun, "2026-06-04")).toMatchObject({ invested: 100, cash: 0 });
    expect(valueOn(spun, "2026-06-05")).toMatchObject({ invested: 120 });
    // A kind with no rule (a rights issue): nothing before it can be rebuilt.
    const other = estimateValues(input({
      holdings: new Map([["Y", 12]]),
      orders: [{ order: { ticker: "Y", side: "BUY", filledQuantity: 2 }, fill: { filledAt: "2026-06-05T08:00:00Z", quantity: 2, price: 0, type: "EQUITY_RIGHTS" } }],
      closes: new Map([["Y", closes("2026-05-25", "2026-06-10", () => 10)]]),
      currencies: new Map([["Y", "EUR"]]),
    }));
    expect(other.days.map((day) => day.date)).toEqual(["2026-06-05", "2026-06-06", "2026-06-07", "2026-06-08", "2026-06-09"]);
    expect(other.stop).toMatchObject({ through: "2026-06-04", reason: "split" });
    expect(other.stop?.problem).toContain("EQUITY_RIGHTS");
  });

  it("rebuilds the cash from deposits, withdrawals, fees and dividends", () => {
    const result = estimateValues(input({
      cash: 1500,
      transactions: [
        { type: "DEPOSIT", amount: 1000, dateTime: "2026-06-03T09:00:00Z" },
        { type: "WITHDRAW", amount: -200, dateTime: "2026-06-05T09:00:00Z" },
        { type: "FEE", amount: 5, dateTime: "2026-06-06T09:00:00Z" },
        // After the holdings were read: not in them, so not taken out.
        { type: "DEPOSIT", amount: 300, dateTime: "2026-06-10T13:00:00Z" },
      ],
      dividends: [{ ticker: "AAPL", amount: 12, paidOn: "2026-06-04T10:00:00Z" }],
    }));
    expect(result.days.map((day) => [day.date, day.cash])).toEqual([
      ["2026-06-01", 693], ["2026-06-02", 693], ["2026-06-03", 1693], ["2026-06-04", 1705],
      ["2026-06-05", 1505], ["2026-06-06", 1500], ["2026-06-07", 1500], ["2026-06-08", 1500], ["2026-06-09", 1500],
    ]);
  });

  it("stops where the history read stops", () => {
    const result = estimateValues(input({ cash: 100, completeFrom: Date.parse("2026-06-05T00:00:00Z") }));
    expect(result.days[0]!.date).toBe("2026-06-05");
    expect(result.stop).toMatchObject({ through: "2026-06-04", reason: "history" });
  });

  it("leaves a day empty when a holding has no close or no exchange rate for it, holding the last for up to four days", () => {
    const result = estimateValues(input({
      holdings: new Map([["AAPL", 1], ["SAP", 1]]),
      // AAPL's closes start on the 3rd; SAP's stop on the 1st, and stand for four days after it.
      closes: new Map([["AAPL", closes("2026-06-03", "2026-06-10", () => 100)], ["SAP", closes("2026-05-25", "2026-06-01", () => 50)]]),
      currencies: new Map([["AAPL", "USD"], ["SAP", "EUR"]]),
      // A rate for the 3rd and the 8th only.
      rates: new Map([["USD", [{ date: "2026-06-03", close: 1.25 }, { date: "2026-06-08", close: 1.25 }]]]),
    }));
    expect(result.days.map((day) => [day.date, day.totalValue])).toEqual([["2026-06-03", 130], ["2026-06-04", 130], ["2026-06-05", 130]]);
    expect(result.gaps.map((gap) => [gap.date, gap.reason, gap.ticker])).toEqual([
      ["2026-06-01", "closes", "AAPL"], ["2026-06-02", "closes", "AAPL"],
      // SAP's close of the 1st is more than four days old.
      ["2026-06-06", "closes", "SAP"], ["2026-06-07", "closes", "SAP"], ["2026-06-08", "closes", "SAP"], ["2026-06-09", "closes", "SAP"],
    ]);
    const noRate = estimateValues(input({ holdings: new Map([["AAPL", 1]]), closes: new Map([["AAPL", closes("2026-05-25", "2026-06-10", () => 100)]]), currencies: new Map([["AAPL", "USD"]]) }));
    expect(noRate.days).toEqual([]);
    expect(noRate.gaps[0]).toEqual({ date: "2026-06-01", reason: "rate", ticker: "AAPL", currency: "USD" });
    // Closes that could not be read say why.
    const unread = estimateValues(input({ holdings: new Map([["AAPL", 1]]), closes: new Map([["AAPL", { missing: "provider", problem: "No provider." }]]), currencies: new Map([["AAPL", "EUR"]]) }));
    expect(new Set(unread.gaps.map((gap) => gap.reason))).toEqual(new Set(["provider"]));
  });

  it("values pence at a hundredth of the pound without a rate in a pound account", () => {
    const result = estimateValues(input({
      accountCurrency: "GBP", holdings: new Map([["VUSA", 10]]),
      closes: new Map([["VUSA", closes("2026-05-25", "2026-06-10", () => 9000)]]), currencies: new Map([["VUSA", "GBX"]]),
    }));
    expect(valueOn(result, "2026-06-09")?.totalValue).toBe(900);
  });
});

describe("transfers, free shares and the account's start in the estimates", () => {
  const action = (ticker: string, quantity: number, filledAt: string, type: string): HistoryOrderItem => ({
    order: { ticker, side: quantity < 0 ? "SELL" : "BUY", filledQuantity: Math.abs(quantity) },
    fill: { filledAt, quantity, price: 0, type, walletImpact: { netValue: 0 } },
  });
  const asPoints = (result: ReturnType<typeof estimateValues>): ValuePoint[] => result.days.map((day) => ({ date: day.date, totalValue: day.totalValue, at: `${day.date}T23:59:59.000Z`, estimated: true as const }));

  it("values shares transferred in as money paid in, so the return does not count them as a gain", () => {
    // 1,000 in cash, and 30 shares at 100 transferred in on the 5th.
    const base = { holdings: new Map([["X", 30]]), cash: 1000, orders: [action("X", 30, "2026-06-05T10:00:00Z", "FOP")], currencies: new Map([["X", "EUR"]]) };
    const result = estimateValues(input({ ...base, closes: new Map([["X", closes("2026-05-25", "2026-06-10", () => 100)]]) }));
    expect(valueOn(result, "2026-06-04")?.totalValue).toBe(1000);
    expect(valueOn(result, "2026-06-05")?.totalValue).toBe(4000);
    expect(result.flows).toEqual([{ at: "2026-06-05T10:00:00.000Z", amount: 3000, ticker: "X" }]);
    const flows = result.flows.map((flow) => ({ at: Date.parse(flow.at), amount: flow.amount }));
    expect(timeWeightedReturn(asPoints(result), flows, new Date(NOW))?.return).toBeCloseTo(0, 6);
    // Without it, the 3,000 read as a gain of 300%.
    expect(timeWeightedReturn(asPoints(result), [], new Date(NOW))?.return).toBeCloseTo(3, 6);
    // A transfer that cannot be valued (no close on or just before its day) stops the estimates before it...
    const unpriced = estimateValues(input({ ...base, closes: new Map([["X", closes("2026-06-06", "2026-06-10", () => 100)]]) }));
    expect(unpriced.stop).toMatchObject({ through: "2026-06-04", reason: "split" });
    expect(unpriced.stop?.problem).toContain("X's transfer on 2026-06-05 cannot be valued");
    expect(unpriced.flows).toEqual([]);
    // ...unless it came after recording began: it then falls between recorded days.
    const recorded = estimateValues(input({ ...base, closes: new Map([["X", closes("2026-06-06", "2026-06-10", () => 100)]]), recordedFrom: Date.parse("2026-06-03T21:00:00Z") }));
    expect(recorded.stop).toBeUndefined();
    expect(valueOn(recorded, "2026-06-02")?.totalValue).toBe(1000);
  });

  it("leaves out the days before the account held anything, and stops where the cash would be below nothing", () => {
    // Opened with a deposit on the 4th; 5 shares bought on the 6th.
    const young = estimateValues(input({
      holdings: new Map([["X", 5]]), cash: 500,
      orders: [trade("X", "BUY", 5, 100, "2026-06-06T14:00:00Z", -500)],
      transactions: [{ type: "DEPOSIT", amount: 1000, dateTime: "2026-06-04T09:00:00Z" }],
      closes: new Map([["X", closes("2026-05-25", "2026-06-10", () => 100)]]), currencies: new Map([["X", "EUR"]]),
    }));
    expect(young.days[0]).toEqual({ date: "2026-06-04", totalValue: 1000, invested: 0, cash: 1000 });
    expect(young.opened).toBe("2026-06-04");
    expect(young.stop).toBeUndefined();
    // A sale whose withdrawal is not in the history: before it, the cash rebuilt is 1,000 below nothing.
    const missing = estimateValues(input({
      holdings: new Map([["Y", 1]]), cash: 0,
      orders: [trade("X", "SELL", 10, 100, "2026-06-05T14:00:00Z", 1000)],
      closes: new Map([["X", closes("2026-05-25", "2026-06-10", () => 100)], ["Y", closes("2026-05-25", "2026-06-10", () => 100)]]),
      currencies: new Map([["X", "EUR"], ["Y", "EUR"]]),
    }));
    expect(missing.days.map((day) => day.date)).toEqual(["2026-06-05", "2026-06-06", "2026-06-07", "2026-06-08", "2026-06-09"]);
    expect(missing.stop).toMatchObject({ through: "2026-06-04", reason: "history" });
    expect(missing.stop?.problem).toMatch(/-1000 EUR of cash .* less than nothing/);
  });

  it("reads free shares the closes are restated for as a split, and adds them as shares where the closes fall instead", () => {
    // A bonus issue of one for one on the 5th: 10 held then, 20 now.
    const base = { holdings: new Map([["X", 20]]), cash: 0, orders: [action("X", 10, "2026-06-05T07:00:00Z", "STOCK_DISTRIBUTION")], currencies: new Map([["X", "EUR"]]) };
    // Closes restated for it (50 throughout): the 10 held before are 20 of today's.
    const restated = estimateValues(input({ ...base, closes: new Map([["X", closes("2026-05-25", "2026-06-10", () => 50)]]) }));
    expect(new Set(restated.days.map((day) => day.totalValue))).toEqual(new Set([1000]));
    // Closes as they were quoted (100 before, 50 after): 10 shares before, 10 added.
    const quoted = estimateValues(input({ ...base, closes: new Map([["X", closes("2026-05-25", "2026-06-10", (date) => (date < "2026-06-05" ? 100 : 50))]]) }));
    expect(new Set(quoted.days.map((day) => day.totalValue))).toEqual(new Set([1000]));
  });
});

describe("a run of the estimates", () => {
  const NOW_DATE = new Date("2026-06-10T12:00:00Z");
  const yesterday = "2026-06-09";
  const position = { instrument: { ticker: "X", currencyCode: "EUR" }, quantity: 10, currentPrice: 110, walletImpact: { currentValue: 1100 } } as unknown as Position;
  const make = (options: { totalValue?: number; recorded?: ValuePoint[]; fx?: () => Promise<PricePoint[] | undefined>; currency?: string; limited?: string[]; orders?: HistoryOrderItem[] } = {}) => {
    const store = new MemoryStateStore();
    const replaced: ValuePoint[][] = [];
    const reads: string[] = [];
    const currency = options.currency ?? "EUR";
    const deps: ValueBackfillDeps = {
      config: createConfig({} as RuntimeEnv),
      store,
      trading: {
        accountSummary: async () => ({ id: 1, currency: "EUR", totalValue: options.totalValue ?? 1000, investments: { currentValue: options.totalValue ?? 1000 } }),
        positions: async () => [{ ...position, instrument: { ...position.instrument, currencyCode: currency } }],
        instruments: async () => [],
        externalQuote: async () => undefined,
      } as unknown as ValueBackfillDeps["trading"],
      insights: { collect: async (_environment: unknown, kind: string) => ({ items: kind === "orders" ? options.orders ?? [] : [], truncated: false, ...(options.limited?.includes(kind) ? { limited: true as const } : {}) }) } as unknown as ValueBackfillDeps["insights"],
      values: {
        points: async () => options.recorded ?? [],
        replaceEstimates: async (_environment: unknown, _account: unknown, points: ValuePoint[]) => { replaced.push(points); },
        series: () => "demo",
      },
      priceHistory: async (request) => { reads.push(request.instrument.ticker); return { prices: { source: "test", points: closes("2025-06-01", "2026-06-10", () => 100) } }; },
      ...(options.fx ? { quotes: { fxHistory: options.fx } } : {}),
    };
    return { backfill: new ValueBackfill(deps), store, replaced, reads };
  };

  it("checks against the recorded days alone once there are any, not today's live value against the last close", async () => {
    // Up 10% today: the provider's last close values the holding at 1,000, Trading 212 at 1,100 now.
    const recorded = [{ date: yesterday, totalValue: 1000, at: `${yesterday}T21:00:00.000Z` }];
    const { backfill } = make({ totalValue: 1100, recorded });
    const run = await backfill.run("demo", { budgetMs: 1000, now: NOW_DATE });
    expect(run).toMatchObject({ status: "used", check: { days: 1, medianError: 0 } });
    // With nothing recorded, today is all there is to compare.
    const { backfill: fresh } = make({ totalValue: 1100 });
    expect(await fresh.run("demo", { budgetMs: 1000, now: NOW_DATE })).toMatchObject({ status: "rejected", check: { days: 1 } });
  });

  it("is late, and keeps the last estimates used, when exchange rates do not come in time or the history read is cut short", async () => {
    const used: EstimateRun = { ranAt: "2026-06-09T12:00:00.000Z", status: "used", account: 1, from: "2025-06-10", to: "2026-06-08", days: 364, check: { days: 1, medianError: 0.001 } };
    // The provider's daily rates never come: asked for beside the closes, they are waited for within the budget.
    const slow = make({ currency: "USD", fx: () => new Promise<PricePoint[] | undefined>(() => {}) });
    await slow.store.put("value-estimate:demo", used);
    const started = Date.now();
    const run = await slow.backfill.run("demo", { budgetMs: 50, now: NOW_DATE });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(run).toMatchObject({ status: "used", late: true, from: "2025-06-10", days: 364 });
    expect(slow.replaced).toEqual([]);
    // Without an earlier run to keep, it says why it is late.
    const alone = make({ currency: "USD", fx: () => new Promise<PricePoint[] | undefined>(() => {}) });
    const first = await alone.backfill.run("demo", { budgetMs: 50, now: NOW_DATE });
    expect(first).toMatchObject({ late: true, missing: "later" });
    expect(first.problem).toContain("The daily EUR/USD rates did not come in time.");
    // A history read the rate limit cut short is not the history's end.
    const limited = make({ limited: ["transactions"] });
    await limited.store.put("value-estimate:demo", used);
    expect(await limited.backfill.run("demo", { budgetMs: 1000, now: NOW_DATE })).toMatchObject({ status: "used", late: true, from: "2025-06-10" });
    expect(limited.replaced).toEqual([]);
  });

  it("values the transfers between recorded days, and keeps the ones a run valued", async () => {
    const transfer: HistoryOrderItem = { order: { ticker: "X", side: "BUY", filledQuantity: 5 }, fill: { filledAt: "2026-06-08T10:00:00Z", quantity: 5, price: 0, type: "FOP" } };
    const fresh = make({});
    expect(await fresh.backfill.transferFlows("demo", [transfer], { now: NOW_DATE })).toEqual({ flows: [{ at: "2026-06-08T10:00:00.000Z", amount: 500, ticker: "X" }], unvalued: 0 });
    expect(fresh.reads).toEqual(["X"]);
    // Valued by the last run: nothing is read again.
    const known = make({});
    await known.store.put("value-estimate:demo", { ranAt: "2026-06-09T12:00:00.000Z", status: "used", account: 1, flows: [{ at: "2026-06-08T10:00:00.000Z", amount: 480, ticker: "X" }] } satisfies EstimateRun);
    expect(await known.backfill.transferFlows("demo", [transfer], { account: 1, now: NOW_DATE })).toEqual({ flows: [{ at: "2026-06-08T10:00:00.000Z", amount: 480, ticker: "X" }], unvalued: 0 });
    expect(known.reads).toEqual([]);
    // No transfer, nothing read.
    expect(await fresh.backfill.transferFlows("demo", [trade("X", "BUY", 1, 100, "2026-06-08T10:00:00Z", -100)], { now: NOW_DATE })).toEqual({ flows: [], unvalued: 0 });
  });
});

describe("exchange rates for the estimates", () => {
  it("reads a fill's own rate whichever way round it is given, when its amounts bear it out", () => {
    // 2 shares at 150 USD for 240 EUR: 1.25 dollars a euro.
    expect(fillRate(trade("AAPL", "BUY", 2, 150, "2026-06-01T14:00:00Z", -240, 0.8))).toBeCloseTo(1.25, 6);
    expect(fillRate(trade("AAPL", "BUY", 2, 150, "2026-06-01T14:00:00Z", -240, 1.25))).toBeCloseTo(1.25, 6);
    // Pence: 1 share at 1000p for £10 is 100 pence a pound.
    expect(fillRate(trade("VUSA", "BUY", 1, 1000, "2026-06-01T14:00:00Z", -10, 1))).toBeCloseTo(100, 6);
    // A rate its amounts do not bear out, or a fill without one, gives none.
    expect(fillRate(trade("AAPL", "BUY", 2, 150, "2026-06-01T14:00:00Z", -240, 2))).toBeUndefined();
    expect(fillRate(trade("AAPL", "BUY", 2, 150, "2026-06-01T14:00:00Z", -240))).toBeUndefined();
  });

  it("takes the provider's daily rate over the fills', and today's from the holdings' valuation", () => {
    const series = rateSeries({
      provider: [{ date: "2026-06-02", close: 1.2 }, { date: "2026-06-03", close: 1.21 }],
      fills: [{ date: "2026-06-01", rate: 1.19 }, { date: "2026-06-01", rate: 1.21 }, { date: "2026-06-03", rate: 1.5 }],
      today: { date: "2026-06-10", rate: 1.25 },
    });
    expect(series).toEqual([{ date: "2026-06-01", close: 1.2 }, { date: "2026-06-02", close: 1.2 }, { date: "2026-06-03", close: 1.21 }, { date: "2026-06-10", close: 1.25 }]);
    // Between them, a rate stands for four days at most.
    expect(onOrBefore(series, "2026-06-07")?.close).toBe(1.21);
    expect(onOrBefore(series, "2026-06-08")).toBeUndefined();
  });
});

describe("checking the estimates", () => {
  it("compares the days with both, in the middle", () => {
    expect(checkEstimates([{ date: "a", totalValue: 101 }, { date: "b", totalValue: 90 }, { date: "c", totalValue: 100 }], [{ date: "a", totalValue: 100 }, { date: "b", totalValue: 100 }, { date: "c", totalValue: 100 }, { date: "d", totalValue: 5 }]))
      .toEqual({ days: 3, medianError: 0.01 });
    expect(checkEstimates([{ date: "a", totalValue: 1 }], [{ date: "b", totalValue: 1 }])).toBeUndefined();
  });

  it("are due once a day, for another account at once, and soon again after a run cut short", () => {
    const now = new Date("2026-06-10T12:00:00Z");
    const run = (hoursAgo: number, extra: Partial<EstimateRun> = {}): EstimateRun => ({ ranAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(), status: "used", account: 1, ...extra });
    expect(estimatesDue(undefined, now, "request")).toBe(true);
    expect(estimatesDue(run(2), now, "request", 1)).toBe(false);
    expect(estimatesDue(run(2), now, "request", 2)).toBe(true);
    expect(estimatesDue(run(25), now, "scheduled")).toBe(true);
    expect(estimatesDue(run(0.05, { late: true }), now, "request")).toBe(true);
    expect(estimatesDue(run(0.05, { late: true }), now, "scheduled")).toBe(false);
  });
});

describe("estimated days in the value history and the returns", () => {
  const sample = () => {
    const store = new MemoryStateStore();
    const services = createServices({ config: createConfig({ TRADEPILOT_SAMPLE_DATA: "true" } as RuntimeEnv), store });
    return { ...services, store };
  };

  it("keep a recorded day over an estimate, and only the account's own", async () => {
    const { values } = sample();
    const point = (date: string, totalValue: number): ValuePoint => ({ date, totalValue, at: `${date}T20:00:00.000Z` });
    for (const date of ["2026-06-05", "2026-06-06", "2026-06-07"]) await values.record("demo", { ...point(date, 200), account: 1 });
    await values.replaceEstimates("demo", 1, ["2026-06-03", "2026-06-04", "2026-06-05", "2026-06-06"].map((date) => point(date, 100)));
    expect((await values.points("demo")).map((item) => item.date)).toEqual(["2026-06-05", "2026-06-06", "2026-06-07"]);
    expect((await values.points("demo", { estimated: true })).map((item) => [item.date, item.totalValue, item.estimated ?? false])).toEqual([
      ["2026-06-03", 100, true], ["2026-06-04", 100, true], ["2026-06-05", 200, false], ["2026-06-06", 200, false], ["2026-06-07", 200, false],
    ]);
    // Another account's estimates are not drawn before this one's records; new estimates replace the old ones whole.
    await values.replaceEstimates("demo", 2, [point("2026-06-01", 50)]);
    expect((await values.points("demo", { estimated: true })).map((item) => item.date)).toEqual(["2026-06-05", "2026-06-06", "2026-06-07"]);
  });

  it("mark the returns, the drawdown, the months and the risk that rest on them", () => {
    const days = everyDay("2026-03-01", "2026-06-09");
    // Estimated until the end of March, then recorded; a fall in February, made up in March.
    const points: ValuePoint[] = days.map((date, index) => ({
      date, at: `${date}T20:00:00.000Z`, totalValue: 1000 * (1 + index * 0.001) * (date >= "2026-03-10" && date < "2026-03-20" ? 0.95 : 1),
      ...(date < "2026-04-01" ? { estimated: true as const } : {}),
    }));
    const returns = timeWeightedReturn(points, [], new Date("2026-06-10T12:00:00Z"))!;
    expect(returns.estimated).toEqual({ from: "2026-03-01", to: "2026-03-31", days: 31 });
    expect(returns.drawdown?.estimated).toBe(true);
    expect(returns.months?.find((month) => month.period === "2026-03")?.estimated).toBe(true);
    // April starts from the last estimated day.
    expect(returns.months?.find((month) => month.period === "2026-04")?.estimated).toBe(true);
    expect(returns.months?.find((month) => month.period === "2026-05")?.estimated).toBeUndefined();
    expect(returns.years?.[0]?.estimated).toBe(true);
    expect(returns.risk?.estimated).toBe(true);
    // Recorded days alone carry no marks.
    const recorded = timeWeightedReturn(points.filter((point) => !point.estimated), [], new Date("2026-06-10T12:00:00Z"))!;
    expect(recorded.estimated).toBeUndefined();
    expect(recorded.months?.some((month) => month.estimated)).toBe(false);
  });

  // The first of the 365 days is a Saturday, then a Sunday: its close is Friday's, from before the days.
  it.each([["2026-12-20T12:00:00Z", "2025-12-20"], ["2026-12-21T23:59:00Z", "2025-12-21"]])("reach a whole year back when it starts on a weekend (%s)", async (now, first) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
    try {
      const { estimates, values } = sample();
      expect(await estimates.run("demo", { budgetMs: 30_000 })).toMatchObject({ status: "used", from: first, days: 365 });
      expect((await values.points("demo", { estimated: true }))[0]?.date).toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it("are made for the sample account from its simulated fills and closes, and drawn before its first recorded day", async () => {
    const { estimates, values, trading } = sample();
    const run = await estimates.run("demo", { budgetMs: 30_000 });
    expect(run).toMatchObject({ status: "used", days: 365 });
    // With nothing recorded, today's value is the check, and the rebuild ends where Trading 212's value is now.
    expect(run.check?.days).toBe(1);
    expect(run.check!.medianError).toBeLessThan(0.001);
    const points = await values.points("demo", { estimated: true });
    expect(points).toHaveLength(365);
    expect(points.every((point) => point.estimated && point.at.endsWith("T23:59:59.000Z"))).toBe(true);
    // Recorded days near the estimates pass the check; the estimates are then kept before the first of them only.
    const account = await trading.accountSummary("demo");
    const recent = points.slice(-20);
    for (const point of recent) await values.record("demo", { date: point.date, totalValue: Math.round(point.totalValue * 1.003), at: `${point.date}T21:00:00.000Z`, ...(typeof account.id === "number" ? { account: account.id } : {}) });
    const again = await estimates.run("demo", { budgetMs: 30_000 });
    expect(again).toMatchObject({ status: "used", to: points[points.length - 21]!.date });
    expect(again.check?.days).toBe(20);
    const merged = await values.points("demo", { estimated: true });
    expect(merged.filter((point) => point.estimated).at(-1)!.date < recent[0]!.date).toBe(true);
    expect(merged.filter((point) => !point.estimated)).toHaveLength(20);
  });

  it("are not used when they are more than 2% off the recorded days, and say why", async () => {
    const { estimates, values, trading } = sample();
    await estimates.run("demo", { budgetMs: 30_000 });
    const points = await values.points("demo", { estimated: true });
    const account = await trading.accountSummary("demo");
    for (const point of points.slice(-10)) await values.record("demo", { date: point.date, totalValue: point.totalValue * 1.1, at: `${point.date}T21:00:00.000Z`, ...(typeof account.id === "number" ? { account: account.id } : {}) });
    const run = await estimates.run("demo", { budgetMs: 30_000 });
    expect(run.status).toBe("rejected");
    expect(run.missing).toBe("check");
    expect(run.check!.medianError).toBeGreaterThan(0.02);
    expect(run.problem).toContain("more than the 2% allowed");
    // None are kept, and a performance read says why.
    expect((await values.points("demo", { estimated: true })).every((point) => !point.estimated)).toBe(true);
    const window = { from: new Date(Date.now() - 300 * 86_400_000).toISOString(), to: new Date().toISOString() };
    const read = await estimates.forWindow("demo", window);
    expect(read.estimate).toMatchObject({ status: "rejected", check: { days: 10, limit: 0.02 } });
    expect(read.points.some((point) => point.estimated)).toBe(false);
    const off = await estimates.forWindow("demo", window, { estimates: false });
    expect(off.estimate).toEqual({ status: "off" });
  });

  it("run once a day from the scheduler, and not while the recorded days reach back a year", async () => {
    const { estimates, values } = sample();
    expect(await estimates.scheduled()).toEqual([{ environment: "demo", status: "used" }]);
    expect(await estimates.scheduled()).toEqual([]);
    const { estimates: other, values: otherValues } = sample();
    const start = new Date(Date.now() - 366 * 86_400_000).toISOString().slice(0, 10);
    await otherValues.record("demo", { date: start, totalValue: 1, at: `${start}T20:00:00.000Z` });
    expect(await other.scheduled()).toEqual([]);
    expect((await values.points("demo", { estimated: true })).length).toBeGreaterThan(300);
  });

  it("are named in the performance tool's data and its text", async () => {
    const services = sample();
    const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
    const { createMcpServer } = await import("./mcp.js");
    const config = createConfig({ TRADEPILOT_SAMPLE_DATA: "true" } as RuntimeEnv);
    const server = createMcpServer(services, config, async () => "<html></html>");
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "0" });
    await client.connect(clientSide);
    const call = async (args: Record<string, unknown>) => (await client.callTool({ name: "get_portfolio_performance", arguments: args })) as { structuredContent: PerformanceSummary; content: Array<{ type: string; text?: string }> };
    const used = await call({ period: "3m" });
    expect(used.structuredContent.valueEstimate).toMatchObject({ status: "used", check: { days: 1, limit: 0.02 } });
    expect(used.structuredContent.timeWeighted?.estimated?.days).toBeGreaterThan(80);
    expect(used.structuredContent.valueHistory?.every((point) => point.estimated)).toBe(true);
    const text = used.content.find((item) => item.type === "text")?.text ?? "";
    expect(text).toMatch(/estimated, not recorded/);
    expect(text).toMatch(/are estimates, not records/);
    expect(text).toContain("of them estimated and 0 recorded");
    const off = await call({ period: "3m", estimates: false });
    expect(off.structuredContent.valueEstimate).toEqual({ status: "off" });
    expect(off.structuredContent.valueHistory ?? []).toEqual([]);
    expect(describePayload(off.structuredContent)).toContain("turned off for this read");
    expect(describePayload({ ...used.structuredContent, valueEstimate: { status: "rejected", missing: "check", problem: "They were 9.1% off.", check: { days: 11, medianError: 0.091, limit: 0.02 } } }))
      .toContain("Estimated values before recording began are not used: They were 9.1% off.");
  });
});
