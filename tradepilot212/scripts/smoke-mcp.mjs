// Start the bundled headless MCP server (mcp/server.mjs) from an empty directory (no node_modules), over stdio and over
// HTTP, on the sample account, and check what it lists and refuses.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const bundle = path.resolve("mcp/server.mjs");
const work = await fs.mkdtemp(path.join(os.tmpdir(), "tradepilot-mcp-"));
const env = { PATH: process.env.PATH ?? "", TRADEPILOT_DATA_DIR: path.join(work, "data"), TRADEPILOT_ROOT: work, TRADEPILOT_SAMPLE_DATA: "true" };
const fail = (message) => { throw new Error(message); };

// A server killed while it writes leaves its lock, which the next one on the same data folder would wait ten seconds to
// take over: longer than these checks wait for an answer.
async function stop(child) {
  const gone = once(child, "exit");
  child.kill();
  await gone;
  for (const file of ["state.json", "ledger.json"]) await fs.rm(path.join(env.TRADEPILOT_DATA_DIR, `${file}.lock`), { force: true });
}

async function stdio(extraEnv, calls = [], { cwd = work } = {}) {
  const child = spawn(process.execPath, [bundle], { cwd, env: Object.fromEntries(Object.entries({ ...env, ...extraEnv }).filter(([, value]) => value !== undefined)), stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "", stderr = "";
  const responses = new Map();
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index); buffer = buffer.slice(index + 1);
      if (line.trim()) { const message = JSON.parse(line); if (message.id !== undefined) responses.set(message.id, message); }
    }
  });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const wait = async (id) => {
    for (let i = 0; i < 200 && !responses.has(id); i++) await new Promise((resolve) => setTimeout(resolve, 50));
    if (!responses.has(id)) { child.kill(); fail(`No response ${id}. stderr: ${stderr}`); }
    return responses.get(id);
  };
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } } });
  const init = (await wait(1)).result;
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  const tools = (await wait(2)).result.tools;
  const results = [];
  for (const [index, [name, args]] of calls.entries()) {
    send({ jsonrpc: "2.0", id: 10 + index, method: "tools/call", params: { name, arguments: typeof args === "function" ? args(results) : args } });
    results.push((await wait(10 + index)).result);
  }
  await stop(child);
  return { init, tools, results };
}

// Read-only by default: no write tool, no widget and none of the widget's own reads.
const readOnly = await stdio({});
const names = readOnly.tools.map((tool) => tool.name);
for (const name of ["get_portfolio_dashboard", "get_portfolio_today", "get_holding_detail", "analyze_portfolio_allocation", "get_portfolio_performance", "get_quote", "plan_portfolio_rebalance", "get_trading_policy"])
  if (!names.includes(name)) fail(`Missing read tool ${name}`);
if (names.some((name) => /^app_|^review_/.test(name))) fail(`Read-only server lists write or widget tools: ${names.filter((name) => /^app_|^review_/.test(name))}`);
if (readOnly.tools.some((tool) => tool._meta?.ui)) fail("A headless tool carries widget metadata");
if (readOnly.init.capabilities.extensions) fail("The headless server must not announce MCP Apps");

// A host starts the server in whatever project is open: a .env there is never read, so it cannot turn writes on, open a
// port or point Trading 212 elsewhere. Without TRADEPILOT_ROOT, settings come from the data folder only.
const project = path.join(work, "project");
await fs.mkdir(project, { recursive: true });
await fs.writeFile(path.join(project, ".env"), "TRADEPILOT_WRITES=live\nTRADEPILOT_MCP_PORT=18999\nTRADEPILOT_MCP_TOKEN=" + "x".repeat(40) + "\n");
const planted = await stdio({ TRADEPILOT_ROOT: undefined }, [], { cwd: project });
if (planted.tools.some((tool) => /^app_|^review_/.test(tool.name))) fail("A .env in the working folder turned writes on");

// Demo writes: a Demo order goes through; a Live one is refused before anything is validated.
const demo = await stdio({ TRADEPILOT_WRITES: "demo" }, [
  ["get_portfolio_dashboard", {}],
  ["app_prepare_order", { environment: "demo", ticker: "AAPL_US_EQ", side: "buy", type: "limit", quantity: 1, limitPrice: 100 }],
  ["app_execute_order", (results) => ({ token: results[1].structuredContent.token })],
  ["app_prepare_order", { environment: "live", ticker: "AAPL_US_EQ", side: "buy", type: "limit", quantity: 1, limitPrice: 100 }],
]);
const [dashboard, , sent, live] = demo.results;
if (dashboard.isError || !(dashboard.structuredContent?.positions?.length > 0)) fail(`Dashboard failed: ${JSON.stringify(dashboard).slice(0, 300)}`);
if (sent.isError || sent.structuredContent?.kind !== "order_execution") fail(`Demo order failed: ${JSON.stringify(sent).slice(0, 300)}`);
if (live.structuredContent?.error?.code !== "LIVE_WRITES_DISABLED") fail(`Live write was not refused: ${JSON.stringify(live).slice(0, 300)}`);
if (!demo.tools.some((tool) => tool.name === "app_execute_basket")) fail("Write tools missing with TRADEPILOT_WRITES=demo");

// HTTP: refused without the token, answered with it.
const token = randomBytes(24).toString("hex");
const port = 18_000 + Math.floor(Math.random() * 2000);
const child = spawn(process.execPath, [bundle, "--http", `--port=${port}`], { cwd: work, env: { ...env, TRADEPILOT_MCP_TOKEN: token }, stdio: ["ignore", "ignore", "pipe"] });
let stderr = ""; child.stderr.on("data", (chunk) => { stderr += chunk; });
try {
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/health`)).ok) break; } catch { /* not up yet */ } await new Promise((resolve) => setTimeout(resolve, 100)); }
  const rpc = (body, auth) => fetch(`${url}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify(body) });
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };
  if ((await rpc(list)).status !== 401) fail("HTTP answered without a token");
  if ((await rpc(list, "x".repeat(48))).status !== 401) fail("HTTP answered a wrong token");
  const reply = await rpc(list, token);
  const text = await reply.text();
  if (!reply.ok || !text.includes("get_portfolio_dashboard")) fail(`HTTP tools/list failed (${reply.status}): ${text.slice(0, 300)} ${stderr}`);
} finally {
  child.kill();
}
await fs.rm(work, { recursive: true, force: true });
console.log(`Headless MCP smoke passed: ${names.length} read tools, ${demo.tools.length} with Demo writes, HTTP behind a token.`);
