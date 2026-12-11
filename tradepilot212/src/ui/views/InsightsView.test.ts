import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseWindow } from "../../core/insights-service";
import type { AllocationAnalysis, AllocationDrift, PerformanceSummary } from "../../shared/history";
import { createTranslator } from "../i18n";
import { AllocationView, allTimeAction, DrawdownChart, DrawdownNote, PerformanceView, PeriodSwitch, periodOf } from "./InsightsView";

describe("the period of a performance window", () => {
  const of = (period: "1m" | "3m" | "ytd" | "1y" | "all", now: string) => {
    const window = parseWindow({ period }, new Date(now));
    return periodOf({ ...(window.from ? { from: window.from.toISOString() } : {}), to: window.to.toISOString() });
  };

  it("reads each window back as the period it was asked for", () => {
    for (const period of ["1m", "3m", "ytd", "1y", "all"] as const) expect(of(period, "2026-10-12T03:00:00Z")).toBe(period);
  });

  it("doesn't take a month or three that happen to start on 1 January for the year to date", () => {
    expect(of("1m", "2027-01-31T00:20:00Z")).toBe("1m");
    expect(of("3m", "2027-04-02T00:40:00Z")).toBe("3m");
  });
});

describe("the performance view's benchmark", () => {
  const twr = { return: 0.244, from: "2026-04-16", to: "2026-10-12", netFlows: -500, series: [{ date: "2026-04-16", return: 0 }, { date: "2026-07-27", return: 0.1096 }, { date: "2026-10-12", return: 0.244 }] };
  const base: PerformanceSummary = {
    kind: "performance", environment: "demo", accountCurrency: "EUR", period: { to: "2026-10-12T12:00:00Z" },
    coverage: { orders: 1, dividends: 1, transactions: 1, truncated: false },
    contributions: { deposits: 14000, withdrawals: 500, net: 13500 }, income: { dividends: 100, interest: 12.6 }, costs: { total: 0.06, byType: [] },
    realizedProfitLoss: 132, trades: { buys: 10, sells: 1, turnover: 1000 }, byTicker: [], notes: [], timestamp: "2026-10-12T12:00:00Z",
    valueHistory: [{ date: "2026-04-16", totalValue: 15000, at: "2026-04-16T20:00:00Z" }, { date: "2026-10-12", totalValue: 18000, at: "2026-10-12T12:00:00Z" }],
    timeWeighted: twr,
    benchmarkOptions: [{ ticker: "VUSAl_EQ", shortName: "VUSA", name: "Vanguard S&P 500 UCITS ETF (Dist)" }, { ticker: "EUNLd_EQ", shortName: "EUNL" }],
  };
  const render = (data: PerformanceSummary, locale: "en" | "zh-CN" = "en") => renderToStaticMarkup(createElement(PerformanceView, {
    data, locale, t: createTranslator(locale), period: "all", busy: false, onPeriod: () => {}, onBenchmark: () => {},
  }));

  it("draws the benchmark beside the return, names both, and says how far ahead or behind it is", () => {
    const html = render({ ...base, benchmarkChoice: "VUSAl_EQ", benchmark: { ticker: "VUSAl_EQ", shortName: "VUSA", currencyCode: "GBX", source: "stooq", return: 0.115, series: [{ date: "2026-04-16", return: 0 }, { date: "2026-10-12", return: 0.115 }] } });
    expect(html).toContain('class="lineCompare"');
    expect(html).toContain("Your return</li>");
    expect(html).toContain("12.9 points ahead of VUSA");
    expect(html).toContain("VUSA +11.5% over the same days. VUSA is priced in GBX, so currency moves against EUR are not in it.");
    expect([...html.matchAll(/role="option" aria-selected="(true|false)" data-value="([^"]+)"[^>]*><span>([^<]+)<\/span>/g)].map((match) => match.slice(1).join(" "))).toEqual([
      "true VUSAl_EQ VUSA · Vanguard S&amp;P 500 UCITS ETF (Dist)", "false EUNLd_EQ EUNL", "false none No comparison",
    ]);
    expect(render({ ...base, benchmarkChoice: "VUSAl_EQ", benchmark: { ticker: "VUSAl_EQ", shortName: "VUSA", currencyCode: "EUR", source: "stooq", return: 0.3, series: [] } }, "zh-CN")).toContain("跑输 VUSA 5.6 个百分点");
  });

  it("keeps an empty panel's title and says whether nothing was sold or the sales broke even", () => {
    const html = render(base);
    expect(html).toContain('<span class="emptyPanelTitle">Costs by type</span>');
    expect(html).toContain("The sales in this period broke even");
    expect(render({ ...base, trades: { ...base.trades, sells: 0 } })).toContain("Nothing was sold in this period");
    // All time is already shown: no button to show it.
    expect(html).not.toContain("Show all time");
  });

  it("says why there are no gains by instrument", () => {
    expect(render({ ...base, attributionMissing: "period", attributionProblem: "x" })).toContain("need a period that ends now");
    expect(render({ ...base, attributionMissing: "history", attributionProblem: "x" })).toContain("only the most recent was read");
    expect(render({ ...base, attributionMissing: "data", attributionProblem: "429" }, "zh-CN")).toContain("这次没能读到按标的拆分的收益");
  });

  it("says why there is no comparison, and keeps the choice", () => {
    const html = render({ ...base, benchmarkChoice: "EUNLd_EQ", benchmarkMissing: "plan", benchmarkProblem: "Finnhub has no daily prices." });
    expect(html).not.toContain('class="lineCompare"');
    expect(html).toContain("No comparison with EUNL: this quote provider&#x27;s free plan has no daily prices.");
    expect(html).toContain('aria-selected="true" data-value="EUNLd_EQ"');
    expect(render(base)).toContain('aria-selected="true" data-value="none"');
    const query = render({ ...base, benchmarkChoice: "VWRL", benchmarkMissing: "instrument", benchmarkProblem: "Several match" });
    expect(query).toContain("No comparison with VWRL: it could not be looked up on Trading 212 as one fund");
    expect(query).toContain('aria-selected="true" data-value="none"');
  });

  it("calls a fund in pence the account's currency for a GBP account, and a gap under 0.05 points level", () => {
    const html = render({ ...base, accountCurrency: "GBP", benchmarkChoice: "VUSAl_EQ", benchmark: { ticker: "VUSAl_EQ", shortName: "VUSA", currencyCode: "GBX", source: "stooq", return: 0.2442, series: [] } });
    expect(html).toContain("Level with VUSA");
    expect(html).not.toContain("currency moves");
  });
});

describe("the performance view's drawdown", () => {
  const series = [{ date: "2026-09-01", return: 0 }, { date: "2026-09-02", return: 0.1 }, { date: "2026-09-03", return: -0.12 }, { date: "2026-09-04", return: 0.045 }];
  const twr = { return: 0.045, from: "2026-09-01", to: "2026-09-04", netFlows: 0, series, drawdown: { max: -0.2, peak: "2026-09-02", trough: "2026-09-03", current: -0.05, currentPeak: "2026-09-02" } };
  const data = {
    kind: "performance", environment: "demo", accountCurrency: "EUR", period: { to: "2026-09-04T12:00:00Z" }, timeWeighted: twr,
    benchmark: { ticker: "VUSAl_EQ", shortName: "VUSA", source: "stooq", return: 0.02, series: series.map((point, index) => ({ date: point.date, return: [0, -0.05, 0.01, 0.02][index]! })), drawdown: { max: -0.05, peak: "2026-09-01", trough: "2026-09-02", recovered: "2026-09-03", current: 0 } },
  } as PerformanceSummary;

  it("draws each day's fall from the high beside the benchmark's, and says the deepest and where it stands", () => {
    const chart = renderToStaticMarkup(createElement(DrawdownChart, { returns: twr, data, controls: null, locale: "en", t: createTranslator("en") }));
    expect(chart).toContain("<span>Drawdown</span>");
    expect(chart).toContain('class="lineCompare"');
    expect(chart).toContain("Your drawdown</li>");
    // 0.88 against the high of 1.1 is 20% down, the axis's lowest gridline; 1.045 against it 5% down. Zero is the top.
    expect(chart).toContain('aria-label="Drawdown: Sep 1, 2026 At the high, Sep 4, 2026 -5.00%; VUSA At the high"');
    expect(chart).toMatch(/<text x="52" y="148\.\d+" dy="0\.32em" text-anchor="end">-20%<\/text>/);
    expect(chart).toMatch(/<line class="lineZero" x1="60" x2="586" y1="23\.\d+"/);
    const note = renderToStaticMarkup(createElement(DrawdownNote, { returns: twr, data, locale: "en", t: createTranslator("en") }));
    expect(note).toContain('<strong class="negative">-20.0%</strong> · the largest fall from a high, from Sep 2, 2026 to Sep 3, 2026, not made up yet. Now 5.0% below the high of Sep 2, 2026. VUSA&#x27;s largest fall over the same days: -5.0%.');
  });

  it("says when it never fell, in Chinese", () => {
    const flat = { ...twr, drawdown: { max: 0, current: 0 } };
    const note = renderToStaticMarkup(createElement(DrawdownNote, { returns: flat, data: { ...data, timeWeighted: flat }, locale: "zh-CN", t: createTranslator("zh-CN") }));
    expect(note).toContain("这 4 天里没有跌破此前的高点。");
    expect(note).toContain("VUSA 同期最大回撤 -5.0%。");
    const calm = { ...data.benchmark!, drawdown: { max: 0, current: 0 } };
    expect(renderToStaticMarkup(createElement(DrawdownNote, { returns: flat, data: { ...data, timeWeighted: flat, benchmark: calm }, locale: "en", t: createTranslator("en") })))
      .toContain("VUSA never fell below an earlier high over the same days.");
  });

  it("keeps a flat line's scale at a percent either side, not a hundred", () => {
    const flat = { ...twr, series: twr.series.map((point) => ({ ...point, return: 0 })), drawdown: { max: 0, current: 0 } };
    const chart = renderToStaticMarkup(createElement(DrawdownChart, { returns: flat, data: { ...data, benchmark: undefined } as PerformanceSummary, controls: null, locale: "en", t: createTranslator("en") }));
    // Below zero only: a fall from a high never rises above it.
    expect(chart).toContain(">-1.0%</text>");
    expect(chart).not.toContain("+1%");
    expect(chart).not.toContain("100%");
  });
});

describe("the drift panel", () => {
  const totals = { currency: "EUR", converted: 0, fxFee: 0, fxFeeRate: 0.0015 };
  const drift: AllocationDrift = {
    threshold: 0.05, maxDrift: 0.08, over: true, savedAt: "2026-10-12T10:00:00Z", untargeted: [],
    rows: [{ ticker: "A", target: 0.4, current: 0.48, drift: 0.08 }, { ticker: "B", target: 0.5, current: 0.48, drift: -0.02 }],
    cash: { target: 0.1, current: 0.04, drift: -0.06 },
    rebalance: { ...totals, bought: 200, sold: 800 },
    rebalanceOver: { tickers: ["A"], totals: { ...totals, bought: 0, sold: 800 } },
  };
  const data = {
    kind: "allocation", environment: "demo", accountCurrency: "EUR", totalValue: 10_000, cash: 400, cashWeight: 0.04, timestamp: "2026-10-12T10:00:00Z",
    holdings: [{ ticker: "A", name: "Alpha", currency: "EUR", value: 4800, weight: 0.48 }, { ticker: "B", name: "Beta", currency: "EUR", value: 4800, weight: 0.48 }],
    byCurrency: [], byType: [], concentration: { largestWeight: 0.5, top5Weight: 1, herfindahl: 0.5, effectiveHoldings: 2 }, flags: [], drift,
  } as unknown as AllocationAnalysis;
  const render = (analysis: AllocationAnalysis, onRebalance?: (band?: number) => void, locale: "en" | "zh-CN" = "en") =>
    renderToStaticMarkup(createElement(AllocationView, { data: analysis, locale, t: createTranslator(locale), ...(onRebalance ? { onRebalance } : {}) }));

  it("says what rebalancing only those over the threshold would trade, and offers it", () => {
    const html = render(data, () => {});
    expect(html).toContain("Rebalancing only those more than 5.0 points off (A) would sell about €800.00.");
    expect(html).toContain('title="Trades only the 1 more than 5.0 points off their target; the rest stay as they are.">Rebalance what drifted</button>');
    expect(render(data, () => {}, "zh-CN")).toContain("只调偏离超过 5.0 个百分点的（A），约需卖出 €800.00。");
    // Without order tools, the estimate but no button; without the estimate, neither.
    expect(render(data)).not.toContain("Rebalance what drifted");
    // Buys within the threshold with the cash that would otherwise stay too far over its target, named.
    const cashTo = render({ ...data, drift: { ...drift, rebalanceOver: { tickers: ["A"], cashTo: ["B"], totals: { ...totals, bought: 300, sold: 800 } } } } as unknown as AllocationAnalysis, () => {});
    expect(cashTo).toContain("would buy about €300.00 and sell about €800.00. The buys include B, within the threshold, so the cash doesn&#x27;t stay more than 5.0 points over its target.");
    const full = render({ ...data, drift: { ...drift, rebalanceOver: undefined } } as unknown as AllocationAnalysis, () => {});
    expect(full).not.toContain("Rebalancing only");
    expect(full).not.toContain("Rebalance what drifted");
  });
});

describe("the period switch", () => {
  const render = (disabled: boolean, value: "1m" | null = "1m") => renderToStaticMarkup(createElement(PeriodSwitch, { value, onChange: () => {}, t: createTranslator("en"), disabled }));

  it("stays reachable while a period loads, marked unavailable rather than taken out of the focus order", () => {
    const html = render(true);
    expect(html).not.toContain("disabled=\"\"");
    expect(html.match(/aria-disabled="true"/g)?.length).toBe(5);
    expect(html).toContain('aria-checked="true" tabindex="0"');
  });

  it("keeps a Tab stop on the first period when none is chosen", () => {
    expect(render(false, null)).toMatch(/^<div[^>]*><button[^>]*tabindex="0"/);
    expect(render(false)).not.toContain("aria-disabled");
  });
});

describe("all time, offered where a period is empty", () => {
  const t = createTranslator("en");
  it("is offered for a preset shorter than all time, with the switch's own busy state", () => {
    let chosen = "";
    const action = allTimeAction("1m", (next) => { chosen = next; }, t, true);
    expect(action).toMatchObject({ label: "Show all time", disabled: true, focus: '[role="radiogroup"][aria-label="Period"] [role="radio"]:last-child' });
    action?.onClick();
    expect(chosen).toBe("all");
    expect(allTimeAction("all", () => {}, t, false)).toBeUndefined();
    expect(allTimeAction(null, () => {}, t, false)).toBeUndefined();
    expect(allTimeAction("1m", undefined, t, false)).toBeUndefined();
  });
});

describe("the performance view's estimated days", () => {
  const days = ["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04", "2026-09-05"];
  const valueHistory = days.map((date, index) => ({ date, totalValue: 1000 + index * 10, at: `${date}T20:00:00Z`, ...(index < 3 ? { estimated: true as const } : {}) }));
  const series = days.map((date, index) => ({ date, return: index * 0.01 }));
  const twr = {
    return: 0.04, from: days[0]!, to: days[4]!, netFlows: 0, series, estimated: { from: days[0]!, to: days[2]!, days: 3 },
    drawdown: { max: 0, current: 0, estimated: true as const },
    months: [{ period: "2026-08", return: 0, from: "2026-08-31", to: "2026-08-31", partial: true as const }, { period: "2026-09", return: 0.04, from: days[0]!, to: days[4]!, estimated: true as const }],
  };
  const data = {
    kind: "performance", environment: "demo", accountCurrency: "EUR", period: { to: "2026-09-05T12:00:00Z" },
    coverage: { orders: 1, dividends: 1, transactions: 1, truncated: false },
    contributions: { deposits: 0, withdrawals: 0, net: 0 }, income: { dividends: 0, interest: 0 }, costs: { total: 0, byType: [] },
    realizedProfitLoss: 0, trades: { buys: 0, sells: 0, turnover: 0 }, byTicker: [], notes: [], timestamp: "2026-09-05T12:00:00Z",
    valueHistory, timeWeighted: twr,
    valueEstimate: { status: "used", from: days[0], to: days[2], days: 3, check: { days: 2, medianError: 0.004, limit: 0.02 } },
  } as PerformanceSummary;
  const render = (summary: PerformanceSummary, locale: "en" | "zh-CN" = "en", onEstimates: ((on: boolean) => void) | null = () => {}) => renderToStaticMarkup(createElement(PerformanceView, {
    data: summary, locale, t: createTranslator(locale), period: "all", busy: false, onPeriod: () => {}, ...(onEstimates ? { onEstimates } : {}),
  }));

  it("draws them dashed with a legend, says the return includes them, and how they were checked", () => {
    const html = render(data);
    // The solid line runs over the recorded days only; the stretch into the first one is dashed with the estimates.
    expect(html).toContain('class="linePath lineEstimate"');
    expect(html).toMatch(/<path class="linePath" d="M[\d.]+,[\d.]+L[\d.]+,[\d.]+"><\/path>/);
    expect(html).toContain("Recorded</li>");
    expect(html).toContain("Estimated</li>");
    expect(html).toContain('<span class="estimateTag">includes estimates</span>');
    expect(html).toContain("time-weighted over 5 days, 3 of them estimated from before TradePilot began recording (drawn dashed).");
    expect(html).toContain("Checked against 2 days with a record: 0.4% apart in the middle, within the 2% allowed.");
    expect(html).toContain('<input type="checkbox" checked=""/>');
    expect(html).toContain("Estimate earlier days");
    // The month that includes them carries the dot, and its key.
    expect(html).toContain('class="monthlyCell up estimated"');
    expect(html).toContain("Includes estimates</span>");
    expect(html).toContain("September 2026: +4.00%, from Sep 1, 2026 to Sep 5, 2026, includes estimated days");
  });

  it("says so in Chinese, and why none are shown", () => {
    const html = render(data, "zh-CN");
    expect(html).toContain("按 5 天计算的时间加权收益，其中 3 天是 TradePilot 开始记录之前的估算值（虚线部分）。");
    expect(html).toContain("已与 2 个有记录的日子核对：误差中位数为 0.4%，在允许的 2% 以内。");
    const recordedOnly = { ...data, valueHistory: valueHistory.slice(3), timeWeighted: undefined };
    const rejected = render({ ...recordedOnly, valueEstimate: { status: "rejected", missing: "check", check: { days: 12, medianError: 0.083, limit: 0.02 } } } as PerformanceSummary);
    expect(rejected).toContain("on the 12 days with both a record and an estimate they were 8.3% apart in the middle, more than the 2% allowed.");
    expect(rejected).not.toContain("lineEstimate");
    const off = render({ ...recordedOnly, valueEstimate: { status: "off" } } as PerformanceSummary, "zh-CN");
    expect(off).toContain("估算已关闭，只显示 TradePilot 记录的日子。");
    expect(off).toContain('<input type="checkbox"/>');
    // Without a value chart, the reason stands in its place.
    const none = render({ ...recordedOnly, valueHistory: [], valueEstimate: { status: "unavailable", missing: "provider" } } as PerformanceSummary);
    expect(none).toContain("Earlier days cannot be estimated: no quote provider gives daily closes for the holdings.");
    // An account that held nothing before the recorded days has nothing to estimate, which is not a period too old.
    expect(render({ ...recordedOnly, valueHistory: [], valueEstimate: { status: "unavailable", missing: "opened" } } as PerformanceSummary)).toContain("the account held nothing before the days TradePilot recorded");
    // A host without the switch shows the note alone.
    expect(render({ ...recordedOnly, valueEstimate: { status: "off" } } as PerformanceSummary, "en", null)).not.toContain("Estimate earlier days");
  });

  it("says the drawdown includes them", () => {
    const note = renderToStaticMarkup(createElement(DrawdownNote, { returns: { ...twr, drawdown: { max: -0.1, peak: days[1]!, trough: days[2]!, current: 0, estimated: true } }, data, locale: "en", t: createTranslator("en") }));
    expect(note).toContain("Includes estimated days.");
  });
});
