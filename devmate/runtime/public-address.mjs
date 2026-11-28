import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { publicMcpUrl } from './config.mjs';
import { writeAtomic } from './platform/atomic-write.mjs';

// What keeps a public route the owner's where nobody signs in at it: a key in the path of its address, which travels
// only inside TLS (a host name travels through DNS in the clear and opens nothing). Every way in has a secret that
// another account of this computer cannot read: sign-in (OAuth), a key in the path, or the secret header of the
// runtime's own tunnel client. There is no public route on which whoever arrives is the owner.
//
//   a quick tunnel           its own key, quick-tunnel.key (./cloudflare-connection.mjs)
//   a relay                  the key in the address it was set up with
//   https, a Cloudflare tunnel on a domain, ssh to /mcp, without sign-in
//                            the key of route.key, after the configured address: <address>/<key>
//   OpenAI's tunnel-client   the same key, in the local address it is given (in its environment, never on its command
//                            line): what arrives by that path is the tunnel's
//
// The key is made once and kept in the instance directory, which is its owner's alone, so that the address stays what
// the owner gave their client; a new one is made after devmate connect <kind> --new-address and a restart.
const KEY_FILE = 'route.key', KEY = /^[A-Za-z0-9_-]{32}$/;

/** The key of this instance's routes, made where there is none (24 random bytes: 32 characters, as a quick tunnel's). */
export function routeKey(instanceRoot) {
  const file = path.join(instanceRoot, KEY_FILE);
  let kept = null;
  try { kept = fs.readFileSync(file, 'utf8').trim(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (kept !== null && KEY.test(kept)) return kept;
  const key = randomBytes(24).toString('base64url');
  writeAtomic(file, key + '\n');
  return key;
}
/** Takes the key away: the next start of the runtime makes a new one, and the address with the old one leads nowhere. */
export function forgetRouteKey(instanceRoot) { fs.rmSync(path.join(instanceRoot, KEY_FILE), { force: true }); }

/** Whether the configured address is given the key of route.key: one without sign-in that does not end in a key of its own. */
export function keyedRoute(config) {
  const url = publicMcpUrl(config);
  return !!url && config.auth?.mode !== 'oauth' && new URL(url).pathname === '/mcp';
}
/** Whether the connection is OpenAI's own tunnel-client program, which is told the keyed local address. */
export const tunnelClientRoute = config => config.connection?.kind === 'openai-tunnel' && !!config.connection.executable;
/** Whether --new-address has a key of route.key to renew for this configuration. */
export const usesRouteKey = config => keyedRoute(config) || tunnelClientRoute(config);

/**
 * The public MCP address of a configuration as clients in the cloud use it: the configured one, with the key of
 * route.key where that is its protection. null where the configuration has none of its own (a quick tunnel is given
 * its address when its connector starts; OpenAI's tunnel has none). makeKey: false where nothing may be written (the
 * address is then said with <key> in place of a key that is not there yet).
 */
export function publicMcpAddress(config, instanceRoot, { makeKey = true } = {}) {
  const url = publicMcpUrl(config);
  if (!url || !keyedRoute(config)) return url || null;
  // The key is the last part of the path, set on the URL itself: never text after an address that may end in a query.
  const keyed = key => { const address = new URL(url); address.pathname = '/mcp/' + key; address.search = ''; address.hash = ''; return address.href; };
  if (makeKey) return keyed(routeKey(instanceRoot));
  try { const kept = fs.readFileSync(path.join(instanceRoot, KEY_FILE), 'utf8').trim(); if (KEY.test(kept)) return keyed(kept); } catch { /* none yet */ }
  return keyed('<key>').replace('%3Ckey%3E', '<key>');
}

/**
 * The path the ingress matches for the owner's MCP, checked before it listens: where a public way in has no sign-in
 * (a configured address, or a quick tunnel), the path ends in a key (route.key's, a quick tunnel's or a relay's). One
 * that does not is never served: the runtime does not start.
 */
export function keyedIngressPath(config, mcpPath, { quickTunnel }) {
  const open = config.auth?.mode !== 'oauth' && (quickTunnel || !!publicMcpUrl(config));
  if (open && !/^\/mcp\/[A-Za-z0-9_-]{32,64}$/.test(mcpPath)) throw Object.assign(new Error('The public address of this DevMate has no sign-in, and the path its ingress would serve (' + keyless(mcpPath) + ') does not end in a key. Set the address again: devmate connect <kind>.'), { code: 'unkeyed_public_route' });
  return mcpPath;
}
/** An address as it may be shown where it could be copied on (a conversation, a bug report): its key left out. */
export const keyless = value => typeof value === 'string' ? value.replace(/\/mcp\/[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g, '/mcp/<key>') : value;
/**
 * Text that came from elsewhere (what a client library or a proxy said of a failed check of the public route), as it is
 * shown: an address's key, a bearer credential, a DevMate credential, and what names an account in an address (user:
 * password@) are left out.
 */
export const shownText = value => typeof value !== 'string' ? value : keyless(value)
  .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 <secret>')
  .replace(/(?<![A-Za-z0-9])dm[km]_[A-Za-z0-9_-]{8,}/g, '<credential>')
  .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1');