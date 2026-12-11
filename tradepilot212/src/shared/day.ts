// Calendar days in UTC, as YYYY-MM-DD: the form Trading 212's dates, stored days and tool arguments take. A day in
// another time zone is time-zone.ts's.

/** One day, in milliseconds. */
export const DAY_MS = 86_400_000;

/** The UTC calendar day of a time, as YYYY-MM-DD. */
export function isoDay(time: number | Date): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Midnight UTC at the start of a YYYY-MM-DD day, in milliseconds. */
export function startOfDay(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

/** The day `days` after a YYYY-MM-DD day (before it when negative). */
export function addDays(day: string, days: number): string {
  return isoDay(startOfDay(day) + days * DAY_MS);
}
