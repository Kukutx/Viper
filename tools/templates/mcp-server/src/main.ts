import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer, SERVER_NAME, SERVER_VERSION } from './server.ts';

// Standard output carries the protocol: anything else written to it breaks the connection, so logs go to stderr.
// serveStdio answers hosts that speak the current protocol and hosts that still open with `initialize`.
const connection = serveStdio(() => createServer(), {
  onerror: (error) => console.error(`${SERVER_NAME}: ${error.message}`),
});
console.error(`${SERVER_NAME} ${SERVER_VERSION} is serving MCP over stdio`);

async function stop(): Promise<void> {
  await connection.close();
  process.exit(0);
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
