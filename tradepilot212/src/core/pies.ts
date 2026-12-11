// Trading 212 pies: read them with derived analytics, and create, update, duplicate or delete them
// behind the same review-then-confirm flow as orders. A pie change moves no cash by itself, but
// Trading 212 may rebalance or release holdings when slices change, so it is still confirmed.
//
// The pie endpoints are rate limited hard (list 1 per 30 s, detail 1 per 5 s), so reads are cached.
//
// Trading 212 marks every pies endpoint deprecated. Only the pie list says that it stopped serving them: a 410 (gone)
// at once, a 404 or 405 when the list answers so again at least three minutes after the first time with no answer
// between that served it, as one 404 can be a passing fault. A pie's detail or a pie change answered 404 says nothing
// of the API (the pie may have been deleted since the list was read): a detail's makes the list be read again where its
// limit allows, and a change's is the change's refusal. Once retired, that is kept for a day under
// `pies-retired:<account>` (the simulated account apart from a real Demo account on the same store) and the endpoints
// are not asked again until it expires or a fresh read (list_pies, app_list_pies or check_connection with fresh) asks:
// the Pies page shows what the account summary and the holdings say is in pies, and every pie change is refused with
// PIES_RETIRED before anything is sent.

import type { TradingEnvironment } from "../shared/contracts.js";
import type {
  PieChangeDraft,
  PieChangePreview,
  PieChangeResult,
  PieDetail,
  PieOverview,
  PieRequest,
  PiesNote,
  PiesPayload,
  PiesRetiredView,
  PiesRetirement,
  PieSummary,
} from "../shared/pies.js";
import { credentialStatus, requireCredentials, type RuntimeConfig } from "./config.js";
import { asStructuredError, fail, TradePilotError } from "./errors.js";
import type { StateStore } from "./state-store.js";
import { resolveInstrumentFromList, type PendingDescription, type TradingService } from "./trading-service.js";
import { ExecutionStatusUnknownError, Trading212ApiError, Trading212Client } from "./trading212-client.js";
import { randomToken } from "./web-utils.js";

export interface PiesDeps {
  config: RuntimeConfig;
  store: StateStore;
  trading: TradingService;
  fetcher?: typeof fetch;
}

interface PendingPieChange {
  environment: TradingEnvironment;
  action: PieChangeDraft["action"];
  pieId?: number;
  request?: PieRequest;
  duplicate?: { name?: string; icon?: string };
}

export const MAX_PIE_INSTRUMENTS = 50;
export const DEFAULT_PIE_DETAILS = 10;
const LIST_CACHE_MS = 30_000;
const DETAIL_CACHE_MS = 60_000;
/** How long Trading 212's retirement of the pies API is believed before the list is asked again. */
export const PIES_RETIRED_RECHECK_MS = 24 * 3_600_000;
/**
 * A 404 or 405 from the pie list is taken as the pies API retired when the list answers so again at least this long
 * after the first time: long past its 30-second cache and limit, so the second answer is a new one.
 */
export const PIES_RETIRED_CONFIRM_MS = 3 * 60_000;
/** A first 404 or 405 with no second one this long is forgotten, and the next one is a first again. */
const PIES_FIRST_ANSWER_KEEP_MS = 6 * 3_600_000;
/** What Trading 212 answers for an endpoint it no longer serves: not found, method not allowed, gone. */
const RETIRED_STATUSES: ReadonlySet<number> = new Set([404, 405, 410]);
/** Gone: the one answer that says at once that an endpoint is no longer served. */
const GONE = 410;
/** The account summary a retired Pies page shows the cash in pies from: one read in the last minute is used as it is. */
const IN_PIES_SUMMARY_MS = 60_000;
const SHARE_DIGITS = 4;

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/**
 * Scale shares so they sum to exactly 1 at four decimals. The largest slice absorbs the rounding
 * remainder, which keeps every other slice at the share the user asked for.
 */
export function normaliseShares(shares: Record<string, number>): Record<string, number> {
  const entries = Object.entries(shares);
  if (!entries.length || entries.length > MAX_PIE_INSTRUMENTS) fail("INVALID_INPUT", `A pie needs 1 to ${MAX_PIE_INSTRUMENTS} instruments`, { field: "instrumentShares" });
  for (const [ticker, share] of entries)
    if (!Number.isFinite(share) || share <= 0) fail("INVALID_INPUT", `The share for ${ticker} must be a positive number`, { field: "instrumentShares" });
  const total = entries.reduce((sum, [, share]) => sum + share, 0);
  const scaled = entries.map(([ticker, share]) => [ticker, round(share / total, SHARE_DIGITS)] as const);
  const remainder = round(1 - scaled.reduce((sum, [, share]) => sum + share, 0), SHARE_DIGITS);
  const largest = scaled.reduce((best, entry, index) => (entry[1] > scaled[best]![1] ? index : best), 0);
  const result = Object.fromEntries(scaled);
  result[scaled[largest]![0]] = round(scaled[largest]![1] + remainder, SHARE_DIGITS);
  for (const [ticker, share] of Object.entries(result))
    if (share <= 0) fail("INVALID_INPUT", `${ticker} rounds to a 0% share; give it at least 0.01%`, { field: "instrumentShares" });
  return result;
}

/** Combine the list row and the detail call into one overview with drift from the target shares. */
export function pieOverview(summary: PieSummary | undefined, detail: PieDetail | undefined, id: number): PieOverview {
  const result = summary?.result ?? {};
  const invested = num(result.priceAvgInvestedValue);
  const value = num(result.priceAvgValue);
  const instruments = detail?.instruments?.map((item) => {
    const targetShare = num(item.expectedShare);
    const currentShare = num(item.currentShare);
    return {
      ticker: item.ticker,
      targetShare,
      currentShare,
      driftShare: round(currentShare - targetShare, 4),
      ownedQuantity: num(item.ownedQuantity),
      ...(item.result?.priceAvgValue === undefined ? {} : { value: item.result.priceAvgValue }),
      ...(item.result?.priceAvgResult === undefined ? {} : { result: item.result.priceAvgResult }),
      issues: item.issues ?? [],
    };
  });
  const settings = detail?.settings;
  return {
    id,
    name: settings?.name || `Pie ${id}`,
    status: summary?.status ?? null,
    cash: num(summary?.cash),
    invested,
    value,
    result: num(result.priceAvgResult) || round(value - invested),
    resultPercent: typeof result.priceAvgResultCoef === "number" ? round(result.priceAvgResultCoef * 100) : invested > 0 ? round(((value - invested) / invested) * 100) : null,
    progress: typeof summary?.progress === "number" ? summary.progress : null,
    ...(settings?.goal ? { goal: settings.goal } : {}),
    dividends: { gained: num(summary?.dividendDetails?.gained), reinvested: num(summary?.dividendDetails?.reinvested), inCash: num(summary?.dividendDetails?.inCash) },
    ...(instruments ? { instruments, drift: round(instruments.reduce((sum, item) => sum + Math.abs(item.driftShare), 0) / 2, 4) } : {}),
    ...(settings ? { settings } : {}),
  };
}

export class PiesService {
  constructor(private readonly deps: PiesDeps) {}

  private client(environment: TradingEnvironment) {
    return new Trading212Client(environment, this.deps.config, this.deps.fetcher);
  }

  private assertCredentials(environment: TradingEnvironment) {
    requireCredentials(this.deps.config, environment);
  }

  /**
   * The account the pies' keys are kept for: the simulated account apart from a real Demo account, as both may use one
   * store in turn (the value record is kept apart the same way).
   */
  private account(environment: TradingEnvironment): string {
    return this.deps.config.sampleData && environment === "demo" ? "sample" : environment;
  }

  private retiredKey(environment: TradingEnvironment): string {
    return `pies-retired:${this.account(environment)}`;
  }

  /** Where the first 404 or 405 of the pie list is kept until a second one confirms it, or an answer that served it. */
  private firstAnswerKey(environment: TradingEnvironment): string {
    return `pies-retired:${this.account(environment)}:first`;
  }

  private listKey(environment: TradingEnvironment): string {
    return `pies-cache:${this.account(environment)}`;
  }

  private detailKey(environment: TradingEnvironment, id: number): string {
    return `pie-cache:${this.account(environment)}:${id}`;
  }

  /** When Trading 212 was found to have retired the pies API, in the last day; undefined while it serves it. */
  async retired(environment: TradingEnvironment): Promise<PiesRetirement | undefined> {
    return (await this.deps.store.get<PiesRetirement>(this.retiredKey(environment))) ?? undefined;
  }

  /**
   * Reads the pie list (or takes the one of the last 30 seconds), for the connection check: throws what a read would.
   * `fresh` reads it again, a retirement found before included.
   */
  async reachable(environment: TradingEnvironment, fresh = false): Promise<void> {
    await this.summaries(environment, fresh);
  }

  /** Stops with PIES_RETIRED when Trading 212 was found to have retired the pies API in the last day. */
  async assertServed(environment: TradingEnvironment): Promise<void> {
    const retired = await this.retired(environment);
    if (retired) retiredError(retired);
  }

  /** Keep that Trading 212 retired the pies API, for a day, and drop what was kept of its pies. */
  private async retire(environment: TradingEnvironment, status: number): Promise<never> {
    const retirement: PiesRetirement = { at: new Date().toISOString(), status };
    await this.deps.store.put(this.retiredKey(environment), retirement, Date.now() + PIES_RETIRED_RECHECK_MS);
    await this.deps.store.delete(this.firstAnswerKey(environment));
    await this.deps.store.delete(this.listKey(environment));
    return retiredError(retirement);
  }

  /**
   * The pie list answered 404, 405 or 410. A 410 retires the pies API at once, and so does any of them right after a
   * fresh read cleared a retirement (`wasRetired`): it was found before. A 404 or 405 retires it when the first one
   * was at least PIES_RETIRED_CONFIRM_MS ago; otherwise it is kept as the first, and the read fails as it is.
   */
  private async listAnswered(environment: TradingEnvironment, status: number, wasRetired: boolean): Promise<void> {
    if (status === GONE || wasRetired) await this.retire(environment, status);
    const key = this.firstAnswerKey(environment);
    const first = await this.deps.store.get<PiesRetirement>(key);
    if (first && Date.now() - Date.parse(first.at) >= PIES_RETIRED_CONFIRM_MS) await this.retire(environment, status);
    if (!first) await this.deps.store.put(key, { at: new Date().toISOString(), status } satisfies PiesRetirement, Date.now() + PIES_FIRST_ANSWER_KEEP_MS);
  }

  /** `fresh` reads the list now, even when the pies API was found retired: the answer decides again. */
  private async summaries(environment: TradingEnvironment, fresh = false): Promise<PieSummary[]> {
    const retired = await this.retired(environment);
    if (retired && !fresh) retiredError(retired);
    if (retired) await this.deps.store.delete(this.retiredKey(environment));
    const key = this.listKey(environment);
    if (!fresh) {
      const cached = await this.deps.store.get<PieSummary[]>(key);
      if (cached) return cached;
    }
    try {
      const pies = await this.client(environment).getPies();
      await this.deps.store.put(key, pies, Date.now() + LIST_CACHE_MS);
      // Served: a first 404 is not followed by a second in a row.
      if (await this.deps.store.get(this.firstAnswerKey(environment))) await this.deps.store.delete(this.firstAnswerKey(environment));
      return pies;
    } catch (error) {
      if (error instanceof Trading212ApiError && RETIRED_STATUSES.has(error.status)) await this.listAnswered(environment, error.status, Boolean(retired));
      // A fresh read that got no answer on the pies (a limit, a fault) leaves the retirement found before as it was.
      else if (retired) await this.deps.store.put(this.retiredKey(environment), retired, Date.parse(retired.at) + PIES_RETIRED_RECHECK_MS);
      throw error;
    }
  }

  /**
   * The pie list read again after a pie's detail answered 404, 405 or 410, where its limit allows a read now (it never
   * waits for it); undefined where it does not. Its own answer decides whether the pies API is retired.
   */
  private async relist(environment: TradingEnvironment): Promise<PieSummary[] | undefined> {
    if (this.client(environment).waitBeforeSending("GET", "/equity/pies") > 0) return undefined;
    return this.summaries(environment, true);
  }

  /**
   * One pie's detail. Its 404, 405 or 410 never says the pies API is retired: the pie may have been deleted since the
   * list was read. The list is read again where its limit allows, and that answer decides; a pie it no longer names, or
   * a 404, is the pie not found.
   */
  private async detail(environment: TradingEnvironment, id: number, fresh = false): Promise<PieDetail> {
    await this.assertServed(environment);
    const key = this.detailKey(environment, id);
    if (!fresh) {
      const cached = await this.deps.store.get<PieDetail>(key);
      if (cached) return cached;
    }
    try {
      const pie = await this.client(environment).getPie(id);
      await this.deps.store.put(key, pie, Date.now() + DETAIL_CACHE_MS);
      return pie;
    } catch (error) {
      if (!(error instanceof Trading212ApiError) || !RETIRED_STATUSES.has(error.status)) throw error;
      const listed = await this.relist(environment);
      if (error.status === 404 || (listed && !listed.some((item) => item.id === id))) fail("PIE_NOT_FOUND", `Pie ${id} was not found`, { pieId: id });
      throw error;
    }
  }

  /**
   * The Pies page once Trading 212 has retired the pies API: the cash in pies from the account summary (one read in the
   * last minute, else a new one) and each holding's shares in pies from the holdings. Either read failing leaves its
   * part out.
   */
  private async retiredPayload(base: Pick<PiesPayload, "kind" | "environment" | "credentials" | "timestamp">, retirement: PiesRetirement): Promise<PiesPayload> {
    const environment = base.environment;
    const [summary, positions] = await Promise.all([
      this.deps.trading.accountSummary(environment, IN_PIES_SUMMARY_MS).catch(() => undefined),
      this.deps.trading.positions(environment).catch(() => undefined),
    ]);
    const cashInPies = typeof summary?.cash?.inPies === "number" ? summary.cash.inPies : undefined;
    const holdings: PiesRetiredView["holdings"] = (positions ?? [])
      .filter((position) => num(position.quantityInPies) > 0)
      .map((position) => {
        const whole = num(position.quantity);
        const value = position.walletImpact?.currentValue;
        return {
          ticker: position.instrument.ticker,
          ...(position.instrument.name ? { name: position.instrument.name } : {}),
          quantity: whole,
          quantityInPies: num(position.quantityInPies),
          // The holding's value in the account currency, in proportion to the shares in pies.
          ...(typeof value === "number" && whole > 0 ? { value: round((value * num(position.quantityInPies)) / whole) } : {}),
        };
      })
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || a.ticker.localeCompare(b.ticker));
    const currency = summary?.currency ?? (await this.deps.trading.accountCurrency(environment));
    return {
      ...base,
      pies: [],
      totals: { value: 0, invested: 0, result: 0, cash: round(cashInPies ?? 0) },
      ...(currency ? { currency } : {}),
      retired: { ...retirement, ...(cashInPies === undefined ? {} : { cashInPies: round(cashInPies) }), holdings },
      notes: [],
    };
  }

  private async forget(environment: TradingEnvironment, id?: number) {
    await this.deps.store.delete(this.listKey(environment));
    if (id !== undefined) await this.deps.store.delete(this.detailKey(environment, id));
  }

  /** All pies with totals. Details (names, slices) are read for up to `details` pies, newest first. */
  async listPies(environment: TradingEnvironment, options: { details?: number; fresh?: boolean } = {}): Promise<PiesPayload> {
    const credentials = credentialStatus(this.deps.config);
    const base = { kind: "pies" as const, environment, credentials, timestamp: new Date().toISOString() };
    if (!credentials[environment]) {
      const message = `${environment.toUpperCase()} credentials are not configured.`;
      return { ...base, pies: [], totals: { value: 0, invested: 0, result: 0, cash: 0 }, notes: [message], noteDetails: [{ code: "credentials", message }] };
    }
    try {
      return await this.readPies(base, options);
    } catch (error) {
      const retirement = isRetired(error) ? await this.retired(environment) : undefined;
      if (retirement) return this.retiredPayload(base, retirement);
      throw error;
    }
  }

  private async readPies(base: Pick<PiesPayload, "kind" | "environment" | "credentials" | "timestamp">, options: { details?: number; fresh?: boolean }): Promise<PiesPayload> {
    const environment = base.environment;
    const summaries = await this.summaries(environment, options.fresh);
    const limit = Math.max(0, Math.min(options.details ?? DEFAULT_PIE_DETAILS, summaries.length));
    const ordered = [...summaries].sort((a, b) => b.id - a.id);
    const pies: PieOverview[] = [];
    const noteDetails: PiesNote[] = [];
    for (const [index, summary] of ordered.entries()) {
      let detail: PieDetail | undefined;
      if (index < limit) {
        try {
          detail = await this.detail(environment, summary.id, options.fresh);
        } catch (error) {
          if (isRetired(error)) throw error;
          const problem = asStructuredError(error);
          noteDetails.push({ code: "detail_unavailable", message: `Pie ${summary.id}: details unavailable (${problem.message}).`, pieId: summary.id, error: problem });
        }
      }
      pies.push(pieOverview(summary, detail, summary.id));
    }
    if (limit < summaries.length) {
      noteDetails.push({ code: "details_limited", message: `Slices were read for ${limit} of ${summaries.length} pies; Trading 212 allows one pie detail read every 5 seconds.`, read: limit, total: summaries.length, seconds: 5 });
    }
    const totals = pies.reduce((sum, pie) => ({ value: sum.value + pie.value, invested: sum.invested + pie.invested, result: sum.result + pie.result, cash: sum.cash + pie.cash }), { value: 0, invested: 0, result: 0, cash: 0 });
    const currency = await this.deps.trading.accountCurrency(environment);
    return {
      ...base,
      pies: currency ? pies.map((pie) => ({ ...pie, currency })) : pies,
      totals: { value: round(totals.value), invested: round(totals.invested), result: round(totals.result), cash: round(totals.cash) },
      ...(currency ? { currency } : {}),
      notes: noteDetails.map((note) => note.message),
      ...(noteDetails.length ? { noteDetails } : {}),
    };
  }

  /** One pie; its amounts carry the account currency, so a single-pie view never shows bare numbers. */
  async getPie(environment: TradingEnvironment, id: number): Promise<PieOverview> {
    this.assertCredentials(environment);
    const summaries = await this.summaries(environment);
    const detail = await this.detail(environment, id);
    const pie = pieOverview(summaries.find((item) => item.id === id), detail, id);
    const currency = await this.deps.trading.accountCurrency(environment);
    return currency ? { ...pie, currency } : pie;
  }

  /** Resolve tickers, normalise shares and fill unchanged settings so the broker gets a full body. */
  private async buildRequest(draft: PieChangeDraft, current?: PieOverview): Promise<PieRequest> {
    const instruments = await this.deps.trading.instruments(draft.environment);
    const sharesInput = draft.instrumentShares
      ?? Object.fromEntries((current?.instruments ?? []).map((item) => [item.ticker, item.targetShare]));
    const resolved: Record<string, number> = {};
    for (const [query, share] of Object.entries(sharesInput)) {
      const ticker = resolveInstrumentFromList(instruments, query).ticker;
      resolved[ticker] = (resolved[ticker] ?? 0) + share;
    }
    const name = (draft.name ?? current?.settings?.name ?? "").trim();
    if (!name || name.length > 100) fail("INVALID_INPUT", "A pie needs a name of 1 to 100 characters", { field: "name" });
    if (draft.goal !== undefined && (!Number.isFinite(draft.goal) || draft.goal <= 0)) fail("INVALID_INPUT", "goal must be a positive amount", { field: "goal" });
    if (draft.endDate !== undefined && !(Date.parse(draft.endDate) > Date.now())) fail("INVALID_INPUT", "endDate must be a future date", { field: "endDate" });
    const goal = draft.goal ?? current?.settings?.goal;
    const endDate = draft.endDate ?? current?.settings?.endDate;
    const icon = draft.icon ?? current?.settings?.icon;
    return {
      name,
      instrumentShares: normaliseShares(resolved),
      dividendCashAction: draft.dividendCashAction ?? current?.settings?.dividendCashAction ?? "REINVEST",
      ...(icon ? { icon } : {}),
      ...(goal ? { goal } : {}),
      ...(endDate ? { endDate } : {}),
    };
  }

  async preparePieChange(draft: PieChangeDraft): Promise<PieChangePreview> {
    this.assertCredentials(draft.environment);
    await this.assertServed(draft.environment);
    if (draft.action !== "create" && (draft.pieId === undefined || !Number.isInteger(draft.pieId) || draft.pieId <= 0))
      fail("INVALID_INPUT", `pieId is required to ${draft.action} a pie`, { field: "pieId" });
    const current = draft.action === "create" ? undefined : await this.getPie(draft.environment, draft.pieId!);
    const notices = ["Trading 212 marks the pies API as deprecated. It still works, but it may change or stop."];
    if (draft.environment === "live") notices.push("LIVE: this changes a pie in your real-money account.");
    let request: PieRequest | undefined;
    let duplicate: PendingPieChange["duplicate"];
    let changes: PieChangePreview["changes"] = [];

    if (draft.action === "create" || draft.action === "update") {
      if (draft.action === "create" && !draft.instrumentShares) fail("INVALID_INPUT", "instrumentShares is required to create a pie", { field: "instrumentShares" });
      request = await this.buildRequest(draft, current);
      const before = new Map((current?.instruments ?? []).map((item) => [item.ticker, item.targetShare]));
      const tickers = new Set([...before.keys(), ...Object.keys(request.instrumentShares)]);
      changes = [...tickers]
        .map((ticker) => ({ ticker, from: before.get(ticker) ?? 0, to: request!.instrumentShares[ticker] ?? 0 }))
        .filter((change) => Math.abs(change.from - change.to) >= 1e-6)
        .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from));
      const removed = changes.filter((change) => change.to === 0 && (current?.instruments?.find((item) => item.ticker === change.ticker)?.ownedQuantity ?? 0) > 0);
      if (removed.length) notices.push(`Removing ${removed.map((item) => item.ticker).join(", ")} takes those holdings out of the pie. Check in Trading 212 whether they are kept as shares or sold.`);
      if (draft.action === "update" && changes.length) notices.push("New target shares apply to future investments. Trading 212 does not rebalance existing holdings unless you ask it to in the app.");
      if (draft.action === "create") notices.push("Creating a pie invests nothing. Add money to it in Trading 212, or with an order basket.");
    } else if (draft.action === "duplicate") {
      duplicate = { ...(draft.name ? { name: draft.name.trim().slice(0, 100) } : {}), ...(draft.icon ? { icon: draft.icon } : {}) };
      notices.push("The copy has the same slices and settings and starts empty.");
    } else {
      const value = current?.value ?? 0;
      notices.push(value > 0
        ? `This pie holds about ${value} in value. Deleting it takes the holdings out of the pie; Trading 212 decides whether they stay as shares or are sold, so check the app first.`
        : "This pie holds nothing, so deleting it moves no money.");
    }

    const pending: PendingPieChange = {
      environment: draft.environment,
      action: draft.action,
      ...(draft.pieId === undefined || draft.action === "create" ? {} : { pieId: draft.pieId }),
      ...(request ? { request } : {}),
      ...(duplicate ? { duplicate } : {}),
    };
    const token = randomToken();
    const expiresAt = Date.now() + this.deps.config.confirmationTtlSeconds * 1000;
    await this.deps.store.put(`pie-confirm:${token}`, pending, expiresAt);
    await this.deps.trading.recordActivity("pie_prepared", draft.environment, { outcome: draft.action, ...(pending.pieId ? { pieId: pending.pieId } : {}) });
    return {
      kind: "pie_change_preview",
      token,
      expiresAt: new Date(expiresAt).toISOString(),
      environment: draft.environment,
      action: draft.action,
      ...(pending.pieId ? { pieId: pending.pieId } : {}),
      ...(request ? { request } : {}),
      ...(current ? { current } : {}),
      changes,
      notices,
    };
  }

  /** What a pie confirmation token would change, read without using it (order-confirm.ts). */
  async describePieChange(token: string): Promise<PendingDescription> {
    const pending = await this.deps.store.get<PendingPieChange>(`pie-confirm:${token}`);
    if (!pending) fail("CONFIRMATION_EXPIRED", "Confirmation token is invalid or expired");
    const name = pending.request?.name ?? pending.duplicate?.name;
    const shares = pending.action === "create" || pending.action === "update" ? pending.request?.instrumentShares : undefined;
    return { kind: "pie", environment: pending.environment, action: pending.action, ...(pending.pieId === undefined ? {} : { pieId: pending.pieId }), ...(name ? { name } : {}), ...(shares ? { shares } : {}) };
  }

  /** Send a confirmed pie change once. Live changes need the second confirmation, as orders do. */
  async executePieChange(token: string, options: { liveAcknowledged?: boolean } = {}): Promise<PieChangeResult> {
    const key = `pie-confirm:${token}`;
    const peeked = await this.deps.store.get<PendingPieChange>(key);
    if (!peeked) fail("CONFIRMATION_EXPIRED", "Confirmation token is invalid or expired");
    // Retired since the review: nothing is sent, and the token is left to expire.
    await this.assertServed(peeked.environment);
    if (peeked.environment === "live" && !options.liveAcknowledged) fail("LIVE_ACK_REQUIRED", "Live pie changes need the second confirmation that a real-money account will change");
    const pending = await this.deps.store.consume<PendingPieChange>(key);
    if (!pending) fail("CONFIRMATION_EXPIRED", "Confirmation token is invalid or expired");

    const client = this.client(pending.environment);
    const base = { kind: "pie_change_result" as const, environment: pending.environment, action: pending.action };
    try {
      let pie: PieDetail | undefined;
      if (pending.action === "create") pie = await client.createPie(pending.request!);
      else if (pending.action === "update") pie = await client.updatePie(pending.pieId!, pending.request!);
      else if (pending.action === "duplicate") pie = await client.duplicatePie(pending.pieId!, pending.duplicate ?? {});
      else await client.deletePie(pending.pieId!);
      const pieId = pie?.settings?.id ?? pending.pieId;
      await this.forget(pending.environment, pending.pieId);
      await this.deps.trading.recordActivity("pie_submitted", pending.environment, { outcome: pending.action, ...(pieId ? { pieId } : {}) });
      return { ...base, ok: true, status: "submitted", ...(pieId ? { pieId } : {}), ...(pie ? { pie } : {}), message: `${pending.environment.toUpperCase()} pie ${pending.action} sent to Trading 212.` };
    } catch (error) {
      await this.forget(pending.environment, pending.pieId);
      const unknown = error instanceof ExecutionStatusUnknownError;
      await this.deps.trading.recordActivity(unknown ? "pie_status_unknown" : "pie_rejected", pending.environment, { outcome: pending.action, ...(pending.pieId ? { pieId: pending.pieId } : {}) });
      // A refusal of the change itself, whatever its status: a 404 is the pie gone (deleted since the review), never the
      // pies API retired, which only the pie list says. Trading 212 carried nothing out.
      const missing = !unknown && error instanceof Trading212ApiError && error.status === 404 && pending.pieId !== undefined;
      const refusal = unknown ? undefined
        : missing ? { code: "PIE_NOT_FOUND" as const, message: `Pie ${pending.pieId} was not found at Trading 212 (404): it may have been deleted since the review. Nothing was changed; refresh your pies.`, details: { pieId: pending.pieId!, status: 404 } }
          : asStructuredError(error);
      const message = unknown ? "Trading 212 did not clearly confirm the pie change. Refresh your pies before trying again." : refusal!.message;
      return { ...base, ok: false, status: unknown ? "unknown" : "rejected", ...(pending.pieId ? { pieId: pending.pieId } : {}), message, ...(refusal ? { error: refusal } : {}) };
    }
  }
}

/** The refusal of every pies read and change once Trading 212 has retired the pies API. */
function retiredError(retirement: PiesRetirement): never {
  return fail("PIES_RETIRED", `Trading 212 has retired the pies API: it answered ${retirement.status} to a pies request at ${retirement.at}. TradePilot no longer reads or changes pies and asks again a day later; manage pies in the Trading 212 app. Your holdings and the cash in pies still show in the account.`, { status: retirement.status, since: retirement.at });
}

const isRetired = (error: unknown) => error instanceof TradePilotError && error.code === "PIES_RETIRED";
