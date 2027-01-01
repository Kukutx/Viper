import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import processTree from './process-tree.js';
import { UTF8_OUTPUT } from './tools.mjs';
import { writeAtomic } from './atomic-write.mjs';

// The system could not say who a process is (asking it took too long on a busy computer, or failed): that is not
// knowing, which is not the same as the process being gone or another one.
const unknown = (pid, why) => Object.assign(new Error('The system could not say whether process ' + pid + ' is still the one written down' + (why ? ' (' + why + ')' : '') + '.'), { code: 'identity_unknown' });

/**
 * What tells one process from every other that ever had its id: the program
 * it runs and the moment it started. Null when the process is gone (or is one
 * of another user, so never ours); rejects with code identity_unknown when the
 * system could not be asked. On Windows a process this user may not look into
 * (one started as administrator) is denied|<its name>: see ownedProcess.
 */
export function processIdentity(pid) {
  const id = Number(pid);
  if (!Number.isInteger(id) || id <= 0) return Promise.resolve(null);
  if (process.platform === 'linux') {
    try {
      // Field 22 of /proc/<pid>/stat is the start time; the command name before it may contain spaces and parentheses.
      // A program replaced on disk while it runs (a package manager updated it) is named with " (deleted)" after it:
      // still the process that was started then.
      const stat = fs.readFileSync('/proc/' + id + '/stat', 'utf8');
      return Promise.resolve(fs.readlinkSync('/proc/' + id + '/exe').replace(/ \(deleted\)$/, '') + '|' + stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
    } catch (error) { return ['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(error.code) ? Promise.resolve(null) : Promise.reject(unknown(id, error.code)); }
  }
  const [file, args] = process.platform === 'win32'
    ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', UTF8_OUTPUT + '$p = Get-Process -Id ' + id + ' -ErrorAction SilentlyContinue; if ($p -and $p.Path) { $p.Path + "|" + $p.StartTime.ToFileTimeUtc() } elseif ($p) { "denied|" + $p.ProcessName }; exit 0']]
    : ['/bin/ps', ['-p', String(id), '-o', 'lstart=', '-o', 'comm=']];
  // ps prints the start time in the language and time zone of whoever asks; an identity must not depend on that.
  const env = process.platform === 'win32' ? process.env : { ...process.env, LC_ALL: 'C', TZ: 'UTC' };
  // Nothing printed is a process that is not there (ps says so by its exit code 1 as well; PowerShell ends with 0
  // after looking); a program that could not be run, or that took longer than it may, has said nothing about it.
  return new Promise((resolve, reject) => execFile(file, args, { timeout: 10000, windowsHide: true, encoding: 'utf8', env }, (error, stdout) => {
    const said = String(stdout || '').trim();
    if (!error || (error.code === 1 && !said && !error.killed && process.platform !== 'win32')) resolve(said || null);
    else reject(unknown(id, error.killed ? 'it took too long' : error.code));
  }));
}

/**
 * When a process began, asked of the system at once (where it has to be known without waiting: the holder of a lock,
 * ./client-credentials.mjs). On Linux the clock ticks from the computer's start to it, which stay what they were
 * whatever the clock is set to since; elsewhere the moment, in milliseconds since 1970, as the system wrote it then.
 * null where there is no such process; undefined where the system could not say (a process of an administrator, a
 * program that could not be run). Compared with sameStart.
 */
export function processStartedAt(pid) {
  const id = Number(pid);
  if (!Number.isInteger(id) || id <= 0) return null;
  if (process.platform === 'linux') {
    try {
      // (Field 22 of /proc/<pid>/stat, after a command name that may contain spaces and parentheses.)
      const stat = fs.readFileSync('/proc/' + id + '/stat', 'utf8'), ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
      return Number.isSafeInteger(ticks) ? ticks : undefined;
    } catch (error) { return ['ENOENT', 'ESRCH'].includes(error.code) ? null : undefined; }
  }
  const windows = process.platform === 'win32';
  const [file, args] = windows
    ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '$p = Get-Process -Id ' + id + ' -ErrorAction SilentlyContinue; if ($p) { try { $p.StartTime.ToFileTimeUtc() } catch { "unknown" } }; exit 0']]
    : ['/bin/ps', ['-p', String(id), '-o', 'lstart=']];
  // (ps says the start in the language and time zone of whoever asks: asked in C and UTC, as processIdentity does.)
  const result = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, timeout: 10000, env: windows ? process.env : { ...process.env, LC_ALL: 'C', TZ: 'UTC' } });
  const said = String(result.stdout || '').trim();
  if (result.error || result.signal || (result.status !== 0 && !(result.status === 1 && !said && !windows))) return undefined;
  if (!said) return null;
  if (windows) return /^\d+$/.test(said) ? Number((BigInt(said) - 116444736000000000n) / 10000n) : undefined;
  const at = Date.parse(said + ' UTC');
  return Number.isFinite(at) ? at : undefined;
}
/** When this process began, as processStartedAt says it: elsewhere than on Linux without asking anything (Node's own start, a moment after the process's). */
export const ownStart = () => process.platform === 'linux' ? processStartedAt(process.pid) : Math.round(performance.timeOrigin);
/** Whether two starts as processStartedAt says them are one process's: the same tick on Linux; elsewhere within seconds (ps tells the second only, and Node starts a moment after its process). */
export const sameStart = (a, b) => process.platform === 'linux' ? a === b : Math.abs(a - b) <= 10000;

/**
 * Whether the process written down (its id and its identity, as processIdentity said it then) still runs: the same
 * program, started at the same moment, under that id. A process the system shows but will not say more of (started as
 * administrator, seen from a DevMate that is not) is not known where it runs the program written down (it may well be
 * that one): rejects with identity_unknown then, as where the system could not be asked; it is another process where
 * it runs another program.
 */
export async function stillThere(pid, identity, identify = processIdentity) {
  if (typeof identity !== 'string') return false;
  const now = await identify(pid);
  if (typeof now === 'string' && now.startsWith('denied|')) {
    const program = path.win32.basename(identity.slice(0, identity.lastIndexOf('|'))).replace(/\.exe$/i, '').toLowerCase();
    if (now.slice(7).toLowerCase() === program) throw unknown(pid, 'it runs as another user, or as administrator');
    return false;
  }
  return now === identity;
}
// The moment a process started, of what processIdentity says of it (program|start), or null.
export const startOf = identity => typeof identity === 'string' && !identity.startsWith('denied|') ? identity.slice(identity.lastIndexOf('|') + 1) : null;
/**
 * Whether one of the processes written down (each its id and its identity, as processIdentity said it as it started)
 * still runs (stillThere). A process that replaced its program since, as /usr/bin/env does with the node it starts, is
 * the same process: under the same id, started at the same moment. Rejects with identity_unknown where the system could
 * not say of one.
 */
export async function anyStillThere(processes, identify = processIdentity) {
  for (const { pid, identity } of processes) {
    const same = async id => { const seen = await identify(id); return startOf(seen) && startOf(seen) === startOf(identity) ? identity : seen; };
    if (await stillThere(pid, identity, same)) return true;
  }
  return false;
}

/**
 * A connector the runtime started (cloudflared, tunnel-client, ssh) is written
 * down in the instance directory. A runtime that died without stopping its
 * connector leaves that record behind, and its successor ends exactly that
 * process before starting a new one, so connectors never pile up. A process id
 * that was reused by something else no longer matches and is left alone.
 */
export function ownedProcess(file, { identify = processIdentity, terminate = processTree.terminatePidTree } = {}) {
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  // Whether the process written down is still that one (stillThere).
  const still = record => stillThere(record?.pid, record?.identity, identify);
  // pid: forgotten only while what is written down is still that process. A runtime that ended one connector while
  // the next runtime wrote down its own must not take the newer record away (its connector could never be found).
  const forget = pid => {
    if (pid !== undefined) { try { if (read()?.pid !== pid) return; } catch (error) { if (error.code === 'ENOENT') return; } }
    fs.rmSync(file, { force: true });
  };
  return {
    forget,
    // about: what the process was started for, written beside it (a connector that outlives the runtime is taken back
    // by the next one only where it is still what that one would start).
    // still: whether it is still to be written once its identity is known (asking the system can take seconds).
    // (Written whole or not at all: a record read half written was taken for garbage and removed.)
    async remember(pid, about = {}, wanted = () => true) {
      const identity = await identify(pid);
      if (!identity || identity.startsWith('denied|') || !wanted()) return false;
      writeAtomic(file, JSON.stringify({ ...about, pid, identity }) + '\n');
      return true;
    },
    /** Adds to what is written down of a process, where it is still that process's record: at once, with no asking who it is. */
    amend(pid, fields) {
      try {
        const record = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (record?.pid !== pid) return false;
        writeAtomic(file, JSON.stringify({ ...record, ...fields }) + '\n');
        return true;
      } catch { return false; }
    },
    /**
     * The record of a process that still runs as the one written down, where `fits` takes it; otherwise null. Rejects
     * (identity_unknown) where the system could not say: the record stays.
     */
    async adopt(fits = () => true) {
      let record;
      try { record = read(); } catch { return null; }
      if (typeof record?.identity !== 'string' || !fits(record)) return null;
      return await still(record) ? record : null;
    },
    // Ends the process written down, where it is still that one, and forgets it. Where the system could not say who it
    // is, nothing is ended and the record stays (identity_unknown): forgotten, a connector still running would go on
    // serving its public address with nobody left who could find it.
    async reap() {
      let record;
      try { record = read(); }
      catch (error) { if (error.code !== 'ENOENT') forget(); return { reaped: false }; }
      let reaped = false;
      if (await still(record)) {
        // (Asked again just before it is ended: where the system cannot say then, that is not knowing either.)
        let notKnown = null;
        const result = await terminate(record.pid, { verifyIdentity: () => still(record).catch(error => { notKnown = error; throw error; }) });
        if (!result.exitConfirmed && notKnown) throw notKnown;
        if (!result.exitConfirmed) throw Object.assign(new Error('A connector left by an earlier runtime (process ' + record.pid + ') could not be stopped.'), { code: 'orphan_connector' });
        reaped = true;
      }
      forget(record.pid);
      return { reaped, pid: record.pid };
    }
  };
}
