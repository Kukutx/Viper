# 故障排查

简体中文 · [English](../TROUBLESHOOTING.md)

<a id="pnpm-doctor-says-trading-212-demolive-is-missing"></a>
## `pnpm doctor` 提示缺少 Trading 212 Demo/Live

打开 `.env.local`，确认每个已配置的环境都同时填了两个值：

```env
T212_DEMO_API_KEY=...
T212_DEMO_API_SECRET=...

T212_LIVE_API_KEY=...
T212_LIVE_API_SECRET=...
```

只填了一半的一对会被拒绝。

<a id="trading-212-refuses-the-key-or-a-permission"></a>
## Trading 212 拒绝了密钥或某项权限

TradePilot 会区分两种拒绝，两种都不会重试：

- **密钥被拒绝**（401，`BROKER_UNAUTHORIZED`）：密钥或 Secret 有误、已被撤销，或者属于另一个账户（模拟盘和实盘各用各的密钥）。确认密钥是为正确的账户生成的，Secret 复制完整；如果 Secret 丢了，在 Trading 212 里新建一对 Key/Secret，填到 `T212_<DEMO|LIVE>_API_KEY` 和 `T212_<DEMO|LIVE>_API_SECRET`。
- **缺少某项权限**（403，`BROKER_FORBIDDEN`）：密钥可用，但缺少这次读取或写入需要的权限，提示里会写明是哪一项。在 Trading 212 的 API 密钥设置里为它开启，或新建一个带这项权限的密钥。在此之前只有用到它的功能会失败：缺少历史记录权限时，业绩、收入和历史页面会提示开启哪项权限，总览、持仓、配置、自选和挂单照常可用。
- **返回 403 但没说缺哪项权限**：TradePilot 不会认定缺了某项权限，因为密钥的 IP 限制也会这样拒绝。请在 Trading 212 的 API 密钥设置里同时检查密钥的权限和 IP 限制（要包含你的服务器发出请求的地址）。连接检查会把这个接口显示为没能检查，并附上这段说明。

想一次看全所有权限，可以问 *“我的 Trading 212 密钥设置好了吗？”*（`check_connection` 工具），或在自动化页面的“连接”面板点 **检查权限**，或运行 `pnpm doctor`。每项权限只发一个小请求，最近几分钟读过的直接沿用，额度用完的接口会跳过，所以不会占用其他页面的请求额度；Trading 212 返回了限流头时，还会显示每个接口剩余的请求数。报表列表每分钟只能读一次：读到的结果会保留这一分钟，所以检查之后马上申请报表会直接用它，不用再等。只要有任何请求被 401 拒绝，之前读到的结果都不再算数：检查会重新读取账户，在 Trading 212 重新接受这个密钥之前都显示密钥被拒绝。TradePilot 读取的权限：

| 权限 | 用途 |
| --- | --- |
| `account` | 账户概览：总值、现金，每个页面都要用 |
| `portfolio` | 持仓 |
| `orders:read` | 挂单和订单状态 |
| `orders:execute` | 下单、改单和撤单 |
| `history:orders` | 订单历史：成交、业绩、税务年度、交易日志复盘 |
| `history:dividends` | 分红历史：收入 |
| `history:transactions` | 入金、出金和费用：资金流水、业绩 |
| `metadata` | 标的和交易所交易时间 |
| `pies:read`、`pies:write` | 读取 Pie；新建、修改、复制和删除 Pie |

报表（CSV 导出）被拒绝时只返回“Missing Permissions”，不说缺哪项；报表包含订单、分红和资金流水，所以请检查历史记录权限。`orders:execute` 和 `pies:write` 不会用测试订单或测试修改去试：第一次下单或修改 Pie 时才知道密钥有没有这项权限。

<a id="pnpm-deploy-opens-cloudflare-login"></a>
## `pnpm deploy` 打开了 Cloudflare 登录

首次部署或 Cloudflare 凭据过期后，这是正常的。在浏览器里完成授权，脚本会继续执行。

<a id="chatgpt-cannot-connect-to-the-mcp-url"></a>
## ChatGPT 无法连接 MCP 地址

使用准确的端点：

```text
https://<worker>.<workers-subdomain>.workers.dev/mcp
```

在浏览器里检查 Worker 的健康检查端点：

```text
https://<worker>.<workers-subdomain>.workers.dev/health
```

它应该返回带 `ok: true` 的 JSON。

<a id="oauth-page-opens-but-does-not-return-to-chatgpt"></a>
## OAuth 页面打开了，但没有返回 ChatGPT

确认你运行的是最新版本的 TradePilot 212，然后重新部署：

```bash
git pull
pnpm install
pnpm deploy
```

如果 ChatGPT 缓存了旧的 OAuth 注册，再在 ChatGPT 里移除并重新连接这个自定义 App。

<a id="ui-still-looks-like-an-older-version-after-deployment"></a>
## 部署后界面看起来还是旧版本

在 ChatGPT 里重新连接或刷新这个自定义 App。即使 Worker 已经更新，ChatGPT 宿主也可能让已经渲染出来的组件实例继续存在。

<a id="app_login_password-rejected"></a>
## `APP_LOGIN_PASSWORD` 被拒绝

使用你本地 `.env.local` 里的值。如果你在本地改过它，运行 `pnpm deploy`，让 Cloudflare Worker 的 Secret 也同步更新。

<a id="live-buttons-are-unavailable"></a>
## LIVE 按钮不可用

逐项检查以下几点：

- 已配置 Live API Key 和 Secret。
- Trading 212 的 Key 有下单权限。
- ChatGPT 的 OAuth 连接授予了 `trade:write`。
- 你当前查看的是 LIVE 环境。

<a id="order-status-becomes-unknown"></a>
## 订单状态变成 `unknown`

**不要**立即重新提交订单。`unknown` 状态表示 Trading 212 可能已经收到写请求，但响应丢失或含义不明。

使用 TradePilot 提示里的 **检查状态**。它只对当前挂单和持仓做只读检查，从不重复原来的写操作。

- 找到匹配的挂单：不要再次提交订单。
- 找到与市价单相符的持仓变化：订单很可能已经执行；重试之前先在 Trading 212 的活动记录里确认。
- 没有确定的证据：保持结果为“不确定”，直接去 Trading 212 查看。

TradePilot 有意不自动重试结果不明的写操作。

<a id="cloudflare-worker-name-is-already-in-use-in-your-account"></a>
## 你的账户里已有同名 Cloudflare Worker

使用自定义名称：

```bash
pnpm deploy -- --name=my-tradepilot
```

<a id="local-chatgpt-testing"></a>
## 本地 ChatGPT 测试

使用：

```bash
pnpm dev:chatgpt
```

这会创建一个临时的 Cloudflare Quick Tunnel。每次运行地址都会变化；它用于开发，不适合长期托管。

<a id="the-stdio-or-headless-server-ignores-my-projects-env"></a>
## stdio 或无界面服务不读我项目里的 `.env`

本地服务（`plugin/server.mjs`、`mcp/server.mjs`、`pnpm stdio`、`pnpm mcp`）从不读取启动时所在目录里的 `.env`，因为宿主会在当前打开的项目里启动它们。它们先读宿主给的环境变量，再读 `.env.local` 和 `.env`：设置了 `TRADEPILOT_ROOT` 时读那里的，否则读数据目录（`~/.tradepilot212`，或 `TRADEPILOT_DATA_DIR`）里的。把配置移到那里，或者在克隆的仓库里用 `TRADEPILOT_ROOT=. pnpm stdio`（或 `pnpm mcp`；Windows 上先设置变量，PowerShell 用 `$env:TRADEPILOT_ROOT = "."`）运行。服务就绪时写到 stderr 的那一行会写明它从哪个目录读取配置。

<a id="docker-eacces-writing-appdata"></a>
## Docker：写入 `/app/.data` 时报 `EACCES`

镜像以 `node` 用户（uid 1000）运行。旧版镜像以 root 运行，它创建的卷属于 root：对这个卷运行一次 `chown -R 1000:1000`，例如 `docker run --rm -u 0 -v <volume>:/app/.data <image> chown -R 1000:1000 /app/.data`。
