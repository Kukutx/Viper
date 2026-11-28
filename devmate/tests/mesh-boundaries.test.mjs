import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, cancelOf, connected, deferred, fixture, local, meshAgent, pause, until } from './mesh-fixture.mjs';

// The Mesh at the boundaries where one write has happened and the next has not: what it does there, said in turns sent
// to the agent, notifications to the connector and places taken in the budget.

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
