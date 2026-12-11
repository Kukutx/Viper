import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer, SERVER_NAME } from '../src/server.ts';
import { VIEW_URI } from '../src/tools/text-insights.ts';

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

test('the tool names its view, and declares both schemas and its annotations', async () => {
  const { client, close } = await connect();
  try {
    assert.equal(client.getServerVersion()?.name, SERVER_NAME);
    const { tools } = await client.listTools();
    const tool = tools.find((item) => item.name === 'analyze_text');
    assert.ok(tool, 'analyze_text is listed');
    assert.deepEqual(tool._meta?.ui, { resourceUri: VIEW_URI });
    assert.equal(tool._meta?.['ui/resourceUri'], VIEW_URI, 'hosts on the first MCP Apps draft find the view too');
    assert.deepEqual(tool.inputSchema.required, ['text']);
    assert.ok(tool.outputSchema, 'the tool declares its structured output');
    assert.equal(tool.annotations?.readOnlyHint, true);
  } finally {
    await close();
  }
});

test('the view is one self-contained HTML document of the MCP Apps type', async () => {
  const { client, close } = await connect();
  try {
    const { resources } = await client.listResources();
    assert.ok(resources.some((resource) => resource.uri === VIEW_URI && resource.mimeType === RESOURCE_MIME_TYPE));
    const { contents } = await client.readResource({ uri: VIEW_URI });
    const [view] = contents;
    assert.ok(view && 'text' in view, 'the view is text');
    assert.equal(view.mimeType, RESOURCE_MIME_TYPE);
    assert.match(view.text, /^<!doctype html>/i);
    assert.match(view.text, /<script type="module">.+<\/script>/s, 'the script is inline');
    assert.match(view.text, /<style>.+<\/style>/s, 'the styles are inline');
    assert.doesNotMatch(view.text, /<(?:script|link|img)[^>]+(?:src|href)=/i, 'nothing is loaded from elsewhere');
  } finally {
    await close();
  }
});

test('analyze_text returns structured content, and a sentence for hosts without the view', async () => {
  const { client, close } = await connect();
  try {
    const result = await client.callTool({ name: 'analyze_text', arguments: { text: 'One two.\nThree four five!' } });
    assert.equal(result.isError, undefined);
    const insights = result.structuredContent as { words?: number; sentences?: number } | undefined;
    assert.equal(insights?.words, 5);
    assert.equal(insights?.sentences, 2);
    const [first] = result.content as Array<{ type: string; text: string }>;
    assert.match(first?.text ?? '', /^25 characters, 5 words, 2 sentences and 2 lines; under a minute to read\./);
  } finally {
    await close();
  }
});

test('invalid arguments come back as a tool error, not as a crash', async () => {
  const { client, close } = await connect();
  try {
    const wrongType = await client.callTool({ name: 'analyze_text', arguments: { text: 42 } });
    assert.equal(wrongType.isError, true);
    const wrongLocale = await client.callTool({ name: 'analyze_text', arguments: { text: 'a', locale: 'not a tag!' } });
    assert.equal(wrongLocale.isError, true);
  } finally {
    await close();
  }
});
