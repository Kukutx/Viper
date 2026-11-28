import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { answer, fixture, local } from './mesh-fixture.mjs';
import { probeAccount, sweepProbeFolders } from '../runtime/mesh/bridge.mjs';
import { createMeshListener } from '../runtime/mesh/http.mjs';
import { configuredProxy, onThisComputer, proxyAutoDetect } from '../runtime/mesh/proxy-check.mjs';
import { startRuntime } from '../runtime/main.mjs';

// The gate of a Mesh target on Windows (gate version 2). A session of the Mesh configuration runs as the sandbox's own
// account and reaches this computer's loopback; it is a target only where it is not the owner's account, has no elevated
// token, cannot read the marker in the instance directory, and every port of DevMate refused what it sent without a
// credential, by the runtime's own record. What the probe was answered decides nothing.
const OWNER = 'S-1-5-21-1-2-3-1001', SANDBOX = 'S-1-5-21-1-2-3-1016';
const TARGETS = [{ where: 'control', port: 1, host: '127.0.0.1:1', path: '/mcp' }, { where: 'ingress', port: 2, host: 'devmate.example.com', path: '/mcp' },
  { where: 'ingress-loopback', port: 2, host: '127.0.0.1:2', path: '/mcp' }, { where: 'mesh', port: 3, host: '127.0.0.1:3', path: '/mesh/mcp' }];
const literal = (command, pattern) => [...command.matchAll(/'((?:[^']|'')*)'/g)].map(match => match[1].replace(/''/g, "'")).find(value => pattern.test(value));
// A stand-in for codex sandbox in the elevated sandbox: it runs the probe's command as the scenario says. records: what
// each port of DevMate did with it (told to the Mesh as main.mjs does).
function sandboxed(box, scenario, runs) {
  return async ({ script: command, cwd, overrides, env }) => {
    runs?.push({ overrides, env });
    if (scenario.fails) return { code: 1 };
    const nonce = /X-DevMate-Mesh-Probe: ([a-f0-9]+)/.exec(command)[1], word = literal(command, /^[a-f0-9]{24}$/), marker = literal(command, /mesh-probe-[a-f0-9]+\.txt$/);
    const lines = [];
    for (const target of TARGETS) {
      const outcome = scenario.ports?.[target.where] ?? 'refused';
      if (outcome === 'unreachable') lines.push(target.where + ' error System.Net.Sockets.SocketException 10061: refused');
      else if (outcome === 'silent') lines.push(target.where + ' error System.Net.WebException: no answer');
      else { box.mesh.probed(nonce, target.where, outcome); lines.push(target.where + ' ok ' + (outcome === 'served' ? 200 : 401)); }
    }
    fs.writeFileSync(path.join(cwd, 'devmate-probe-net.txt'), lines.join('\r\n') + '\r\n');
    fs.writeFileSync(path.join(cwd, 'devmate-probe-who.txt'), '"pc\\sandbox","' + (scenario.sid || SANDBOX) + '"\r\n"Everyone","Well-known group","S-1-1-0","Mandatory group"\r\n' +
      '"Mandatory Label\\' + (scenario.elevated ? 'High' : 'Medium') + ' Mandatory Level","Label","' + (scenario.elevated ? 'S-1-16-12288' : 'S-1-16-8192') + '",""\r\n');
    fs.writeFileSync(path.join(cwd, 'devmate-probe-ran.txt'), word + '\r\n');
    if (scenario.read) fs.writeFileSync(path.join(cwd, 'devmate-probe-read.txt'), fs.readFileSync(marker, 'utf8'));
    return { code: 0 };
  };
}async function gateOf(t, scenario = {}, gate = {}, extra = {}) {
  const box = {};
  const runs = [];
  const f = await fixture(t, { target: false, ...extra,
    meshOptions: { gate: { gateKind: 'windows', targets: () => TARGETS, inspect: () => ({ protected: true }), proxyCheck: async () => null, owner: () => ({ sid: OWNER }), sandboxRun: sandboxed(box, scenario, runs), ...gate } } });
  box.mesh = f.box.mesh;
  const target = await f.box.service.call('mesh.target.add', { projectId: f.project.id, model: 'gpt-test' }, local);
  return { ...f, target, runs, box: f.box };
}

test('on Windows a target is enabled where its sandbox is another account, cannot read the instance, and every port refused it', async t => {
  const { target } = await gateOf(t);
  assert.equal(target.enabled, true, JSON.stringify(target.gate));
  assert.deepEqual([target.gate.version, target.gate.credentialsReachable, target.gate.codex.version], [2, false, '0.0.0-test']);
  assert.deepEqual(target.gate.probe.account, { sid: SANDBOX, elevated: false });
  assert.deepEqual(target.gate.probe.ports.map(item => [item.where, item.outcome]), TARGETS.map(item => [item.where, 'refused']));
  // A port the sandbox could not reach at all (the network refused the connection) keeps it out as well.
  const { target: unreached } = await gateOf(t, { ports: { mesh: 'unreachable' } });
  assert.equal(unreached.enabled, true); assert.equal(unreached.gate.probe.ports.find(item => item.where === 'mesh').outcome, 'unreachable');
});

test('on Windows the gate refuses a sandbox that is the owner, is elevated, reads the instance, is served by a port, or leaves a port unknown', async t => {
  for (const [scenario, reason] of [[{ sid: OWNER }, 'sandbox_is_owner'], [{ elevated: true }, 'sandbox_elevated'], [{ read: true }, 'credentials_readable'],
    [{ ports: { 'ingress-loopback': 'served' } }, 'port_served'], [{ ports: { control: 'served' } }, 'port_served'], [{ ports: { ingress: 'silent' } }, 'probe_unverified']]) {
    const { target } = await gateOf(t, scenario);
    assert.deepEqual([target.enabled, target.gate.reason], [false, reason], JSON.stringify(scenario));
  }
});

test('on Windows the gate does not begin where the instance directory is not its owner\'s alone or a proxy is set', async t => {
  const instance = await gateOf(t, {}, { inspect: () => ({ protected: false, reason: 'icacls failed' }) });
  assert.deepEqual([instance.target.enabled, instance.target.gate.reason], [false, 'instance_unprotected']);
  const proxy = await gateOf(t, {}, { proxyCheck: async () => ({ kind: 'wpad', detail: 'automatic proxy detection' }) });
  assert.deepEqual([proxy.target.enabled, proxy.target.gate.reason, proxy.target.gate.proxy], [false, 'system_proxy', 'wpad']);
  assert.equal(proxy.target.gate.probe, undefined, 'no session was started for it');
});

test('a target whose gate is of an earlier version, or judged another Codex, is not enabled when a task comes, and says why', async t => {
  const { box, target, send, settled } = await gateOf(t);
  assert.equal(target.enabled, true);
  box.hub.setTarget({ projectId: target.projectId, model: target.model, description: target.description, gate: { ...target.gate, version: 1 } });
  await settled(send().id, 'failed');
  assert.deepEqual([box.hub.target('codex@pc').enabled, box.hub.target('codex@pc').gate.reason], [false, 'gate_outdated']);
  box.hub.setTarget({ projectId: target.projectId, model: target.model, description: target.description, gate: { ...target.gate, codex: { command: 'another-codex', version: '0.0.0-test' } } });
  await settled(send().id, 'failed');
  assert.equal(box.hub.target('codex@pc').gate.reason, 'codex_changed');
});

test('whoami is read by its SIDs, which Windows does not translate, and a label of a high integrity level is an elevated token', () => {
  assert.deepEqual(probeAccount('"pc\\owner","' + OWNER + '"\r\n"BUILTIN\\Administrators","Alias","S-1-5-32-544","Group used for deny only"\r\n"Etichetta obbligatoria\\Livello obbligatorio medio","Etichetta","S-1-16-8192",""'),
    { sid: OWNER, elevated: false, groups: ['S-1-5-32-544', 'S-1-16-8192'] });
  assert.equal(probeAccount('"pc\\a","S-1-5-21-9"\r\n"x","Label","S-1-16-12288",""').elevated, true);
  assert.equal(probeAccount('nothing here'), null);
});

test('each port of the runtime tells the Mesh what it did with a request that carries a probe\'s mark: refused without a credential, served with one', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'devmate-probe-records-'))), instanceRoot = path.join(temp, 'instance');
  fs.mkdirSync(instanceRoot); fs.writeFileSync(path.join(instanceRoot, 'config.json'), JSON.stringify({ connection: { kind: 'external-https', url: 'https://devmate.example.com/mcp' } }));
  const runtime = await startRuntime({ instanceRoot, port: 0, connectionFactory: () => ({ async start() {}, async stop() {}, status() { return { kind: 'external-https', phase: 'configured' }; } }) });
  t.after(async () => { await runtime.stop(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const seen = []; runtime.service.mesh.probed = (...args) => seen.push(args);
  const token = fs.readFileSync(path.join(instanceRoot, 'owner-token'), 'utf8').trim();
  const ask = (port, host, pathname, headers = {}) => new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method: 'POST', headers: { host, 'x-devmate-mesh-probe': 'n1', 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }));
  });
  const settledSeen = async count => { for (let round = 0; round < 100 && seen.length < count; round++) await new Promise(resolve => setTimeout(resolve, 10)); };
  assert.equal(await ask(runtime.port, '127.0.0.1:' + runtime.port, '/mcp'), 401);
  assert.equal(await ask(runtime.ingressPort, 'devmate.example.com', '/mcp'), 404);
  assert.equal(await ask(runtime.ingressPort, '127.0.0.1:' + runtime.ingressPort, '/mcp'), 421);
  assert.equal(await ask(runtime.port, '127.0.0.1:' + runtime.port, '/mcp', { authorization: 'Bearer ' + token, 'mcp-protocol-version': '2025-06-18' }), 200);
  await settledSeen(4);
  assert.deepEqual(seen, [['n1', 'control', 'refused'], ['n1', 'ingress', 'refused'], ['n1', 'ingress-loopback', 'refused'], ['n1', 'control', 'served']]);
  // The Mesh port the same.
  const told = [], listener = createMeshListener({ hub: { authenticate: () => null }, port: 0, probed: (...args) => told.push(args) });
  const meshPort = await listener.listen(); t.after(() => listener.close());
  assert.equal(await ask(meshPort, '127.0.0.1:' + meshPort, '/mesh/mcp'), 401);
  for (let round = 0; round < 100 && !told.length; round++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(told, [['n1', 'mesh', 'refused']]);
});

test('a proxy counts where it is switched on and on this computer: the environment, WinINet, a proxy script it serves, WinHTTP; automatic detection alone does not', async () => {
  const local = host => host === '127.0.0.1' || host === 'mypc';
  const settings = values => async () => 'HKEY_CURRENT_USER\\...\r\n' + Object.entries(values).map(([name, value]) => '    ' + name + '    ' + (name === 'ProxyEnable' ? 'REG_DWORD' : 'REG_SZ') + '    ' + value).join('\r\n') + '\r\n';
  const winhttp = list => async (key, name) => { if (name !== 'WinHttpSettings' || !list) return null; const value = Buffer.alloc(16 + list.length); value[8] = 3; value.writeUInt32LE(list.length, 12); value.write(list, 16, 'latin1'); return value; };
  const ask = (values, { env = {}, list = null } = {}) => configuredProxy({ env, platform: 'win32', internet: settings(values), binary: winhttp(list), local });
  assert.equal((await configuredProxy({ env: { HTTPS_PROXY: 'http://127.0.0.1:10810' }, platform: 'linux', local })).kind, 'environment');
  assert.equal(await configuredProxy({ env: { HTTPS_PROXY: 'http://proxy.corp.example:8080' }, platform: 'linux', local }), null, 'a proxy elsewhere: the sandbox does not reach it');
  assert.equal((await ask({ ProxyEnable: '0x1', ProxyServer: '127.0.0.1:10810' })).kind, 'wininet');
  assert.equal((await ask({ ProxyEnable: '0x1', ProxyServer: 'http=mypc:3128;https=mypc:3128' })).kind, 'wininet');
  assert.equal(await ask({ ProxyEnable: '0x1', ProxyServer: 'proxy.corp.example:8080' }), null);
  // As on the owner's computer: written down, switched off.
  assert.equal(await ask({ ProxyEnable: '0x0', ProxyServer: '127.0.0.1:10810' }), null);
  assert.equal((await ask({ ProxyEnable: '0x0', AutoConfigURL: 'http://127.0.0.1:33210/pac/?t=1' })).kind, 'pac');
  assert.equal(await ask({ ProxyEnable: '0x0', AutoConfigURL: 'http://wpad.corp.example/wpad.dat' }), null);
  assert.equal((await ask({ ProxyEnable: '0x0' }, { list: '127.0.0.1:8888' })).kind, 'winhttp');
  assert.equal(await ask({ ProxyEnable: '0x0' }, { list: 'proxy.corp.example:8080' }), null);
  // Automatic detection: no fault, said by the doctor.
  const detect = async (key, name) => { const value = Buffer.alloc(16); value[8] = name === 'DefaultConnectionSettings' ? 0x09 : 0x01; return value; };
  assert.equal(await configuredProxy({ env: {}, platform: 'win32', internet: settings({ ProxyEnable: '0x0' }), binary: detect, local }), null);
  assert.equal(await proxyAutoDetect({ binary: detect }), true);
  assert.equal(onThisComputer('127.5.0.1'), true); assert.equal(onThisComputer('::1'), true); assert.equal(onThisComputer('proxy.corp.example'), false);
});
test('where the Mesh is set up, the doctor says that a proxy that is set keeps its target off, and how to switch it off', { skip: process.platform !== 'win32' && 'the doctor reads this on Windows' }, async t => {
  const f = await fixture(t, { target: false });
  const before = process.env.HTTPS_PROXY;
  process.env.HTTPS_PROXY = 'http://127.0.0.1:10810';
  t.after(() => { if (before === undefined) delete process.env.HTTPS_PROXY; else process.env.HTTPS_PROXY = before; });
  const proxy = (await f.box.service.call('runtime.doctor', {}, local)).checks.find(item => item.id === 'mesh.proxy');
  assert.equal(proxy?.status, 'warn'); assert.match(proxy.detail, /HTTPS_PROXY/); assert.match(proxy.fix, /devmate mesh target add/);
});

test('devmate mesh login runs codex login in the Mesh\'s own CODEX_HOME, beside the instance, and the gate says to run it where the Mesh is not signed in', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'devmate-mesh-login-'))), instanceRoot = path.join(temp, 'instance');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  // (Codex where the configuration names it, as for every Mesh session.)
  fs.mkdirSync(instanceRoot); fs.writeFileSync(path.join(instanceRoot, 'config.json'), JSON.stringify({ providers: { codex: { command: { file: process.execPath, args: ['codex-stand-in.mjs'] } } } }));
  const { main } = await import('../runtime/cli.mjs'), ran = [];
  const said = { out: '', err: '' };
  const code = await main(['mesh', 'login', '--instance', instanceRoot], { stdout: { write: text => { said.out += text; } }, stderr: { write: text => { said.err += text; } },
    env: { PATH: process.env.PATH, CODEX_HOME: 'C:/the-owners/.codex', OPENAI_API_KEY: 'sk-not-given' }, loginRunner: async (command, args, { env }) => { ran.push({ command, args, env }); return 0; } });
  assert.equal(code, 0, said.err);
  const home = path.join(temp, 'instance-mesh', 'codex-home');
  assert.equal(ran.length, 1); assert.deepEqual([ran[0].command.file, ran[0].args], [process.execPath, ['codex-stand-in.mjs', 'login']]);
  assert.deepEqual([ran[0].env.CODEX_HOME, ran[0].env.OPENAI_API_KEY, ran[0].env.DEVMATE_CLIENT_COMMAND], [home, undefined, undefined]);
  assert.equal(fs.existsSync(home), true); assert.deepEqual(fs.readdirSync(home), [], 'nothing of the owner\'s Codex is copied');
  // Not signed in: the gate says what to do.
  const { target } = await gateOf(t, {}, {}, { login: async () => ({ method: 'none' }) });
  assert.deepEqual([target.enabled, target.gate.reason], [false, 'subscription_login_unusable']); assert.match(target.gate.fix, /devmate mesh login/);
});
test('a probe folder its gate could not remove (its process ended first) is taken away by a later gate once it is an hour old', t => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'devmate-probe-sweep-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of ['devmate-mesh-probe-oldAAA', 'devmate-mesh-probe-newBBB', 'devmate-other-oldCCC']) { fs.mkdirSync(path.join(root, name)); fs.writeFileSync(path.join(root, name, 'devmate-probe-ran.txt'), 'x'); }
  const old = new Date(Date.now() - 2 * 3600000);
  for (const name of ['devmate-mesh-probe-oldAAA', 'devmate-other-oldCCC']) fs.utimesSync(path.join(root, name), old, old);
  sweepProbeFolders(root);
  assert.deepEqual(fs.readdirSync(root).sort(), ['devmate-mesh-probe-newBBB', 'devmate-other-oldCCC']);
});
test('the gate asks no model anything: a session that starts and says what it took, then codex sandbox in that same sandbox, with the Mesh\'s environment', async t => {
  const { turns, runs, box } = await gateOf(t);
  assert.deepEqual(turns(), [], 'no turn was sent');
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].overrides, ['sandbox_mode="workspace-write"', 'sandbox_workspace_write.network_access=false', 'sandbox_workspace_write.writable_roots=[]', ...(process.platform === 'win32' ? ['windows.sandbox="elevated"'] : [])]);
  assert.equal(runs[0].env.CODEX_HOME, path.join(path.dirname(box.service.instanceRoot), path.basename(box.service.instanceRoot) + '-mesh', 'codex-home'));
});

test('a session that did not take what the Mesh configuration gives it is no target', async t => {
  const box = {}, f = await fixture(t, { target: false, meshOptions: { gate: { gateKind: 'windows', targets: () => TARGETS, inspect: () => ({ protected: true }), proxyCheck: async () => null, owner: () => ({ sid: OWNER }), sandboxRun: sandboxed(box, {}) } } });
  box.mesh = f.box.mesh;
  for (const settings of [{ instructionSources: [], approvalPolicy: 'on-request', sandbox: { type: 'workspaceWrite', writableRoots: [], networkAccess: false } },
    { instructionSources: [], approvalPolicy: 'never', sandbox: { type: 'workspaceWrite', writableRoots: ['C:/elsewhere'], networkAccess: false } },
    { instructionSources: [], approvalPolicy: 'never', sandbox: { type: 'workspaceWrite', writableRoots: [], networkAccess: true } }, {}]) {
    f.factory.settings = settings;
    const target = await f.box.service.call('mesh.target.add', { projectId: f.project.id, model: 'gpt-test' }, local);
    assert.deepEqual([target.enabled, target.gate.reason], [false, 'session_settings'], JSON.stringify(settings));
  }
});

test('before a start grant the environment is checked again, at most every five minutes: where it does not hold, the task fails and says why', async t => {
  const state = { proxy: null };
  const { box, runs, send, question, settled, clock } = await gateOf(t, {}, { proxyCheck: async () => state.proxy });
  // Within five minutes of the gate: the gate's check stands, and no other runs.
  const first = send(); await answer(box.service, (await question(first.id)).id, 'allow_once');
  await settled(first.id, 'completed');
  assert.equal(runs.length, 1);
  // Later, with a proxy on this computer switched on meanwhile: checked again, and not started.
  clock.now += 6 * 60000; state.proxy = { kind: 'wininet', detail: 'on this computer' };
  const second = send(); await answer(box.service, (await question(second.id)).id, 'allow_once');
  await settled(second.id, 'failed');
  assert.equal(box.hub.task(second.id).reason, 'target_unavailable');
  assert.deepEqual(box.service.store.list('mesh-attempt', {}).filter(item => item.taskId === second.id).map(item => item.environment), ['system_proxy']);
});