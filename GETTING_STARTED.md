# Getting started

Viper holds independent plugin and MCP projects, one per folder. This guide takes you from nothing to the point where a project's own README takes over, whether you want to use a project, work on one, or start a new one. Each project's README has the details; this page only points the way.

- [Use a project in your AI client](#use-a-project-in-your-ai-client)
- [Set up your machine](#set-up-your-machine)
- [Make a change](#make-a-change)
- [Start a new MCP project](#start-a-new-mcp-project)
- [Where things are written down](#where-things-are-written-down)

## Use a project in your AI client

The projects are listed in the [README](README.md). Find your client below. Nothing here needs a clone of the repository, except for running a server from source.

| Client | What you can add, and how |
| --- | --- |
| Claude Code | Add the repository's plugin marketplace once: `/plugin marketplace add Kukutx/Viper`. Then add [TradePilot 212](tradepilot212/docs/CLAUDE_PLUGIN.md) with `/plugin install tradepilot212@viper` and [Superskills](superskills/README.md#安装) with `/plugin install superskills-<category>@viper`. [DevMate](devmate/README.md#connecting-a-client) adds itself with `devmate client add claude-code`. |
| claude.ai (web and desktop) | Superskills: Customize → Plugins → Add marketplace `https://github.com/Kukutx/Viper`. TradePilot 212 connects by the `/mcp` URL of [your own deployment](tradepilot212/README.md#setup). DevMate needs a route from the internet to your computer: see [ChatGPT on the web and Claude.ai](devmate/README.md#chatgpt-on-the-web-and-claudeai). |
| ChatGPT | TradePilot 212 through your own deployment, and DevMate through one of its routes, as for claude.ai. Single Superskills are uploaded by hand ([how](superskills/README.md#安装)). |
| Codex | Superskills: `codex plugin marketplace add Kukutx/Viper`, then `codex plugin add superskills-<category>@viper`. DevMate: `devmate client add codex`. |
| VS Code | The [DevMate extension](devmate/README.md#install): search for DevMate in the Extensions view. |
| Obsidian | The [DevMate plugin](devmate/README.md#install): Settings → Community plugins → Browse → DevMate. |
| Any MCP host that starts a local server | TradePilot 212's headless server, `node tradepilot212/mcp/server.mjs` ([setup](tradepilot212/docs/MCP_SERVER.md)), and XuanShu's, `python -m app.stdio` in `xuanshu/` ([setup](xuanshu/docs/MCP_INTEGRATION.md)). |

TradePilot 212 can be tried on a built-in sample account first, without a Trading 212 key: see [Try it](tradepilot212/docs/TRY_IT.md).

## Set up your machine

To work on the repository you need Git and Node.js, plus the tools of the projects you touch:

| Tool | Needed for |
| --- | --- |
| [Git](https://git-scm.com) | Everything. |
| [Node.js](https://nodejs.org), the active LTS release | The root tooling (22.18 or later; CI uses the version in [`tools/.nvmrc`](tools/.nvmrc)), DevMate (24 or later), TradePilot 212 and the TypeScript templates. |
| pnpm, through `corepack enable` | TradePilot 212, which names its pnpm version in `package.json`. |
| [Python](https://www.python.org) and [uv](https://docs.astral.sh/uv/) | XuanShu and Superskills (Python), and the Python template (uv). |
| Docker | Only to build XuanShu's and TradePilot 212's container images. |

Then:

```text
git clone https://github.com/Kukutx/Viper.git
cd Viper
npm ci --prefix tools
node tools/viper.mjs doctor
```

`doctor` reads what each project declares (engines, `packageManager`, `requires-python`, lockfiles, the commands that check it) and says, per tool, whether your machine has a version that fits, and what to install when it does not. `node tools/viper.mjs doctor <folder>` looks at one project only.

In VS Code, open the repository folder and accept the recommended extensions: EditorConfig, GitHub Actions, YAML, Python and Ruff.

### On Windows

- Windows PowerShell 5.1, the one that comes with Windows, has no `&&`. Commands in this repository that chain with `&&` work in cmd, PowerShell 7 and Git Bash. In PowerShell 5.1, use `npm run all --prefix tools` for the root checks and `node tools/viper.mjs verify <folder>` for a project's checks: both run the steps one after another for you.
- `corepack enable` writes to Node.js's own folder, so run it once in a terminal opened as administrator.
- Install Python from python.org with "Add python.exe to PATH" ticked. If `python` opens the Microsoft Store instead, turn off its app execution alias in Settings → Apps → Advanced app settings. `doctor` points this out when it happens.
- Line endings need no setting: [`.gitattributes`](.gitattributes) checks every text file out with LF, and Windows command scripts with CRLF.

## Make a change

1. Branch from `main`.
2. Change what you need, inside one project's folder or at the root.
3. Run the checks of what you touched:
   - `node tools/viper.mjs verify` runs the checks of every project your branch changed, as [`tools/projects.json`](tools/projects.json) lists them. `verify <folder>` picks one, and `verify --all` runs every project.
   - If you changed anything outside the project folders (workflows, root documents, `tools/`), run `npm run all --prefix tools` too.
4. Open a pull request. Its **Validation Gate** runs the checks of every project it touches and the repository checks, and the pull request merges when the gate is green.

`node tools/viper.mjs status` shows, from GitHub, each project's last checks on `main`, its latest release, its open pull requests and its security alerts. It needs the [GitHub CLI](https://cli.github.com), signed in.

[CONTRIBUTING.md](CONTRIBUTING.md) has the conventions: commit subjects, release tags, workflow rules and what must never be committed.

## Start a new MCP project

```text
node tools/viper.mjs new
```

In a terminal it asks for the folder name, the template, the display name and a one-line description, shows what it will create, and writes nothing until you say yes. With options instead of questions: `node tools/viper.mjs new <folder> --template <name> --description "..." --yes`.

| Template | Gives you |
| --- | --- |
| `mcp-server` | A TypeScript MCP server over stdio, bundled into one file and packaged as a Claude Code plugin. |
| `mcp-app` | A TypeScript MCP App: a tool with an interactive view that Claude, ChatGPT and other hosts show in the conversation, over stdio or local HTTP. |
| `mcp-server-python` | A Python MCP server over stdio, run with uv. |

`new` also writes the project's workflow, issue forms, registry entry, README row and Dependabot entries, so `node tools/viper.mjs check` passes straight away and the next pull request runs its checks. The new folder's README says how to run it, connect it to a host and replace the example tool. [tools/templates/README.md](tools/templates/README.md) describes the templates in full, and [CONTRIBUTING.md](CONTRIBUTING.md#bringing-in-an-existing-repository) covers bringing in an existing repository with its history.

## Where things are written down

| Question | Where |
| --- | --- |
| What a project does, how to install and run it | Its own README, linked from the [project table](README.md) |
| How changes reach `main`, and the conventions | [CONTRIBUTING.md](CONTRIBUTING.md) |
| The root commands (`check`, `verify`, `doctor`, `status`, `new`, ...) | [tools/README.md](tools/README.md), or `node tools/viper.mjs help` |
| Reporting a vulnerability | [SECURITY.md](SECURITY.md) |
| Rules for AI agents working here | [AGENTS.md](AGENTS.md) |
