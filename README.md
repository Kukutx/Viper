# Viper

[![Repository checks](https://github.com/Kukutx/Viper/actions/workflows/repository.yml/badge.svg?branch=main)](https://github.com/Kukutx/Viper/actions/workflows/repository.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/Kukutx/Viper/badge)](https://securityscorecards.dev/viewer/?uri=github.com/Kukutx/Viper)

One repository for my plugin and MCP projects: MCP servers, apps, editor plugins and Agent Skills that give ChatGPT, Claude and other clients new abilities. Each project lives in its own folder with its own toolchain, dependencies, license and CI workflow, which runs only when that folder changes. Every folder keeps its full Git history, so `git log -- <folder>` and `git blame` go back to its first commit.

New here? [GETTING_STARTED.md](GETTING_STARTED.md) shows how to add a project to your AI client, set up your machine, make a change and start a new MCP project.

<!-- projects:start (generated from tools/projects.json by `node tools/viper.mjs readme --write`) -->
| Folder | Project | Stack | License | Checks on main |
| --- | --- | --- | --- | --- |
| [`devmate/`](devmate) | **DevMate**: a local-first MCP runtime that lets ChatGPT, Claude and any MCP client work on your own computer (files, search, Git, commands, editor diagnostics, local coding agents), as a VS Code extension, an Obsidian plugin and a command line | Node.js | MIT | [![devmate](https://github.com/Kukutx/Viper/actions/workflows/devmate.yml/badge.svg?branch=main&event=push)](https://github.com/Kukutx/Viper/actions/workflows/devmate.yml?query=branch%3Amain) |
| [`tradepilot212/`](tradepilot212) | **TradePilot 212**: a self-hosted Trading 212 MCP app with portfolio views, analytics, rebalancing and order preparation, Demo/Live separation and an explicit confirmation for every Live order; also a headless MCP server (`mcp/server.mjs`) with the same tools for any MCP host | TypeScript, Cloudflare Workers | MIT | [![tradepilot212](https://github.com/Kukutx/Viper/actions/workflows/tradepilot212.yml/badge.svg?branch=main&event=push)](https://github.com/Kukutx/Viper/actions/workflows/tradepilot212.yml?query=branch%3Amain) |
| [`superskills/`](superskills) | **Superskills**: my everyday Agent Skills, one plugin per category (writing, research, development, design, finance and more), with a router for hosts without a Skill registry, behavioral evals and per-Skill claude.ai ZIPs | Markdown, Python tooling | MIT | [![superskills](https://github.com/Kukutx/Viper/actions/workflows/superskills.yml/badge.svg?branch=main&event=push)](https://github.com/Kukutx/Viper/actions/workflows/superskills.yml?query=branch%3Amain) |
| [`xuanshu/`](xuanshu) | **玄枢 XuanShu**: an auditable Chinese calendar, BaZi, Zi Wei and Qimen engine with a local web workbench, a REST API and an MCP server | Python, vanilla JS | AGPL-3.0-only | [![xuanshu](https://github.com/Kukutx/Viper/actions/workflows/xuanshu.yml/badge.svg?branch=main&event=push)](https://github.com/Kukutx/Viper/actions/workflows/xuanshu.yml?query=branch%3Amain) |
<!-- projects:end -->

The table is generated from [`tools/projects.json`](tools/projects.json), the one list of projects that the README, the pull request checks and Dependabot all follow.

## Working on a project

Open the project's folder and follow its own README. Commands, lockfiles and settings are per project. These commands check each one locally:

<!-- commands:start (generated from tools/projects.json by `node tools/viper.mjs readme --write`) -->
```text
cd devmate       && npm ci && npm run check && npm run test:unit
cd tradepilot212 && pnpm install && pnpm check
cd superskills   && python tools/check.py
cd xuanshu       && python -m pytest -q
```
<!-- commands:end -->

`node tools/viper.mjs verify` runs them for the projects your branch changed (`verify <folder>` or `verify --all` to choose). `node tools/viper.mjs doctor` first tells you whether this machine has the tools and versions they need, and what to install if not. `node tools/viper.mjs status` shows, from GitHub, each project's last checks on `main`, latest release, open pull requests and security alerts.

The `&&` chains work in bash, zsh, cmd and PowerShell 7. In Windows PowerShell 5.1, which has no `&&`, run `node tools/viper.mjs verify <folder>`: it runs the same commands one after another.

Changes outside the project folders (workflows, this README, the registry) are checked by the root tooling, which needs Node.js 22.18 or later. These two commands work in every shell:

```text
npm ci --prefix tools
npm run all --prefix tools
```

## Installing

- **DevMate**: VS Code Marketplace, Obsidian (Settings → Community plugins → DevMate) or the files of a [release](../../releases). Its releases are tagged with the bare version (`X.Y.Z`, no prefix), because that is how Obsidian finds them; other projects tag `<folder>/v<version>`.
- **TradePilot 212** in Claude Code: `/plugin marketplace add Kukutx/Viper`, then `/plugin install tradepilot212@viper`. Other clients use the `/mcp` URL of your own deployment; see [tradepilot212/README.md](tradepilot212/README.md). Any MCP host can also run the headless server, `node tradepilot212/mcp/server.mjs`, with no install; see [tradepilot212/docs/MCP_SERVER.md](tradepilot212/docs/MCP_SERVER.md).
- **Superskills**: on claude.ai, Customize → Plugins → Add marketplace `https://github.com/Kukutx/Viper`, then install the `superskills-<category>` plugins you need. In Claude Code: `/plugin marketplace add Kukutx/Viper`, then `/plugin install superskills-<category>@viper`. Single-Skill ZIPs, Codex, ChatGPT and the `skills` installer: see [superskills/README.md](superskills/README.md).
- **XuanShu**: see [xuanshu/README.md](xuanshu/README.md).

## How changes are checked

Every change reaches `main` through a pull request, and a pull request merges when its **Validation Gate** is green.

```mermaid
flowchart LR
  PR[Pull request] --> C[Changed projects<br/>tools/projects.json]
  PR --> R[Repository checks<br/>registry, workflows, secrets,<br/>dependencies, templates]
  C -->|touched| P[Checks of each touched project]
  R --> G{Validation Gate}
  P --> G
  C --> G
```

- **Project checks** run only for the projects whose paths the pull request touches. A change to `viper.yml` runs them all.
- **Repository checks** run on every pull request: the registry and everything that must agree with it, [actionlint](https://github.com/rhysd/actionlint) and [zizmor](https://docs.zizmor.sh) on the workflows, a [gitleaks](https://github.com/gitleaks/gitleaks) scan of the whole history, GitHub's dependency review, and a real build of a project made from every template. The tooling and the templates are tested on Linux and on Windows.
- **Dependabot** proposes updates weekly, seven days after a release. Updates that are not a new major version merge by themselves once the gate passes; updates of DevMate's dependencies wait for a person.

## Repository layout

| Path | What it is |
| --- | --- |
| `<project>/` | One project, independent of the others: no shared dependencies, lockfiles or imports. |
| `tools/projects.json` | The registry: each project's folder, name, summary, stack, license, workflow, paths, dependency ecosystems and local check commands. [`projects.schema.json`](tools/projects.schema.json) defines the fields. |
| `tools/viper.mjs` | The root tooling's command line: checking the repository, verifying projects, checking your machine, starting a project. Its commands are listed in [tools/README.md](tools/README.md) and by `node tools/viper.mjs help`. |
| `tools/templates/` | Templates for new projects; `node tools/viper.mjs new <folder>` starts one. |
| `.github/workflows/viper.yml` | Runs on every pull request and reports the `Validation Gate`, the check branch protection requires. |
| `.github/workflows/repository.yml` | The repository checks. |
| `.github/workflows/<project>*.yml` | Each project's checks and releases. Checks also run on pushes to `main` that touch the project. |
| `.github/dependabot.yml` | Dependency updates per folder and ecosystem. |
| `.editorconfig`, `.vscode/` | Shared editor settings, and the VS Code extensions recommended for the whole repository. |
| `.claude-plugin/marketplace.json` | The Claude Code plugin marketplace of this repository (`viper`). The `superskills-*` entries are generated by `superskills/tools/build_manifests.py`; edit the others by hand. |
| `.agents/plugins/marketplace.json` | The Codex plugin marketplace, generated the same way. |
| `manifest.json`, `versions.json` | Copies of DevMate's Obsidian plugin manifest. Obsidian reads them from the root of the repository a community plugin is registered with; `node tools/obsidian-manifest.mjs` keeps them equal to `devmate/` (`--write` copies them). |

## Adding a project

```bash
npm ci --prefix tools
node tools/viper.mjs new weather-mcp --description "Weather forecasts for any city, over MCP."
```

This creates `weather-mcp/` from the `mcp-server` template (a TypeScript MCP server on the official SDK, bundled into one file and packaged as a Claude Code plugin) and wires it into the registry, this README, `viper.yml`, Dependabot and the issue forms. `--template mcp-app` starts an MCP App, a tool with an interactive view that hosts such as Claude and ChatGPT render in the conversation, and `--template mcp-server-python` a Python server (official SDK, run with uv); run `node tools/viper.mjs new` alone in a terminal to be asked for each choice; `node tools/viper.mjs templates` lists them all, and [tools/templates/README.md](tools/templates/README.md) describes them. To bring in an existing repository with its history instead, follow [CONTRIBUTING.md](CONTRIBUTING.md#bringing-in-an-existing-repository).

## Contributing and security

[GETTING_STARTED.md](GETTING_STARTED.md) is the way in; [CONTRIBUTING.md](CONTRIBUTING.md) describes the conventions. Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) explains.
