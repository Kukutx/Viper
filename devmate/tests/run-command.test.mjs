import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runCommand } from '../runtime/agents/common.mjs';

// A program that is no longer wanted, or does not end in time, is ended, and its caller is told so once its process has
// ended, not before.
// The process that has a pid now, as the system says: when it began and its program; null where none has it. With the
// pid this tells one process from another given the same pid later: a pid that is still there is not the same process
// (Windows gives the pid of a process that ended to a new one, and on a computer busy starting processes it may do
// that at once).
function processOf(pid) {
  if (process.platform === 'win32') {
    const said = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$p = Get-Process -Id ' + Number(pid) + ' -ErrorAction SilentlyContinue; if ($p) { $p.StartTime.ToUniversalTime().ToString(\'o\'); $p.Path }'],
      { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/);
    return said[0] ? { began: said[0], program: said[1] || null } : null;
  }
  const said = spawnSync('ps', ['-o', 'lstart=', '-p', String(Number(pid))], { encoding: 'utf8' }).stdout.trim();
  return said ? { began: said } : null;
}
// Whether the process that began as `own` says still runs. Where its pid was given to another process, that is said
// as a diagnostic of the test, with both.
function alive(t, pid, own) {
  try { process.kill(pid, 0); } catch { return false; }
  const now = processOf(pid);
  if (now && now.began === own.began && now.program === own.program) return true;
  t.diagnostic('pid ' + pid + ' is another process now (it ended, and its pid was given again): ' + JSON.stringify({ ended: own, now }));
  return false;
}
// A program that says its pid in a file and then runs until it is ended.
function lingering(t) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-run-')), 'pid');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  const command = { file: process.execPath, args: ['-e', 'require("fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)', file] };
  const pid = async () => { for (let tries = 0; tries < 100; tries++) { try { return Number(fs.readFileSync(file, 'utf8')); } catch { await new Promise(resolve => setTimeout(resolve, 50)); } } throw new Error('no pid'); };
  return { command, pid };
}

test('a program that is no longer wanted is ended, and the promise settles after its process ended', async t => {
  const { command, pid } = lingering(t), controller = new AbortController();
  const running = runCommand(command, [], { timeoutMs: 60000, signal: controller.signal });
  const started = await pid(), own = processOf(started);
  assert.ok(own, 'the program runs: ' + started);
  assert.equal(alive(t, started, own), true);
  controller.abort();
  const error = await running.catch(failure => failure);
  assert.deepEqual([error.code, error.details?.exitConfirmed], ['aborted', true]);
  if (alive(t, started, own)) assert.fail('said to have ended, and still running as it began: ' + JSON.stringify({ own, now: processOf(started) }));
  // One that was not wanted before it began is not begun.
  const before = new AbortController(); before.abort();
  assert.equal((await runCommand(command, [], { signal: before.signal }).catch(failure => failure)).code, 'aborted');
});

test('a program that does not end in time is ended, and its timeout is said once its process ended', async t => {
  const { command, pid } = lingering(t);
  const running = runCommand(command, [], { timeoutMs: 1500 });
  const started = await pid(), own = processOf(started);
  assert.ok(own, 'the program runs: ' + started);
  const error = await running.catch(failure => failure);
  assert.deepEqual([error.code, error.details?.exitConfirmed], ['request_timeout', true]);
  if (alive(t, started, own)) assert.fail('said to have ended, and still running as it began: ' + JSON.stringify({ own, now: processOf(started) }));
});

test('a program that ends by itself is answered as before', async () => {
  const result = await runCommand({ file: process.execPath, args: ['-e', 'process.stdout.write("done"); process.exit(3)'] }, [], { timeoutMs: 20000 });
  assert.deepEqual([result.code, result.stdout], [3, 'done']);
});
