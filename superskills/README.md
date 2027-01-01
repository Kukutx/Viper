# superskills

个人 AI Skills 合集，位于 [Viper](../README.md) 单仓库的 `superskills/` 目录（原 `Kukutx/superskills` 仓库已删除，提交历史完整保留在这里）。这里只收**会改变 Agent 决策、执行或验证方式的可复用规则、工作流和领域知识**，并用路由、按需加载和可判定的完成条件控制上下文质量。

每个 Skill 是一个符合 [Agent Skills 规范](https://agentskills.io/specification)的文件夹，同一份文件可以在 Claude Code、claude.ai、Codex、ChatGPT 和其他兼容宿主上使用。

## 插件一览

分类是安装单位，每个分类是一个插件。下表由 `tools/build_manifests.py` 从各分类的 `plugin.json` 生成，不要手改。每个 Skill 的标题、描述和文件夹见 [docs/skills.md](docs/skills.md)，同样从 frontmatter 生成；唯一手写、也是唯一用于路由的 Skill 目录是 Router 的 `## Catalog`（`plugins/meta/skills/skill-router/SKILL.md`）。

<!-- BEGIN GENERATED: plugin table (tools/build_manifests.py) -->
| 分类 | 插件 | Skill 数 | 内容 |
| --- | --- | ---: | --- |
| `creative` | `superskills-creative` | 6 | Image-generation direction, art animated with code, pixel-art scenes and loops, promo video planning, narrated knowledge videos and xTool F1 engraving design. |
| `data` | `superskills-data` | 4 | Data analysis and pre-share checks, metrics reviews, SQL query writing and chart design. |
| `design` | `superskills-design` | 6 | App Store / Play Store visual assets, project media, landing page design, UI design review, review of existing images, and editorial diagram design. |
| `development` | `superskills-development` | 16 | Bug diagnosis, code review, technical design, spec-driven development, implementation planning, technical debt triage, Drupal and WordPress sites, Godot 4.x (shared, 2D, 3D) and sprite animation pipelines, plus security audits, Expo apps, GSAP web animation and Three.js browser games. |
| `ecommerce` | `superskills-ecommerce` | 3 | Shopify theme, Liquid and store integration work, inventory reorder decisions, and ecommerce visual plans for product images, PDP and listings. |
| `finance` | `superskills-finance` | 18 | Bookkeeping and close, cash flow, payables and collections, payroll checks, internal controls testing, variance analysis, valuation, financial models, unit economics, buying and selling a business, stock research and screening, company profiles, rates and currency analysis, portfolio reports and US self-employed tax preparation. |
| `legal` | `superskills-legal` | 3 | Contract review, NDA triage and privacy compliance checks for non-lawyers. |
| `marketing` | `superskills-marketing` | 17 | Positioning, marketing plans, launches, events, SEO and app store optimization, ads, experiments, conversion, content strategy, email and SMS sequences, competitors, creator partnerships, social publishing and engagement. |
| `meta` | `superskills-meta` | 5 | Prompt optimization, Skill authoring, cross-session memory, AI tool accounts and the Superskills router. |
| `operations` | `superskills-operations` | 8 | Release gates, site release pipelines, SOPs, incident response, crisis communications, change management, vendor evaluation and status reports. |
| `people` | `superskills-people` | 3 | Hiring, interviews and offers, performance reviews, and keeping career surfaces consistent. |
| `personal` | `superskills-personal` | 3 | Divination readings, generational context analysis and non-diagnostic psychology reflection. |
| `planning` | `superskills-planning` | 4 | Idea evaluation, cross-workstream project roadmaps, inbox and task digests, and the scheduled daily brief. |
| `product` | `superskills-product` | 4 | PRDs and MVP scope, roadmap prioritization, pricing and paywalls, onboarding and retention. |
| `research` | `superskills-research` | 3 | Web resource discovery, evidence-led research briefs and user research. |
| `sales` | `superskills-sales` | 7 | Sales call prep and recap, outreach, deal and pipeline reviews, RevOps, quotes and proposals, grant and RFP bids. |
| `science` | `superskills-science` | 3 | Reviews of single-cell RNA-seq quality control, scvi-tools model choice and results, and nf-core pipeline runs, from pasted metrics, samplesheets and logs. |
| `support` | `superskills-support` | 3 | Customer support triage, replies and escalations, help-center articles, review replies and win-back. |
| `writing` | `superskills-writing` | 11 | Business email, store listing copy, marketing copy, brand voice guides, personal voice, social content, interface microcopy, multilingual documents, truthful resumes, natural Chinese editing, and Chinese novel writing. |

共 19 个插件、127 个 Skill，版本 1.2.1。
<!-- END GENERATED: plugin table -->

## 安装

按分类安装，只装当前项目或工作区用得到的分类。全部装上会超出部分宿主的描述预算（Codex 默认约 8,000 字符，Claude Code 约为上下文的 1%），描述被缩短或丢弃后，Skill 就不容易被触发。`<category>` 是上表第一列。

| 宿主 | 安装方式 | 状态 |
| --- | --- | --- |
| Claude Code | `claude plugin marketplace add Kukutx/Viper`，再 `claude plugin install superskills-<category>@viper` | 已实测 |
| Codex（CLI / App / IDE） | `codex plugin marketplace add Kukutx/Viper`，再 `codex plugin add superskills-<category>@viper` | 已实测 |
| claude.ai 网页 / 桌面 | Customize > Plugins > Add marketplace，填 `https://github.com/Kukutx/Viper`，再装需要的 `superskills-<category>`；或在 Customize > Skills 上传单个 Skill 的 ZIP（每个 Release 附带，也可用 `python3 tools/package_web_skills.py` 生成到 `dist/claude-web/`） | 按分类的插件安装未实测 |
| Cursor、Antigravity、Copilot 等 | `npx skills add https://github.com/Kukutx/Viper/tree/main/superskills --skill <skill>`（[`skills`](https://github.com/vercel-labs/skills) 安装器，需要 Node.js 22.20 以上；`-a antigravity` 写到 `.agents/skills/`） | 能列出全部 Skill |
| ChatGPT | Plugins > Skills 上传单个 Skill，或把分类做成插件提交公开目录；ChatGPT Project 没有 Skill 注册表，只能手动上传需要的 `SKILL.md`、它的 `references/` 和 Router | 未实测 |
| Muse | 把 `plugins/<category>/skills/<skill>/` 整个复制到 `~/workspace/custom-skills/<skill>/` | 2026-11-26 已全部导入 |
| Antigravity 插件导入、Grok | 见 [docs/multi-agent.md](docs/multi-agent.md) | 未实测 |

有原生注册表的宿主只看 `description` 决定是否触发，不加载 Router；Router 只服务没有注册表的宿主，在 Codex 和 ChatGPT 上被设为只能显式调用（`$skill-router`）。各宿主的细节、未验证项和描述预算的实测数在 [docs/multi-agent.md](docs/multi-agent.md)。

插件市场 `viper` 由整个 Viper 仓库共用，也列出其他项目的插件（如 `tradepilot212`）；Superskills 的插件都以 `superskills-` 开头。以前从 `Kukutx/superskills` 添加过市场的，先移除旧市场 `superskills`，再按上表添加 `Kukutx/Viper`。

更新：Claude Code 先 `claude plugin marketplace update viper`，再卸载并重新安装对应插件（本地文件夹源实测 `claude plugin update` 会切到旧快照）；Codex 用 `codex plugin marketplace upgrade`，本地源同样移除后重新添加；`skills` 安装器用 `npx skills update`。Codex 按 `plugin.json` 的 `version` 缓存，发布新内容前先提升版本。

## 工作方式

```text
用户任务
-> 读取已有上下文，使用可用工具
-> 选一个主 Skill
-> 读 SKILL.md，只在需要时读 references/
-> 完成已授权、可撤销的工作
-> 验证并自我修正
-> 只把真正的阻塞点或不可撤销的最后一步交给用户
-> 报告结果
```

- **领域优先**：领域 Skill 先于通用方法，一次只选一个主 Skill，不按关键词叠加。
- **先做再问**：先读已有资料、用可用工具、完成已授权的可撤销工作；只把真正需要用户决定的事升级。
- **批准放在边界上**：不可撤销或影响大的动作，先把可审查的结果准备好，再在最后一步请求批准。
- **执行不是规划**：任务长、步骤多，不代表交付物变成计划；用户要求执行时由领域 Skill 执行，规划在内部完成。
- **按需加载**：默认只读 `SKILL.md`，深层知识放 `references/`。
- **维护材料不进运行时**：评测、来源和设计决策只放 `maintenance/`，不随任何安装包分发。
- **唯一真源**：同一条规则只有一个归属；生成文件只从唯一的手写处生成。
- **有证据再下结论**：运行、视觉、导出和发布结论要有对应证据，验证强度与改动风险相称。

## 目录结构

```text
superskills/
├── plugins/<category>/
│   ├── plugin.json                  # 分类插件的名称、版本、描述（唯一手写处）
│   └── skills/<skill>/
│       ├── SKILL.md                 # 唯一手写的 Skill 入口：name、description、license + 正文
│       ├── references/              # 可选：按需读取的深层内容，只有一层
│       ├── LICENSE.txt              # 仅改编自其他项目的 Skill：上游许可证全文
│       ├── agents/openai.yaml       # 生成：Codex 和 ChatGPT 的显示名与调用策略
│       └── skill.yaml               # 生成：Muse 导入
├── maintenance/<category>/<skill>/  # 可选：behavioral-evals.md、sources.md、decisions.md、evals/<case>/，不分发
├── docs/                            # 写作指南、多宿主说明、退役跟踪、clone/reverse 政策、生成的 Skill 一览
├── templates/skill-template.md      # 新 Skill 的起点
├── tools/                           # 生成器、校验器、打包和评测工具
└── tests/                           # 工具的单元测试
```

由本目录工具维护、位于 Viper 仓库根目录的文件：

```text
.claude-plugin/marketplace.json      # Claude Code 插件市场 viper，superskills-* 条目由 tools/build_manifests.py 生成
.agents/plugins/marketplace.json     # Codex / ChatGPT 插件市场 viper，同上
.github/workflows/superskills*.yml   # 检查、每月来源复查、发布
```

`plugins/<category>/skills/<skill>/SKILL.md` 是 Claude Code、Codex 和 `skills` 安装器都能默认发现的结构，宿主直接从仓库安装，没有导出副本。Skill 在路由和评测里用 `category/skill` 作为 ID。

## 修改与检查

写或改 Skill 之前读 [docs/authoring-guide.md](docs/authoring-guide.md)；新 Skill 从 [templates/skill-template.md](templates/skill-template.md) 开始。改完之后在 `superskills/` 目录运行（Windows 上把 `python3` 换成 `python`）：

```bash
python3 tools/sync_adapters.py     # 改了 SKILL.md 或 plugin.json 后：重新生成 skill.yaml、agents/openai.yaml、两份 marketplace、上面的插件表和 docs/skills.md
python3 tools/check.py             # 全部检查，遇到第一个失败就停
```

`check.py` 依次运行：生成文件是否最新、工具单元测试、仓库校验（`tools/validate_repo.py`）、behavioral eval 导出、Agent Skills 官方参考校验器，以及 claude.ai ZIP 和实时评测套件的试构建（写到临时目录，不碰 `dist/`）。官方校验器需要先安装一次，版本和哈希都已固定：

```bash
python3 -m pip install --require-hashes -r tools/requirements-spec.txt
```

没装时本地会跳过这一步并给出提示，CI 用 `--require-spec` 强制运行。工具需要 Python 3.12 以上，CI 用 3.14。仓库校验负责的完整规则以 `tools/validator_repo.py` 为准；入口超过 6,500 字节或 500 行、描述超过 190 字符、描述缺少排除说明，只给提示，不算错误。

## 实时回放

上面的检查只证明结构。要看真实模型的行为，把 behavioral eval 表格构建成可回放套件，再交给 Claude Code 自带的 eval 运行。改了 `description`、路由或 reference 边界之后，只构建受影响的用例：

```bash
python3 tools/build_live_evals.py --affected-since origin/main...   # 本分支改了什么（REF... 取与 HEAD 的合并基点）
python3 tools/build_live_evals.py --affected-since HEAD             # 只看还没提交的改动
```

它把那个提交和工作区（含未提交、未跟踪的文件）比较，只把受影响的用例写进 `dist/live-evals/`，并打印 `description` 变了的 Skill、各 tag 的用例数和原样回放这批用例的命令，照着运行即可，例如：

```bash
claude plugin eval dist/live-evals --ablation none --runs 1 --max-cost-usd 2 --no-publish --tag table
claude plugin eval dist/live-evals --judge-model sonnet --max-cost-usd 2 --no-publish --case "<手写用例>"
```

选中规则：`description` 变了的 Skill 被点名的 `route`、`negative` 和手写用例（含只有 `Must avoid` 里的相邻 Skill 变了的），reference 文件或指向它的行变了的 `reference` 用例，Router `## Catalog` 变了时 Router 表格的 `route` 和 `negative` 用例，以及新增或改过的用例；细节见 [docs/authoring-guide.md](docs/authoring-guide.md) 的 Behavioral evals。没有受影响的用例时它清空套件并说明无需回放；要手动指定用例用 `--only <ID>`（可重复），不带参数则构建全部用例。

`dist/live-evals/` 是生成物：全部 Skill 组成的一个插件，加上选中的可回放用例。只有 Prompt 是单句引号原话的行会生成用例，它们都带 `table` tag：

| tag | 来源 | 断言 |
| --- | --- | --- |
| `route` | Router 表格里的行，或 Primary 指向另一个 Skill 的行 | 只给原话，预期 Skill 被调用，`Must avoid` 点名的相邻 Skill 未被调用 |
| `behavior` | Primary 就是该表格所属 Skill 的行 | 提示里点名 Skill，由评审模型按 `Must avoid` 判定回答 |
| `reference` | Primary 是 reference 文件的行 | 提示里点名 Skill，预期 reference 被读取 |
| `negative` | Primary 写 `none` 的行 | 只给原话，`Must avoid` 点名的 Skill 都不应被调用 |

`maintenance/<category>/<skill>/evals/<case>/` 下的手写用例原样复制进套件。它们检查一条规则是否真的改变了回答：自带多行提示、具体的评分标准和运行次数，回放时用默认的有/无 Skill 对照，看两组的分差：

```bash
claude plugin eval dist/live-evals --judge-model sonnet --max-cost-usd 2 --no-publish --case "<case>"
```

分差长期为 0 说明当前模型不需要这条规则，可以精简；只为普通模型容易做错、Skill 规则能纠正的行为写手写用例。最近一次记录的基线在 `maintenance/meta/skill-builder/decisions.md`。Primary 属于 `research` 分类的 `route` 用例带 `web` tag，回放时要加 `--allow-tools WebSearch WebFetch`（`--affected-since` 打印的命令会在需要时带上），否则结果只能记为未验证。

每个用例是一次真实模型会话，消耗运行者自己的 Claude 用量。只回放 `--affected-since` 选出的用例，不要把全量回放当作日常检查。结果按模型和宿主分别记录，一次已观测到的失败不因为重跑通过而抹掉。

## 来源复查

`python3 tools/check_sources.py --online` 读取所有 `maintenance/**/sources.md`，报告超过复查期限、页面已不存在或仓库已归档的来源；对脚本一律返回 404 的站点（首页也是 404，例如 ftc.gov）不算页面已不存在，登记行写明 `(archived)` 的仓库不重复提醒；到期的 GitHub 来源同时写明从上次复查的月份起上游有多少次提交，没到期但改动很多（100 次以上）的单独列出。Viper 根目录的 `.github/workflows/superskills-freshness.yml` 每月 1 日运行一次（也可手动运行），有结果时创建或更新一条维护 issue，全部处理后自动关闭；它只提醒复查，不自动改写任何 Skill。宿主格式的退役跟踪见 [docs/deprecation-watch.md](docs/deprecation-watch.md)。

## 发布

发布前把所有插件提升到同一个新版本，并重新生成 marketplace 和插件表：

```bash
python3 tools/build_manifests.py --version 1.3.0
```

合并进 `main` 后，在那个提交上打标签并推送（标签规则不让工作流自己创建发布标签）：

```bash
git tag superskills/v1.3.0 <main 上的提交>
git push origin superskills/v1.3.0
```

标签触发 Viper 根目录的 `.github/workflows/superskills-release.yml`：先核对标签与所有插件的版本一致、提交在 `main` 上，运行 `tools/check.py --require-spec`，再为每个 Skill 构建一个 claude.ai 上传用的 ZIP，连同 SHA-256 校验文件和自上一版以来的改动一起发布，并且不标为 Latest（Viper 的裸版本号标签和 Latest 属于 DevMate）。中途失败时重新运行即可，会补全已有的发布；在分支上手动运行只检查和构建，不发布。

## 新增 Skill 的门槛

新增 Skill 或 reference 前先回答：

1. 任务会不会重复出现？
2. 有没有值得长期保留的独特决策规则？
3. 现有的 Skill 是否已经覆盖？
4. 新文件是否真的改变行为，或明显减少运行时上下文？
5. 能否用一个真实的 behavioral eval 证明新边界有价值？
6. 新规则是不是只在重复通用的规划、询问、批准或工具使用行为？

答案不明确，就不要新增。

## 许可

本目录使用 [MIT License](LICENSE)。每个 `SKILL.md` 的 `license` 字段写明许可，因为 Skill 常被单独复制或上传。改编自其他开源项目的 Skill 在自己的文件夹里附 `LICENSE.txt`，包含本仓库的 MIT 声明和上游项目的许可证全文，随插件、ZIP 和 `npx skills add` 一起分发；来源和改动说明记在对应的 `maintenance/<category>/<skill>/sources.md`。
