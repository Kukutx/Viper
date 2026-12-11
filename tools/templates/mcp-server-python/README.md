# Python MCP Server Template

A Python MCP server built from the Viper template: one example tool over stdio, packaged as a Claude Code plugin.

It speaks the [Model Context Protocol](https://modelcontextprotocol.io) over standard input and output with the official Python SDK (v2), so any MCP host can start it as a local program: Claude Code, Claude Desktop, Codex, VS Code, Cursor and others.

## Tools

| Tool | What it does |
| --- | --- |
| `hash_text` | Computes the SHA-256, SHA-512, SHA3-256 or BLAKE2b digest of a text, with the byte length of its UTF-8 encoding. Read-only. |

## Install

The server runs with [uv](https://docs.astral.sh/uv/), which installs Python and the locked dependencies on first start.

### Claude Code

```text
/plugin marketplace add Kukutx/Viper
/plugin install mcp-server-python-template@viper
```

This works once the project is listed in the repository's marketplace (`.claude-plugin/marketplace.json`).

### Any MCP host

For hosts configured with JSON, such as Claude Desktop:

```json
{
  "mcpServers": {
    "mcp-server-python-template": {
      "command": "uv",
      "args": ["run", "--quiet", "--frozen", "--directory", "/path/to/Viper/mcp-server-python-template", "mcp-server-python-template"]
    }
  }
}
```

## Develop

```bash
uv sync
uv run ruff check && uv run ruff format --check && uv run mypy
uv run pytest
uv run python scripts/smoke.py
```

Add a tool in `src/mcp_server_python_template/server.py`; `AGENTS.md` lists the conventions.

## License

MIT.
