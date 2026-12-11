// A small in-memory cache for reads: each entry expires after its own time, and the cache keeps at most `maxEntries`.
// Expired entries go when one is added, and past the cap the oldest added go first, so a cache keyed by something that
// changes (a day, a ticker) cannot grow without end. It holds values only for this process, as the maps it replaces did.

export class TtlCache<K, V> {
  private readonly entries = new Map<K, { value: V; expiresAt: number }>();

  constructor(private readonly maxEntries = Infinity) {}

  /** The value while it has not expired; an expired one is dropped. */
  get(key: K, now = Date.now()): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt > now) return entry.value;
    this.entries.delete(key);
    return undefined;
  }

  /** Keeps `value` for `ttlMs`, as the newest entry. */
  set(key: K, value: V, ttlMs: number, now = Date.now()): void {
    for (const [entry, { expiresAt }] of this.entries) if (expiresAt <= now) this.entries.delete(entry);
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: now + ttlMs });
    while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
  }

  delete(key: K): void {
    this.entries.delete(key);
  }

  /** Drops every entry whose key matches. */
  deleteWhere(matches: (key: K) => boolean): void {
    for (const key of [...this.entries.keys()]) if (matches(key)) this.entries.delete(key);
  }

  /** Entries held, expired ones not yet dropped included. */
  get size(): number {
    return this.entries.size;
  }
}
