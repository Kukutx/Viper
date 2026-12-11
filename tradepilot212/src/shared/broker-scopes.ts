// Trading 212 API keys carry permissions ("scopes"), and each operation of the Public API needs one. This is the one
// table of them: the client reads it to name what a refused request lacked, the error mapping and the widget to say
// which permission to turn on, the connection check (core/connection.ts) to know what to read for each, and `pnpm
// doctor` through that check. Its source is Trading 212's OpenAPI document, which names an operation's scope only in
// the text of its 403 answer ("Scope( history:orders ) missing for API key"); the reports' 403 says only "Missing
// Permissions". docs/api/trading212-public-api-v0.json records that text per operation, and api-spec.test.ts holds
// this table to it.

/** Every permission a Trading 212 API key can carry, in the order the connection check lists them. */
export const BROKER_SCOPES = [
  "account",
  "portfolio",
  "orders:read",
  "orders:execute",
  "history:orders",
  "history:dividends",
  "history:transactions",
  "metadata",
  "pies:read",
  "pies:write",
] as const;
export type BrokerScope = (typeof BROKER_SCOPES)[number];

/** What each permission lets a key do, in plain English, for the model's messages (the widget has its own words). */
const SCOPE_LABELS: Record<BrokerScope, string> = {
  account: "the account summary",
  portfolio: "the holdings",
  "orders:read": "open orders",
  "orders:execute": "placing and cancelling orders",
  "history:orders": "the order history",
  "history:dividends": "the dividend history",
  "history:transactions": "deposits, withdrawals and other cash transactions",
  metadata: "instruments and exchange hours",
  "pies:read": "reading pies",
  "pies:write": "creating, changing and deleting pies",
};

export function scopeLabel(scope: BrokerScope): string {
  return SCOPE_LABELS[scope];
}

/** The history permissions, which Performance, Income, History and the tax year need. */
export const HISTORY_SCOPES = ["history:orders", "history:dividends", "history:transactions"] as const satisfies readonly BrokerScope[];

/** Permissions that only a write uses: they cannot be checked without sending one, which TradePilot never does to find out. */
export const WRITE_SCOPES = ["orders:execute", "pies:write"] as const satisfies readonly BrokerScope[];

/** The write that first uses each write permission: until one is sent, whether the key holds it is not known. */
export const FIRST_WRITE: Readonly<Record<(typeof WRITE_SCOPES)[number], "order" | "pie_change">> = { "orders:execute": "order", "pies:write": "pie_change" };

/** The write that first uses a write permission, or undefined for a read permission. */
export function firstWriteOf(scope: string): "order" | "pie_change" | undefined {
  return Object.hasOwn(FIRST_WRITE, scope) ? FIRST_WRITE[scope as keyof typeof FIRST_WRITE] : undefined;
}

/**
 * Each operation, as its method and path under /api/v0 with ids as `{id}` (core/rate-limit.ts's `endpointOf`), and
 * the permission it needs. `null`: Trading 212 refuses it with "Missing Permissions" and names none (the reports).
 */
export const OPERATION_SCOPES: Readonly<Record<string, BrokerScope | null>> = {
  "GET /equity/account/summary": "account",
  "GET /equity/positions": "portfolio",
  "GET /equity/orders": "orders:read",
  "GET /equity/orders/{id}": "orders:read",
  "POST /equity/orders/market": "orders:execute",
  "POST /equity/orders/limit": "orders:execute",
  "POST /equity/orders/stop": "orders:execute",
  "POST /equity/orders/stop_limit": "orders:execute",
  "DELETE /equity/orders/{id}": "orders:execute",
  "GET /equity/history/orders": "history:orders",
  "GET /equity/history/dividends": "history:dividends",
  "GET /equity/history/transactions": "history:transactions",
  "GET /equity/history/exports": null,
  "POST /equity/history/exports": null,
  "GET /equity/metadata/exchanges": "metadata",
  "GET /equity/metadata/instruments": "metadata",
  "GET /equity/pies": "pies:read",
  "GET /equity/pies/{id}": "pies:read",
  "POST /equity/pies": "pies:write",
  "POST /equity/pies/{id}": "pies:write",
  "DELETE /equity/pies/{id}": "pies:write",
  "POST /equity/pies/{id}/duplicate": "pies:write",
};

/** The permission an operation needs: null when Trading 212 names none, undefined for an operation not in the table. */
export function scopeOfOperation(operation: string): BrokerScope | null | undefined {
  return Object.hasOwn(OPERATION_SCOPES, operation) ? OPERATION_SCOPES[operation] : undefined;
}

export function isBrokerScope(value: string): value is BrokerScope {
  return (BROKER_SCOPES as readonly string[]).includes(value);
}

/** The permission a 403's body names ("Scope( history:orders ) missing for API key"), as text or inside JSON. */
export function scopeFromRefusal(body: unknown): BrokerScope | undefined {
  const text = typeof body === "string" ? body : body == null ? "" : JSON.stringify(body);
  const named = /Scope\(\s*([a-z]+(?::[a-z]+)?)\s*\)\s*missing/i.exec(text)?.[1]?.toLowerCase();
  return named && isBrokerScope(named) ? named : undefined;
}

/** Scope names from a list such as TRADEPILOT_SAMPLE_MISSING_SCOPES: "history" stands for the three history scopes. */
export function parseScopeList(raw: string): BrokerScope[] {
  const scopes = new Set<BrokerScope>();
  for (const item of raw.split(/[\s,]+/).map((entry) => entry.trim().toLowerCase()).filter(Boolean)) {
    if (item === "history") for (const scope of HISTORY_SCOPES) scopes.add(scope);
    else if (isBrokerScope(item)) scopes.add(item);
    else throw new Error(`Unknown Trading 212 permission "${item}": use ${BROKER_SCOPES.join(", ")} or history`);
  }
  return BROKER_SCOPES.filter((scope) => scopes.has(scope));
}
