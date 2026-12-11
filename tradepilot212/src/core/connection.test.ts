import { afterEach, describe, expect, it } from "vitest";
import { createServices } from "../app/services.js";
import { BROKER_SCOPES, OPERATION_SCOPES, parseScopeList, scopeFromRefusal, scopeOfOperation } from "../shared/broker-scopes.js";
import type { ConnectionAccess, ConnectionEnvironment } from "../shared/connection.js";
import { resetAccess } from "./broker-access.js";
import { createConfig, type RuntimeEnv } from "./config.js";
import { asStructuredError } from "./errors.js";
import { parseWindow } from "./insights-service.js";
import { resetLimits } from "./rate-limit.js";
import { MemoryStateStore } from "./state-store.js";
import { resetSharedReads, Trading212Client } from "./trading212-client.js";

afterEach(() => { resetAccess(); resetLimits(); resetSharedReads(); });

const KEYS: RuntimeEnv = { T212_DEMO_API_KEY: "key", T212_DEMO_API_SECRET: "secret" };

interface FakeOptions {
  /** Status (and body) per path: a refusal, or the pies API gone. */
  refuse?: Record<string, { status: number; body?: string }>;
  /** Rate-limit headers per path. */
  limits?: Record<string, { remaining: number; limit?: number; resetInMs: number }>;
}

/** A Trading 212 with an empty account that answers each read once, and records every request; nothing leaves. */
function fake(options: FakeOptions = {}) {
  const calls: Array<{ method: string; path: string }> = [];
  const answers: Record<string, unknown> = {
    "/equity/account/summary": { id: 1, currency: "EUR", totalValue: 100, cash: { availableToTrade: 100, inPies: 0, reservedForOrders: 0 } },
    "/equity/positions": [],
    "/equity/orders": [],
    "/equity/history/orders": { items: [], nextPagePath: null },
    "/equity/history/dividends": { items: [], nextPagePath: null },
    "/equity/history/transactions": { items: [], nextPagePath: null },
    "/equity/history/exports": [],
    "/equity/metadata/exchanges": [],
    "/equity/pies": [],
  };
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const path = url.pathname.replace("/api/v0", "");
    const method = init?.method ?? "GET";
    calls.push({ method, path });
    const limit = options.limits?.[path];
    const headers: Record<string, string> = { "content-type": "application/json", ...(limit ? {
      "x-ratelimit-remaining": String(limit.remaining), "x-ratelimit-reset": String(Math.ceil((Date.now() + limit.resetInMs) / 1000)), ...(limit.limit ? { "x-ratelimit-limit": String(limit.limit) } : {}),
    } : {}) };
    const refusal = options.refuse?.[path];
    if (refusal) return new Response(refusal.body ?? "", { status: refusal.status, headers: { ...headers, "content-type": "text/plain" } });
    return new Response(JSON.stringify(answers[path] ?? []), { status: 200, headers });
  }) as typeof fetch;
  return { fetcher, calls };
}

function setup(options: FakeOptions = {}, env: RuntimeEnv = KEYS) {
  const broker = fake(options);
  const services = createServices({ config: createConfig(env), store: new MemoryStateStore(), fetcher: broker.fetcher });
  return { ...services, calls: broker.calls };
}

const row = (item: ConnectionEnvironment, access: ConnectionAccess["access"]) => item.access.find((entry) => entry.access === access)!;
const statuses = (item: ConnectionEnvironment) => Object.fromEntries(item.access.map((entry) => [entry.access, entry.status]));
const writes = (calls: Array<{ method: string }>) => calls.filter((call) => call.method !== "GET");

describe("Trading 212's permissions", () => {
  it("names the permission of every operation of the document in one table", () => {
    expect(scopeOfOperation("GET /equity/history/dividends")).toBe("history:dividends");
    expect(scopeOfOperation("DELETE /equity/orders/{id}")).toBe("orders:execute");
    expect(scopeOfOperation("POST /equity/pies/{id}/duplicate")).toBe("pies:write");
    // The reports name none; an operation outside the table is unknown.
    expect(scopeOfOperation("GET /equity/history/exports")).toBeNull();
    expect(scopeOfOperation("GET /equity/nothing")).toBeUndefined();
    expect(new Set(Object.values(OPERATION_SCOPES).filter(Boolean))).toEqual(new Set(BROKER_SCOPES));
  });

  it("reads the permission a 403 names, as text or inside JSON, and nothing else", () => {
    expect(scopeFromRefusal("Scope( history:orders ) missing for API key")).toBe("history:orders");
    expect(scopeFromRefusal({ message: "Scope(metadata) missing for API key" })).toBe("metadata");
    expect(scopeFromRefusal("Scope( everything ) missing for API key")).toBeUndefined();
    expect(scopeFromRefusal("Missing Permissions")).toBeUndefined();
    expect(scopeFromRefusal(null)).toBeUndefined();
  });

  it("reads a list of permissions, history standing for its three", () => {
    expect(parseScopeList("history, pies:read")).toEqual(["history:orders", "history:dividends", "history:transactions", "pies:read"]);
    expect(parseScopeList(" ")).toEqual([]);
    expect(() => parseScopeList("history:everything")).toThrow(/Unknown Trading 212 permission/);
  });

  it("are never asked again after a 401 or a 403, and say which one the key lacks", async () => {
    for (const [status, body, code] of [[401, "Bad API key", "BROKER_UNAUTHORIZED"], [403, "Scope( history:orders ) missing for API key", "BROKER_FORBIDDEN"]] as const) {
      const broker = fake({ refuse: { "/equity/history/orders": { status, body } } });
      const client = new Trading212Client("demo", createConfig(KEYS), broker.fetcher);
      const error = await client.getHistoryPage("orders").catch((caught: unknown) => caught);
      expect(broker.calls).toHaveLength(1);
      expect(asStructuredError(error)).toMatchObject({ code, details: { status, environment: "demo", endpoint: "GET /equity/history/orders" } });
      // What the answer said is kept for the account: the key, and the permission.
      expect(client.access("key")).toMatchObject({ ok: status === 403 });
      if (status === 403) expect(client.access("history:orders")).toMatchObject({ ok: false });
      resetAccess();
    }
  });
});

describe("the connection check", () => {
  it("reads one small request per read permission and tests no write", async () => {
    const { connection, calls } = setup();
    const checked = await connection.environment("demo");
    expect(checked).toMatchObject({ environment: "demo", status: "ok", missing: [] });
    expect(statuses(checked)).toEqual({
      account: "ok", portfolio: "ok", "orders:read": "ok", "orders:execute": "untested", "history:orders": "ok", "history:dividends": "ok",
      "history:transactions": "ok", reports: "ok", metadata: "ok", "pies:read": "ok", "pies:write": "untested",
    });
    expect(writes(calls)).toEqual([]);
    expect(calls.filter((call) => call.path.startsWith("/equity/history/") && call.path !== "/equity/history/exports")).toHaveLength(3);
    expect(row(checked, "history:orders").endpoint).toBe("GET /equity/history/orders");
    // An account without a key is said so, and nothing is read for it.
    expect(await connection.environment("live")).toMatchObject({ status: "not_configured", access: [] });
  });

  it("asks one record of each history", async () => {
    const broker = fake();
    const sent: string[] = [];
    const recording = (async (input: URL | RequestInfo, init?: RequestInit) => { sent.push(String(input)); return broker.fetcher(input, init); }) as typeof fetch;
    const { connection } = createServices({ config: createConfig(KEYS), store: new MemoryStateStore(), fetcher: recording });
    await connection.environment("demo");
    expect(sent.filter((url) => url.includes("/equity/history/orders")).map((url) => new URL(url).searchParams.get("limit"))).toEqual(["1"]);
  });

  it("names the permissions missing from what Trading 212 refused, and the reports apart", async () => {
    const refuse = Object.fromEntries((["orders", "dividends", "transactions"] as const).map((kind) => [`/equity/history/${kind}`, { status: 403, body: `Scope( history:${kind} ) missing for API key` }]));
    const { connection } = setup({ refuse: { ...refuse, "/equity/history/exports": { status: 403, body: "Missing Permissions" } } });
    const checked = await connection.environment("demo");
    expect(checked).toMatchObject({ status: "missing", missing: ["history:orders", "history:dividends", "history:transactions"] });
    expect(row(checked, "reports")).toMatchObject({ status: "missing", error: { code: "BROKER_FORBIDDEN", details: { scope: null } } });
    expect(row(checked, "history:dividends").error).toMatchObject({ code: "BROKER_FORBIDDEN", details: { scope: "history:dividends" } });
    expect(row(checked, "account").status).toBe("ok");
  });

  it("calls a 403 that names no permission a failure to check, claiming no permission missing", async () => {
    const { connection } = setup({ refuse: { "/equity/positions": { status: 403, body: "Forbidden" } } });
    const checked = await connection.environment("demo");
    expect(row(checked, "portfolio")).toMatchObject({ status: "failed", error: { code: "BROKER_FORBIDDEN", message: expect.stringMatching(/IP restriction/) } });
    expect(row(checked, "portfolio").error!.details).not.toHaveProperty("scope");
    expect(checked.missing).toEqual([]);
    // What the answer said of the key is kept, and nothing of the permission.
    const client = new Trading212Client("demo", createConfig(KEYS));
    expect(client.access("key")).toMatchObject({ ok: true });
    expect(client.access("portfolio")).toBeUndefined();
  });

  it("says the key is refused after a 401 since earlier answers, never ok from what they said", async () => {
    const refuse: Record<string, { status: number; body?: string }> = {};
    const broker = fake({ refuse });
    const { connection } = createServices({ config: createConfig(KEYS), store: new MemoryStateStore(), fetcher: broker.fetcher });
    expect((await connection.environment("demo")).status).toBe("ok");
    // The key is revoked; another read finds it refused.
    for (const path of ["/equity/account/summary", "/equity/positions"]) refuse[path] = { status: 401, body: "Bad API key" };
    await new Trading212Client("demo", createConfig(KEYS), broker.fetcher).getPositions().catch(() => undefined);
    const opened = await connection.environment("demo", { read: false });
    expect(opened.status).toBe("unauthorized");
    expect(Object.values(statuses(opened))).not.toContain("ok");
    // A check within the minutes it would take earlier answers reads the account again, past every cache.
    const summaries = () => broker.calls.filter((call) => call.path === "/equity/account/summary").length;
    const before = summaries();
    const checked = await connection.environment("demo");
    expect(summaries()).toBe(before + 1);
    expect(checked).toMatchObject({ status: "unauthorized", error: { code: "BROKER_UNAUTHORIZED" } });
    expect(Object.values(statuses(checked))).not.toContain("ok");
    // A key that works again is said so at the next check.
    for (const path of Object.keys(refuse)) delete refuse[path];
    expect((await connection.environment("demo")).status).toBe("ok");
  });

  it("leaves a report request an answer after taking the report list's one read a minute", async () => {
    const { connection, insights, calls } = setup({ limits: { "/equity/history/exports": { remaining: 0, limit: 1, resetInMs: 60_000 } } });
    expect(row(await connection.environment("demo"), "reports").status).toBe("ok");
    const started = Date.now();
    await insights.requestExport("demo", { from: new Date("2026-01-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(calls.filter((call) => call.path === "/equity/history/exports").map((call) => call.method)).toEqual(["GET", "POST"]);
  });

  it("stops at a refused key: nothing more is read", async () => {
    const { connection, calls } = setup({ refuse: { "/equity/account/summary": { status: 401, body: "Bad API key" } } });
    const checked = await connection.environment("demo");
    expect(checked).toMatchObject({ status: "unauthorized", error: { code: "BROKER_UNAUTHORIZED" } });
    expect(calls).toHaveLength(1);
    expect(row(checked, "portfolio").status).toBe("unknown");
    expect(row(checked, "orders:execute").status).toBe("untested");
  });

  it("takes what an answer of the last minutes said, unless asked to be fresh", async () => {
    const { connection, calls } = setup();
    await connection.environment("demo");
    const count = calls.length;
    const again = await connection.environment("demo");
    expect(calls).toHaveLength(count);
    expect(row(again, "history:orders")).toMatchObject({ status: "ok", earlier: true });
    // Opening the page reads nothing either way.
    await connection.environment("demo", { read: false });
    expect(calls).toHaveLength(count);
    // Fresh reads again what its limit allows (the account summary is taken from the last minute, as a page's is not).
    await connection.environment("demo", { fresh: true });
    expect(calls.length).toBeGreaterThan(count);
  });

  it("reads nothing for a page that opens before any check: the permissions are not checked yet", async () => {
    const { connection, calls } = setup();
    const opened = await connection.environment("demo", { read: false });
    expect(opened.status).toBe("unchecked");
    expect(calls).toEqual([]);
  });

  it("says how much of each endpoint's limit is left, and leaves one whose limit is used up", async () => {
    const { connection, calls } = setup({
      limits: { "/equity/history/transactions": { remaining: 0, limit: 20, resetInMs: 40_000 }, "/equity/history/orders": { remaining: 17, limit: 20, resetInMs: 40_000 } },
    });
    // A read of the transactions spends the last request of their window.
    await new Trading212Client("demo", createConfig(KEYS), (fake({ limits: { "/equity/history/transactions": { remaining: 0, limit: 20, resetInMs: 40_000 } } })).fetcher).getHistoryPage("transactions");
    resetAccess();
    const checked = await connection.environment("demo");
    expect(row(checked, "history:orders").budget).toMatchObject({ remaining: 17, limit: 20 });
    expect(row(checked, "history:transactions")).toMatchObject({ status: "skipped", budget: { remaining: 0, limit: 20 } });
    expect(calls.some((call) => call.path === "/equity/history/transactions")).toBe(false);
    expect(checked.status).toBe("unchecked");
  });

  it("knows a write permission once a write's answer said", async () => {
    const { connection } = setup({ refuse: { "/equity/orders/market": { status: 403, body: "Scope( orders:execute ) missing for API key" } } });
    const client = new Trading212Client("demo", createConfig(KEYS), fake({ refuse: { "/equity/orders/market": { status: 403, body: "Scope( orders:execute ) missing for API key" } } }).fetcher);
    await client.placeOrder({ environment: "demo", ticker: "AAPL_US_EQ", side: "buy", type: "market", quantity: 1, extendedHours: false }).catch(() => undefined);
    const checked = await connection.environment("demo");
    expect(row(checked, "orders:execute")).toMatchObject({ status: "missing" });
    // A write permission missing does not make the reads' verdict.
    expect(checked.status).toBe("ok");
  });

  it("says the pies API is retired, its write permission with it", async () => {
    const { connection } = setup({ refuse: { "/equity/pies": { status: 410, body: "Gone" } } });
    const checked = await connection.environment("demo");
    expect(row(checked, "pies:read").status).toBe("retired");
    expect(row(checked, "pies:write").status).toBe("retired");
    expect(checked.status).toBe("ok");
  });

  it("asks the pie list again on a fresh check after the pies API was found retired", async () => {
    const refuse: Record<string, { status: number; body?: string }> = { "/equity/pies": { status: 410, body: "Gone" } };
    const { connection, calls, pies } = setup({ refuse });
    expect(row(await connection.environment("demo"), "pies:read").status).toBe("retired");
    delete refuse["/equity/pies"];
    const pieReads = () => calls.filter((call) => call.path === "/equity/pies").length;
    expect(row(await connection.environment("demo"), "pies:read").status).toBe("retired");
    expect(pieReads()).toBe(1);
    const fresh = await connection.environment("demo", { fresh: true });
    expect(pieReads()).toBe(2);
    expect(statuses(fresh)).toMatchObject({ "pies:read": "ok", "pies:write": "untested" });
    expect(await pies.retired("demo")).toBeUndefined();
  });

  it("checks the sample account with what its switches make it refuse", async () => {
    const services = createServices({ config: createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_SAMPLE_MISSING_SCOPES: "history", TRADEPILOT_SAMPLE_PIES_RETIRED: "true" }), store: new MemoryStateStore() });
    const report = await services.connection.report();
    const demo = report.environments.find((item) => item.environment === "demo")!;
    expect(demo).toMatchObject({ sample: true, status: "missing", missing: ["history:orders", "history:dividends", "history:transactions"] });
    expect(statuses(demo)).toMatchObject({ reports: "missing", "pies:read": "retired", account: "ok", portfolio: "ok", metadata: "ok" });
    expect(report.environments.find((item) => item.environment === "live")!.status).toBe("not_configured");
  });
});

describe("the sample account's switches", () => {
  it("are read only with sample data", () => {
    expect(createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_SAMPLE_MISSING_SCOPES: "history" }).sampleScenario).toEqual({ missingScopes: ["history:orders", "history:dividends", "history:transactions"], piesRetired: false });
    expect(createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_SAMPLE_PIES_RETIRED: "true" }).sampleScenario).toEqual({ missingScopes: [], piesRetired: true });
    expect(createConfig({ TRADEPILOT_SAMPLE_DATA: "true" }).sampleScenario).toBeUndefined();
    expect(createConfig({ ...KEYS, TRADEPILOT_SAMPLE_MISSING_SCOPES: "history" }).sampleScenario).toBeUndefined();
    expect(() => createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_SAMPLE_MISSING_SCOPES: "everything" })).toThrow(/Unknown Trading 212 permission/);
  });

  it("make the pages that need history say which permission is missing, and the others keep working", async () => {
    const services = createServices({ config: createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_SAMPLE_MISSING_SCOPES: "history" }), store: new MemoryStateStore() });
    expect((await services.trading.getDashboard("demo")).positions.length).toBeGreaterThan(0);
    const error = await services.insights.performance("demo", parseWindow({ period: "all" })).catch((caught: unknown) => caught);
    expect(asStructuredError(error)).toMatchObject({ code: "BROKER_FORBIDDEN", details: { scope: expect.stringMatching(/^history:/) } });
    expect(asStructuredError(error).message).toMatch(/Turn on "history:/);
  });

  it("make the pies endpoints answer 410, and the pies page falls back to the account", async () => {
    const services = createServices({ config: createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_SAMPLE_PIES_RETIRED: "true" }), store: new MemoryStateStore() });
    const page = await services.pies.listPies("demo");
    expect(page.retired).toMatchObject({ status: 410 });
    expect(page.retired!.cashInPies).toBeGreaterThan(0);
    expect(page.retired!.holdings.map((holding) => holding.ticker)).toEqual(expect.arrayContaining(["AAPL_US_EQ", "NVDA_US_EQ"]));
    expect((await services.trading.getDashboard("demo")).positions.length).toBeGreaterThan(0);
  });
});

describe("the tools on a key without the history permissions, once the pies API is retired", () => {
  it("say which permission is missing, show the pies from the account, and refuse pie changes", async () => {
    const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
    const { createMcpServer } = await import("./mcp.js");
    const config = createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_ALLOW_WRITES: "true", TRADEPILOT_SAMPLE_MISSING_SCOPES: "history", TRADEPILOT_SAMPLE_PIES_RETIRED: "true" } as RuntimeEnv);
    const server = createMcpServer(createServices({ config, store: new MemoryStateStore() }), config, async () => "<html></html>");
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "0" });
    await client.connect(clientSide);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const reply = await client.callTool({ name, arguments: args });
      return { error: Boolean(reply.isError), text: (reply.content as Array<{ text?: string }>).map((item) => item.text).join("\n"), data: reply.structuredContent as Record<string, unknown> };
    };

    const checked = await call("check_connection");
    expect(checked.error).toBe(false);
    expect(checked.text).toMatch(/DEMO missing history:orders, history:dividends, history:transactions/);
    expect(checked.text).toMatch(/orders:execute .*not tested: known at the first order/);
    expect(checked.data).toMatchObject({ kind: "connection", environments: expect.arrayContaining([expect.objectContaining({ environment: "demo", status: "missing" })]) });

    const performance = await call("get_portfolio_performance", { period: "all" });
    expect(performance.error).toBe(true);
    expect(performance.data).toMatchObject({ kind: "error", error: { code: "BROKER_FORBIDDEN", details: { scope: expect.stringMatching(/^history:/) } } });
    expect(performance.text).toMatch(/Turn on "history:/);
    expect((await call("get_portfolio_dashboard")).error).toBe(false);

    // One pie, asked first, finds the pies API gone and gives the page of what is in pies; the list then asks nothing.
    const pie = await call("get_pie", { pieId: 4101 });
    expect(pie.error).toBe(false);
    expect(pie.data).toMatchObject({ kind: "pies", retired: { status: 410 } });
    const list = await call("list_pies");
    expect(list.error).toBe(false);
    expect(list.text).toMatch(/retired the pies API/);
    expect(list.data).toMatchObject({ kind: "pies", retired: { status: 410 } });
    const change = await call("review_pie_change", { action: "create", name: "Growth", instrumentShares: { AAPL: 1 } });
    expect(change.error).toBe(true);
    expect(change.data).toMatchObject({ error: { code: "PIES_RETIRED", details: { status: 410 } } });
    expect((await call("app_prepare_pie_change", { environment: "demo", action: "create", name: "Growth", instrumentShares: { AAPL: 1 } })).data).toMatchObject({ error: { code: "PIES_RETIRED" } });
  }, 30_000);
});
