export interface StoredValue<T> { value: T; expiresAt?: number }

/** One write of a batch: a value to store (with its expiry), or a key to delete. */
export type StateWrite = { key: string; value: unknown; expiresAt?: number } | { key: string; delete: true };

export interface StateStore {
  put<T>(key: string, value: T, expiresAt?: number): Promise<void>;
  get<T>(key: string): Promise<T | undefined>;
  consume<T>(key: string): Promise<T | undefined>;
  delete(key: string): Promise<void>;
  list<T>(prefix: string): Promise<Array<{ key: string; value: T }>>;
  increment(key: string, windowMs: number, now?: number): Promise<{ count: number; retryAfterSeconds: number }>;
  /**
   * Several writes as one: all or none, in one file write or one transaction. Optional: `writeAll` falls back to the
   * writes one by one where a store has no batch.
   */
  batch?(writes: StateWrite[]): Promise<void>;
}

/** Apply writes in order, as one batch where the store has one. */
export async function writeAll(store: StateStore, writes: StateWrite[]): Promise<void> {
  if (!writes.length) return;
  if (store.batch) return store.batch(writes);
  for (const write of writes) {
    if ("delete" in write) await store.delete(write.key);
    else await store.put(write.key, write.value, write.expiresAt);
  }
}

/**
 * The keys starting with `prefix` as a range of the key itself, from `from` (inclusive) to `to` (exclusive; absent when
 * nothing bounds it): a comparison a primary-key index answers, as `LIKE` is not (it ignores ASCII case and takes `_`
 * and `%` as wildcards, and tickers hold `_`). Keys compare as UTF-8 bytes, which is code point order, so the range ends
 * at the prefix with its last code point one higher.
 */
export function prefixRange(prefix: string): { from: string; to?: string } {
  const points = Array.from(prefix);
  while (points.length) {
    const last = points.pop()!.codePointAt(0)!;
    if (last >= 0x10ffff) continue;
    // Surrogates are not code points of their own: the next one after them.
    const next = last + 1 >= 0xd800 && last + 1 <= 0xdfff ? 0xe000 : last + 1;
    return { from: prefix, to: points.join("") + String.fromCodePoint(next) };
  }
  return { from: prefix };
}

export class MemoryStateStore implements StateStore {
  protected readonly values = new Map<string, StoredValue<unknown>>();
  private queue: Promise<void> = Promise.resolve();

  protected async changed(): Promise<void> {}
  protected expired(item: StoredValue<unknown> | undefined, now = Date.now()): boolean {
    return item?.expiresAt !== undefined && item.expiresAt <= now;
  }
  protected serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
  async put<T>(key: string, value: T, expiresAt?: number): Promise<void> {
    await this.serialize(async () => { this.values.set(key, { value, ...(expiresAt === undefined ? {} : { expiresAt }) }); await this.changed(); });
  }
  async get<T>(key: string): Promise<T | undefined> {
    return this.serialize(async () => {
      const item = this.values.get(key);
      if (this.expired(item)) { this.values.delete(key); await this.changed(); return undefined; }
      return item?.value as T | undefined;
    });
  }
  async consume<T>(key: string): Promise<T | undefined> {
    return this.serialize(async () => {
      const item = this.values.get(key);
      if (!item || this.expired(item)) { if (item) { this.values.delete(key); await this.changed(); } return undefined; }
      this.values.delete(key); await this.changed(); return item.value as T;
    });
  }
  async delete(key: string): Promise<void> { await this.serialize(async () => { this.values.delete(key); await this.changed(); }); }
  async batch(writes: StateWrite[]): Promise<void> {
    await this.serialize(async () => {
      // What the keys held before, so a batch whose write fails (the file store's) leaves them as they were: all or none.
      const before = new Map(writes.map((write) => [write.key, this.values.get(write.key)]));
      for (const write of writes) {
        if ("delete" in write) this.values.delete(write.key);
        else this.values.set(write.key, { value: write.value, ...(write.expiresAt === undefined ? {} : { expiresAt: write.expiresAt }) });
      }
      try {
        await this.changed();
      } catch (error) {
        for (const [key, item] of before) {
          if (item === undefined) this.values.delete(key);
          else this.values.set(key, item);
        }
        throw error;
      }
    });
  }
  async list<T>(prefix: string): Promise<Array<{ key: string; value: T }>> {
    return this.serialize(async () => {
      let dirty = false; const result: Array<{ key: string; value: T }> = [];
      for (const [key, item] of this.values) {
        if (this.expired(item)) { this.values.delete(key); dirty = true; }
        else if (key.startsWith(prefix)) result.push({ key, value: item.value as T });
      }
      if (dirty) await this.changed(); return result;
    });
  }
  async increment(key: string, windowMs: number, now = Date.now()): Promise<{ count: number; retryAfterSeconds: number }> {
    return this.serialize(async () => {
      const item = this.values.get(key); const current = !item || this.expired(item, now) ? 0 : Number(item.value);
      const expiresAt = !item || this.expired(item, now) ? now + windowMs : item.expiresAt!;
      const count = current + 1; this.values.set(key, { value: count, expiresAt }); await this.changed();
      return { count, retryAfterSeconds: Math.max(1, Math.ceil((expiresAt - now) / 1000)) };
    });
  }
}
