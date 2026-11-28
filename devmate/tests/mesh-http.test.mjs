import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { startRuntime } from '../runtime/main.mjs';
import { main } from '../runtime/cli.mjs';
import { createOpenAiTunnel } from '../runtime/openai-tunnel.mjs';
import { createConnection } from '../runtime/connection.mjs';
import { createSecretStore } from '../runtime/secrets.mjs';
import { PROBE_LEAD } from '../runtime/mesh/bridge.mjs';
import { probeTurn } from './fixtures/probe-stand-in.mjs';

// A real runtime on a temporary instance: its ports, its databases, a project that is a Git repository, and a stand-in
// for Codex. The Mesh port is reached the way a connector reaches it, over HTTP with the MCP client SDK.
const protocol = '2026-07-28';
function localConnection() { return { async start() {}, async stop() {}, status() { return { kind: 'external-https', status: 'ready' }; } }; }
function adapters() {
  const instances = [];
  const factory = options => {
    const instance = { options, sent: [], capabilities: { steer: true, approvals: true, mcp: true },
      async start() { return { sessionId: 'native-' + instances.indexOf(instance), model: 'fixture', capabilities: instance.capabilities }; },
      async send({ text }) {
        instance.sent.push(text);
        // (The probe of the target's gate: its command run, and reported as Codex does.)
        if (text.startsWith(PROBE_LEAD)) return probeTurn(text, options, 'native-' + instances.indexOf(instance), 'probe-turn-' + instance.sent.length);
        return { status: 'completed', text: 'Added the line.', native: {} };
      },
      async cancel() { return { requested: false }; }, async close() {} };
    instances.push(instance);
    return instance;
  };
  return { factory, instances };
}
function raw(port, pathname, { method = 'POST', headers = {}, body = '{}' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: pathname, method, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => text += chunk);
      res.on('end', () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, json, text }); });
    });
    req.once('error', reject); req.end(body);
  });
}
const listTools = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': protocol,
  'io.modelcontextprotocol/clientInfo': { name: 'mesh-http-test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } } });
const until = async (ready, what) => {
  for (let round = 0; round < 400; round++) { if (await ready()) return; await new Promise(resolve => setTimeout(resolve, 25)); }
  assert.fail('timed out waiting for ' + what);
};

async function fixture(t) {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-http-')));
  const instanceRoot = path.join(temp, 'instance'), root = path.join(temp, 'mesh-sandbox');
  fs.mkdirSync(instanceRoot); fs.mkdirSync(root);
  for (const args of [['init', '-q'], ['config', 'user.email', 'mesh@test.invalid'], ['config', 'user.name', 'Mesh test']]) spawnSync('git', args, { cwd: root, windowsHide: true });
  fs.writeFileSync(path.join(root, 'README.md'), '# Sandbox\n');
  spawnSync('git', ['add', '.'], { cwd: root, windowsHide: true }); spawnSync('git', ['commit', '-qm', 'start'], { cwd: root, windowsHide: true });
  // A public route is configured, so that the ingress port, DevMate's way in from outside, is there as well.
  fs.writeFileSync(path.join(instanceRoot, 'config.json'), JSON.stringify({ connection: { kind: 'external-https', url: 'https://mesh-test.example/mcp' } }));
  const { factory, instances } = adapters();
  const runtime = await startRuntime({ instanceRoot, port: 0, meshPort: 0, connectionFactory: localConnection, adapterFactory: factory, meshOptions: { login: async () => ({ method: 'chatgpt' }), gate: { gateKind: 'loopback', codexInfo: async command => ({ command, version: '0.0.0-test' }) } } });
  t.after(async () => { await runtime.stop(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const token = fs.readFileSync(path.join(instanceRoot, 'owner-token'), 'utf8');
  const call = async (operation, input = {}) => {
    const response = await fetch('http://127.0.0.1:' + runtime.port + '/api/call', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ operation, input }), signal: AbortSignal.timeout(20000) });
    const body = await response.json();
    if (!body.ok) throw Object.assign(new Error(body.error.message), { code: body.error.code });
    return body.result;
  };
  const connect = async credential => {
    const client = new Client({ name: 'mesh-connector', version: '1' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(new StreamableHTTPClientTransport(new URL((await call('mesh.status')).url), { requestInit: { headers: { Authorization: 'Bearer ' + credential } } }), { timeout: 20000 });
    t.after(() => client.close().catch(() => {}));
    return { client, tool: async (name, args = {}) => { const result = await client.callTool({ name, arguments: args }, { timeout: 20000 }); return result.isError ? { error: JSON.parse(result.content[0].text) } : result.structuredContent; } };
  };
  return { runtime, instanceRoot, root, call, connect, instances };
}

test('the Mesh port answers only a live connector credential, and every way to DevMate\'s /mcp refuses a Mesh credential', async t => {
  const { runtime, instanceRoot, root, call, connect } = await fixture(t);
  // Not set up: no file and no port.
  assert.deepEqual([(await call('mesh.status')).enabled, fs.existsSync(path.join(instanceRoot, 'mesh.sqlite'))], [false, false]);
  const project = await call('project.create', { root, name: 'mesh-sandbox' });
  await call('mesh.target.add', { projectId: project.id, model: 'gpt-test' });
  const muse = await call('mesh.connector.add', { name: 'Muse' });
  const status = await call('mesh.status'), meshPort = Number(new URL(status.url).port);
  assert.deepEqual([status.enabled, status.listening, new URL(status.url).pathname, status.connectors.map(item => item.name)], [true, true, '/mesh/mcp', ['Muse']]);
  assert.equal(JSON.stringify(status).includes(muse.token), false, 'the credential is said once and not again');
  const forged = 'dmm_' + 'A'.repeat(43);
  for (const [headers, code] of [[{}, 401], [{ authorization: 'Bearer nonsense' }, 401], [{ authorization: 'Bearer ' + forged }, 401], [{ authorization: 'Basic ' + muse.token }, 401],
    [{ authorization: 'Bearer ' + muse.token, origin: 'https://page.example' }, 403]]) {
    const answer = await raw(meshPort, '/mesh/mcp', { headers, body: listTools });
    assert.equal(answer.status, code, JSON.stringify(headers) + ': ' + answer.text);
  }
  assert.equal((await raw(meshPort, '/mcp', { headers: { authorization: 'Bearer ' + muse.token } })).status, 404, 'the Mesh port has nothing but /mesh/mcp');
  const { tool } = await connect(muse.token);
  assert.deepEqual((await tool('mesh_targets')).items.map(item => item.id), ['codex@pc']);
  // DevMate's own MCP: on the control port and through the ingress, a Mesh credential is refused before anything else,
  // whether it is valid, revoked or made up. The owner's MCP answers its own key (or a client's credential).
  const other = await call('mesh.connector.add', { name: 'Revoked' });
  await call('mesh.connector.revoke', { connectorId: other.id });
  // (Through the ingress by the public address, which ends in its key: there is no sign-in at it.)
  const ingressPath = new URL(runtime.service.publicUrl()).pathname;
  for (const credential of [muse.token, other.token, forged]) {
    for (const [port, headers, pathname] of [[runtime.port, {}, '/mcp'], [runtime.ingressPort, { host: 'mesh-test.example' }, ingressPath]]) {
      const refused = await raw(port, pathname, { headers: { ...headers, authorization: 'Bearer ' + credential }, body: listTools });
      assert.deepEqual([refused.status, refused.json?.error?.code], [401, 'mesh_credential_on_owner_route'], port + ': ' + refused.text);
    }
  }
  assert.equal((await raw(runtime.port, '/mcp', { headers: { 'mcp-protocol-version': protocol, 'mcp-method': 'tools/list' }, body: listTools })).status, 401, 'nobody is the owner for reaching the port');
  const owner = await raw(runtime.port, '/mcp', { headers: { 'mcp-protocol-version': protocol, 'mcp-method': 'tools/list', authorization: 'Bearer ' + fs.readFileSync(path.join(instanceRoot, 'owner-token'), 'utf8').trim() }, body: listTools });
  assert.equal(owner.status, 200);
  assert.ok(JSON.parse(owner.text.match(/\{.*\}/s)[0]).result.tools.some(item => item.name === 'shell_run'));
  // Revoked: the very next request is refused.
  await call('mesh.connector.revoke', { connectorId: muse.id });
  assert.equal((await raw(meshPort, '/mesh/mcp', { headers: { authorization: 'Bearer ' + muse.token }, body: listTools })).status, 401);
  await assert.rejects(tool('mesh_targets'));
});

test('a connector works through the seven tools and reaches only its own tasks, notifications and targets', async t => {
  const { root, call, connect, instances } = await fixture(t);
  const project = await call('project.create', { root, name: 'mesh-sandbox' });
  await call('mesh.target.add', { projectId: project.id, model: 'gpt-test' });
  const [muse, other, narrow] = [await call('mesh.connector.add', { name: 'Muse' }), await call('mesh.connector.add', { name: 'Other' }), await call('mesh.connector.add', { name: 'Narrow', targets: ['claude@pc'] })];
  const a = await connect(muse.token), b = await connect(other.token), c = await connect(narrow.token);
  const tools = (await a.client.listTools({}, { timeout: 20000 })).tools;
  assert.deepEqual(tools.map(item => item.name).sort(), ['mesh_ack', 'mesh_inbox', 'mesh_targets', 'mesh_task_cancel', 'mesh_task_create', 'mesh_task_get', 'mesh_tasks']);
  assert.ok(tools.every(item => item.description.includes('only after the owner approves it there')), 'every tool says that the owner approves each task');
  const input = { target: 'codex@pc', title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'first' };
  const created = await a.tool('mesh_task_create', input);
  assert.deepEqual([created.state, created.target], ['submitted', 'codex@pc']);
  // The answer was lost and the call comes again: the same task. Other content under the key is refused.
  assert.equal((await a.tool('mesh_task_create', input)).id, created.id);
  assert.equal((await a.tool('mesh_task_create', { ...input, instruction: 'Something else' })).error.code, 'idempotency_conflict');
  assert.equal((await c.tool('mesh_task_create', { ...input, idempotencyKey: 'narrow' })).error.code, 'target_not_allowed');
  assert.equal((await b.tool('mesh_task_get', { taskId: created.id })).error.code, 'not_found');
  assert.equal((await b.tool('mesh_task_cancel', { taskId: created.id, idempotencyKey: 'x' })).error.code, 'not_found');
  assert.deepEqual((await b.tool('mesh_tasks')).items, []);
  // The owner allows it at this computer; it runs, and its result is in the inbox until it is acknowledged.
  let waiting;
  await until(async () => { waiting = (await call('mesh.tasks', { state: 'awaiting-approval' })).items[0]; return waiting; }, 'the task to be taken up');
  await call('mesh.approve', { taskId: created.id });
  await until(async () => (await a.tool('mesh_task_get', { taskId: created.id })).state === 'completed', 'the task to complete');
  const read = await a.tool('mesh_task_get', { taskId: created.id });
  assert.deepEqual([read.result.answer, read.result.changedFiles], ['Added the line.', 0]);
  // (One turn of the task; the other is the probe of the target's gate.)
  assert.deepEqual(instances.flatMap(instance => instance.sent).filter(text => !text.startsWith(PROBE_LEAD)).length, 1);
  const inbox = await a.tool('mesh_inbox');
  assert.deepEqual(inbox.items.map(item => [item.seq, item.taskId, item.event]), [[1, created.id, 'completed']]);
  assert.deepEqual(await a.tool('mesh_inbox'), inbox, 'what is not acknowledged is given again');
  assert.deepEqual(await a.tool('mesh_ack', { upTo: 1 }), { acknowledged: 1, upTo: 1 });
  assert.deepEqual((await a.tool('mesh_inbox')).items, []);
  assert.deepEqual((await b.tool('mesh_inbox')).items, []);
  // A second task, taken back by the connector before the owner answered.
  const second = await a.tool('mesh_task_create', { ...input, idempotencyKey: 'second' });
  assert.equal((await a.tool('mesh_task_cancel', { taskId: second.id, idempotencyKey: 'stop' })).state, 'canceled');
  assert.deepEqual((await a.tool('mesh_tasks')).items.map(item => [item.id, item.state]), [[created.id, 'completed'], [second.id, 'canceled']]);
  assert.ok((await call('mesh.log', {})).items.some(line => line.operation === 'mesh_task_cancel' && line.actor === 'connector:' + muse.id));
});

test('devmate mesh is the owner\'s at their own terminal: a command a client or an agent started is refused there and by the runtime', async t => {
  let said = '';
  const code = await main(['mesh', 'approve', 'mtask-x'], { env: { DEVMATE_CLIENT_COMMAND: '1' }, stdout: { write() {} }, stderr: { write: text => { said += text; } } });
  assert.equal(code, 1);
  assert.match(said, /devmate mesh is run by the owner in their own terminal, not through a connected client/);
  // The runtime refuses the same call where it comes with the mark of such a command (it is then no local caller).
  const { runtime, instanceRoot } = await fixture(t);
  const token = fs.readFileSync(path.join(instanceRoot, 'owner-token'), 'utf8');
  const response = await fetch('http://127.0.0.1:' + runtime.port + '/api/call', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, 'x-devmate-via': 'client' },
    body: JSON.stringify({ operation: 'mesh.status', input: {} }) });
  assert.deepEqual([response.status, (await response.json()).error.code], [403, 'forbidden']);
});

test('every Authorization header of a request is looked at: a Mesh credential among several is refused, and several are refused as ambiguous', async t => {
  const { runtime, root, call } = await fixture(t);
  const project = await call('project.create', { root, name: 'mesh-sandbox' });
  await call('mesh.target.add', { projectId: project.id, model: 'gpt-test' });
  const muse = await call('mesh.connector.add', { name: 'Muse' }), meshPort = Number(new URL((await call('mesh.status')).url).port);
  const headers = { 'mcp-protocol-version': protocol, 'mcp-method': 'tools/list' };
  // Node keeps the first Authorization header of a request and drops the others: the second one is the Mesh's.
  const ingressPath = new URL(runtime.service.publicUrl()).pathname;
  for (const [port, extra, pathname] of [[runtime.port, {}, '/mcp'], [runtime.ingressPort, { host: 'mesh-test.example' }, ingressPath]]) {
    const hidden = await raw(port, pathname, { headers: { ...headers, ...extra, authorization: ['Bearer something-else', 'Bearer ' + muse.token] }, body: listTools });
    assert.deepEqual([hidden.status, hidden.json?.error?.code], [401, 'mesh_credential_on_owner_route'], port + ': ' + hidden.text);
    const two = await raw(port, pathname, { headers: { ...headers, ...extra, authorization: ['Bearer one', 'Bearer two'] }, body: listTools });
    assert.deepEqual([two.status, two.json?.error?.code], [400, 'ambiguous_authorization'], port + ': ' + two.text);
  }
  const twice = await raw(meshPort, '/mesh/mcp', { headers: { ...headers, authorization: ['Bearer ' + muse.token, 'Bearer dmm_' + 'B'.repeat(43)] }, body: listTools });
  assert.deepEqual([twice.status, twice.json?.error?.code], [400, 'ambiguous_authorization']);
});

test('through OpenAI\'s tunnel, a call the endpoint refused is passed on as that refusal, with its status and code', async t => {
  const posts = [], queue = [];
  const refusal = { ok: false, error: { code: 'mesh_credential_on_owner_route', message: 'This is a DevMate Mesh credential, which is accepted on the Mesh port (/mesh/mcp) only.' } };
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://api.openai.com') return new Response(JSON.stringify(refusal), { status: 401, headers: { 'content-type': 'application/json; charset=utf-8' } });
    if (url.pathname.endsWith('/poll')) {
      if (queue.length) return Response.json({ commands: queue.splice(0) });
      await new Promise(resolve => setTimeout(resolve, 20));
      return new Response(null, { status: 204 });
    }
    posts.push(JSON.parse(init.body));
    return Response.json({ status: 'ok' });
  };
  const tunnel = createOpenAiTunnel({ tunnelId: 'tunnel_abc123', localMcpUrl: 'http://127.0.0.1:1/mcp', instanceId: 'i', env: { CONTROL_PLANE_API_KEY: 'k' }, fetchImpl, pause: async () => {} });
  t.after(() => tunnel.stop());
  await tunnel.start();
  queue.push({ request_id: 'req_1', shard_token: 's', command_type: 'jsonrpc', channel: 'main', created_at: '2026-11-28T00:00:00Z', jsonrpc: { jsonrpc: '2.0', id: 'rpc_1', method: 'tools/list', params: {} },
    headers: { Authorization: ['Bearer dmm_' + 'A'.repeat(43)] } });
  await until(() => posts.length === 1, 'the answer');
  assert.deepEqual([posts[0].resp_code, posts[0].resp_type, posts[0].resp_json], [401, 'jsonrpc_response',
    { jsonrpc: '2.0', id: 'rpc_1', error: { code: -32001, message: refusal.error.message, data: { code: 'mesh_credential_on_owner_route' } } }]);
  // A notification has no answer: its command is ended as the protocol ends one of a notification (notify_ack), with
  // the refusal's status, and no error with an id of null. A batch is answered request by request, its notification not.
  const headers = { Authorization: ['Bearer dmm_' + 'A'.repeat(43)] };
  queue.push({ request_id: 'req_2', shard_token: 's', command_type: 'jsonrpc', channel: 'main', created_at: '2026-11-28T00:00:00Z', jsonrpc: { jsonrpc: '2.0', method: 'notifications/initialized' }, headers });
  queue.push({ request_id: 'req_3', shard_token: 's', command_type: 'jsonrpc', channel: 'main', created_at: '2026-11-28T00:00:00Z', headers,
    jsonrpc: [{ jsonrpc: '2.0', id: 'a', method: 'tools/list' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 'b', method: 'ping' }] });
  await until(() => posts.length === 3, 'the two answers');
  const of = request => posts.find(post => post.request_id === request);
  assert.deepEqual([of('req_2').resp_type, of('req_2').resp_code, 'resp_json' in of('req_2')], ['notify_ack', 401, false]);
  assert.deepEqual([of('req_3').resp_type, of('req_3').resp_code, of('req_3').resp_json.map(answer => [answer.id, answer.error.data.code])], ['jsonrpc_response', 401, [['a', 'mesh_credential_on_owner_route'], ['b', 'mesh_credential_on_owner_route']]]);
});

test('through OpenAI\'s tunnel to the real ingress: every Authorization value is looked at before they are merged, and only the Mesh refusals are passed on as themselves', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-tunnel-')));
  const instanceRoot = path.join(temp, 'instance');
  fs.mkdirSync(instanceRoot);
  fs.writeFileSync(path.join(instanceRoot, 'config.json'), JSON.stringify({ connection: { kind: 'openai-tunnel', tunnelId: 'tunnel_abc123' } }));
  createSecretStore(instanceRoot).set('CONTROL_PLANE_API_KEY', 'the-runtime-key');
  const queue = [], posts = [];
  // OpenAI's control plane; everything else is the runtime's own ingress, reached for real.
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://api.openai.com') return fetch(url, init);
    if (url.pathname.endsWith('/poll')) {
      if (queue.length) return Response.json({ commands: queue.splice(0) });
      await new Promise(resolve => setTimeout(resolve, 20));
      return new Response(null, { status: 204 });
    }
    posts.push(JSON.parse(init.body));
    return Response.json({ status: 'ok' });
  };
  const runtime = await startRuntime({ instanceRoot, port: 0, connectionFactory: options => createConnection({ ...options, fetchImpl }) });
  t.after(async () => { await runtime.stop(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  let id = 0;
  const call = async headers => {
    const request = 'req_' + (++id);
    queue.push({ request_id: request, shard_token: 's', command_type: 'jsonrpc', channel: 'main', created_at: '2026-11-28T00:00:00Z', response_timeout: '30s',
      jsonrpc: { jsonrpc: '2.0', id: 'rpc_' + id, method: 'tools/list', params: {} }, headers: { 'Mcp-Protocol-Version': ['2025-06-18'], ...headers } });
    await until(() => posts.find(post => post.request_id === request), 'the answer to ' + request);
    const post = posts.find(item => item.request_id === request);
    return [post.resp_code, post.resp_json?.error?.data?.code ?? post.resp_json?.error?.data?.tunnel_failure?.source ?? (post.resp_json?.result ? 'result' : null)];
  };
  const mesh = 'Bearer dmm_' + 'A'.repeat(43);
  // Merged into one header, the second value would reach the ingress as "Bearer something, Bearer dmm_…".
  assert.deepEqual(await call({ Authorization: ['Bearer something', mesh] }), [401, 'mesh_credential_on_owner_route']);
  assert.deepEqual(await call({ Authorization: ['Bearer one', 'Bearer two'] }), [400, 'ambiguous_authorization']);
  assert.deepEqual(await call({ Authorization: [mesh] }), [401, 'mesh_credential_on_owner_route']);
  // Any other refusal of the endpoint goes the way it always went.
  assert.deepEqual(await call({ Origin: ['https://page.example'] }), [502, 'target_http']);
  assert.deepEqual(await call({}), [200, 'result']);
});
