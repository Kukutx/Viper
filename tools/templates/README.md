# Project templates

`node tools/viper.mjs new <folder> --template <name>` turns a template into a new project. A template is three things side by side:

| File | Contents |
| --- | --- |
| `<name>/` | A complete, working project. It builds and passes its tests where it is, so Dependabot can keep its dependencies current. |
| `<name>.template.json` | What `new` needs to know: the description, stack, license and Dependabot ecosystems of a project made from it, the placeholder strings to replace, the commands that verify a new project, and the next steps to print. |
| `<name>.workflow.yml` | The project's CI workflow, written to `.github/workflows/<folder>.yml`. Its action pins are replaced by the ones the repository's workflows use at the time. |

`issue-bug.yml` and `issue-feature.yml` are the issue forms every new project gets.

Placeholders are literal strings, so the template stays a valid project: `new` replaces the template's folder name (such as `mcp-server-template`), display name, description, module name (for Python) and copyright year in every file it copies, and in file and folder names.

CI builds a project from every template on every pull request (`tools/test/templates.mjs` in `repository.yml`), runs the template's verification commands in it and then `node tools/viper.mjs check`, so a template that no longer works fails the pull request that broke it.

## Templates

| Template | What a project made from it is |
| --- | --- |
| [`mcp-server`](mcp-server/README.md) | An MCP server in TypeScript over stdio, on the official MCP TypeScript SDK (v2), bundled into one file with esbuild and packaged as a Claude Code plugin. Tests connect to it in memory; a smoke test starts the bundle as a host would, with the current and the 2025 handshake. |
| [`mcp-server-python`](mcp-server-python/README.md) | An MCP server in Python over stdio, on the official MCP Python SDK (v2), locked and run with uv and packaged as a Claude Code plugin. Checked with ruff, strict mypy and pytest; a smoke test starts it over stdio. |
