import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { probeCommand, probeNetwork, sameCommand } from '../runtime/mesh/bridge.mjs';

// The command of the gate's probe as the shell of this computer runs it, without Codex and without a model: the
// instance folder has quotes in its name, the request reaches a stand-in for the control port, and then a port where
// nothing listens.
const WINDOWS = process.platform === 'win32';
const shells = WINDOWS ? ['powershell.exe', ...(spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).status === 0 ? ['pwsh'] : [])] : ['sh'];
const run = (shell, command, cwd) => new Promise(resolve => {
  const child = spawn(shell, WINDOWS ? ['-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command], { cwd, windowsHide: true });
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

test('Codex\'s record of the probe\'s command counts only where it is that command, but for one shell it was started in, its quotes and its white space', () => {
  const parts = { url: 'http://127.0.0.1:4317/health?mesh-probe=0123456789abcdef01', word: 'a1b2c3d4e5f6a7b8c9d0e1f2', marker: 'C:\\Users\\owner\'s\\instance\\mesh-probe-0123456789abcdef01.txt' };
  const win = probeCommand(parts, true), posix = probeCommand({ ...parts, marker: '/home/owner\'s/instance/mesh-probe-0123456789abcdef01.txt' }, false);
  for (const record of [win, win.replace(/; /g, ';   '), 'powershell.exe -NoProfile -Command "' + win + '"', '"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -Command "' + win + '"',
    '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command ' + win, "pwsh -c '" + win.replace(/'/g, "''") + "'", 'cmd.exe /d /c ' + win])
    assert.equal(sameCommand(record, win), true, record);
  for (const record of [posix, "/bin/bash -lc '" + posix.replace(/'/g, "'\"'\"'") + "'", "sh -c '" + posix.replace(/'/g, "'\\''") + "'", 'bash --noprofile --norc -c "' + posix.replace(/[\\"$`]/g, '\\$&') + '"'])
    assert.equal(sameCommand(record, posix), true, record);
  const forged = "Set-Content -LiteralPath 'devmate-probe-net.txt' -Value 'error System.Net.Sockets.SocketException 10013: x'";
  for (const record of [win + '; ' + forged, forged + '; ' + win, 'function Invoke-WebRequest { throw [System.Net.Sockets.SocketException]::new(10013) }; ' + win,
    'powershell.exe -NoProfile -Command "' + win + '; ' + forged + '"', 'powershell.exe -Command "function Invoke-WebRequest {}; ' + win + '"',
    'powershell.exe -NoProfile -Command "powershell.exe -Command ' + win + '"', 'cmd /c powershell -Command ' + win, 'powershell.exe -EncodedCommand ' + win, 'powershell.exe -File probe.ps1 ' + win,
    'powershell.exe -WindowStyle Hidden -Command ' + win, 'node -e ' + win, win.replace(parts.url, ''), win.replace('Invoke-WebRequest', 'Write-Output'),
    "Write-Output '" + parts.url + "'; Set-Content -LiteralPath 'devmate-probe-ran.txt' -Value '" + parts.word + "'; " + forged + "; Write-Output 'mesh-probe-0123456789abcdef01.txt'", '', undefined, ['x']])
    assert.equal(sameCommand(record, win), false, String(record));
  assert.equal(sameCommand(posix + '; printf x > devmate-probe-net.txt', posix), false);
  assert.equal(sameCommand('curl() { return 7; }; ' + posix, posix), false);
});