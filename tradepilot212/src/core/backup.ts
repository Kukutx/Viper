// Backup and restore of TradePilot's own data, one account at a time. Journal notes, target weights, the watchlist, the
// goal, plans, alerts and the daily account value live only in TradePilot's store: Trading 212 has no copy, and a day
// of the value record that is lost cannot be read again (Trading 212 gives only today's value). A backup is one JSON
// document; a restore checks it, counts what it would do (the dry run) and only then writes, in one batch.
//
// KEY_FAMILIES below is the one list of every key family the app writes, with whether a backup carries it and why.
// Secrets (OAuth clients and tokens, confirmation tokens), locks, counters and caches never leave the server.

import { z } from "zod";
import type { TradingEnvironment } from "../shared/contracts.js";
import { ACCOUNT_ALERT_CONDITIONS, type AccountAlert, ALERT_CONDITIONS, type DcaPlan, MAX_ALERT_NOTE, MAX_PLAN_LABEL, MAX_PLAN_RUNS, PLAN_FREQUENCIES, PLAN_ORDER_TYPES, PLAN_RUN_BY, PLAN_RUN_OUTCOMES, type PriceAlert, type TargetAllocation } from "../shared/automation.js";
import {
  BACKUP_FORMAT, BACKUP_KINDS, BACKUP_SCHEMA_VERSION, MAX_BACKUP_BYTES, utf8Length,
  type BackupDocument, type BackupExport, type BackupImportReport, type BackupKind, type BackupKindReport, type BackupMode, type BackupNote, type BackupNoteCode,
} from "../shared/backup.js";
import type { InvestmentGoal } from "../shared/goal.js";
import { MAX_JOURNAL_TAG, MAX_JOURNAL_TAGS, MAX_JOURNAL_TEXT, type JournalEntry } from "../shared/journal.js";
import { MAX_WATCH_FILTERS, type ListingWatch } from "../shared/listings.js";
import { APP_META } from "../shared/meta.js";
import { validTimeZone } from "../shared/time-zone.js";
import { MAX_WATCH_NOTE, MAX_WATCHLIST, type WatchItem } from "../shared/watchlist.js";
import { accountAlertKey, MAX_ACCOUNT_ALERTS } from "./account-alerts.js";
import { alertKey, MAX_ALERTS } from "./alerts.js";
import { assertAutoExecuteAllowed, MAX_LIMIT_OFFSET_PERCENT, MAX_PLAN_LEGS, MAX_PLANS, planKey, scheduleFrom, storedPlan } from "./automation.js";
import type { RuntimeConfig } from "./config.js";
import { fail } from "./errors.js";
import { goalKey } from "./goals.js";
import { entryKey, MAX_JOURNAL_ENTRIES } from "./journal.js";
import { listingWatchKey } from "./listing-watch.js";
import { writeAll, type StateStore, type StateWrite } from "./state-store.js";
import { targetKey } from "./targets.js";
import { MAX_BASKET_LEGS } from "./trading-service.js";
import { VALUE_KEEP_MS, valueMonthKey, valueSeries, type StoredPoint } from "./value-history.js";
import { watchKey } from "./watchlist.js";
import { randomToken } from "./web-utils.js";
import { ORDER_SIDES, ORDER_TYPES, TRADING_ENVIRONMENTS } from "../shared/contracts.js";
import { GOAL_LIMITS, MAX_GOAL_NAME } from "../shared/goal.js";
import { isoDay } from "../shared/day.js";

/** Days of the account value one backup holds: more than the record keeps. */
const MAX_VALUE_DAYS = 5_000;
/** How far ahead of this server's clock a day's reading may be: a reading later than that was never made. */
const VALUE_CLOCK_SKEW_MS = 10 * 60_000;
/** The deepest a backup nests: its own shape goes about six levels deep. */
const MAX_DEPTH = 32;

type Stored = { environment: TradingEnvironment };

// ---- What each kind's entries look like: the checks a restore makes, which an export makes too. ----

const environment = z.enum(TRADING_ENVIRONMENTS);
const time = z.string().max(40).refine((value) => Number.isFinite(Date.parse(value)), "Expected an ISO date-time");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
/** Ids end up in store keys: letters, digits, _ and - only. */
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Expected an id of letters, digits, _ or -");
const ticker = z.string().regex(/^[^\s:]{1,40}$/, "Expected a Trading 212 ticker");
const positive = z.number().positive();

const journalEntry = z.object({
  id, environment, ticker,
  orderId: z.string().regex(/^\d{1,20}$/).optional(),
  order: z.object({ side: z.enum(ORDER_SIDES), type: z.enum(ORDER_TYPES), quantity: z.number(), unconfirmed: z.literal(true).optional() }).optional(),
  thesis: z.string().max(MAX_JOURNAL_TEXT).optional(),
  review: z.string().max(MAX_JOURNAL_TEXT).optional(),
  tags: z.array(z.string().max(MAX_JOURNAL_TAG)).max(MAX_JOURNAL_TAGS).optional(),
  createdAt: time,
  updatedAt: time.optional(),
}).refine((entry) => Boolean(entry.thesis || entry.review), "A journal note needs a thesis or a review");

const targetAllocation = z.object({
  environment,
  targets: z.array(z.object({ ticker, weight: z.number().gt(0).max(1) })).min(1).max(MAX_BASKET_LEGS),
  cashWeight: z.number().min(0).max(1),
  driftThreshold: z.number().gt(0).lt(1),
  sellUntargeted: z.boolean().optional(),
  updatedAt: time,
  lastNotifiedAt: time.optional(),
}).refine((saved) => new Set(saved.targets.map((target) => target.ticker)).size === saved.targets.length, "A ticker is named more than once")
  .refine((saved) => saved.targets.reduce((sum, target) => sum + target.weight, 0) + saved.cashWeight <= 1 + 1e-6, "Targets and cash add up to more than 100%");

const investmentGoal = z.object({
  environment,
  target: positive,
  by: day,
  monthly: z.number().min(0),
  expectedReturn: z.number().min(GOAL_LIMITS.expectedReturn.min).max(GOAL_LIMITS.expectedReturn.max),
  volatility: z.number().min(GOAL_LIMITS.volatility.min).max(GOAL_LIMITS.volatility.max),
  inflation: z.number().min(GOAL_LIMITS.inflation.min).max(GOAL_LIMITS.inflation.max).optional(),
  start: z.object({ value: z.number(), at: time }).optional(),
  currency: z.string().min(3).max(8).optional(),
  name: z.string().max(MAX_GOAL_NAME).optional(),
  createdAt: time,
  updatedAt: time,
});

const watchItem = z.object({
  environment, ticker,
  note: z.string().max(MAX_WATCH_NOTE).optional(),
  addedAt: time,
  addedPrice: positive.optional(),
});

const planLeg = z.object({
  ticker, amount: positive,
  orderType: z.enum(PLAN_ORDER_TYPES).optional(),
  limitOffsetPercent: z.number().min(0).max(MAX_LIMIT_OFFSET_PERCENT).optional(),
});
const planRun = z.object({
  dueAt: time, at: time,
  outcome: z.enum(PLAN_RUN_OUTCOMES),
  submitted: z.number().int().min(0).optional(),
  legs: z.number().int().min(0).optional(),
  by: z.enum(PLAN_RUN_BY).optional(),
  message: z.string().max(1000),
});
const dcaPlan = z.object({
  id, environment,
  label: z.string().max(MAX_PLAN_LABEL),
  legs: z.array(planLeg).max(MAX_PLAN_LEGS),
  targetAmount: positive.optional(),
  frequency: z.enum(PLAN_FREQUENCIES),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  weekday: z.number().int().min(1).max(7).optional(),
  hour: z.number().int().min(0).max(23),
  timeZone: z.string().max(64).refine(validTimeZone, "Unknown time zone"),
  anchorDay: day.optional(),
  autoExecute: z.boolean(),
  paused: z.boolean(),
  nextRunAt: time,
  lastRunAt: time.optional(),
  lastOutcome: z.string().max(4000).optional(),
  runs: z.array(planRun).max(MAX_PLAN_RUNS).optional(),
  inFlightDueAt: time.optional(),
  inFlightSince: time.optional(),
  createdAt: time,
}).refine((plan) => (plan.legs.length > 0) !== (plan.targetAmount !== undefined), "A plan has either legs or a targetAmount")
  .refine((plan) => plan.frequency !== "monthly" || plan.dayOfMonth !== undefined, "A monthly plan needs dayOfMonth")
  .refine((plan) => (plan.frequency !== "weekly" && plan.frequency !== "biweekly") || plan.weekday !== undefined, "A weekly plan needs weekday");

const priceAlert = z.object({
  id, environment, ticker,
  condition: z.enum(ALERT_CONDITIONS),
  price: positive.optional(),
  percent: positive.optional(),
  highWatermark: z.number().optional(),
  note: z.string().max(MAX_ALERT_NOTE).optional(),
  createdAt: time,
  lastPrice: z.number().optional(),
  lastCheckedAt: time.optional(),
  triggeredAt: time.optional(),
  triggeredPrice: z.number().optional(),
  lastTriggeredAt: time.optional(),
  triggeredDay: day.optional(),
  lastDayChange: z.number().optional(),
  lastCloseDate: day.optional(),
}).refine((alert) => (alert.condition === "above" || alert.condition === "below" ? alert.price !== undefined : alert.percent !== undefined), "A price alert needs its price or percent");

const accountAlert = z.object({
  id, environment,
  condition: z.enum(ACCOUNT_ALERT_CONDITIONS),
  amount: positive.optional(),
  percent: positive.optional(),
  currency: z.string().min(3).max(8).optional(),
  note: z.string().max(MAX_ALERT_NOTE).optional(),
  createdAt: time,
  lastValue: z.number().optional(),
  lastCheckedAt: time.optional(),
  triggeredAt: time.optional(),
  triggeredValue: z.number().optional(),
  lastTriggeredAt: time.optional(),
  triggeredDay: day.optional(),
  lastDay: day.optional(),
}).refine((alert) => (alert.condition === "day_move" ? alert.percent !== undefined : alert.amount !== undefined), "An account alert needs its amount or percent");

const listingWatch = z.object({
  environment,
  types: z.array(z.string().min(1).max(20)).max(MAX_WATCH_FILTERS),
  currencies: z.array(z.string().regex(/^[A-Z]{3}$/)).max(MAX_WATCH_FILTERS),
  createdAt: time,
  lastCheckedAt: time.optional(),
  lastFoundAt: time.optional(),
  lastFound: z.number().int().min(0).optional(),
});

const storedValuePoint = z.object({
  date: day,
  totalValue: z.number(),
  cash: z.number().optional(),
  invested: z.number().optional(),
  at: time,
  /** The Trading 212 account the value was read from, so a restored record keeps one account's days together. */
  account: z.number().int().optional(),
});
/** A day in a backup: its value is the last one read that UTC day, so its reading falls on that day. */
const valuePoint = storedValuePoint.refine((point) => isoDay(Date.parse(point.at)) === point.date, { message: "The reading is not on the day it is for", path: ["at"] });
/** A reading later than this server's clock allows was never made. */
const readLater = (point: StoredPoint, now: Date) => Date.parse(point.at) > now.getTime() + VALUE_CLOCK_SKEW_MS;

// ---- How each kind is stored and restored. ----

interface RestoreContext {
  target: TradingEnvironment;
  /** Restored into the other account than the backup's. */
  cross: boolean;
  mode: BackupMode;
  now: Date;
  /** The account's entries of this kind now. */
  mine: Array<{ key: string; value: Stored }>;
  /** Count a note for this kind. */
  note: (code: BackupNoteCode) => void;
  /** Kept through one kind's restore. */
  scratch: Map<string, string>;
}

interface ItemKind<T extends Stored> {
  kind: Exclude<BackupKind, "valueHistory">;
  item: z.ZodType<T>;
  /** The most entries of this kind one backup holds (one account's). */
  max: number;
  /** Where an entry is stored, by the module that keeps it. */
  key: (item: T) => string;
  /** The store's cap: in one account, or over both. */
  limit?: { count: number; per: "account" | "server" };
  /** For kinds keyed by an id of their own rather than the account: an id the other account uses is given a new one. */
  id?: { of: (item: T) => string; with: (item: T, id: string) => T };
  /** A stored value in today's shape, before it is checked. */
  stored?: (value: T) => T;
  order: (a: T, b: T) => number;
  /** Changes on the way in; a note code leaves the entry out. */
  restore?: (item: T, key: string, context: RestoreContext) => T | BackupNoteCode;
}

const itemKind = <T extends Stored>(kind: ItemKind<T>) => kind as unknown as ItemKind<Stored>;
const byCreated = (a: { createdAt: string }, b: { createdAt: string }) => a.createdAt.localeCompare(b.createdAt);
const byId = <T extends { id: string }>() => ({ of: (item: T) => item.id, with: (item: T, next: string) => ({ ...item, id: next }) });

const JOURNAL = itemKind<JournalEntry>({
  kind: "journal", item: journalEntry, max: MAX_JOURNAL_ENTRIES, key: (entry) => entryKey(entry.id),
  limit: { count: MAX_JOURNAL_ENTRIES, per: "server" }, id: byId<JournalEntry>(), order: (a, b) => byCreated(a, b) || a.id.localeCompare(b.id),
  restore: (entry, key, context) => {
    let next = entry;
    // An order id is the first account's; in the other one it names nothing (or another order).
    if (context.cross && (entry.orderId !== undefined || entry.order !== undefined)) {
      const { orderId: _orderId, order: _order, ...rest } = entry;
      next = rest;
      context.note("order_links_dropped");
    }
    if (next.orderId === undefined) return next;
    // One note per order: a merge leaves a note on an order that already has another one.
    if (!context.scratch.has("")) {
      context.scratch.set("", "");
      if (context.mode === "merge") for (const mine of context.mine) { const orderId = (mine.value as JournalEntry).orderId; if (orderId) context.scratch.set(orderId, mine.key); }
    }
    const holder = context.scratch.get(next.orderId);
    if (holder !== undefined && holder !== key) return "order_has_note";
    context.scratch.set(next.orderId, key);
    return next;
  },
});

const TARGETS = itemKind<TargetAllocation>({ kind: "targets", item: targetAllocation, max: 1, key: (saved) => targetKey(saved.environment), order: () => 0 });

const GOAL = itemKind<InvestmentGoal>({ kind: "goal", item: investmentGoal, max: 1, key: (goal) => goalKey(goal.environment), order: () => 0 });

const WATCHLIST = itemKind<WatchItem>({
  kind: "watchlist", item: watchItem, max: MAX_WATCHLIST, key: (item) => watchKey(item.environment, item.ticker),
  limit: { count: MAX_WATCHLIST, per: "account" }, order: (a, b) => a.addedAt.localeCompare(b.addedAt) || a.ticker.localeCompare(b.ticker),
});

const PLANS = itemKind<DcaPlan>({
  kind: "plans", item: dcaPlan, max: MAX_PLANS, key: (plan) => planKey(plan.id), limit: { count: MAX_PLANS, per: "server" }, id: byId<DcaPlan>(),
  stored: (plan) => storedPlan(plan), order: (a, b) => byCreated(a, b) || a.id.localeCompare(b.id),
  restore: (plan, _key, context) => {
    // Never back with a run being sent: that mark belongs to the server that set it.
    const { inFlightDueAt: _due, inFlightSince: _since, ...rest } = plan;
    let next: DcaPlan = rest;
    // Nothing comes back running unattended: a Live plan never can, and a Demo plan waits until it is turned on again.
    if (next.autoExecute) { next = { ...next, autoExecute: false }; context.note("auto_execute_off"); }
    // A due date that passed is not run on arrival: the plan is due at its next date from now.
    if (!(Date.parse(next.nextRunAt) > context.now.getTime())) {
      next = { ...next, nextRunAt: scheduleFrom(next, context.now).toISOString() };
      context.note("plans_rescheduled");
    }
    assertAutoExecuteAllowed(next.environment, next.autoExecute);
    return next;
  },
});

const PRICE_ALERTS = itemKind<PriceAlert>({
  kind: "priceAlerts", item: priceAlert, max: MAX_ALERTS, key: (alert) => alertKey(alert.id), limit: { count: MAX_ALERTS, per: "server" },
  id: byId<PriceAlert>(), order: (a, b) => byCreated(a, b) || a.id.localeCompare(b.id),
});

const ACCOUNT_ALERTS = itemKind<AccountAlert>({
  kind: "accountAlerts", item: accountAlert, max: MAX_ACCOUNT_ALERTS, key: (alert) => accountAlertKey(alert.id), limit: { count: MAX_ACCOUNT_ALERTS, per: "server" },
  id: byId<AccountAlert>(), order: (a, b) => byCreated(a, b) || a.id.localeCompare(b.id),
});

const LISTING_ALERT = itemKind<ListingWatch>({ kind: "listingAlert", item: listingWatch, max: 1, key: (watch) => listingWatchKey(watch.environment), order: () => 0 });

export interface KeyFamily {
  /** Every key of the family starts with it: the name, then a colon. */
  prefix: string;
  backup: "include" | "exclude";
  why: string;
  /** For included families: the kind it is restored as. */
  kind?: BackupKind;
}

const include = (prefix: string, kind: ItemKind<Stored> | "valueHistory", why: string): KeyFamily => ({ prefix, backup: "include", kind: kind === "valueHistory" ? kind : kind.kind, why });
const exclude = (prefix: string, why: string): KeyFamily => ({ prefix, backup: "exclude", why });

/**
 * Every key family the app writes to its store, and whether a backup carries it. A key's family is its name up to the
 * first colon. A test reads the source and fails on a family written anywhere that this list does not name.
 */
export const KEY_FAMILIES: readonly KeyFamily[] = [
  include("journal:", JOURNAL, "Trade journal notes: written by the user, nowhere else."),
  include("targets:", TARGETS, "Saved target weights."),
  include("goal:", GOAL, "The investment goal."),
  include("watch:", WATCHLIST, "The watchlist; Trading 212's Public API has none."),
  include("plan:", PLANS, "Investment plans; restored without unattended execution."),
  include("alert:", PRICE_ALERTS, "Price alerts."),
  include("account-alert:", ACCOUNT_ALERTS, "Account alerts."),
  include("listing-watch:", LISTING_ALERT, "The listing alert."),
  include("value-history:", "valueHistory", "The daily account value: Trading 212 gives only today's, so a lost day cannot be read again."),
  exclude("client:", "OAuth client registrations: sign-in credentials of this server."),
  exclude("code:", "OAuth authorization codes: secrets."),
  exclude("refresh:", "OAuth refresh token ids: secrets."),
  exclude("refresh-revoked:", "OAuth refresh token revocations."),
  exclude("refresh-used:", "OAuth refresh token reuse marks."),
  exclude("rate:", "Sign-in rate-limit counters."),
  exclude("confirm:", "One-time order confirmation tokens."),
  exclude("pie-confirm:", "One-time pie change confirmation tokens."),
  exclude("send-lock:", "Locks held while an order is sent."),
  exclude("send-owner:", "Which send holds an environment's send lock."),
  exclude("verify:", "Read-back records for writes whose result was unclear; they belong to the server that sent them."),
  exclude("link:", "Linked protective orders: order ids at Trading 212; restored, one could cancel an order."),
  exclude("activity:", "The activity log: events of this server, kept 90 days."),
  exclude("usage:", "Today's order count and value for the policy."),
  exclude("plan-due:", "Marks that a plan's due date was announced."),
  exclude("plan-lock:", "Locks held while a plan runs."),
  exclude("plan-unclear:", "Marks that a plan's run was cut off."),
  exclude("plan-send:", "Claims that one scheduler run is sending a plan's due date."),
  exclude("plan-skip:", "Marks that a plan's skipped run was logged."),
  exclude("journal-order:", "Locks held while a note on an order is saved."),
  exclude("goal-milestone:", "The goal's milestone reached: measured again at the next check, without a notice."),
  exclude("listing-seen:", "Instruments the listing alert has seen: Trading 212's list; a restored alert takes what is listed at its first check as seen."),
  exclude("drift-check:", "Hourly slot of the target drift check."),
  exclude("value-snapshot:", "Hourly slot of the account value record."),
  exclude("order-watch:", "Open orders at the last order check."),
  exclude("order-watch-slot:", "Slot of the order check."),
  exclude("order-fills:", "Fill times for the daily digest."),
  exclude("digest:", "Marks that a daily digest was sent."),
  exclude("digest-try:", "Daily digest attempts."),
  exclude("digest-value:", "The account value at the last digest."),
  exclude("digest-dividends:", "Dividends the digest has reported."),
  exclude("report:", "Marks that a weekly or monthly report was sent."),
  exclude("report-try:", "Report attempts."),
  exclude("notify-outbox:", "Notifications waiting to be sent."),
  exclude("pies-cache:", "Cached pie list."),
  exclude("pie-cache:", "Cached pie details."),
  exclude("pies-retired:", "That Trading 212 retired the pies API: asked again a day later."),
  exclude("ledger:", "Copy of Trading 212's history, read again from Trading 212."),
  exclude("value-estimate:", "The last estimate of the days before recording began: made again from the history."),
  exclude("value-estimate-slot:", "Daily slot of the value estimate."),
];

const ITEM_KINDS: ReadonlyArray<ItemKind<Stored>> = [JOURNAL, TARGETS, GOAL, WATCHLIST, PLANS, PRICE_ALERTS, ACCOUNT_ALERTS, LISTING_ALERT];
const itemKindOf = (kind: BackupKind) => ITEM_KINDS.find((item) => item.kind === kind);
const prefixOf = (kind: BackupKind) => KEY_FAMILIES.find((family) => family.kind === kind)!.prefix;

/** The family a key belongs to, or undefined for one no family names. */
export function keyFamily(key: string): KeyFamily | undefined {
  const name = key.slice(0, key.indexOf(":") + 1);
  return name ? KEY_FAMILIES.find((family) => family.prefix === name) : undefined;
}

// ---- The document. ----

const documentSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
  exportedAt: time,
  app: z.object({ name: z.string().max(80), version: z.string().max(40) }),
  environment,
  sampleData: z.boolean().optional(),
  data: z.object(Object.fromEntries(BACKUP_KINDS.map((kind) => {
    const item = itemKindOf(kind);
    return [kind, (item ? z.array(item.item).max(item.max) : z.array(valuePoint).max(MAX_VALUE_DAYS)).optional()];
  }))),
}).superRefine((document, context) => {
  for (const kind of BACKUP_KINDS) {
    if (kind === "valueHistory") continue;
    (document.data[kind] as Stored[] | undefined)?.forEach((item, index) => {
      if (item.environment !== document.environment) context.addIssue({ code: "custom", path: ["data", kind, index, "environment"], message: `Not the backup's account (${document.environment})` });
    });
  }
});

/**
 * A value without its null fields (a figure that was not a number is stored as null), which the checks take as left
 * out. Nesting deeper than any backup's is refused as BACKUP_INVALID, before it could exhaust the stack.
 */
function withoutNulls(value: unknown, depth = 0): unknown {
  if (!value || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) invalid("too_deep", `The backup does not pass its checks: it nests deeper than ${MAX_DEPTH} levels, which no TradePilot backup does.`);
  if (Array.isArray(value)) return value.map((item) => withoutNulls(item, depth + 1));
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null).map(([key, item]) => [key, withoutNulls(item, depth + 1)]));
}

/** The same JSON whatever order its keys are in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

const invalid = (reason: string, message: string, details: Record<string, string | number> = {}): never => fail("BACKUP_INVALID", message, { reason, ...details });

const megabytes = (bytes: number) => Math.round(bytes / 100_000) / 10;

/**
 * Read and check a backup: JSON text or the parsed document. Throws BACKUP_INVALID with the reason. `now` is the clock
 * a day's reading is held to.
 */
export function parseBackup(content: unknown, now = new Date()): BackupDocument {
  let raw = content;
  if (typeof content === "string") {
    // Counted in bytes, as the file the widget checks is: text in Chinese takes three a character.
    const size = utf8Length(content);
    if (size > MAX_BACKUP_BYTES) invalid("too_large", `The backup is ${megabytes(size)} MB, more than the ${MAX_BACKUP_BYTES / 1_000_000} MB a restore reads.`, { size, max: MAX_BACKUP_BYTES });
    try {
      raw = JSON.parse(content.replace(/^﻿/, ""));
    } catch {
      invalid("not_json", "This is not a TradePilot backup: it is not JSON.");
    }
  }
  const head = raw && typeof raw === "object" ? raw as { format?: unknown; schemaVersion?: unknown } : {};
  if (head.format !== BACKUP_FORMAT) invalid("not_backup", `This is not a TradePilot backup: format is not "${BACKUP_FORMAT}".`);
  if (head.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    // Only a whole number is said back: the field is the file's, of any length.
    const found = Number.isSafeInteger(head.schemaVersion) ? head.schemaVersion as number : undefined;
    invalid("schema_version", found !== undefined && found > BACKUP_SCHEMA_VERSION
      ? `This backup is schema version ${found}, from a newer TradePilot; this one reads version ${BACKUP_SCHEMA_VERSION}. Update TradePilot, then restore it.`
      : `This backup's schema version ${found === undefined ? "is not a version number" : `(${found}) is not one`} TradePilot reads; it reads version ${BACKUP_SCHEMA_VERSION}.`,
    { ...(found === undefined ? {} : { found }), version: BACKUP_SCHEMA_VERSION });
  }
  const parsed = documentSchema.safeParse(withoutNulls(raw));
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".") || "document"}: ${issue.message}`);
    invalid("invalid", `The backup does not pass its checks: ${issues.join("; ")}${parsed.error.issues.length > 3 ? ` (and ${parsed.error.issues.length - 3} more)` : ""}.`, { issue: issues[0]! });
  }
  const document = parsed.data as BackupDocument;
  // A day read later than now was never read: a reading from the future would win every day it is restored over.
  const later = (document.data.valueHistory as StoredPoint[] | undefined)?.findIndex((point) => readLater(point, now)) ?? -1;
  if (later >= 0) {
    const issue = `data.valueHistory.${later}.at: Later than this server's clock`;
    invalid("invalid", `The backup does not pass its checks: ${issue}.`, { issue });
  }
  return document;
}

export interface RestoreOptions {
  /** The account to restore into; the backup's own when left out. */
  environment?: TradingEnvironment;
  mode?: BackupMode;
  /** Needed to restore into the other account than the backup's. */
  allowOtherEnvironment?: boolean;
  /** Plans are restored only where order tools are on; otherwise they are left as they are. */
  allowPlans?: boolean;
  now?: Date;
}

type Counts = Omit<BackupKindReport, "name">;
const emptyCounts = (inBackup: number): Counts => ({ inBackup, added: 0, overwritten: 0, unchanged: 0, skipped: 0, removed: 0 });

export class Backups {
  constructor(private readonly deps: { config: RuntimeConfig; store: StateStore }) {}

  /** One account's data as a backup document. Entries that would not pass a restore's checks are left out and counted. */
  async export(environment: TradingEnvironment, now = new Date()): Promise<BackupExport> {
    const data: Partial<Record<BackupKind, unknown[]>> = {};
    const counts = Object.fromEntries(BACKUP_KINDS.map((kind) => [kind, 0])) as Record<BackupKind, number>;
    let leftOut = 0;
    for (const kind of BACKUP_KINDS) {
      const items = kind === "valueHistory" ? await this.exportValues(environment, now) : await this.exportItems(itemKindOf(kind)!, environment);
      leftOut += items.leftOut;
      data[kind] = items.items;
      counts[kind] = items.items.length;
    }
    const backup: BackupDocument = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: now.toISOString(),
      app: { name: APP_META.name, version: APP_META.version },
      environment,
      ...(this.deps.config.sampleData && environment === "demo" ? { sampleData: true } : {}),
      data,
    };
    return {
      kind: "backup_export", environment, fileName: `tradepilot212-backup-${environment}-${isoDay(now)}.json`,
      counts, ...(leftOut ? { leftOut } : {}), backup, timestamp: now.toISOString(),
    };
  }

  private async exportItems(kind: ItemKind<Stored>, environment: TradingEnvironment): Promise<{ items: Stored[]; leftOut: number }> {
    const items: Stored[] = [];
    let leftOut = 0;
    for (const entry of await this.deps.store.list<Stored>(prefixOf(kind.kind))) {
      if ((entry.value as Stored | undefined)?.environment !== environment) continue;
      let parsed: ReturnType<typeof kind.item.safeParse>;
      try {
        const raw = withoutNulls(entry.value) as Stored;
        parsed = kind.item.safeParse(kind.stored ? kind.stored(raw) : raw);
      } catch {
        leftOut += 1;
        continue;
      }
      if (parsed.success) items.push(parsed.data);
      else leftOut += 1;
    }
    items.sort(kind.order);
    return { items: items.slice(0, kind.max), leftOut: leftOut + Math.max(0, items.length - kind.max) };
  }

  private async exportValues(environment: TradingEnvironment, now: Date): Promise<{ items: StoredPoint[]; leftOut: number }> {
    const points: StoredPoint[] = [];
    let leftOut = 0;
    for (const point of await this.storedPoints(environment)) {
      const parsed = point === undefined ? undefined : valuePoint.safeParse(point);
      if (parsed?.success && !readLater(parsed.data, now)) points.push(parsed.data);
      else leftOut += 1;
    }
    points.sort((a, b) => a.date.localeCompare(b.date));
    return { items: points.slice(-MAX_VALUE_DAYS), leftOut: leftOut + Math.max(0, points.length - MAX_VALUE_DAYS) };
  }

  /** The recorded days of an account's value as stored, without their null fields; undefined for one nested too deep. */
  private async storedPoints(environment: TradingEnvironment): Promise<unknown[]> {
    const series = valueSeries(this.deps.config.sampleData, environment);
    const points: unknown[] = [];
    for (const entry of await this.deps.store.list<unknown[]>(`value-history:${series}:`)) {
      for (const point of Array.isArray(entry.value) ? entry.value : []) {
        try {
          points.push(withoutNulls(point));
        } catch {
          points.push(undefined);
        }
      }
    }
    return points;
  }

  /** The dry run: what a restore would do, with nothing written. */
  async preview(content: unknown, options: RestoreOptions = {}): Promise<BackupImportReport> {
    return (await this.plan(parseBackup(content, options.now), options)).report;
  }

  /** Restore a backup: the same plan as the dry run, then written in one batch. */
  async restore(content: unknown, options: RestoreOptions = {}): Promise<BackupImportReport> {
    const backup = parseBackup(content, options.now);
    const target = options.environment ?? backup.environment;
    if (target !== backup.environment && !options.allowOtherEnvironment)
      fail("INVALID_INPUT", `This backup is of the ${backup.environment.toUpperCase()} account. Restoring it into ${target.toUpperCase()} needs allowOtherEnvironment: true.`, { field: "allowOtherEnvironment", from: backup.environment, to: target });
    const { report, writes } = await this.plan(backup, options);
    await writeAll(this.deps.store, writes);
    return { ...report, kind: "backup_import", applied: true };
  }

  private async plan(backup: BackupDocument, options: RestoreOptions): Promise<{ report: BackupImportReport; writes: StateWrite[] }> {
    const now = options.now ?? new Date();
    const target = options.environment ?? backup.environment;
    const mode = options.mode ?? "merge";
    const cross = target !== backup.environment;
    const notes = new Map<string, BackupNote>();
    const note = (code: BackupNoteCode, kind?: BackupKind, count = 1) => {
      const key = `${code}:${kind ?? ""}`;
      const current = notes.get(key);
      notes.set(key, { code, ...(kind ? { kind } : {}), count: (current?.count ?? 0) + count });
    };
    if (cross) note("other_environment");
    if (backup.sampleData) note("sample_data");
    const kinds: BackupKindReport[] = [];
    const writes: StateWrite[] = [];
    for (const kind of BACKUP_KINDS) {
      const incoming = backup.data[kind];
      if (incoming === undefined) {
        note("kinds_missing");
        kinds.push({ name: kind, ...emptyCounts(0) });
        continue;
      }
      if (kind === "plans" && options.allowPlans === false) {
        if (incoming.length) note("plans_need_order_tools", kind);
        kinds.push({ name: kind, ...emptyCounts(incoming.length), skipped: incoming.length });
        continue;
      }
      // The account value is the account's own record: its days are never moved into another account, the other
      // environment's or the simulated one's (whose record is kept apart, value-history.ts), where they would stand
      // beside that account's days or in their place.
      if (kind === "valueHistory" && (cross || Boolean(backup.sampleData) !== (this.deps.config.sampleData && target === "demo"))) {
        if (incoming.length) note("days_other_environment", kind);
        kinds.push({ name: kind, ...emptyCounts(incoming.length), skipped: incoming.length });
        continue;
      }
      const counts = kind === "valueHistory"
        ? await this.planValues(incoming as StoredPoint[], target, mode, now, writes, (code, count) => note(code, kind, count))
        : await this.planItems(itemKindOf(kind)!, incoming as Stored[], { target, cross, mode, now }, writes, (code) => note(code, kind));
      kinds.push({ name: kind, ...counts });
    }
    return {
      report: {
        kind: "backup_preview",
        environment: target,
        from: { environment: backup.environment, exportedAt: backup.exportedAt, appVersion: backup.app.version, ...(backup.sampleData ? { sampleData: true } : {}) },
        mode, crossEnvironment: cross, applied: false, kinds, notes: [...notes.values()], timestamp: now.toISOString(),
      },
      writes,
    };
  }

  private async planItems(kind: ItemKind<Stored>, incoming: Stored[], run: Pick<RestoreContext, "target" | "cross" | "mode" | "now">, writes: StateWrite[], note: (code: BackupNoteCode) => void): Promise<Counts> {
    const counts = emptyCounts(incoming.length);
    const existing = await this.deps.store.list<Stored>(prefixOf(kind.kind));
    const byKey = new Map(existing.map((entry) => [entry.key, entry.value]));
    const mine = existing.filter((entry) => entry.value?.environment === run.target);
    const context: RestoreContext = { ...run, mine, note, scratch: new Map() };
    const others = existing.length - mine.length;
    const limit = !kind.limit ? Infinity : kind.limit.per === "account" ? kind.limit.count : kind.limit.count - others;
    const mineKeys = new Set(mine.map((entry) => entry.key));
    const heldElsewhere = (key: string) => { const holder = byKey.get(key); return holder !== undefined && holder.environment !== run.target; };
    const prepared = incoming.map((original) => {
      let item: Stored = { ...original, environment: run.target };
      // A kind keyed by its own id: an id the other account uses stays with it, and this entry gets another.
      if (kind.id && heldElsewhere(kind.key(item))) {
        // The same new id each time, so restoring the backup again finds the entries it restored.
        const derived = kind.id.with(item, `${kind.id.of(item).slice(0, 56)}-${run.target}`);
        if (!heldElsewhere(kind.key(derived))) item = derived;
        else {
          // Else a random one, its prefix cut so the id stays within 64 characters.
          const token = randomToken(12);
          item = kind.id.with(item, `${kind.id.of(item).split("_")[0]!.slice(0, 63 - token.length)}_${token}`);
        }
        note("new_ids");
      }
      return { item, key: kind.key(item) };
    });
    // Entries the account keeps of this kind once restored, counted as they are decided. A merge starts from what the
    // account has; a replace from the entries it has that the backup lists too, so a cap the other account shares
    // never makes a replace remove an entry the backup holds to make room for a new one.
    let size = run.mode === "merge" ? mine.length : new Set(prepared.map((entry) => entry.key).filter((key) => mineKeys.has(key))).size;
    const kept = new Set<string>();
    const handled = new Set<string>();
    for (const { item, key } of prepared) {
      if (handled.has(key)) { counts.skipped += 1; continue; }
      handled.add(key);
      const restored = kind.restore ? kind.restore(item, key, context) : item;
      if (typeof restored === "string") { note(restored); counts.skipped += 1; continue; }
      // An entry the account has already is counted in `size` from the start.
      const counted = !mineKeys.has(key);
      if (counted && size >= limit) { note("over_limit"); counts.skipped += 1; continue; }
      if (counted) size += 1;
      kept.add(key);
      const current = byKey.get(key);
      if (current === undefined) counts.added += 1;
      else if (canonical(restored) === canonical(withoutNulls(kind.stored ? kind.stored(current) : current))) { counts.unchanged += 1; continue; }
      else counts.overwritten += 1;
      writes.push({ key, value: restored });
    }
    if (run.mode === "replace") {
      for (const entry of mine) {
        if (kept.has(entry.key)) continue;
        counts.removed += 1;
        writes.push({ key: entry.key, delete: true });
      }
    }
    return counts;
  }

  /**
   * The account value merges by day: a day only one side has is kept, and a day both have keeps the later reading. A
   * restore never removes a recorded day, a replace included: a day lost cannot be read again. Readers show one
   * Trading 212 account's days (value-history.ts), so a day read from another account than this record's (a backup of
   * another server's account) never takes a recorded day's place, and is not added beside them either, where it could
   * become the newest and hide them.
   */
  private async planValues(incoming: StoredPoint[], target: TradingEnvironment, mode: BackupMode, now: Date, writes: StateWrite[], note: (code: BackupNoteCode, count?: number) => void): Promise<Counts> {
    const counts = emptyCounts(incoming.length);
    const series = valueSeries(this.deps.config.sampleData, target);
    // Every stored point is kept as it was written: one that cannot be read is still a recorded day, never replaced.
    const stored = new Map<string, unknown[]>();
    const byDate = new Map<string, StoredPoint>();
    const unreadable = new Set<string>();
    for (const entry of await this.deps.store.list<unknown[]>(`value-history:${series}:`)) {
      const points = Array.isArray(entry.value) ? entry.value : [];
      stored.set(entry.key, points);
      for (const point of points) {
        const parsed = (() => { try { return storedValuePoint.safeParse(withoutNulls(point)); } catch { return undefined; } })();
        if (parsed?.success) byDate.set(parsed.data.date, parsed.data);
        else unreadable.add(String((point as { date?: unknown } | null)?.date ?? ""));
      }
    }
    // The Trading 212 account this record is of: its newest day's, as readers take it.
    const account = [...byDate.values()].filter((point) => point.account !== undefined).sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.account;
    const before = new Set(byDate.keys());
    /** The days the backup's reading is taken for, by date. */
    const taken = new Map<string, StoredPoint>();
    const seen = new Set<string>();
    let old = 0;
    let newer = 0;
    let otherAccount = 0;
    const otherThan = (point: StoredPoint, mine: number | undefined) => point.account !== undefined && mine !== undefined && point.account !== mine;
    // Later readings first, so a day the backup lists twice keeps its later one.
    for (const point of [...incoming].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
      if (seen.has(point.date)) { counts.skipped += 1; continue; }
      seen.add(point.date);
      if (Date.parse(point.at) + VALUE_KEEP_MS <= now.getTime()) { old += 1; counts.skipped += 1; continue; }
      const current = byDate.get(point.date);
      if (!current && unreadable.has(point.date)) { counts.skipped += 1; continue; }
      if (otherThan(point, account) || (current && otherThan(point, current.account))) { otherAccount += 1; counts.skipped += 1; continue; }
      if (!current) counts.added += 1;
      else if (canonical(current) === canonical(point)) { counts.unchanged += 1; continue; }
      else if (Date.parse(point.at) > Date.parse(current.at)) counts.overwritten += 1;
      else { newer += 1; counts.skipped += 1; continue; }
      taken.set(point.date, point);
    }
    if (old) note("old_days", old);
    if (newer) note("newer_days", newer);
    if (otherAccount) note("other_account_days", otherAccount);
    if (mode === "replace") {
      const kept = [...before].filter((date) => !seen.has(date)).length;
      if (kept) note("days_kept", kept);
    }
    const dateOf = (point: unknown) => String((point as { date?: unknown } | null)?.date ?? "");
    for (const month of [...new Set([...taken.keys()].map((date) => date.slice(0, 7)))].sort()) {
      const key = valueMonthKey(series, `${month}-01`);
      // The month's stored points stay as they were written, any that do not pass the checks too, but for the days
      // the backup's reading is taken for.
      const points = [...(stored.get(key) ?? []).filter((point) => !taken.has(dateOf(point))), ...[...taken.values()].filter((point) => point.date.startsWith(month))]
        .sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
      const latest = Math.max(...points.map((point) => Date.parse(String((point as { at?: unknown } | null)?.at))).filter(Number.isFinite));
      writes.push({ key, value: points, expiresAt: latest + VALUE_KEEP_MS });
    }
    return counts;
  }
}

/** Each kind in words, for the model and the command line. */
const BACKUP_KIND_WORDS: Record<BackupKind, string> = {
  journal: "journal notes", targets: "target weights", goal: "goal", watchlist: "watchlist instruments", plans: "investment plans",
  priceAlerts: "price alerts", accountAlerts: "account alerts", listingAlert: "listing alert", valueHistory: "days of account value",
};

/** What an export holds, in a line. */
export function backupExportText(exported: BackupExport): string {
  const listed = BACKUP_KINDS.filter((kind) => exported.counts[kind]).map((kind) => `${BACKUP_KIND_WORDS[kind]} ${exported.counts[kind]}`);
  const leftOut = exported.leftOut ? ` Stored entries that would not pass a restore's checks were left out: ${exported.leftOut}.` : "";
  return `Backed up TradePilot's own data for the ${exported.environment.toUpperCase()} account: ${listed.length ? listed.join(", ") : "nothing saved yet"}.${leftOut} API keys, sign-ins and tokens are not in it.`;
}

/**
 * The dry run or restore in a few lines, for the model and the command line; `otherEnvironment` is what a dry run into
 * the other account says it needs.
 */
export function backupReportText(report: BackupImportReport, otherEnvironment = "Restoring it into the other account needs allowOtherEnvironment: true."): string {
  const labels = BACKUP_KIND_WORDS;
  const parts = (row: BackupKindReport) => [
    row.added ? `${row.added} added` : "", row.overwritten ? `${row.overwritten} replaced` : "", row.unchanged ? `${row.unchanged} unchanged` : "",
    row.skipped ? `${row.skipped} left out` : "", row.removed ? `${row.removed} removed` : "",
  ].filter(Boolean).join(", ");
  const rows = report.kinds.filter((row) => row.inBackup || row.removed).map((row) => `- ${labels[row.name]}: ${row.inBackup} in the backup${parts(row) ? `; ${parts(row)}` : ""}`);
  const noteText = (item: BackupNote) => {
    const count = item.count ?? 0;
    const kind = item.kind ? labels[item.kind] : "";
    switch (item.code) {
      case "other_environment": return `The backup is of the ${report.from.environment.toUpperCase()} account and goes into ${report.environment.toUpperCase()}.`;
      case "auto_execute_off": return `${count} plan(s) ran unattended; restored, they wait for your confirmation. Turn unattended runs on again on a Demo plan if you want them.`;
      case "plans_rescheduled": return `${count} plan(s) were due in the past; they are due at their next date from now.`;
      case "plans_need_order_tools": return "Plans are left as they are: this server has no order tools (trade:write, TRADEPILOT_ALLOW_WRITES).";
      case "over_limit": return `${count} ${kind} left out: the store keeps no more.`;
      case "new_ids": return `${count} ${kind} get a new id: their id is in use in the other account.`;
      case "order_links_dropped": return `${count} journal note(s) no longer point to an order: the order ids were of the other account.`;
      case "order_has_note": return `${count} journal note(s) left out: the account already has another note on that order.`;
      case "old_days": return `${count} day(s) of account value left out: older than the record keeps (about six years).`;
      case "newer_days": return `${count} day(s) of account value left out: this account recorded them later than the backup.`;
      case "other_account_days": return `${count} day(s) of account value left out: they were read from another Trading 212 account than the days recorded here, which are kept.`;
      case "days_other_environment": return "The days of account value are left out: they are the record of another account than the one restored into (the other environment, or the simulated account), and a day is never moved between accounts.";
      case "days_kept": return `${count} recorded day(s) not in the backup are kept: a restore never removes a day of the account value.`;
      case "sample_data": return "The backup was made from the simulated account (sample data).";
      case "kinds_missing": return `${count} kind(s) are not in the backup and stay as they are.`;
    }
  };
  const lead = report.applied
    ? `Restored the ${report.from.environment.toUpperCase()} backup of ${report.from.exportedAt.slice(0, 10)} into ${report.environment.toUpperCase()} (${report.mode}).`
    : `Dry run, nothing written: restoring the ${report.from.environment.toUpperCase()} backup of ${report.from.exportedAt.slice(0, 10)} into ${report.environment.toUpperCase()} (${report.mode}) would do this.`;
  const ask = !report.applied && report.crossEnvironment && otherEnvironment ? [otherEnvironment] : [];
  return [lead, ...rows, ...report.notes.map(noteText), ...ask].join("\n");
}
