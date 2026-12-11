// Every kind of fill Trading 212 lists (its Fill.type) in one table, with what each does to a holding's shares, to its
// cost and to shares leaving it, and the reading of an account's fills of one corporate action into one event. Trades
// and splits keep their own readers (shared/splits.ts reads splits); the other kinds are counted by fixed rules, which
// are estimates, and a kind no rule fits is counted as a trade, as before, and marks its own instrument.
//
// What Trading 212 documents is the enum alone (docs/api/trading212-public-api-v0.json, Fill.type). The rest is
// assumed, and each reader handles the fill defensively when it does not fit:
//
// - Sign. A corporate action's shares are signed as a trade's are: by the fill's quantity (fewer than 0 take shares
//   away) or by its order's side SELL. A kind that should only add shares (a distribution, a dividend in shares, a
//   spin-off's new line) and takes them away is counted as a trade and marks its instrument ("sign").
// - Price and netValue. A corporate action's `price` may be 0 and its `walletImpact.netValue` 0 or absent. Neither is
//   read as a cost, except for a scrip dividend (below) and the kinds no rule fits, which are counted as trades at
//   their netValue, as every corporate action was before.
// - Scrip dividend. The cash dividend given up is the fill's |netValue| when it is not 0; else, when the instrument is
//   priced in the account's currency (or in pence of a pound account), its shares times its price; otherwise unknown,
//   and its instrument is marked ("cost"). `fxRate`'s direction is not documented, so it is not used.
// - Spin-off. The new line's SPIN_OFF fills add its shares. The parent is the other instrument with SPIN_OFF fills
//   within a day that add no shares in all: its shares closed and reopened, as Trading 212 lists a split, or one fill
//   of no shares. Without exactly one such parent the new line's cost is unknown ("parent"), and a parent without a new
//   line keeps its cost and is marked ("counterpart").
// - Share exchange. The old instrument's STOCK_ACQUISITION fills take its shares away and the new one's add shares;
//   one of each within a day are paired, otherwise both are marked ("counterpart").
// - FOP. A free-of-payment transfer between brokers or accounts: in by a positive quantity, out by a negative. A price
//   on it is not a cost, so a transfer in always has an unknown cost ("cost"). FOP_CORRECTION corrects one the same way.
// - CUSTOM_STOCK_DISTRIBUTION is taken as a free distribution, as STOCK_DISTRIBUTION.
// - EQUITY_RIGHTS (rights received free or taken up for payment) and CASH_AND_STOCK_ACQUISITION (part cash, part
//   shares: a part disposal whose cost split is not given) cannot be told from the fill: no rule ("type").

import type { HistoryOrderItem } from "./history.js";
import { DAY_MS, isoDay, startOfDay } from "./day.js";

/**
 * How a kind of fill is counted. "trade" a buy or a sell; "split" the same holding in other units; "free" shares at
 * no cost; "scrip" shares bought with a dividend; "spinOff" a new line taking part of its parent's cost; "exchange"
 * shares for another instrument's, their cost carried over; "transfer" shares moved in or out, neither bought nor
 * sold; "undecided" no rule fits: counted as a trade and its instrument marked.
 */
export type FillRule = "trade" | "split" | "free" | "scrip" | "spinOff" | "exchange" | "transfer" | "undecided";

export interface FillKind {
  rule: FillRule;
  /** A buy or a sell: in the trade totals, turnover, the day's move, the price chart's marks and its order source. */
  trade: boolean;
  /** Shares it adds (or takes away, below 0); a split restates the holding in other units instead. */
  quantity: "signed" | "restate";
  /**
   * The cost of the shares it adds: "paid" its netValue; "none" nothing (the holding's cost is unchanged); "dividend"
   * the cash dividend given up; "parent" part of the parent's cost, by market values on the first day; "carried" the
   * cost of the shares given for them; "unknown" not known (a transfer in); "same" the holding's own, restated.
   */
  costIn: "paid" | "none" | "dividend" | "parent" | "carried" | "unknown" | "same";
  /**
   * What shares it takes away are: "sale" a disposal at its netValue; "atCost" moved out at the average cost, no
   * disposal; "carried" given for another instrument's, their cost passed on, no disposal; "same" restated; "none"
   * it should take none (if it does, it is counted as a trade and marked).
   */
  out: "sale" | "atCost" | "carried" | "same" | "none";
}

/** Trading 212's Fill.type values, each with its rule: the one table every reader of fills goes by. */
export const FILL_KINDS = {
  TRADE: { rule: "trade", trade: true, quantity: "signed", costIn: "paid", out: "sale" },
  STOCK_SPLIT: { rule: "split", trade: false, quantity: "restate", costIn: "same", out: "same" },
  STOCK_DISTRIBUTION: { rule: "free", trade: false, quantity: "signed", costIn: "none", out: "none" },
  CUSTOM_STOCK_DISTRIBUTION: { rule: "free", trade: false, quantity: "signed", costIn: "none", out: "none" },
  STOCK_DIVIDENDS: { rule: "free", trade: false, quantity: "signed", costIn: "none", out: "none" },
  SCRIP_STOCK_DIVIDENDS: { rule: "scrip", trade: false, quantity: "signed", costIn: "dividend", out: "none" },
  SPIN_OFF: { rule: "spinOff", trade: false, quantity: "signed", costIn: "parent", out: "none" },
  STOCK_ACQUISITION: { rule: "exchange", trade: false, quantity: "signed", costIn: "carried", out: "carried" },
  CASH_AND_STOCK_ACQUISITION: { rule: "undecided", trade: false, quantity: "signed", costIn: "paid", out: "sale" },
  FOP: { rule: "transfer", trade: false, quantity: "signed", costIn: "unknown", out: "atCost" },
  FOP_CORRECTION: { rule: "transfer", trade: false, quantity: "signed", costIn: "unknown", out: "atCost" },
  EQUITY_RIGHTS: { rule: "undecided", trade: false, quantity: "signed", costIn: "paid", out: "sale" },
} as const satisfies Record<string, FillKind>;

export type FillType = keyof typeof FILL_KINDS;

/** A kind Trading 212 adds later: counted as a trade and marked until it has a rule. */
const UNKNOWN_KIND: FillKind = { rule: "undecided", trade: false, quantity: "signed", costIn: "paid", out: "sale" };

/** A fill's kind by its type; one without a type is a trade. */
export function fillKind(type: string | undefined): FillKind {
  const key = (type ?? "").trim().toUpperCase();
  if (!key) return FILL_KINDS.TRADE;
  return (FILL_KINDS as Record<string, FillKind>)[key] ?? UNKNOWN_KIND;
}

export const fillRule = (type: string | undefined): FillRule => fillKind(type).rule;
/** A fill counted as a buy or a sell: one without a type, or of type TRADE. */
export const isTradeType = (type: string | undefined): boolean => fillKind(type).trade;

/**
 * Why a corporate action's rule could not be applied in full, so its instrument's figures are incomplete: "type" no
 * rule fits its kind; "sign" it took shares away where it should add them; "cost" the cost of the shares it added is
 * not known (a transfer in, a scrip dividend without its amount); "parent" a spin-off's parent was not found;
 * "counterpart" the other side of a spin-off or a share exchange was not found; "closes" no first-day closes to split
 * a spin-off's cost by; "notHeld" free shares of an instrument not held before (maybe a demerger, whose cost comes
 * from another holding), or more shares moved out than were held.
 */
export type CorporateActionProblem = "type" | "sign" | "cost" | "parent" | "counterpart" | "closes" | "notHeld";

/** Which side of a corporate action an instrument is on, where it has sides. */
export type CorporateActionRole = "in" | "out" | "parent" | "child" | "from" | "to";

/** One instrument's fills of one corporate action (one kind, within a day), as read. */
export interface CorporateAction {
  /** Unique among the events read: instrument key, kind and first fill. */
  id: string;
  /** The instrument (its ticker, or the key grouping its tickers) and the ticker it was read under. */
  key: string;
  ticker: string;
  /** The first of its fills (ISO). */
  at: string;
  /** Trading 212's Fill.type, upper case. */
  type: string;
  /** The rule it is counted by: its kind's, or "undecided" when it does not fit it ("sign"). */
  rule: FillRule;
  role?: CorporateActionRole;
  /** Shares it added in all, fewer than 0 taken away, and the shares its fills opened and closed. */
  quantity: number;
  opened: number;
  closed: number;
  /** A scrip dividend's cash dividend given up, in the account currency, when its fills tell it. */
  value?: number;
  /** The other side: a spin-off's parent or new lines, a share exchange's old or new instrument. */
  counterparts?: Array<{ id: string; key: string; ticker: string }>;
  /**
   * A spin-off's share of the parent's cost, from market values on the first day: each new line's own, and the
   * parent's for all its new lines together.
   */
  costShare?: number;
  problem?: CorporateActionProblem;
}

/** Shares as signed: fewer than 0 for a sale, told by its side or by the shares it took away. */
export function signedQuantity(quantity: number | undefined, side: string | undefined): number {
  const shares = Math.abs(quantity ?? 0);
  return String(side ?? "").toUpperCase() === "SELL" || (quantity ?? 0) < 0 ? -shares : shares;
}

/**
 * A scrip dividend's cash dividend given up, in the account currency: the fill's |netValue| when it is not 0, else
 * its shares times its price when the instrument is priced in the account's currency (or in pence of a pound
 * account); otherwise unknown.
 */
export function scripValue(fill: { quantity?: number; price?: number; netValue?: number; priceCurrency?: string; accountCurrency?: string }): number | undefined {
  if (fill.netValue !== undefined && Number.isFinite(fill.netValue) && Math.abs(fill.netValue) > EPSILON) return Math.abs(fill.netValue);
  const quantity = Math.abs(fill.quantity ?? 0);
  if (!(quantity > 0) || !fill.price || !(fill.price > 0)) return undefined;
  const priced = fill.priceCurrency?.toUpperCase();
  const account = fill.accountCurrency?.toUpperCase();
  if (!priced || !account) return undefined;
  if (priced === account) return quantity * fill.price;
  if (priced === "GBX" && account === "GBP") return (quantity * fill.price) / 100;
  return undefined;
}

/** A history fill as the reading needs it, under `key` (its ticker, or the key grouping its tickers). */
export function historyActionFill(item: HistoryOrderItem, key: (ticker: string) => string = (ticker) => ticker): ActionFill | undefined {
  const ticker = item.order?.ticker ?? item.order?.instrument?.ticker;
  if (!ticker || !item.fill) return undefined;
  const quantity = signedQuantity(item.fill.quantity ?? item.order?.filledQuantity, item.order?.side);
  const value = fillRule(item.fill.type) === "scrip"
    ? scripValue({
      quantity, ...(item.fill.price === undefined ? {} : { price: item.fill.price }),
      ...(item.fill.walletImpact?.netValue === undefined ? {} : { netValue: item.fill.walletImpact.netValue }),
      ...(item.order?.currency ?? item.order?.instrument?.currency ? { priceCurrency: item.order?.currency ?? item.order?.instrument?.currency } : {}),
      ...(item.fill.walletImpact?.currency ? { accountCurrency: item.fill.walletImpact.currency } : {}),
    })
    : undefined;
  return { key: key(ticker), ticker, time: Date.parse(item.fill.filledAt ?? ""), quantity, type: item.fill.type, ...(value === undefined ? {} : { value }) };
}

/** A dividend entry as the scrip check reads it. */
interface DividendEntry { ticker?: string; instrument?: { ticker?: string }; amount?: number; paidOn?: string }

/**
 * The dividend entries that are a scrip dividend's own record: on the same instrument, within a day of the scrip
 * dividend's fills, for the cash dividend its shares were taken for (within 1%, or a cent). Trading 212 does not say
 * whether a dividend taken in shares is also listed among the cash dividends; if it is, it is counted once, as the
 * scrip dividend, and not again as cash paid. Each scrip dividend accounts for one entry at most.
 */
export function scripDividendEntries<D extends DividendEntry>(dividends: readonly D[], orders: readonly HistoryOrderItem[]): Set<D> {
  const found = new Set<D>();
  const scrips: Array<{ ticker: string; time: number; value: number; used: boolean }> = [];
  for (const item of orders) {
    if (fillRule(item.fill?.type) !== "scrip") continue;
    const read = historyActionFill(item);
    if (!read || !(read.quantity > 0) || read.value === undefined || !Number.isFinite(read.time)) continue;
    // One scrip dividend's fills within a day add up.
    const same = scrips.find((scrip) => scrip.ticker === read.ticker && Math.abs(scrip.time - read.time) <= EVENT_MS);
    if (same) { same.value += read.value; same.time = Math.min(same.time, read.time); } else scrips.push({ ticker: read.ticker, time: read.time, value: read.value, used: false });
  }
  if (!scrips.length) return found;
  for (const dividend of dividends) {
    const ticker = dividend.ticker ?? dividend.instrument?.ticker;
    const time = Date.parse(dividend.paidOn ?? "");
    const amount = dividend.amount;
    if (!ticker || !Number.isFinite(time) || typeof amount !== "number" || !(amount > 0)) continue;
    const scrip = scrips.find((candidate) => !candidate.used && candidate.ticker === ticker && Math.abs(candidate.time - time) <= EVENT_MS
      && Math.abs(candidate.value - amount) <= Math.max(0.01, candidate.value * 0.01));
    if (scrip) { scrip.used = true; found.add(dividend); }
  }
  return found;
}

/** A fill as the reading needs it. */
export interface ActionFill {
  key: string;
  ticker: string;
  time: number;
  /** Shares added, fewer than 0 taken away. */
  quantity: number;
  type: string | undefined;
  /** For a scrip dividend: the cash dividend this fill was taken for, in the account currency, when it tells it. */
  value?: number;
}

/** A close for a spin-off's first day, in the instrument's own unit and currency. */
export interface DayClose { close: number; currency?: string }

/**
 * The first close of an instrument on or after a day, within a week (`side` "from", the default), or with "before" its
 * last close before the day, within a week: what a spin-off's cost is split by.
 */
export type CloseOn = (ticker: string, day: string, side?: "from" | "before") => DayClose | undefined;

export interface CorporateActionsRead<T> {
  /** Every event, oldest first. */
  events: CorporateAction[];
  /** The event each fill of one belongs to; trades and splits have none. */
  eventOf: Map<T, CorporateAction>;
}

/** One action's fills are listed within this of its first. */
const EVENT_MS = DAY_MS;
const EPSILON = 1e-9;

/** A close and its currency in comparable terms: pence as pounds. */
function comparable(point: DayClose): { value: number; currency?: string } {
  const currency = point.currency?.toUpperCase();
  return currency === "GBX" ? { value: point.close / 100, currency: "GBP" } : { value: point.close, ...(currency ? { currency } : {}) };
}

/**
 * The corporate actions among fills: each instrument's fills of one kind within a day are one event, with its rule
 * and side. Spin-offs and share exchanges are paired across instruments within a day. `closeOn(ticker, day)` gives the
 * first close on or after a day (and the last before it), to split a spin-off's cost by market values; `held(key, time)` the shares held just
 * before a time, for a parent listed without its own shares.
 */
export function readCorporateActions<T>(
  fills: readonly T[],
  read: (fill: T) => ActionFill | undefined,
  options: { closeOn?: CloseOn; held?: (key: string, time: number) => number | undefined } = {},
): CorporateActionsRead<T> {
  const groups = new Map<string, Array<{ fill: T; row: ActionFill }>>();
  for (const fill of fills) {
    const row = read(fill);
    if (!row || !Number.isFinite(row.time) || !Number.isFinite(row.quantity)) continue;
    const rule = fillRule(row.type);
    if (rule === "trade" || rule === "split") continue;
    const kind = `${row.key}\u0000${(row.type ?? "").trim().toUpperCase()}`;
    const list = groups.get(kind) ?? [];
    list.push({ fill, row });
    groups.set(kind, list);
  }
  const events: CorporateAction[] = [];
  const eventOf = new Map<T, CorporateAction>();
  for (const list of groups.values()) {
    list.sort((a, b) => a.row.time - b.row.time);
    for (let index = 0; index < list.length;) {
      const first = list[index]!.row;
      const members: Array<{ fill: T; row: ActionFill }> = [];
      for (; index < list.length && list[index]!.row.time - first.time <= EVENT_MS; index++) members.push(list[index]!);
      let quantity = 0, opened = 0, closed = 0, value: number | undefined = 0;
      for (const { row } of members) {
        quantity += row.quantity;
        if (row.quantity > 0) opened += row.quantity; else closed -= row.quantity;
        value = value === undefined || row.value === undefined || !Number.isFinite(row.value) ? undefined : value + row.value;
      }
      const type = (first.type ?? "").trim().toUpperCase();
      const at = new Date(first.time).toISOString();
      const event: CorporateAction = { id: `${first.key}|${type}|${at}`, key: first.key, ticker: first.ticker, at, type, rule: fillRule(type), quantity, opened, closed };
      classify(event, value);
      events.push(event);
      for (const { fill } of members) eventOf.set(fill, event);
    }
  }
  events.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  pair(events, "spinOff", (event) => event.role === "parent", (event) => event.role === "child", (parents, children) => {
    if (parents.length === 1 && children.length) {
      const parent = parents[0]!;
      link(parent, children);
      for (const child of children) link(child, [parent]);
      splitCost(parent, children, options);
    } else {
      for (const child of children) child.problem ??= "parent";
      for (const parent of parents) parent.problem ??= "counterpart";
    }
  });
  pair(events, "exchange", (event) => event.role === "from", (event) => event.role === "to", (froms, tos) => {
    if (froms.length === 1 && tos.length === 1) {
      link(froms[0]!, tos);
      link(tos[0]!, froms);
    } else {
      for (const event of [...froms, ...tos]) event.problem ??= "counterpart";
    }
  });
  return { events, eventOf };
}

/** An event's side and rule from its shares, and what it cannot be counted by. */
function classify(event: CorporateAction, value: number | undefined): void {
  const adds = event.quantity > EPSILON;
  const takes = event.quantity < -EPSILON;
  const unexpected = () => { event.rule = "undecided"; event.problem = "sign"; };
  switch (event.rule) {
    case "free":
      if (takes) unexpected();
      break;
    case "scrip":
      if (takes) unexpected();
      else if (adds) {
        if (value !== undefined && value > 0) event.value = Math.round(value * 100) / 100;
        else event.problem = "cost";
      }
      break;
    case "transfer":
      if (adds) { event.role = "in"; event.problem = "cost"; } else if (takes) event.role = "out";
      break;
    case "spinOff":
      if (takes) unexpected();
      else event.role = adds ? "child" : "parent";
      break;
    case "exchange":
      if (adds) event.role = "to"; else if (takes) event.role = "from";
      break;
    default:
      event.problem = "type";
  }
}

/** The events of one rule within a day of each other, split into two sides for `settle`. */
function pair(events: CorporateAction[], rule: FillRule, left: (event: CorporateAction) => boolean, right: (event: CorporateAction) => boolean,
  settle: (lefts: CorporateAction[], rights: CorporateAction[]) => void): void {
  const sided = events.filter((event) => event.rule === rule && (left(event) || right(event)));
  for (let index = 0; index < sided.length;) {
    const start = Date.parse(sided[index]!.at);
    const cluster: CorporateAction[] = [];
    for (; index < sided.length && Date.parse(sided[index]!.at) - start <= EVENT_MS; index++) cluster.push(sided[index]!);
    settle(cluster.filter(left), cluster.filter(right));
  }
}

function link(event: CorporateAction, others: CorporateAction[]): void {
  event.counterparts = others.map((other) => ({ id: other.id, key: other.key, ticker: other.ticker }));
}

/**
 * A spin-off's cost split, as HMRC apportions it: each new line takes the share of the parent's cost that its value
 * is of the parent's and the new lines' together, at the first closes on or after the day. Its first fill may be
 * stamped the evening before its first day, as a split's can, so the closes from its day and from the next are both
 * tried, and the ones that keep the value of the parent's shares before the day best (the parent's and the new lines'
 * together against the parent's last close before it) are taken; without a close before it, those from its day.
 * Without closes, or with closes in currencies that do not compare, the parent and its new lines are marked "closes".
 */
function splitCost(parent: CorporateAction, children: CorporateAction[], options: { closeOn?: CloseOn; held?: (key: string, time: number) => number | undefined }): void {
  const mark = () => { for (const event of [parent, ...children]) event.problem ??= "closes"; };
  if (!options.closeOn) return mark();
  const closeOn = options.closeOn;
  const shares = parent.opened > EPSILON ? parent.opened : options.held?.(parent.key, Date.parse(parent.at));
  if (!shares || !(shares > EPSILON)) return mark();
  let best: { parent: number; values: number[]; gap: number } | undefined;
  for (const offset of [0, 1]) {
    const dayOf = (event: CorporateAction) => isoDay(startOfDay(event.at.slice(0, 10)) + offset * EVENT_MS);
    const parentClose = closeOn(parent.ticker, dayOf(parent));
    if (!parentClose || !(parentClose.close > 0)) continue;
    const base = comparable(parentClose);
    const values: number[] = [];
    for (const child of children) {
      const close = closeOn(child.ticker, dayOf(child));
      if (!close || !(close.close > 0)) break;
      const own = comparable(close);
      if (own.currency && base.currency && own.currency !== base.currency) break;
      values.push(child.quantity * own.value);
    }
    if (values.length < children.length) continue;
    const after = shares * base.value + values.reduce((sum, value) => sum + value, 0);
    const before = closeOn(parent.ticker, dayOf(parent), "before");
    const gap = before && before.close > 0 ? Math.abs(Math.log(after / (shares * comparable(before).value))) : Infinity;
    if (!best || gap < best.gap) best = { parent: shares * base.value, values, gap };
  }
  if (!best) return mark();
  const { values } = best;
  const total = best.parent + values.reduce((sum, value) => sum + value, 0);
  children.forEach((child, index) => { child.costShare = Math.round((values[index]! / total) * 1e6) / 1e6; });
  parent.costShare = Math.round(children.reduce((sum, child) => sum + (child.costShare ?? 0), 0) * 1e6) / 1e6;
}

/** The instruments and days whose first closes split a spin-off's cost: both sides of each spin-off paired. */
export function spinOffCloseDays(events: readonly CorporateAction[]): Array<{ ticker: string; day: string }> {
  return events.filter((event) => event.rule === "spinOff" && event.counterparts?.length && (event.role === "parent" || event.role === "child"))
    .map((event) => ({ ticker: event.ticker, day: event.at.slice(0, 10) }));
}

/** Whether an event's figures are incomplete: its rule could not be applied in full. */
export const actionIncomplete = (event: Pick<CorporateAction, "problem">): boolean => event.problem !== undefined;
