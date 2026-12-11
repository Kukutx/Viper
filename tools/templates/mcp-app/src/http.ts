import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  originValidationResponse,
  type McpServer,
} from '@modelcontextprotocol/server';

export interface HttpOptions {
  /** 0 picks a free port. */
  port: number;
  onerror?: (error: Error) => void;
}

export interface RunningHttpServer {
  url: string;
  close: () => Promise<void>;
}

/**
 * Serves MCP over Streamable HTTP at /mcp on 127.0.0.1, for MCP App hosts and test harnesses on this machine that
 * connect by URL. It answers only requests addressed to localhost (DNS rebinding protection) from no origin or a
 * localhost one, and gives those origins CORS headers so a browser-based host can call it. Serving it to other
 * machines needs TLS and authentication in front, which this template does not set up.
 */
export async function serveHttp(factory: () => McpServer, { port, onerror }: HttpOptions): Promise<RunningHttpServer> {
  const handler = createMcpHandler(factory, { onerror });
  const hostnames = localhostAllowedHostnames();
  const origins = localhostAllowedOrigins();

  const server = http.createServer((req, res) => {
    // A client that goes away, such as a host closing its event stream, is not a server error: the request is
    // cancelled so the MCP handler stops writing, and what that throws is not reported.
    const disconnected = new AbortController();
    res.once('close', () => {
      if (!res.writableFinished) disconnected.abort();
    });
    handle(req, res, disconnected.signal).catch((error: unknown) => {
      if (disconnected.signal.aborted || res.destroyed) return;
      onerror?.(error instanceof Error ? error : new Error(String(error)));
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('Internal server error');
    });
  });

  async function handle(req: http.IncomingMessage, res: http.ServerResponse, signal: AbortSignal): Promise<void> {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const origin = req.headers.origin;
    const cors: Record<string, string> = origin
      ? {
          'access-control-allow-origin': origin,
          'access-control-allow-headers': '*',
          'access-control-expose-headers': '*',
          'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
          vary: 'origin',
        }
      : {};
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) headers.append(name, item);
    }
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
    const request = new Request(url, {
      method: req.method,
      headers,
      body: hasBody ? (Readable.toWeb(req) as ReadableStream<Uint8Array>) : undefined,
      duplex: 'half',
      signal,
    } as RequestInit);

    const rejected = hostHeaderValidationResponse(request, hostnames) ?? originValidationResponse(request, origins);
    let response: Response;
    if (rejected) response = rejected;
    else if (url.pathname !== '/mcp') response = new Response('Not found. MCP is served at /mcp.', { status: 404 });
    else if (req.method === 'OPTIONS') response = new Response(null, { status: 204 });
    else response = await handler.fetch(request);

    const out: Record<string, string | string[]> = rejected ? {} : { ...cors };
    response.headers.forEach((value, name) => {
      out[name] = value;
    });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) out['set-cookie'] = cookies;
    res.writeHead(response.status, out);
    if (response.body) await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), res);
    else res.end();
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  const { port: actual } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${actual}/mcp`,
    close: async () => {
      await handler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
