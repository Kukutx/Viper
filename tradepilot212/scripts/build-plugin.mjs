// Bundle the stdio MCP server and the widget into plugin/, so the Claude plugin runs without
// `pnpm install`. Claude Code does not run build steps when installing a plugin.
// Also bundle the headless MCP server (no widget) into mcp/server.mjs, one file any MCP host can run with Node.
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { build } from "esbuild";

const root = process.cwd();
const outDir = path.join(root, "plugin");
const widget = path.join(root, "dist", "widget", "index.html");

const bundle = (entry, outfile, banner = "") => build({
  entryPoints: [path.join(root, "src", "adapters", entry, "index.ts")],
  outfile,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  legalComments: "none",
  logLevel: "warning",
  // Some bundled CommonJS dependencies call require(); give ESM output a real one.
  banner: { js: `${banner}import { createRequire as __tpCreateRequire } from 'node:module'; const require = __tpCreateRequire(import.meta.url);` },
});

await fs.mkdir(outDir, { recursive: true });
await fs.mkdir(path.join(root, "mcp"), { recursive: true });
await bundle("stdio", path.join(outDir, "server.mjs"));
await bundle("mcp", path.join(root, "mcp", "server.mjs"), "#!/usr/bin/env node\n");
try {
  await fs.copyFile(widget, path.join(outDir, "widget.html"));
} catch {
  throw new Error("dist/widget/index.html is missing. Run `pnpm build:widget` first.");
}
console.log("Bundles written to plugin/server.mjs, plugin/widget.html and mcp/server.mjs");
