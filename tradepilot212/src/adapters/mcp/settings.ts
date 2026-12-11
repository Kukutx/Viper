// The headless MCP server's settings, read from the environment. Kept apart from the server so they can be tested.

import { flag } from "../../core/config.js";
import type { McpServerOptions } from "../../core/mcp.js";

export type WriteMode = "off" | "demo" | "live";

export interface HttpSettings { host: string; port: number; token: string }

export interface HeadlessSettings {
  writes: WriteMode;
  scopes: ReadonlySet<string>;
  options: McpServerOptions;
  /** Serve Streamable HTTP instead of stdio. */
  http?: HttpSettings;
}

/** A bearer token shorter than this is refused: it guards an account that can trade. */
export const MIN_TOKEN_LENGTH = 32;
const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function headlessSettings(env: Record<string, string | undefined>, argv: readonly string[] = []): HeadlessSettings {
  const raw = (env.TRADEPILOT_WRITES ?? "").trim().toLowerCase() || "off";
  if (raw !== "off" && raw !== "demo" && raw !== "live") throw new Error("TRADEPILOT_WRITES must be off, demo or live");
  const writes = raw as WriteMode;
  const settings: HeadlessSettings = {
    writes,
    scopes: new Set(writes === "off" ? ["trade:read"] : ["trade:read", "trade:write"]),
    // Live is never sent on the model's word here: the user ticks it in the client's own form, or it is not sent.
    options: { ui: false, writeEnvironments: writes === "live" ? ["demo", "live"] : ["demo"], liveNeedsHostForm: true },
  };
  const portArg = argv.find((arg) => arg.startsWith("--port="))?.slice("--port=".length);
  const wantsHttp = argv.includes("--http") || Boolean(portArg) || Boolean(env.TRADEPILOT_MCP_PORT);
  if (!wantsHttp) return settings;
  const port = Number(portArg ?? env.TRADEPILOT_MCP_PORT ?? 8212);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("TRADEPILOT_MCP_PORT must be a port number");
  const token = env.TRADEPILOT_MCP_TOKEN ?? "";
  if (token.length < MIN_TOKEN_LENGTH) throw new Error(`HTTP needs TRADEPILOT_MCP_TOKEN, a random secret of at least ${MIN_TOKEN_LENGTH} characters (for example: openssl rand -hex 32)`);
  const host = (env.TRADEPILOT_MCP_HOST ?? "127.0.0.1").trim();
  // Another machine may reach it only when asked for by name, and then only with the token.
  if (!LOOPBACK.has(host) && !flag(env.TRADEPILOT_MCP_ALLOW_REMOTE))
    throw new Error(`TRADEPILOT_MCP_HOST=${host} listens beyond this computer; set TRADEPILOT_MCP_ALLOW_REMOTE=true as well, behind HTTPS`);
  // Each HTTP request gets a server of its own, which never sees the client's initialize: it cannot ask in a form.
  return { ...settings, options: { ...settings.options, hostForms: false }, http: { host, port, token } };
}
