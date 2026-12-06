import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { answer, fixture, killed, local, pause, until } from './mesh-fixture.mjs';

// The place in the budget an attempt holds is freed by evidence that its process ended (MESH.md). Of an attempt that ran
// under a runtime that was killed before it could say so, what was written down of its process as it started (its id,
// its program and the moment it started) is that evidence once the process is seen gone: the owner says so only where
// that cannot be told.

const MINUTE = 60000;
// A process that runs until it is ended, as an agent's does.
const running = t => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  t.after(() => { try { child.kill(); } catch {} });
  return child;
};
// A task whose turn runs, its agent's process said to have started (pid), the runtime then killed and started again.
async function heldAfterKill(f, pid) {
  const { box, factory, send, question, turns } = f;
  factory.open = true;
  factory.during = instance => { instance.options.onProcess?.(pid); };
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => turns().length === 1 && box.mesh.bridge.local(asked.meshAttemptId)?.processes?.length, 'the process to be written down');
  killed(box);
  await box.restart({ lost: true });
  return { task, attemptId: asked.meshAttemptId };
}

test('the place of an attempt whose runtime was killed is freed by itself once its process is seen gone, not before', async t => {
  const f = await fixture(t), { box, clock, turns } = f;
  const child = running(t);
  const { task, attemptId } = await heldAfterKill(f, child.pid);
  assert.equal(box.mesh.bridge.local(attemptId).processes[0].pid, child.pid);
  // It still runs: the place stays held, and nothing is started a second time.
  await until(() => !box.mesh.bridge.looking.size && box.mesh.bridge.lookedAt.has(attemptId), 'the first look');
  assert.deepEqual([box.hub.task(task.id).state, box.hub.store.slotsInUse(), box.hub.attempt(attemptId).stopConfirmed, turns().length], ['unknown', 1, false, 1]);
  // It ends: at the next look (a minute on) its place is free, without the owner.
  await new Promise(resolve => { child.once('exit', resolve); child.kill(); });
  clock.now += MINUTE + 1000; box.mesh.bridge.kick();
  await until(() => box.hub.store.slotsInUse() === 0, 'the place to be freed');
  assert.deepEqual([box.hub.attempt(attemptId).stopConfirmed, box.hub.task(task.id).state], [true, 'unknown'], 'what came of the task is still the owner\'s to settle');
  assert.ok(box.mesh.bridge.local(attemptId).exitedAt);
});

// What processIdentity says of a process id, as the test sets it.
const system = () => {
  const said = new Map();
  const identify = async pid => { const now = said.get(pid); if (now instanceof Error) throw now; return now ?? null; };
  return { said, identify };
};

test('a process id that another process took since (the same program, started at another moment) is the attempt\'s process gone', async t => {
  const { said, identify } = system();
  const f = await fixture(t, { meshOptions: { gate: { identify } } }), { box, clock } = f;
  said.set(4242, 'C:\\agents\\codex.exe|133700000000000000');
  const { attemptId } = await heldAfterKill(f, 4242);
  assert.deepEqual(box.mesh.bridge.local(attemptId).processes, [{ pid: 4242, identity: 'C:\\agents\\codex.exe|133700000000000000' }]);
  await until(() => !box.mesh.bridge.looking.size && box.mesh.bridge.lookedAt.has(attemptId), 'the first look');
  assert.equal(box.hub.store.slotsInUse(), 1, 'it still runs');
  // Codex runs under that id again, started later: another process.
  said.set(4242, 'C:\\agents\\codex.exe|133700000099990000');
  clock.now += MINUTE + 1000; box.mesh.bridge.kick();
  await until(() => box.hub.store.slotsInUse() === 0, 'the place to be freed');
  assert.equal(box.hub.attempt(attemptId).stopConfirmed, true);
});

test('a process that replaced its program since it was written down (/usr/bin/env starting node) is the same process: its place stays held', async t => {
  const { said, identify } = system();
  const f = await fixture(t, { meshOptions: { gate: { identify } } }), { box, clock } = f;
  said.set(6363, '/usr/bin/env|884422');
  const { attemptId } = await heldAfterKill(f, 6363);
  // env made itself node: the same id, started at the same moment.
  said.set(6363, '/usr/bin/node|884422');
  clock.now += MINUTE + 1000; box.mesh.bridge.kick();
  await until(() => !box.mesh.bridge.looking.size && box.mesh.bridge.lookedAt.get(attemptId) === clock.now, 'the look');
  await pause(50);
  assert.deepEqual([box.hub.store.slotsInUse(), box.hub.attempt(attemptId).stopConfirmed], [1, false], 'it still runs');
  // Another process under that id, started later.
  said.set(6363, '/usr/bin/node|884999');
  clock.now += MINUTE + 1000; box.mesh.bridge.kick();
  await until(() => box.hub.store.slotsInUse() === 0, 'the place to be freed');
});

test('where the system cannot say whether the process still runs, the place stays held until it can, or the owner says so', async t => {
  const { said, identify } = system();
  const f = await fixture(t, { meshOptions: { gate: { identify } } }), { box, clock } = f;
  said.set(5151, '/usr/bin/codex|884422');
  const { task, attemptId } = await heldAfterKill(f, 5151);
  // The system could not be asked; then it shows a process of that program it will not say more of (an administrator's).
  for (const now of [Object.assign(new Error('The system could not say.'), { code: 'identity_unknown' }), 'denied|codex']) {
    said.set(5151, now);
    clock.now += MINUTE + 1000; box.mesh.bridge.kick();
    await until(() => !box.mesh.bridge.looking.size && box.mesh.bridge.lookedAt.get(attemptId) === clock.now, 'the look');
    await pause(50);
    assert.deepEqual([box.hub.store.slotsInUse(), box.hub.attempt(attemptId).stopConfirmed], [1, false]);
  }
  // The owner looked at their computer: no agent of it runs.
  await box.service.call('mesh.stopped', { taskId: task.id }, local);
  assert.equal(box.hub.store.slotsInUse(), 0);
});
