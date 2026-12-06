# superskills

个人 AI Skills 合集，位于 [Viper](../README.md) 单仓库的 `superskills/` 目录（原 `Kukutx/superskills` 仓库已归档，历史完整保留在这里）。只保存**会改变 Agent 决策的可复用规则、工作流和领域知识**，并用路由、按需加载和可验证完成边界控制上下文质量。

## Runtime model

```text
user task
-> inspect available context and tools
-> choose one primary Skill
-> read SKILL.md and only needed references
-> execute authorized, reversible work
-> verify and self-correct
-> escalate only a true blocker or consequential final step
-> report the outcome
```

核心原则：

- **specific before generic**：领域 Skill 优先于通用方法。
- **one primary skill**：不按关键词堆叠多个 Skill。
- **action before interrogation**：先读取现有资料、使用可用工具并完成已授权的可逆工作；只把真正需要用户决定的阻塞点升级给用户。
- **approval at the boundary**：需要批准的不可逆或高影响动作，先准备好可审查结果，再在最后边界请求批准。
- **execution is not planning**：任务很长或步骤很多，不代表 `project-planner` 是交付物；用户要求执行时，应由领域 owner 执行并在内部规划。
- **progressive disclosure**：默认只读 `SKILL.md`；深层知识按需读 `references/`。
- **maintenance is not runtime**：behavioral eval、来源和少量设计决策只放 `maintenance/`，不随任何安装包分发。
- **single source of truth**：同一规则只保留一个 owner。
- **evidence before claims**：运行、视觉、存档、导出和发布结论必须有匹配证据，验证强度与改动风险相匹配。

## Structure

```text
superskills/
├── plugins/<category>/
│   ├── plugin.json                  # 该分类的名称、版本、描述（唯一手写处）
│   └── skills/<skill>/
│       ├── SKILL.md
│       ├── skill.yaml               # 生成：Muse 导入（tools/generate_skill_yaml.py）
│       └── references/              # optional runtime depth
├── agents/<category>/<skill>/openai.yaml  # 生成：ChatGPT + Codex 适配（tools/generate_openai_yaml.py）
├── maintenance/<category>/<skill>/  # optional evals/sources/decisions，不进任何安装包
│   └── evals/<case>/                # 手写的 claude plugin eval 用例：prompt.md + graders/
├── docs/authoring-guide.md
├── templates/skill-template.md
├── tools/
└── tests/
```

在 Viper 仓库根目录、由本目录工具维护的文件：

```text
.claude-plugin/marketplace.json      # Claude Code 插件市场 viper，superskills-* 条目由 tools/build_manifests.py 生成
.agents/plugins/marketplace.json     # Codex / ChatGPT 插件市场 viper，同上
.github/workflows/superskills*.yml   # 校验、每月来源复查、发布
```

分类是安装单位：每个 `plugins/<category>/` 是一个标准插件，Skill 位于它的 `skills/<skill>/SKILL.md`。这是 Claude Code、Codex 和 `skills` 安装器都能默认发现的结构，宿主直接从仓库安装，没有导出副本。Skill 仍用 `category/skill` 作为路由 ID。

**唯一完整 Skill catalog**：`plugins/meta/skills/skill-router/SKILL.md` 的 `## Catalog` 表格。不要在 README、Project Instructions 或其他文件复制完整路由表。

## Install

按分类安装，只装当前项目或工作区用得到的分类；不要把全部分类装进每个项目。`<category>` 是 `plugins/` 下的目录名。

| 宿主 | 安装方式 |
| --- | --- |
| Claude Code | `claude plugin marketplace add Kukutx/Viper`，再 `claude plugin install superskills-<category>@viper` |
| Codex（CLI / App / IDE） | `codex plugin marketplace add Kukutx/Viper`，再 `codex plugin add superskills-<category>@viper` |
| Cursor、Antigravity CLI、Copilot 等 | `npx skills add https://github.com/Kukutx/Viper/tree/main/superskills --skill <skill>`（[`skills`](https://github.com/vercel-labs/skills) 安装器，按 Skill 名称选择；Antigravity 用 `-a antigravity`，写到 `.agents/skills/`。Gemini CLI 个人用户已于 2026-06-18 停服，改用 Antigravity CLI） |
| Muse | 把 `plugins/<category>/skills/<skill>/`（含 `SKILL.md` + 生成的 `skill.yaml`）复制到 `~/workspace/custom-skills/<skill>/`；见 [docs/multi-agent.md](docs/multi-agent.md)。124 个已于 2026-11-26 全部导入，122 个与仓库一致，social-publish/social-engagement 保留本地定制版 |
| Antigravity (Gemini) | 把 Skill 镜像到工作区 `.agents/skills/`，或试 `agy plugin import claude`；见 [docs/multi-agent.md](docs/multi-agent.md)。未验证 |
| Grok | 未验证，低优先级：路径有据可查（`.grok/skills/`、`~/.agents/skills/`，也读 Claude Code 的 Skill 文件夹），但本仓库未实测；“直接读 Claude Code marketplace”无依据，尚未用 `grok inspect` 核实；见 [docs/multi-agent.md](docs/multi-agent.md) |
| claude.ai 网页 / 桌面 | 在 Customize > Plugins 选择 Add marketplace，填入 `https://github.com/Kukutx/Viper`，再安装需要的 `superskills-<category>`，无需下载；或用 `python3 tools/package_web_skills.py` 生成 `dist/claude-web/<skill>.zip`，在 Customize > Skills 逐个上传，每个 Release 也附带这些 ZIP。**未验证**：按分类的插件安装尚未在 claude.ai 上实际验证过（见下） |
| ChatGPT | 通过 Plugins > Skills 安装单个 Skill，或提交公开插件目录（见 [docs/multi-agent.md](docs/multi-agent.md)）；ChatGPT Project 没有原生 Skill 注册表，手动上传需要的 `SKILL.md` 和 Router。Custom GPTs 已于 2026-12-11 退役，旧的 GPT runtime bundle 已随之删除 |

有原生注册表的宿主只按 `description` 触发 Skill，不加载 Router。OpenAI 文档说明打包在插件里的 Skill 也能在 ChatGPT 的 Chat 和 Work 中使用；本仓库只验证过 Codex 侧的安装，ChatGPT 网页端的启用流程**未验证**，以官方当前说明为准。claude.ai 的插件市场安装只在拆分前的单插件布局上用过，按分类的插件还没有在 claude.ai 上实际安装验证（**未验证**）。已验证的安装路径只有 Claude Code 和 Codex CLI 的 marketplace 安装；其余宿主见 [docs/multi-agent.md](docs/multi-agent.md) 的逐宿主状态表。

插件市场 `viper` 是整个 Viper 仓库共用的，也列出其他项目的插件（如 `tradepilot212`）；Superskills 的插件都以 `superskills-` 开头。以前从 `Kukutx/superskills` 添加过市场的，先移除旧市场 `superskills`，再按上表添加 `Kukutx/Viper`。

更新：Claude Code 先 `claude plugin marketplace update viper`，再卸载并重新安装对应插件（本地文件夹源实测 `claude plugin update` 会切到旧快照）；Codex 用 `codex plugin marketplace upgrade`，本地源同样移除后重新添加；`skills` 安装器用 `npx skills update`。Codex 按 `plugin.json` 的 `version` 缓存，发布新内容前先提升版本。

## Validation

工具统一使用 Python 3.12 及以上（已在 3.12 测试，CI 运行 3.14）。以下命令都在 `superskills/` 目录里运行。

```bash
python3 -m unittest discover -s tests -v
python3 tools/validate_repo.py
python3 tools/export_behavioral_evals.py --check
```

Validator 检查目录形状、入口文件名、frontmatter（只允许 `name` 和 `description`；`name` 不含保留词 `anthropic`、`claude`；`description` 不超过 200 字符、是合法的 YAML 纯文本且不含 XML 标签）、Skill 名称全仓唯一、每个 Skill 的 `skill.yaml` 存在且与 SKILL.md 一致（见 [docs/authoring-guide.md](docs/authoring-guide.md)）、插件清单与版本一致、两份 marketplace 是否过期、Router Catalog 完整性、真实 Markdown 引用、runtime 不引用 maintenance、behavioral eval 路径完整性，以及手写评测用例的形状（`prompt.md`、至少一个 grader、grader 指向的 Skill 存在、用例 ID 不与表格重复）。入口超过 6,500 字节（或 500 行）只给 advisory。

新增或删除分类、修改 `plugin.json` 后重新生成 marketplace（写到仓库根目录，只改 `superskills-*` 条目，其他项目的条目和文件头保持不动）：

```bash
python3 tools/build_manifests.py
```

## Live replay

上面的检查只证明结构。要看真实模型的行为，把 behavioral eval 表格构建成可回放套件，再交给 Claude Code 自带的 eval 运行：

```bash
python3 tools/build_live_evals.py
claude plugin eval dist/live-evals --ablation none --runs 1 --max-cost-usd 2 --no-publish --case "<glob>"
```

`dist/live-evals/` 是生成物：全部 Skill 组成的一个插件加上每个可回放用例。只有 Prompt 是单句引用的行会生成用例，分三类：

| tag | 来源 | 断言 |
| --- | --- | --- |
| `route` | Router 表格里的行，或 Primary 指向另一个 Skill 的行 | 只给原话，预期 Skill 被调用，`Must avoid` 点名的相邻 Skill 未被调用 |
| `behavior` | Primary 就是该表格所属 Skill 的行 | 提示里点名 Skill，由评审模型按 `Must avoid` 判定回答 |
| `reference` | Primary 是 reference 文件的行 | 提示里点名 Skill，预期 reference 被读取 |

`maintenance/<category>/<skill>/evals/<case>/` 下的手写用例原样复制进套件。它们检查一条规则是否真的改变了回答：自带多行提示、具体的评分标准和运行次数，回放时用默认的有/无 Skill 对照，看两组的分差 Δ：

```bash
claude plugin eval dist/live-evals --judge-model sonnet --max-cost-usd 2 --no-publish --case "<case>"
```

Δ 长期为 0 说明当前模型不需要这条规则，可以精简；只为普通模型容易做错、Skill 规则能纠正的行为写手写用例。最近一次记录的基线在 `maintenance/meta/skill-builder/decisions.md`。

Primary 属于 `research` 分类的 `route` 用例另带 `web` tag 和联网工具：没有搜索能力的会话不会把“找东西”路由给调研类 Skill，所以回放它们时要加 `--allow-tools WebSearch WebFetch`，否则结果只能记为未验证。

每个用例是一次真实模型会话，消耗运行者自己的 Claude 用量（订阅额度或 API 费用）。只回放受改动影响的用例（`--case` 只接受一个 glob，`--tag` 可重复），不要把全量回放当作日常检查。结果按模型和宿主分别记录，一次已观测到的失败不因为重跑通过而抹掉。

## Staying current

`python3 tools/check_sources.py --online` 读取所有 `maintenance/**/sources.md`，报告超过复查期限、页面已不存在或仓库已归档的来源。Viper 根目录的 `.github/workflows/superskills-freshness.yml` 每月 1 日运行一次（也可手动运行），有结果时创建或更新一条维护 issue，全部处理后自动关闭；它只提醒复查，不自动改写任何 Skill。

## Releases

发布前把所有插件提升到同一个新版本并重新生成 marketplace：

```bash
python3 tools/build_manifests.py --version 1.2.0
```

手动运行 Viper 根目录的 `.github/workflows/superskills-release.yml`，输入的版本必须与该版本一致（`1.2.0`），发布的标签是 `superskills/v1.2.0`，并且不标为 Latest（Viper 的裸版本号标签和 Latest 属于 DevMate）。`v1.0.0` 及更早的发布留在已归档的 `Kukutx/superskills` 仓库。它先运行测试、Validator 和 eval export，再构建 claude.ai 上传用的 Skill ZIP，连同 SHA-256 校验文件一起发布。已存在的版本不会被覆盖。

Viper 仓库设置了合并后自动删除 head branch。

## Growth rule

新增 Skill/reference 前先检查：

1. 任务是否会重复？
2. 是否存在值得长期保留的独特决策规则？
3. 现有 owner 是否已经覆盖？
4. 新文件是否真的改变行为或明显减少 runtime context？
5. 能否用一个真实 behavioral eval 证明新边界有价值？
6. 新规则是否只是重复全局的规划、询问、批准或工具使用行为？

答案不明确，就不要新增。

## License

本仓库使用 [MIT License](LICENSE)。允许使用、复制、修改和分发，但必须保留原版权和许可证声明；软件按原样提供，不附带担保。
