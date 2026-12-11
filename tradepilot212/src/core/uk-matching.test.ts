import { describe, expect, it } from "vitest";
import type { HistoryOrderItem } from "../shared/history.js";
import { ukShareMatching } from "./uk-matching.js";

const fill = (ticker: string, side: "BUY" | "SELL", quantity: number, value: number | undefined, filledAt: string, extra: { realised?: number; isin?: string; type?: string } = {}): HistoryOrderItem => ({
  order: { ticker, side, ...(extra.isin ? { instrument: { ticker, isin: extra.isin } } : {}) },
  fill: {
    filledAt, quantity: side === "SELL" ? -quantity : quantity, ...(extra.type ? { type: extra.type } : {}),
    ...(value === undefined ? {} : { walletImpact: { netValue: side === "SELL" ? value : -value, ...(extra.realised === undefined ? {} : { realisedProfitLoss: extra.realised }) } }),
  },
});
// The 2025/26 UK tax year, read well after its last 30-day buys could still come in.
const year = { from: new Date("2025-04-05T23:00:00Z"), to: new Date("2026-04-05T22:59:59.999Z"), now: new Date("2026-06-01T00:00:00Z") };
const match = (orders: HistoryOrderItem[], extra: Partial<Parameters<typeof ukShareMatching>[0]> = {}) => ukShareMatching({ ...year, currency: "GBP", complete: true, orders, ...extra });

describe("UK share matching", () => {
  it("counts the shares before a split in today's units, at the same cost, and matches across it", () => {
    const result = match([
      fill("NVDA", "BUY", 100, 1150, "2025-06-20T14:00:00Z"),
      fill("NVDA", "BUY", 200, 0, "2025-06-10T08:00:00Z", { type: "STOCK_SPLIT" }),
      fill("NVDA", "SELL", 20, 0, "2025-06-10T08:00:00Z", { type: "STOCK_SPLIT" }),
      // Sold before the split, bought back after it within 30 days: 10 then are 100 now.
      fill("NVDA", "SELL", 10, 1200, "2025-06-01T14:00:00Z", { realised: 200 }),
      fill("NVDA", "BUY", 30, 3000, "2025-01-10T10:00:00Z"),
    ], { holdings: [{ ticker: "NVDA", quantity: 300 }] });
    expect(result.byTicker).toEqual([{ ticker: "NVDA", disposals: 1, quantity: 100, proceeds: 1200, cost: 1150, gain: 50, sameDay: 0, thirtyDay: 100, pool: 0, unmatched: 0, realizedProfitLoss: 200, splits: [{ on: "2025-06-10", ratio: 10 }] }]);
    expect(result.complete).toBe(true);
    expect(result.notes.join(" ")).toMatch(/1 instrument\(s\) had a split or consolidation/);
  });

  it("matches a split whose ratio cannot be told as before, and says so", () => {
    const result = match([
      fill("Z", "SELL", 5, 60, "2025-07-01T14:00:00Z"),
      fill("Z", "BUY", 30, 0, "2025-06-10T08:00:00Z", { type: "STOCK_SPLIT" }),
    ]);
    expect(result.byTicker[0]).toMatchObject({ notTrades: 1 });
    expect(result.byTicker[0]!.splits).toBeUndefined();
    expect(result.complete).toBe(false);
  });

  it("matches a sale with the same day's buys, then the next 30 days', then the pool at its average cost", () => {
    const result = match([
      fill("VOD_EQ", "BUY", 100, 1000, "2025-01-10T10:00:00Z"),
      fill("VOD_EQ", "BUY", 50, 600, "2025-05-01T10:00:00Z"),
      fill("VOD_EQ", "SELL", 60, 900, "2025-06-01T09:00:00Z", { realised: 200 }),
      fill("VOD_EQ", "BUY", 10, 140, "2025-06-01T14:00:00Z"),
      fill("VOD_EQ", "BUY", 20, 260, "2025-06-20T10:00:00Z"),
      // Bought 31 days after: not matched, it joins the pool.
      fill("VOD_EQ", "BUY", 5, 70, "2025-07-02T10:00:00Z"),
    ]);
    // Same day 10 for 140, 30 days 20 for 260, and 30 from a pool of 150 that cost 1,600: 320.
    expect(result.byTicker).toEqual([{ ticker: "VOD_EQ", disposals: 1, quantity: 60, proceeds: 900, cost: 720, gain: 180, sameDay: 10, thirtyDay: 20, pool: 30, unmatched: 0, realizedProfitLoss: 200 }]);
    expect(result).toMatchObject({ rule: "uk", complete: true, gains: 180, losses: 0, net: 180, realizedProfitLoss: 200 });
    expect(result.provisional).toBeUndefined();
  });

  it("counts days in UK time: a sale late in the London evening and a buy the next UTC morning are one day", () => {
    const result = match([
      fill("A", "BUY", 10, 100, "2025-05-01T10:00:00Z"),
      fill("A", "BUY", 5, 40, "2025-05-25T10:00:00Z"),
      // 23:30 UTC on 1 June is 00:30 on 2 June in London, the day of the next buy.
      fill("A", "SELL", 5, 75, "2025-06-01T23:30:00Z"),
      fill("A", "BUY", 5, 90, "2025-06-02T08:00:00Z"),
    ]);
    expect(result.byTicker[0]).toMatchObject({ sameDay: 5, thirtyDay: 0, pool: 0, cost: 90, gain: -15 });
  });

  it("matches the same day before an earlier sale's 30 days, and one day's sales and buys as one", () => {
    const sameDayFirst = match([
      fill("A", "BUY", 20, 200, "2025-05-01T10:00:00Z"),
      fill("A", "SELL", 10, 150, "2025-06-01T10:00:00Z"),
      fill("A", "BUY", 10, 120, "2025-06-05T10:00:00Z"),
      fill("A", "SELL", 10, 130, "2025-06-05T15:00:00Z"),
    ]);
    expect(sameDayFirst.byTicker[0]).toMatchObject({ sameDay: 10, thirtyDay: 0, pool: 10, cost: 220, gain: 60 });
    const oneDay = match([
      fill("A", "BUY", 10, 100, "2025-05-01T10:00:00Z"),
      fill("A", "SELL", 5, 60, "2025-06-01T09:00:00Z"),
      fill("A", "SELL", 5, 70, "2025-06-01T10:00:00Z"),
      fill("A", "BUY", 4, 48, "2025-06-01T11:00:00Z"),
      fill("A", "BUY", 4, 52, "2025-06-01T12:00:00Z"),
    ]);
    expect(oneDay.byTicker[0]).toMatchObject({ disposals: 2, sameDay: 8, pool: 2, proceeds: 130, cost: 120, gain: 10 });
  });

  it("gives the 30-day buys to the earlier sale, leaves them out of the pool for a sale in between, and ends the 30 days at UK midnight", () => {
    const between = match([
      fill("A", "BUY", 100, 1000, "2025-05-01T10:00:00Z"),
      fill("A", "SELL", 50, 1000, "2025-06-01T10:00:00Z"),
      fill("A", "SELL", 20, 400, "2025-06-10T10:00:00Z"),
      fill("A", "BUY", 50, 750, "2025-06-20T10:00:00Z"),
    ]);
    expect(between.byTicker[0]).toMatchObject({ thirtyDay: 50, pool: 20, cost: 950, gain: 450 });
    const boundary = match([
      fill("A", "BUY", 10, 100, "2025-05-01T10:00:00Z"),
      fill("A", "SELL", 10, 200, "2025-06-01T10:00:00Z"),
      // 23:30 on 1 July in London is day 30; 00:30 on 2 July is day 31, for the pool.
      fill("A", "BUY", 3, 60, "2025-07-01T22:30:00Z"),
      fill("A", "BUY", 3, 60, "2025-07-01T23:30:00Z"),
    ]);
    expect(boundary.byTicker[0]).toMatchObject({ thirtyDay: 3, pool: 7, cost: 130, gain: 70 });
  });

  it("keeps a buy matched with last year's sale out of this year's pool, and matches a sale on 5 April with buys after the year", () => {
    const lastYear = match([
      fill("A", "BUY", 10, 100, "2025-01-01T10:00:00Z"),
      fill("A", "SELL", 10, 150, "2025-04-05T10:00:00Z"),
      fill("A", "BUY", 10, 120, "2025-04-20T10:00:00Z"),
      fill("A", "SELL", 10, 130, "2025-06-01T10:00:00Z"),
    ]);
    expect(lastYear.byTicker[0]).toMatchObject({ quantity: 10, pool: 10, cost: 100, gain: 30 });
    const orders = [
      fill("A", "BUY", 10, 100, "2025-05-01T10:00:00Z"),
      fill("A", "SELL", 10, 110, "2026-04-05T12:00:00Z"),
      fill("A", "BUY", 10, 100, "2026-04-20T10:00:00Z"),
    ];
    expect(match(orders).byTicker[0]).toMatchObject({ thirtyDay: 10, cost: 100, gain: 10 });
    // Read before those 30 days are past, it can still change.
    const early = match(orders, { now: new Date("2026-04-21T00:00:00Z") });
    expect(early.provisional).toBe(true);
    expect(early.notes.join(" ")).toMatch(/can still change/);
  });

  it("keeps gains and losses apart per disposal, not per instrument", () => {
    const result = match([
      fill("A", "BUY", 10, 100, "2025-05-01T10:00:00Z"),
      fill("A", "SELL", 5, 100, "2025-06-01T10:00:00Z"),
      fill("A", "SELL", 5, 20, "2025-07-01T10:00:00Z"),
    ]);
    expect(result).toMatchObject({ gains: 50, losses: -30, net: 20 });
    expect(result.byTicker[0]).toMatchObject({ gain: 20 });
  });

  it("matches one ISIN under two tickers as one pool, and gives quantities to eight places", () => {
    const result = match([
      fill("VUSAl_EQ", "BUY", 0.1, 10, "2025-05-01T10:00:00Z", { isin: "IE00B3XXRP09" }),
      fill("VUSA_EQ", "BUY", 0.2, 20, "2025-05-02T10:00:00Z", { isin: "IE00B3XXRP09" }),
      fill("VUSAl_EQ", "SELL", 0.3, 36, "2025-06-01T10:00:00Z", { isin: "IE00B3XXRP09" }),
    ]);
    expect(result.byTicker).toHaveLength(1);
    expect(result.byTicker[0]).toMatchObject({ quantity: 0.3, pool: 0.3, cost: 30, gain: 6 });
  });

  it("checks what the fills add up to against the shares held, and flags fills that were not trades", () => {
    const orders = [
      fill("A", "BUY", 10, 100, "2025-05-01T10:00:00Z"),
      fill("A", "SELL", 4, 60, "2025-06-01T10:00:00Z"),
    ];
    expect(match(orders, { holdings: [{ ticker: "A", quantity: 6 }] }).complete).toBe(true);
    // A holding that gives the ISIN the fills leave out is the same instrument.
    expect(match(orders, { holdings: [{ ticker: "A", isin: "GB0000000001", quantity: 6 }] }).complete).toBe(true);
    // 10 more held than the fills add up to: transferred in, and the sale may have been of those.
    const off = match(orders, { holdings: [{ ticker: "A", quantity: 16 }] });
    expect(off.complete).toBe(false);
    expect(off.byTicker[0]).toMatchObject({ reconciliation: { held: 16, fills: 6 } });
    expect(off.notes.join(" ")).toMatch(/do not add up to the shares held now/);
    // A distribution of free shares joins the pool at no cost: counted by its rule, not matched as a purchase.
    const distributed = match([...orders, fill("A", "BUY", 6, 0, "2025-07-01T10:00:00Z", { type: "STOCK_DISTRIBUTION" })], { holdings: [{ ticker: "A", quantity: 12 }] });
    expect(distributed.complete).toBe(true);
    expect(distributed.byTicker[0]).toMatchObject({ quantity: 4, pool: 4, cost: 40, gain: 20, corporateActions: [{ on: "2025-07-01", type: "STOCK_DISTRIBUTION", rule: "free", quantity: 6, cost: 0 }] });
    expect(distributed.byTicker[0]!.notTrades).toBeUndefined();
    expect(distributed.byTicker[0]!.reconciliation).toBeUndefined();
    // A kind no rule fits is matched as a purchase, as before, and marks its instrument.
    const rights = match([...orders, fill("A", "BUY", 6, 30, "2025-07-01T10:00:00Z", { type: "EQUITY_RIGHTS" })], { holdings: [{ ticker: "A", quantity: 12 }] });
    expect(rights.complete).toBe(false);
    expect(rights.byTicker[0]).toMatchObject({ notTrades: 1, incomplete: true, corporateActions: [{ type: "EQUITY_RIGHTS", rule: "undecided", problem: "type" }] });
    // A split of the same shares is the same holding in other units: 4 sold then are 8 now.
    const split = match([...orders, fill("A", "BUY", 6, 0, "2025-07-01T10:00:00Z", { type: "STOCK_SPLIT" })], { holdings: [{ ticker: "A", quantity: 12 }] });
    expect(split.complete).toBe(true);
    expect(split.byTicker[0]).toMatchObject({ quantity: 8, pool: 8, cost: 40, gain: 20, splits: [{ on: "2025-07-01", ratio: 2 }] });
  });

  it("leaves out sales outside the year, and says what it could not match or value", () => {
    const result = match([
      fill("OLD", "BUY", 10, 100, "2024-05-01T10:00:00Z"),
      fill("OLD", "SELL", 10, 150, "2025-03-01T10:00:00Z"),
      fill("GONE", "SELL", 4, 40, "2025-06-01T10:00:00Z"),
      fill("FREE", "BUY", 2, undefined, "2025-04-20T10:00:00Z"),
      fill("FREE", "SELL", 2, 30, "2025-06-01T10:00:00Z"),
    ], { currency: "EUR", complete: false });
    expect(result.byTicker.map((row) => row.ticker).sort()).toEqual(["FREE", "GONE"]);
    expect(result.byTicker.find((row) => row.ticker === "GONE")).toMatchObject({ unmatched: 4, proceeds: 0, cost: 0, gain: 0 });
    expect(result.byTicker.find((row) => row.ticker === "FREE")).toMatchObject({ pool: 2, gain: 0, unvalued: true });
    expect(result.complete).toBe(false);
    expect(result.notes.join(" ")).toMatch(/in EUR, not GBP.*could not be matched.*no account-currency value.*not read back to the first purchase/);
  });
});

/** A corporate action's fill: no price or value unless given, in an account in GBP. */
const action = (ticker: string, quantity: number, filledAt: string, type: string, extra: { price?: number; value?: number; currency?: string } = {}): HistoryOrderItem => ({
  order: { ticker, side: quantity < 0 ? "SELL" : "BUY", currency: extra.currency ?? "GBP" },
  fill: { filledAt, quantity, type, price: extra.price ?? 0, walletImpact: { currency: "GBP", netValue: extra.value ?? 0 } },
});

describe("UK share matching of corporate actions", () => {
  it("adds free shares to the pool at no cost, never as a purchase the 30-day rule matches", () => {
    const result = match([
      fill("A", "BUY", 10, 100, "2025-05-01T10:00:00Z"),
      fill("A", "SELL", 4, 60, "2025-06-01T10:00:00Z"),
      // A stock dividend 9 days after the sale: free shares, not bought, so not matched with it.
      action("A", 1, "2025-06-10T08:00:00Z", "STOCK_DIVIDENDS"),
      action("A", 3, "2025-07-01T08:00:00Z", "CUSTOM_STOCK_DISTRIBUTION"),
      fill("A", "SELL", 5, 70, "2025-08-01T10:00:00Z"),
    ], { holdings: [{ ticker: "A", quantity: 5 }] });
    // 4 from a pool of 10 that cost 100; then 5 from the 10 left (6 + 1 + 3), which cost 60: 30.
    expect(result.byTicker[0]).toMatchObject({ quantity: 9, thirtyDay: 0, pool: 9, cost: 70, gain: 60 });
    expect(result.byTicker[0]!.corporateActions).toEqual([
      { on: "2025-06-10", type: "STOCK_DIVIDENDS", rule: "free", quantity: 1, cost: 0 },
      { on: "2025-07-01", type: "CUSTOM_STOCK_DISTRIBUTION", rule: "free", quantity: 3, cost: 0 },
    ]);
    expect(result.complete).toBe(true);
    expect(result.notes.join(" ")).toMatch(/1 instrument\(s\) had other corporate actions .*free shares .* join the pool at no cost/);
  });

  it("marks free shares of an instrument not held before, as they may be a demerger's", () => {
    const result = match([
      action("NEW", 5, "2025-05-01T08:00:00Z", "STOCK_DISTRIBUTION"),
      fill("NEW", "SELL", 5, 50, "2025-06-01T10:00:00Z"),
      fill("B", "BUY", 10, 100, "2025-05-01T10:00:00Z"),
      fill("B", "SELL", 5, 60, "2025-06-01T10:00:00Z"),
    ]);
    expect(result.byTicker.find((row) => row.ticker === "NEW")).toMatchObject({ gain: 50, incomplete: true, corporateActions: [{ rule: "free", problem: "notHeld" }] });
    expect(result.byTicker.find((row) => row.ticker === "B")!.incomplete).toBeUndefined();
    expect(result.complete).toBe(false);
    expect(result.incompleteBecause).toBeUndefined();
  });

  it("buys scrip dividend shares for the dividend given up, and matches them as purchases", () => {
    const result = match([
      fill("S", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
      fill("S", "SELL", 5, 75, "2025-06-01T10:00:00Z"),
      // 1 share in place of a 12-pound dividend, 9 days after the sale: the 30-day rule matches it first.
      action("S", 1, "2025-06-10T08:00:00Z", "SCRIP_STOCK_DIVIDENDS", { price: 12 }),
    ], { holdings: [{ ticker: "S", quantity: 6 }] });
    // 1 at 12, then 4 from the pool of 10 that cost 100: 52.
    expect(result.byTicker[0]).toMatchObject({ thirtyDay: 1, pool: 4, cost: 52, gain: 23, corporateActions: [{ type: "SCRIP_STOCK_DIVIDENDS", rule: "scrip", quantity: 1, cost: 12 }] });
    expect(result.complete).toBe(true);
    // Its netValue when given; in another currency without one, the dividend is not known.
    const valued = match([fill("S", "BUY", 10, 100, "2025-01-10T10:00:00Z"), action("S", 1, "2025-03-10T08:00:00Z", "SCRIP_STOCK_DIVIDENDS", { value: 11 }), fill("S", "SELL", 11, 132, "2025-06-01T10:00:00Z")]);
    expect(valued.byTicker[0]).toMatchObject({ cost: 111, gain: 21 });
    const unknown = match([fill("S", "BUY", 10, 100, "2025-01-10T10:00:00Z"), action("S", 1, "2025-03-10T08:00:00Z", "SCRIP_STOCK_DIVIDENDS", { price: 15, currency: "USD" }), fill("S", "SELL", 11, 132, "2025-06-01T10:00:00Z")]);
    expect(unknown.byTicker[0]).toMatchObject({ unvalued: true, incomplete: true, corporateActions: [{ rule: "scrip", problem: "cost" }] });
  });

  const spinOff = [
    fill("PAR", "BUY", 100, 1000, "2025-01-10T10:00:00Z"),
    // The parent's shares closed and reopened, and the new line's opened, on one day.
    action("PAR", -100, "2025-06-02T07:00:00Z", "SPIN_OFF"),
    action("PAR", 100, "2025-06-02T07:00:00Z", "SPIN_OFF"),
    action("KID", 25, "2025-06-02T07:00:00Z", "SPIN_OFF"),
    fill("KID", "SELL", 25, 300, "2025-08-01T10:00:00Z"),
    fill("PAR", "SELL", 50, 500, "2025-08-01T10:00:00Z"),
    fill("Q", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
    fill("Q", "SELL", 10, 120, "2025-08-01T10:00:00Z"),
  ];
  const holdings = [{ ticker: "PAR", quantity: 50 }, { ticker: "KID", quantity: 0 }, { ticker: "Q", quantity: 0 }];

  it("splits a spin-off's cost between the parent and the new line by their first-day values", () => {
    // First closes: 100 parent shares at 8 and 25 new ones at 8, so the new line has a fifth of the value.
    const closeOn = (ticker: string, day: string) => (day >= "2025-06-02" ? { close: 8, currency: ticker === "Q" ? "GBX" : "GBP" } : undefined);
    const result = match(spinOff, { holdings, closeOn });
    const kid = result.byTicker.find((row) => row.ticker === "KID")!;
    const parent = result.byTicker.find((row) => row.ticker === "PAR")!;
    // The new line costs a fifth of 1,000; the parent's 50 sold cost half of the 800 left.
    expect(kid).toMatchObject({ pool: 25, cost: 200, gain: 100, corporateActions: [{ type: "SPIN_OFF", rule: "spinOff", role: "child", quantity: 25, cost: 200, costShare: 0.2, counterparts: ["PAR"] }] });
    expect(parent).toMatchObject({ pool: 50, cost: 400, gain: 100, corporateActions: [{ rule: "spinOff", role: "parent", quantity: 0, cost: -200, costShare: 0.2, counterparts: ["KID"] }] });
    expect(result.complete).toBe(true);
    expect(result.byTicker.every((row) => !row.incomplete)).toBe(true);
  });

  it("marks only the spin-off's instruments when its cost cannot be split", () => {
    const result = match(spinOff, { holdings });
    expect(result.byTicker.find((row) => row.ticker === "KID")).toMatchObject({ unvalued: true, incomplete: true, corporateActions: [{ role: "child", problem: "closes" }] });
    expect(result.byTicker.find((row) => row.ticker === "PAR")).toMatchObject({ cost: 500, incomplete: true, corporateActions: [{ role: "parent", problem: "closes" }] });
    // The rest stands: no instrument besides them is marked, and nothing marks the whole result.
    expect(result.byTicker.find((row) => row.ticker === "Q")!.incomplete).toBeUndefined();
    expect(result.complete).toBe(false);
    expect(result.incompleteBecause).toBeUndefined();
    expect(result.notes.join(" ")).toMatch(/2 instrument\(s\) are marked incomplete \((KID, PAR|PAR, KID)\).*The other 1 are complete\./);
    // A new line with no parent listed has no cost to take.
    const orphan = match(spinOff.filter((item) => item.order?.ticker !== "PAR"), { closeOn: () => ({ close: 8 }) });
    expect(orphan.byTicker.find((row) => row.ticker === "KID")).toMatchObject({ incomplete: true, corporateActions: [{ role: "child", problem: "parent" }] });
  });

  it("carries the cost of shares given in a share exchange to the shares received, with no disposal", () => {
    const result = match([
      fill("OLD", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
      action("OLD", -10, "2025-07-01T07:00:00Z", "STOCK_ACQUISITION"),
      action("NEW", 20, "2025-07-01T07:00:00Z", "STOCK_ACQUISITION"),
      fill("NEW", "SELL", 20, 150, "2025-08-01T10:00:00Z"),
    ], { holdings: [{ ticker: "NEW", quantity: 0 }, { ticker: "OLD", quantity: 0 }] });
    // The old shares were not sold: only the new line has a disposal, at their cost.
    expect(result.byTicker).toEqual([expect.objectContaining({ ticker: "NEW", disposals: 1, pool: 20, cost: 100, gain: 50, corporateActions: [{ on: "2025-07-01", type: "STOCK_ACQUISITION", rule: "exchange", role: "to", quantity: 20, cost: 100, counterparts: ["OLD"] }] })]);
    expect(result.complete).toBe(true);
  });

  it("takes a transfer out at the pool's average cost, and marks a transfer in as of unknown cost", () => {
    const out = match([
      fill("T", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
      action("T", -4, "2025-05-01T08:00:00Z", "FOP"),
      fill("T", "SELL", 6, 90, "2025-06-01T10:00:00Z"),
    ], { holdings: [{ ticker: "T", quantity: 0 }] });
    expect(out.byTicker[0]).toMatchObject({ disposals: 1, quantity: 6, cost: 60, gain: 30, corporateActions: [{ type: "FOP", rule: "transfer", role: "out", quantity: -4, cost: -40 }] });
    expect(out.complete).toBe(true);
    const into = match([
      fill("T", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
      action("T", 5, "2025-05-01T08:00:00Z", "FOP", { price: 20 }),
      fill("T", "SELL", 6, 90, "2025-06-01T10:00:00Z"),
      fill("U", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
      fill("U", "SELL", 5, 60, "2025-06-01T10:00:00Z"),
      // After the year's last sale of V, a transfer in does not touch its matching: listed, not marked.
      fill("V", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
      fill("V", "SELL", 5, 60, "2025-06-01T10:00:00Z"),
      action("V", 2, "2025-07-01T08:00:00Z", "FOP"),
    ]);
    expect(into.byTicker.find((row) => row.ticker === "T")).toMatchObject({ unvalued: true, incomplete: true, corporateActions: [{ rule: "transfer", role: "in", quantity: 5, problem: "cost" }] });
    expect(into.byTicker.find((row) => row.ticker === "U")!.incomplete).toBeUndefined();
    const later = into.byTicker.find((row) => row.ticker === "V")!;
    expect(later.corporateActions).toEqual([{ on: "2025-07-01", type: "FOP", rule: "transfer", role: "in", quantity: 2, problem: "cost" }]);
    expect(later.incomplete).toBeUndefined();
    expect(into.incompleteBecause).toBeUndefined();
  });

  it("gives a spin-off's new line no silent cost of nothing when the parent's pool is empty or short", () => {
    const closeOn = () => ({ close: 8, currency: "GBP" });
    // The parent's 100 shares were bought before the history read: its pool is empty when the spin-off comes.
    const empty = match(spinOff.filter((item) => !(item.order?.ticker === "PAR" && item.fill?.type === undefined && (item.fill?.quantity ?? 0) > 0)), { closeOn });
    const kid = empty.byTicker.find((row) => row.ticker === "KID")!;
    expect(kid).toMatchObject({ unvalued: true, incomplete: true, corporateActions: [{ role: "child", problem: "cost" }] });
    expect(empty.byTicker.find((row) => row.ticker === "PAR")).toMatchObject({ incomplete: true, corporateActions: [{ role: "parent", problem: "notHeld" }] });
    // 60 of the parent's 100 shares in the pool: the new line's cost is not known, and the parent's sales are marked.
    const short = match(spinOff.map((item) => (item.order?.ticker === "PAR" && item.fill?.type === undefined && (item.fill?.quantity ?? 0) > 0 ? fill("PAR", "BUY", 60, 600, "2025-01-10T10:00:00Z") : item)), { closeOn });
    expect(short.byTicker.find((row) => row.ticker === "KID")).toMatchObject({ unvalued: true, incomplete: true, corporateActions: [{ problem: "cost" }] });
    const parent = short.byTicker.find((row) => row.ticker === "PAR")!;
    expect(parent).toMatchObject({ incomplete: true, corporateActions: [{ role: "parent", problem: "notHeld" }] });
    expect(parent.unvalued).toBeUndefined();
  });

  it("moves a spin-off's cost before the same day's sales of the parent", () => {
    const closeOn = (_ticker: string, day: string) => (day >= "2025-06-02" ? { close: 8, currency: "GBP" } : undefined);
    const result = match([
      ...spinOff.filter((item) => item.fill?.filledAt !== "2025-08-01T10:00:00Z"),
      // Sold on the spin-off's day: the shares sold are the parent's after it, at four fifths of their cost.
      fill("PAR", "SELL", 50, 500, "2025-06-02T14:00:00Z"),
    ], { holdings: [{ ticker: "PAR", quantity: 50 }, { ticker: "KID", quantity: 25 }, { ticker: "Q", quantity: 10 }], closeOn });
    expect(result.byTicker.find((row) => row.ticker === "PAR")).toMatchObject({ pool: 50, cost: 400, gain: 100 });
    expect(result.byTicker.find((row) => row.ticker === "PAR")!.incomplete).toBeUndefined();
  });

  it("marks only the sales a transfer in of unknown cost reaches: not after it is taken back, nor once its pool emptied", () => {
    // Transferred in, then taken back by a correction: the pool is as it was, and the sale after it is valued.
    const reversed = match([
      fill("T", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
      action("T", 5, "2025-05-01T08:00:00Z", "FOP"),
      action("T", -5, "2025-05-03T08:00:00Z", "FOP_CORRECTION"),
      fill("T", "SELL", 6, 90, "2025-06-01T10:00:00Z"),
    ], { holdings: [{ ticker: "T", quantity: 4 }] });
    const row = reversed.byTicker[0]!;
    expect(row).toMatchObject({ pool: 6, cost: 60, gain: 30 });
    expect(row.unvalued).toBeUndefined();
    expect(row.incomplete).toBeUndefined();
    expect(row.corporateActions).toEqual([
      { on: "2025-05-01", type: "FOP", rule: "transfer", role: "in", quantity: 5, problem: "cost" },
      { on: "2025-05-03", type: "FOP_CORRECTION", rule: "transfer", role: "out", quantity: -5, cost: 0 },
    ]);
    // An old transfer in whose pool was sold out and bought again: the year's sale is from the new pool.
    const old = match([
      action("W", 5, "2024-03-01T08:00:00Z", "FOP"),
      fill("W", "SELL", 5, 60, "2024-05-01T10:00:00Z"),
      fill("W", "BUY", 10, 100, "2025-01-10T10:00:00Z"),
      fill("W", "SELL", 4, 60, "2025-06-01T10:00:00Z"),
    ], { holdings: [{ ticker: "W", quantity: 6 }] });
    expect(old.byTicker[0]).toMatchObject({ pool: 4, cost: 40, gain: 20 });
    expect(old.byTicker[0]!.incomplete).toBeUndefined();
    expect(old.complete).toBe(true);
    // Still in the pool when the year's sale comes, it leaves that sale's gain out.
    const still = match([action("W", 5, "2024-03-01T08:00:00Z", "FOP"), fill("W", "BUY", 10, 100, "2025-01-10T10:00:00Z"), fill("W", "SELL", 4, 60, "2025-06-01T10:00:00Z")], { holdings: [{ ticker: "W", quantity: 11 }] });
    expect(still.byTicker[0]).toMatchObject({ unvalued: true, incomplete: true });
  });

  it("marks the whole result only for history not read to its start or fills naming no instrument", () => {
    const result = match([fill("A", "BUY", 10, 100, "2025-05-01T10:00:00Z"), fill("A", "SELL", 4, 60, "2025-06-01T10:00:00Z"), { fill: { filledAt: "2025-06-01T10:00:00Z", quantity: 1 } }], { complete: false });
    expect(result.incompleteBecause).toEqual(["history", "unnamed"]);
    expect(result.complete).toBe(false);
  });
});
