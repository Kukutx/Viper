// Starts the bundle the way hosts do and uses it: over stdio, and over HTTP with `--http`, each once as a host that
// still opens with the 2025 `initialize` handshake and once as one that negotiates the current protocol. Run after
// `npm run build`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const VIEW_MIME_TYPE = 'text/html;profile=mcp-app';

/** @param {Client} client @param {string} label */
async function exercise(client, label) {
  const { tools } = await client.listTools();
  const tool = tools.find((item) => item.name === 'analyze_text');
  assert.ok(tool, 'analyze_text is listed');
  const uri = tool._meta?.ui?.resourceUri;
  assert.ok(typeof uri === 'string' && uri.startsWith('ui://'), 'the tool names its view');
  const { contents } = await client.readResource({ uri });
  assert.equal(contents[0]?.mimeType, VIEW_MIME_TYPE);
  assert.match(contents[0]?.text ?? '', /<script type="module">/);
  const result = await client.callTool({ name: 'analyze_text', arguments: { text: 'Hello, world. 你好，世界。' } });
  assert.equal(result.isError, undefined, 'the call succeeds');
  assert.equal(result.structuredContent?.sentences, 2);
  console.log(`smoke test passed (${label}): view ${(contents[0].text.length / 1024).toFixed(0)} KB, ${result.content[0]?.text}`);
}

for (const mode of ['legacy', 'auto']) {
  const transport = new StdioClientTransport({ command: process.execPath, args: ['dist/server.mjs'], stderr: 'ignore' });
  const client = new Client({ name: 'smoke', version: '0.0.0' }, { versionNegotiation: { mode } });
  await client.connect(transport);
  try {
    await exercise(client, `stdio, ${mode} negotiation`);
  } finally {
    await client.close();
  }
}

const server = spawn(process.execPath, ['dist/server.mjs', '--http'], {
  env: { ...process.env, PORT: '0' },
  stdio: ['ignore', 'ignore', 'pipe'],
});
// Made before anything can go wrong, so the cleanup below never waits for an exit that has already happened.
const exited = once(server, 'exit');
try {
  let log = '';
  const url = await new Promise((resolve, reject) => {
    server.stderr.setEncoding('utf8');
    server.stderr.on('data', (chunk) => {
      log += chunk;
      const match = /serving MCP at (http:\/\/\S+)/.exec(log);
      if (match) resolve(match[1]);
    });
    server.once('exit', (code) => reject(new Error(`the server exited (${code}) before it listened:\n${log}`)));
  });
  for (const mode of ['legacy', 'auto']) {
    const client = new Client({ name: 'smoke', version: '0.0.0' }, { versionNegotiation: { mode } });
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    try {
      await exercise(client, `HTTP, ${mode} negotiation`);
    } finally {
      await client.close();
    }
  }
} finally {
  if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM');
  await exited;
}
