import { describe, expect, it } from "vitest";
import { fillTotals } from "./history.js";

describe("fillTotals", () => {
  it("counts trades by side or sign, leaves corporate actions out of buys and sells, and rounds to cents", () => {
    const totals = fillTotals([
      { side: "BUY", quantity: 2, netValue: -100.004, initiatedFrom: "IOS", accountCurrency: "GBP", costs: 0.5 },
      { side: "sell", quantity: 1, netValue: 60, realisedProfitLoss: 10.006, initiatedFrom: "API" },
      { quantity: -1, netValue: 30, initiatedFrom: "WEB" },
      // A split took shares away and added more: neither a sale nor a buy, and no source.
      { side: "SELL", quantity: -3, fillType: "STOCK_SPLIT", netValue: 0, initiatedFrom: "SYSTEM" },
      { side: "BUY", quantity: 6, fillType: "STOCK_SPLIT", netValue: 0, initiatedFrom: "SYSTEM" },
    ]);
    expect(totals).toEqual({ buys: 1, sells: 2, bought: 100, sold: 90, realised: 10.01, costs: 0.5, currency: "GBP", bySource: { app: 1, api: 1, web: 1 } });
  });

  it("is all zero over no fills", () => {
    expect(fillTotals([])).toEqual({ buys: 0, sells: 0, bought: 0, sold: 0, realised: 0, costs: 0 });
  });
});
