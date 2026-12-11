import { describe, expect, it } from "vitest";
import { createConfig, type RuntimeEnv } from "../core/config.js";
import { MemoryStateStore } from "../core/state-store.js";
import { MAX_BACKUP_BYTES } from "../shared/backup.js";
import { createApp } from "./create-app.js";

const password = "0123456789abcdef-owner";
const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const redirect = "https://client.test/cb";

/** The HTTP app on the sample account, and an access token from its own sign-in. */
async function signedIn(write = true) {
  const config = createConfig({ TRADEPILOT_SAMPLE_DATA: "true", PUBLIC_BASE_URL: "https://example.test", APP_LOGIN_PASSWORD: password, AUTH_SIGNING_SECRET: "0123456789abcdef0123456789abcdef" } as RuntimeEnv);
  const app = createApp({ config, store: new MemoryStateStore(), widgetHtml: async () => "<!doctype html>" });
  const registered = await app.request("/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [redirect] }) });
  const { client_id: clientId } = await registered.json() as { client_id: string };
  const form = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", scope: "trade:read trade:write", password, ...(write ? { allow_write: "on" } : {}) });
  const authorized = await app.request("/oauth/authorize", { method: "POST", body: form });
  const code = new URL(authorized.headers.get("location")!).searchParams.get("code")!;
  const token = await app.request("/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: redirect }) });
  const { access_token: accessToken } = await token.json() as { access_token: string };
  /** One JSON-RPC request to /mcp; the answer's message, whether it came as JSON or as an event stream. */
  const rpc = async (method: string, params: Record<string, unknown>) => {
    const response = await app.request("/mcp", { method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const text = await response.text();
    const data = text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).filter(Boolean).at(-1);
    return { status: response.status, message: (data ?? text ? JSON.parse(data ?? text) : undefined) as { result?: Record<string, unknown>; error?: unknown } | undefined };
  };
  return { rpc };
}

describe("the HTTP app's /mcp", () => {
  it("takes a request larger than the SDK's own 4 MiB default, as a backup restore sends", async () => {
    const { rpc } = await signedIn();
    // A backup of about 5 MB: within what a restore reads, over what the SDK takes unless told.
    const content = JSON.stringify({ format: "tradepilot212-backup", schemaVersion: 1, exportedAt: new Date().toISOString(), app: { name: "TradePilot 212", version: "2.102.0" }, environment: "demo", data: {}, pad: "x".repeat(5 * 1024 * 1024) });
    expect(content.length).toBeGreaterThan(4 * 1024 * 1024);
    expect(content.length).toBeLessThan(MAX_BACKUP_BYTES);
    const { status, message } = await rpc("tools/call", { name: "manage_backup", arguments: { action: "preview", content } });
    expect(status).toBe(200);
    expect(message?.result?.structuredContent).toMatchObject({ kind: "backup_preview", applied: false });
  }, 30_000);

  it("promises no confirmation form it cannot show, since each request has a server of its own", async () => {
    const { rpc } = await signedIn();
    const { message } = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: { elicitation: {} }, clientInfo: { name: "test", version: "0" } });
    const instructions = String(message?.result?.instructions ?? "");
    expect(instructions).toMatch(/cannot ask the user in the host's own form/);
    expect(instructions).not.toMatch(/A host that can show forms asks/);
  });
});
