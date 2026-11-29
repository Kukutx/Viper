import { spawnSync } from 'node:child_process';

// Whether a process has ended (runtime-jobs.test.mjs, runtime-ssh-connection.test.mjs). One that ended is found by its
// pid until its parent collects it: a process whose parent ended first is collected by launchd, a moment later on
// macOS, and until then kill(pid, 0) still finds it. Seen on the Mac on 11-29: in 4 of 120 runs of the cancellation of
// runtime-jobs.test.mjs the tool child's pid answered once its end was confirmed, while its group already answered as a
// group of ended processes does there (EPERM), and ps no longer listed it a moment later; an exited child that is not
// collected answers kill(pid, 0) there and ps shows it as Z. What ps says of it is what counts: not listed, or Z.
export function ended(pid) {
  try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') return true; throw error; }
  if (process.platform === 'win32') return false;
  const state = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
  return state === '' || state.startsWith('Z');
}
