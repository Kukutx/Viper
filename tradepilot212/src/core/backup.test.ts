import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createServices } from "../app/services.js";
import type { AccountAlert, DcaPlan, PriceAlert, TargetAllocation } from "../shared/automation.js";
import { MAX_BACKUP_BYTES, utf8Length, type BackupDocument } from "../shared/backup.js";
import type { JournalEntry } from "../shared/journal.js";
import type { WatchItem } from "../shared/watchlist.js";
import { backupReportText, Backups, KEY_FAMILIES, keyFamily, parseBackup } from "./backup.js";
import { createConfig, type RuntimeEnv } from "./config.js";
import { ResourceChanges, watchingStore } from "./resource-changes.js";
import { MemoryStateStore, type StateStore } from "./state-store.js";

const now = new Date("2026-12-11T12:00:00Z");
const config = createConfig({ T212_DEMO_API_KEY: "k", T212_DEMO_API_SECRET: "s", T212_LIVE_API_KEY: "k", T212_LIVE_API_SECRET: "s" } as RuntimeEnv);

const note = (id: string, environment: "demo" | "live", extra: Partial<JournalEntry> = {}): JournalEntry =>
  ({ id, environment, ticker: "AAPL_US_EQ", thesis: `Why ${id}`, createdAt: "2026-11-01T10:00:00.000Z", ...extra });
const plan = (id: string, environment: "demo" | "live", extra: Partial<DcaPlan> = {}): DcaPlan => ({
  id, environment, label: `Plan ${id}`, legs: [{ ticker: "VUSA_EQ", amount: 100 }], frequency: "monthly", dayOfMonth: 3, hour: 15, timeZone: "UTC",
  autoExecute: false, paused: false, nextRunAt: "2027-01-03T15:00:00.000Z", createdAt: "2026-10-01T10:00:00.000Z", ...extra,
});
const alert = (id: string, environment: "demo" | "live"): PriceAlert => ({ id, environment, ticker: "AAPL_US_EQ", condition: "above", price: 300, createdAt: "2026-11-02T10:00:00.000Z" });
const accountAlert = (id: string, environment: "demo" | "live"): AccountAlert => ({ id, environment, condition: "cash_above", amount: 1000, createdAt: "2026-11-02T10:00:00.000Z" });
const targets = (environment: "demo" | "live", weight = 0.6): TargetAllocation => ({ environment, targets: [{ ticker: "VUSA_EQ", weight }], cashWeight: 0.1, driftThreshold: 0.05, updatedAt: "2026-11-03T10:00:00.000Z" });
const watch = (environment: "demo" | "live", ticker: string): WatchItem => ({ environment, ticker, addedAt: "2026-11-04T10:00:00.000Z" });
const point = (date: string, totalValue: number, at = `${date}T21:00:00.000Z`) => ({ date, totalValue, at, account: 7 });

/** A store with both accounts' data and everything a backup must leave behind. */
async function filled(): Promise<MemoryStateStore> {
  const store = new MemoryStateStore();
  const put = (key: string, value: unknown, expiresAt?: number) => store.put(key, value, expiresAt);
  await put("journal:jrn_demo1", note("jrn_demo1", "demo", { orderId: "81234" }));
  await put("journal:jrn_live1", note("jrn_live1", "live"));
  await put("targets:demo", targets("demo"));
  await put("goal:demo", { environment: "demo", target: 50_000, by: "2035-12-31", monthly: 200, expectedReturn: 0.06, volatility: 0.15, inflation: 0.02, milestone: 25, createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" });
  await put("watch:demo:AAPL_US_EQ", watch("demo", "AAPL_US_EQ"));
  await put("watch:live:MSFT_US_EQ", watch("live", "MSFT_US_EQ"));
  await put("plan:dca_demo1", plan("dca_demo1", "demo", { autoExecute: true }));
  // A plan saved before 2.79: a UTC hour.
  const { hour: _hour, timeZone: _zone, ...legacy } = plan("dca_old", "demo");
  await put("plan:dca_old", { ...legacy, hourUtc: 9 });
  await put("plan:dca_live1", plan("dca_live1", "live"));
  await put("alert:alt_demo1", alert("alt_demo1", "demo"));
  await put("account-alert:aal_demo1", accountAlert("aal_demo1", "demo"));
  await put("listing-watch:demo", { environment: "demo", types: ["ETF"], currencies: [], createdAt: "2026-11-05T10:00:00.000Z" });
  await put("value-history:demo:2026-11", [point("2026-11-30", 10_000)], now.getTime() + 1e10);
  await put("value-history:demo:2026-12", [point("2026-12-01", 10_100), point("2026-12-02", 10_200)], now.getTime() + 1e10);
  await put("value-history:live:2026-12", [point("2026-12-01", 99_000)], now.getTime() + 1e10);
  // Secrets, locks, counters and caches.
  await put("client:abc", { client_id: "abc", client_secret: "SECRET-CLIENT" });
  await put("refresh:abc", "SECRET-REFRESH-JTI");
  await put("code:xyz", { code: "SECRET-CODE" });
  await put("confirm:SECRET-TOKEN", { environment: "demo" });
  await put("send-lock:demo", 1);
  await put("activity:1:a", { environment: "demo", type: "order_submitted" });
  await put("link:lnk1", { id: "lnk1", environment: "demo" });
  await put("usage:demo:2026-12-11", { orders: 3, notional: 100 });
  await put("ledger:demo:acct:orders:meta", { pages: 1 });
  await put("listing-seen:demo", ["RECENT"]);
  await put("goal-milestone:demo", { mark: 25 });
  return store;
}

const snapshot = async (store: StateStore) => JSON.stringify((await store.list("")).sort((a, b) => a.key.localeCompare(b.key)));

describe("key families", () => {
  it("names every key family the code writes, and only those", () => {
    // Store keys are written as a literal family name with a colon: `plan:${id}`, "alert:", `ledger:${…}`.
    const root = path.resolve(import.meta.dirname, "..");
    const files = ["core", "app", "adapters/node", "adapters/stdio", "adapters/mcp", "adapters/cloudflare"]
      .flatMap((dir) => fs.readdirSync(path.join(root, dir)).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts")).map((name) => path.join(root, dir, name)));
    // Literals of the same shape that are not store keys: URL schemes, module specifiers, OAuth scopes, ledger record
    // ids and the salt of the ledger's account name, UK matching's instrument keys, a comment's example, the quote
    // provider's in-memory FX cache and the estimated series' name inside a value-history key.
    const NOT_KEYS = new Set(["http:", "https:", "node:", "cloudflare:", "trade:", "o:", "r:", "j:", "tradepilot-ledger:", "isin:", "ticker:", "kind:", "fx:", "estimated:"]);
    const found = new Set<string>();
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const match of text.matchAll(/[`"']([a-z][a-z0-9-]*:)(?=\$\{|[`"']|[a-z]+[`"'])/g)) if (!NOT_KEYS.has(match[1]!)) found.add(match[1]!);
    }
    const named = new Set(KEY_FAMILIES.map((family) => family.prefix));
    expect([...found].filter((prefix) => !named.has(prefix)).sort(), "key families written but not classified in KEY_FAMILIES").toEqual([]);
    expect([...named].filter((prefix) => !found.has(prefix)).sort(), "KEY_FAMILIES names a family the code no longer writes").toEqual([]);
    expect(KEY_FAMILIES.length).toBe(named.size);
    for (const family of KEY_FAMILIES) expect(family.backup === "include", family.prefix).toBe(family.kind !== undefined);
  });

  it("classifies every key the app writes on the sample account, a scheduler tick and the tools included", async () => {
    const store = new MemoryStateStore();
    const sample = createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_ALLOW_WRITES: "true" } as RuntimeEnv);
    const services = createServices({ config: sample, store });
    await services.journal.add({ environment: "demo", instrument: "AAPL", thesis: "Steady" });
    await services.watchlist.add("demo", "MSFT");
    await services.goals.set({ environment: "demo", target: 50_000, by: "2035-12-31", value: 10_000 });
    await services.automation.createPlan({ environment: "demo", label: "Monthly", legs: [{ ticker: "AAPL_US_EQ", amount: 10 }], frequency: "monthly", dayOfMonth: 3 });
    await services.alerts.create({ environment: "demo", instrument: "AAPL", condition: "above", price: 999 });
    await services.listings.set({ environment: "demo" });
    await services.runScheduled();
    const keys = (await store.list("")).map((entry) => entry.key);
    expect(keys.length).toBeGreaterThan(8);
    expect(keys.filter((key) => !keyFamily(key))).toEqual([]);
    // What the tick and the tools wrote comes back out, and nothing secret.
    const exported = await services.backups.export("demo");
    expect(exported.counts).toMatchObject({ journal: 1, watchlist: 1, goal: 1, plans: 1, priceAlerts: 1, listingAlert: 1 });
    expect(exported.counts.valueHistory).toBeGreaterThan(0);
    expect(exported.backup.sampleData).toBe(true);
    expect(exported.leftOut).toBeUndefined();
  }, 30_000);
});

describe("export", () => {
  it("writes one account's own data, in today's shape, and nothing secret", async () => {
    const store = await filled();
    const result = await new Backups({ config, store }).export("demo", now);
    expect(result).toMatchObject({ kind: "backup_export", environment: "demo", fileName: "tradepilot212-backup-demo-2026-12-11.json" });
    expect(result.backup).toMatchObject({ format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), environment: "demo", app: { name: "TradePilot 212" } });
    expect(result.counts).toEqual({ journal: 1, targets: 1, goal: 1, watchlist: 1, plans: 2, priceAlerts: 1, accountAlerts: 1, listingAlert: 1, valueHistory: 3 });
    const text = JSON.stringify(result.backup);
    for (const secret of ["SECRET", "client_secret", "send-lock", "order_submitted", "lnk1", "RECENT", "jrn_live1", "dca_live1", "MSFT_US_EQ", "99000"]) expect(text).not.toContain(secret);
    // The legacy plan in today's shape; the goal without its milestone (measured again).
    expect(result.backup.data.plans).toContainEqual(expect.objectContaining({ id: "dca_old", hour: 9, timeZone: "UTC" }));
    expect(JSON.stringify(result.backup.data.goal)).not.toContain("milestone");
    // What it exports passes a restore's checks.
    expect(parseBackup(JSON.stringify(result.backup)).data.journal).toHaveLength(1);
  });

  it("leaves out a stored entry that would not pass a restore, and says how many", async () => {
    const store = new MemoryStateStore();
    await store.put("journal:jrn_bad", { id: "jrn_bad", environment: "demo", ticker: "AAPL_US_EQ", createdAt: "2026-11-01T10:00:00.000Z" });
    await store.put("journal:jrn_ok", note("jrn_ok", "demo"));
    const result = await new Backups({ config, store }).export("demo", now);
    expect(result.counts.journal).toBe(1);
    expect(result.leftOut).toBe(1);
  });
});

describe("restore", () => {
  async function backupOf(store: StateStore, environment: "demo" | "live" = "demo"): Promise<BackupDocument> {
    return (await new Backups({ config, store }).export(environment, now)).backup;
  }

  it("counts what it would add, replace, leave or remove, and writes nothing on a dry run", async () => {
    const source = await filled();
    const backup = await backupOf(source);
    const target = new MemoryStateStore();
    await target.put("journal:jrn_demo1", note("jrn_demo1", "demo", { orderId: "81234", thesis: "Changed since" }));
    await target.put("watch:demo:AAPL_US_EQ", watch("demo", "AAPL_US_EQ"));
    await target.put("watch:demo:TSLA_US_EQ", watch("demo", "TSLA_US_EQ"));
    await target.put("value-history:demo:2026-12", [point("2026-12-01", 10_150, "2026-12-01T22:00:00.000Z"), point("2026-12-03", 10_300)]);
    const before = await snapshot(target);
    const backups = new Backups({ config, store: target });
    const merge = await backups.preview(JSON.stringify(backup), { now });
    expect(merge).toMatchObject({ kind: "backup_preview", environment: "demo", mode: "merge", applied: false, crossEnvironment: false });
    const rows = Object.fromEntries(merge.kinds.map(({ name, ...row }) => [name, row]));
    expect(rows.journal).toEqual({ inBackup: 1, added: 0, overwritten: 1, unchanged: 0, skipped: 0, removed: 0 });
    expect(rows.watchlist).toEqual({ inBackup: 1, added: 0, overwritten: 0, unchanged: 1, skipped: 0, removed: 0 });
    expect(rows.plans).toMatchObject({ inBackup: 2, added: 2 });
    // 2026-12-01: this server's reading is later and stays; 11-30 and 12-02 are new.
    expect(rows.valueHistory).toEqual({ inBackup: 3, added: 2, overwritten: 0, unchanged: 0, skipped: 1, removed: 0 });
    const replace = await backups.preview(backup, { now, mode: "replace" });
    expect(replace.kinds.find((row) => row.name === "watchlist")).toMatchObject({ unchanged: 1, removed: 1 });
    expect(replace.notes).toContainEqual({ code: "days_kept", kind: "valueHistory", count: 1 });
    expect(await snapshot(target)).toBe(before);
    expect(backupReportText(merge)).toMatch(/^Dry run, nothing written/);
  });

  it("merges by default, and a replace removes what the backup leaves out of that account only", async () => {
    const backup = await backupOf(await filled());
    const target = new MemoryStateStore();
    await target.put("watch:demo:TSLA_US_EQ", watch("demo", "TSLA_US_EQ"));
    await target.put("watch:live:TSLA_US_EQ", watch("live", "TSLA_US_EQ"));
    await target.put("journal:jrn_other", note("jrn_other", "demo"));
    await target.put("value-history:demo:2026-10", [point("2026-10-15", 9_000)]);
    const backups = new Backups({ config, store: target });
    const merged = await backups.restore(backup, { now });
    expect(merged).toMatchObject({ kind: "backup_import", applied: true });
    expect((await target.list("watch:demo:")).map((entry) => entry.key).sort()).toEqual(["watch:demo:AAPL_US_EQ", "watch:demo:TSLA_US_EQ"]);
    expect(await target.get("journal:jrn_other")).toBeDefined();
    // Restoring the same backup again changes nothing.
    const again = await backups.preview(backup, { now });
    expect(again.kinds.every((row) => row.added === 0 && row.overwritten === 0 && row.removed === 0)).toBe(true);

    const replaced = await backups.restore(backup, { now, mode: "replace" });
    expect(replaced.kinds.find((row) => row.name === "watchlist")).toMatchObject({ removed: 1 });
    expect((await target.list("watch:")).map((entry) => entry.key).sort()).toEqual(["watch:demo:AAPL_US_EQ", "watch:live:TSLA_US_EQ"]);
    expect(await target.get("journal:jrn_other")).toBeUndefined();
    // A recorded day is never removed, a replace included.
    expect(await target.get("value-history:demo:2026-10")).toEqual([point("2026-10-15", 9_000)]);
  });

  it("restores plans without unattended runs, settled, and due from now", async () => {
    const store = new MemoryStateStore();
    const document: BackupDocument = {
      format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), app: { name: "TradePilot 212", version: "2.0.0" }, environment: "live",
      data: {
        // Hand-edited to run unattended on Live, and mid-run with a passed due date.
        plans: [plan("dca_live", "live", { autoExecute: true, nextRunAt: "2026-11-03T15:00:00.000Z", inFlightDueAt: "2026-11-03T15:00:00.000Z", inFlightSince: "2026-11-03T15:00:01.000Z" })],
      },
    };
    const report = await new Backups({ config, store }).restore(JSON.stringify(document), { now });
    const restored = await store.get<DcaPlan>("plan:dca_live");
    expect(restored).toMatchObject({ environment: "live", autoExecute: false, nextRunAt: "2027-01-03T15:00:00.000Z" });
    expect(restored).not.toHaveProperty("inFlightDueAt");
    expect(report.notes).toEqual(expect.arrayContaining([{ code: "auto_execute_off", kind: "plans", count: 1 }, { code: "plans_rescheduled", kind: "plans", count: 1 }]));

    // Demo plans come back waiting too; turning it on again is the user's.
    const demo = await backupOf(await filled());
    const target = new MemoryStateStore();
    await new Backups({ config, store: target }).restore(demo, { now });
    expect((await target.list<DcaPlan>("plan:")).map((entry) => entry.value.autoExecute)).toEqual([false, false]);

    // Without order tools, plans are left as they are.
    const without = await new Backups({ config, store: new MemoryStateStore() }).preview(demo, { now, allowPlans: false });
    expect(without.kinds.find((row) => row.name === "plans")).toMatchObject({ inBackup: 2, added: 0, skipped: 2 });
    expect(without.notes).toContainEqual({ code: "plans_need_order_tools", kind: "plans", count: 1 });
  });

  it("merges the account value by day, keeping the later reading of a day both sides have", async () => {
    const store = new MemoryStateStore();
    await store.put("value-history:demo:2026-12", [point("2026-12-01", 100, "2026-12-01T20:00:00.000Z"), point("2026-12-02", 200, "2026-12-02T23:00:00.000Z")]);
    const document: BackupDocument = {
      format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), app: { name: "TradePilot 212", version: "2.101.0" }, environment: "demo",
      data: { valueHistory: [point("2026-12-01", 110, "2026-12-01T22:00:00.000Z"), point("2026-12-02", 190, "2026-12-02T21:00:00.000Z"), point("2026-11-28", 90), point("2019-01-02", 50)] },
    };
    const report = await new Backups({ config, store }).restore(document, { now });
    expect(report.kinds.find((row) => row.name === "valueHistory")).toMatchObject({ inBackup: 4, added: 1, overwritten: 1, skipped: 2 });
    expect(report.notes).toContainEqual({ code: "old_days", kind: "valueHistory", count: 1 });
    expect(report.notes).toContainEqual({ code: "newer_days", kind: "valueHistory", count: 1 });
    expect(await store.get("value-history:demo:2026-12")).toEqual([point("2026-12-01", 110, "2026-12-01T22:00:00.000Z"), point("2026-12-02", 200, "2026-12-02T23:00:00.000Z")]);
    expect(await store.get("value-history:demo:2026-11")).toEqual([point("2026-11-28", 90)]);
    expect(await store.get("value-history:demo:2019-01")).toBeUndefined();
  });

  it("restores into the other account only when asked, leaving the first account's entries alone", async () => {
    const store = await filled();
    const backup = await backupOf(store, "demo");
    const backups = new Backups({ config, store });
    await expect(backups.restore(backup, { environment: "live", now })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const preview = await backups.preview(backup, { environment: "live", now });
    expect(preview.crossEnvironment).toBe(true);
    expect(backupReportText(preview)).toContain("allowOtherEnvironment");
    const before = (await store.list("")).filter((entry) => (entry.value as { environment?: string })?.environment === "demo" || entry.key.includes(":demo"));
    const report = await backups.restore(backup, { environment: "live", allowOtherEnvironment: true, now });
    expect(report.notes).toEqual(expect.arrayContaining([{ code: "other_environment", count: 1 }, { code: "new_ids", kind: "journal", count: 1 }, { code: "order_links_dropped", kind: "journal", count: 1 }]));
    // Every Demo entry is as it was.
    for (const entry of before) expect(await store.get(entry.key), entry.key).toEqual(entry.value);
    const copy = await store.get<JournalEntry>("journal:jrn_demo1-live");
    expect(copy).toMatchObject({ environment: "live", thesis: "Why jrn_demo1" });
    expect(copy).not.toHaveProperty("orderId");
    expect(await store.get("targets:live")).toMatchObject({ environment: "live" });
    // The account value is the Demo account's record: it is never moved into Live, whose own day stays alone.
    expect(report.kinds.find((row) => row.name === "valueHistory")).toMatchObject({ inBackup: 3, added: 0, overwritten: 0, skipped: 3 });
    expect(report.notes).toContainEqual({ code: "days_other_environment", kind: "valueHistory", count: 1 });
    expect(backupReportText(report)).toContain("a day is never moved between accounts");
    expect(await store.get("value-history:live:2026-11")).toBeUndefined();
    expect(await store.get("value-history:live:2026-12")).toEqual([point("2026-12-01", 99_000)]);
    // Again: the same new ids, so nothing is added twice.
    const again = await backups.preview(backup, { environment: "live", now });
    expect(again.kinds.find((row) => row.name === "journal")).toMatchObject({ added: 0, unchanged: 1 });
  });

  it("never lets a day read from another Trading 212 account replace or hide this record's days", async () => {
    const store = new MemoryStateStore();
    // This server records account 7; one old day is of account 5 (the key was changed since).
    await store.put("value-history:demo:2026-12", [point("2026-12-01", 100, "2026-12-01T20:00:00.000Z")]);
    await store.put("value-history:demo:2026-11", [{ ...point("2026-11-30", 50), account: 5 }]);
    const other = (date: string, totalValue: number, at?: string) => ({ ...point(date, totalValue, at), account: 8 });
    const document: BackupDocument = {
      format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), app: { name: "TradePilot 212", version: "2.102.0" }, environment: "demo",
      // Another server's Demo account (8): a later reading of a shared day, and a newer day this server has not recorded.
      data: { valueHistory: [other("2026-12-01", 999, "2026-12-01T23:00:00.000Z"), other("2026-12-05", 999)] },
    };
    const backups = new Backups({ config, store });
    const report = await backups.restore(document, { now, mode: "replace" });
    expect(report.kinds.find((row) => row.name === "valueHistory")).toMatchObject({ inBackup: 2, added: 0, overwritten: 0, skipped: 2 });
    expect(report.notes).toContainEqual({ code: "other_account_days", kind: "valueHistory", count: 2 });
    expect(await store.get("value-history:demo:2026-12")).toEqual([point("2026-12-01", 100, "2026-12-01T20:00:00.000Z")]);
    // A later reading of account 7 does not take the place of the day account 5 recorded either.
    const mine: BackupDocument = { ...document, data: { valueHistory: [point("2026-11-30", 60, "2026-11-30T23:00:00.000Z"), point("2026-12-02", 120)] } };
    const merged = await backups.restore(mine, { now });
    expect(merged.kinds.find((row) => row.name === "valueHistory")).toMatchObject({ added: 1, overwritten: 0, skipped: 1 });
    expect(await store.get("value-history:demo:2026-11")).toEqual([{ ...point("2026-11-30", 50), account: 5 }]);
    expect(await store.get("value-history:demo:2026-12")).toEqual([point("2026-12-01", 100, "2026-12-01T20:00:00.000Z"), point("2026-12-02", 120)]);
    // Onto a server with no record yet, another server's days all come in.
    const fresh = new MemoryStateStore();
    expect((await new Backups({ config, store: fresh }).restore(document, { now })).kinds.find((row) => row.name === "valueHistory")).toMatchObject({ added: 2 });
  });

  it("keeps the simulated account's days and a real account's apart", async () => {
    const sample = createConfig({ TRADEPILOT_SAMPLE_DATA: "true" } as RuntimeEnv);
    const source = new MemoryStateStore();
    await source.put("value-history:sample:2026-12", [{ ...point("2026-12-01", 5), account: 21_200_000 }]);
    const backup = (await new Backups({ config: sample, store: source }).export("demo", now)).backup;
    expect(backup).toMatchObject({ sampleData: true, data: { valueHistory: [expect.objectContaining({ totalValue: 5 })] } });
    // Into a real Demo account: its record is not the simulated one's.
    const real = new MemoryStateStore();
    const report = await new Backups({ config, store: real }).restore(backup, { now });
    expect(report.notes).toContainEqual({ code: "days_other_environment", kind: "valueHistory", count: 1 });
    expect(await real.list("value-history:")).toEqual([]);
    // Back into the simulated account it comes in.
    const again = new MemoryStateStore();
    expect((await new Backups({ config: sample, store: again }).restore(backup, { now })).kinds.find((row) => row.name === "valueHistory")).toMatchObject({ added: 1 });
  });

  it("keeps every entry a replace's backup holds when the other account holds part of a server-wide cap", async () => {
    const store = new MemoryStateStore();
    for (let index = 0; index < 10; index += 1) await store.put(`alert:alt_live${index}`, alert(`alt_live${index}`, "live"));
    const mine = Array.from({ length: 40 }, (_, index) => alert(`alt_demo${index}`, "demo"));
    for (const item of mine) await store.put(`alert:${item.id}`, item);
    const document: BackupDocument = {
      format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), app: { name: "TradePilot 212", version: "2.102.0" }, environment: "demo",
      // Five new alerts first, then the 40 the account has: 45 do not fit beside Live's 10.
      data: { priceAlerts: [...Array.from({ length: 5 }, (_, index) => alert(`alt_new${index}`, "demo")), ...mine] },
    };
    const report = await new Backups({ config, store }).restore(document, { now, mode: "replace" });
    expect(report.kinds.find((row) => row.name === "priceAlerts")).toMatchObject({ inBackup: 45, added: 0, unchanged: 40, skipped: 5, removed: 0 });
    expect(report.notes).toContainEqual({ code: "over_limit", kind: "priceAlerts", count: 5 });
    expect((await store.list("alert:")).length).toBe(50);
    for (const item of mine) expect(await store.get(`alert:${item.id}`)).toBeDefined();
  });

  it("gives an entry whose id and derived id are both in use a new id of 64 characters at most", async () => {
    const long = "A".repeat(64);
    const store = new MemoryStateStore();
    await store.put(`alert:${long}`, alert(long, "live"));
    await store.put(`alert:${long.slice(0, 56)}-demo`, alert(`${long.slice(0, 56)}-demo`, "live"));
    const document: BackupDocument = {
      format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), app: { name: "TradePilot 212", version: "2.102.0" }, environment: "demo",
      data: { priceAlerts: [alert(long, "demo")] },
    };
    await new Backups({ config, store }).restore(document, { now });
    const restored = (await store.list<PriceAlert>("alert:")).map((entry) => entry.value).filter((item) => item.environment === "demo");
    expect(restored).toHaveLength(1);
    expect(restored[0]!.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    // What it restored passes a restore's checks again.
    expect(() => parseBackup({ ...document, data: { priceAlerts: restored } })).not.toThrow();
  });

  it("keeps to the store's limits and to one note per order", async () => {
    const store = new MemoryStateStore();
    for (let index = 0; index < 49; index += 1) await store.put(`watch:demo:T${index}`, watch("demo", `T${index}`));
    await store.put("journal:jrn_mine", note("jrn_mine", "demo", { orderId: "81234" }));
    const document: BackupDocument = {
      format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), app: { name: "TradePilot 212", version: "2.101.0" }, environment: "demo",
      data: { watchlist: [watch("demo", "NEW1"), watch("demo", "NEW2")], journal: [note("jrn_theirs", "demo", { orderId: "81234" })] },
    };
    const report = await new Backups({ config, store }).preview(document, { now });
    expect(report.kinds.find((row) => row.name === "watchlist")).toMatchObject({ added: 1, skipped: 1 });
    expect(report.kinds.find((row) => row.name === "journal")).toMatchObject({ added: 0, skipped: 1 });
    expect(report.notes).toEqual(expect.arrayContaining([{ code: "over_limit", kind: "watchlist", count: 1 }, { code: "order_has_note", kind: "journal", count: 1 }, { code: "kinds_missing", count: 7 }]));
  });

  it("round-trips: a restored backup exports the same", async () => {
    const backup = await backupOf(await filled());
    const target = new MemoryStateStore();
    await new Backups({ config, store: target }).restore(backup, { now });
    const again = await backupOf(target);
    // Plans come back without unattended runs; everything else is as it was.
    const plans = (backup.data.plans as DcaPlan[]).map((item) => ({ ...item, autoExecute: false }));
    expect(again.data).toEqual({ ...backup.data, plans });
  });

  it("writes in one batch, which the resources' subscribers hear about", async () => {
    const changes = new ResourceChanges();
    const heard: string[] = [];
    changes.on((uri) => heard.push(uri));
    const inner = new MemoryStateStore();
    let batches = 0;
    const original = inner.batch.bind(inner);
    inner.batch = async (writes) => { batches += 1; return original(writes); };
    const store = watchingStore(inner, changes);
    await new Backups({ config, store }).restore(await backupOf(await filled()), { now });
    expect(batches).toBe(1);
    expect(heard).toEqual(expect.arrayContaining(["tradepilot://demo/journal", "tradepilot://demo/targets", "tradepilot://demo/goal", "tradepilot://demo/watchlist"]));
  });
});

describe("the backup's checks", () => {
  const base = { format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), app: { name: "TradePilot 212", version: "2.101.0" }, environment: "demo", data: {} };
  const reason = (content: unknown) => { try { parseBackup(content); return "ok"; } catch (error) { return (error as { code: string; details?: { reason?: string } }).code + ":" + (error as { details?: { reason?: string } }).details?.reason; } };

  it("refuses what is not a backup, a schema version it does not know and an entry that does not pass", () => {
    expect(reason("{")).toBe("BACKUP_INVALID:not_json");
    expect(reason(JSON.stringify({ hello: 1 }))).toBe("BACKUP_INVALID:not_backup");
    expect(reason({ ...base, schemaVersion: 2 })).toBe("BACKUP_INVALID:schema_version");
    expect(() => parseBackup({ ...base, schemaVersion: 2 })).toThrow(/schema version 2, from a newer TradePilot/);
    expect(reason({ ...base, schemaVersion: "1" })).toBe("BACKUP_INVALID:schema_version");
    expect(reason({ ...base, data: { plans: [plan("dca_x", "demo", { hour: 25 })] } })).toBe("BACKUP_INVALID:invalid");
    expect(() => parseBackup({ ...base, data: { plans: [plan("dca_x", "demo", { hour: 25 })] } })).toThrow(/data\.plans\.0\.hour/);
    expect(reason({ ...base, data: { journal: [note("jrn_x", "live")] } })).toBe("BACKUP_INVALID:invalid");
    expect(reason({ ...base, data: { journal: [note("bad:id", "demo")] } })).toBe("BACKUP_INVALID:invalid");
    expect(reason({ ...base, data: { watchlist: Array.from({ length: 51 }, (_, index) => watch("demo", `T${index}`)) } })).toBe("BACKUP_INVALID:invalid");
    // A schema version that is not a whole number is not said back, however long it is.
    const huge = (() => { try { parseBackup({ ...base, schemaVersion: "9".repeat(100_000) }); } catch (error) { return error as { message: string; details: Record<string, unknown> }; } })()!;
    expect(huge.message.length).toBeLessThan(200);
    expect(huge.message).toMatch(/is not a version number/);
    expect(huge.details).not.toHaveProperty("found");
    expect(reason({ ...base, schemaVersion: 1.5 })).toBe("BACKUP_INVALID:schema_version");
    // A byte-order mark and unknown fields are fine; unknown fields are dropped.
    const parsed = parseBackup(`﻿${JSON.stringify({ ...base, extra: true, data: { journal: [{ ...note("jrn_x", "demo"), secret: "x" }] } })}`);
    expect(parsed.data.journal).toEqual([note("jrn_x", "demo")]);
  });
});

describe("the backup's checks on size, depth and the account value", () => {
  const base = { format: "tradepilot212-backup", schemaVersion: 1, exportedAt: now.toISOString(), app: { name: "TradePilot 212", version: "2.102.0" }, environment: "demo" };
  const failure = (content: unknown) => { try { parseBackup(content, now); return undefined; } catch (error) { return error as { code: string; message: string; details: Record<string, unknown> }; } };

  it("refuses a reading later than this server's clock and one not on its day", () => {
    expect(failure({ ...base, data: { valueHistory: [point("2026-12-11", 1, "2026-12-11T12:05:00.000Z")] } })).toBeUndefined();
    const later = failure({ ...base, data: { valueHistory: [point("2026-12-11", 1, "2026-12-11T12:30:00.000Z")] } });
    expect(later).toMatchObject({ code: "BACKUP_INVALID", details: { reason: "invalid" } });
    expect(later!.message).toMatch(/valueHistory\.0\.at: Later than this server's clock/);
    expect(failure({ ...base, data: { valueHistory: [point("2026-12-02", 1, "2026-12-01T21:00:00.000Z")] } })!.message).toMatch(/valueHistory\.0\.at: The reading is not on the day it is for/);
    // A day is a UTC day: the same moment written with an offset is on it.
    expect(failure({ ...base, data: { valueHistory: [point("2026-12-01", 1, "2026-12-01T23:30:00.000-00:30")] } })!.message).toMatch(/not on the day/);
    expect(failure({ ...base, data: { valueHistory: [point("2026-12-02", 1, "2026-12-01T23:30:00.000-00:30")] } })).toBeUndefined();
  });

  it("refuses nesting deeper than any backup's as BACKUP_INVALID, not a stack overflow", () => {
    const deep = `{"format":"tradepilot212-backup","schemaVersion":1,"data":{"journal":${"[".repeat(200_000)}${"]".repeat(200_000)}}}`;
    expect(failure(deep)).toMatchObject({ code: "BACKUP_INVALID", details: { reason: "too_deep" } });
    let nested: unknown = [];
    for (let index = 0; index < 100_000; index += 1) nested = [nested];
    expect(failure({ ...base, data: { journal: nested } })).toMatchObject({ code: "BACKUP_INVALID", details: { reason: "too_deep" } });
  });

  it("measures the limit in bytes, says how large the backup is, and the MCP endpoints take one that fits", async () => {
    // Chinese text is three bytes a character: fewer characters than the limit, more bytes.
    const text = JSON.stringify({ ...base, data: { journal: [note("jrn_big", "demo", { thesis: "很".repeat(1000) })] }, pad: "很".repeat(Math.ceil(MAX_BACKUP_BYTES / 3)) });
    expect(text.length).toBeLessThan(MAX_BACKUP_BYTES);
    const big = failure(text);
    expect(big).toMatchObject({ code: "BACKUP_INVALID", details: { reason: "too_large", max: MAX_BACKUP_BYTES, size: utf8Length(text) } });
    expect(big!.message).toMatch(/^The backup is 16 MB, more than the 16 MB a restore reads\.$/);
    expect(utf8Length("aé很😀")).toBe(new TextEncoder().encode("aé很😀").length);
    // The largest backup a restore reads, every character one a JSON string escapes, still fits in one MCP request.
    const { MAX_MCP_REQUEST_BYTES } = await import("./mcp.js");
    const worst = "\"".repeat(MAX_BACKUP_BYTES);
    const request = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "manage_backup", arguments: { action: "import", content: worst, mode: "replace", environment: "demo", allowOtherEnvironment: true } } });
    expect(utf8Length(request)).toBeLessThanOrEqual(MAX_MCP_REQUEST_BYTES);
  });
});

describe("manage_backup", () => {
  async function connect(store: StateStore, scopes = ["trade:read", "trade:write"]) {
    const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
    const { createMcpServer } = await import("./mcp.js");
    const sample = createConfig({ TRADEPILOT_SAMPLE_DATA: "true", TRADEPILOT_ALLOW_WRITES: "true" } as RuntimeEnv);
    const server = createMcpServer(createServices({ config: sample, store }), sample, async () => "", new Set(scopes), { ui: false });
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "0" });
    await client.connect(clientSide);
    return async (args: Record<string, unknown>) => (await client.callTool({ name: "manage_backup", arguments: args })) as { isError?: boolean; structuredContent?: Record<string, unknown>; content: Array<{ text: string }> };
  }

  it("exports for the model as text and structure, previews, and restores only what it previewed", async () => {
    const source = await filled();
    const call = await connect(source);
    const exported = await call({ action: "export", environment: "demo" });
    expect(exported.isError).toBeFalsy();
    const [summary, json] = exported.content[0]!.text.split("\n\n");
    expect(summary).toMatch(/^Backed up TradePilot's own data for the DEMO account: journal notes 1, target weights 1/);
    expect(JSON.parse(json!)).toEqual(exported.structuredContent!.backup);

    const target = new MemoryStateStore();
    const restore = await connect(target);
    const preview = await restore({ action: "preview", content: json });
    expect(preview.structuredContent).toMatchObject({ kind: "backup_preview", applied: false, environment: "demo" });
    expect(await target.list("")).toEqual([]);
    expect((await restore({ action: "import" })).isError).toBe(true);
    const wrong = await restore({ action: "import", content: json, environment: "live" });
    expect(wrong.isError).toBe(true);
    expect(wrong.content[0]!.text).toMatch(/allowOtherEnvironment/);
    const done = await restore({ action: "import", content: json });
    expect(done.structuredContent).toMatchObject({ kind: "backup_import", applied: true });
    expect(done.content[0]!.text).toMatch(/^Restored the DEMO backup/);
    expect(await target.get("journal:jrn_demo1")).toBeDefined();
    const newer = await restore({ action: "preview", content: JSON.stringify({ ...JSON.parse(json!), schemaVersion: 9 }) });
    expect(newer.isError).toBe(true);
    expect(newer.structuredContent).toMatchObject({ error: { code: "BACKUP_INVALID", details: { reason: "schema_version", found: 9 } } });
  }, 30_000);

  it("says a backup over the limit is too large, with its size, rather than failing the input's checks", async () => {
    const call = await connect(new MemoryStateStore());
    const over = await call({ action: "preview", content: "x".repeat(MAX_BACKUP_BYTES + 1) });
    expect(over.isError).toBe(true);
    expect(over.structuredContent).toMatchObject({ error: { code: "BACKUP_INVALID", details: { reason: "too_large", size: MAX_BACKUP_BYTES + 1, max: MAX_BACKUP_BYTES } } });
    expect(over.content[0]!.text).toMatch(/more than the 16 MB a restore reads/);
  }, 30_000);

  it("previews but never imports where the server has no order tools, and leaves plans out of its preview", async () => {
    const json = JSON.stringify((await new Backups({ config, store: await filled() }).export("demo", now)).backup);
    const target = new MemoryStateStore();
    const call = await connect(target, ["trade:read"]);
    const preview = await call({ action: "preview", content: json });
    expect(preview.isError).toBeFalsy();
    expect(preview.structuredContent!.kinds).toContainEqual(expect.objectContaining({ name: "plans", skipped: 2, added: 0 }));
    expect((await call({ action: "export", environment: "demo" })).isError).toBeFalsy();
    // A replace could wipe every note and alert, so a read-only grant cannot import, whatever the mode.
    for (const mode of ["merge", "replace"]) {
      const refused = await call({ action: "import", content: json, mode });
      expect(refused.isError).toBe(true);
      expect(refused.structuredContent).toMatchObject({ error: { code: "WRITE_ACCESS_REQUIRED" } });
    }
    expect(await target.list("")).toEqual([]);
  }, 30_000);
});
