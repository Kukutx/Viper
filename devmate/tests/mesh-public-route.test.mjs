import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startRuntime } from '../runtime/main.mjs';
import { routeKey } from '../runtime/public-address.mjs';
import { normalizeSshConfig } from '../runtime/ssh-connection.mjs';

// The Mesh on DevMate's own public route (docs/MESH_DESIGN.md, part twenty): /mesh/mcp under the public host, by the
// Mesh's own rules and credential; an address for the connector without any key in it.
const owner = { id: 'owner', surface: 'local' }, publicHost = 'devmate.example.com';
const listTools = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
const ask = (port, host, pathname, headers = {}, body = listTools, method = 'POST') => new Promise((resolve, reject) => {
  const req = http.request({ hostname: '127.0.0.1', port, path: pathname, method, headers: { host, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18', ...headers } }, res => {
    let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; });
    res.on('end', () => { let json; try { json = JSON.parse(text); } catch { /* a stream */ } resolve({ status: res.statusCode, headers: res.headers, text, json }); });
  });
  req.once('error', reject); req.end(body);
});
async function runtimeWith(t, config) {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-public-'))), instanceRoot = path.join(temp, 'instance');
  fs.mkdirSync(instanceRoot); fs.writeFileSync(path.join(instanceRoot, 'config.json'), JSON.stringify(config));
  const runtime = await startRuntime({ instanceRoot, port: 0, meshPort: 0, connectionFactory: () => ({ async start() {}, async stop() {}, status() { return { kind: config.connection.kind, phase: 'configured' }; } }) });
  t.after(async () => { await runtime.stop(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  return { runtime, instanceRoot };
}

test('the public route carries /mesh/mcp to the Mesh, by its own credential and rules, and the connector is given an address without a key', async t => {
  const { runtime, instanceRoot } = await runtimeWith(t, { connection: { kind: 'external-https', url: 'https://' + publicHost + '/mcp' } });
  // No Mesh set up: nothing there, and nothing is set up by asking.
  assert.equal((await ask(runtime.ingressPort, publicHost, '/mesh/mcp')).status, 404);
  assert.equal(fs.existsSync(path.join(instanceRoot, 'mesh.sqlite')), false);
  const muse = await runtime.service.call('mesh.connector.add', { name: 'Muse' }, owner);
  const status = await runtime.service.call('mesh.status', {}, owner);
  assert.equal(status.publicUrl, 'https://' + publicHost + '/mesh/mcp');
  assert.ok(!JSON.stringify(status).includes(routeKey(instanceRoot)) && !JSON.stringify(status).includes(muse.token), 'no key and no credential in what the status says');
  const seen = []; const probed = runtime.service.mesh.probed; runtime.service.mesh.probed = (...args) => { seen.push(args); return probed(...args); };
  // Without a credential, with DevMate's own key or a made-up one: refused, and a probe's mark is noted as ingress-mesh.
  const token = fs.readFileSync(path.join(instanceRoot, 'owner-token'), 'utf8').trim();
  for (const headers of [{ 'x-devmate-mesh-probe': 'n1' }, { authorization: 'Bearer ' + token }, { authorization: 'Bearer dmm_' + 'A'.repeat(43) }]) assert.equal((await ask(runtime.ingressPort, publicHost, '/mesh/mcp', headers)).status, 401, JSON.stringify(headers));
  assert.deepEqual(seen[0], ['n1', 'ingress-mesh', 'refused']);
  // With the connector's credential: its tools. A browser page, two Authorization headers, the loopback name: refused.
  const served = await ask(runtime.ingressPort, publicHost, '/mesh/mcp', { authorization: 'Bearer ' + muse.token });
  assert.equal(served.status, 200, served.text); assert.match(served.text, /mesh_task_create/);
  assert.equal((await ask(runtime.ingressPort, publicHost, '/mesh/mcp', { authorization: 'Bearer ' + muse.token, origin: 'https://page.example' })).status, 403);
  assert.equal((await ask(runtime.ingressPort, publicHost, '/mesh/mcp', { authorization: ['Bearer ' + muse.token, 'Bearer x'] })).status, 400);
  assert.equal((await ask(runtime.ingressPort, '127.0.0.1:' + runtime.ingressPort, '/mesh/mcp', { authorization: 'Bearer ' + muse.token })).status, 421);
  // DevMate's own /mcp still refuses a Mesh credential, under its keyed path too.
  const keyed = '/mcp/' + routeKey(instanceRoot);
  assert.deepEqual([(await ask(runtime.ingressPort, publicHost, keyed, { authorization: 'Bearer ' + muse.token })).json?.error?.code], ['mesh_credential_on_owner_route']);
});

test('with sign-in on the public route, /mesh/mcp says it is a resource of its own with no sign-in, so a connector is not sent to the owner\'s', async t => {
  const { runtime } = await runtimeWith(t, { connection: { kind: 'external-https', url: 'https://' + publicHost + '/mcp' }, auth: { mode: 'oauth', issuer: 'https://' + publicHost } });
  await runtime.service.call('mesh.connector.add', { name: 'Muse' }, owner);
  const refused = await ask(runtime.ingressPort, publicHost, '/mesh/mcp');
  assert.equal(refused.status, 401);
  assert.equal(refused.headers['www-authenticate'], 'Bearer resource_metadata="https://' + publicHost + '/.well-known/oauth-protected-resource/mesh/mcp"');
  const metadata = await ask(runtime.ingressPort, publicHost, '/.well-known/oauth-protected-resource/mesh/mcp', {}, undefined, 'GET');
  assert.deepEqual(metadata.json, { resource: 'https://' + publicHost + '/mesh/mcp', bearer_methods_supported: ['header'] });
});

test('where DevMate\'s way does not carry the Mesh, the status says why: OpenAI\'s tunnel, no public address, a relay set up before', async t => {
  const tunnel = await runtimeWith(t, { connection: { kind: 'openai-tunnel', tunnelId: 'tunnel_abc123' } });
  await tunnel.runtime.service.call('mesh.connector.add', { name: 'Muse' }, owner);
  const said = await tunnel.runtime.service.call('mesh.status', {}, owner);
  assert.deepEqual([said.publicUrl, /ChatGPT's calls to DevMate alone/.test(said.publicNote)], [null, true]);
  const relay = { kind: 'ssh', publicUrl: 'https://' + publicHost + '/mcp/' + 'k'.repeat(32), executable: process.execPath, host: '203.0.113.7', user: 'deploy', relay: true };
  const old = await runtimeWith(t, { connection: relay });
  await old.runtime.service.call('mesh.connector.add', { name: 'Muse' }, owner);
  assert.match((await old.runtime.service.call('mesh.status', {}, owner)).publicNote, /set it up again/);
  // A relay set up by this release says it forwards the Mesh; only a relay can.
  assert.equal(normalizeSshConfig({ ...relay, mesh: true }).mesh, true);
  assert.throws(() => normalizeSshConfig({ ...relay, relay: undefined, publicUrl: 'https://' + publicHost + '/mcp', mesh: true }), { code: 'invalid_connection' });
});

test('what a failed check of the public route said is shown without what is secret in it', async t => {
  const { runtime } = await runtimeWith(t, { connection: { kind: 'external-https', url: 'https://' + publicHost + '/mcp' } });
  runtime.service.verification = { kind: 'external-https', verified: false, reachable: false, reason: 'request to https://u:p@' + publicHost + '/mcp/' + 'k'.repeat(32) + ' failed, Authorization: Bearer abc.def' };
  const status = await runtime.service.call('connection.status', {}, owner);
  assert.equal(status.verification.reason, 'request to https://' + publicHost + '/mcp/<key> failed, Authorization: Bearer <secret>');
  const doctor = JSON.stringify(await runtime.service.call('runtime.doctor', {}, owner));
  assert.equal(doctor.includes('k'.repeat(32)) || doctor.includes('abc.def') || doctor.includes('u:p@'), false);
});