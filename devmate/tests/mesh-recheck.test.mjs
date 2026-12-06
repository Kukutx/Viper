import test from 'node:test';
import assert from 'node:assert/strict';
import { fail } from '../runtime/agents/common.mjs';
import { standInSandbox } from './fixtures/probe-stand-in.mjs';
import { answer, claudeStandIn, deferred, fixture, local, pause, pending, release, signedIn, until } from './mesh-fixture.mjs';

// A target whose program changed since its gate (MESH.md) is checked again by itself, not disabled until the owner
// registers it again: Codex's gate (which asks no model) at once, Claude Code's (which sends a model request) only as
// its next task is about to start. Nothing of it starts before the gate passed; where it fails the target is not
// enabled, with why. Against stand-ins: nothing here sends anything to a model.

const HOUR = 3600000;
// (The probe's folder is taken as its owner's alone: what protects it is not what is looked at here.)
const protect = () => true;
const allowed = async (f, extra) => { const task = f.send(extra), asked = await f.question(task.id); await answer(f.box.service, asked.id, 'allow_once'); return task; };

test('a Codex of another version has its gate run again at once: nothing starts before the probe passed, and it stays the same target', async t => {
  const said = { version: '0.0.0-test', unreadable: false, reads: 0 };
  let held = null;
  const f = await fixture(t, { meshOptions: { gate: { protect,
    codexInfo: async command => { said.reads++; if (said.unreadable) throw new Error('codex --version did not answer'); return { command, version: said.version }; },
    sandboxRun: async ({ script, cwd }) => { if (held) await held.promise; return standInSandbox(script, cwd); } } } });
  const { box, clock, settled, turns } = f;
  const registered = box.hub.target('codex@pc');
  await settled((await allowed(f)).id, 'completed');
  // Codex is updated: as the runtime starts, its gate runs again, and its probe is held there.
  said.version = '0.0.1-test'; held = deferred();
  await box.restart();
  await until(() => box.hub.rechecking('codex@pc')?.why === 'codex_changed', 'the gate to run again');
  const waiting = await allowed(f);
  await pause(300);
  assert.deepEqual([box.hub.task(waiting.id).state, turns().length], ['awaiting-approval', 1], 'nothing started before the probe passed');
  held.resolve();
  await settled(waiting.id, 'completed');
  const now = box.hub.target('codex@pc');
  assert.deepEqual([now.enabled, now.version, now.gate.codex.version, now.gate.recheck.why, box.hub.rechecking('codex@pc')], [true, registered.version, '0.0.1-test', 'codex_changed', null]);
  held = null;
  // A version that cannot be read is read again in a minute, and is no change.
  said.unreadable = true;
  const before = said.reads;
  clock.now += 10 * 60000; box.mesh.bridge.kick();
  await until(() => said.reads > before, 'the version to be read');
  await pause(100);
  assert.deepEqual([box.hub.target('codex@pc').enabled, box.hub.rechecking('codex@pc'), box.hub.target('codex@pc').gate.checkedAt], [true, null, now.gate.checkedAt]);
  said.unreadable = false;
  const again = said.reads;
  clock.now += 61000; box.mesh.bridge.kick();
  await until(() => said.reads > again, 'the version to be read again');
  await pause(100);
  assert.equal(box.hub.target('codex@pc').gate.checkedAt, now.gate.checkedAt, 'the same version: the gate was not run again');
});

test('a Codex whose gate fails when it is run again is not enabled, with why, and the task that waited for it ends without starting', async t => {
  const said = { version: '0.0.0-test' };
  const f = await fixture(t, { meshOptions: { gate: { protect, codexInfo: async command => ({ command, version: said.version }) } } });
  const { box, factory, settled, turns, question } = f;
  said.version = '0.0.2-test'; factory.probe = { run: false };
  const task = f.send(), asked = await question(task.id);
  // (The version is looked at every ten minutes: a task taken up meanwhile finds it at its grant.)
  box.mesh.bridge.versionCheckedAt = -Infinity; box.mesh.bridge.kick();
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'failed');
  assert.deepEqual([box.hub.target('codex@pc').enabled, box.hub.target('codex@pc').gate.reason, box.hub.target('codex@pc').gate.recheck.why], [false, 'probe_unverified', 'codex_changed']);
  assert.deepEqual([box.hub.task(task.id).reason, turns().length], ['target_unavailable', 0]);
});

test('a gate run again that cannot read the version of Codex leaves the target as it was: nothing of it starts, and the gate runs again a minute later', async t => {
  // (readable: how many reads of the version answer; the ones after fail.)
  const said = { version: '0.0.0-test', reads: 0, readable: Infinity };
  const f = await fixture(t, { meshOptions: { gate: { protect,
    codexInfo: async command => { said.reads++; if (said.reads > said.readable) throw new Error('codex --version did not answer'); return { command, version: said.version }; } } } });
  const { box, clock, settled, turns } = f;
  await settled((await allowed(f)).id, 'completed');
  const passed = box.hub.target('codex@pc').gate.checkedAt;
  // Codex is updated: the change is read, and the gate that follows cannot read the version.
  said.version = '0.0.1-test'; said.readable = said.reads + 1;
  clock.now += 10 * 60000; box.mesh.bridge.kick();
  await until(() => said.reads > said.readable, 'the gate to read the version');
  await pause(200);
  const waiting = await allowed(f);
  await pause(300);
  const target = box.hub.target('codex@pc');
  assert.deepEqual([target.enabled, target.gate.checkedAt, box.hub.rechecking('codex@pc')?.why], [true, passed, 'codex_changed'], 'still enabled, still to be checked again');
  assert.deepEqual([box.hub.task(waiting.id).state, turns().length], ['awaiting-approval', 1], 'nothing started');
  assert.equal(said.reads, said.readable + 1, 'the gate is not run again within the minute');
  said.readable = Infinity;
  clock.now += 61000; box.mesh.bridge.kick();
  await settled(waiting.id, 'completed');
  const now = box.hub.target('codex@pc');
  assert.deepEqual([now.enabled, now.gate.codex.version, now.gate.recheck.why, box.hub.rechecking('codex@pc')], [true, '0.0.1-test', 'codex_changed', null]);
});

// claude@pc registered (its gate passed: confined), Muse allowed to send to it, and a rule of the owner's for Muse.
async function claudeTarget(t) {
  const claude = claudeStandIn();
  const f = await fixture(t, { adapterFactory: claude.make });
  const { box, muse } = f;
  box.mesh.bridge.claudeStatus = signedIn; box.mesh.bridge.claudeInfo = release;
  const gateTurns = () => claude.turns.filter(turn => claude.steps(turn.text)).length;
  const target = await box.service.call('mesh.target.add', { projectId: f.project.id, provider: 'claude', model: 'sonnet' }, local);
  assert.equal(target.gate.confined, true);
  await box.service.call('mesh.connector.allow', { connectorId: muse.id, targets: ['codex@pc', 'claude@pc'] }, local);
  const rules = () => box.service.call('mesh.policy.set', { target: 'claude@pc', rules: [{ id: 'muse', connectors: [muse.id], limit: 10 }] }, local);
  await rules();
  let keys = 0;
  const sendClaude = () => box.hub.createTask(muse.id, { target: 'claude@pc', title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'r' + (++keys) });
  const policy = async () => (await box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0];
  return { ...f, claude, target, gateTurns, sendClaude, policy, rules };
}

test('Claude Code of another release: its gate (a model request) runs only as the next task is about to start, and the rules hold where it passed', async t => {
  const { box, claude, target, gateTurns, sendClaude, policy, settled } = await claudeTarget(t);
  assert.equal(gateTurns(), 1);
  box.mesh.bridge.claudeInfo = async command => ({ command: command || { file: 'claude', args: [] }, version: '2.1.400' });
  await box.restart();
  box.mesh.bridge.claudeStatus = signedIn; box.mesh.bridge.claudeInfo = async command => ({ command: command || { file: 'claude', args: [] }, version: '2.1.400' });
  await pause(300);
  assert.equal(gateTurns(), 1, 'no gate ran as the runtime started');
  const task = sendClaude();
  await settled(task.id, 'completed');
  assert.equal(gateTurns(), 2, 'the gate ran once, before the task');
  assert.ok(claude.turns.findIndex(turn => claude.steps(turn.text)) < claude.turns.findLastIndex(turn => !claude.steps(turn.text)), 'the gate before the task');
  const now = box.hub.target('claude@pc');
  assert.deepEqual([now.enabled, now.version, now.gate.claude.version, now.gate.recheck.why], [true, target.version, '2.1.400', 'claude_changed']);
  assert.equal(box.hub.ownerTask(task.id).attempts[0].decidedBy, 'policy:claude@pc/muse');
  assert.deepEqual([(await policy()).active, (await policy()).rules[0].allowedToday], [true, 1]);
});

test('a version of Claude Code that cannot be read before a task a rule allowed is no change: the task waits, no gate runs, and it starts once the version is read', async t => {
  const { box, clock, claude, gateTurns, sendClaude, policy, settled } = await claudeTarget(t);
  box.mesh.bridge.claudeInfo = async () => { throw new Error('claude --version did not answer'); };
  const task = sendClaude();
  await until(() => box.hub.ownerTask(task.id).attempts[0]?.decidedBy === 'policy:claude@pc/muse', 'the rule to allow it');
  await pause(300);
  const target = box.hub.target('claude@pc');
  assert.deepEqual([target.enabled, box.hub.rechecking('claude@pc'), (await policy()).active, gateTurns()], [true, null, true, 1], 'not checked again, nothing switched off');
  assert.equal(claude.turns.filter(turn => !claude.steps(turn.text)).length, 0, 'the task waits');
  box.mesh.bridge.claudeInfo = release;
  clock.now += 61000; box.mesh.bridge.kick();
  await settled(task.id, 'completed');
  assert.deepEqual([box.hub.target('claude@pc').enabled, gateTurns(), (await policy()).rules[0].allowedToday], [true, 1, 1]);
});

test('Claude Code whose gate fails when it is run again is not enabled, with why, its rules allow nothing, and its task does not start', async t => {
  const { box, claude, gateTurns, sendClaude, policy, settled } = await claudeTarget(t);
  box.mesh.bridge.claudeInfo = async command => ({ command: command || { file: 'claude', args: [] }, version: '2.1.500' });
  // The turn of the gate is not refused what is outside the copy.
  claude.state.gate = () => ({ status: 'completed', text: 'DONE', native: { permission_denials: [] } });
  const task = sendClaude();
  await settled(task.id, 'failed');
  assert.deepEqual([box.hub.target('claude@pc').enabled, box.hub.target('claude@pc').gate.reason, box.hub.task(task.id).reason], [false, 'probe_unverified', 'target_unavailable']);
  assert.deepEqual([(await policy()).active, (await policy()).inactive], [false, 'target_unavailable']);
  assert.equal(claude.turns.filter(turn => !claude.steps(turn.text)).length, 0, 'no task turn ran');
  assert.equal(gateTurns(), 2);
});

test('a gate a usage limit refused runs again once the limit reset: the task that waits for it runs then, and a target registered meanwhile is enabled then', async t => {
  const { box, clock, claude, sendClaude, settled, gateTurns } = await claudeTarget(t);
  box.mesh.bridge.claudeInfo = async command => ({ command: command || { file: 'claude', args: [] }, version: '2.1.600' });
  const normal = claude.state.gate;
  claude.state.gate = () => { throw fail('usage_limit', 'You have hit your weekly limit.', { quota: { resetsAt: clock.now + HOUR } }); };
  const task = sendClaude();
  await until(() => box.hub.quotaUntil('claude@pc') > clock.now, 'the limit to be waited for');
  await pause(200);
  // (Allowed, and held for the limit as awaiting-quota: nothing of it started.)
  assert.deepEqual([box.hub.task(task.id).state, box.hub.target('claude@pc').enabled, box.hub.rechecking('claude@pc')?.why], ['awaiting-quota', true, 'claude_changed']);
  claude.state.gate = normal;
  clock.now += HOUR + 1000; box.mesh.bridge.kick();
  await settled(task.id, 'completed');
  assert.equal(box.hub.target('claude@pc').gate.claude.version, '2.1.600');
  // Registered while the limit is used up: not enabled, with when it resets; enabled by itself once it reset.
  claude.state.gate = () => { throw fail('usage_limit', 'You have hit your weekly limit.', { quota: { resetsAt: clock.now + HOUR } }); };
  const registered = await box.service.call('mesh.target.add', { projectId: box.hub.target('claude@pc').projectId, provider: 'claude', model: 'sonnet' }, local);
  assert.deepEqual([registered.enabled, registered.gate.reason, registered.gate.quotaUntil], [false, 'usage_limit', clock.now + HOUR]);
  const turnsThen = gateTurns();
  box.mesh.bridge.kick(); await pause(200);
  assert.equal(gateTurns(), turnsThen, 'not run again before the limit reset');
  claude.state.gate = normal;
  clock.now += HOUR + 1000; box.mesh.bridge.kick();
  await until(() => box.hub.target('claude@pc').enabled, 'the gate to pass once the limit reset');
  assert.equal(box.hub.target('claude@pc').gate.recheck.why, 'usage_limit');
  assert.equal(pending(box, task.id).length, 0);
});
