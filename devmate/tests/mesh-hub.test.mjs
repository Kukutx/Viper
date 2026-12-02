import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MeshStore } from '../runtime/mesh/store.mjs';
import { MeshHub, FIXED_TARGET, LIMITS, grantRefusal, localDay, presentedToken, tokenHash } from '../runtime/mesh/core.mjs';

// The Mesh Hub on its own: its database in a temporary folder and a clock that the test moves.
function fixture(t, { budget } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-hub-'));
  const clock = { now: Date.parse('2026-11-28T09:00:00Z') };
  const stores = [];
  const hubOn = () => { const store = new MeshStore(path.join(directory, 'mesh.sqlite')); stores.push(store); return new MeshHub({ store, clock: () => clock.now, budget }); };
  const hub = hubOn();
  t.after(() => { for (const store of stores) { try { store.close(); } catch {} } fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  hub.setTarget({ projectId: 'project-x', model: 'gpt-test', description: 'Codex in a sandbox', gate: { enabled: true } });
  const muse = hub.addConnector({ name: 'Muse' }), other = hub.addConnector({ name: 'Other' });
  let keys = 0;
  const create = (connector = muse, extra = {}) => hub.createTask(connector.id, { target: FIXED_TARGET, title: 'Add a line', instruction: 'Add a line to the README.', idempotencyKey: 'k' + (++keys), ...extra });
  // An attempt the bridge would take up and the owner approve.
  const approved = task => { const attempt = hub.claim(task.id); hub.decide(attempt.id, 'approved', 'owner'); return attempt; };
  return { hub, hubOn, clock, muse, other, create, approved, directory };
}
const failsWith = (run, code) => assert.throws(run, error => error.code === code);

test('a connector credential is dmm_ and 43 characters, kept only as its hash, and every request looks it up again', t => {
  const { hub, muse, directory } = fixture(t);
  assert.match(muse.token, /^dmm_[A-Za-z0-9_-]{43}$/);
  assert.equal(hub.authenticate('Bearer ' + muse.token).id, muse.id);
  // Nothing of the credential itself is in the database: only its hash.
  const raw = fs.readFileSync(path.join(directory, 'mesh.sqlite')).toString('latin1') + (fs.existsSync(path.join(directory, 'mesh.sqlite-wal')) ? fs.readFileSync(path.join(directory, 'mesh.sqlite-wal')).toString('latin1') : '');
  assert.equal(raw.includes(muse.token), false);
  assert.equal(hub.store.connector(muse.id).tokenHash, tokenHash(muse.token));
  for (const header of [undefined, '', 'Bearer', 'Bearer dmm_short', 'Basic ' + muse.token, 'Bearer dmm_' + 'A'.repeat(43), 'Bearer ' + muse.token + 'x']) assert.equal(hub.authenticate(header), null, String(header));
  assert.equal(presentedToken('bearer ' + muse.token), muse.token);
  // Revoked: the next request is nobody's, at once.
  hub.revokeConnector(muse.id);
  assert.equal(hub.authenticate('Bearer ' + muse.token), null);
  failsWith(() => hub.targetsFor(muse.id), 'unauthorized');
});

test('a connector sees, reads and cancels only its own tasks, and sends only to the targets it is allowed', t => {
  const { hub, muse, other, create } = fixture(t);
  const restricted = hub.addConnector({ name: 'Restricted', allowedTargets: ['claude@pc'] });
  const task = create(muse);
  failsWith(() => hub.getTask(other.id, task.id), 'not_found');
  failsWith(() => hub.cancelTask(other.id, { taskId: task.id, idempotencyKey: 'c1' }), 'not_found');
  assert.deepEqual(hub.listTasks(other.id, {}).items, []);
  assert.deepEqual(hub.listTasks(muse.id, {}).items.map(item => item.id), [task.id]);
  failsWith(() => create(restricted), 'target_not_allowed');
  assert.deepEqual(hub.targetsFor(restricted.id).items, []);
  assert.deepEqual(hub.targetsFor(muse.id).items, [{ id: FIXED_TARGET, description: 'Codex in a sandbox', paused: false }]);
  // What a connector is told of a task holds no instruction, attempt or id of this computer.
  assert.deepEqual(Object.keys(hub.getTask(muse.id, task.id)).sort(), ['createdAt', 'deadline', 'id', 'state', 'target', 'title', 'updatedAt']);
});

test('a repeated create returns the first task, the same key with another content is refused, and a receipt lives 7 days', t => {
  const { hub, clock, muse, create } = fixture(t);
  const first = create(muse, { idempotencyKey: 'same' });
  clock.now += 1000;
  assert.deepEqual(create(muse, { idempotencyKey: 'same' }), first);
  failsWith(() => create(muse, { idempotencyKey: 'same', title: 'Another title' }), 'idempotency_conflict');
  assert.equal(hub.listTasks(muse.id, {}).items.length, 1);
  // After the receipt's keeping time, the same key is a new request.
  clock.now += LIMITS.receiptMs + 1;
  hub.prune();
  assert.notEqual(create(muse, { idempotencyKey: 'same' }).id, first.id);
  // Cancel too: the first answer again.
  const cancelled = hub.cancelTask(muse.id, { taskId: first.id, idempotencyKey: 'stop' });
  assert.deepEqual(hub.cancelTask(muse.id, { taskId: first.id, idempotencyKey: 'stop' }), cancelled);
});

test('what waits is counted in the commit that creates a task, a pause included; deadlines are bounded', t => {
  const { hub, muse, create } = fixture(t, { budget: { backlog: 2 } });
  hub.pause(null, true);
  create(muse); create(muse);
  failsWith(() => create(muse), 'backlog_full');
  hub.pause(null, false);
  failsWith(() => create(muse), 'backlog_full');
  const { hub: wide, muse: sender, clock } = fixture(t);
  failsWith(() => wide.createTask(sender.id, { target: FIXED_TARGET, title: 't', instruction: 'x', deadline: new Date(clock.now - 1).toISOString(), idempotencyKey: 'a' }), 'invalid_input');
  failsWith(() => wide.createTask(sender.id, { target: FIXED_TARGET, title: 't', instruction: 'x', deadline: new Date(clock.now + LIMITS.maxDeadlineMs + 1000).toISOString(), idempotencyKey: 'b' }), 'invalid_input');
  failsWith(() => wide.createTask(sender.id, { target: FIXED_TARGET, title: 't', instruction: 'é'.repeat(LIMITS.instructionBytes / 2 + 1), idempotencyKey: 'c' }), 'instruction_too_long');
  const task = wide.createTask(sender.id, { target: FIXED_TARGET, title: 't', instruction: 'x', idempotencyKey: 'd' });
  assert.equal(Date.parse(task.deadline) - clock.now, LIMITS.defaultDeadlineMs);
});

test('the inbox hands out what is not acknowledged by number, again until it is; an acknowledgement cannot run ahead', t => {
  const { hub, muse, other, create } = fixture(t);
  const tasks = [create(muse), create(muse), create(muse), create(other)];
  for (const task of tasks) hub.cancelTask(task.requester ?? (task === tasks[3] ? other.id : muse.id), { taskId: task.id, idempotencyKey: 'x-' + task.id });
  const page = hub.inbox(muse.id, { limit: 2 });
  assert.deepEqual(page.items.map(item => [item.seq, item.taskId, item.event, item.state]), [[1, tasks[0].id, 'canceled', 'canceled'], [2, tasks[1].id, 'canceled', 'canceled']]);
  assert.equal(page.nextAfter, 2);
  assert.deepEqual(hub.inbox(muse.id, { after: page.nextAfter }).items.map(item => item.seq), [3]);
  // Read again, the same notifications: nothing was acknowledged.
  assert.deepEqual(hub.inbox(muse.id, {}).items, hub.inbox(muse.id, {}).items);
  assert.deepEqual(hub.ack(muse.id, { upTo: 2 }), { acknowledged: 2, upTo: 2 });
  assert.deepEqual(hub.ack(muse.id, { upTo: 2 }), { acknowledged: 0, upTo: 2 }, 'acknowledging twice changes nothing');
  assert.deepEqual(hub.inbox(muse.id, {}).items.map(item => item.seq), [3]);
  // A number not handed out yet is not acknowledged in advance.
  assert.deepEqual(hub.ack(muse.id, { upTo: 99 }), { acknowledged: 1, upTo: 3 });
  const next = create(muse);
  hub.cancelTask(muse.id, { taskId: next.id, idempotencyKey: 'n' });
  assert.deepEqual(hub.inbox(muse.id, {}).items.map(item => item.seq), [4]);
  // Each recipient counts on its own.
  assert.deepEqual(hub.inbox(other.id, {}).items.map(item => item.seq), [1]);
});

test('the start grant takes a place and a start of the day in one commit, and concurrent requests never exceed either', async t => {
  const { hub, hubOn, clock, muse, create, approved } = fixture(t, { budget: { concurrency: 2, dailyStarts: 3, backlog: 20 } });
  const attempts = Array.from({ length: 6 }, () => approved(create(muse, { deadline: new Date(clock.now + 5 * 86400000).toISOString() })));
  // Two Hubs on the same file, as two writers would be, asking at the same time.
  const second = hubOn();
  const answers = await Promise.all(attempts.map((attempt, index) => Promise.resolve().then(() => (index % 2 ? second : hub).grant(attempt.id, { delegation: 'ask' }))));
  assert.equal(answers.filter(answer => answer.granted).length, 2);
  assert.ok(answers.filter(answer => !answer.granted).every(answer => answer.code === 'budget_concurrency' && answer.wait));
  assert.equal(hub.store.slotsInUse(), 2);
  // A place is freed when the process of an attempt was seen to end.
  const [first, next] = answers.map((answer, index) => answer.granted ? attempts[index] : null).filter(Boolean);
  hub.finish(first.id, { outcome: 'completed', result: { answer: 'done', changedFiles: 1 }, stopConfirmed: true });
  assert.equal(hub.grant(attempts.find(attempt => hub.attempt(attempt.id).phase === 'approved').id, { delegation: 'ask' }).granted, true);
  hub.finish(next.id, { outcome: 'failed', reason: 'turn_failed', stopConfirmed: true });
  // The third start of the day was the last one: the day's limit holds although a place is free.
  const waiting = attempts.filter(attempt => hub.attempt(attempt.id).phase === 'approved');
  assert.deepEqual(hub.grant(waiting[0].id, { delegation: 'ask' }), { granted: false, code: 'budget_daily', wait: true });
  // The next day of the owner's computer starts the count again.
  clock.now += 24 * 3600000;
  assert.notEqual(localDay(clock.now), localDay(clock.now - 24 * 3600000));
  assert.equal(hub.grant(waiting[0].id, { delegation: 'ask' }).granted, true);
});

test('an unknown outcome holds its place until the process was seen to stop, frees it once, and the task stays unknown', t => {
  const { hub, muse, create, approved } = fixture(t, { budget: { concurrency: 1 } });
  const attempt = approved(create(muse)), task = hub.task(attempt.taskId);
  assert.equal(hub.grant(attempt.id, { delegation: 'ask' }).granted, true);
  hub.finish(attempt.id, { outcome: 'unknown', reason: 'runtime_interrupted' });
  assert.deepEqual([hub.task(task.id).state, hub.store.slotsInUse()], ['unknown', 1]);
  const queued = approved(create(muse));
  assert.equal(hub.grant(queued.id, { delegation: 'ask' }).code, 'budget_concurrency', 'an unknown outcome keeps its place');
  hub.confirmStopped(attempt.id);
  hub.confirmStopped(attempt.id);
  hub.finish(attempt.id, { outcome: 'completed', stopConfirmed: true });
  assert.deepEqual([hub.task(task.id).state, hub.store.slotsInUse(), hub.attempt(attempt.id).stopConfirmed], ['unknown', 0, true], 'freed once; a late report changes no task');
  assert.ok(hub.audit({ latest: true, limit: 10 }).items.some(line => line.operation === 'late_report' && line.object === attempt.id));
  // The owner settles it: done, with their note, which goes to the connector.
  hub.resolve(task.id, 'completed', 'I checked the README myself.');
  assert.deepEqual([hub.getTask(muse.id, task.id).state, hub.getTask(muse.id, task.id).note], ['completed', 'I checked the README myself.']);
  assert.deepEqual(hub.inbox(muse.id, {}).items.map(item => item.event), ['unknown', 'resolved']);
});

test('settling an unknown task says what came of it, not that its agent stopped; retry sends it again as a new attempt', t => {
  const { hub, muse, create, approved } = fixture(t);
  const attempt = approved(create(muse));
  hub.grant(attempt.id, { delegation: 'ask' });
  hub.finish(attempt.id, { outcome: 'unknown' });
  const task = hub.resolve(attempt.taskId, 'retry');
  assert.deepEqual([task.state, hub.store.slotsInUse()], ['submitted', 1]);
  // The owner says that the agent no longer runs: the place is free, once.
  hub.ownerStopped(attempt.taskId);
  assert.equal(hub.store.slotsInUse(), 0);
  failsWith(() => hub.ownerStopped(attempt.taskId), 'nothing_held');
  assert.deepEqual(hub.claimable().map(item => item.id), [attempt.taskId]);
  assert.notEqual(hub.claim(attempt.taskId).id, attempt.id);
});

test('cancel and deadline: what has not begun ends at once, a decision after a cancel is refused, and the grant checks again', t => {
  const { hub, clock, muse, create, approved } = fixture(t);
  const waiting = create(muse);
  assert.equal(hub.cancelTask(muse.id, { taskId: waiting.id, idempotencyKey: 'a' }).state, 'canceled');
  // Waiting for the owner: the attempt ends with the task, and the old question cannot start anything.
  const asked = create(muse), attempt = hub.claim(asked.id);
  hub.cancelTask(muse.id, { taskId: asked.id, idempotencyKey: 'b' });
  assert.deepEqual([hub.task(asked.id).state, hub.attempt(attempt.id).outcome], ['canceled', 'revoked']);
  failsWith(() => hub.decide(attempt.id, 'approved', 'owner'), 'not_awaiting_approval');
  // Approved first, canceled before the grant: no grant.
  const allowed = create(muse), ok = approved(allowed);
  hub.store.updateTask(allowed.id, { cancelAt: clock.now, cancelReason: 'requested' });
  assert.equal(grantRefusal({ task: hub.task(allowed.id), attempt: hub.attempt(ok.id), now: clock.now, paused: false, delegation: 'ask', inUse: 0, startsToday: 0, budget: hub.budget }).code, 'canceled');
  assert.equal(hub.grant(ok.id, { delegation: 'ask' }).granted, false);
  // A deadline that passes is a cancel request whose reason is the deadline, and the task fails with it.
  const late = create(muse, { deadline: new Date(clock.now + 60000).toISOString() });
  clock.now += 61000;
  assert.deepEqual(hub.overdue().map(task => task.id), [late.id]);
  hub.expire(late.id);
  assert.deepEqual([hub.task(late.id).state, hub.task(late.id).reason], ['failed', 'deadline']);
  // Delegation switched off at this computer, or a pause: no grant either (a pause waits).
  const off = approved(create(muse));
  assert.deepEqual(hub.grant(off.id, { delegation: 'off' }), { granted: false, code: 'delegation_off', wait: false });
  hub.pause(FIXED_TARGET, true);
  assert.deepEqual(hub.grant(off.id, { delegation: 'ask' }), { granted: false, code: 'paused', wait: true });
  assert.deepEqual(hub.claimable(), []);
  hub.pause(FIXED_TARGET, false);
  assert.equal(hub.grant(off.id, { delegation: 'ask' }).granted, true);
});

test('the Hub refuses a database of another format, and its audit has a line for every change', t => {
  const { hub, directory } = fixture(t);
  assert.ok(hub.audit({ latest: true }).items.some(line => line.operation === 'connector_add' && line.ok));
  const other = path.join(directory, 'other.sqlite');
  const store = new MeshStore(other); store.db.exec('PRAGMA user_version=7'); store.close();
  assert.throws(() => new MeshStore(other), error => error.code === 'mesh_state_version');
});

test('an acknowledgement reaches only what was handed out, and a page cursor only the connector\'s own tasks', t => {
  const { hub, muse, other, create } = fixture(t);
  for (const task of [create(muse), create(muse), create(muse)]) hub.cancelTask(muse.id, { taskId: task.id, idempotencyKey: 'x-' + task.id });
  // Three are written; the connector was handed two of them.
  assert.deepEqual(hub.inbox(muse.id, { limit: 2 }).items.map(item => item.seq), [1, 2]);
  assert.deepEqual(hub.ack(muse.id, { upTo: 3 }), { acknowledged: 2, upTo: 2 });
  assert.deepEqual(hub.inbox(muse.id, {}).items.map(item => item.seq), [3], 'the third is still given');
  assert.deepEqual(hub.ack(muse.id, { upTo: 3 }), { acknowledged: 1, upTo: 3 });
  // Another connector's task is no cursor of this one's list.
  const theirs = create(other);
  create(muse);
  failsWith(() => hub.listTasks(muse.id, { after: theirs.id }), 'invalid_cursor');
});

test('a Mesh database of the format before (written by the first build of this branch) is refused, with the way out', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-old-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const file = path.join(directory, 'mesh.sqlite'), old = new DatabaseSync(file);
  // The tables as the first build made them: no target versions, no withheld notes, no handed-out notifications.
  old.exec([
    'CREATE TABLE connectors (id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, allowed_targets TEXT NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER, last_seq INTEGER NOT NULL DEFAULT 0);',
    'CREATE TABLE targets (id TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL, project_id TEXT NOT NULL, isolation TEXT NOT NULL, description TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 0, gate TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);',
    'CREATE TABLE tasks (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, requester TEXT NOT NULL, target TEXT NOT NULL, title TEXT NOT NULL, instruction TEXT NOT NULL, state TEXT NOT NULL, deadline INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, cancel_at INTEGER, cancel_reason TEXT, reason TEXT, result TEXT, note TEXT, current_attempt TEXT);',
    'CREATE TABLE attempts (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), phase TEXT NOT NULL, decision TEXT, decided_by TEXT, claimed_at INTEGER NOT NULL, decided_at INTEGER, granted_at INTEGER, grant_day TEXT, mapped_at INTEGER, started_at INTEGER, ended_at INTEGER, outcome TEXT, reason TEXT, stop_confirmed INTEGER NOT NULL DEFAULT 0, slot_held INTEGER NOT NULL DEFAULT 0, slot_released INTEGER NOT NULL DEFAULT 0);',
    'CREATE TABLE notifications (recipient TEXT NOT NULL, seq INTEGER NOT NULL, task_id TEXT NOT NULL, event TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, acked_at INTEGER, PRIMARY KEY (recipient, seq));',
    'PRAGMA user_version=1;'].join('\n'));
  old.close();
  assert.throws(() => new MeshStore(file), error => error.code === 'mesh_state_version' && /format 1/.test(error.message) && /delete/.test(error.message) && error.message.includes(file));
  // Refused, the file is left as it was and not held.
  fs.renameSync(file, file + '.kept');
});
