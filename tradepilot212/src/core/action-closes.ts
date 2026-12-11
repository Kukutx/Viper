// The first-day closes a spin-off's cost is split by: for each instrument on either side, the quote provider's closes
// from a little before the day, the same read (and cache) as the holding page's price chart. Read within a few
// seconds; what does not come leaves that spin-off marked rather than the summary waiting.

import type { Instrument, TradingEnvironment } from "../shared/contracts.js";
import type { CloseOn } from "../shared/corporate-actions.js";
import type { PricePoint } from "../shared/prices.js";
import { eachLimited, settleWithin, type PriceHistoryRequest, type PriceHistoryResult } from "./price-history.js";
import type { TradingService } from "./trading-service.js";

const DAY_MS = 86_400_000;
/** Instruments whose closes are read at once. */
const CONCURRENCY = 4;
/** No new read starts after this long. */
const READ_BUDGET_MS = 5000;
/** The instrument list is waited for this long at most. */
const LIST_WAIT_MS = 3000;
/** A first close more than this many days after the day is not the first day's. */
const FIRST_DAY_SPAN = 7;

export interface ActionClosesDeps {
  config: { sampleData: boolean };
  trading: Pick<TradingService, "getDashboard" | "instruments" | "externalQuote">;
  priceHistory?: (request: PriceHistoryRequest) => Promise<PriceHistoryResult>;
  budgetMs?: number;
}

/** The first close on or after `day` within a week, from closes oldest first. */
export function firstCloseFrom(points: readonly PricePoint[], day: string): PricePoint | undefined {
  const found = points.find((point) => point.date >= day && point.close > 0);
  if (!found) return undefined;
  return Date.parse(`${found.date}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`) <= FIRST_DAY_SPAN * DAY_MS ? found : undefined;
}

/** The last close before `day` within a week, from closes oldest first. */
export function lastCloseBefore(points: readonly PricePoint[], day: string): PricePoint | undefined {
  const found = points.filter((point) => point.date < day && point.close > 0).at(-1);
  if (!found) return undefined;
  return Date.parse(`${day}T00:00:00Z`) - Date.parse(`${found.date}T00:00:00Z`) <= FIRST_DAY_SPAN * DAY_MS ? found : undefined;
}

/**
 * The closes for `wanted` (each instrument and the day its spin-off's first fill fell on), as a lookup of the first
 * close on or after a day (or the last before it) in the instrument's currency. An instrument Trading 212 does not
 * list, or whose closes did not come in time, has none.
 */
export async function readActionCloses(deps: ActionClosesDeps, environment: TradingEnvironment, wanted: ReadonlyArray<{ ticker: string; day: string }>): Promise<CloseOn> {
  const earliest = new Map<string, string>();
  for (const { ticker, day } of wanted) if (!earliest.has(ticker) || day < earliest.get(ticker)!) earliest.set(ticker, day);
  const read = new Map<string, { points: PricePoint[]; currency?: string }>();
  if (earliest.size && deps.priceHistory) {
    const [dashboard, instruments] = await Promise.all([
      deps.trading.getDashboard(environment, 15_000).catch(() => undefined),
      settleWithin(deps.trading.instruments(environment).catch((): Instrument[] => []), LIST_WAIT_MS),
    ]);
    const listed = new Map((instruments ?? []).map((instrument) => [instrument.ticker, instrument]));
    const held = new Map((dashboard?.positions ?? []).map((position) => [position.instrument.ticker, position]));
    const tickers = [...earliest.keys()];
    const deadline = Date.now() + (deps.budgetMs ?? READ_BUDGET_MS);
    const results = await eachLimited(tickers, CONCURRENCY, deadline, async (ticker) => {
      const position = held.get(ticker);
      const instrument = listed.get(ticker) ?? position?.instrument;
      if (!instrument) return undefined;
      const from = new Date(Date.parse(`${earliest.get(ticker)!}T00:00:00Z`) - 10 * DAY_MS);
      const result = await deps.priceHistory!({
        instrument,
        from,
        ...(position?.currentPrice ? { last: position.currentPrice } : {}),
        // The sample account's closes of an instrument it does not hold end at its sample quote.
        ...(deps.config.sampleData && !position?.currentPrice ? { quote: deps.trading.externalQuote(instrument).then((quote) => quote?.price).catch(() => undefined) } : {}),
      }).catch((): PriceHistoryResult => ({ missing: "data", problem: "" }));
      return "prices" in result ? { points: result.prices.points, ...(instrument.currencyCode ? { currency: instrument.currencyCode } : {}) } : undefined;
    }, async () => undefined);
    tickers.forEach((ticker, index) => { const found = results[index]; if (found) read.set(ticker, found); });
  }
  return (ticker, day, side = "from") => {
    const found = read.get(ticker);
    const point = found ? (side === "before" ? lastCloseBefore(found.points, day) : firstCloseFrom(found.points, day)) : undefined;
    return point ? { close: point.close, ...(found!.currency ? { currency: found!.currency } : {}) } : undefined;
  };
}
