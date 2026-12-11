// Where the Node HTTP server (pnpm start, Docker) listens.

import { isLoopbackHost } from "../../core/config.js";

/**
 * TRADEPILOT_HOST when it is set. Otherwise loopback when PUBLIC_BASE_URL is a loopback address (the default
 * http://localhost:8000 included): a server only this computer can sign in to is not reachable from the network.
 * Otherwise every interface, for the reverse proxy or tunnel in front of a public address. The Docker image sets
 * TRADEPILOT_HOST=0.0.0.0, since a port is published from the container's own interface.
 */
export function listenHost(env: Record<string, string | undefined>, publicBaseUrl: string): string {
  const host = env.TRADEPILOT_HOST?.trim();
  if (host) return host;
  let hostname = "";
  try {
    hostname = new URL(publicBaseUrl).hostname;
  } catch {
    // createConfig and the OAuth setup report an address that is not a URL.
  }
  if (!isLoopbackHost(hostname)) return "0.0.0.0";
  return hostname.replace(/^\[|\]$/g, "") === "::1" ? "::1" : "127.0.0.1";
}
