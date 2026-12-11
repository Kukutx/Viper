import { describe, expect, it } from "vitest";
import { maxOf, minOf } from "./numbers.js";

describe("minOf and maxOf", () => {
  it("answer as Math.min and Math.max do", () => {
    expect(minOf([3, -1, 2])).toBe(-1);
    expect(maxOf([3, -1, 2])).toBe(3);
    expect(minOf([])).toBe(Infinity);
    expect(maxOf([])).toBe(-Infinity);
    expect(minOf([1, NaN])).toBeNaN();
    expect(maxOf(new Set([4, 9]))).toBe(9);
  });

  it("take more values than a spread into Math.min can", () => {
    const many = Array.from({ length: 500_000 }, (_, index) => index);
    expect(() => Math.min(...many)).toThrow(RangeError);
    expect(minOf(many)).toBe(0);
    expect(maxOf(many)).toBe(499_999);
  });
});
