import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, connected, fixture, local, meshAgent } from './mesh-fixture.mjs';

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
