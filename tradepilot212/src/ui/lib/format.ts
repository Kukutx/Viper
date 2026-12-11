import type { Position } from "../../shared/contracts";
import { localeTag, type SupportedLocale } from "../i18n";
import { isPence } from "../../shared/currency";

// Formatters are slow to build and the widget formats thousands of figures a render, so each one is built once for its
// locale and options and kept.
const NUMBER_FORMATS = new Map<string, Intl.NumberFormat>();
const DATE_FORMATS = new Map<string, Intl.DateTimeFormat>();

/** The number formatter for a locale and options, built on first use. Throws as Intl does (an unknown currency). */
export function numberFormat(locale: SupportedLocale, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = NUMBER_FORMATS.get(key);
  if (!format) { format = new Intl.NumberFormat(localeTag(locale), options); NUMBER_FORMATS.set(key, format); }
  return format;
}

/** The date formatter for a locale and options, built on first use. */
export function dateFormat(locale: SupportedLocale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = DATE_FORMATS.get(key);
  if (!format) { format = new Intl.DateTimeFormat(localeTag(locale), options); DATE_FORMATS.set(key, format); }
  return format;
}

export interface MoneyOptions {
  /** Show "+" on gains and "−" on losses, never on zero. For P/L and changes only, not for balances. */
  signed?: boolean;
  /** Most decimals to show, for prices under 1 (default 2). */
  digits?: number;
}

// Each account's currency as last read, by environment, and the environment of the last result. A result that leaves
// its currency out (an account read that failed, a host's older saved result) shows its account amounts in its own
// account's currency rather than a guessed one, never in the other account's; before any is known they are plain
// numbers.
const knownAccountCurrencies = new Map<string, string>();
let currentEnvironment = "";

/** Remembers the account currency a tool result names (`account.currency` or `accountCurrency`), for its environment. */
export function rememberAccountCurrency(payload: unknown): void {
  if (!payload || typeof payload !== "object") return;
  const record = payload as { environment?: unknown; account?: { currency?: unknown } | null; accountCurrency?: unknown };
  if (typeof record.environment === "string") currentEnvironment = record.environment;
  const code = record.account?.currency ?? record.accountCurrency;
  if (typeof code === "string" && /^[A-Z]{3}$/.test(code)) knownAccountCurrencies.set(currentEnvironment, code);
}

/** A result's own account currency, or else the one last read for the account shown. */
export function accountCurrency(own: string | null | undefined): string | undefined {
  return own || knownAccountCurrencies.get(currentEnvironment);
}

/** An amount in its currency; with none known (an account currency not read yet), a plain number. */
export function money(value: number | undefined, currency: string | undefined, locale: SupportedLocale, options: MoneyOptions = {}): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  const signDisplay = options.signed ? "exceptZero" : "auto";
  if (!currency) return numberFormat(locale, { maximumFractionDigits: options.digits ?? 2, signDisplay }).format(value);
  try {
    return numberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: Math.min(2, options.digits ?? 2),
      maximumFractionDigits: options.digits ?? 2,
      signDisplay,
    }).format(value);
  } catch {
    const sign = options.signed && value > 0 ? "+" : "";
    return `${sign}${value.toFixed(options.digits ?? 2)} ${currency}`;
  }
}

/** A price or amount in its currency when one is known, otherwise a plain number. */
export const amount = money;

/**
 * An order's total value. London prices are quoted in pence (GBX); a total in pence runs to six
 * digits, so it is shown in pounds, which is exact (100 GBX = 1 GBP).
 */
export function notional(value: number | undefined, currency: string | undefined, locale: SupportedLocale): string {
  if (isPence(currency) && value !== undefined) return money(value / 100, "GBP", locale);
  return amount(value, currency, locale);
}

export function num(value: number | undefined, locale: SupportedLocale, digits = 4): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  return numberFormat(locale, { maximumFractionDigits: digits }).format(value);
}

/**
 * Share quantities exactly as they are sent: Trading 212 takes up to 8 decimals, so a calculated
 * quantity and the one in the order editor always read the same.
 */
export function qty(value: number | undefined, locale: SupportedLocale): string {
  return num(value, locale, 8);
}

export function time(value: string | undefined, locale: SupportedLocale): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return dateFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(date);
}

/**
 * When something happened, for a "last updated" or an activity row: the time alone today (in the viewer's zone), the
 * date and time on any other day, so a figure read yesterday never reads as this morning's.
 */
export function whenText(value: string | undefined, locale: SupportedLocale, now = new Date()): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  return sameDay ? time(value, locale) : dateTime(value, locale);
}

/** A calendar day such as "Oct 11, 2026" (or "Oct 11" without the year), read in UTC. */
export function dayLabel(value: string, locale: SupportedLocale, { year = true, weekday = false }: { year?: boolean; weekday?: boolean } = {}): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : dateFormat(locale, {
    ...(weekday ? { weekday: "short" } : {}), ...(year ? { year: "numeric" } : {}), month: "short", day: "numeric", timeZone: "UTC",
  }).format(date);
}

export function dateTime(value: string | undefined, locale: SupportedLocale): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return dateFormat(locale, { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date);
}

export function signedClass(value: number | undefined): string {
  if (!value) return "neutral";
  return value > 0 ? "positive" : "negative";
}

export function walletNumber(position: Position, key: string): number | undefined {
  const value = position.walletImpact?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function pct(value: number | undefined, locale: SupportedLocale, digits = 1, options: MoneyOptions = {}): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  return numberFormat(locale, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: options.signed ? "exceptZero" : "auto",
  }).format(value);
}

/**
 * A number typed into a form, with either separator: "1,250.5", "1.250,5", "10 000", "250,5". A lone dot is the
 * decimal point; a lone comma groups thousands before exactly three digits ("10,000"), else it is the decimal point.
 * A space or an apostrophe only ever groups thousands. Full-width digits and marks (a Chinese keyboard's "１，５")
 * read as their ASCII ones. NaN when it is not a number.
 */
export function parseAmount(text: string): number {
  const typed = text.normalize("NFKC").trim().replace(/[\s\u00a0\u202f'\u2019]+/g, " ");
  const match = /^([+-]?)([\d., ]*\d[\d., ]*)$/.exec(typed);
  if (!match) return Number.NaN;
  const [, sign, body] = match as unknown as [string, string, string];
  const commas = body.split(",").length - 1;
  const dots = body.split(".").length - 1;
  const point = commas && dots ? (body.lastIndexOf(",") > body.lastIndexOf(".") ? "," : ".")
    : dots === 1 ? "."
    : commas === 1 && !/^[1-9]\d{0,2},\d{3}$/.test(body) ? ","
    : undefined;
  const at = point ? body.lastIndexOf(point) : -1;
  const whole = at < 0 ? body : body.slice(0, at);
  const fraction = at < 0 ? "" : body.slice(at + 1);
  if (!/^\d*$/.test(fraction)) return Number.NaN;
  // What is left before the point groups thousands, with one separator: three digits a group after the first.
  if (/[., ]/.test(whole) && (!/^\d{1,3}([., ]\d{3})+$/.test(whole) || new Set(whole.match(/[., ]/g)).size > 1)) return Number.NaN;
  return Number(`${sign}${whole.replace(/[., ]/g, "") || "0"}${fraction ? `.${fraction}` : ""}`);
}

/**
 * A comma that could be either mark: one comma before exactly three digits ("2,125" is 2125 as parseAmount reads it,
 * but 2.125 to someone who writes decimals with a comma). An order form asks rather than guesses.
 */
export function ambiguousComma(text: string): boolean {
  return /^[+-]?[1-9]\d{0,2},\d{3}$/.test(text.normalize("NFKC").trim());
}
