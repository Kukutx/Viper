// Starts the bundled server the way a host does, over stdio, and calls its tool once. Run after `npm run build`.
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({ command: process.execPath, args: ['dist/server.mjs'], stderr: 'inherit' });
const client = new Client({ name: 'smoke', version: '0.0.0' });
await client.connect(transport);
try {
  const { tools } = await client.listTools();
  assert.ok(tools.some((tool) => tool.name === 'text_stats'), 'text_stats is listed');
  const result = await client.callTool({ name: 'text_stats', arguments: { text: 'Hello, world. 你好，世界。' } });
  assert.equal(result.isError, undefined, 'the call succeeds');
  assert.equal(result.structuredContent?.sentences, 2);
  console.log(`smoke test passed: ${tools.length} tool(s), ${JSON.stringify(result.structuredContent)}`);
} finally {
  await client.close();
}
