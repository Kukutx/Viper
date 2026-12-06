// What the local Node servers (the plugin's stdio server and the headless MCP server) share: the settings from
// .env.local or .env, the state files in the data directory, the audit log and one set of services with its scheduler.

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import dotenv from "dotenv";
import { createServices, type Services } from "../../app/services.js";
import { createConfig, type RuntimeConfig } from "../../core/config.js";
import { FileStateStore } from "./file-state-store.js";

export interface LocalRuntime {
  root: string;
  dataDir: string;
  config: RuntimeConfig;
  services: Services;
  /** stdout may carry the MCP protocol, so everything else goes to stderr. */
  log: (...args: unknown[]) => void;
  /** Runs the scheduler now and every minute after. */
  startScheduler: () => void;
}

/**
 * Loads .env.local, then .env, from TRADEPILOT_ROOT (or the working directory) into process.env, where a variable set
 * already wins. Call it before reading any setting. Returns the root.
 */
export function loadLocalEnv(): string {
  const root = path.resolve(process.env.TRADEPILOT_ROOT ?? process.cwd());
  dotenv.config({ path: path.join(root, ".env.local"), quiet: true });
  dotenv.config({ path: path.join(root, ".env"), quiet: true });
  // A plugin host may pass an unset option through as its literal placeholder; treat that as empty.
  for (const [key, value] of Object.entries(process.env)) if (value?.startsWith("${user_config.")) process.env[key] = "";
  return root;
}

export async function openLocalRuntime({ name, demoAutomation }: { name: string; demoAutomation: boolean }): Promise<LocalRuntime> {
  const root = loadLocalEnv();
  const log = (...args: unknown[]) => console.error(`[${name}]`, ...args);
  const dataDir = path.resolve(process.env.TRADEPILOT_DATA_DIR || path.join(os.homedir(), ".tradepilot212"));
  // Unattended Demo runs are order writes, so they also need writes to be on.
  const config = { ...createConfig(process.env), ...(demoAutomation ? {} : { demoAutomationEnabled: false }) };
  const store = await FileStateStore.open(path.join(dataDir, "state.json"));
  const ledgerStore = await FileStateStore.open(path.join(dataDir, "ledger.json"));
  const audit = async (event: string, details: Record<string, unknown>) => {
    try {
      await fs.mkdir(dataDir, { recursive: true });
      await fs.appendFile(path.join(dataDir, "audit.jsonl"), `${JSON.stringify({ ts: new Date().toISOString(), event, ...details })}\n`);
    } catch (error) {
      log("Audit write failed", error);
    }
  };
  const services = createServices({ config, store, ledgerStore, audit });
  const startScheduler = () => {
    const tick = () => services.runScheduled().catch((error: unknown) => log("Scheduler tick failed", error));
    setInterval(tick, 60_000).unref();
    void tick();
  };
  return { root, dataDir, config, services, log, startScheduler };
}
