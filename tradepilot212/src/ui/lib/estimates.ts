// Whether the performance tab asks for estimated account values before TradePilot began recording. The reader's
// choice is kept in this browser, as the dashboard's automatic refresh is; estimates are on unless turned off.

import { readSwitch, saveSwitch } from "./storage";

const STORAGE_KEY = "tradepilot212.valueEstimates";

/** On unless the reader turned it off. Storage that cannot be read keeps it on. */
export const readValueEstimates = (): boolean => readSwitch(STORAGE_KEY);

export const saveValueEstimates = (on: boolean): void => saveSwitch(STORAGE_KEY, on);
