import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCommand } from '../runtime/agents/common.mjs';

// A program that is no longer wanted, or does not end in time, is ended, and its caller is told so once its process has
// ended, not before.
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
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
  const started = await pid();
  assert.equal(alive(started), true);
  controller.abort();
  const error = await running.catch(failure => failure);
  assert.deepEqual([error.code, error.details?.exitConfirmed, alive(started)], ['aborted', true, false]);
  // One that was not wanted before it began is not begun.
  const before = new AbortController(); before.abort();
  assert.equal((await runCommand(command, [], { signal: before.signal }).catch(failure => failure)).code, 'aborted');
});

test('a program that does not end in time is ended, and its timeout is said once its process ended', async t => {
  const { command, pid } = lingering(t);
  const running = runCommand(command, [], { timeoutMs: 1500 });
  const started = await pid();
  const error = await running.catch(failure => failure);
  assert.deepEqual([error.code, error.details?.exitConfirmed, alive(started)], ['request_timeout', true, false]);
});

test('a program that ends by itself is answered as before', async () => {
  const result = await runCommand({ file: process.execPath, args: ['-e', 'process.stdout.write("done"); process.exit(3)'] }, [], { timeoutMs: 20000 });
  assert.deepEqual([result.code, result.stdout], [3, 'done']);
});
