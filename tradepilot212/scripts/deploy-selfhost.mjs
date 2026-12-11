import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { flag, secretProblem } from "../src/core/config.js";
import { CREDENTIAL_PAIRS, unsetSettings, workerSecrets } from "./deploy-settings.js";

const root = process.cwd();
const dryRun = process.argv.includes("--dry-run");
const prune = process.argv.includes("--prune");
const workerNameArg = process.argv.find((arg) => arg.startsWith("--name="));
const workerName = workerNameArg?.slice("--name=".length) || process.env.TRADEPILOT_WORKER_NAME || "tradepilot212";

if (!/^[a-z0-9][a-z0-9-]{0,62}$/i.test(workerName)) {
  console.error("Worker name must contain only letters, numbers and hyphens, and be at most 63 characters.");
  process.exit(1);
}

dotenv.config({ path: path.join(root, ".env.local"), quiet: true });
dotenv.config({ path: path.join(root, ".env"), quiet: true });

function managerCommand(args, options = {}) {
  const npmExecPath = process.env.npm_execpath;
  const command = npmExecPath ? process.execPath : process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "pnpm";
  const commandArgs = npmExecPath
    ? [npmExecPath, ...args]
    : process.platform === "win32"
      ? ["/d", "/s", "/c", ["pnpm", ...args].map((part) => `"${String(part).replaceAll('"', '""')}"`).join(" ")]
      : args;
  return spawnSync(command, commandArgs, {
    cwd: root,
    encoding: "utf8",
    shell: false,
    ...options,
  });
}

function run(args, options = {}) {
  const result = managerCommand(args, {
    stdio: options.capture ? ["inherit", "pipe", "pipe"] : "inherit",
    ...options,
  });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
  return result;
}

if (!fs.existsSync(path.join(root, ".env.local"))) {
  console.error("Missing .env.local. Run: pnpm setup");
  process.exit(1);
}

for (const name of ["APP_LOGIN_PASSWORD", "AUTH_SIGNING_SECRET"]) {
  const problem = secretProblem(name, process.env[name] ?? "");
  if (problem) {
    console.error(`${name} is ${problem}. Run pnpm setup and edit .env.local.`);
    process.exit(1);
  }
}

let configured = 0;
for (const [label, keyName, secretName] of CREDENTIAL_PAIRS) {
  const key = process.env[keyName] ?? "";
  const secret = process.env[secretName] ?? "";
  if (Boolean(key) !== Boolean(secret)) {
    console.error(`${label} credentials are incomplete. Set both ${keyName} and ${secretName}.`);
    process.exit(1);
  }
  if (key && secret) configured += 1;
}
const sampleData = flag(process.env.TRADEPILOT_SAMPLE_DATA);
if (!configured && !sampleData) {
  console.error("Configure at least one Trading 212 environment (Demo or Live) in .env.local, or set TRADEPILOT_SAMPLE_DATA=true to deploy with sample data.");
  process.exit(1);
}

console.log(`TradePilot 212 self-host deployment${dryRun ? " (dry run)" : ""}`);
console.log(`Worker name: ${workerName}`);
console.log("");

console.log("1/3 Validating local configuration and project…");
run(["doctor"]);
run(["check"]);

if (dryRun) {
  console.log("2/3 Skipping Cloudflare login/secrets in dry-run mode.");
  console.log("3/3 Running Wrangler deploy dry-run…");
  run(["exec", "wrangler", "deploy", "--dry-run", "--name", workerName]);
  console.log("\nDry run passed. Run `pnpm deploy` for the real deployment.");
  process.exit(0);
}

console.log("2/3 Checking Cloudflare login and syncing secrets…");
const whoami = managerCommand(["exec", "wrangler", "whoami"]);
const authenticated = whoami.status === 0 && !`${whoami.stdout ?? ""}${whoami.stderr ?? ""}`.includes("not authenticated");
if (!authenticated) {
  console.log("Cloudflare login required. Your browser will open once.");
  run(["exec", "wrangler", "login"]);
}

// Every setting in src/core/config.ts's list but the ones handled apart (scripts/deploy-settings.ts). One that
// .env.local leaves out stays on the Worker as it is, unless --prune deletes it so the default in code applies.
const secrets = workerSecrets(process.env, { prune });
const unset = unsetSettings(process.env);
if (unset.length) {
  console.log(prune
    ? `Deleting from the Worker the settings .env.local does not set (their defaults apply): ${unset.join(", ")}`
    : "Settings .env.local does not set are left on the Worker as they are; `pnpm deploy -- --prune` deletes them so their defaults apply.");
}
const secretResult = managerCommand(["exec", "wrangler", "secret", "bulk", "--name", workerName], {
  input: JSON.stringify(secrets),
  stdio: ["pipe", "inherit", "inherit"],
});
if (secretResult.error || secretResult.status !== 0) {
  console.error(secretResult.error?.message ?? "Failed to sync Cloudflare secrets.");
  process.exit(secretResult.status ?? 1);
}

console.log("3/3 Deploying Worker…");
const deployment = run(["exec", "wrangler", "deploy", "--name", workerName], { capture: true });
process.stdout.write(deployment.stdout ?? "");
process.stderr.write(deployment.stderr ?? "");
const combined = `${deployment.stdout ?? ""}\n${deployment.stderr ?? ""}`;
const url = combined.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i)?.[0];

console.log("\nDeployment complete.");
if (url) {
  console.log(`App: ${url}`);
  console.log(`MCP: ${url}/mcp`);
  console.log("");
  console.log("Next: add the MCP URL to ChatGPT Apps / Developer mode and connect.");
} else {
  console.log("Copy the workers.dev URL printed above and append /mcp for ChatGPT.");
}
