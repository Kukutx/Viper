// UK share matching, as HMRC matches the shares a sale disposes of: first with shares of the same company bought on
// the same day, then with shares bought in the 30 days after it (earliest first), and only then with the "section
// 104" pool of everything bought before, at its average cost (TCGA 1992 s.104–106A). Trading 212's realised P/L is
// against the average price of what is held, so the two differ when shares are bought back within 30 days, or bought
// and sold on one day. An estimate: amounts are Trading 212's in the account currency. A split is the same holding in
// other units (s.127): the fills before it are counted in today's units (shared/splits.ts). Other corporate actions
// are counted by the rules of shared/corporate-actions.ts: free shares join the pool at no cost (s.126), scrip
// dividend shares are bought for the dividend given up (s.142), a spin-off's new shares join their own pool with part
// of the parent's cost by first-day market values (s.136), shares received in a share exchange take over the cost of
// those given (s.135), and transfers in or out are neither purchases nor sales. One that cannot be counted by a rule
// is matched as a trade and marks only its instrument. Transfers and shares bought before the history read are found
// by setting each instrument's fills against the shares held now.

import { fillKind, historyActionFill, readCorporateActions, type CorporateAction, type CorporateActionProblem, type CorporateActionsRead, type CloseOn } from "../shared/corporate-actions.js";
import type { HistoryOrderItem, UkCorporateAction, UkMatching, UkMatchingTicker } from "../shared/history.js";
import { restateSplits, signedFillQuantity } from "../shared/splits.js";
import { localDay } from "../shared/time-zone.js";

const UK_ZONE = "Europe/London";
const EPSILON = 1e-9;
const DAY_MS = 86_400_000;

interface Day {
  day: string;
  /** Shares bought on the day and not yet matched, and what they cost. */
  bought: number;
  cost: number;
  /** Shares sold on the day and not yet matched, what the sales paid in, and how they were matched so far. */
  sold: number;
  soldTotal: number;
  proceeds: number;
  matched: { sameDay: number; thirtyDay: number; pool: number; cost: number };
  /** A sale without an account-currency value, or one matched with a buy without one: its gain is not known. */
  unvalued: boolean;
  /**
   * A sale matched with a pool whose cost a corporate action that could not be counted in full left unsure (free shares
   * with none held, a spin-off whose cost was not split): its gain is counted, and its instrument marked.
   */
  flagged: boolean;
  /** A buy of the day had no account-currency value. */
  buyUnvalued: boolean;
  /** When the day's sales filled, to tell whether they fall in the tax year, and Trading 212's realised P/L for them. */
  saleTimes: number[];
  realised: number;
  /**
   * Corporate actions of the day, neither purchases nor sales: shares that join the pool (free shares, a transfer in,
   * a spin-off's or an exchange's new shares, at a cost given, carried from another instrument, or unknown), shares
   * that leave it at its average cost (a transfer out, shares given in an exchange), and cost that leaves it for a
   * spin-off's new lines.
   */
  poolIn: Array<{ id: string; quantity: number; cost?: number; carried?: string; free?: true; transfer?: true }>;
  /** `correction`: a transfer correction (FOP_CORRECTION) out, which takes back shares transferred in first. */
  poolOut: Array<{ id: string; quantity: number; carryTo?: string; correction?: true }>;
  /** A spin-off's cost moves, with the shares the parent held then when they are known. */
  costOut: Array<{ id: string; moves: Array<{ id: string; share: number }>; shares?: number }>;
  /** Corporate actions of the day that leave the pool's cost unsure from then on: a spin-off whose cost could not be split. */
  taint: string[];
}

/** One instrument's fills: its UK days, the shares its fills add up to, fills matched as trades that were not, and its corporate actions. */
interface Instrument {
  ticker: string;
  days: Map<string, Day>;
  net: number;
  notTrades: number;
  actions: CorporateAction[];
}

/** What matching one instrument hands on to others, and finds out about its corporate actions. */
interface Ledger {
  /** Cost carried to another instrument's event (a spin-off's new line, an exchange's new shares), and whether part of it was unknown. */
  carried: Map<string, { cost: number; unvalued: boolean }>;
  /** The cost each corporate action added to its pool (below 0 taken out of it), when known. */
  costs: Map<string, number>;
  /** What matching found: free shares with none held, more shares moved out than held, a cost that never came. */
  problems: Map<string, CorporateActionProblem>;
}

const round = (value: number) => Math.round(value * 100) / 100;
/** Quantities to eight places, so 0.1 + 0.2 reads 0.3. */
const shares = (value: number) => Math.round(value * 1e8) / 1e8;

function dayAfter(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The same security under two tickers (two exchanges) is one pool: grouped by ISIN where Trading 212 gives one for
 * the ticker, in any fill or holding, so a record without it joins the same instrument.
 */
type KeyOf = (ticker: string) => string;
function keysBy(orders: HistoryOrderItem[], holdings: Array<{ ticker: string; isin?: string }>): KeyOf {
  const isins = new Map<string, string>();
  for (const item of orders) {
    const ticker = item.order?.ticker ?? item.order?.instrument?.ticker;
    if (ticker && item.order?.instrument?.isin) isins.set(ticker, item.order.instrument.isin);
  }
  for (const holding of holdings) if (holding.isin) isins.set(holding.ticker, holding.isin);
  return (ticker) => { const isin = isins.get(ticker); return isin ? `isin:${isin}` : `ticker:${ticker}`; };
}

const newDay = (day: string): Day => ({ day, bought: 0, cost: 0, sold: 0, soldTotal: 0, proceeds: 0, matched: { sameDay: 0, thirtyDay: 0, pool: 0, cost: 0 }, unvalued: false, flagged: false, buyUnvalued: false, saleTimes: [], realised: 0, poolIn: [], poolOut: [], costOut: [], taint: [] });

function dayOf(instrument: Instrument, time: number): Day {
  const day = localDay(time, UK_ZONE);
  let entry = instrument.days.get(day);
  if (!entry) instrument.days.set(day, (entry = newDay(day)));
  return entry;
}

/** A corporate action counted by its rule rather than matched as a trade. */
const counted = (event: CorporateAction | undefined): event is CorporateAction => !!event && event.rule !== "undecided";

/**
 * Each instrument's fills by UK day, and its corporate actions as pool entries. Fills without an instrument are
 * counted, not matched; a corporate action no rule fits is matched as a trade, as is a split whose ratio is unknown.
 */
function byInstrument(orders: HistoryOrderItem[], keyOf: KeyOf, actions: CorporateActionsRead<HistoryOrderItem>, heldBefore?: (key: string, time: number) => number): { instruments: Map<string, Instrument>; unnamed: number } {
  const instruments = new Map<string, Instrument>();
  const instrumentOf = (key: string, ticker: string) => {
    let instrument = instruments.get(key);
    if (!instrument) instruments.set(key, (instrument = { ticker, days: new Map<string, Day>(), net: 0, notTrades: 0, actions: [] }));
    return instrument;
  };
  let unnamed = 0;
  for (const item of orders) {
    const fill = item.fill;
    const time = Date.parse(fill?.filledAt ?? "");
    if (!fill || !Number.isFinite(time)) continue;
    const signed = signedFillQuantity(item);
    const quantity = Math.abs(signed);
    if (!(quantity > 0)) continue;
    const sell = signed < 0;
    const ticker = item.order?.ticker ?? item.order?.instrument?.ticker;
    if (!ticker) { unnamed++; continue; }
    const instrument = instrumentOf(keyOf(ticker), ticker);
    instrument.net += signed;
    if (counted(actions.eventOf.get(item))) continue;
    if (!fillKind(fill.type).trade) instrument.notTrades++;
    const entry = dayOf(instrument, time);
    const value = fill.walletImpact?.netValue;
    const valued = value !== undefined && Number.isFinite(value);
    if (sell) {
      if (!valued) entry.unvalued = true;
      entry.sold += quantity;
      entry.soldTotal += quantity;
      entry.proceeds += Math.abs(value ?? 0);
      entry.saleTimes.push(time);
      entry.realised += fill.walletImpact?.realisedProfitLoss ?? 0;
    } else {
      if (!valued) entry.buyUnvalued = true;
      entry.bought += quantity;
      entry.cost += Math.abs(value ?? 0);
    }
  }
  const byId = new Map(actions.events.map((event) => [event.id, event]));
  for (const event of actions.events) {
    const instrument = instrumentOf(event.key, event.ticker);
    instrument.actions.push(event);
    if (!counted(event)) continue;
    const day = dayOf(instrument, Date.parse(event.at));
    const known = event.problem === undefined;
    const adds = event.quantity > EPSILON;
    switch (event.rule) {
      case "free":
        if (adds) day.poolIn.push({ id: event.id, quantity: event.quantity, cost: 0, free: true });
        break;
      case "scrip":
        // Bought with the dividend given up (s.142): an acquisition, matched as a purchase is.
        if (!adds) break;
        day.bought += event.quantity;
        day.cost += event.value ?? 0;
        if (event.value === undefined) day.buyUnvalued = true;
        break;
      case "transfer":
        if (event.role === "in") day.poolIn.push({ id: event.id, quantity: event.quantity, transfer: true });
        else if (event.role === "out") day.poolOut.push({ id: event.id, quantity: -event.quantity, ...(event.type === "FOP_CORRECTION" ? { correction: true as const } : {}) });
        break;
      case "spinOff":
        if (event.role === "child") day.poolIn.push({ id: event.id, quantity: event.quantity, ...(known ? { carried: event.id } : {}) });
        else if (event.role === "parent" && known && event.counterparts?.length) {
          const held = event.opened > EPSILON ? event.opened : heldBefore?.(event.key, Date.parse(event.at));
          day.costOut.push({ id: event.id, moves: event.counterparts.map((child) => ({ id: child.id, share: byId.get(child.id)?.costShare ?? 0 })), ...(held !== undefined && held > EPSILON ? { shares: held } : {}) });
        } else if (event.role === "parent") day.taint.push(event.id);
        break;
      case "exchange":
        if (event.role === "to") day.poolIn.push({ id: event.id, quantity: event.quantity, ...(known ? { carried: event.id } : {}) });
        else if (event.role === "from") day.poolOut.push({ id: event.id, quantity: -event.quantity, ...(known && event.counterparts?.[0] ? { carryTo: event.counterparts[0].id } : {}) });
        break;
    }
  }
  return { instruments, unnamed };
}

/** Instruments in the order their cost is handed on: a spin-off's parent before its new lines, an exchange's old shares before the new. */
function inCostOrder(instruments: Map<string, Instrument>): string[] {
  const after = new Map<string, Set<string>>();
  const waiting = new Map<string, number>([...instruments.keys()].map((key) => [key, 0]));
  for (const [key, instrument] of instruments) {
    for (const event of instrument.actions) {
      if ((event.role !== "child" && event.role !== "to") || event.problem) continue;
      for (const source of event.counterparts ?? []) {
        if (source.key === key || !instruments.has(source.key)) continue;
        const list = after.get(source.key) ?? new Set<string>();
        if (!list.has(key)) { list.add(key); waiting.set(key, (waiting.get(key) ?? 0) + 1); }
        after.set(source.key, list);
      }
    }
  }
  const order: string[] = [];
  const ready = [...waiting].filter(([, count]) => count === 0).map(([key]) => key);
  while (ready.length) {
    const key = ready.shift()!;
    order.push(key);
    for (const next of after.get(key) ?? []) {
      const left = (waiting.get(next) ?? 1) - 1;
      waiting.set(next, left);
      if (left === 0) ready.push(next);
    }
  }
  // A loop (never seen) leaves the rest in any order: a cost that has not come is unknown.
  for (const key of instruments.keys()) if (!order.includes(key)) order.push(key);
  return order;
}

/** Take `quantity` of `day`'s unmatched buys for `sale`, with their share of the cost. */
function take(day: Day, quantity: number, sale: Day): number {
  if (day.buyUnvalued) sale.unvalued = true;
  const cost = day.bought > EPSILON ? day.cost * (quantity / day.bought) : 0;
  day.bought -= quantity;
  day.cost -= cost;
  if (day.bought < EPSILON) { day.bought = 0; day.cost = 0; }
  return cost;
}

/**
 * Match one instrument's sales (its days oldest first): same day, then the next 30 days, then the pool. Unmatched
 * shares are left in `sold`. The pool takes in and gives out the day's corporate actions as it goes: a spin-off's cost
 * leaves it as the day begins, shares that join it before the day's sales are matched with it, and shares that leave
 * it after.
 */
function matchDays(days: Day[], ledger: Ledger): void {
  for (const day of days) {
    const quantity = Math.min(day.sold, day.bought);
    if (quantity <= EPSILON) continue;
    day.matched.cost += take(day, quantity, day);
    day.matched.sameDay += quantity;
    day.sold -= quantity;
  }
  for (let index = 0; index < days.length; index++) {
    const day = days[index]!;
    if (day.sold <= EPSILON) continue;
    const last = dayAfter(day.day, 30);
    for (let next = index + 1; next < days.length && day.sold > EPSILON; next++) {
      const later = days[next]!;
      if (later.day > last) break;
      const quantity = Math.min(day.sold, later.bought);
      if (quantity <= EPSILON) continue;
      day.matched.cost += take(later, quantity, day);
      day.matched.thirtyDay += quantity;
      day.sold -= quantity;
    }
  }
  // The pool: its shares and cost; whether part of its cost is not known (a buy without a value, a cost carried in
  // that was not known), and the shares in it transferred in at a cost not known; whether a corporate action that
  // could not be counted in full left its cost unsure. All of it goes when the pool empties.
  let pool = 0, poolCost = 0, poolUnvalued = false, transferred = 0, poolFlagged = false;
  const emptied = () => { if (pool < EPSILON) { pool = 0; poolCost = 0; poolUnvalued = false; transferred = 0; poolFlagged = false; } };
  const unknown = () => poolUnvalued || transferred > EPSILON;
  /** Shares leaving at the average cost take their part of the shares transferred in with them. */
  const leave = (quantity: number) => { if (pool > EPSILON) transferred = Math.max(0, transferred * (1 - Math.min(1, quantity / pool))); };
  for (const day of days) {
    // A spin-off takes effect as its day begins, before the day's sales and buys: its new lines take their part of the
    // cost of the pool as it stood. A pool with fewer shares than the parent held (none, or shares bought before the
    // history read) has no full cost to share: the parent is marked, and the new lines' cost is not known.
    for (const entry of day.costOut) {
      const short = pool <= EPSILON || (entry.shares !== undefined && pool < entry.shares - Math.max(1e-6, entry.shares * 1e-6));
      if (short) {
        ledger.problems.set(entry.id, "notHeld");
        if (pool > EPSILON) poolFlagged = true;
      }
      let moved = 0;
      for (const target of entry.moves) {
        const cost = poolCost * target.share;
        ledger.carried.set(target.id, { cost, unvalued: unknown() || short });
        if (short) ledger.problems.set(target.id, "cost");
        moved += cost;
      }
      poolCost -= moved;
      ledger.costs.set(entry.id, -moved);
    }
    if (day.taint.length && pool > EPSILON) poolFlagged = true;
    // What a day's buys leave over joins the pool; a day with sales still unmatched has none left over.
    if (day.bought > EPSILON && day.buyUnvalued) poolUnvalued = true;
    pool += day.bought;
    poolCost += day.cost;
    for (const entry of day.poolIn) {
      // Free shares with none held may be a demerger's, whose cost comes from another holding: the pool's cost is unsure.
      if (entry.free && pool <= EPSILON) { ledger.problems.set(entry.id, "notHeld"); poolFlagged = true; }
      const carried = entry.carried ? ledger.carried.get(entry.carried) : undefined;
      if (entry.carried && !carried) ledger.problems.set(entry.id, "counterpart");
      const cost = entry.cost ?? carried?.cost;
      if (entry.transfer) transferred += entry.quantity;
      else if (cost === undefined || carried?.unvalued) poolUnvalued = true;
      if (cost !== undefined) ledger.costs.set(entry.id, cost);
      pool += entry.quantity;
      poolCost += cost ?? 0;
    }
    const quantity = Math.min(day.sold, pool);
    if (quantity > EPSILON) {
      const cost = poolCost * (quantity / pool);
      if (unknown()) day.unvalued = true;
      if (poolFlagged) day.flagged = true;
      day.matched.cost += cost;
      day.matched.pool += quantity;
      day.sold -= quantity;
      leave(quantity);
      pool -= quantity;
      poolCost -= cost;
      emptied();
    }
    for (const entry of day.poolOut) {
      const moved = Math.min(entry.quantity, pool);
      if (entry.quantity - moved > Math.max(1e-6, entry.quantity * 1e-6)) ledger.problems.set(entry.id, "notHeld");
      // A correction takes back shares transferred in first: they never came, and had no cost in the pool.
      const back = entry.correction ? Math.min(moved, transferred) : 0;
      const rest = moved - back;
      const valued = pool - transferred;
      const cost = rest > EPSILON ? (back > 0 ? (valued > EPSILON ? poolCost * (rest / valued) : 0) : poolCost * (rest / pool)) : 0;
      if (entry.carryTo) ledger.carried.set(entry.carryTo, { cost, unvalued: unknown() || moved < entry.quantity - 1e-6 });
      ledger.costs.set(entry.id, cost ? -cost : 0);
      transferred -= back;
      if (rest > EPSILON) leave(rest);
      pool -= moved;
      poolCost -= cost;
      emptied();
    }
  }
}

/** A corporate action as a row lists it: its UK day, rule, shares and the cost it moved, and what kept it from being counted in full. */
function actionRow(event: CorporateAction, ledger: Ledger, problem: CorporateActionProblem | undefined): UkCorporateAction {
  const cost = event.rule === "scrip" ? event.value : ledger.costs.get(event.id);
  return {
    on: localDay(Date.parse(event.at), UK_ZONE),
    type: event.type,
    rule: event.rule,
    ...(event.role ? { role: event.role } : {}),
    quantity: shares(event.quantity),
    ...(cost === undefined ? {} : { cost: round(cost) }),
    ...(event.costShare === undefined ? {} : { costShare: event.costShare }),
    ...(event.counterparts?.length ? { counterparts: [...new Set(event.counterparts.map((other) => other.ticker))] } : {}),
    ...(problem ? { problem } : {}),
  };
}

/**
 * The tax year's sales matched by the UK rules, from every fill read (`orders`: all history up to now, so a sale's
 * 30-day buys are seen). `from`–`to` is the tax year in UK time; `complete` is whether the history was read to its
 * start. `holdings` are the shares held now: an instrument whose fills add up to something else had shares come or go
 * another way (a transfer not listed, shares bought before the history read), so its matching cannot be trusted.
 * `closeOn(ticker, day)` gives the first close on or after a day, to split a spin-off's cost by. Gains and losses are
 * kept apart per disposal, one instrument's sales on one UK day, as a return adds them up. What cannot be trusted is
 * marked on its own instrument (`incomplete`); only a history not read to its start, or fills naming no instrument,
 * leave the whole result incomplete (`incompleteBecause`).
 */
export function ukShareMatching(input: {
  orders: HistoryOrderItem[];
  from: Date;
  to: Date;
  currency: string;
  complete: boolean;
  holdings?: Array<{ ticker: string; isin?: string; quantity: number }>;
  closeOn?: CloseOn;
  now?: Date;
}): UkMatching {
  const now = input.now ?? new Date();
  const keyOf = keysBy(input.orders, input.holdings ?? []);
  const held = new Map<string, number>();
  for (const holding of input.holdings ?? []) held.set(keyOf(holding.ticker), (held.get(keyOf(holding.ticker)) ?? 0) + holding.quantity);
  // Today's shares tell a split listed as the shares it added alone, whenever the history starts; without them, only
  // fills read from the first buy do.
  const restated = restateSplits(input.orders, keyOf, input.holdings ? { held: (key) => held.get(key) ?? 0 } : { fromStart: input.complete });
  const splitsOf = new Map<string, Array<{ on: string; ratio: number }>>();
  for (const split of restated.splits) {
    const key = keyOf(split.ticker);
    splitsOf.set(key, [...(splitsOf.get(key) ?? []), { on: localDay(Date.parse(split.at), UK_ZONE), ratio: split.ratio }]);
  }
  // The shares each instrument's fills add up to before a time: a spin-off's parent listed without its own shares.
  const timeline = new Map<string, Array<{ time: number; quantity: number }>>();
  for (const item of restated.items) {
    const ticker = item.order?.ticker ?? item.order?.instrument?.ticker;
    const time = Date.parse(item.fill?.filledAt ?? "");
    if (!ticker || !item.fill || !Number.isFinite(time)) continue;
    const list = timeline.get(keyOf(ticker)) ?? [];
    list.push({ time, quantity: signedFillQuantity(item) });
    timeline.set(keyOf(ticker), list);
  }
  const heldBefore = (key: string, time: number) => (timeline.get(key) ?? []).reduce((sum, fill) => sum + (fill.time < time ? fill.quantity : 0), 0);
  const actions = readCorporateActions(restated.items, (item) => historyActionFill(item, keyOf), { ...(input.closeOn ? { closeOn: input.closeOn } : {}), held: heldBefore });
  const { instruments, unnamed } = byInstrument(restated.items, keyOf, actions, heldBefore);
  const ledger: Ledger = { carried: new Map(), costs: new Map(), problems: new Map() };
  const matched = new Map<string, Day[]>();
  for (const key of inCostOrder(instruments)) {
    const days = [...instruments.get(key)!.days.values()].sort((a, b) => a.day.localeCompare(b.day));
    matchDays(days, ledger);
    matched.set(key, days);
  }
  const yearEnd = localDay(input.to.getTime(), UK_ZONE);
  const rows: UkMatchingTicker[] = [];
  let gains = 0, losses = 0, unmatched = 0, unvalued = 0, unreconciled = 0, notTrades = 0, split = 0, actioned = 0;
  for (const [key, instrument] of instruments) {
    const days = matched.get(key)!;
    const sales = days.filter((day) => day.saleTimes.some((time) => time >= input.from.getTime() && time <= input.to.getTime()));
    if (!sales.length) continue;
    const row: UkMatchingTicker = { ticker: instrument.ticker, disposals: 0, quantity: 0, proceeds: 0, cost: 0, gain: 0, sameDay: 0, thirtyDay: 0, pool: 0, unmatched: 0, realizedProfitLoss: 0 };
    let rowUnvalued = false, rowFlagged = false;
    for (const day of sales) {
      if (day.flagged) rowFlagged = true;
      row.disposals += day.saleTimes.length;
      row.quantity += day.soldTotal;
      row.sameDay += day.matched.sameDay;
      row.thirtyDay += day.matched.thirtyDay;
      row.pool += day.matched.pool;
      row.unmatched += day.sold;
      row.realizedProfitLoss += day.realised;
      if (day.unvalued) { rowUnvalued = true; unvalued += day.saleTimes.length; continue; }
      // Only the matched part has a known cost; the proceeds are counted for the same part.
      const matchedShares = day.soldTotal - day.sold;
      const proceeds = day.soldTotal > EPSILON ? day.proceeds * (matchedShares / day.soldTotal) : 0;
      const gain = proceeds - day.matched.cost;
      row.proceeds += proceeds;
      row.cost += day.matched.cost;
      row.gain += gain;
      if (gain > 0) gains += gain; else losses += gain;
    }
    unmatched += row.unmatched;
    // Only history read to its start and up to now adds up to what is held.
    const holding = held.get(key) ?? 0;
    const off = input.holdings && input.complete && Math.abs(instrument.net - holding) > Math.max(1e-6, Math.abs(holding) * 1e-6);
    if (off) unreconciled++;
    if (instrument.notTrades) notTrades++;
    const splits = splitsOf.get(key);
    if (splits) split++;
    // The instrument's corporate actions up to the year's end. One that could not be counted in full matters to the
    // year's sales only through the pool they were matched with: a cost not known (unvalued) or left unsure (flagged)
    // until that pool empties, so an old one whose pool emptied since, or a transfer in taken back, marks nothing.
    const listed = instrument.actions.filter((event) => localDay(Date.parse(event.at), UK_ZONE) <= yearEnd)
      .map((event) => actionRow(event, ledger, event.problem ?? ledger.problems.get(event.id)));
    if (listed.length) actioned++;
    const incomplete = rowUnvalued || rowFlagged || row.unmatched > EPSILON || !!off || instrument.notTrades > 0;
    rows.push({
      ...row,
      quantity: shares(row.quantity), sameDay: shares(row.sameDay), thirtyDay: shares(row.thirtyDay), pool: shares(row.pool), unmatched: shares(row.unmatched),
      proceeds: round(row.proceeds), cost: round(row.cost), gain: round(row.gain), realizedProfitLoss: round(row.realizedProfitLoss),
      ...(rowUnvalued ? { unvalued: true as const } : {}),
      ...(off ? { reconciliation: { held: shares(holding), fills: shares(instrument.net) } } : {}),
      ...(instrument.notTrades ? { notTrades: instrument.notTrades } : {}),
      ...(splits ? { splits } : {}),
      ...(listed.length ? { corporateActions: listed } : {}),
      ...(incomplete ? { incomplete: true as const } : {}),
    });
  }
  rows.sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain));
  // A sale in the year's last 30 days is matched with buys after it: until those days are past, it can still change.
  const provisional = now.getTime() <= input.to.getTime() + 30 * DAY_MS;
  const incompleteRows = rows.filter((row) => row.incomplete);
  const incompleteBecause = [...(input.complete ? [] : ["history" as const]), ...(unnamed ? ["unnamed" as const] : [])];
  const notes = [
    "An estimate by HMRC's matching rules: each sale is matched with shares of the same instrument bought the same UK day, then in the 30 days after it, then with the section 104 pool at its average cost. Days and the year (6 April to 5 April) are UK time. Gains and losses are kept apart per disposal, one instrument's sales on one day; `disposals` counts the fills.",
    "Costs and proceeds are Trading 212's net amount of each fill on the account (walletImpact.netValue), taken to include its fees and FX charges as the account's performance figures take them; check them against the Trading 212 statement. A UK return needs pounds sterling at the rate of each trade.",
    "Gains in a Stocks and Shares ISA are free of tax. The pool is one per person across every account and broker, so shares of the same company held elsewhere change the cost; one company listed under two tickers is grouped by its ISIN where Trading 212 gives one.",
  ];
  if (input.currency && input.currency !== "GBP") notes.push(`The account is in ${input.currency}, not GBP, so these amounts are not yet the sterling figures a UK return needs.`);
  if (unmatched > EPSILON) notes.push("Some shares sold could not be matched with any purchase read (bought before the history read, or transferred in); their gain is left out.");
  if (unvalued) notes.push(`${unvalued} sale(s) or the purchases matched with them had no account-currency value from Trading 212, or a cost that is not known (a transfer in); their gain is left out.`);
  if (unreconciled) notes.push(`For ${unreconciled} instrument(s) the fills read do not add up to the shares held now (see reconciliation): shares came or went another way (a transfer not listed, shares bought before the history read), so their matching is not reliable.`);
  if (split) notes.push(`${split} instrument(s) had a split or consolidation (see splits): as HMRC treats it, it is the same holding in other units, so the shares bought and sold before it are counted in today's units, at the same cost, and the quantities here are today's.`);
  if (actioned) notes.push(`${actioned} instrument(s) had other corporate actions (see corporateActions), each counted by a fixed rule, an estimate: free shares (a bonus issue, a stock dividend, a distribution) join the pool at no cost; shares taken in place of a cash dividend (scrip) are bought for the dividend given up; a spin-off's new shares take part of the parent's pool cost, by the market values of both on the first day; shares received for others in a share exchange take over their cost; a transfer in or out is neither a purchase nor a sale, and a transfer in has no known cost. Check them against the company's and HMRC's figures.`);
  if (notTrades) notes.push(`${notTrades} instrument(s) have fills TradePilot has no rule for (see notTrades), such as rights or a takeover paid partly in cash: they were matched as purchases and sales, which may not be how HMRC treats them.`);
  if (incompleteRows.length) notes.push(`${incompleteRows.length} instrument(s) are marked incomplete (${incompleteRows.map((row) => row.ticker).join(", ")}): their gain covers only what could be matched and valued. ${rows.length - incompleteRows.length ? `The other ${rows.length - incompleteRows.length} are complete.` : ""}`.trim());
  if (unnamed) notes.push(`${unnamed} fill(s) named no instrument and are left out.`);
  if (provisional) notes.push("Sales in the year's last 30 days are matched with buys up to 30 days after them, and those days are not all past: the figures can still change.");
  if (!input.complete) notes.push("History was not read back to the first purchase (it was truncated at the page limit), so the pool may be missing older purchases. Rerun with a larger maxPages.");
  return {
    rule: "uk",
    currency: input.currency,
    complete: !incompleteBecause.length && !incompleteRows.length,
    ...(incompleteBecause.length ? { incompleteBecause } : {}),
    ...(provisional ? { provisional: true as const } : {}),
    gains: round(gains),
    losses: round(losses),
    net: round(gains + losses),
    realizedProfitLoss: round(rows.reduce((sum, row) => sum + row.realizedProfitLoss, 0)),
    byTicker: rows,
    notes,
  };
}
