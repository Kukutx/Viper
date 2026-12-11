import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer, SERVER_NAME } from '../src/server.ts';
import { textStats } from '../src/tools/text-stats.ts';

/** A client connected to a fresh server in memory, as a host would connect over stdio. */
async function connect(): Promise<{ client: Client; close: () => Promise<void> }> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

test('the server introduces itself and lists its tool with both schemas', async () => {
  const { client, close } = await connect();
  try {
    assert.equal(client.getServerVersion()?.name, SERVER_NAME);
    const { tools } = await client.listTools();
    const tool = tools.find((item) => item.name === 'text_stats');
    assert.ok(tool, 'text_stats is listed');
    assert.deepEqual(tool.inputSchema.required, ['text']);
    assert.ok(tool.outputSchema, 'the tool declares its structured output');
    assert.equal(tool.annotations?.readOnlyHint, true);
  } finally {
    await close();
  }
});

test('text_stats returns structured content that matches its text content', async () => {
  const { client, close } = await connect();
  try {
    const result = await client.callTool({ name: 'text_stats', arguments: { text: 'One two.\nThree four five!' } });
    assert.equal(result.isError, undefined);
    assert.deepEqual(result.structuredContent, { characters: 25, words: 5, sentences: 2, lines: 2 });
    const [first] = result.content as Array<{ type: string; text: string }>;
    assert.deepEqual(JSON.parse(first?.text ?? ''), result.structuredContent);
  } finally {
    await close();
  }
});

test('invalid arguments come back as a tool error, not as a crash', async () => {
  const { client, close } = await connect();
  try {
    const wrongType = await client.callTool({ name: 'text_stats', arguments: { text: 42 } });
    assert.equal(wrongType.isError, true);
    const wrongLocale = await client.callTool({ name: 'text_stats', arguments: { text: 'a', locale: 'not a tag!' } });
    assert.equal(wrongLocale.isError, true);
  } finally {
    await close();
  }
});

test('textStats counts by Unicode rules', () => {
  assert.deepEqual(textStats(''), { characters: 0, words: 0, sentences: 0, lines: 0 });
  assert.equal(textStats('你好世界。今天天气很好。', 'zh-CN').sentences, 2);
  assert.ok(textStats('你好世界', 'zh-CN').words >= 2, 'Chinese words are found without spaces');
  assert.equal(textStats('👍🏽 café').characters, 6, 'an emoji with a skin tone and an accented letter count once');
  assert.equal(textStats('a\r\nb\rc\nd').lines, 4);
});
