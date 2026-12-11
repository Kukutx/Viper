# Root tooling

The repository's own tools: the project registry, the checks of everything outside the project folders, the routing of pull requests to project checks, and the templates for new projects. Node.js 22.18 or later; `yaml` is the only dependency.

```bash
cd tools && npm ci
```

## Commands

Run them from anywhere: `node tools/viper.mjs <command>`, or `node viper.mjs <command>` in this folder.

| Command | What it does |
| --- | --- |
| `list` | The registered projects. |
| `check [--fix]` | Fails, naming the file to change, wherever the repository disagrees with `projects.json` or with the conventions in [CONTRIBUTING.md](../CONTRIBUTING.md). `--fix` rewrites what is generated instead of failing on it. |
| `changed --files <file>` | For a list of changed files (one per line, `-` for standard input), prints `<project>=true` or `false` for every project. `viper.yml` uses it to decide which project checks a pull request needs. |
| `readme [--write]` | Prints the README project table, or writes it between the markers in the root README.md. |
| `templates` | The templates `new` can use. |
| `new <folder>` | Creates a project from a template and wires it in. Options: `--template`, `--name`, `--description`, `--marketplace`. |

`--root <dir>` runs a command against another checkout.

## The registry

[`projects.json`](projects.json) has one entry per project folder ([schema](projects.schema.json)):

| Field | Meaning |
| --- | --- |
| `id` | The folder, the job in `viper.yml` and the prefix of its issue forms. |
| `name`, `summary`, `stack`, `license` | The README table. `license` is an SPDX identifier, checked against the folder's LICENSE and package manifest. |
| `workflow` | Its checks in `.github/workflows/`. |
| `paths` | The `on.push.paths` of that workflow, and the patterns that route a pull request to it. `<id>/**` plus any root file the project reads. |
| `dependabot` | The Dependabot ecosystems of its manifests (`npm`, `pip`, `docker`, ...). |

`shared` lists the paths whose change runs every project's checks.

## Layout

| Path | Contents |
| --- | --- |
| `viper.mjs` | The command line. |
| `lib/registry.mjs` | Reading and validating `projects.json`. |
| `lib/glob.mjs`, `lib/changed.mjs` | GitHub's path filter patterns, and routing changed files to projects. |
| `lib/readme.mjs` | The README project table. |
| `lib/check.mjs` | `check`. |
| `lib/scaffold.mjs` | `new`. |
| `templates/` | Project templates; see [templates/README.md](templates/README.md). |
| `test/` | Tests (`npm test`), and `templates.mjs`, which CI uses to build a project from every template. |
| `obsidian-manifest.mjs` | Keeps the root `manifest.json` and `versions.json` equal to DevMate's. |
