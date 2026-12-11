# TradePilot 212 MCP 服务（无界面版）

[English](../MCP_SERVER.md) · 简体中文

`mcp/server.mjs` 把 TradePilot 212 的交易和分析工具做成一个普通的 MCP 服务：单个文件，用 Node.js 22 及以上直接运行，不需要 `pnpm install`，没有界面组件，也没有 OAuth。任何支持 MCP 的宿主（Claude Desktop、Claude Code、Cursor、VS Code、Codex CLI、自己写的 agent）都能借它访问 Trading 212 账户。它和应用用的是同一套服务和同一层 Trading 212 API，读数、下单检查、规则限额和一次性确认令牌都是同一份代码。

| | 应用（Worker、Node、插件） | 无界面 MCP 服务 |
| --- | --- | --- |
| 界面 | MCP App 组件，加文字 | 只有文字和结构化内容 |
| 工具 | 64 个，其中 7 个是组件自己的刷新 | 57 个：模型用的全部工具，没有 `app_get_*` / `app_list_*`；关闭写操作时 35 个 |
| 传输 | 带 OAuth 的 HTTP，或 stdio | stdio，或带 Bearer 令牌的 HTTP |
| 写操作 | 在组件里确认，或在纯文字宿主里由模型调用 | `TRADEPILOT_WRITES=off`（默认）、`demo` 或 `live`（见下文） |

<a id="run-it"></a>
## 运行

```bash
# 先在示例账户上试：不需要 Trading 212 Key，不会连接 Trading 212。
TRADEPILOT_SAMPLE_DATA=true node tradepilot212/mcp/server.mjs
```

在仓库里也可以用 `pnpm mcp` 从源码运行同一个服务；用 `TRADEPILOT_ROOT=. pnpm mcp` 还会读取仓库里的 `.env.local`（Windows 上：PowerShell 用 `$env:TRADEPILOT_ROOT = "."; pnpm mcp`，cmd 用 `set "TRADEPILOT_ROOT=." && pnpm mcp`）。

<a id="claude-desktop-cursor-and-other-hosts-with-an-mcpservers-file"></a>
### Claude Desktop、Cursor 等使用 `mcpServers` 配置文件的宿主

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

Windows 上路径写成 `C:\\path\\to\\Viper\\tradepilot212\\mcp\\server.mjs`。

<a id="claude-code"></a>
### Claude Code

```bash
claude mcp add tradepilot212 --env T212_DEMO_API_KEY=… --env T212_DEMO_API_SECRET=… -- node /path/to/Viper/tradepilot212/mcp/server.mjs
```

在 Claude Code 里，[插件](./CLAUDE_PLUGIN.md)还带技能和安装表单；只想要工具时用这个无界面服务。

<a id="codex-cli"></a>
### Codex CLI

```toml
[mcp_servers.tradepilot212]
command = "node"
args = ["/path/to/Viper/tradepilot212/mcp/server.mjs"]
env = { T212_DEMO_API_KEY = "…", T212_DEMO_API_SECRET = "…" }
```

<a id="over-http"></a>
### 通过 HTTP

```bash
TRADEPILOT_MCP_TOKEN=$(openssl rand -hex 32) node tradepilot212/mcp/server.mjs --http --port=8212
```

服务监听 `http://127.0.0.1:8212/mcp`（Streamable HTTP，无状态），只响应带 `Authorization: Bearer <令牌>` 的请求；`GET /health` 用来检查是否在运行。没有 32 个字符以上的令牌就不会启动。要让别的机器访问，设置 `TRADEPILOT_MCP_HOST` 并加上 `TRADEPILOT_MCP_ALLOW_REMOTE=true`，前面再套一层 HTTPS。如果要给别人的客户端用、需要登录，请部署应用版，它有 OAuth。

<a id="settings"></a>
## 配置

服务先读启动时的环境变量，再读 `.env.local` 和 `.env`：设置了 `TRADEPILOT_ROOT` 时读那里的，否则读数据目录（`TRADEPILOT_DATA_DIR`，默认 `~/.tradepilot212`）里的；环境变量里已有的值优先。它从不读取启动时所在的目录：宿主会在当前打开的项目里启动它，那里的 `.env` 否则就能把 Trading 212 指向别的地址、打开写操作、放宽下单规则或打开 HTTP 端口。想把配置写在文件里，就放进 `~/.tradepilot212/.env.local`（只让自己可读：`chmod 600`）。应用的全部配置都适用（见 [README](../../README.zh-CN.md#常用配置)）：Trading 212 Key、`DEFAULT_TRADING_ENV`、下单规则（`MAX_ORDER_NOTIONAL`、`POLICY_APPLY_TO` 等）、行情、通知、`TIMEZONE`、`TRADEPILOT_SAMPLE_DATA`。它自己的配置：

| 变量 | 默认值 | 含义 |
| --- | --- | --- |
| `TRADEPILOT_WRITES` | `off` | `off`：只读，不列出任何下单工具，`manage_backup` 只能导出和预演备份，不能导入。`demo`：可以向模拟盘账户下单、撤单、改单、发批量订单和改 Pie，所有实盘写操作都会被拒绝。`live`：实盘也可以，但每一笔都要在宿主自己的确认框里确认。 |
| `TRADEPILOT_DATA_DIR` | `~/.tradepilot212` | 保存的状态：目标配置、提醒、交易日志、计划、历史账本和 `audit.jsonl`，都只有你自己可读；没有设置 `TRADEPILOT_ROOT` 时也从这里读 `.env.local` 和 `.env`。Claude Code 插件把状态放在它自己的插件数据目录里；要共用同一份日志和计划，就让两边指向同一个目录。 |
| `TRADEPILOT_ROOT` | — | 改从这个目录读取 `.env.local` 和 `.env`，不再读数据目录，比如用 `pnpm mcp` 运行仓库时设为 `.`。只在宿主启动服务的环境里设置。 |
| `TRADEPILOT_MCP_PORT`、`--http`、`--port=` | stdio | 改用 HTTP，监听这个端口（只写 `--http` 时是 8212）。 |
| `TRADEPILOT_MCP_TOKEN` | — | HTTP 要求的 Bearer 令牌，至少 32 个字符。 |
| `TRADEPILOT_MCP_HOST` | `127.0.0.1` | HTTP 监听的地址。不是本机回环地址时，还要设置 `TRADEPILOT_MCP_ALLOW_REMOTE=true`。 |

无人值守的模拟盘计划（`AUTOMATION_DEMO_ENABLED=true`）只在打开写操作时运行。

<a id="orders"></a>
## 下单

流程和应用一样，只是由模型分两步调用：`review_*` 工具和 `plan_portfolio_rebalance` 只起草，不发送；`app_prepare_*` 按账户和规则校验草稿，返回一次性令牌（仍然没有发送）；`app_execute_*` 发送一次，绝不自动重试。结果不确定的写操作用 `app_verify_unknown_execution` 核对。

- **模拟盘**（`TRADEPILOT_WRITES=demo` 或 `live`）：stdio 模式下，能弹表单（MCP elicitation）的宿主在发送前先问用户；不能弹的宿主依靠模型的转述和宿主自己对工具调用的审批。HTTP 模式下从不弹表单（见实盘），所以模拟盘写操作总是凭模型的调用发送，服务给模型的说明里也这样写。
- **实盘**（只有 `TRADEPILOT_WRITES=live`）：只有用户在宿主自己的确认框里勾选“确认发送”和“我明白这会使用真实资金”后才发送。模型不能代替用户：只传 `liveAcknowledged` 不够，不能弹表单的宿主会收到 `CONFIRMATION_UNAVAILABLE`。HTTP 模式下每个请求单独处理，无法弹确认框，所以 HTTP 永远不会向实盘发送。
- 同一个数据目录里由其他进程生成的令牌（比如开了实盘的插件）在这里会再检查一次：只允许模拟盘的服务不会发送它。

被拒绝时返回带错误码的工具错误：`LIVE_WRITES_DISABLED`、`CONFIRMATION_UNAVAILABLE`、`CONFIRMATION_DECLINED`，以及应用本身的错误码（`POLICY_BLOCKED`、`LIVE_ACK_REQUIRED`、`BROKER_UNAUTHORIZED`、带缺失权限的 `BROKER_FORBIDDEN`、`PIES_RETIRED` 等）。

<a id="what-it-serves"></a>
## 提供的内容

- 工具：账户（总览、当日涨跌、持仓、挂单、历史、现金、收入、税务年度）、分析（配置与风险、对比基准的业绩、收益归因、交易计划、按目标再平衡、报价和交易时间）、保存的状态（目标配置、投资目标、自选、价格/账户/新上市提醒、交易日志、定投计划）及其备份与恢复（`manage_backup`，见 [AUTOMATION.md](./AUTOMATION.md#backup-and-restore)）、连接检查（`check_connection`：Trading 212 是否接受密钥、缺少哪些权限，见 [TROUBLESHOOTING.md](./TROUBLESHOOTING.md#trading-212-refuses-the-key-or-a-permission)），以及打开写操作后的上述下单流程。每个结果都有给模型看的文字摘要，以及带 `outputSchema` 的 `structuredContent`。
- 资源：`tradepilot://<demo|live>/holdings`、`journal`、`targets`、`watchlist` 和 `goal`，stdio 下支持订阅。
- 提示词：插件的技能（组合复盘、每日简报、风险检查、再平衡、交易日志、订单跟进、税务年度）。

<a id="build"></a>
## 构建

`pnpm build:plugin` 会在插件包旁边生成 `mcp/server.mjs`；提交的文件过期时 CI 会失败。`pnpm smoke:mcp` 在空目录里分别通过 stdio 和 HTTP 启动这个包，在示例账户上做冒烟检查。入口是 `src/adapters/mcp/index.ts`；让工具变成普通 MCP 工具的是 `src/core/mcp.ts` 里的 `createMcpServer(…, { ui: false })`。
