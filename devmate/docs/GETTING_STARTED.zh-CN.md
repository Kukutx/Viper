# 上手教程：让 ChatGPT 在你的电脑上干活

[English](GETTING_STARTED.md) | [简体中文](GETTING_STARTED.zh-CN.md)

这份教程带你从零走到“在 ChatGPT 网页里说一句话，它就读你的项目、改文件、跑测试”。用 `devmate setup` 大约五分钟。每一步都写了做完应该看到什么；看到的不一样，就先停在那一步，翻到后面的[卡住了怎么办](#卡住了怎么办)。

接 Claude.ai 的步骤一样，只有第 3 步填地址的位置不同。只想让同一台电脑上的 Claude Code 或 Codex 用 DevMate，`devmate setup` 也会把 DevMate 加给它们，见 [README](../README.zh-CN.md#同一台电脑上的客户端)。

## 你需要什么

- 一台 Windows、macOS 或 Linux 电脑，上面有你的项目。
- [Node.js](https://nodejs.org) 24 或更高。还需要 Git 2.41 或更高和 ripgrep；`devmate setup` 会检查它们，缺的在你同意后装上。
- 一个能添加自定义 MCP 连接器的 ChatGPT 或 Claude 账号。哪些套餐能改文件、哪些只能读，由它们决定，见 [你的套餐允许什么](../README.zh-CN.md#你的套餐允许什么)。

## 第 1 步：装上 DevMate

选一种就行，以后可以再加别的入口，它们共用同一个运行时。

- **命令行**：从 [Releases](https://github.com/Kukutx/Viper/releases) 下载 `devmate-cli-<版本>.tgz`，运行 `npm install -g ./devmate-cli-<版本>.tgz`。以后的新版本用 `devmate update` 更新。
- **用 VS Code**：在扩展视图里搜索 **DevMate** 并安装。VS Code 带的命令行只给它自己用；想在终端里运行 `devmate setup`，命令行也要装上。

## 第 2 步：`devmate setup`

在项目文件夹里打开终端，运行：

```powershell
devmate setup
```

它边做边问，每个问题方括号里都有默认答案，直接回车就用它：

1. **DevMate 需要的东西**：Node.js、Git、ripgrep，Windows 上还有 PowerShell 7（模型习惯用 `&&` 连接两条命令，系统自带的 PowerShell 5.1 不认这个写法）。缺的会提出用系统自己的安装工具（`winget`、`brew`、`apt-get` 或 `dnf`）来装，你同意才装。
2. **运行时**：在后台启动它，已经在运行就直接用。
3. **要干活的文件夹**：共享你所在的这个文件夹，可读可写。在你的用户主目录里运行时，它会问共享哪个。模型只能碰你共享的文件夹；只想让它读，加 `--read-only`。
4. **ChatGPT 和 Claude.ai 怎么连到你的电脑**：默认用快速隧道，也可以选别的（见下表）。快速隧道需要 Cloudflare 的小程序 `cloudflared`，缺的话它会提出帮你装。
5. **带着这条通路重启运行时，并验证**：它会一直等到一个真正的 MCP 客户端经这条通路连到这个运行时，端到端走通（通常不到一分钟）。
6. **地址**：放进剪贴板，不显示出来，并写清在 ChatGPT 和 Claude.ai 里填在哪里（就是这里的第 3 步）。
7. **浏览器和编程 Agent（你同意才做）**：问你要不要让 Chrome 和 Edge 连到 DevMate；本机装了 Claude Code、Codex、Claude Desktop 的，把 DevMate 加进去。

应该看到类似下面的几行，最后一行是 `DevMate is set up.`：

```
[ ok ] Git: C:\Program Files\Git\cmd\git.exe
[done] Started the runtime (port 8788).
[done] Shared "MyApp" (write): C:\Projects\MyApp
[done] Clients in the cloud reach DevMate by Cloudflare quick tunnel.
[done] The address https://<一个名字>.trycloudflare.com/mcp/<key> reaches this computer, checked end to end.
[done] The address is in your clipboard (it is not shown here: whoever has it works on this computer as you). Paste it only into your own client.
```

出现 `[FAIL]` 的那一行会写明原因。修好后再运行一次 `devmate setup`：做过的会跳过（`[skip]`），从停下的地方接着做。任何时候都可以用 `devmate doctor` 全面检查。

| 你的情况 | 用哪一种 | 特点 |
| --- | --- | --- |
| 先试试看 | 快速隧道 | 什么都不用注册。DevMate 重启、更新时地址不变；**电脑重启或停止 DevMate 之后地址会变**，变了就要在 ChatGPT 里重新添加一次 |
| 只用 ChatGPT，账号能登录 OpenAI Platform | OpenAI 隧道 | 隧道 ID 永远不变，不经过第三方。只有创建隧道的那个账号的 ChatGPT 能用 |
| 长期用，有自己的域名 | Cloudflare 隧道 | 地址永远不变，可以加登录。域名的 DNS 要由 Cloudflare 管理 |
| 长期用，有自己的服务器 | 自己的中继 | 地址不变，中间没有任何第三方。DevMate 通过 SSH 把服务器配好 |

快速隧道之外的几种见 [README 的“连接客户端”](../README.zh-CN.md#chatgpt-网页版和-claudeai)。比如 `devmate setup --connection relay --relay root@203.0.113.7 --domain devmate.example.com` 配置一个中继；不带 `--connection` 时它会问。

**写进脚本时**，`devmate setup --yes` 什么都不问：没用选项给出的保持原样，不带 `--install` 不装任何程序，浏览器和客户端只在带 `--chrome`、`--clients detected` 时才注册。所有选项见 `devmate help`。

## 第 3 步：把地址交给 ChatGPT

`devmate setup` 之后地址就在剪贴板里。以后要再拿，下面三种办法给出的是同一个地址：

- 命令行：`devmate mcp-url`。
- VS Code：点底部状态栏的 **DevMate**，选 **Copy MCP URL**。
- 浏览器扩展：点 DevMate 图标，点 **Copy the MCP address**。

> **这个地址要像密码一样对待。** 快速隧道没有登录，地址最后那一段密钥就是唯一的锁：拿到完整地址的人能读写你共享的项目、在你的电脑上运行命令。只把它粘贴进你自己的 ChatGPT 或 Claude，不要发到聊天群、截图或工单里。`devmate doctor` 和 `devmate setup` 显示的地址是不带密钥的，可以放心贴。

**在 ChatGPT 里添加。** 下面是 2026 年 11 月的界面，按钮上的字随界面语言和版本会有出入，位置和顺序是一样的：

1. 打开 `chatgpt.com/plugins`。
2. 点“添加”，选“添加自定义 MCP 服务器”。
3. 名字填 `DevMate`。
4. “服务器地址”里粘贴刚才复制的地址。（用 OpenAI 隧道的话：连接类型选“Tunnel”，粘贴隧道 ID。）
5. “认证”选“无认证”。（给通路加了登录的话选 OAuth，见 README。）
6. 勾上那个表示你了解风险的确认框。
7. 点“创建为插件”，再点“连接”。

连接成功后，ChatGPT 会列出 DevMate 提供的工具。想让它不必每用一个工具都问你一次，在这个插件的设置里把“授权”改成允许全部工具；保持默认也可以，它会在改东西之前问你。

**在 Claude.ai 里添加**：设置里的连接器（Connectors）→“添加自定义连接器”→ 粘贴同一个地址。

确认它真的连上了：`devmate doctor`。`client` 那一行会写着最近连上来的客户端是谁、什么时候。

## 第 4 步：第一次对话

新开一个对话，确认 DevMate 插件在这次对话里是启用的，然后一句一句试：

1. `给我一个项目概览。` 它会调用 `project_overview`，告诉你分支、改动、技术栈和能跑的脚本。
2. `在项目里搜 TODO，列出前十条。`
3. `运行测试，告诉我哪些失败了。`
4. `修掉第一个失败的测试，改完再跑一遍。` 这一步它会改文件。每一处改动都可以撤回：让它“把刚才的改动撤回”，或者自己打开 `devmate ui --open`，选上项目，看 **More → Changes**。
5. 装了 DevMate 的浏览器扩展的话：`列出我浏览器现在打开的标签页。`

模型看到的是你共享的项目，别的文件夹它碰不到。它运行的命令是以你的系统账户在你的电脑上真的运行的。

## 第 5 步：它想让别的 Agent 干活时，你来点头

ChatGPT 可以把一整件任务交给你电脑上装的 Codex 或 Claude Code。那花的是你在它们那边的账户和额度，所以默认每个任务都先问你：ChatGPT 会说“the owner has to allow this task at their computer first”，任务停在那里，什么都还没运行。

在你的电脑上回答：

- VS Code 和 Obsidian 不管打开的是哪个文件夹，都会弹出提醒，上面有 **Run Once**（运行一次）和 **Don't Run**（不运行）两个按钮（这台电脑上只弹一次，不是每个窗口都弹）；
- 或者打开工作台：`devmate ui --open`。它默认打开 **Waiting for you**（等你决定）：所有项目里等你决定的事都在这里，不用先选项目。那里显示任务的原文、用哪个 Agent 和模型，可以允许这一次、允许并在这个 Agent 连着时不再问、或者拒绝。

不想每次被问：`devmate delegation allow`。完全不让客户端派任务：`devmate delegation off`。这两条只能在你自己的电脑上执行，连进来的客户端改不了。

## 每天怎么用

- **运行时一直在后台。** 关掉 VS Code 或终端不会停掉它。要停：`devmate stop`。
- **更新**：`devmate update` 装上最新的命令行，并用它重启运行时；VS Code 的扩展由插件市场更新，正在跑的运行时比扩展旧时，只要里面没有 Agent 在干活、没有命令在跑，VS Code 会自己用新版本重启它。哪个入口落后于其他入口，`devmate doctor` 会说出来，并写明怎么更新。
- **DevMate 更新或你重启了运行时之后**：什么都不用做，快速隧道也一样：隧道一直在跑，地址不变。
- **电脑重启、注销，或你停止了 DevMate（`devmate stop`、编辑器里的停止）之后**：用快速隧道的话地址变了，第 3 步要重做一次（`devmate setup` 会把新地址放进剪贴板）。（2026 年 11 月时 ChatGPT 不能修改已有插件的地址，只能新建一个；旧的那个卸载掉，名字被占着的话先给旧的改名。）这是快速隧道的性质。不想重做，就换一种地址固定的通路。
- **换一个项目**：在那个文件夹里运行 `devmate setup`，或 `devmate project add <文件夹>`，或在 VS Code 里运行 **DevMate: Change Folder Sharing**。共享了不止一个项目时，在对话里告诉模型你说的是哪一个。
- **看它做过什么**：`devmate ui --open` 打开工作台。

## 换电脑

旧电脑上的东西都不用拷：在新电脑上装好 DevMate，运行 `devmate setup`。不要把实例目录（`~/.devmate/runtime`）拷过去：里面的东西是那台电脑自己的（它的项目路径、发给它的客户端和连接器的凭据、它的权限设置）。

会自己跟过来的：

- **ChatGPT 和 Claude.ai** 以及你在里面的设置；只有你给它们的地址可能会变（见下面）。
- **VS Code 扩展**（插件市场）和 **Obsidian 插件**（Obsidian 自己的插件列表，或拷进库里），像在第一台电脑上一样各自安装。
- **你的项目**，放在哪里都行：在新电脑上重新共享（在每个文件夹里运行 `devmate setup`，或 `devmate project add`）。

要在新电脑上重新弄的，以及弄完以后要做什么：

| 什么 | 在新电脑上 | 然后 |
| --- | --- | --- |
| 给 ChatGPT 和 Claude.ai 的通路 | `devmate setup`（快速隧道，或你选的那种） | 把新地址给你的客户端：第 3 步。快速隧道的地址一定是新的 |
| 自己的中继 | 先在旧电脑上停掉 DevMate（`devmate stop`）：中继的端口同一时间只能被一台电脑占着。然后在新电脑上运行 `devmate relay setup user@host`（或 `devmate setup --connection relay`）。新电脑要能用 SSH 密钥登录那台服务器：先把新电脑的公钥加进服务器的 `~/.ssh/authorized_keys` | 中继的地址是新的：给你的客户端。不需要 `devmate relay remove`：从新电脑配置会在服务器上替换掉旧的 |
| OpenAI 隧道 | `devmate connect openai-tunnel --tunnel-id <同一个 ID>`，再 `devmate secret set CONTROL_PLANE_API_KEY`（platform.openai.com 上的 runtime key），然后 `devmate restart`；或者 `devmate setup --connection openai-tunnel --tunnel-id <同一个 ID>`，它会问密钥并重启 | ChatGPT 里什么都不用改：隧道 ID 不变。把旧电脑上的 DevMate 停掉，让同一时间只有一台电脑在接这条隧道 |
| 那台电脑上的 Claude Code、Codex、Claude Desktop | `devmate setup` 会加上（或 `devmate client add <客户端>`） | 各自新开一个会话。旧电脑上发给它们的凭据可以在旧电脑上作废：`devmate client revoke <客户端>` |
| 浏览器扩展 | `devmate chrome install`，再从它给出的文件夹加载扩展（chrome://extensions，开发者模式，加载已解压的扩展程序） | |
| DevMate Mesh | 在终端里运行 `devmate mesh setup`：它建好沙箱仓库，Mesh 自己的 Codex 和 Claude Code 还没登录的，带你登录，登记 `codex@pc` 和 `claude@pc`，发连接器的凭据并和连接器地址一起打印一次，用二维码配对手机，最后问一次要不要让 `claude@pc` 每天不问你跑几个沙箱任务（只有答“是”才写这条规则） | 把新的地址和凭据（`dmm_…`）交给连接器（比如 Muse）；在旧电脑上作废旧的（`devmate mesh connector revoke <id>`） |
| 权限档和派任务的设置 | 原来是 `devmate access full`、`devmate delegation allow` 的，在新电脑上再设一次 | |

## 安全上要知道的三件事

1. **地址就是钥匙。** 没开登录时，能访问地址的人就是“你”。
2. **可写就等于能在你电脑上运行命令。** DevMate 不是沙箱。对不完全信任的客户端，只用只读共享。
3. **默认是“受保护”档**：共享文件夹、读取 `.env` 这类凭据文件、回答 Agent 的提问，都只能你在自己的电脑上做。嫌麻烦可以 `devmate access full` 把这些交给连进来的客户端，随时可以 `devmate access guarded` 收回。打开完全访问又没有登录时，请格外保管好地址。

完整的规则在 [SECURITY.md](../SECURITY.md)。

## 卡住了怎么办

先运行 `devmate doctor`。它逐项检查，并在每个有问题的项目下面用 `->` 写出怎么修。再运行一次 `devmate setup`，它会补做还没做的。

| 你看到的 | 怎么办 |
| --- | --- |
| ChatGPT 连接时报错，或工具列表是空的 | `devmate doctor` 看 `connection.public` 是不是 `[ ok ]`。不是的话地址没通：等十几秒再试。一直不通、而你用的是快速隧道，就换个新地址：`devmate connect quick --new-address`，再 `devmate restart`（VS Code 里：**DevMate: 换一个新的快速隧道地址**），把新地址（`devmate mcp-url`）给 ChatGPT |
| 昨天还好好的，今天 ChatGPT 说连不上 | 用的是快速隧道，电脑重启过或 DevMate 停止过，地址变了（`devmate doctor` 会说地址从什么时候起没变过）。重做第 3 步 |
| ChatGPT 能读不能改 | 你的套餐对自定义连接器只允许读，或者项目是只读共享的。`devmate project list` 看 `access` |
| 模型说文件夹要“由所有者在自己的电脑上共享” | 你来共享：在装了 DevMate 的编辑器里打开它，或 `devmate project add <文件夹>` |
| 模型说“the owner has to allow this task at their computer first” | 见第 5 步 |
| 命令报错说 `&&` 不是有效的语句分隔符 | 命令跑在 PowerShell 5.1 里。装 PowerShell 7（`devmate setup` 会提出帮你装）后 `devmate restart` |
| `DevMate … is still running, older than this command` | 更新之后运行时还是旧的：`devmate restart` |
| `devmate doctor` 说各个入口的版本不一致 | 它会写明哪个落后、怎么更新：命令行用 `devmate update`，VS Code 由插件市场更新，Obsidian 插件在它的社区插件里更新 |
| 浏览器扩展说连不上 DevMate | 先 `devmate start`。还是不行，运行 `devmate chrome`，它会说浏览器有没有登记、有没有连上 |

要报告问题：`devmate doctor --report` 会生成一份去掉了凭据、路径、账户名和地址的报告，发出去之前请自己再看一遍。

## 手动做的同样步骤

`devmate setup` 做的事，拆成一条条命令：写脚本只做其中一步，或者想看清每一步时用。

```powershell
devmate doctor                          # 缺什么，以及安装它的命令
devmate start                           # 在后台启动运行时
devmate project add C:\Projects\MyApp   # 共享一个文件夹（只读用 --read-only）
devmate connect quick                   # 快速隧道（winget install Cloudflare.cloudflared，brew install cloudflared）
devmate restart                         # 让它生效
devmate doctor                          # [ ok ] connection.public: https://<一个名字>.trycloudflare.com/mcp/<key> reaches this runtime
devmate mcp-url                         # 给客户端的地址
devmate chrome install                  # 浏览器
devmate client add claude-code          # 或 codex、claude-desktop
```

在 VS Code 里：**DevMate: Start DevMate Runtime** 会共享打开着的文件夹，**DevMate: Configure Connection** 关于通路问的就是 `devmate setup` 问的那些问题，并用同一条命令保存。

更多内容：[README](../README.zh-CN.md) 是完整的参考，[现状](STATUS.md) 如实列出了哪些验证过、哪些没有。
