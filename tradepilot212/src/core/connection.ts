// The connection check: for each account with an API key, whether Trading 212 accepts the key and which of its
// permissions work, from one cheap read per read permission (shared/broker-scopes.ts says which), and how much of each
// endpoint's limit is left. It spends as little of Trading 212's limits as it can:
//
// - what an answer of the last minutes said (broker-access.ts: the dashboard's reads, a history read, a pie list) is
//   taken without reading again, unless the check is asked to be fresh;
// - reads go through the services' own caches (the account summary of the last minute, the exchanges of the last ten,
//   the pie list of the last thirty seconds), so a check right after a page costs nothing;
// - an endpoint whose limit is used up is not read (what was known of it, if anything, is given), and a window that
//   allows more than one request never gives its last one to the check. The report list allows one a minute: the
//   client keeps its answer for that minute (trading212-client.ts), so a report request after the check is not kept
//   waiting for it.
//
// A 401 since (broker-access.ts) leaves nothing earlier answers said: the key is refused, and the check reads the
// account again, past every cache, to see whether it works now. A 403 counts as a permission missing only where
// Trading 212 names it (or refuses the reports, which name none); one that names none fails with what to check.
//
// Write permissions are never tested: TradePilot sends no order or pie change to find out. They are known once a write
// was sent (its answer says), and until then reported as untested. Nothing here writes to the broker.

import { BROKER_SCOPES, scopeOfOperation, WRITE_SCOPES, type BrokerScope } from "../shared/broker-scopes.js";
import type { TradingEnvironment } from "../shared/contracts.js";
import type { ConnectionAccess, ConnectionEnvironment, ConnectionReport, ConnectionStatus } from "../shared/connection.js";
import type { PiesRetirement } from "../shared/pies.js";
import type { Access } from "./broker-access.js";
import { credentialStatus, type RuntimeConfig } from "./config.js";
import { asStructuredError } from "./errors.js";
import type { InsightsService } from "./insights-service.js";
import type { PiesService } from "./pies.js";
import { endpointOf } from "./rate-limit.js";
import type { TradingService } from "./trading-service.js";
import { Trading212ApiError, Trading212Client } from "./trading212-client.js";
import { TRADING_ENVIRONMENTS } from "../shared/contracts.js";

export interface ConnectionDeps {
  config: RuntimeConfig;
  trading: TradingService;
  insights: InsightsService;
  pies: PiesService;
  fetcher?: typeof fetch;
}

/** An answer this recent is taken as the check's own, unless it is asked to be fresh. */
export const KNOWN_FOR_MS = 15 * 60_000;
/** The account summary the check takes when one was read in the last minute. */
const SUMMARY_REUSE_MS = 60_000;

type Subject = BrokerScope | "reports";
type Reader = (deps: ConnectionDeps, client: Trading212Client, environment: TradingEnvironment, fresh: boolean) => Promise<unknown>;

/** The read that checks each read permission: the cheapest one, through the services' caches where they have one. */
const PROBES: ReadonlyArray<{ path: string; read: Reader }> = [
  { path: "/equity/account/summary", read: (deps, _client, environment, fresh) => deps.trading.accountSummary(environment, fresh ? 0 : SUMMARY_REUSE_MS) },
  { path: "/equity/positions", read: (_deps, client) => client.getPositions() },
  { path: "/equity/orders", read: (_deps, client) => client.getOrders() },
  { path: "/equity/history/orders?limit=1", read: (_deps, client) => client.getHistoryPage("orders", undefined, undefined, 1) },
  { path: "/equity/history/dividends?limit=1", read: (_deps, client) => client.getHistoryPage("dividends", undefined, undefined, 1) },
  { path: "/equity/history/transactions?limit=1", read: (_deps, client) => client.getHistoryPage("transactions", undefined, undefined, 1) },
  { path: "/equity/history/exports", read: (deps, _client, environment) => deps.insights.listExports(environment) },
  { path: "/equity/metadata/exchanges", read: (deps, _client, environment) => deps.insights.schedules(environment) },
  // Fresh reads the list again even when the pies API was found retired: that answer decides again.
  { path: "/equity/pies", read: (deps, _client, environment, fresh) => deps.pies.reachable(environment, fresh) },
];

/** What each probe checks: the permission its operation needs, or "reports" for the one that names none. */
const subjectOf = (path: string): Subject => scopeOfOperation(endpointOf("GET", path)) ?? "reports";
const ACCOUNT_PATH = PROBES[0]!.path;
const PIES_READ = subjectOf("/equity/pies");
const PIES_WRITE = scopeOfOperation("POST /equity/pies");
const isWrite = (subject: Subject) => (WRITE_SCOPES as readonly string[]).includes(subject);
/** The rows in Trading 212's order of permissions, the report list after the history ones. */
const ORDER: readonly Subject[] = [...BROKER_SCOPES.slice(0, BROKER_SCOPES.indexOf("metadata")), "reports", ...BROKER_SCOPES.slice(BROKER_SCOPES.indexOf("metadata"))];

const iso = (ms: number) => new Date(ms).toISOString();

export class ConnectionCheck {
  constructor(private readonly deps: ConnectionDeps) {}

  /**
   * Every account's connection, the ones without a key included. `read` false reads nothing: only what earlier answers
   * said, for a page that opens without spending requests. `fresh` reads each endpoint again whose limit allows it.
   */
  async report(options: { environment?: TradingEnvironment; read?: boolean; fresh?: boolean } = {}): Promise<ConnectionReport> {
    const environments: TradingEnvironment[] = options.environment ? [options.environment] : [...TRADING_ENVIRONMENTS];
    const checked = [];
    for (const environment of environments) checked.push(await this.environment(environment, options));
    return {
      kind: "connection",
      credentials: credentialStatus(this.deps.config),
      environment: options.environment ?? this.deps.config.defaultTradingEnvironment,
      environments: checked,
      timestamp: new Date().toISOString(),
    };
  }

  /** One account's connection (see `report`). */
  async environment(environment: TradingEnvironment, { read = true, fresh: freshCheck = false }: { read?: boolean; fresh?: boolean } = {}): Promise<ConnectionEnvironment> {
    const started = Date.now();
    const credentials = credentialStatus(this.deps.config);
    const sample = credentials.sample && environment === "demo" ? { sample: true } : {};
    if (!credentials[environment]) return { environment, status: "not_configured", ...sample, missing: [], access: [], checkedAt: iso(started) };
    const client = new Trading212Client(environment, this.deps.config, this.deps.fetcher);
    const retired = await this.deps.pies.retired(environment).catch(() => undefined);
    const rows = new Map<Subject, ConnectionAccess>();

    const budgetOf = (path: string): Pick<ConnectionAccess, "budget"> => {
      const limit = client.limitFor("GET", path);
      return limit ? { budget: { remaining: limit.remaining, ...(limit.limit === undefined ? {} : { limit: limit.limit }), resetAt: iso(limit.resetAt) } } : {};
    };
    // What an earlier answer said: the check read nothing for it.
    const fromKnown = (subject: Subject, known: Access, endpoint?: string): ConnectionAccess => ({
      access: subject, status: known.ok ? "ok" : "missing", ...(endpoint ? { endpoint } : {}), checkedAt: iso(known.at), earlier: true,
      ...(endpoint ? budgetOf(endpoint) : {}),
    });
    const retiredRow = (subject: Subject, endpoint: string, since: PiesRetirement): ConnectionAccess => ({ access: subject, status: "retired", endpoint, checkedAt: since.at, earlier: Date.parse(since.at) < started });
    /** `fresh` reads again what an answer of the last minutes said, through no cache. */
    const probe = async ({ path, read: reader }: (typeof PROBES)[number], fresh = freshCheck): Promise<ConnectionAccess> => {
      const subject = subjectOf(path);
      const endpoint = endpointOf("GET", path);
      // A retirement found before stands, unless a fresh check asks the pie list again.
      if (subject === PIES_READ && retired && !(read && fresh)) return retiredRow(subject, endpoint, retired);
      const known = client.access(subject);
      if (known && (!read || (!fresh && started - known.at < KNOWN_FOR_MS))) return fromKnown(subject, known, endpoint);
      if (!read) return { access: subject, status: "unknown", endpoint, ...budgetOf(path) };
      // Not read when the limit would make it wait, nor when it would take the last request of a wider window.
      const limit = client.limitFor("GET", path);
      if (client.waitBeforeSending("GET", path) > 0 || (limit && (limit.limit ?? 0) > 1 && limit.remaining <= 1)) {
        if (subject === PIES_READ && retired) return retiredRow(subject, endpoint, retired);
        return known ? fromKnown(subject, known, endpoint) : { access: subject, status: "skipped", endpoint, ...budgetOf(path) };
      }
      try {
        await reader(this.deps, client, environment, fresh);
        // The answer the read rests on: its own, or the cached one it gave, which said so when it came.
        const answered = client.access(subject);
        return { access: subject, status: "ok", endpoint, checkedAt: iso(answered?.at ?? Date.now()), ...(answered && answered.at < started ? { earlier: true } : {}), ...budgetOf(path) };
      } catch (error) {
        const problem = asStructuredError(error);
        if (problem.code === "PIES_RETIRED") {
          const since = typeof problem.details?.since === "string" ? problem.details.since : iso(Date.now());
          return { access: subject, status: "retired", endpoint, checkedAt: since, ...(Date.parse(since) < started ? { earlier: true } : {}) };
        }
        // Missing only where Trading 212 named the permission (or refused the reports, which name none); a 403 that names
        // none may be the key's IP restriction, and fails with what to check.
        const status = problem.code === "BROKER_FORBIDDEN" && problem.details && "scope" in problem.details ? "missing" : "failed";
        return { access: subject, status, endpoint, checkedAt: iso(Date.now()), error: problem, ...budgetOf(path) };
      }
    };

    // The account first: a key Trading 212 refuses is refused for every read after it, and a Trading 212 that could not
    // be read (no answer, an error, its limit) would fail them too, so they are not sent. A key an answer refused since
    // (a 401, which forgets what was known before it) is read again through no cache, to see whether it works now.
    const account = await probe(PROBES[0]!, freshCheck || client.access("key")?.ok === false);
    rows.set(account.access, account);
    const refused = account.error?.code === "BROKER_UNAUTHORIZED" || client.access("key")?.ok === false;
    const rest = PROBES.slice(1);
    if (!refused && account.status !== "failed") for (const row of await Promise.all(rest.map((item) => probe(item)))) rows.set(row.access, row);
    else {
      for (const { path } of rest) {
        const subject = subjectOf(path);
        const known = refused ? undefined : client.access(subject);
        rows.set(subject, known ? fromKnown(subject, known, endpointOf("GET", path)) : { access: subject, status: "unknown", endpoint: endpointOf("GET", path) });
      }
    }
    // Write permissions: what a write's answer said, else untested; the pies' are gone with the pies API, as it stands
    // after the pie list's read (which may just have found it retired, or served again on a fresh check).
    const piesGone = await this.deps.pies.retired(environment).catch(() => undefined);
    for (const scope of WRITE_SCOPES) {
      const known = client.access(scope);
      rows.set(scope, scope === PIES_WRITE && piesGone ? { access: scope, status: "retired", checkedAt: piesGone.at, ...(Date.parse(piesGone.at) < started ? { earlier: true } : {}) }
        : known && !refused ? fromKnown(scope, known) : { access: scope, status: "untested" });
    }

    const access = ORDER.map((subject) => rows.get(subject)!).filter(Boolean);
    const reads = access.filter((row) => !isWrite(row.access));
    const missing = access.filter((row) => row.status === "missing" && row.access !== "reports").map((row) => row.access as BrokerScope);
    const status: ConnectionStatus = refused ? "unauthorized"
      : account.status === "failed" ? "unavailable"
        : reads.some((row) => row.status === "missing") ? "missing"
          : reads.every((row) => row.status === "ok" || row.status === "retired") ? "ok"
            : "unchecked";
    const error = refused ? account.error ?? asStructuredError(new Trading212ApiError("Trading 212 refused the API key (401)", 401, null, { environment, operation: endpointOf("GET", ACCOUNT_PATH) }))
      : status === "unavailable" ? account.error : undefined;
    return { environment, status, ...sample, missing, access, ...(error ? { error } : {}), checkedAt: iso(started) };
  }
}
