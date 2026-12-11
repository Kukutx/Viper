import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TRADING_ENVIRONMENTS } from "../shared/contracts.js";
import { DEFAULT_QUOTE_PROVIDER, QUOTE_PROVIDERS } from "../shared/quote-providers.js";
import { createConfig, RUNTIME_ENV_NAMES } from "./config.js";

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8")) as Record<string, unknown>;
type Option = { options?: string[]; default?: unknown };

describe("the Claude plugin's settings", () => {
  const settings = read(".claude-plugin/plugin.json").userConfig as Record<string, Option>;
  const env = ((read(".mcp.json").mcpServers as Record<string, { env: Record<string, string> }>).tradepilot212!).env;

  it("offer the choices and defaults the server takes", () => {
    expect(settings.quote_provider!.options).toEqual([...QUOTE_PROVIDERS]);
    expect(settings.quote_provider!.default).toBe(DEFAULT_QUOTE_PROVIDER);
    expect(settings.default_environment!.options).toEqual([...TRADING_ENVIRONMENTS]);
    expect(settings.default_environment!.default).toBe(createConfig({}).defaultTradingEnvironment);
    expect(settings.max_order_notional!.default).toBe(createConfig({}).maxOrderNotional);
  });

  it("pass only settings the server reads, and each form field to one", () => {
    // The stdio server's own: where it keeps its state, and whether the order tools are on.
    const local = ["TRADEPILOT_DATA_DIR", "TRADEPILOT_ROOT", "TRADEPILOT_ALLOW_WRITES"];
    expect(Object.keys(env).filter((name) => !(RUNTIME_ENV_NAMES as readonly string[]).includes(name) && !local.includes(name))).toEqual([]);
    const passed = Object.values(env).flatMap((value) => [.../\$\{user_config\.([a-z0-9_]+)\}/g.exec(value)?.slice(1) ?? []]);
    expect(Object.keys(settings).sort()).toEqual(passed.sort());
  });
});
