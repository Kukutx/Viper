# Contributing to Viper

Viper holds independent projects, one per folder. This guide covers what they share: how a change gets to `main`, the root tooling, and the conventions for workflows and files. Each project's own README (and its AGENTS.md or CONTRIBUTING.md, where it has one) covers its code, its commands and its releases.

## How a change gets to main

1. Branch from `main`. Keep one pull request about one thing; a pull request may touch several projects when the change belongs together.
2. Run the checks of each project you touched: `node tools/viper.mjs verify` runs the local checks of every project your branch changed, as `tools/projects.json` lists them. `node tools/viper.mjs doctor <folder>` says what your machine is missing for them. If you changed anything outside the project folders, run the root checks too (below).
3. Open a pull request. `viper.yml` lists the changed files, runs the checks of the projects they belong to, runs the repository checks, and reports one **Validation Gate**. Branch protection requires that check, and resolved review threads.
4. Merge when the gate is green.

Which files belong to which project is written once, in [`tools/projects.json`](tools/projects.json): the same path patterns route pull requests and trigger the project's workflow on `main`.

## Root tooling

The tooling in [`tools/`](tools/README.md) needs Node.js 22.18 or later and one runtime dependency:

```bash
cd tools && npm ci
npm run all                    # all three below, one after another (works in every shell, Windows PowerShell 5.1 too)
npm run typecheck              # TypeScript checks the tooling through its JSDoc types
npm test                       # tests of the tooling itself
node viper.mjs check           # the repository agrees with tools/projects.json and the conventions below
node viper.mjs check --fix     # also rewrite what is generated (the README project table and project commands)
node viper.mjs doctor          # whether this machine has the tools and versions the projects need
node viper.mjs status          # each project on GitHub: checks on main, latest release, open pull requests, alerts
```

`check` reports each problem against the file to change. It covers the registry and its schema, the project templates, the generated README sections, every project's workflow and its job in `viper.yml`, Dependabot coverage of every manifest, the issue forms, the plugin marketplaces, workflow hygiene, root text files, and the links in root Markdown files and the issue forms' contact links, down to the heading they point at (links to this repository on github.com included).

## Adding a project

### From a template

```bash
node tools/viper.mjs templates                   # what is available
node tools/viper.mjs new                         # in a terminal: asks for the folder, template, name and description
node tools/viper.mjs new <folder> --template <name> --description "One line on what it does." [--name "Display Name"] [--marketplace] [--yes]
```

`new` copies the template into `<folder>/`, writes `.github/workflows/<folder>.yml` and its issue forms, and adds the project to the registry, the README table, `viper.yml` and Dependabot. `--marketplace` also lists it in the Claude Code marketplace. It prints the next steps, and `node tools/viper.mjs check` passes straight away.

### Bringing in an existing repository

Keep its history under a new folder, then move its workflow to the root:

```bash
git clone --single-branch https://github.com/Kukutx/<repo> /tmp/<repo>
git -C /tmp/<repo> filter-repo --to-subdirectory-filter <folder>
git fetch /tmp/<repo> HEAD
git merge --allow-unrelated-histories FETCH_HEAD
git mv <folder>/.github/workflows/<file>.yml .github/workflows/<folder>.yml
```

Then:

1. Add the project to `tools/projects.json`: `paths` must include `<folder>/**` and the workflow itself, plus any root file the project reads; `verify` lists the commands that check it locally.
2. In the moved workflow, keep the `push` trigger for `main` with exactly those `paths`, replace its `pull_request` trigger with `workflow_call`, and add `defaults.run.working-directory: <folder>`. Prefix the paths that actions read from the repository root (cache dependency paths, Docker build context, artifact paths) with the folder.
3. In `viper.yml`, add the project to the outputs of `changes`, add its job (`needs: changes`, `if: needs.changes.outputs.<folder> == 'true'`, `uses: ./.github/workflows/<folder>.yml`) and add it to the `needs` of the Validation Gate.
4. Add Dependabot entries for its manifests, issue forms `.github/ISSUE_TEMPLATE/<folder>-bug.yml` and `<folder>-feature.yml`, and run `node tools/viper.mjs readme --write`.
5. Run `node tools/viper.mjs check` until it passes, then archive the old repository.

## Conventions

### Commits and pull requests

Commit subjects name the kind of change and the project: `fix(tradepilot212): ...`, `docs(devmate): ...`, `feat(xuanshu): ...`, `ci: ...` for root changes. The body says why, when the subject cannot.

### Releases and tags

- DevMate tags the bare version, `X.Y.Z`: Obsidian finds community plugin releases by it.
- Every other project tags `<folder>/v<version>` (its `tagPrefix` in `tools/projects.json` says otherwise only for DevMate) and marks its GitHub releases as not latest (`gh release create --latest=false`), so that GitHub's "Latest" stays DevMate's.
- A ruleset protects both tag patterns from being moved or deleted, and does not let a workflow create them: the owner pushes the tag, and the release workflow runs on it.

### Workflows

`check`, actionlint and zizmor enforce these on every pull request:

- Top-level `permissions` give the token no more than the workflow needs; jobs widen them only where required.
- Every action is pinned to a full commit SHA, with its version in a comment. Dependabot updates the pins.
- `actions/checkout` sets `persist-credentials: false` unless a later step pushes.
- Every job has `timeout-minutes`.
- Values from the event payload reach `run:` scripts through `env:`, never through `${{ }}` inside the script.
- A project workflow runs on `push` to `main` with the registry's paths and on `workflow_call`, never on `pull_request` itself.

Exceptions to zizmor's findings go in [`.github/zizmor.yml`](.github/zizmor.yml), each with its reason.

### Files

- UTF-8 without a byte order mark, LF line endings (CRLF only for `.cmd` and `.bat`), a final newline, no trailing white space outside Markdown. [`.editorconfig`](.editorconfig) sets this up in most editors and [`.gitattributes`](.gitattributes) keeps it in Git.
- Two-space indentation, four for Python.
- Relative links in Markdown must point at files that exist, and a `#fragment` at a heading or anchor in that file.

### Secrets and personal data

The repository is public. Never commit tokens, passwords, keys, server addresses, email addresses or other personal data, including in tests, screenshots and logs. Example configuration files end in `.example` and hold placeholders. gitleaks scans the whole history on every pull request ([`.gitleaks.toml`](.gitleaks.toml)); if it finds a real credential, revoke it first, then remove it.

## Reporting problems

Use the issue forms for bugs and requests, and [private vulnerability reporting](SECURITY.md) for anything that affects security.
