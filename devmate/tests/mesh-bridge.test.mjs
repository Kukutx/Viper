import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeLogin, sensitive } from '../runtime/mesh/bridge.mjs';
import { codexLogin } from '../runtime/agents/codex.mjs';
import { LIMITS } from '../runtime/mesh/core.mjs';
import { answer, connected, fixture, killed, local, until } from './mesh-fixture.mjs';


test('a Mesh task is asked about at this computer, runs once it is allowed, and its checked result reaches the connector\'s inbox', async t => {
  const { box, instances, send, question, settled, turns, temp, instanceRoot } = await fixture(t);
  const task = send();
  const asked = await question(task.id);
  // What the owner is shown: who sent it, which target, the whole task as the agent will be given it.
  assert.deepEqual(asked.options.map(option => option.optionId), ['allow_once', 'deny']);
  assert.match(asked.summary, /^The DevMate Mesh connector "Muse" asks codex@pc to run a task in the project "mesh-sandbox": "Add a line"$/);
  assert.match(asked.details.task, /^A task from the DevMate Mesh connector "Muse" \(mconn-[^)]+\), Mesh task mtask-\S+: "Add a line"\n\nAdd the line "hello" to README\.md\.$/);
  // (The stand-in did not read the probe's file at the gate, which does not show that a session cannot: the risk is
  // said. tests/mesh-codex-spawn.test.mjs has the other case.)
  assert.match(asked.details.note, /may be able to read the files in your user folder/);
  assert.equal(box.hub.task(task.id).state, 'awaiting-approval');
  // Nothing was started for it, and no copy of the project made: that comes after the grant.
  assert.deepEqual([turns(), fs.existsSync(instanceRoot + '-copies') && fs.readdirSync(instanceRoot + '-copies').length], [[], false]);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  // The agent was given exactly what the owner was shown, in a session of the fixed configuration.
  assert.deepEqual(turns(), [asked.details.task]);
  const agent = instances.find(instance => instance.sent.includes(asked.details.task));
  assert.deepEqual([agent.options.mcpServers, agent.options.exactEnvironment, agent.options.strictIsolation, agent.options.inheritApiKeys], [[], true, true, false]);
  assert.equal(agent.options.env.DEVMATE_CLIENT_COMMAND, '1');
  assert.ok(Object.keys(agent.options.env).every(name => ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'HOME', 'SYSTEMDRIVE', 'WINDIR', 'USERNAME', 'USERDOMAIN', 'LOGONSERVER', 'NODE_V8_COVERAGE', 'DEVMATE_CLIENT_COMMAND'].includes(name.toUpperCase())), Object.keys(agent.options.env).join());
  assert.ok(path.relative(temp, agent.options.cwd).startsWith('instance-copies'), 'it works in a copy of the project: ' + agent.options.cwd);
  const inbox = box.hub.inbox(box.hub.task(task.id).requester, {});
  assert.deepEqual(inbox.items.map(item => [item.event, item.state, item.result?.answer, item.result?.changedFiles]), [['completed', 'completed', 'Added the line.', 0]]);
  box.hub.ack(box.hub.task(task.id).requester, { upTo: inbox.items[0].seq });
  assert.deepEqual(box.hub.inbox(box.hub.task(task.id).requester, {}).items, []);
  // Its attempt is over: its session was stopped, its place is free, and the question shows the answer.
  await until(() => box.hub.store.slotsInUse() === 0 && agent.closed, 'the attempt to end');
  assert.equal(box.service.store.get('approval', asked.id).status, 'resolved');
});

test('devmate mesh approve and the question in the workbench are one decision of the Hub, and refusing ends the task', async t => {
  const { box, send, question, settled, turns } = await fixture(t);
  const first = send(), asked = await question(first.id);
  await box.service.call('mesh.approve', { taskId: first.id }, local);
  await settled(first.id, 'completed');
  // The question that showed it is answered with it, as what was decided.
  await until(() => box.service.store.get('approval', asked.id).status === 'resolved', 'the question to show the decision');
  assert.equal(box.service.store.get('approval', asked.id).answer.optionId, 'allow_once');
  const second = send(), refused = await question(second.id);
  await answer(box.service, refused.id, 'deny');
  assert.equal(box.hub.task(second.id).state, 'rejected');
  assert.equal(box.hub.attempt(refused.meshAttemptId).decision, 'rejected');
  const third = send(), again = await question(third.id);
  await box.service.call('mesh.reject', { taskId: third.id, reason: 'not today' }, local);
  await until(() => box.service.store.get('approval', again.id).status === 'resolved', 'the question to show the refusal');
  assert.equal(box.service.store.get('approval', again.id).answer.optionId, 'deny');
  assert.equal(turns().length, 1);
  // What the owner wrote stays theirs; the connector is told that the owner refused. One decision, one line in the audit.
  assert.deepEqual([box.hub.task(third.id).reason, box.hub.attempt(again.meshAttemptId).reason], ['owner', 'not today']);
  const lines = box.hub.audit({ latest: true, limit: 200 }).items;
  assert.deepEqual([asked.meshAttemptId, refused.meshAttemptId, again.meshAttemptId].map(attempt => lines.filter(line => ['approve', 'reject'].includes(line.operation) && line.object === attempt).length), [1, 1, 1]);
});

test('delegation allow, an agent\'s later tasks and full access do not answer a Mesh task; delegation off refuses it when it is taken up', async t => {
  const { box, send, question, settled, turns } = await fixture(t);
  await box.service.call('delegation.update', { mode: 'allow' }, local);
  await box.service.call('access.update', { profile: 'full' }, local);
  const task = send(), asked = await question(task.id);
  assert.deepEqual(asked.options.map(option => option.optionId), ['allow_once', 'deny'], 'there is no answer that covers later tasks');
  // Not answered by choosing full access or allow, and not by a connected client in either profile.
  box.service.agents.grantWaiting();
  box.service.agents.allowWaiting();
  assert.equal(box.service.store.get('approval', asked.id).status, 'pending');
  await assert.rejects(answer(box.service, asked.id, 'allow_once', connected), { code: 'forbidden' });
  await assert.rejects(box.service.call('operations.call', { operation: 'approval.resolve', input: { id: asked.id, optionId: 'allow_once' } }, connected), { code: 'forbidden' });
  await assert.rejects(box.service.call('approval.cancel', { id: asked.id }, connected), { code: 'forbidden' });
  assert.deepEqual(turns(), []);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  // Off: what is taken up is refused at once, and the owner is not asked.
  await box.service.call('delegation.update', { mode: 'off' }, local);
  const refused = send();
  await settled(refused.id, 'rejected');
  assert.equal(box.hub.task(refused.id).reason, 'delegation_off');
  assert.equal(box.service.store.list('approval', { status: 'pending' }).length, 0);
});

test('in the turn of a Mesh task, a permission the agent asks for is refused at once, not put to anyone, and only the owner at this computer answers its questions', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  await box.service.call('access.update', { profile: 'full' }, local);
  const asks = [];
  factory.during = async instance => {
    asks.push(await instance.options.onApproval({ id: 'n1', kind: 'item/commandExecution/requestApproval', summary: 'Run: npm test', options: [{ optionId: 'accept', name: 'Allow once' }, { optionId: 'decline', name: 'Deny' }], details: {} }));
    asks.push(await instance.options.onApproval({ id: 'n3', kind: 'item/permissions/requestApproval', summary: 'Grant additional permissions', options: [{ optionId: 'allow', name: 'Allow requested permissions this turn' }, { optionId: 'deny', name: 'Deny' }], details: {} }));
    asks.push(await instance.options.onInput({ id: 'n2', kind: 'item/tool/requestUserInput', summary: 'Which file?', details: { questions: [{ id: 'q', question: 'Which file?' }] } }));
  };
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  // Neither full access nor the owner grants them: they are refused, and kept on record as that.
  let question2;
  await until(() => { question2 = box.service.store.list('input', { status: 'pending' })[0]; return question2; }, 'the agent\'s question');
  await assert.rejects(box.service.call('input.respond', { id: question2.id, response: 'README.md' }, connected), { code: 'forbidden' });
  await box.service.call('input.respond', { id: question2.id, response: 'README.md' }, local);
  await settled(task.id, 'completed');
  assert.deepEqual(asks.map(item => item?.optionId ?? item), ['decline', 'deny', 'README.md']);
  const permissions = box.service.store.list('approval', {}).filter(item => item.kind.endsWith('/requestApproval'));
  assert.deepEqual(permissions.map(item => [item.status, item.answer?.optionId, item.automatic]), [['resolved', 'decline', true], ['resolved', 'deny', true]]);
});

test('an agent of a Mesh task is the bridge\'s alone: resume, send, steer, start and message.send say mesh_owned; the owner still stops it', async t => {
  const { box, factory, send, question, project } = await fixture(t);
  factory.open = true;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  let agent;
  await until(() => { agent = box.service.store.list('agent', {}).find(item => item.meshAttemptId); return agent && box.service.store.list('job', {}).some(job => job.agentId === agent.id); }, 'the turn to begin');
  for (const context of [local, connected]) {
    await assert.rejects(box.service.call('agents.resume', { id: agent.id }, context), { code: 'mesh_owned' });
    await assert.rejects(box.service.call('agents.send', { id: agent.id, body: 'more' }, context), { code: 'mesh_owned' });
    await assert.rejects(box.service.call('agents.steer', { id: agent.id, body: 'more' }, context), { code: 'mesh_owned' });
    await assert.rejects(box.service.call('agents.start', { projectId: project.id, workflowId: agent.workflowId, provider: 'codex' }, context), { code: 'mesh_owned' });
    await assert.rejects(box.service.call('message.send', { projectId: project.id, workflowId: agent.workflowId, recipientIds: [agent.id], body: 'more' }, context), { code: 'mesh_owned' });
    await assert.rejects(box.service.call('agents.delegate', { agentId: agent.id, prompt: 'more', waitMs: 0 }, context), { code: 'mesh_owned' });
  }
  // The owner cancels its turn at this computer: the task ends as canceled here, and its session ends with it.
  await box.service.call('agents.cancel', { id: agent.id }, local);
  await until(() => box.hub.task(task.id).state === 'canceled', 'the task to end');
  assert.equal(box.hub.task(task.id).reason, 'stopped_locally');
  // The owner stops another in its turn: how far it got is not known, it was seen to stop, and its place is free.
  const next = send(), again = await question(next.id);
  await answer(box.service, again.id, 'allow_once');
  let second;
  await until(() => { second = box.service.store.list('agent', {}).find(item => item.meshAttemptId === again.meshAttemptId); return second && box.service.store.list('job', {}).some(job => job.agentId === second.id); }, 'the second turn to begin');
  await box.service.call('agents.stop', { id: second.id }, local);
  await until(() => box.hub.task(next.id).state === 'unknown' && box.hub.store.slotsInUse() === 0, 'the task to end');
  assert.equal(box.hub.attempt(again.meshAttemptId).stopConfirmed, true);
});

test('approving and canceling at the same moment: whichever comes first, nothing starts and the task has one end', async t => {
  const { box, send, question, settled, turns } = await fixture(t);
  for (const first of ['approve', 'cancel', 'approve', 'cancel']) {
    const task = send(), asked = await question(task.id), requester = box.hub.task(task.id).requester;
    const approve = () => answer(box.service, asked.id, 'allow_once').then(() => 'approved', error => error.code);
    const cancel = () => box.hub.cancelTask(requester, { taskId: task.id, idempotencyKey: 'race-' + task.id }).state;
    // Both before the bridge looks again: the approval is written and the cancel follows it at once, or the other way.
    const answers = first === 'approve' ? [await approve(), cancel()] : [cancel(), await approve()];
    await settled(task.id, 'canceled');
    box.mesh.bridge.tick();
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual([box.hub.task(task.id).state, turns(), box.hub.store.slotsInUse()], ['canceled', [], 0], first + ' first: ' + JSON.stringify(answers));
    assert.ok(box.hub.store.attemptsOfTask(task.id).every(attempt => attempt.phase === 'ended' && !attempt.grantedAt));
  }
});

test('a cancel request ends the task at whatever step it arrives, with one outcome; a deadline fails it', async t => {
  const { box, factory, instances, clock, send, question, settled, turns } = await fixture(t);
  const cancel = (taskId, key) => box.hub.cancelTask(box.hub.task(taskId).requester, { taskId, idempotencyKey: key });
  // While the owner is asked: the question is taken back, and answering it afterwards starts nothing.
  const asked = send(), first = await question(asked.id);
  cancel(asked.id, 'c1');
  await until(() => box.service.store.get('approval', first.id).status === 'expired', 'the question to be taken back');
  await assert.rejects(answer(box.service, first.id, 'allow_once'), { code: 'request_expired' });
  await assert.rejects(box.service.call('mesh.approve', { taskId: asked.id }, local), { code: 'not_awaiting_approval' });
  assert.equal(box.hub.task(asked.id).state, 'canceled');
  // Allowed, and canceled just as the grant is given: the copy is never made and nothing starts.
  const early = send(), second = await question(early.id);
  const isolate = box.service.workspace.isolate, launch = box.mesh.bridge.launch.bind(box.mesh.bridge);
  box.service.workspace.isolate = async () => { throw new Error('no copy may be made'); };
  box.mesh.bridge.launch = attempt => { cancel(early.id, 'c2'); return launch(attempt); };
  await answer(box.service, second.id, 'allow_once');
  await settled(early.id, 'canceled');
  box.mesh.bridge.launch = launch; box.service.workspace.isolate = isolate;
  assert.deepEqual([box.hub.attempt(second.meshAttemptId).outcome, box.hub.store.slotsInUse(), turns()], ['revoked', 0, []]);
  // Canceled while the copy is being made: the agent is not started, and the copy is removed again.
  const copying = send(), during = await question(copying.id);
  let made;
  box.service.workspace.isolate = async (...args) => { made = await isolate(...args); cancel(copying.id, 'c2b'); return made; };
  await answer(box.service, during.id, 'allow_once');
  await settled(copying.id, 'canceled');
  box.service.workspace.isolate = isolate;
  await until(() => made && !fs.existsSync(made.root), 'the copy to be removed');
  assert.deepEqual([box.hub.attempt(during.meshAttemptId).outcome, box.mesh.bridge.local(during.meshAttemptId).agentId, turns()], ['revoked', undefined, []]);
  // Queued, while the session is still being started: taken back by its delivery.
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const queued = send(), third = await question(queued.id);
  box.service.agents.adapterFactory = options => { const instance = factory(options), start = instance.start; instance.start = async () => { await slow; return start(); }; return instance; };
  await answer(box.service, third.id, 'allow_once');
  await until(() => box.mesh.bridge.local(third.meshAttemptId)?.deliveryId, 'the task to be queued');
  cancel(queued.id, 'c3');
  await settled(queued.id, 'canceled');
  release();
  box.service.agents.adapterFactory = factory;
  assert.deepEqual([box.hub.attempt(third.meshAttemptId).outcome, turns()], ['revoked', []]);
  // In its turn: told to stop, and canceled once it confirmed.
  factory.open = true;
  const running = send(), fourth = await question(running.id);
  await answer(box.service, fourth.id, 'allow_once');
  await until(() => turns().length === 1, 'the turn to begin');
  cancel(running.id, 'c4');
  await settled(running.id, 'canceled');
  assert.equal(box.hub.attempt(fourth.meshAttemptId).outcome, 'canceled');
  // A turn that does not confirm within ten minutes: unknown, and its place stays held until it is seen to stop.
  factory.ignoreCancel = true;
  const stuck = send(), fifth = await question(stuck.id);
  await answer(box.service, fifth.id, 'allow_once');
  await until(() => turns().length === 2, 'the turn to begin');
  cancel(stuck.id, 'c5');
  await until(() => box.mesh.bridge.interrupted.has(fifth.meshAttemptId), 'the stop to be sent');
  clock.now += LIMITS.cancelConfirmMs + 1000;
  box.mesh.bridge.tick();
  await settled(stuck.id, 'unknown');
  assert.equal(box.hub.store.slotsInUse(), 1);
  // It ends after all: kept in the audit, the place is free, and the task stays unknown for the owner.
  instances.at(-1).turn.resolve({ status: 'interrupted', text: '' });
  await until(() => box.hub.store.slotsInUse() === 0, 'the place to be freed');
  assert.equal(box.hub.task(stuck.id).state, 'unknown');
  // A deadline that passes while the task runs stops it, and the task fails with that reason.
  factory.ignoreCancel = false;
  const due = send({ deadline: new Date(clock.now + 60000).toISOString() }), sixth = await question(due.id);
  await answer(box.service, sixth.id, 'allow_once');
  await until(() => turns().length === 3, 'the turn to begin');
  clock.now += 61000;
  box.mesh.bridge.tick();
  await settled(due.id, 'failed');
  assert.equal(box.hub.task(due.id).reason, 'deadline');
});

test('a restart takes back what never started, asks again what waited, and never starts an attempt twice', async t => {
  const { box, factory, send, question, settled, turns } = await fixture(t);
  // Waiting for the owner across a restart: asked again, of the same attempt.
  const waiting = send(), asked = await question(waiting.id);
  await box.restart();
  const again = await question(waiting.id);
  assert.notEqual(again.id, asked.id);
  assert.equal(again.meshAttemptId, asked.meshAttemptId);
  assert.equal(box.service.store.get('approval', asked.id).status, 'expired');
  await answer(box.service, again.id, 'allow_once');
  await settled(waiting.id, 'completed');
  // The question and what this computer kept of the attempt both gone: rebuilt from the Hub, by the attempt.
  const lost = send(), lostQuestion = await question(lost.id);
  box.service.store.remove('mesh-attempt', box.mesh.bridge.local(lostQuestion.meshAttemptId).id);
  box.service.store.remove('approval', lostQuestion.id);
  await box.restart();
  const rebuilt = await question(lost.id);
  assert.equal(rebuilt.meshAttemptId, lostQuestion.meshAttemptId);
  await box.service.call('mesh.reject', { taskId: lost.id }, local);
  // Approved before the restart and not granted: the decision stands, and it runs.
  box.mesh.bridge.stopIntake();
  const approvedTask = send(), approvedAttempt = box.hub.claim(approvedTask.id);
  box.hub.decide(approvedAttempt.id, 'approved', 'owner');
  await box.restart();
  await settled(approvedTask.id, 'completed');
  assert.equal(turns().length, 2);
  // Granted, and the runtime gone before the mark was written: nothing started, so it is taken back and asked anew.
  box.mesh.bridge.stopIntake();
  const granted = send(), grantedAttempt = box.hub.claim(granted.id);
  box.hub.decide(grantedAttempt.id, 'approved', 'owner');
  assert.equal(box.hub.grant(grantedAttempt.id, { delegation: 'ask' }).granted, true);
  await box.restart();
  assert.deepEqual([box.hub.attempt(grantedAttempt.id).outcome, box.hub.store.slotsInUse()], ['revoked', 0]);
  const asked2 = await question(granted.id);
  assert.notEqual(asked2.meshAttemptId, grantedAttempt.id);
  await box.service.call('mesh.reject', { taskId: granted.id }, local);
  // The mark written and no agent: it may have started half, so its outcome is unknown and its place stays held.
  box.mesh.bridge.stopIntake();
  const half = send(), halfAttempt = box.hub.claim(half.id);
  box.hub.decide(halfAttempt.id, 'approved', 'owner');
  box.hub.grant(halfAttempt.id, { delegation: 'ask' });
  box.mesh.bridge.record(halfAttempt.id, { taskId: half.id, startMarker: new Date().toISOString() });
  await box.restart();
  assert.deepEqual([box.hub.task(half.id).state, box.hub.store.slotsInUse()], ['unknown', 1]);
  await box.service.call('mesh.resolve', { taskId: half.id, outcome: 'failed' }, local);
  assert.equal(box.hub.store.slotsInUse(), 1, 'settled, and the place is held until the owner says the agent stopped');
  await box.service.call('mesh.stopped', { taskId: half.id }, local);
  assert.equal(box.hub.store.slotsInUse(), 0);
  // Mapped, its task still queued when the runtime stopped: it never ran, it is taken back, and the next attempt is a new one.
  let release;
  box.service.agents.adapterFactory = options => { const instance = factory(options); instance.start = () => new Promise(resolve => { release = resolve; }); return instance; };
  const queued = send(), third = await question(queued.id);
  await answer(box.service, third.id, 'allow_once');
  await until(() => box.mesh.bridge.local(third.meshAttemptId)?.deliveryId, 'the task to be queued');
  await box.restart();
  assert.deepEqual([box.hub.attempt(third.meshAttemptId).outcome, turns().length], ['revoked', 2]);
  const fourth = await question(queued.id);
  assert.notEqual(fourth.meshAttemptId, third.meshAttemptId);
  await box.service.call('mesh.reject', { taskId: queued.id }, local);
  void release;
  // Its turn running when the runtime was killed, before it could report: the outcome is unknown, nothing is started again.
  factory.open = true;
  const running = send(), fifth = await question(running.id);
  await answer(box.service, fifth.id, 'allow_once');
  await until(() => turns().length === 3, 'the turn to begin');
  killed(box);
  await box.restart({ lost: true });
  assert.deepEqual([box.hub.task(running.id).state, box.hub.attempt(fifth.meshAttemptId).stopConfirmed, box.hub.store.slotsInUse()], ['unknown', false, 1]);
  box.mesh.bridge.tick();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(turns().length, 3, 'nothing was started a second time');
  // A delivery the record names and that is not there: unknown as well.
  await box.service.call('mesh.resolve', { taskId: running.id, outcome: 'failed' }, local);
  await box.service.call('mesh.stopped', { taskId: running.id }, local);
  box.mesh.bridge.stopIntake();
  const missing = send(), missingAttempt = box.hub.claim(missing.id);
  box.hub.decide(missingAttempt.id, 'approved', 'owner');
  box.hub.grant(missingAttempt.id, { delegation: 'ask' });
  box.mesh.bridge.record(missingAttempt.id, { taskId: missing.id, startMarker: new Date().toISOString(), agentId: 'agent-gone', deliveryId: 'delivery-gone' });
  await box.restart();
  assert.deepEqual([box.hub.task(missing.id).state, box.hub.attempt(missingAttempt.id).reason], ['unknown', 'delivery_missing']);
});

test('a session whose isolation cannot be confirmed fails the attempt before its first turn', async t => {
  const { box, factory, send, question, settled, turns } = await fixture(t);
  factory.failing = Object.assign(new Error('It could not be confirmed which MCP servers this Codex session reaches.'), { code: 'isolation_unverified' });
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'failed');
  assert.deepEqual([box.hub.task(task.id).reason, turns(), box.hub.store.slotsInUse()], ['isolation_unverified', [], 0]);
});

test('a result that carries a credential or a path of this computer is not sent; the task is not failed for it', async t => {
  const { box, factory, send, question, settled, instanceRoot } = await fixture(t);
  factory.answer = 'Done. The key was sk-proj-abcdefghijklmnop1234 in ' + instanceRoot;
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  const result = box.hub.getTask(box.hub.task(task.id).requester, task.id).result;
  assert.equal(result.resultWithheld, true);
  assert.equal(JSON.stringify(result).includes('sk-proj'), false);
  // The check itself: what DevMate's redaction and report take out, keys, tokens, and the names of this computer.
  for (const text of ['-----BEGIN OPENSSH PRIVATE KEY-----', 'ghp_abcdefgh12345678', 'xoxb-1234567', 'AKIAABCDEFGHIJKLMNOP', 'token=abcdef123456', path.join(os.homedir(), 'notes.txt'), 'see ' + os.hostname()])
    assert.equal(sensitive(text, { accounts: [] }), true, text);
  assert.equal(sensitive('Added the line "hello" to README.md and ran the tests.'), false);
});

// Codex as the ChatGPT extension of an editor brings it: a folder of its own for each version of the extension, the one
// before taken away by an update.
test('a target whose Codex comes with an editor\'s extension: updated to another Codex its gate runs again by itself and it stays the same target; a gate that fails then is said by the doctor; to the same Codex it stays', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-extension-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const extensions = path.join(temp, '.vscode', 'extensions'), name = path.basename(process.execPath), said = path.join(temp, 'codex-version.txt');
  // A version of the extension: its bin a link to this Node's folder, which runs as its Codex (--version says what said holds).
  const folder = version => path.join(extensions, 'openai.chatgpt-' + version + '-win32-x64');
  const install = version => { fs.mkdirSync(folder(version), { recursive: true }); fs.symlinkSync(path.dirname(process.execPath), path.join(folder(version), 'bin'), process.platform === 'win32' ? 'junction' : 'dir'); return path.join(folder(version), 'bin', name); };
  fs.writeFileSync(said, '0.130.0');
  const configured = install('26.1120.50957');
  const command = { file: configured, args: ['-e', 'console.log("codex-cli " + require("fs").readFileSync(' + JSON.stringify(said) + ', "utf8"))', '--'] };
  // (codexInfo: the gate's own, which runs codex --version.)
  const { box, project, factory } = await fixture(t, { target: false, config: { providers: { codex: { command } } }, meshOptions: { gate: { codexInfo: undefined } } });
  const add = () => box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  const first = await add();
  assert.deepEqual([first.enabled, first.gate.codex.version, first.gate.codex.path[0]], [true, '0.130.0', configured]);
  // The extension is updated, to another Codex, and the folder of the version before is taken away: as the runtime
  // starts, the gate is run again (it asks no model), and the target is enabled again with the Codex it checked, as the
  // same target.
  const updated = install('26.1201.1'); fs.rmSync(folder('26.1120.50957'), { recursive: true, force: true }); fs.writeFileSync(said, '0.131.0');
  await box.restart();
  await until(() => box.hub.target('codex@pc').gate.codex?.version === '0.131.0', 'the gate to run again');
  const again = box.hub.target('codex@pc');
  assert.deepEqual([again.enabled, again.gate.codex.path[0], again.version, again.gate.recheck.why, box.hub.rechecking('codex@pc')], [true, updated, first.version, 'codex_changed', null]);
  // Updated to another Codex whose gate does not pass: not enabled, and the doctor says why and how.
  const broken = install('26.1210.1'); fs.rmSync(folder('26.1201.1'), { recursive: true, force: true }); fs.writeFileSync(said, '0.132.0');
  factory.probe = { run: false };
  await box.restart();
  await until(() => !box.hub.target('codex@pc').enabled, 'the gate to fail');
  assert.deepEqual([box.hub.target('codex@pc').gate.reason, box.hub.target('codex@pc').gate.recheck.why], ['probe_unverified', 'codex_changed']);
  const line = (await box.service.call('runtime.doctor', {}, local)).checks.find(item => item.id === 'mesh.target');
  assert.equal(line?.status, 'warn');
  assert.equal(line.detail, 'The Mesh target codex@pc is not enabled: its gate was run again by itself (codex_changed) and did not pass (probe_unverified).');
  assert.equal(line.fix, 'Register it again once that is fixed: devmate mesh target add --project ' + project.id + ' --model gpt-test.');
  factory.probe = undefined;
  const registered = await add();
  assert.deepEqual([registered.enabled, registered.gate.codex.version, registered.gate.codex.path[0]], [true, '0.132.0', broken]);
  // Updated again, with the same Codex: nothing to run again.
  install('26.1215.3'); fs.rmSync(folder('26.1210.1'), { recursive: true, force: true });
  await box.restart();
  assert.equal(box.hub.target('codex@pc').enabled, true);
  assert.equal((await box.service.call('runtime.doctor', {}, local)).checks.find(item => item.id === 'mesh.target'), undefined);
});
test('a gate whose Codex or Claude Code cannot be started says that, and not that it is not signed in', async t => {
  const missing = provider => path.join(os.tmpdir(), 'devmate-no-such-folder', provider + '.exe');
  const { box, project } = await fixture(t, { target: false, config: { providers: { codex: { command: { file: missing('codex') } }, claude: { command: { file: missing('claude') } } } } });
  box.mesh.bridge.login = codexLogin; box.mesh.bridge.claudeStatus = claudeLogin;
  const codex = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  assert.deepEqual([codex.enabled, codex.gate.reason, codex.gate.login], [false, 'codex_not_started', 'not_checked']);
  assert.match(codex.gate.fix, /^Codex could not be started: codex is not at .+config\.json.+devmate mesh target add\.$/);
  const claude = await box.service.call('mesh.target.add', { projectId: project.id, provider: 'claude', model: 'sonnet' }, local);
  assert.deepEqual([claude.enabled, claude.gate.reason, claude.gate.login], [false, 'claude_not_started', 'not_checked']);
  assert.match(claude.gate.fix, /^Claude Code could not be started: claude is not at .+devmate mesh target add --provider claude\.$/);
  // The doctor: not there where it is configured, which is not something to reinstall.
  const doctor = await box.service.call('runtime.doctor', {}, local), agent = doctor.checks.find(item => item.id === 'agent.codex');
  assert.equal(agent.status, 'warn'); assert.match(agent.detail, /^codex is not at /); assert.match(agent.fix, /^Point providers\.codex\.command\.file at where codex is now/);
});

test('the target gate: no subscription login, no target; and a connected client reaches none of the owner\'s Mesh operations', async t => {
  const { box, factory, project } = await fixture(t, { login: async () => ({ method: 'api-key' }), target: false });
  const target = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  assert.deepEqual([target.enabled, target.gate.login, target.gate.reason], [false, 'api-key', 'subscription_login_unusable']);
  box.mesh.bridge.login = async () => ({ method: 'chatgpt' });
  const enabled = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  // (The stand-in ran the probe's command and reached neither the control port nor the marker file.)
  const { network, ...probe } = enabled.gate.probe;
  assert.deepEqual([enabled.enabled, enabled.gate.session, probe, enabled.gate.credentialsReachable], [true, 'ok', { executed: true, exitCode: 0, controlPort: 'not_reached', markerFile: 'not_read' }, null]);
  assert.match(network, /^error (System\.Net\.Sockets\.SocketException 10013|curl-7): /, 'the connection was refused where the network is');
  // The model answered, and nothing shows that the command ran: no target.
  factory.probe = { run: false };
  const unverified = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  assert.deepEqual([unverified.enabled, unverified.gate.reason], [false, 'probe_unverified']);
  for (const name of ['mesh.status', 'mesh.connector.add', 'mesh.approve', 'mesh.log']) {
    await assert.rejects(box.service.call(name, name === 'mesh.connector.add' ? { name: 'x' } : name === 'mesh.approve' ? { taskId: 'mtask-x' } : {}, connected), { code: 'forbidden' });
  }
  await box.service.call('access.update', { profile: 'full' }, local);
  await assert.rejects(box.service.call('mesh.status', {}, connected), { code: 'forbidden' }, 'not with full access either');
  assert.equal(box.service.visibleOperations(connected).some(operation => operation.name.startsWith('mesh.')), false);
});

test('with the Mesh set up, delegating at this computer and a connected client\'s ask, allow and off behave as they did', async t => {
  const { box, project } = await fixture(t);
  const own = await box.service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: 'My own task', waitMs: 20000 }, local);
  assert.deepEqual([own.settled, own.output, own.approvals], [true, 'Added the line.', []]);
  const asked = await box.service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: 'A client task', waitMs: 20000 }, connected);
  assert.deepEqual([asked.status, asked.approvals.length, box.service.store.get('approval', asked.approvals[0].id).kind], ['unstarted', 1, 'delegation']);
  assert.deepEqual(box.service.store.get('approval', asked.approvals[0].id).options.map(option => option.optionId), ['allow_once', 'allow_agent', 'deny']);
  await box.service.call('delegation.update', { mode: 'allow' }, local);
  const allowed = await box.service.call('agents.result', { agentId: asked.agentId, deliveryId: asked.deliveryId, waitMs: 5000 }, connected);
  assert.deepEqual([allowed.settled, allowed.output], [true, 'Added the line.']);
  // A new task under allow, handed over with the default wait, runs at once; asked after later by its delivery, it is the same.
  const direct = await box.service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: 'Straight away' }, connected);
  assert.deepEqual([direct.settled, direct.output, direct.approvals], [true, 'Added the line.', []]);
  const again = await box.service.call('agents.result', { agentId: direct.agentId, deliveryId: direct.deliveryId }, connected);
  assert.deepEqual([again.deliveryId, again.output, again.settled], [direct.deliveryId, 'Added the line.', true]);
  await box.service.call('delegation.update', { mode: 'off' }, local);
  await assert.rejects(box.service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: 'Off', waitMs: 0 }, connected), { code: 'delegation_off' });
  assert.equal(box.service.visibleOperations(connected).some(operation => operation.name === 'agents.delegate'), false);
});
