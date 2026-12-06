# Viper

One repository for my plugin and MCP projects: MCP servers, apps and editor plugins that give ChatGPT, Claude and other clients new abilities. Each project lives in its own folder with its own toolchain, dependencies, license and CI workflow, which runs only when that folder changes. Every folder keeps its full Git history, so `git log -- <folder>` and `git blame` go back to its first commit.

| Folder | Project | Stack | License |
| --- | --- | --- | --- |
| [`devmate/`](devmate) | DevMate: a local-first MCP runtime that lets ChatGPT, Claude and any MCP client work on your own computer (files, search, Git, commands, editor diagnostics, local coding agents), as a VS Code extension, an Obsidian plugin and a command line | Node.js | MIT |
| [`tradepilot212/`](tradepilot212) | TradePilot 212: a self-hosted Trading 212 MCP app with portfolio views, analytics, rebalancing and order preparation, Demo/Live separation and an explicit confirmation for every Live order; also a headless MCP server (`mcp/server.mjs`) with the same tools for any MCP host | TypeScript, Cloudflare Workers | MIT |
| [`xuanshu/`](xuanshu) | 玄枢 XuanShu: an auditable Chinese calendar, BaZi, Zi Wei and Qimen engine with a local web workbench, a REST API and an MCP server | Python, vanilla JS | AGPL-3.0 |

## Working on a project

Open the project's folder and follow its own README. Commands, lockfiles and settings are per project.

```text
cd devmate       && npm ci && npm run check && npm run test:unit
cd tradepilot212 && pnpm install && pnpm check
cd xuanshu       && python -m pytest -q
```

## Installing

- **DevMate**: VS Code Marketplace, Obsidian (Settings → Community plugins → DevMate) or the files of a [release](../../releases). Its releases are tagged with the bare version (`X.Y.Z`, no prefix), because that is how Obsidian finds them; other projects tag `<folder>/v<version>`.
- **TradePilot 212** in Claude Code: `/plugin marketplace add Kukutx/Viper`, then `/plugin install tradepilot212@viper`. Other clients use the `/mcp` URL of your own deployment; see [tradepilot212/README.md](tradepilot212/README.md). Any MCP host can also run the headless server, `node tradepilot212/mcp/server.mjs`, with no install; see [tradepilot212/docs/MCP_SERVER.md](tradepilot212/docs/MCP_SERVER.md).
- **XuanShu**: see [xuanshu/README.md](xuanshu/README.md).

## Repository layout

- `.github/workflows/<folder>*.yml`: each project's checks and releases. Checks run on pushes to `main` that touch that folder or the workflow itself.
- `.github/workflows/viper.yml`: runs on every pull request into `main`, calls the checks of the projects the pull request touches, and reports one `Validation Gate` check. That is the check branch protection requires.
- `.github/dependabot.yml`: dependency updates per folder.
- `.claude-plugin/marketplace.json`: the Claude Code plugin marketplace of this repository.
- `manifest.json`, `versions.json`: copies of DevMate's Obsidian plugin manifest. Obsidian reads them from the root of the repository a community plugin is registered with; `node tools/obsidian-manifest.mjs` keeps them equal to `devmate/` (`--write` copies them).

## Adding a project

Bring a repository in with its history under a new folder, then move its workflow to the root:

```bash
git clone --single-branch https://github.com/Kukutx/<repo> /tmp/<repo>
git -C /tmp/<repo> filter-repo --to-subdirectory-filter <folder>
git fetch /tmp/<repo> HEAD
git merge --allow-unrelated-histories FETCH_HEAD
git mv <folder>/.github/workflows/<file>.yml .github/workflows/<folder>.yml
```

In the moved workflow keep the `push` trigger for `main` with `paths` filters, replace its `pull_request` trigger with `workflow_call`, and add `defaults.run.working-directory: <folder>`. Add the folder to the `changes` job and the gate in `viper.yml`. Also prefix the paths that actions read from the repository root (cache keys and dependency paths, Docker build context, artifact paths). Then add the folder to the table above and archive the old repository.
