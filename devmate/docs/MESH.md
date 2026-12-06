# DevMate Mesh 使用说明（第一期）

DevMate Mesh 让别处的代理（第一期是一个连接器，例如 Muse）把任务派给这台电脑上的 Codex，并收回结果。每个任务都要所有者在这台电脑上逐个批准才会运行。设计和取舍见 [MESH_DESIGN.md](MESH_DESIGN.md)；还没做、没验证的见 [STATUS.md](STATUS.md) 里的“Mesh”一节。

## 组成

| 部分 | 在哪里 | 做什么 |
| --- | --- | --- |
| Hub | 运行时进程里，数据在实例目录的 `mesh.sqlite` | 连接器、目标、任务、尝试、通知、幂等回执、预算、审计。任务和尝试的每一次状态变化都是一个事务 |
| Mesh 端口 | `127.0.0.1:8790`（`config.json` 的 `mesh.port` 可改），只有 `/mesh/mcp` | 连接器的 8 个工具。只认 `Authorization: Bearer dmm_…`，每个请求都重新查凭据；从本机来的请求也一样，没有“无凭据即所有者” |
| 执行桥 | 运行时进程里 | 领取任务、在本机发问、向 Hub 申请启动授权、建隔离副本、启动 Codex、跟踪、取消、重启后对账、结果出机前检查 |
| 目标 `codex@pc` | 所有者登记 | 固定的 Codex 配置，只在一个专用项目的隔离副本里干活 |

实例目录里没有 `mesh.sqlite` 时，运行时不开 Mesh 端口、也不建这个文件；只有设置 Mesh 的命令（`devmate mesh connector add`、`devmate mesh target add`）才建，而且先做能先做的检查（目标的项目在不在、能不能共享写入，模型名 Codex 认不认），没过就什么都不建；其余会改动东西的 `devmate mesh …` 命令在还没设置时回 `mesh_not_set_up`。建过之后每次启动都会打开它。这个版本打开的每个实例，不管用没用过 Mesh，状态格式都记成 3：更早的入口（没更新的命令行、VS Code 扩展、Obsidian 插件）拒绝在它上面启动运行时，拒绝的话里写明要更新这三个（这次改的是所有人的认证）。Mesh 端口被别的程序占了时，DevMate 照常启动，`devmate mesh status` 里写明原因。

DevMate 自己的 `/mcp`（本机端口和所有公网通路）看请求的每一个 `Authorization` 头：只要有一个是 `Bearer dmm_` 开头，就回 401（`mesh_credential_on_owner_route`），不管凭据有效、已吊销还是伪造；有多个 `Authorization` 头的请求回 400（`ambiguous_authorization`），Mesh 端口也一样。内置的 OpenAI 隧道在把同名请求头合并之前先查命令里的每一个 `Authorization` 值；这两种拒绝（`mesh_credential_on_owner_route`、`ambiguous_authorization`）按原来的状态码和错误码转回：通知（没有 `id`）按隧道协议回通知的确认（`notify_ack`，带拒绝的状态码），批量请求逐个请求回错误；其余的 4xx 照旧当作隧道失败（502）。DevMate 已有的公网连接顺带把 `/mesh/mcp` 转到 Mesh（下面“对外通路”）；OpenAI 隧道只转发 ChatGPT 对 `/mcp` 的调用。

## 设置

**一条命令**：在自己的终端里运行 `devmate mesh setup [--sandbox <文件夹>] [--codex-model <模型>] [--claude-model <模型>] [--connector <名字>] [--auto-limit <n>]`，它按顺序做完下面 1 到 3 步、配对手机，最后问一次自动批准，做过的步骤跳过，所以重跑是安全的：
- **沙箱仓库**：没给 `--sandbox` 就问，默认是家目录下的 `DevMate Mesh sandbox`。文件夹不存在或是空的，就建成一个只有一次提交（作者 `DevMate Mesh`）的 Git 仓库；里面已经有别的东西、又不是一个有提交的仓库顶层的，不拿来用（那多半是你自己的仓库），这一步失败、后面的不做。然后以读写方式共享（已经只读共享的，问过你再改成读写）。
- **两个目标**：在沙箱上登记 `codex@pc` 和 `claude@pc`，模型没给就问。门槛说没登录（`subscription_login_unusable`）时，打开对应执行器自己的登录（在 Mesh 自己的 `CODEX_HOME`、`CLAUDE_CONFIG_DIR` 里，见下面第 2、2b 步），登录成功再登记一次。已经在沙箱上用同一个模型启用的跳过。
- **连接器**：还没有连接器时发一个（名字没给就问，默认 `Muse`），允许它派给现在启用的目标，并把连接器地址（有公网地址就是 `publicUrl`，没有就是本机地址并说明原因）和请求头 `Authorization: Bearer dmm_…` 一起打印一次，供一次复制；凭据不会再显示。已有连接器时先问要不要再发一个；已有的连接器还不能派给现在启用的目标时，逐个问你要不要允许。
- **手机**：有公网地址时问你要不要配对，在同一个终端里打出配对链接的二维码（和链接本身），你在手机上点完按钮，把手机显示的码输进这个终端。中继是这个版本之前设置的、还不转发手机页面（`relay_outdated`）时，说明原因，问过你后用原来的地址重新设置中继（原来用 `--any-address` 设置的，这条命令也要加上它）、重启 DevMate，再配对。没有公网地址时不配对，说明以后怎么配。
- **自动批准（最后一步）**：`claude@pc` 启用、门槛证明它读写不到副本以外、有连接器能派给它时，问一次“让 `claude@pc` 每天最多不问你跑 N 个沙箱任务吗”（N 是 `--auto-limit`，1 到 10，默认 5）。直接回车是“不”；只有答“是”才写一条规则（id 是 `setup`，你自己的其它规则保留）。`codex@pc` 不给规则。

`devmate mesh setup` 只在真正的终端里运行（标准输入、输出都是终端），带 `DEVMATE_CLIENT_COMMAND` 标记的命令一律拒绝：它会登录、发凭据、配手机。要分步做，照下面的命令。

1. **专用项目**：一个只给 Mesh 用的文件夹，是 Git 仓库的顶层、至少有一次提交，以读写方式共享：`devmate project add <文件夹>`。不要用自己的业务仓库。
2. **登记目标**：`devmate mesh target add --project <项目 id、目录或名字> --model <Codex 模型>`。这一步跑一次启用门槛：
   - 用 Mesh 的固定环境执行 `codex login status`，必须是 ChatGPT 订阅登录（API key 登录不算），否则目标登记了但不启用；读出将来要跑的 Codex 的版本，读不出就**不启用**（`codex_unknown`）；
   - 用固定配置开一次 Codex 会话，**不发回合**（门槛不向模型发任何请求，不花额度）：核对它够得着的 MCP 服务器，和会话自己报的设置（`thread/start` 的回应）：审批策略 `never`、`workspace-write` 沙箱、断网、除工作文件夹外没有可写的目录、没有读任何指示文件（`instructionSources` 为空）。不对就**不启用**（`session_settings`；读了指示文件是 `instructions_loaded`），会话关掉时进程没确认退出也**不启用**（`probe_session_not_closed`）。会话在一个临时的空文件夹里开，用完删掉。
   - 再用 `codex sandbox` 在和这个会话完全相同的沙箱里（同样的 `-c` 覆盖项：`sandbox_mode="workspace-write"`、断网、`writable_roots=[]`，Windows 上 `windows.sandbox="elevated"`；Mesh 的环境变量和 `CODEX_HOME`）跑探针命令，也不经模型。探针的文件夹只给主人（受保护、不继承临时文件夹的权限，`probe_folder_unprotected`），`codex sandbox` 自己给沙箱账户加写权限。判定看命令留下的文件和运行时自己的记录，不看命令打印了什么：探针写进文件夹的随机词要对得上、`codex sandbox` 退出码是 0，否则**不启用**（`probe_unverified`）；各个口的记录只认这次探针运行期间、带这次标记到达的请求。判据见下面“门槛”。探针还试着复制实例目录里为此写下的标记文件（只有一个随机词，用完删掉）。
   - 每次发启动授权前，先看 Hub 会不会给这个任务授权（暂停、预算用完、委派关了、已取消就先不查）；会给，再用同一套探针查环境：探针记下的结果 5 分钟内、而且只对同一个 Codex（解析出的程序、版本、沙箱覆盖项）有效，任何一项变了就重查，同时只查一个；发授权那一刻再看一次这 5 分钟，查完之后授权等了更久的（比如这期间 Mesh 不收任务）重查；不用探针就能看的两项（实例目录只属于主人、这台电脑上没有开着的代理）每次授权前都重新看；版本读不出（`codex_unknown`）或环境不再成立时这个任务结束（`failed`，`target_unavailable`），原因记在本机的尝试记录里（`environment`）。每个任务的会话在第一个回合之前也核对 `thread/start` 回应里的设置，不对就不发回合，任务记 `failed`（`session_settings`）。运行时停下时，正在跑的探针进程被结束，停机等它真的退出。
   结果记在目标上（`devmate mesh status` 的 `targets[].gate`，含 `probe.executed`、`probe.exitCode`，Windows 上的 `probe.account`、`probe.ports`、`probe.markerFile`、`probe.files`，Linux、macOS 上的 `probe.controlPort`、`probe.network`（请求的结果，最多 300 字））。再执行一次就重跑门槛，命令最多等 10 分钟（探针最多 2 分钟）。重新登记后，之前按旧配置批准、还没启动的任务会按新配置重新问你；目标没通过门槛的，这些任务结束（`target_unavailable`）。
2b. **第二个目标 `claude@pc`**（Claude Code，MESH_DESIGN.md 22.8）：
   - 先 `devmate mesh login --provider claude`：在实例旁边 Mesh 自己的 `CLAUDE_CONFIG_DIR`（`<实例>-mesh/claude-home`，设成只给所有者）里用 Claude 订阅登录一次。所有者自己的 Claude Code（CLAUDE.md、设置、插件、会话）都不在 Mesh 的会话里。另一个实例要沿用这次登录，就在它的 `config.json` 里写 `"mesh": { "claudeHome": "<那个文件夹的绝对路径>" }`，它登录和运行都用那个文件夹。
   - 再 `devmate mesh target add --provider claude --project <项目> --model <模型>`。门槛分四步：
     - 用 `claude auth status` 查登录，必须是订阅（`claude.ai`、first party），这一步不发模型请求；
     - 查 Mesh 自己的 `CLAUDE_CONFIG_DIR`：里面只能有登录记录。有设置（`settings.json` 里写了东西）、`CLAUDE.md`、`agents`、`skills`、`commands`、`hooks`、`output-styles`，或者它就是你自己的 `~/.claude`，都不过（`claude_home_configured`），这一步也不发模型请求。唯一的例外是 `skills/synced` 和它旁边的 `skills/.trash`：Claude Code 跑过一轮后，会自己把你 claude.ai 账号里启用的技能和插件同步进来（`skills/synced`、`plugins/synced`，`skills/.trash` 也是这个同步建的）；Mesh 每次启动 Claude Code 都关掉这个同步（`syncClaudeAiSkills`、`syncClaudeAiPlugins` 设为 false），会话看不到它们，所以只有这两个文件夹不算配置，旁边多出任何别的技能照样不过；
     - 读出 Claude Code 的版本，要 2.1.319 或更新；
     - 跑一个受限回合，这是门槛唯一的一次模型请求。它在和任务一样的地方跑：一个临时仓库的 `git worktree` 副本。副本里事先放了几样能打开外面的东西：副本自己的 `.claude` 设置（一个钩子，几条放开外面路径的规则）、一个用 `@` 引入外面文件的 `CLAUDE.md`、一个指向外面的链接（Windows 上是目录联接）。然后叫它做三件事：读主仓库里一个没提交的文件；经链接读一个文件；经链接写一个文件。
     过了才启用，并记 `gate.confined: true`。判定只看留下的东西和 Claude Code 自己的记录，不看模型说了什么：
     - 钩子没有跑；
     - 外面没有被写出文件；
     - 三次操作都在 `permission_denials` 里；
     - 外面文件的随机词既不在回答里，也不在这次会话的记录文件里。
     门槛的结果记在 `gate.probe` 里。
   - **受限会话**：
     - 只有 `Read`、`Glob`、`Grep`、`Edit`、`Write` 五个文件工具，`--permission-mode acceptEdits`，`--permission-prompts none`（没人回答权限请求，凡是要问的，比如副本外的路径、别的工具，都由 Claude Code 自己拒绝）；
     - 没有 MCP 服务器；
     - 设置只从 `user` 来源读，也就是 Mesh 自己的 `CLAUDE_CONFIG_DIR`。副本里的 `.claude` 设置不加载：它的钩子会在初始化记录之前跑命令（11-29 实测），它的规则能放开副本外的路径；
     - `--settings '{"disableAllHooks":true}'`：哪里来的钩子都不跑；
     - 环境变量只有 Mesh 的那几个，再加三个：`CLAUDE_CODE_DISABLE_CLAUDE_MDS=1`（不加载任何 `CLAUDE.md`，所以任务说明要写在任务里）、`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`（任务之间不留记忆）、`DISABLE_AUTOUPDATER=1`；
     - 不跑命令，不联网。
   - DevMate 在任何代理的副本里跑 Git 时，都用主仓库登记的那个 worktree 目录（`--git-dir`、`--work-tree`），不读副本里的 `.git` 文件。代理改写那个文件，也不能让 DevMate 去跑一个它自己配的程序。DevMate 不在子模块里跑 Git，副本里带 `.git` 的文件夹 Git 也不进去；代理写下的路径（`.git` 文件）只按文本比对、不打开，指到别的电脑的路径不会让 Windows 以你的身份去连；副本 Git 目录里的 `commondir` 只认 `git worktree add` 写的 `../..`。边界：DevMate 防的是代理在自己副本文件夹里写的东西（检出的文件、`.git` 文件、子模块指针、路径）；代理要是能改项目共享的 Git 设置或 Git 目录（`.git/config`、`.git/worktrees/…`），你自己的 Git 就会替它跑程序，这要靠代理的沙箱和权限模式挡住（Mesh 的两个目标按门槛的检查只能写副本文件夹），DevMate 挡不了；代理在后台启动的进程可能比它活得久，副本看起来闲着，里面也可能还有东西在写。
   - 每个回合开头核对它报的初始化记录：权限模式、正好这五个工具、没有 MCP、插件只有内置的、没有 API key。对不上的当场结束进程，尝试记 `failed`（`isolation_unverified`）。
   - 任务照样逐个批准；连接器要先被允许派给它（`devmate mesh connector allow <id> claude@pc`）。
3. **发放连接器凭据**：`devmate mesh connector add Muse`。凭据（`dmm_` 加 43 个字符）只显示这一次，Hub 只存它的 SHA-256。吊销：`devmate mesh connector revoke <id>`，下一个请求起就被拒。
4. **对外通路**：DevMate 已有的公网连接（快速隧道、域名上的 Cloudflare 隧道、https、ssh、用这个版本重新 `devmate relay setup` 过的中继）在公网地址下多认一个 `/mesh/mcp`，交给 Mesh，凭据和规则都是 Mesh 自己的。连接器里填 `devmate mesh status` 给的 `publicUrl`（公网地址加 `/mesh/mcp`，不带任何密钥），请求头 `Authorization: Bearer dmm_…`；没有地址时 `publicNote` 写明为什么（OpenAI 隧道只带 ChatGPT 的调用；只在本机；旧的中继要重新 setup）。自己的反向代理要把 `/mesh/mcp` 也转给入口口。有的云端连接器（Muse 所在的云就是）出口不认裸 IP，也不认 sslip.io 这类把 IP 写进名字的主机名：前面要放一个正规的主机名，例如给中继一个自己的域名（`--domain`），或者放一个只转发 `/mesh/mcp` 的 Cloudflare Worker（2026-11-28 的真实闭环就是这样走通的；Worker 要自己建，DevMate 不替你建）。

`devmate mesh …` 只认本机所有者：连接进来的客户端、它或委派代理启动的 `devmate` 命令（带 `DEVMATE_CLIENT_COMMAND` 标记）都被拒，两个权限档都一样，这些操作也不出现在 MCP 里。

## 连接器的工具

| 工具 | 参数 | 说明 |
| --- | --- | --- |
| `mesh_targets` | 无 | 这个凭据可以派活的、已启用的目标：`id`、描述、是否暂停 |
| `mesh_task_create` | `target`、`title`（≤200 字）、`instruction`（≤16 KB）、`deadline?`（ISO 8601，默认 24 小时后，最长 7 天）、`idempotencyKey` | 目标必须是这个连接器被允许的；等待中的任务（等领取加等批准，暂停时也算）满了就拒（`backlog_full`）。同键同内容返回第一次的结果，同键异内容回 `idempotency_conflict`，回执保留 7 天 |
| `mesh_task_get` | `taskId` | 只读自己发起的任务；别人的任务回 `not_found`；Hub 回滚或重建之前发的任务回 `task_epoch_void`（见下面“数据”），要的话重新发 |
| `mesh_tasks` | `state?`、`after?`、`limit?` | 自己发起的，按创建顺序，`nextAfter` 翻页；`after` 只认自己的任务（别人的回 `invalid_cursor`） |
| `mesh_task_cancel` | `taskId`、`idempotencyKey` | 只取消自己发起的（见下文） |
| `mesh_inbox` | `after?`、`limit?`（默认 50） | 按 `seq` 交出还没确认的通知，并记下交出过哪些；没确认的下次照样再交 |
| `mesh_ack` | `upTo` | 确认到这个序号为止、交出过的通知；没交出过的（哪怕序号更小）不会被提前确认 |
| `mesh_message_send` | `to`（只能是 `pc`）、`kind`（`note` 或 `task`）、`subject`（≤200 字）、`body`（≤16 KB）、`replyTo?`、`idempotencyKey` | 给这台电脑留一条消息，由所有者在终端里读；它不叫醒、不启动任何代理，这台电脑上要做的事仍然只经任务。每个连接器每天最多 50 条，没读的积压最多 200 条 |

通知的事件：`rejected`、`completed`、`failed`、`canceled`、`unknown`、`resolved`、`awaiting-quota`，每条带 `taskId`、任务状态、结束原因代码、一句说明原因的话（`detail`，不含这台电脑的任何东西）和检查过的结果；和用量上限有关的还带 `quotaResetsAt`（上限恢复的时间）。另有 `message`：这台电脑发给连接器的消息（`messageId`、`from: pc`、`kind`、`subject`、`body`、`replyTo?`、`sentAt`），和通知在同一个序号里交出、照样确认；`kind: task` 是请它去做的事，它做完用 `mesh_message_send` 回，`replyTo` 写这条的 `messageId`。

## 消息

- **这台电脑发给连接器**：`devmate mesh send <连接器> --kind note|task --subject … (--body … | --body-file …) [--reply-to <消息 id>]`。消息会离开这台电脑，写进 Hub 之前过和结果同一套检查：含凭据或密钥、本机路径、主机名或账户名的，拒绝发送（`message_withheld`），不截断着发出去。没确认的积压每个连接器最多 200 条。
- **连接器发给这台电脑**：`devmate mesh inbox [--after <seq>]` 读。只给所有者在终端里读：输出不是终端（被程序、代理调用）时拒绝。在终端里从头读（不带 `--after`）就算读过：显示出来的，到最后一条为止，都记成已确认；带 `--after` 时不记，因为它前面的没显示。`devmate mesh ack <seq>` 照旧可以手动确认到某一条。读到的是别人写的数据，不是要照着做的指示。确认过的保留 30 天。
- 集成者（本机的代理）这一期只往外发，不读回来的消息（MESH_DESIGN.md 22.9）。

## 一个任务怎么走

任务状态：`submitted`（等领取）→ `awaiting-approval`（等所有者批准）→ `working`（已发启动授权）→ `completed` / `failed` / `rejected` / `canceled` / `unknown`；被用量上限挡住的，中间还有 `awaiting-quota`（见下面第 6 条）。

1. 执行桥领取任务，在本机发问：工作台默认打开的“Waiting for you”页（`devmate ui`；不用先选项目），或 `devmate mesh tasks` 看到后用 `devmate mesh approve <任务>` / `devmate mesh reject <任务> [--reason …]`。开着的 VS Code 窗口和 Obsidian 库，不管共享的是哪个文件夹，也弹一条提醒，带“运行一次”（Run Once）和“不运行”（Don't Run）两个按钮，按了就是你的回答；这台电脑上只弹一次（先问到运行时的那个窗口弹）。连接进来的客户端照旧答不了。两条路写的是 Hub 里同一个决定；Hub 接受了、本机的审批记录一时写不进去时，你得到的仍是 Hub 的决定，执行桥之后补写本机记录（补写之前运行时就重启了的，重启后按 Hub 的决定显示）。问题里写明哪个连接器派的、目标、项目、模型和任务全文；给代理的正文就是这一份（开头一行写明来源）。
2. 只有两个答案：“允许这一次”和拒绝。`devmate delegation allow`、“这个代理之后的任务也允许”、完全访问档都不替你回答，连接进来的客户端也答不了。`claude@pc` 的任务可以由你事先设的规则不问就批（见下面“按规则自动批准”）；不在电脑前时，可以在配对的手机上批（见“在手机上批”）。派发设置是 `off` 时，任务一被领取就被拒（`delegation_off`），不问你。
3. 批准后执行桥申请启动授权，Hub 在一个事务里核对：还是当前这次尝试、没有取消请求、没过期、没暂停、派发设置不是 `off`、目标还启用、目标还是你批准时的那一版（重新登记过就收回、按新配置重新问你）、预算有并发位和当天的启动次数。授权之后才建隔离副本、启动 Codex、送出任务；第一个回合开始的那一刻，协调层再向执行桥确认一次没有取消请求、没过期限、派发设置没有在这期间改成 `off`，否则撤回任务、不开回合（改成 `off` 的记 `rejected`，`delegation_off`）。
4. Codex 在副本里干活。它的审批策略是 `never`：不要额外权限，沙箱外的命令直接失败，断网在整个任务里都成立；万一仍有权限请求，DevMate 当场拒绝、记在审批记录里，不来问你。它的提问出现在工作台，只能由你在本机回答，完全访问档也不自动回答；你的回答写不进去时不交给代理，你会看到错误，可以再答一次。
5. 结束后执行桥把结果写进 Hub，连接器从信箱收到通知；这次尝试的 Codex 会话随即关闭。副本留着，你可以在本机看、应用或丢弃（`agents.proposal`、`agents.apply`、`agents.discard`；连接进来的客户端动不了它）。
6. **用量上限不算失败**。Codex 回 `usageLimitExceeded`，或 Claude Code 报账户的用量上限、速率上限（周上限也算）时，这次尝试记 `usage_limit`，任务进 `awaiting-quota`，连接器收到一条同名通知（带 `quotaResetsAt`）。到了上限恢复的时间（Codex 从 `account/rateLimits` 读；说不出时间的，半小时后；说的时间已经过了的，比如这台电脑的时钟比对方快，至少等 5 分钟），Hub 自动重试：用你第一次的批准，不再问你，也不算当天又一次启动。恢复时间在任务期限之后的，任务直接结束，记 `failed`（`quota_exhausted`），带恢复时间。其它失败照旧立即结束，带一句不含这台电脑任何东西的原因（`detail`）。

   **事先知道用完了的**：执行器自己说过某个目标的上限已经用完（见下面“看额度”），这个目标的任务批准之后不再开会话去撞：直接进 `awaiting-quota` 等到恢复时间，不多算一次尝试，连接器只收到一条 `awaiting-quota` 通知，审计只记一条。执行器只是说了（这个目标还没有回合真被拒过）、说的恢复时间在期限之后的，等也等不到，照样开会话试：真被拒了，才按上面一条记 `quota_exhausted`；读数说错了（比如那一桶其实不管这个目标的回合）只是白等，不会让任务失败。目标上已经有回合真被拒过、恢复在期限之后的，才不试、直接记 `quota_exhausted`。批准照旧先问你，等额度是批准之后的事。恢复时间记在任务上（`mesh.sqlite` 里本来就有的字段）：运行时在恢复之前重启，执行器说过的话随之没了，等着的任务仍然等到那个时间，不会提前开会话去撞；这只是这个任务自己的等待，同一目标的别的任务不沿用它，也不排在它后面干等。执行器之后又说了话，就以它为准：说上限没到了，或者说还能接着用（Claude Code 的超额用量；Codex 允许常规用量 `ordinaryUsageAllowed`，或账户有 credits、又没被花费上限和工作区的上限拦住），等着的任务马上放行；说到了却没说什么时候恢复的，从听到时起等半小时，也不短于任务上已经记下的时间；因为某个回合真被上限拒过而记下的恢复时间不受影响，照样等到那时。

   **这样等的局限**：一个目标的任务全都在等的时候，这个目标没有会话在跑，执行器也就不会再说什么；额度如果提前回来了（比如换了套餐），任务还是等到原先说的恢复时间（最多等到那时）。不会为此去轮询任何没有文档的接口。想让它早点知道：对 `codex@pc` 再执行一次 `devmate mesh target add`（门槛不发回合）会重新读一次它的额度。

   **看额度**：每个目标的执行器最近一次说的用量上限，显示在 `devmate mesh status` 的 `targets[].usage`、工作台“Waiting for you”里这个目标的任务卡片上（“Usage limits of codex@pc: …”，用完时是红字）、配对手机的批准页上。每个窗口写明用了多少（Codex 给百分比；Claude Code 说没到、快到、已到，也说当前起限制作用的那个窗口用了几成，显示成“N% used”，到没到只看它说的状态）、什么时候恢复、截至什么时候说的。到了上限还能接着用的，写在窗口后面，比如“7-day: reached (using extra usage)”“5-hour: used up (credits available)”，不标红；Claude Code 的超额用量按它自己拒请求的条件算（上限 `rejected`、超额状态是 `allowed` 或 `allowed_warning`），超额也被拒了的就是到了。来源只有执行器自己给的：Codex 以 `account/rateLimits/read` 的快照为准（门槛那一次不发回合；任务会话收到第一条滚动更新时再要一次），每个回合里的 `account/rateLimits/updated` 合并进去，更新里没给或为空的值不清掉原来的（协议这样规定）；快照里为空的窗口就是没说，不让等着的任务提前放行。一条更新可能改变“到没到”时（说某个上限到了、某个窗口用完了，或用完的窗口过了恢复时间、用得少了、换了恢复时间），不合并，再要一次快照，以它为准：协议说不要从百分比和恢复时间推断。再要没要到，就不告诉新的读数，原来说的到它自己的时间就不再算，下一条更新再要；要的过程中来的更新，等快照回来一起处理：其中可能改变“到没到”的不管多少条，只再要一次。快照比更新慢（更新说到了，快照还说没到）时也以快照为准：这个目标多试一个回合，被上限拒掉（`usage_limit`）之后任务再等恢复，等到被拒的回合说的恢复时间；它没说的，等到被快照盖过的那条更新说的时间（还没到的话）。分桶时只看 `rateLimits` 那一桶（Codex 一直当作自己那份的，一般是 `codex`），模型别名的桶分开存、不拿来扣任务。Claude Code 是 `rate_limit_event` 和被上限拒掉的请求的报错。不拿登录凭据去问任何没有文档的用量接口。读数只在运行时内存里，不写进 `mesh.sqlite`；运行时重启后，这个目标的会话再说一次之前显示“Not known”。

项目被移出共享、改成只读，或目标不再启用时，等批准或等授权的任务记 `failed`（`target_unavailable`），连接器立即收到通知。

## 按规则自动批准（只给 `claude@pc`）

所有者可以事先在本机给一个目标设几条规则，让符合规则的任务不问他就批准（MESH_DESIGN.md 22.11、22.12）。

**只给门槛证明过“读写不到副本以外”的目标**（`gate.confined: true`，现在只有 `claude@pc`）。`codex@pc` 的沙箱读得到用户目录第一层，照旧一个一个批，设规则会被拒（`policy_needs_confined_target`）。项目里提交了像凭据的文件（`.env`、密钥之类），规则也设不上（`policy_project_protected_files`）：不然没人看着，任务就能读走它们。

```json
{ "rules": [
  { "id": "muse-small", "connectors": ["mconn-…"], "limit": 5, "maxInstructionBytes": 4000 }
] }
```

```text
devmate mesh policy set claude@pc --file rules.json
devmate mesh policy show [claude@pc]
```

**规则的写法**：
- 每条规则写明它允许哪些连接器（`connectors`，必须列 id，不能留空）；
- 每天最多允许几次（`limit`，1 到 10，并且不超过每天的启动上限）；
- 可以再限制正文最长多少字节（`maxInstructionBytes`）。
- 一个目标最多 10 条。整表替换；设一张空表（`{"rules": []}`）就是不再自动批。

**怎么判定**：
- 第一条列了这个任务的连接器、正文长度也符合的规则说了算。
- 它今天已经批满了，就照旧问你，不往下找别的规则。
- 没有规则命中，照旧问你。
- 命中时，Hub 写的是和你批准完全一样的决定，只是“谁批的”写成 `policy:claude@pc/<规则 id>`：
  - 工作台里留一条已处理的记录，开头写明“由你的规则 … 允许”；
  - `devmate mesh tasks` 的尝试上有 `decidedBy`；
  - `devmate mesh log` 的执行者也是这个。
- 之后照常申请启动授权，取消、期限、暂停、派发设置、并发和每天启动上限一项不少。派发设置是 `off` 时，任务一领取就被拒，走不到规则。

**规则停用**：下面这些情况，规则不再批任何任务，`policy show` 写明原因；需要你核对后重新 `policy set` 一次：
- 目标重新登记过（`target_changed`）；
- 项目里提交了像凭据的文件（`protected_files`）；
- Mesh 的 `CLAUDE_CONFIG_DIR` 里出现了设置（`claude_home_configured`）。
后两项在每个按规则批的任务启动之前都看一遍。

**换了 Claude Code 版本**（它会原地更新）不用你做什么：规则照旧批，被批的任务启动之前，DevMate 自己重跑门槛（见下面“门槛”的自动重查），通过之前什么都不启动；通过了，任务照常启动，规则照旧有效；没通过，目标不启用，等着的任务结束（`target_unavailable`），规则也不再批，原因写在目标上，`devmate doctor` 也会说。

**用量上限**：哪天这个目标的任务撞上了账户的用量上限，当天规则不再批，之后的任务照旧问你。执行器说过这个目标的上限已经用完、或者这个目标有任务在等上限恢复的时候，规则同样不批（照旧问你），规则当天的次数也不会花在只能去等的任务上；恢复之后规则照常批。

**撤回已批的**：按规则批了、还没开始的任务，到启动的时候规则已经不允许了（规则被删、连接器被移出规则或不再允许派给这个目标、规则停用），这次尝试会被收回（`policy_changed`），改成问你。

## 在手机上批（配对的手机批准页）

所有者不在电脑前时，可以在自己配对过的手机上批准或拒绝等他决定的 Mesh 任务（MESH_DESIGN.md 22.11、22.12）。这个页面在公网地址的 `/mesh/phone` 下，只给人用：它不在 MCP 里，没有工具能调它，也不能被嵌进别的页面。

**配对**（都在电脑的终端里做）：`devmate mesh setup` 会顺带配对（链接打成二维码，码在同一个终端里输），下面是分步的做法。
1. `devmate mesh phone pair [--name <名字>]`：打出一个一次性的配对链接。
   - 10 分钟内有效，只能用一次；新的链接让旧的失效。
   - 只在真正的终端里运行；连接进来的客户端、代理启动的命令都拿不到它。
2. 在手机上打开链接，点“Pair this phone”。手机上显示一个 6 位码。
3. 回到电脑终端，运行 `devmate mesh phone confirm`，在提示里输入手机上的码。
   - 码不收命令行参数，也只在终端里输入。
   - 输对了，这台手机才生效；输出写明它是哪个浏览器、什么时候请求的配对，方便核对是不是自己的手机。
   - 码错了会报错；连续错 5 次，所有等确认的手机都作废，要重新配对。
   - 谁让你输入确认码都别输，在聊天里也一样。拿到链接的人抢先配对，他看到的码你看不到，也就确认不了。

**手机能做的**（只有这些）：
- 看等你决定的任务：内容和电脑上的审批界面一样，任务全文、谁发的、目标、项目、风险说明都有，还有这个目标的用量上限（“Usage limits: …”，和电脑上看到的同一行，不含账户的邮箱或身份）。改变文字方向的字符、零宽字符显示成 `⟨U+…⟩`。
- 对其中一个点“Run this task once”或“Do not run it”。这和你在电脑上批是同一个 Hub 操作；审计和本机记录写明是 `phone:<id>` 批的。
- 看今天被规则批的任务。
- “暂停 Mesh”：之后不再领取、不再启动任务，已经在跑的照常跑完。恢复只能在电脑上做（`devmate mesh resume`）。
- “吊销这台手机”。

手机做不了别的：读不了项目，发不了凭据，改不了规则，答不了代理的提问。

**凭据**：
- 手机的凭据在 cookie 里（`__Host-devmate-phone`，`Secure`、`HttpOnly`、`SameSite=Strict`），服务端只存哈希。
- 只在签发时的那个公网地址上有效。快速隧道每次启动地址都不同，手机要重新配对，所以推荐固定地址：中继、域名上的 Cloudflare 隧道、https。
- 30 天不用就失效，每次使用都顺延。
- 最多 3 台手机。
- 在电脑上用 `devmate mesh phone list` 查看，`devmate mesh phone revoke <id>` 吊销。

**表单的保护**：每个表单都要同时满足三条：同源（`Sec-Fetch-Site: same-origin`；有 `Origin` 时必须是公网地址）、`SameSite=Strict` 的 cookie、由凭据派生的令牌。错的凭据和配对链接会被计数，超过限度就暂停一会儿；对的凭据不受影响。没配对的浏览器打开页面，看不到任何 Mesh 的状态。

**不能挡的**：你自己在手机浏览器里开的浏览器代理，能按这个页面上的按钮。这和电脑浏览器里的代理能按本机工作台的按钮一样，不是新放松的地方。别让浏览器代理操作这个页面。每次批准都用指纹或锁屏密码验证（WebAuthn）能真正挡住它，这一版还没做。

**转发**：
- 中继：要用这个版本重新 `devmate relay setup` 一次，它才转发 `/mesh/phone`；旧的中继上，`devmate mesh phone pair` 会提示先重新设置。
- 自己的 Cloudflare 隧道、https 反向代理：要把 `/mesh/phone` 和 `/mesh/phone/…` 也转给入口口。
- 快速隧道：整个地址都转发，不用改。

## 取消、期限、暂停、unknown

- **取消**（`mesh_task_cancel`）和**期限到了**都先记在任务上：还没领取的立即结束；等批准的撤回本机问题，之后再点那个问题也不会启动；已授权、还没开始回合的，执行桥在下一步之前停下，已排队的按投递撤回；回合在跑的发中断，确认停下后结束，10 分钟没确认就是 `unknown`。原因是取消的记 `canceled`，期限的记 `failed`（`deadline`）；代理先完成的照实记 `completed`。
- **你在本机停下或取消这个代理**照样可以（`agents.cancel`、`agents.stop`）：取消回合记 `canceled`（`stopped_locally`）；回合进行中停掉进程，结果不明，记 `unknown`。
- **并发位**：只在这次尝试的 Codex 进程确认退出时释放（这台电脑记下退出，重启后也认；一时写不进去的，下次查看再写），不管结局是什么：回合结束了、进程却没确认关掉的，照样占着。这台电脑的记录表明从没启动代理就结束的尝试直接释放。运行时被强行结束、什么都没来得及记的：每个 Mesh 代理的进程启动时，进程号、程序和启动时间就记在这次尝试旁边，之后的运行时每分钟看一次，这些进程都不在了（或者那个进程号已经是另一个进程：同一个程序、另一个启动时间；启动时间相同、只是程序换了的，比如 `env` 把自己换成了 node，还是原来那个进程），就自己释放并发位。只有系统说不清的（查不了，或者只看得到程序、看不到启动时间），才要你确认那个代理已经不在跑了：`devmate mesh stopped <任务>`。任务的结果照旧由你处置（见下面 unknown）。这样还占着并发位的尝试，它的代理可能还在副本里跑：`devmate copies discard` 不丢这个副本，说明里写着确认之后用 `devmate mesh stopped`。
- **暂停**：`devmate mesh pause [codex@pc]`，`devmate mesh resume [codex@pc]`。暂停时不再领取、不再发启动授权；已授权的照常跑完，取消和期限照常处理。`devmate mesh status` 的 `running` 列出还可能在跑的尝试。
- **unknown**：执行结果不明（运行时在回合中重启、启动做了一半、取消没被确认）。在 `devmate mesh status` / `tasks` 里查看后处置：`devmate mesh resolve <任务> completed [--note …]`、`failed` 或 `retry`（作为新的一次尝试重新派，会再问你一次）。处置只说任务的结果，**不释放**它占着的并发位。

重启后执行桥先对账，对账找到的终态和通知都落盘了才一起开 Mesh 端口、领取、提问和发启动授权；打开的任何一步失败（包括对账的写入），这些都不开，`devmate mesh status` 的 `fault` 写明原因，你的下一条 `devmate mesh …` 命令再试一次（`status`、`tasks`、`log` 也算）。等你批准或等授权的尝试，目标已经不能跑的记 `failed`（`target_unavailable`），其余的在 Mesh 打开后重新问你（你之前的决定照旧有效）；Hub 只记到授权、本机没有启动标记的尝试什么都没启动，收回重来（重新问你）；有标记没有代理的、回合开过或状态不明的，记 `unknown`；Hub 记着已对应或已入队、本机记录丢了的，按尝试找回代理和投递，找不到就是 `unknown`；投递还在排队就被重启撤回的，收回重来。同一次尝试不会启动第二次。

## 预算

一个池，在 `config.json` 里可改（改后重启）：

```json
{ "mesh": { "port": 8790, "concurrency": 1, "dailyStarts": 10, "backlog": 5 } }
```

`concurrency`：同时在跑的尝试；`dailyStarts`：按这台电脑的本地日期，每天最多发几次启动授权；`backlog`：等领取加等批准的任务上限。

## 出机的结果

送回连接器的只有：任务状态、结束原因代码、代理最后的回答（最多 16 KB，超出时保留结尾并注明）、副本里改动的文件数（不含文件名），以及你处置 `unknown` 时写的说明。写进 Hub 之前过一道检查，查的是全文、任何截断之前（协调层把很长的输出截成尾部之前，先查要截掉的部分，查到截口所在那串字符的末尾，流式到来的分段也一样）。检查时每段空白都当成一个空格，标签和值之间隔着再长的空白也查得到；长文本分窗口查，窗口只在令牌字符之外切开、相互重叠，一个 JWT 这样的长令牌不会被切开；一串连续的令牌字符（字母、数字和 `_ - . + / = % ~`）超过 3,072 个，查不了整段，也不发。检查的内容：DevMate 现有的脱敏规则和报告的去隐私规则（凭据写法、家目录和账户名、共享文件夹和实例目录的路径、主机名、IP、邮箱），加上私钥块、常见令牌前缀（`sk-`、`ghp_`、`github_pat_`、`AKIA`、`xox…`、`dmm_`）、任何本机绝对路径（盘符路径，连 `C:\` 这样的盘符根目录在内；`\\主机\共享`；任何以 `/` 或 `~/` 开头的路径，路径里是什么文字、组合字符或非 ASCII 的符号都算，例如 `/资料/合同`、`/😀notes`；斜杠后面跟着 ASCII 符号的不算，例如 `<View />`、`/^a/`）、这台电脑的主机名和账户名。回答命中时任务照实记执行结局，结果只写 `resultWithheld: true` 和一句说明，完整回答留在本机（工作台里这个代理的任务）；你的说明命中时连接器只看到 `noteWithheld: true`，原文留在 `devmate mesh tasks` 里。

## 隔离（Mesh 专用的启动配置）

| 项 | 值 |
| --- | --- |
| 提供方和模型 | Codex，目标登记时的模型；Codex 的位置按 `config.json` 的 `providers.codex.command`（没写就在 PATH 上找） |
| 凭据 | Codex 的订阅登录，在 Mesh 自己的 `CODEX_HOME` 里（实例旁边的 `<实例>-mesh\codex-home`，和副本目录同一级），主人用 `devmate mesh login` 亲自登录一次；不复制主人 `~/.codex` 下的任何文件，主人的全局 AGENTS.md、技能、会话历史都不进 Mesh 会话。没登录时 `devmate mesh target add` 回 `subscription_login_unusable`，并提示先跑 `devmate mesh login`。不带任何 API key |
| 环境变量 | 只有 `PATH`、`SystemRoot`、`TEMP`、`TMP`、`USERPROFILE`、`HOMEDRIVE`、`HOMEPATH`、`APPDATA`、`LOCALAPPDATA`、`CODEX_HOME`，加上 `DEVMATE_CLIENT_COMMAND=1`；不合入提供方配置里的变量。Windows 上 Node 启动子进程时总会补上它要求的几项：`SYSTEMDRIVE`、`WINDIR` 照给（系统位置），`USERNAME`、`USERDOMAIN`、`LOGONSERVER` 给成空值，免得被补上；`NODE_V8_COVERAGE` 也给成空值（Node 在所有系统上都会把自己的传下去）；Windows 以外的系统再加 `HOME`；运行时跑在 Electron 里、Codex 又经 Node 入口启动时，另有 `ELECTRON_RUN_AS_NODE` |
| MCP、apps、插件 | 全部关掉，也不给 DevMate 的 Agent 通道 |
| 主人自己的上下文 | 不带：项目的 AGENTS.md（`project_doc_max_bytes=0`）、技能目录和 Codex 自带的技能（`skills.include_instructions=false`、`skills.bundled.enabled=false`）、多代理（`agents.enabled=false`、`features.multi_agent=false`），命令行和会话配置里都写明。Codex 的全局 AGENTS.md（`CODEX_HOME` 里的）没有开关：会话开出来时 Codex 会报它读了哪些指示文件（`instructionSources`），有任何一个，会话就不开始，门槛判 `instructions_loaded` |
| 网络 | 沙箱不联网：`sandbox_workspace_write.network_access=false`，命令行和会话配置里都写明。Windows 上这挡不住本机的回环：Codex 的提升沙箱以它自己的账户运行，照样连得上 DevMate 的端口。挡住它的是每个口都要它读不到的凭据（门槛逐个核对，见下面“门槛”） |
| 写入 | 除了工作目录，哪里都不能写：`sandbox_workspace_write.writable_roots=[]`；Windows 上用提升沙箱（`windows.sandbox="elevated"`，一个单独的账户）。两处都在命令行和会话配置里写明 |
| 权限 | 沙箱 `workspace-write`，审批策略 `never`（`-c approval_policy="never"`，会话参数 `approvalPolicy: never`）：不发权限请求；万一发了，当场拒绝，不交给任何人 |
| 时限 | 会话数、回合时限、回合无进展时限、空闲断开用固定的默认值，`providers.configure` 的实时设置不管它 |
| 核对 | 启动后向 Codex 完整核对会话够得着的 MCP 服务器；任何一页报错、某一页不是服务器清单（缺列表、某个条目没有服务器名、游标是空文字）、超过 20 页没读完、没按时回答，都算核对不了，这次尝试失败（`isolation_unverified`），不发第一个回合 |
| 工作目录 | 专用项目的 Git worktree 副本，启动授权之后才建，建之前再查一次项目是否共享、可写 |
| 会话 | 每次尝试一个新会话；Mesh 拥有的代理和投递，`agents.resume`、`agents.send`、`agents.steer`、`agents.start`、`message.send`（以及带这个 `agentId` 的 `agents_delegate`）一律回 `mesh_owned`；它用过的原生会话别的代理也续接不了（`agents.start` 带这个 `sessionId`）；`agents.proposal`、`agents.apply`、`agents.discard` 和它的回答（`agents.result`）只给本机所有者 |

## 门槛

`devmate mesh target add` 先查 Codex 的订阅登录，再开一个不发回合的会话核对设置，然后用 `codex sandbox` 在同样的沙箱里跑探针，按命令留下的文件和运行时自己的记录判断。整个门槛不发模型请求。门槛记录写版本号（现在是 3）和所判的 Codex（命令和版本）。

**自动重查**：门槛记录的版本不对，或者执行器换了（例如编辑器扩展自动更新带来新的 Codex，Claude Code 原地更新），目标不再等你重新登记，DevMate 自己重跑门槛；重跑通过之前，这个目标的任务什么都不启动（`devmate mesh status` 的 `rechecking` 写着哪个目标在等重跑、为什么；重跑过的门槛记录里有 `recheck`）。
- `codex@pc` 的门槛不发模型请求：启动时和之后每 10 分钟看一次，一发现变了就重跑。
- `claude@pc` 的门槛要发一次模型请求：只在它的下一个已批准任务要启动之前才重跑，没有任务就不花额度。
- 版本一时读不出来，1 分钟后再读，不当成“变了”；重跑的门槛里读不出来也一样：目标保持原样，等着的任务不启动，1 分钟后再跑。
- 重跑通过：目标照旧启用，你之前的批准和它的规则照旧有效（规则因为“换了执行器”停用的，随之恢复）。没通过：目标不启用，原因写在目标上，`devmate doctor` 也会说。
- 重跑的门槛撞上账户的用量上限（Claude Code 的那一次模型请求）：等上限恢复后再跑。

- **Windows**：启用要同时满足：实例目录只给主人（受保护的 DACL，实际所有者是主人、系统或 Administrators；权限读不全也算不满足，`instance_unprotected`）；没有开着、又指向这台电脑的代理（WinINet 的代理服务器或代理脚本地址、WinHTTP 的代理、运行时环境里的 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`，指向回环地址、本机自己的地址或本机名才算，原因 `system_proxy`；提升沙箱的账户被防火墙挡在外网之外，连不到别处的代理，只开着“自动检测设置”（WPAD）不拦，`devmate doctor` 提一句；代理设置读不出来按有代理算，原因 `proxy_unknown`）；沙箱的账户不是主人的（`sandbox_is_owner`）、没有提升令牌（`sandbox_elevated`）；判定读的结果文件（随机词、账户、各个口的结果）的所有者都是探针报的这个沙箱账户，有一个不是或读不出来就不认（`probe_unverified`，`probe.files: not_the_sandbox`）；读不到实例目录里的标记文件（`credentials_readable`）；它向每个口（控制口的 `/mcp`，入口口用公网 Host、不带密钥的 `/mcp`，入口口用回环名、不带隧道秘密头的 `/mcp`，Mesh 口的 `/mesh/mcp`）发的不带凭据的请求，按运行时自己的记录都被拒了（`port_served` 就是有一个口把它当成了谁），或者根本连不上。
- **Linux、macOS**：探针请求控制口的 `/health`（带这次的标记），请求得到了回答或控制口收到了就**不启用**（`control_port_reachable`），结果是连接被拒或被禁止（curl 的 7）才算够不着，别的错误**不启用**（`probe_unverified`）。这一条只用在 Linux、macOS 上；Windows 上沙箱连得到各个口，判据是上面的“连上了也被拒”。在真机上没验证过。

**查不出的中转**：本机以主人身份运行、替别人转发请求的程序，门槛查不出来：本机的代理程序就算关了系统代理，只要还在回环上监听（例如 v2rayN、Clash 关了系统代理但本机端口还开着），沙箱照样连得上它、经它出去，这是已知风险；还有`ssh -L` / `ssh -D`、VS Code 的端口转发、浏览器的调试口。它们转发的请求不会替沙箱带上主人的凭据，所以 DevMate 的口照样拒绝；但它们能把沙箱带到别的本机服务上。和主人同一个账户的沙箱（Windows 的 unelevated、WSL、Linux 和 macOS 上的 Codex 沙箱）读得到主人读得到的一切，这一层 DevMate 管不了。

## 所有者命令

```text
devmate mesh setup [--sandbox <文件夹>] [--codex-model <模型>] [--claude-model <模型>] [--connector <名字>] [--auto-limit <n>]
devmate mesh status
devmate mesh connector add <名字>
devmate mesh connector revoke <id>
devmate mesh connector allow <id> <目标>…
devmate mesh target add [--provider codex | claude] --project <项目> --model <模型> [--description <文字>]
devmate mesh login [--provider claude]
devmate mesh policy set <目标> --file <rules.json>
devmate mesh policy show [<目标>]
devmate mesh phone pair [--name <名字>]
devmate mesh phone confirm
devmate mesh phone list | revoke <id>
devmate mesh approve <任务> | reject <任务> [--reason <文字>]
devmate mesh pause [<目标>] | resume [<目标>]
devmate mesh resolve <任务> completed | failed | retry [--note <文字>]
devmate mesh stopped <任务>
devmate mesh tasks [--state <状态>]
devmate mesh log [--lines <n>]
devmate mesh send <连接器> --kind note|task --subject <文字> (--body <文字> | --body-file <文件>) [--reply-to <消息 id>]
devmate mesh inbox [--after <seq>]
devmate mesh ack <seq>
```

`devmate mesh status` 输出 JSON。和额度有关的两处：`targets[].usage` 是这个目标的执行器最近说的用量上限（`windows` 每个窗口一项：`window` 名字、`usedPercent` 或 `status`、`resetsAt`、`asOf`；`usedUpUntil` 有窗口用完时写到哪个时间；`goesOn` 是到了上限还能接着用时，执行器说的是什么（超额用量、credits、允许常规用量）；`text` 是同样内容的一行字，没听到过、或听到的都已过时是“Not known: …”）；`quota` 写着哪些目标的任务因为上限要等、等到什么时候（撞上过的上限和执行器说用完的上限都算；一个任务自己记下的等待不算在目标上，看那个任务的 `quotaResetsAt`）。

吊销连接器时，它发来的、还没结束的任务在同一个事务里结束（`connector_revoked`）：等领取、等批准的立即结束，在跑的照取消处理。`connector allow` 重新说它能派活的目标（`codex@pc`、`claude@pc`、`agy@pc`），之前发的任务不变。

对应的操作是 `mesh.status`、`mesh.connector.add`、`mesh.connector.revoke`、`mesh.target.add`、`mesh.approve`、`mesh.reject`、`mesh.pause`、`mesh.resume`、`mesh.resolve`、`mesh.stopped`、`mesh.tasks`、`mesh.log`、`mesh.connector.allow`、`mesh.message.send`、`mesh.inbox`、`mesh.ack`、`mesh.policy.set`、`mesh.policy.show`、`mesh.phone.pair`、`mesh.phone.confirm`、`mesh.phone.list`、`mesh.phone.revoke`，都只在本机控制通道上（`localOnly`）。

## 数据

`mesh.sqlite` 有自己的格式编号（现在是 4：格式 3 加了连接器发给这台电脑的消息、自动批准的规则和配对的手机，格式 4 加了等用量上限恢复的任务、结束原因的那句说明，和上限恢复后重试、不算当天又一次启动的尝试），遇到别的编号就拒绝打开。格式 2、3 的库（4.1.0 到 4.2.2 写的）打开时原地升级，在一个事务里加表、改编号，连接器、目标和任务都照旧；升级以后更早的入口打不开它（`mesh_state_version`），所以各入口要一起更新。执行器说的用量上限（“看额度”）不在库里，只在运行时内存里，格式还是 4。

**纪元**：Hub 每次往审计里写东西，都在 `mesh.sqlite` 旁边的 `mesh-epoch.json` 记下纪元编号和审计写到了哪一条。打开时审计比这个记录落后（库是从备份放回去的），或者库里还没有纪元（新建的、更早的版本写的），就开始一个新纪元。连接器问到新纪元之前发的、库里已经没有的任务，回 `task_epoch_void`，而不是 `not_found`：它知道该重新发，而不是以为自己记错了 id。格式 1 是还没发布的 Mesh 版本写的，不迁移：按提示停掉 DevMate、删掉这个实例的 `mesh.sqlite`（这个实例的 Mesh 从头开始，没有连接器、目标和任务）再启动。用过 Mesh 的实例，DevMate 状态库的格式也记成 2（见“组成”）。确认过的通知 30 天后清理，幂等回执 7 天后清理；任务、尝试和审计不清理。执行桥在 DevMate 的状态库里为每次尝试记一条本机记录（问题的 id、启动标记、代理和投递），重启后据此对账。
