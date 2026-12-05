import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import processTree from './platform/process-tree.js';
import {
  createRuntimeClient, DEFAULT_RUNTIME_PORT, instanceFiles, matchesRuntime, readRuntimeRecord
} from './client.mjs';
import { probeInstanceLock } from './instance-lock.mjs';
// (Not ./cloudflare-connection.mjs itself: this file also runs in an editor's own process, where what that one loads,
// the store and node:sqlite with it, has no place.)
import { ownedProcess } from './platform/owned-process.mjs';
import userPath from './platform/user-path.cjs';
import { ensureInstanceDirectory } from './platform/instance-acl.mjs';
import { VERSION, newerVersion } from './version.mjs';

const { childExited, terminateProcessTree } = processTree;
const { completePath } = userPath;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const LOG_ROTATE_BYTES = 5 * 1024 * 1024;

function timeout(value, fallback = 20000) {
  const result = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(result) || result < 100 || result > 120000) throw new Error('Timeout must be 100..120000 milliseconds');
  return result;
}

function runtimePort(value) {
  const port = value === undefined ? DEFAULT_RUNTIME_PORT : Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be an integer from 1 to 65535');
  return port;
}

/** The newest part of the runtime log, for showing why a start failed. */
export function runtimeLogTail(instanceRoot, { from = 0, bytes = 4000 } = {}) {
  const file = instanceFiles(instanceRoot).log;
  try {
    const size = fs.statSync(file).size, start = Math.max(from, size - bytes), length = size - start;
    if (length <= 0) return '';
    const fd = fs.openSync(file, 'r');
    try { const buffer = Buffer.alloc(length); fs.readSync(fd, buffer, 0, length, start); return buffer.toString('utf8').trim(); }
    finally { fs.closeSync(fd); }
  } catch { return ''; }
}
function startFailure(instanceRoot, from) {
  const lines = runtimeLogTail(instanceRoot, { from }).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  for (const line of lines.toReversed()) {
    try { const entry = JSON.parse(line); if (entry.event === 'failed') return { code: entry.code, message: entry.message }; } catch {}
  }
  // A failure while loading the program itself is reported by Node, not by the runtime.
  const thrown = lines.findLast(line => /^[A-Za-z]*Error: /.test(line));
  return thrown ? { message: thrown } : lines.length ? { message: lines.slice(-3).join(' | ') } : null;
}

// A runtime that holds its instance and answers nobody is not ended by DevMate: a process is ended by its number only
// by the person at the computer, who is told how.
const endIt = current => current.owner?.pid
  ? 'A runtime that stays like this is ended by its process: ' + (process.platform === 'win32' ? 'taskkill /pid ' + current.owner.pid + ' /t /f' : 'kill ' + current.owner.pid) + '. Then start again: devmate start'
  : 'A runtime that stays like this is ended in the system\'s list of processes (a node process running DevMate\'s main.mjs). Then start again: devmate start';

// Remove the record of a dead runtime, but never one a new runtime published in the meantime.
function discardStaleRecord(files) {
  const read = () => { try { return fs.readFileSync(files.record, 'utf8'); } catch { return null; } };
  const seen = read();
  if (seen !== null && seen === read()) fs.rmSync(files.record, { force: true });
}

/**
 * What is true about this instance right now. The instance lock is the only
 * proof of life: it exists exactly while a runtime process holds it, so a
 * record left behind by a crash never reads as "running" and a recycled
 * process id is never mistaken for a runtime.
 */
export async function runtimeStatus({ instanceRoot, clientFactory = createRuntimeClient, probe = probeInstanceLock } = {}) {
  const files = instanceFiles(instanceRoot);
  const owner = await probe(files.directory);
  // A clean stop removes the record. One that is still there was left by a runtime that died.
  if (!owner.alive) return { state: 'stopped', instanceRoot: files.directory, running: false, ...(fs.existsSync(files.record) ? { crashed: true } : {}) };
  const alive = { instanceRoot: files.directory, running: false, processAlive: true,
    ...(owner.pid ? { owner: { pid: owner.pid, generation: owner.generation } } : {}) };
  if (!owner.responsive) return { ...alive, state: 'unavailable' };
  let record = null;
  try { record = readRuntimeRecord(files.directory); } catch {}
  // The record is published last. Until it names the live owner, that runtime is still starting.
  if (!record || record.generation !== owner.generation) return { ...alive, state: 'starting' };
  let health = null;
  try { health = await clientFactory({ instanceRoot: files.directory }).health({ timeoutMs: 1500 }); } catch {}
  const running = matchesRuntime(health, record);
  return { ...alive, state: running ? 'ready' : health?.status === 'stopping' ? 'stopping' : 'unavailable', running, record, health };
}

// What an editor injects into its own processes, and what Claude Code (or the app it runs in) puts on what it starts:
// the marks of its session (an agent started later would take itself for one inside that session, a child of a session
// that has ended), who is signed in, the socket and token of its messaging (a credential every command a client runs
// would hold), and how that one session was to behave, and the app's crash handler and traces. What the owner set for
// Claude Code itself (CLAUDE_CONFIG_DIR, a provider such as CLAUDE_CODE_USE_BEDROCK) stays, and so do the owner's own
// Electron settings (ELECTRON_MIRROR for the projects they build): an editor's are the three that make it run as Node.
// Codex's sandbox marks stay too: a runtime started inside that sandbox is in it, and says so.
const SESSION_MARKS = new RegExp('^(VSCODE_|CLAUDE_AGENT_SDK_|CLAUDE_CODE_MESSAGING_|CLAUDE_CODE_EMIT_|CLAUDE_PREVIEW_)|^(ELECTRON_RUN_AS_NODE|ELECTRON_NO_ATTACH_CONSOLE|ELECTRON_NO_ASAR|' +
  'CHROME_CRASHPAD_PIPE_NAME|BAGGAGE|SENTRY-TRACE|CLAUDECODE|CLAUDE_PID|AI_AGENT|HOST_SESSION_ID|CHILD_SESSION|' +
  'CLAUDE_CODE_(ENTRYPOINT|SESSION_ID|HOST_SESSION_ID|CHILD_SESSION|SESSION_ATTENDED|SDK_HAS_HOST_AUTH_REFRESH|EXECPATH|USER_EMAIL|ACCOUNT_UUID|ORGANIZATION_UUID|OAUTH_SCOPES|' +
  'DESKTOP_APP_VERSION|TERMINAL_MCP_TOOLS|REPORT_FINDINGS|SIMPLE|DISABLE_CRON|EAGER_FLUSH|ENABLE_ASK_USER_QUESTION_TOOL|ENABLE_SDK_FILE_CHECKPOINTING|STARTUP_FAILURE_RESULTS|DISABLE_TERMINAL_TITLE))$', 'i');

// A connector left behind runs without a window of its own: on Windows only force ends it, and asking it first only
// waited 2.5 seconds for nothing.
const byForce = (pid, options) => processTree.terminatePidTree(pid, { ...options, ...(process.platform === 'win32' ? { gracefulWaitMs: 0 } : {}) });

export async function startRuntime({
  instanceRoot,
  port,
  timeoutMs,
  nodePath = process.execPath,
  entryPath = fileURLToPath(new URL('./main.mjs', import.meta.url)),
  spawnImpl = spawn,
  clientFactory = createRuntimeClient,
  probe = probeInstanceLock
} = {}) {
  const files = instanceFiles(instanceRoot);
  if (port !== undefined) runtimePort(port);
  const deadline = Date.now() + timeout(timeoutMs);
  const status = () => runtimeStatus({ instanceRoot: files.directory, clientFactory, probe });
  const remaining = () => Math.min(100, Math.max(1, deadline - Date.now()));
  // Another editor window, the CLI or a previous call may already be running or
  // starting this instance. Join it; never start a second one beside it.
  let current = await status();
  while (current.processAlive && !current.running && Date.now() < deadline) { await pause(remaining()); current = await status(); }
  const remember = ran => rememberPort(files, ran);
  if (current.running) { remember(current.record?.port); return { ...current, started: false, attached: true }; }
  if (current.processAlive) {
    const error = new Error('A DevMate runtime process' + (current.owner ? ' (' + current.owner.pid + ')' : '') + ' holds this instance but is not ready (' + current.state + '). See ' + files.log + '. ' + endIt(current));
    error.code = 'RUNTIME_ALREADY_RUNNING';
    throw error;
  }
  if (!path.isAbsolute(nodePath) || !fs.statSync(nodePath, { throwIfNoEntry: false })?.isFile()) throw new Error('An existing absolute Node executable is required');
  if (!path.isAbsolute(entryPath) || !fs.statSync(entryPath, { throwIfNoEntry: false })?.isFile()) throw new Error('DevMate runtime entry is missing');
  // Where nothing is written down yet (a runtime that no launcher of this version started or stopped, which ended
  // unexpectedly), the record it left says where it ran.
  let kept;
  if (port === undefined) {
    try { kept = Number(fs.readFileSync(portFileOf(files), 'utf8').trim()); } catch { /* none written */ }
    if (!(Number.isInteger(kept) && kept >= 1 && kept <= 65535) && current.crashed) { try { kept = readRuntimeRecord(files.directory)?.port; } catch { /* no record that can be read */ } }
  }
  const selectedPort = runtimePort(Number.isInteger(kept) && kept >= 1 && kept <= 65535 ? kept : port);
  ensureInstanceDirectory(files.directory);
  if ((fs.statSync(files.log, { throwIfNoEntry: false })?.size || 0) > LOG_ROTATE_BYTES) fs.renameSync(files.log, files.log + '.1');
  const logStart = fs.statSync(files.log, { throwIfNoEntry: false })?.size || 0;
  const fd = fs.openSync(files.log, 'a', 0o600);
  let child;
  let launchError;
  try {
    // The runtime outlives the editor window that started it and serves every other entry too:
    // it gets the owner's environment, not the variables an editor injects into its own processes.
    // An entry started from a desktop icon has a minimal PATH; the usual tool directories are added so that
    // commands, package managers and agent CLIs are found whichever entry happened to start the runtime.
    // (Nor what Claude Code, or the app it runs in, puts on what it starts, where its MCP server, DevMate's bridge, starts
    // the runtime: see SESSION_MARKS.)
    const environment = completePath(Object.fromEntries(Object.entries(process.env).filter(([name, value]) => !SESSION_MARKS.test(name) &&
      // The app's proxy for one session's requests, which ends with it.
      !(/^ANTHROPIC_BASE_URL$/i.test(name) && process.env.CLAUDECODE && /^https?:\/\/(?:127\.\d+\.\d+\.\d+|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(value)))));
    child = spawnImpl(nodePath, [entryPath, '--instance', files.directory, '--port', String(selectedPort)], {
      cwd: files.directory, detached: true, windowsHide: true, shell: false,
      env: environment, stdio: ['ignore', fd, fd]
    });
    child.once('error', error => { launchError = error; });
  } finally {
    fs.closeSync(fd);
  }
  try {
    while (Date.now() < deadline) {
      if (launchError) throw launchError;
      current = await status();
      if (current.running) {
        remember(current.record.port);
        if (current.record.pid === child.pid) { child.unref(); return { ...current, started: true, attached: false }; }
        // Another starter's runtime won. This one's own process normally left by itself when the lock refused it. One
        // that is still on its way must not stay behind: it would take the instance over the moment the winner is
        // stopped, and a runtime its owner stopped would be running again.
        if (!childExited(child)) await terminateProcessTree(child);
        return { ...current, started: false, attached: true };
      }
      if (childExited(child) && !current.processAlive) {
        const reason = startFailure(files.directory, logStart);
        const error = new Error('DevMate runtime exited before readiness' + (reason ? ': ' + reason.message.replace(/\.\s*$/, '') : '') + '. See ' + files.log);
        if (reason?.code) error.code = reason.code;
        throw error;
      }
      await pause(remaining());
    }
    throw new Error(`DevMate runtime startup timed out. See ${files.log}`);
  } catch (error) {
    if (child && !childExited(child)) await terminateProcessTree(child);
    // No runtime holds this instance now: a quick tunnel kept for the one that should have started (a restart that
    // did not get this far) would forward the public address to a port nobody holds, which any program could take.
    if (!(await status().catch(() => ({}))).processAlive) await ownedProcess(path.join(files.directory, 'quick-tunnel.json'), { terminate: byForce }).reap().catch(() => {});
    throw error;
  }
}

// The port is the instance's, not that of the entry which happens to start it. The one a runtime of this instance ran
// on is written down beside its state (when a launcher starts it, joins it or stops it), and a start that names no port
// takes it: clients on this computer and the route of a tunnel are set to that port, and a start from another entry
// (the browser, a plain `devmate start`, another editor) moved the runtime away from them. A port that is named wins
// and is the one remembered from then on. One that is taken by another program meanwhile is said to be taken, as
// ever; none is picked.
const portFileOf = files => path.join(files.directory, 'port');
function rememberPort(files, ran) {
  if (!Number.isInteger(ran) || ran < 1 || ran > 65535) return;
  const file = portFileOf(files);
  try { if (fs.readFileSync(file, 'utf8').trim() === String(ran)) return; } catch { /* not written yet */ }
  try { fs.writeFileSync(file, ran + '\n', { mode: 0o600 }); } catch { /* the next start writes it */ }
}

/**
 * Which copy of DevMate a restart from this entry starts. Entries of several versions share one instance (the command
 * line, an editor's extension, Obsidian's plugin), and one that is older than the runtime would stop it and start its
 * own older copy in its place: where the newer one stored its state in a format the older does not read, that start
 * fails, and no runtime runs at all. So a runtime newer than this entry is started again from its own files, as its
 * record says (entry, node); where those are gone, nothing is stopped, and the entry says how to update itself.
 * Answers what to pass to startRuntime: nothing for this entry's own copy.
 */
export function restartPlan(current, { version = VERSION, nodePath } = {}) {
  // (A runtime that holds the instance and is stopping, or whose stop failed, is the one a stop would end as well.)
  const running = current?.running || current?.processAlive ? current.record : null;
  if (!running || !newerVersion(running.version, version)) return {};
  const there = file => typeof file === 'string' && path.isAbsolute(file) && fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;
  if (!there(running.entry)) throw Object.assign(new Error('DevMate ' + running.version + ' runs here, newer than this DevMate (' + version + '), and the folder it was started from is not there any more: started from here, the older ' + version +
    ' would take its place. Nothing was stopped. Update this DevMate first (the command line: devmate update; an editor: update its DevMate extension), or restart DevMate from the entry that has ' + running.version + '.'), { code: 'RUNTIME_NEWER' });
  return { entryPath: running.entry, ...(there(running.node) ? { nodePath: running.node } : nodePath ? { nodePath } : {}), newer: running.version };
}

/**
 * What runs in the instance, once a runtime that is starting there has said which it is (its record): a restart is
 * planned for that one, and its stop ends that one only (stopRuntime, generation). Planned while it starts, a restart
 * would know no record and no generation, and the stop that follows could end a newer runtime and start this entry's
 * older copy in its place. One that does not say it within the time is not stopped: the restart is refused.
 */
export async function settledStatus(read, { timeoutMs } = {}) {
  const deadline = Date.now() + timeout(timeoutMs);
  let current = await read();
  while (current?.state === 'starting' && Date.now() < deadline) { await pause(100); current = await read(); }
  if (current?.state === 'starting') throw Object.assign(new Error('A DevMate runtime is starting in this instance and has not said yet which one it is; nothing was stopped. Restart it again in a moment.'), { code: 'RUNTIME_STARTING' });
  return current;
}

/**
 * Stop the runtime and start it again at once: from this entry, or from the files of a newer one that runs (restartPlan).
 * generation: the runtime a host saw and restarts by itself (an update of the editor's extension). Several hosts see it
 * at once: the first to claim it restarts it, and where another runtime, or none, is there by now, somebody restarted it
 * already. The others stop nothing.
 */
export async function restartRuntime({ instanceRoot, port, version = VERSION, generation, clientFactory = createRuntimeClient, probe = probeInstanceLock, start = startRuntime, stop = stopRuntime,
  status = () => runtimeStatus({ instanceRoot, clientFactory, probe }), ...rest } = {}) {
  const current = await settledStatus(status, { timeoutMs: rest.timeoutMs });
  if (!generation) return restartNow(current, { instanceRoot, port, version, clientFactory, probe, start, stop, ...rest });
  const changed = () => Object.assign(new Error('The DevMate runtime was restarted meanwhile; nothing was stopped.'), { code: 'RUNTIME_CHANGED' });
  if (current.record?.generation !== generation) throw changed();
  const claim = path.join(instanceFiles(instanceRoot).directory, 'restart-' + generation.replace(/[^\w-]/g, ''));
  try { fs.writeFileSync(claim, '', { flag: 'wx', mode: 0o600 }); }
  catch (error) { throw error.code === 'EEXIST' ? changed() : error; }
  try { return await restartNow(current, { instanceRoot, port, version, clientFactory, probe, start, stop, ...rest }); }
  finally { fs.rmSync(claim, { force: true }); }
}
async function restartNow(current, { instanceRoot, port, version, clientFactory, probe, start, stop, ...rest }) {
  const plan = restartPlan(current, { version, nodePath: rest.nodePath });
  // The runtime the plan was made for is the one stopped, and no other that took its place meanwhile.
  await stop({ instanceRoot, timeoutMs: rest.timeoutMs, clientFactory, probe, again: true, ...(current.record?.generation ? { generation: current.record.generation } : {}) });
  // A port the owner chose for the runtime stays its port: one that is not named again is the one that ran.
  const started = await start({ ...rest, instanceRoot, clientFactory, probe, ...(port !== undefined ? { port } : current.running && Number.isInteger(current.record?.port) ? { port: current.record.port } : {}),
    ...(plan.entryPath ? { entryPath: plan.entryPath } : {}), ...(plan.nodePath ? { nodePath: plan.nodePath } : {}) });
  return plan.newer ? { ...started, startedFrom: plan.entryPath, note: 'DevMate ' + plan.newer + ' was started again from its own files: this entry (' + version + ') is older. Update it: ' + (rest.updateHint || 'devmate update') + '.' } : started;
}

// again: the runtime is stopped in order to be started again at once (a restart, an update). It is told so, and what
// lives on between two runtimes stays (a quick tunnel and its address, ./cloudflare-connection.mjs).
// generation: the runtime that is to be stopped, as one look at it found it (a restart planned what starts after it by
// that look); another that runs in its place now is not stopped.
export async function stopRuntime({
  instanceRoot, timeoutMs, clientFactory = createRuntimeClient, probe = probeInstanceLock, again = false, generation
} = {}) {
  const files = instanceFiles(instanceRoot);
  const duration = timeout(timeoutMs);
  const current = await runtimeStatus({ instanceRoot: files.directory, clientFactory, probe });
  if (generation && current.processAlive && current.record?.generation !== generation) throw Object.assign(new Error('Another DevMate runtime took this instance over while this one was being restarted; nothing was stopped. Look again: devmate status'), { code: 'RUNTIME_CHANGED' });
  if (!current.processAlive) {
    // An explicit stop also settles a crash: nothing is left that asks a host to start the runtime again. Where the
    // runtime ran is kept all the same, for the next start.
    if (current.crashed) { try { rememberPort(files, readRuntimeRecord(files.directory)?.port); } catch { /* no record that can be read */ } discardStaleRecord(files); }
    // A quick tunnel a runtime left running for a restart that did not get as far as the start is ended by a stop all
    // the same: with no runtime it forwards its address to a port anything on this computer may take. So is a connector
    // a runtime that was killed left behind. (quick-tunnel.json and connector.json are where the connections write them
    // down.) One that could not be ended is said.
    const left = [];
    if (!again) for (const name of ['quick-tunnel.json', 'connector.json']) await ownedProcess(path.join(files.directory, name), { terminate: byForce }).reap().catch(error => { left.push(error.message); });
    return { stopped: true, alreadyStopped: true, instanceRoot: files.directory, ...(left.length ? { warning: left.join(' ') + ' Nothing of it was ended: run devmate stop again in a moment.' } : {}) };
  }
  const stoppable = current.record && ['ready', 'stopping', 'shutdown_failed'].includes(current.health?.status) &&
    matchesRuntime({ ...current.health, status: 'ready' }, current.record);
  if (!stoppable) throw new Error('The runtime process' + (current.owner ? ' (' + current.owner.pid + ')' : '') + ' is ' + current.state + ' and does not answer as this instance; nothing was stopped. ' + endIt(current));
  // The port it ran on is written down before it stops: a runtime that no launcher of this version started (one that
  // ran before an update, or `devmate serve`) has none written, and a restart from an editor moved it.
  rememberPort(files, current.record.port);
  const expectedGeneration = current.record.generation, restarting = path.join(files.directory, 'restarting');
  if (again) fs.writeFileSync(restarting, '', { mode: 0o600 });
  try { await clientFactory({ instanceRoot: files.directory }).call('runtime.stop', { expectedGeneration }, { timeoutMs: duration }); }
  catch (error) { fs.rmSync(restarting, { force: true }); throw error; }
  const deadline = Date.now() + duration;
  while (Date.now() < deadline) {
    const owner = await probe(files.directory);
    if (!owner.alive) return { stopped: true, instanceRoot: files.directory, generation: expectedGeneration };
    if (owner.generation && owner.generation !== expectedGeneration) throw new Error('Runtime generation changed while stopping');
    await pause(100);
  }
  throw new Error('Runtime stop is still pending: it is waiting for its own processes to end. Nothing was killed; run stop again or see ' + files.log);
}
