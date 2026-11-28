import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

// The instance directory holds what makes a caller the owner of this DevMate: the owner key, the clients'
// credentials, the keys of its public addresses, its database. Only its owner may read it.
//
// On Windows its permissions are otherwise those of the profile it lives in, and they are not the owner's alone: other
// accounts of the same computer can be given read access there (a coding agent's sandbox users are: Codex's elevated
// sandbox grants its group read access to the folders of the profile, the instance's among them). Every start of the
// runtime therefore sets the instance directory to a protected DACL that names the owner and the system and nobody
// else (not Administrators either: the owner's own elevated programs run as the owner), and whatever below it names
// another account is reset to inherit from it. Elsewhere the directory is 0700, as it always was.
const WINDOWS = process.platform === 'win32';
const SYSTEM = 'S-1-5-18';
const system32 = name => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);
const run = (file, args) => {
  const result = spawnSync(system32(file), args, { windowsHide: true, encoding: 'utf8', timeout: 20000 });
  return { ok: result.status === 0, said: String(result.stdout || '') + String(result.stderr || '') };
};
// The SID aliases SDDL writes for well-known accounts and groups.
const ALIASES = { SY: SYSTEM, BA: 'S-1-5-32-544', BU: 'S-1-5-32-545', BG: 'S-1-5-32-546', PU: 'S-1-5-32-547', AO: 'S-1-5-32-548', SO: 'S-1-5-32-549',
  PO: 'S-1-5-32-550', BO: 'S-1-5-32-551', RE: 'S-1-5-32-552', RU: 'S-1-5-32-554', RD: 'S-1-5-32-555', NO: 'S-1-5-32-556', AU: 'S-1-5-11', WD: 'S-1-1-0',
  CO: 'S-1-3-0', CG: 'S-1-3-1', OW: 'S-1-3-4', LS: 'S-1-5-19', NS: 'S-1-5-20', IU: 'S-1-5-4', SU: 'S-1-5-6', AN: 'S-1-5-7', NU: 'S-1-5-2', PS: 'S-1-5-10',
  RC: 'S-1-5-12', AC: 'S-1-15-2-1' };

let owner = null;
/** The account this process runs as, from whoami: its name (for what is said to the owner) and its SID. */
export function ownerAccount() {
  if (owner) return owner;
  const result = run('whoami.exe', ['/user', '/fo', 'csv', '/nh']);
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
    return { type, flags, rights, sid: ALIASES[sid] || sid };
  }) };
}
// What icacls /save writes of a path (and of what lies below it, with /T): each name with its DACL. Written into a file
// of the folder given (the instance directory: only its owner writes there once it is protected), read, and removed
// again; where that folder does not let the owner write (a deny entry), into the folder it lies in.
function saved(target, folder, recursive = false) {
  let text = '', result = null;
  for (const place of [folder, path.dirname(folder)]) {
    const file = path.join(place, '.acl-' + randomBytes(6).toString('hex'));
    result = run('icacls.exe', [target, '/save', file, ...(recursive ? ['/T'] : []), '/C', '/Q']);
    try { text = fs.readFileSync(file).toString('utf16le'); } catch { /* nothing was written there */ } finally { fs.rmSync(file, { force: true }); }
    if (text) break;
  }
  const lines = text.split(/\r?\n/), found = [];
  for (let at = 0; at + 1 < lines.length; at += 2) if (lines[at] && !path.basename(lines[at]).startsWith('.acl-')) found.push({ name: lines[at], dacl: parseDacl(lines[at + 1]) });
  return { ok: result.ok, said: result.said, found };
}
// The names icacls gives the accounts on a path other than the owner and the system, for what is said to the owner
// (in the language of the system; the SIDs are what is acted on).
function names(target, me) {
  const said = run('icacls.exe', [target]).said.split(/\r?\n/).map(line => /([^\s:][^:]*):\((?:[A-Z]+|[A-Z]+\))/.exec(line.replace(target, '').trim())?.[1]?.trim()).filter(Boolean);
  return [...new Set(said)].filter(name => name.toLowerCase() !== me.name.toLowerCase() && !/\\(SYSTEM|SISTEMA|SYST[EÈ]ME|SYSTEEM)$/i.test(name));
}
// The rights icacls names in an entry that let an account create files or folders in a folder, or change its
// permissions or owner: full, modify, write, generic all or write, and the single rights for these.
const WRITING = new Set(['F', 'M', 'W', 'GA', 'GW', 'WD', 'AD', 'WDAC', 'WO']);
const only = (dacl, me) => !!dacl && dacl.entries.every(entry => entry.type === 'A' && [me.sid, SYSTEM].includes(entry.sid));
const expected = (dacl, me) => !!dacl && dacl.protected && only(dacl, me) && dacl.entries.length === 2 && new Set(dacl.entries.map(entry => entry.sid)).size === 2 &&
  dacl.entries.every(entry => /OI/.test(entry.flags) && /CI/.test(entry.flags) && !/ID|IO/.test(entry.flags) && ['FA', '0x1f01ff'].includes(entry.rights));
const others = (dacl, me) => [...new Set((dacl?.entries || []).map(entry => entry.sid).filter(sid => ![me.sid, SYSTEM].includes(sid)))];
// What below the instance directory the owner's programs start or read their secrets from is looked at whole; of the
// rest, what lies directly in it (its files, and its folders as folders).
const WHOLE = ['clients', 'chrome', 'host-assets'];
function below(root) {
  const found = [...saved(path.join(root, '*'), root).found.map(item => ({ ...item, path: path.join(root, item.name) }))];
  for (const name of WHOLE) {
    const folder = path.join(root, name);
    if (fs.existsSync(folder)) found.push(...saved(folder, root, true).found.map(item => ({ ...item, path: path.join(root, item.name) })));
  }
  return found;
}

/**
 * Whether the instance directory is the owner's alone now, without changing anything: { protected, reason?, others? }.
 * others: the accounts and groups that are named where they should not be (as SIDs). Not Windows: { protected: true }.
 */
export function inspectInstance(root) {
  if (!WINDOWS) return { protected: true };
  let me;
  try { me = ownerAccount(); } catch (error) { return { protected: false, reason: error.message }; }
  const top = saved(root, root).found[0]?.dacl;
  if (!expected(top, me)) return { protected: false, reason: 'the instance directory names more than its owner and the system', others: others(top, me) };
  const stray = below(root).filter(item => !only(item.dacl, me));
  if (stray.length) return { protected: false, reason: 'below the instance directory ' + stray.length + ' item(s) name another account', paths: stray.map(item => item.path), others: [...new Set(stray.flatMap(item => others(item.dacl, me)))] };
  return { protected: true };
}

/**
 * Makes the instance directory the owner's alone (Windows; elsewhere 0700): { protected, changed, previously?, reason? }.
 * previously: the SIDs that could read it before (empty where it already was the owner's alone).
 */
export function protectInstance(root) {
  if (!WINDOWS) {
    try { fs.chmodSync(root, 0o700); return { protected: true, changed: false }; } catch (error) { return { protected: false, changed: false, reason: error.message }; }
  }
  let me;
  try { me = ownerAccount(); } catch (error) { return { protected: false, changed: false, reason: error.message }; }
  const read = () => saved(root, root).found[0]?.dacl;
  let dacl = read(), changed = false;
  const previously = expected(dacl, me) ? [] : names(root, me);
  if (!expected(dacl, me)) {
    changed = true;
    // Without a privilege the owner does not hold (/restore wants one), and whatever the folder carries: entries of
    // accounts no longer known (icacls cannot name them to remove them), deny entries, entries copied from the folder
    // it was made in. Every entry of its own goes (/reset), what it inherits goes and the owner's and the system's are
    // granted (/inheritance:r /grant:r), and everything below it inherits from it again (/reset /T).
    run('icacls.exe', [root, '/reset', '/C', '/Q']);
    run('icacls.exe', [root, '/inheritance:r', '/grant:r', '*' + me.sid + ':(OI)(CI)F', '*' + SYSTEM + ':(OI)(CI)F', '/Q']);
    dacl = read();
    if (!expected(dacl, me)) return { protected: false, changed, previously, reason: 'its permissions could not be set to the owner and the system alone (left: ' + (others(dacl, me).join(', ') || 'entries of another kind') + ')' };
    run('icacls.exe', [path.join(root, '*'), '/reset', '/T', '/C', '/Q']);
  }
  // What below it names another account (a file brought in from elsewhere keeps the permissions it had there; a folder
  // a coding session worked in was given its sandbox's) inherits from it again.
  const stray = below(root).filter(item => !only(item.dacl, me));
  for (const item of stray) previously.push(...names(item.path, me));
  for (const item of stray) { changed = true; run('icacls.exe', [item.path, '/reset', ...(fs.statSync(item.path, { throwIfNoEntry: false })?.isDirectory() ? ['/T'] : []), '/C', '/Q']); }
  const still = stray.length ? below(root).filter(item => !only(item.dacl, me)) : [];
  if (still.length) return { protected: false, changed, previously, reason: still.length + ' item(s) below it still name another account: ' + still.slice(0, 3).map(item => item.path).join(', ') };
  return { protected: true, changed, previously: [...new Set(previously)] };
}

/**
 * Whether accounts other than the owner, the system and Administrators may create files or folders in a folder, or
 * change its permissions (the folder an instance directory lies in: such an account could make a folder of the
 * instance before DevMate does, own it, and give itself access to it whenever it likes). The names, or [].
 */
export function writableByOthers(folder) {
  if (!WINDOWS) return [];
  const me = ownerAccount(), found = new Set();
  for (const line of run('icacls.exe', [folder]).said.split(/\r?\n/)) {
    const entry = /([^\s:][^:]*):((?:\([^)]*\))+)\s*$/.exec(line.replace(folder, '').trim());
    if (!entry) continue;
    const parts = [...entry[2].matchAll(/\(([^)]*)\)/g)].map(match => match[1]);
    // An allow entry that applies to the folder itself (not one only passed on, IO) with a right of writing.
    if (parts.includes('DENY') || parts.includes('IO') || !parts.some(part => part.split(',').some(right => WRITING.has(right)))) continue;
    const name = entry[1].trim();
    if (name.toLowerCase() === me.name.toLowerCase() || /\\(SYSTEM|SISTEMA|SYST[EÈ]ME|SYSTEEM)$/i.test(name) || /\\(Administrators|Administratoren|Administrateurs|Amministratori)$/i.test(name)) continue;
    found.add(name);
  }
  return [...found];
}

/**
 * The instance directory, made where it is not there yet, and made the owner's alone when it is made: every entry that
 * creates it (the runtime, the command line, the registrations of clients and browsers) comes through here. One that
 * is already there is made the owner's at every start of the runtime (protectInstance).
 */
export function ensureInstanceDirectory(directory) {
  const made = fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (made !== undefined) protectNew(directory);
  return made !== undefined;
}
// A directory made just now has nothing below it, and what it carries is what it was made with: every entry of its own
// goes, and the owner's and the system's are granted. (Looked at whole at the runtime's start, protectInstance.)
function protectNew(root) {
  if (!WINDOWS) return;
  let me;
  try { me = ownerAccount(); } catch { return; }
  run('icacls.exe', [root, '/reset', '/C', '/Q']);
  run('icacls.exe', [root, '/inheritance:r', '/grant:r', '*' + me.sid + ':(OI)(CI)F', '*' + SYSTEM + ':(OI)(CI)F', '/Q']);
}
