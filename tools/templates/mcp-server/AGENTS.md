# MCP Server Template: notes for agents

An MCP server in TypeScript, on the official MCP TypeScript SDK v2 (`@modelcontextprotocol/server`), that talks to its host over stdio. It is also a Claude Code plugin: `.claude-plugin/plugin.json` describes it and `.mcp.json` starts `dist/server.mjs`, the bundle that `npm run build` writes and that is committed so the plugin runs without an install step.

## Commands

Run them in this folder. Node 22.18 or later runs the TypeScript sources directly; CI uses the Node version in `.nvmrc` (26, the active LTS release), and `nvm use` or `fnm use` picks the same one locally.

| Command | What it does |
| --- | --- |
| `npm ci` | Install the locked dependencies. |
| `npm run check` | Type check (`tsc --noEmit`). |
| `npm test` | Unit tests and in-memory MCP tests (`node --test`). |
| `npm run build` | Bundle `src/main.ts` into `dist/server.mjs`, with the licenses of the bundled packages. |
| `npm run smoke` | Start the bundle over stdio and call its tool, as a host would, with the current and the 2025 handshake. |
| `npm run dev` | Run the server from the sources. |
| `npm run inspect` | Open the bundle in the MCP Inspector. |

## Rules

- Standard output carries the protocol. Log with `console.error`, never `console.log`, in anything the server runs.
- One capability per module in `src/tools/`, exporting a pure function and a `register...(server)` function that `src/server.ts` calls. Give every tool an `inputSchema`, an `outputSchema` and `annotations` (`readOnlyHint` when it changes nothing), and test it through the in-memory client in `test/`.
- After changing `src/` or the dependencies, run `npm run build` and commit `dist/`. CI rebuilds and fails when the committed bundle differs.
- The version is in `package.json`; keep `.claude-plugin/plugin.json` equal to it (a test checks this) and add a section to `CHANGELOG.md`.
- The CI workflow is the root `.github/workflows/mcp-server-template.yml`, and the repository's rules are in the root `AGENTS.md` and `CONTRIBUTING.md`.
