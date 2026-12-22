// Estimated account values for the days before TradePilot began recording. Trading 212 gives today's holdings and
// cash, and its history keeps every fill, dividend and cash movement, so each earlier day's holdings and cash are
// today's with the records since taken back out. Valued at each day's close from the quote provider and that day's
// exchange rate, they give an estimated total value for the day. A day with something held that has no close or no
// rate is left empty rather than guessed. The estimates are kept as a series of their own (value-history.ts), and a
// recorded day always wins over an estimate.
//
// Before they are used, they are checked against the days that have a record (before there is any, against the value
// Trading 212 gives now): when the median gap is more than 2%, none are used, and the result says why. Shares
// transferred in or out are valued on their day as money in or out, for the time-weighted return. They are made when the
// performance view has too few recorded days, and at most once a day by the scheduler, within a time budget, from the
// same cached reads of closes as the holding page.

import type { AccountSummary, Instrument, Position, TradingEnvironment } from "../shared/contracts.js";
import type { HistoryDividendItem, HistoryOrderItem, HistoryTransactionItem, ValueEstimate, ValueEstimateMissing, ValuePoint } from "../shared/history.js";
import { ESTIMATE_CHECK_LIMIT } from "../shared/history.js";
import type { PricePoint } from "../shared/prices.js";
import { fillRule, scripDividendEntries, type FillRule } from "../shared/corporate-actions.js";
import { adjustCloses, freeShareSplits, freeSplitEvents, isSplitType, isTradeFill, restateSplits, signedFillQuantity, splitFactor, type ShareChange, type SplitEvent } from "../shared/splits.js";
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
import { minOf } from "../shared/numbers.js";
import { TRADING_ENVIRONMENTS } from "../shared/contracts.js";
import { addDays, DAY_MS, isoDay, startOfDay } from "../shared/day.js";
import { currencyOfAccount, unitsPerMajor } from "../shared/currency.js";

/** Estimates reach back a year from the start of today (UTC), as the holding page's closes do: one cached read. */
const ESTIMATE_DAYS = 365;
/**
 * A close or an exchange rate stands for the days after it up to this many: a weekend and a holiday, when markets
 * and currency dealing are shut, so the last close is the price. Further, the day is left empty.
 */
const STALE_DAYS = 4;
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
const REQUEST_BUDGET_MS = 4000;
const SCHEDULED_BUDGET_MS = 15_000;
/** A run that ran out of time, or failed, is tried again after this. */
const RETRY_MS = { request: 30_000, scheduled: 30 * 60_000 } as const;
/** Recorded days that begin within this of a period's start cover it. */
const COVER_SLACK_DAYS = 3;

const endOfDay = (date: string) => startOfDay(date) + DAY_MS - 1;
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits || 0;
const tickerOf = (item: HistoryOrderItem) => item.order?.ticker ?? item.order?.instrument?.ticker;
const percent = (value: number) => `${round(value * 100, 1)}%`;

/** A currency's major unit and how many of its own units make one: pence are hundredths of a pound. */
function major(currency: string): { code: string; scale: number } {
  return { code: currencyOfAccount(currency), scale: unitsPerMajor(currency) };
}

/**
 * Every day from `first` to `last` (YYYY-MM-DD), oldest first: weekends too, as the scheduler records them, so a
 * month's return runs to its last day. A weekend's holdings are valued at Friday's closes.
 */
export function everyDay(first: string, last: string): string[] {
  const days: string[] = [];
  for (let time = startOfDay(first); time <= startOfDay(last); time += DAY_MS) days.push(isoDay(time));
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

/**
 * Shares moved in (`amount` above 0) or out from outside the account, by a transfer (FOP, FOP_CORRECTION): their value
 * in the account currency at the day's close and exchange rate. The time-weighted return counts it as money paid in or
 * taken out, as a deposit or a withdrawal, not as a gain.
 */
export interface ShareFlow { at: string; amount: number; ticker: string }

/** What the estimates and the valuing of transfers read: the account, its fills, and the closes and rates. */
export interface MarketInput {
  accountCurrency: string;
  /** The shares held now, by ticker (today's units). */
  holdings: ReadonlyMap<string, number>;
  orders: HistoryOrderItem[];
  /** Each instrument's daily closes in its own currency and unit, as the provider gives them, or why there are none. */
  closes: ReadonlyMap<string, readonly PricePoint[] | ClosesMissing>;
  /** Each instrument's quote currency. */
  currencies: ReadonlyMap<string, string>;
  /** Each quote currency's daily rates, instrument units per account unit, oldest first. */
  rates: ReadonlyMap<string, readonly PricePoint[]>;
}

export interface EstimateInput extends MarketInput {
  /** When the holdings and cash were read: records after it are not in them, and are left out. */
  now: number;
  /** All the cash now: free, in pies and held for orders, so the total value less the holdings'. */
  cash: number;
  dividends: HistoryDividendItem[];
  transactions: HistoryTransactionItem[];
  /** The history holds every record from this time on; undefined when it holds every record since before the first day. */
  completeFrom?: number;
  /**
   * When the first recorded value was read: a transfer from then on falls between recorded days, so one that cannot be
   * valued does not stop the estimates before it.
   */
  recordedFrom?: number;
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

/** Why nothing is estimated on or before a day: the history (it stops, or misses a record), or shares that changed without a trade and cannot be rebuilt or valued. */
export type EstimateStopReason = "history" | "split";

export interface EstimateResult {
  /** Oldest first. */
  days: EstimatedDay[];
  gaps: EstimateGap[];
  /**
   * Nothing is estimated on or before this day, and why: the history stops (or leaves the cash below nothing), shares
   * changed without a trade, or a transfer cannot be valued.
   */
  stop?: { through: string; reason: EstimateStopReason; problem: string };
  splits: Array<SplitEvent & { ticker: string }>;
  /** Each transfer valued, oldest first: money in or out for the time-weighted return. */
  flows: ShareFlow[];
  /** The first day anything was held: the days before it, with no shares and no cash, are left out. */
  opened?: string;
}

/** Corporate actions that move shares in or out with no cash: the estimate takes them back out like a trade. */
const SHARES_ONLY_RULES: ReadonlySet<FillRule> = new Set(["free", "scrip", "spinOff", "exchange", "transfer"]);
/** Rebuilt cash below this (in the account currency) is below nothing: a record is missing from the history. */
const NEGATIVE_CASH = -1;
/** An account holding no shares and less cash than this is not opened yet. */
const EMPTY_CASH = 1;

/** A fill restated in today's units: across its splits, and across free shares read as a split. */
interface MarketFill { item: HistoryOrderItem; ticker: string; time: number; quantity: number }

/**
 * The fills in today's units, the closes in today's units, the rates, and a valuation of shares on a day. Fills before
 * a split count in today's units and the closes are put in today's units too; free shares on a holding whose closes
 * are restated for them are read as a split (shared/splits.ts, freeShareSplits): the shares before them count in
 * today's units and the free shares are not added again.
 */
function prepareMarket(input: MarketInput) {
  const restated = restateSplits(input.orders.filter((item) => item.fill && tickerOf(item)), (ticker) => ticker, { held: (key) => input.holdings.get(key) ?? 0 });
  const raw = new Map<string, PricePoint[]>();
  const closes = new Map<string, PricePoint[]>();
  for (const [ticker, read] of input.closes) {
    if (!Array.isArray(read)) continue;
    const priced = (read as PricePoint[]).filter((point) => point.close > 0).sort((a, b) => a.date.localeCompare(b.date));
    raw.set(ticker, priced);
    closes.set(ticker, adjustCloses(priced, restated.splits.filter((split) => split.ticker === ticker)));
  }
  const changes = new Map<string, Array<ShareChange & { item: HistoryOrderItem }>>();
  for (const item of restated.items) {
    const ticker = tickerOf(item)!;
    const list = changes.get(ticker) ?? [];
    list.push({ item, time: Date.parse(item.fill!.filledAt ?? ""), quantity: signedFillQuantity(item), free: fillRule(item.fill!.type) === "free" });
    changes.set(ticker, list);
  }
  const freeRead = new Set<HistoryOrderItem>();
  const freeSplits = new Map<string, SplitEvent[]>();
  for (const [ticker, list] of changes) {
    const read = freeShareSplits(list, input.holdings.get(ticker) ?? 0, raw.get(ticker) ?? []);
    if (!read.size) continue;
    for (const change of read.keys()) freeRead.add(change.item);
    freeSplits.set(ticker, freeSplitEvents(read));
  }
  const fills: MarketFill[] = [];
  for (const item of restated.items) {
    if (freeRead.has(item)) continue;
    const ticker = tickerOf(item)!;
    const time = Date.parse(item.fill!.filledAt ?? "");
    fills.push({ item, ticker, time, quantity: signedFillQuantity(item) * (Number.isFinite(time) ? splitFactor(freeSplits.get(ticker), time) : 1) });
  }
  const account = major(input.accountCurrency);
  const rateOn = (currency: string, date: string) => {
    const instrument = major(currency);
    if (instrument.code === account.code) return instrument.scale / account.scale;
    const series = input.rates.get(currency.toUpperCase());
    return series ? onOrBefore(series, date)?.close : undefined;
  };
  /** `quantity` shares (today's units) of `ticker` at the close and rate of `date`, in the account currency, or why not. */
  const valueOn = (ticker: string, quantity: number, date: string): number | { reason: "closes" | "rate"; problem: string } => {
    const close = onOrBefore(closes.get(ticker) ?? [], date);
    if (!close) return { reason: "closes", problem: `No close of ${ticker} on or just before ${date} is known.` };
    const currency = input.currencies.get(ticker);
    const rate = currency ? rateOn(currency, date) : undefined;
    if (!rate) return { reason: "rate", problem: `No exchange rate from ${input.accountCurrency} to ${currency ?? `${ticker}'s currency`} on or just before ${date} is known.` };
    return (quantity * close.close) / rate;
  };
  return { restated, closes, fills, rateOn, valueOn };
}

/** A fill that moved shares between accounts or brokers: a transfer (FOP, FOP_CORRECTION). */
const isTransfer = (fill: MarketFill) => fillRule(fill.item.fill?.type) === "transfer" && Math.abs(fill.quantity) > NO_SHARES && Number.isFinite(fill.time);

/**
 * Each transfer's value at its day's close and exchange rate (ShareFlow), oldest first, and the transfers that could not
 * be valued, with why: what the time-weighted return takes in and out beside the deposits and withdrawals.
 */
function valueTransfers(input: MarketInput & { now: number }): { flows: ShareFlow[]; unvalued: Array<{ ticker: string; at: string; reason: "closes" | "rate"; problem: string }> } {
  const market = prepareMarket(input);
  const flows: ShareFlow[] = [];
  const unvalued: Array<{ ticker: string; at: string; reason: "closes" | "rate"; problem: string }> = [];
  for (const fill of market.fills) {
    if (!isTransfer(fill) || fill.time > input.now) continue;
    const at = new Date(fill.time).toISOString();
    const value = market.valueOn(fill.ticker, fill.quantity, isoDay(fill.time));
    if (typeof value === "number") flows.push({ at, amount: round(value), ticker: fill.ticker });
    else unvalued.push({ ticker: fill.ticker, at, ...value });
  }
  flows.sort((a, b) => a.at.localeCompare(b.at));
  return { flows, unvalued };
}

/**
 * Each day's estimated value: today's holdings and cash with every record after the day taken back out, at the day's
 * closes and exchange rates. Fills before a split count in today's units, and the closes are put in today's units
 * too; so do the shares before free shares the closes are restated for. Corporate actions with a rule move shares and
 * no cash; a transfer's value is money in or out (`flows`), and one that cannot be valued stops the estimate before it.
 * A split whose ratio cannot be told, a corporate action with no rule and a fill without an amount in the account
 * currency stop the estimate before them; so do the start of the history read and cash rebuilt below nothing (a record
 * missing). The days before the account held anything are left out.
 */
export function estimateValues(input: EstimateInput): EstimateResult {
  const market = prepareMarket(input);
  interface Movement { time: number; ticker?: string; quantity: number; cash: number }
  const movements: Movement[] = [];
  const flows: ShareFlow[] = [];
  let block: { time: number; reason: EstimateStopReason; problem: string } | undefined;
  const blockAt = (time: number, reason: EstimateStopReason, problem: string) => { if (!block || time > block.time) block = { time, reason, problem }; };
  for (const marketFill of market.fills) {
    const { item, ticker, time, quantity } = marketFill;
    const fill = item.fill!;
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
      if (!SHARES_ONLY_RULES.has(rule)) {
        blockAt(time, "split", isSplitType(fill.type) ? `${ticker}'s split on ${isoDay(time)} has a ratio that cannot be told.` : `${ticker} changed by ${fill.type} on ${isoDay(time)}, which has no rule.`);
        continue;
      }
      movements.push({ time, ticker, quantity, cash: 0 });
      // Shares moved in or out from outside are money in or out for the return, at their value that day; without one,
      // nothing before them is estimated (a transfer between recorded days does not stop the estimates before them).
      if (rule === "transfer" && Math.abs(quantity) > NO_SHARES) {
        const value = market.valueOn(ticker, quantity, isoDay(time));
        if (typeof value === "number") flows.push({ at: new Date(time).toISOString(), amount: round(value), ticker });
        else if (input.recordedFrom === undefined || time < input.recordedFrom) blockAt(time, "split", `${ticker}'s transfer on ${isoDay(time)} cannot be valued: ${value.problem}`);
      }
      continue;
    }
    const net = fill.walletImpact?.netValue;
    if (typeof net !== "number" || !Number.isFinite(net)) {
      if (quantity) blockAt(time, "history", `A fill of ${ticker} on ${isoDay(time)} has no amount in the account currency.`);
      movements.push({ time, ticker, quantity, cash: 0 });
      continue;
    }
    movements.push({ time, ticker, quantity, cash: quantity < 0 ? Math.abs(net) : -Math.abs(net) });
  }
  // A dividend entry that is a scrip dividend's own record paid no cash: its shares are the scrip fill's.
  const scripEntries = scripDividendEntries(input.dividends, input.orders);
  for (const item of input.dividends) {
    if (scripEntries.has(item)) continue;
    const time = Date.parse(item.paidOn ?? "");
    if (Number.isFinite(time) && time <= input.now && typeof item.amount === "number" && Number.isFinite(item.amount)) movements.push({ time, quantity: 0, cash: item.amount });
  }
  for (const item of input.transactions) {
    const time = Date.parse(item.dateTime ?? "");
    if (Number.isFinite(time) && time <= input.now && typeof item.amount === "number" && Number.isFinite(item.amount)) movements.push({ time, quantity: 0, cash: transactionCash(item) });
  }
  movements.sort((a, b) => b.time - a.time);

  const quantities = new Map(input.holdings);
  let cash = input.cash;
  let next = 0;
  const days: EstimatedDay[] = [];
  const empty = new Set<string>();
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
      stop = { through: date, reason: "history", problem: `The history read reaches back to ${isoDay(input.completeFrom)}, so the days before it are not estimated.` };
      break;
    }
    if (block && end < block.time) { stop = { through: date, reason: block.reason, problem: block.problem }; break; }
    // Cash below nothing: a deposit or another record before this day is missing from the history.
    if (cash < NEGATIVE_CASH) {
      stop = { through: date, reason: "history", problem: `Going back through the history leaves ${round(cash)} ${input.accountCurrency} of cash at the end of ${date}, less than nothing: a deposit or another record before it is missing from the history, so the days up to it are not estimated.` };
      break;
    }
    let invested = 0;
    let holds = false;
    let gap: EstimateGap | undefined;
    for (const [ticker, quantity] of quantities) {
      if (Math.abs(quantity) < NO_SHARES) continue;
      holds = true;
      // More sold than the history shows bought: shares came in another way (a transfer, free shares).
      if (quantity < 0) { gap = { date, reason: "split", ticker }; break; }
      const read = input.closes.get(ticker);
      const series = market.closes.get(ticker);
      if (!series) { gap = { date, reason: read && !Array.isArray(read) ? (read as ClosesMissing).missing : "closes", ticker }; break; }
      const close = onOrBefore(series, date);
      if (!close) { gap = { date, reason: "closes", ticker }; break; }
      const currency = input.currencies.get(ticker);
      const rate = currency ? market.rateOn(currency, date) : undefined;
      if (!rate) { gap = { date, reason: "rate", ticker, ...(currency ? { currency } : {}) }; break; }
      invested += (quantity * close.close) / rate;
    }
    if (gap) { gaps.push(gap); continue; }
    if (!holds && cash < EMPTY_CASH) empty.add(date);
    days.push({ date, totalValue: round(cash + invested), invested: round(invested), cash: round(cash) });
  }
  days.reverse();
  // Before the account held anything there is nothing to value: a young account has no year of empty days, which
  // would read as a year of no change.
  let first = 0;
  while (first < days.length && empty.has(days[first]!.date)) first++;
  const kept = first ? days.slice(first) : days;
  const opened = first && kept.length ? kept[0]!.date : undefined;
  return {
    days: kept, gaps: (first ? gaps.filter((gap) => gap.date > days[first - 1]!.date) : gaps).reverse(),
    ...(stop ? { stop } : {}), splits: market.restated.splits, flows: flows.sort((a, b) => a.at.localeCompare(b.at)), ...(opened ? { opened } : {}),
  };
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
  /** The transfers of shares it valued, as money in or out for the time-weighted return. */
  flows?: ShareFlow[];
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
function reasonOf(result: EstimateResult, missing: Map<string, ClosesMissing>, accountCurrency: string, late: string[] = []): { missing?: ValueEstimateMissing; problem?: string } {
  if (late.length) return { missing: "later", problem: `${late.join(" ")} The estimates are made again in a moment.` };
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

  /**
   * The closes and rates of `tickers`, read as the holding page reads them (one cached read a year back) within
   * `deadline`: each instrument's closes four at a time, each currency's rates from the provider beside them (started
   * with the closes, so they share the time), the fills' own rates and today's from the holdings' valuation. `late`
   * names what ran out of time: closes not asked for, the instrument list or a currency's rates not in.
   */
  private async readMarket(environment: TradingEnvironment, input: { tickers: string[]; positions: Position[]; orders: HistoryOrderItem[]; accountCurrency: string; from: Date; today: string; deadline: number }):
    Promise<{ closes: Map<string, PricePoint[] | ClosesMissing>; missing: Map<string, ClosesMissing>; currencies: Map<string, string>; rates: Map<string, PricePoint[]>; late: string[] }> {
    const { tickers, positions, orders, accountCurrency, from, today, deadline } = input;
    const late: string[] = [];
    const held = new Map(positions.flatMap((position) => (position.instrument?.ticker && position.quantity > 0 ? [[position.instrument.ticker, position] as const] : [])));
    // The instrument list is needed for what is not held now; a list that did not come in time is read again soon.
    let instruments: Instrument[] = [];
    if (tickers.length) {
      const list = await settleWithin(this.deps.trading.instruments(environment).catch((): Instrument[] | null => null), LIST_WAIT_MS);
      if (list === undefined && tickers.some((ticker) => !held.has(ticker))) late.push("Trading 212's instrument list did not come in time.");
      instruments = list ?? [];
    }
    const listed = new Map(instruments.map((instrument) => [instrument.ticker, instrument]));
    const currencies = new Map<string, string>();
    for (const ticker of tickers) {
      const instrument = held.get(ticker)?.instrument as { currencyCode?: string; currency?: string } | undefined;
      const order = orders.find((item) => tickerOf(item) === ticker)?.order;
      const currency = listed.get(ticker)?.currencyCode ?? instrument?.currencyCode ?? instrument?.currency ?? order?.instrument?.currency ?? order?.currency;
      if (currency) currencies.set(ticker, currency.toUpperCase());
    }

    // Each currency's daily rates from the provider, asked for now so they come in while the closes are read.
    const todayRates = knownFxRates(positions, accountCurrency);
    const accountMajor = major(accountCurrency);
    const foreign = [...new Set(currencies.values())].filter((currency) => major(currency).code !== accountMajor.code);
    const fxReads = new Map(foreign.map((currency) => [currency, this.deps.quotes?.fxHistory
      ? this.deps.quotes.fxHistory(accountMajor.code, major(currency).code, from).catch((): PricePoint[] | null => null)
      : Promise.resolve(null)]));

    // Each instrument's closes from a year back, as the holding page reads them: one cached read for both.
    const missing = new Map<string, ClosesMissing>();
    const closes = new Map<string, PricePoint[] | ClosesMissing>();
    const read = async (ticker: string): Promise<PricePoint[] | ClosesMissing> => {
      const position = held.get(ticker);
      const instrument = listed.get(ticker) ?? position?.instrument;
      if (!instrument) return { missing: "closes", problem: `Trading 212 does not list ${ticker} at the moment.` };
      if (!this.deps.priceHistory) return { missing: "provider", problem: "No quote provider is configured, so there are no daily closes to value earlier days at." };
      const anchors = orders.flatMap((item) => (tickerOf(item) === ticker && item.fill?.filledAt && item.fill.price ? [{ at: item.fill.filledAt, price: item.fill.price }] : []));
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
    const rates = new Map<string, PricePoint[]>();
    for (const currency of foreign) {
      const instrument = major(currency);
      const implied = todayRates[currency];
      const answer = await settleWithin(fxReads.get(currency)!, Math.max(500, deadline - Date.now()));
      if (answer === undefined) late.push(`The daily ${accountMajor.code}/${instrument.code} rates did not come in time.`);
      let provider = answer?.map((point) => ({ date: point.date, close: (point.close * instrument.scale) / accountMajor.scale }));
      // Far from today's rate, it is another unit or the wrong way round: the fills' rates are used instead.
      const last = provider?.at(-1);
      if (last && implied && Math.abs(last.close / implied - 1) > FX_CHECK) provider = undefined;
      const fills = orders.flatMap((item) => {
        const ticker = tickerOf(item);
        const rate = ticker && currencies.get(ticker) === currency ? fillRate(item) : undefined;
        return rate && item.fill?.filledAt ? [{ date: item.fill.filledAt.slice(0, 10), rate }] : [];
      });
      rates.set(currency, rateSeries({ ...(provider ? { provider } : {}), fills, ...(implied ? { today: { date: today, rate: implied } } : {}) }));
    }
    if ([...missing.values()].some((item) => item.missing === "later")) late.unshift(`The closes of ${[...missing].filter(([, item]) => item.missing === "later").map(([ticker]) => ticker).join(", ")} are still being read.`);
    return { closes, missing, currencies, rates, late };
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

    const today = isoDay(now.getTime());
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
    // A read the rate limit cut short is not where the history ends: the run is made again soon.
    const cutShort = [orders, dividends, transactions].some((read) => read.limited);

    const held = new Map(positions.flatMap((position) => (position.instrument?.ticker && position.quantity > 0 ? [[position.instrument.ticker, position] as const] : [])));
    const traded = [...new Set(orders.items.flatMap((item) => { const ticker = item.fill ? tickerOf(item) : undefined; return ticker ? [ticker] : []; }))];
    const tickers = [...new Set([...held.keys(), ...traded])];
    // Closes from a few days before the first day: one on a weekend or a holiday takes the close before it.
    const closesFrom = new Date(from.getTime() - (STALE_DAYS + 1) * DAY_MS);
    const market = await this.readMarket(environment, { tickers, positions, orders: orders.items, accountCurrency, from: closesFrom, today, deadline });
    const { closes, missing, currencies, rates } = market;
    const lateWhy = [...market.late, ...(cutShort ? ["The history read was cut short by Trading 212's rate limit."] : [])];

    // The recorded days: the check, and where a transfer falls between recorded days.
    const recorded = (await this.deps.values.points(environment, accountId === undefined ? {} : { account: accountId })).filter((point) => !point.estimated);
    const recordedFrom = recorded.length ? Date.parse(recorded[0]!.at) : undefined;
    const yesterday = addDays(today, -1);
    const days = [...everyDay(isoDay(from.getTime()), yesterday), today];
    const result = estimateValues({
      accountCurrency, now: at, holdings: new Map([...held].map(([ticker, position]) => [ticker, position.quantity])), cash,
      orders: orders.items, dividends: dividends.items, transactions: transactions.items,
      ...(completeFrom === undefined ? {} : { completeFrom }), ...(recordedFrom !== undefined && Number.isFinite(recordedFrom) ? { recordedFrom } : {}),
      closes, currencies, rates, days,
    });
    const reason = reasonOf(result, missing, accountCurrency, lateWhy);
    const past = result.days.filter((day) => day.date < today);
    const flows = result.flows.length ? { flows: result.flows } : {};
    const late = lateWhy.length ? { late: true as const } : {};
    if (!past.length) {
      // Nothing held before today (a new account): no earlier day to estimate, rather than days that failed.
      const none = !result.stop && !result.gaps.length && (result.opened !== undefined || !result.days.length)
        ? { missing: "opened" as const, problem: `The account held nothing before ${result.opened ?? today}, so there is no earlier day to estimate.` }
        : { missing: "data" as const, problem: "No earlier day could be estimated." };
      return { run: { ...base, status: "unavailable", ...(reason.missing ? reason : none), ...flows, ...late }, points: [] };
    }
    // Checked against the recorded days; today, against the value Trading 212 gives now, only before there are any: the
    // provider's last close is not the price of the moment, so today's gap is the day's move as much as the estimate's.
    const before = recorded.filter((point) => point.date < today);
    const check = checkEstimates(result.days, before.length ? before : [{ date: today, totalValue: account.totalValue }]);
    if (!check) {
      return { run: { ...base, status: "unavailable", missing: "unchecked", problem: "There is no day with both a record and an estimate to check the estimates against, so they are not used.", ...flows, ...late }, points: [] };
    }
    if (check.medianError > ESTIMATE_CHECK_LIMIT) {
      return {
        run: {
          ...base, status: "rejected", check, missing: "check",
          problem: `On the ${check.days} day(s) with both a record and an estimate, the estimates were ${percent(check.medianError)} off in the middle, more than the ${percent(ESTIMATE_CHECK_LIMIT)} allowed, so none are used. Splits, transfers, closes in another unit or missing history can do this.`,
          ...flows, ...late,
        },
        points: [],
      };
    }
    // A recorded day always wins: only the days before the first one are kept.
    const first = recorded[0]?.date;
    const points: ValuePoint[] = past.filter((day) => first === undefined || day.date < first)
      .map((day) => ({ date: day.date, totalValue: day.totalValue, invested: day.invested, at: `${day.date}T23:59:59.000Z`, estimated: true as const }));
    const opened = !points.length && !reason.missing && result.opened && first !== undefined && result.opened >= first
      ? { missing: "opened" as const, problem: `The account held nothing before ${result.opened}, and every day since has a record, so there is nothing to estimate.` }
      : {};
    return {
      run: {
        ...base, status: "used", check,
        ...(points.length ? { from: points[0]!.date, to: points[points.length - 1]!.date, days: points.length } : { days: 0 }),
        ...reason, ...opened,
        ...flows, ...late,
      },
      points,
    };
  }

  /**
   * The transfers of shares among `orders` valued as money in or out (ShareFlow), for the time-weighted return over
   * recorded days as over estimated ones: those the last run of the account's estimates valued, and the rest at their
   * day's close and exchange rate, read now within `budgetMs`. `unvalued` counts those that could not be valued. With
   * no transfer among `orders`, nothing is read.
   */
  async transferFlows(environment: TradingEnvironment, orders: HistoryOrderItem[], options: { account?: number; summary?: AccountSummary; budgetMs?: number; now?: Date } = {}): Promise<{ flows: ShareFlow[]; unvalued: number }> {
    const now = options.now ?? new Date();
    const run = await this.lastRun(environment).catch(() => undefined);
    const known = run && (options.account === undefined || run.account === undefined || run.account === options.account) ? run.flows ?? [] : [];
    const seen = new Set(known.map((flow) => `${flow.ticker}|${flow.at}`));
    const fresh = orders.filter((item) => {
      const ticker = tickerOf(item);
      const time = Date.parse(item.fill?.filledAt ?? "");
      return ticker && Number.isFinite(time) && time <= now.getTime() && fillRule(item.fill?.type) === "transfer" && signedFillQuantity(item) !== 0 && !seen.has(`${ticker}|${new Date(time).toISOString()}`);
    });
    if (!fresh.length) return { flows: known, unvalued: 0 };
    const deadline = Date.now() + (options.budgetMs ?? REQUEST_BUDGET_MS);
    const { account, positions } = await this.readAccount(environment, options.summary);
    const accountCurrency = account.currency ?? "";
    if (!accountCurrency) return { flows: known, unvalued: fresh.length };
    const today = isoDay(now.getTime());
    const earliest = minOf(fresh.map((item) => Date.parse(item.fill!.filledAt!)));
    const from = new Date(Math.min(startOfDay(today) - ESTIMATE_DAYS * DAY_MS, startOfDay(isoDay(earliest)) - (STALE_DAYS + 1) * DAY_MS));
    const tickers = [...new Set(fresh.map((item) => tickerOf(item)!))];
    const market = await this.readMarket(environment, { tickers, positions, orders, accountCurrency, from, today, deadline });
    const holdings = new Map(positions.flatMap((position) => (position.instrument?.ticker && position.quantity > 0 ? [[position.instrument.ticker, position.quantity] as const] : [])));
    // Every fill of those instruments, so their splits and free shares restate the transfers in today's units.
    const valued = valueTransfers({ accountCurrency, holdings, orders: orders.filter((item) => tickers.includes(tickerOf(item) ?? "")), closes: market.closes, currencies: market.currencies, rates: market.rates, now: now.getTime() });
    const wanted = new Set(fresh.map((item) => `${tickerOf(item)}|${new Date(Date.parse(item.fill!.filledAt!)).toISOString()}`));
    const added = valued.flows.filter((flow) => wanted.has(`${flow.ticker}|${flow.at}`));
    return { flows: [...known, ...added].sort((a, b) => a.at.localeCompare(b.at)), unvalued: valued.unvalued.filter((item) => wanted.has(`${item.ticker}|${item.at}`)).length };
  }

  /**
   * The scheduler's run: for each account with keys whose recorded days do not reach back a year, at most once a day
   * (a run cut short is tried again after half an hour), within a longer budget than a request's.
   */
  async scheduled(now = new Date()): Promise<Array<{ environment: TradingEnvironment; status: EstimateRun["status"] }>> {
    const credentials = credentialStatus(this.deps.config);
    const done: Array<{ environment: TradingEnvironment; status: EstimateRun["status"] }> = [];
    const reach = isoDay(startOfDay(isoDay(now.getTime())) - ESTIMATE_DAYS * DAY_MS);
    for (const environment of TRADING_ENVIRONMENTS) {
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
    const reach = isoDay(startOfDay(isoDay(now.getTime())) - ESTIMATE_DAYS * DAY_MS);
    const fromDay = window.from ? isoDay(Date.parse(window.from)) : reach;
    const start = fromDay > reach ? fromDay : reach;
    if (all[0] && all[0].date <= addDays(start, COVER_SLACK_DAYS)) return { points: await recorded() };
    if (options.estimates === false) return { points: await recorded(), estimate: { status: "off" } };
    if (isoDay(Date.parse(window.to)) < reach) {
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
