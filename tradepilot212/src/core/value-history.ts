// A daily record of the account's total value. Trading 212's API reports only today's value, so the
// scheduler reads the account summary about once an hour and keeps the last value it saw each UTC
// day. Days the server was not running have no point. Values include deposits and withdrawals.
//
// Beside the recorded days, a separate `estimated:<series>` series keeps the values value-backfill.ts estimated for
// the days before recording began. A read asks for them with `estimated`, and a recorded day always wins.

import type { TradingEnvironment } from "../shared/contracts.js";
import type { ValuePoint } from "../shared/history.js";
import { credentialStatus, type RuntimeConfig } from "./config.js";
import { writeAll, type StateStore, type StateWrite } from "./state-store.js";
import type { TradingService } from "./trading-service.js";
import { TRADING_ENVIRONMENTS } from "../shared/contracts.js";
import { DAY_MS, isoDay } from "../shared/day.js";

const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * DAY_MS;
/** Points are kept for about six years. */
export const VALUE_KEEP_MS = 6 * 366 * DAY_MS;
const KEEP_MS = VALUE_KEEP_MS;
// One key per month keeps each stored value small (Durable Object values are capped).
export const valueMonthKey = (series: string, date: string) => `value-history:${series}:${date.slice(0, 7)}`;
const monthKey = valueMonthKey;
/** The simulated account keeps its own days, so switching to a real Demo account starts a clean record. */
export const valueSeries = (sampleData: boolean, environment: TradingEnvironment) => (sampleData && environment === "demo" ? "sample" : environment);
const round = (value: number) => Math.round(value * 100) / 100;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A recorded day and the Trading 212 account it was read from; the account id is not shown. */
export interface StoredPoint extends ValuePoint { account?: number }

/** Estimates are made again every day; ones left this long (the server stopped) go. */
const ESTIMATE_KEEP_MS = 30 * DAY_MS;

/** Whether a point is on the right side of a bound: a date compares whole days, a time compares when the value was read. */
function within(point: ValuePoint, bound: string | undefined, side: "from" | "to"): boolean {
  if (!bound) return true;
  const time = Date.parse(bound);
  if (DATE_ONLY.test(bound) || Number.isNaN(time)) return side === "from" ? point.date >= bound.slice(0, 10) : point.date <= bound.slice(0, 10);
  const read = Date.parse(point.at);
  return side === "from" ? read >= time : read <= time;
}

export class ValueHistory {
  constructor(private readonly deps: { config: RuntimeConfig; store: StateStore; trading: TradingService }) {}

  /** The simulated account keeps its own days, so switching to a real Demo account starts a clean record. */
  series(environment: TradingEnvironment): string {
    return valueSeries(this.deps.config.sampleData, environment);
  }

  /** Where the estimated days of an environment are kept: a series of their own, beside the recorded one. */
  private estimatedSeries(environment: TradingEnvironment): string {
    return `estimated:${this.series(environment)}`;
  }

  /** One scheduler tick: about once an hour per environment, record today's value. */
  async snapshot(now = new Date()): Promise<Array<{ environment: TradingEnvironment; point: ValuePoint }>> {
    const credentials = credentialStatus(this.deps.config);
    const recorded: Array<{ environment: TradingEnvironment; point: ValuePoint }> = [];
    const started = Date.now();
    for (const environment of TRADING_ENVIRONMENTS) {
      if (!credentials[environment]) continue;
      const slot = await this.deps.store.increment(`value-snapshot:${environment}`, HOUR_MS, now.getTime());
      if (slot.count > 1) continue;
      const account = await this.deps.trading.accountSummary(environment);
      if (typeof account.totalValue !== "number" || !Number.isFinite(account.totalValue)) continue;
      // The value is as of when Trading 212 answered: a read that starts before midnight UTC and ends after it belongs to the new day.
      const read = new Date(now.getTime() + Date.now() - started);
      const point: StoredPoint = {
        date: isoDay(read),
        totalValue: round(account.totalValue),
        ...(typeof account.cash?.availableToTrade === "number" ? { cash: round(account.cash.availableToTrade) } : {}),
        ...(typeof account.investments?.currentValue === "number" ? { invested: round(account.investments.currentValue) } : {}),
        at: read.toISOString(),
        ...(typeof account.id === "number" ? { account: account.id } : {}),
      };
      await this.record(environment, point);
      const { account: _account, ...shown } = point;
      recorded.push({ environment, point: shown });
    }
    return recorded;
  }

  /** Store a point, replacing any earlier one for the same day. */
  async record(environment: TradingEnvironment, point: StoredPoint): Promise<void> {
    const key = monthKey(this.series(environment), point.date);
    const month = ((await this.deps.store.get<StoredPoint[]>(key)) ?? []).filter((item) => item.date !== point.date);
    const points = [...month, point].sort((a, b) => a.date.localeCompare(b.date));
    await this.deps.store.put(key, points, Date.parse(point.at) + KEEP_MS);
  }

  /**
   * Keeps `points` as the estimated days of `account`, in place of any kept before: they are made whole each time.
   * Each is marked estimated and dated at the end of its day.
   */
  async replaceEstimates(environment: TradingEnvironment, account: number | undefined, points: ValuePoint[], now = Date.now()): Promise<void> {
    const series = this.estimatedSeries(environment);
    const months = new Map<string, StoredPoint[]>();
    for (const point of points) {
      const key = monthKey(series, point.date);
      months.set(key, [...(months.get(key) ?? []), { ...point, estimated: true, ...(account === undefined ? {} : { account }) }]);
    }
    // One batch, so a reader never finds the old estimates half replaced.
    const stale: StateWrite[] = (await this.deps.store.list(`value-history:${series}:`)).filter((entry) => !months.has(entry.key)).map((entry) => ({ key: entry.key, delete: true }));
    const kept: StateWrite[] = [...months].map(([key, month]) => ({ key, value: month.sort((a, b) => a.date.localeCompare(b.date)), expiresAt: now + ESTIMATE_KEEP_MS }));
    await writeAll(this.deps.store, [...stale, ...kept]);
  }

  /**
   * Recorded days from `from` to `to` (inclusive), oldest first. A date bound compares whole days; a
   * date-time bound compares when each value was read. Only one Trading 212 account's days are
   * returned: `account` when given, otherwise the account of the newest point. With `withStart`, a date-time `from`
   * also brings the last reading before it, from the week before: the value the window starts from, so the window's
   * first day has its move. A day's reading is its last, late in the UTC day, so in a zone at or west of UTC the
   * evening before a window's first local midnight would otherwise be left out. With `estimated`, the account's
   * estimated days before its first recorded day come first, marked as estimates: a recorded day always wins.
   */
  async points(environment: TradingEnvironment, range: { from?: string; to?: string; account?: number; withStart?: boolean; estimated?: boolean } = {}): Promise<ValuePoint[]> {
    const read = async (series: string) => (await this.deps.store.list<StoredPoint[]>(`value-history:${series}:`))
      .flatMap((entry) => entry.value)
      .sort((a, b) => a.date.localeCompare(b.date));
    const recorded = await read(this.series(environment));
    const estimates = range.estimated ? await read(this.estimatedSeries(environment)) : [];
    // A caller that knows the account asks for its days; otherwise the newest point names it.
    const current = range.account ?? recorded[recorded.length - 1]?.account ?? estimates[estimates.length - 1]?.account;
    const first = recorded.find((point) => point.account === current)?.date;
    const stored = [...estimates.filter((point) => point.account === current && (first === undefined || point.date < first)), ...recorded];
    const mine = stored.filter((point) => point.account === current && within(point, range.to, "to"));
    const inside = mine.filter((point) => within(point, range.from, "from"));
    const start = range.withStart && range.from && !DATE_ONLY.test(range.from) ? Date.parse(range.from) : NaN;
    const before = Number.isFinite(start) ? mine.filter((point) => Date.parse(point.at) < start && Date.parse(point.at) >= start - WEEK_MS).at(-1) : undefined;
    return (before ? [before, ...inside] : inside).map(({ account: _account, ...point }) => point);
  }
}
