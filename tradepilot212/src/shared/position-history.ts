// A holding's value on each day of its closes, beside the net put in: the shares held at the first close at that close,
// plus what was bought since, less what was sold, at their fill prices. The gap between the two lines is what the price
// did for the position. Trading 212 reports only today's shares, so each day's are today's less the buys after it plus
// the sells after it. Amounts are in the account currency, at today's exchange rate where it is known.

import { isTradeType } from "./corporate-actions.js";
import type { HoldingDetail } from "./holding.js";
import type { PricePoint } from "./prices.js";
import { adjustCloses, freeShareSplits, freeSplitEvents, splitFactor } from "./splits.js";

/**
 * How a fill that was not a trade counts in the net put in (shared/corporate-actions.ts): "free" shares at no cost (a
 * bonus issue, a stock dividend, a distribution); "close" shares moved in or out at that day's close (a transfer, a
 * spin-off's new line, an exchange's shares), as if put in or taken out; "cost" shares bought with a dividend (scrip),
 * at its price, the dividend given up per share.
 */
export type PositionFillKind = "free" | "close" | "cost";

export interface PositionFill {
  at: string;
  /** Shares, positive for a buy and negative for a sell. */
  quantity: number;
  /** In the instrument's unit; not read for "free" and "close". */
  price: number;
  /** A corporate action rather than a trade. */
  kind?: PositionFillKind;
}

export interface PositionDay {
  date: string;
  shares: number;
  /** The shares at that day's close. */
  value: number;
  /** The net put in: the shares at the start at the first close, plus the buys since, less the sells, at their fill prices. */
  base: number;
}

export interface PositionHistory {
  days: PositionDay[];
  startShares: number;
  /** The value on the last day less its base: what the price did for the position over the closes. */
  gain: number;
  /** Older fills were not read, so it starts on the day of the oldest one read. */
  shortened?: true;
  /** Today's exchange rate is not known (nothing in the instrument's currency is held), so amounts are at its fills'. */
  fillRates?: true;
  /**
   * The rules the corporate actions within the closes were counted by: as the fill kinds, and "parent" for a spin-off
   * whose new line took part of the value, which shows as a fall.
   */
  counted?: Array<PositionFillKind | "parent">;
}

/**
 * Why there is no history: "quantity" when going back through the fills leaves fewer than no shares (shares moved out
 * without a fill), "split" when the closes or the fill prices jump as across a split, "fills" when fills were read
 * without a price or date, "action" when a fill was a corporate action no rule counts.
 */
export type PositionProblem = "quantity" | "split" | "fills" | "action";

/** Fewer shares than this are none. */
const NO_SHARES = 1e-6;
/** Two closes in a row this far apart, or a fill this far from its day's close, look like a split. */
const SPLIT_JUMP = { up: 1.8, down: 0.55 };
const FILL_OFF = { up: 1.4, down: 0.7 };

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits || 0;

/**
 * The position's days from its closes and fills; a problem when they do not add up, and undefined with fewer than two
 * closes or no shares on any of them. `rate` is instrument units per account unit. A fill counts at the close of its
 * UTC date, so one after the close shows a day early; shares moved in without a fill count as held from the start.
 * A corporate action's shares count by their kind: free at nothing, moved at their day's close, scrip at their price.
 */
export function positionHistory(input: { closes: PricePoint[]; fills: PositionFill[]; quantity: number; rate: number }): PositionHistory | "quantity" | "split" | undefined {
  const closes = input.closes.filter((point) => point.close > 0);
  if (closes.length < 2 || !(input.rate > 0)) return undefined;
  const dayOf = (at: string) => at.slice(0, 10);
  const fills = input.fills.filter((fill) => Number.isFinite(fill.quantity) && fill.quantity !== 0 && (fill.kind === "free" || fill.kind === "close" || fill.price > 0) && dayOf(fill.at) >= closes[0]!.date);
  // Closes not adjusted for a split jump on its day; adjusted ones sit far from the fills' prices before it.
  for (let index = 1; index < closes.length; index++) {
    const ratio = closes[index]!.close / closes[index - 1]!.close;
    if (ratio >= SPLIT_JUMP.up || ratio <= SPLIT_JUMP.down) return "split";
  }
  const closeOf = (date: string) => closes.filter((point) => point.date <= date).at(-1)!;
  for (const fill of fills) {
    if (fill.kind) continue;
    const ratio = fill.price / closeOf(dayOf(fill.at)).close;
    if (ratio >= FILL_OFF.up || ratio <= FILL_OFF.down) return "split";
  }
  // What each fill put in (or took out), in the instrument's unit.
  const putIn = (fill: PositionFill) => fill.quantity * (fill.kind === "free" ? 0 : fill.kind === "close" ? closeOf(dayOf(fill.at)).close : fill.price);
  // Shares at the first close: today's, less every fill after that day.
  const after = (date: string) => fills.filter((fill) => dayOf(fill.at) > date).reduce((sum, fill) => sum + fill.quantity, 0);
  let startShares = input.quantity - after(closes[0]!.date);
  if (Math.abs(startShares) < NO_SHARES) startShares = 0;
  const startValue = (startShares * closes[0]!.close) / input.rate;
  const days: PositionDay[] = [];
  for (const point of closes) {
    let shares = input.quantity - after(point.date);
    if (Math.abs(shares) < NO_SHARES) shares = 0;
    if (shares < 0) return "quantity";
    const traded = fills.filter((fill) => dayOf(fill.at) > closes[0]!.date && dayOf(fill.at) <= point.date).reduce((sum, fill) => sum + putIn(fill), 0);
    days.push({ date: point.date, shares: round(shares, 8), value: round((shares * point.close) / input.rate), base: round(startValue + traded / input.rate) });
  }
  if (!days.some((day) => day.shares > 0)) return undefined;
  const last = days[days.length - 1]!;
  const counted = [...new Set(fills.filter((fill) => fill.kind && dayOf(fill.at) > closes[0]!.date).map((fill) => fill.kind!))];
  return { days, startShares: round(startShares, 8), gain: round(last.value - last.base), ...(counted.length ? { counted } : {}) };
}

/** The most fills the holding page keeps; with this many, older ones in the year may be missing. */
const MAX_READ_FILLS = 200;

/**
 * The position history of a holding page: its closes, its fills of the year and today's shares, at the rate Trading
 * 212's own valuation implies (sold out, today's rate from another holding in its currency, else its fills' rate).
 * When older fills were not read, it starts on the day of the oldest one read: every fill after that day is known.
 * Corporate actions count by their rules (shared/corporate-actions.ts); one no rule counts leaves the chart out.
 */
export function holdingPositionHistory(data: HoldingDetail): PositionHistory | PositionProblem | undefined {
  const history = data.history;
  if (!data.prices || data.prices.points.length < 2 || !history) return undefined;
  // A split read is the same holding in other units: its own fills are left out, and the fills and closes before it
  // counted in today's. A corporate action no rule counts leaves the shares before it unknown.
  const actions = history.corporateActions ?? [];
  if (history.fillsNotTrades || actions.some((action) => action.rule === "undecided")) return "action";
  const traded = history.fills.filter((fill) => isTradeType(fill.fillType));
  if (history.fillsUnpriced || traded.some((fill) => fill.quantity && (!fill.filledAt || !fill.price))) return "fills";
  const position = data.position;
  const value = (position?.walletImpact as { currentValue?: unknown } | undefined)?.currentValue;
  let rate: number | undefined;
  let fillRates = false;
  if (position && position.quantity > 0 && typeof value === "number" && value > 0 && position.currentPrice > 0) {
    rate = (position.quantity * position.currentPrice) / value;
  } else if (data.accountRate && data.accountRate > 0) {
    rate = data.accountRate;
  } else {
    const rated = traded.filter((fill) => fill.price && fill.quantity && fill.netValue);
    const local = rated.reduce((sum, fill) => sum + Math.abs(fill.quantity! * fill.price!), 0);
    const account = rated.reduce((sum, fill) => sum + Math.abs(fill.netValue!), 0);
    if (local > 0 && account > 0) [rate, fillRates] = [local / account, true];
  }
  if (!rate) return undefined;
  const today = (at: string, quantity: number, price: number, kind?: PositionFillKind): PositionFill => {
    const factor = splitFactor(history.splits, Date.parse(at));
    return { at, quantity: quantity * factor, price: price / factor, ...(kind ? { kind } : {}) };
  };
  const read: PositionFill[] = [
    ...traded.flatMap((fill) => {
      if (!fill.filledAt || !fill.price || !fill.quantity) return [];
      const sell = String(fill.side ?? "").toUpperCase() === "SELL" || fill.quantity < 0;
      return [today(fill.filledAt, sell ? -Math.abs(fill.quantity) : Math.abs(fill.quantity), fill.price)];
    }),
    ...(history.olderFills ?? []).map((fill) => today(fill.filledAt, fill.side === "SELL" ? -fill.quantity : fill.quantity, fill.price)),
    ...actions.flatMap((action) => {
      if (!action.quantity) return [];
      if (action.rule === "free") return [today(action.at, action.quantity, 0, "free")];
      // Bought with the dividend given up: its price is the dividend per share, in the instrument's unit.
      if (action.rule === "scrip" && action.value !== undefined && action.quantity > 0) return [today(action.at, action.quantity, (action.value * rate!) / action.quantity, "cost")];
      return [today(action.at, action.quantity, 0, "close")];
    }),
  ];
  // Free shares on a holding whose closes are restated for them are read as a split (shared/splits.ts): the shares and
  // prices before them in today's units, and the free shares not added again.
  const changes = read.map((fill) => ({ fill, time: Date.parse(fill.at), quantity: fill.quantity, free: fill.kind === "free" }));
  const freeRead = freeShareSplits(changes, position?.quantity ?? 0, data.prices.points);
  const freeSplits = freeSplitEvents(freeRead);
  const restated = new Set([...freeRead.keys()].map((change) => change.fill));
  const fills = freeSplits.length
    ? read.flatMap((fill) => {
      if (restated.has(fill)) return [];
      const factor = splitFactor(freeSplits, Date.parse(fill.at));
      return [factor === 1 ? fill : { ...fill, quantity: fill.quantity * factor, price: fill.price / factor }];
    })
    : read;
  let closes = adjustCloses(data.prices.points, history.splits);
  const shortened = history.fillsTruncated || history.fills.length + (history.olderFills?.length ?? 0) >= MAX_READ_FILLS;
  if (shortened) {
    if (!read.length) return "fills";
    const oldest = read.reduce((day, fill) => (fill.at.slice(0, 10) < day ? fill.at.slice(0, 10) : day), read[0]!.at.slice(0, 10));
    closes = closes.filter((point) => point.date >= oldest);
  }
  const drawn = positionHistory({ closes, fills, quantity: position?.quantity ?? 0, rate });
  if (!drawn || typeof drawn !== "object") return drawn;
  // A spin-off's parent keeps its shares; the value its new line took shows as a fall.
  const parent = closes.length > 0 && actions.some((action) => action.rule === "spinOff" && action.role === "parent" && action.at.slice(0, 10) > closes[0]!.date);
  // Free shares read as a split still came at nothing: the note names their rule.
  const freeInside = closes.length > 0 && [...restated].some((fill) => fill.at.slice(0, 10) > closes[0]!.date);
  const counted = [...new Set([...(drawn.counted ?? []), ...(freeInside ? ["free" as const] : []), ...(parent ? ["parent" as const] : [])])];
  const { counted: _counted, ...rest } = drawn;
  return { ...rest, ...(shortened ? { shortened: true as const } : {}), ...(fillRates ? { fillRates: true as const } : {}), ...(counted.length ? { counted } : {}) };
}
