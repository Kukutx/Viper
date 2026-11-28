import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeConfig } from '../runtime/config.mjs';
import { keyedIngressPath, publicMcpAddress, routeKey } from '../runtime/public-address.mjs';

// Where nobody signs in at a public route, its key is in the path of the address: never in a query or a fragment that
// an address with an empty one would push it into, where the ingress would match /mcp alone.
const temp = t => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-key-path-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; };

test('an address that ends in an empty query or fragment is refused for every way that has one', () => {
  const ssh = { kind: 'ssh', executable: process.execPath, host: '203.0.113.7', user: 'deploy' };
  for (const tail of ['?', '#', '?#', '/?']) {
    for (const connection of [{ kind: 'external-https', url: 'https://devmate.example.com/mcp' + tail },
      { kind: 'cloudflare', publicUrl: 'https://devmate.example.com/mcp' + tail, executable: process.execPath },
      { ...ssh, publicUrl: 'https://devmate.example.com/mcp' + tail },
      { ...ssh, relay: true, publicUrl: 'https://devmate.example.com/mcp/' + 'k'.repeat(32) + tail }]) {
      assert.throws(() => normalizeConfig({ connection }), /without|\/mcp/, connection.kind + ' ' + tail);
    }
  }
});

test('the keyed address is the configured one with the key as the last part of its path', t => {
  const root = temp(t), key = routeKey(root);
  const address = new URL(publicMcpAddress(normalizeConfig({ connection: { kind: 'external-https', url: 'https://devmate.example.com/mcp' } }), root));
  assert.deepEqual([address.pathname, address.search, address.hash, address.href.includes('?') || address.href.includes('#')], ['/mcp/' + key, '', '', false]);
  // Made with the URL itself, not by joining text: an empty query or fragment that got this far would not take the key.
  for (const tail of ['?', '#']) assert.equal(new URL(publicMcpAddress({ auth: { mode: 'none' }, connection: { kind: 'external-https', url: 'https://devmate.example.com/mcp' + tail } }, root)).pathname, '/mcp/' + key, tail);
});

test('a public way in without sign-in whose matched path carries no key does not start', t => {
  const root = temp(t), key = routeKey(root);
  const open = normalizeConfig({ connection: { kind: 'external-https', url: 'https://devmate.example.com/mcp' } });
  assert.equal(keyedIngressPath(open, '/mcp/' + key, { quickTunnel: false }), '/mcp/' + key);
  for (const bad of ['/mcp', '/mcp/', '/mcp/short', '/other/' + key]) assert.throws(() => keyedIngressPath(open, bad, { quickTunnel: false }), { code: 'unkeyed_public_route' }, bad);
  // A quick tunnel has no configured address, and its path is checked the same way.
  const quick = normalizeConfig({ connection: { kind: 'cloudflare-quick', executable: process.execPath } });
  assert.throws(() => keyedIngressPath(quick, '/mcp', { quickTunnel: true }), { code: 'unkeyed_public_route' });
  // With sign-in, or with no public address, the path is /mcp.
  assert.equal(keyedIngressPath(normalizeConfig({ connection: { kind: 'external-https', url: 'https://devmate.example.com/mcp' }, auth: { mode: 'oauth', issuer: 'https://devmate.example.com' } }), '/mcp', { quickTunnel: false }), '/mcp');
  assert.equal(keyedIngressPath(normalizeConfig({}), '/mcp', { quickTunnel: false }), '/mcp');
});
