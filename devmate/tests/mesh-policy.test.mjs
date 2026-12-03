import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { claudeStandIn, deferred, fixture, git, local, pending, release, signedIn, until } from './mesh-fixture.mjs';

// The owner's rules that allow a target's tasks without asking (docs/MESH_DESIGN.md 22.11, 22.12), against stand-ins:
// nothing here starts Claude Code or sends anything to a model.

// A Mesh with claude@pc registered (its gate passed: confined) and Muse allowed to send to it.
async function confinedTarget(t, options = {}) {
  const claude = claudeStandIn();
  const f = await fixture(t, { adapterFactory: claude.make, ...options });
  f.box.mesh.bridge.claudeStatus = signedIn; f.box.mesh.bridge.claudeInfo = release;
  const target = await f.box.service.call('mesh.target.add', { projectId: f.project.id, provider: 'claude', model: 'sonnet' }, local);
  assert.equal(target.gate.confined, true);
  await f.box.service.call('mesh.connector.allow', { connectorId: f.muse.id, targets: ['codex@pc', 'claude@pc'] }, local);
  let keys = 0;
  const sendClaude = (extra = {}) => f.box.hub.createTask(f.muse.id, { target: 'claude@pc', title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'p' + (++keys), ...extra });
  const rules = (list, target = 'claude@pc') => f.box.service.call('mesh.policy.set', { target, rules: list }, local);
  // Asked about at this computer: a question waits for the owner, and nothing was decided.
  const asked = async taskId => { await until(() => pending(f.box, taskId).length === 1, 'the owner to be asked about ' + taskId); assert.equal(f.box.hub.ownerTask(taskId).attempts.at(-1).decision, null); };
  return { ...f, claude, sendClaude, rules, asked };
}
const allowedRecord = (box, taskId) => box.service.store.list('approval', {}).find(item => item.kind === 'mesh' && item.status === 'resolved' && box.hub.attempt(item.meshAttemptId)?.taskId === taskId);

test('a rule allows a task of a confined target without asking, as the owner\'s decision with the rule as who decided, and the task runs as any', async t => {
  const { box, muse, sendClaude, rules, settled, asked } = await confinedTarget(t);
  const set = await rules([{ id: 'muse-small', connectors: [muse.id], limit: 2, maxInstructionBytes: 100 }]);
  assert.deepEqual([set.target, set.active, set.rules[0].allowedToday], ['claude@pc', true, 0]);
  const task = sendClaude();
  await settled(task.id, 'completed');
  assert.equal(pending(box, task.id).length, 0, 'nobody was asked');
  const attempt = box.hub.ownerTask(task.id).attempts[0];
  assert.deepEqual([attempt.decision, attempt.decidedBy], ['approved', 'policy:claude@pc/muse-small']);
  // Shown here as settled, by what.
  const record = allowedRecord(box, task.id);
  assert.deepEqual([record.answer.optionId, record.automatic, record.decidedBy], ['allow_once', true, 'policy:claude@pc/muse-small']);
  assert.match(record.summary, /^Allowed by your rule muse-small for claude@pc\. The DevMate Mesh connector "?Muse"? asks claude@pc/);
  assert.ok(box.hub.audit({ latest: true, limit: 50 }).items.some(line => line.actor === 'policy:claude@pc/muse-small' && line.operation === 'approve' && line.ok));
  assert.equal((await box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0].rules[0].allowedToday, 1);
  // An instruction longer than the rule's bound is asked about.
  const long = sendClaude({ instruction: 'Add the line "hello" to README.md. '.repeat(10) });
  await asked(long.id);
});

test('a rule allows its number of tasks a day and no more; the next day it allows again', async t => {
  const { box, clock, muse, sendClaude, rules, settled, asked } = await confinedTarget(t);
  await rules([{ id: 'muse', connectors: [muse.id], limit: 1 }]);
  const first = sendClaude();
  await settled(first.id, 'completed');
  const second = sendClaude();
  await asked(second.id);
  await box.service.call('mesh.reject', { taskId: second.id }, local);
  await settled(second.id, 'rejected');
  // The next local day.
  clock.now += 24 * 3600000;
  const third = sendClaude({ deadline: new Date(clock.now + 3600000).toISOString() });
  await settled(third.id, 'completed');
  assert.equal(box.hub.ownerTask(third.id).attempts[0].decidedBy, 'policy:claude@pc/muse');
});

test('a rule is only for a confined target, names each connector, and keeps within the starts of a day', async t => {
  const { box, muse, rules } = await confinedTarget(t, { meshOptions: { budget: { dailyStarts: 3 } } });
  // codex@pc's gate did not show that nothing outside its copy can be read: its tasks are allowed one at a time.
  await assert.rejects(rules([{ id: 'codex', connectors: [muse.id], limit: 1 }], 'codex@pc'), { code: 'policy_needs_confined_target' });
  assert.deepEqual((await rules([], 'codex@pc')).rules, [], 'no rules can always be said');
  const other = await box.service.call('mesh.connector.add', { name: 'Other' }, local);
  await assert.rejects(rules([{ id: 'other', connectors: [other.id], limit: 1 }]), { code: 'invalid_input' }, 'a connector that may not send to the target');
  await assert.rejects(rules([{ id: 'ghost', connectors: ['mconn-none'], limit: 1 }]), { code: 'not_found' });
  await assert.rejects(rules([{ id: 'many', connectors: [muse.id], limit: 4 }]), { code: 'invalid_input' }, 'more than the starts of a day');
  await assert.rejects(rules([{ id: 'same', connectors: [muse.id], limit: 1 }, { id: 'same', connectors: [muse.id], limit: 1 }]), { code: 'invalid_input' });
  await assert.rejects(rules([{ id: 'none', connectors: [], limit: 1 }]), { code: 'invalid_input' });
  await assert.rejects(box.service.call('mesh.policy.set', { target: 'claude@pc', rules: [{ id: 'Upper', connectors: [muse.id], limit: 1 }] }, local), { code: 'invalid_input' });
  // The operations are the owner's at this computer alone.
  await assert.rejects(box.service.call('mesh.policy.show', {}, { id: 'owner' }), { code: 'forbidden' });
});

test('the first rule that names the connector decides; a connector no rule names is asked about', async t => {
  const { box, muse, sendClaude, rules, settled, asked } = await confinedTarget(t);
  const other = await box.service.call('mesh.connector.add', { name: 'Other', targets: ['claude@pc'] }, local);
  await rules([{ id: 'muse-short', connectors: [muse.id], limit: 1, maxInstructionBytes: 10 }, { id: 'muse', connectors: [muse.id], limit: 1 }]);
  const task = sendClaude();
  await settled(task.id, 'completed');
  assert.equal(box.hub.ownerTask(task.id).attempts[0].decidedBy, 'policy:claude@pc/muse', 'the short rule did not fit, the next one did');
  const theirs = box.hub.createTask(other.id, { target: 'claude@pc', title: 'Add a line', instruction: 'Add a line.', idempotencyKey: 'o1' });
  await asked(theirs.id);
});

test('a task a rule allowed is asked about anew where the rule would not allow it any more when it is to start', async t => {
  const { box, muse, sendClaude, rules, settled, asked, claude } = await confinedTarget(t);
  await rules([{ id: 'muse', connectors: [muse.id], limit: 5 }]);
  // The first task holds the one place of the budget; the second is allowed by the rule and waits for it.
  const hold = deferred();
  claude.state.task = () => hold.promise;
  const first = sendClaude();
  await settled(first.id, 'working');
  const second = sendClaude();
  await until(() => box.hub.ownerTask(second.id).attempts[0]?.decision === 'approved', 'the rule to allow the second task');
  // The owner takes the rule away meanwhile: once the place is free, the second is not started, but asked about.
  await rules([]);
  claude.state.task = null;
  hold.resolve({ status: 'completed', text: 'Added the line.', native: {} });
  await settled(first.id, 'completed');
  await asked(second.id);
  assert.deepEqual(box.hub.ownerTask(second.id).attempts.map(item => [item.outcome, item.reason]).slice(0, 1), [['revoked', 'policy_changed']]);
});

test('what a rule rests on is looked at before its task starts: another Claude Code, committed credentials or settings in the Mesh\'s folder switch the rules off', async t => {
  const { box, muse, sendClaude, rules, asked, root } = await confinedTarget(t);
  const set = () => rules([{ id: 'muse', connectors: [muse.id], limit: 10 }]);
  await set();
  // Claude Code is another release than the gate checked: not started, asked about, and the rules allow nothing more.
  box.mesh.bridge.claudeInfo = async command => ({ command: command || { file: 'claude', args: [] }, version: '2.1.400' });
  const changed = sendClaude();
  await asked(changed.id);
  assert.deepEqual((await box.service.call('mesh.policy.show', {}, local)).items.find(item => item.target === 'claude@pc'), { target: 'claude@pc', active: false, inactive: 'claude_changed',
    rules: [{ id: 'muse', connectors: [muse.id], limit: 10, allowedToday: 1 }] });
  const another = sendClaude();
  await asked(another.id);
  box.mesh.bridge.claudeInfo = release;
  await set();
  // The Mesh's CLAUDE_CONFIG_DIR holds settings: asked about, the rules off.
  const home = box.service.agents.meshClaudeHome;
  fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ env: { X: '1' } }));
  const configured = sendClaude();
  await asked(configured.id);
  assert.equal((await box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0].inactive, 'claude_home_configured');
  fs.rmSync(path.join(home, 'settings.json'));
  await set();
  // The project commits a file that looks like a credential: the rules cannot be set, and those set are switched off.
  fs.writeFileSync(path.join(root, '.env'), 'TOKEN=1\n'); git(root, 'add', '.env'); git(root, 'commit', '-qm', 'env');
  const credentials = sendClaude();
  await asked(credentials.id);
  assert.equal((await box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0].inactive, 'protected_files');
  await assert.rejects(set(), { code: 'policy_project_protected_files' });
  assert.equal(box.service.store.list('agent', {}).filter(item => item.meshAttemptId).length, 0, 'none of them started');
});

test('the rules of a target registered anew allow nothing until they are set again', async t => {
  const { box, project, muse, sendClaude, rules, settled, asked } = await confinedTarget(t);
  await rules([{ id: 'muse', connectors: [muse.id], limit: 5 }]);
  await box.service.call('mesh.target.add', { projectId: project.id, provider: 'claude', model: 'sonnet' }, local);
  assert.equal((await box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0].inactive, 'target_changed');
  const task = sendClaude();
  await asked(task.id);
  await rules([{ id: 'muse', connectors: [muse.id], limit: 5 }]);
  const next = sendClaude();
  await settled(next.id, 'completed');
  // Delegation switched off ends what is taken up before any rule is looked at.
  await box.service.call('delegation.update', { mode: 'off' }, local);
  const off = sendClaude();
  await settled(off.id, 'rejected');
  assert.equal(box.hub.ownerTask(off.id).attempts[0].reason, 'delegation_off');
});
