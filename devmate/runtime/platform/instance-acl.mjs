import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { UTF8_OUTPUT } from './tools.mjs';

// The instance directory holds what makes a caller the owner of this DevMate: the owner key, the clients'
// credentials, the keys of its public addresses, its database. Only its owner may read it.
//
// On Windows its permissions are otherwise those of the profile it lives in, and they are not the owner's alone: other
// accounts of the same computer can be given read access there (a coding agent's sandbox users are: Codex's elevated
// sandbox grants its group read access to the folders of the profile, the instance's among them). Every start of the
// runtime therefore sets the instance directory to a protected DACL that names the owner and the system and nobody
// else (not Administrators either: the owner's own elevated programs run as the owner), and whatever below it names
// another account is reset to inherit from it. Elsewhere the directory is 0700, as it always was.
//
// What is judged is always a SID, never the name of an account (names are in the language of the system, and are only
// said to the owner). What could not be looked at (icacls failed, or what it wrote leaves out something that is there)
// is not known, and what is not known is never said to be safe.
const WINDOWS = process.platform === 'win32';
const SYSTEM = 'S-1-5-18', ADMINISTRATORS = 'S-1-5-32-544';
const system32 = (...parts) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', ...parts);
// The programs this module runs, in one place (a test replaces one of them to see what DevMate does with what it says).
export const acl = {
  run(file, args, input) {
    const result = spawnSync(system32(file), args, { windowsHide: true, encoding: 'utf8', timeout: 30000, ...(input !== undefined ? { input } : {}) });
    return { ok: result.status === 0, said: String(result.stdout || '') + String(result.stderr || '') };
  }
};
const POWERSHELL = path.join('WindowsPowerShell', 'v1.0', 'powershell.exe');
// The SID aliases SDDL writes for well-known accounts and groups.
const ALIASES = { SY: SYSTEM, BA: ADMINISTRATORS, BU: 'S-1-5-32-545', BG: 'S-1-5-32-546', PU: 'S-1-5-32-547', AO: 'S-1-5-32-548', SO: 'S-1-5-32-549',
  PO: 'S-1-5-32-550', BO: 'S-1-5-32-551', RE: 'S-1-5-32-552', RU: 'S-1-5-32-554', RD: 'S-1-5-32-555', NO: 'S-1-5-32-556', AU: 'S-1-5-11', WD: 'S-1-1-0',
  CO: 'S-1-3-0', CG: 'S-1-3-1', OW: 'S-1-3-4', LS: 'S-1-5-19', NS: 'S-1-5-20', IU: 'S-1-5-4', SU: 'S-1-5-6', AN: 'S-1-5-7', NU: 'S-1-5-2', PS: 'S-1-5-10',
  RC: 'S-1-5-12', AC: 'S-1-15-2-1' };
// The aliases SDDL writes for an account or group of this computer or of its domain stand for a SID that is not the same
// on every computer: LA, the computer's built-in Administrator (RID 500, the account an owner may well work as: GitHub's
// Windows runners do), LG its guest, DA, DU and the other groups of a domain. What one stands for is asked of Windows
// itself (the owner of a security descriptor written with it) and kept while this runs. One Windows does not know here,
// or that could not be asked, stays as it is written: nobody's SID, never the owner's or the system's.
// LA and LG are RIDs 500 and 501 among this computer's own accounts, whose SIDs all begin the same: where the owner is
// one of them (whoami names the computer as its domain), they are read off the owner's SID, with nothing run. (A program
// started for every look, on a busy computer, may not answer in time, and the same entry would be read one way and then
// the other.)
const RELATIVE = new Map();
function relativeAlias(code) {
  if (RELATIVE.has(code)) return RELATIVE.get(code);
  let sid = null;
  if (code === 'LA' || code === 'LG') {
    try {
      const me = ownerAccount(), domain = me.name.split('\\')[0].toLowerCase();
      if ([process.env.COMPUTERNAME, os.hostname()].some(name => name && name.toLowerCase() === domain) && /^S-1-5-21-\d+-\d+-\d+-\d+$/.test(me.sid)) sid = me.sid.replace(/-\d+$/, code === 'LA' ? '-500' : '-501');
    } catch { /* asked of Windows below */ }
  }
  if (!sid) {
    const result = acl.run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', "(New-Object Security.AccessControl.RawSecurityDescriptor 'O:" + code + "').Owner.Value"]);
    sid = result.ok ? /^S-1-[0-9-]+$/.exec(result.said.trim())?.[0] : null;
  }
  // (What could not be asked is kept as well, so that an entry is read one way for as long as this runs. It is then
  // nobody's SID, which is right where it matters: only LA can be the owner, and that one is read off the owner's SID.)
  RELATIVE.set(code, sid || code);
  return sid || code;
}

/** What was in an instance another account could read is renewed: what to do, as it is said to the owner. */
export const RENEW = 'Treat what was in it as possibly seen, and renew it: the clients\' credentials (devmate client revoke <name>, then devmate client add <name>); the Mesh connectors\' credentials (devmate mesh connector revoke <id>, then devmate mesh connector add <name>); the quick tunnel\'s address (devmate connect quick --new-address, then devmate restart); the key of another public address (devmate connect <kind> --new-address); a relay\'s key (devmate relay remove, then devmate relay setup); OAuth sign-ins (delete oauth-signing-key in the instance directory and restart: every client signs in again); and the keys in secrets.json, at their providers. (The owner key is a new one at every start.)';

let owner = null;
/** The account this process runs as, from whoami: its name (for what is said to the owner) and its SID. */
export function ownerAccount() {
  if (owner) return owner;
  const result = acl.run('whoami.exe', ['/user', '/fo', 'csv', '/nh']);
  const match = /^"([^"]*)","(S-1-[0-9-]+)"/m.exec(result.said);
  if (!result.ok || !match) throw Object.assign(new Error('whoami did not say which account DevMate runs as: ' + result.said.trim().slice(0, 200)), { code: 'account_unknown' });
  return owner = { name: match[1], sid: match[2] };
}

/** The DACL of an SDDL text: whether it is protected, and its entries (type, flags, rights, SID). */
export function parseDacl(sddl) {
  const dacl = /D:([A-Z]*)((?:\([^)]*\))*)/.exec(String(sddl || ''));
  if (!dacl) return null;
  return { protected: dacl[1].includes('P'), entries: [...dacl[2].matchAll(/\(([^)]*)\)/g)].map(match => {
    const [type, flags, rights, , , sid] = match[1].split(';');
    return { type, flags, rights, sid: ALIASES[sid] || (WINDOWS && /^[A-Z]{2}$/.test(sid || '') ? relativeAlias(sid) : sid) };
  }) };
}
// The access mask of the rights of an SDDL entry: a number (0x…), or two-letter codes. A code not known here counts as
// every right (what cannot be read is not taken to grant less).
const CODES = { GA: 0x10000000, GX: 0x20000000, GW: 0x40000000, GR: 0x80000000, FA: 0x1f01ff, FR: 0x120089, FW: 0x120116, FX: 0x1200a0,
  SD: 0x10000, RC: 0x20000, WD: 0x40000, WO: 0x80000, CC: 0x1, DC: 0x2, LC: 0x4, SW: 0x8, RP: 0x10, WP: 0x20, DT: 0x40, LO: 0x80, CR: 0x100 };
export function rightsMask(rights) {
  const text = String(rights || '');
  if (/^0x[0-9a-f]+$/i.test(text)) return Number.parseInt(text, 16);
  let mask = 0;
  for (let at = 0; at < text.length; at += 2) mask |= CODES[text.slice(at, at + 2)] ?? 0xffffffff;
  return mask >>> 0;
}
// Rights that let an account create files or folders in a folder, or change its permissions or owner: add a file, add
// a folder, write the DACL, take ownership, generic all and generic write.
const WRITING = 0x2 | 0x4 | 0x40000 | 0x80000 | 0x10000000 | 0x40000000;

// What icacls /save writes of a path (and of what lies below it, with /T): each name with its DACL, and whether that is
// all of it. Written into a file of the folder given (the instance directory: only its owner writes there once it is
// protected), read, and removed again; where that folder does not let the owner write (a deny entry), into the folder
// it lies in. ok: false where icacls failed for anything (it stops there: what it wrote is not all of it), or could not
// write its file anywhere. (The file is only removed as well as can be: one left holds no secret, and is passed over.)
function saved(target, folder, recursive = false) {
  let said = '';
  for (const place of [folder, path.dirname(folder)]) {
    const file = path.join(place, '.acl-' + randomBytes(6).toString('hex'));
    const result = acl.run('icacls.exe', [target, '/save', file, ...(recursive ? ['/T'] : []), '/Q']);
    let text = '';
    try { text = fs.readFileSync(file).toString('utf16le'); } catch { /* nothing was written there */ }
    try { fs.rmSync(file, { force: true }); } catch { /* left for the next look */ }
    said = result.said;
    if (!result.ok && !text) continue;
    if (!result.ok) return { ok: false, said, found: [] };
    const lines = text.split(/\r?\n/), found = [];
    for (let at = 0; at + 1 < lines.length; at += 2) if (lines[at] && !path.basename(lines[at]).startsWith('.acl-')) found.push({ name: lines[at], dacl: parseDacl(lines[at + 1]) });
    return { ok: true, said, found };
  }
  return { ok: false, said, found: [] };
}
const fold = name => WINDOWS ? name.toLowerCase() : name;
// What is in a folder, by its path relative to base (as icacls names it), left out the files of this module. whole: the
// folder itself and everything below it as well.
function listed(folder, whole, base) {
  try {
    const names = fs.readdirSync(folder, { recursive: whole }).map(name => path.join(folder, String(name)));
    return [...(whole ? [folder] : []), ...names].filter(item => !path.basename(item).startsWith('.acl-')).map(item => path.relative(base, item));
  } catch { return null; }
}
const others = (dacl, me) => [...new Set((dacl?.entries || []).map(entry => entry.sid).filter(sid => ![me.sid, SYSTEM].includes(sid)))];
const only = (dacl, me) => !!dacl && dacl.entries.every(entry => entry.type === 'A' && [me.sid, SYSTEM].includes(entry.sid));
const expected = (dacl, me) => !!dacl && dacl.protected && only(dacl, me) && dacl.entries.length === 2 && new Set(dacl.entries.map(entry => entry.sid)).size === 2 &&
  dacl.entries.every(entry => /OI/.test(entry.flags) && /CI/.test(entry.flags) && !/ID|IO/.test(entry.flags) && ['FA', '0x1f01ff'].includes(entry.rights));
// What below the instance directory the owner's programs start or read their secrets from is looked at whole; of the
// rest, what lies directly in it (its files, and its folders as folders). complete: false where icacls failed, or where
// something that was there before it looked and still is after is not in what it wrote.
const WHOLE = ['clients', 'chrome', 'host-assets'];
function below(root) {
  const parts = [{ target: path.join(root, '*'), folder: root, whole: false }, ...WHOLE.map(name => path.join(root, name)).filter(folder => fs.existsSync(folder)).map(folder => ({ target: folder, folder, whole: true }))];
  const found = [];
  for (const part of parts) {
    const before = listed(part.folder, part.whole, root);
    const result = saved(part.target, root, part.whole);
    const after = listed(part.folder, part.whole, root);
    if (!result.ok || !before || !after) return { complete: false, found, reason: 'icacls could not read the permissions of everything in ' + part.folder + (result.said.trim() ? ' (' + result.said.trim().split(/\r?\n/)[0].slice(0, 200) + ')' : '') };
    const seen = new Set(result.found.map(item => fold(item.name))), still = new Set(after.map(fold));
    const missed = before.filter(name => still.has(fold(name)) && !seen.has(fold(name)));
    if (missed.length) return { complete: false, found, reason: 'icacls left out ' + missed.length + ' item(s) in ' + part.folder + ': ' + missed.slice(0, 3).join(', ') };
    found.push(...result.found.map(item => ({ ...item, path: path.join(root, item.name) })));
  }
  return { complete: true, found };
}

/** The owners of paths, as SIDs, in their order ('?' where one could not be read); null where PowerShell failed. */
export function ownersOf(paths) {
  if (!paths.length) return [];
  const script = "$ErrorActionPreference='Stop'; foreach ($line in [Console]::In.ReadToEnd().Split([char]10)) { if (-not $line.Trim()) { continue }; " +
    "$p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Trim())); try { $a = if ([IO.Directory]::Exists($p)) { [IO.Directory]::GetAccessControl($p, 'Owner') } else { [IO.File]::GetAccessControl($p, 'Owner') }; " +
    "[Console]::Out.WriteLine($a.GetOwner([Security.Principal.SecurityIdentifier]).Value) } catch { [Console]::Out.WriteLine('?') } }";
  const result = acl.run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], paths.map(item => Buffer.from(item, 'utf8').toString('base64')).join('\n') + '\n');
  const lines = result.said.split(/\r?\n/).map(line => line.trim()).filter(line => /^(S-1-[0-9-]+|\?)$/.test(line));
  return result.ok && lines.length === paths.length ? lines : null;
}
// Who may own what is in the instance: the owner, the system, and Administrators (what the owner's elevated programs
// make is owned by that group, whose members can take ownership of anything in any case).
const OWNERS = me => new Set([me.sid, SYSTEM, ADMINISTRATORS]);
function strayOwners(root, items, me) {
  const paths = [root, ...items.map(item => item.path)];
  const found = ownersOf(paths);
  if (!found) return { known: false };
  return { known: true, stray: paths.map((item, at) => ({ path: item, owner: found[at] })).filter(item => item.owner === '?' || !OWNERS(me).has(item.owner)) };
}

/** The names of accounts and groups by their SIDs, for what is said to the owner (the SID itself where none is known). */
export function accountNames(sids) {
  if (!WINDOWS || !sids.length) return sids;
  const script = UTF8_OUTPUT + "foreach ($line in [Console]::In.ReadToEnd().Split([char]10)) { $s = $line.Trim(); if (-not $s) { continue }; " +
    "try { [Console]::Out.WriteLine((New-Object Security.Principal.SecurityIdentifier $s).Translate([Security.Principal.NTAccount]).Value) } catch { [Console]::Out.WriteLine($s) } }";
  const lines = acl.run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], sids.join('\n') + '\n').said.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return lines.length === sids.length ? lines : sids;
}

/**
 * Whether the instance directory is the owner's alone now, without changing anything: { protected, reason?, others?,
 * paths?, unknown? }. others: the SIDs named where they should not be. unknown: true where it could not be looked at
 * whole (it is then not said to be protected). Not Windows: { protected: true }.
 */
export function inspectInstance(root) {
  if (!WINDOWS) return { protected: true };
  try {
    const me = ownerAccount();
    const top = saved(root, root);
    if (!top.ok) return { protected: false, unknown: true, reason: 'icacls could not read the permissions of the instance directory' };
    const dacl = top.found[0]?.dacl;
    if (!expected(dacl, me)) return { protected: false, reason: 'the instance directory names more than its owner and the system', others: others(dacl, me) };
    const scan = below(root);
    if (!scan.complete) return { protected: false, unknown: true, reason: scan.reason };
    const stray = scan.found.filter(item => !only(item.dacl, me));
    if (stray.length) return { protected: false, reason: 'below the instance directory ' + stray.length + ' item(s) name another account', paths: stray.map(item => item.path), others: [...new Set(stray.flatMap(item => others(item.dacl, me)))] };
    const owned = strayOwners(root, scan.found, me);
    if (!owned.known) return { protected: false, unknown: true, reason: 'the owners of the instance directory and what is in it could not be read' };
    if (owned.stray.length) return { protected: false, reason: owned.stray.length + ' item(s) of the instance are owned by another account, which may give itself access to them: ' + owned.stray.slice(0, 3).map(item => item.path + ' (' + item.owner + ')').join(', '), paths: owned.stray.map(item => item.path), others: [...new Set(owned.stray.map(item => item.owner).filter(sid => sid !== '?'))] };
    return { protected: true };
  } catch (error) { return { protected: false, unknown: true, reason: 'its permissions could not be looked at: ' + error.message }; }
}

/**
 * Makes the instance directory the owner's alone (Windows; elsewhere 0700): { protected, changed, previously?,
 * previouslyNames?, notSeen?, reason? }. previously: the SIDs that could read it before (empty where it already was the
 * owner's alone); previouslyNames: the same, by name, to be said to the owner; notSeen: why who could read what was in
 * it could not all be seen before it was set (it is then not ruled out). Whatever goes wrong is said, never thrown: a
 * runtime that cannot protect its instance starts all the same, and says so.
 */
export function protectInstance(root) {
  if (!WINDOWS) {
    try { fs.chmodSync(root, 0o700); return { protected: true, changed: false }; } catch (error) { return { protected: false, changed: false, reason: error.message }; }
  }
  // notSeen: why who could read what was in it before could not be seen (it may then have been anybody).
  let changed = false, previously = [], notSeen = null;
  const result = extra => {
    const sids = [...new Set(previously)];
    return { changed, previously: sids, ...(sids.length ? { previouslyNames: accountNames(sids) } : {}), ...(notSeen ? { notSeen } : {}), ...extra };
  };
  try {
    const me = ownerAccount();
    const read = () => { const top = saved(root, root); return top.ok ? { dacl: top.found[0]?.dacl } : null; };
    let top = read();
    if (!top) return result({ protected: false, unknown: true, reason: 'icacls could not read the permissions of the instance directory' });
    if (!expected(top.dacl, me)) {
      changed = true;
      previously.push(...others(top.dacl, me));
      // Who could read what lies below it is looked at before that is reset with it (a credential file may have
      // granted another account where the directory itself named nobody else). Where that cannot be seen (a deny entry
      // of the directory may keep its owner from listing it until it is set), that is said, and it is set all the same.
      const before = below(root);
      if (before.complete) for (const item of before.found) previously.push(...others(item.dacl, me));
      else notSeen = before.reason;
      // Without a privilege the owner does not hold (/restore wants one), and whatever the folder carries: entries of
      // accounts no longer known (icacls cannot name them to remove them), deny entries, entries copied from the folder
      // it was made in. Every entry of its own goes (/reset), what it inherits goes and the owner's and the system's are
      // granted (/inheritance:r /grant:r), and everything below it inherits from it again (/reset /T).
      acl.run('icacls.exe', [root, '/reset', '/C', '/Q']);
      acl.run('icacls.exe', [root, '/inheritance:r', '/grant:r', '*' + me.sid + ':(OI)(CI)F', '*' + SYSTEM + ':(OI)(CI)F', '/Q']);
      top = read();
      if (!top || !expected(top.dacl, me)) return result({ protected: false, reason: 'its permissions could not be set to the owner and the system alone (left: ' + (others(top?.dacl, me).join(', ') || 'entries of another kind') + ')' });
      acl.run('icacls.exe', [path.join(root, '*'), '/reset', '/T', '/C', '/Q']);
    }
    // What below it names another account (a file brought in from elsewhere keeps the permissions it had there; a folder
    // a coding session worked in was given its sandbox's) inherits from it again. Returns the look at it afterwards, or
    // why that does not hold.
    const inheriting = () => {
      let scan = below(root);
      if (!scan.complete) return { failed: result({ protected: false, unknown: true, reason: scan.reason }) };
      const stray = scan.found.filter(item => !only(item.dacl, me));
      for (const item of stray) previously.push(...others(item.dacl, me));
      for (const item of stray) { changed = true; acl.run('icacls.exe', [item.path, '/reset', ...(fs.statSync(item.path, { throwIfNoEntry: false })?.isDirectory() ? ['/T'] : []), '/C', '/Q']); }
      if (!stray.length) return { scan };
      scan = below(root);
      if (!scan.complete) return { failed: result({ protected: false, unknown: true, reason: scan.reason }) };
      const still = scan.found.filter(item => !only(item.dacl, me));
      return still.length ? { failed: result({ protected: false, reason: still.length + ' item(s) below it still name another account: ' + still.slice(0, 3).map(item => item.path).join(', ') }) } : { scan };
    };
    let looked = inheriting();
    if (looked.failed) return looked.failed;
    // What another account owns, it may give itself access to again whenever it likes: it is taken back by the owner
    // (the owner's full control lets it take what is in its own folder), and looked at again: its owner may have changed
    // its permissions until then, and what it granted does not stay either; and what it made in it meanwhile, also once
    // the instance directory is the owner's again, is its own as well: the owners are read again of all that is there
    // then. (Where something of another account's turns up round after round, that is said.)
    for (let round = 0; ; round++) {
      let owned = strayOwners(root, looked.scan.found, me);
      if (!owned.known) return result({ protected: false, unknown: true, reason: 'the owners of the instance directory and what is in it could not be read' });
      if (!owned.stray.length) return result({ protected: true });
      if (round === 3) return result({ protected: false, reason: 'what another account owns in the instance came back each time it was taken back: ' + owned.stray.slice(0, 3).map(item => item.path).join(', ') });
      changed = true;
      previously.push(...owned.stray.map(item => item.owner).filter(sid => sid !== '?'));
      for (const item of owned.stray) acl.run('icacls.exe', [item.path, '/setowner', '*' + me.sid, '/C', '/Q']);
      owned = strayOwners(root, looked.scan.found, me);
      if (!owned.known || owned.stray.length) return result({ protected: false, reason: 'what another account owns in the instance could not be taken back: ' + (owned.stray || []).slice(0, 3).map(item => item.path).join(', ') });
      top = read();
      if (!top || !expected(top.dacl, me)) {
        previously.push(...others(top?.dacl, me));
        acl.run('icacls.exe', [root, '/reset', '/C', '/Q']);
        acl.run('icacls.exe', [root, '/inheritance:r', '/grant:r', '*' + me.sid + ':(OI)(CI)F', '*' + SYSTEM + ':(OI)(CI)F', '/Q']);
        top = read();
        if (!top || !expected(top.dacl, me)) return result({ protected: false, reason: 'its permissions could not be set to the owner and the system alone once it was taken back (left: ' + (others(top?.dacl, me).join(', ') || 'entries of another kind') + ')' });
      }
      looked = inheriting();
      if (looked.failed) return looked.failed;
    }
  } catch (error) { return result({ protected: false, unknown: true, reason: 'its permissions could not be set: ' + error.message }); }
}

/**
 * Whether accounts other than the owner, the system and Administrators may create files or folders in a folder, or
 * change its permissions (the folder an instance directory lies in: such an account could make a folder of the
 * instance before DevMate does, own it, and give itself access to it whenever it likes): { known, sids, names }.
 * scratch: a folder of the owner's where icacls may write what it reads (the instance directory).
 */
export function writableByOthers(folder, scratch = folder) {
  if (!WINDOWS) return { known: true, sids: [], names: [] };
  const me = ownerAccount(), read = saved(folder, scratch);
  const dacl = read.ok ? read.found[0]?.dacl : null;
  if (!dacl) return { known: false, sids: [], names: [] };
  const allowed = new Set([me.sid, SYSTEM, ADMINISTRATORS, 'S-1-3-0']);
  // An allow entry that applies to the folder itself (not one only passed on, IO) with a right of writing.
  const sids = [...new Set(dacl.entries.filter(entry => entry.type === 'A' && !/IO/.test(entry.flags) && (rightsMask(entry.rights) & WRITING) && !allowed.has(entry.sid)).map(entry => entry.sid))];
  return { known: true, sids, names: accountNames(sids) };
}

/**
 * Gives a file the permissions of the file it replaces (a client's settings, written anew beside it and renamed over
 * it): on Windows its DACL, where that one has one of its own (protected, or with entries of its own; one that only
 * inherits is what the new file inherits as well), set from its SDDL (.NET writes back only what it sees as changed);
 * elsewhere its mode. Whether that was done; where it was not, why is put into `why`, to be said to the owner.
 */
export function copyPermissions(from, to, why = []) {
  if (!WINDOWS) { try { fs.chmodSync(to, fs.statSync(from).mode & 0o7777); return true; } catch (error) { why.push(error.message); return false; } }
  const read = saved(from, path.dirname(from)), dacl = read.ok ? read.found[0]?.dacl : null;
  if (!dacl) { why.push('icacls could not read its permissions' + (read.said.trim() ? ' (' + read.said.trim().split(/\r?\n/)[0].slice(0, 200) + ')' : '')); return false; }
  if (!dacl.protected && dacl.entries.every(entry => /ID/.test(entry.flags))) return true;
  const script = "$ErrorActionPreference='Stop'; $l = [Console]::In.ReadToEnd().Split([char]10) | ForEach-Object { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_.Trim())) } | Where-Object { $_ }; " +
    "$s = New-Object Security.AccessControl.FileSecurity; $s.SetSecurityDescriptorSddlForm([IO.File]::GetAccessControl($l[0], 'Access').GetSecurityDescriptorSddlForm('Access'), 'Access'); " +
    "[IO.File]::SetAccessControl($l[1], $s); [Console]::Out.WriteLine('copied')";
  const result = acl.run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], [from, to].map(item => Buffer.from(item, 'utf8').toString('base64')).join('\n') + '\n');
  if (!result.ok || !/copied/.test(result.said)) { why.push('PowerShell did not set them: ' + (result.said.trim().replace(/\s+/g, ' ').slice(0, 300) || 'it said nothing')); return false; }
  // (Read back: what was said to be done is what is there. The same entries, in whatever order: .NET writes a DACL in
  // its own order, which need not be the one the source was written in, entries of the account's default permissions
  // among them. And whether an entry is the file's own or inherited from its folder is not what it grants: where the
  // folder hands down the very entries the file had of its own, the file written in its place has them inherited, and
  // Windows does not keep copies of its own beside them, as on GitHub's Windows runner.)
  const now = saved(to, path.dirname(to)), given = now.ok ? now.found[0]?.dacl : null;
  const entries = dacl => dacl.entries.map(entry => JSON.stringify({ ...entry, flags: entry.flags.replace(/ID/g, '') })).sort().join('\n');
  if (given && given.protected === dacl.protected && entries(given) === entries(dacl)) return true;
  // (What each holds, as SIDs and rights: nothing secret, and what tells why they differ.)
  const shown = dacl => (dacl.protected ? 'protected ' : '') + dacl.entries.map(entry => [entry.type, entry.flags, entry.rights, entry.sid].join(';')).join(' ');
  why.push(given ? 'the file written in its place has other permissions: ' + shown(given) + ', where it has ' + shown(dacl) : 'icacls could not read the permissions of the file written in its place');
  return false;
}
/**
 * The instance directory, made where it is not there yet, and made the owner's alone when it is made: every entry that
 * creates it (the runtime, the command line, the registrations of clients and browsers) comes through here. One that
 * is already there is made the owner's at every start of the runtime (protectInstance).
 */
export function ensureInstanceDirectory(directory) {
  const made = fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (made !== undefined) protectFolder(directory);
  return made !== undefined;
}
/**
 * A folder made just now, made its owner's alone: every entry of its own goes, and the owner's and the system's are
 * granted, to be inherited by what is made in it (Windows; elsewhere 0700). Whether it then is, by its DACL.
 */
export function protectFolder(root) {
  if (!WINDOWS) { try { fs.chmodSync(root, 0o700); return true; } catch { return false; } }
  let me;
  try { me = ownerAccount(); } catch { return false; }
  acl.run('icacls.exe', [root, '/reset', '/C', '/Q']);
  acl.run('icacls.exe', [root, '/inheritance:r', '/grant:r', '*' + me.sid + ':(OI)(CI)F', '*' + SYSTEM + ':(OI)(CI)F', '/Q']);
  const top = saved(root, root);
  return top.ok && expected(top.found[0]?.dacl, me);
}
