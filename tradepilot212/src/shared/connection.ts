// What the connection check (core/connection.ts, the check_connection tool, the Automation page's Connection panel)
// found for each account: whether Trading 212 accepts the API key, which permissions it holds, and how much of each
// endpoint's request limit is left.

import type { BrokerScope } from "./broker-scopes.js";
import type { CredentialStatus, StructuredError, TradingEnvironment } from "./contracts.js";

/**
 * - ok: Trading 212 answered the read (or a write that needs the permission went through).
 * - missing: it answered 403: the key lacks the permission.
 * - untested: a write permission no write has used yet; it is known at the first order or pie change, as TradePilot
 *   never sends one to find out.
 * - unknown: not read yet, and no answer of the last minutes says.
 * - skipped: not read now: the endpoint's limit is used up until `budget.resetAt`, and nothing is known of it.
 * - failed: the read failed for another reason (`error`); the permission is unknown.
 * - retired: Trading 212 no longer serves the endpoint (the pies API).
 */
export type AccessStatus = "ok" | "missing" | "untested" | "unknown" | "skipped" | "failed" | "retired";

export interface ConnectionAccess {
  /** The permission, or "reports": Trading 212's report list, which names none when it refuses. */
  access: BrokerScope | "reports";
  status: AccessStatus;
  /** What is read to check it: method and path, ids as {id}. Absent for a write permission. */
  endpoint?: string;
  /** When the answer this rests on came: now, or a read of the last minutes. */
  checkedAt?: string;
  /** Known from a read made before the check (the dashboard's, a history read), so the check read nothing for it. */
  earlier?: boolean;
  /** Where the endpoint's limit stands, as Trading 212's last answer to it said: requests left until resetAt. */
  budget?: { remaining: number; limit?: number; resetAt: string };
  /** Why the read failed (status failed), or Trading 212's refusal (missing). */
  error?: StructuredError;
}

/**
 * - ok: every read permission works.
 * - missing: the key works but lacks some permissions (`missing`).
 * - unauthorized: Trading 212 refuses the key (401).
 * - unavailable: the account could not be read for another reason.
 * - unchecked: nothing is known yet: run the check.
 * - not_configured: no API key for this account.
 */
export type ConnectionStatus = "ok" | "missing" | "unauthorized" | "unavailable" | "unchecked" | "not_configured";

export interface ConnectionEnvironment {
  environment: TradingEnvironment;
  status: ConnectionStatus;
  /** The simulated sample account, not Trading 212. */
  sample?: boolean;
  /** Read permissions the key lacks. */
  missing: BrokerScope[];
  /** Each permission and the report list, in Trading 212's order. Empty without an API key. */
  access: ConnectionAccess[];
  /** Why the account could not be read (unauthorized, unavailable). */
  error?: StructuredError;
  checkedAt: string;
}

export interface ConnectionReport {
  kind: "connection";
  credentials: CredentialStatus;
  /** The account asked for, or the server's default; the widget shows its panel. */
  environment: TradingEnvironment;
  environments: ConnectionEnvironment[];
  timestamp: string;
}
