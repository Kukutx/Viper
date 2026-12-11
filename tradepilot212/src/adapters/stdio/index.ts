// Local stdio transport for Claude Code, Claude Desktop, and other MCP clients that launch a process.
// There is no OAuth here: whoever can start this process already holds the Trading 212 keys in its env.
//
// Writes are off by default. A stdio host may not support MCP Apps, and then the "app-only"
// confirmation tools would be callable by the model directly. Set TRADEPILOT_ALLOW_WRITES=true only
// in a host that renders the TradePilot UI or prompts you before every tool call.

import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { flag } from "../../core/config.js";
import { createMcpServer } from "../../core/mcp.js";
import { loadLocalEnv, openLocalRuntime } from "../node/local-runtime.js";

const here = path.dirname(fileURLToPath(import.meta.url));
loadLocalEnv();
const allowWrites = flag(process.env.TRADEPILOT_ALLOW_WRITES);
const { settingsDir, dataDir, config, services, log, startScheduler } = await openLocalRuntime({ name: "tradepilot212", demoAutomation: allowWrites });

// Beside the bundle (plugin/widget.html), or the build of a clone run from source; never the working folder, which is
// whatever project the host has open.
const widgetCandidates = [
  process.env.TRADEPILOT_WIDGET_HTML,
  path.join(here, "widget.html"),
  path.resolve(here, "..", "..", "..", "dist", "widget", "index.html"),
  // The compiled entry (dist/node/adapters/stdio/index.js) beside dist/widget.
  path.resolve(here, "..", "..", "..", "widget", "index.html"),
].filter((item): item is string => Boolean(item));

async function widgetHtml(): Promise<string> {
  for (const candidate of widgetCandidates) {
    try { return await fs.readFile(candidate, "utf8"); } catch { /* try the next location */ }
  }
  return "<!doctype html><meta charset=utf-8><p>TradePilot 212 UI is not built. Run <code>pnpm build</code>.</p>";
}

const scopes = new Set(allowWrites ? ["trade:read", "trade:write"] : ["trade:read"]);
const server = createMcpServer(services, config, widgetHtml, scopes);
await server.connect(new StdioServerTransport());
startScheduler();
log(`ready (writes ${allowWrites ? "enabled" : "disabled"}${config.sampleData ? ", sample data" : ""}, settings from ${settingsDir}, state in ${dataDir})`);
