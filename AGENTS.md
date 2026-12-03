# Viper：给代理的说明

Viper 是插件和 MCP 项目的单仓库：给 ChatGPT、Claude 等客户端增加能力的 MCP 服务器、应用和编辑器插件。每个顶层文件夹是一个独立项目，有自己的 README、AGENTS.md 或 CLAUDE.md、工具链、依赖和许可证。先读根目录 [README.md](README.md) 的项目表，再读你要改的那个项目自己的说明。

## 规则

- 一次只改一个项目。命令在项目文件夹里运行；项目之间不共享依赖、锁文件或配置，也不互相引用代码。
- 项目自己的规则（测试命令、版本、发布方式）以项目文件夹里的说明为准。CI 在根目录 `.github/workflows/<文件夹名>*.yml`，Dependabot 在根目录 `.github/dependabot.yml`。
- 改项目的 CI 就改根目录对应的 workflow。workflow 用 `defaults.run.working-directory` 进项目文件夹；动作里读路径的参数（缓存依赖路径、artifact 路径、Docker 构建目录、步骤级 `working-directory`）要带上项目文件夹前缀。
- 默认分支 `main`。改动走 PR，`Validation Gate` 绿了再合并。PR 的检查由根目录 `viper.yml` 统一发起：它看 PR 改了哪些项目，只调用这些项目的 workflow，再汇总成一个 `Validation Gate`（分支保护要求的就是它）。项目 workflow 自己只在推到 `main` 时按路径触发，PR 上靠 `workflow_call` 被调用。
- 仓库是公开的：不提交令牌、密码、服务器地址、邮箱等任何密钥或个人信息。

## 发布和安装渠道

- DevMate：推送裸版本号标签 `X.Y.Z`（不带前缀，Obsidian 按裸版本号找发行版）触发 `devmate-release.yml`，发 GitHub 发行版、VS Code 市场（`marketplace` 环境，市场的 trusted publishing：用这次运行的 GitHub OIDC 令牌换市场的临时令牌，不存密钥，也不用 Azure；市场发布者 kukutx 的页面上要有一条信任 Kukutx/Viper、`devmate-release.yml`、`marketplace` 环境的策略）以及开启了的 Open VSX、npm。Obsidian 社区插件读仓库根目录的 `manifest.json` 和 `versions.json`：改 DevMate 版本（`npm run version:set`）后在根目录运行 `node tools/obsidian-manifest.mjs --write`，CI 会核对两边一致。
- TradePilot 212：Claude Code 插件市场是根目录 `.claude-plugin/marketplace.json`（名字 `viper`），插件本体在 `tradepilot212/`。部署由用户自己运行 `pnpm deploy`，仓库里没有自动部署。
- XuanShu：没有部署和发布渠道。
- 别的项目以后要打标签，用 `<文件夹>/v<版本>`，不要用裸版本号，以免和 DevMate 冲突；发行版标成“不是最新”（`gh release create --latest=false`），让 GitHub 页面上的 Latest 一直是 DevMate。DevMate 的 `devmate update` 只认裸版本号标签，本身不受影响。

新项目要进来，按 README 的“Adding a project”做，把它加进项目表，并在 `viper.yml` 的 `changes` 和 Validation Gate 里加上它。
