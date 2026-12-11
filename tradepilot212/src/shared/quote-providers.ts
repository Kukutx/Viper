// The external quote sources (QUOTE_PROVIDER), the one list: the settings, the quote layer, `pnpm doctor`, the
// Claude plugin's settings form (.claude-plugin/plugin.json, checked by a test) and the widget's names read it.

export const QUOTE_PROVIDERS = ["stooq", "finnhub", "twelvedata", "alphavantage", "none"] as const;
export type QuoteProviderName = (typeof QUOTE_PROVIDERS)[number];

/** Free, with no account, but unofficial and best effort. */
export const DEFAULT_QUOTE_PROVIDER: QuoteProviderName = "stooq";

/** The providers that need QUOTE_API_KEY; without one there are no external quotes. */
export const KEYED_QUOTE_PROVIDERS: readonly QuoteProviderName[] = ["finnhub", "twelvedata", "alphavantage"];

/** Each provider's own name, as its messages and the widget write it. */
export const QUOTE_PROVIDER_LABELS: Record<Exclude<QuoteProviderName, "none">, string> = {
  stooq: "Stooq",
  finnhub: "Finnhub",
  twelvedata: "Twelve Data",
  alphavantage: "Alpha Vantage",
};
