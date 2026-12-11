// The reader's choices kept in this browser. A sandboxed host may give no storage, or one that throws on use: a read
// then gives nothing (the caller's default) and a save keeps nothing, so the next visit starts from the default.

/** The value saved under `key`, or null when there is none or storage cannot be read. */
export function readStored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Saves `value` under `key` where the host allows it; otherwise does nothing. */
export function saveStored(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Nothing is kept; the default shows next time.
  }
}

/** A switch that is on unless the reader turned it off; storage that cannot be read keeps it on. */
export const readSwitch = (key: string): boolean => readStored(key) !== "off";

export const saveSwitch = (key: string, on: boolean): void => saveStored(key, on ? "on" : "off");
