// What the local Node servers (the plugin's stdio server and the headless MCP server) share: the settings from
// .env.local or .env, the state files in the data directory, the audit log and one set of services with its scheduler.

import os from "node:os";
import path from "node:path";
import process from "node:process";
import dotenv from "dotenv";
import { createServices, type Services } from "../../app/services.js";
import { createConfig, type RuntimeConfig } from "../../core/config.js";
import { FileStateStore } from "./file-state-store.js";
import { createAuditLog, ensurePrivateDir } from "./private-files.js";

type Env = Record<string, string | undefined>;

export interface LocalRuntime {
  /** The folder .env.local and .env were read from (see {@link localSettingsDir}). */
  settingsDir: string;
  dataDir: string;
  config: RuntimeConfig;
  services: Services;
  /** stdout may carry the MCP protocol, so everything else goes to stderr. */
  log: (...args: unknown[]) => void;
  /** Runs the scheduler now and every minute after. */
  startScheduler: () => void;
}

const named = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);

/** The data folder: TRADEPILOT_DATA_DIR, else ~/.tradepilot212. */
export function localDataDir(env: Env = process.env): string {
  return path.resolve(named(env.TRADEPILOT_DATA_DIR) ?? path.join(os.homedir(), ".tradepilot212"));
}

/**
 * Where .env.local and .env are read from: TRADEPILOT_ROOT when it is set, else the data folder. Never the working
 * folder: a host (Claude Code, Codex, an editor) starts these servers in whatever project is open, and a .env there
 * could send the Trading 212 keys to another address, turn writes on, loosen the order policy or open an HTTP port.
 * Both folders come from the environment the server was started with, never from a file.
 */
export function localSettingsDir(env: Env = process.env): string {
  const root = named(env.TRADEPILOT_ROOT);
  return root ? path.resolve(root) : localDataDir(env);
}

/** A plugin host may pass an unset option through as its literal placeholder; that is taken as empty. */
function clearPlaceholders(env: Env): void {
  for (const [key, value] of Object.entries(env)) if (value?.startsWith("${user_config.")) env[key] = "";
}

/** Loads .env.local, then .env, from `dir` into `env`, where a variable set already wins. */
export function loadEnvFiles(dir: string, env: Env = process.env): void {
  for (const name of [".env.local", ".env"]) dotenv.config({ path: path.join(dir, name), quiet: true, processEnv: env as Record<string, string> });
}

/**
 * Loads .env.local, then .env, from {@link localSettingsDir} into `env` (process.env by default), where a variable set
 * already wins. Call it before reading any setting. Returns the folder read.
 */
export function loadLocalEnv(env: Env = process.env): string {
  clearPlaceholders(env);
  const dir = localSettingsDir(env);
  loadEnvFiles(dir, env);
  clearPlaceholders(env);
  return dir;
}

export async function openLocalRuntime({ name, demoAutomation }: { name: string; demoAutomation: boolean }): Promise<LocalRuntime> {
  const settingsDir = loadLocalEnv();
  const log = (...args: unknown[]) => console.error(`[${name}]`, ...args);
  const dataDir = localDataDir();
  // Unattended Demo runs are order writes, so they also need writes to be on.
  const config = { ...createConfig(process.env), ...(demoAutomation ? {} : { demoAutomationEnabled: false }) };
  // ~/.tradepilot212 is TradePilot's own folder, so one made before folders were private is narrowed too.
  await ensurePrivateDir(dataDir, { narrow: !named(process.env.TRADEPILOT_DATA_DIR) });
  const store = await FileStateStore.open(path.join(dataDir, "state.json"));
  const ledgerStore = await FileStateStore.open(path.join(dataDir, "ledger.json"));
  const audit = createAuditLog(dataDir, (message, error) => log(message, error));
  const services = createServices({ config, store, ledgerStore, audit });
  const startScheduler = () => {
    const tick = () => services.runScheduled().catch((error: unknown) => log("Scheduler tick failed", error));
    setInterval(tick, 60_000).unref();
    void tick();
  };
  return { settingsDir, dataDir, config, services, log, startScheduler };
}
