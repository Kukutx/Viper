# ChatGPT / Claude / Codex MCP 接入 · 双版本支持

玄枢的 MCP 服务器提供 34 个 Tools、18 个 Resources（规则文档）、15 个 Prompts，另有 18 个 Agent Skills；版本固定为 `v.0.1.0`。工具与 REST 接口来自同一份注册表（`app/tools.py`），同样的参数在 MCP、REST 和 Web 工作台得到同样的结果。工具名与 REST 路径的对照见 [README 的 REST API 表](../README.md#rest-api)。

## 协议能力

同一 MCP 核心（`app/mcp.py`）同时支持：

- **新版 `2026-07-28`**：无 `initialize` 握手，每个请求的 `params._meta` 必须包含协议版本 `io.modelcontextprotocol/protocolVersion` 和客户端能力对象 `io.modelcontextprotocol/clientCapabilities`。支持 `server/discover`，结果带 `resultType: complete`、`supportedVersions`、`capabilities`、`instructions`，服务器名称与版本写在 `_meta` 的 `io.modelcontextprotocol/serverInfo`。`server/discover`、`tools/list`、`prompts/list`、`resources/list`、`resources/read` 的新版回复带 `ttlMs`、`cacheScope`。HTTP 请求必须提供 `MCP-Protocol-Version`、`Mcp-Method`，`tools/call`、`prompts/get`、`resources/read` 还要提供 `Mcp-Name`（非 ASCII 名称可写成 `=?base64?…?=`），并与 JSON 正文一致；`Accept` 须同时包含 `application/json` 和 `text/event-stream`。
- **旧版 `2025-11-25`、`2025-06-18`、`2025-03-26`**：支持 `initialize` 握手，并保留旧版工具/资源/提示结构。stdio 在 `initialize` 协商的版本适用于同一进程之后的请求。
- **工具标注与错误**：每个工具都带 `annotations`（`readOnlyHint: true`、`destructiveHint: false`、`idempotentHint: true`、`openWorldHint: false`）：只按参数计算，不写入、不联网，同样的参数得到同样的结果。参数不合格时 `tools/call` 返回 `isError: true`，`structuredContent.error` 为 `{code: "invalid_arguments", message, fields: [{path, message, type}]}`，逐个写出出错的字段；参数合格但超出可计算范围（如年份不在 1901–2099）时 `code` 为 `calculation_refused`。
- **规则文档链接**：协商版本为 `2025-06-18` 及以后（HTTP 的 `MCP-Protocol-Version` 头、stdio 在 `initialize` 协商的版本，或新版请求自带的版本）时，`tools/call` 成功结果的 `content` 在 JSON 文本之后附上 `resource_link`，指向该工具依据的规则文档（如 `bazi_chart` → `astro://rules/bazi`、`day_officers` → `astro://rules/jianchu`），Agent 可直接 `resources/read`。`2025-03-26` 与未声明版本的请求不附链接；出错的结果也不附。
- **资源模板**：`resources/templates/list` 列出两个按地址读取的计算结果，均为 `application/json`：`astro://solar-terms/{year}`（某年二十四节气的中国时间时刻，与 `solar_terms` 工具结果相同，1901–2099）和 `astro://lunar/{date}`（某个公历日 `YYYY-MM-DD` 的农历日期与闰月标记）。超出范围或日期无效时 `resources/read` 返回 `-32602`。
- **参数补全**：声明 `completions` 能力，支持 `completion/complete`：提示模板的 `focus` 参数按模板给出建议（紫微相关为十二宫名，八字为藏干、十神、纳音等，奇门为阴阳遁、九宫、八门等，时制为经度、真太阳时、均时差等），先按开头匹配、没有再按包含匹配；资源模板的 `year` 参数给出以已输入数字开头的年份。每次最多 100 个值，附 `total` 与 `hasMore`。
- **传输**：`python -m app.stdio` 标准输入输出，一行一条 JSON-RPC 消息，标准输出只写协议消息；`POST /mcp` Streamable HTTP，单对象 JSON（不支持批量请求）；`GET /mcp`、`DELETE /mcp` 返回 405；不支持主动 SSE、会话订阅、内建 OAuth 发码/登录与多轮输入请求。

本实现只实现自身声明的上述子集。测试使用自编排的协议回归请求，**未声称通过官方 MCP 合规认证或完成全部 ChatGPT/Claude 远程插件安装**。

### HTTP 状态码

| 情况 | HTTP 状态 | 正文 |
|---|---|---|
| 正常回复（包括 `isError: true` 的工具结果） | 200 | JSON-RPC 结果 |
| 通知（无 `id`） | 202 | 空 |
| 正文不是合法 JSON、是数组（批量）或请求头与正文不一致（新版 `-32020`） | 400 | JSON-RPC 错误 |
| 不支持的协议版本 | 400 | JSON-RPC 错误，附支持的版本 |
| 新版请求的方法不存在（`-32601`） | 404 | JSON-RPC 错误 |
| 新版请求的参数无效（`-32600`、`-32602`） | 400 | JSON-RPC 错误 |
| `Host` 不在允许列表（本机模式为回环名加 `ASTRO_ALLOWED_HOSTS`） | 400 | `Forbidden Host` |
| 设置了令牌或 OAuth 而请求未带有效 `Authorization: Bearer …` | 401 | 附 `WWW-Authenticate` |
| 本机模式下连接不是来自回环地址 | 403 | 写明需要公网模式 |
| 浏览器 `Origin` 不被允许 | 403 | `Forbidden Origin` |
| 请求体超过 64 KiB | 413 | |
| `DEPLOYMENT_MODE=public` 而配置不完整 | 503 | 写明缺少什么 |

## 在 Web 工作台里自检与生成配置

打开工作台的「Agent 集成」页：页面用 2026-07-28 的 `server/discover` 和 2025-11-25 的 `initialize` 实际连接本服务，再读取 `tools/list`、`prompts/list`、`resources/list`、`skills/list`，逐步写出结果和耗时；选择客户端（Claude Desktop、Claude Code、Codex、HTTP 直连）和系统并填入项目文件夹，即可复制对应的配置或命令。工具目录里每个工具都有可复制的 `tools/call` 示例和「试运行」，示例使用固定的演示出生资料。页面填写的项目文件夹不保存、不上传；配置文本里的令牌只写成环境变量占位。

下面的示例把 `/path/to/xuanshu` 当作 `xuanshu/` 文件夹的绝对路径，`.venv` 是按 [README 快速开始](../README.md#快速开始) 在其中创建的虚拟环境。

## Claude Desktop（本地 stdio）

配置文件：macOS 为 `~/Library/Application Support/Claude/claude_desktop_config.json`，Windows 为 `%APPDATA%\Claude\claude_desktop_config.json`（也可在 Claude Desktop 的「设置 → 开发者 → 编辑配置」打开）。保存后完全退出并重新打开 Claude Desktop。

```json
{
  "mcpServers": {
    "xuanshu": {
      "command": "/path/to/xuanshu/.venv/bin/python",
      "args": ["-m", "app.stdio"],
      "env": {"PYTHONPATH": "/path/to/xuanshu"}
    }
  }
}
```

Windows 将 `command` 指向 `C:\\path\\to\\xuanshu\\.venv\\Scripts\\python.exe`。Claude 客户端版本不同可能使用不同的配置入口。

## Claude Code

```bash
# 本地 stdio（加 --scope project 会写进项目的 .mcp.json）
claude mcp add --transport stdio --env PYTHONPATH=/path/to/xuanshu xuanshu -- /path/to/xuanshu/.venv/bin/python -m app.stdio
# 已运行的 HTTP 服务；服务设置了 MCP_BEARER_TOKEN 时加上 --header "Authorization: Bearer $MCP_BEARER_TOKEN"
claude mcp add --transport http xuanshu http://127.0.0.1:8000/mcp
```

## Codex（本地 stdio）

写进 `~/.codex/config.toml`（Windows 为 `%USERPROFILE%\.codex\config.toml`），然后重新启动 Codex。

```toml
[mcp_servers.xuanshu]
command = "/path/to/xuanshu/.venv/bin/python"
args = ["-m", "app.stdio"]

[mcp_servers.xuanshu.env]
PYTHONPATH = "/path/to/xuanshu"
```

安装了 wheel（见 README「开发者说明」）的环境不需要 `PYTHONPATH`：`app.stdio` 已在安装包里。

## HTTP 直连与令牌

本机直接运行 `uvicorn app.main:app --host 127.0.0.1 --port 8000` 时，`http://127.0.0.1:8000/mcp` 不需要令牌，但只接受来自本机回环地址的连接。Docker Compose 和公网模式要求每个请求带 `Authorization: Bearer <MCP_BEARER_TOKEN>`（或外部 OAuth 签发的 JWT），见 [DEPLOYMENT.md](DEPLOYMENT.md)。原生 MCP 客户端通常不发送 `Origin`；浏览器发出的请求必须来自当前 Host 和端口，或 `MCP_ALLOWED_ORIGINS` 列出的来源。

### 新版无握手 `server/discover`

```bash
curl http://127.0.0.1:8000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: server/discover' \
  -d '{"jsonrpc":"2.0","id":"discover-1","method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

### 新版工具调用：农历反查

```bash
curl http://127.0.0.1:8000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/call' \
  -H 'Mcp-Name: lunar_to_gregorian' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"lunar_to_gregorian","arguments":{"lunar_year":2024,"lunar_month":1,"lunar_day":1},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
```

### 旧版握手

```bash
curl http://127.0.0.1:8000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

## 远程接入前置条件

需要受控 HTTPS 域名、有效的服务端鉴权、严格 Host/Origin 策略、限流、日志隐私策略及客户端所要求的授权方式。此项目支持**固定 Bearer Token**（`MCP_BEARER_TOKEN`）或配置外部发行者的 OAuth JWT **资源服务器**；不包含 OAuth 授权服务器、用户登录、正式 ChatGPT/Claude 连接验收。用户必须在客户端主动连接，项目不会自动安装进任何账号。公网模式参考 [`DEPLOYMENT.md`](DEPLOYMENT.md)。

技术依据：MCP 2026-07-28 官方传输和协议版本规范：
- https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
- https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http

## 外部 OAuth 发现与时家奇门工具

- 奇门工具名称 `qimen_hour_chart`，入参 `{"moment":{"birth_datetime":"2024-06-15T14:30","timezone":"Asia/Shanghai"}}`，其他流派不在实现范围。
- 具备外部授权提供商时，可以开启基于 JWT 的资源服务器验证（`ASTRO_OAUTH_*` 环境变量，见 [DEPLOYMENT.md](DEPLOYMENT.md)），RFC 9728 元数据端点为 `/.well-known/oauth-protected-resource/mcp`（未配置 OAuth 时返回 404）。这并不启动 OAuth 授权码流程或完成 App 注册；配置细节见 [`rules/oauth.md`](rules/oauth.md)。

## 可审计的 MCP Skills 扩展（未公开发布）

支持 ChatGPT 对 MCP SEP-2640 的有界静态 Skills 导入：`initialize` 和 `server/discover` 声明 `capabilities.extensions.io.modelcontextprotocol/skills`，提供 `skills/list`（每页两个条目，用 `nextCursor` 翻页）、`skills/get` 与 `resources/read` 原文，并由返回的 UTF-8 内容生成 SHA-256 摘要。由于 ChatGPT 单次 Scan Tools 最多接收五个 Skills，线上导入目录固定为五个高优先级工作流（`bazi-analysis`、`ziwei-analysis`、`qimen-hour-chabu`、`calculation-quality-audit`、`structured-dossier`）；项目完整 Skills 共十八个，在 `skills/`。

`python scripts/build_plugin.py` 导出包含十八个 `skills/` 的可移植 Plugin 归档，可以作为私有插件导入 ChatGPT；归档里不写远程 MCP 地址。这样的插件只有 Skills，不能执行计算；要让 ChatGPT 或 Claude 调用计算工具，需要部署带鉴权的公网 HTTPS MCP 服务，并在客户端里连接。

## 带证据引用的深度分析工具

`deep_evidence_review` MCP 工具接受 `birth`（与 `BirthInput` 相同）、`focus_palace`（十二宫，默认命宫）、可选 `lunar_year`（1901–2099）、`include_quality`（默认 `true`）和可选 `question`（研究问题，最多 200 字，原样写进结果和 Markdown 报告，不参与计算）。对应 REST 为 `POST /api/deep-review`，CLI 为 `xuanshu deep-review`；规则资源为 `astro://rules/evidence`，提示模板为 `deep-evidence-review`。

Agent **必须**逐条保留 `findings[].evidence` 的字段路径及 SHA-256、`rule_ids`、`limit`，并引用返回的 `references` 的适用范围；**禁止**把方法 URL 当成该用户盘的独立验算或预测准确率。项目当前共 34 Tools / 18 Resources / 15 Prompts / 18 Skills（固定版本 `v.0.1.0`）。

## 可执行咨询 Agent 的 MCP 入口

通过 `tools/call` 使用 `consultation_execute`，参数例如 `{"question":"2027年工作方向","birth":{"birth_datetime":"2000-08-16T04:00","timezone":"Asia/Shanghai"}}`。返回实际执行的 `tool_trace`、证据结构 `observations`（含来源路径与校验摘要）、`verification` 和缺失信息。下轮可提交 `continuation` 和本轮必要出生参数。规则资源 `astro://rules/consultation`。

**限制：** 无 LLM 自主推理、无服务端记忆、无公网 HTTPS/OAuth 客户端授权；私人 Skills 包不是已连通远程计算的插件。

## AI 对话不走 MCP

工作台的「AI 对话」（`/api/chat`、`/api/chat/stream`）是服务器调用语言模型、再由模型调用这些工具的 REST 功能，没有 MCP 版本：MCP 客户端本身就是模型，直接调用工具即可。配置见 [DEPLOYMENT.md](DEPLOYMENT.md#ai-对话可选)。
