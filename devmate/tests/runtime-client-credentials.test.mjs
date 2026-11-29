import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { ownerAccount, parseDacl } from '../runtime/platform/instance-acl.mjs';
import { startRuntime } from '../runtime/main.mjs';
import { main } from '../runtime/cli.mjs';
import { createRuntimeClient } from '../runtime/client.mjs';
import { serveStdioBridge } from '../runtime/stdio-bridge.mjs';
import { PassThrough } from 'node:stream';
import { credentialSecret, issueCredential, listCredentials, revokeCredential } from '../runtime/platform/client-credentials.mjs';
import { createClientRegistration } from '../runtime/platform/client-registration.mjs';
import { createRequire } from 'node:module';
const { createHostClient } = createRequire(import.meta.url)('../runtime/host-client.cjs');

// On this computer's port every caller proves who it is: the owner key (the command line, the hosts) or the credential of
// a client (devmate client add), with a name of its own and revocable on its own. Reaching the port says nothing: other
// accounts of the same computer reach it too.
const local = () => ({ async start() {}, async stop() {}, status() { return { kind: 'local', status: 'ready' }; } });
async function runtimeFor(t) {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-credentials-'))), instanceRoot = path.join(temp, 'instance');
  let runtime;
  t.after(async () => { await runtime?.stop(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  runtime = await startRuntime({ instanceRoot, port: 0, connectionFactory: local });
  return { runtime, temp, instanceRoot, token: fs.readFileSync(path.join(instanceRoot, 'owner-token'), 'utf8').trim() };
}
const MCP = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' };
const call = (port, authorization, method = 'tools/list', params = {}) => new Promise(resolve => {
  const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/mcp', headers: { ...MCP, ...(authorization ? { authorization } : {}) } }, res => {
    let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
  });
  req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
});

test('on this computer\'s port a caller without a credential is refused, the owner key and a client\'s own credential are taken, and what a client does is counted under its name', async t => {
  const { runtime, instanceRoot, token } = await runtimeFor(t);
  const none = await call(runtime.port);
  assert.deepEqual([none.status, JSON.parse(none.text).error.code, none.headers['www-authenticate']], [401, 'unauthorized', undefined]);
  assert.match(JSON.parse(none.text).error.message, /devmate client add/);
  assert.equal((await call(runtime.port, 'Bearer made-up')).status, 401, 'nothing else is taken, an OAuth access token neither');
  assert.equal((await call(runtime.port, 'Bearer ' + token)).status, 200, 'the owner key');
  const { secret } = issueCredential(instanceRoot, 'claude-code');
  const listed = await call(runtime.port, 'Bearer ' + secret);
  assert.equal(listed.status, 200);
  assert.match(listed.text, /"tools"/);
  await call(runtime.port, 'Bearer ' + secret, 'tools/call', { name: 'project_list', arguments: {} });
  assert.ok([...runtime.service.clients.values()].some(entry => entry.name === 'claude-code' && entry.via === 'local'), JSON.stringify([...runtime.service.clients.values()]));
  assert.ok(runtime.service.credentialUse.has(listCredentials(instanceRoot)[0].id), 'when it was last used is known while the runtime runs');
});

test('a revoked credential is refused at once, and what it has open ends', async t => {
  const { runtime, instanceRoot } = await runtimeFor(t);
  const { secret } = issueCredential(instanceRoot, 'codex');
  // A request held open: headers sent, the body not finished.
  const ended = new Promise(resolve => {
    const socket = net.connect(runtime.port, '127.0.0.1', () => socket.write('POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:' + runtime.port + '\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nAuthorization: Bearer ' + secret + '\r\nContent-Length: 1000\r\n\r\n{'));
    socket.on('close', () => resolve(Date.now()));
    socket.on('error', () => {});
  });
  await new Promise(resolve => setTimeout(resolve, 300));
  const revokedAt = Date.now();
  assert.deepEqual(revokeCredential(instanceRoot, 'codex').map(item => item.name), ['codex']);
  assert.equal((await call(runtime.port, 'Bearer ' + secret)).status, 401);
  assert.ok((await ended) - revokedAt < 9000, 'its open request was ended');
  assert.equal(credentialSecret(instanceRoot, listCredentials(instanceRoot)[0]?.id), null);
});

test('/health answers a proof only the holder of this start\'s owner key can make, and a client gives its credential to nothing else', async t => {
  const { runtime, instanceRoot, token } = await runtimeFor(t);
  const health = await (await fetch('http://127.0.0.1:' + runtime.port + '/health?proof=abcdefghijklmnop')).json();
  // (Made for the port it was asked at: DevMate's own.)
  assert.equal(health.proof, createHmac('sha256', token).update('devmate-proof:abcdefghijklmnop:' + runtime.port).digest('hex'));
  const real = await createRuntimeClient({ instanceRoot }).mcp({ credential: 'dmk_x' });
  assert.deepEqual([real.url, real.headers], ['http://127.0.0.1:' + runtime.port + '/mcp', { Authorization: 'Bearer dmk_x' }]);
  // Something else on a port, answering as DevMate does without its key: it is given nothing.
  const asked = [];
  const impostor = http.createServer((req, res) => { asked.push(req.url + ' ' + (req.headers.authorization || '')); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ...health, proof: 'f'.repeat(64) })); });
  await new Promise(resolve => impostor.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => impostor.close(resolve)));
  await assert.rejects(createRuntimeClient({ instanceRoot, baseUrl: 'http://127.0.0.1:' + impostor.address().port }).mcp({ credential: 'dmk_secret' }), { code: 'RUNTIME_NOT_PROVEN' });
  assert.equal(asked.some(line => line.includes('dmk_secret')), false);
  // A program on another port that passes the question on to the real DevMate and its answer back: the answer is made
  // for the port DevMate listens on, not for the one the client asked at, and it is given nothing either.
  const relayed = [];
  const relay = http.createServer(async (req, res) => {
    relayed.push(req.url + ' ' + (req.headers.authorization || ''));
    const answer = await fetch('http://127.0.0.1:' + runtime.port + req.url, { headers: { accept: 'application/json' } });
    res.statusCode = answer.status; res.setHeader('content-type', 'application/json'); res.end(await answer.text());
  });
  await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => relay.close(resolve)));
  await assert.rejects(createRuntimeClient({ instanceRoot, baseUrl: 'http://127.0.0.1:' + relay.address().port }).mcp({ credential: 'dmk_secret' }), { code: 'RUNTIME_NOT_PROVEN' });
  assert.deepEqual([relayed.length, relayed.some(line => line.includes('dmk_secret'))], [1, false]);
});

test('devmate mcp gives the credential only to a DevMate proven for that very message: one that took the port once DevMate had stopped is given nothing', async t => {
  const { runtime, instanceRoot } = await runtimeFor(t);
  const { secret } = issueCredential(instanceRoot, 'claude-code'), port = runtime.port;
  const stdin = new PassThrough(), stdout = new PassThrough(), replies = [];
  let buffered = '';
  stdout.on('data', chunk => { buffered += chunk; let at; while ((at = buffered.indexOf('\n')) >= 0) { const line = buffered.slice(0, at); buffered = buffered.slice(at + 1); if (line.trim()) replies.push(JSON.parse(line)); } });
  const bridge = await serveStdioBridge({ connect: () => createRuntimeClient({ instanceRoot, baseUrl: 'http://127.0.0.1:' + port }).mcp({ credential: secret }), stdin, stdout });
  t.after(() => bridge.close());
  const ask = async id => {
    stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list', params: {} }) + '\n');
    for (const until = Date.now() + 15000; Date.now() < until; await new Promise(resolve => setTimeout(resolve, 20))) { const reply = replies.find(item => item.id === id); if (reply) return reply; }
    throw new Error('no answer to ' + id);
  };
  assert.ok((await ask(1)).result?.tools?.length, 'the proven DevMate answers');
  // DevMate stops, and another program takes its port, answering as DevMate does without its key.
  const health = await (await fetch('http://127.0.0.1:' + port + '/health?proof=abcdefghijklmnop')).json();
  const token = fs.readFileSync(path.join(instanceRoot, 'owner-token'), 'utf8');
  await runtime.stop();
  const seen = [];
  const impostor = http.createServer((req, res) => { seen.push(req.method + ' ' + req.url + ' ' + (req.headers.authorization || '')); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(req.url.startsWith('/health') ? { ...health, proof: 'f'.repeat(64) } : { jsonrpc: '2.0', id: 2, result: { tools: [] } })); });
  await new Promise((resolve, reject) => { impostor.once('error', reject); impostor.listen(port, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => { impostor.closeAllConnections(); impostor.close(resolve); }));
  // Stopped as it is stopped (its owner key went with it): nothing to prove, nothing given.
  const second = await ask(2);
  assert.match(second.error?.message || '', /could not be reached: DevMate runtime is not running/, JSON.stringify(second));
  // Ended as a crash ends it (its owner key left behind): what answers cannot prove it holds that key, and is given nothing.
  fs.writeFileSync(path.join(instanceRoot, 'owner-token'), token);
  const third = await ask(3);
  assert.match(third.error?.message || '', /could not prove that it is this DevMate/, JSON.stringify(third));
  assert.deepEqual(seen.filter(line => line.includes(secret)), [], 'the credential went nowhere else');
  assert.ok(seen.some(line => line.startsWith('GET /health?proof=')), 'it was asked to prove itself');
});

// Another program that changes the credentials at the same time (the command line, an editor's host), in a process of
// its own: it holds the lock until told to let it go (hold), issues y and stops just before it writes what it read
// (issue), or revokes x and says when it first has to wait for the lock (revoke).
const WRITER = `
import fs from 'node:fs';
import path from 'node:path';
const [, , module, root, mode, signal, go] = process.argv;
const { locked, issueCredential, revokeCredential } = await import(module);
const told = () => { while (!fs.existsSync(go)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); };
if (mode === 'hold') locked(root, () => { fs.writeFileSync(signal, 'holding'); told(); });
if (mode === 'issue') {
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => { if (path.basename(String(to)) === 'credentials.json') { fs.renameSync = rename; fs.writeFileSync(signal, 'read'); told(); } return rename(from, to); };
  issueCredential(root, 'y');
}
if (mode === 'revoke') {
  const wait = Atomics.wait;
  Atomics.wait = (...args) => { Atomics.wait = wait; fs.writeFileSync(signal, 'waiting'); return wait(...args); };
  process.stdout.write(JSON.stringify(revokeCredential(root, 'x')));
}
`;
function writer(t, instanceRoot, mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-writer-'));
  const script = path.join(dir, 'writer.mjs'), signal = path.join(dir, 'signal'), go = path.join(dir, 'go');
  fs.writeFileSync(script, WRITER);
  const child = spawn(process.execPath, [script, new URL('../runtime/platform/client-credentials.mjs', import.meta.url).href, instanceRoot, mode, signal, go], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '', err = '', running = true;
  child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { err += chunk; });
  const ended = new Promise(resolve => child.on('exit', code => { running = false; resolve({ code, out, err }); }));
  // (Whatever the test found, the writer is let go, or ended, before its folder is removed.)
  t.after(async () => { if (running) child.kill(); await ended; fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  return {
    ended,
    // What it says first; null where it ended without saying anything, or said nothing within a minute. (Its word is
    // written with writeFileSync, which makes the file before it writes into it: a file that is there and still empty
    // has not said anything yet.)
    async said() {
      for (const until = Date.now() + 60000; Date.now() < until;) {
        const word = fs.existsSync(signal) ? fs.readFileSync(signal, 'utf8') : '';
        if (word) return word;
        if (await Promise.race([ended, new Promise(resolve => setTimeout(() => resolve(null), 20))])) return null;
      }
      return null;
    },
    go: () => fs.writeFileSync(go, '')
  };
}
const lockOf = instanceRoot => path.join(instanceRoot, 'clients', '.credentials.lock');
const tenMinutesAgo = file => { const then = new Date(Date.now() - 600000); fs.utimesSync(file, then, then); };

test('a writer that holds the credentials\' lock long, and still runs, keeps it: nobody takes it over, however old the lock is', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-lock-held-'))), instanceRoot = path.join(temp, 'instance');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  issueCredential(instanceRoot, 'x');
  const holder = writer(t, instanceRoot, 'hold');
  assert.equal(await holder.said(), 'holding');
  // (As a writer on a slow computer, or one waiting for its disk, holds it: for minutes.)
  tenMinutesAgo(lockOf(instanceRoot));
  assert.throws(() => revokeCredential(instanceRoot, 'x'), { code: 'credentials_busy' });
  assert.deepEqual(listCredentials(instanceRoot).map(item => item.name), ['x'], 'nothing was changed meanwhile');
  holder.go();
  assert.equal((await holder.ended).code, 0);
  assert.deepEqual(revokeCredential(instanceRoot, 'x').map(item => item.name), ['x'], 'let go, the lock is taken');
});

test('a credential issued while another is revoked: each writer reads what is there once it holds the lock, so a revoked credential is never written back', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-lock-both-'))), instanceRoot = path.join(temp, 'instance');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  issueCredential(instanceRoot, 'x');
  // y is being issued: what is there (x) was read, and it is about to be written with y.
  const issuing = writer(t, instanceRoot, 'issue');
  assert.equal(await issuing.said(), 'read');
  tenMinutesAgo(lockOf(instanceRoot));
  // x is revoked meanwhile: that waits for the lock, then reads what is there then.
  const revoking = writer(t, instanceRoot, 'revoke');
  const first = await revoking.said();
  issuing.go();
  const [issued, revoked] = [await issuing.ended, await revoking.ended];
  assert.deepEqual([issued.code, revoked.code], [0, 0], issued.err + revoked.err);
  const saved = JSON.parse(fs.readFileSync(path.join(instanceRoot, 'clients', 'credentials.json'), 'utf8'));
  assert.deepEqual([saved.clients.map(item => item.name), (saved.revoked || []).map(item => item.name)], [['y'], ['x']], 'x stays revoked, y is issued');
  assert.deepEqual([first, JSON.parse(revoked.out).map(item => item.name)], ['waiting', ['x']], 'the revoke waited for the issue');
});

test('the credentials\' lock of a writer that is gone, or whose process id another process has now, is taken over at once', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-lock-gone-'))), instanceRoot = path.join(temp, 'instance');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  issueCredential(instanceRoot, 'x');
  const ended = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  for (const [why, pid, began] of [['its process ended', ended.pid, Date.now()], ['its id is this process\'s, which began at another time', process.pid, 1]]) {
    fs.writeFileSync(lockOf(instanceRoot), JSON.stringify({ pid, began, token: 'left' }));
    const at = Date.now();
    assert.equal(issueCredential(instanceRoot, 'y' + began).issued, true, why);
    assert.ok(Date.now() - at < 4000, why + ': taken over at once, not after waiting');
    assert.equal(fs.existsSync(lockOf(instanceRoot)), false, why + ': let go after');
  }
});

test('a client is added with a credential of its own: its settings name the credential, never its secret; it is revoked with the client', t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-client-add-'))), home = path.join(temp, 'home'), instanceRoot = path.join(temp, 'instance');
  fs.mkdirSync(home);
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const registration = createClientRegistration({ instanceRoot, cli: process.argv[1], home, env: {} });
  const added = registration.add('claude-code');
  const settings = fs.readFileSync(path.join(home, '.claude.json'), 'utf8'), entry = JSON.parse(settings).mcpServers.devmate;
  assert.deepEqual(entry.args, [registration.launcher, '--client', added.credential]);
  const secret = credentialSecret(instanceRoot, added.credential);
  assert.match(secret, /^dmk_[A-Za-z0-9_-]{43}$/);
  assert.equal(settings.includes(secret), false, 'the secret is not in the client\'s settings');
  assert.equal(registration.add('claude-code').credential, added.credential, 'added again, it keeps its credential');
  assert.match(fs.readFileSync(registration.launcher, 'utf8'), /process\.argv\.slice\(2\)/, 'the launcher passes --client on');
  // A client DevMate does not know: the command to put into it, and with --http the address and the header.
  const other = registration.issue('cursor');
  assert.deepEqual([other.command, other.args], [process.execPath, [registration.launcher, '--client', other.credential]]);
  assert.match(registration.issue('zed', { http: true }).headers.Authorization, /^Bearer dmk_/);
  assert.deepEqual(listCredentials(instanceRoot).map(item => item.name).sort(), ['claude-code', 'cursor', 'zed']);
  registration.remove('claude-code');
  assert.equal(credentialSecret(instanceRoot, added.credential), null, 'removed, its credential is gone');
});

test('what DevMate wrote for a client before clients had credentials of their own is given one at the next start of the runtime', t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-client-renew-'))), home = path.join(temp, 'home'), instanceRoot = path.join(temp, 'instance');
  fs.mkdirSync(home);
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const registration = createClientRegistration({ instanceRoot, cli: process.argv[1], home, env: {} });
  registration.add('claude-code');
  // As an earlier DevMate wrote it: the launcher, and nothing after it, and no credentials at all.
  const file = path.join(home, '.claude.json'), settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  settings.mcpServers.devmate.args = [registration.launcher];
  fs.writeFileSync(file, JSON.stringify(settings));
  fs.rmSync(path.join(instanceRoot, 'clients', 'credentials.json')); fs.rmSync(path.join(instanceRoot, 'clients', 'keys'), { recursive: true, force: true });
  assert.equal(registration.status().clients.find(item => item.client === 'claude-code').stale, true);
  assert.deepEqual(registration.refresh(), { refreshed: true, renewed: ['claude-code'] });
  const now = JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers.devmate.args;
  assert.deepEqual([now.length, now[1], typeof credentialSecret(instanceRoot, now[2])], [3, '--client', 'string']);
  assert.equal(registration.status().clients.find(item => item.client === 'claude-code').stale, undefined);
  // One whose credential was revoked since stays revoked: a start of the runtime does not give it a new one.
  revokeCredential(instanceRoot, 'claude-code');
  assert.deepEqual(registration.refresh(), { refreshed: true });
  assert.equal(registration.status().clients.find(item => item.client === 'claude-code').stale, true);
  assert.deepEqual(listCredentials(instanceRoot), []);
});

test('devmate client list names each credential and where it is registered; devmate client revoke takes one by name or id', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-client-list-'))), home = path.join(temp, 'home'), instanceRoot = path.join(temp, 'instance');
  fs.mkdirSync(home);
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, 'claude'), CODEX_HOME: path.join(home, 'codex'), APPDATA: path.join(home, 'roaming'), LOCALAPPDATA: path.join(home, 'local') };
  delete env.DEVMATE_CLIENT_COMMAND;
  const run = async args => { const said = { out: '', err: '' }; const code = await main(['client', ...args, '--instance', instanceRoot], { stdout: { write: text => { said.out += text; } }, stderr: { write: text => { said.err += text; } }, env }); return { code, ...said }; };
  assert.equal((await run(['add', 'codex'])).code, 0);
  const cursor = await run(['add', 'cursor']);
  assert.equal(cursor.code, 0, cursor.err); assert.doesNotMatch(cursor.out, /dmk_/, 'nothing secret is printed without --http');
  // With --http the address and the header are what the owner enters in the client: the header is printed whole.
  const byHttp = await run(['add', 'zed', '--http']);
  assert.equal(byHttp.code, 0, byHttp.err);
  assert.match(JSON.parse(byHttp.out).headers.Authorization, /^Bearer dmk_[A-Za-z0-9_-]{43}$/);
  const listed = JSON.parse((await run(['list'])).out).clients;
  assert.deepEqual(listed.map(item => [item.name, item.registeredIn]), [['codex', 'codex'], ['cursor', undefined], ['zed', undefined]]);
  assert.ok(listed.every(item => /^[a-z0-9]{12}$/.test(item.id) && item.issuedAt && !('hash' in item) && !('secret' in item)));
  const revoked = await run(['revoke', listed[1].id]);
  assert.deepEqual(JSON.parse(revoked.out).revoked, [{ id: listed[1].id, name: 'cursor' }]);
  assert.deepEqual(JSON.parse((await run(['revoke', 'nobody'])).out).revoked, []);
  assert.deepEqual(JSON.parse((await run(['list'])).out).clients.map(item => item.name), ['codex', 'zed']);
});

test('devmate mcp is started with a client\'s credential: without one, or with one that was revoked, it says how to add the client', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mcp-cli-'))), instanceRoot = path.join(temp, 'instance');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const said = [];
  const io = { stdout: { write: text => said.push(text) }, stderr: { write: text => said.push(text) } };
  assert.notEqual(await main(['mcp', '--instance', instanceRoot], io), 0);
  assert.match(said.join(''), /devmate client add/);
  const { id } = issueCredential(instanceRoot, 'codex');
  revokeCredential(instanceRoot, id);
  said.length = 0;
  assert.notEqual(await main(['mcp', '--instance', instanceRoot, '--client', id], io), 0);
  assert.match(said.join(''), /was revoked or is not one of this DevMate/);
});

test('a revoked credential is given again by its owner alone: an editor does not issue its own client one by itself', async t => {
  const { runtime, instanceRoot } = await runtimeFor(t);
  const host = createHostClient({ instanceRoot, resolveNode: () => ({ executable: process.execPath }) });
  t.after(() => host.dispose());
  const first = await host.mcpServer('vscode');
  assert.equal((await call(runtime.port, first.headers.Authorization)).status, 200);
  revokeCredential(instanceRoot, 'vscode');
  assert.equal((await call(runtime.port, first.headers.Authorization)).status, 401);
  // The next connection of the editor: no credential, and it says how to have one.
  await assert.rejects(host.mcpServer('vscode'), error => error.code === 'credential_revoked' && /devmate client add vscode/.test(error.message));
  assert.throws(() => issueCredential(instanceRoot, 'vscode'), { code: 'credential_revoked' });
  assert.deepEqual(listCredentials(instanceRoot), []);
  // The owner gives it one: from then on the editor uses it as before.
  const given = issueCredential(instanceRoot, 'vscode', { owner: true });
  assert.equal((await host.mcpServer('vscode')).headers.Authorization, 'Bearer ' + given.secret);
});

test('a client\'s settings keep the permissions they had, a change the client made meanwhile is not written over, and --http is the address of any client', t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-client-write-'))), home = path.join(temp, 'home'), instanceRoot = path.join(temp, 'instance');
  fs.mkdirSync(home);
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const file = path.join(home, '.claude.json');
  fs.writeFileSync(file, JSON.stringify({ theme: 'dark' }));
  // Permissions of its own: 0600 elsewhere, on Windows a protected DACL of the owner alone.
  const icacls = (...args) => spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe'), args, { encoding: 'utf8', windowsHide: true });
  // (The same entries, in whatever order: .NET writes a DACL in an order of its own, and a file made where nothing is
  // inherited has the account's default permissions as entries of its own.)
  const permissions = target => { const out = path.join(temp, 'acl.txt'); icacls(target, '/save', out); try { const dacl = parseDacl(fs.readFileSync(out).toString('utf16le').split(/\r?\n/)[1]); return { protected: dacl.protected, entries: dacl.entries.map(entry => JSON.stringify(entry)).sort() }; } finally { fs.rmSync(out, { force: true }); } };
  if (process.platform === 'win32') icacls(file, '/inheritance:r', '/grant:r', '*' + ownerAccount().sid + ':F'); else fs.chmodSync(file, 0o640);
  const before = process.platform === 'win32' ? permissions(file) : fs.statSync(file).mode & 0o777;
  const registration = createClientRegistration({ instanceRoot, cli: process.argv[1], home, env: {} });
  registration.add('claude-code');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).theme, 'dark');
  assert.deepEqual(process.platform === 'win32' ? permissions(file) : fs.statSync(file).mode & 0o777, before, 'its permissions are what they were');
  // The client writes its settings while DevMate writes them: what it wrote stays, and DevMate's change is made on it.
  const readFileSync = fs.readFileSync;
  let wrote = false;
  t.after(() => { fs.readFileSync = readFileSync; });
  // (It writes just before DevMate looks again, with its own file written beside it.)
  fs.readFileSync = (target, ...rest) => {
    if (!wrote && String(target) === file && fs.readdirSync(home).some(name => name.startsWith('.claude.json.devmate-'))) { wrote = true; fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(String(readFileSync(target, 'utf8'))), theme: 'light' })); }
    return readFileSync(target, ...rest);
  };
  registration.remove('claude-code');
  fs.readFileSync = readFileSync;
  const now = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual([wrote, now.theme, now.mcpServers?.devmate], [true, 'light', undefined]);
  // --http for a client whose settings DevMate writes: the address and its credential; its settings stay as they are.
  const http_ = registration.issue('codex', { http: true });
  assert.deepEqual([http_.url, /^Bearer dmk_/.test(http_.headers.Authorization), fs.existsSync(path.join(home, '.codex', 'config.toml'))], ['http://127.0.0.1:8788/mcp', true, false]);
});