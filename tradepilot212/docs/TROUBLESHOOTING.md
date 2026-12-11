# Troubleshooting

English · [简体中文](./zh-CN/TROUBLESHOOTING.md)

## `pnpm doctor` says Trading 212 Demo/Live is missing

Open `.env.local` and make sure each configured environment has both values:

```env
T212_DEMO_API_KEY=...
T212_DEMO_API_SECRET=...

T212_LIVE_API_KEY=...
T212_LIVE_API_SECRET=...
```

A half-configured pair is rejected.

## Trading 212 refuses the key or a permission

TradePilot tells the two refusals apart and never retries either:

- **The key is refused** (401, `BROKER_UNAUTHORIZED`): the key or its secret is wrong, was revoked, or belongs to the other account (Demo and Live have their own keys). Check that the key was made for the right account and the secret copied whole; if the secret is lost, create a new key/secret pair in Trading 212 and set `T212_<DEMO|LIVE>_API_KEY` and `T212_<DEMO|LIVE>_API_SECRET` to it.
- **A permission is missing** (403, `BROKER_FORBIDDEN`): the key works but lacks the permission that read or write needs, and the message names it. Turn it on for the key in Trading 212's API key settings, or create a key with it. Until then only what needs it fails: without the history permissions the Performance, Income and History pages say which permission to turn on, and the dashboard, holdings, allocation, watchlist and orders keep working.
- **A 403 that names no permission**: TradePilot claims none, as the key's IP restriction refuses the same way. Check both the key's permissions and its IP restriction (it must include the address your server's requests come from) in Trading 212's API key settings. The connection check shows that endpoint as not checked, with this message.

To see every permission at once, ask *"Is my Trading 212 key set up?"* (the `check_connection` tool), open **Check permissions** in the Connection panel on the Automation page, or run `pnpm doctor`. Each reads one small request per permission, takes what TradePilot read in the last minutes, and leaves an endpoint whose request limit is used up, so it does not take requests from other pages; where Trading 212 sent its limit headers it shows the requests left per endpoint. The report list allows one read a minute: its answer is kept for that minute, so a report request right after the check uses it rather than waiting. Once any request is refused with 401, nothing read before counts: the check reads the account again and says the key is refused until Trading 212 accepts it. The permissions TradePilot reads:

| Permission | Needed for |
| --- | --- |
| `account` | The account summary: value, cash, every page |
| `portfolio` | Holdings |
| `orders:read` | Open orders and an order's status |
| `orders:execute` | Placing, changing and cancelling orders |
| `history:orders` | Order history: trades, performance, tax year, journal review |
| `history:dividends` | Dividend history: income |
| `history:transactions` | Deposits, withdrawals and fees: cash history, performance |
| `metadata` | Instruments and exchange hours |
| `pies:read`, `pies:write` | Reading pies; creating, changing, copying and deleting them |

The reports (CSV exports) answer only "Missing Permissions" without naming one; they hold orders, dividends and transactions, so check the history permissions. `orders:execute` and `pies:write` are never tested with a test order or pie change: whether the key has them is known at the first one.

## `pnpm deploy` opens Cloudflare login

That is expected on the first deployment or after Cloudflare credentials expire. Complete the browser authorization and the script will continue.

## ChatGPT cannot connect to the MCP URL

Use the exact endpoint:

```text
https://<worker>.<workers-subdomain>.workers.dev/mcp
```

Check the Worker health endpoint in a browser:

```text
https://<worker>.<workers-subdomain>.workers.dev/health
```

It should return JSON with `ok: true`.

## OAuth page opens but does not return to ChatGPT

Make sure you are running the latest version of TradePilot 212 and redeploy:

```bash
git pull
pnpm install
pnpm deploy
```

Then remove/reconnect the custom App in ChatGPT if it cached an older OAuth registration.

## UI still looks like an older version after deployment

Reconnect or refresh the custom App in ChatGPT. The ChatGPT host can keep an already-rendered widget instance alive even after the Worker has been updated.

## `APP_LOGIN_PASSWORD` rejected

Use the value from your local `.env.local`. If you changed it locally, run `pnpm deploy` so the Cloudflare Worker secret is updated too.

## LIVE buttons are unavailable

Check all of the following:

- Live API key + secret are configured.
- The Trading 212 key has order permissions.
- The ChatGPT OAuth connection granted `trade:write`.
- You are viewing the LIVE environment.

## Order status becomes `unknown`

Do **not** immediately resubmit the order. An `unknown` status means Trading 212 may have received the write but the response was lost/ambiguous.

Use **Verify status** in the TradePilot notice. It performs read-only checks against current pending orders and positions; it never repeats the original write.

- Matching pending order: do not submit the order again.
- Matching market-order position change: the order was likely executed; confirm it in Trading 212 activity before any retry.
- No conclusive evidence: keep the result as unknown and check Trading 212 directly.

TradePilot intentionally does not retry ambiguous writes automatically.

## Cloudflare Worker name is already in use in your account

Use a custom name:

```bash
pnpm deploy -- --name=my-tradepilot
```

## Local ChatGPT testing

Use:

```bash
pnpm dev:chatgpt
```

This creates a temporary Cloudflare Quick Tunnel. The URL changes between runs; it is intended for development, not permanent hosting.

## The stdio or headless server ignores my project's `.env`

The local servers (`plugin/server.mjs`, `mcp/server.mjs`, `pnpm stdio`, `pnpm mcp`) never read `.env` files in the folder they are started in, since hosts start them in whatever project is open. They read the environment the host gives them, then `.env.local` and `.env` in `TRADEPILOT_ROOT` when set, else in the data folder (`~/.tradepilot212`, or `TRADEPILOT_DATA_DIR`). Move the settings there, or run a clone with `TRADEPILOT_ROOT=. pnpm stdio` (or `pnpm mcp`; on Windows set the variable first, `$env:TRADEPILOT_ROOT = "."` in PowerShell). The line the server writes to stderr when it is ready names the folder it read settings from.

## Docker: `EACCES` writing `/app/.data`

The image runs as the `node` user (uid 1000). A volume created by an earlier image, which ran as root, belongs to root: run `chown -R 1000:1000` on it once, for example `docker run --rm -u 0 -v <volume>:/app/.data <image> chown -R 1000:1000 /app/.data`.
