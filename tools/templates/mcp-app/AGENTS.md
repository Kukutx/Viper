# MCP App Template: notes for agents

An MCP App in TypeScript: an MCP server on the official MCP TypeScript SDK v2 (`@modelcontextprotocol/server`) whose tool has an interactive view, built with the official MCP Apps SDK (`@modelcontextprotocol/ext-apps`). It serves stdio by default and Streamable HTTP on 127.0.0.1 with `--http`. It is also a Claude Code plugin: `.claude-plugin/plugin.json` describes it and `.mcp.json` starts `dist/server.mjs`. `npm run build` writes `dist/` (the server bundle, the view and the licenses of what they bundle), which is committed so the plugin runs without an install step.

## Layout

| Path | Contents |
| --- | --- |
| `src/insights.ts` | The analysis, as plain functions. |
| `src/tools/text-insights.ts` | The tool and its view resource, tied together by the `ui://` URI in `_meta.ui.resourceUri`. |
| `src/server.ts` | `createServer()`, which registers every tool. |
| `src/main.ts`, `src/http.ts` | stdio, or HTTP with `--http`. |
| `src/view/` | The view: `index.html`, `app.css`, `app.ts` and `format.ts`. Its own `tsconfig.json` has the DOM types. |
| `scripts/build.mjs` | Builds `dist/view.html` (script and styles inlined) and `dist/server.mjs`. `--view` builds the view only. |
| `scripts/smoke.mjs` | Starts the bundle over stdio and HTTP, reads the view and calls the tool. |

## Commands

Run them in this folder. Node 22.18 or later runs the TypeScript sources directly; CI uses the Node version in `.nvmrc` (26, the active LTS release), and `nvm use` or `fnm use` picks the same one locally.

| Command | What it does |
| --- | --- |
| `npm ci` | Install the locked dependencies. |
| `npm run check` | Type check the server and the view. |
| `npm test` | Build the view, then run the unit, in-memory MCP and HTTP tests. |
| `npm run build` | Build everything in `dist/`. |
| `npm run smoke` | Start the bundle as a host would, over stdio and HTTP, with the current and the 2025 handshake. |
| `npm run dev` | Build the view and serve the sources over HTTP. |
| `npm run inspect` | Open the bundle in the MCP Inspector. |

## Rules

- Standard output carries the protocol over stdio. Log with `console.error`, never `console.log`, in anything the server runs.
- One capability per module in `src/tools/`, with a register function that `src/server.ts` calls. Give every tool an `inputSchema`, an `outputSchema` and `annotations`, and return text content that makes sense without the view, for hosts that do not render MCP Apps.
- The view loads nothing from elsewhere: no CDN scripts, fonts or images, since hosts block them unless the resource declares a CSP. Put what it needs in the bundle, or declare the domains in the resource's `_meta.ui.csp`.
- In the view, register every `App` handler before `connect()`, set text with `textContent` (never `innerHTML`), take colours and fonts from the host's CSS variables with fallbacks in `app.css`, and do not rely on forms submitting: sandboxed frames may block it.
- The HTTP server binds to 127.0.0.1 and checks Host and Origin. Do not widen that without adding authentication.
- After changing `src/` or the dependencies, run `npm run build` and commit `dist/`. CI rebuilds and fails when the committed files differ.
- The version is in `package.json`; keep `.claude-plugin/plugin.json` equal to it (a test checks this) and add a section to `CHANGELOG.md`.
- The CI workflow is the root `.github/workflows/mcp-app-template.yml`, and the repository's rules are in the root `AGENTS.md` and `CONTRIBUTING.md`.
