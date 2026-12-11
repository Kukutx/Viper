import { McpServer } from '@modelcontextprotocol/server';
import packageJson from '../package.json' with { type: 'json' };
import { registerTextInsights } from './tools/text-insights.ts';

export const SERVER_NAME = packageJson.name;
export const SERVER_VERSION = packageJson.version;

/**
 * A server with every tool, resource and prompt registered. main.ts serves it over stdio or HTTP; the tests connect to
 * it in memory. Add a capability as a module in src/tools that exports a register function, and call it here.
 */
export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        'Use analyze_text to measure a text: counts, reading time and frequent words. Hosts that support MCP Apps show an interactive view where the user can edit the text and run it again.',
    },
  );
  registerTextInsights(server);
  return server;
}
