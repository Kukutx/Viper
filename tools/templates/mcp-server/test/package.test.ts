import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file: string) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

// The plugin manifest, the MCP configuration and package.json describe the same server.
test('the Claude Code plugin matches package.json', () => {
  const pkg = read('package.json');
  const plugin = read('.claude-plugin/plugin.json');
  assert.equal(plugin.name, pkg.name);
  assert.equal(plugin.version, pkg.version);
  assert.equal(plugin.description, pkg.description);
  assert.equal(plugin.license, pkg.license);
});

test('.mcp.json starts the bundled server that package.json publishes', () => {
  const pkg = read('package.json');
  const servers = read('.mcp.json').mcpServers;
  assert.deepEqual(Object.keys(servers), [pkg.name]);
  assert.deepEqual(servers[pkg.name].args, [`\${CLAUDE_PLUGIN_ROOT}/${pkg.bin[pkg.name]}`]);
});
