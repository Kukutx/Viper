# MCP App Template

An MCP App built from the Viper template: a tool with an interactive view that hosts render inline, over stdio or local HTTP.

[MCP Apps](https://github.com/modelcontextprotocol/ext-apps) let a tool return an interactive view as well as data. A host that supports them (Claude, ChatGPT, VS Code, Goose and others) shows the view inside the conversation, in a sandboxed frame that follows the host's theme; any other MCP host still gets the tool's text and structured result.

## Tools

| Tool | What it does |
| --- | --- |
| `analyze_text` | Counts the characters, words, sentences and lines of a text by Unicode rules (so Chinese and Japanese count correctly), estimates the reading time and lists the most frequent words. Read-only. Its view shows the counts and a bar chart of the words, and lets the user edit the text and analyze it again, share the result in the chat, or switch to full screen where the host allows it. |

## Install

### Claude Code

```text
/plugin marketplace add Kukutx/Viper
/plugin install mcp-app-template@viper
```

This works once the project is listed in the repository's marketplace (`.claude-plugin/marketplace.json`). Claude Code uses the tool's text result; hosts with MCP Apps support show the view.

### A host that starts local servers

For hosts configured with JSON, such as Claude Desktop:

```json
{
  "mcpServers": {
    "mcp-app-template": {
      "command": "node",
      "args": ["/path/to/Viper/mcp-app-template/dist/server.mjs"]
    }
  }
}
```

`dist/server.mjs` needs only Node.js 22.18 or later: its dependencies are bundled into it, and it reads the view from `dist/view.html` next to it.

### A host that connects by URL

```bash
node dist/server.mjs --http        # http://127.0.0.1:3001/mcp; PORT=8000 to change the port
```

The HTTP server answers only on this machine: it listens on 127.0.0.1 and refuses requests addressed to another host name or sent from a website that is not on localhost. To offer it to a host in the cloud, put it behind HTTPS with authentication; this template does not set that up.

## Develop

```bash
npm ci
npm run check && npm test
npm run build && npm run smoke
npm run dev       # build the view, then serve the sources over HTTP
npm run inspect   # try the tools in the MCP Inspector
```

The view is `src/view/`: `index.html`, `app.css` and `app.ts`, which talks to the host through `App` from `@modelcontextprotocol/ext-apps`. `npm run build` inlines its script and styles into `dist/view.html`, because a host loads the view as one HTML document. To see it in a real host during development, run `npm run dev` and point the host, or the `basic-host` example of [ext-apps](https://github.com/modelcontextprotocol/ext-apps), at `http://127.0.0.1:3001/mcp`. `AGENTS.md` lists the conventions.

## License

MIT. `dist/THIRD_PARTY_LICENSES.txt` lists the licenses of the packages bundled into `dist/server.mjs` and `dist/view.html`.
