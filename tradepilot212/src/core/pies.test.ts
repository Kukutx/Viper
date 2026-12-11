import { describe, expect, it, vi } from "vitest";
import type { Instrument } from "../shared/contracts.js";
import type { PieDetail } from "../shared/pies.js";
import { createServices } from "../app/services.js";
import { createConfig } from "./config.js";
import { normaliseShares, pieOverview } from "./pies.js";
import { MemoryStateStore } from "./state-store.js";

const etf = (ticker: string): Instrument => ({ ticker, name: `${ticker} ETF`, shortName: ticker.split("_")[0]!, currencyCode: "EUR", type: "ETF" });
const instruments = [etf("VUSA_EQ"), etf("EIMI_EQ"), etf("AGGH_EQ")];

const detail: PieDetail = {
  instruments: [
    { ticker: "VUSA_EQ", expectedShare: 0.7, currentShare: 0.75, ownedQuantity: 8, result: { priceAvgValue: 750, priceAvgResult: 50 } },
    { ticker: "EIMI_EQ", expectedShare: 0.3, currentShare: 0.25, ownedQuantity: 9, result: { priceAvgValue: 250, priceAvgResult: -10 }, issues: [{ name: "DELISTED", severity: "INFORMATIVE" }] },
  ],
  settings: { id: 7, name: "Core", icon: "Home", goal: 5000, dividendCashAction: "REINVEST", instrumentShares: null },
};

/**
 * How the fake answers: a status for every write, for the pie list or for a pie's detail (the pies API retired), or a
 * status for each pie list read in turn (0 serves it). Changed while a test runs, the fake answers as it says then.
 */
interface BrokerOptions { writeStatus?: number; listStatus?: number; detailStatus?: number; listAnswers?: number[] }

/** Fake Trading 212 pies endpoints; records writes and counts reads to check the cache. */
function broker(options: BrokerOptions = {}) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    const method = init?.method ?? "GET";
    const path = url.pathname.replace("/api/v0", "");
    calls.push({ method, path, ...(init?.body ? { body: JSON.parse(String(init.body)) as unknown } : {}) });
    if (method !== "GET") {
      // A 403 names the permission, as Trading 212's does.
      if (options.writeStatus) return json(options.writeStatus === 403 ? { code: "Forbidden", clarification: "Scope( pies:write ) missing for API key" } : { code: "Forbidden" }, options.writeStatus);
      if (method === "DELETE") return new Response(null, { status: 204 });
      return json({ ...detail, settings: { ...detail.settings, id: path.endsWith("/duplicate") ? 8 : 9, ...(calls.at(-1)!.body as object) } });
    }
    if (path === "/equity/metadata/instruments") return json(instruments);
    if (path === "/equity/account/summary") return json({ id: 1, currency: "EUR", cash: { availableToTrade: 100, inPies: 12.5, reservedForOrders: 0 }, investments: { currentValue: 1500, totalCost: 1400, realizedProfitLoss: 0, unrealizedProfitLoss: 100 }, totalValue: 1612.5 });
    if (path === "/equity/positions") return json(["VUSA_EQ", "EIMI_EQ", "AGGH_EQ"].map((ticker, index) => ({ instrument: { ticker, name: `${ticker} ETF`, currency: "EUR" }, quantity: 10, quantityInPies: [8, 0, 2][index], quantityAvailableForTrading: 10, averagePricePaid: 90, currentPrice: 100, walletImpact: { currency: "EUR", currentValue: 1000, totalCost: 900, unrealizedProfitLoss: 100 } })));
    const turn = path === "/equity/pies" ? options.listAnswers?.shift() : undefined;
    if (turn) return new Response("Gone", { status: turn });
    if (path === "/equity/pies" && options.listStatus) return new Response("Gone", { status: options.listStatus });
    if (path.startsWith("/equity/pies/") && options.detailStatus) return json({ code: "Gone" }, options.detailStatus);
    if (path === "/equity/pies") return json([{ id: 7, cash: 12.5, progress: 0.2, status: "ON_TRACK", result: { priceAvgInvestedValue: 960, priceAvgValue: 1000, priceAvgResult: 40, priceAvgResultCoef: 0.0417 }, dividendDetails: { gained: 6, reinvested: 5, inCash: 1 } }]);
    if (path === "/equity/pies/7") return json(detail);
    if (path.startsWith("/equity/pies/")) return json({ code: "NotFound" }, 404);
    return json([]);
  }) as typeof fetch;
  return { fetcher, calls };
}

function setup(options: BrokerOptions = {}, store = new MemoryStateStore()) {
  const fake = broker(options);
  const config = createConfig({ T212_DEMO_API_KEY: "k", T212_DEMO_API_SECRET: "s", T212_LIVE_API_KEY: "k", T212_LIVE_API_SECRET: "s" });
  return { ...createServices({ config, store, fetcher: fake.fetcher }), calls: fake.calls, options, store };
}
const listReads = (calls: Array<{ path: string }>) => calls.filter((call) => call.path === "/equity/pies").length;

describe("pie shares", () => {
  it("normalises shares to sum to exactly 1", () => {
    const shares = normaliseShares({ A: 1, B: 1, C: 1 });
    expect(Object.values(shares).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 10);
    expect(shares).toEqual({ A: 0.3334, B: 0.3333, C: 0.3333 });
    expect(normaliseShares({ VUSA: 70, EIMI: 30 })).toEqual({ VUSA: 0.7, EIMI: 0.3 });
  });

  it("rejects empty, negative and oversized pies", () => {
    expect(() => normaliseShares({})).toThrow(/1 to 50/);
    expect(() => normaliseShares({ A: -1 })).toThrow(/positive/);
    expect(() => normaliseShares(Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`T${i}`, 1])))).toThrow(/1 to 50/);
  });

  it("derives drift and return from the broker numbers", () => {
    const pie = pieOverview({ id: 7, result: { priceAvgInvestedValue: 960, priceAvgValue: 1000 } }, detail, 7);
    expect(pie.name).toBe("Core");
    expect(pie.result).toBe(40);
    expect(pie.resultPercent).toBe(4.17);
    expect(pie.drift).toBe(0.05);
    expect(pie.instruments?.[1]).toMatchObject({ ticker: "EIMI_EQ", driftShare: -0.05, issues: [{ name: "DELISTED" }] });
  });
});

describe("pies service", () => {
  it("lists pies with totals and caches the rate-limited reads", async () => {
    const { pies, calls } = setup();
    const first = await pies.listPies("demo");
    expect(first.pies[0]).toMatchObject({ id: 7, name: "Core", value: 1000, status: "ON_TRACK", goal: 5000 });
    expect(first.totals).toEqual({ value: 1000, invested: 960, result: 40, cash: 12.5 });
    await pies.listPies("demo");
    expect(calls.filter((call) => call.path === "/equity/pies")).toHaveLength(1);
    expect(calls.filter((call) => call.path === "/equity/pies/7")).toHaveLength(1);
  });

  it("creates a pie only after confirmation, with resolved tickers and normalised shares", async () => {
    const { pies, calls } = setup();
    const preview = await pies.preparePieChange({ environment: "demo", action: "create", name: "Growth", instrumentShares: { VUSA: 60, EIMI: 40 } });
    expect(preview.request).toEqual({ name: "Growth", instrumentShares: { VUSA_EQ: 0.6, EIMI_EQ: 0.4 }, dividendCashAction: "REINVEST" });
    expect(calls.some((call) => call.method === "POST")).toBe(false);
    const result = await pies.executePieChange(preview.token);
    expect(result).toMatchObject({ ok: true, status: "submitted" });
    expect(calls.find((call) => call.method === "POST")).toMatchObject({ path: "/equity/pies", body: { name: "Growth", instrumentShares: { VUSA_EQ: 0.6, EIMI_EQ: 0.4 } } });
    await expect(pies.executePieChange(preview.token)).rejects.toThrow(/invalid or expired/);
  });

  it("keeps unchanged settings on update and lists the slice changes", async () => {
    const { pies, calls } = setup();
    const preview = await pies.preparePieChange({ environment: "demo", action: "update", pieId: 7, instrumentShares: { VUSA: 50, EIMI: 30, AGGH: 20 } });
    expect(preview.request).toMatchObject({ name: "Core", icon: "Home", goal: 5000, dividendCashAction: "REINVEST" });
    expect(preview.changes).toHaveLength(2);
    expect(preview.changes).toEqual(expect.arrayContaining([{ ticker: "VUSA_EQ", from: 0.7, to: 0.5 }, { ticker: "AGGH_EQ", from: 0, to: 0.2 }]));
    await pies.executePieChange(preview.token);
    expect(calls.find((call) => call.method === "POST")?.path).toBe("/equity/pies/7");
  });

  it("needs the second confirmation for Live and leaves the token usable without it", async () => {
    const { pies, calls } = setup();
    const preview = await pies.preparePieChange({ environment: "live", action: "delete", pieId: 7 });
    expect(preview.notices.join(" ")).toMatch(/holds about 1000/);
    await expect(pies.executePieChange(preview.token)).rejects.toThrow(/second confirmation/);
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);
    expect(await pies.executePieChange(preview.token, { liveAcknowledged: true })).toMatchObject({ ok: true });
    expect(calls.find((call) => call.method === "DELETE")?.path).toBe("/equity/pies/7");
  });

  it("duplicates with a new name", async () => {
    const { pies, calls } = setup();
    const preview = await pies.preparePieChange({ environment: "demo", action: "duplicate", pieId: 7, name: "Core copy" });
    const result = await pies.executePieChange(preview.token);
    expect(result.pieId).toBe(8);
    expect(calls.find((call) => call.method === "POST")).toMatchObject({ path: "/equity/pies/7/duplicate", body: { name: "Core copy" } });
  });

  it("explains a missing pies permission", async () => {
    const { pies } = setup({ writeStatus: 403 });
    const preview = await pies.preparePieChange({ environment: "demo", action: "duplicate", pieId: 7 });
    expect(await pies.executePieChange(preview.token)).toMatchObject({ ok: false, status: "rejected", message: expect.stringMatching(/"pies:write" permission/), error: { code: "BROKER_FORBIDDEN", details: { scope: "pies:write" } } });
  });

  it("reports an unknown pie", async () => {
    const { pies } = setup();
    await expect(pies.preparePieChange({ environment: "demo", action: "update", pieId: 99, name: "x" })).rejects.toMatchObject({ code: "PIE_NOT_FOUND" });
  });
});

describe("when Trading 212 retires the pies API", () => {
  it("takes a 410 from the pie list at once, and shows the cash and the shares in pies from the account", async () => {
    const { pies, calls } = setup({ listStatus: 410 });
    const page = await pies.listPies("demo");
    expect(page.retired).toMatchObject({ status: 410, cashInPies: 12.5 });
    // The holdings with shares in pies, the largest first, valued in proportion to the shares in pies.
    expect(page.retired!.holdings).toEqual([
      { ticker: "VUSA_EQ", name: "VUSA_EQ ETF", quantity: 10, quantityInPies: 8, value: 800 },
      { ticker: "AGGH_EQ", name: "AGGH_EQ ETF", quantity: 10, quantityInPies: 2, value: 200 },
    ]);
    expect(page).toMatchObject({ pies: [], totals: { cash: 12.5 }, currency: "EUR" });
    // Not asked again for a day: the next page and the connection check take what was found.
    await pies.listPies("demo");
    await expect(pies.reachable("demo")).rejects.toMatchObject({ code: "PIES_RETIRED" });
    expect(listReads(calls)).toBe(1);
    expect(await pies.retired("demo")).toMatchObject({ status: 410 });
    // The other account still asks.
    expect(await pies.retired("live")).toBeUndefined();
  });

  for (const status of [404, 405]) {
    it(`takes a ${status} from the pie list as retired only when it answers so again three minutes later, with no answer that served it between`, async () => {
      const { pies, calls } = setup({ listStatus: status });
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        // The first is the read's failure, not a retirement.
        await expect(pies.listPies("demo")).rejects.toMatchObject({ status });
        expect(await pies.retired("demo")).toBeUndefined();
        // Again a minute later: too soon to be sure.
        vi.setSystemTime(Date.now() + 60_000);
        await expect(pies.listPies("demo")).rejects.toMatchObject({ status });
        expect(await pies.retired("demo")).toBeUndefined();
        // Three minutes after the first: retired.
        vi.setSystemTime(Date.now() + 2 * 60_000);
        expect((await pies.listPies("demo")).retired).toMatchObject({ status, cashInPies: 12.5 });
        expect(listReads(calls)).toBe(3);

        // An answer that serves it between starts again.
        const other = setup({ listAnswers: [status, 0] });
        await expect(other.pies.listPies("demo")).rejects.toMatchObject({ status });
        vi.setSystemTime(Date.now() + 60_000);
        expect((await other.pies.listPies("demo")).pies).toHaveLength(1);
        other.options.listStatus = status;
        vi.setSystemTime(Date.now() + 5 * 60_000);
        await expect(other.pies.listPies("demo")).rejects.toMatchObject({ status });
        expect(await other.pies.retired("demo")).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });
  }

  it("asks again a day later", async () => {
    const { pies, calls } = setup({ listStatus: 410 });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await pies.listPies("demo");
      vi.setSystemTime(Date.now() + 23 * 3_600_000);
      await pies.listPies("demo");
      expect(listReads(calls)).toBe(1);
      vi.setSystemTime(Date.now() + 2 * 3_600_000);
      await pies.listPies("demo");
      expect(listReads(calls)).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks again at once on a fresh read, and serves the pies when Trading 212 does", async () => {
    const { pies, calls, options } = setup({ listStatus: 410 });
    await pies.listPies("demo");
    options.listStatus = undefined;
    expect((await pies.listPies("demo")).retired).toBeDefined();
    expect(listReads(calls)).toBe(1);
    const page = await pies.listPies("demo", { fresh: true });
    expect(page.retired).toBeUndefined();
    expect(page.pies[0]).toMatchObject({ id: 7, name: "Core" });
    expect(await pies.retired("demo")).toBeUndefined();
    // Retired again, a fresh read that still finds the list gone keeps it retired at once, a 404 included.
    options.listStatus = 410;
    await pies.listPies("demo", { fresh: true });
    options.listStatus = 404;
    expect((await pies.listPies("demo", { fresh: true })).retired).toMatchObject({ status: 404 });
    // A fresh read that gets no answer on the pies keeps the retirement found before.
    options.listStatus = 503;
    await expect(pies.reachable("demo", true)).rejects.toMatchObject({ status: 503 });
    expect(await pies.retired("demo")).toMatchObject({ status: 404 });
  });

  it("never takes a pie's detail answered 404, 405 or 410 as the pies API retired", async () => {
    // A pie deleted between the list read and its detail read.
    const deleted = setup({ detailStatus: 404 });
    const page = await deleted.pies.listPies("demo");
    expect(page.retired).toBeUndefined();
    expect(page.notes.join(" ")).toMatch(/Pie 7: details unavailable \(Pie 7 was not found\)/);
    // The same note with its code and figures, which the widget says in its own language.
    expect(page.noteDetails).toEqual([expect.objectContaining({ code: "detail_unavailable", pieId: 7, error: expect.objectContaining({ code: "PIE_NOT_FOUND" }) })]);
    await expect(deleted.pies.getPie("demo", 7)).rejects.toMatchObject({ code: "PIE_NOT_FOUND" });
    expect(await deleted.pies.retired("demo")).toBeUndefined();
    const missing = setup();
    await expect(missing.pies.getPie("demo", 99)).rejects.toMatchObject({ code: "PIE_NOT_FOUND" });
    expect(await missing.pies.retired("demo")).toBeUndefined();
    // A 410 for a pie the list, read again, still names is that read's failure.
    const detailGone = setup({ detailStatus: 410 });
    await expect(detailGone.pies.getPie("demo", 7)).rejects.toMatchObject({ status: 410 });
    expect(listReads(detailGone.calls)).toBe(2);
    expect(await detailGone.pies.retired("demo")).toBeUndefined();
    // The list read again answers 410 itself: that retires it.
    const listGone = setup({ detailStatus: 410, listAnswers: [0, 410] });
    await expect(listGone.pies.getPie("demo", 7)).rejects.toMatchObject({ code: "PIES_RETIRED", details: { status: 410 } });
  });

  it("refuses every pie change with PIES_RETIRED, sending nothing", async () => {
    const { pies, calls } = setup({ listStatus: 410 });
    await pies.listPies("demo");
    for (const draft of [
      { environment: "demo" as const, action: "create" as const, name: "Growth", instrumentShares: { VUSA: 1 } },
      { environment: "demo" as const, action: "update" as const, pieId: 7, name: "Core" },
      { environment: "demo" as const, action: "duplicate" as const, pieId: 7 },
      { environment: "demo" as const, action: "delete" as const, pieId: 7 },
    ]) await expect(pies.preparePieChange(draft)).rejects.toMatchObject({ code: "PIES_RETIRED" });
    expect(calls.some((call) => call.method !== "GET")).toBe(false);
  });

  for (const status of [404, 405, 410]) {
    it(`reports a pie change answered ${status} as its refusal, never as the pies API retired`, async () => {
      const { pies, calls } = setup({ writeStatus: status });
      const create = await pies.preparePieChange({ environment: "demo", action: "create", name: "Growth", instrumentShares: { VUSA: 1 } });
      expect(await pies.executePieChange(create.token)).toMatchObject({ ok: false, status: "rejected", error: { code: "BROKER_REQUEST_FAILED", details: { status } } });
      expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
      expect(await pies.retired("demo")).toBeUndefined();
      // A change of a pie answered 404: the pie is gone, deleted since the review.
      const update = await pies.preparePieChange({ environment: "demo", action: "update", pieId: 7, name: "Core 2" });
      const result = await pies.executePieChange(update.token);
      if (status === 404) expect(result).toMatchObject({ ok: false, status: "rejected", error: { code: "PIE_NOT_FOUND", details: { pieId: 7 } }, message: expect.stringMatching(/Pie 7 was not found at Trading 212/) });
      else expect(result).toMatchObject({ ok: false, status: "rejected", error: { code: "BROKER_REQUEST_FAILED" } });
      expect(await pies.retired("demo")).toBeUndefined();
    });
  }

  it("keeps the simulated account's retirement apart from a real Demo account's on the same store", async () => {
    const store = new MemoryStateStore();
    const sample = createServices({ config: createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_SAMPLE_PIES_RETIRED: "true" }), store });
    expect((await sample.pies.listPies("demo")).retired).toMatchObject({ status: 410 });
    expect(await sample.pies.retired("demo")).toBeDefined();
    const real = setup({}, store);
    expect(await real.pies.retired("demo")).toBeUndefined();
    expect((await real.pies.listPies("demo")).pies[0]).toMatchObject({ id: 7 });
    // Nor does the sample account's cached pie list show in the real one.
    expect((await store.list("pies-cache:")).map((entry) => entry.key).sort()).toEqual(["pies-cache:demo"]);
  });

  it("keeps the store's marker classified, so a backup leaves it out", async () => {
    const { keyFamily } = await import("./backup.js");
    expect(keyFamily("pies-retired:demo")).toMatchObject({ backup: "exclude" });
  });
});
