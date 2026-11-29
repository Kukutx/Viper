import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { writeAtomic } from './atomic-write.mjs';
import { ensureInstanceDirectory } from './instance-acl.mjs';
import { ownStart, processStartedAt, sameStart } from './owned-process.mjs';
import processTree from './process-tree.js';

// The credentials of the MCP clients on this computer: one for each, with a name, revocable on its own. A client
// presents its own on the runtime's local /mcp (the owner key is the command line's and the hosts'): what it does is
// the client's, as every connected client's, and it is counted under its name.
//
// Kept in the instance directory, which is its owner's alone (./instance-acl.mjs):
//   clients/credentials.json  the clients: id, name, when it was issued, and the hash of the secret
//   clients/keys/<id>         the secret itself, which the client's bridge reads where the client starts it
// The secret is never written into a client's own settings: those live in the profile, where other accounts of this
// computer (a coding agent's sandbox users) can read them. A client is given the command that starts DevMate's bridge
// with the id of its credential.
//
// Files, not the database: the command line issues and revokes them whether a runtime runs or not; the runtime reads
// them (again where the file changed) and writes nothing into them.
export const PREFIX = 'dmk_';
const SECRET = /^dmk_[A-Za-z0-9_-]{43}$/, ID = /^[a-z0-9]{12}$/, NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const fault = (code, message) => Object.assign(new Error(message), { code });
const hash = secret => createHash('sha256').update(secret).digest('hex');
const files = instanceRoot => {
  const clients = path.join(instanceRoot, 'clients');
  return { clients, list: path.join(clients, 'credentials.json'), keys: path.join(clients, 'keys'), lock: path.join(clients, '.credentials.lock') };
};
// revoked: the names whose credential the owner revoked, and when. Only the owner gives such a client one again (devmate
// client add); a host that issues its own client's credential by itself (an editor) does not.
function state(instanceRoot) {
  try {
    const value = JSON.parse(fs.readFileSync(files(instanceRoot).list, 'utf8'));
    return { clients: Array.isArray(value?.clients) ? value.clients.filter(item => ID.test(item?.id) && NAME.test(item?.name) && /^[0-9a-f]{64}$/.test(item?.hash)) : [],
      revoked: Array.isArray(value?.revoked) ? value.revoked.filter(item => NAME.test(item?.name)) : [] };
  } catch (error) { if (error.code === 'ENOENT') return { clients: [], revoked: [] }; throw error; }
}
const read = instanceRoot => state(instanceRoot).clients;
// One writer at a time (the command line, an editor's host), each reading, changing and writing while it holds the lock:
// a file made with who holds it (the id of its process and when that process began) in one step. A writer that finds
// it waits, also for one that holds it long: it is taken over only where the process that holds it is gone, or its id
// is another process's now (one that began at another time). Taken over by one writer only: the one whose move of that
// very lock aside succeeded (and a lock that was not that one any more is put back). Given up by its holder only.
// name: which lock of the clients' folder (the credentials, or the clients' settings files).
// (What this cannot rule out: where a holder is gone, another writer has just taken its lock over, and a third makes
// one at the very moment the lock it moved aside by mistake is put back, two would hold one.)
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const readLock = file => { try { return fs.readFileSync(file, 'utf8'); } catch (error) { if (['ENOENT', 'EPERM', 'EBUSY', 'EACCES'].includes(error.code)) return null; throw error; } };
// Made with what it says (written beside it, then linked in), or not at all where there is one: never a lock that is
// there and says nothing, which nobody could tell the holder of.
function madeWith(file, text) {
  const next = file + '.' + randomBytes(6).toString('hex');
  fs.writeFileSync(next, text, { mode: 0o600 });
  try { fs.linkSync(next, file); return true; }
  catch (error) { if (error.code === 'EEXIST') return false; throw error; }
  finally { fs.rmSync(next, { force: true }); }
}
const holderOf = text => { try { const it = JSON.parse(text); return Number.isInteger(it?.pid) && Number.isFinite(it?.began) ? it : null; } catch { return null; } };
// Whether the id of a lock's holder is another process's now: one that began at another time. A process the system could
// not say anything about is taken to be the holder.
function another(holder) {
  const began = processStartedAt(holder.pid);
  return began === null || (began !== undefined && !sameStart(began, holder.began));
}
export function locked(instanceRoot, work, name = '.credentials.lock') {
  const { clients } = files(instanceRoot), lock = path.join(clients, name);
  ensureInstanceDirectory(instanceRoot);
  fs.mkdirSync(clients, { recursive: true, mode: 0o700 });
  const mine = JSON.stringify({ pid: process.pid, began: ownStart(), token: randomBytes(9).toString('hex') });
  // (Whether the id is another process's now is asked once for each lock seen: asking can take a moment.)
  const reused = new Map();
  for (let attempt = 0; ; attempt++) {
    if (madeWith(lock, mine)) break;
    const seen = readLock(lock), holder = seen === null ? null : holderOf(seen);
    if (holder) {
      const running = processTree.pidRunning(holder.pid);
      if (running && !reused.has(seen)) reused.set(seen, another(holder));
      if (!running || reused.get(seen)) {
        const aside = lock + '.gone-' + randomBytes(6).toString('hex');
        let moved = false;
        try { fs.renameSync(lock, aside); moved = true; } catch (error) { if (!['ENOENT', 'EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error; }
        if (moved) {
          if (readLock(aside) !== seen) { try { fs.linkSync(aside, lock); } catch { /* another writer made one meanwhile: see above */ } }
          fs.rmSync(aside, { force: true });
          continue;
        }
      }
    }
    if (attempt > 100) throw fault('credentials_busy', 'Another program is changing the clients\' credentials; try again.');
    sleep(50);
  }
  try { return work(); } finally { if (readLock(lock) === mine) fs.rmSync(lock, { force: true }); }
}
const write = (instanceRoot, clients, revoked = state(instanceRoot).revoked) => writeAtomic(files(instanceRoot).list, JSON.stringify({ version: 1, clients, ...(revoked.length ? { revoked } : {}) }, null, 2) + '\n');

/**
 * The credential of a client by its name, issued where it has none (or where its secret is gone): { id, name, secret,
 * issued }. owner: the owner asks for it (devmate client add), which also gives one to a client whose credential was
 * revoked; otherwise (an editor's host for its own client) a revoked client is given none: credential_revoked.
 */
export function issueCredential(instanceRoot, name, { owner = false } = {}) {
  if (!NAME.test(String(name || ''))) throw fault('invalid_input', 'A client\'s name is 1 to 64 letters, digits, dots, dashes or underscores.');
  return locked(instanceRoot, () => {
    const { clients: all, revoked } = state(instanceRoot), { keys } = files(instanceRoot), kept = all.find(item => item.name === name);
    if (!owner && revoked.some(item => item.name === name)) throw fault('credential_revoked', 'The owner revoked the credential of ' + name + '. It is given a new one only at this computer, by the owner: devmate client add ' + name + '.');
    if (kept) {
      try { const secret = fs.readFileSync(path.join(keys, kept.id), 'utf8').trim(); if (SECRET.test(secret) && hash(secret) === kept.hash) return { id: kept.id, name, secret, issued: false }; }
      catch { /* its secret is gone: a new one below */ }
    }
    const id = randomBytes(6).toString('hex'), secret = PREFIX + randomBytes(32).toString('base64url');
    fs.mkdirSync(keys, { recursive: true, mode: 0o700 });
    writeAtomic(path.join(keys, id), secret + '\n');
    write(instanceRoot, [...all.filter(item => item.name !== name), { id, name, hash: hash(secret), issuedAt: new Date().toISOString() }], revoked.filter(item => item.name !== name));
    if (kept) fs.rmSync(path.join(keys, kept.id), { force: true });
    return { id, name, secret, issued: true };
  });
}

/** The secret of a credential by its id, for the bridge a client starts; null where it was revoked or never was. */
export function credentialSecret(instanceRoot, id) {
  if (!ID.test(String(id || ''))) return null;
  const known = read(instanceRoot).find(item => item.id === id);
  if (!known) return null;
  try { const secret = fs.readFileSync(path.join(files(instanceRoot).keys, id), 'utf8').trim(); return SECRET.test(secret) && hash(secret) === known.hash ? secret : null; }
  catch { return null; }
}

/** The clients' credentials, without their secrets. */
export function listCredentials(instanceRoot) { return read(instanceRoot).map(({ id, name, issuedAt }) => ({ id, name, issuedAt })); }

/** Revokes the credentials named (by id or by name): their secrets are gone at once. Returns what was revoked. */
export function revokeCredential(instanceRoot, which) {
  return locked(instanceRoot, () => {
    const { clients: all, revoked } = state(instanceRoot), gone = all.filter(item => item.id === which || item.name === which);
    if (!gone.length) return [];
    const names = new Set(gone.map(item => item.name)), at = new Date().toISOString();
    write(instanceRoot, all.filter(item => !gone.includes(item)), [...revoked.filter(item => !names.has(item.name)), ...[...names].map(name => ({ name, revokedAt: at }))]);
    for (const item of gone) fs.rmSync(path.join(files(instanceRoot).keys, item.id), { force: true });
    return gone.map(({ id, name }) => ({ id, name }));
  });
}

/**
 * What the runtime checks a presented credential against: verify(secret) → { id, name } or null, from the list as it is
 * on disk (read again where it changed). known(): the ids there now, which tells streams of a revoked one to end.
 */
export function createCredentialCheck(instanceRoot) {
  let seen = null, entries = [];
  const current = () => {
    let stamp = null;
    try { const stat = fs.statSync(files(instanceRoot).list); stamp = stat.mtimeMs + ':' + stat.size; } catch { stamp = 'none'; }
    if (stamp !== seen) { seen = stamp; try { entries = read(instanceRoot).map(item => ({ ...item, digest: Buffer.from(item.hash, 'hex') })); } catch { entries = []; } }
    return entries;
  };
  return {
    verify(secret) {
      if (typeof secret !== 'string' || !SECRET.test(secret)) return null;
      const digest = Buffer.from(hash(secret), 'hex');
      const found = current().find(item => item.digest.length === digest.length && timingSafeEqual(item.digest, digest));
      return found ? { id: found.id, name: found.name } : null;
    },
    known: () => new Set(current().map(item => item.id))
  };
}
