import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensureInstanceDirectory, inspectInstance, ownerAccount, parseDacl, protectInstance, writableByOthers } from '../runtime/platform/instance-acl.mjs';
import { startRuntime } from '../runtime/main.mjs';

// The instance directory is its owner's alone on Windows: a protected DACL of the owner and the system, and nothing
// below it that names another account. Real icacls on folders of a temporary directory.
const WINDOWS = process.platform === 'win32';
const icacls = (...args) => spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe'), args, { encoding: 'utf8', windowsHide: true });
// The DACL of a path as SDDL (icacls /save writes UTF-16).
const dacl = target => {
  const file = path.join(os.tmpdir(), 'acl-' + process.pid + '-' + Math.random().toString(16).slice(2));
  icacls(target, '/save', file);
  try { return parseDacl(fs.readFileSync(file).toString('utf16le').split(/\r?\n/)[1]); } finally { fs.rmSync(file, { force: true }); }
};
const sids = entries => [...new Set(entries.map(entry => entry.sid))].sort();
// A folder of its own for a test, removed afterwards (after: what has to happen before, a runtime's stop).
const temp = (t, before) => { const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-acl-'))); t.after(async () => { await before?.(); icacls(folder, '/reset', '/T', '/C', '/Q'); fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }); return folder; };

test('the instance directory is set to its owner and the system alone, what was granted to others is taken away by SID, and doing it again changes nothing', { skip: !WINDOWS }, t => {
  const root = path.join(temp(t), 'instance');
  fs.mkdirSync(path.join(root, 'clients'), { recursive: true });
  fs.writeFileSync(path.join(root, 'owner-token'), 'x');
  // Granted besides what it inherits: Users may read it, Everyone may read, and Authenticated Users are denied writing.
  icacls(root, '/grant', '*S-1-5-32-545:(OI)(CI)(RX)', '*S-1-1-0:(R)');
  icacls(root, '/deny', '*S-1-5-11:(W)');
  const me = ownerAccount();
  const first = protectInstance(root);
  assert.deepEqual([first.protected, first.changed], [true, true], JSON.stringify(first));
  assert.ok(first.previously.length > 0, 'it says who could read it before');
  const top = dacl(root);
  assert.deepEqual([top.protected, sids(top.entries)], [true, [me.sid, 'S-1-5-18'].sort()]);
  for (const below of [path.join(root, 'owner-token'), path.join(root, 'clients')]) assert.deepEqual(sids(dacl(below).entries), [me.sid, 'S-1-5-18'].sort(), below);
  assert.deepEqual(protectInstance(root), { protected: true, changed: false, previously: [] });
  assert.deepEqual(inspectInstance(root), { protected: true });
});

test('below the instance directory, what names another account inherits from it again: a file of a folder that is executed, and a file brought in from elsewhere', { skip: !WINDOWS }, t => {
  const folder = temp(t), root = path.join(folder, 'instance');
  ensureInstanceDirectory(root);
  fs.mkdirSync(path.join(root, 'clients'));
  fs.writeFileSync(path.join(root, 'clients', 'devmate-mcp.mjs'), '// launcher');
  icacls(path.join(root, 'clients', 'devmate-mcp.mjs'), '/grant', '*S-1-5-32-545:(M)');
  // Moved in, it keeps the permissions of the folder it was made in.
  const outside = path.join(folder, 'brought.json'); fs.writeFileSync(outside, '{}'); icacls(outside, '/grant', '*S-1-5-32-545:(R)');
  fs.renameSync(outside, path.join(root, 'config.json'));
  const found = inspectInstance(root);
  assert.equal(found.protected, false);
  assert.deepEqual(found.paths.sort(), [path.join(root, 'clients', 'devmate-mcp.mjs'), path.join(root, 'config.json')].sort());
  const fixed = protectInstance(root);
  assert.deepEqual([fixed.protected, fixed.changed], [true, true], JSON.stringify(fixed));
  assert.deepEqual(inspectInstance(root), { protected: true });
});

test('an instance directory that is made is its owner\'s at once; one that is there is left as it is until the runtime starts', { skip: !WINDOWS }, t => {
  const folder = temp(t), made = path.join(folder, 'new', 'instance');
  ensureInstanceDirectory(made);
  assert.deepEqual(inspectInstance(made), { protected: true });
  const there = path.join(folder, 'there'); fs.mkdirSync(there);
  ensureInstanceDirectory(there);
  assert.equal(dacl(there).protected, false, 'not touched: the runtime sets it at its start');
});

test('the folder an instance lies in is said to be writable by others where an account other than the owner, the system and Administrators may create in it', { skip: !WINDOWS }, t => {
  const folder = temp(t), parent = path.join(folder, 'parent'), root = path.join(parent, 'instance');
  // (A folder made by Node carries copies of its parent's entries of its own: they go first.)
  fs.mkdirSync(parent); icacls(parent, '/reset'); icacls(parent, '/inheritance:r', '/grant:r', '*' + ownerAccount().sid + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F');
  ensureInstanceDirectory(root);
  assert.deepEqual(writableByOthers(parent), []);
  icacls(parent, '/grant', '*S-1-5-32-545:(RX)', '*S-1-5-11:(OI)(CI)(M)');
  assert.equal(writableByOthers(parent).length, 1, 'Authenticated Users may write, Users may only read: ' + writableByOthers(parent).join(', '));
});

test('a runtime makes its instance directory its owner\'s alone before it writes the owner key, and doctor says so', { skip: !WINDOWS }, async t => {
  let runtime;
  const root = path.join(temp(t, () => runtime?.stop()), 'instance');
  fs.mkdirSync(root);
  icacls(root, '/grant', '*S-1-5-32-545:(OI)(CI)(RX)');
  runtime = await startRuntime({ instanceRoot: root, port: 0, connectionFactory: () => ({ async start() {}, async stop() {}, status() { return { kind: 'local', status: 'ready' }; } }) });
  assert.deepEqual(inspectInstance(root), { protected: true });
  assert.deepEqual(sids(dacl(path.join(root, 'owner-token')).entries), [ownerAccount().sid, 'S-1-5-18'].sort());
  const report = await runtime.service.call('runtime.doctor', {}, { id: 'owner', surface: 'local' });
  const instance = JSON.stringify(report.checks.filter(item => item.id === 'instance'));
  assert.match(instance, /readable by you and the system only/, instance);
  assert.match(instance, /Until this start it was readable by/, instance);
});
