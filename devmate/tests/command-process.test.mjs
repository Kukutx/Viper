import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { __test as commandProcessTest, activeCommandProcessCount, commandEnvironment, executeCommand, terminateProcessTree } from '../runtime/platform/command-process.mjs';

test('normal commands preserve bounded output and exit metadata', async () => {
  const result = await executeCommand(process.execPath, ['-e', "process.stdout.write('abcdef')"], {
    timeoutMs: 5000,
    maxOutputChars: 4
  });
  assert.equal(result.exitCode, 0);
  assert.equal(result.timedOut, false);
  assert.equal(result.stdout, 'cdef');
  assert.equal(result.stdoutTruncated, true);
});

test('a command whose beginning is all that is wanted is ended once it has written that much, and what comes back is the beginning', async () => {
  // It would write for ever: without the bound being acted on, this call ends only at its time limit.
  const endless = "let n=0;const more=()=>{while(process.stdout.write('line '+(n++)+'\\n'));process.stdout.once('drain',more)};more()";
  const began = Date.now();
  const result = await executeCommand(process.execPath, ['-e', endless], { timeoutMs: 60000, maxOutputChars: 5000, enough: true });
  assert.ok(Date.now() - began < 30000, 'ended long before the time limit');
  assert.deepEqual([result.endedFull, result.timedOut, result.stdoutTruncated, result.exitConfirmed], [true, false, true, true]);
  assert.equal(result.stdout.length, 5000); assert.match(result.stdout, /^line 0\nline 1\nline 2\n/);
  assert.equal(activeCommandProcessCount(), 0);
  // One that ends by itself within the bound is left to end, and is whole.
  const short = await executeCommand(process.execPath, ['-e', "process.stdout.write('abcdef')"], { timeoutMs: 5000, maxOutputChars: 100, enough: true });
  assert.deepEqual([short.stdout, short.exitCode, short.stdoutTruncated, short.endedFull], ['abcdef', 0, false, undefined]);
});

test('output wanted as bytes comes back as the bytes written, none of them taken for text, bounded in bytes; what is given to read may be bytes too', async () => {
  // v, the byte FF (no part of any UTF-8 character), NUL, and an é split across two writes.
  const write = "process.stdout.write(Buffer.from([0x76,0xff,0,0xc3]));setTimeout(()=>process.stdout.write(Buffer.from([0xa9])),50)";
  const whole = await executeCommand(process.execPath, ['-e', write], { timeoutMs: 5000, bytes: true });
  assert.ok(Buffer.isBuffer(whole.stdout));
  assert.deepEqual([[...whole.stdout], whole.stdoutTruncated], [[0x76, 0xff, 0, 0xc3, 0xa9], false]);
  const bounded = await executeCommand(process.execPath, ['-e', write], { timeoutMs: 5000, maxOutputChars: 2, bytes: true });
  assert.deepEqual([[...bounded.stdout], bounded.stdoutTruncated], [[0xc3, 0xa9], true]);
  const echoed = await executeCommand(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { timeoutMs: 5000, bytes: true, stdin: Buffer.from([0x61, 0xff, 0]) });
  assert.deepEqual([...echoed.stdout], [0x61, 0xff, 0]);
});

test('Git commands are forced non-interactive because MCP commands have no stdin', () => {
  for (const command of [
    'git',
    'git.exe',
    '/usr/bin/git',
    'C:\\Program Files\\Git\\cmd\\git.exe',
    'git push origin master',
    '"C:\\Program Files\\Git\\cmd\\git.exe" push origin master'
  ]) {
    const env = commandEnvironment(command, {
      PATH: process.env.PATH || '',
      GIT_TERMINAL_PROMPT: '1',
      GCM_INTERACTIVE: 'Always'
    });
    assert.equal(env.GIT_TERMINAL_PROMPT, '0');
    assert.equal(env.GCM_INTERACTIVE, 'Never');
  }
  const nodeEnv = commandEnvironment(process.execPath, { SAMPLE: 'kept' });
  assert.equal(nodeEnv.SAMPLE, 'kept');
  assert.equal(nodeEnv.GIT_TERMINAL_PROMPT, undefined);
  assert.equal(nodeEnv.GCM_INTERACTIVE, undefined);
});

test('process-group exit confirmation waits until no group member remains', async () => {
  assert.equal(commandProcessTest.processGroupAlive(123, () => {}), true);
  assert.equal(commandProcessTest.processGroupAlive(123, () => {
    const error = new Error('gone');
    error.code = 'ESRCH';
    throw error;
  }), false);
  assert.equal(commandProcessTest.processGroupAlive(123, () => {
    const error = new Error('alive but inaccessible');
    error.code = 'EPERM';
    throw error;
  }), true);

  let probes = 0;
  const exited = await commandProcessTest.waitForProcessGroupExit(123, 200, () => {
    probes += 1;
    if (probes < 3) return;
    const error = new Error('gone');
    error.code = 'ESRCH';
    throw error;
  });
  assert.equal(exited, true);
  assert.ok(probes >= 3);
});

test('a group that takes no signal (EPERM) is not a failure to end it: whether it ended is what is seen of it', async () => {
  const errno = code => Object.assign(new Error(code), { code });
  // (Numbers no process has anywhere: above the largest Linux and macOS allow, and odd, which a Windows one never is.
  // Should a signal ever miss the stand-in, it reaches nothing.)
  const child = pid => Object.assign(new EventEmitter(), { pid, exitCode: null, signalCode: null });
  // Reaped: Node takes the exit of its child, and the group is gone.
  const reap = (owned, state) => setImmediate(() => { state.reaped = true; owned.exitCode = 0; owned.emit('close', 0, null); });
  // macOS: a command that ended by itself the moment before Node reaped it. Every signal to its group answers EPERM
  // (the system's answer for a group whose processes all ended and wait to be reaped), ESRCH once it was reaped.
  const ended = child(9999991), state = { reaped: false }, asked = [];
  const zombie = (target, signal) => { asked.push([target, signal]); if (state.reaped) throw errno('ESRCH'); if (signal !== 0) reap(ended, state); throw errno('EPERM'); };
  assert.deepEqual(await terminateProcessTree(ended, { platform: 'darwin', killImpl: zombie, graceMs: 5000, forceMs: 5000 }), { terminated: false, forced: false, exitConfirmed: true });
  assert.deepEqual(asked[0], [-9999991, 'SIGTERM']); assert.ok(!asked.some(([, signal]) => signal === 'SIGKILL'), 'nothing is forced on what ended');
  // The same at the forced end: it ignored SIGTERM, and ended by itself just before SIGKILL.
  const late = child(9999993), lateState = { reaped: false };
  const ignoring = (target, signal) => { if (lateState.reaped) throw errno('ESRCH'); if (signal === 'SIGKILL') { reap(late, lateState); throw errno('EPERM'); } };
  assert.deepEqual(await terminateProcessTree(late, { platform: 'darwin', killImpl: ignoring, graceMs: 50, forceMs: 5000 }), { terminated: true, forced: false, exitConfirmed: true });
  // No signal reached it, and it was gone by the SIGKILL (ESRCH): neither ended nor forced from here.
  const gone = child(9999999), goneState = { reaped: false };
  const vanishing = (target, signal) => { if (goneState.reaped) throw errno('ESRCH'); if (signal === 'SIGKILL') { reap(gone, goneState); throw errno('ESRCH'); } throw errno('EPERM'); };
  assert.deepEqual(await terminateProcessTree(gone, { platform: 'darwin', killImpl: vanishing, graceMs: 50, forceMs: 5000 }), { terminated: false, forced: false, exitConfirmed: true });
  // A group that is not ours to signal and does not end (a setuid program in it): not said to be ended, and no throw.
  const foreign = child(9999995);
  assert.deepEqual(await terminateProcessTree(foreign, { platform: 'linux', killImpl: () => { throw errno('EPERM'); }, graceMs: 50, forceMs: 50 }), { terminated: false, forced: false, exitConfirmed: false });
  // Any other answer is not passed over.
  await assert.rejects(terminateProcessTree(child(9999997), { platform: 'linux', killImpl: () => { throw errno('EINVAL'); }, graceMs: 50, forceMs: 50 }), { code: 'EINVAL' });
});

test('Git HTTP credential challenges fail instead of hanging an MCP tool call', async t => {
  const server = http.createServer((_req, res) => {
    res.writeHead(401, {
      'www-authenticate': 'Basic realm="DevMate Git test"',
      'content-type': 'text/plain'
    });
    res.end('credentials required');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;

  const started = Date.now();
  const result = await executeCommand('git', ['ls-remote', `http://127.0.0.1:${port}/repo.git`], {
    timeoutMs: 15000,
    maxOutputChars: 4000,
    // Git Credential Manager otherwise finds the provider itself and keeps it for this address in the global git config
    // of whoever runs the test: one section for each run, as the port is new each time.
    environment: { ...process.env, GCM_PROVIDER: 'generic' }
  });
  const elapsed = Date.now() - started;

  assert.equal(result.timedOut, false, result.stderr);
  assert.notEqual(result.exitCode, 0, result.stderr);
  assert.ok(elapsed < 14000, `credential failure took ${elapsed}ms and approached the command timeout`);
});

test('timeout terminates the complete owned process tree', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-command-tree-'));
  const marker = path.join(directory, 'grandchild-heartbeat');
  const childSource = "const fs=require('node:fs'); setInterval(() => fs.appendFileSync(process.argv[1], 'x'), 50);";
  const parentSource = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(childSource)}, process.argv[1]], { stdio: 'ignore' }); setInterval(() => {}, 1000);`;
  try {
    const result = await executeCommand(process.execPath, ['-e', parentSource, marker], {
      timeoutMs: 250,
      maxOutputChars: 2000
    });
    assert.equal(result.timedOut, true);
    assert.equal(result.terminated, true);
    assert.equal(result.exitConfirmed, true);
    const sizeAfterReturn = fs.statSync(marker, { throwIfNoEntry: false })?.size || 0;
    await new Promise(resolve => setTimeout(resolve, 600));
    const sizeAfterSettling = fs.statSync(marker, { throwIfNoEntry: false })?.size || 0;
    assert.equal(sizeAfterSettling, sizeAfterReturn, 'grandchild activity continued after executeCommand returned');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('timeout force-stops a command that ignores graceful termination', async () => {
  const source = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);";
  const result = await executeCommand(process.execPath, ['-e', source], {
    timeoutMs: 250,
    maxOutputChars: 2000
  });
  assert.equal(result.timedOut, true);
  assert.equal(result.terminated, true);
  assert.equal(result.forced, true);
  assert.equal(result.exitConfirmed, true);
});

test('AbortSignal terminates the owned command tree before rejecting', async () => {
  const controller = new AbortController();
  const reason = Object.assign(new Error('cancel command test'), { code: 'test_cancelled' });
  const running = executeCommand(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], {
    timeoutMs: 10000,
    maxOutputChars: 2000,
    signal: controller.signal
  });
  setTimeout(() => controller.abort(reason), 100);
  await assert.rejects(running, error => error.code === 'test_cancelled');
  assert.equal(activeCommandProcessCount(), 0);
});
