import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { serveHttp } from './http.ts';
import { createServer, SERVER_NAME, SERVER_VERSION } from './server.ts';

// Standard output carries the protocol over stdio: anything else written to it breaks the connection, so logs go to
// stderr. Both transports answer hosts that speak the current protocol and hosts that still open with `initialize`.
const onerror = (error: Error) => console.error(`${SERVER_NAME}: ${error.message}`);
let close: () => Promise<void>;

if (process.argv.includes('--http')) {
  const port = Number.parseInt(process.env.PORT ?? '3001', 10);
  const running = await serveHttp(() => createServer(), { port, onerror });
  close = running.close;
  console.error(`${SERVER_NAME} ${SERVER_VERSION} is serving MCP at ${running.url}`);
} else {
  const connection = serveStdio(() => createServer(), { onerror });
  close = () => connection.close();
  console.error(`${SERVER_NAME} ${SERVER_VERSION} is serving MCP over stdio`);
}

async function stop(): Promise<void> {
  await close();
  process.exit(0);
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
