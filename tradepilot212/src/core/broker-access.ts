// What Trading 212's answers have said about an API key's permissions, kept per account for every client in this
// process: each 2xx says the key is accepted and holds the permission its operation needs (shared/broker-scopes.ts),
// each 403 that the key lacks the permission it names, each 401 that the key is refused. The connection check
// (connection.ts) reports what is known here from the last minutes rather than reading each endpoint again, so a
// check after a dashboard or a history read costs nothing, and a write's permission is known once a write was sent.
// Kept in memory, per process (per isolate on Workers), like the rate-limit windows: a best effort the check fills in.

import { scopeFromRefusal, scopeOfOperation, type BrokerScope } from "../shared/broker-scopes.js";

/** A permission, or "reports", which Trading 212 refuses without naming one, or "key": whether the key is accepted. */
export type AccessSubject = BrokerScope | "reports" | "key";

export interface Access {
  ok: boolean;
  /** When the answer that said so came, ms since the epoch. */
  at: number;
}

const accounts = new Map<string, Map<AccessSubject, Access>>();
/** No more accounts than this are remembered; the oldest go first. */
const MAX_ACCOUNTS = 50;

/** The permission a refused request lacked: the one its 403 names, else the one its operation needs. */
export function refusedScope(operation: string, body: unknown): BrokerScope | null | undefined {
  return scopeFromRefusal(body) ?? scopeOfOperation(operation);
}

/** What one answer of Trading 212 to `operation` (method and path with ids as `{id}`) says of the account's key. */
export function noteAccess(account: string, operation: string, status: number, body: unknown, now = Date.now()): void {
  const notes: Array<[AccessSubject, boolean]> = [];
  if (status === 401) notes.push(["key", false]);
  else if (status === 403) {
    const scope = refusedScope(operation, body);
    notes.push(["key", true]);
    if (scope !== undefined) notes.push([scope ?? "reports", false]);
  } else if (status >= 200 && status < 300) {
    const scope = scopeOfOperation(operation);
    notes.push(["key", true]);
    if (scope !== undefined) notes.push([scope ?? "reports", true]);
  }
  if (!notes.length) return;
  let known = accounts.get(account);
  if (!known) {
    known = new Map();
    accounts.set(account, known);
    if (accounts.size > MAX_ACCOUNTS) accounts.delete(accounts.keys().next().value!);
  }
  for (const [subject, ok] of notes) known.set(subject, { ok, at: now });
}

/** The last answer that said whether the account's key holds `subject`, if any did. */
export function accessOf(account: string, subject: AccessSubject): Access | undefined {
  return accounts.get(account)?.get(subject);
}

/** For tests: forget what every answer said. */
export function resetAccess(): void {
  accounts.clear();
}
