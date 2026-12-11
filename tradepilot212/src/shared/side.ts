// Buy or sell. Trading 212 marks a sale by its side, by shares fewer than 0, or both, depending on the endpoint and
// the record, so every reader asks here.

/** A sale: its side says SELL (in any case), or it took shares away. */
export function isSell(side: string | null | undefined, quantity: number | null | undefined): boolean {
  return String(side ?? "").toUpperCase() === "SELL" || (quantity ?? 0) < 0;
}
