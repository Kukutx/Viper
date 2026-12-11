// `pnpm backup` and `pnpm restore <file>` for a Node deployment: back up or restore TradePilot's own data (journal,
// targets, watchlist, goal, plans, alerts and the daily account value) straight from the state file the servers use.
// It is safe while a server runs: the state file is locked for every write and each process reloads it.
//
//   pnpm backup [--env demo|live] [--out <folder or file.json>] [--data <folder>]
//   pnpm restore <file> [--env demo|live] [--mode merge|replace] [--other-env] [--dry-run] [--yes] [--data <folder>]
//
// In the Docker image: node dist/node/adapters/node/backup-cli.js backup (or restore <file>), run in /app.

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { backupChanges, type BackupMode } from "../../shared/backup.js";
import type { TradingEnvironment } from "../../shared/contracts.js";
import { backupExportText, backupReportText, Backups } from "../../core/backup.js";
import { createConfig } from "../../core/config.js";
import { backupFileText, writePrivateFile } from "./backup-file.js";
import { FileStateStore } from "./file-state-store.js";
import { loadEnvFiles } from "./local-runtime.js";

const USAGE = `Usage:
  pnpm backup [--env demo|live] [--out <folder or file.json>] [--data <folder>]
  pnpm restore <file> [--env demo|live] [--mode merge|replace] [--other-env] [--dry-run] [--yes] [--data <folder>]

backup writes one file per account that has data (or the one --env names) to --out (default: this folder).
restore shows what it would do, then asks before it writes (--yes skips the question, --dry-run only shows).
  --env        the account to back up, or to restore into (default: the backup's own)
  --mode       merge (default) keeps what the backup lacks; replace removes it, but never a recorded day of the account value
  --other-env  needed to restore a backup into the other account than the one it was made from
  --data       the folder with state.json (default: TRADEPILOT_DATA_DIR, else .data here or ~/.tradepilot212, whichever has one)`;

const exists = (file: string) => fs.access(file).then(() => true, () => false);

/** The folder with the state file: --data, TRADEPILOT_DATA_DIR, else whichever of the two usual places has one. */
async function dataDirectory(root: string, flag: string | undefined): Promise<string> {
  if (flag) return path.resolve(flag);
  if (process.env.TRADEPILOT_DATA_DIR) return path.resolve(process.env.TRADEPILOT_DATA_DIR);
  // The HTTP server (pnpm start, Docker) keeps it in .data; the stdio and headless servers in ~/.tradepilot212. The
  // Claude Code plugin keeps it in its plugin data folder, which only --data reaches.
  const places = [path.join(root, ".data"), path.join(os.homedir(), ".tradepilot212")];
  const found: string[] = [];
  for (const place of places) if (await exists(path.join(place, "state.json"))) found.push(place);
  if (found.length === 1) return found[0]!;
  if (!found.length) throw new Error(`No TradePilot state found in ${places.join(" or ")}. Pass --data <folder> with the folder that has state.json (for the Claude Code plugin, its plugin data folder).`);
  throw new Error(`TradePilot state found in both ${found.join(" and ")} (the HTTP server keeps it in .data, the stdio and headless servers in ~/.tradepilot212). Pass --data <folder> to choose one.`);
}

function environmentOf(value: string | undefined): TradingEnvironment | undefined {
  if (value === undefined) return undefined;
  if (value !== "demo" && value !== "live") throw new Error("--env is demo or live");
  return value;
}

async function backup(backups: Backups, environment: TradingEnvironment | undefined, out: string | undefined): Promise<void> {
  const exports = [];
  for (const account of environment ? [environment] : (["demo", "live"] as const)) {
    const exported = await backups.export(account);
    // Without --env, an account with nothing saved gets no file.
    if (environment || Object.values(exported.counts).some(Boolean)) exports.push(exported);
  }
  if (!exports.length) { console.log("Nothing to back up: neither account has TradePilot data saved."); return; }
  const toFile = out?.toLowerCase().endsWith(".json");
  if (toFile && exports.length > 1) throw new Error("Both accounts have data: give --env, or a folder as --out.");
  for (const exported of exports) {
    const file = toFile ? path.resolve(out!) : path.resolve(out ?? ".", exported.fileName);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writePrivateFile(file, backupFileText(exported.backup));
    console.log(`${backupExportText(exported)}\nWrote ${file}`);
  }
}

async function restore(backups: Backups, file: string | undefined, options: { environment?: TradingEnvironment; mode: BackupMode; otherEnv: boolean; dryRun: boolean; yes: boolean }): Promise<number> {
  if (!file) throw new Error(`Name the backup file: pnpm restore <file>\n\n${USAGE}`);
  const content = await fs.readFile(path.resolve(file), "utf8");
  // The command line is the owner's own: plans come back, still without unattended runs.
  const restoreOptions = { ...(options.environment ? { environment: options.environment } : {}), mode: options.mode, allowOtherEnvironment: options.otherEnv, allowPlans: true };
  const preview = await backups.preview(content, restoreOptions);
  console.log(backupReportText(preview, options.otherEnv ? "" : `Pass --other-env to restore it into ${preview.environment.toUpperCase()}.`));
  if (options.dryRun) return 0;
  if (preview.crossEnvironment && !options.otherEnv) return 1;
  if (!backupChanges(preview)) { console.log("\nNothing to change."); return 0; }
  if (!options.yes) {
    if (!process.stdin.isTTY) { console.error("\nRun again with --yes to apply it."); return 1; }
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await prompt.question(`\nApply this restore to ${preview.environment.toUpperCase()}? [y/N] `);
    prompt.close();
    if (!/^y(es)?$/i.test(answer.trim())) { console.log("Nothing was written."); return 0; }
  }
  console.log(`\n${backupReportText(await backups.restore(content, restoreOptions))}`);
  return 0;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      env: { type: "string" }, out: { type: "string" }, data: { type: "string" }, mode: { type: "string" },
      "other-env": { type: "boolean" }, "dry-run": { type: "boolean" }, yes: { type: "boolean", short: "y" }, help: { type: "boolean", short: "h" },
    },
  });
  const [command, file] = positionals;
  if (values.help || (command !== "backup" && command !== "restore")) { console.log(USAGE); return values.help ? 0 : 1; }
  const mode = values.mode ?? "merge";
  if (mode !== "merge" && mode !== "replace") throw new Error("--mode is merge or replace");
  const environment = environmentOf(values.env);
  // The owner's own command, run in their deployment folder like the HTTP server: its .env files and .data are there.
  const root = path.resolve(process.env.TRADEPILOT_ROOT?.trim() || process.cwd());
  loadEnvFiles(root);
  const dir = await dataDirectory(root, values.data);
  const state = path.join(dir, "state.json");
  // A backup reads an existing state file and never makes one.
  if (command === "backup" && !(await exists(state))) throw new Error(`No state file at ${state}.`);
  const store = await FileStateStore.open(state);
  const backups = new Backups({ config: createConfig(process.env), store });
  console.log(`TradePilot state: ${state}\n`);
  if (command === "backup") { await backup(backups, environment, values.out); return 0; }
  return restore(backups, file, { ...(environment ? { environment } : {}), mode, otherEnv: values["other-env"] ?? false, dryRun: values["dry-run"] ?? false, yes: values.yes ?? false });
}

main().then((code) => { process.exitCode = code; }, (error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
