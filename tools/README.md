# Root tooling

The repository's own tools: the project registry, the checks of everything outside the project folders, the routing of pull requests to project checks, local verification of projects, and the templates for new projects. Node.js 22.18 or later (CI uses the version in [`.nvmrc`](.nvmrc), the active LTS release); `yaml` is the only runtime dependency, and TypeScript type-checks the JavaScript through its JSDoc comments.

```bash
npm ci --prefix tools
npm run all --prefix tools    # npm run typecheck, npm test and node viper.mjs check, in any shell
```

## Commands

Run them from anywhere: `node tools/viper.mjs <command>`, or `node viper.mjs <command>` in this folder.

| Command | What it does |
| --- | --- |
| `list [--json]` | The registered projects. |
| `check [--fix]` | Fails, naming the file to change, wherever the repository disagrees with `projects.json` or with the conventions in [CONTRIBUTING.md](../CONTRIBUTING.md). `--fix` rewrites what is generated instead of failing on it. |
| `changed --files <file>` | For a list of changed files (one per line, `-` for standard input), prints `<project>=true` or `false` for every project. `viper.yml` uses it to decide which project checks a pull request needs. |
| `verify [<folder>...]` | Runs a project's local checks (its `verify` commands) in its folder. Without folders it picks the projects your branch changed since `--base` (default `origin/main`), including uncommitted and new files; `--all` runs every project, `--dry-run` only prints the commands. A project stops at its first failing command; the others still run, and a summary follows. |
| `doctor [<folder>...]` | Whether this machine has the tools the projects need, in the versions they ask for: Node.js against `engines.node`, npm or pnpm against `packageManager`, Python against `requires-python`, uv when there is a `uv.lock`, Docker when there is a Dockerfile, and the first word of every `verify` command. Prints what to install for each problem and exits with 1 when something required is missing. Without folders it covers every project. |
| `status [<folder>...]` | What needs attention on GitHub, per project: the last run of its checks on `main`, its latest release tag, the open pull requests that change its paths (pull requests that change only root files are listed as `repository`) and its open Dependabot and code scanning alerts. It reads GitHub through `gh api`, as whoever `gh auth login` signed in, and changes nothing. `--json` prints the data. |
| `readme [--write]` | Prints the generated README sections (the project table and the commands that check each project), or writes them between their markers in the root README.md. |
| `templates` | The templates `new` can use. |
| `new [<folder>]` | Creates a project from a template and wires it in. Options: `--template`, `--name`, `--description`, `--marketplace`. In a terminal it asks for whatever the options leave out, then shows the result and asks before writing anything; `--yes` asks nothing and takes the defaults. |

`--root <dir>` runs a command against another checkout.

## The registry

[`projects.json`](projects.json) has one entry per project folder. Its [schema](projects.schema.json) is the definition: editors use it for completion, `check` validates the file against it, and the tools read the list of fields and Dependabot ecosystems from it.

| Field | Meaning |
| --- | --- |
| `id` | The folder, the job in `viper.yml` and the prefix of its issue forms. |
| `name`, `summary`, `stack`, `license` | The README table. `license` is an SPDX identifier, checked against the folder's LICENSE and package manifest. |
| `workflow` | Its checks in `.github/workflows/`. |
| `paths` | The `on.push.paths` of that workflow, and the patterns that route a pull request to it. `<id>/**` plus any root file the project reads. |
| `dependabot` | The Dependabot ecosystems updated in the folder or a folder inside it (`npm`, `pip`, `docker`, ...). A manifest at the top of the folder must be listed; an update in a sub-folder must find a manifest there. |
| `verify` | Shell commands, run in the folder one after another, that check the project locally. The README shows them and `verify` runs them. |
| `tagPrefix` | Optional. What comes before the version in the project's release tags; `status` finds the latest release with it. The default is `<id>/v` (`tradepilot212/v2.4.0`); DevMate's is empty, because its tags are bare versions. |

`shared` lists the paths whose change runs every project's checks.

## Layout

| Path | Contents |
| --- | --- |
| `viper.mjs` | The command line. |
| `lib/registry.mjs` | Reading and validating `projects.json`. |
| `lib/schema.mjs` | The JSON Schema subset that `projects.schema.json` and `templates/template.schema.json` use, so the tools enforce the schemas editors read. |
| `lib/glob.mjs`, `lib/changed.mjs` | GitHub's path filter patterns, and routing changed files to projects. |
| `lib/readme.mjs` | The generated README sections. |
| `lib/check.mjs` | `check`. |
| `lib/scaffold.mjs`, `lib/prompt.mjs` | `new`, and its questions in a terminal. |
| `lib/verify.mjs` | `verify`. |
| `lib/doctor.mjs` | `doctor`. |
| `lib/status.mjs` | `status`. |
| `templates/` | Project templates; see [templates/README.md](templates/README.md). |
| `test/` | Tests (`npm test`), and `templates.mjs`, which CI uses to build a project from every template. |
| `obsidian-manifest.mjs` | Keeps the root `manifest.json` and `versions.json` equal to DevMate's. |
