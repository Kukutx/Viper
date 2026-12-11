# 架构

简体中文 · [English](../ARCHITECTURE.md)

TradePilot 212 有意拆成一个与运行时无关的核心和几个小的平台适配器。同一套交易规则和 MCP 接口既能跑在 Node.js 上，也能跑在 Cloudflare Workers 上。

<a id="request-path"></a>
## 请求路径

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

React MCP App 界面作为 MCP App 资源提供。它调用仅 App 可见的 MCP 工具来完成刷新、校验、确认、撤单和不确定写入的核对。

<a id="source-layout"></a>
## 源码结构

```text
src/
├─ adapters/                 每个运行时一个目录；其他代码不从这里导入
│  ├─ node/                  HTTP 服务器（index.ts）、原子写入的文件存储（file-state-store.ts）、stdio 和无界面
│  │                         服务器共用的设置、状态文件、审计日志和调度器（local-runtime.ts），
│  │                         以及 pnpm backup / restore（backup-cli.ts、backup-file.ts）
│  ├─ stdio/                 通过 stdio 的本地 MCP（Claude Code 插件）
│  ├─ mcp/                   无界面 MCP 服务器：纯工具，stdio 或 HTTP（docs/MCP_SERVER.md），及其设置
│  ├─ cloudflare/            Worker、它的 Durable Object 存储和 Cron Trigger
│  └─ preview/               pnpm preview：在示例账户上用最小的 MCP Apps 宿主展示组件
├─ app/
│  ├─ create-app.ts          Hono 应用：OAuth、MCP 接口、健康检查
│  └─ services.ts            所有传输方式共用的服务组装
├─ core/                     与运行时无关：不用 Node 或 Workers 的 API
│  ├─ 配置与基础             config.ts（RUNTIME_ENV_NAMES、flag、密钥规则）、errors.ts、state-store.ts、
│  │                         ttl-cache.ts、request-context.ts、web-utils.ts
│  ├─ Trading 212            trading212-client.ts（请求、重试、共享读取）、rate-limit.ts、broker-access.ts、
│  │                         connection.ts（check_connection）、sample-broker.ts（TRADEPILOT_SAMPLE_DATA）
│  ├─ 订单                   trading-service.ts、policy.ts、order-confirm.ts、order-replace.ts、rebalance.ts、
│  │                         protective-links.ts、order-watch.ts、fx.ts
│  ├─ 历史与分析             insights-service.ts、history-ledger.ts、analytics.ts、attribution.ts、benchmark.ts、
│  │                         dividends.ts、holding.ts、holding-risk.ts、today.ts、uk-matching.ts、action-closes.ts、
│  │                         export-csv.ts、value-history.ts、value-backfill.ts
│  ├─ 价格                   quotes.ts（QUOTE_PROVIDER）、price-history.ts
│  ├─ 调度器的任务           automation.ts（计划）、alerts.ts、account-alerts.ts、listing-watch.ts、new-listings.ts、
│  │                         goals.ts、targets.ts、digest.ts、reports.ts、notify.ts
│  ├─ TradePilot 自己的数据  journal.ts、journal-review.ts、watchlist.ts、pies.ts、backup.ts
│  └─ MCP 与登录             mcp.ts（工具）、tool-output.ts、text-summary.ts、mcp-prompts.ts、skill-prompts.ts
│                            （生成的）、skill-parse.ts、resource-changes.ts、oauth.ts、oauth-page.ts
├─ shared/                   服务器和组件共用的契约、唯一列表常量和纯函数：
│                            contracts.ts、automation.ts、history.ts、broker-scopes.ts、corporate-actions.ts、
│                            quote-providers.ts、meta.ts、numbers.ts、time-zone.ts，以及每个功能一个模块
│                            （goal、journal、watchlist、listings、pies、backup、splits、risk、holding-risk 等）
└─ ui/                       React 组件：App.tsx、views/、components/、lib/、i18n/、styles.css
```

<a id="core-boundaries"></a>
## 核心边界

<a id="trading212client"></a>
### `Trading212Client`

负责和 Trading 212 之间的 HTTP 交互。

- 读请求遇到临时故障时，有次数受限的重试和退避；
- 写请求只发送一次；
- 写请求超时或服务端返回含糊的错误时，结果记为“执行状态未知”，而不是重试；
- 401（`BROKER_UNAUTHORIZED`）或 403（`BROKER_FORBIDDEN`，带上回复里写明的权限，没写明时取 `shared/broker-scopes.ts` 为这个操作列出的权限）都不会重试；每次回复都会记到 `broker-access.ts`，这样连接检查（`connection.ts`、`check_connection` 工具、自动化页面的“连接”面板和 `pnpm doctor`）不用再读一次就能报告某项权限。

<a id="tradingservice"></a>
### `TradingService`

负责应用层规则。

- 解析券商标的；
- 读取账户、持仓和挂单；
- 把灵活的下单规模换算成按股数下的订单；
- 执行配置的应用层限制，以及能在本地检查的券商侧约束；
- 每笔订单在检查时评估一次规则，写入前再评估一次；
- 用同一份账户快照校验批量订单，先卖后买，并逐笔发送；
- 起草再平衡和保护性订单的批量订单；
- 签发短期有效的一次性确认；
- 记录一份只含元数据的简短操作记录；
- 写入结果不明确时做回读核对。

`TradingService` 不做市场研究，也不安排定时任务。

<a id="automationservice-policy-and-rebalance"></a>
### `AutomationService`、`policy` 和 `rebalance`

`AutomationService` 保存投资计划，并运行到期计划的定时检查。这个检查由 Worker 的 Cron Trigger 调用，在 Node、stdio 和无界面服务里则由定时器调用。到期的计划会提示你确认。标记了 `autoExecute` 的模拟盘计划，在 `AUTOMATION_DEMO_ENABLED=true` 时通过 `prepareBasket` 和 `executeBasket` 执行。`policy.ts` 和 `rebalance.ts` 是带单元测试的纯函数。见 [AUTOMATION.md](./AUTOMATION.md)。

<a id="piesservice-pricealerts-accountalerts-and-notifications"></a>
### `PiesService`、`PriceAlerts`、`AccountAlerts` 和通知

`PiesService`（`pies.ts`）读取 Pie 时使用短时缓存，因为 Trading 212 每 30 秒只允许读一次列表、每 5 秒只允许读一次详情；它还会算出偏离和合计。Pie 的变更沿用下单的流程：`preparePieChange` 解析 ticker、规整各成分占比并签发一次性令牌；`executePieChange` 消耗这个令牌，在实盘上还需要 `liveAcknowledged`，然后只发送一次写请求。只有 Pie 列表会把 Pie 接口标记为已停用 24 小时（`pies-retired:<账户>`，示例账户和 Trading 212 真正的模拟盘账户分开）：返回 410 时立即标记，返回 404 或 405 时要在第一次之后至少三分钟再次出现、中间没有正常返回才标记；某个 Pie 的详情或某次 Pie 修改返回 404 都不会标记，带 `fresh` 的读取（`list_pies`、`app_list_pies`、`check_connection`）会清除标记并重新检查。标记之后，列表改为显示账户概览和持仓里 Pie 中的现金和股数，所有 Pie 修改都会在发送前以 `PIES_RETIRED` 拒绝（见 [PIES.md](./PIES.md#when-trading-212-retires-the-pies-api)）。

`PriceAlerts`（`alerts.ts`）在每次定时检查中、处理完联动保护单和计划之后运行。它每个环境只读一次持仓，用纯函数 `evaluateAlert` 评估每个已启用的提醒，并写入一条 `price_alert_triggered` 事件。它从不向券商写入。

`AccountAlerts`（`account-alerts.ts`）在同一次检查中紧随其后。账户总值和现金提醒每个环境只取一次账户概要（`TradingService.accountSummary`，30 秒内复用，所以刚被定时检查或仪表盘读过的概要不会再请求一次）；当日涨跌提醒每个环境最多每十分钟一起读一次 `portfolioToday`，只计算其最近一个交易日的持仓，并用 `ended`（当天交易时段结束的时间）跳过提醒设置之前就已结束的交易时段。提醒触发时写入一条 `account_alert_triggered` 事件。它从不向券商写入。

`ListingWatches`（`listing-watch.ts`）随后运行：开启了上架提醒的每个账户最多每小时读一次标的列表（`TradingService.instruments`，缓存十分钟），把 Trading 212 标注在最近 14 天上架的代码记在 `listing-seen:<environment>` 下，对其中没见过且符合条件的写一条 `new_listings` 事件。读取失败的账户等下一次调度再试。

`Goals`（`goals.ts`）按环境保存一个投资目标。它在定时检查中紧跟在市值记录之后，使用刚记下的市值，所以不额外读取：第一次衡量某个目标（或修改过的目标金额）时只记下已达到的节点，之后每达到更高的节点就写一条 `goal_milestone` 事件。它从不向券商写入。

`TargetAllocations`（`targets.ts`）按环境保存目标权重。它在定时检查中排在提醒之后，但每个环境每小时最多读一次账户，用纯函数 `allocationDrift` 比较权重；偏离超过阈值期间，每天最多写一条 `allocation_drift` 事件。同样的偏离也会附在 `analyze_portfolio_allocation` 的结果里。它从不向券商写入。

`OrderWatch`（`order-watch.ts`）在定时检查中紧接联动保护单之后运行，每个环境最多每 5 分钟一次。它把上一次检查时的挂单保存在存储里。对已经离开订单簿的订单，它用 `recentOrderOutcomes` 读一次订单历史（现在也会返回成交均价和成交金额），把成交记录逐行相加，并按成交时间翻页。历史里找不到、或者还没有最终结果的订单，最多再保留三次检查。之后每笔订单得到一条 `order_filled`、`order_partly_filled`、`order_closed` 或 `order_outcome_unknown` 事件，成交信息作为字段附上，方便组件显示。成交时间还会保存在 `order-fills:<env>` 下，供每日摘要使用。它从不向券商写入。`ORDER_WATCH=false` 可以关闭它。

`ValueHistory`（`value-history.ts`）在定时检查中排在订单跟踪之后。每个环境大约每小时一次，它只读取账户概要（`TradingService.accountSummary`），把当天的数据点更新写入 `value-history:<env>:<YYYY-MM>`。每月一个键，保证每个存储值都远低于 Durable Object 的单值上限。`get_portfolio_performance` 用 `points()` 读取时间范围内的数据点。

`ValueBackfill`（`value-backfill.ts`）估算 `ValueHistory` 开始记录之前那些日子的账户市值。它读取账户概要和持仓，通过 `InsightsService.collect` 读取一年的历史，通过价格历史读取每个标的的收盘价（每次四个，有时间限制），并通过行情源可选的 `fxHistory` 读取每种货币的每日汇率。纯函数 `estimateValues` 把今天的持仓和现金倒推到之前每一天结束时，按当天的收盘价和汇率估值；`checkEstimates` 把结果与记录日比较。通过核对的估算值由 `ValueHistory.replaceEstimates` 保存在 `value-history:estimated:<series>:<YYYY-MM>`，本次估算的结果保存在 `value-estimate:<series>`。`points({ estimated: true })` 把它们排在该账户第一个记录日之前。`get_portfolio_performance` 调用 `forWindow()`：记录日没有覆盖所选区间、且上次估算已超过一天时就会估算；记录不满一年时，调度器的 `scheduled()` 阶段每天最多估算一次。每次估算还会按当天的收盘价和汇率给每笔股份转仓（`FOP`）估值（`ShareFlow`，随本次估算的结果保存），读取收益数据时由 `transferFlows()` 给之后发生的转仓估值，这样时间加权收益把它们当作投入或取出的钱，而不是盈亏。它从不向券商写入。

`notify.ts` 根据 `NOTIFY_WEBHOOK_URL`（一个或多个地址，各有自己的格式）构建一个可选的 `Notifications`。`TradingService.recordActivity` 会把每个事件交给它的 `send`；它按类型过滤，用 `NOTIFY_LOCALE` 的语言书写，按每个地址排版，设置了密钥时对每个消息体签名，并且从不抛出错误。某个地址没有接收的通知，以及因 `NOTIFY_QUIET_HOURS` 暂存的通知，保存在 `notify-outbox:<事件>:<地址哈希>` 下；定时任务的最后一步 `flush()` 发送到期的通知（暂存的按地址合成一条），失败的留到下一次等待。每条在发送前先用 `consume` 取出，所以两次定时任务不会重复发送。存储里只保存每个地址的哈希，从不保存 URL。

<a id="insightsservice-and-analytics"></a>
### `InsightsService` 和 `analytics`

只读。`InsightsService` 在页数预算内翻阅 Trading 212 由新到旧排列的历史记录，并做短时缓存。`analytics.ts` 用带单元测试的纯函数，把这些数据算成仓位配置、收益、收入和交易时段结果。`readHoldingRisk`（`holding-risk.ts`）从价格历史中为配置补上每个持仓过去一年的收盘价，从最大的持仓开始，在几秒内完成；纯函数 `holdingRiskOf`（`shared/holding-risk.ts`）再据此算出每个持仓的风险占比和相关系数。这条路径上的任何部分都不能向券商写入。

<a id="statestore"></a>
### `StateStore`

提供一个小型持久化状态 API，供 OAuth、确认、限流、操作记录和核对记录使用。

Node 使用基于文件、原子写入的实现。Cloudflare 使用一个以 SQLite 为后端的命名 Durable Object。两种实现中，“消耗确认”这一操作都是原子的。可选的 `batch(writes)` 能在一次写入里存入和删除多个键（Node 上只重写一次文件，Cloudflare 上是一个 SQLite 事务）；`writeAll` 在存储支持时使用它，不支持时逐个键写入。历史记录账本的分块、活动记录的裁剪和估算的账户价值都这样写入。Cloudflare 上的 `list(prefix)` 把前缀当作主键的一个范围来读（`prefixRange`，与其他存储一样精确且区分大小写，`LIKE` 两者都做不到），并跳过已过期的行；过期的行最多每十分钟删除一次，而不是每次读取都删。

<a id="backups"></a>
### `Backups`

`backup.ts` 负责导出和恢复一个账户在 TradePilot 里的数据：交易日志、目标权重、自选列表、投资目标、定投计划、价格提醒、账户提醒、上架提醒和每日账户价值。`KEY_FAMILIES` 是唯一的一张表，列出应用写入的每一类键是否进入备份，不进入的写明原因；有一个测试会扫描源代码，遇到表里没有的键类就失败。备份用 zod 校验（`parseBackup`），不认识的 `schemaVersion` 会被拒绝。恢复在写入任何数据之前就完整算好要做的改动，所以预演（`preview`）和真正恢复报告的数量一致，恢复时用一次 `writeAll` 写入。恢复的计划会关闭 `autoExecute` 并通过 `assertAutoExecuteAllowed`；账户价值按天合并，不会被删除，来自另一个 Trading 212 账户的日期会被跳过，也永远不会恢复到另一个账户（另一个环境，或示例账户和真实账户之间）；恢复到另一个环境需要 `allowOtherEnvironment`。`MAX_BACKUP_BYTES`（shared/backup.ts）是唯一的大小上限：界面用它检查文件，`parseBackup` 拒绝更大的备份并说明大小，两个 MCP 接口接收的请求体上限 `MAX_MCP_REQUEST_BYTES`（core/mcp.ts）也由它算出。`manage_backup` 工具、界面里的备份面板和 `pnpm backup` / `pnpm restore`（`adapters/node/backup-cli.ts`）都调用它。详见 [AUTOMATION.md](./AUTOMATION.md#backup-and-restore)。

<a id="mcp-layer"></a>
### MCP 层

公开的 MCP 接口有两类工具：

- 模型可见的工具，用于读取组合、解析标的、展示交易计划、查看近期操作和复核订单；
- 仅 App 可见的工具，由组件调用：它的刷新（`app_get_*`、`app_list_*`），以及每种写操作的准备、执行和核对步骤。

在 MCP Apps 宿主里，券商写操作始终只对 App 可见。纯文本宿主会把同样的步骤交给模型，模型只有在用户于对话中明确同意后才调用（[CLAUDE_PLUGIN.md](./CLAUDE_PLUGIN.md#why-order-tools-are-off-by-default)）。无界面服务（`createMcpServer(…, { ui: false })`）去掉组件自己的刷新，把写操作的步骤列为普通工具，并且只有在宿主自己的确认框里确认后才向实盘发送（[MCP_SERVER.md](./MCP_SERVER.md#orders)）。

除了工具，`mcp-prompts.ts` 还把每个 skill 作为 MCP prompt 提供，并为每个配置了密钥的账户，把账户保存的状态（持仓、交易日志、目标配置、自选列表、投资目标）作为资源提供，客户端可以订阅这些资源（`resource-changes.ts` 监听存储的写入和发往 Trading 212 的操作），同时为 prompt 的账户和标的参数提供自动补全。每个工具都声明了 `outputSchema`（`tool-output.ts`），服务器会按它检查每个结果。

<a id="execution-invariants"></a>
## 执行不变量

以下规则是有意为之的，扩展项目时应当继续成立：

1. 任何定时或无人值守的路径都不得提交实盘订单。唯一的实盘无人值守写操作，是联动的一对保护单中一张成交后，撤销剩下的那张。唯一的无人值守下单路径——带 `autoExecute` 且 `AUTOMATION_DEMO_ENABLED=true` 的到期模拟盘计划——使用与已确认批量订单相同的校验、规则和不重试规则。
2. 准备订单不得提交订单。
3. 每一次下单、批量订单、撤单和 Pie 写操作都要消耗一次性确认。
4. Trading 212 写请求从不自动重试，唯一的例外是收到 429 后重发一次，因为 Trading 212 并没有执行那次请求。
5. 结果未知的写操作保持“未知”，直到回读检查提供证据。
6. 回读核对从不重新提交原来的写请求。
7. 模拟盘和实盘凭据保持独立。
8. 面向用户的环境切换不得悄悄改动已经确认的订单。
9. 被规则拦下的订单永远拿不到确认令牌，并且每次写入前会立即再评估一次规则。
10. 密钥永远不会进入结构化 MCP 输出、操作记录或 Git 跟踪的文件。

<a id="cloudflare-adapter"></a>
## Cloudflare 适配器

Worker 适配器提供：

- 通过 `ASSETS` 绑定提供的静态 MCP App 资源；
- 一个单例的命名 Durable Object，用于保存实例状态；
- 从请求推导出的公网地址，避免写死个人 URL；
- 与 Node 相同的 Hono 应用。

部署模型是单用户的。一个 Worker 实例只拥有一组 Trading 212 凭据。

<a id="node-adapter"></a>
## Node 适配器

Node 适配器读取本地环境文件，把状态保存在 `.data/` 下，并追加写入本地 JSONL 审计日志。它适合本地开发，或部署在私有 VPS/容器上。

<a id="ui-principles"></a>
## 界面原则

界面有意保持紧凑：

- 账户状态放在最前；
- 模拟盘/实盘状态始终可见；
- 持仓表格/卡片自适应；
- 交易计划按期限分组；
- 次要的研究细节默认折叠；
- 确认前展示订单的换算过程；
- 过期或未知的数据会明确显示，而不是隐藏；
- 不确定的写操作提供只读核对操作；
- 键盘焦点限制在模态对话框内，按 Escape 关闭当前对话框；
- 只有几个选项的切换（时间段、列表或热力图、订单的方向和类型）只占一个 Tab 位置，用方向键、Home 和 End 在选项之间切换；
- 浏览器原本自己绘制的控件（滚动条、下拉框、复选框、开关、折叠面板）都按组件的样式绘制，在高对比度模式下使用系统颜色；
- 除了工具调用，组件交给宿主的东西只在宿主声明支持时才提供（`getHostCapabilities`）：要保存的文件（`ui/download-file`）、发到对话里的问题（`ui/message`，只在读者选了一个问题时发送），以及当前页面的说明（`ui/update-model-context`：页面名称、账户，以及和工具结果文字相同的摘要，最多 4000 字符；页面稳定片刻后才发送，内容没变就不发）。这些都不会交易，模型也会被告知没有从页面上做过交易。

<a id="extending-the-project"></a>
## 扩展项目

新的券商逻辑通常应通过 `TradingService` 和共享契约加入，而不是放进平台适配器。新的运行时支持应实现 `StateStore`，并为共享的 Hono 应用提供配置、组件 HTML 和可选的审计钩子。

行情数据源、研究流程和定期任务应留在券商桥接层之外，除非券商操作的正确性需要它们。

<a id="transaction-workspace"></a>
### 交易工作区

订单编辑、最终确认和撤单确认都在正常文档流中渲染，而不是用固定定位的 iframe 浮层。这样 MCP 宿主能测量真实内容高度，在较矮的嵌入视图中也不会把对话框压扁。如果宿主支持全屏而当前视口特别矮，界面会尽量请求全屏；文档流布局仍是兜底方案。同一时间只挂载一个交易步骤，所以不会出现嵌套的模态层，也不会有重复的滚动容器。
