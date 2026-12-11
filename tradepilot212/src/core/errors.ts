import type { StructuredError, TradePilotErrorCode } from "../shared/contracts.js";
import { ExecutionStatusUnknownError, Trading212ApiError } from "./trading212-client.js";
import { refusedScope } from "./broker-access.js";
import { HISTORY_SCOPES, scopeLabel } from "../shared/broker-scopes.js";

export type ErrorDetails = Record<string, string | number | boolean | null>;

export class TradePilotError extends Error {
  constructor(
    readonly code: TradePilotErrorCode,
    message: string,
    readonly details?: ErrorDetails,
  ) {
    super(message);
    this.name = "TradePilotError";
  }
}

function inferredCode(message: string): TradePilotErrorCode {
  if (/credentials? (?:are |is )?not configured/i.test(message)) return "CREDENTIALS_NOT_CONFIGURED";
  if (/no Trading 212 instrument matched/i.test(message)) return "INSTRUMENT_NOT_FOUND";
  if (/\bambiguous\b/i.test(message)) return "INSTRUMENT_AMBIGUOUS";
  if (/no tradable .* position|no available position/i.test(message)) return "NO_AVAILABLE_POSITION";
  if (/no available cash/i.test(message)) return "NO_AVAILABLE_CASH";
  if (/exceeds available quantity|currently tradable/i.test(message)) return "INSUFFICIENT_SELLABLE_QUANTITY";
  if (/exceeds available cash/i.test(message)) return "INSUFFICIENT_CASH";
  if (/referencePrice is required|reference price is required/i.test(message)) return "REFERENCE_PRICE_REQUIRED";
  if (/MAX_ORDER_NOTIONAL|notional .* exceeds/i.test(message)) return "ORDER_NOTIONAL_LIMIT";
  if (/MAX_ORDER_QUANTITY|maxOpenQuantity/i.test(message)) return "ORDER_QUANTITY_LIMIT";
  if (/extendedHours|extended-hours/i.test(message)) return "UNSUPPORTED_EXTENDED_HOURS";
  if (/confirmation .* invalid or expired|confirmation token is invalid or expired/i.test(message)) return "CONFIRMATION_EXPIRED";
  if (/verification .* missing or expired/i.test(message)) return "VERIFICATION_NOT_FOUND";
  if (/\b429\b|rate limit/i.test(message)) return "BROKER_RATE_LIMITED";
  if (/Trading 212 .* failed/i.test(message)) return "BROKER_REQUEST_FAILED";
  if (/status is unknown|execution status is unknown|write status is unknown/i.test(message)) return "EXECUTION_STATUS_UNKNOWN";
  if (/required|must be|only valid|cannot exceed|too small/i.test(message)) return "INVALID_INPUT";
  return "INTERNAL_ERROR";
}

/** A broker rejection: the wording names the rule when Trading 212 gives one, otherwise it is a failed request. */
function inferredBrokerCode(message: string): TradePilotErrorCode {
  const code = inferredCode(message.replace(/\/equity\/[^\s)]*/g, ""));
  return code === "INTERNAL_ERROR" || code === "INVALID_INPUT" || code === "BROKER_RATE_LIMITED" ? "BROKER_REQUEST_FAILED" : code;
}

export function asStructuredError(error: unknown): StructuredError {
  if (error instanceof TradePilotError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  // Broker errors carry their HTTP status, which says more than any wording in the message.
  if (error instanceof ExecutionStatusUnknownError) return { code: "EXECUTION_STATUS_UNKNOWN", message };
  if (error instanceof Trading212ApiError) {
    if (error.status === 401 || error.status === 403) return refusal(error);
    const code = error.status === 429 ? "BROKER_RATE_LIMITED" : inferredBrokerCode(message);
    // Status 0: no answer came, so there is no status to give.
    return { code, message, ...(error.status ? { details: { status: error.status } } : {}) };
  }
  return { code: inferredCode(message), message };
}

/**
 * A request Trading 212 refused: 401, the key or secret is wrong or revoked; 403, the key lacks the permission Trading
 * 212's answer names (shared/broker-scopes.ts), or the reports' unnamed one. A 403 that names none may as well be the
 * key's IP restriction, so no permission is claimed for it (`details.scope` is left out). Never retried, so the message
 * says what to change in Trading 212.
 */
function refusal(error: Trading212ApiError): StructuredError {
  const environment = error.request?.environment;
  const account = environment ? `${environment.toUpperCase()} ` : "";
  const keys = environment ? ` and set T212_${environment.toUpperCase()}_API_KEY and T212_${environment.toUpperCase()}_API_SECRET to it` : "";
  const where = { status: error.status, ...(environment ? { environment } : {}), ...(error.request ? { endpoint: error.request.operation } : {}) };
  if (error.status === 401) {
    return {
      code: "BROKER_UNAUTHORIZED",
      message: `Trading 212 refused the ${account}API key (401 Bad API key): the key or its secret is wrong, was revoked, or belongs to the other account (Demo and Live have their own keys). Create a new key in Trading 212's API settings${keys}.`,
      details: where,
    };
  }
  const scope = error.request ? refusedScope(error.request.operation, error.responseBody) : undefined;
  const what = error.request ? `${error.request.operation} ` : "the request ";
  return {
    code: "BROKER_FORBIDDEN",
    message: scope
      ? `The ${account}API key does not have the "${scope}" permission (${scopeLabel(scope)}), so Trading 212 refused ${what}(403). Turn on "${scope}" for the key in Trading 212's API key settings, or create a key with it${keys}.`
      : scope === null
        ? `Trading 212 refused ${what}(403 Missing Permissions) and names no permission. Reports hold orders, dividends and transactions: check that the ${account}API key has the history permissions (${HISTORY_SCOPES.join(", ")}) in Trading 212's API key settings.`
        : `Trading 212 refused ${what}(403) without naming a permission. The ${account}API key may lack the permission it needs, or its IP restriction may not include this server's address: check both in Trading 212's API key settings.`,
    details: { ...where, ...(scope === undefined ? {} : { scope }) },
  };
}

export function fail(
  code: TradePilotErrorCode,
  message: string,
  details?: ErrorDetails,
): never {
  throw new TradePilotError(code, message, details);
}
