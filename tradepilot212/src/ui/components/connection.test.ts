import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ConnectionEnvironment } from "../../shared/connection";
import type { PiesPayload } from "../../shared/pies";
import { createTranslator } from "../i18n";
import { formatProblem, pieResultText } from "../lib/messages";
import { PiesView } from "../views/PiesView";
import { accessDetails, ConnectionPanel, connectionHeadline, latestConnection } from "./connection";

const en = createTranslator("en");
const zh = createTranslator("zh-CN");
const now = new Date("2026-12-11T10:00:00.000Z");

const missing: ConnectionEnvironment = {
  environment: "demo", status: "missing", missing: ["history:orders", "history:dividends"], checkedAt: "2026-12-11T09:59:00.000Z",
  access: [
    { access: "account", status: "ok", endpoint: "GET /equity/account/summary", checkedAt: "2026-12-11T09:59:00.000Z", budget: { remaining: 0, limit: 1, resetAt: "2026-12-11T09:59:05.000Z" } },
    { access: "orders:execute", status: "untested" },
    { access: "history:orders", status: "missing", endpoint: "GET /equity/history/orders", checkedAt: "2026-12-11T09:59:00.000Z", error: { code: "BROKER_FORBIDDEN", message: "403", details: { scope: "history:orders" } } },
    { access: "history:dividends", status: "missing", endpoint: "GET /equity/history/dividends" },
    { access: "reports", status: "missing", endpoint: "GET /equity/history/exports" },
    { access: "history:transactions", status: "skipped", endpoint: "GET /equity/history/transactions", budget: { remaining: 0, resetAt: "2026-12-11T10:00:40.000Z" } },
    { access: "pies:read", status: "retired", endpoint: "GET /equity/pies", checkedAt: "2026-12-10T08:00:00.000Z" },
    { access: "pies:write", status: "retired" },
  ],
};

describe("the refusals of Trading 212", () => {
  it("say which permission to turn on, in each language", () => {
    const forbidden = { code: "BROKER_FORBIDDEN" as const, message: "server", details: { status: 403, environment: "demo", scope: "history:dividends" } };
    expect(formatProblem(forbidden, en, "en")).toBe("This API key doesn't have the “history:dividends” permission (Dividend history), so Trading 212 refused the request. Turn it on for the key in Trading 212's API key settings, or create a key with it.");
    expect(formatProblem(forbidden, zh, "zh-CN")).toContain("“history:dividends”权限（分红历史）");
    expect(formatProblem({ ...forbidden, details: { status: 403, scope: null } }, en, "en")).toMatch(/history permissions/);
    expect(formatProblem({ ...forbidden, details: { status: 403 } }, en, "en")).toBe(en("errorBrokerForbiddenOther"));
  });

  it("say a refused key, with the settings to change for the account it names", () => {
    const refused = { code: "BROKER_UNAUTHORIZED" as const, message: "server", details: { status: 401, environment: "live" } };
    expect(formatProblem(refused, en, "en")).toMatch(/refused the API key.* Then set T212_LIVE_API_KEY and T212_LIVE_API_SECRET to it/);
    // Chinese sentences are set without a space between.
    expect(formatProblem(refused, zh, "zh-CN")).toMatch(/新建一个密钥。然后把 T212_LIVE_API_KEY/);
    expect(formatProblem({ ...refused, details: { status: 401 } }, en, "en")).toBe(en("errorBrokerUnauthorized"));
  });

  it("say the pies API is retired, for a pie change too", () => {
    expect(formatProblem({ code: "PIES_RETIRED", message: "server" }, en, "en")).toBe(en("errorPiesRetired"));
    const result = { kind: "pie_change_result" as const, ok: false, status: "rejected" as const, environment: "demo" as const, action: "create" as const, message: "server", error: { code: "PIES_RETIRED" as const, message: "server" } };
    expect(pieResultText(result, zh, "zh-CN")).toBe(zh("errorPiesRetired"));
  });
});

describe("the connection panel", () => {
  it("says first what is missing, in the reader's words", () => {
    expect(connectionHeadline(missing, en, "en")).toBe("This API key lacks: Order history, Dividend history. Turn them on in Trading 212's API key settings. Until then the pages that need them say so, and everything else works.");
    expect(connectionHeadline(missing, zh, "zh-CN")).toContain("订单历史、分红历史");
    expect(connectionHeadline({ ...missing, status: "ok", missing: [], access: [] }, en, "en")).toBe(en("connectionOk"));
    expect(connectionHeadline({ ...missing, status: "not_configured", environment: "live", missing: [], access: [] }, en, "en")).toBe("No API key is set for LIVE.");
    const refused = { ...missing, status: "unauthorized" as const, error: { code: "BROKER_UNAUTHORIZED" as const, message: "x", details: { environment: "demo" } } };
    expect(connectionHeadline(refused, en, "en")).toMatch(/T212_DEMO_API_KEY/);
    expect(connectionHeadline({ ...missing, sample: true, status: "ok", missing: [] }, en, "en")).toMatch(/^Sample account: nothing reaches Trading 212\./);
  });

  it("gives each permission's facts and what to do about it", () => {
    const [account, execute, orders, , reports, transactions, pies] = missing.access;
    expect(accessDetails(account!, en, "en", now)).toEqual({ facts: expect.stringMatching(/^account · Checked .+ · 0 of 1 requests left until .+$/) });
    expect(accessDetails(execute!, en, "en", now)).toEqual({ facts: "orders:execute", hint: "Known at the first order." });
    expect(accessDetails(missing.access[7]!, en, "en", now)).toEqual({ facts: "pies:write" });
    expect(accessDetails(orders!, en, "en", now).hint).toBe("Turn on “history:orders” for this key in Trading 212's API key settings.");
    expect(accessDetails(reports!, en, "en", now)).toEqual({ facts: "", hint: en("accessReportsHint") });
    expect(accessDetails(transactions!, en, "en", now).hint).toMatch(/^Its limit is used up until /);
    // A time of another day carries its day.
    expect(accessDetails(pies!, en, "en", now).facts).toMatch(/Dec/);
  });

  it("shows the newer of the page's state and its own check, for the page's account", () => {
    const later = { ...missing, status: "ok" as const, checkedAt: "2026-12-11T10:01:00.000Z" };
    expect(latestConnection(missing, later)).toBe(later);
    expect(latestConnection(later, missing)).toBe(later);
    expect(latestConnection(missing, { ...later, environment: "live" })).toBe(missing);
    expect(latestConnection(undefined, later)).toBe(later);
  });

  it("lists every permission with its state, and never offers to test a write", () => {
    const html = renderToStaticMarkup(createElement(ConnectionPanel, { connection: missing, locale: "en", t: en, onCheck: async () => undefined }));
    expect(html).toContain("Check again");
    expect(html).toContain("Order history");
    expect(html).toContain(`statusPill ended">Missing`);
    expect(html).toContain(`statusPill auto">Works`);
    expect(html).toContain("Not tested");
    expect(html).toContain(en("connectionWritesNote"));
    const unchecked = renderToStaticMarkup(createElement(ConnectionPanel, { connection: { ...missing, status: "unchecked" }, locale: "zh-CN", t: zh, onCheck: async () => undefined }));
    expect(unchecked).toContain(zh("connectionCheck"));
    // No key: no button and no rows.
    const none = renderToStaticMarkup(createElement(ConnectionPanel, { connection: { ...missing, status: "not_configured", missing: [], access: [] }, locale: "en", t: en, onCheck: async () => undefined }));
    expect(none).not.toContain("<button");
    expect(renderToStaticMarkup(createElement(ConnectionPanel, { locale: "en", t: en }))).toBe("");
  });
});

describe("the pies page once Trading 212 retired the pies API", () => {
  const payload: PiesPayload = {
    kind: "pies", environment: "demo", credentials: { demo: true, live: false }, pies: [], totals: { value: 0, invested: 0, result: 0, cash: 41.2 }, currency: "EUR", notes: [],
    timestamp: "2026-12-11T10:00:00.000Z",
    retired: { at: "2026-12-11T09:00:00.000Z", status: 410, cashInPies: 41.2, holdings: [{ ticker: "VUSA_EQ", quantity: 10, quantityInPies: 8, value: 800 }, { ticker: "AGGH_EQ", quantity: 10, quantityInPies: 2 }] },
  };

  it("says so, and shows the cash and the shares in pies without any pie to change", () => {
    const html = renderToStaticMarkup(createElement(PiesView, { payload, locale: "en", t: en }));
    expect(html).toContain(en("piesRetiredTitle"));
    expect(html).toContain("(HTTP 410)");
    expect(html).toContain(en("piesRetiredCash"));
    expect(html).toContain("€41.20");
    expect(html).toContain("In pies · of 10 · €800.00");
    expect(html).not.toContain(en("piesDeprecated"));
    expect(html).not.toContain("<button");
    const empty = renderToStaticMarkup(createElement(PiesView, { payload: { ...payload, retired: { ...payload.retired!, holdings: [] } }, locale: "zh-CN", t: zh }));
    expect(empty).toContain(zh("piesRetiredNone"));
  });
});
