/** Formatting for the view: plain functions, tested without a browser. */

/** "< 1 min", "3 min", in the host's language when Intl knows it. */
export function formatReadingTime(seconds: number, locale?: string): string {
  const minutes = new Intl.NumberFormat(locale, { style: 'unit', unit: 'minute', unitDisplay: 'short' });
  return seconds < 60 ? `< ${minutes.format(1)}` : minutes.format(Math.round(seconds / 60));
}

export function formatCount(value: number, locale?: string): string {
  return new Intl.NumberFormat(locale).format(value);
}

/** The width of a bar as a percentage of the longest one, never so thin that it disappears. */
export function barPercent(count: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(4, Math.round((count / max) * 100));
}
