# TradePilot 212

简体中文 · [English](./README.md)

TradePilot 212 是一个面向 Trading 212 Invest 的自托管 MCP 应用。它把个人 Trading 212 账户接入 ChatGPT 或 Claude，提供确定性的收益、分红、费用和仓位配置分析，以及再平衡、保护性止损止盈和定投计划，所有下单都经过可配置的规则引擎。它还提供简洁的持仓与交易计划界面。实盘的每一次券商写操作仍然需要你明确确认。

每个部署实例只属于一个用户。Trading 212 凭据保存在你自己的环境里，仓库维护者不运行共享的券商后端。

## 设计目标

- **以对话为主**：ChatGPT、Claude 和 Claude Code 里都能用，平时直接说股票代码、公司名、金额、比例或准确股数即可。
- **执行边界清楚**：分析和订单准备都是只读的；只有你确认之后才会写入券商：在组件里确认，或者在没有组件的宿主里，在对话中确认并通过宿主自己的提示或确认框。
- **默认自托管**：推荐用 Cloudflare Workers 托管，也支持 Node.js 和 Docker/VPS。
- **运行面小**：Worker 只负责账户访问、标的解析、校验、状态和执行；市场研究与定时任务不放进券商桥接层。
- **失败可恢复**：写入结果不确定时从不自动重试，可以对照券商当前状态核对。
- **界面可移植**：内嵌/全屏自适应布局；订单工作区使用正常文档流，不依赖固定的 iframe 浮层；提供英文和简体中文，语言注册表可扩展。

**先试用：** 打开示例数据，不需要 Trading 212 Key 就能在示例账户上体验全部功能，然后再接入你的模拟盘账户。见 [docs/zh-CN/TRY_IT.md](./docs/zh-CN/TRY_IT.md)。docs/ 里的每篇指南都有简体中文版，在 [docs/zh-CN](./docs/zh-CN/)。

## 功能

- Trading 212 Invest 账户概览、持仓、挂单和近期 TradePilot 操作记录
- 持仓可以看可排序的列表（按市值、当日涨跌、盈亏或名称），也可以看热力图：每个持仓一块，面积按市值，颜色按当日涨跌或买入以来的收益；点一块就进入该持仓的页面（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#the-holdings-map)）
- 每个持仓和整个账户的当日涨跌：现价对比前一交易日收盘价，盈亏换算成账户币种，当天买卖的股数按成交价计算；开盘前和周末显示上个交易日的涨跌。看板开着、持仓所在的市场开盘时，每分钟自己刷新一次，变动的数字会闪一下。每个标的的页面也显示它自己的当日涨跌，每日摘要开头就是它（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#the-days-move)）
- 每个持仓一页：持仓和占账户比例，过去一年日线收盘价走势图（标出你的买卖点和成本价，挂着的止损单、限价单和提醒价画成横线），同样价位的价格阶梯，过去一年的成交和分红，以及它的交易日志
- 自选列表：持有和没持有的标的都能加，显示现价、一天/一个月/三个月/一年的涨跌、三个月走势小图、在 12 个月区间里的位置、最近一笔挂单或提醒、加入以来的涨跌和你的备注；可以从搜索或任意标的的页面加入（[docs/zh-CN/WATCHLIST.md](./docs/zh-CN/WATCHLIST.md)）
- 交易日志：每笔交易的理由，下单时写，或事后写在成交上，之后再写复盘；保存在 TradePilot 里并关联 Trading 212 订单。“日志”标签页把每条理由和这笔交易之后的走势对照，按标签统计你的判断有多少次对了（[docs/zh-CN/JOURNAL.md](./docs/zh-CN/JOURNAL.md)）
- 基于 Trading 212 历史数据计算收益、分红和利息收入、交易费用、成交记录（含已撤销和被拒的订单）、逐笔分红与资金流水，以及仓位配置和集中度（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md)）
- 在对话里跟进订单：单个订单的状态和成交明细；撤单在组件里打开，由你确认
- 交易时段感知：休市时下市价单会提示订单将排队到下次开盘
- 规则引擎：单一持仓占比上限、每日下单笔数和金额预算、标的和品种白名单/黑名单、休市禁止市价单、参考价时效（[docs/zh-CN/AUTOMATION.md](./docs/zh-CN/AUTOMATION.md#policy-engine)）
- 批量订单：最多 20 笔订单一起校验、一次确认，先卖后买，遇到结果不确定的订单就停止
- 按目标权重再平衡：根据券商价格和可用现金算出交易数量；目标可以在组件里设置（手动输入，或填入今天的权重、等权重、风险平价权重，还可以搜索添加还没持有的标的，边输入边算出这组目标下的波动率），也可以让助手设置；保存的目标在组件里显示偏离，偏离超过阈值时提醒，一键再平衡（全部调到目标，或只调偏离超过阈值的），或者只买不卖，把闲置现金投给低配的目标；调仓计划、偏离和目标表单都会说明再平衡要买卖什么，以及按 Trading 212 的 0.15% 换汇费大约是多少（[docs/zh-CN/AUTOMATION.md](./docs/zh-CN/AUTOMATION.md#saved-targets-and-drift-notices)）
- 券商原生止损和止盈单（GTC，撤销前有效），两张联动：一张成交后 TradePilot 撤掉另一张
- 挂单成交通知，包括在 Trading 212 App 里下的单：全部成交（附均价）、部分成交、未成交就关闭，写进操作记录并推送到 webhook（[docs/zh-CN/AUTOMATION.md](./docs/zh-CN/AUTOMATION.md#order-fill-notices)）
- 定投计划：每个工作日、每周、每两周或每月（任意一天，或月末），在计划自己时区的某个整点到期，到期后等你确认；每一项可以用市价单，或用限价单封顶以防跳空，也可以把一笔金额按保存的目标权重分配，最低配的买得最多；模拟盘计划可以选择无人值守执行；计划可以在组件的“自动化”页新建、修改、暂停或打开复核，也可以在对话里操作
- Trading 212 Pie：每个 Pie 的市值、收益、分红、目标进度，以及每个成分偏离目标多少；确认后可新建、修改、复制和删除 Pie；如果 Trading 212 停用已弃用的 Pie 接口，页面仍会显示账户里 Pie 中的现金和股数（[docs/zh-CN/PIES.md](./docs/zh-CN/PIES.md)）
- 价格提醒，可设在持仓或任何能取到报价的标的上：高于或低于某价格、当日相对前收盘任一方向涨跌超过一定比例（每个交易日自动重新启用）、从最高点回撤一定比例、相对成本价盈利或亏损一定比例，每分钟检查
- 账户提醒：账户总值或可用现金达到或高于、达到或低于某个金额，或整个账户单日任一方向涨跌达到一定比例；在“自动化”页添加，也可以直接让助手设置（[docs/zh-CN/AUTOMATION.md](./docs/zh-CN/AUTOMATION.md#account-alerts)）
- 在宿主支持的地方，组件和对话互通：**提问**把关于当前页面的问题发到对话里；**保存**把持仓、成交、资金流水或税年导出为 CSV（Excel 打开中文不乱码）或 JSON；模型也会知道你正在看哪一页、页面上显示了什么，问“这个为什么跌了”不用再解释
- 内置示例账户（`TRADEPILOT_SAMPLE_DATA=true`），不需要 API Key 就能试用全部功能（[docs/zh-CN/TRY_IT.md](./docs/zh-CN/TRY_IT.md)）
- 未持有标的的报价，行情源可插拔（默认免费的 Stooq，也可以用你自己的 Finnhub、Twelve Data 或 Alpha Vantage Key），供价格提醒、定投、再平衡和日志复盘使用
- 可选的 webhook 通知（Slack、Discord、Telegram、ntfy、Bark 或你自己的接口）：计划到期、订单发出、成交、价格和账户提醒、结果不确定时都会推送；还可以每天推一条账户摘要，包括当日涨跌、上次摘要以来到账的分红和未来一周预计的分红
- 组件里的自动化总览：定投计划、价格和账户提醒、联动的止损止盈、今日额度使用和各项设置
- 连接检查（`check_connection`、“自动化”页的“连接”面板和 `pnpm doctor`）：Trading 212 是否接受 API Key，哪些权限正常、哪些缺少，以及每个接口剩余的请求数；每项权限只发一个低成本的读取请求，从不发测试订单。Key 被拒绝和缺少权限各有各的提示，写明要在 Trading 212 里改什么（[docs/zh-CN/TROUBLESHOOTING.md](./docs/zh-CN/TROUBLESHOOTING.md#trading-212-refuses-the-key-or-a-permission)）
- 根据每个持仓过去 12 个月的派息，预计未来 12 个月的分红收入，做成分红日历（本月已到账和每月预计金额），列出每笔预计分红的大概日期，持仓页上也有它接下来的分红
- 账户市值走势图，来自 TradePilot 自己每天的记录（Trading 212 的 API 没有历史市值）；开始记录之前的一年根据交易历史和每日收盘价估算，画成虚线，并与有记录的日子核对（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#estimated-values)）
- 备份与恢复只有 TradePilot 保存的数据（交易日志、目标权重、自选列表、投资目标、定投计划、各类提醒和每日账户价值），存成一个 JSON 文件；可以在“自动化”页、用 `manage_backup` 工具，或在本地服务器上用 `pnpm backup` / `pnpm restore` 操作；恢复前会先预演，恢复的计划也不会变成无人值守执行（[docs/zh-CN/AUTOMATION.md](./docs/zh-CN/AUTOMATION.md#backup-and-restore)）
- 时间加权收益和同期指数基金对比：默认标普 500，也可以选你持有或自选里的任意 ETF，在收益图上画成第二条线，并给出相差多少个百分点（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md)）
- “业绩”页的风险指标：波动率、收益 ÷ 波动、相对基准的 Beta 和相关系数、最好和最差的几天，以及每日涨跌分布图（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#risk)）
- “配置”页的风险平价权重：让每个持仓贡献相同风险份额的权重（相关系数向平均值收缩），和今天的权重并排对比；一个按钮把调到这组权重的交易生成为批量订单供你复核（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#equal-risk-weights)）
- “配置”页的当前持仓回看一年：按今天的权重持有，过去一年会怎样，包括“20 周一遇的糟糕周”（95% 风险价值，按金额给出）、最差一周和最大回撤（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#todays-mix-over-the-year)）
- “配置”页的对大盘敏感度：每个持仓以及全部持仓合计相对基准（默认标普 500）的 Beta，大盘最差的一周，以及大盘下跌 5%、10% 或 20% 时按这个 Beta 会亏多少，按金额和占账户比例给出（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#against-the-market)）
- “配置”页的持仓风险分布：按最近一年的周收盘价，给出每个持仓的风险占比和市值占比、组合波动率、分散度，以及最大几个持仓之间的相关性（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#risk-by-holding)）
- 每个持仓页上的持仓走势：每个收盘日的市值，和净投入（期初持股加买入减卖出）并排，看出价格本身为这笔持仓带来了什么，不受你怎么买卖影响（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#your-position)）
- 月度收益：每个自然月和每年的时间加权收益，用红绿深浅的年×月表格展示（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#monthly-returns)）
- 回撤：时间加权收益距高点的最大跌幅、什么时候回到高点、目前比高点低多少，以及同期基准的最大回撤，作为收益图的第三个视图（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#drawdown)）
- 收益来源：近 1 个月、3 个月、今年、12 个月或全部历史里，每个标的赚了或亏了多少（现值对比期初市值，加上买入、卖出和分红），画成零线两侧的条形图（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md#gain-by-instrument)）
- 年化资金加权收益（XIRR），以及税务年度汇总：已实现盈利和亏损分开列，还有分红、利息和费用（[docs/zh-CN/ANALYTICS.md](./docs/zh-CN/ANALYTICS.md)）
- Claude Code 插件：本地 stdio 服务，附带复盘、简报、风险检查、交易日志、订单跟进、再平衡和税务年度 skill（[docs/zh-CN/CLAUDE_PLUGIN.md](./docs/zh-CN/CLAUDE_PLUGIN.md)）
- 无界面 MCP 服务 `mcp/server.mjs`：同一套工具，不带组件，打包成单个文件，任何 MCP 宿主（Claude Desktop、Cursor、VS Code、Codex、agent）都能通过 stdio 或 HTTP 使用。默认只读；`TRADEPILOT_WRITES=demo` 时只写模拟盘；实盘必须由用户在宿主自己的确认框里确认（[docs/zh-CN/MCP_SERVER.md](./docs/zh-CN/MCP_SERVER.md)）
- 本地组件预览（`pnpm preview`）：在示例账户上打开组件，可切换语言、深浅色和屏幕宽度（[docs/zh-CN/TRY_IT.md](./docs/zh-CN/TRY_IT.md#preview-the-ui-locally)）
- 模拟盘和实盘各自独立的凭据和界面状态
- 短期 / 中期 / 长期交易计划卡片
- 可展开查看核心逻辑、催化剂、风险、反方观点、来源和数据时间
- 支持 ticker、股票代码、ISIN、公司名和部分名称解析
- 价格核对：限价或止损价与最新价相差十倍（常见于便士和英镑弄混）会被拦下；止损单一下就会触发、限价单会立即成交时会提示
- 下单数量支持：
  - 指定股数
  - 指定目标金额
  - 买入时使用可用现金的一定比例
  - 卖出时使用总持仓的一定比例
  - 卖出当前全部可交易股数
- 市价、限价、止损和止损限价订单草稿
- 清楚展示自然语言指令如何换算成股数，并标记手动修改
- 参考价新鲜度提示
- 结构化错误，按所选界面语言显示
- 一次性确认状态，写操作不自动重试（只有被 Trading 212 以 429 拒绝的写操作会再发一次）
- 订单/撤单结果不确定时，回读核对
- MCP 连接使用 OAuth + PKCE
- Cloudflare Durable Objects 或本地文件状态，共用同一套 `StateStore` 接口

## 环境要求

- Node.js 22+
- pnpm 11+
- 已开通 Public API 的 Trading 212 Invest 账户
- 推荐的托管部署需要 Cloudflare 账户
- 支持带 MCP Apps 的自定义连接器的 ChatGPT 或 Claude 套餐；只用本地插件时，有 Claude Code 即可

没有 pnpm 时先安装：

```bash
npm install -g pnpm@11
```

## 安装与部署

### 1. 下载并安装依赖

```bash
git clone https://github.com/Kukutx/Viper.git
cd Viper/tradepilot212
pnpm install
```

### 2. 创建本地配置

```bash
pnpm setup
```

如果 `.env.local` 不存在，`pnpm setup` 会创建它，并为 OAuth 登录密码和签名密钥生成高强度的本地值。

打开 `.env.local`，填写你要用的 Trading 212 环境：

```env
T212_DEMO_API_KEY=
T212_DEMO_API_SECRET=

T212_LIVE_API_KEY=
T212_LIVE_API_SECRET=
```

模拟盘和实盘使用不同的 Trading 212 凭据，可以只配置其中一个，也可以都配置。要通过你自己运行的代理访问 Trading 212，设 `T212_DEMO_BASE_URL` 或 `T212_LIVE_BASE_URL`（HTTPS，本机回环地址也可以用 HTTP；API Key 会发给它，重定向一律不跟随）。

Trading 212 API 文档：

- https://helpcentre.trading212.com/hc/en-us/articles/14584770928157-Trading-212-API-key
- https://docs.trading212.com/

只看账户时，读取权限就够了。要复核和执行订单，API Key 需要开启相应的下单权限。

### 3. 检查配置

```bash
pnpm doctor
```

这个命令检查运行环境、本地 OAuth 配置，以及每个填了 Key 的 Trading 212 账户：Trading 212 是否接受 Key、有哪些权限、缺哪些，每项权限只发一个小的只读请求。它不会下单，也不会修改 Pie，所以下单和修改 Pie 的权限要到第一次操作时才知道。

### 4. 部署个人 Worker

```bash
pnpm deploy
```

部署命令会依次：

1. 检查本地配置和项目；
2. 需要时打开 Cloudflare 登录；
3. 通过 Worker Secrets 同步实例设置：服务器读取的每一项设置（`src/core/config.ts` 中的 `RUNTIME_ENV_NAMES`），`PUBLIC_BASE_URL` 除外，Worker 从每个请求取得地址；`.env.local` 没有设置的项在 Worker 上保持原样（可能是用 `wrangler secret put` 单独设的），`pnpm deploy -- --prune` 会把它们删掉，回到默认值；
4. 构建应用；
5. 部署 Worker；
6. 输出 App 和 MCP 地址。

典型输出：

```text
App: https://tradepilot212.<your-subdomain>.workers.dev
MCP: https://tradepilot212.<your-subdomain>.workers.dev/mcp
```

只检查部署、不正式发布：

```bash
pnpm deploy -- --dry-run
```

使用别的 Worker 名：

```bash
pnpm deploy -- --name=my-tradepilot
```

### 5. 接入 ChatGPT 或 Claude

在 ChatGPT 的 Apps 设置里创建自定义 MCP 连接；在 Claude 里添加自定义连接器。填入部署命令输出的 `/mcp` 地址。

OAuth 页面要求输入你自己 `.env.local` 里的 `APP_LOGIN_PASSWORD`。不要把 Trading 212 API 凭据粘贴到 ChatGPT 里。

如果只在自己电脑上的 Claude Code 里使用，可以跳过部署，直接安装插件：

```text
/plugin marketplace add Kukutx/Viper
/plugin install tradepilot212@viper
```

见 [docs/zh-CN/CLAUDE_PLUGIN.md](./docs/zh-CN/CLAUDE_PLUGIN.md)。

在其他 MCP 宿主里，或者想把工具交给 agent、不要组件时，改用无界面服务：把 Key 放进环境变量，运行 `node mcp/server.mjs`。见 [docs/zh-CN/MCP_SERVER.md](./docs/zh-CN/MCP_SERVER.md)。

连接后，平常这样问就可以：

```text
打开我的 Trading 212 实盘持仓。
今年扣掉费用后我赚了多少？换汇费交了多少？
过去 12 个月分红收入多少？
我的仓位是不是太集中了？超过 15% 的都标出来。
美股现在开盘了吗？
结合我现在的仓位分析英伟达。
比较 AMD、Nvidia 和 Broadcom 未来一个月的机会。
在模拟盘准备买 0.2 股 NVDA。
在实盘用大约 100 欧元买 Nvidia。
卖掉我一半 Apple 持仓。
卖掉 Apple 当前全部可卖的股数。
准备一个 NVDA 220 美元、0.5 股的限价买单，不要提交。
```

TradePilot 会把请求解析并规范成可编辑的按股数下单的订单。真正写入券商仍需要你最后确认。

## 订单流程

```text
用户请求
  ↓
解析标的 + 读取账户/持仓
  ↓
换算数量 + 可编辑订单草稿
  ↓
服务器校验 + 数据时间提示
  ↓
短期一次性确认
  ↓
用户明确确认
  ↓
写入 Trading 212
```

如果写请求超时，或返回无法确定结果的服务端错误，TradePilot **不会**再次发送。界面提供只读状态检查，查找匹配的挂单或对应的持仓变化。检查没有结论时就保持没有结论，从不转成自动重试。

数量换算规则和边界情况见 [docs/zh-CN/ORDERING.md](./docs/zh-CN/ORDERING.md)。

## 自动化级别

| 级别 | 内容 | 确认 |
|---|---|---|
| L0 | 定时只读简报和分析 | 不需要 |
| L1 | 券商原生止损/止盈单，联动：一张成交后撤掉另一张 | 下单时确认一次 |
| L2 | 定投计划：到期时通知，并打开为批量订单 | 每次执行确认一次 |
| L3 | 到期计划无人值守执行 | **仅限模拟盘**，需设置 `AUTOMATION_DEMO_ENABLED=true` 主动开启 |

价格提醒、账户提醒和 webhook 通知在任何级别都可用；它们只通知，从不交易。

实盘永远不会无人值守下单，这一点写在代码里，而不是配置里。唯一的实盘无人值守写操作，是止损/止盈其中一张成交后撤销另一张（可用 `PROTECTIVE_OCO=false` 关闭）。实盘的订单、批量订单、撤单、改单和 Pie 变更，还需要再明确确认一次会使用真实资金。市场研究和新闻留给定时的 ChatGPT 或 Claude 任务。见 [docs/zh-CN/AUTOMATION.md](./docs/zh-CN/AUTOMATION.md)。

## 常用配置

常用的实例设置：

```env
DEFAULT_TRADING_ENV=demo
MAX_ORDER_NOTIONAL=5000
MAX_ORDER_QUANTITY=100000
CONFIRMATION_TTL_SECONDS=90
```

`DEFAULT_TRADING_ENV` 只在请求没有明确选择模拟盘或实盘时生效。

`MAX_ORDER_NOTIONAL` 按账户币种计算。其他币种的订单按持仓推算出的汇率折算；没有任何持仓以这种货币计价时，改用行情源的汇率；便士（GBX）按 100 便士兑 1 英镑。如果完全拿不到汇率，开启上限时这笔订单会被拦下，而不是拿外币金额直接和上限比较：可以传入 `fxRate`（1 单位账户币种折合多少标的币种）和 `fxRateAt`，或者设 `MAX_ORDER_NOTIONAL=0`。如果行情源也有这种货币的汇率，就按两者中折算金额更大的那个计算，所以传入的汇率只能让检查更严，不会更松。

设 `MAX_ORDER_NOTIONAL=0` 或 `MAX_ORDER_QUANTITY=0` 可以关闭对应的 TradePilot 应用层上限。Trading 212 的账户/标的规则和明确确认仍然保留。

OAuth 客户端默认可以注册任何 HTTPS 回调地址（本机回环地址始终允许，方便本地工具）。只想接受你在用的宿主时，列出它们：

```env
OAUTH_REDIRECT_HOSTS=chatgpt.com,.claude.ai   # .claude.ai 表示 claude.ai 及其子域名
```

规则引擎（`POLICY_*`）默认只约束实盘。一个常见的实盘配置：

```env
POLICY_MAX_POSITION_WEIGHT=0.2
POLICY_DAILY_ORDER_LIMIT=10
POLICY_DAILY_NOTIONAL_LIMIT=3000
POLICY_ALLOWED_TYPES=ETF,STOCK
POLICY_MARKET_ORDERS_WHEN_CLOSED=false
```

全部规则变量见 [docs/zh-CN/AUTOMATION.md](./docs/zh-CN/AUTOMATION.md#policy-engine)。

通知是可选的：

```env
NOTIFY_WEBHOOK_URL=https://hooks.slack.com/services/…   # 一个或多个：Slack、Discord、Telegram、ntfy、Bark 或任意 HTTPS 地址
NOTIFY_LOCALE=zh-CN           # 可选，用中文推送（默认 en）
NOTIFY_QUIET_HOURS=22-07      # 可选，夜间（按 TIMEZONE）只推紧急事件，其余结束后合成一条发送
NOTIFY_WEBHOOK_SECRET=        # 可选，HMAC 签名
NOTIFY_EVENTS=                # 可选，例如 plan_due,price_alert_triggered
DIGEST_HOUR=7                 # 可选，每天按 TIMEZONE 的 07:00 推送账户摘要（或 DIGEST_HOUR_UTC=7）
REPORTS=weekly,monthly        # 可选，每周一发周报、每月 1 日发月报，时间同摘要
```

日期默认按 UTC 计算，除非你设置自己的时区；税年默认从 1 月 1 日开始，除非你设置它的第一天：

```env
TIMEZONE=Europe/London        # 每日下单限额在当地午夜重置；摘要时间和税年也按它计算
TAX_YEAR_START=04-06          # 英国税年；“记录”页和 get_tax_year_summary 默认用它
```

从 UTC 改成别的时区（或第一次设置时区）的那一天，限额和摘要会按新日期衔接一次：时区在 UTC 之后时，当天的额度可能比当地的一天多算几个小时；时区在 UTC 之前时，摘要可能再发一次。

“业绩”页默认拿收益和标普 500（SPY）对比；`BENCHMARK=VWRLl_EQ` 换成别的基金（非美国上市的要在 `QUOTE_SYMBOLS` 里映射），`BENCHMARK=none` 关闭对比。

调仓估算会把 Trading 212 的换汇费（Invest 和 ISA 账户为 0.15%）计入以非账户币种交易的部分。费率不同时设 `FX_FEE_RATE`（小数，默认 `0.0015`）；如果你用各币种的余额直接交易、不需要换汇，设 `FX_FEE_RATE=0`。

TradePilot 会保存读过的历史，所以较长的期间只需从 Trading 212 读一次。默认每类保存 25,000 条记录，大约够每周定投好几年。`HISTORY_MAX_RECORDS` 可以改成别的数（至少 1,000），设为 `0` 则全部保存。英国税年的股份匹配要读取全部历史；回溯到已保存记录之前的期间会标记为已截断（[ANALYTICS.md](./docs/zh-CN/ANALYTICS.md)）。

## 本地开发

Node 开发服务器：

```bash
pnpm setup
# 填写 .env.local
pnpm doctor
pnpm dev
```

本地 MCP 地址（`PORT` 可以改端口）：

```text
http://localhost:8000/mcp
```

Node 服务（`pnpm dev`、`pnpm start`）在 `PUBLIC_BASE_URL` 是本机回环地址时只监听 127.0.0.1，否则监听所有网卡。`TRADEPILOT_HOST` 可以指定监听地址，比如反向代理在同一台机器上时设 `TRADEPILOT_HOST=127.0.0.1`。Docker 镜像设置了 `TRADEPILOT_HOST=0.0.0.0`，并以无特权的 `node` 用户运行，`/app/.data` 归它所有；挂载到那里的卷必须让这个用户（uid 1000）可写：如果卷是旧版镜像创建的，对它运行一次 `chown -R 1000:1000`。

在本地 Node 进程上临时接入 ChatGPT 测试：

```bash
pnpm dev:chatgpt
```

它使用 Cloudflare Quick Tunnel。地址是临时的；要稳定的个人地址，请正常部署 Worker。

本地 Cloudflare 运行时：

```bash
cp .dev.vars.example .dev.vars
# 填写 .dev.vars
pnpm dev:cloudflare
```

## 项目检查

```bash
pnpm check
pnpm smoke
pnpm audit --prod
pnpm release:check
pnpm deploy -- --dry-run
```

仓库 CI 会执行类型检查、测试和生产构建，检查提交的 `plugin/` 和 `mcp/` 打包文件是否最新，运行 stdio 和无界面服务的冒烟测试（`pnpm smoke:stdio`、`pnpm smoke:mcp`），以及生产依赖审计、发布安全检查和 Wrangler 部署 dry-run。

## 架构

```text
ChatGPT / MCP 宿主
        │
        ▼
  Hono + OAuth/PKCE
        │
        ▼
 TradingService ─┬─ Trading212Client ── Trading 212
 InsightsService ┤        ▲
 AutomationService ─ policy · rebalance（纯函数）
        │
        ▼
    StateStore            ← Cron Trigger / 定时器：调度器
     ├─ 文件状态（Node）
     └─ Durable Object / SQLite（Workers）

React App UI ← MCP App 资源
```

核心代码不依赖 Node 文件系统或 Cloudflare API，运行时相关的部分放在 `src/adapters/` 下。

详见 [docs/zh-CN/ARCHITECTURE.md](./docs/zh-CN/ARCHITECTURE.md)。

## 自托管模型

```text
用户 A → 用户 A 的 ChatGPT → 用户 A 的 Worker → 用户 A 的 Trading 212 凭据
用户 B → 用户 B 的 ChatGPT → 用户 B 的 Worker → 用户 B 的 Trading 212 凭据
```

不要把自己部署的 Worker 作为共享地址提供给无关用户。多用户托管服务需要独立的身份、凭据隔离和授权体系，本仓库有意不实现这些。

见 [docs/zh-CN/PUBLISHING.md](./docs/zh-CN/PUBLISHING.md)。

## 调用限速

Trading 212 对每个账户的每个接口单独限速（历史记录每分钟只能读几次，账户概要每 5 秒一次，等等），每次响应都会告诉你还剩几次、何时重置。组件、模型调用的工具、定时任务和后台读取共用同一份记录，按账户和接口分开：某个接口次数用完时，请求会等它重置（读取最多等 1 分钟，下单最多等 15 秒），等不到就在发送前直接拒绝，不会白白吃一个 429 让其他调用跟着退避。历史读取如果要被限速拦更久，就返回已读到的页并标记为已截断。这份记录保存在内存里，按进程分开；遇到 429 仍会像以前一样重试。

读取也同样共用。同一个接口已经有请求在路上时，后来的读取会等它的结果，不再重复发送，所以同时打开仪表盘和当日涨跌只会读一次账户概要。账户概要、持仓或订单在次数用完时再次读取，会返回最近 5 秒内的结果，而不是等到重置。在同一进程里发送订单或撤单，会清掉该账户保存的读取结果。必须是最新的数据始终直接向 Trading 212 读取，不用保存的结果：发送订单或批量订单时核对的持仓和现金、联动止损/止盈据以结算的订单簿，以及核对结果未知的订单。在 Cloudflare 上不会跨请求共用进行中的读取，因为 Workers 会在请求返回后取消它的 fetch；已经拿到的结果仍会共用。

## 安全说明

- `.env.local`、`.dev.vars`、`.data`、构建目录和 Wrangler 本地状态都不会提交到 Git。
- Trading 212 API 凭据作为 Worker Secrets 部署，不进入源码配置。
- 模拟盘和实盘凭据相互独立。
- 订单、批量订单、撤单、改单和 Pie 变更的确认都短期有效，只能使用一次。
- 规则引擎在复核时和执行前各检查一次；被规则拦下的订单拿不到确认令牌。
- 实盘定投计划不能设置为无人值守执行。
- 写请求出现不确定结果后从不自动重试。
- 提交前会立即重新检查订单约束。
- 近期操作记录只保存订单元数据，不保存 API 凭据。
- 确认步骤能防止模型自己交易，但任何拿到你连接密码的人都能交易；添加实盘凭据前请先阅读[威胁模型](./SECURITY.md#threat-model-and-known-limits)（英文）。

发布改动前运行 `pnpm release:check`。

见 [SECURITY.md](./SECURITY.md)（英文）。

## 目录结构

```text
src/
├─ adapters/
│  ├─ cloudflare/       Workers + Durable Objects + Static Assets
│  ├─ node/             Node 服务 + 文件状态
│  ├─ stdio/            Claude Code 插件服务（stdio，带组件）
│  └─ mcp/              无界面 MCP 服务（stdio 或 HTTP，不带组件）
├─ app/                 共享的 HTTP/MCP 应用
├─ core/                OAuth、MCP 工具、券商客户端、交易规则、状态
├─ shared/              与运行时无关的类型和元数据
└─ ui/                  React MCP App 组件和语言文件

mcp/server.mjs           打包好的无界面 MCP 服务（由 pnpm build:plugin 生成）
plugin/                  打包好的 Claude Code 插件服务和组件
scripts/                 安装、诊断、部署、冒烟测试
docs/                    指南（中文在 docs/zh-CN）和 Trading 212 API 记录（docs/api）
```

TradePilot 212 是 [Kukutx/Viper](https://github.com/Kukutx/Viper) 单仓库里的 `tradepilot212/` 文件夹：它的 CI 是 `.github/workflows/tradepilot212.yml`，Claude Code 插件市场是 `.claude-plugin/marketplace.json`，都在单仓库根目录。

## License

MIT，见 [LICENSE](./LICENSE)。

## 免责声明

TradePilot 212 是软件集成项目，不构成投资建议。市场信息和每一笔订单都请自己核对。Trading 212 控制 API 的可用性、权限、标的和券商端限制，这些可能独立于本仓库发生变化。
