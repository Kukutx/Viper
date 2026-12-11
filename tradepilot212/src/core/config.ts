import { SAMPLE_BASE_URL } from "./sample-broker.js";
import type { CredentialStatus, TradingEnvironment } from "../shared/contracts.js";
import type { TradingPolicy } from "../shared/automation.js";
import { parseSymbolMap } from "./quotes.js";
import { DEFAULT_QUOTE_PROVIDER, QUOTE_PROVIDERS, type QuoteProviderName } from "../shared/quote-providers.js";
import { fail } from "./errors.js";
import { MAX_RECORDS } from "./history-ledger.js";
import { DEFAULT_FX_FEE_RATE, MAX_FX_FEE_RATE } from "../shared/trade-cost.js";
import { parseYearStart, validTimeZone } from "../shared/time-zone.js";
import { REPORT_KINDS, type ReportKind } from "../shared/automation.js";
import { parseNotifyLocale, parseNotifyTargets, parseQuietHours, type NotifyLocale, type NotifyTarget, type QuietHours } from "./notify.js";
import { parseScopeList, type BrokerScope } from "../shared/broker-scopes.js";

/** `URL.hostname` keeps the brackets around an IPv6 address, so both spellings are accepted. */
export function isLoopbackHost(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname.toLowerCase());
}

export interface RuntimeConfig {
  publicBaseUrl: string;
  loginPassword: string;
  signingSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  confirmationTtlSeconds: number;
  maxOrderNotional: number;
  maxOrderQuantity: number;
  defaultTradingEnvironment: TradingEnvironment;
  policy: Record<TradingEnvironment, TradingPolicy>;
  /** The accounts the POLICY_* rules bind (POLICY_APPLY_TO, default live); the others keep only the built-in checks. */
  policyAppliesTo: PolicyScope;
  /** Lets due Demo plans and Demo trailing stops place orders without a person (L3). Live never does. */
  demoAutomationEnabled: boolean;
  /** Cancel the other half of a stop-loss / take-profit pair once one fills (default on). */
  protectiveLinking: boolean;
  /** Report how open orders end (filled, partly filled, cancelled, rejected) once they leave the book (default on). */
  orderWatch: boolean;
  /** Endpoints that receive notable automation events (NOTIFY_WEBHOOK_URL, one or more), each laid out for its service. */
  notifyTargets: NotifyTarget[];
  /** The language of notifications (NOTIFY_LOCALE): en or zh-CN. */
  notifyLocale: NotifyLocale;
  /** Hours in TIMEZONE when only urgent events are sent (NOTIFY_QUIET_HOURS); the rest follow when they end. */
  notifyQuietHours?: QuietHours;
  /** Weekly and monthly reports sent at the digest's hour (REPORTS); empty for none. */
  reports: ReportKind[];
  /** Optional secret; when set each webhook carries an HMAC-SHA256 signature header. */
  notifyWebhookSecret: string;
  /** Activity types sent to the webhook; empty means the default set in notify.ts. */
  notifyEvents: string[];
  /** External quote source for instruments you do not hold (Trading 212 has no quote endpoint). */
  quoteProvider: QuoteProviderName;
  quoteApiKey: string;
  /** Exact Trading 212 ticker to provider symbol, for instruments outside the US. */
  quoteSymbols: Map<string, string>;
  /** The instrument the time-weighted return is compared with (BENCHMARK); empty for none. */
  benchmark: string;
  /** The hour of the daily webhook digest, in its time zone (DIGEST_HOUR in TIMEZONE, or DIGEST_HOUR_UTC); undefined turns it off. */
  digest?: { hour: number; timeZone: string };
  /**
   * The IANA time zone days are counted in (TIMEZONE): the day the daily order limits reset, the digest's hour and the
   * tax year's days. Undefined when not set: UTC on the server, the viewer's own zone for the widget's tax year.
   */
  timeZone?: string;
  /** The first day of the tax year as MM-DD (TAX_YEAR_START), the default for the tax year summary: 01-01, or 04-06 for the UK. */
  taxYearStart: string;
  /** Serve a simulated Demo account instead of Trading 212 (TRADEPILOT_SAMPLE_DATA). Live is off. */
  sampleData: boolean;
  /**
   * How the sample account misbehaves, to try how TradePilot copes: an API key without some permissions
   * (TRADEPILOT_SAMPLE_MISSING_SCOPES, "history" for the three history ones) or the pies API retired
   * (TRADEPILOT_SAMPLE_PIES_RETIRED). Only with sample data; absent when neither is set.
   */
  sampleScenario?: SampleScenario;
  /** OAuth redirect hosts clients may register (OAUTH_REDIRECT_HOSTS); empty allows any HTTPS host. Loopback is always allowed. */
  oauthRedirectHosts: string[];
  /** Trading 212's currency conversion fee, for the estimates of what a rebalance converts (FX_FEE_RATE, default 0.0015). */
  fxFeeRate: number;
  /** History records kept of each kind (HISTORY_MAX_RECORDS, default MAX_RECORDS in history-ledger.ts: 25,000); 0 keeps every one. */
  historyMaxRecords: number;
  trading212: Record<TradingEnvironment, { baseUrl: string; apiKey: string; apiSecret: string }>;
}

export interface SampleScenario {
  /** Permissions the sample API key lacks: Trading 212's 403 for each operation that needs one. */
  missingScopes: BrokerScope[];
  /** The pies endpoints answer 410, as once Trading 212 stops serving them. */
  piesRetired: boolean;
}

/**
 * Every setting the server reads from its environment, the one list: `RuntimeEnv` is typed from it, `pnpm deploy`
 * copies the Worker's settings from it (scripts/deploy-settings.ts) and tests check that `.env.example` and
 * `.dev.vars.example` name each one.
 */
export const RUNTIME_ENV_NAMES = [
  "PUBLIC_BASE_URL", "APP_LOGIN_PASSWORD", "AUTH_SIGNING_SECRET",
  "ACCESS_TOKEN_TTL_SECONDS", "REFRESH_TOKEN_TTL_SECONDS", "CONFIRMATION_TTL_SECONDS",
  "MAX_ORDER_NOTIONAL", "MAX_ORDER_QUANTITY", "DEFAULT_TRADING_ENV",
  "T212_DEMO_API_KEY", "T212_DEMO_API_SECRET", "T212_LIVE_API_KEY", "T212_LIVE_API_SECRET",
  "POLICY_MAX_POSITION_WEIGHT", "POLICY_DAILY_ORDER_LIMIT", "POLICY_DAILY_NOTIONAL_LIMIT",
  "POLICY_ALLOWED_TICKERS", "POLICY_BLOCKED_TICKERS", "POLICY_ALLOWED_TYPES",
  "POLICY_MARKET_ORDERS_WHEN_CLOSED", "POLICY_MAX_REFERENCE_AGE_SECONDS", "POLICY_APPLY_TO",
  "AUTOMATION_DEMO_ENABLED", "PROTECTIVE_OCO", "ORDER_WATCH",
  "NOTIFY_WEBHOOK_URL", "NOTIFY_WEBHOOK_SECRET", "NOTIFY_EVENTS", "NOTIFY_LOCALE", "NOTIFY_QUIET_HOURS", "REPORTS",
  "QUOTE_PROVIDER", "QUOTE_API_KEY", "QUOTE_SYMBOLS", "BENCHMARK", "DIGEST_HOUR_UTC", "TRADEPILOT_SAMPLE_DATA",
  "OAUTH_REDIRECT_HOSTS", "FX_FEE_RATE", "HISTORY_MAX_RECORDS", "TIMEZONE", "TAX_YEAR_START", "DIGEST_HOUR", "T212_DEMO_BASE_URL", "T212_LIVE_BASE_URL",
  "TRADEPILOT_SAMPLE_MISSING_SCOPES", "TRADEPILOT_SAMPLE_PIES_RETIRED",
] as const;

export type RuntimeEnvName = (typeof RUNTIME_ENV_NAMES)[number];

export type RuntimeEnv = Partial<Record<RuntimeEnvName, string>>;

/** The one reading of an on/off setting: 1, true, yes or on (any case) is on; anything else, or nothing, is off. */
export function flag(value: string | undefined): boolean {
  return /^(1|true|yes|on)$/i.test(value ?? "");
}

/**
 * The S&P 500 by default: SPY maps to every quote provider without QUOTE_SYMBOLS. The sample account compares
 * with its own S&P 500 fund, which it prices offline. "none" turns the comparison off.
 */
function benchmark(env: RuntimeEnv, sampleData: boolean): string {
  const raw = env.BENCHMARK?.trim();
  if (raw && /^(none|off|false)$/i.test(raw)) return "";
  return raw || (sampleData ? "VUSAl_EQ" : "SPY_US_EQ");
}

function positive(env: RuntimeEnv, name: keyof RuntimeEnv, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value;
}

function nonNegative(env: RuntimeEnv, name: keyof RuntimeEnv, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be zero or a positive number`);
  return value;
}

function fxFeeRate(env: RuntimeEnv): number {
  const value = nonNegative(env, "FX_FEE_RATE", DEFAULT_FX_FEE_RATE);
  if (value > MAX_FX_FEE_RATE) throw new Error(`FX_FEE_RATE must be a fraction from 0 to ${MAX_FX_FEE_RATE}, such as 0.0015 for 0.15%`);
  return value;
}

function historyMaxRecords(env: RuntimeEnv): number {
  const value = nonNegative(env, "HISTORY_MAX_RECORDS", MAX_RECORDS);
  // Fewer than this would forget an account's first year of weekly buys and their dividends.
  if (value && (!Number.isInteger(value) || value < 1000)) throw new Error("HISTORY_MAX_RECORDS must be a whole number of 1000 or more, or 0 to keep every record");
  return value;
}

function tradingEnvironment(env: RuntimeEnv): TradingEnvironment {
  const value = (env.DEFAULT_TRADING_ENV || "demo").trim().toLowerCase();
  if (value !== "demo" && value !== "live") throw new Error("DEFAULT_TRADING_ENV must be demo or live");
  return value;
}

function list(env: RuntimeEnv, name: keyof RuntimeEnv): string[] {
  return (env[name] ?? "").split(/[\s,]+/).map((item) => item.trim().toUpperCase()).filter(Boolean);
}

/** The sample account's misbehaviour, when any is asked for; ignored without sample data. */
function sampleScenario(env: RuntimeEnv): SampleScenario | undefined {
  const missingScopes = parseScopeList(env.TRADEPILOT_SAMPLE_MISSING_SCOPES ?? "");
  const piesRetired = flag(env.TRADEPILOT_SAMPLE_PIES_RETIRED);
  return missingScopes.length || piesRetired ? { missingScopes, piesRetired } : undefined;
}

function weight(env: RuntimeEnv, name: keyof RuntimeEnv, fallback: number): number {
  const value = nonNegative(env, name, fallback);
  if (value > 1) throw new Error(`${name} must be a fraction between 0 and 1`);
  return value;
}

/** The accounts POLICY_APPLY_TO can bind the policy rules to. */
export const POLICY_SCOPES = ["live", "demo", "both", "none"] as const;
export type PolicyScope = (typeof POLICY_SCOPES)[number];

function policyScope(env: RuntimeEnv): PolicyScope {
  const value = (env.POLICY_APPLY_TO || "live").trim().toLowerCase() as PolicyScope;
  if (!POLICY_SCOPES.includes(value)) throw new Error("POLICY_APPLY_TO must be live, demo, both, or none");
  return value;
}

/**
 * Policy rules come from POLICY_* variables. POLICY_APPLY_TO chooses which environments they
 * bind (default "live"); the other environment keeps only the built-in safety checks.
 */
function createPolicy(env: RuntimeEnv, applyTo: PolicyScope): Record<TradingEnvironment, TradingPolicy> {
  const configured: TradingPolicy = {
    maxPositionWeight: weight(env, "POLICY_MAX_POSITION_WEIGHT", 0.25),
    dailyOrderLimit: Math.floor(nonNegative(env, "POLICY_DAILY_ORDER_LIMIT", 20)),
    dailyNotionalLimit: nonNegative(env, "POLICY_DAILY_NOTIONAL_LIMIT", 0),
    allowedTickers: list(env, "POLICY_ALLOWED_TICKERS"),
    blockedTickers: list(env, "POLICY_BLOCKED_TICKERS"),
    allowedTypes: list(env, "POLICY_ALLOWED_TYPES"),
    marketOrdersWhenClosed: flag(env.POLICY_MARKET_ORDERS_WHEN_CLOSED),
    maxReferenceAgeSeconds: Math.floor(nonNegative(env, "POLICY_MAX_REFERENCE_AGE_SECONDS", 0)),
  };
  const relaxed: TradingPolicy = { ...configured, maxPositionWeight: 0, dailyOrderLimit: 0, dailyNotionalLimit: 0, allowedTickers: [], blockedTickers: [], allowedTypes: [], marketOrdersWhenClosed: true, maxReferenceAgeSeconds: 0 };
  return {
    demo: applyTo === "demo" || applyTo === "both" ? configured : relaxed,
    live: applyTo === "live" || applyTo === "both" ? configured : relaxed,
  };
}


function timeZone(env: RuntimeEnv): string | undefined {
  const raw = (env.TIMEZONE ?? "").trim();
  if (!raw) return undefined;
  if (!validTimeZone(raw)) throw new Error("TIMEZONE must be an IANA time zone, such as Europe/London or America/New_York");
  // The runtime's own spelling, so "europe/london" and "Europe/London" are one zone.
  return new Intl.DateTimeFormat("en-US", { timeZone: raw }).resolvedOptions().timeZone;
}

function taxYearStart(env: RuntimeEnv): string {
  const raw = (env.TAX_YEAR_START ?? "").trim();
  if (!raw) return "01-01";
  const start = parseYearStart(raw);
  if (start.text !== raw) throw new Error("TAX_YEAR_START must be a real month and day as MM-DD, such as 04-06 for the UK");
  return start.text;
}

/** REPORTS: weekly, monthly or both, sent at the digest's hour, so DIGEST_HOUR (or DIGEST_HOUR_UTC) is needed. */
function reports(env: RuntimeEnv, digestSet: boolean): ReportKind[] {
  const wanted = (env.REPORTS ?? "").split(/[\s,]+/).map((item) => item.trim().toLowerCase()).filter(Boolean);
  const unknown = wanted.filter((item) => !(REPORT_KINDS as readonly string[]).includes(item));
  if (unknown.length) throw new Error("REPORTS must list weekly, monthly or both");
  if (wanted.length && !digestSet) throw new Error("REPORTS are sent at the digest's hour: set DIGEST_HOUR (in TIMEZONE) or DIGEST_HOUR_UTC too");
  return REPORT_KINDS.filter((kind) => wanted.includes(kind));
}

/** DIGEST_HOUR in TIMEZONE (UTC without one), or DIGEST_HOUR_UTC; not both. */
function digest(env: RuntimeEnv, zone: string | undefined): RuntimeConfig["digest"] {
  const read = (name: "DIGEST_HOUR" | "DIGEST_HOUR_UTC") => {
    const raw = (env[name] ?? "").trim();
    if (!raw) return undefined;
    const hour = Number(raw);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error(`${name} must be an integer from 0 to 23`);
    return hour;
  };
  const local = read("DIGEST_HOUR");
  const utc = read("DIGEST_HOUR_UTC");
  if (local !== undefined && utc !== undefined) throw new Error("Set DIGEST_HOUR (in TIMEZONE) or DIGEST_HOUR_UTC, not both");
  if (local !== undefined) return { hour: local, timeZone: zone ?? "UTC" };
  return utc === undefined ? undefined : { hour: utc, timeZone: "UTC" };
}

/**
 * Trading 212's API for an account: its own, or T212_DEMO_BASE_URL / T212_LIVE_BASE_URL (a proxy or a test double).
 * HTTPS only, but for a loopback host; the keys are sent to it.
 */
function tradingBaseUrl(env: RuntimeEnv, name: "T212_DEMO_BASE_URL" | "T212_LIVE_BASE_URL", fallback: string): string {
  const raw = (env[name] ?? "").trim();
  if (!raw) return fallback;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be a URL, such as ${fallback}`);
  }
  if (url.protocol !== "https:" && !(isLoopbackHost(url.hostname) && url.protocol === "http:")) throw new Error(`${name} must use HTTPS`);
  if (url.username || url.password || url.search || url.hash) throw new Error(`${name} must be a plain URL, without credentials, a query or a fragment`);
  // The origin and path alone: an empty "?" or "#" left on would carry the paths requested after it.
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

function quoteProvider(env: RuntimeEnv): QuoteProviderName {
  const value = (env.QUOTE_PROVIDER || DEFAULT_QUOTE_PROVIDER).trim().toLowerCase() as QuoteProviderName;
  if (!QUOTE_PROVIDERS.includes(value)) throw new Error(`QUOTE_PROVIDER must be one of ${QUOTE_PROVIDERS.join(", ")}`);
  return value;
}

export function createConfig(env: RuntimeEnv, requestOrigin?: string): RuntimeConfig {
  const publicBaseUrl = (env.PUBLIC_BASE_URL || requestOrigin || "http://localhost:8000").replace(/\/+$/, "");
  const policyAppliesTo = policyScope(env);
  const policy = createPolicy(env, policyAppliesTo);
  const sampleData = flag(env.TRADEPILOT_SAMPLE_DATA);
  return {
    publicBaseUrl,
    loginPassword: env.APP_LOGIN_PASSWORD ?? "",
    signingSecret: env.AUTH_SIGNING_SECRET ?? "",
    accessTokenTtlSeconds: Math.floor(positive(env, "ACCESS_TOKEN_TTL_SECONDS", 3600)),
    refreshTokenTtlSeconds: Math.floor(positive(env, "REFRESH_TOKEN_TTL_SECONDS", 30 * 86400)),
    confirmationTtlSeconds: Math.floor(positive(env, "CONFIRMATION_TTL_SECONDS", 90)),
    maxOrderNotional: nonNegative(env, "MAX_ORDER_NOTIONAL", 5000),
    maxOrderQuantity: nonNegative(env, "MAX_ORDER_QUANTITY", 100000),
    defaultTradingEnvironment: sampleData ? "demo" : tradingEnvironment(env),
    policy,
    policyAppliesTo,
    demoAutomationEnabled: flag(env.AUTOMATION_DEMO_ENABLED),
    protectiveLinking: env.PROTECTIVE_OCO ? flag(env.PROTECTIVE_OCO) : true,
    orderWatch: env.ORDER_WATCH ? flag(env.ORDER_WATCH) : true,
    notifyTargets: parseNotifyTargets(env.NOTIFY_WEBHOOK_URL ?? "", isLoopbackHost),
    notifyLocale: parseNotifyLocale(env.NOTIFY_LOCALE),
    ...(parseQuietHours(env.NOTIFY_QUIET_HOURS) ? { notifyQuietHours: parseQuietHours(env.NOTIFY_QUIET_HOURS)! } : {}),
    notifyWebhookSecret: env.NOTIFY_WEBHOOK_SECRET ?? "",
    notifyEvents: list(env, "NOTIFY_EVENTS").map((item) => item.toLowerCase()),
    quoteProvider: sampleData ? "none" : quoteProvider(env),
    quoteApiKey: env.QUOTE_API_KEY ?? "",
    quoteSymbols: parseSymbolMap(env.QUOTE_SYMBOLS ?? ""),
    benchmark: benchmark(env, sampleData),
    ...(digest(env, timeZone(env)) ? { digest: digest(env, timeZone(env))! } : {}),
    reports: reports(env, digest(env, timeZone(env)) !== undefined),
    ...(timeZone(env) ? { timeZone: timeZone(env)! } : {}),
    taxYearStart: taxYearStart(env),
    sampleData,
    ...(sampleData && sampleScenario(env) ? { sampleScenario: sampleScenario(env)! } : {}),
    oauthRedirectHosts: list(env, "OAUTH_REDIRECT_HOSTS").map((item) => item.toLowerCase()),
    fxFeeRate: fxFeeRate(env),
    historyMaxRecords: historyMaxRecords(env),
    // Sample data never reaches Trading 212: Demo points at the simulated account and Live has no keys.
    trading212: sampleData
      ? {
          demo: { baseUrl: SAMPLE_BASE_URL, apiKey: "sample", apiSecret: "sample" },
          live: { baseUrl: "https://live.trading212.com/api/v0", apiKey: "", apiSecret: "" },
        }
      : {
          demo: { baseUrl: tradingBaseUrl(env, "T212_DEMO_BASE_URL", "https://demo.trading212.com/api/v0"), apiKey: env.T212_DEMO_API_KEY ?? "", apiSecret: env.T212_DEMO_API_SECRET ?? "" },
          live: { baseUrl: tradingBaseUrl(env, "T212_LIVE_BASE_URL", "https://live.trading212.com/api/v0"), apiKey: env.T212_LIVE_API_KEY ?? "", apiSecret: env.T212_LIVE_API_SECRET ?? "" },
        },
  };
}

export function credentialStatus(config: RuntimeConfig): CredentialStatus {
  return {
    demo: Boolean(config.trading212.demo.apiKey && config.trading212.demo.apiSecret),
    live: Boolean(config.trading212.live.apiKey && config.trading212.live.apiSecret),
    ...(config.sampleData ? { sample: true } : {}),
  };
}

/** Stops when an environment has no API key. The error names the environment and which ones are set up, so the widget can show the right setup card and offer the other one. */
export function requireCredentials(config: RuntimeConfig, environment: TradingEnvironment): void {
  const status = credentialStatus(config);
  if (!status[environment]) fail("CREDENTIALS_NOT_CONFIGURED", `${environment.toUpperCase()} credentials are not configured`, { environment, demo: status.demo, live: status.live });
}

/** The shortest login password and signing secret the server takes (`pnpm setup` makes longer ones). */
export const MIN_SECRET_LENGTH = { APP_LOGIN_PASSWORD: 16, AUTH_SIGNING_SECRET: 32 } as const;

/** The examples' stand-ins, never a real secret: `.env.example`'s change-this-… and `.dev.vars.example`'s replace-with-… values. */
export function isPlaceholderSecret(value: string): boolean {
  return value.startsWith("change-this") || value.startsWith("replace-with");
}

/**
 * Why the login password or the signing secret would be refused, or undefined when it is fine. The one rule for the
 * server, `pnpm setup`, `pnpm doctor` and `pnpm deploy`.
 */
export function secretProblem(name: keyof typeof MIN_SECRET_LENGTH, value: string): string | undefined {
  if (!value) return "missing";
  if (isPlaceholderSecret(value)) return "still the example placeholder";
  if (value.length < MIN_SECRET_LENGTH[name]) return `shorter than ${MIN_SECRET_LENGTH[name]} characters`;
  return undefined;
}

export function assertAuthConfigured(config: RuntimeConfig): void {
  if (secretProblem("APP_LOGIN_PASSWORD", config.loginPassword))
    throw new Error(`APP_LOGIN_PASSWORD must be a non-placeholder value with at least ${MIN_SECRET_LENGTH.APP_LOGIN_PASSWORD} characters`);
  if (secretProblem("AUTH_SIGNING_SECRET", config.signingSecret))
    throw new Error(`AUTH_SIGNING_SECRET must be a non-placeholder value with at least ${MIN_SECRET_LENGTH.AUTH_SIGNING_SECRET} characters`);
  const url = new URL(config.publicBaseUrl);
  if (!isLoopbackHost(url.hostname) && url.protocol !== "https:") throw new Error("PUBLIC_BASE_URL must use HTTPS outside localhost");
  if (url.username || url.password || url.search || url.hash || !["", "/"].includes(url.pathname))
    throw new Error("PUBLIC_BASE_URL must be an origin without credentials, query, fragment, or path");
}

