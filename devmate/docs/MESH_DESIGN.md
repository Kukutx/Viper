# DevMate Mesh 设计（草案 5，2026-11-28）

这份文档分两部分：第一部分是方向（为什么做、最终要什么、分几期），第二部分是**第一期的实现规格**。草案 2、3、4 各经过一次全新的只读审核员审查（第二部分末尾逐条写了怎么处理）。第一期规格定稿后按它实现；实现完成的部分移到 `docs/MESH.md`（使用说明）和 `docs/STATUS.md`（现状）。

# 第一部分 方向

## 一、要解决的问题

所有者同时用好几个 AI 代理：云端助手（例如 Muse）、网页版 Claude.ai 和 Grok、编辑器里的 Claude Code、命令行的 Codex、Antigravity CLI、Grok Build，以及几家有免费档的模型 API。它们之间没有直接的通道：所有者是人肉路由器；付费额度花在免费额度能做的事上；谁在干什么看不见；网页和云端代理收不到活；交接丢上下文。

DevMate 现有的协作层（`runtime/coordination.mjs`）只在“一个项目的一个工作流里、本机运行时拉起的命令行代理”之间有消息和任务。缺的是：远端代理也能给本机代理派活、收结果，并且不越过所有者在本机的批准。

## 二、最终要什么

- 每个代理在 Mesh 里有身份和信箱，能派任务、回结果、私聊，看得到谁在线、怎么醒。
- 按成本派活：免费额度优先，额度用完的绕开，恢复后回来。
- 所有者有一处总览，能取消、暂停、一键全停。
- 可以常驻在所有者的电脑上，也可以托管在他自己的 Cloudflare 账号上。
- 对象字段按 A2A 1.0 取名，以后加 A2A 绑定时少改。

始终不变的原则：

- **DevMate 的身份规则不改**：DevMate 仍然只有一个所有者（`AGENTS.md`）。Mesh 是独立的服务，有自己的凭据和授权，只经一座受限的本机执行桥接到 DevMate。
- **只有任务会让本机代理干活**；消息、提及、结果通知都只投递，不叫醒任何代理。
- **经 Mesh 来的任何东西都不能替所有者回答本机的审批和提问**，不能改共享范围和派发设置。
- 只用官方连接器（MCP）、命令行和 API，不自动操作网页聊天界面。
- Mesh 不是知识库；长期的决定和事实留在所有者自己的记录里。

## 三、分期

| 期 | 内容 |
| --- | --- |
| 第一期 | 本机闭环：一个本机 Hub、一个连接器、一个固定的 Codex 目标、一个专用项目；派任务、查状态、撤回、收结果、确认；本机逐任务批准；暂停；处置 `unknown`。规格见第二部分 |
| 第二期 | 第二个连接器（编辑器里的 Claude Code、Claude.ai）；Claude Code 工人和 ACP 目标（`agy`、Grok Build，各自逐项验证权限模式、取消、额度信号）；目标级的自动批准策略（有优先级规则）；私聊和名册；额度识别和自动路由；托管（先在本地 workerd 分项实测 Worker 和 Durable Object 的 CPU、请求数、读写行、活跃时长和存储，再决定能否当主部署） |
| 第三期 | 群聊；连接器当执行者和 `input-required`；补充消息开新回合；A2A 1.0 绑定；推送通知；MCP tasks 扩展；`api` 类目标；面向代理的所有者信箱 |

ChatGPT 不接：所有者的账号是和别人共用的 Pro，Pro 对自定义 MCP 只能读，接上等于把信箱给了共用的人。

# 第二部分 第一期规格

## 四、范围

- **一个本机 Hub**：跑在所有者 PC 的 DevMate 运行时里，数据在实例目录的 `mesh.sqlite`。
- **一个连接器**：真实验收用 Muse；测试用本地 MCP 客户端。
- **一个目标**：`codex@pc`，固定的 Codex 配置，只在一个专用的测试项目里干活（所有者共享的一个读写文件夹，例如 `mesh-sandbox`，不是他的业务仓库）。
- **连接器能做的**：派任务给这个目标、查任务状态、撤回（取消）、收结果通知、确认收件。
- **所有者能做的**（只在本机，经 `devmate mesh …`）：发放和吊销连接器凭据、登记目标、批准或拒绝任务、暂停和恢复、处置 `unknown`、看状态和审计。
- **不在第一期**：私聊、名册、群、第二个连接器、第二个目标、自动路由、额度识别、连接器当执行者、`input-required`、补充消息、托管、OAuth、路径里带令牌的地址。

## 五、入口和凭据

- **Mesh 有自己的监听端口**（默认 `127.0.0.1:8790`，可配置），这个端口上只有 `/mesh/mcp`。执行桥在第一期和 Hub 在同一个进程里，用进程内接口，不走网络。所有者的管理操作走 DevMate 现有的本机控制通道（`devmate mesh …`），只认本机所有者，带 `DEVMATE_CLIENT_COMMAND` 标记的命令（连接客户端或委派代理启动的）一律拒绝。
- **对外只暴露 Mesh 端口**：第一期真实验收用一条明确配置的 HTTPS 通路，只转发到 `127.0.0.1:8790`。DevMate 现有的通路（快速隧道、SSH 中继、OpenAI 隧道）转发的都是 DevMate 的 `/mcp`，不复用。
- **凭据格式保留**：连接器令牌是 `dmm_` 加 43 个 base64url 字符（32 字节随机数），只显示一次，只存 SHA-256。`/mesh/mcp` 只接受 `Authorization: Bearer dmm_…`，没有“无认证即所有者”这一档，本机来的请求也一样。
- **旧入口拒绝 Mesh 凭据**：DevMate 的 `/mcp`（本机和所有公网通路）在分派之前检查请求头，凡是 `Bearer dmm_` 开头的，不管令牌有效、已吊销还是伪造，都回 401（`mesh_credential_on_owner_route`）。`auth.mode: none` 的其余行为不变。
- **吊销立即生效**：每个请求都重新查令牌，不缓存授权结果。

## 六、对象

- **连接器（connector）**：`id`、`name`、令牌哈希、`revokedAt`、`allowedTargets`（第一期就是 `codex@pc`）。
- **目标（target）**：`id`（`codex@pc`）、提供方、模型、项目、隔离方式、描述。只能由所有者在本机登记，远端只能按 `id` 引用。
- **任务（task）**：`id`（公开 id，创建时返回）、`requester`（由凭据得出）、`target`、`title`、`instruction`（不超过 16 KB：本机审批界面截到 20,000 字符，这个上限保证所有者看到的就是全文）、`state`、`deadline`（默认 24 小时，最长 7 天）、`createdAt`、`cancel`（请求时间和原因：`requested` 或 `deadline`）、`result`（见第十一节）。
- **尝试（attempt）**：任务每次被执行桥领走是一次尝试：`attemptId`、`phase`、`decision`（`approved` / `rejected`，由 Hub 记）、`claimedAt`、`grantedAt`、`endedAt`、`outcome`、`stopConfirmed`、`slotReleased`。同一时刻一个任务最多一个未结束的尝试。
- **本机尝试记录**（在 DevMate 的状态库里，执行桥写）：`attemptId`（唯一）、`pendingApprovalId`（授权前的本机待批）、`startMarker`（授权后、启动任何东西之前写下的时间）、`agentId`、`deliveryId`。Mesh 尝试拥有的代理和投递在协调层带上 `meshAttemptId`（第九节）。
- **通知（notification）**：给连接器的：`seq`（每个收件人单调递增）、`taskId`、事件（`rejected`、`completed`、`failed`、`canceled`、`unknown`、`resolved`）、检查过的结果字段（第十一节）。
- **幂等回执（receipt）**：`(连接器, 操作, idempotencyKey)` → 参数指纹和第一次的结果，保留 7 天。
- **预算（budget）**：一个池：并发上限（默认 1）、每天启动上限（默认 10）、等待批准的积压上限（默认 5）。
- **审计（audit）**：每次改动东西的调用一行（谁、操作、对象、结果、错误码）。

## 七、任务和尝试的状态

任务状态：`submitted`（等领取）、`awaiting-approval`（已领取，等所有者批准）、`working`（已发启动授权）、`completed`、`failed`、`rejected`、`canceled`、`unknown`。

尝试的 `phase`：`claimed` → `approved`（所有者同意了）→ `granted`（Hub 发了启动授权）→ `mapped`（本机已经存下这次尝试对应的本机代理和投递）→ `started`（本机投递已入队）→ 结束（`outcome` 是 `completed` / `failed` / `canceled` / `rejected` / `revoked` / `unknown`）。

**批准和拒绝以 Hub 的决定为准**：本机审批界面和 `devmate mesh approve|reject` 都调同一个 Hub 操作，按 `attemptId` 在一个事务里写 `decision`。拒绝在同一个事务里把尝试记 `rejected`、任务记 `rejected`、写通知；批准只把尝试改成 `approved`，不启动任何东西。本机审批记录只是这个决定的展示，可以随时按 `attemptId` 从 Hub 重建；界面的回调不再直接 `resume()` 和入队。

**唯一允许启动的那一次写入是启动授权**：

1. 执行桥看到 `approved`，申请启动授权。Hub 在一个事务里核对：这次尝试是当前尝试、任务还是 `awaiting-approval`、没有取消请求、没过期、全局和目标都没暂停、本机派发设置不是 `off`（执行桥随申请带上当前值）、预算池有并发位和当天的启动次数。全部满足才记 `granted`、占一个并发位、记一次当天启动，任务改成 `working`。
2. 执行桥在本机尝试记录里写下 `startMarker`（一个本机事务），然后才建隔离副本、启动代理、入队投递，并把 `agentId`、`deliveryId` 补进本机记录；之后向 Hub 报 `started`。每一步开始前都再查一次 Hub 上有没有取消请求（第八节）。

**本机证据决定能不能重来**：只有能证明从未启动、而且任务仍然有效时，才自动收回重来；收回后是一次新的尝试，要重新批准。

| 情况 | 本机证据 | 结果 |
| --- | --- | --- |
| 授权之前执行桥或 DevMate 重启 | 有本机尝试记录、没有 `startMarker`（DevMate 重启时会把待批投递改成已取消） | 按 `attemptId` 重新登记同一个待批，Hub 上的决定照旧有效；登记不了就把尝试记 `revoked`、任务回到 `submitted` |
| 已授权，重启后本机没有 `startMarker` | 授权后、启动任何东西之前才写 `startMarker`，没有它就是什么都没启动 | 尝试记 `revoked`，释放并发位，任务回到 `submitted` |
| 有 `startMarker`、没有 `agentId` | 启动可能做了一半 | `unknown` |
| 有 `deliveryId`，投递还在排队时被重启改成已取消 | 协调层的记录证明它没开过回合 | 尝试记 `revoked`，释放并发位，任务回到 `submitted` |
| 有 `deliveryId`，回合开过或状态不明 | 按协调层的投递和作业记录对账 | 有确定终态就报那个终态；运行中被重启标成 `unknown` 的、找不到的，任务进 `unknown` |
| 所有者处置 `unknown` | — | `completed`（附他的说明）、`failed`，或者“重新派”（新的一次尝试，从 `submitted` 开始）。处置只说任务结果，不释放并发位；所有者确认代理已停时另说（`devmate mesh stopped`） |
| 迟到的回报（不是当前尝试，或任务已经结束） | — | 只记进审计，不改任务；但“已确认停下”的证据照收（见下） |

**`unknown` 的并发位**：尝试单独记 `stopConfirmed` 和 `slotReleased`。本机一拿到停下的证据（进程退出、投递有终态）就报 `stopConfirmed`，Hub 在同一个事务里释放并发位并记 `slotReleased`，只释放一次。任务仍然是 `unknown`，直到所有者处置。

## 八、取消和暂停

取消请求和期限到了都先在 Hub 的任务上记 `cancel`（时间和原因），再按任务当时走到哪一步收尾：

| 任务走到哪 | 收尾 |
| --- | --- |
| `submitted` | 立即结束 |
| `awaiting-approval` | 按 `pendingApprovalId` 撤回本机待批（`cancelQueued`），尝试 `revoked`，任务结束。之后再点那个审批也不会启动：Hub 的批准和启动授权都会因为已有取消请求而失败 |
| `working`，还没有开回合（建副本、会话还没连上、投递还在排队） | 执行桥在每一步开始前查到取消请求就停下不做；投递已经入队的按 `deliveryId` 撤回。尝试 `revoked`，任务结束，释放并发位 |
| `working`，回合在跑 | 执行桥发中断；本机确认终态后结束；10 分钟内没有确认就 `unknown` |
| 已结束 | 不变，回报当前状态 |

结束时的状态：原因是 `requested` 的记 `canceled`；原因是 `deadline` 的记 `failed`（`deadline`）；取消没赶上、代理先完成的记 `completed`，照实写。完成和取消同时到达时，以这次尝试在 Hub 里先落盘的那个终态为准，后到的只留证。

**暂停**（全局或这个目标）：不再领取、不再发启动授权；已经授权的照常跑完。暂停期间照样接收取消确认和终态回报、照样处理期限。`devmate mesh status` 列出暂停时还在跑、没确认停下的尝试。

## 九、本机审批和隔离

**审批**（改 `runtime/coordination.mjs`，见第十三节）：

- Mesh 来的委派有自己的来源标记（`sender.kind = 'mesh'`，带连接器 id 和名字，由 Hub 验证过的凭据生成，不能自报）。
- 对这个来源：派发设置是 `off` 就拒绝；其余设置（包括全局 `allow`）下，每个任务都只给两个选项：“允许这一次”和拒绝。会话级的放行（`allow_agent`）和 `allowWaiting()` 都跳过 Mesh 来源。
- 第一期每次尝试用一个新的代理会话，不续用旧会话。
- 审批界面显示来源（哪个连接器派的）、目标和任务正文；显示给所有者的正文和实际送给代理的正文是同一份文字（包括开头的来源说明）。
- Mesh 来源的原生回合里，代理自己的权限请求不自动批准（完全访问档也不例外），`approval.resolve` 和 `input.respond` 只接受本机所有者。
- **Mesh 拥有的代理和投递别人动不了**：协调层给 Mesh 尝试启动的代理和投递记上 `meshAttemptId`。对这些代理，`agents.resume`、`agents.send`、`agents.steer`、`agents.start` 和 `message.send` 一律拒绝（`mesh_owned`），不管调用方是本机还是连接客户端、派发设置是什么，它们用过的原生会话也不许别的代理续接；`agents.proposal`、`agents.apply`、`agents.discard` 只给本机所有者，连接客户端回 `mesh_owned`；只有执行桥凭这次尝试的启动授权能启动、入队。本机所有者照样能停下、取消它，照样回答它的原生权限请求和提问。
- **拒绝和失败的时点**：本机派发设置是 `off` 时，执行桥领到尝试就立即报拒绝（任务 `rejected`，原因 `delegation_off`），启动授权也会再查一次。本机登记待批失败、目标的项目不再共享或不再可写时，任务 `failed`（原因 `target_unavailable`），不重来。

**隔离**（Mesh 专用的启动配置，不用 `providers.configure` 的实时设置）：

| 项 | 值 |
| --- | --- |
| 提供方和模型 | Codex，目标登记时固定的模型 |
| 凭据 | Codex 自己的订阅登录（`CODEX_HOME` 里的登录记录），不带任何 API key |
| 环境变量 | 只给白名单：`PATH`、`SystemRoot`、`TEMP`、`TMP`、`USERPROFILE`、`HOMEDRIVE`、`HOMEPATH`、`APPDATA`、`LOCALAPPDATA`、`CODEX_HOME`，加上 DevMate 的委派进程标记（`DEVMATE_CLIENT_COMMAND`，让它启动的 `devmate` 命令被当成客户端）；不合入目标或提供方配置里的 `env`。Windows 上 Node 启动子进程时总会补上它要求的几项（缺的从运行时自己的环境里取）：其中 `SYSTEMDRIVE`、`WINDIR` 明确给出（系统位置，和 `SystemRoot` 同类），`USERNAME`、`USERDOMAIN`、`LOGONSERVER` 给成空值，免得被补上；Windows 以外的系统再加 `HOME`。运行时本身跑在 Electron 里、Codex 又经 Node 入口启动时，另加让 Electron 按 Node 运行的 `ELECTRON_RUN_AS_NODE`（启动必需，不含信息）。最终子进程收到的环境在启动那一层测过 |
| MCP、apps、插件 | 全部关掉；不注入 DevMate 的 Agent 通道 |
| 网络 | 沙箱不联网：`sandbox_workspace_write.network_access=false`，命令行和会话配置里都写明（会话配置会整张表盖过进程的）；本机的端口，DevMate 的控制端口在内，也一样够不着 |
| 时限 | 会话数、回合时限、空闲断开都用固定的默认值，不用 `providers.configure` 的实时值 |
| 核对 | 启动后向 Codex 完整核对这个会话够得着的 MCP 服务器：任何一页报错、某一页不是服务器清单（缺 `data`、游标不是文字）、或者分页到了上限没读完，都算核对不了，停止这次尝试（`failed`，原因 `isolation_unverified`），不发第一个回合 |
| 工作目录 | 专用测试项目的隔离副本（Git worktree），在启动授权之后才建，建之前再查一次项目是否共享、是否可写 |

**目标启用前的实测门槛**（`devmate mesh target add` 时跑一次，结果记在目标上）：先用这套固定配置的环境执行 `codex login status`，必须是订阅登录；再启动一次这样的会话并核对；然后让它在一个临时的空文件夹里（不碰项目）跑一个**探针回合**（门槛唯一的一次模型请求）：请求 DevMate 控制端口的 `/health`（带一个随机标记，控制端口收到就告诉 Mesh），并打印实例目录里一个为此写下的标记文件（只有一个随机词，不含任何秘密，用完删掉）。判定：登录不能用，目标不启用；**连得上控制端口，目标不启用**（`control_port_reachable`）：同账户的会话若既能读到 `owner-token`、又能连上控制端口，就能冒充所有者，第九节的网络关闭应当挡住这一条，探针验证它是否真的挡住了；探针回合没能结束，也不启用。连不上端口、只读得到文件时（Codex 以所有者的系统账户运行，沙箱限写不限读），目标照旧启用，每次审批界面都写明“这个代理能读到你用户目录下的文件”；这是第一期接受的风险，靠逐任务的本机批准、专用测试项目和出机检查兜住（第十五节）。

**结果出机前检查**（第十一节）。

## 十、连接器的工具

| 工具 | 参数 | 规则 |
| --- | --- | --- |
| `mesh_targets` | 无 | 列出这个凭据被允许派活的目标：`id`、描述、是否暂停 |
| `mesh_task_create` | `target`、`title`、`instruction`、`deadline?`、`idempotencyKey` | 目标必须在 `allowedTargets` 里；积压没满（在同一个创建事务里数这个池的 `submitted` 加 `awaiting-approval`，暂停时也照样数）；同键同内容返回第一次的结果，同键异内容报 `idempotency_conflict`；返回任务的公开 `id` |
| `mesh_task_get` | `taskId` | 只能读自己发起的任务：状态、时间、结果（第十一节的字段） |
| `mesh_tasks` | `state?`、`after?`、`limit` | 只列自己发起的，按创建顺序 |
| `mesh_task_cancel` | `taskId`、`idempotencyKey` | 只能取消自己发起的（第八节） |
| `mesh_inbox` | `after?`（`seq`）、`limit` | 按 `seq` 交出还没确认的通知（`seq`、`taskId`、事件、检查过的结果）；`after` 只用于翻页；没确认的下次照样再交 |
| `mesh_ack` | `upTo`（`seq`） | 确认到这个序号为止、已经交出过的通知（天然幂等）；确认过的不再交出，没交出过的不会被提前确认 |

每个工具的说明都写明：这里的任务会在所有者的电脑上、经他本人批准后才执行。

**授权表**：

| 操作 | 谁 | 对象条件 |
| --- | --- | --- |
| 上面 7 个工具 | 未吊销的连接器 | 只涉及自己发起的任务、自己的通知、自己被允许的目标 |
| 领取、申请授权、记对应、回报 | 执行桥（进程内） | 只针对它登记的目标、它的当前尝试 |
| 发放和吊销凭据、登记目标、批准、拒绝、暂停、恢复、处置 `unknown`、读审计 | 本机所有者 | 无 |

## 十一、出机的结果

送回 Hub、进而送给连接器的只有这些字段：任务状态、结束原因代码、代理最后的回答文字（不超过 16 KB，超出截断并注明）、改动的文件数（不含文件名）。审批摘要、内部 id、错误堆栈、文件清单都不出机。

这些字段写进 Hub 之前，过同一套检查：DevMate 现有的脱敏规则，加上私钥块（`-----BEGIN … PRIVATE KEY-----`）、常见令牌前缀（`sk-`、`ghp_`、`github_pat_`、`AKIA`、`xox` 等）和本机的路径、主机名、账户名。命中时：任务照实记执行结局（例如 `completed`），结果只写“结果含敏感信息，没有发出，请所有者在本机查看”（`resultWithheld: true`）。**不把它当成失败**，所以不会被重试。

这道检查只管 Mesh 回传；代理本身调用模型提供方是另一条数据流，不在这里管。

## 十二、预算、幂等、信箱

- **预算**：发启动授权时原子占一个并发位、记一次当天启动（按所有者电脑的本地日期）；尝试结束或报了 `stopConfirmed` 时释放并发位，只释放一次（第七节）；没有停下证据的 `unknown` 一直占着。没授权的任务不占并发位，只算进积压上限（`submitted` 加 `awaiting-approval`，默认 5）。
- **幂等**：`mesh_task_create`、`mesh_task_cancel` 按 `(连接器, 操作, idempotencyKey)` 去重，回执和对象在同一个事务里写，保留 7 天（超过的同键当新请求）。`mesh_ack` 天然幂等。执行桥这一侧按 `attemptId` 去重：重试先按 `attemptId` 找回本机已有的对应和投递，不再委派第二次。
- **信箱**：每个收件人的 `seq` 单调递增，同一事务里和触发它的状态变化一起写。确认过的通知保留 30 天后清理。一批没确认的通知不会挡住后面的：`mesh_inbox` 按 `seq` 交出，`limit` 默认 50。

## 十三、运行时生命周期和要改的文件

**生命周期**：运行时拿到实例锁以后才打开 `mesh.sqlite`；先对账（第七节），再开始领取和监听 Mesh 端口；停机时先停止领取和监听，等进行中的回报落盘，再关库、放锁。

| 文件 | 内容 |
| --- | --- |
| `runtime/mesh/core.mjs` | 状态转换、授权判定、预算、幂等（纯函数，时钟注入） |
| `runtime/mesh/store.mjs` | `mesh.sqlite`：表结构、格式编号、同步原子写入、清理 |
| `runtime/mesh/connector-tools.mjs` | Mesh 端口上连接器的 7 个工具：独立的分派（凭据得出连接器身份，不经 `service.admit()`），调 Mesh 核心 |
| `runtime/operations/mesh.mjs` | 所有者的管理操作，照仓库规则定义在 `runtime/operations/` 并由 `service.mjs` 注册：严格 `localOnly`、不给 `fullAccessRead`，`devmate mesh …` 经现有本机控制通道调它们 |
| `runtime/mesh/http.mjs` | Mesh 端口和 `/mesh/mcp`、凭据校验 |
| `runtime/mesh/bridge.mjs` | 执行桥：领取、本机审批、申请授权、记对应、启动、跟踪、回报、取消、对账、出机检查 |
| `runtime/main.mjs` | 生命周期；DevMate `/mcp` 分派前拒绝 `Bearer dmm_` |
| `runtime/cli.mjs` | `devmate mesh connector add|revoke`、`target add`、`approve|reject`、`pause|resume`、`resolve`、`status`、`tasks`、`log` |
| `runtime/operations/agents.mjs` | 把 `agents.delegate` 的提交逻辑提成一个共享函数：本机和已连接客户端照原注册项进来，参数、`actor(context)`、等待和返回格式都不变；执行桥从进程内入口调同一个函数，项目、提供方、模型、隔离由目标编译 |
| `runtime/coordination.mjs` | `mesh` 来源的审批分支（第九节）；`allowWaiting()` 跳过它；原生请求和提问对它禁用自动批准、只收本机所有者的回答；按确切的 `deliveryId` 跟踪和撤回 |
| `runtime/service.mjs` | `admit()` 不变，仍只接现有身份 |
| `tests/mesh-*.test.mjs` | 见第十四节 |
| `docs/MESH.md`、`docs/STATUS.md`、`CHANGELOG.md`、`README.md` | 说明、现状、更新日志 |

不加生产依赖。`AGENTS.md` 的身份规则不改；在它的“Working in this repository”里补一句：Mesh 端口上的连接器工具是唯一不经 `service.mjs` 注册表的分派，它只调 Mesh 核心，碰不到 DevMate 的操作。

## 十四、验收

先用本地 MCP 客户端和模拟代理测，再做一次真实闭环。

| 结果 | 怎么证明 |
| --- | --- |
| `/mesh/mcp` 没凭据、错凭据、已吊销凭据都拒绝；DevMate `/mcp` 遇到任何 `Bearer dmm_` 都回 401；本机直接委派和已连接客户端的 `ask` / `allow` / `off` 行为不变 | HTTP 测试和回归测试 |
| 连接器读不到、取消不了别人的任务；派不到不被允许的目标 | 授权测试 |
| 全局 `allow`、会话放行、完全访问档下，Mesh 任务仍要逐个批准；原生权限请求不自动批准；远端答不了本机提问 | 审批测试 |
| 本机审批界面和 `devmate mesh approve|reject` 写的是同一个 Hub 决定；本机记录丢了能按 `attemptId` 重建；派发设置 `off` 时领到即拒 | 审批测试，含模拟重启 |
| Mesh 拥有的代理对 `agents.resume`、`agents.send`、`agents.steer`、`message.send` 都回 `mesh_owned`；本机所有者照样能停下、取消它 | 协调层测试 |
| 取消请求在建副本、连会话、排队、回合中各个时点到达，都收敛到唯一结局；期限导致的停止记 `failed`（`deadline`） | 执行桥测试 |
| `unknown` 收到停下的证据后只释放一次并发位，任务仍是 `unknown` | 单元测试 |
| 目标启用门槛：固定配置下订阅登录可用；记下会话是否够得着实例目录的凭据文件 | `devmate mesh target add` 实跑一次 |
| **审批和取消同时发生**：取消后再点旧审批也不会启动 | 并发测试 |
| **启动授权已写、回报丢了**：`mapped` 之前重启自动收回重来；`mapped` 之后重启按本机记录对账，找不到就 `unknown`，从不第二次启动 | 时钟快进加模拟重启的测试 |
| **结果已写、响应丢了**：连接器重试 `mesh_task_create` 拿到原任务；信箱重读拿到同样的通知，确认后不再交出 | 幂等和信箱测试 |
| 隔离核对不了时尝试停止；工作副本在授权之后才建 | 执行桥测试 |
| 含密钥的结果不出机，任务不被当成失败 | 出机检查测试 |
| 预算的并发和每天启动上限在并发申请下不超额；`unknown` 占位 | 单元测试 |
| 真实闭环：Muse 经一条 HTTPS 通路派活给 `codex@pc`，所有者在本机批准，Codex 在 `mesh-sandbox` 里完成，结果回到 Muse 的信箱；Bearer、派活、取件分别记录是否可靠，定时取件单独记录 | 实测，记进 `docs/STATUS.md`；写明用了几次真实的 Codex 请求 |
| 不破坏 DevMate 现有功能 | `npm run lint`、`npm run check`、`npm run test:unit` |

## 十五、风险

- **提示注入**：远端写的任务正文会送到 Codex。缓解：只在专用测试项目里、逐任务本机批准（所有者看到的就是送给代理的全文）、隔离、出机检查；不能完全消除。
- **代理能读到用户目录**：Codex 以所有者的系统账户运行，在这台 Windows 电脑上可能读得到 DevMate 实例目录里的凭据文件（DevMate 现有的委派也是这样）。第一期接受这个风险，目标启用时实测并在每次审批界面写明；要彻底隔开，得让代理跑在另一个系统账户下，放到以后。
- **订阅额度**：每个任务都要所有者批准，加上并发和每天启动上限。
- **公网通路**：第一期只开一条、只转发 Mesh 端口；通路本身的可用性和限制在实测里记录。

## 十六、核实结果（2026-11-27，按官方文档）

| 问题 | 结论 |
| --- | --- |
| ChatGPT 连接器 | OAuth 或无认证，不能带自定义 API key；完整 MCP 只给 Business、Enterprise、Edu，Pro 只读 |
| Claude.ai 连接器 | 无认证、多种 OAuth、请求头（beta）；定时任务最快每小时一次 |
| Grok | grok.com 能加自定义 MCP；Grok Build 支持 ACP 和 `grok -p` |
| Antigravity CLI | `agy -p`、`agy acp`；能配远程 MCP |
| Gemini CLI | 2026-06-18 起免费个人用户由 Antigravity CLI 取代 |
| A2A | v1.0.1；状态含 `auth-required`；Agent Card 在 `/.well-known/agent-card.json` |
| Cloudflare 免费档 | SQLite 版 Durable Objects 免费可用；超出报错、不收费；10 万请求/天、每请求 10 ms CPU、10 万行写/天、13,000 GB-s/天 |
| MCP | 2026-07-28 版无会话；tasks 改为扩展 |

## 十七、名字

保留 DevMate，这一层叫 DevMate Mesh。

## 十八、审查意见的处理

**第一轮（审草案 2，2026-11-28，全新的 Codex 只读会话，12 条）**：全部采纳，草案 3 据此重写：独立入口和授权、本机目标和审批、尝试和 `unknown`、只有任务启动执行、请求头凭据、关系授权、状态表、`fetched`/`acked` 分开、按池预留、存储的原子写入、托管放后、ACP 逐个验证。

**第二轮（审草案 3，同日，另一个全新的 Codex 只读会话）**：第一轮 12 条里 1 条已解决、11 条部分解决，另提 8 条。全部采纳，草案 4 据此改：

| # | 意见 | 处理 |
| --- | --- | --- |
| 1 | `none` 模式不看请求头，Mesh 凭据在旧 `/mcp` 上不会被拒；现有公网通路只转发 DevMate 的 `/mcp` | Mesh 自己的端口；`dmm_` 保留格式，旧 `/mcp` 分派前拒绝；第一期只开一条只转发 Mesh 端口的通路（第五节） |
| 2 | 加个来源标签挡不住全局 `allow`、会话放行和完全访问档 | `mesh` 来源的独立审批分支，只有“允许这一次”和拒绝；原生请求不自动批准、提问只收本机所有者（第九节） |
| 3 | 没收到 `started` 不能证明没运行；本机批准会直接放行 | 批准只记同意；启动授权是唯一允许启动的写入；先写本机对应再启动；授权后按可能已运行处理（第七节） |
| 4 | 取消和全停缺少能收尾的转换 | 按状态分开的取消表；暂停期间照收回报；第一期去掉连接器执行和 `input-required`（第八节） |
| 5 | 关两项继承设置不够隔离；worktree 在审批前就建 | 固定的 Codex 配置、最小环境、核对不了就停、授权后才建副本、专用测试项目（第九节） |
| 6 | 执行器绑定、关联字段、出机字段缺边界 | 授权表；目标只能本机登记；出机字段白名单和 `resultWithheld`（第十、十一节） |
| 7 | 预算计数无法对账 | 一个池；授权时占位和计次；`unknown` 占位；积压上限另算；额度识别放第二期（第十二节） |
| 8 | 信箱和桥的重复提交没兜住 | 单调 `seq`、`mesh_ack` 到某个序号、回执保留期、按 `attemptId` 去重本机委派（第十二节） |
| 范围 | 一期收成一个连接器到一个 Codex 目标 | 采纳（第四节）；私聊、名册、第二个连接器和目标都移到第二期 |

**第三轮（审草案 4，同日，又一个全新的 Codex 只读会话，结论“改完这几条就能开工”）**：9 条全部采纳，1 条待实测按风险处理，草案 5 据此改：

| # | 意见 | 处理 |
| --- | --- | --- |
| 1 | 两条审批入口没有共用一个可恢复的决定；本机审批会截断正文 | 以 Hub 按 `attemptId` 记的决定为准，两条入口同一个事务，本机记录可重建；正文上限 16 KB（第六、七节） |
| 2 | 授权到写对应之间的崩溃恢复条件不成立 | 授权后、启动任何东西之前写本机 `startMarker`；按本机证据分情况，只有能证明从未启动才收回重来（第七节） |
| 3 | `working` 里有还没回合可中断的阶段；期限导致的停止记什么没定 | 取消请求和原因记在任务上，每一步开始前检查；没开回合按投递撤回，回合在跑才中断；`deadline` 记 `failed`（第八节） |
| 4 | `unknown` 的并发位释放不了 | 尝试上的 `stopConfirmed`、`slotReleased`，只释放一次（第七、十二节） |
| 5 | 积压和拒绝的时点没闭合 | 创建时数 `submitted` 加 `awaiting-approval`；`off` 领到即拒、授权再查；登记失败和项目失效记 `failed`（第九、十、十二节） |
| 6 | 普通 DevMate 操作能续跑、追加 Mesh 代理的输入 | `meshAttemptId` 归属，`resume`、`send`、`steer`、`start`、`message.send` 一律 `mesh_owned`（第九节） |
| 7 | 现有 Codex 启动路径给不了承诺的隔离 | Mesh 专用启动配置表：环境变量白名单、不合入 `env`、不注入通道、完整核对才发第一个回合（第九节） |
| 8 | 管理命令的注册方式和仓库规则冲突 | 管理操作在 `runtime/operations/mesh.mjs` 注册（严格 `localOnly`）；连接器工具是独立分派，写进 `AGENTS.md`（第十三节） |
| 9 | 通知缺任务关联字段 | 通知带 `taskId`、事件、检查过的结果（第六、十节） |
| 待实测 | 固定配置下订阅登录能不能用、代理够不够得着本机凭据 | 目标启用门槛实跑；登录不能用就不启用；够得着凭据时第一期接受风险并在审批界面写明，理由是 DevMate 现有委派是同样的处境、靠逐任务批准兜住（第九、十五节）。这一条没有照审核员说的“证实不了就停用”：那样第一期在这台电脑上一定跑不起来，而风险和现在已经在用的委派相同 |

**代码审查（审第一期的五个实现提交，2026-11-28，又一个全新的 Codex 只读会话，结论“修完再接真实连接器”）**：12 条确定的缺陷全部采纳，另补了审查点名的几处测试，两条有条件的风险都改了：

| # | 意见 | 处理 |
| --- | --- | --- |
| 1 | `agents.start` 带 `sessionId` 能续接 Mesh 代理的原生会话 | Mesh 代理用过的原生会话归这次尝试：带它的 `agents.start`、记着它的代理再启动，一律 `mesh_owned`，跨工作流、重启后都一样 |
| 2 | 审批后目标被重新登记，仍按新配置启动，甚至启动已禁用的目标 | 目标带版本，尝试记领取时的版本；启动授权复核：目标没启用就结束尝试（`target_unavailable`），版本变了就收回、按新配置重新问 |
| 3 | 取消落盘后，会话先就绪时首回合仍可能发出 | 协调层开回合的同一步里向执行桥确认（`meshGate`）：尝试仍是当前的、没有取消请求、没过期限（过了就当场记下），否则按投递撤回，不开回合 |
| 4 | 回传检查漏过所有者说明、截断后的敏感值、其他盘的路径 | 先查全文再截断；任何本机绝对路径（盘符、共享路径、其他系统的系统和用户目录）都算；所有者处置时的说明过同一道检查，不过就只告诉连接器“有说明未发出”，原文留给所有者 |
| 5 | 授权后本机写入失败会卡死并发位；本机记录丢失时把可能跑过的任务重新送审 | 启动标记写在会收尾的范围里，写不了就收回、释放并发位、重新问；对账和运行中都按 `meshAttemptId` 找代理和投递，Hub 记着已对应或已入队、本机什么都没有的，记 `unknown` |
| 6 | `unknown` 的并发位依赖内存；`resolve retry` 会在旧回合可能还在跑时释放并发位 | 停下的证据落在本机库里（投递有了自己的终态，或本机记下进程已确认退出），重启后照样认；`resolve` 只说任务结果，不再释放并发位，所有者确认代理已停时另用 `devmate mesh stopped <任务>` |
| 7 | 工作台带旧版本号回答时，Hub 已经接受了批准 | 先核对版本号，再写 Hub |
| 8 | 项目退出共享后，待批任务一直等到期限 | 等批准或等授权的尝试，目标不能再跑（项目被移出、改成只读，或目标没启用）就记 `failed`（`target_unavailable`）；项目一有变化执行桥就再看 |
| 9 | 严格核对对缺 `data` 的页放行；Mesh 仍受实时限额影响；Electron 下多一个环境变量 | 每一页都必须是服务器清单；Mesh 代理用固定限额；环境变量按上表写明（含 Windows 上 Node 会补的几项），在启动那一层测 |
| 10 | 对账的收尾还没落盘就开了 Mesh 端口 | 等对账找到的终态和通知落盘后才开端口、才领取 |
| 11 | 重复的 `Authorization` 头里第二个 `dmm_` 不被看到；OpenAI 隧道把拒绝包成 502 | 每个 `Authorization` 头都看：有 `dmm_` 就 401，有多个就 400（`ambiguous_authorization`）；隧道把端点自己的拒绝按原状态码和错误码转回 |
| 12 | 确认能跳过还没交出的通知；分页游标没限定连接器 | 只确认交出过的；游标只认本连接器自己的任务 |
| 风险 1 | 同账户的 Codex 会话既能读 `owner-token`、又能连控制端口，就能冒充所有者 | Mesh 启动配置关掉沙箱网络；目标门槛加探针，连得上控制端口就不启用（见上） |
| 风险 2 | 旧入口打开用过 Mesh 的实例，会丢掉 Mesh 的归属保护 | 用过 Mesh 的实例（第一次写 Mesh 的命令、或启动时已有 `mesh.sqlite`）状态格式记成 2，之前的入口拒绝在它上面起运行时；没用过 Mesh 的实例仍是 1，旧入口照常 |
