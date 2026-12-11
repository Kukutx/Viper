import { describe, expect, it } from "vitest";
import { headlessSettings } from "./settings.js";

const token = "a".repeat(32);

describe("the headless MCP server's settings", () => {
  it("is read-only on stdio unless writes are asked for, and never sends Live without the client's form", () => {
    const plain = headlessSettings({});
    expect(plain.writes).toBe("off");
    expect([...plain.scopes]).toEqual(["trade:read"]);
    expect(plain.http).toBeUndefined();
    expect(plain.options).toMatchObject({ ui: false, writeEnvironments: ["demo"], liveNeedsHostForm: true });
    expect(headlessSettings({ TRADEPILOT_WRITES: "demo" }).options.writeEnvironments).toEqual(["demo"]);
    const live = headlessSettings({ TRADEPILOT_WRITES: "LIVE" });
    expect([...live.scopes]).toEqual(["trade:read", "trade:write"]);
    expect(live.options).toMatchObject({ writeEnvironments: ["demo", "live"], liveNeedsHostForm: true });
    expect(() => headlessSettings({ TRADEPILOT_WRITES: "true" })).toThrow(/off, demo or live/);
  });

  it("serves HTTP on this computer only, and only with a long token", () => {
    expect(() => headlessSettings({}, ["--http"])).toThrow(/TRADEPILOT_MCP_TOKEN/);
    expect(() => headlessSettings({ TRADEPILOT_MCP_TOKEN: "short" }, ["--http"])).toThrow(/at least 32/);
    expect(headlessSettings({ TRADEPILOT_MCP_TOKEN: token }, ["--http"]).http).toEqual({ host: "127.0.0.1", port: 8212, token });
    expect(headlessSettings({ TRADEPILOT_MCP_TOKEN: token, TRADEPILOT_MCP_PORT: "9000" }).http?.port).toBe(9000);
    expect(headlessSettings({ TRADEPILOT_MCP_TOKEN: token }, ["--port=9100"]).http?.port).toBe(9100);
    expect(() => headlessSettings({ TRADEPILOT_MCP_TOKEN: token }, ["--port=70000"])).toThrow(/port/);
    expect(() => headlessSettings({ TRADEPILOT_MCP_TOKEN: token, TRADEPILOT_MCP_HOST: "0.0.0.0" }, ["--http"])).toThrow(/ALLOW_REMOTE/);
    expect(headlessSettings({ TRADEPILOT_MCP_TOKEN: token, TRADEPILOT_MCP_HOST: "0.0.0.0", TRADEPILOT_MCP_ALLOW_REMOTE: "true" }, ["--http"]).http?.host).toBe("0.0.0.0");
  });

  it("asks in the client's own form only on stdio: a server made for one HTTP request never can", () => {
    expect(headlessSettings({ TRADEPILOT_WRITES: "live" }).options.hostForms).toBeUndefined();
    expect(headlessSettings({ TRADEPILOT_WRITES: "live", TRADEPILOT_MCP_TOKEN: token }, ["--http"]).options).toMatchObject({ hostForms: false, liveNeedsHostForm: true });
  });
});
