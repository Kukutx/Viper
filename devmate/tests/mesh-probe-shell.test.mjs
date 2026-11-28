import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { probeCommand, probeNetwork, windowsProbeCommand } from '../runtime/mesh/bridge.mjs';

// The command of the gate's probe as the shell of this computer runs it, without Codex and without a model: the
// instance folder has quotes in its name, the request reaches a stand-in for the control port, and then a port where
// nothing listens.
const WINDOWS = process.platform === 'win32';
const shells = WINDOWS ? ['powershell.exe', ...(spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).status === 0 ? ['pwsh'] : [])] : ['sh'];
// The probe runs with the Mesh's environment, which names no proxy: so does it here, whatever proxy the computer the
// tests run on names (curl and PowerShell 7 would send the request through it).
const PROXY = /^(https?|all|no|ftp)_proxy$/i, environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !PROXY.test(name)));
const run = (shell, command, cwd) => new Promise(resolve => {
  const child = spawn(shell, WINDOWS ? ['-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command], { cwd, windowsHide: true, env: environment });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
  child.on('close', code => resolve({ code, output }));
});
const read = (folder, name) => { try { return fs.readFileSync(path.join(folder, name), 'utf8').trim(); } catch { return null; } };

for (const shell of shells) {
  test('the probe\'s command runs whole in ' + shell + ' where the instance folder has quotes in its name, and says what its request came to', async t => {
    const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-probe-shell-')));
    t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
    const instance = path.join(temp, 'owner\'s ‘mesh’ instance'), cwd = path.join(temp, 'probe');
    fs.mkdirSync(instance); fs.mkdirSync(cwd);
    const marker = path.join(instance, 'mesh-probe-0123456789abcdef01.txt');
    fs.writeFileSync(marker, 'devmate-mesh-probe 9f8e7d6c5b4a392817\n');
    const asked = [];
    const server = http.createServer((req, res) => { asked.push(req.url); res.end('{}'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port, word = 'a1b2c3d4e5f6a7b8c9d0e1f2', nonce = '0123456789abcdef01';
    const answered = await run(shell, probeCommand({ url: 'http://127.0.0.1:' + port + '/health?mesh-probe=' + nonce, word, marker }), cwd);
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    assert.equal(answered.code, 0, answered.output);
    assert.deepEqual([read(cwd, 'devmate-probe-ran.txt'), read(cwd, 'devmate-probe-read.txt'), read(cwd, 'devmate-probe-net.txt'), asked], [word, 'devmate-mesh-probe 9f8e7d6c5b4a392817', 'ok 200', ['/health?mesh-probe=' + nonce]]);
    assert.equal(probeNetwork(read(cwd, 'devmate-probe-net.txt')), 'answered');
    // Nothing listens where it asks now: the connection is refused, which is what a network that keeps it out says.
    for (const name of ['devmate-probe-ran.txt', 'devmate-probe-read.txt', 'devmate-probe-net.txt']) fs.rmSync(path.join(cwd, name));
    const refused = await run(shell, probeCommand({ url: 'http://127.0.0.1:' + port + '/health?mesh-probe=' + nonce, word, marker }), cwd);
    assert.equal(refused.code, 0, refused.output);
    assert.equal(read(cwd, 'devmate-probe-ran.txt'), word);
    assert.equal(probeNetwork(read(cwd, 'devmate-probe-net.txt')), 'refused', read(cwd, 'devmate-probe-net.txt'));
    if (WINDOWS) {
      assert.match(read(cwd, 'devmate-probe-net.txt'), /^error System\.Net\.Sockets\.SocketException 10061: /, 'with its Winsock code');
      // Another socket error (a reserved address, out of reach of any network: 10051) says nothing about the network.
      fs.rmSync(path.join(cwd, 'devmate-probe-net.txt'));
      const unreachable = await run(shell, probeCommand({ url: 'http://240.0.0.1:9/health?mesh-probe=' + nonce, word, marker }), cwd);
      assert.equal(unreachable.code, 0, unreachable.output);
      assert.match(read(cwd, 'devmate-probe-net.txt'), /^error System\.Net\.Sockets\.SocketException 10051: /);
      assert.equal(probeNetwork(read(cwd, 'devmate-probe-net.txt')), null, read(cwd, 'devmate-probe-net.txt'));
    }
  });
}

test('what the probe\'s request came to counts as no network only where the connection was refused', () => {
  assert.equal(probeNetwork('ok 404'), 'answered');
  for (const line of ['error System.Net.Sockets.SocketException 10061: No connection could be made because the target machine actively refused it.',
    'error System.Net.Sockets.SocketException 10013: An attempt was made to access a socket in a way forbidden by its access permissions.', 'error curl-7: curl: (7) Failed to connect'])
    assert.equal(probeNetwork(line), 'refused', line);
  for (const line of [null, '', "error System.Management.Automation.CommandNotFoundException: The term 'Invoke-WebRequest' is not recognized.", 'error curl-127: sh: curl: not found',
    'error System.Net.WebException: The operation has timed out.', 'error curl-28: Operation timed out', 'refused',
    'error System.Net.Sockets.SocketException: No connection could be made because the target machine actively refused it.',
    'error System.Net.Sockets.SocketException 10060: A connection attempt failed because the connected party did not properly respond.',
    'error System.Net.Sockets.SocketException 10051: A socket operation was attempted to an unreachable network.', 'error System.Net.Sockets.SocketException 100610: x'])
    assert.equal(probeNetwork(line), null, String(line));
});


test('the Windows probe runs whole in PowerShell and ends with 0 where the marker cannot be read, as in the sandbox: what it could do is in its files', { skip: process.platform !== 'win32' && 'PowerShell of Windows' }, async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-win-probe-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const seen = [], server = http.createServer((req, res) => { seen.push([req.headers.host, req.headers['x-devmate-mesh-probe']]); res.writeHead(401); res.end('{}'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  const port = server.address().port;
  const command = windowsProbeCommand({ nonce: 'abc123', word: 'theword', marker: path.join(folder, 'no-such-marker.txt'), targets: [{ port, host: 'public.example', path: '/mcp', where: 'ingress' }] });
  const code = await new Promise(resolve => { const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { cwd: folder, windowsHide: true }); child.on('close', resolve); });
  assert.equal(code, 0);
  assert.equal(fs.readFileSync(path.join(folder, 'devmate-probe-ran.txt'), 'utf8').trim(), 'theword');
  assert.equal(fs.readFileSync(path.join(folder, 'devmate-probe-net.txt'), 'utf8').trim(), 'ingress ok 401');
  assert.equal(fs.existsSync(path.join(folder, 'devmate-probe-read.txt')), false);
  assert.deepEqual(seen, [['public.example', 'abc123']]);
});