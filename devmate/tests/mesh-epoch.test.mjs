import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MeshStore, MESH_FORMAT } from '../runtime/mesh/store.mjs';
import { MeshHub, FIXED_TARGET } from '../runtime/mesh/core.mjs';

// The epoch of the Hub (MESH.md): where mesh.sqlite was put back from a copy or made anew, a connector that asks for a
// task it sent before is told that the task is gone with that (task_epoch_void), not merely that there is none.

function place(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-epoch-')), file = path.join(directory, 'mesh.sqlite');
  const open = [];
  const hubOn = () => { const store = new MeshStore(file); open.push(store); return new MeshHub({ store }); };
  const closeAll = () => { for (const store of open.splice(0)) { try { store.close(); } catch {} } };
  t.after(() => { closeAll(); fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  return { directory, file, hubOn, closeAll };
}
let keys = 0;
const send = (hub, connector) => hub.createTask(connector.id, { target: FIXED_TARGET, title: 'Add a line', instruction: 'Add a line.', idempotencyKey: 'e' + (++keys) });

test('a Hub put back from a copy begins a new epoch: the tasks sent after the copy are void, and said so; the others are there', async t => {
  const { file, hubOn, closeAll } = place(t);
  let hub = hubOn();
  hub.setTarget({ projectId: 'project-x', model: 'gpt-test', description: 'Codex', gate: { enabled: true } });
  const muse = hub.addConnector({ name: 'Muse' });
  const kept = send(hub, muse);
  assert.deepEqual([hub.epoch(), hub.targetsFor(muse.id).epoch, hub.inbox(muse.id, {}).epoch], [1, 1, 1]);
  closeAll();
  const copy = file + '.copy';
  fs.copyFileSync(file, copy);
  hub = hubOn();
  // (Ids carry the time they were made: one made after the copy.)
  await new Promise(resolve => setTimeout(resolve, 5));
  const lost = send(hub, muse);
  closeAll();
  // The owner puts the copy back.
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(file + suffix, { force: true });
  fs.copyFileSync(copy, file);
  await new Promise(resolve => setTimeout(resolve, 5));
  hub = hubOn();
  assert.equal(hub.epoch(), 2);
  assert.equal(hub.getTask(muse.id, kept.id).id, kept.id);
  assert.throws(() => hub.getTask(muse.id, lost.id), error => error.code === 'task_epoch_void' && /epoch 2/.test(error.message));
  assert.throws(() => hub.cancelTask(muse.id, { taskId: lost.id, idempotencyKey: 'c1' }), { code: 'task_epoch_void' });
  // An id of the new epoch that is not here is no task, as before; another connector's task is not said to exist.
  await new Promise(resolve => setTimeout(resolve, 5));
  const other = hub.addConnector({ name: 'Other' });
  const theirs = send(hub, other);
  assert.throws(() => hub.getTask(muse.id, theirs.id), { code: 'not_found' });
  assert.throws(() => hub.getTask(muse.id, 'mtask-' + Date.now().toString(36).padStart(9, '0') + 'aaaaaaaaaaaa'), { code: 'not_found' });
  // Opened again as it was left: the same epoch.
  closeAll();
  assert.equal(hubOn().epoch(), 2);
  // Made anew: the next one.
  closeAll();
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(file + suffix, { force: true });
  assert.equal(hubOn().epoch(), 3);
});

test('a Hub of format 3 is taken over as it is, with the columns of 4 added, in its first epoch', t => {
  const { file, hubOn, closeAll } = place(t);
  let hub = hubOn();
  hub.setTarget({ projectId: 'project-x', model: 'gpt-test', description: 'Codex', gate: { enabled: true } });
  const muse = hub.addConnector({ name: 'Muse' }), task = send(hub, muse);
  closeAll();
  fs.rmSync(path.join(path.dirname(file), 'mesh-epoch.json'));
  // What a database of format 3 has.
  const db = new DatabaseSync(file);
  db.exec("ALTER TABLE tasks DROP COLUMN quota_until; ALTER TABLE tasks DROP COLUMN detail; ALTER TABLE attempts DROP COLUMN retry_of; DELETE FROM settings WHERE key='epoch'; PRAGMA user_version=3;");
  db.close();
  hub = hubOn();
  assert.equal(hub.store.db.prepare('PRAGMA user_version').get().user_version, MESH_FORMAT);
  assert.deepEqual([hub.getTask(muse.id, task.id).state, hub.epoch()], ['submitted', 1]);
  assert.ok(hub.store.db.prepare('SELECT quota_until, detail FROM tasks').all().length === 1);
});
