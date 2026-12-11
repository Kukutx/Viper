// Whether the performance tab asks for estimated account values before TradePilot began recording. The reader's
// choice is kept in this browser, as the dashboard's automatic refresh is; estimates are on unless turned off.

const STORAGE_KEY = "tradepilot212.valueEstimates";

/** On unless the reader turned it off. Storage that cannot be read keeps it on. */
export function readValueEstimates(): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveValueEstimates(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // A browser that keeps nothing shows estimates again next time.
  }
}
