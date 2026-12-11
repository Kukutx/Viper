# MCP Server Template

An MCP server built from the Viper template: one example tool over stdio, packaged as a Claude Code plugin.

It speaks the [Model Context Protocol](https://modelcontextprotocol.io) over standard input and output, so any MCP host can start it as a local program: Claude Code, Claude Desktop, Codex, VS Code, Cursor and others. It answers hosts that negotiate the current protocol revision as well as those that still open with the 2025 `initialize` handshake.

## Tools

| Tool | What it does |
| --- | --- |
| `text_stats` | Counts the characters, words, sentences and lines of a text by Unicode rules, so languages written without spaces between words, such as Chinese and Japanese, count correctly. Read-only. |

## Install

### Claude Code

```text
/plugin marketplace add Kukutx/Viper
/plugin install mcp-server-template@viper
```

This works once the project is listed in the repository's marketplace (`.claude-plugin/marketplace.json`).

### Any MCP host

Point the host at the bundled server. For hosts configured with JSON, such as Claude Desktop:

```json
{
  "mcpServers": {
    "mcp-server-template": {
      "command": "node",
      "args": ["/path/to/Viper/mcp-server-template/dist/server.mjs"]
    }
  }
}
```

`dist/server.mjs` needs only Node.js 22.18 or later: its dependencies are bundled into it.

## Develop

```bash
npm ci
npm run check && npm test
npm run build && npm run smoke
npm run inspect   # try the tools in the MCP Inspector
```

Add a tool as a module in `src/tools/` and register it in `src/server.ts`; `AGENTS.md` lists the conventions.

## License

MIT. `dist/THIRD_PARTY_LICENSES.txt` lists the licenses of the packages bundled into `dist/server.mjs`.
