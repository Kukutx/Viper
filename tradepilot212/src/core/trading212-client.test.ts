import { afterEach, describe, expect, it, vi } from "vitest";
import { createConfig } from "./config.js";
import { asStructuredError } from "./errors.js";
import { resetLimits } from "./rate-limit.js";
import { ExecutionStatusUnknownError, resetSharedReads, Trading212ApiError, Trading212Client } from "./trading212-client.js";

afterEach(() => { resetLimits(); resetSharedReads(); vi.useRealTimers(); vi.restoreAllMocks(); });

const draft = { environment: "demo" as const, ticker: "AAPL_US_EQ", side: "buy" as const, type: "market" as const, quantity: 1 };
let accounts = 0;
/** A client of its own account, so the limits and kept reads of one test never reach another. */
function client(answer: (path: string, init: RequestInit) => Response | Promise<Response>) {
  const sent: string[] = [];
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api\/v0/, "");
    sent.push(`${init?.method} ${path}`);
    return answer(path, init!);
  }) as typeof fetch;
  const config = createConfig({ T212_DEMO_API_KEY: `client-${++accounts}`, T212_DEMO_API_SECRET: "secret" });
  return { client: new Trading212Client("demo", config, fetcher), sent };
}
/** Runs `read` with the retries' waits passed at once. */
async function settled<T>(read: () => Promise<T>): Promise<T | unknown> {
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
  const result = read().catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(10_000);
  return result;
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const page = (status = 200) => new Response("<!doctype html><title>Trading 212</title>", { status, headers: { "content-type": "text/html" } });

describe("answers that are not Trading 212's", () => {
  it("never reads a page that is not JSON as an empty account, and reads an answer cut off again", async () => {
    const html = client(() => page());
    const error = await settled(() => html.client.getPositions());
    expect(error).toBeInstanceOf(Trading212ApiError);
    expect(asStructuredError(error)).toMatchObject({ code: "BROKER_REQUEST_FAILED", message: expect.stringMatching(/GET \/equity\/positions failed: it answered 200 with something that is not JSON.*T212_DEMO_BASE_URL/) });
    // Tried as often as any read that failed, then refused rather than handed on as no holdings.
    expect(html.sent).toHaveLength(4);

    let answers = 0;
    const cut = client(() => (++answers === 1 ? new Response('[{"ticker":"AAPL_US_EQ","quan', { status: 200 }) : json([{ ticker: "AAPL_US_EQ", quantity: 1 }])));
    expect(await settled(() => cut.client.getOrders())).toEqual([{ ticker: "AAPL_US_EQ", quantity: 1 }]);
    expect(cut.sent).toHaveLength(2);
  });

  it("refuses an answer of the wrong shape rather than reading it as nothing", async () => {
    const shapes = client((path) => (path.startsWith("/equity/history/") ? json({ nextPagePath: null }) : path === "/equity/account/summary" ? json(null) : json({ code: "Unexpected" })));
    for (const read of [() => shapes.client.getPositions(), () => shapes.client.getOrders(), () => shapes.client.getInstruments(), () => shapes.client.getPies(), () => shapes.client.listExports()]) {
      const error = await read().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Trading212ApiError);
      expect((error as Error).message).toMatch(/answered 200 with something that is not a list/);
    }
    // An account of nothing would read as an account worth nothing.
    await expect(shapes.client.getAccountSummary()).rejects.toThrow(/not an account/);
    // A page without its records would read as the end of the history.
    await expect(shapes.client.getHistoryPage("orders")).rejects.toThrow(/not a page of history/);
    // A shape is not a passing fault: each was asked once.
    expect(shapes.sent).toHaveLength(7);
    // What Trading 212 does answer still reads.
    const fine = client((path) => (path === "/equity/positions" ? json([]) : json({ items: [{ order: { id: 1 } }], nextPagePath: "/api/v0/equity/history/orders?cursor=1" })));
    expect(await fine.client.getPositions()).toEqual([]);
    expect(await fine.client.getHistoryPage("orders")).toEqual({ items: [{ order: { id: 1 } }], nextPagePath: "/api/v0/equity/history/orders?cursor=1" });
  });

  it("takes a write answered with something that is not JSON as unknown, and never sends it again", async () => {
    const write = client(() => page());
    const error = await write.client.placeOrder(draft).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ExecutionStatusUnknownError);
    expect(asStructuredError(error).code).toBe("EXECUTION_STATUS_UNKNOWN");
    expect(write.sent).toEqual(["POST /equity/orders/market"]);
    // An error's plain-text body is still its message.
    const refused = client(() => new Response("Bad request", { status: 400 }));
    await expect(refused.client.placeOrder(draft)).rejects.toThrow(/failed \(400\): Bad request/);
  });
});

describe("no answer", () => {
  it("is a failed request to Trading 212, not an internal error, after the read's tries", async () => {
    const refused = client(() => { throw new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) }); });
    const error = await settled(() => refused.client.getAccountSummary());
    expect(error).toBeInstanceOf(Trading212ApiError);
    expect((error as Trading212ApiError).status).toBe(0);
    // No status to give, and the address is not repeated.
    expect(asStructuredError(error)).toEqual({ code: "BROKER_REQUEST_FAILED", message: "Trading 212 GET /equity/account/summary failed: could not connect (ECONNREFUSED), 4 times." });
    expect(refused.sent).toHaveLength(4);

    const slow = client(() => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); });
    expect(asStructuredError(await settled(() => slow.client.getPositions())).message).toMatch(/failed: no answer within 20 seconds, 4 times/);
    // A write without an answer stays unknown, sent once.
    const write = client(() => { throw new TypeError("fetch failed"); });
    await expect(write.client.placeOrder(draft)).rejects.toBeInstanceOf(ExecutionStatusUnknownError);
    expect(write.sent).toHaveLength(1);
  });
});

describe("retries", () => {
  it("try a server error again after a short wait, not at the limit's reset, which only a 429 waits for", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    const reset = String(Math.ceil(Date.now() / 1000) + 50);
    let answers = 0;
    const flaky = client(() => (++answers === 1 ? json({ code: "Unavailable" }, 503, { "x-ratelimit-remaining": "5", "x-ratelimit-reset": reset }) : json([])));
    const read = flaky.client.getExchanges();
    await vi.advanceTimersByTimeAsync(1000);
    expect(flaky.sent).toHaveLength(2);
    expect(await read).toEqual([]);

    // A 429 still waits for the reset its answer gives.
    answers = 0;
    const limited = client(() => (++answers === 1 ? json({ code: "TooManyRequests" }, 429, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.ceil(Date.now() / 1000) + 5) }) : json([])));
    const paced = limited.client.getExchanges();
    await vi.advanceTimersByTimeAsync(1000);
    expect(limited.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await paced).toEqual([]);
    expect(limited.sent).toHaveLength(2);
  });
});
