import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MeshStore, MESH_FORMAT } from '../runtime/mesh/store.mjs';
import { MeshHub, FIXED_TARGET, LIMITS } from '../runtime/mesh/core.mjs';
import { fixture as runtime, local, connected } from './mesh-fixture.mjs';

// MESH_DESIGN.md 22.4 and 22.10: messages both ways, a revoked connector's tasks, the targets a connector may send to,
// and the Mesh's database of the format before. The Hub on its own (a temporary database, a clock the test moves),
// and the owner's operations in a runtime of their own where it is the operation that is under test.
function hubFixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-messages-'));
  const clock = { now: Date.parse('2026-11-29T09:00:00Z') };
  const store = new MeshStore(path.join(directory, 'mesh.sqlite'));
  const hub = new MeshHub({ store, clock: () => clock.now });
  t.after(() => { try { store.close(); } catch {} fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  hub.setTarget({ projectId: 'project-x', model: 'gpt-test', description: 'Codex in a sandbox', gate: { enabled: true } });
  const muse = hub.addConnector({ name: 'Muse' }), other = hub.addConnector({ name: 'Other' });
  return { hub, store, clock, muse, other, directory };
}
const failsWith = (run, code) => assert.throws(run, error => error.code === code, code);
let keys = 0;
const key = () => 'm' + (++keys);

test('this computer leaves a connector a task in its inbox, the connector answers it, and the owner reads and acknowledges the answer', t => {
  const { hub, muse, other } = hubFixture(t);
  const sent = hub.messageToConnector(muse.id, { kind: 'task', subject: 'Read the release notes', body: 'Summarize what changed in 4.2.0.' });
  assert.match(sent.messageId, /^mmsg-/);
  // In the connector's inbox, in the one numbered sequence with its task notifications, as a message from pc.
  const inbox = hub.inbox(muse.id, {});
  assert.deepEqual(inbox.items.map(item => [item.event, item.messageId, item.from, item.kind, item.subject, item.body]),
    [['message', sent.messageId, 'pc', 'task', 'Read the release notes', 'Summarize what changed in 4.2.0.']]);
  assert.equal(inbox.items[0].seq, sent.seq);
  assert.deepEqual(hub.inbox(other.id, {}).items, [], 'another connector is not given it');
  // Acknowledged as any notification: not given again.
  hub.ack(muse.id, { upTo: sent.seq });
  assert.deepEqual(hub.inbox(muse.id, {}).items, []);
  // The answer, naming what it answers; sent again with the same key it is the same message.
  const reply = { to: 'pc', kind: 'note', subject: 'Release notes', body: 'Setup in one command, update, a sturdier relay.', replyTo: sent.messageId, idempotencyKey: key() };
  const answered = hub.messageFromConnector(muse.id, reply);
  assert.deepEqual(hub.messageFromConnector(muse.id, reply), answered);
  failsWith(() => hub.messageFromConnector(muse.id, { ...reply, body: 'Something else.' }), 'idempotency_conflict');
  // A reply to a message this connector was not sent is refused; so is a message to anyone but pc.
  failsWith(() => hub.messageFromConnector(other.id, { ...reply, idempotencyKey: key() }), 'not_found');
  failsWith(() => hub.messageFromConnector(muse.id, { ...reply, replyTo: undefined, to: other.id, idempotencyKey: key() }), 'invalid_input');
  // The owner reads it, with who sent it, and acknowledges it.
  const read = hub.pcInbox();
  assert.deepEqual(read.items.map(item => [item.id, item.from, item.fromName, item.kind, item.replyTo, item.body]),
    [[answered.messageId, muse.id, 'Muse', 'note', sent.messageId, reply.body]]);
  assert.equal(hub.pcAck(read.items[0].seq).acknowledged, 1);
  assert.deepEqual(hub.pcInbox().items, []);
  // What the owner answers names a message of that connector.
  failsWith(() => hub.messageToConnector(other.id, { kind: 'note', subject: 'Thanks', body: 'Noted.', replyTo: answered.messageId }), 'not_found');
  assert.match(hub.messageToConnector(muse.id, { kind: 'note', subject: 'Thanks', body: 'Noted.', replyTo: answered.messageId }).messageId, /^mmsg-/);
  // Every one of these is a line in the audit (the call sent again with its key too, as mesh_task_create's is).
  assert.deepEqual(hub.audit({}).items.filter(line => /message/.test(line.operation) && line.ok).map(line => line.operation),
    ['message_send', 'mesh_message_send', 'mesh_message_send', 'message_ack', 'message_send']);
});

test('messages are held to their size, their kind and their limits, and a revoked connector neither sends nor is sent any', t => {
  const { hub, clock, muse } = hubFixture(t);
  const note = { to: 'pc', kind: 'note', subject: 'S', body: 'B' };
  failsWith(() => hub.messageFromConnector(muse.id, { ...note, kind: 'order', idempotencyKey: key() }), 'invalid_input');
  failsWith(() => hub.messageFromConnector(muse.id, { ...note, subject: 'x'.repeat(LIMITS.subjectChars + 1), idempotencyKey: key() }), 'invalid_input');
  failsWith(() => hub.messageFromConnector(muse.id, { ...note, body: 'é'.repeat(LIMITS.messageBytes / 2 + 1), idempotencyKey: key() }), 'message_too_long');
  // At most so many a day from one connector, and at most so many waiting to be read.
  for (let day = 0; day < LIMITS.unreadMessages / LIMITS.messagesPerDay; day++) {
    for (let index = 0; index < LIMITS.messagesPerDay; index++) hub.messageFromConnector(muse.id, { ...note, idempotencyKey: key() });
    if (day === 0) failsWith(() => hub.messageFromConnector(muse.id, { ...note, idempotencyKey: key() }), 'messages_daily');
    clock.now += 24 * 3600000;
  }
  failsWith(() => hub.messageFromConnector(muse.id, { ...note, idempotencyKey: key() }), 'messages_waiting');
  hub.pcAck(hub.pcInbox({ limit: 200 }).items.at(-1).seq);
  assert.match(hub.messageFromConnector(muse.id, { ...note, idempotencyKey: key() }).messageId, /^mmsg-/, 'read, there is room again');
  // At most so many from this computer waiting for the connector to acknowledge them.
  for (let index = 0; index < LIMITS.unreadMessages; index++) hub.messageToConnector(muse.id, { kind: 'note', subject: 'S', body: 'B' });
  failsWith(() => hub.messageToConnector(muse.id, { kind: 'note', subject: 'S', body: 'B' }), 'messages_waiting');
  hub.revokeConnector(muse.id);
  failsWith(() => hub.messageFromConnector(muse.id, { ...note, idempotencyKey: key() }), 'unauthorized');
  failsWith(() => hub.messageToConnector(muse.id, { kind: 'note', subject: 'S', body: 'B' }), 'unauthorized');
});

test('revoking a connector ends every task it sent that has not ended, and the targets it may send to are the owner\'s to say', t => {
  const { hub, muse, other } = hubFixture(t);
  const task = extra => hub.createTask(muse.id, { target: FIXED_TARGET, title: 'Add a line', instruction: 'Add a line.', idempotencyKey: key(), ...extra });
  const waiting = task(), asked = task(), running = task(), done = task(), theirs = hub.createTask(other.id, { target: FIXED_TARGET, title: 'T', instruction: 'I', idempotencyKey: key() });
  hub.claim(asked.id);
  const attempt = hub.claim(running.id); hub.decide(attempt.id, 'approved', 'owner'); hub.grant(attempt.id, { delegation: 'ask' });
  const finished = hub.claim(done.id); hub.decide(finished.id, 'rejected', 'owner');
  const revoked = hub.revokeConnector(muse.id);
  assert.equal(revoked.tasksCanceled, 3);
  assert.deepEqual([waiting, asked].map(item => [hub.task(item.id).state, hub.task(item.id).reason]), [['canceled', 'connector_revoked'], ['canceled', 'connector_revoked']]);
  // What runs is asked to stop, as any canceled task: the bridge ends it at the step it has come to.
  assert.deepEqual([hub.task(running.id).state, hub.task(running.id).cancelReason], ['working', 'connector_revoked']);
  assert.equal(hub.task(done.id).state, 'rejected', 'what ended stays as it was');
  assert.equal(hub.task(theirs.id).state, 'submitted', 'another connector\'s tasks go on');
  // Allowing: targets this computer can register, for a connector that is not revoked.
  assert.deepEqual(hub.allowConnector(other.id, ['codex@pc', 'claude@pc', 'claude@pc']).allowedTargets, ['codex@pc', 'claude@pc']);
  assert.deepEqual(hub.store.connector(other.id).allowedTargets, ['codex@pc', 'claude@pc']);
  failsWith(() => hub.allowConnector(other.id, ['gemini-web']), 'invalid_input');
  failsWith(() => hub.allowConnector(muse.id, ['codex@pc']), 'connector_revoked');
  failsWith(() => hub.allowConnector('mconn-none', ['codex@pc']), 'not_found');
});

test('a Mesh database of the format before is taken over as it is, with its connectors, targets and tasks', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-format-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const file = path.join(directory, 'mesh.sqlite');
  // Format 2 as 4.2.0 writes it: the tables of then, a connector, a target and a task, and its number.
  const before = new DatabaseSync(file);
  before.exec([
    'CREATE TABLE connectors (id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, allowed_targets TEXT NOT NULL CHECK(json_valid(allowed_targets)), created_at INTEGER NOT NULL, revoked_at INTEGER, last_seq INTEGER NOT NULL DEFAULT 0);',
    'CREATE TABLE targets (id TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL, project_id TEXT NOT NULL, isolation TEXT NOT NULL, description TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 0, gate TEXT CHECK(gate IS NULL OR json_valid(gate)), version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);',
    'CREATE TABLE tasks (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, requester TEXT NOT NULL, target TEXT NOT NULL, title TEXT NOT NULL, instruction TEXT NOT NULL, state TEXT NOT NULL, deadline INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, cancel_at INTEGER, cancel_reason TEXT, reason TEXT, result TEXT CHECK(result IS NULL OR json_valid(result)), note TEXT, note_withheld INTEGER NOT NULL DEFAULT 0, current_attempt TEXT);',
    'CREATE TABLE notifications (recipient TEXT NOT NULL, seq INTEGER NOT NULL, task_id TEXT NOT NULL, event TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)), created_at INTEGER NOT NULL, delivered_at INTEGER, acked_at INTEGER, PRIMARY KEY (recipient, seq));',
    "INSERT INTO connectors(id,name,token_hash,allowed_targets,created_at) VALUES('mconn-1','Muse','h','[\"codex@pc\"]',1);",
    "INSERT INTO targets(id,provider,model,project_id,isolation,description,enabled,gate,created_at,updated_at) VALUES('codex@pc','codex','gpt','p','worktree','d',1,'{\"enabled\":true}',1,1);",
    "INSERT INTO tasks(id,requester,target,title,instruction,state,deadline,created_at,updated_at) VALUES('mtask-1','mconn-1','codex@pc','T','I','submitted',9999999999999,1,1);",
    'PRAGMA user_version=2;'].join('\n'));
  before.close();
  const store = new MeshStore(file);
  t.after(() => { try { store.close(); } catch {} });
  assert.equal(store.db.prepare('PRAGMA user_version').get().user_version, MESH_FORMAT);
  assert.equal(MESH_FORMAT, 4);
  assert.equal(store.connector('mconn-1').name, 'Muse'); assert.equal(store.target('codex@pc').enabled, true); assert.equal(store.task('mtask-1').state, 'submitted');
  // What format 3 adds is there and works.
  const hub = new MeshHub({ store, clock: () => Date.parse('2026-11-29T09:00:00Z') });
  assert.match(hub.messageFromConnector('mconn-1', { to: 'pc', kind: 'note', subject: 'S', body: 'B', idempotencyKey: 'k' }).messageId, /^mmsg-/);
  store.close();
  // Opened again, it is format 4 as it is.
  const again = new MeshStore(file);
  assert.equal(again.db.prepare('PRAGMA user_version').get().user_version, 4); assert.equal(again.unreadMessages(0, 10).length, 1);
  again.close();
});

test('devmate mesh inbox is read at a terminal: run by a program, its output going elsewhere, it shows nothing; what it shows there counts as read', async t => {
  const { main } = await import('../runtime/cli.mjs');
  const instance = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-inbox-'));
  t.after(() => fs.rmSync(instance, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  let said = '';
  const stderr = { write: text => { said += text; } }, stdout = { write: () => {}, isTTY: false };
  assert.equal(await main(['mesh', 'inbox', '--instance', instance], { stdout, stderr, env: {} }), 1);
  assert.match(said, /devmate mesh inbox shows what Mesh connectors sent to the owner, at a terminal: it is not read by a program or an agent of this computer/);
  // At a terminal it shows what came (the output the command line writes through is still the terminal's).
  const asked = [], waiting = [];
  const clientFactory = () => ({ call: async (operation, input) => { asked.push([operation, input]); return operation === 'mesh.ack' ? { acknowledged: waiting.length, upTo: input.upTo } : { items: [...waiting] }; } });
  const terminal = { write: () => {}, isTTY: true };
  assert.equal(await main(['mesh', 'inbox', '--instance', instance], { stdout: terminal, stderr, env: {}, clientFactory }), 0, said);
  assert.deepEqual(asked, [['mesh.inbox', {}]], 'nothing to mark as read');
  // What it showed from the first one on is read: up to the last it showed, not what came after.
  waiting.push({ seq: 4, subject: 'A' }, { seq: 7, subject: 'B' });
  asked.length = 0; said = '';
  assert.equal(await main(['mesh', 'inbox', '--instance', instance], { stdout: terminal, stderr, env: {}, clientFactory }), 0, said);
  assert.deepEqual(asked, [['mesh.inbox', {}], ['mesh.ack', { upTo: 7 }]]);
  assert.match(said, /Marked as read up to 7\./);
  // From a number on, what came before it was not shown: nothing is marked.
  asked.length = 0; said = '';
  assert.equal(await main(['mesh', 'inbox', '--after', '5', '--instance', instance], { stdout: terminal, stderr, env: {}, clientFactory }), 0, said);
  assert.deepEqual(asked, [['mesh.inbox', { after: 5 }]]);
  assert.match(said, /devmate mesh ack <seq>/);
});

test('the owner\'s message commands: at this computer only, nothing that holds a path or a credential leaves it, and the inbox is the owner\'s', async t => {
  const { box, muse } = await runtime(t);
  const send = input => box.service.call('mesh.message.send', { connectorId: muse.id, kind: 'task', subject: 'Look at the changelog', body: 'Summarize it.', ...input }, local);
  const sent = await send();
  assert.equal(box.hub.inbox(muse.id, {}).items.find(item => item.event === 'message').messageId, sent.messageId);
  // What leaves this computer is checked: a path, a credential, refused and not sent.
  for (const body of ['Look at ' + path.join(os.homedir(), 'notes.md'), 'The key is sk-' + 'a'.repeat(40) + '.']) {
    await assert.rejects(send({ body }), error => error.code === 'message_withheld');
  }
  assert.equal(box.hub.inbox(muse.id, {}).items.filter(item => item.event === 'message').length, 1, 'nothing more was sent');
  // A connected client reaches none of it, in either direction.
  for (const [operation, input] of [['mesh.message.send', { connectorId: muse.id, kind: 'note', subject: 'S', body: 'B' }], ['mesh.inbox', {}], ['mesh.ack', { upTo: 1 }], ['mesh.connector.allow', { connectorId: muse.id, targets: ['claude@pc'] }]]) {
    await assert.rejects(box.service.call(operation, input, connected), error => error.code === 'forbidden', operation);
  }
  box.hub.messageFromConnector(muse.id, { to: 'pc', kind: 'note', subject: 'Done', body: 'Here is the summary.', replyTo: sent.messageId, idempotencyKey: 'k1' });
  const inbox = await box.service.call('mesh.inbox', {}, local);
  assert.deepEqual(inbox.items.map(item => [item.subject, item.replyTo]), [['Done', sent.messageId]]);
  assert.equal((await box.service.call('mesh.ack', { upTo: inbox.items[0].seq }, local)).acknowledged, 1);
  assert.deepEqual((await box.service.call('mesh.connector.allow', { connectorId: muse.id, targets: ['codex@pc', 'claude@pc'] }, local)).allowedTargets, ['codex@pc', 'claude@pc']);
  // Revoked through the owner's command: what it sent and has not ended ends.
  const task = box.hub.createTask(muse.id, { target: 'codex@pc', title: 'T', instruction: 'I', idempotencyKey: 'k2' });
  await box.service.call('mesh.connector.revoke', { connectorId: muse.id }, local);
  assert.equal(box.hub.task(task.id).state, 'canceled');
});
