import { STATE_MINOR } from '../runtime/store.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DevMateService } from '../runtime/service.mjs';
import { createMesh, sensitive } from '../runtime/mesh/bridge.mjs';
import { LIMITS, MeshHub } from '../runtime/mesh/core.mjs';
import { answer, cancelOf, connected, deaf, deferred, fixture, git, killed, local, meshAgent, pause, pending, until } from './mesh-fixture.mjs';

// The Mesh at the boundaries where one write has happened and the next has not: what it does there, said in turns sent
// to the agent, notifications to the connector and places taken in the budget.

const freePort = () => new Promise((resolve, reject) => { const server = net.createServer(); server.on('error', reject); server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); }); });
const reachable = port => new Promise(resolve => { const socket = net.connect(port, '127.0.0.1'); socket.once('connect', () => { socket.destroy(); resolve(true); }); socket.once('error', () => resolve(false)); });

test('the native session of a Mesh agent is not taken up by another agent, in another workflow or after a restart', async t => {
  const { box, send, question, settled, turns, project } = await fixture(t);
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  const session = meshAgent(box, asked.meshAttemptId).nativeSessionId;
  assert.ok(session);
  const workflow = await box.service.call('workflow.create', { projectId: project.id, title: 'Elsewhere' }, local);
  const takeUp = context => box.service.call('agents.start', { projectId: project.id, workflowId: workflow.id, provider: 'codex', sessionId: session, prompt: 'Go on' }, context);
  for (const context of [local, connected]) await assert.rejects(takeUp(context), { code: 'mesh_owned' });
  await box.restart();
  for (const context of [local, connected]) await assert.rejects(takeUp(context), { code: 'mesh_owned' });
  assert.equal(turns().length, 1);
});

test('an approval is for the target as it was shown: registered anew it is asked again, failing its gate the task ends', async t => {
  const { box, send, question, settled, turns, notified, project } = await fixture(t);
  const task = send(), asked = await question(task.id);
  await box.service.call('mesh.pause', {}, local);
  await answer(box.service, asked.id, 'allow_once');
  await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-other' }, local);
  await box.service.call('mesh.resume', {}, local);
  const again = await question(task.id);
  assert.notEqual(again.meshAttemptId, asked.meshAttemptId);
  assert.deepEqual([again.details.model, turns(), box.hub.store.slotsInUse()], ['"gpt-other"', [], 0]);
  await box.service.call('mesh.pause', {}, local);
  await answer(box.service, again.id, 'allow_once');
  box.mesh.bridge.login = async () => ({ method: 'none' });
  await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-other' }, local);
  await box.service.call('mesh.resume', {}, local);
  await settled(task.id, 'failed');
  assert.deepEqual([box.hub.task(task.id).reason, turns(), notified(task.id), box.hub.store.slotsInUse()], ['target_unavailable', [], ['failed'], 0]);
});

test('a cancel or a deadline that comes while the session is started stops the first turn, also when the session is ready first', async t => {
  const { box, factory, clock, send, question, settled, turns, notified } = await fixture(t);
  const cancel = cancelOf(box);
  let gate = deferred(); factory.starting = gate.promise;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => box.mesh.bridge.local(asked.meshAttemptId)?.deliveryId, 'the task to be queued');
  // In one breath: the cancel is written and the session comes up, before the bridge looks again.
  cancel(task.id, 'c1');
  gate.resolve();
  await settled(task.id, 'canceled');
  await pause(100);
  assert.deepEqual([turns(), notified(task.id), box.hub.store.slotsInUse()], [[], ['canceled'], 0]);
  // A deadline that passed, and that nobody wrote down yet.
  gate = deferred(); factory.starting = gate.promise;
  const due = send({ deadline: new Date(clock.now + 60000).toISOString() }), second = await question(due.id);
  await answer(box.service, second.id, 'allow_once');
  await until(() => box.mesh.bridge.local(second.meshAttemptId)?.deliveryId, 'the task to be queued');
  clock.now += 61000;
  gate.resolve();
  await settled(due.id, 'failed');
  await pause(100);
  assert.deepEqual([box.hub.task(due.id).reason, turns(), notified(due.id), box.hub.store.slotsInUse()], ['deadline', [], ['failed'], 0]);
});

test('delegation switched off while the session of an allowed task is started: its first turn does not begin, and the task is rejected for that', async t => {
  const { box, factory, send, question, settled, turns, notified } = await fixture(t);
  const gate = deferred(); factory.starting = gate.promise;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => box.mesh.bridge.local(asked.meshAttemptId)?.deliveryId, 'the task to be queued');
  await box.service.call('delegation.update', { mode: 'off' }, local);
  gate.resolve();
  await settled(task.id, 'rejected');
  await pause(100);
  assert.deepEqual([box.hub.task(task.id).reason, turns(), notified(task.id), box.hub.store.slotsInUse()], ['delegation_off', [], ['rejected'], 0]);
});

test('a write of this computer that fails after the grant takes the attempt back and frees its place; the task is asked again', async t => {
  const { box, send, question, settled, turns, notified } = await fixture(t);
  const record = box.mesh.bridge.record.bind(box.mesh.bridge), broken = Object.assign(new Error('disk I/O error'), { code: 'ERR_SQLITE_IOERR' });
  const failOnce = field => { let done = false; box.mesh.bridge.record = (attemptId, patch) => { if (patch[field] !== undefined && !done) { done = true; throw broken; } return record(attemptId, patch); }; };
  // The mark that something may start is not written.
  failOnce('startMarker');
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  const again = await question(task.id);
  assert.notEqual(again.meshAttemptId, asked.meshAttemptId);
  assert.deepEqual([box.hub.attempt(asked.meshAttemptId).outcome, box.hub.store.slotsInUse(), turns(), notified(task.id)], ['revoked', 0, [], []]);
  // The commit that maps the attempt to its agent fails: nothing of it is there, and the copy made for it is gone.
  failOnce('agentId');
  await answer(box.service, again.id, 'allow_once');
  const third = await question(task.id);
  assert.deepEqual([box.hub.attempt(again.meshAttemptId).outcome, meshAgent(box, again.meshAttemptId), box.hub.store.slotsInUse(), turns(), notified(task.id)], ['revoked', undefined, 0, [], []]);
  await answer(box.service, third.id, 'allow_once');
  await settled(task.id, 'completed');
  assert.deepEqual([turns().length, notified(task.id)], [1, ['completed']]);
});

test('an attempt the Hub knows as started is not asked again where this computer lost its record: it is what its delivery says', async t => {
  // (Two at a time: the first attempt keeps its place, as an unknown outcome does.)
  const { box, factory, instances, send, question, settled, turns, notified } = await fixture(t, { meshOptions: { budget: { concurrency: 2 } } });
  factory.open = true;
  // Its turn ran on when the runtime went: unknown, and it is not taken up again.
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => turns().length === 1, 'the turn');
  box.service.store.remove('mesh-attempt', box.mesh.bridge.local(asked.meshAttemptId).id);
  killed(box);
  await box.restart({ lost: true });
  await pause(100);
  assert.deepEqual([box.hub.task(task.id).state, pending(box, task.id).length, turns().length, notified(task.id)], ['unknown', 0, 1, ['unknown']]);
  // Its turn had ended, unreported: what the delivery says is the outcome.
  const done = send(), second = await question(done.id);
  await answer(box.service, second.id, 'allow_once');
  await until(() => turns().length === 2, 'the second turn');
  deaf(box);
  instances.at(-1).turn.resolve({ status: 'completed', text: 'Added the line.' });
  await until(() => box.service.store.list('delivery', {}).some(item => item.meshAttemptId === second.meshAttemptId && item.status === 'delivered'), 'the turn to end');
  box.service.store.remove('mesh-attempt', box.mesh.bridge.local(second.meshAttemptId).id);
  await box.restart({ lost: true });
  await settled(done.id, 'completed');
  assert.deepEqual([turns().length, notified(done.id), box.hub.store.slotsInUse()], [2, ['completed'], 1], 'the place of the first, unknown, stays held');
});

test('an unknown outcome whose turn ended before a restart counts as stopped after it, and frees its place once', async t => {
  const { box, factory, instances, clock, send, question, settled, turns, notified } = await fixture(t);
  factory.open = true; factory.ignoreCancel = true;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => turns().length === 1, 'the turn');
  cancelOf(box)(task.id, 'c');
  await until(() => box.mesh.bridge.interrupted.has(asked.meshAttemptId), 'the stop to be sent');
  clock.now += LIMITS.cancelConfirmMs + 1000;
  box.mesh.bridge.tick();
  await settled(task.id, 'unknown');
  assert.equal(box.hub.store.slotsInUse(), 1);
  // It ends after all, and the runtime goes before the bridge could say so.
  deaf(box);
  instances.at(-1).turn.resolve({ status: 'interrupted', text: '' });
  await until(() => box.service.store.list('delivery', {}).some(item => item.meshAttemptId === asked.meshAttemptId && item.status === 'cancelled'), 'the turn to end');
  await box.restart({ lost: true });
  await until(() => box.hub.store.slotsInUse() === 0, 'the place to be freed');
  assert.deepEqual([box.hub.task(task.id).state, box.hub.attempt(asked.meshAttemptId).stopConfirmed, notified(task.id), turns().length], ['unknown', true, ['unknown'], 1]);
});

test('settling an unknown task does not free a place that may still be in use: the owner says that apart', async t => {
  const { box, factory, send, question, settled, turns } = await fixture(t);
  factory.open = true;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => turns().length === 1, 'the turn');
  killed(box);
  await box.restart({ lost: true });
  assert.deepEqual([box.hub.task(task.id).state, box.hub.store.slotsInUse()], ['unknown', 1]);
  await box.service.call('mesh.resolve', { taskId: task.id, outcome: 'retry' }, local);
  factory.open = false;
  const again = await question(task.id);
  await answer(box.service, again.id, 'allow_once');
  await pause(150);
  assert.deepEqual([turns().length, box.hub.store.slotsInUse(), box.hub.attempt(again.meshAttemptId).phase], [1, 1, 'approved'], 'no second turn while the first may still run');
  await box.service.call('mesh.stopped', { taskId: task.id }, local);
  await settled(task.id, 'completed');
  assert.deepEqual([turns().length, box.hub.store.slotsInUse()], [2, 0]);
});

test('a decision the workbench sends with a stale revision is refused before it reaches the Hub', async t => {
  const { box, send, question, settled, turns } = await fixture(t);
  const task = send(), asked = await question(task.id);
  await assert.rejects(box.service.call('approval.resolve', { id: asked.id, optionId: 'allow_once', expectedRevision: asked.revision + 5 }, local), { code: 'conflict' });
  await pause(100);
  assert.deepEqual([box.hub.attempt(asked.meshAttemptId).phase, turns()], ['claimed', []]);
  await box.service.call('approval.resolve', { id: asked.id, optionId: 'allow_once', expectedRevision: asked.revision }, local);
  await settled(task.id, 'completed');
});

test('a project made read only or taken out of sharing ends the tasks that wait for it as target_unavailable', async t => {
  const { box, send, question, settled, turns, notified, project } = await fixture(t);
  const first = send(); await question(first.id);
  // The look of the bridge that ends the task takes its question with it: no look leaves a question of an ended task.
  const bridge = box.mesh.bridge, look = bridge.tick.bind(bridge), left = [];
  bridge.tick = () => { look(); if (box.hub.task(first.id).state === 'failed') left.push(pending(box, first.id).length); };
  t.after(() => { bridge.tick = look; });
  await box.service.call('project.update', { id: project.id, access: 'read' }, local);
  await settled(first.id, 'failed');
  assert.deepEqual([box.hub.task(first.id).reason, pending(box, first.id), notified(first.id), left[0]], ['target_unavailable', [], ['failed'], 0]);
  bridge.tick = look;
  await box.service.call('project.update', { id: project.id, access: 'write' }, local);
  // Approved, not granted yet (paused), and the project removed: its question went with it.
  const second = send(), asked = await question(second.id);
  await box.service.call('mesh.pause', {}, local);
  await answer(box.service, asked.id, 'allow_once');
  await box.service.call('project.remove', { id: project.id }, local);
  await settled(second.id, 'failed');
  assert.deepEqual([box.hub.task(second.id).reason, turns(), notified(second.id), box.hub.store.slotsInUse()], ['target_unavailable', [], ['failed'], 0]);
});

test('after a restart the outcome this computer kept is in the Hub before the Mesh opens', async t => {
  const { box, factory, instances, send, question, turns } = await fixture(t);
  factory.open = true;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => turns().length === 1, 'the turn');
  deaf(box);
  instances.at(-1).turn.resolve({ status: 'completed', text: 'Added the line.' });
  await until(() => box.service.store.list('delivery', {}).some(item => item.meshAttemptId === asked.meshAttemptId && item.status === 'delivered'), 'the turn to end');
  // Counting the changed files takes a while after the restart.
  box.beforeMesh = service => { const proposal = service.workspace.proposal; service.workspace.proposal = async (...args) => { await pause(300); return proposal(...args); }; };
  await box.restart({ lost: true });
  assert.equal(box.hub.task(task.id).state, 'completed', 'written before start() returned, which is before the port opens');
});

test('the copy of a Mesh agent is read, applied or discarded by the owner at this computer only, and so is what it answered', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  // An answer that is not sent to the connector, as it names a path of this computer.
  factory.answer = 'Done, see C:\\Users\\owner\\notes.txt';
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  assert.equal(box.hub.getTask(box.hub.task(task.id).requester, task.id).result.resultWithheld, true);
  const agentId = meshAgent(box, asked.meshAttemptId).id;
  for (const name of ['agents.proposal', 'agents.apply', 'agents.discard', 'agents.result']) await assert.rejects(box.service.call(name, { agentId }, connected), { code: 'mesh_owned' }, name);
  const read = await box.service.call('agents.result', { agentId }, local);
  assert.deepEqual([read.settled, read.output, Array.isArray(read.proposedFiles)], [true, 'Done, see C:\\Users\\owner\\notes.txt', true]);
  assert.ok(Array.isArray((await box.service.call('agents.proposal', { agentId }, local)).files));
  assert.equal((await box.service.call('agents.discard', { agentId }, local)).agentId, agentId);
});

test('what leaves this computer is checked whole before it is cut short, the owner\'s note too, and paths of any drive', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  const run = async text => {
    factory.answer = text;
    const task = send(), asked = await question(task.id);
    await answer(box.service, asked.id, 'allow_once');
    await settled(task.id, 'completed');
    return box.hub.getTask(box.hub.task(task.id).requester, task.id);
  };
  // A token where an answer longer than 16 KB begins: the part that would go out does not show it.
  const long = await run('ghp_' + 'a1'.repeat(20) + ' ' + 'x'.repeat(20000));
  assert.deepEqual([long.state, long.result.resultWithheld, JSON.stringify(long).includes('ghp_')], ['completed', true, false]);
  // A path of this computer on a drive no other rule knows, and a share.
  for (const text of ['I wrote the log to D:\\work\\private\\build.log', 'It is on \\\\nas\\backup\\keys.txt', 'See /var/lib/private/state.json'])
    assert.equal((await run(text)).result.resultWithheld, true, text);
  assert.equal((await run('Added the line "hello" to README.md, see https://example.com/docs.')).result.answer, 'Added the line "hello" to README.md, see https://example.com/docs.');
  // The owner's note, where they settle a task, goes through the same check before the connector sees it.
  factory.open = true;
  const task = send(), asked = await question(task.id), requester = box.hub.task(task.id).requester;
  await answer(box.service, asked.id, 'allow_once');
  await until(() => box.service.store.list('job', {}).some(job => job.agentId === meshAgent(box, asked.meshAttemptId)?.id), 'the turn');
  await box.restart({ lost: true });
  await box.service.call('mesh.resolve', { taskId: task.id, outcome: 'completed', note: 'Done; the key was sk-proj-abcdefghij1234567890' }, local);
  const seen = box.hub.getTask(requester, task.id), inbox = box.hub.inbox(requester, {});
  assert.deepEqual([seen.state, seen.noteWithheld, JSON.stringify([seen, inbox]).includes('sk-proj')], ['completed', true, false]);
  assert.match(box.hub.ownerTask(task.id).ownerNote, /sk-proj/, 'the owner keeps what they wrote');
});

// A Mesh agent runs with the fixed limits, not with what providers.configure changed while the runtime runs: each
// limit on its own.
test('a Mesh agent has a place among the sessions where the changed maxSessions has none left', async t => {
  const { box, factory, instances, send, question, settled, turns, project } = await fixture(t);
  await box.service.call('providers.configure', { provider: 'codex', settings: { maxSessions: 1 } }, local);
  factory.open = true;
  // The owner's own Codex session takes the one place the changed setting allows.
  await box.service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: 'My own', waitMs: 0 }, local);
  await until(() => turns().length === 1, 'the owner\'s turn');
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => turns().length === 2, 'the Mesh turn');
  instances.at(-1).turn.resolve({ status: 'completed', text: 'Done.' });
  await settled(task.id, 'completed');
});

for (const [setting, what] of [['turnTimeoutMs', 'of work'], ['turnIdleTimeoutMs', 'without progress']]) {
  test('a Mesh turn runs on past the changed ' + setting + ' (' + what + ')', async t => {
    const { box, factory, instances, send, question, settled, turns } = await fixture(t);
    await box.service.call('providers.configure', { provider: 'codex', settings: { [setting]: 1000 } }, local);
    factory.open = true;
    const task = send(), asked = await question(task.id);
    await answer(box.service, asked.id, 'allow_once');
    await until(() => turns().length === 1, 'the Mesh turn');
    await pause(1600);
    assert.equal(box.hub.task(task.id).state, 'working');
    instances.at(-1).turn.resolve({ status: 'completed', text: 'Done.' });
    await settled(task.id, 'completed');
  });
}

test('a Mesh session is not disconnected after the changed sessionIdleMs while its outcome is written', async t => {
  const { box, send, question, settled } = await fixture(t);
  await box.service.call('providers.configure', { provider: 'codex', settings: { sessionIdleMs: 100 } }, local);
  // Its turn has ended, and what it changed takes a while to be counted: the session sits idle meanwhile.
  const proposal = box.service.workspace.proposal;
  box.service.workspace.proposal = async (...args) => { await pause(600); return proposal(...args); };
  const statuses = [];
  box.service.store.on('event', event => { if (event.type === 'agent.updated') statuses.push(event.entity.status); });
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  assert.ok(!statuses.includes('disconnected'), statuses.join(' '));
  assert.equal(meshAgent(box, asked.meshAttemptId).status, 'closed');
});

test('every instance carries the format older entries refuse, and asking about a Mesh that is not there sets none up', async t => {
  const { box } = await fixture(t);
  assert.equal(box.service.store.setting('state.format').minor, STATE_MINOR);
  await box.restart();
  assert.equal(box.service.store.setting('state.format').minor, STATE_MINOR, 'and it stays so');
  // Another instance where the Mesh was only asked about.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-plain-'));
  const plain = new DevMateService({ instanceRoot: path.join(temp, 'plain'), endpoint: '' });
  t.after(async () => { await plain.close(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  await plain.ready;
  plain.mesh = createMesh({ instanceRoot: path.join(temp, 'plain'), service: plain, listen: false, gate: { gateKind: 'loopback' } });
  await plain.mesh.start();
  assert.equal((await plain.call('mesh.status', {}, local)).enabled, false);
  assert.deepEqual([(await plain.call('mesh.tasks', {}, local)).items, (await plain.call('mesh.log', {}, local)).items], [[], []]);
  // First commands that fail make no Mesh: a target in a project that is not there, and what acts on a Mesh that is.
  await assert.rejects(plain.call('mesh.target.add', { projectId: 'proj-missing', model: 'gpt-test' }, local), { code: 'not_found' });
  const unmarked = () => [plain.store.setting('state.format').minor, fs.existsSync(path.join(temp, 'plain', 'mesh.sqlite'))];
  assert.deepEqual(unmarked(), [STATE_MINOR, false], 'a target in a project that is not there');
  // A project that can be shared, and a model name that Codex would refuse.
  const root = path.join(temp, 'shared'); fs.mkdirSync(root);
  git(root, 'init', '-q'); git(root, 'config', 'user.email', 'mesh@test.invalid'); git(root, 'config', 'user.name', 'Mesh test');
  fs.writeFileSync(path.join(root, 'README.md'), '# Shared\n'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'start');
  const shared = await plain.call('project.create', { root, name: 'shared' }, local);
  await assert.rejects(plain.call('mesh.target.add', { projectId: shared.id, model: 'not a model; rm -rf' }, local), { code: 'invalid_input' });
  assert.deepEqual(unmarked(), [STATE_MINOR, false], 'a model name that Codex would refuse');
  for (const [name, args] of [['mesh.approve', { taskId: 'mtask-x' }], ['mesh.reject', { taskId: 'mtask-x' }], ['mesh.pause', {}], ['mesh.resume', {}],
    ['mesh.connector.revoke', { connectorId: 'mconn-x' }], ['mesh.resolve', { taskId: 'mtask-x', outcome: 'retry' }], ['mesh.stopped', { taskId: 'mtask-x' }]])
    await assert.rejects(plain.call(name, args, local), { code: 'mesh_not_set_up' }, name);
  assert.deepEqual(unmarked(), [STATE_MINOR, false]);
});

test('the native session of a Mesh agent stays the Mesh\'s after its project was taken out of sharing and shared again', async t => {
  const { box, send, question, settled, project, root } = await fixture(t);
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  const session = meshAgent(box, asked.meshAttemptId).nativeSessionId;
  await box.service.call('project.remove', { id: project.id }, local);
  await box.restart();
  const again = await box.service.call('project.create', { root, name: 'mesh-sandbox' }, local);
  const workflow = await box.service.call('workflow.create', { projectId: again.id, title: 'Elsewhere' }, local);
  for (const context of [local, connected]) await assert.rejects(box.service.call('agents.start', { projectId: again.id, workflowId: workflow.id, provider: 'codex', sessionId: session, prompt: 'Go on' }, context), { code: 'mesh_owned' });
});

test('an answer is checked before the first cut, also where it arrives in pieces, and the paths of a drive root or any absolute path are caught', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  const run = async () => {
    const task = send(), asked = await question(task.id);
    await answer(box.service, asked.id, 'allow_once');
    await settled(task.id, 'completed');
    return box.hub.getTask(box.hub.task(task.id).requester, task.id).result;
  };
  // Longer than the 256 KiB the coordination layer keeps of an answer: what begins it is gone before the bridge looks.
  const long = 'ghp_' + 'a1'.repeat(20) + ' ' + 'word '.repeat(60 * 1024);
  factory.answer = long;
  assert.equal((await run()).resultWithheld, true, 'given whole');
  // The same answer in pieces, with no final text: only what streamed is there.
  factory.answer = undefined;
  factory.during = instance => { for (let at = 0; at < long.length; at += 8192) instance.options.onEvent({ type: 'message', text: long.slice(at, at + 8192), delta: true }); };
  const streamed = box.service.agents.adapterFactory;
  box.service.agents.adapterFactory = options => { const made = streamed(options); const send = made.send; made.send = async input => { const result = await send(input); return input.text.startsWith('DevMate checks') ? result : { status: 'completed', native: {} }; }; return made; };
  assert.equal((await run()).resultWithheld, true, 'in pieces');
  box.service.agents.adapterFactory = streamed;
  factory.during = undefined;
  for (const text of ['It is in C:\\', 'look at D:/ first', 'kept in /srv/data/state.json', 'under /data', 'see ~/notes.txt'])
    assert.equal(sensitive(text, { accounts: [] }), true, text);
  for (const text of ['closed with </div>', 'and/or', 'https://example.com/docs/a', '1/2 of it', 'see README.md'])
    assert.equal(sensitive(text, { accounts: [] }), false, text);
});

test('the end of a turn is not the end of its process: the place is freed when the process is seen to end, here or before a restart', async t => {
  const { box, factory, send, question, settled, notified } = await fixture(t);
  // The turn ends, and its process does not confirm that it ended: the task is done, its place stays held.
  factory.closeFails = true;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  await pause(150);
  assert.deepEqual([box.hub.store.slotsInUse(), box.hub.attempt(asked.meshAttemptId).stopConfirmed, notified(task.id)], [1, false, ['completed']]);
  // It ends after all: the place is free.
  factory.closeFails = false;
  await box.service.call('agents.stop', { id: meshAgent(box, asked.meshAttemptId).id }, local);
  await until(() => box.hub.store.slotsInUse() === 0, 'the place to be freed');
  // A runtime that was killed while a turn ran wrote nothing of its process: after the restart the place stays held,
  // whatever its delivery says, until the owner says the agent no longer runs.
  factory.open = true;
  const second = send(), again = await question(second.id);
  await answer(box.service, again.id, 'allow_once');
  await until(() => box.service.store.list('job', {}).some(job => job.agentId === meshAgent(box, again.meshAttemptId)?.id), 'the turn');
  killed(box);
  await box.restart({ lost: true });
  assert.deepEqual([box.hub.task(second.id).state, box.hub.store.slotsInUse()], ['unknown', 1]);
  await box.service.call('mesh.stopped', { taskId: second.id }, local);
  assert.equal(box.hub.store.slotsInUse(), 0);
});

test('the owner\'s answer stands as the Hub has it where it cannot be written here; it is written here at a later look', async t => {
  const { box, send, question, settled, turns } = await fixture(t);
  const update = box.service.store.update.bind(box.service.store), broken = Object.assign(new Error('disk I/O error'), { code: 'ERR_SQLITE_IOERR' });
  let failing = 0;
  box.service.store.update = (kind, id, patch, ...rest) => { if (kind === 'approval' && failing > 0) { failing--; throw broken; } return update(kind, id, patch, ...rest); };
  const shown = id => box.service.store.get('approval', id).status;
  // In the workbench: the answer is the Hub's, and the caller is told so; this computer shows it at the next look.
  const task = send(), asked = await question(task.id);
  failing = 1;
  const resolved = await answer(box.service, asked.id, 'allow_once');
  assert.deepEqual([resolved.status, resolved.answer, box.hub.attempt(asked.meshAttemptId).decision], ['resolved', { optionId: 'allow_once' }, 'approved']);
  await settled(task.id, 'completed');
  await until(() => shown(asked.id) === 'resolved', 'the answer to be shown here');
  // With devmate mesh, and the write fails at the looks that follow: the question stays the bridge's until it is written.
  const second = send(), other = await question(second.id);
  failing = 3;
  await box.service.call('mesh.approve', { taskId: second.id }, local);
  await settled(second.id, 'completed');
  for (let look = 0; look < 4 && shown(other.id) !== 'resolved'; look++) box.mesh.bridge.tick();
  assert.deepEqual([failing, box.service.store.get('approval', other.id).answer, turns().length], [0, { optionId: 'allow_once' }, 2]);
  // A question whose task was canceled meanwhile: written as expired at a later look, where the first write fails.
  const third = send(), gone = await question(third.id);
  failing = 1;
  cancelOf(box)(third.id, 'c3');
  await settled(third.id, 'canceled');
  box.mesh.bridge.tick();
  await until(() => shown(gone.id) === 'expired', 'the question to be written as expired');
  assert.deepEqual([failing, box.mesh.bridge.questions.has(gone.meshAttemptId), turns().length], [0, false, 2]);
});

test('a restart ends what waits for a target that cannot run it any more, as the runtime does while it runs', async t => {
  const { box, send, question, settled, turns, notified, project } = await fixture(t);
  // The target is not enabled any more, and the runtime went before it looked again.
  const task = send(); await question(task.id);
  deaf(box);
  box.hub.setTarget({ projectId: project.id, model: 'gpt-test', description: 'Codex', gate: { enabled: false, reason: 'probe_unverified' } });
  await box.restart({ lost: true });
  await settled(task.id, 'failed');
  assert.deepEqual([box.hub.task(task.id).reason, box.hub.store.attemptsOfTask(task.id).length, pending(box, task.id), notified(task.id)], ['target_unavailable', 1, [], ['failed']]);
  // Its project was taken off the list meanwhile.
  await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  const second = send(); await question(second.id);
  deaf(box);
  await box.service.call('project.remove', { id: project.id }, local);
  await box.restart({ lost: true });
  await settled(second.id, 'failed');
  assert.deepEqual([box.hub.task(second.id).reason, box.hub.store.attemptsOfTask(second.id).length, turns(), notified(second.id), box.hub.store.slotsInUse()], ['target_unavailable', 1, [], ['failed'], 0]);
});

// A runtime whose Mesh listens on its port: a turn ended while nobody reported it, and a task was sent meanwhile.
async function endedUnreported(t) {
  const port = await freePort();
  const f = await fixture(t, { meshOptions: { listen: true, port } });
  const { box, factory, instances, send, question, turns } = f;
  factory.open = true;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await until(() => turns().length === 1, 'the turn');
  deaf(box);
  instances.at(-1).turn.resolve({ status: 'completed', text: 'Added the line.' });
  await until(() => box.service.store.list('delivery', {}).some(item => item.meshAttemptId === asked.meshAttemptId && item.status === 'delivered'), 'the turn to end');
  factory.open = false;
  return { ...f, port, task, waiting: send() };
}

test('after a restart the port opens and tasks are taken up only once what the reconcile found is written', async t => {
  const { box, port, task, waiting, question } = await endedUnreported(t);
  // While the reconcile counts the changed files, the bridge is asked to look (as another write of the reconcile
  // would): nothing is taken up, and the port is closed.
  const seen = [];
  box.beforeMesh = service => {
    const proposal = service.workspace.proposal;
    service.workspace.proposal = async (...args) => { box.mesh.bridge.kick(); await pause(150); seen.push([await reachable(port), box.mesh.bridge.hub.store.attemptsOfTask(waiting.id).length]); return proposal(...args); };
  };
  await box.restart({ lost: true });
  assert.deepEqual(seen, [[false, 0]]);
  assert.deepEqual([box.hub.task(task.id).state, (await box.mesh.status()).listening, await reachable(port)], ['completed', true, true]);
  await question(waiting.id);
});

test('a restart whose reconcile cannot write what it found opens neither the port nor the intake, says why, and is tried again', async t => {
  const { box, port, task, waiting, question, settled } = await endedUnreported(t);
  const finish = MeshHub.prototype.finish;
  t.after(() => { MeshHub.prototype.finish = finish; });
  MeshHub.prototype.finish = () => { throw Object.assign(new Error('disk I/O error'), { code: 'ERR_SQLITE_IOERR' }); };
  await box.restart({ lost: true });
  const status = await box.service.call('mesh.status', {}, local);
  assert.deepEqual([status.enabled, status.listening, status.fault?.code, await reachable(port)], [false, false, 'mesh_unavailable', false]);
  assert.match(status.fault.message, /disk I\/O error/);
  // The next command of the owner opens it, once the write goes through: a look at the status too.
  MeshHub.prototype.finish = finish;
  const again = await box.service.call('mesh.status', {}, local);
  box.hub = box.mesh.hub;
  assert.deepEqual([box.hub.task(task.id).state, again.listening, again.fault, await reachable(port)], ['completed', true, undefined, true]);
  const asked = await question(waiting.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(waiting.id, 'completed');
});

test('the probe\'s clearing up: a marker file that cannot be removed keeps nothing else from being done, a session that does not confirm its end is no target, and an error on the way leaves nothing behind', async t => {
  const { box, factory, instances, project, instanceRoot } = await fixture(t, { target: false });
  const markers = () => fs.readdirSync(instanceRoot).filter(name => name.startsWith('mesh-probe-'));
  const rmSync = fs.rmSync;
  t.after(() => { fs.rmSync = rmSync; });
  fs.rmSync = (file, ...rest) => { if (/mesh-probe-[a-f0-9]+\.txt$/.test(String(file))) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); return rmSync(file, ...rest); };
  const kept = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  fs.rmSync = rmSync;
  assert.deepEqual([kept.enabled, instances.at(-1).closed, fs.existsSync(instances.at(-1).options.cwd)], [true, true, false]);
  for (const name of markers()) fs.rmSync(path.join(instanceRoot, name));
  factory.closeFails = true;
  const unclosed = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  factory.closeFails = false;
  assert.deepEqual([unclosed.enabled, unclosed.gate.reason, markers(), fs.existsSync(instances.at(-1).options.cwd)], [false, 'probe_session_not_closed', [], false]);
  // The session cannot be made at all: the error is the caller's, and the folder made for it is gone.
  const made = box.service.agents.adapterFactory;
  t.after(() => { box.service.agents.adapterFactory = made; });
  let folder;
  box.service.agents.adapterFactory = options => { folder = options.cwd; throw new Error('the session could not be made'); };
  await assert.rejects(box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local), { message: /could not be made/ });
  assert.deepEqual([typeof folder, fs.existsSync(folder), markers()], ['string', false, []]);
  // An error that nobody expects in the judgment: the same, and the session is closed.
  box.service.agents.adapterFactory = made;
  const run = box.mesh.bridge.sandboxRun;
  t.after(() => { box.mesh.bridge.sandboxRun = run; });
  box.mesh.bridge.sandboxRun = async () => Object.defineProperty({}, 'code', { get() { throw new Error('nobody expected this'); } });
  await assert.rejects(box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local), { message: /nobody expected this/ });
  assert.deepEqual([fs.existsSync(instances.at(-1).options.cwd), instances.at(-1).closed, markers(), box.mesh.bridge.probes.size], [false, true, [], 0]);
});

test('a long token across the windows of the check, one across the cut of a streamed answer, and a path in any letters do not leave', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  const seen = async () => {
    const task = send(), asked = await question(task.id);
    await answer(box.service, asked.id, 'allow_once');
    await settled(task.id, 'completed');
    const requester = box.hub.task(task.id).requester;
    return { result: box.hub.getTask(requester, task.id).result, out: JSON.stringify([box.hub.getTask(requester, task.id), box.hub.inbox(requester, {})]) };
  };
  const filler = length => 'word '.repeat(Math.ceil(length / 5)).slice(0, length);
  // A JWT of about 2 000 characters, whole within the 16 KB that would go out, where a window of the check ends.
  const last = 'SflKxwRJSMeKKF2QT4fwpMeJf36P'.repeat(20), jwt = 'eyJ' + 'hbGciOiJIUzI1NiJ9abc'.repeat(30) + '.' + 'eyJzdWIiOiIxMjM0NTY3ODkwIn0x'.repeat(30) + '.' + last;
  factory.answer = filler(7000) + ' ' + jwt + ' ' + filler(3000);
  const whole = await seen();
  assert.deepEqual([whole.result.resultWithheld, whole.out.includes(last.slice(0, 40))], [true, false], 'given whole');
  // Streamed, with no final text: the cut of the 256 KiB the coordination layer keeps goes through the middle of it.
  factory.answer = undefined;
  factory.during = instance => { for (const piece of [filler(5000), jwt + filler(256 * 1024 - Math.floor(jwt.length / 2))]) instance.options.onEvent({ type: 'message', text: piece, delta: true }); };
  const streamed = box.service.agents.adapterFactory;
  box.service.agents.adapterFactory = options => { const made = streamed(options); const sent = made.send; made.send = async input => { const result = await sent(input); return input.text.startsWith('DevMate checks') ? result : { status: 'completed', native: {} }; }; return made; };
  const cut = await seen();
  box.service.agents.adapterFactory = streamed;
  factory.during = undefined;
  assert.deepEqual([cut.result.resultWithheld, cut.out.includes(last.slice(0, 40))], [true, false], 'in pieces');
  // An absolute path in letters other than ASCII.
  factory.answer = 'The contract is in /资料/合同.docx now.';
  const unicode = await seen();
  assert.deepEqual([unicode.result.resultWithheld, unicode.out.includes('资料')], [true, false], 'a path in other letters');
  // A run of token characters too long to be checked whole does not leave either; a long text of short words is checked.
  assert.equal(sensitive('A blob: ' + 'QUJD'.repeat(1000) + ' end.', { accounts: [] }), true);
  assert.equal(sensitive(filler(300 * 1024), { accounts: [] }), false);
});

test('a place is freed by what this computer has, not by what the Hub was told: a mapping the Hub missed holds it, and an exit not written yet is written at a later look', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  const broken = () => Object.assign(new Error('disk I/O error'), { code: 'ERR_SQLITE_IOERR' });
  // The Hub is not told that the attempt was mapped: its agent runs all the same, and the place stays held until its
  // process is seen to end.
  const advance = box.hub.advance.bind(box.hub);
  box.hub.advance = (attemptId, phase) => { if (phase === 'mapped') throw broken(); return advance(attemptId, phase); };
  factory.closeFails = true;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  await pause(150);
  assert.deepEqual([box.hub.attempt(asked.meshAttemptId).mappedAt, box.hub.store.slotsInUse()], [null, 1]);
  box.hub.advance = advance;
  factory.closeFails = false;
  await box.service.call('agents.stop', { id: meshAgent(box, asked.meshAttemptId).id }, local);
  await until(() => box.hub.store.slotsInUse() === 0, 'the place to be freed');
  // That the process ended cannot be written here at first: it is kept, and written at the first look that can.
  const record = box.mesh.bridge.record.bind(box.mesh.bridge);
  let failing = true, failed = 0;
  box.mesh.bridge.record = (attemptId, patch) => { if (patch.exitedAt && failing) { failed++; throw broken(); } return record(attemptId, patch); };
  const second = send(), again = await question(second.id);
  await answer(box.service, again.id, 'allow_once');
  await settled(second.id, 'completed');
  await until(() => failed > 0, 'the write to fail');
  box.mesh.bridge.tick();
  assert.deepEqual([failed > 1, box.hub.store.slotsInUse()], [true, 1], 'tried again, and not freed without it');
  failing = false;
  box.mesh.bridge.tick();
  assert.deepEqual([box.hub.store.slotsInUse(), typeof box.mesh.bridge.local(again.meshAttemptId).exitedAt], [0, 'string']);
});

test('an answer to an agent\'s question that cannot be written is not taken as given; the owner\'s answer about a task is shown after a restart as the Hub has it', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  const broken = () => Object.assign(new Error('disk I/O error'), { code: 'ERR_SQLITE_IOERR' });
  let got, failing = 0;
  const update = box.service.store.update.bind(box.service.store);
  box.service.store.update = (kind, ...rest) => { if (kind === failing) throw broken(); return update(kind, ...rest); };
  // What the agent asks in its turn: an answer that is not written is not given to it, and the caller is told so.
  factory.during = async instance => { got = await instance.options.onInput({ id: 'n2', kind: 'item/tool/requestUserInput', summary: 'Which file?', details: { questions: [{ id: 'q', question: 'Which file?' }] } }); };
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  let input;
  await until(() => { input = box.service.store.list('input', { status: 'pending' })[0]; return input; }, 'the agent\'s question');
  failing = 'input';
  await assert.rejects(box.service.call('input.respond', { id: input.id, response: 'README.md' }, local), { message: /disk I\/O error/ });
  failing = 0;
  await box.service.call('input.respond', { id: input.id, response: 'README.md' }, local);
  await settled(task.id, 'completed');
  assert.equal(got, 'README.md');
  factory.during = undefined;
  // The owner allows a task in the workbench (paused, so that it waits for its grant), the Hub has it, and nothing of
  // it is written here before a restart.
  const second = send(), other = await question(second.id);
  await box.service.call('mesh.pause', {}, local);
  failing = 'approval';
  assert.equal((await answer(box.service, other.id, 'allow_once')).status, 'resolved');
  await box.restart();
  assert.deepEqual([box.service.store.get('approval', other.id).status, box.service.store.get('approval', other.id).answer], ['resolved', { optionId: 'allow_once' }]);
  await box.service.call('mesh.resume', {}, local);
  await settled(second.id, 'completed');
});

test('a Mesh whose opening failed at its first step is opened again by the next look at its status, and nothing of the failed try is kept', async t => {
  const { box } = await fixture(t);
  // Its file cannot be opened (a folder stands where it is), and then can.
  const file = path.join(box.service.instanceRoot, 'mesh.sqlite');
  await box.stop();
  fs.renameSync(file, file + '.kept'); fs.mkdirSync(file);
  await box.open();
  const failed = await box.service.call('mesh.status', {}, local);
  assert.deepEqual([failed.enabled, box.mesh.bridge], [false, null]);
  assert.match(failed.fault.message, /could not be opened/);
  fs.rmdirSync(file); fs.renameSync(file + '.kept', file);
  const opened = await box.service.call('mesh.status', {}, local);
  assert.deepEqual([opened.enabled, opened.fault, opened.targets?.[0]?.id], [true, undefined, 'codex@pc']);
  await box.service.call('mesh.pause', {}, local);
});

test('the control port takes only the mark of a probe that runs now, and what the bridge keeps of an agent ends with its process', async t => {
  const { box, factory, send, question, settled, turns } = await fixture(t);
  box.mesh.probed('0123456789abcdef01');
  assert.equal(box.mesh.bridge.probes.size, 0, 'a mark of no probe is not taken');
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  // One that is canceled while its turn runs, and so was told to stop.
  factory.open = true;
  const second = send(), again = await question(second.id);
  await answer(box.service, again.id, 'allow_once');
  await until(() => turns().length === 2, 'the turn');
  cancelOf(box)(second.id, 'c');
  await settled(second.id, 'canceled');
  await until(() => box.mesh.bridge.launched.size === 0 && box.mesh.bridge.interrupted.size === 0, 'what the bridge keeps of the two to be let go');
});

test('a label and its value with a long run of white space between them, whole or across the cut of a streamed answer, and a path that begins with a symbol or a mark do not leave', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  const seen = async () => {
    const task = send(), asked = await question(task.id);
    await answer(box.service, asked.id, 'allow_once');
    await settled(task.id, 'completed');
    const requester = box.hub.task(task.id).requester;
    return { result: box.hub.getTask(requester, task.id).result, out: JSON.stringify([box.hub.getTask(requester, task.id), box.hub.inbox(requester, {})]) };
  };
  const filler = length => 'word '.repeat(Math.ceil(length / 5)).slice(0, length), value = 'correcthorsebatterystaple';
  // About 12 000 characters, whole within the 16 KB that would go out: the label in one window of the check, the
  // value in the next.
  factory.answer = filler(2000) + ' DB_PASSWORD =' + ' '.repeat(9000) + value + ' ' + filler(1000);
  const whole = await seen();
  assert.deepEqual([whole.result.resultWithheld, whole.out.includes(value)], [true, false], 'given whole');
  // Streamed, with no final text: the 256 KiB the coordination layer keeps begin just before the end of the label, and
  // 3 000 spaces come before the value.
  factory.answer = undefined;
  const head = filler(5000) + ' DB_PASSWORD=';
  factory.during = instance => { for (const piece of [head, (' '.repeat(3000) + value + ' ' + filler(256 * 1024)).slice(0, 256 * 1024 - 3)]) instance.options.onEvent({ type: 'message', text: piece, delta: true }); };
  const streamed = box.service.agents.adapterFactory;
  box.service.agents.adapterFactory = options => { const made = streamed(options); const sent = made.send; made.send = async input => { const result = await sent(input); return input.text.startsWith('DevMate checks') ? result : { status: 'completed', native: {} }; }; return made; };
  const cut = await seen();
  box.service.agents.adapterFactory = streamed;
  factory.during = undefined;
  assert.deepEqual([cut.result.resultWithheld, cut.out.includes(value)], [true, false], 'in pieces');
  // A path whose first part begins with an emoji.
  factory.answer = 'The plan is in /😀notes/plan.md now.';
  const emoji = await seen();
  assert.deepEqual([emoji.result.resultWithheld, emoji.out.includes('notes/plan')], [true, false], 'a path that begins with an emoji');
  // What code is full of is no path: a slash before a symbol of ASCII. An answer about a component leaves.
  factory.answer = 'Added <View /> to App.jsx, a <br /> to the footer, and the check /^a/ with a /= b.';
  const code = await seen();
  assert.deepEqual([code.result.resultWithheld, code.result.answer], [undefined, factory.answer], 'code');
  for (const text of ['<br />', '<View />', 'x.match(/^a/)', 'a /= b']) assert.equal(sensitive(text, { accounts: [] }), false, text);
  assert.equal(sensitive('/😀notes', { accounts: [] }), true);
  // The same, of the check itself: a long option and its value, a path that begins with a combining mark; and a long
  // text with long runs of white space and nothing in it.
  assert.equal(sensitive('run it with --password' + ' '.repeat(9000) + 'hunter2hunter2', { accounts: [] }), true);
  assert.equal(sensitive('see /\u0301x/y', { accounts: [] }), true);
  assert.equal(sensitive((filler(3000) + ' '.repeat(5000) + '\n\n\n').repeat(40), { accounts: [] }), false);
});