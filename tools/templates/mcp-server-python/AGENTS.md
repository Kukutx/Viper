# Python MCP Server Template: notes for agents

An MCP server in Python, on the official MCP Python SDK v2 (`mcp.server.mcpserver.MCPServer`), that talks to its host over stdio. It is also a Claude Code plugin: `.claude-plugin/plugin.json` describes it and `.mcp.json` starts it with `uv run`, from the locked dependencies in `uv.lock`.

## Commands

Run them in this folder with [uv](https://docs.astral.sh/uv/).

| Command | What it does |
| --- | --- |
| `uv sync` | Create `.venv` with the locked dependencies and this package. |
| `uv run ruff check` and `uv run ruff format --check` | Lint and formatting. `uv run ruff format` fixes the formatting. |
| `uv run mypy` | Strict type check of `src`, `tests` and `scripts`. |
| `uv run pytest` | Unit tests and in-process MCP tests. |
| `uv run python scripts/smoke.py` | Start the server over stdio and call its tool, as a host would. |
| `uv lock --upgrade` | Move the lock to the newest allowed releases (Dependabot does this weekly). |

## Rules

- Standard output carries the protocol. Log to stderr (the `logging` module does by default), never `print`, in anything the server runs.
- Give every tool typed, described parameters (`Annotated[..., Field(description=...)]`), a return type that is a pydantic model (so it has an output schema) and `ToolAnnotations` (`read_only_hint` when it changes nothing). Keep the logic in a plain function next to it and test both.
- After changing dependencies, run `uv lock` and commit `uv.lock`; CI runs `uv sync --locked`.
- The version is in `pyproject.toml`; keep `.claude-plugin/plugin.json` equal to it (a test checks this) and add a section to `CHANGELOG.md`.
- The CI workflow is the root `.github/workflows/mcp-server-python-template.yml`, and the repository's rules are in the root `AGENTS.md` and `CONTRIBUTING.md`.
