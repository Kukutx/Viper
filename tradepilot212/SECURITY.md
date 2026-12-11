# Security Policy

TradePilot 212 is designed as a **single-user, self-hosted instance**. One deployment should contain one user's Trading 212 credentials.

## Never publish these values

Do not commit or share:

- `.env.local`
- `.env`
- `.dev.vars`
- `APP_LOGIN_PASSWORD`
- `AUTH_SIGNING_SECRET`
- any Trading 212 API key or API secret
- runtime state under `.data/`

The repository's `.gitignore` excludes these files. Run `pnpm release:check` before publishing changes.

## If a Trading 212 credential is exposed

1. Revoke/delete the exposed API key in Trading 212 immediately.
2. Generate a new key/secret pair.
3. Update `.env.local`.
4. Run `pnpm deploy` to replace the Cloudflare Worker secrets.
5. Review account activity and pending orders.

## Trading safeguards

- Demo and Live credentials are stored separately.
- Orders and cancellations require explicit user confirmation in the UI (see the threat model below for how this is enforced).
- Confirmation tokens are short-lived and one-time.
- Trading 212 write requests are never automatically retried after an ambiguous network/write failure.
- Unknown write outcomes can be checked through a read-only verification flow; verification never resubmits the original write.
- The server revalidates order constraints before submission.
- Recent activity stores order/cancellation metadata only and does not contain API credentials or confirmation secrets.
- Server-side quantity and notional caps are configurable per self-hosted instance; positive values are enforced before submission. Setting a cap to `0` deliberately disables only that app-level cap.

- A policy engine (`POLICY_*`, binding Live by default) can cap position weight, daily orders and daily value, restrict tickers and instrument types, and block Market orders while a market is closed. It runs at review and again before every write, including each leg of a basket.
- Baskets are confirmed once with a one-time token; an uncertain leg stops the remaining legs.
- Live orders, baskets, cancellations and order changes need a second, explicit acknowledgement that real money is used; the server rejects a Live execution without it and keeps the token unused.
- Linked stop-loss / take-profit pairs: after one half fills completely, the scheduler cancels the other. This cancellation is the only unattended Live write. Cancelling twice is harmless, so a failed or unclear cancel is tried again on later ticks, up to five times, and then reported. A partial fill is reported and the other order left for you. `PROTECTIVE_OCO=false` disables linking.
- The OAuth consent page grants order and pie preparation (`trade:write`) only when its checkbox is ticked; it starts unticked for a client that is not ChatGPT or Claude. `/health` does not say which accounts are configured.
- Pie changes (create, update, duplicate, delete) use the same one-time token and, on Live, the same second confirmation as orders. Reads are cached for 30 to 60 seconds.
- External quotes (`QUOTE_PROVIDER`) send the symbols you ask about to that provider. `QUOTE_API_KEY` stays on the server. An external price only sizes orders; review, policy and Live confirmation are unchanged.
- Price alerts only read positions and write activity events. They never place or cancel orders.
- `NOTIFY_WEBHOOK_URL` sends tickers, quantities, prices and outcomes to the endpoints you choose, over HTTPS only. An address that holds a token is never logged or stored (the store keeps a hash of it for deliveries tried again). A redirect is never followed, so an endpoint cannot pass the event on to another address; it counts as a failed delivery. Set `NOTIFY_WEBHOOK_SECRET` so the receiver can check the `X-TradePilot-Signature` header. The signature covers the body only, with no time of sending, so a captured request can be sent again: a receiver that acts on events should drop an event `id` it has already seen. A delivery an endpoint does not accept is tried again a few times over about four hours, then given up.
- Unattended execution exists only for Demo investment plans, only with `AUTOMATION_DEMO_ENABLED=true`, and goes through the same validation and policy. Live plans cannot be marked for unattended runs; this is enforced in code.

These controls reduce accidental execution risk; they do not eliminate market, broker, API or operational risk.

## Threat model and known limits

Read this before connecting a Live account. It describes where each safeguard is actually enforced.

- **The connection password is the key to the instance.** Anyone who completes the OAuth login with `APP_LOGIN_PASSWORD` receives tokens for every tool, including Live trading if Live credentials are configured. Use a long random password (`pnpm setup` generates one) and never reuse it.
- **"App-only" tools are hidden by the host, not locked by the server.** `app_prepare_order`, `app_execute_order`, and the cancellation tools are marked `visibility: ["app"]`, so a compliant host such as ChatGPT keeps them away from the model and only the widget calls them after a click. The server itself only checks that the caller holds a valid `trade:write` token. A client that holds such a token can call these tools directly, so the human-confirmation step protects against the model acting on its own, not against a stolen token. The HTTP app answers each request with a server of its own, which never learns whether the host can show its own confirmation form (MCP elicitation), so it never asks in one: where the widget is not shown, a write goes out on the model's call, after the user's yes in the conversation and the host's own approval prompt where it has one. Live still needs `liveAcknowledged`.
- **Limit what a token can do.** If you only want portfolio views, create the Trading 212 API key without order permissions. MCP clients that let you choose scopes can request only `trade:read`, in which case the write tools are not registered at all, and a backup can be exported and previewed but not imported (`manage_backup` import can replace every saved note, plan and alert, so it needs `trade:write`). Starting with Demo-only credentials is the safest way to try the project.
- **Tokens cannot be revoked one by one.** Access and refresh tokens are signed JWTs with no server-side session list. Each refresh token works once: using it issues a new one, and presenting an old one again revokes the client's refresh chain, so a copied refresh token stops working as soon as either party uses the newer one. To cut off every connected client (for example after a password leak), rotate `AUTH_SIGNING_SECRET` and `APP_LOGIN_PASSWORD`, redeploy, and reconnect ChatGPT. Refresh tokens otherwise stay valid for `REFRESH_TOKEN_TTL_SECONDS` (30 days by default).
- **Reference prices come from the caller.** Market-order sizing and the `MAX_ORDER_NOTIONAL` estimate use the `referencePrice` the model supplies, because the Trading 212 Public API has no quote endpoint. When Trading 212 reports a current price for a held position, the cap uses the higher of the two prices, so an understated reference price cannot slip past it. For an instrument you do not hold yet, the estimate is only as good as the supplied price; always read the quantity on the confirmation screen. An exchange rate passed with an order (`fxRate`) is used only for a currency your holdings price nothing in; when the quote source also has a rate, the order is valued at whichever of the two makes it larger, so a rate passed in cannot talk an order under `MAX_ORDER_NOTIONAL` or the policy's value limits.
- **Policy settings come from the server, not the model.** No tool can change them. Whoever controls the deployment's environment variables controls the policy.
- **Plan sizing uses the last position price.** Unattended Demo runs size Market buys from the broker's last price for a holding. They cannot see the live quote, which is why this mode is limited to Demo.
- **Login throttling is instance-wide.** After 8 failed password attempts in 10 minutes, all logins are paused for the rest of that window, including yours. This protects the password but means an attacker who knows your URL can briefly delay a reconnect. The OAuth endpoints read at most 64 KiB of a request body, a chunked one included (413 past that), and each process refuses a flood of sign-ins or registrations on its own before it reaches the store, so a flood does not become a rewrite of the state file per request.
- **Dynamic client registration is open.** Any caller may register an OAuth client, which is what ChatGPT needs. Registrations are rate-limited and capped at 200; when the cap is reached, clients that never completed a login are removed first, so the client you actually use is kept. The sign-in page shows the client's name, the host it will return you to and the permissions it asks for, and warns when that host is not a known ChatGPT or Claude address. Set `OAUTH_REDIRECT_HOSTS` to refuse every other host.

## Local stdio and the Claude plugin

The stdio server has no OAuth layer: anyone who can start the process already holds the Trading 212 keys in its environment. The stdio and headless servers read settings from the environment they are started with and from `.env.local` and `.env` in `TRADEPILOT_ROOT` when it is set, else in the data folder (`TRADEPILOT_DATA_DIR`, else `~/.tradepilot212`). They never read the working folder: a host starts them in whatever project is open, and a `.env` there could otherwise send the Trading 212 keys to another address (`T212_*_BASE_URL`), turn writes on, loosen the order policy or open an HTTP port. To use a clone's own `.env.local`, start them with `TRADEPILOT_ROOT=.`. The order-review, basket, plan-management and execution tools and `test_notifications` are not registered unless `TRADEPILOT_ALLOW_WRITES=true`, and Demo automation stays off without it. This is because a terminal host may not hide app-only tools from the model. If you enable writes, keep the host's per-call permission prompt for the execution tools. A host that can show forms (MCP elicitation) and renders no widget is also asked, in its own form, before each execution tool sends anything, so the send waits on the user's answer there and not on the model's word. The plugin stores API keys in the system credential store, not in settings files.

## Deployment guidance

Recommended public deployment: Cloudflare Workers with Worker Secrets. Do not put credentials in `wrangler.jsonc` or source files.

For Node/VPS/Docker, inject credentials with environment variables or a private `.env.local` file that is never copied into a public image/repository.

- The Node server listens on loopback (127.0.0.1) while `PUBLIC_BASE_URL` is a loopback address, the default included, and on every interface for a public address, for the reverse proxy or tunnel in front of it. `TRADEPILOT_HOST` sets the address outright. The Docker image sets `TRADEPILOT_HOST=0.0.0.0`, since a published port reaches the container's own interface.
- The Docker image runs as the unprivileged `node` user; only `/app/.data` is writable by it.
- The Node servers keep their state, its backup and lock, the history ledger and `audit.jsonl` readable by their owner alone (files 0600, folders TradePilot makes 0700); files from older versions are narrowed when they are next opened. `pnpm setup` writes `.env.local` the same way. Keep any `.env.local` you write yourself private too (`chmod 600`).
- `pnpm preview` answers only requests addressed to `127.0.0.1` or `localhost`, so a web page cannot reach it under a name of its own (DNS rebinding).

## Reporting a vulnerability

Please do not open a public issue containing secrets, account details, exploit payloads against a live account, or personally identifying financial data.

Use GitHub's private security advisory/reporting feature for the repository when available, or contact the repository owner privately.

## Scope

This project is not a custody service and should not be deployed as a shared multi-user service without adding a separate identity, secret-isolation and per-user authorization architecture.
