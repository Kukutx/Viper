/**
 * The smallest and the largest of many numbers. `Math.min(...values)` passes each value as an argument and throws a
 * RangeError past about a hundred thousand of them, which a long history reaches (HISTORY_MAX_RECORDS=0 keeps every
 * record); these loop instead. As with Math.min and Math.max, no values give Infinity and -Infinity, and a NaN gives NaN.
 */
export function minOf(values: Iterable<number>): number {
  let lowest = Infinity;
  for (const value of values) {
    if (Number.isNaN(value)) return NaN;
    if (value < lowest) lowest = value;
  }
  return lowest;
}

export function maxOf(values: Iterable<number>): number {
  let highest = -Infinity;
  for (const value of values) {
    if (Number.isNaN(value)) return NaN;
    if (value > highest) highest = value;
  }
  return highest;
}
