import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createServices } from "../app/services.js";
import { createConfig, type RuntimeEnv } from "./config.js";
import type { McpServerOptions } from "./mcp.js";
import { confirmInHost } from "./order-confirm.js";
import { MemoryStateStore } from "./state-store.js";
import type { PendingDescription } from "./trading-service.js";

const leg = { ticker: "AAPL_US_EQ", side: "buy", type: "limit", quantity: 1, limitPrice: 100 };
type Reply = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: Array<{ text?: string }> };

/** The headless server on the sample account (nothing reaches Trading 212), for a client that shows no forms. */
async function connect(options: McpServerOptions, store = new MemoryStateStore()) {
  const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
  const { createMcpServer } = await import("./mcp.js");
  const config = createConfig({ TRADEPILOT_SAMPLE_DATA: "true" } as RuntimeEnv);
  const server = createMcpServer(createServices({ config, store }), config, async () => "", new Set(["trade:read", "trade:write"]), { ui: false, ...options });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as Reply;
  return { client, call, instructions: client.getInstructions() ?? "" };
}

describe("the headless MCP server", () => {
  it("lists plain tools: no widget, no app-only visibility and none of the widget's own reads", async () => {
    const { client, instructions } = await connect({});
    const tools = (await client.listTools()).tools;
    expect(tools.length).toBe(57);
    expect(tools.filter((tool) => tool._meta && "ui" in tool._meta)).toEqual([]);
    expect(tools.some((tool) => /^app_(get|list)_/.test(tool.name))).toBe(false);
    expect(tools.filter((tool) => /app-only/i.test(tool.description ?? "")).map((tool) => tool.name)).toEqual([]);
    expect(tools.find((tool) => tool.name === "app_execute_order")!.description).toMatch(/^Destructive external write/);
    for (const name of ["get_portfolio_dashboard", "analyze_portfolio_allocation", "plan_portfolio_rebalance", "app_prepare_order", "app_execute_order", "app_verify_unknown_execution"])
      expect(tools.map((tool) => tool.name)).toContain(name);
    const resources = (await client.listResources()).resources.map((resource) => resource.uri);
    expect(resources.some((uri) => uri.startsWith("ui://"))).toBe(false);
    expect(resources).toContain("tradepilot://demo/holdings");
    expect(instructions).not.toMatch(/widget/i);
  });

  it("has as many tools as docs/MCP_SERVER.md says, in English and Chinese, beside the app's", async () => {
    const app = (await (await connect({ ui: true })).client.listTools()).tools.length;
    const plain = (await (await connect({})).client.listTools()).tools.length;
    const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
    const en = /^\| Tools \| (\d+), (\w+) of them the widget's own refreshes \| (\d+): /m.exec(read("docs/MCP_SERVER.md"));
    expect(en?.slice(1)).toEqual([String(app), words[app - plain], String(plain)]);
    const zh = /^\| 工具 \| (\d+) 个，其中 (\d+) 个是组件自己的刷新 \| (\d+) 个/m.exec(read("docs/zh-CN/MCP_SERVER.md"));
    expect(zh?.slice(1)).toEqual([String(app), String(app - plain), String(plain)]);
  });

  it("reads the account and sends a confirmed Demo order", async () => {
    const { call } = await connect({ writeEnvironments: ["demo"] });
    const dashboard = await call("get_portfolio_dashboard", { environment: "demo" });
    expect(dashboard.isError).toBeFalsy();
    expect((dashboard.structuredContent?.positions as unknown[]).length).toBeGreaterThan(0);
    const prepared = await call("app_prepare_order", { ...leg, environment: "demo" });
    const sent = await call("app_execute_order", { token: prepared.structuredContent!.token });
    expect(sent.structuredContent).toMatchObject({ kind: "order_execution", ok: true });
  });

  it("refuses every Live write when it changes Demo only, a token made elsewhere included", async () => {
    const store = new MemoryStateStore();
    const { call, instructions } = await connect({ writeEnvironments: ["demo"] }, store);
    expect(instructions).toMatch(/LIVE_WRITES_DISABLED/);
    for (const [name, args] of [
      ["app_prepare_order", { ...leg, environment: "live" }],
      ["app_prepare_cancel", { environment: "live", orderId: "1" }],
      ["app_prepare_replace", { environment: "live", orderId: "1", quantity: 2 }],
      ["app_prepare_basket", { environment: "live", purpose: "custom", title: "x", drafts: [{ ...leg, environment: "live" }] }],
      ["app_prepare_pie_change", { environment: "live", action: "delete", pieId: 1 }],
    ] as const) expect((await call(name, args)).structuredContent, name).toMatchObject({ error: { code: "LIVE_WRITES_DISABLED" } });
    // A Live token another process put in the same state (the plugin, with Live on) is not sent from here.
    const token = "t".repeat(24);
    await store.put(`confirm:${token}`, { kind: "order", draft: { ...leg, environment: "live" } }, Date.now() + 60_000);
    expect((await call("app_execute_order", { token, liveAcknowledged: true })).structuredContent).toMatchObject({ error: { code: "LIVE_WRITES_DISABLED" } });
    expect(await store.get(`confirm:${token}`)).toBeDefined();
  });
});

describe("what the instructions promise about the client's own form", () => {
  it("promises a form on stdio, and over HTTP says that none is shown and Live is refused", async () => {
    const stdio = (await connect({ writeEnvironments: ["demo", "live"], liveNeedsHostForm: true })).instructions;
    expect(stdio).toMatch(/A host that can show forms asks the user in its own form/);
    expect(stdio).not.toMatch(/cannot ask/);
    const http = (await connect({ writeEnvironments: ["demo", "live"], liveNeedsHostForm: true, hostForms: false })).instructions;
    expect(http).not.toMatch(/A host that can show forms asks/);
    expect(http).toMatch(/cannot ask the user in the host's own form/);
    expect(http).toMatch(/every Live write is refused \(CONFIRMATION_UNAVAILABLE\)/);
    expect(http).not.toMatch(/widget/i);
  });
});

describe("Live only after the client's own form", () => {
  const describeAs = (environment: "demo" | "live") => async (): Promise<PendingDescription> => ({ kind: "order", environment, drafts: [{ ...leg, environment } as never] });
  const host = (capabilities: Record<string, unknown> | undefined) => ({ server: { getClientCapabilities: () => capabilities } }) as unknown as Parameters<typeof confirmInHost>[0];

  it("refuses Live in a client that cannot show forms, whatever the model passes", async () => {
    await expect(confirmInHost(host({}), {}, "token-live-1", describeAs("live"), "en", { liveNeedsForm: true })).rejects.toMatchObject({ code: "CONFIRMATION_UNAVAILABLE" });
    await expect(confirmInHost(host(undefined), {}, "token-live-2", describeAs("live"), "zh-CN", { liveNeedsForm: true })).rejects.toMatchObject({ code: "CONFIRMATION_UNAVAILABLE" });
    // Demo goes on as in any host without forms.
    expect(await confirmInHost(host({}), {}, "token-demo", describeAs("demo"), "en", { liveNeedsForm: true })).toEqual({ send: true, liveAcknowledged: false });
    // Without liveNeedsForm (the app), a host without forms is not asked.
    expect(await confirmInHost(host({}), {}, "token-app", describeAs("live"))).toEqual({ send: true, liveAcknowledged: false });
  });

  it("asks in the form even where the client says it renders widgets", async () => {
    const both = host({ elicitation: { form: {} }, extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } });
    const asked = await confirmInHost(both, {}, "token-live-3", describeAs("live"), "en", { liveNeedsForm: true });
    expect(asked.send).toBe(false);
  });
});
