# Architecture

English · [简体中文](./zh-CN/ARCHITECTURE.md)

TradePilot 212 is intentionally split into a runtime-neutral core and small platform adapters. The same trading rules and MCP surface run on Node.js and Cloudflare Workers.

## Request path

```text
MCP host
  │
  │ OAuth 2.0 + PKCE
  ▼
Hono application
  │
  ├─ OAuth / protected-resource endpoints
  └─ MCP endpoint
       │
       ▼
   TradingService
       │
       ├─ instrument resolution
       ├─ portfolio reads
       ├─ order sizing
       ├─ validation
       ├─ one-time confirmation state
       ├─ recent activity
       └─ uncertain-write verification
       │
       ▼
Trading212Client
       │
       ▼
Trading 212 Public API
```

The React MCP App UI is served as an MCP App resource. It calls app-only MCP tools for refresh, validation, confirmation, cancellation, and uncertain-write verification.

## Source layout

```text
src/
├─ adapters/                 one folder per runtime; nothing else imports from here
│  ├─ node/                  HTTP server (index.ts), atomic file store (file-state-store.ts), what the stdio and
│  │                         headless servers share: settings, state files, audit log, scheduler (local-runtime.ts),
│  │                         and pnpm backup / restore (backup-cli.ts, backup-file.ts)
│  ├─ stdio/                 local MCP over stdio (Claude Code plugin)
│  ├─ mcp/                   headless MCP server: plain tools, stdio or HTTP (docs/MCP_SERVER.md), and its settings
│  ├─ cloudflare/            the Worker, its Durable Object store and Cron Trigger
│  └─ preview/               pnpm preview: the widget in a minimal MCP Apps host on the sample account
├─ app/
│  ├─ create-app.ts          the Hono app: OAuth, the MCP endpoint, health
│  └─ services.ts            shared service wiring for every transport
├─ core/                     runtime-neutral: no Node or Workers APIs
│  ├─ setup and plumbing     config.ts (RUNTIME_ENV_NAMES, flag, the secret rule), errors.ts, state-store.ts,
│  │                         ttl-cache.ts, request-context.ts, web-utils.ts
│  ├─ Trading 212            trading212-client.ts (requests, retries, shared reads), rate-limit.ts, broker-access.ts,
│  │                         connection.ts (check_connection), sample-broker.ts (TRADEPILOT_SAMPLE_DATA)
│  ├─ orders                 trading-service.ts, policy.ts, order-confirm.ts, order-replace.ts, rebalance.ts,
│  │                         protective-links.ts, order-watch.ts, fx.ts
│  ├─ history and analytics  insights-service.ts, history-ledger.ts, analytics.ts, attribution.ts, benchmark.ts,
│  │                         dividends.ts, holding.ts, holding-risk.ts, today.ts, uk-matching.ts, action-closes.ts,
│  │                         export-csv.ts, value-history.ts, value-backfill.ts
│  ├─ prices                 quotes.ts (QUOTE_PROVIDER), price-history.ts
│  ├─ the scheduler's        automation.ts (plans), alerts.ts, account-alerts.ts, listing-watch.ts, new-listings.ts,
│  │                         goals.ts, targets.ts, digest.ts, reports.ts, notify.ts
│  ├─ TradePilot's own data  journal.ts, journal-review.ts, watchlist.ts, pies.ts, backup.ts
│  └─ MCP and sign-in        mcp.ts (tools), tool-output.ts, text-summary.ts, mcp-prompts.ts, skill-prompts.ts
│                            (generated), skill-parse.ts, resource-changes.ts, oauth.ts, oauth-page.ts
├─ shared/                   contracts, one-list constants and pure functions the server and the widget both use:
│                            contracts.ts, automation.ts, history.ts, broker-scopes.ts, corporate-actions.ts,
│                            quote-providers.ts, meta.ts, numbers.ts, time-zone.ts, and one module per feature
│                            (goal, journal, watchlist, listings, pies, backup, splits, risk, holding-risk, ...)
└─ ui/                       the React widget: App.tsx, views/, components/, lib/, i18n/, styles.css
```

## Core boundaries

### `Trading212Client`

Owns HTTP interaction with Trading 212.

- read requests have bounded retry/backoff for transient failures;
- write requests are sent exactly once;
- a write timeout or ambiguous server error becomes an unknown execution state rather than a retry;
- a 401 (`BROKER_UNAUTHORIZED`) or 403 (`BROKER_FORBIDDEN`, with the permission the answer names or, failing that, the one `shared/broker-scopes.ts` gives the operation) is never retried, and each answer is noted in `broker-access.ts` so the connection check (`connection.ts`, the `check_connection` tool, the Automation page's Connection panel and `pnpm doctor`) can report a permission without reading it again.

### `TradingService`

Owns application rules.

- resolves broker instruments;
- reads account, positions, and pending orders;
- converts flexible sizing into a quantity-based order;
- enforces configured application-level limits and broker-facing constraints that can be checked locally;
- evaluates the policy for each order at review and again before the write;
- validates baskets against one snapshot, sells first, and sends them one order at a time;
- drafts rebalance and protective-order baskets;
- issues short-lived one-time confirmations;
- records a small metadata-only activity trail;
- performs read-back verification after an ambiguous write.

`TradingService` does not perform market research and does not schedule work.

### `AutomationService`, `policy` and `rebalance`

`AutomationService` stores investment plans and runs the due-plan tick. The tick is called from the Worker's Cron Trigger and from an interval in the Node, stdio and headless servers. Due plans are announced for confirmation. Demo plans marked `autoExecute` run through `prepareBasket` and `executeBasket` when `AUTOMATION_DEMO_ENABLED=true`. `policy.ts` and `rebalance.ts` are pure functions with unit tests. See [AUTOMATION.md](./AUTOMATION.md).

### `PiesService`, `PriceAlerts`, `AccountAlerts` and notifications

`PiesService` (`pies.ts`) reads pies with short caches, because Trading 212 allows one list read every 30 seconds and one detail read every 5 seconds, and adds drift and totals. Pie changes follow the order pattern: `preparePieChange` resolves tickers, normalises shares and issues a one-time token; `executePieChange` consumes it, needs `liveAcknowledged` on Live, and sends the write once. Only the pie list marks the pies API retired, for 24 hours (`pies-retired:<account>`, the sample account apart from a real Demo account): a 410 at once, a 404 or 405 when it comes again at least three minutes after the first with no served answer between; a pie's detail or a pie change answered 404 never does, and a read with `fresh` (`list_pies`, `app_list_pies`, `check_connection`) clears the mark and asks again. Once retired, the list falls back to the cash and shares in pies from the account summary and positions, and every pie change is refused with `PIES_RETIRED` before it is sent ([PIES.md](./PIES.md#when-trading-212-retires-the-pies-api)).

`PriceAlerts` (`alerts.ts`) is checked on every scheduler tick after protective links and plans. It reads positions once per environment, evaluates each armed alert with the pure `evaluateAlert`, and writes one `price_alert_triggered` event. It never writes to the broker.

`AccountAlerts` (`account-alerts.ts`) follows it on the same tick. Value and cash alerts take the account summary once per environment (`TradingService.accountSummary` with a 30-second reuse, so a summary the tick or a dashboard just read is not asked again); day's-move alerts read `portfolioToday` together per environment at most every ten minutes, count only the holdings on its latest trading day, and use `ended` (when that day's sessions closed) to skip a session that was over before the alert was set. A fired alert writes one `account_alert_triggered` event. It never writes to the broker.

`ListingWatches` (`listing-watch.ts`) runs after them: each account with a listing alert reads the instrument list (`TradingService.instruments`, kept ten minutes) at most once an hour, keeps the tickers Trading 212 dates in the last 14 days under `listing-seen:<environment>`, and writes one `new_listings` event for the matching ones it had not seen. A failed read skips that account until the next tick.

`Goals` (`goals.ts`) keeps one investment goal per environment. It runs on the tick right after the value history, with the values just recorded, so it reads nothing: the first measure of a goal (or of a changed target) notes the milestone reached, and each higher one after that writes a `goal_milestone` event. It never writes to the broker.

`TargetAllocations` (`targets.ts`) keeps saved target weights per environment. It runs on the tick after alerts but reads the account at most once an hour per environment, compares weights with the pure `allocationDrift`, and writes an `allocation_drift` event at most once a day while the drift is over its threshold. The same drift is attached to `analyze_portfolio_allocation`. It never writes to the broker.

`OrderWatch` (`order-watch.ts`) runs on the tick right after protective links, at most every 5 minutes per environment. It keeps the open orders from the previous check in the store. For orders that have left the book, it reads the order history once with `recentOrderOutcomes`, which now also returns the average fill price and the filled value, adds up fill rows, and pages by fill time. An order whose history entry is missing or not final yet is kept for up to three checks. Each order then gets one `order_filled`, `order_partly_filled`, `order_closed` or `order_outcome_unknown` event, with the fill facts as fields so the widget can show them. Fill times are also kept under `order-fills:<env>` for the digest. It never writes to the broker. `ORDER_WATCH=false` turns it off.

`ValueHistory` (`value-history.ts`) runs on the tick after the order watch. About once an hour per environment it reads only the account summary (`TradingService.accountSummary`) and upserts the day's point under `value-history:<env>:<YYYY-MM>`. One key per month keeps every stored value well under the Durable Object value limit. `get_portfolio_performance` reads the points in its window with `points()`.

`ValueBackfill` (`value-backfill.ts`) estimates the account value on the days before `ValueHistory` began recording. It reads the account summary and positions, a year of history through `InsightsService.collect`, each instrument's closes through the price history (four at a time, within a time budget) and each currency's daily rates through the quote provider's optional `fxHistory`. The pure `estimateValues` takes today's holdings and cash back to the end of each earlier day and values them at that day's closes and rates; `checkEstimates` compares the result with the recorded days. Estimates that pass are kept with `ValueHistory.replaceEstimates` under `value-history:estimated:<series>:<YYYY-MM>`, and what the run found under `value-estimate:<series>`. `points({ estimated: true })` puts them before the account's first recorded day. `get_portfolio_performance` asks `forWindow()`, which runs it when the recorded days do not cover the period and the last run is over a day old; the scheduler's `scheduled()` stage runs it at most once a day while the record is under a year. The run also values each transfer of shares (`FOP`) at its day's close and rate (`ShareFlow`, kept with the run), and `transferFlows()` values the ones after it when the performance is read, so the time-weighted return takes them as money in or out rather than as a gain. It never writes to the broker.

`notify.ts` builds an optional `Notifications` from `NOTIFY_WEBHOOK_URL` (one or more endpoints, each with its format). `TradingService.recordActivity` passes every event to its `send`; it filters by type, writes the message in `NOTIFY_LOCALE`, lays it out per endpoint, signs each body when a secret is set, and never throws. A delivery an endpoint did not accept, and one held for `NOTIFY_QUIET_HOURS`, is kept under `notify-outbox:<event>:<endpoint hash>`, and the scheduler's last stage, `flush()`, sends what is due (held ones as one message per endpoint) and keeps what fails for its next wait. Each entry is taken with `consume` before it is sent, so two ticks never send it twice. The store holds a hash of each endpoint, never its URL.

### `InsightsService` and `analytics`

Read-only. `InsightsService` walks Trading 212's newest-first history pages within a page budget and caches them briefly. `analytics.ts` turns that data into allocation, performance, income and market-session results with pure, unit-tested functions. `readHoldingRisk` (`holding-risk.ts`) adds a year of each holding's closes from the price history to the allocation, largest first and within a few seconds, and the pure `holdingRiskOf` (`shared/holding-risk.ts`) turns them into each holding's share of the risk and the correlations. Nothing on this path can write to the broker.

### `StateStore`

Provides the small durable state API used by OAuth, confirmations, rate limits, activity, and verification records.

Node uses an atomic file-backed implementation. Cloudflare uses a named Durable Object backed by SQLite. The confirmation consume operation is atomic in both implementations. An optional `batch(writes)` puts and deletes many keys in one write (one file rewrite on Node, one SQLite transaction on Cloudflare); `writeAll` uses it where the store has it and writes one key at a time otherwise. The history ledger's chunks, the activity trim and the estimated account values are written this way. `list(prefix)` on Cloudflare reads the prefix as a range of the primary key (`prefixRange`, exact and case-sensitive like the other stores, where `LIKE` was neither) and leaves expired rows out; they are deleted at most every ten minutes rather than on every read.

### `Backups`

`backup.ts` exports and restores TradePilot's own data for one account: journal notes, targets, the watchlist, the goal, plans, price, account and listing alerts, and the daily account value. `KEY_FAMILIES` is the one table that says, for every key family the app writes, whether a backup holds it and why not; a test scans the source and fails on a family the table does not name. A backup is validated with zod (`parseBackup`) and a `schemaVersion` it does not know is refused. A restore is planned in full before anything is written, so the dry run (`preview`) and the restore report the same counts, and the restore writes the plan with one `writeAll`. Restored plans go through `assertAutoExecuteAllowed` with `autoExecute` off; the account value merges by day and is never removed, a day read from another Trading 212 account than the record's is left out, and it is never restored into another account (the other environment, or between the simulated account and a real one); restoring into the other environment needs `allowOtherEnvironment`. `MAX_BACKUP_BYTES` (shared/backup.ts) is the one size limit: the widget checks a file against it, `parseBackup` refuses a larger one with its size, and `MAX_MCP_REQUEST_BYTES` (core/mcp.ts), the request body both MCP endpoints take, is derived from it. The `manage_backup` tool, the widget's Backup panel and `pnpm backup` / `pnpm restore` (`adapters/node/backup-cli.ts`) all call it. See [AUTOMATION.md](./AUTOMATION.md#backup-and-restore).

### MCP layer

The public MCP surface has two kinds of tools:

- model-visible tools for portfolio reads, instrument resolution, trade-plan rendering, recent activity, and order review;
- app-only tools invoked by the widget: its refreshes (`app_get_*`, `app_list_*`) and the prepare, execute and verify steps of every write.

In an MCP Apps host, broker writes stay app-only. A text-only host shows the model the same steps, which it calls only after the user's yes in the conversation ([CLAUDE_PLUGIN.md](./CLAUDE_PLUGIN.md#why-order-tools-are-off-by-default)). The headless server (`createMcpServer(…, { ui: false })`) leaves out the widget's refreshes, lists the write steps as plain tools, and sends to Live only after the host's own form ([MCP_SERVER.md](./MCP_SERVER.md#orders)).

Beside the tools, `mcp-prompts.ts` offers each skill as an MCP prompt and the account's saved state (holdings, journal, targets, watchlist, goal) as resources for each account with keys, which a client can subscribe to (`resource-changes.ts` watches the store's writes and the sends to Trading 212), with completion for the prompts' account and instrument arguments. Every tool declares its `outputSchema` (`tool-output.ts`), and the server checks each result against it.

## Execution invariants

These rules are deliberate and should remain true when extending the project:

1. No scheduled or unattended path may submit a Live order. The only unattended Live write is cancelling the surviving half of a linked protective pair after the other half filled. The one unattended path, due Demo plans with `autoExecute` and `AUTOMATION_DEMO_ENABLED=true`, uses the same validation, policy and no-retry rules as a confirmed basket.
2. Preparing an order must not submit it.
3. Every order, basket, cancellation and pie write consumes a one-time confirmation.
4. A Trading 212 write request is never retried automatically, except once after a 429, which Trading 212 did not carry out.
5. An unknown write result stays unknown until a read-back check provides evidence.
6. Read-back verification never resubmits the original write.
7. Demo and Live credentials remain separate.
8. A user-facing environment switch must not silently change an already confirmed order.
9. An order that the policy blocks never receives a confirmation token, and the policy is evaluated again immediately before each write.
10. Secrets never enter structured MCP output, activity records, or Git-tracked files.

## Cloudflare adapter

The Worker adapter provides:

- static MCP App assets through the `ASSETS` binding;
- a singleton named Durable Object for instance state;
- request-derived public origin, avoiding a hard-coded personal URL;
- the same Hono application used by Node.

The deployment model is single-user. One Worker instance owns one Trading 212 credential set.

## Node adapter

The Node adapter reads local environment files, persists state under `.data/`, and appends a local JSONL audit log. It is suitable for local development or a private VPS/container deployment.

## UI principles

The UI is intentionally compact:

- account state first;
- Demo/Live status always visible;
- responsive position table/cards;
- trade plans grouped by horizon;
- secondary research details collapsed by default;
- order conversion shown before confirmation;
- stale/unknown data is surfaced rather than hidden;
- uncertain writes expose a read-only verification action;
- keyboard focus is contained within modal dialogs and Escape closes the active dialog;
- each switch of a few choices (a period, table or map, an order's side and type) is one Tab stop, with the arrow keys, Home and End moving between its choices;
- the controls the browser would draw (scrollbars, selects, checkboxes, switches, disclosures) are drawn in the widget's style and keep the system's colours in high-contrast mode;
- what the widget hands the host besides tool calls is offered only where the host says it takes it (`getHostCapabilities`): a file to save (`ui/download-file`), a question for the chat (`ui/message`, only when the reader picks one), and an account of the page in view (`ui/update-model-context`, the page's name and account and the same summary a tool result's text gives, at most 4,000 characters, sent a moment after the page settles and only when it changed). None of them trades, and the model is told nothing was traded from the page.

## Extending the project

New brokerage logic should normally enter through `TradingService` and shared contracts, not through platform adapters. New runtime support should implement `StateStore` and provide the shared Hono application with configuration, widget HTML, and optional audit hooks.

Market-data providers, research workflows, and recurring tasks should remain external to the broker bridge unless they are required for broker correctness.

### Transaction workspace

Order editing, final confirmation, and cancellation confirmation render in normal document flow rather than a fixed-position iframe overlay. This lets the MCP host measure the real content height and avoids compressed dialogs in short embedded views. If the host exposes fullscreen and the current viewport is unusually short, the UI makes a best-effort fullscreen request; the in-flow layout remains the fallback. Only one transaction step is mounted at a time, so there is no nested modal stack or duplicate scroll container.
