import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DevMateService } from '../runtime/service.mjs';
import { createMesh, sensitive } from '../runtime/mesh/bridge.mjs';
import { FIXED_TARGET, LIMITS } from '../runtime/mesh/core.mjs';

// The execution bridge in a runtime of its own: DevMate's service with a stand-in for Codex (every text it is sent is
// a turn that would have been paid for), a project that is a Git repository with one commit, and the Mesh with a
// clock the test moves. Nothing here sends anything to a model.
const local = Object.freeze({ id: 'owner', surface: 'local' });
const connected = Object.freeze({ id: 'owner' });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); promise.catch(() => {}); return { promise, resolve, reject }; };

// factory.open: turns stay open until the test ends them (instance.turn); factory.during(instance, text): what the agent
// does in its turn; factory.failing: what a start fails with; factory.ignoreCancel: a turn that does not confirm a stop.
function adapters() {
  const instances = [];
  const factory = options => {
    const instance = { options, sent: [], turn: null, closed: false, capabilities: { steer: true, approvals: true, mcp: true },
      async start() { if (factory.failing) throw factory.failing; return { sessionId: 'native-' + instances.indexOf(instance), model: options.model || 'fixture', capabilities: instance.capabilities }; },
      async send({ text }) {
        instance.sent.push(text);
        await factory.during?.(instance, text);
        if (!factory.open) return { status: 'completed', text: factory.answer ?? 'Added the line.', native: {} };
        instance.turn = deferred();
        return instance.turn.promise;
      },
      async steer() { return { steered: true }; },
      async cancel() { if (!instance.turn) return { requested: false }; if (!factory.ignoreCancel) instance.turn.resolve({ status: 'interrupted', text: '' }); return { requested: true }; },
      async close() { instance.closed = true; instance.turn?.reject(Object.assign(new Error('The process ended.'), { code: 'process_exited' })); }
    };
    instances.push(instance);
    return instance;
  };
  return { factory, instances };
}
const git = (cwd, ...args) => { const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }); assert.equal(result.status, 0, result.stderr); return result.stdout; };
const until = async (ready, what) => {
  for (let round = 0; round < 400; round++) { if (await ready()) return; await new Promise(resolve => setTimeout(resolve, 25)); }
  assert.fail('timed out waiting for ' + what);
};

async function fixture(t, { login = async () => ({ method: 'chatgpt' }), target = true } = {}) {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-')));
  const instanceRoot = path.join(temp, 'instance'), { factory, instances } = adapters();
  const clock = { now: Date.now() };
  const box = {};
  // A runtime of this instance, as main.mjs starts and stops one. lost: the bridge hears nothing more of what its agents
  // do, as when the runtime is killed before it could report.
  box.open = async () => {
    box.service = new DevMateService({ instanceRoot, endpoint: 'http://127.0.0.1:1/api/agent', adapterFactory: factory });
    await box.service.ready;
    box.mesh = box.service.mesh = createMesh({ instanceRoot, service: box.service, listen: false, clock: () => clock.now, tickMs: 3600000, login });
    await box.mesh.start();
    box.hub = box.mesh.hub;
  };
  box.stop = async ({ lost = false } = {}) => {
    if (lost) { box.mesh.bridge.stopIntake(); box.mesh.bridge.closed = true; box.service.store.off('event', box.mesh.bridge.onStoreEvent); }
    await box.mesh.quiesce(); await box.service.close(); await box.mesh.close();
  };
  box.restart = async options => { await box.stop(options); await box.open(); };
  await box.open();
  t.after(async () => { try { await box.stop(); } catch {} fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const root = path.join(temp, 'mesh-sandbox'); fs.mkdirSync(root);
  git(root, 'init', '-q'); git(root, 'config', 'user.email', 'mesh@test.invalid'); git(root, 'config', 'user.name', 'Mesh test');
  fs.writeFileSync(path.join(root, 'README.md'), '# Sandbox\n'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'start');
  const project = await box.service.call('project.create', { root, name: 'mesh-sandbox' }, local);
  if (target) await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  const muse = await box.service.call('mesh.connector.add', { name: 'Muse' }, local);
  box.hub = box.mesh.hub;
  let keys = 0;
  const send = (extra = {}) => box.hub.createTask(muse.id, { target: FIXED_TARGET, title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'k' + (++keys), ...extra });
  // What the owner is asked about the task, once the bridge took it up.
  const question = async taskId => {
    let found;
    await until(() => { found = box.service.store.list('approval', { status: 'pending' }).find(item => item.kind === 'mesh' && box.hub.attempt(item.meshAttemptId)?.taskId === taskId); return found; }, 'the question about ' + taskId);
    return found;
  };
  const state = taskId => box.hub.task(taskId).state;
  const settled = (taskId, ...states) => until(() => states.includes(state(taskId)), taskId + ' to be ' + states.join(' or '));
  const turns = () => instances.flatMap(instance => instance.sent);
  return { box, factory, instances, clock, project, muse, send, question, state, settled, turns, temp, instanceRoot, root };
}
const answer = (service, id, optionId, context = local) => service.call('approval.resolve', { id, optionId }, context);

test('a Mesh task is asked about at this computer, runs once it is allowed, and its checked result reaches the connector\'s inbox', async t => {
  const { box, instances, send, question, settled, turns, temp, instanceRoot } = await fixture(t);
  const task = send();
  const asked = await question(task.id);
  // What the owner is shown: who sent it, which target, the whole task as the agent will be given it.
  assert.deepEqual(asked.options.map(option => option.optionId), ['allow_once', 'deny']);
  assert.match(asked.summary, /^The DevMate Mesh connector "Muse" asks codex@pc to run a task in the project "mesh-sandbox": "Add a line"$/);
  assert.match(asked.details.task, /^A task from the DevMate Mesh connector "Muse" \(mconn-[^)]+\), Mesh task mtask-\S+: "Add a line"\n\nAdd the line "hello" to README\.md\.$/);
  assert.match(asked.details.note, /can read the files in your user folder/);
  assert.equal(box.hub.task(task.id).state, 'awaiting-approval');
  // Nothing was started for it, and no copy of the project made: that comes after the grant.
  assert.deepEqual([turns(), fs.existsSync(instanceRoot + '-copies') && fs.readdirSync(instanceRoot + '-copies').length], [[], false]);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  // The agent was given exactly what the owner was shown, in a session of the fixed configuration.
  assert.deepEqual(turns(), [asked.details.task]);
  const agent = instances.find(instance => instance.sent.length);
  assert.deepEqual([agent.options.mcpServers, agent.options.exactEnvironment, agent.options.strictIsolation, agent.options.inheritApiKeys], [[], true, true, false]);
  assert.equal(agent.options.env.DEVMATE_CLIENT_COMMAND, '1');
  assert.ok(Object.keys(agent.options.env).every(name => ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'HOME', 'DEVMATE_CLIENT_COMMAND'].includes(name.toUpperCase())), Object.keys(agent.options.env).join());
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

test('in the turn of a Mesh task, what the agent asks is not granted by full access, and only the owner at this computer answers it', async t => {
  const { box, factory, send, question, settled } = await fixture(t);
  await box.service.call('access.update', { profile: 'full' }, local);
  const asks = [];
  factory.during = async instance => {
    asks.push(await instance.options.onApproval({ id: 'n1', kind: 'item/commandExecution/requestApproval', summary: 'Run: npm test', options: [{ optionId: 'accept', name: 'Allow once' }, { optionId: 'decline', name: 'Deny' }], details: {} }));
    asks.push(await instance.options.onInput({ id: 'n2', kind: 'item/tool/requestUserInput', summary: 'Which file?', details: { questions: [{ id: 'q', question: 'Which file?' }] } }));
  };
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  let permission;
  await until(() => { permission = box.service.store.list('approval', { status: 'pending' }).find(item => item.kind === 'item/commandExecution/requestApproval'); return permission; }, 'the agent\'s permission request');
  assert.equal(permission.automatic, undefined, 'full access did not grant it');
  await assert.rejects(answer(box.service, permission.id, 'accept', connected), { code: 'forbidden' });
  await answer(box.service, permission.id, 'accept');
  let question2;
  await until(() => { question2 = box.service.store.list('input', { status: 'pending' })[0]; return question2; }, 'the agent\'s question');
  await assert.rejects(box.service.call('input.respond', { id: question2.id, response: 'README.md' }, connected), { code: 'forbidden' });
  await box.service.call('input.respond', { id: question2.id, response: 'README.md' }, local);
  await settled(task.id, 'completed');
  assert.deepEqual(asks.map(item => item?.optionId ?? item), ['accept', 'README.md']);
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
  await box.restart({ lost: true });
  assert.deepEqual([box.hub.task(running.id).state, box.hub.attempt(fifth.meshAttemptId).stopConfirmed, box.hub.store.slotsInUse()], ['unknown', false, 1]);
  box.mesh.bridge.tick();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(turns().length, 3, 'nothing was started a second time');
  // A delivery the record names and that is not there: unknown as well.
  await box.service.call('mesh.resolve', { taskId: running.id, outcome: 'failed' }, local);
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

test('the target gate: no subscription login, no target; and a connected client reaches none of the owner\'s Mesh operations', async t => {
  const { box, project } = await fixture(t, { login: async () => ({ method: 'api-key' }), target: false });
  const target = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  assert.deepEqual([target.enabled, target.gate.login, target.gate.reason], [false, 'api-key', 'subscription_login_unusable']);
  box.mesh.bridge.login = async () => ({ method: 'chatgpt' });
  const enabled = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  assert.deepEqual([enabled.enabled, enabled.gate.session, enabled.gate.credentialsReachable], [true, 'ok', true]);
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
  await box.service.call('delegation.update', { mode: 'off' }, local);
  await assert.rejects(box.service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: 'Off', waitMs: 0 }, connected), { code: 'delegation_off' });
  assert.equal(box.service.visibleOperations(connected).some(operation => operation.name === 'agents.delegate'), false);
});
