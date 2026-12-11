import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertAuthConfigured, createConfig, flag, isPlaceholderSecret, RUNTIME_ENV_NAMES, secretProblem } from "./config.js";

/** The names an example env file sets, and its values. */
function exampleFile(name: string): Map<string, string> {
  const text = readFileSync(new URL(`../../${name}`, import.meta.url), "utf8");
  return new Map([...text.matchAll(/^([A-Z0-9_]+)=(.*)$/gm)].map((match) => [match[1]!, match[2]!]));
}

describe("runtime config", () => {
  it("keeps Demo as the safe default environment", () => {
    expect(createConfig({}).defaultTradingEnvironment).toBe("demo");
  });

  it("allows a self-hoster to select Live as the default", () => {
    expect(createConfig({ DEFAULT_TRADING_ENV: "live" }).defaultTradingEnvironment).toBe("live");
  });

  it("allows zero to disable the app-level order caps", () => {
    const config = createConfig({ MAX_ORDER_NOTIONAL: "0", MAX_ORDER_QUANTITY: "0" });
    expect(config.maxOrderNotional).toBe(0);
    expect(config.maxOrderQuantity).toBe(0);
  });

  it("takes Trading 212's 0.15% conversion fee unless FX_FEE_RATE says otherwise", () => {
    expect(createConfig({}).fxFeeRate).toBe(0.0015);
    expect(createConfig({ FX_FEE_RATE: "0" }).fxFeeRate).toBe(0);
    expect(createConfig({ FX_FEE_RATE: "0.005" }).fxFeeRate).toBe(0.005);
    // A percent typed by mistake is refused rather than read as 15%.
    expect(() => createConfig({ FX_FEE_RATE: "0.15" })).toThrow(/FX_FEE_RATE must be a fraction/);
    expect(() => createConfig({ FX_FEE_RATE: "-0.001" })).toThrow(/FX_FEE_RATE/);
  });

  it("rejects unsupported default environments", () => {
    expect(() => createConfig({ DEFAULT_TRADING_ENV: "paper" })).toThrow(/DEFAULT_TRADING_ENV/);
  });

  it("reads the time zone and the tax year's first day, and refuses ones that are not real", () => {
    expect(createConfig({}).timeZone).toBeUndefined();
    expect(createConfig({}).taxYearStart).toBe("01-01");
    const config = createConfig({ TIMEZONE: "europe/london", TAX_YEAR_START: "04-06" });
    expect(config.timeZone).toBe("Europe/London");
    expect(config.taxYearStart).toBe("04-06");
    expect(() => createConfig({ TIMEZONE: "Mars/Olympus" })).toThrow(/TIMEZONE/);
    expect(() => createConfig({ TAX_YEAR_START: "02-30" })).toThrow(/TAX_YEAR_START/);
    expect(() => createConfig({ TAX_YEAR_START: "4-6" })).toThrow(/TAX_YEAR_START/);
  });

  it("takes another address for Trading 212's API over HTTPS only, and never with the sample account", () => {
    expect(createConfig({}).trading212.live.baseUrl).toBe("https://live.trading212.com/api/v0");
    expect(createConfig({ T212_LIVE_BASE_URL: "https://proxy.example/t212/api/v0/" }).trading212.live.baseUrl).toBe("https://proxy.example/t212/api/v0");
    expect(createConfig({ T212_DEMO_BASE_URL: "http://localhost:9212/api/v0" }).trading212.demo.baseUrl).toBe("http://localhost:9212/api/v0");
    expect(() => createConfig({ T212_LIVE_BASE_URL: "http://proxy.example/api/v0" })).toThrow(/HTTPS/);
    expect(() => createConfig({ T212_DEMO_BASE_URL: "https://user:pass@proxy.example/api" })).toThrow(/plain URL/);
    expect(() => createConfig({ T212_DEMO_BASE_URL: "not a url" })).toThrow(/must be a URL/);
    // An empty query or fragment is not kept: the paths requested go after the path.
    expect(createConfig({ T212_LIVE_BASE_URL: "https://proxy.example/api/v0?" }).trading212.live.baseUrl).toBe("https://proxy.example/api/v0");
    expect(createConfig({ T212_LIVE_BASE_URL: "https://proxy.example/api/v0/#" }).trading212.live.baseUrl).toBe("https://proxy.example/api/v0");
    expect(createConfig({ TRADEPILOT_SAMPLE_DATA: "true", T212_DEMO_BASE_URL: "https://proxy.example/api" }).trading212.demo.baseUrl).not.toContain("proxy.example");
  });

  it("reads every on/off setting one way: 1, true, yes or on, in any case", () => {
    for (const value of ["1", "true", "TRUE", "yes", "Yes", "on", "ON"]) expect(flag(value)).toBe(true);
    for (const value of [undefined, "", "0", "false", "no", "off", "enabled", "truthy"]) expect(flag(value)).toBe(false);
    expect(createConfig({ AUTOMATION_DEMO_ENABLED: "on" }).demoAutomationEnabled).toBe(true);
    expect(createConfig({ PROTECTIVE_OCO: "off" }).protectiveLinking).toBe(false);
    expect(createConfig({}).protectiveLinking).toBe(true);
  });

  it("names every setting the server reads in .env.example, and every one the Worker reads in .dev.vars.example", () => {
    const local = exampleFile(".env.example");
    expect(RUNTIME_ENV_NAMES.filter((name) => !local.has(name))).toEqual([]);
    // The Worker takes its public address from each request.
    const worker = exampleFile(".dev.vars.example");
    expect(RUNTIME_ENV_NAMES.filter((name) => name !== "PUBLIC_BASE_URL" && !worker.has(name))).toEqual([]);
    // What the examples set is what the server takes, so a copied example starts.
    expect(() => createConfig(Object.fromEntries(local))).not.toThrow();
    expect(() => createConfig(Object.fromEntries(worker))).not.toThrow();
  });

  it("refuses the examples' stand-in login password and signing secret, as setup, doctor and deploy do", () => {
    for (const file of [".env.example", ".dev.vars.example"]) {
      const values = exampleFile(file);
      expect(isPlaceholderSecret(values.get("APP_LOGIN_PASSWORD")!)).toBe(true);
      expect(isPlaceholderSecret(values.get("AUTH_SIGNING_SECRET")!)).toBe(true);
      expect(() => assertAuthConfigured(createConfig({ ...Object.fromEntries(values), AUTH_SIGNING_SECRET: "s".repeat(32) }))).toThrow(/APP_LOGIN_PASSWORD/);
      expect(() => assertAuthConfigured(createConfig({ ...Object.fromEntries(values), APP_LOGIN_PASSWORD: "p".repeat(16) }))).toThrow(/AUTH_SIGNING_SECRET/);
    }
    expect(secretProblem("APP_LOGIN_PASSWORD", "")).toBe("missing");
    expect(secretProblem("APP_LOGIN_PASSWORD", "short")).toMatch(/16/);
    expect(secretProblem("AUTH_SIGNING_SECRET", "s".repeat(31))).toMatch(/32/);
    expect(secretProblem("AUTH_SIGNING_SECRET", "s".repeat(32))).toBeUndefined();
    expect(() => assertAuthConfigured(createConfig({ APP_LOGIN_PASSWORD: "p".repeat(16), AUTH_SIGNING_SECRET: "s".repeat(32) }))).not.toThrow();
  });
});
