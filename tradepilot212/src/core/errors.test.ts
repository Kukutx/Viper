import { describe, expect, it } from "vitest";
import { asStructuredError, TradePilotError } from "./errors.js";
import { ExecutionStatusUnknownError, Trading212ApiError } from "./trading212-client.js";

describe("structured errors", () => {
  it("preserves explicit error codes and details", () => {
    const result = asStructuredError(new TradePilotError(
      "INSUFFICIENT_CASH",
      "Not enough available cash",
      { requested: 120, available: 80, currency: "EUR" },
    ));

    expect(result).toEqual({
      code: "INSUFFICIENT_CASH",
      message: "Not enough available cash",
      details: { requested: 120, available: 80, currency: "EUR" },
    });
  });

  it("maps legacy broker/service messages to stable codes", () => {
    expect(asStructuredError(new Error("Sell quantity 2 exceeds available quantity 1")).code)
      .toBe("INSUFFICIENT_SELLABLE_QUANTITY");
    expect(asStructuredError(new Error("No Trading 212 instrument matched Example Corp")).code)
      .toBe("INSTRUMENT_NOT_FOUND");
    expect(asStructuredError(new Error("Execution status is unknown; verify before retrying")).code)
      .toBe("EXECUTION_STATUS_UNKNOWN");
  });

  it("classifies broker errors by their HTTP status, not words in the request path", () => {
    expect(asStructuredError(new Trading212ApiError("Trading 212 POST /equity/orders/limit failed (429)", 429, null))).toMatchObject({ code: "BROKER_RATE_LIMITED", details: { status: 429 } });
    expect(asStructuredError(new Trading212ApiError("Trading 212 GET /equity/account/summary failed (401)", 401, null)).code).toBe("BROKER_UNAUTHORIZED");
    expect(asStructuredError(new Trading212ApiError("Trading 212 DELETE /equity/orders/7 failed (400): {\"code\":\"x\"}", 400, null)).code).toBe("BROKER_REQUEST_FAILED");
    expect(asStructuredError(new ExecutionStatusUnknownError("Trading 212 returned 502 after a write.")).code).toBe("EXECUTION_STATUS_UNKNOWN");
  });

  it("says a refused key is wrong or revoked, and names the account's settings", () => {
    const refused = asStructuredError(new Trading212ApiError("Trading 212 GET /equity/positions failed (401): Bad API key", 401, "Bad API key", { environment: "live", operation: "GET /equity/positions" }));
    expect(refused).toMatchObject({ code: "BROKER_UNAUTHORIZED", details: { status: 401, environment: "live", endpoint: "GET /equity/positions" } });
    expect(refused.message).toMatch(/wrong, was revoked/);
    expect(refused.message).toMatch(/T212_LIVE_API_KEY and T212_LIVE_API_SECRET/);
  });

  it("names the missing permission only where Trading 212's answer does, or the reports' unnamed one", () => {
    const named = asStructuredError(new Trading212ApiError("x", 403, "Scope( history:dividends ) missing for API key", { environment: "demo", operation: "GET /equity/history/orders" }));
    expect(named).toMatchObject({ code: "BROKER_FORBIDDEN", details: { status: 403, scope: "history:dividends", environment: "demo", endpoint: "GET /equity/history/orders" } });
    expect(named.message).toMatch(/does not have the "history:dividends" permission \(the dividend history\)/);
    expect(named.message).toMatch(/API key settings/);
    // A JSON body names it too.
    expect(asStructuredError(new Trading212ApiError("x", 403, { code: "Forbidden", clarification: "Scope( pies:write ) missing for API key" }, { environment: "demo", operation: "POST /equity/pies" })).details).toMatchObject({ scope: "pies:write" });
    // No body, or one that names none: no permission is claimed, as the key's IP restriction refuses the same way.
    for (const body of [null, "Forbidden", { code: "Forbidden" }]) {
      const unnamed = asStructuredError(new Trading212ApiError("x", 403, body, { environment: "demo", operation: "GET /equity/orders/{id}" }));
      expect(unnamed).toMatchObject({ code: "BROKER_FORBIDDEN", details: { status: 403, endpoint: "GET /equity/orders/{id}" } });
      expect(unnamed.details).not.toHaveProperty("scope");
      expect(unnamed.message).toMatch(/without naming a permission.*IP restriction/);
    }
    // The reports without "Missing Permissions" are not taken as the reports' permission either.
    expect(asStructuredError(new Trading212ApiError("x", 403, "Forbidden", { environment: "demo", operation: "GET /equity/history/exports" })).details).not.toHaveProperty("scope");
    // The reports name none: the history permissions are what to check.
    const reports = asStructuredError(new Trading212ApiError("x", 403, "Missing Permissions", { environment: "demo", operation: "GET /equity/history/exports" }));
    expect(reports).toMatchObject({ code: "BROKER_FORBIDDEN", details: { scope: null } });
    expect(reports.message).toMatch(/names no permission.*history:orders, history:dividends, history:transactions/);
    // An error made without its request still says what to check.
    expect(asStructuredError(new Trading212ApiError("x", 403, null))).toMatchObject({ code: "BROKER_FORBIDDEN", details: { status: 403 } });
  });
});
