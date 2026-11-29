import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { acl, copyPermissions, ensureInstanceDirectory, inspectInstance, ownerAccount, parseDacl, protectInstance, rightsMask, writableByOthers } from '../runtime/platform/instance-acl.mjs';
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
  // (Denied writing, its owner could not list it until it was set: that who could read what is in it was not all seen
  // is said as well.)
  assert.match(first.notSeen, /icacls could not read the permissions of everything in/);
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
  assert.deepEqual(writableByOthers(parent, root), { known: true, sids: [], names: [] });
  // Users may only read; Everyone may write only what is made in it (IO); Authenticated Users may write; a deny is no grant.
  icacls(parent, '/grant', '*S-1-5-32-545:(RX)', '*S-1-5-11:(OI)(CI)(M)', '*S-1-1-0:(OI)(CI)(IO)(M)');
  icacls(parent, '/deny', '*S-1-5-32-546:(W)');
  assert.deepEqual(writableByOthers(parent, root).sids, ['S-1-5-11']);
  assert.deepEqual([rightsMask('FA'), rightsMask('0x1301bf'), rightsMask('GRGX'), rightsMask('ZZ')], [0x1f01ff, 0x1301bf, 0xa0000000, 0xffffffff]);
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
  // What to renew: the clients' and connectors' credentials among it.
  assert.match(instance, /devmate client revoke <name>, then devmate client add <name>/); assert.match(instance, /devmate mesh connector revoke/);
});

// The owner of a file can always read and change its permissions, unless an entry for OWNER RIGHTS (S-1-3-4) says
// otherwise: with one that denies reading them, and one that denies it to the owner, icacls cannot read that file.
const unreadable = file => icacls(file, '/deny', '*S-1-3-4:(RC)', '*' + ownerAccount().sid + ':(RC)');

test('a file whose permissions cannot be read leaves the instance not known, never protected, and nothing is reset in the dark', { skip: !WINDOWS }, t => {
  const root = path.join(temp(t), 'instance');
  ensureInstanceDirectory(root);
  fs.mkdirSync(path.join(root, 'clients'));
  fs.writeFileSync(path.join(root, 'clients', 'devmate-mcp.mjs'), '// launcher');
  assert.deepEqual(inspectInstance(root), { protected: true });
  unreadable(path.join(root, 'clients', 'devmate-mcp.mjs'));
  const found = inspectInstance(root);
  assert.deepEqual([found.protected, found.unknown], [false, true], JSON.stringify(found));
  const kept = protectInstance(root);
  assert.deepEqual([kept.protected, kept.unknown], [false, true], JSON.stringify(kept));
  // Directly in the instance directory as well.
  fs.rmSync(path.join(root, 'clients', 'devmate-mcp.mjs'), { force: true });
  fs.writeFileSync(path.join(root, 'config.json'), '{}'); unreadable(path.join(root, 'config.json'));
  assert.deepEqual([inspectInstance(root).protected, inspectInstance(root).unknown], [false, true]);
  fs.rmSync(path.join(root, 'config.json'), { force: true });
  assert.deepEqual(inspectInstance(root), { protected: true });
});

// What icacls and PowerShell say, as a test makes them say it: the rest is the real programs.
function saying(t, change) {
  const real = acl.run;
  t.after(() => { acl.run = real; });
  acl.run = (file, args, input) => change(file, args, input, () => real(file, args, input)) ?? real(file, args, input);
}

test('what icacls leaves out of what it read, or a failure it reports, is not known: the instance is not said to be protected', { skip: !WINDOWS }, t => {
  const root = path.join(temp(t), 'instance');
  ensureInstanceDirectory(root);
  fs.writeFileSync(path.join(root, 'owner-token'), 'x'); fs.writeFileSync(path.join(root, 'route.key'), 'y');
  let mode = 'omit';
  saying(t, (file, args, input, real) => {
    if (file !== 'icacls.exe' || !args.includes('/save') || !args[0].endsWith('*')) return null;
    if (mode === 'fail') return { ok: false, said: 'Accesso negato.' };
    // Written, said to be done, and route.key left out of it.
    const result = real(), saved = args[args.indexOf('/save') + 1];
    const lines = fs.readFileSync(saved).toString('utf16le').split(/\r?\n/), kept = [];
    for (let at = 0; at + 1 < lines.length; at += 2) if (lines[at] && lines[at] !== 'route.key') kept.push(lines[at], lines[at + 1]);
    fs.writeFileSync(saved, Buffer.from(kept.join('\r\n') + '\r\n', 'utf16le'));
    return result;
  });
  const omitted = inspectInstance(root);
  assert.deepEqual([omitted.protected, omitted.unknown], [false, true]);
  assert.match(omitted.reason, /left out 1 item\(s\).*route\.key/);
  mode = 'fail';
  const failed = inspectInstance(root);
  assert.deepEqual([failed.protected, failed.unknown], [false, true]);
  assert.match(failed.reason, /Accesso negato/);
});

test('what another account owns in the instance is said, and taken back; the owner is judged by its SID', { skip: !WINDOWS }, t => {
  const root = path.join(temp(t), 'instance');
  ensureInstanceDirectory(root);
  fs.writeFileSync(path.join(root, 'owner-token'), 'x');
  const stranger = 'S-1-5-21-1111111111-2222222222-3333333333-1015', setowner = [];
  let owned = 'stranger';
  saying(t, (file, args, input) => {
    if (file === 'icacls.exe' && args.includes('/setowner')) { setowner.push(args[0]); if (owned === 'stranger') owned = 'taken'; return { ok: owned !== 'stuck', said: '' }; }
    if (!file.endsWith('powershell.exe') || !/GetOwner/.test(args.join(' '))) return null;
    const paths = input.trim().split('\n').map(line => Buffer.from(line, 'base64').toString('utf8'));
    // The instance directory itself is the stranger's until it is taken back; elevated programs of the owner make what
    // Administrators own.
    return { ok: true, said: paths.map(item => item === root && owned !== 'taken' ? stranger : item === root ? ownerAccount().sid : 'S-1-5-32-544').join('\r\n') + '\r\n' };
  });
  const found = inspectInstance(root);
  assert.deepEqual([found.protected, found.others], [false, [stranger]], JSON.stringify(found));
  const fixed = protectInstance(root);
  assert.deepEqual([fixed.protected, fixed.changed, fixed.previously, setowner], [true, true, [stranger], [root]], JSON.stringify(fixed));
  // Where it cannot be taken back, it is said.
  owned = 'stuck';
  const stuck = protectInstance(root);
  assert.deepEqual([stuck.protected, /could not be taken back/.test(stuck.reason)], [false, true], JSON.stringify(stuck));
});

// The computer's built-in Administrator (RID 500, the account GitHub's Windows runners run as) is written by icacls under
// the alias LA, not by its SID. Owner and system alone are its instance all the same.
test('an owner that is the computer\'s built-in Administrator, which icacls writes as LA, is the owner: its instance is its own', { skip: !WINDOWS }, async t => {
  // Which account that is, as Windows lists its accounts (another way than the one DevMate asks).
  const listed = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
    "(Get-CimInstance Win32_UserAccount -Filter 'LocalAccount=True' | Where-Object { $_.SID -like '*-500' }).SID"], { encoding: 'utf8', windowsHide: true });
  const administrator = /S-1-5-21-[0-9-]+-500/.exec(listed.stdout)?.[0];
  assert.ok(administrator, 'the built-in Administrator: ' + listed.stdout + listed.stderr);
  assert.deepEqual(parseDacl('D:P(A;OICI;FA;;;LA)(A;OICI;FA;;;SY)').entries.map(entry => entry.sid), [administrator, 'S-1-5-18']);
  // An alias Windows does not know here (the groups of a domain, on a computer in none) is nobody's SID.
  assert.equal(parseDacl('D:(A;;FA;;;ZZ)').entries[0].sid, 'ZZ');
  // A look at an instance as it goes for that account: whoami names it, icacls writes it as LA, and it owns what it made.
  // (A module of its own: the account a module found is kept for as long as it runs.)
  const root = path.join(temp(t), 'instance');
  ensureInstanceDirectory(root);
  fs.writeFileSync(path.join(root, 'owner-token'), 'x'); fs.mkdirSync(path.join(root, 'clients')); fs.writeFileSync(path.join(root, 'clients', 'devmate-mcp.mjs'), '// launcher');
  const me = ownerAccount(), its = await import('../runtime/platform/instance-acl.mjs?as-the-built-in-administrator');
  const real = its.acl.run, asked = [];
  t.after(() => { its.acl.run = real; });
  its.acl.run = (file, args, input) => {
    // (An account of this computer: whoami names the computer as its domain.)
    if (file === 'whoami.exe') return { ok: true, said: '"' + (process.env.COMPUTERNAME || os.hostname()).toLowerCase() + '\\administrator","' + administrator + '"\r\n' };
    if (/RawSecurityDescriptor/.test(args.join(' '))) asked.push(args.join(' '));
    const result = real(file, args, input);
    if (file === 'icacls.exe' && args.includes('/save')) {
      const saved = args[args.indexOf('/save') + 1];
      if (fs.existsSync(saved)) fs.writeFileSync(saved, Buffer.from(fs.readFileSync(saved).toString('utf16le').split(';;;' + me.sid + ')').join(';;;LA)'), 'utf16le'));
    }
    return file.endsWith('powershell.exe') && /GetOwner/.test(args.join(' ')) ? { ...result, said: result.said.split(me.sid).join(administrator) } : result;
  };
  assert.deepEqual(its.inspectInstance(root), { protected: true });
  assert.deepEqual(its.protectInstance(root), { protected: true, changed: false, previously: [] });
  assert.equal(its.protectFolder(path.join(root, 'clients')), true);
  // Its own SID says what LA stands for: nothing was run to ask.
  assert.deepEqual(asked, []);
});

test('what a file below the instance granted another account is said, also where the instance directory itself names only its owner and the system', { skip: !WINDOWS }, t => {
  const folder = temp(t), parent = path.join(folder, 'parent'), root = path.join(parent, 'instance');
  // The instance directory inherits from a folder of the owner and the system alone: it names nobody else, and is not
  // protected (so it is set anew), while a credential in it may be read by Users. (A folder made by Node carries copies
  // of its parent's entries of its own, Administrators' among them where its parent has one: they go first.)
  fs.mkdirSync(parent); icacls(parent, '/reset'); icacls(parent, '/inheritance:r', '/grant:r', '*' + ownerAccount().sid + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F');
  fs.mkdirSync(root); fs.mkdirSync(path.join(root, 'clients'));
  assert.deepEqual([dacl(root).protected, sids(dacl(root).entries)], [false, [ownerAccount().sid, 'S-1-5-18'].sort()], 'the instance directory names only its owner and the system');
  fs.writeFileSync(path.join(root, 'clients', 'credentials.json'), '{}'); icacls(path.join(root, 'clients', 'credentials.json'), '/grant', '*S-1-5-32-545:(R)');
  const fixed = protectInstance(root);
  assert.deepEqual([fixed.protected, fixed.changed, fixed.previously], [true, true, ['S-1-5-32-545']], JSON.stringify(fixed));
  assert.deepEqual(inspectInstance(root), { protected: true });
});

test('what another account owned is looked at again once it is taken back: a grant its owner made meanwhile does not stay', { skip: !WINDOWS }, t => {
  const root = path.join(temp(t), 'instance');
  ensureInstanceDirectory(root);
  const file = path.join(root, 'owner-token'); fs.writeFileSync(file, 'x');
  const stranger = 'S-1-5-21-1111111111-2222222222-3333333333-1015';
  let owned = 'stranger';
  saying(t, (program, args, input, real) => {
    // Its owner grants Users reading it just before DevMate takes it back (an owner may change the permissions).
    if (program === 'icacls.exe' && args.includes('/setowner')) { if (owned === 'stranger') { icacls(file, '/grant', '*S-1-5-32-545:(R)'); owned = 'taken'; } return { ok: true, said: '' }; }
    if (!program.endsWith('powershell.exe') || !/GetOwner/.test(args.join(' '))) return null;
    const paths = input.trim().split('\n').map(line => Buffer.from(line, 'base64').toString('utf8'));
    return { ok: true, said: paths.map(item => item === file && owned === 'stranger' ? stranger : ownerAccount().sid).join('\r\n') + '\r\n' };
  });
  const fixed = protectInstance(root);
  assert.deepEqual([fixed.protected, fixed.previously.sort()], [true, ['S-1-5-32-545', stranger].sort()], JSON.stringify(fixed));
  assert.deepEqual(sids(dacl(file).entries), [ownerAccount().sid, 'S-1-5-18'].sort());
});

test('what another account makes in the instance while the instance is taken back from it is its own too, and taken back as well', { skip: !WINDOWS }, t => {
  const root = path.join(temp(t), 'instance');
  ensureInstanceDirectory(root);
  fs.writeFileSync(path.join(root, 'owner-token'), 'x');
  const stranger = 'S-1-5-21-1111111111-2222222222-3333333333-1015', late = path.join(root, 'late.json'), owners = new Map([[root, stranger]]), setowner = [];
  saying(t, (program, args, input) => {
    if (program === 'icacls.exe' && args.includes('/setowner')) {
      setowner.push(args[0]);
      // Just before the directory is its owner's again, its earlier owner makes a file in it, of its own.
      if (args[0] === root && !fs.existsSync(late)) { fs.writeFileSync(late, '{}'); owners.set(late, stranger); }
      owners.delete(args[0]);
      return { ok: true, said: '' };
    }
    if (!program.endsWith('powershell.exe') || !/GetOwner/.test(args.join(' '))) return null;
    const paths = input.trim().split('\n').map(line => Buffer.from(line, 'base64').toString('utf8'));
    return { ok: true, said: paths.map(item => owners.get(item) || ownerAccount().sid).join('\r\n') + '\r\n' };
  });
  const fixed = protectInstance(root);
  assert.deepEqual([fixed.protected, setowner], [true, [root, late]], JSON.stringify(fixed));
});

// A file made where nothing is inherited gets the account's default permissions as entries of its own (the owner, the
// system, the logon session), in the order the account lists them; a DACL that .NET writes has its own order.
test('permissions of its own are given to the file written in its place, also where .NET writes them in another order', { skip: !WINDOWS }, t => {
  // (A folder made by Node carries copies of its parent's entries of its own, which it would hand down: they go first.)
  const folder = temp(t);
  icacls(folder, '/reset'); icacls(folder, '/inheritance:r', '/grant:r', '*' + ownerAccount().sid + ':F', '*S-1-5-18:F');
  const from = path.join(folder, 'settings.json'), to = path.join(folder, 'settings.json.next');
  fs.writeFileSync(from, '{}'); fs.writeFileSync(to, '{}');
  const own = dacl(from);
  assert.ok(own.entries.length >= 2 && own.entries.every(entry => !/ID/.test(entry.flags)), 'its permissions are its own: ' + JSON.stringify(own));
  assert.equal(copyPermissions(from, to), true);
  const copy = dacl(to), key = entries => entries.map(entry => JSON.stringify(entry)).sort();
  assert.deepEqual([copy.protected, key(copy.entries)], [own.protected, key(own.entries)]);
  // The same entries as inherited ones, where its folder hands them down (as on GitHub's runner, which then drops the
  // copies of its own): the same access, given. One more account than it had is not.
  let readBack = null;
  saying(t, (program, args, input, real) => {
    if (program !== 'icacls.exe' || !args.includes('/save') || args[0] !== to || !readBack) return null;
    const result = real(), saved = args[args.indexOf('/save') + 1], lines = fs.readFileSync(saved).toString('utf16le').split(/\r?\n/);
    lines[1] = readBack(lines[1]); fs.writeFileSync(saved, Buffer.from(lines.join('\r\n'), 'utf16le'));
    return result;
  });
  readBack = sddl => sddl.replace(/\(A;;/g, '(A;ID;');
  assert.equal(copyPermissions(from, to), true);
  readBack = sddl => sddl.replace(/\(A;;/g, '(A;ID;') + '(A;ID;FR;;;S-1-5-32-545)';
  const more = [];
  assert.equal(copyPermissions(from, to, more), false);
  assert.match(more.join(' '), /the file written in its place has other permissions: .*S-1-5-32-545/);
  readBack = null;
  // Where they cannot be given, why is said: what PowerShell said, or what each file holds.
  saying(t, (program, args) => program.endsWith('powershell.exe') && /SetAccessControl/.test(args.join(' ')) ? { ok: false, said: 'Exception calling "SetAccessControl": the process cannot access the file' } : null);
  const why = [];
  assert.equal(copyPermissions(from, to, why), false);
  assert.match(why.join(' '), /^PowerShell did not set them: Exception calling "SetAccessControl"/);
});

test('a failure while the permissions are looked at, the removal of icacls\' own file among them, is said and never thrown', { skip: !WINDOWS }, t => {
  const root = path.join(temp(t), 'instance');
  ensureInstanceDirectory(root);
  const rmSync = fs.rmSync;
  t.after(() => { fs.rmSync = rmSync; });
  fs.rmSync = (file, ...rest) => { if (path.basename(String(file)).startsWith('.acl-')) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); return rmSync(file, ...rest); };
  assert.deepEqual(inspectInstance(root), { protected: true });
  assert.equal(protectInstance(root).protected, true);
  fs.rmSync = rmSync;
  for (const left of fs.readdirSync(root).filter(name => name.startsWith('.acl-'))) fs.rmSync(path.join(root, left), { force: true });
  // An error that nobody expects, from one of the programs.
  saying(t, (file, args) => { if (file === 'icacls.exe' && args.includes('/save')) throw new Error('nobody expected this'); return null; });
  assert.deepEqual([inspectInstance(root).protected, inspectInstance(root).unknown], [false, true]);
  assert.deepEqual([protectInstance(root).protected, protectInstance(root).unknown], [false, true]);
});