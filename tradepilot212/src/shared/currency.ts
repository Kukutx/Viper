// Currency codes. Trading 212 prices London listings in pence (GBX) and a pound account holds them as pounds, so
// pence and pounds are one currency with a factor of 100 between their units: no exchange rate, no conversion fee.

/** Pence of a pound: Trading 212's GBX, in any case, or the GBp some sources and CSV files write. */
export function isPence(code: string | null | undefined): boolean {
  return !!code && (code.toUpperCase() === "GBX" || code === "GBp");
}

/** How many of a currency's own units make one of the account currency it is held in: 100 for pence, else 1. */
export function unitsPerMajor(code: string | null | undefined): number {
  return isPence(code) ? 100 : 1;
}

/** The account currency a code is held in, in upper case: pence are pounds, so nothing is converted between them. */
export function currencyOfAccount(code: string): string;
export function currencyOfAccount(code: string | undefined): string | undefined;
export function currencyOfAccount(code: string | undefined): string | undefined {
  if (code === undefined) return undefined;
  return isPence(code) ? "GBP" : code.toUpperCase();
}
