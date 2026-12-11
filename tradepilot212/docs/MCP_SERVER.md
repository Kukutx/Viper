# TradePilot 212 MCP server (headless)

English · [简体中文](./zh-CN/MCP_SERVER.md)

`mcp/server.mjs` is TradePilot 212's trading and analysis tools as a plain MCP server: one file, run with Node.js 22 or newer, no `pnpm install`, no widget and no OAuth. Use it to give any MCP host (Claude Desktop, Claude Code, Cursor, VS Code, Codex CLI, your own agent) access to a Trading 212 account. It runs on the same services and the same Trading 212 API layer as the app, so the reads, the order checks, the policy limits and the one-time confirmation tokens are the same code.

| | App (Worker, Node, plugin) | Headless MCP server |
| --- | --- | --- |
| Interface | MCP App widget, plus text | Text and structured content only |
| Tools | 64, seven of them the widget's own refreshes | 57: every model tool, no `app_get_*` / `app_list_*`; 35 with writes off |
| Transport | HTTP with OAuth, or stdio | stdio, or HTTP with a bearer token |
| Writes | confirmed in the widget, or by the model in a text-only host | `TRADEPILOT_WRITES=off` (default), `demo` or `live` (see below) |

## Run it

```bash
# Try it on a simulated account: no Trading 212 key, nothing reaches Trading 212.
TRADEPILOT_SAMPLE_DATA=true node tradepilot212/mcp/server.mjs
```

From a clone of the repository, `pnpm mcp` runs the same server from source; `TRADEPILOT_ROOT=. pnpm mcp` also reads the clone's `.env.local` (on Windows: `$env:TRADEPILOT_ROOT = "."; pnpm mcp` in PowerShell, `set "TRADEPILOT_ROOT=." && pnpm mcp` in cmd).

### Claude Desktop, Cursor and other hosts with an `mcpServers` file

```json
{
  "mcpServers": {
    "tradepilot212": {
      "command": "node",
      "args": ["/path/to/Viper/tradepilot212/mcp/server.mjs"],
      "env": {
        "T212_DEMO_API_KEY": "…",
        "T212_DEMO_API_SECRET": "…",
        "TRADEPILOT_WRITES": "demo"
      }
    }
  }
}
```

On Windows write the path as `C:\\path\\to\\Viper\\tradepilot212\\mcp\\server.mjs`.

### Claude Code

```bash
claude mcp add tradepilot212 --env T212_DEMO_API_KEY=… --env T212_DEMO_API_SECRET=… -- node /path/to/Viper/tradepilot212/mcp/server.mjs
```

In Claude Code the [plugin](./CLAUDE_PLUGIN.md) adds the skills and its install form; use the headless server when you want the tools alone.

### Codex CLI

```toml
[mcp_servers.tradepilot212]
command = "node"
args = ["/path/to/Viper/tradepilot212/mcp/server.mjs"]
env = { T212_DEMO_API_KEY = "…", T212_DEMO_API_SECRET = "…" }
```

### Over HTTP

```bash
TRADEPILOT_MCP_TOKEN=$(openssl rand -hex 32) node tradepilot212/mcp/server.mjs --http --port=8212
```

The server listens on `http://127.0.0.1:8212/mcp` (Streamable HTTP, stateless) and answers only requests with `Authorization: Bearer <token>`; `GET /health` says it is up. It refuses to start without a token of 32 characters or more. To listen beyond this computer set `TRADEPILOT_MCP_HOST` and `TRADEPILOT_MCP_ALLOW_REMOTE=true`, and put it behind HTTPS. For a server other people's clients reach with a sign-in, deploy the app instead: it has OAuth.

## Settings

The server reads the environment it is started with, then `.env.local` and `.env` in `TRADEPILOT_ROOT` when it is set, else in the data folder (`TRADEPILOT_DATA_DIR`, else `~/.tradepilot212`); a variable set in the environment wins. It never reads the folder it is started in: hosts start it in whatever project is open, and a `.env` there could otherwise point Trading 212 at another address, turn writes on, loosen the policy or open an HTTP port. To keep settings in a file, put them in `~/.tradepilot212/.env.local` (readable by you alone: `chmod 600`). Every setting of the app applies ([README](../README.md#configuration)): Trading 212 keys, `DEFAULT_TRADING_ENV`, the order policy (`MAX_ORDER_NOTIONAL`, `POLICY_APPLY_TO`, …), quotes, notifications, `TIMEZONE`, `TRADEPILOT_SAMPLE_DATA`. Its own:

| Variable | Default | Meaning |
| --- | --- | --- |
| `TRADEPILOT_WRITES` | `off` | `off`: read-only, no order tool is listed, and `manage_backup` can export and preview a backup but not import one. `demo`: orders, cancellations, changes, baskets and pie changes to the Demo account; every Live write is refused. `live`: Live as well, each one confirmed in the host's own form. |
| `TRADEPILOT_DATA_DIR` | `~/.tradepilot212` | Saved state: targets, alerts, journal, plans, the history ledger and `audit.jsonl`, each readable by you alone; also where `.env.local` and `.env` are read without `TRADEPILOT_ROOT`. The Claude Code plugin keeps its state in its own plugin data folder; point both at one folder to share the journal and plans. |
| `TRADEPILOT_ROOT` | — | A folder to read `.env.local` and `.env` from instead of the data folder, such as `.` for a clone run with `pnpm mcp`. Set it only in the environment the host starts the server with. |
| `TRADEPILOT_MCP_PORT`, `--http`, `--port=` | stdio | Serve HTTP instead of stdio, on this port (8212 with `--http` alone). |
| `TRADEPILOT_MCP_TOKEN` | — | The bearer token HTTP requires, 32 characters or more. |
| `TRADEPILOT_MCP_HOST` | `127.0.0.1` | Where HTTP listens. Anything but loopback also needs `TRADEPILOT_MCP_ALLOW_REMOTE=true`. |

Unattended Demo plans (`AUTOMATION_DEMO_ENABLED=true`) run only with writes on.

## Orders

The flow is the app's, as two calls the model makes: `review_*` tools and `plan_portfolio_rebalance` draft and send nothing; `app_prepare_*` validates a draft against the account and the policy and returns a one-time token (still nothing sent); `app_execute_*` sends it once, never retried. `app_verify_unknown_execution` checks a write whose result is unknown.

- **Demo** (`TRADEPILOT_WRITES=demo` or `live`): over stdio, a host that can show forms (MCP elicitation) asks the user before anything is sent; one that cannot relies on the model's word and the host's own approval prompt for the tool call. Over HTTP no form is ever shown (see Live), so a Demo write always goes out on the model's call, and the instructions the server gives say so.
- **Live** (`TRADEPILOT_WRITES=live` only): sent only after the user ticks **Send it** and **I understand this uses real money** in the host's own form. The model cannot stand in for that: `liveAcknowledged` alone is not enough, and a host that cannot show forms gets `CONFIRMATION_UNAVAILABLE`. Over HTTP the server answers each request on its own and cannot ask, so Live is never sent over HTTP.
- A token made by another process on the same data directory (the plugin, with Live on) is checked again here: a Demo-only server does not send it.

Refusals come back as tool errors with a code: `LIVE_WRITES_DISABLED`, `CONFIRMATION_UNAVAILABLE`, `CONFIRMATION_DECLINED`, and the app's own (`POLICY_BLOCKED`, `LIVE_ACK_REQUIRED`, `BROKER_UNAUTHORIZED`, `BROKER_FORBIDDEN` with the missing permission, `PIES_RETIRED`, …).

## What it serves

- Tools: the account (dashboard, today's moves, holdings, orders, history, cash, income, tax year), analysis (allocation and risk, performance against a benchmark, attribution, trade plans, rebalancing to targets, quotes and market hours), saved state (targets, goal, watchlist, price, account and listing alerts, journal, investment plans) and its backup and restore (`manage_backup`, [AUTOMATION.md](./AUTOMATION.md#backup-and-restore)), the connection check (`check_connection`: whether Trading 212 accepts the key and which permissions it lacks, [TROUBLESHOOTING.md](./TROUBLESHOOTING.md#trading-212-refuses-the-key-or-a-permission)) and, with writes on, the order flow above. Each result has a text summary for the model and `structuredContent` with an `outputSchema`.
- Resources `tradepilot://<demo|live>/holdings`, `journal`, `targets`, `watchlist` and `goal`, with subscriptions over stdio.
- Prompts: the plugin's skills (portfolio review, daily brief, risk check, rebalance, trade journal, order follow-up, tax year).

## Build

`pnpm build:plugin` writes `mcp/server.mjs` beside the plugin's bundle; CI fails when the committed file is out of date. `pnpm smoke:mcp` starts the bundle from an empty directory over stdio and HTTP on the sample account. The entry point is `src/adapters/mcp/index.ts`; `createMcpServer(…, { ui: false })` in `src/core/mcp.ts` is what makes the tools plain.
