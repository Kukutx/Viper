import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { serveHttp, type RunningHttpServer } from '../src/http.ts';
import { createServer } from '../src/server.ts';

let running: RunningHttpServer;
before(async () => {
  running = await serveHttp(() => createServer(), { port: 0 });
});
after(async () => {
  await running.close();
});

test('a client connects over Streamable HTTP and calls the tool', async () => {
  for (const mode of ['legacy', 'auto'] as const) {
    const client = new Client({ name: 'test', version: '0.0.0' }, { versionNegotiation: { mode } });
    await client.connect(new StreamableHTTPClientTransport(new URL(running.url)));
    try {
      const result = await client.callTool({ name: 'analyze_text', arguments: { text: 'Hello, world.' } });
      assert.equal((result.structuredContent as { words?: number } | undefined)?.words, 2, `${mode} negotiation`);
    } finally {
      await client.close();
    }
  }
});

test('requests for another host or from another website are refused, localhost origins get CORS', async () => {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  // fetch cannot set Host, so the rebinding case goes through node:http.
  const { request } = await import('node:http');
  const status = await new Promise<number>((resolve, reject) => {
    const req = request(running.url, { method: 'POST', headers: { ...headers, host: 'evil.example' } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end(body);
  });
  assert.equal(status, 403, 'DNS rebinding: a request addressed to another host name');

  const foreign = await fetch(running.url, { method: 'POST', headers: { ...headers, origin: 'https://evil.example' }, body });
  assert.equal(foreign.status, 403, 'a page on another website');
  assert.equal(foreign.headers.get('access-control-allow-origin'), null);

  const preflight = await fetch(running.url, { method: 'OPTIONS', headers: { origin: 'http://localhost:8080' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:8080');

  const elsewhere = await fetch(running.url.replace('/mcp', '/other'));
  assert.equal(elsewhere.status, 404);
});

test('a client that hangs up mid-request is not reported as a server error', async () => {
  const errors: Error[] = [];
  const server = await serveHttp(() => createServer(), { port: 0, onerror: (error) => errors.push(error) });
  try {
    const { request } = await import('node:http');
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'analyze_text', arguments: { text: 'word '.repeat(50_000) } } });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await new Promise<void>((resolve) => {
        const req = request(server.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' } });
        req.on('error', () => resolve());
        req.write(body.slice(0, body.length / 2));
        setTimeout(() => {
          req.destroy();
          resolve();
        }, 10);
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(errors.map((error) => error.message), []);
  } finally {
    await server.close();
  }
});
