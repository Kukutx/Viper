import { describe, expect, it } from "vitest";
import { RUNTIME_ENV_NAMES } from "../src/core/config.js";
import { FORWARDED, HANDLED_APART, unsetSettings, workerSecrets } from "./deploy-settings.js";

describe("pnpm deploy's Worker settings", () => {
  it("send every setting the server reads, apart from the ones handled on their own", () => {
    expect(HANDLED_APART.filter((name) => !(RUNTIME_ENV_NAMES as readonly string[]).includes(name))).toEqual([]);
    expect([...FORWARDED, ...HANDLED_APART].sort()).toEqual([...RUNTIME_ENV_NAMES].sort());
    expect(FORWARDED.filter((name) => (HANDLED_APART as readonly string[]).includes(name))).toEqual([]);
    // Once left out by a hand-kept list.
    for (const name of ["HISTORY_MAX_RECORDS", "ACCESS_TOKEN_TTL_SECONDS", "REFRESH_TOKEN_TTL_SECONDS", "TRADEPILOT_SAMPLE_MISSING_SCOPES", "TRADEPILOT_SAMPLE_PIES_RETIRED"])
      expect(FORWARDED).toContain(name);
  });

  it("delete a setting that is not set, so the Worker takes the default in code rather than a copy of it", () => {
    const env = { APP_LOGIN_PASSWORD: "p".repeat(16), AUTH_SIGNING_SECRET: "s".repeat(32), HISTORY_MAX_RECORDS: "5000", BENCHMARK: "" };
    // By default a setting .env.local leaves out is not sent, so one set with `wrangler secret put` stays.
    const kept = workerSecrets(env);
    expect(kept.HISTORY_MAX_RECORDS).toBe("5000");
    for (const name of ["BENCHMARK", "AUTOMATION_DEMO_ENABLED", "MAX_ORDER_NOTIONAL", "DEFAULT_TRADING_ENV"]) expect(name in kept).toBe(false);
    // --prune deletes them, so the defaults in code apply.
    const secrets = workerSecrets(env, { prune: true });
    expect(secrets.HISTORY_MAX_RECORDS).toBe("5000");
    expect(secrets.BENCHMARK).toBeNull();
    for (const name of ["MAX_ORDER_NOTIONAL", "MAX_ORDER_QUANTITY", "CONFIRMATION_TTL_SECONDS", "DEFAULT_TRADING_ENV"]) expect(secrets[name]).toBeNull();
    expect(unsetSettings(env)).toContain("AUTOMATION_DEMO_ENABLED");
    expect(unsetSettings(env)).not.toContain("HISTORY_MAX_RECORDS");
    expect(secrets).not.toHaveProperty("PUBLIC_BASE_URL");
    expect(Object.keys(secrets).sort()).toEqual(RUNTIME_ENV_NAMES.filter((name) => name !== "PUBLIC_BASE_URL").sort());
  });

  it("send a Trading 212 key only with its secret", () => {
    const secrets = workerSecrets({ T212_DEMO_API_KEY: "k", T212_DEMO_API_SECRET: "s", T212_LIVE_API_KEY: "k" });
    expect([secrets.T212_DEMO_API_KEY, secrets.T212_DEMO_API_SECRET]).toEqual(["k", "s"]);
    expect([secrets.T212_LIVE_API_KEY, secrets.T212_LIVE_API_SECRET]).toEqual([null, null]);
  });
});
