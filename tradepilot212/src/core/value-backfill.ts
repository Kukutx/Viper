// Estimated account values for the days before TradePilot began recording. Trading 212 gives today's holdings and
// cash, and its history keeps every fill, dividend and cash movement, so each earlier day's holdings and cash are
// today's with the records since taken back out. Valued at each day's close from the quote provider and that day's
// exchange rate, they give an estimated total value for the day. A day with something held that has no close or no
// rate is left empty rather than guessed. The estimates are kept as a series of their own (value-history.ts), and a
// recorded day always wins over an estimate.
//
// Before they are used, they are checked against the days that have a record, and against the value Trading 212 gives
// now: when the median gap is more than 2%, none are used, and the result says why. They are made when the
// performance view has too few recorded days, and at most once a day by the scheduler, within a time budget, from the
// same cached reads of closes as the holding page.

import type { AccountSummary, Instrument, Position, TradingEnvironment } from "../shared/contracts.js";
import type { HistoryDividendItem, HistoryOrderItem, HistoryTransactionItem, ValueEstimate, ValueEstimateMissing, ValuePoint } from "../shared/history.js";
import { ESTIMATE_CHECK_LIMIT } from "../shared/history.js";
import type { PricePoint } from "../shared/prices.js";
import { fillRule, type FillRule } from "../shared/corporate-actions.js";
import { adjustCloses, isSplitType, isTradeFill, restateSplits, signedFillQuantity, type SplitEvent } from "../shared/splits.js";
import { credentialStatus, type RuntimeConfig } from "./config.js";
import { asStructuredError } from "./errors.js";
import { knownFxRates } from "./fx.js";
import type { InsightsService } from "./insights-service.js";
import { eachLimited, settleWithin, type PriceHistoryRequest, type PriceHistoryResult } from "./price-history.js";
import type { QuoteProvider } from "./quotes.js";
import type { StateStore } from "./state-store.js";
import type { TradingService } from "./trading-service.js";
import { readsOnTheirWayShared } from "./trading212-client.js";
import type { ValueHistory } from "./value-history.js";

const DAY_MS = 86_400_000;
/** Estimates reach back a year from the start of today (UTC), as the holding page's closes do: one cached read. */
export const ESTIMATE_DAYS = 365;
/**
 * A close or an exchange rate stands for the days after it up to this many: a weekend and a holiday, when markets
 * and currency dealing are shut, so the last close is the price. Further, the day is left empty.
 */
export const STALE_DAYS = 4;
/** Fewer shares than this are none. */
const NO_SHARES = 1e-6;
/** A fill's own exchange rate is used when its amounts bear it out within this (they include fees). */
const FILL_RATE_TOLERANCE = 0.03;
/** A provider's latest daily rate further than this from today's rate in Trading 212's valuation is in another unit, or the wrong way round. */
const FX_CHECK = 0.1;
/** Instruments whose closes are read at once; each read is cached by the price history. */
const CONCURRENCY = 4;
/** The days back the closes must reach: a provider whose free plan reaches fewer (Alpha Vantage) is not asked. */
const MIN_DAYS = 300;
const LIST_WAIT_MS = 3000;
/** New reads of closes start for this long when the performance view asks, and when the scheduler does. */
export const REQUEST_BUDGET_MS = 4000;
export const SCHEDULED_BUDGET_MS = 15_000;
/** A run that ran out of time, or failed, is tried again after this. */
const RETRY_MS = { request: 30_000, scheduled: 30 * 60_000 } as const;
/** Recorded days that begin within this of a period's start cover it. */
const COVER_SLACK_DAYS = 3;

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const startOfDay = (date: string) => Date.parse(`${date}T00:00:00Z`);
const endOfDay = (date: string) => startOfDay(date) + DAY_MS - 1;
const addDays = (date: string, days: number) => dayOf(startOfDay(date) + days * DAY_MS);
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits || 0;
const tickerOf = (item: HistoryOrderItem) => item.order?.ticker ?? item.order?.instrument?.ticker;
const percent = (value: number) => `${round(value * 100, 1)}%`;

/** A currency's major unit and how many of its own units make one: pence are hundredths of a pound. */
function major(currency: string): { code: string; scale: number } {
  const code = currency.toUpperCase();
  return code === "GBX" ? { code: "GBP", scale: 100 } : { code, scale: 1 };
}

/**
 * Every day from `first` to `last` (YYYY-MM-DD), oldest first: weekends too, as the scheduler records them, so a
 * month's return runs to its last day. A weekend's holdings are valued at Friday's closes.
 */
export function everyDay(first: string, last: string): string[] {
  const days: string[] = [];
  for (let time = startOfDay(first); time <= startOfDay(last); time += DAY_MS) days.push(dayOf(time));
  return days;
}

/** The last point on or before `date`, if it is at most `staleDays` older; `points` oldest first. */
export function onOrBefore(points: readonly PricePoint[], date: string, staleDays = STALE_DAYS): PricePoint | undefined {
  let low = 0, high = points.length - 1, found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (points[middle]!.date <= date) { found = middle; low = middle + 1; } else high = middle - 1;
  }
  const point = points[found];
  return point && startOfDay(date) - startOfDay(point.date) <= staleDays * DAY_MS ? point : undefined;
}

/**
 * A fill's exchange rate, as instrument units per account unit, when its own amounts bear it out. Trading 212 does
 * not say which way round its `fxRate` is, nor whether it counts pence, so the reading closest to what the fill's
 * shares cost against what it took from the account is taken, if it is within a few percent of it.
 */
export function fillRate(item: HistoryOrderItem): number | undefined {
  const fill = item.fill;
  const rate = fill?.walletImpact?.fxRate;
  const net = fill?.walletImpact?.netValue;
  const quantity = Math.abs(fill?.quantity ?? item.order?.filledQuantity ?? 0);
  const price = fill?.price;
  if (!(typeof rate === "number" && rate > 0) || typeof net !== "number" || !(Math.abs(net) > 0) || !(quantity > 0) || !(typeof price === "number" && price > 0)) return undefined;
  const implied = (quantity * price) / Math.abs(net);
  let best: number | undefined;
  for (const candidate of [1 / rate, rate, 100 / rate, 100 * rate, 1 / (100 * rate), rate / 100]) {
    if (best === undefined || Math.abs(Math.log(candidate / implied)) < Math.abs(Math.log(best / implied))) best = candidate;
  }
  return best !== undefined && Math.abs(best / implied - 1) <= FILL_RATE_TOLERANCE ? best : undefined;
}

/**
 * A currency's rate on each day it is known (instrument units per account unit), oldest first: the provider's daily
 * close, else the middle of that day's fills' own rates, and today's from Trading 212's valuation of the holdings.
 */
export function rateSeries(input: { provider?: readonly PricePoint[]; fills?: ReadonlyArray<{ date: string; rate: number }>; today?: { date: string; rate: number } }): PricePoint[] {
  const byDay = new Map<string, number>();
  const fills = new Map<string, number[]>();
  for (const fill of input.fills ?? []) if (fill.rate > 0) fills.set(fill.date, [...(fills.get(fill.date) ?? []), fill.rate]);
  for (const [date, rates] of fills) {
    const sorted = [...rates].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    byDay.set(date, sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2);
  }
  for (const point of input.provider ?? []) if (point.close > 0) byDay.set(point.date, point.close);
  if (input.today && input.today.rate > 0 && !(input.provider ?? []).some((point) => point.date === input.today!.date)) byDay.set(input.today.date, input.today.rate);
  return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, close]) => ({ date, close }));
}

/** What a cash movement did to the cash: in for a deposit, out for a withdrawal or a fee, else as its sign says. */
function transactionCash(item: HistoryTransactionItem): number {
  const amount = item.amount ?? 0;
  const type = (item.type ?? "").toUpperCase();
  if (type === "DEPOSIT") return Math.abs(amount);
  if (type === "WITHDRAW" || type === "WITHDRAWAL" || type === "FEE") return -Math.abs(amount);
  return amount;
}

/** Closes that could not be read: why, as the estimate reports it. */
export interface ClosesMissing { missing: ValueEstimateMissing; problem: string }

export interface EstimateInput {
  accountCurrency: string;
  /** When the holdings and cash were read: records after it are not in them, and are left out. */
  now: number;
  /** The shares held now, by ticker (today's units). */
  holdings: ReadonlyMap<string, number>;
  /** All the cash now: free, in pies and held for orders, so the total value less the holdings'. */
  cash: number;
  orders: HistoryOrderItem[];
  dividends: HistoryDividendItem[];
  transactions: HistoryTransactionItem[];
  /** The history holds every record from this time on; undefined when it holds every record since before the first day. */
  completeFrom?: number;
  /** Each instrument's daily closes in its own currency and unit, as the provider gives them, or why there are none. */
  closes: ReadonlyMap<string, readonly PricePoint[] | ClosesMissing>;
  /** Each instrument's quote currency. */
  currencies: ReadonlyMap<string, string>;
  /** Each quote currency's daily rates, instrument units per account unit, oldest first. */
  rates: ReadonlyMap<string, readonly PricePoint[]>;
  /** The days to estimate, oldest first; today may be one, counted up to `now`. */
  days: string[];
}

export interface EstimatedDay {
  date: string;
  totalValue: number;
  /** The holdings at that day's closes. */
  invested: number;
  cash: number;
}

/** A day left empty, and the first reason found for it. */
export interface EstimateGap { date: string; reason: ValueEstimateMissing; ticker?: string; currency?: string }

export interface EstimateResult {
  /** Oldest first. */
  days: EstimatedDay[];
  gaps: EstimateGap[];
  /** Nothing is estimated on or before this day, and why: the history stops, or shares changed without a trade. */
  stop?: { through: string; reason: "history" | "split"; problem: string };
  splits: Array<SplitEvent & { ticker: string }>;
}

/** Corporate actions that move shares in or out with no cash: the estimate takes them back out like a trade. */
const SHARES_ONLY_RULES: ReadonlySet<FillRule> = new Set(["free", "scrip", "spinOff", "exchange", "transfer"]);

/**
 * Each day's estimated value: today's holdings and cash with every record after the day taken back out, at the day's
 * closes and exchange rates. Fills before a split count in today's units, and the closes are put in today's units
 * too. Corporate actions with a rule move shares and no cash. A split whose ratio cannot be told, a corporate action
 * with no rule and a fill without an amount in the account currency stop the estimate before them; so does the start
 * of the history read.
 */
export function estimateValues(input: EstimateInput): EstimateResult {
  const restated = restateSplits(input.orders.filter((item) => item.fill && tickerOf(item)), (ticker) => ticker, { held: (key) => input.holdings.get(key) ?? 0 });
  interface Movement { time: number; ticker?: string; quantity: number; cash: number }
  const movements: Movement[] = [];
  let block: { time: number; reason: "history" | "split"; problem: string } | undefined;
  const blockAt = (time: number, reason: "history" | "split", problem: string) => { if (!block || time > block.time) block = { time, reason, problem }; };
  for (const item of restated.items) {
    const ticker = tickerOf(item)!;
    const fill = item.fill!;
    const time = Date.parse(fill.filledAt ?? "");
    const quantity = signedFillQuantity(item);
    if (!Number.isFinite(time)) {
      if (quantity) blockAt(input.now, "history", `A fill of ${ticker} has no time.`);
      continue;
    }
    if (time > input.now) continue;
    if (!isTradeFill(item)) {
      if (!quantity) continue;
      // Free shares, scrip shares, spin-offs, share exchanges and transfers move shares and no cash (a scrip dividend's
      // cash was never paid out); the corporate-action table says which. A split whose ratio was not told, and a kind
      // with no rule, stop the estimate.
      const rule = fillRule(fill.type);
      if (SHARES_ONLY_RULES.has(rule)) movements.push({ time, ticker, quantity, cash: 0 });
      else blockAt(time, "split", isSplitType(fill.type) ? `${ticker}'s split on ${dayOf(time)} has a ratio that cannot be told.` : `${ticker} changed by ${fill.type} on ${dayOf(time)}, which has no rule.`);
      continue;
    }
    const net = fill.walletImpact?.netValue;
    if (typeof net !== "number" || !Number.isFinite(net)) {
      if (quantity) blockAt(time, "history", `A fill of ${ticker} on ${dayOf(time)} has no amount in the account currency.`);
      movements.push({ time, ticker, quantity, cash: 0 });
      continue;
    }
    movements.push({ time, ticker, quantity, cash: quantity < 0 ? Math.abs(net) : -Math.abs(net) });
  }
  for (const item of input.dividends) {
    const time = Date.parse(item.paidOn ?? "");
    if (Number.isFinite(time) && time <= input.now && typeof item.amount === "number" && Number.isFinite(item.amount)) movements.push({ time, quantity: 0, cash: item.amount });
  }
  for (const item of input.transactions) {
    const time = Date.parse(item.dateTime ?? "");
    if (Number.isFinite(time) && time <= input.now && typeof item.amount === "number" && Number.isFinite(item.amount)) movements.push({ time, quantity: 0, cash: transactionCash(item) });
  }
  movements.sort((a, b) => b.time - a.time);

  const closes = new Map<string, PricePoint[]>();
  for (const [ticker, read] of input.closes) {
    if (!Array.isArray(read)) continue;
    const priced = (read as PricePoint[]).filter((point) => point.close > 0).sort((a, b) => a.date.localeCompare(b.date));
    closes.set(ticker, adjustCloses(priced, restated.splits.filter((split) => split.ticker === ticker)));
  }
  const account = major(input.accountCurrency);
  const rateOn = (currency: string, date: string) => {
    const instrument = major(currency);
    if (instrument.code === account.code) return instrument.scale / account.scale;
    const series = input.rates.get(currency.toUpperCase());
    return series ? onOrBefore(series, date)?.close : undefined;
  };

  const quantities = new Map(input.holdings);
  let cash = input.cash;
  let next = 0;
  const days: EstimatedDay[] = [];
  const gaps: EstimateGap[] = [];
  let stop: EstimateResult["stop"];
  for (let index = input.days.length - 1; index >= 0; index--) {
    const date = input.days[index]!;
    const end = Math.min(endOfDay(date), input.now);
    // Back to the end of the day: every record after it taken out.
    while (next < movements.length && movements[next]!.time > end) {
      const movement = movements[next++]!;
      cash -= movement.cash;
      if (movement.ticker) quantities.set(movement.ticker, (quantities.get(movement.ticker) ?? 0) - movement.quantity);
    }
    if (input.completeFrom !== undefined && end < input.completeFrom) {
      stop = { through: date, reason: "history", problem: `The history read reaches back to ${dayOf(input.completeFrom)}, so the days before it are not estimated.` };
      break;
    }
    if (block && end < block.time) { stop = { through: date, reason: block.reason, problem: block.problem }; break; }
    let invested = 0;
    let gap: EstimateGap | undefined;
    for (const [ticker, quantity] of quantities) {
      if (Math.abs(quantity) < NO_SHARES) continue;
      // More sold than the history shows bought: shares came in another way (a transfer, free shares).
      if (quantity < 0) { gap = { date, reason: "split", ticker }; break; }
      const read = input.closes.get(ticker);
      const series = closes.get(ticker);
      if (!series) { gap = { date, reason: read && !Array.isArray(read) ? (read as ClosesMissing).missing : "closes", ticker }; break; }
      const close = onOrBefore(series, date);
      if (!close) { gap = { date, reason: "closes", ticker }; break; }
      const currency = input.currencies.get(ticker);
      const rate = currency ? rateOn(currency, date) : undefined;
      if (!rate) { gap = { date, reason: "rate", ticker, ...(currency ? { currency } : {}) }; break; }
      invested += (quantity * close.close) / rate;
    }
    if (gap) { gaps.push(gap); continue; }
    days.push({ date, totalValue: round(cash + invested), invested: round(invested), cash: round(cash) });
  }
  return { days: days.reverse(), gaps: gaps.reverse(), ...(stop ? { stop } : {}), splits: restated.splits };
}

/**
 * The estimates against the days that have a record: how many days could be compared, and the median of the gaps
 * between them as a share of the recorded value. Undefined with none to compare.
 */
export function checkEstimates(estimates: ReadonlyArray<{ date: string; totalValue: number }>, recorded: ReadonlyArray<{ date: string; totalValue: number }>): { days: number; medianError: number } | undefined {
  const byDay = new Map(estimates.map((day) => [day.date, day.totalValue]));
  const errors = recorded.flatMap((point) => {
    const estimate = byDay.get(point.date);
    return estimate === undefined || !(Math.abs(point.totalValue) >= 1) ? [] : [Math.abs(estimate - point.totalValue) / Math.abs(point.totalValue)];
  }).sort((a, b) => a - b);
  if (!errors.length) return undefined;
  const middle = Math.floor(errors.length / 2);
  return { days: errors.length, medianError: round(errors.length % 2 ? errors[middle]! : (errors[middle - 1]! + errors[middle]!) / 2, 6) };
}

/** What the last run of an environment's estimates found, kept between runs. */
export interface EstimateRun {
  account?: number;
  ranAt: string;
  status: "used" | "rejected" | "unavailable";
  /** The estimated days kept: before the first recorded day. */
  from?: string;
  to?: string;
  days?: number;
  check?: { days: number; medianError: number };
  missing?: ValueEstimateMissing;
  problem?: string;
  /** Some reads ran out of time or failed: tried again soon. */
  late?: true;
}

/** Whether an environment's estimates are due again: never made, made for another account, older than a day, or cut short a while ago. */
export function estimatesDue(run: EstimateRun | undefined, now: Date, mode: "request" | "scheduled", account?: number): boolean {
  if (!run) return true;
  if (account !== undefined && run.account !== account) return true;
  const age = now.getTime() - Date.parse(run.ranAt);
  if (!Number.isFinite(age)) return true;
  return age >= (run.late ? RETRY_MS[mode] : DAY_MS);
}

/** The reason of a run to report, and its details: a read cut short first, then where it stops, then the gaps. */
function reasonOf(result: EstimateResult, missing: Map<string, ClosesMissing>, accountCurrency: string): { missing?: ValueEstimateMissing; problem?: string } {
  const later = [...missing].filter(([, read]) => read.missing === "later").map(([ticker]) => ticker);
  if (later.length) return { missing: "later", problem: `The closes of ${later.join(", ")} are still being read; the estimates are made again in a moment.` };
  if (result.stop && !result.days.length) return { missing: result.stop.reason, problem: result.stop.problem };
  const counts = new Map<ValueEstimateMissing, EstimateGap[]>();
  for (const gap of result.gaps) counts.set(gap.reason, [...(counts.get(gap.reason) ?? []), gap]);
  const [reason, gaps] = [...counts].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  if (!reason || !gaps) return result.stop ? { missing: result.stop.reason, problem: result.stop.problem } : {};
  const tickers = [...new Set(gaps.map((gap) => gap.ticker).filter(Boolean))].slice(0, 5).join(", ");
  const why = [...new Set(gaps.flatMap((gap) => { const read = gap.ticker ? missing.get(gap.ticker) : undefined; return read ? [read.problem] : []; }))].slice(0, 2).join(" ");
  const currencies = [...new Set(gaps.map((gap) => gap.currency).filter(Boolean))].join(", ");
  const text = reason === "rate" ? `No exchange rate from ${accountCurrency} to ${currencies || "a holding's currency"} is known on ${gaps.length} day(s), so they are left empty.`
    : reason === "split" ? `${tickers}: more shares were sold than the history shows bought, so the shares came another way; ${gaps.length} day(s) are left empty.`
    : `${tickers} had no close on ${gaps.length} day(s) it was held, so they are left empty.${why ? ` ${why}` : ""}`;
  return { missing: reason, problem: result.stop ? `${text} ${result.stop.problem}` : text };
}

export interface ValueBackfillDeps {
  config: RuntimeConfig;
  store: StateStore;
  trading: Pick<TradingService, "accountSummary" | "positions" | "instruments" | "externalQuote">;
  insights: Pick<InsightsService, "collect">;
  values: Pick<ValueHistory, "points" | "replaceEstimates" | "series">;
  priceHistory?: (request: PriceHistoryRequest) => Promise<PriceHistoryResult>;
  quotes?: Pick<QuoteProvider, "fxHistory">;
}

/** The account as read now: its summary, its holdings, and when. */
interface AccountRead { account: AccountSummary; positions: Position[]; at: number }

export class ValueBackfill {
  /** A run under way per environment, which a second asker joins (not on Workers, where a read can be cancelled under it). */
  private readonly running = new Map<TradingEnvironment, Promise<EstimateRun>>();

  constructor(private readonly deps: ValueBackfillDeps) {}

  private runKey(environment: TradingEnvironment): string {
    return `value-estimate:${this.deps.values.series(environment)}`;
  }

  /** What the last run found. */
  async lastRun(environment: TradingEnvironment): Promise<EstimateRun | undefined> {
    const run = await this.deps.store.get<EstimateRun>(this.runKey(environment));
    return run && typeof run.ranAt === "string" ? run : undefined;
  }

  /** Runs once at a time per environment in this process. */
  private join(environment: TradingEnvironment, work: () => Promise<EstimateRun>): Promise<EstimateRun> {
    const pending = readsOnTheirWayShared() ? this.running.get(environment) : undefined;
    if (pending) return pending;
    const run = work().finally(() => { if (this.running.get(environment) === run) this.running.delete(environment); });
    this.running.set(environment, run);
    return run;
  }

  /**
   * Makes the estimates afresh: the account now, a year of its history, each instrument's closes and each currency's
   * rates, within `budgetMs` for the closes. They are checked against the recorded days; the ones before the first
   * recorded day are kept when they pass. A run that ran out of time keeps the estimates of the last one that did not.
   */
  async run(environment: TradingEnvironment, options: { budgetMs?: number; now?: Date; account?: AccountSummary } = {}): Promise<EstimateRun> {
    const now = options.now ?? new Date();
    const before = await this.lastRun(environment);
    let made: { run: EstimateRun; points: ValuePoint[] };
    try {
      made = await this.estimate(environment, now, options.budgetMs ?? REQUEST_BUDGET_MS, options.account);
    } catch (error) {
      made = { run: { ranAt: now.toISOString(), status: "unavailable", missing: "data", problem: asStructuredError(error).message, late: true }, points: [] };
    }
    let { run } = made;
    // Cut short, the last full estimates of the same account stay, and are made again soon.
    if (run.late && before?.status === "used" && (run.account === undefined || before.account === run.account)) {
      run = { ...before, ranAt: now.toISOString(), late: true };
    } else {
      await this.deps.values.replaceEstimates(environment, run.account, made.points, now.getTime());
    }
    await this.deps.store.put(this.runKey(environment), run);
    return run;
  }

  /**
   * Today's holdings and totals, the point the days are rebuilt back from. The scheduler's run takes a summary read in
   * the last minute (the daily value record's) and keeps no dashboard, so the next holdings read is fresh.
   */
  private async readAccount(environment: TradingEnvironment, summary?: AccountSummary): Promise<AccountRead> {
    const account = summary ?? await this.deps.trading.accountSummary(environment, 60_000);
    return { account, positions: await this.deps.trading.positions(environment), at: Date.now() };
  }

  /** The estimates made now and what they found; nothing is stored here. */
  private async estimate(environment: TradingEnvironment, now: Date, budgetMs: number, summary?: AccountSummary): Promise<{ run: EstimateRun; points: ValuePoint[] }> {
    const deadline = Date.now() + budgetMs;
    const { account, positions, at } = await this.readAccount(environment, summary);
    const accountId = typeof account.id === "number" ? account.id : undefined;
    const accountCurrency = account.currency ?? "";
    const ranAt = now.toISOString();
    const base = { ranAt, ...(accountId === undefined ? {} : { account: accountId }) };
    if (!accountCurrency || typeof account.totalValue !== "number") return { run: { ...base, status: "unavailable", missing: "data", problem: "Trading 212 gave no account value or currency." }, points: [] };
    const cashParts = [account.cash?.availableToTrade, account.cash?.inPies, account.cash?.reservedForOrders].filter((value): value is number => typeof value === "number");
    const cash = typeof account.investments?.currentValue === "number" ? account.totalValue - account.investments.currentValue : cashParts.reduce((sum, value) => sum + value, 0);

    const today = dayOf(now.getTime());
    const from = new Date(startOfDay(today) - ESTIMATE_DAYS * DAY_MS);
    const window = { from, to: now };
    // One after another, as the performance summary reads them: Trading 212 paces history reads per endpoint.
    const orders = await this.deps.insights.collect(environment, "orders", window);
    const dividends = await this.deps.insights.collect(environment, "dividends", window);
    const transactions = await this.deps.insights.collect(environment, "transactions", window);
    // A history cut short holds every record from its oldest one read: the days before it are not known.
    const oldest = (times: number[]) => {
      let low = Number.POSITIVE_INFINITY;
      for (const time of times) if (Number.isFinite(time) && time < low) low = time;
      return Number.isFinite(low) ? low : at;
    };
    const cut = [
      orders.truncated ? oldest(orders.items.map((item) => Date.parse(item.fill?.filledAt ?? item.order?.createdAt ?? ""))) : undefined,
      dividends.truncated ? oldest(dividends.items.map((item) => Date.parse(item.paidOn ?? ""))) : undefined,
      transactions.truncated ? oldest(transactions.items.map((item) => Date.parse(item.dateTime ?? ""))) : undefined,
    ].filter((value): value is number => value !== undefined);
    const completeFrom = cut.length ? Math.max(...cut) : undefined;

    const held = new Map(positions.flatMap((position) => (position.instrument?.ticker && position.quantity > 0 ? [[position.instrument.ticker, position] as const] : [])));
    const traded = [...new Set(orders.items.flatMap((item) => { const ticker = item.fill ? tickerOf(item) : undefined; return ticker ? [ticker] : []; }))];
    const tickers = [...new Set([...held.keys(), ...traded])];
    const instruments = tickers.length ? await settleWithin(this.deps.trading.instruments(environment).catch((): Instrument[] => []), LIST_WAIT_MS) ?? [] : [];
    const listed = new Map(instruments.map((instrument) => [instrument.ticker, instrument]));
    const currencies = new Map<string, string>();
    for (const ticker of tickers) {
      const instrument = held.get(ticker)?.instrument as { currencyCode?: string; currency?: string } | undefined;
      const order = orders.items.find((item) => tickerOf(item) === ticker)?.order;
      const currency = listed.get(ticker)?.currencyCode ?? instrument?.currencyCode ?? instrument?.currency ?? order?.instrument?.currency ?? order?.currency;
      if (currency) currencies.set(ticker, currency.toUpperCase());
    }

    // Each instrument's closes from a year back, as the holding page reads them: one cached read for both.
    const missing = new Map<string, ClosesMissing>();
    const closes = new Map<string, PricePoint[] | ClosesMissing>();
    const read = async (ticker: string): Promise<PricePoint[] | ClosesMissing> => {
      const position = held.get(ticker);
      const instrument = listed.get(ticker) ?? position?.instrument;
      if (!instrument) return { missing: "closes", problem: `Trading 212 does not list ${ticker} at the moment.` };
      if (!this.deps.priceHistory) return { missing: "provider", problem: "No quote provider is configured, so there are no daily closes to value earlier days at." };
      const anchors = orders.items.flatMap((item) => (tickerOf(item) === ticker && item.fill?.filledAt && item.fill.price ? [{ at: item.fill.filledAt, price: item.fill.price }] : []));
      const result = await this.deps.priceHistory({
        instrument,
        from,
        minDays: MIN_DAYS,
        ...(position?.currentPrice ? { last: position.currentPrice } : {}),
        // The sample account draws an instrument it no longer holds through its own price, as the gains do.
        ...(this.deps.config.sampleData
          ? (position ? {} : { quote: this.deps.trading.externalQuote(instrument).then((quote) => quote?.price).catch(() => undefined) })
          : { fills: Promise.resolve(anchors) }),
      }).catch((error: unknown): PriceHistoryResult => ({ missing: "data", problem: asStructuredError(error).message }));
      if ("prices" in result) return result.prices.points;
      if (result.late) return { missing: "later", problem: result.problem };
      return { missing: result.missing === "provider" || result.missing === "plan" ? "provider" : "closes", problem: result.problem };
    };
    const later = async (ticker: string): Promise<ClosesMissing> => ({ missing: "later", problem: `${ticker}'s closes are asked for on the next run: this one ran out of time.` });
    const results = await eachLimited(tickers, CONCURRENCY, deadline, read, later);
    tickers.forEach((ticker, index) => {
      const result = results[index]!;
      closes.set(ticker, result);
      if (!Array.isArray(result)) missing.set(ticker, result as ClosesMissing);
    });

    // Each currency's rates: the provider's daily closes, the fills' own rates, and today's from the holdings' valuation.
    const todayRates = knownFxRates(positions, accountCurrency);
    const accountMajor = major(accountCurrency);
    const rates = new Map<string, PricePoint[]>();
    for (const currency of new Set(currencies.values())) {
      const instrument = major(currency);
      if (instrument.code === accountMajor.code) continue;
      const implied = todayRates[currency];
      let provider: PricePoint[] | undefined;
      if (this.deps.quotes?.fxHistory) {
        const read = await settleWithin(this.deps.quotes.fxHistory(accountMajor.code, instrument.code, from).catch(() => undefined), Math.max(500, deadline - Date.now()));
        provider = read?.map((point) => ({ date: point.date, close: (point.close * instrument.scale) / accountMajor.scale }));
        // Far from today's rate, it is another unit or the wrong way round: the fills' rates are used instead.
        const last = provider?.at(-1);
        if (last && implied && Math.abs(last.close / implied - 1) > FX_CHECK) provider = undefined;
      }
      const fills = orders.items.flatMap((item) => {
        const ticker = tickerOf(item);
        const rate = ticker && currencies.get(ticker) === currency ? fillRate(item) : undefined;
        return rate && item.fill?.filledAt ? [{ date: item.fill.filledAt.slice(0, 10), rate }] : [];
      });
      rates.set(currency, rateSeries({ ...(provider ? { provider } : {}), fills, ...(implied ? { today: { date: today, rate: implied } } : {}) }));
    }

    const yesterday = addDays(today, -1);
    const days = [...everyDay(dayOf(from.getTime()), yesterday), today];
    const result = estimateValues({
      accountCurrency, now: at, holdings: new Map([...held].map(([ticker, position]) => [ticker, position.quantity])), cash,
      orders: orders.items, dividends: dividends.items, transactions: transactions.items,
      ...(completeFrom === undefined ? {} : { completeFrom }), closes, currencies, rates, days,
    });
    const late = missing.size > 0 && [...missing.values()].some((item) => item.missing === "later");
    const reason = reasonOf(result, missing, accountCurrency);
    const past = result.days.filter((day) => day.date < today);
    const cutShort = late ? { late: true as const } : {};
    if (!past.length) {
      return { run: { ...base, status: "unavailable", ...(reason.missing ? reason : { missing: "data", problem: "No earlier day could be estimated." }), ...cutShort }, points: [] };
    }
    // Checked against the recorded days, and today against the value Trading 212 gives now.
    const recorded = (await this.deps.values.points(environment, accountId === undefined ? {} : { account: accountId })).filter((point) => !point.estimated);
    const check = checkEstimates(result.days, [...recorded.filter((point) => point.date < today), { date: today, totalValue: account.totalValue }]);
    if (!check) {
      return { run: { ...base, status: "unavailable", missing: "unchecked", problem: "There is no day with both a record and an estimate to check the estimates against, so they are not used.", ...cutShort }, points: [] };
    }
    if (check.medianError > ESTIMATE_CHECK_LIMIT) {
      return {
        run: {
          ...base, status: "rejected", check, missing: "check",
          problem: `On the ${check.days} day(s) with both a record and an estimate, the estimates were ${percent(check.medianError)} off in the middle, more than the ${percent(ESTIMATE_CHECK_LIMIT)} allowed, so none are used. Splits, transfers, closes in another unit or missing history can do this.`,
          ...cutShort,
        },
        points: [],
      };
    }
    // A recorded day always wins: only the days before the first one are kept.
    const first = recorded[0]?.date;
    const points: ValuePoint[] = past.filter((day) => first === undefined || day.date < first)
      .map((day) => ({ date: day.date, totalValue: day.totalValue, invested: day.invested, at: `${day.date}T23:59:59.000Z`, estimated: true as const }));
    return {
      run: {
        ...base, status: "used", check,
        ...(points.length ? { from: points[0]!.date, to: points[points.length - 1]!.date, days: points.length } : { days: 0 }),
        ...reason,
        ...cutShort,
      },
      points,
    };
  }

  /**
   * The scheduler's run: for each account with keys whose recorded days do not reach back a year, at most once a day
   * (a run cut short is tried again after half an hour), within a longer budget than a request's.
   */
  async scheduled(now = new Date()): Promise<Array<{ environment: TradingEnvironment; status: EstimateRun["status"] }>> {
    const credentials = credentialStatus(this.deps.config);
    const done: Array<{ environment: TradingEnvironment; status: EstimateRun["status"] }> = [];
    const reach = dayOf(startOfDay(dayOf(now.getTime())) - ESTIMATE_DAYS * DAY_MS);
    for (const environment of ["demo", "live"] as const) {
      if (!credentials[environment]) continue;
      const first = (await this.deps.values.points(environment))[0]?.date;
      if (first !== undefined && first <= addDays(reach, COVER_SLACK_DAYS)) continue;
      if (!estimatesDue(await this.lastRun(environment), now, "scheduled")) continue;
      // One run in the half hour across processes sharing the store.
      const slot = await this.deps.store.increment(`value-estimate-slot:${environment}`, RETRY_MS.scheduled, now.getTime());
      if (slot.count > 1) continue;
      const run = await this.join(environment, () => this.run(environment, { budgetMs: SCHEDULED_BUDGET_MS, now }));
      done.push({ environment, status: run.status });
    }
    return done;
  }

  /**
   * The values a performance read draws for its window: the recorded days, and before them, when they do not reach
   * back to its start (or a year back for a longer one), the estimates, made now if they are due. With `estimates`
   * false, the recorded days alone, said to be so.
   */
  async forWindow(environment: TradingEnvironment, window: { from?: string; to: string }, options: { account?: number; summary?: AccountSummary; estimates?: boolean; now?: Date } = {}): Promise<{ points: ValuePoint[]; estimate?: ValueEstimate }> {
    const now = options.now ?? new Date();
    const account = options.account;
    const range = { ...(window.from ? { from: window.from } : {}), to: window.to, withStart: true, ...(account === undefined ? {} : { account }) };
    const recorded = () => this.deps.values.points(environment, range);
    const all = await this.deps.values.points(environment, account === undefined ? {} : { account });
    const reach = dayOf(startOfDay(dayOf(now.getTime())) - ESTIMATE_DAYS * DAY_MS);
    const fromDay = window.from ? dayOf(Date.parse(window.from)) : reach;
    const start = fromDay > reach ? fromDay : reach;
    if (all[0] && all[0].date <= addDays(start, COVER_SLACK_DAYS)) return { points: await recorded() };
    if (options.estimates === false) return { points: await recorded(), estimate: { status: "off" } };
    if (dayOf(Date.parse(window.to)) < reach) {
      return { points: await recorded(), estimate: { status: "unavailable", missing: "range", problem: `Estimates reach back a year, to ${reach}; this period ends before that.` } };
    }
    let run = await this.lastRun(environment);
    if (estimatesDue(run, now, "request", account)) {
      run = await this.join(environment, () => this.run(environment, { budgetMs: REQUEST_BUDGET_MS, now, ...(options.summary ? { account: options.summary } : {}) }));
    }
    if (!run || (account !== undefined && run.account !== undefined && run.account !== account)) return { points: await recorded() };
    const points = await this.deps.values.points(environment, { ...range, estimated: run.status === "used" });
    const estimated = points.filter((point) => point.estimated);
    const shared = {
      ...(run.check ? { check: { ...run.check, limit: ESTIMATE_CHECK_LIMIT } } : {}),
      estimatedAt: run.ranAt,
    };
    if (run.status === "used" && estimated.length) {
      return {
        points,
        estimate: { status: "used", from: estimated[0]!.date, to: estimated[estimated.length - 1]!.date, days: estimated.length, ...shared, ...(run.missing ? { missing: run.missing, problem: run.problem ?? "" } : {}) },
      };
    }
    if (run.status === "used") {
      return { points, estimate: { status: "unavailable", missing: run.missing ?? "range", problem: run.problem ?? "No estimated day falls in this period.", ...shared } };
    }
    return { points, estimate: { status: run.status, ...(run.missing ? { missing: run.missing } : {}), ...(run.problem ? { problem: run.problem } : {}), ...shared } };
  }
}
