// The HTTP app on Node (pnpm start, pnpm dev, Docker), run by the operator in their deployment folder: settings from
// the environment, then .env.local and .env in TRADEPILOT_ROOT or that folder; state and the audit log in its .data.

import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { serve } from "@hono/node-server";
import { createApp } from "../../app/create-app.js";
import { createServices } from "../../app/services.js";
import { createConfig } from "../../core/config.js";
import { FileStateStore } from "./file-state-store.js";
import { listenHost } from "./listen-host.js";
import { loadEnvFiles } from "./local-runtime.js";
import { createAuditLog, ensurePrivateDir } from "./private-files.js";

const root = path.resolve(process.env.TRADEPILOT_ROOT?.trim() || process.cwd());
loadEnvFiles(root);
const port = Number(process.env.PORT ?? 8000), config = createConfig(process.env, process.env.PUBLIC_BASE_URL ?? `http://localhost:${port}`);
const dataDir = path.join(root, ".data");
await ensurePrivateDir(dataDir, { narrow: true });
const store = await FileStateStore.open(path.join(dataDir, "state.json"));
const ledgerStore = await FileStateStore.open(path.join(dataDir, "ledger.json"));
const audit = createAuditLog(dataDir, (message, error) => console.error(message, error));
// One set of services for the HTTP handlers and the scheduler, so they share caches and the tick guard.
const scheduler = createServices({ config, store, ledgerStore, audit });
const app = createApp({ config, store, widgetHtml: () => fs.readFile(path.join(root,"dist","widget","index.html"),"utf8"), audit, services: scheduler });
// Scheduler: settles protective pairs, announces due plans and, with AUTOMATION_DEMO_ENABLED=true, runs Demo autoExecute plans.
const tick = () => scheduler.runScheduled().catch((error: unknown) => console.error("Scheduler tick failed", error));
setInterval(tick, 60_000).unref(); void tick();
const hostname = listenHost(process.env, config.publicBaseUrl);
serve({ fetch: app.fetch, port, hostname }, () => console.log(`TradePilot 212 listening on ${hostname.includes(":") ? `[${hostname}]` : hostname}:${port} (${config.publicBaseUrl})`));
