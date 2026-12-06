# Viper: notes for agents

Viper is the monorepo of plugin and MCP projects: MCP servers, apps, editor plugins and Agent Skills that add capabilities to ChatGPT, Claude and other clients. Each top-level folder is an independent project with its own README, AGENTS.md or CLAUDE.md, toolchain, dependencies and licence. Start with the project table in the root [README.md](README.md), then read the instructions of the project you are changing.

## Rules

- Run commands inside the project folder. Projects share no dependencies, lockfiles or configuration and do not import each other's code.
- A project's own rules (test commands, versions, release method) are in its folder. CI lives at the root in `.github/workflows/<folder>*.yml`; Dependabot in the root `.github/dependabot.yml`.
- To change a project's CI, edit its root workflow. Workflows enter the project folder with `defaults.run.working-directory`; action inputs that take paths (dependency cache paths, artifact paths, Docker build context, step-level `working-directory`) need the project folder prefix.
- The default branch is `main`. Changes go through a PR and merge when `Validation Gate` is green. PR checks start from the root `viper.yml`: it sees which projects a PR touches, calls only their workflows and sums them up in one `Validation Gate` (the check branch protection requires). Project workflows trigger by path only on pushes to `main`; on PRs they run through `workflow_call`.
- The repository is public: never commit tokens, passwords, server addresses, email addresses or any other secret or personal information.

## Release and install channels

- DevMate: pushing a bare version tag `X.Y.Z` (no prefix; Obsidian finds releases by bare version) runs `devmate-release.yml`, which publishes the GitHub release, the VS Code Marketplace (`marketplace` environment, Marketplace trusted publishing: the run's GitHub OIDC token is exchanged for a short-lived Marketplace token, with no stored secret and no Azure; the publisher kukutx's page must carry a trust policy for Kukutx/Viper, `devmate-release.yml` and the `marketplace` environment) and, where enabled, Open VSX and npm. The Obsidian community plugin reads the root `manifest.json` and `versions.json`: after changing the DevMate version (`npm run version:set`), run `node tools/obsidian-manifest.mjs --write` at the root; CI checks that both agree.
- TradePilot 212: the Claude Code plugin marketplace is the root `.claude-plugin/marketplace.json` (name `viper`); the plugin itself is in `tradepilot212/`. Deployment is run by the user with `pnpm deploy`; the repository has no automatic deployment.
- Superskills: installed from the root marketplaces (`.claude-plugin/marketplace.json` for Claude Code and claude.ai, `.agents/plugins/marketplace.json` for Codex), both named `viper`. Their `superskills-*` entries are generated: after changing a `superskills/plugins/<category>/plugin.json`, run `python tools/build_manifests.py` in `superskills/`; its validator fails CI when they are stale. Releases come from the manual `superskills-release.yml` and are tagged `superskills/v<version>`. `superskills-freshness.yml` checks skill sources on the 1st of every month and keeps one issue open while anything is due.
- XuanShu: no deployment or release channel.
- Other projects that need tags use `<folder>/v<version>`, never a bare version, so they cannot collide with DevMate, and mark their releases as not latest (`gh release create --latest=false`) so GitHub's Latest stays DevMate. DevMate's `devmate update` reads only bare version tags and is unaffected.

To add a project, follow "Adding a project" in the README: add it to the project table and to `changes` and the Validation Gate in `viper.yml`.
