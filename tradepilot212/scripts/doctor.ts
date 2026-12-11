// pnpm doctor: checks each setting in .env.local, then each Trading 212 account with an API key through the same
// connection check as the check_connection tool (src/core/connection.ts): whether Trading 212 accepts the key and which
// of its permissions work, from the one table of permissions in src/shared/broker-scopes.ts. It reads one small request
// per permission and sends no order or pie change: the write permissions are known at the first one.

import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createServices } from "../src/app/services.js";
import { createConfig, type RuntimeEnv } from "../src/core/config.js";
import { MemoryStateStore } from "../src/core/state-store.js";
import { firstWriteOf, scopeLabel, type BrokerScope } from "../src/shared/broker-scopes.js";
import type { ConnectionAccess, ConnectionEnvironment } from "../src/shared/connection.js";
import type { TradingEnvironment } from "../src/shared/contracts.js";

const root = process.cwd();
dotenv.config({ path: path.join(root, ".env.local"), quiet: true });
dotenv.config({ path: path.join(root, ".env"), quiet: true });

const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];
/** A check's line: ✓ passes, ✗ fails (the exit code says so), ! passes with something to fix. */
function result(name: string, ok: boolean, detail?: string, warn = false) {
  checks.push({ name, ok, ...(detail ? { detail } : {}) });
  console.log(`${!ok ? "✗" : warn ? "!" : "✓"} ${name}${detail ? ` — ${detail}` : ""}`);
}

result("Node.js", Number(process.versions.node.split(".")[0]) >= 22, process.versions.node);
result(".env.local", fs.existsSync(path.join(root, ".env.local")), fs.existsSync(path.join(root, ".env.local")) ? "found" : "run pnpm setup");

const password = process.env.APP_LOGIN_PASSWORD ?? "";
const signing = process.env.AUTH_SIGNING_SECRET ?? "";
result("OAuth login password", password.length >= 16 && password !== "change-this-password", password ? "configured" : "missing");
result("OAuth signing secret", signing.length >= 32 && !signing.startsWith("change-this-"), signing ? "configured" : "missing");

const defaultEnvironment = (process.env.DEFAULT_TRADING_ENV ?? "demo").trim().toLowerCase();
result("Default trading environment", ["demo", "live"].includes(defaultEnvironment), defaultEnvironment);

function nonNegativeSetting(name: string, fallback: number) {
  const raw = process.env[name] ?? String(fallback);
  const value = Number(raw);
  result(name, Number.isFinite(value) && value >= 0, value === 0 ? "app-level cap disabled" : raw);
}
nonNegativeSetting("MAX_ORDER_NOTIONAL", 5000);
nonNegativeSetting("MAX_ORDER_QUANTITY", 100000);
const confirmationTtl = Number(process.env.CONFIRMATION_TTL_SECONDS ?? "90");
result("CONFIRMATION_TTL_SECONDS", Number.isFinite(confirmationTtl) && confirmationTtl > 0, String(confirmationTtl));

const policyScope = (process.env.POLICY_APPLY_TO || "live").trim().toLowerCase();
result("POLICY_APPLY_TO", ["live", "demo", "both", "none"].includes(policyScope), `policy rules bind ${policyScope}`);
const positionCap = Number(process.env.POLICY_MAX_POSITION_WEIGHT || "0.25");
result("POLICY_MAX_POSITION_WEIGHT", Number.isFinite(positionCap) && positionCap >= 0 && positionCap <= 1, String(positionCap));
const webhooks = (process.env.NOTIFY_WEBHOOK_URL ?? "").trim().split(/\s+/).filter(Boolean);
let webhookOk = true;
for (const entry of webhooks) {
  try { webhookOk &&= new URL(entry.replace(/^(?:slack|discord|telegram|ntfy|bark|raw):(?=https?:)/i, "")).protocol === "https:"; } catch { webhookOk = false; }
}
result("NOTIFY_WEBHOOK_URL", webhookOk, webhooks.length ? (webhookOk ? `notifications on (${webhooks.length} endpoint${webhooks.length === 1 ? "" : "s"})` : "each entry must be an HTTPS URL") : "off (activity log only)");
const quoteSource = (process.env.QUOTE_PROVIDER || "stooq").trim().toLowerCase();
const quoteKeyed = ["finnhub", "twelvedata", "alphavantage"].includes(quoteSource);
result("QUOTE_PROVIDER", ["stooq", "none"].includes(quoteSource) || (quoteKeyed && Boolean(process.env.QUOTE_API_KEY)),
  quoteSource === "none" ? "off (only held instruments have a price)" : quoteKeyed && !process.env.QUOTE_API_KEY ? `${quoteSource} needs QUOTE_API_KEY` : `${quoteSource} prices instruments you do not hold`);
result("Demo automation", true, /^(1|true|yes|on)$/i.test(process.env.AUTOMATION_DEMO_ENABLED ?? "") ? "due Demo autoExecute plans run unattended" : "off (plans wait for confirmation)");

function pair(prefix: string) {
  const key = process.env[`T212_${prefix}_API_KEY`] ?? "";
  const secret = process.env[`T212_${prefix}_API_SECRET`] ?? "";
  return { key, secret, complete: Boolean(key && secret), partial: Boolean(key || secret) && !(key && secret) };
}

/** One permission's line: ✓ works, ✗ missing, · not known (a write permission, or a read that could not be made). */
function accessLine(row: ConnectionAccess): string {
  const name = row.access === "reports" ? "reports (CSV exports)" : `${row.access} (${scopeLabel(row.access as BrokerScope)})`;
  const budget = row.budget ? `; ${row.budget.remaining}${row.budget.limit === undefined ? "" : ` of ${row.budget.limit}`} requests left` : "";
  const state = {
    ok: "works",
    missing: row.access === "reports" ? "refused (Trading 212 names no permission: check the history permissions)" : "MISSING: turn it on in Trading 212's API key settings",
    untested: `not tested: known at the first ${firstWriteOf(row.access) === "pie_change" ? "pie change" : "order"} (TradePilot sends no test write)`,
    unknown: "not checked",
    skipped: "not checked now: its request limit is used up",
    failed: `could not be checked: ${row.error?.message ?? "no answer"}`,
    retired: "Trading 212 has retired this endpoint",
  }[row.status];
  const mark = row.status === "ok" ? "✓" : row.status === "missing" ? "✗" : "·";
  return `    ${mark} ${name}: ${state}${budget}`;
}

/** The account's verdict: a refused key or an account that cannot be read fails; missing permissions only warn. */
function report(name: string, item: ConnectionEnvironment, label = `Trading 212 ${name}`) {
  const detail = {
    ok: "API key accepted; every read permission works",
    missing: `API key accepted, but it lacks ${item.missing.length ? item.missing.join(", ") : "the reports' permission"}: what needs ${item.missing.length === 1 ? "it" : "them"} fails until you turn ${item.missing.length === 1 ? "it" : "them"} on in Trading 212's API key settings`,
    unauthorized: item.error?.message ?? "Trading 212 refused the API key (401)",
    unavailable: item.error?.message ?? "the account could not be read",
    unchecked: "not every permission could be checked; run pnpm doctor again in a minute",
    not_configured: "not configured (optional)",
  }[item.status];
  result(label, item.status !== "unauthorized" && item.status !== "unavailable", detail, item.status === "missing" || item.status === "unchecked");
  for (const row of item.access) console.log(accessLine(row));
}

const environments: Array<[TradingEnvironment, string, ReturnType<typeof pair>]> = [["demo", "DEMO", pair("DEMO")], ["live", "LIVE", pair("LIVE")]];

const sample = /^(1|true|yes|on)$/i.test(process.env.TRADEPILOT_SAMPLE_DATA ?? "");
let connection: ReturnType<typeof createServices>["connection"] | undefined;
try {
  const config = createConfig(process.env as RuntimeEnv);
  connection = createServices({ config, store: new MemoryStateStore() }).connection;
} catch (error) {
  result("Configuration", false, error instanceof Error ? error.message : String(error));
}

for (const [environment, name, credentials] of environments) {
  // Sample data ignores the keys, so nothing is sent to Trading 212; its simulated account is checked like a real one,
  // with what TRADEPILOT_SAMPLE_MISSING_SCOPES and TRADEPILOT_SAMPLE_PIES_RETIRED make it refuse.
  if (sample) {
    if (environment === "demo" && connection) report(name, await connection.environment(environment, { fresh: true }), `Trading 212 ${name} (sample account)`);
    else result(`Trading 212 ${name}`, true, credentials.complete || credentials.partial ? "keys ignored while TRADEPILOT_SAMPLE_DATA is on" : "not used with sample data");
    continue;
  }
  if (credentials.partial) {
    result(`Trading 212 ${name}`, false, "API key/secret pair is incomplete");
    continue;
  }
  if (!credentials.complete) {
    result(`Trading 212 ${name}`, true, "not configured (optional)");
    continue;
  }
  if (!connection) continue;
  try {
    report(name, await connection.environment(environment, { fresh: true }));
  } catch (error) {
    result(`Trading 212 ${name}`, false, error instanceof Error ? error.message : String(error));
  }
}

const atLeastOne = sample || pair("DEMO").complete || pair("LIVE").complete;
result("Trading environment", atLeastOne, sample ? "sample data (simulated Demo account; Trading 212 keys are ignored)" : atLeastOne ? "ready" : "configure Demo and/or Live credentials, or set TRADEPILOT_SAMPLE_DATA=true to try it first");

if (checks.some((check) => !check.ok)) process.exitCode = 1;
