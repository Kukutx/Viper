import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CashHistory, TaxYearSummary, TradeHistory, UkMatching } from "../../shared/history";
import { createTranslator } from "../i18n";
import { cashSigned, cashTypeLabel, CashHistoryView, TaxYearView, taxRuleOf, TradeHistoryView } from "./HistoryView";

const noop = () => {};
const trades: TradeHistory = {
  kind: "trade_history", environment: "demo", period: { from: "2026-01-01T00:00:00.000Z", to: "2026-10-30T12:00:00.000Z" }, truncated: false, timestamp: "2026-10-30T12:00:00Z",
  count: 3, limit: 200, totals: { buys: 2, sells: 1, bought: 536.4, sold: 410.5, realised: 52.25, costs: 0.92, currency: "EUR" },
  fills: [
    { orderId: "3", ticker: "AAPL_US_EQ", name: "Apple", side: "SELL", type: "LIMIT", filledAt: "2026-10-29T15:00:00Z", quantity: -2, price: 230, priceCurrency: "USD", netValue: 410.5, accountCurrency: "EUR", realisedProfitLoss: 52.25, costs: 0.62 },
    { orderId: "2", ticker: "AAPL_US_EQ", name: "Apple", side: "BUY", type: "MARKET", filledAt: "2026-10-29T14:00:00Z", quantity: 1, price: 228, priceCurrency: "USD", netValue: -196.4, accountCurrency: "EUR", costs: 0.3 },
    { orderId: "1", ticker: "VUSAl_EQ", name: "Vanguard S&P 500", side: "BUY", type: "MARKET", filledAt: "2026-09-01T09:00:00Z", quantity: 3, price: 98, priceCurrency: "GBP", netValue: -340, accountCurrency: "EUR", costs: 0 },
  ],
  unfilled: [{ orderId: "9", ticker: "MSFT_US_EQ", side: "BUY", type: "LIMIT", status: "CANCELLED", createdAt: "2026-08-01T10:00:00Z", quantity: 1, limitPrice: 300, priceCurrency: "USD" }],
};

describe("the trade history page", () => {
  const render = (locale: "en" | "zh-CN" = "en") => renderToStaticMarkup(createElement(TradeHistoryView, {
    data: { ...trades, journal: [{ id: "j", environment: "demo", ticker: "AAPL_US_EQ", orderId: "3", thesis: "Took profit at resistance", createdAt: "2026-10-29T15:00:00Z" }] },
    locale, t: createTranslator(locale), period: "ytd", busy: false, onPeriod: noop, onKind: noop, onOpen: noop,
  }));

  it("adds up the realised result, the money bought and sold and the costs, and lists the fills a day at a time", () => {
    const html = render();
    expect(html).toContain("+€52.25");
    expect(html).toContain("3 fills");
    expect(html).toContain("2 buys, 1 sells");
    expect(html).toContain("€536.40");
    expect(html).toContain("€410.50");
    expect(html).toContain("€0.92");
    // Two days, newest first, each with its own heading.
    expect(html.match(/historyDayTitle/g)).toHaveLength(2);
    expect(html.indexOf("Oct 29")).toBeLessThan(html.indexOf("Sep 1"));
    // The note on the sale, and the order that never filled in its own section.
    expect(html).toContain("Took profit at resistance");
    expect(html).toContain("Orders that did not fill");
    expect(html).toContain("Cancelled");
  });

  it("shows the totals of the whole window when only the newest fills are listed, and says what the host limited it to", () => {
    const html = renderToStaticMarkup(createElement(TradeHistoryView, {
      data: { ...trades, fills: trades.fills.slice(0, 1), count: 40, totals: { ...trades.totals, buys: 30, sells: 10, realised: 1234.5 }, filter: { ticker: "AAPL_US_EQ" } },
      locale: "en", t: createTranslator("en"), period: null, busy: false, onPeriod: noop, onKind: noop, onClearFilter: noop,
    }));
    expect(html).toContain("+€1,234.50");
    expect(html).toContain("40 fills");
    expect(html).toContain("The newest 1 of 40 are listed; the totals cover all of them.");
    // The host's window is none of the switch's periods: none is checked, and the window shows with the instrument.
    expect(html).not.toContain('aria-checked="true" aria-label="Year to date"');
    expect(html).toMatch(/Only <strong>Apple · Jan 1, 2026 to Oct 30, 2026<\/strong>/);
    expect(html).toContain(">Show all</button>");
  });

  it("reads in Chinese", () => {
    const html = render("zh-CN");
    expect(html).toContain("成交记录");
    expect(html).toContain("买入 2 笔，卖出 1 笔");
  });
});

describe("an empty history", () => {
  const empty: TradeHistory = { ...trades, count: 0, fills: [], unfilled: [], totals: { ...trades.totals, buys: 0, sells: 0, bought: 0, sold: 0, realised: 0, costs: 0 } };
  const render = (period: "ytd" | "all" | null) => renderToStaticMarkup(createElement(TradeHistoryView, { data: empty, locale: "en", t: createTranslator("en"), period, busy: false, onPeriod: noop, onKind: noop }));

  it("offers all time where a shorter period has no fills, and nothing more once it is all time", () => {
    expect(render("ytd")).toContain('No fills in this period.</span><button type="button" class="linkButton">Show all time</button>');
    expect(render("all")).not.toContain("Show all time");
    // A window the host chose (no preset) has its own way back, the note above the list.
    expect(render(null)).not.toContain("Show all time");
  });
});

describe("the cash history page", () => {
  const cash: CashHistory = {
    kind: "cash_history", environment: "demo", period: { to: "2026-10-30T12:00:00Z" }, count: 4, currency: "EUR", truncated: false, timestamp: "2026-10-30T12:00:00Z",
    totals: { DEPOSIT: 1000, WITHDRAW: -200, DIVIDEND: 4.2, INTEREST: 1.84 },
    items: [
      { date: "2026-10-28T23:00:00Z", type: "INTEREST", amount: 1.84, currency: "EUR" },
      { date: "2026-10-15", type: "DIVIDEND", amount: 4.2, currency: "EUR", ticker: "AAPL_US_EQ", name: "Apple", quantity: 12, grossPerShare: 0.26, perShareCurrency: "USD" },
      { date: "2026-10-02T09:00:00Z", type: "WITHDRAW", amount: -200, currency: "EUR" },
    ],
  };

  it("totals each kind of movement, offers each as a filter, and says when only the newest are listed", () => {
    const html = renderToStaticMarkup(createElement(CashHistoryView, { data: cash, locale: "en", t: createTranslator("en"), period: "all", busy: false, onPeriod: noop, onKind: noop }));
    expect(html).toContain("+€806.04");
    expect(html).toContain("+€800.00");
    for (const label of ["All", "Deposits", "Withdrawals", "Dividends", "Interest"]) expect(html).toContain(`>${label}</button>`);
    expect(html).toContain("Apple");
    expect(html).toContain("-€200.00");
    expect(html).toContain(">Withdrawal</strong>");
    expect(html).toContain("The newest 3 of 4 are listed");
  });

  it("takes the direction of a withdrawal or deposit from its kind, whatever sign it is sent with", () => {
    const positive: CashHistory = { ...cash, totals: { DEPOSIT: 1000, WITHDRAW: 200 }, count: 1, items: [{ date: "2026-10-02T09:00:00Z", type: "WITHDRAW", amount: 200, currency: "EUR" }] };
    const html = renderToStaticMarkup(createElement(CashHistoryView, { data: positive, locale: "en", t: createTranslator("en"), period: "all", busy: false, onPeriod: noop, onKind: noop }));
    expect(html).toContain("+€800.00");
    expect(html).toContain("-€200.00");
    expect(html).not.toContain("+€200.00");
    expect(cashSigned("WITHDRAWAL", 50)).toBe(-50);
    expect(cashSigned("DEPOSIT", -50)).toBe(50);
    // A dividend or interest correction stays negative, as on the income and tax pages.
    expect(cashSigned("DIVIDEND", -4)).toBe(-4);
    expect(cashSigned("TRANSFER", -4)).toBe(-4);
  });

  it("names a kind it does not know as Trading 212 sends it", () => {
    const t = createTranslator("en");
    expect(cashTypeLabel("DEPOSIT", t)).toBe("Deposits");
    expect(cashTypeLabel("CARD_DEBIT", t)).toBe("Card debit");
  });
});

describe("the tax year page", () => {
  const year: TaxYearSummary = {
    kind: "tax_year", environment: "demo", accountCurrency: "GBP", year: 2025, yearStart: "04-06", timeZone: "Europe/London", firstDay: "2025-04-06", lastDay: "2026-04-05",
    period: { from: "2025-04-05T23:00:00Z", to: "2026-04-05T22:59:59Z" }, ended: true,
    disposals: { count: 3, proceeds: 5000, gains: 400, losses: 150, net: 250 },
    byTicker: [{ ticker: "AAPL_US_EQ", disposals: 2, proceeds: 3000, realizedProfitLoss: 400 }, { ticker: "TSLA_US_EQ", disposals: 1, proceeds: 2000, realizedProfitLoss: -150 }],
    income: { dividends: 80, interest: 20 }, costs: { total: 5, byType: [{ key: "STAMP_DUTY_RESERVE_TAX", amount: 5 }] }, truncated: false, notes: [], timestamp: "2026-10-30T12:00:00Z",
  };

  it("shows a UK year as 2025/26 with its days, the net gain and the gains and losses apart", () => {
    const html = renderToStaticMarkup(createElement(TaxYearView, { data: year, locale: "en", t: createTranslator("en"), busy: false, onKind: noop, onYear: noop, onRule: noop }));
    expect(html).toContain("2025/26");
    expect(html).toContain("Apr 6, 2025 to Apr 5, 2026");
    expect(html).toContain("+£250.00");
    expect(html).toContain("3 sales");
    expect(html).toContain("Stamp duty reserve tax");
    expect(html).toMatch(/aria-checked="true"[^>]*>UK \(6 Apr\)/);
    // The year has ended, so the next one can be shown; a running one cannot go further.
    expect(html).toMatch(/aria-label="Next tax year"(?![^>]*disabled)/);
    const running = renderToStaticMarkup(createElement(TaxYearView, { data: { ...year, ended: false }, locale: "en", t: createTranslator("en"), busy: false, onKind: noop, onYear: noop, onRule: noop }));
    expect(running).toContain("Still running");
    expect(running).toMatch(/aria-label="Next tax year" disabled/);
  });

  it("sets the UK matching beside Trading 212's figures, with how each instrument's shares were matched", () => {
    const ukMatching = {
      rule: "uk" as const, currency: "GBP", complete: false, gains: 180, losses: -150, net: 30, realizedProfitLoss: 250,
      byTicker: [{ ticker: "AAPL_US_EQ", disposals: 2, quantity: 60, proceeds: 900, cost: 720, gain: 180, sameDay: 10, thirtyDay: 20, pool: 30, unmatched: 0, realizedProfitLoss: 400 },
        { ticker: "TSLA_US_EQ", disposals: 1, quantity: 5, proceeds: 2000, cost: 2150, gain: -150, sameDay: 0, thirtyDay: 0, pool: 4, unmatched: 1, realizedProfitLoss: -150, reconciliation: { held: 10, fills: 4 } }],
      notes: [],
    };
    const html = renderToStaticMarkup(createElement(TaxYearView, { data: { ...year, ukMatching }, locale: "en", t: createTranslator("en"), busy: false, onKind: noop, onYear: noop, onRule: noop }));
    expect(html).toContain("UK matching (estimate)");
    expect(html).toContain("<small>10 same day · 20 within 30 days · 30 from the pool</small>");
    expect(html).toContain("<small>4 from the pool · 1 not matched</small>");
    expect(html).toContain('<small class="ukProblem">fills add up to 4, 10 held</small>');
    expect(html).toContain("Not every sale could be matched, valued and checked against the shares held");
    // Incomplete, Trading 212's figure covers sales the UK side leaves out: the two are not compared.
    expect(html).not.toContain("than Trading 212");
    const whole = renderToStaticMarkup(createElement(TaxYearView, { data: { ...year, ukMatching: { ...ukMatching, complete: true, provisional: true as const } }, locale: "en", t: createTranslator("en"), busy: false, onKind: noop, onYear: noop, onRule: noop }));
    expect(whole).toContain("The UK rules give £220.00 less gain than Trading 212");
    expect(whole).toContain("these figures can change");
    // Without it (a calendar year), nothing is added.
    expect(renderToStaticMarkup(createElement(TaxYearView, { data: year, locale: "en", t: createTranslator("en"), busy: false, onKind: noop, onYear: noop, onRule: noop }))).not.toContain("UK matching");
  });

  it("names each corporate action by its kind, leaving it out of the buys and sells", () => {
    const fills = [
      { orderId: "7", ticker: "NVDA_US_EQ", name: "NVIDIA", side: "BUY", type: "MARKET", fillType: "STOCK_DIVIDENDS", filledAt: "2026-10-20T00:00:00Z", quantity: 0.4, price: 0, priceCurrency: "USD", netValue: 0, accountCurrency: "EUR", costs: 0 },
      { orderId: "8", ticker: "AAPL_US_EQ", name: "Apple", side: "SELL", type: "MARKET", fillType: "FOP", filledAt: "2026-10-21T00:00:00Z", quantity: -3, price: 0, priceCurrency: "USD", netValue: 0, accountCurrency: "EUR", costs: 0 },
      ...trades.fills,
    ];
    const html = renderToStaticMarkup(createElement(TradeHistoryView, { data: { ...trades, fills, count: 5, totals: undefined } as unknown as TradeHistory, locale: "en", t: createTranslator("en"), period: "ytd", busy: false, onPeriod: noop, onKind: noop }));
    expect(html).toContain('<b class="orderSide action">Stock dividend</b> +0.4');
    expect(html).toContain('<b class="orderSide action">Transfer out</b> −3');
    expect(html).toContain("2 buys, 1 sells");
    const zh = renderToStaticMarkup(createElement(TradeHistoryView, { data: { ...trades, fills, count: 5 }, locale: "zh-CN", t: createTranslator("zh-CN"), period: "ytd", busy: false, onPeriod: noop, onKind: noop }));
    expect(zh).toContain('<b class="orderSide action">股票股息</b>');
    expect(zh).toContain('<b class="orderSide action">转出</b>');
  });

  it("lists each instrument's corporate actions with their rules, and marks only the instruments that cannot be trusted", () => {
    const ukMatching: UkMatching = {
      rule: "uk" as const, currency: "GBP", complete: false, gains: 230, losses: -150, net: 80, realizedProfitLoss: 250,
      byTicker: [
        { ticker: "KO_US_EQ", disposals: 1, quantity: 10, proceeds: 900, cost: 670, gain: 230, sameDay: 0, thirtyDay: 0, pool: 10, unmatched: 0, realizedProfitLoss: 200,
          corporateActions: [
            { on: "2026-07-14", type: "SCRIP_STOCK_DIVIDENDS", rule: "scrip" as const, quantity: 0.2, cost: 11.3 },
            { on: "2026-08-03", type: "SPIN_OFF", rule: "spinOff" as const, role: "parent" as const, quantity: 0, cost: -52.01, costShare: 0.178, counterparts: ["CCEP_US_EQ"] },
          ] },
        { ticker: "TSLA_US_EQ", disposals: 1, quantity: 5, proceeds: 2000, cost: 2150, gain: -150, sameDay: 0, thirtyDay: 0, pool: 5, unmatched: 0, realizedProfitLoss: 50, incomplete: true as const,
          corporateActions: [{ on: "2026-05-01", type: "FOP", rule: "transfer" as const, role: "in" as const, quantity: 3, problem: "cost" as const }] },
      ],
      notes: [],
    };
    const render = (data: UkMatching, locale: "en" | "zh-CN" = "en") =>
      renderToStaticMarkup(createElement(TaxYearView, { data: { ...year, income: { ...year.income, scripDividends: 11.3 }, ukMatching: data }, locale, t: createTranslator(locale), busy: false, onKind: noop, onYear: noop, onRule: noop }));
    const html = render(ukMatching);
    expect(html).toContain("<small>Scrip dividend on Jul 14, 2026: 0.2 shares at the £11.30 dividend given up</small>");
    expect(html).toContain("<small>Spin-off on Aug 3, 2026: 17.8% of the cost (£52.01) moved to CCEP, by first-day values</small>");
    expect(html).toContain("<small>Transfer in on May 1, 2026: 3 shares, not a purchase (cost not known)</small>");
    expect(html).toContain('<small class="ukProblem">incomplete</small>');
    expect(html.match(/class="ukProblem"/g)).toHaveLength(1);
    // One instrument's transfer does not put the whole matching in doubt: no warning, a note naming it, and the rest compared.
    expect(html).not.toContain("Not every sale could be matched");
    expect(html).toContain("Marked incomplete: TSLA.");
    expect(html).toContain("Over the instruments not marked incomplete, the UK rules give £30.00 more gain than Trading 212");
    expect(html).toContain("Scrip dividends");
    // A history not read to its start still puts all of it in doubt.
    const cut = render({ ...ukMatching, incompleteBecause: ["history"] });
    expect(cut).toContain("Not every sale could be matched");
    expect(cut).toContain("The trade history was not read to its start");
    expect(cut).not.toContain("Marked incomplete");
    expect(cut).not.toContain("than Trading 212");
    const zh = render(ukMatching, "zh-CN");
    expect(zh).toContain("2026年7月14日以股代息：0.2 股，成本为放弃的股息 £11.30");
    expect(zh).toContain("2026年5月1日转入：3 股，不算买入（成本不详）");
    expect(zh).toContain("标为不完整：TSLA。这些标的的卖出没能全部匹配、估值或与持仓核对，请在 Trading 212 的对账单里核对。其他标的不受影响。");
    // With every instrument marked, there are no others to speak of.
    const all = render({ ...ukMatching, byTicker: ukMatching.byTicker.map((row) => ({ ...row, incomplete: true as const })) });
    expect(all).toContain("Marked incomplete: KO, TSLA.");
    expect(all).not.toContain("The other instruments");
    expect(all).not.toContain("than Trading 212");
  });

  it("reads the rule back from the year's first day, and keeps a year that starts on another day as it is", () => {
    expect(taxRuleOf("04-06")).toBe("uk");
    expect(taxRuleOf("01-01")).toBe("calendar");
    expect(taxRuleOf("07-01")).toBeUndefined();
    // A year from 6 April counted in another zone than London's is not the UK's, so the UK rule can still be picked.
    expect(taxRuleOf("04-06", "Europe/London")).toBe("uk");
    expect(taxRuleOf("04-06", "UTC")).toBeUndefined();
    expect(taxRuleOf("01-01", "Europe/Berlin")).toBe("calendar");
    const fiscal = renderToStaticMarkup(createElement(TaxYearView, {
      data: { ...year, year: 2026, yearStart: "07-01", firstDay: "2026-07-01", lastDay: "2027-06-30", ended: false }, locale: "en", t: createTranslator("en"), busy: false, onKind: noop, onYear: noop, onRule: noop,
    }));
    expect(fiscal).toContain("2026/27");
    expect(fiscal).not.toMatch(/role="radio" aria-checked="true"[^>]*>(Calendar|UK)/);
  });
});
