// TradePilot 212 MCP: the trading and analysis tools as a plain MCP server, for any host that runs MCP servers
// (Claude Desktop, Claude Code, Cursor, VS Code, Codex, agents). No widget, no OAuth: the same services and Trading 212
// API layer as the app, with tool results as text and structured content.
//
// stdio by default; `--http` (or TRADEPILOT_MCP_PORT) serves Streamable HTTP at /mcp behind a bearer token.
// TRADEPILOT_WRITES: off (default, read-only), demo (orders to Demo only) or live (Live too, each one confirmed by
// the user in the client's own form; a client that cannot show forms, and every HTTP client, cannot send to Live).

import { timingSafeEqual } from "node:crypto";
import process from "node:process";
import { serve } from "@hono/node-server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { Hono } from "hono";
import { createMcpServer, MAX_MCP_REQUEST_BYTES, REQUEST_TOO_LARGE } from "../../core/mcp.js";
import { APP_META } from "../../shared/meta.js";
import { loadLocalEnv, openLocalRuntime } from "../node/local-runtime.js";
import { headlessSettings, type HttpSettings } from "./settings.js";

loadLocalEnv();
const settings = headlessSettings(process.env, process.argv.slice(2));
const { dataDir, config, services, log, startScheduler } = await openLocalRuntime({ name: "tradepilot212-mcp", demoAutomation: settings.writes !== "off" });
const noWidget = async () => "";
const newServer = () => createMcpServer(services, config, noWidget, settings.scopes, settings.options);
const described = `writes ${settings.writes}${config.sampleData ? ", sample data" : ""}, state in ${dataDir}`;

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function serveHttp({ host, port, token }: HttpSettings) {
  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true, service: `${APP_META.name} MCP`, version: APP_META.version }));
  app.all("/mcp", async (c) => {
    const given = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    if (!sameToken(given, token)) return c.json({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
    if (Number(c.req.header("content-length") ?? 0) > MAX_MCP_REQUEST_BYTES) return c.json(REQUEST_TOO_LARGE, 413);
    try {
      // One server per request: the transport is stateless, so no session ties requests together.
      const server = newServer();
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      return await transport.handleRequest(c.req.raw);
    } catch (error) {
      log("MCP request failed", error instanceof Error ? error.message : String(error));
      return c.json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null }, 500);
    }
  });
  app.notFound((c) => c.json({ error: "not_found" }, 404));
  serve({ fetch: app.fetch, hostname: host, port }, () => log(`listening on http://${host.includes(":") ? `[${host}]` : host}:${port}/mcp (${described})`));
}

if (settings.http) serveHttp(settings.http);
else {
  await newServer().connect(new StdioServerTransport());
  log(`ready on stdio (${described})`);
}
startScheduler();
