import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import packageJson from '../package.json' with { type: 'json' };
import { registerTextStats } from './tools/text-stats.ts';

export const SERVER_NAME = packageJson.name;
export const SERVER_VERSION = packageJson.version;

/**
 * The server with every tool, resource and prompt registered. main.ts serves it over stdio; the tests connect to it
 * in memory. Add a capability as a module in src/tools that exports a register function, and call it here.
 */
export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: 'Use text_stats to count the characters, words, sentences and lines of a text.' },
  );
  registerTextStats(server);
  return server;
}
