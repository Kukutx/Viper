import { describe, expect, it } from "vitest";
import { addDays, DAY_MS, isoDay, startOfDay } from "./day.js";

describe("UTC days", () => {
  it("read a time's day, a day's start, and count days across months, years and a leap day", () => {
    expect(isoDay(Date.parse("2026-03-29T23:59:59.999Z"))).toBe("2026-03-29");
    expect(isoDay(new Date("2026-03-30T00:00:00Z"))).toBe("2026-03-30");
    expect(startOfDay("2026-01-01")).toBe(Date.UTC(2026, 0, 1));
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(startOfDay(addDays("2026-03-28", 2)) - startOfDay("2026-03-28")).toBe(2 * DAY_MS);
  });
});
