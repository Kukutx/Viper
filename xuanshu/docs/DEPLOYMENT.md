# 部署与安全清单

## 默认部署：本地优先

```bash
python -m pip install -r requirements-dev.txt
python -m pytest -q
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

直接运行 Uvicorn 的本机模式（`DEPLOYMENT_MODE` 未设置或不是 `public`）无需令牌，但**仅接受真正来自回环接口的连接**：`Host` 只能是 `localhost`、`127.0.0.1`、`::1` 或 `ASTRO_ALLOWED_HOSTS` 里显式加入的名字，其他 Host 返回 **400**；连接的来源地址不是回环地址时返回 **403**。Docker 端口转发进容器后，应用通常看到 `172.x` 或 `192.168.x` 的网桥来源，因此匿名的本地 Compose 会返回 403，即使宿主端口只绑定 `127.0.0.1`。**不要把所有 RFC1918 地址作为匿名回环白名单**：错误的端口发布可能导致远程无鉴权访问。

## Docker

```bash
python scripts/init_docker_local.py  # 只在首次执行，独占创建 .env 和随机令牌
# 如果已有 .env，脚本会拒绝覆盖；手动检查原 Token 是否足够随机且至少32字符。
docker compose up --build -d
python scripts/docker_smoke.py       # 需要已经启动的 Docker 引擎
```

Compose（`compose.yaml`）只对宿主 `127.0.0.1:8000` 发布，强制 `DEPLOYMENT_MODE=public` + 32 字符以上密钥 + 严格 Host/Origin 校验（`ASTRO_ALLOWED_HOSTS=localhost,127.0.0.1`，`MCP_ALLOWED_ORIGINS=http://localhost:8000,http://127.0.0.1:8000`），从而允许**经鉴权**的容器网桥连接。Web 页面有不持久化的「API 访问令牌」输入框，可以手动输入 `.env` 中的 `MCP_BEARER_TOKEN`；令牌只留在页面内存里，刷新即清空，不写进档案或 localStorage。它不是多用户登录，也不能替代公网 HTTPS/OAuth。不要将 `.env` 提交到版本库。浏览器来源必须是当前 Host 与端口，或 `MCP_ALLOWED_ORIGINS` 列出的来源。

镜像（`Dockerfile`，基于 `python:3.12-slim`，多阶段构建，以非 root 用户运行，带 `/health` 健康检查）只安装 `requirements.txt` 的运行依赖，**不含 AI 对话所需的 `anthropic` / `openai` SDK**，`compose.yaml` 也不传入模型相关的环境变量；容器里的「AI 对话」会提示未配置。需要时自行扩展镜像（安装 `.[chat]`、`.[chat-vertex]` 或 `.[chat-openai]`）并通过环境变量或 Docker secrets 传入密钥。

`docker-compose.public.example.yaml` 是给已授权的 HTTPS 反向代理部署用的样例：应用端口仍只绑定 `127.0.0.1`，由代理对外提供 HTTPS。

## 私有公网 HTTPS：必要条件

1. **经过授权的服务器或云容器**，TLS 终结于可信反向代理；仅允许公网 443 入站，应用内部端口不直通公网。
2. 环境变量 `DEPLOYMENT_MODE=public`。配置不完整时应用对所有请求返回 **503** 并写明缺少什么，而不是无鉴权运行。
3. **静态令牌模式**：`MCP_BEARER_TOKEN` 使用**至少 32 个随机字符**；**或者**配置下文的外部 OAuth 资源服务器模式。不得在 URL、源码、日志或截图中暴露；定期轮换。启用后所有 `/api/*` 和 `/mcp` 路径都要求 `Authorization: Bearer <token>`，否则返回 401（附 `WWW-Authenticate`）。页面 `/`、`/docs`、`/static/*`，以及 `/openapi.json`、`/health` 和 OAuth 资源元数据 `/.well-known/oauth-protected-resource`（及 `…/mcp`）不需要令牌。
4. `ASTRO_ALLOWED_HOSTS=astro.example.com`：列出反向代理转发的 Host 主机名（不含端口，逗号分隔），不得使用通配 `*`；代理须保留并验证 Host。其他 Host 返回 400。
5. `MCP_ALLOWED_ORIGINS=https://your-trusted-client.example`：有浏览器 Origin 请求时允许的精确来源列表，同时用于 `/api/*` 和 `/mcp`。原生 MCP 客户端可能不发送 Origin；仍要验 Token。公网模式不隐含放行 localhost Origin，也不放行与当前 Host 相同的来源：自己的页面也要列进来。
6. 反向代理需要配置请求大小限制（不超过 64 KiB 或相同量级）、**IP/用户速率限制**、连接超时、并发保护、TLS、防火墙、可观察性与告警。应用内 64 KiB 实际请求流限制（含 chunked 请求，超出返回 413）、严格 JSON 解析、Host/Origin 校验与静态令牌**不构成商用级网关防护**。
7. AI 对话的流式回答（`/api/chat/stream`，`application/x-ndjson`）会持续数十秒到几分钟：代理不要缓冲这个路径（应用已发送 `X-Accel-Buffering: no`），读取超时要足够长。
8. 遵循 AGPL-3.0、Swiss Ephemeris 的 AGPL/商业许可条款。闭源或商业场景先核对授权。

**关于网页里的令牌框：** 它适合运营者本人在自己的部署上使用；令牌只存在页面内存里。它不是用户登录：不要把服务器主令牌交给其他人，也不要写进 HTML/JS 或浏览器 localStorage。多人使用需要正式的 OAuth 或独立的会话授权前端。

本工程可验证外部 OAuth JWT，但**不提供 OAuth 授权服务器、登录界面、云端用户账户、租户权限、数据库记录同步或官方插件发布**。参考 [`rules/oauth.md`](rules/oauth.md)。这些必须单独实现并经过授权操作。

## 环境变量一览

| 变量 | 作用 |
|---|---|
| `DEPLOYMENT_MODE` | `public` 打开公网模式（必须配合令牌或 OAuth 和 `ASTRO_ALLOWED_HOSTS`）；其他值或不设置为本机回环模式 |
| `MCP_BEARER_TOKEN` | 静态 Bearer 令牌；设置后 `/api/*` 与 `/mcp` 都要求鉴权（本机模式也一样）；公网模式至少 32 个字符。配置了外部 OAuth 时不再接受静态令牌，只认 OAuth 签发的 JWT |
| `ASTRO_ALLOWED_HOSTS` | 允许的 Host 主机名，逗号分隔；公网模式必填，本机模式在回环名之外追加 |
| `MCP_ALLOWED_ORIGINS` | 允许的浏览器 Origin，逗号分隔的精确来源 |
| `ASTRO_PUBLIC_BASE_URL`、`ASTRO_OAUTH_ISSUER`、`ASTRO_OAUTH_JWKS_URL`、`ASTRO_OAUTH_AUDIENCE` | 外部 OAuth 资源服务器模式，四项必须同时设置（规则见下文） |
| `ANTHROPIC_API_KEY` | 单独设置即启用 AI 对话（Claude，默认模型 `claude-opus-5-5`）；`ANTHROPIC_AUTH_TOKEN` 也可以 |
| `XUANSHU_LLM_API_KEY_FILES` | 多把 Anthropic 密钥轮换：逗号分隔的文件路径，每个文件只放一把密钥（支持 `~`）；设置后优先于单个密钥 |
| `XUANSHU_LLM_VERTEX_PROJECT`、`XUANSHU_LLM_VERTEX_REGION` | 密钥都用不了时改用 Google Vertex AI 上的 Claude（区域默认 `global`），用本机的 Google 应用默认凭据；需要 `.[chat-vertex]` |
| `XUANSHU_LLM_EFFORT` | Claude 的 effort：`low`、`medium`（默认）、`high`、`xhigh`、`max` |
| `XUANSHU_LLM_PROVIDER` | `anthropic` 或 `openai`；不设置时按已有的密钥自动选择 |
| `XUANSHU_LLM_MODEL` | 模型名；`openai` 时必填 |
| `XUANSHU_LLM_BASE_URL` | OpenAI 兼容接口的地址（DeepSeek、通义千问、本地 Ollama 等） |
| `XUANSHU_LLM_API_KEY` | 所选提供方的密钥（需同时设置 `XUANSHU_LLM_PROVIDER`）；`openai` 时不设置则由 SDK 读取 `OPENAI_API_KEY` |
| `XUANSHU_CHAT_CONCURRENCY` | 同时进行的对话数，默认 4（1–64）；超出时返回 429 |

`.env.example` 列出常用的几项。环境变量改动后需重启服务进程才生效。

## AI 对话（可选）

安装：`python -m pip install '.[chat]'`（Claude，`anthropic` SDK 1.13 起至 3 以下）、`'.[chat-vertex]'`（再加 Vertex AI 认证）或 `'.[chat-openai]'`（OpenAI 兼容接口）。`GET /api/chat/status` 报告是否可用、所用提供方和模型，缺 SDK 时写明要安装哪一项。

- 多把密钥：每次调用从下一把开始，轮流分担；额度用完或被拒的密钥暂停半小时，被限流的按 `retry-after` 暂停（缺省 30 秒），调用转给下一把；服务端故障或网络故障直接转给 Vertex AI（若已配置）。请求被拒（400、413、422）时也依次交给后面的连接：后面有一个接受了，先前拒绝的连接按额度用完暂停半小时（用量上限、组织停用有时只回不带错误码的 400）；全部拒绝时报第一个拒绝，不暂停任何连接。已经向浏览器写出文字的回答不再换连接，避免重复。日志只写连接名（如 `anthropic-2`、`vertex`），不写密钥。
- 并发：对话在独立的线程池里运行，不占用排盘请求的线程；超过 `XUANSHU_CHAT_CONCURRENCY` 的请求立即返回 429（附 `Retry-After: 10`），不排队。流式回答的浏览器断开连接后，回答在下一步停止；名额在运行真正结束时释放。
- 错误：`/api/chat` 以 HTTP 状态返回，`/api/chat/stream` 以最后一个 `{"type": "error", "status", "detail"}` 事件返回，状态码相同：422 请求内容无效，499 用户停止了生成，503 未配置模型或缺少 SDK，502 模型服务或网络出错（`detail` 只写错误类型和 HTTP 状态码），500 其他意外错误（`detail` 固定为 `Internal server error`）。502 和 500 的异常原文和调用栈只写进服务器日志，不返回给客户端；422 和 503 的 `detail` 说明请求或配置哪里不对。
- 隐私：服务器不保存对话、档案或出生资料。浏览器随每次提问发送当前档案（称呼、出生参数、档案记忆、人生事件），服务端把它放进第一条用户消息开头的 `<user_profile_data>` JSON 数据块，标明是数据而非指令，不放进系统提示。这些内容会发给所配置的模型提供方，适用该提供方的数据政策。对话中第二人的出生资料只有在用户勾选「已获对方同意」后才会被工具接受。

## 页面与静态文件

页面和静态文件按文件版本（路径、修改时间、大小）读取并 gzip 压缩一次，缓存在进程内（最多 256 个文件）；请求的 `Accept-Encoding` 允许 gzip（权重大于 0）时发送压缩版本，200 和 304 都带 `Vary: Accept-Encoding`；响应带 ETag 和 Last-Modified，`/`、`/docs`、`/static/*` 的 `Cache-Control` 为 `no-cache`，浏览器每次校验，未改动的文件返回 304。升级后无需清缓存。`/api/*` 和 `/mcp` 的响应为 `Cache-Control: no-store`，不压缩（对话流不能被缓冲）；需要压缩 API 时在代理上按路径配置，并排除 `/api/chat/stream`。

所有响应带 `Content-Security-Policy`（只允许同源脚本、样式和连接，禁止被嵌入）、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Permissions-Policy`、`Cross-Origin-Opener-Policy` 与 `Cross-Origin-Resource-Policy`。

## 隐私事项

- 服务端按请求即时计算，不主动持久化出生信息。反向代理访问日志与诊断日志仍可能暴露 IP、时间、请求路径；**严禁记录 POST 明文出生数据**。
- 用户只有主动点「保存」才写入浏览器 localStorage（明文）；导出备份采用 WebCrypto AES-256-GCM 和 PBKDF2，口令不会上传服务端。
- 公共设备上的浏览器扩展、操作系统备份、恶意脚本与 XSS 仍可能威胁本地档案；备份密码丢失无法恢复。
- 医疗、投资、法律、关系、职业等重要决定不能基于未经验证的术数预测。

## 外部 OAuth 资源服务器配置（不含 OAuth 授权服务器）

如果已有合法可用的独立 OAuth/OIDC 提供商，需为其配置 `astro:read` scope、正确的 `aud=https://astro.example.com/mcp`、RS256/ES256 JWT、HTTPS JWKS，并设置：

```sh
DEPLOYMENT_MODE=public
ASTRO_ALLOWED_HOSTS=astro.example.com
ASTRO_PUBLIC_BASE_URL=https://astro.example.com
ASTRO_OAUTH_ISSUER=https://id.example.com
ASTRO_OAUTH_JWKS_URL=https://id.example.com/.well-known/jwks.json
ASTRO_OAUTH_AUDIENCE=https://astro.example.com/mcp
```

四项都必须是 https 地址：`ASTRO_PUBLIC_BASE_URL` 是不带路径的来源，主机名必须出现在 `ASTRO_ALLOWED_HOSTS` 中；`ASTRO_OAUTH_AUDIENCE` 必须正好是 `ASTRO_PUBLIC_BASE_URL` 加 `/mcp`；`ASTRO_OAUTH_JWKS_URL` 必须与签发者同一主机。只设置了其中一部分或格式不符时，应用对所有请求返回 503（本机模式也一样），不会退回无鉴权。签名密钥按 JWKS 缓存五分钟，取密钥（最长 5 秒超时）不阻塞其他请求。资源元数据端点 `/.well-known/oauth-protected-resource/mcp` 必须在公网上可访问（未配置 OAuth 时返回 404）。**只有开发环境中的离线签名/JWKS 模拟测试通过；没有部署、真实登录、跨供应商 OAuth 端到端验证。** 配置过程中不要使用示例域名或在仓库保存真实密钥。
