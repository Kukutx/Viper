import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { describe, expect, it } from "vitest";
import { loadLocalEnv, localDataDir, localSettingsDir } from "./local-runtime.js";

describe("where the local servers read their settings", () => {
  it("reads TRADEPILOT_ROOT when it is set, else the data folder, and never the working folder", () => {
    const home = path.join(os.homedir(), ".tradepilot212");
    expect(localSettingsDir({})).toBe(home);
    expect(localDataDir({})).toBe(home);
    // An empty value, as a host passes an unset option, is no folder: it would otherwise resolve to the working folder.
    expect(localSettingsDir({ TRADEPILOT_ROOT: "", TRADEPILOT_DATA_DIR: " " })).toBe(home);
    expect(localSettingsDir({ TRADEPILOT_DATA_DIR: "/srv/tp-data" })).toBe(path.resolve("/srv/tp-data"));
    expect(localSettingsDir({ TRADEPILOT_ROOT: "/srv/tp", TRADEPILOT_DATA_DIR: "/srv/tp-data" })).toBe(path.resolve("/srv/tp"));
    if (process.cwd() !== home) expect(localSettingsDir({})).not.toBe(process.cwd());
  });

  it("loads the data folder's .env.local and .env under what is set already, and clears a host's placeholders", async () => {
    const data = await fs.mkdtemp(path.join(os.tmpdir(), "tp-settings-"));
    await fs.writeFile(path.join(data, ".env.local"), "MAX_ORDER_NOTIONAL=100\nTIMEZONE=Europe/London\n");
    await fs.writeFile(path.join(data, ".env"), "MAX_ORDER_NOTIONAL=999\nTAX_YEAR_START=04-06\n");
    const env: Record<string, string | undefined> = { TRADEPILOT_DATA_DIR: data, TIMEZONE: "UTC", QUOTE_API_KEY: "${user_config.quote_api_key}" };
    expect(loadLocalEnv(env)).toBe(data);
    expect(env).toMatchObject({ MAX_ORDER_NOTIONAL: "100", TIMEZONE: "UTC", TAX_YEAR_START: "04-06", QUOTE_API_KEY: "" });
    await fs.rm(data, { recursive: true, force: true });
  });
});
