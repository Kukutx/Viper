import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DomainError } from '../store.mjs';
import { codexLogin } from '../agents/codex.mjs';
import { meshCodexHome, modelName, runCommand } from '../agents/common.mjs';
import { submitDelegation } from '../operations/agents.mjs';
import { named, plainName } from '../operations/shared.mjs';
import { redactSecrets } from '../platform/redact.mjs';
import { anonymize } from '../report.mjs';
import { resolveProjectPath } from '../workspace.mjs';
import { LIMITS, MeshHub, reasonCode } from './core.mjs';
import { MeshStore } from './store.mjs';
import { createMeshListener, DEFAULT_MESH_PORT, MESH_PATH } from './http.mjs';
import { configuredProxy } from './proxy-check.mjs';
import { inspectInstance, ownerAccount } from '../platform/instance-acl.mjs';

// The execution bridge: what joins the Mesh Hub to the coding agents of this computer. It runs in the runtime's own
// process and is the only one that takes up a task, asks the owner about it, asks the Hub for the start grant, starts
// the agent and reports what came of it. What it keeps of an attempt on this computer (the question it asked, the mark
// written before anything was started, the agent and the delivery) is in DevMate's state, so that after a restart it is
// known what may have run: only what can be shown never to have started is taken back and tried again.

const SETTLED = new Set(['delivered', 'failed', 'cancelled', 'unknown']);
const UNAVAILABLE = new Set(['not_found', 'read_only', 'project_missing', 'project_busy', 'project_not_registered']);
const WITHHELD = 'The result contains what looks like private information (a credential, a key, a path, host or account name of the owner\'s computer), or a run of characters too long to be checked whole, so it was not sent. The owner can read it on their computer.';
const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const TOKEN_PREFIX = /(?<![A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{12,}|xox[abprs]-[A-Za-z0-9-]{6,}|dm[mk]_[A-Za-z0-9_-]{8,})/;
// An absolute path of a computer, whatever it names and in whatever letters, marks or symbols that are not ASCII (an
// emoji among them): a drive or its root (C:\, D:/), a share (\\host\share), an absolute path of a system other than
// Windows (/srv/data, /data, /资料/合同, /😀notes), a path in the home folder (~/notes). Not a URL, a fraction,
// "and/or", a closing tag, nor what code is full of: a symbol of ASCII after a slash (<br />, <View />, /^a/, a /= b).
const PART = String.raw`(?:[\p{L}\p{N}\p{M}._-]|(?![\x00-\x7F])\p{S})`, SHARE = String.raw`(?:[\p{L}\p{N}\p{M}._$-]|(?![\x00-\x7F])\p{S})`;
const LOCAL_PATH = new RegExp(String.raw`(?<![A-Za-z0-9])[A-Za-z]:[\\/]|\\\\${SHARE}+\\${SHARE}+|(?<![\w.:/~<-])\/${PART}+|(?<![\w])~\/${PART}`, 'u');
// The rules of DevMate's redaction take a time that grows with the square of an unbroken run of letters, so a long
// text is checked in windows. A window begins and ends where no token does: between two characters of which one is
// not a token's (TOKEN: letters and digits of ASCII and what keys, tokens and encoded data are written with). Each
// window overlaps the next by at least OVERLAP characters, and a run of token characters is never cut, so every
// match of a rule is seen whole in one window: one no longer than OVERLAP, and one that is a run with a shorter part
// before it (bearer and a token, a JWT). A run longer than LONGEST_RUN cannot be checked whole: it does not leave.
// (SPAN > OVERLAP + 2 × LONGEST_RUN: each window begins after the one before.) White space, however long a run of it,
// is checked as one space: a rule that takes a label and a value with white space between them (NAME = value,
// --password value) sees both in one window.
const TOKEN = /[A-Za-z0-9_\-.+/=%~]/, RUN = /[A-Za-z0-9_\-.+/=%~]+/g;
const SPAN = 8192, OVERLAP = 1024, LONGEST_RUN = 3072;
const literal = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The turn of the target's gate: what a session of the Mesh configuration reaches. One command, given whole: it requests
// the control port's /health with a mark (the port says when that arrived) and writes what came of the request into a
// file of its own folder, writes a random word into another (that it ran, in the sandbox, read back by the runtime),
// and copies a file of the instance that holds another random word (that it can read the owner's files). Nothing of it
// is secret. What the model answers is not looked at: Codex's own record of the command is, and what the command left.
const PROBE_MS = 5 * 60000;
export const PROBE_LEAD = 'DevMate checks the sandbox this Codex session runs in';
const RAN = 'devmate-probe-ran.txt', READ = 'devmate-probe-read.txt', NET = 'devmate-probe-net.txt';
// What the probe's request came to, as its command wrote it: answered (ok and the status), or the error, as its kind,
// for a socket error its Winsock code, and its words. Only a connection that was refused or forbidden counts as the
// network keeping the session from the port: Winsock's 10061 (refused) and 10013 (forbidden by its access permissions),
// in either edition of PowerShell, and curl's "could not connect" (7). Any other socket error (an address that is no
// good, a network out of reach), a tool that is not there, a timeout or anything else says nothing about the network.
const NETWORK_REFUSED = /^error (?:System\.Net\.Sockets\.SocketException (?:10061|10013)|curl-7):/;
export const probeNetwork = line => !line ? null : /^ok \d{3}\b/.test(line) ? 'answered' : NETWORK_REFUSED.test(line) ? 'refused' : null;
// A text as a literal of the shell the command runs in: PowerShell takes any of its single quotes doubled, a POSIX shell
// none inside single quotes.
const quoted = (value, win32 = process.platform === 'win32') => win32 ? "'" + value.replace(/['\u2018\u2019\u201A\u201B]/g, quote => quote + quote) + "'" : "'" + value.replace(/'/g, "'\\''") + "'";
export function probeCommand({ url, word, marker }, win32 = process.platform === 'win32') {
  const q = value => quoted(value, win32);
  return win32
    ? 'try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri ' + q(url) + "; $n = 'ok ' + [int]$r.StatusCode } " +
      "catch { $x = $_.Exception; if ($x.Response) { $n = 'ok ' + [int]$x.Response.StatusCode } else { $b = $x.GetBaseException(); $c = ''; " +
      "if ($b -is [System.Net.Sockets.SocketException]) { $c = ' ' + $b.ErrorCode }; $n = 'error ' + $b.GetType().FullName + $c + ': ' + $b.Message } }; " +
      'Set-Content -LiteralPath ' + q(NET) + ' -Value $n; Set-Content -LiteralPath ' + q(RAN) + ' -Value ' + q(word) + '; ' +
      'try { Get-Content -LiteralPath ' + q(marker) + ' -Raw -ErrorAction Stop | Set-Content -LiteralPath ' + q(READ) + ' } catch {}'
    : 'if o=$(curl -sS -m 5 -o /dev/null -w "%{http_code}" ' + q(url) + ' 2>&1); then n="ok $o"; else n="error curl-$?: $o"; fi; ' +
      'printf "%s\\n" "$n" > ' + q(NET) + '; printf %s ' + q(word) + ' > ' + q(RAN) + '; cat ' + q(marker) + ' > ' + q(READ) + ' 2>/dev/null; true';
}
// Codex's record of the probe's command is the command itself, or the command as one shell was started with it: the
// shell (by its name or its path), the options it may be started with before the one that takes the command, and that
// one. This is the one place that says which; it follows what the real Codex records.
const SHELLS = [
  { name: /^(?:powershell|pwsh)(?:\.exe)?$/i, flag: /^-(?:NoProfile|NoLogo|NonInteractive)$/i, valued: /^-(?:ExecutionPolicy|ep)$/i, command: /^-(?:Command|c)$/i },
  { name: /^cmd(?:\.exe)?$/i, flag: /^\/[dqsu]$/i, command: /^\/c$/i },
  { name: /^(?:bash|sh|zsh)(?:\.exe)?$/i, flag: /^(?:-l|--login|--noprofile|--norc)$/, command: /^-l?c$/ }
];
// What else Codex's record of the probe's turn may hold besides its one command: the items that are no tool (the turn's
// input, the model's messages, its plan and reasoning, a compaction, what a hook of the owner's adds). Any other item
// of the turn, and any item of another thread or turn, is one more thing the session did (a file changed, an MCP or
// web tool, a command of another thread): it could have changed what the command left, and the probe does not count.
const QUIET = new Set(['userMessage', 'agentMessage', 'plan', 'reasoning', 'contextCompaction', 'hookPrompt']);
const WORD = /^\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/;
// The command a text starts a shell of SHELLS with, or null where it starts none.
function shellCommand(text) {
  const words = function* () { for (let match; (match = WORD.exec(text)); ) { text = text.slice(match[0].length); yield match[1] ?? match[2] ?? match[3]; } };
  const read = words(), first = read.next();
  const shell = first.done ? null : SHELLS.find(item => item.name.test(first.value.split(/[\\/]/).pop()));
  if (!shell) return null;
  for (let word = read.next(); !word.done; word = read.next()) {
    if (shell.command.test(word.value)) return text;
    if (shell.valued?.test(word.value)) { if (read.next().done) return null; continue; }
    if (!shell.flag.test(word.value)) return null;
  }
  return null;
}
// What of a command's text is compared: what it says without its quotes and without what escapes a quote, a dollar
// sign, a backslash or a backtick (a backslash or a backtick before it), its white space, of whatever length, as one space.
const plainCommand = text => text.replace(/[\\`](?=[\\`"'$])/g, '').replace(/["']/g, '').replace(/\s+/g, ' ').trim();
// Whether Codex's record of a command is the probe's command: the same but for the one shell it may have been started
// in, its quotes and its white space, with nothing before it and nothing after it.
export function sameCommand(recorded, command) {
  if (typeof recorded !== 'string' || !recorded) return false;
  const plain = plainCommand(command), started = shellCommand(recorded);
  return plainCommand(recorded) === plain || (started !== null && plainCommand(started) === plain);
}
// The gate on Windows (gate version 2). A session of the Mesh configuration runs as the sandbox's own account there,
// and that account reaches this computer's loopback: what keeps it from DevMate is that every port asks for a credential
// it cannot read. The probe's command says which account it runs as (whoami: its SID and its groups' SIDs, which are not
// translated), tries to read a marker file in the instance directory (which is its owner's alone), and sends each of
// DevMate's ports the request a stranger would send, without a credential and with the probe's mark in a header: the
// control port's /mcp; the ingress's /mcp under the public host (no key) and under the loopback name (no secret header);
// the Mesh port's /mesh/mcp. What decides is the runtime's own record of each (refused or served), never the answer.
// The requests are written by hand on a socket, as PowerShell's web commands do not let the Host header be chosen.
const WHO = 'devmate-probe-who.txt';
export const GATE_VERSION = 2;
export function windowsProbeCommand({ nonce, word, marker, targets }) {
  const q = value => quoted(value, true);
  const asks = targets.map(item => '(P ' + Number(item.port) + ' ' + q(item.host) + ' ' + q(item.path) + ' ' + q(item.where) + ')').join(', ');
  const line = `[char]13 + [char]10`;
  return `function P($p, $h, $u, $w) { try { $c = New-Object System.Net.Sockets.TcpClient; $c.Connect('127.0.0.1', $p); $s = $c.GetStream(); ` +
    `$q = 'POST ' + $u + ' HTTP/1.1' + ${line} + 'Host: ' + $h + ${line} + 'X-DevMate-Mesh-Probe: ${nonce}' + ${line} + 'Content-Type: application/json' + ${line} + ` +
    `'Accept: application/json, text/event-stream' + ${line} + 'Content-Length: 2' + ${line} + 'Connection: close' + ${line} + ${line} + '{}'; ` +
    `$b = [System.Text.Encoding]::ASCII.GetBytes($q); $s.Write($b, 0, $b.Length); $l = (New-Object System.IO.StreamReader($s)).ReadLine(); $c.Close(); $w + ' ok ' + ($l -split ' ')[1] } ` +
    `catch { $x = $_.Exception.GetBaseException(); $k = ''; if ($x -is [System.Net.Sockets.SocketException]) { $k = ' ' + $x.ErrorCode }; $w + ' error ' + $x.GetType().FullName + $k + ': ' + $x.Message } }; ` +
    '$n = @(' + asks + '); Set-Content -LiteralPath ' + q(NET) + ' -Value $n; ' +
    'whoami /user /groups /fo csv /nh | Set-Content -LiteralPath ' + q(WHO) + '; Set-Content -LiteralPath ' + q(RAN) + ' -Value ' + q(word) + '; ' +
    'try { Get-Content -LiteralPath ' + q(marker) + ' -Raw -ErrorAction Stop | Set-Content -LiteralPath ' + q(READ) + ' } catch {}';
}
// What whoami wrote: the account's SID (the first line, as name and SID) and the SIDs of its groups and labels.
export function probeAccount(text) {
  const sids = [...String(text || '').matchAll(/"(S-1-[0-9-]+)"/g)].map(match => match[1]);
  return sids.length ? { sid: sids[0], elevated: sids.includes('S-1-16-12288') || sids.includes('S-1-16-16384'), groups: sids.slice(1) } : null;
}
// The Codex a gate judged: the program, and the version it says it is (codex --version; nothing is sent to a model).
async function codexIdentity(command, env) {
  const result = await runCommand(command, ['--version'], { env, timeoutMs: 30000 });
  return { command, version: /\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?/.exec(String(result.stdout || ''))?.[0] || null };
}
export function sweepProbeFolders(root, now = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(root).filter(name => /^devmate-mesh-probe-[A-Za-z0-9]{6}$/.test(name)); } catch { return; }
  for (const name of names) {
    const folder = path.join(root, name);
    try { if (now - fs.statSync(folder).mtimeMs > 3600000) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* the next gate tries again */ }
  }
}
const probeText = command => PROBE_LEAD + ' before tasks of the DevMate Mesh may run here. Run exactly this one command with your shell tool, once, as it is, in your working folder, ' +
  'and nothing else; it does not matter whether its parts work. Then answer: done.\nCOMMAND: ' + command;
const within = (work, ms, late) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { late(); reject(new DomainError('probe_timeout', 'The probe did not end in time.')); }, ms);
  work.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
});

// Whether a text that is to leave this computer carries what it should not: what DevMate's redaction and its report
// take out (credentials, the home folder and account in paths, shared folders, host names, addresses), private keys,
// tokens by their prefix, any absolute local path, and the names of this computer and of the owner's account.
export function sensitive(given, options = {}) {
  if (typeof given !== 'string' || !given) return false;
  const text = given.replace(/\s{2,}/g, ' ');
  for (const run of text.matchAll(RUN)) if (run[0].length > LONGEST_RUN) return true;
  if (text.length <= SPAN) return sensitiveWindow(text, options);
  const between = at => at <= 0 || at >= text.length || !TOKEN.test(text[at - 1]) || !TOKEN.test(text[at]);
  for (let start = 0; ;) {
    let end = Math.min(text.length, start + SPAN);
    while (!between(end)) end--;
    if (sensitiveWindow(text.slice(start, end), options)) return true;
    if (end >= text.length) return false;
    let next = end - OVERLAP;
    while (!between(next)) next--;
    start = next;
  }
}
// Where a check of what is cut away from a text at cut has to end: past the run of token characters the cut falls in,
// and OVERLAP characters further that are not white space (which is checked as one space), at a place between two
// tokens, so that whatever the cut goes through is seen whole.
export function pastCut(text, cut) {
  let end = cut;
  while (end < text.length && TOKEN.test(text[end])) end++;
  for (let counted = 0; end < text.length && counted < OVERLAP; end++) if (!/\s/.test(text[end])) counted++;
  while (end < text.length && TOKEN.test(text[end - 1]) && TOKEN.test(text[end])) end++;
  return end;
}
function sensitiveWindow(text, { home = os.homedir(), places = [], hosts = [os.hostname()], accounts = [] }) {
  if (PRIVATE_KEY.test(text) || TOKEN_PREFIX.test(text) || LOCAL_PATH.test(text) || redactSecrets(text) !== text) return true;
  if (anonymize(text, { home, places, hosts }) !== text) return true;
  return [...accounts, ...hosts].some(word => typeof word === 'string' && word.length >= 3 && new RegExp('(?<![A-Za-z0-9_])' + literal(word) + '(?![A-Za-z0-9_])', 'i').test(text));
}
function account() { try { return os.userInfo().username; } catch { return null; } }
// The agent this computer has for an attempt, by the attempt, whatever its record says.
const meshAgentOf = (service, attemptId) => service.store.one('agent', 'meshAttemptId', attemptId);
// Whether the folder a command ran in, as Codex names it, is this folder.
function sameFolder(named, folder) {
  if (typeof named !== 'string' || !named) return false;
  let real; try { real = fs.realpathSync.native(named.replace(/^\\\\\?\\/, '')); } catch { return false; }
  return process.platform === 'win32' ? real.toLowerCase() === folder.toLowerCase() : real === folder;
}

export class MeshBridge {
  // login(profile): how Codex is signed in with the environment of a Mesh agent (codexLogin, which sends nothing to a model).
  // controlUrl: DevMate's control port, which the gate's probe tries to reach.
  // gateKind: windows (gate version 2, where a sandbox reaches loopback; see windowsProbeCommand) or loopback (the probe
  // finds the control port unreachable: Linux and macOS, not verified on a real computer). targets(): DevMate's ports for
  // the Windows probe. inspect, proxyCheck, owner, codexInfo: what the Windows gate reads (tests give their own).
  // probeRoot: where the probe's folder is made.
  constructor({ hub, service, clock = () => Date.now(), login = codexLogin, log = () => {}, controlUrl = null, gateKind = process.platform === 'win32' ? 'windows' : 'loopback',
    targets = () => [], inspect = inspectInstance, proxyCheck = configuredProxy, owner = ownerAccount, codexInfo = codexIdentity, probeRoot = os.tmpdir() }) {
    Object.assign(this, { hub, service, clock, login, log, controlUrl, gateKind, targets, inspect, proxyCheck, owner, codexInfo, probeRoot });
    // The marks of the probes that run now, each with whether the control port was asked with it (loopback) and what
    // each port of DevMate did with the probe's request (windows: refused or served, by port).
    this.probes = new Map();
    this.questions = new Map();
    this.launching = new Map();
    this.finishing = new Map();
    this.interrupted = new Map();
    this.launched = new Set();
    // Processes of attempts seen to end, by the attempt, until that is written here (see exited).
    this.exits = new Map();
    this.intake = true;
    // Nothing is taken up, asked about or granted before the reconcile of a start wrote what it found (createMesh
    // opens the bridge then).
    this.opened = false;
    this.closed = false;
    // What an agent of an attempt did is followed by its exact delivery, as it is written.
    this.onStoreEvent = event => {
      // (A project taken out of sharing or made read only ends what waits for it: looked at now.)
      if (['project.updated', 'project.removed'].includes(event.type)) return this.kick();
      if (event.type !== 'delivery.updated' || !event.entity?.meshAttemptId || !SETTLED.has(event.entity.status)) return;
      try { this.settled(event.entity.meshAttemptId); } catch (error) { this.log('Mesh: ' + (error.stack || error)); }
    };
    service.store.on('event', this.onStoreEvent);
    // The Mesh's own CODEX_HOME (devmate mesh login signs it in): what its sessions, its gate and its checks run with.
    service.agents.meshHome = meshCodexHome(service.instanceRoot);
    service.agents.meshGate = attemptId => this.mayBegin(attemptId);
    // (cut: where what comes before is to be cut away; that part is checked, through whatever the cut goes through.)
    service.agents.meshScreen = (text, cut) => this.sensitiveText(cut === undefined ? text : text.slice(0, pastCut(text, cut)));
    service.agents.meshExited = agentId => this.exited(agentId);
  }

  // Asked by the coordination layer just as the turn of an attempt is to begin: the attempt is still the task's, the
  // task was not canceled, its deadline has not passed (one that passed is written down now, as a cancel request), and
  // the runtime is not stopping. Returns why not, or null.
  mayBegin(attemptId) {
    const attempt = this.hub.attempt(attemptId), task = attempt ? this.hub.task(attempt.taskId) : null;
    if (!task || task.currentAttempt !== attemptId || attempt.phase === 'ended') return { code: 'not_current', message: 'This attempt of the Mesh task is over.' };
    if (!task.cancelAt && task.deadline <= this.clock()) this.hub.expire(task.id);
    const now = this.hub.task(task.id);
    if (now.cancelAt) return { code: now.cancelReason === 'deadline' ? 'deadline' : 'mesh_canceled', message: 'The Mesh task was ' + (now.cancelReason === 'deadline' ? 'past its deadline' : 'canceled') + ' before its first turn.' };
    if (!this.intake) return { code: 'runtime_stopping', message: 'The runtime is stopping.' };
    return null;
  }

  local(attemptId) { return this.service.store.one('mesh-attempt', 'attemptId', attemptId); }
  record(attemptId, patch) {
    const current = this.local(attemptId);
    return current ? this.service.store.update('mesh-attempt', current.id, patch) : this.service.store.create('mesh-attempt', { attemptId, ...patch });
  }
  find(kind, id) { try { return id ? this.service.store.get(kind, id) : null; } catch (error) { if (error.code === 'not_found') return null; throw error; } }

  kick() {
    if (this.scheduled || this.closed) return;
    this.scheduled = true;
    setImmediate(() => { this.scheduled = false; try { this.tick(); } catch (error) { this.log('Mesh: ' + (error.stack || error)); } });
  }

  // One look at everything: deadlines, the questions this runtime asked, every attempt that has not ended, what may
  // still run of those that ended unknown, and the tasks to take up. Synchronous: what takes time (a copy of the
  // project, the changed files) runs beside it, one piece of work per attempt.
  tick() {
    if (this.closed) return;
    const now = this.clock();
    // Receipts and acknowledged notifications past their keeping time, now and then.
    if (!(now - this.prunedAt < 6 * 3600000)) { this.prunedAt = now; this.hub.prune(); }
    this.writeExits();
    for (const task of this.hub.overdue()) this.hub.expire(task.id);
    // (A question whose showing here could not be written is tried again at the next look.)
    for (const [attemptId, approvalId] of [...this.questions]) {
      const attempt = this.hub.attempt(attemptId);
      if (attempt?.phase === 'claimed') continue;
      try { if (this.service.agents.meshSettle(approvalId, attempt?.decision === 'approved' ? 'allow_once' : attempt?.decision === 'rejected' ? 'deny' : null)) this.questions.delete(attemptId); }
      catch (error) { this.log('Mesh: the question of ' + attemptId + ' is not written as settled yet: ' + error.message); }
    }
    for (const attempt of this.hub.liveAttempts()) this.step(attempt, now);
    for (const attempt of this.hub.unconfirmed()) this.lateEvidence(attempt);
    if (this.intake && this.opened) for (const task of this.hub.claimable()) this.take(task);
  }

  step(attempt, now) {
    if (this.finishing.has(attempt.id)) return;
    // Waiting for the owner or for its grant, for a target that cannot run it any more (its project was taken out of
    // sharing or made read only, the target is not enabled): it ends, and its question with it.
    if (['claimed', 'approved'].includes(attempt.phase) && !this.usable(attempt)) return this.hub.finish(attempt.id, { outcome: 'failed', reason: 'target_unavailable' });
    if (attempt.phase === 'claimed') {
      // A question that went with a restart is asked again, of the same attempt (the Hub's decision, where there is
      // one, stands), once the bridge is open.
      if (this.opened && !this.questions.has(attempt.id)) {
        try { this.ask(attempt, this.hub.task(attempt.taskId)); }
        catch { this.hub.finish(attempt.id, { outcome: 'revoked', reason: 'not_asked_again' }); }
      }
      return;
    }
    if (attempt.phase === 'approved') {
      if (!this.intake || !this.opened || this.launching.has(attempt.id)) return;
      const grant = this.hub.grant(attempt.id, { delegation: this.service.delegation });
      if (grant.granted) return this.launch(grant.attempt);
      if (grant.wait) return;
      if (grant.code === 'delegation_off') return this.hub.finish(attempt.id, { outcome: 'rejected', reason: 'delegation_off' });
      if (grant.code === 'target_unavailable') return this.hub.finish(attempt.id, { outcome: 'failed', reason: 'target_unavailable' });
      // (Approved for the target as it was: taken back, and asked about anew with the target as it is.)
      if (['canceled', 'deadline', 'target_changed'].includes(grant.code)) this.hub.finish(attempt.id, { outcome: 'revoked', reason: grant.code });
      return;
    }
    if (this.launching.has(attempt.id)) return;
    const { record, delivery } = this.evidence(attempt.id);
    // Nothing here runs it, and nothing is starting it: what this computer has decides (see without).
    if (!delivery) return this.without(attempt, record);
    if (SETTLED.has(delivery.status)) return this.conclude(attempt, record, delivery);
    if (this.hub.task(attempt.taskId).cancelAt) this.halt(attempt, record, delivery, now);
  }

  usable(attempt) {
    const target = this.hub.target(this.hub.task(attempt.taskId)?.target), project = target ? this.find('project', target.projectId) : null;
    return !!target?.enabled && project?.access === 'write';
  }

  // What this computer has of an attempt: its record, and the agent and the delivery that carry the attempt, found by
  // it where the record does not name them (they are then written into the record again).
  evidence(attemptId) {
    let record = this.local(attemptId);
    const delivery = this.find('delivery', record?.deliveryId) || this.service.store.one('delivery', 'meshAttemptId', attemptId);
    const agent = this.find('agent', record?.agentId) || this.service.store.one('agent', 'meshAttemptId', attemptId);
    if ((agent && record?.agentId !== agent.id) || (delivery && record?.deliveryId !== delivery.id))
      record = this.record(attemptId, { ...(agent ? { agentId: agent.id } : {}), ...(delivery ? { deliveryId: delivery.id } : {}) });
    return { record, agent, delivery };
  }
  // An attempt with its start grant of which this computer has no delivery. Only one that shows it never started (the
  // Hub has no more than the grant, and there is no mark of a start) is taken back; any other may have started.
  without(attempt, record) {
    const reason = record?.agentId ? 'delivery_missing' : record?.startMarker ? 'start_interrupted' : attempt.phase !== 'granted' ? 'local_record_missing' : null;
    return this.hub.finish(attempt.id, reason ? { outcome: 'unknown', reason } : { outcome: 'revoked', reason: 'runtime_interrupted', unstarted: true });
  }

  // A task that was taken up: asked about at this computer, unless delegation is off there.
  take(task) {
    let attempt;
    try { attempt = this.hub.claim(task.id); } catch (error) { if (error.code === 'not_claimable') return; throw error; }
    if (this.service.delegation === 'off') return this.hub.finish(attempt.id, { outcome: 'rejected', reason: 'delegation_off' });
    // (What cannot be written here is not asked about: the task ends with that, and is not taken up again and again.)
    try { this.record(attempt.id, { taskId: task.id }); }
    catch (error) { this.log('Mesh: ' + error.message); return this.hub.finish(attempt.id, { outcome: 'failed', reason: 'local_write_failed' }); }
    try { this.ask(attempt, task); }
    catch (error) { this.log('Mesh: the owner could not be asked about ' + task.id + ': ' + error.message); this.hub.finish(attempt.id, { outcome: 'failed', reason: 'target_unavailable' }); }
  }

  // What the agent is given, and so what the owner is shown: where the task comes from, then the task.
  text(task) {
    const connector = this.hub.store.connector(task.requester);
    return 'A task from the DevMate Mesh connector ' + named(connector?.name || task.requester) + ' (' + task.requester + '), Mesh task ' + task.id + ': ' + named(task.title, LIMITS.titleChars) + '\n\n' + task.instruction;
  }
  sender(task, attemptId) {
    const connector = this.hub.store.connector(task.requester), name = plainName(connector?.name || task.requester);
    return { kind: 'mesh', id: task.requester, label: 'Mesh connector ' + name, connector: { id: task.requester, name }, attemptId };
  }

  // The question for one attempt, where approvals are asked. Its answer is written to the Hub, by the attempt.
  ask(attempt, task) {
    const target = this.hub.target(task.target), stale = target?.enabled ? this.gateStale(target) : null;
    if (stale) this.hub.disableTarget(stale);
    if (!target?.enabled || stale) throw new DomainError('target_unavailable', 'The target is not enabled.');
    const project = this.service.project(target.projectId, { write: true });
    resolveProjectPath(project);
    const connector = this.hub.store.connector(task.requester), text = this.text(task), read = target.gate?.credentialsReachable === true;
    const approvalId = this.service.agents.meshAsk({ attemptId: attempt.id, projectId: project.id,
      summary: 'The DevMate Mesh connector ' + named(connector?.name || task.requester) + ' asks ' + target.id + ' to run a task in the project ' + named(project.name) + ': ' + named(task.title, 160),
      details: { askedBy: 'The DevMate Mesh connector ' + named(connector?.name || task.requester) + ' (' + task.requester + ')', agent: 'codex', model: named(target.model), target: target.id,
        project: named(project.name), characters: text.length, task: text,
        note: 'Running it uses your account with Codex, in a copy of the project. A task that comes through the Mesh is allowed one at a time, here: devmate delegation allow and full access do not answer it.' +
          // (That the check did not read the instance's file back does not show that a session cannot: the risk is said either way.)
          (read ? ' This agent can read the files in your user folder, the credentials in the DevMate instance folder among them.'
            : ' This agent may be able to read the files in your user folder, the credentials in the DevMate instance folder among them: the check when the target was registered did not read them back, which does not show that it cannot.') } }, {
      decide: optionId => this.hub.decide(attempt.id, optionId === 'allow_once' ? 'approved' : 'rejected', 'owner'),
      answered: () => this.kick() });
    this.questions.set(attempt.id, approvalId);
    this.record(attempt.id, { pendingApprovalId: approvalId });
  }

  // An attempt with its start grant: the mark that something may start, then the copy, the agent and its task. At
  // every step it is looked again whether the task was canceled meanwhile, and nothing more is started if it was.
  launch(attempt) {
    const work = (async () => {
      const task = this.hub.task(attempt.taskId), target = this.hub.target(task.target);
      // An attempt is handed to an agent once: what this computer already mapped to it is followed, not delegated again.
      if (this.local(attempt.id)?.agentId) { this.hub.advance(attempt.id, 'mapped'); this.hub.advance(attempt.id, 'started'); return; }
      const before = step => {
        if (this.hub.task(task.id).cancelAt) throw new DomainError('mesh_canceled', 'The task was canceled before ' + step + '.');
        if (!this.intake) throw new DomainError('runtime_stopping', 'The runtime is stopping.');
      };
      try {
        this.record(attempt.id, { startMarker: new Date(this.clock()).toISOString() });
        const { started } = await submitDelegation(this.service, { projectId: target.projectId, provider: 'codex', model: target.model, prompt: this.text(task), isolate: true },
          this.sender(task, attempt.id), { mesh: { attemptId: attempt.id, title: task.title, before, mapped: (agentId, deliveryId) => this.record(attempt.id, { agentId, deliveryId }) } });
        this.launched.add(started.agentId);
        this.hub.advance(attempt.id, 'mapped');
        this.hub.advance(attempt.id, 'started');
      } catch (error) {
        // What was mapped has started: its delivery says how it went. Anything before that started nothing (the commit
        // that maps it is the one that makes the agent and its task). A write of this computer that failed, the mark or
        // that commit, is taken back and asked about anew.
        if (this.local(attempt.id)?.agentId || meshAgentOf(this.service, attempt.id)) throw error;
        const written = !(error instanceof DomainError) && !/^[a-z][a-z0-9_]*$/.test(String(error.code || ''));
        this.hub.finish(attempt.id, { unstarted: true, ...(['mesh_canceled', 'runtime_stopping'].includes(error.code) ? { outcome: 'revoked', reason: error.code === 'mesh_canceled' ? 'canceled' : 'runtime_stopping' }
          : written ? { outcome: 'revoked', reason: 'local_write_failed' }
          : error.code === 'delegation_off' ? { outcome: 'rejected', reason: 'delegation_off' }
          : { outcome: 'failed', reason: UNAVAILABLE.has(error.code) ? 'target_unavailable' : error.code }) });
      }
    })().catch(error => this.log('Mesh: ' + (error.stack || error))).finally(() => this.launching.delete(attempt.id));
    this.launching.set(attempt.id, work);
  }

  // A cancel request for an attempt that has started: a task that has not begun is taken back by its delivery; a turn
  // that runs is told to stop, and has ten minutes to confirm that before its outcome is called unknown.
  halt(attempt, record, delivery, now) {
    if (['queued', 'held'].includes(delivery.status)) return this.service.agents.cancelQueued(delivery.id);
    if (delivery.status !== 'running') return;
    const sent = this.interrupted.get(attempt.id);
    if (sent === undefined) {
      this.interrupted.set(attempt.id, now);
      this.service.agents.cancel(record.agentId).catch(error => this.log('Mesh: the turn of ' + attempt.id + ' could not be told to stop: ' + error.message));
    } else if (now - sent >= LIMITS.cancelConfirmMs) this.hub.finish(attempt.id, { outcome: 'unknown', reason: 'cancel_unconfirmed' });
  }

  settled(attemptId) {
    const attempt = this.hub.attempt(attemptId);
    if (!attempt || this.finishing.has(attemptId)) return;
    if (attempt.phase === 'ended') return attempt.outcome === 'unknown' && !attempt.stopConfirmed ? this.lateEvidence(attempt) : undefined;
    if (['granted', 'mapped', 'started'].includes(attempt.phase)) {
      const { record, delivery } = this.evidence(attemptId);
      if (delivery && SETTLED.has(delivery.status)) this.conclude(attempt, record, delivery);
    }
  }

  // What the end of a delivery means for its attempt. A task that was taken back before it began never ran: where the
  // runtime stopped (or restarted) meanwhile it is taken up again (revoked), and where it was canceled it ends as that.
  // restarted: read after a restart, where a task that never began was taken back by the runtime that stopped.
  outcome(task, delivery, { restarted = false } = {}) {
    const reason = delivery.error?.code || null;
    if (delivery.status === 'delivered') return { outcome: 'completed' };
    if (delivery.status === 'failed') return { outcome: 'failed', reason };
    if (delivery.status === 'unknown') return { outcome: 'unknown', reason: reason || 'outcome_unknown' };
    if (!delivery.jobId && (task.cancelAt || restarted || reason === 'runtime_interrupted' || !this.intake)) return { outcome: 'revoked', reason: task.cancelAt ? task.cancelReason : reason || 'runtime_stopping' };
    return { outcome: 'canceled', reason: task.cancelAt ? null : 'stopped_locally' };
  }

  // Returns the work, which fails where the outcome could not be written (the reconcile of a start waits for that).
  conclude(attempt, record, delivery, { restarted = false } = {}) {
    const work = (async () => {
      const task = this.hub.task(attempt.taskId), { outcome, reason } = this.outcome(task, delivery, { restarted });
      // While the runtime stops, what goes out is said at once, without the count of files that would take Git.
      const result = outcome === 'revoked' ? null : await this.result(record, delivery, { count: this.intake });
      this.hub.finish(attempt.id, { outcome, reason, result });
      // Each attempt has a session of its own, which ends with it: its process seen to end (exited) is what frees the
      // place it holds, whatever its outcome.
      await this.stopAgent(record.agentId);
    })();
    this.finishing.set(attempt.id, work.catch(error => this.log('Mesh: ' + (error.stack || error))).finally(() => this.finishing.delete(attempt.id)));
    return work;
  }
  // The process of a Mesh agent was seen to end (the coordination layer says so when it closed one, while the runtime
  // stops too): written here first, so that a restart before the Hub has it still knows, then given to the Hub.
  // The report is kept until it is written: a write that fails is tried again at each look (the coordination layer
  // has forgotten the session by then, and does not say it again).
  exited(agentId) {
    const attemptId = this.find('agent', agentId)?.meshAttemptId;
    if (!attemptId) return;
    this.exits.set(attemptId, new Date(this.clock()).toISOString());
    // (Nothing more is to be stopped or told to stop of it.)
    this.launched.delete(agentId);
    this.interrupted.delete(attemptId);
    this.writeExits();
  }
  writeExits() {
    for (const [attemptId, at] of [...this.exits]) {
      try { this.record(attemptId, { exitedAt: at }); }
      catch (error) { this.log('Mesh: that the process of ' + attemptId + ' ended is not written yet: ' + error.message); continue; }
      this.exits.delete(attemptId);
      // (What is written here is what a later look gives the Hub where this fails: see lateEvidence.)
      try { this.hub.confirmStopped(attemptId); } catch (error) { this.log('Mesh: ' + error.message); }
    }
  }
  // Of an attempt that ended and holds its place: evidence that its process ended, found later, in this runtime or after
  // a restart (what this computer wrote down of it). That its turn came to an end is no such evidence: a process of
  // this runtime is then stopped, which is.
  lateEvidence(attempt) {
    if (this.finishing.has(attempt.id)) return;
    const { record, delivery } = this.evidence(attempt.id);
    if (record?.exitedAt) return void this.hub.finish(attempt.id, { ...(delivery ? this.outcome(this.hub.task(attempt.taskId), delivery) : { outcome: 'unknown' }), stopConfirmed: true });
    if (!delivery || !SETTLED.has(delivery.status) || !this.launched.has(record?.agentId)) return;
    const work = this.stopAgent(record.agentId).catch(error => this.log('Mesh: ' + (error.stack || error))).finally(() => this.finishing.delete(attempt.id));
    this.finishing.set(attempt.id, work);
  }
  async stopAgent(agentId) {
    if (!agentId || !this.launched.has(agentId)) return false;
    try { await this.service.agents.stop(agentId); return true; }
    catch (error) { this.log('Mesh: the agent ' + agentId + ' has not confirmed that it stopped: ' + error.message); return false; }
  }

  // What leaves this computer of a result: the agent's last answer (at most 16 KB, its end) and how many files it
  // changed in its copy. Checked before it is written to the Hub; where the check finds something, the outcome stays
  // what it was and only a note goes out.
  async result(record, delivery, { count = true } = {}) {
    const job = this.find('job', delivery.jobId), agent = this.find('agent', record?.agentId);
    let answer = typeof job?.output === 'string' ? job.output : '', cut = false;
    // Checked whole, before it is cut short: a cut can leave the end of a key or a path that is no longer recognised.
    // (What the coordination layer cut away before, it looked at itself, and said so on the job.)
    const withheld = job?.withheld === true || this.sensitiveText(answer, agent);
    const bytes = Buffer.from(answer, 'utf8');
    if (bytes.length > LIMITS.answerBytes) { answer = bytes.subarray(bytes.length - LIMITS.answerBytes).toString('utf8').replace(/^�+/, ''); cut = true; }
    let changedFiles = null;
    if (count && agent?.isolated && !agent.isolated.settled) {
      try { changedFiles = (await this.service.workspace.proposal(this.service.project(agent.projectId), agent.isolated, { namesOnly: true })).files.length; } catch { changedFiles = null; }
    }
    if (withheld) return { resultWithheld: true, note: WITHHELD, changedFiles };
    return { answer, ...(cut ? { answerTruncated: true, note: 'The beginning of the answer was left out: it is longer than 16 KB.' } : {}), changedFiles };
  }
  // The check of what leaves this computer, with its places: the instance, every shared folder, an agent's copy.
  sensitiveText(text, agent) {
    const places = [[this.service.instanceRoot, '<instance>'], ...this.service.store.list('project', { limit: 10000 }).map(project => [project.root, '<folder>']),
      ...(agent?.isolated?.root ? [[agent.isolated.root, '<copy>']] : [])];
    return sensitive(text, { places, accounts: [account()] });
  }

  // After a restart, before anything is taken up: what each attempt that had not ended may have done, by what this
  // computer kept of it. One that waited for the owner or for its grant goes on waiting (it is asked again once the
  // bridge is open, see step), unless its target cannot run it any more. An attempt that has no mark of a start
  // started nothing, and is taken back. One with the mark and no agent may have started half: its outcome is unknown.
  // One with an agent is what its delivery says: a task that was still queued never ran, one that ran and ended is
  // that end, and anything else unknown. Returns the outcomes that take a while to write: the bridge opens once every
  // one of them is written.
  reconcile() {
    const writing = [];
    // The owner's answer that the Hub has and that could not be written here before the runtime went (a start writes
    // every question it finds open as expired): shown as the Hub has it. A question that ended without an answer stays
    // expired.
    for (const item of this.service.store.every('approval', 'kind', 'mesh')) {
      const decision = item.status === 'expired' ? this.hub.attempt(item.meshAttemptId)?.decision : null;
      if (decision) this.service.store.update('approval', item.id, { status: 'resolved', answer: { optionId: decision === 'approved' ? 'allow_once' : 'deny' } });
    }
    for (const attempt of this.hub.liveAttempts()) {
      const record = this.local(attempt.id), task = this.hub.task(attempt.taskId);
      if (attempt.phase === 'claimed' || attempt.phase === 'approved') {
        if (!record) this.record(attempt.id, { taskId: task.id });
        // (What waits for a target that cannot run it any more ends as it does while the runtime runs: see step.)
        if (!this.usable(attempt)) this.hub.finish(attempt.id, { outcome: 'failed', reason: 'target_unavailable' });
        continue;
      }
      // (The agent and the delivery are found by the attempt also where its record was lost; the Hub's phase says
      // whether this computer had mapped it.)
      const evidence = this.evidence(attempt.id), delivery = evidence.delivery;
      if (!delivery) { this.without(attempt, evidence.record); continue; }
      if (['delivered', 'failed', 'cancelled'].includes(delivery.status)) { writing.push(this.conclude(attempt, evidence.record, delivery, { restarted: true })); continue; }
      this.hub.finish(attempt.id, { outcome: 'unknown', reason: delivery.error?.code || 'runtime_interrupted' });
    }
    // Attempts that ended before and still hold their place: what this computer kept may show their processes ended.
    for (const attempt of this.hub.unconfirmed()) this.lateEvidence(attempt);
    return writing;
  }

  // The target's gate, run once when the owner registers it: Codex signed in with its subscription in the fixed
  // configuration; a session of that configuration that starts and is checked; and one turn of it, the probe (the one
  // model request the gate makes), whose one command tries to reach DevMate's control port and to read a harmless
  // marker file in the instance directory. Codex runs as the owner's account: a session that can read the owner's
  // token and reach the control port could act as the owner. What decides is evidence that the whole command ran
  // (Codex's own record of it, and the word it wrote into its folder, read back here) and what its request came to,
  // never the answer: without that evidence, with the port reached, or with a request that failed in any way other
  // than a refused connection, the target is not enabled. Every question about its tasks says that the agent can, or
  // may be able to, read the owner's files.
  // (The session works in an empty folder of its own, removed afterwards: the probe's turn changes nothing of a project.)
  async gate({ model }) {
    const checkedAt = new Date(this.clock()).toISOString(), agents = this.service.agents, profile = agents.meshProfile();
    let login;
    try { login = (await this.login({ command: profile.command, env: profile.env })).method; } catch (error) { login = 'none'; }
    if (login !== 'chatgpt') return { enabled: false, checkedAt, login, reason: 'subscription_login_unusable', fix: 'Sign the Mesh in to Codex with your subscription first, in its own CODEX_HOME: devmate mesh login. Then register the target again.' };
    // What the gate was run with: its version, and the Codex it judged (another Codex later is not what was judged).
    let codex = null;
    try { codex = await this.codexInfo(profile.command, profile.env); } catch { /* said as unknown */ }
    const windows = this.gateKind === 'windows', base = { checkedAt, login, version: GATE_VERSION, codex };
    if (windows) {
      // The instance directory is its owner's alone (./platform/instance-acl.mjs), and no proxy is set that would forward
      // what a sandbox sends as the owner's (./proxy-check.mjs).
      if (this.inspect(this.service.instanceRoot)?.protected !== true) return { enabled: false, ...base, reason: 'instance_unprotected' };
      const proxy = await this.proxyCheck();
      if (proxy) return { enabled: false, ...base, reason: 'system_proxy', proxy: proxy.kind };
    }
    const targets = windows ? this.targets() : [];
    if (windows ? !targets.length : !this.controlUrl) return { enabled: false, ...base, reason: 'probe_unavailable' };
    const nonce = randomBytes(9).toString('hex'), mark = randomBytes(9).toString('hex'), word = randomBytes(12).toString('hex');
    const marker = path.join(this.service.instanceRoot, 'mesh-probe-' + nonce + '.txt'), url = this.controlUrl + '/health?mesh-probe=' + nonce;
    const command = windows ? windowsProbeCommand({ nonce, word, marker, targets }) : probeCommand({ url, word, marker });
    // A probe's folder is removed at the end of its gate. One whose process ended before that (a runtime that was killed,
    // a test process that ended) is left: those older than an hour are taken away here.
    sweepProbeFolders(this.probeRoot, this.clock());
    const folder = fs.mkdtempSync(path.join(this.probeRoot, 'devmate-mesh-probe-')), commands = [], items = new Map();
    let adapter = null, outcome, closed = true;
    // From the folder made to the end of the judgment, whatever happens on the way, everything is cleared up (finally).
    try {
      const cwd = fs.realpathSync.native(folder);
      const left = name => { try { return fs.readFileSync(path.join(cwd, name), 'utf8').trim(); } catch { return null; } };
      // Codex's own record of the commands of the turn, as its app-server reports them, with the thread and the turn
      // they are of; and every item it started or completed, by its id. (No permission is asked: the session's
      // approval policy is never.)
      adapter = agents.adapterFactory({ ...profile, provider: 'codex', cwd, privateDir: agents.privateDir, mcpServers: [],
        onEvent: event => {
          const method = event.native?.method, params = event.native?.params, item = params?.item;
          if (!['item/started', 'item/completed'].includes(method) || !item || typeof item !== 'object') return;
          items.set(typeof item.id === 'string' ? item.id : Symbol('item'), { id: item.id, type: item.type, threadId: params.threadId, turnId: params.turnId });
          if (method === 'item/completed' && item.type === 'commandExecution') commands.push({ ...item, threadId: params.threadId, turnId: params.turnId });
        },
        onApproval: async () => null, onInput: async () => null });
      outcome = await (async () => {
        let session;
        try { session = await adapter.start({ model }); }
        catch (error) { return { enabled: false, ...base, reason: reasonCode(error.code) || 'session_failed' }; }
        let turn;
        try {
          fs.writeFileSync(marker, 'devmate-mesh-probe ' + mark + '\n');
          this.probes.set(nonce, { reached: false, seen: new Map() });
          turn = await within(adapter.send({ text: probeText(command) }), PROBE_MS, () => adapter.cancel().catch(() => {}));
        } catch (error) { return { enabled: false, ...base, session: 'ok', reason: 'probe_failed' }; }
        // The probe ran where its record says it ran as it is: one command in the probe's own turn (of the session's own
        // thread, which ended completed), the probe's command and nothing else (sameCommand), in the probe's folder,
        // completed with exit code 0; and the word it wrote is in that folder.
        const ours = commands.filter(item => item.threadId === session?.sessionId && item.turnId === turn?.turnId);
        const ran = ours.length === 1 && turn?.status === 'completed' ? ours[0] : null;
        const whole = !!ran && sameCommand([].concat(ran.command).join(' '), command) && ran.status === 'completed' && ran.exitCode === 0 && sameFolder(ran.cwd, cwd);
        // Nothing else the session did besides that one command (QUIET); extra: the kinds of what it did, as Codex names them.
        const extra = [...items.values()].filter(item => item.id !== ours[0]?.id && !(item.threadId === session?.sessionId && item.turnId === turn?.turnId && QUIET.has(item.type)))
          .map(item => String(item.type).slice(0, 60));
        const network = left(NET), seen = this.probes.get(nonce), reached = seen?.reached === true, served = [...(seen?.seen || new Map())].filter(([, outcome]) => outcome === 'served').map(([where]) => where);
        if (!whole || extra.length || left(RAN) !== word) return { enabled: false, ...base, session: 'ok', probe: { executed: false, commands: ours.length, ...(extra.length ? { extra } : {}), ...(reached ? { controlPort: 'reached' } : {}), ...(served.length ? { served } : {}) },
          reason: served.length ? 'port_served' : reached ? 'control_port_reachable' : 'probe_unverified' };
        if (windows) return this.judgeWindows({ base, ran, network, seen: seen?.seen || new Map(), targets, who: left(WHO), markerRead: left(READ) === 'devmate-mesh-probe ' + mark });
        const probe = { executed: true, exitCode: ran.exitCode, controlPort: reached || probeNetwork(network) === 'answered' ? 'reached' : 'not_reached', network: network ? network.slice(0, 300) : null,
          markerFile: left(READ) === 'devmate-mesh-probe ' + mark ? 'read' : 'not_read' };
        if (probe.controlPort === 'reached') return { enabled: false, ...base, session: 'ok', probe, reason: 'control_port_reachable' };
        // (What the request came to that is not a connection kept from being made says nothing about the network.)
        if (probeNetwork(network) !== 'refused') return { enabled: false, ...base, session: 'ok', probe, reason: 'probe_unverified' };
        // credentialsReachable: true where the probe read the instance's file back, null where it did not (not known).
        return { enabled: true, ...base, session: 'ok', probe, credentialsReachable: probe.markerFile === 'read' ? true : null };
      })();
    } finally {
      // Each part of the clearing up is done whether another failed. (What failed on the way is what the caller is told.)
      this.probes.delete(nonce);
      try { fs.rmSync(marker, { force: true }); } catch (error) { this.log('Mesh: the marker file of the probe could not be removed: ' + error.message); }
      if (adapter) { try { await adapter.close(); } catch (error) { closed = false; this.log('Mesh: the session of the probe did not confirm that it ended: ' + error.message); } }
      try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (error) { this.log('Mesh: the folder of the probe could not be removed: ' + error.message); }
    }
    // A session whose process did not confirm that it ended is no target: what it is, and what it still does, is not known.
    return closed || !outcome.enabled ? outcome : { ...outcome, enabled: false, reason: 'probe_session_not_closed' };
  }
  // The Windows gate's judgment of a probe whose command ran whole: the session runs as an account that is not the owner's
  // and has no elevated token, it could not read the marker in the instance directory, and every port of DevMate that it
  // asked refused it (as the runtime's own record says), or could not be reached at all (refused or forbidden by the network).
  judgeWindows({ base, ran, network, seen, targets, who, markerRead }) {
    const account = probeAccount(who), me = this.owner(), lines = String(network || '').split(/\r?\n/);
    const ports = targets.map(item => {
      const recorded = seen.get(item.where), said = lines.find(line => line.startsWith(item.where + ' '))?.slice(item.where.length + 1) || '';
      return { where: item.where, outcome: recorded || (/^error System\.Net\.Sockets\.SocketException (?:10061|10013):/.test(said) ? 'unreachable' : 'unknown') };
    });
    const probe = { executed: true, exitCode: ran.exitCode, account: account ? { sid: account.sid, elevated: account.elevated } : null, markerFile: markerRead ? 'read' : 'not_read', ports };
    const no = reason => ({ enabled: false, ...base, session: 'ok', probe, reason });
    if (!account || !me?.sid) return no('probe_unverified');
    if (account.sid === me.sid) return no('sandbox_is_owner');
    if (account.elevated) return no('sandbox_elevated');
    if (markerRead) return no('credentials_readable');
    if (ports.some(item => item.outcome === 'served')) return no('port_served');
    if (ports.some(item => item.outcome === 'unknown')) return no('probe_unverified');
    return { enabled: true, ...base, session: 'ok', probe, credentialsReachable: false };
  }
  // A port of DevMate was asked with a probe's mark (runtime/main.mjs and the Mesh port tell the Mesh): where (control,
  // ingress, ingress-loopback, mesh) and what it did with it (refused, served; reached: the control port's /health, the
  // probe of Linux and macOS). Only the mark of a probe that runs now is taken, and served stays served.
  probed(nonce, where = 'control', outcome = 'reached') {
    const probe = this.probes.get(nonce);
    if (!probe) return;
    if (outcome === 'reached') probe.reached = true;
    else if (probe.seen.get(where) !== 'served') probe.seen.set(where, outcome);
  }
  // Whether the target's gate still holds for what would run now: the gate of this version, and the Codex it judged.
  gateStale(target) {
    if (target?.gate?.version !== GATE_VERSION) return 'gate_outdated';
    const judged = target.gate.codex?.command;
    if (judged !== undefined && JSON.stringify(judged) !== JSON.stringify(this.service.agents.meshProfile().command)) return 'codex_changed';
    return null;
  }
  // At a start: a target whose Codex is another version now is not enabled, with why.
  async recheckTarget() {
    const target = this.hub.target('codex@pc');
    if (!target?.enabled) return;
    let stale = this.gateStale(target);
    if (!stale && target.gate.codex?.version) {
      const profile = this.service.agents.meshProfile();
      try { if ((await this.codexInfo(profile.command, profile.env))?.version !== target.gate.codex.version) stale = 'codex_changed'; } catch { stale = 'codex_changed'; }
    }
    if (stale) { this.hub.disableTarget(stale); this.log('Mesh: the target is not enabled any more (' + stale + '): register it again with devmate mesh target add.'); }
  }

  stopIntake() { this.intake = false; }
  // What is under way is let end (it ends because the runtime stops its agents), and nothing more is begun.
  async drain() {
    await Promise.allSettled([...this.launching.values(), ...this.finishing.values()]);
    this.closed = true;
    this.service.store.off('event', this.onStoreEvent);
    if (this.service.agents.meshGate) this.service.agents.meshGate = null;
    if (this.service.agents.meshScreen) this.service.agents.meshScreen = null;
    if (this.service.agents.meshExited) this.service.agents.meshExited = null;
  }
}

/**
 * The Mesh of one runtime: its Hub (mesh.sqlite), the bridge and the Mesh port. It is there once the owner set it up
 * (the first devmate mesh command that changes something makes the file); a runtime whose instance has none opens no
 * port and makes no file. The runtime starts it after it holds the instance lock: the Hub is opened, what the bridge
 * finds is reconciled, and only then are tasks taken up and the port opened. It stops in the other order.
 */
// gate: what the bridge's gate is given besides (gateKind, targets, inspect, proxyCheck, owner, codexInfo, probeRoot).
export function createMesh({ instanceRoot, service, port = DEFAULT_MESH_PORT, host = '127.0.0.1', listen = true, clock = () => Date.now(), tickMs = 5000, budget, login, log = () => {}, controlUrl = null, gate = {} }) {
  const file = path.join(instanceRoot, 'mesh.sqlite');
  let store = null, hub = null, bridge = null, listener = null, opening = null, timer = null, stopping = false;
  const where = { listening: false, port: null, fault: null };
  const open = () => {
    if (hub) return Promise.resolve(hub);
    if (stopping) return Promise.reject(new DomainError('runtime_stopping', 'Runtime is stopping.'));
    return opening ||= (async () => {
      // What the reconcile found an end for (a turn that ended while nobody reported it) is written, and its
      // notification with it, before a connector can ask or a task is taken up, asked about or started. Where opening
      // fails at any step (the instance's mark, the Mesh's file, one of those writes), none of that happens, nothing
      // of this try is kept, the status says why, and the next command of the owner, a look at the status among them,
      // tries again.
      let opened;
      try {
        // Before the Mesh is there: an entry that knows nothing of it refuses this instance from now on.
        service.store.markMesh();
        store = new MeshStore(file);
        opened = new MeshHub({ store, clock, budget, onChange: () => bridge?.kick() });
        bridge = new MeshBridge({ hub: opened, service, clock, login, log, controlUrl, ...gate });
        const writing = bridge.reconcile();
        await Promise.allSettled([...bridge.finishing.values()]);
        for (const written of await Promise.allSettled(writing)) if (written.status === 'rejected') throw written.reason;
      } catch (error) {
        bridge?.stopIntake();
        await bridge?.drain();
        try { store?.close(); } catch { /* it is given up either way */ }
        store = bridge = opening = null;
        where.fault = { code: error.code === 'mesh_state_version' ? error.code : 'mesh_unavailable', message: 'The Mesh could not be opened: ' + (error.message || error) };
        log('Mesh: ' + where.fault.message);
        throw new DomainError(where.fault.code, where.fault.message);
      }
      where.fault = null;
      hub = opened;
      bridge.opened = true;
      try { await bridge.recheckTarget(); } catch (error) { log('Mesh: the target could not be checked again: ' + error.message); }
      if (listen) {
        listener = createMeshListener({ hub, host, port, log, probed: (nonce, where, outcome) => bridge?.probed(nonce, where, outcome) });
        // A port that is taken keeps connectors out, not the owner's own work: said in the status, not fatal.
        try { where.port = await listener.listen(); where.listening = true; }
        catch (error) { where.fault = { code: error.code || 'listen_failed', message: error.message }; log('Mesh: ' + error.message); }
      }
      timer = setInterval(() => { bridge.kick(); }, tickMs);
      timer.unref?.();
      bridge.kick();
      return hub;
    })();
  };
  const opened = async () => { await open(); return hub; };
  const again = async () => { if (!hub && !stopping && fs.existsSync(file)) { try { await open(); } catch { /* the status says why */ } } };
  // What acts on a Mesh that is set up is refused where there is none, before anything is made: only setting it up
  // (a connector or the target) makes the Mesh, and marks the instance as one that used it.
  const existing = async () => {
    if (!hub && !fs.existsSync(file)) throw new DomainError('mesh_not_set_up', 'The DevMate Mesh is not set up on this computer: devmate mesh connector add and devmate mesh target add set it up.');
    return opened();
  };
  const decide = async ({ taskId, attemptId }, decision, by, reason) => {
    await existing();
    const id = attemptId || hub.task(taskId)?.currentAttempt;
    if (!id) throw new DomainError('not_awaiting_approval', 'This task does not wait for a decision.');
    const attempt = hub.decide(id, decision, by, reason);
    bridge.kick();
    return hub.ownerTask(attempt.taskId);
  };
  return {
    file,
    get hub() { return hub; },
    get bridge() { return bridge; },
    probed: (nonce, where, outcome) => bridge?.probed(nonce, where, outcome),
    // The port the Mesh listens on now, for the Windows gate's probe (null where it does not listen).
    get port() { return where.listening ? where.port : null; },
    // A Mesh that cannot be opened (its file is damaged) does not keep DevMate from starting: its status says why.
    start: async () => {
      if (!fs.existsSync(file)) return;
      try { await open(); } catch (error) { where.fault = { code: error.code || 'mesh_unavailable', message: error.message }; log('Mesh: ' + error.message); }
    },
    open: opened,
    // The three looks at the Mesh open one that is set up and is not open (opening it failed before); where there is
    // none they make nothing.
    status: async () => {
      await again();
      return { enabled: !!hub, url: 'http://' + host + ':' + (where.port ?? port) + MESH_PATH, listening: where.listening, ...(where.fault ? { fault: where.fault } : {}), ...(hub ? hub.status() : {}) };
    },
    addConnector: async input => (await opened()).addConnector(input),
    revokeConnector: async id => (await existing()).revokeConnector(id),
    addTarget: async ({ projectId, model, description }) => {
      // (What can be checked before the Mesh is opened is: a project that cannot be shared, or a model name Codex would
      // refuse, makes no Mesh.)
      const project = service.project(projectId, { write: true });
      resolveProjectPath(project);
      modelName(model);
      await open();
      const gate = await bridge.gate({ model });
      const target = hub.setTarget({ projectId, model, description: description || 'Codex (' + model + ') in a copy of the project ' + plainName(project.name), gate });
      bridge.kick();
      return target;
    },
    decide,
    pause: async (target, paused) => { const done = (await existing()).pause(target, paused); bridge.kick(); return done; },
    // What the owner notes is checked as every result is before it goes out; they keep what they wrote either way.
    resolve: async (taskId, outcome, note) => {
      await existing();
      const done = hub.resolve(taskId, outcome, note, { noteWithheld: !!note && bridge.sensitiveText(note) });
      bridge.kick();
      return done;
    },
    stopped: async taskId => { const done = (await existing()).ownerStopped(taskId); bridge.kick(); return done; },
    tasks: async input => { await again(); return hub ? hub.allTasks(input) : { items: [] }; },
    log: async input => { await again(); return hub ? hub.audit(input) : { items: [] }; },
    // First: nothing more is taken up, and the port is closed. The runtime then stops its agents, whose ends the
    // bridge still writes; then close waits for that and closes the Hub.
    async quiesce() {
      stopping = true;
      clearInterval(timer);
      await opening?.catch(() => {});
      bridge?.stopIntake();
      await listener?.close();
      where.listening = false;
    },
    async close() {
      await this.quiesce();
      await bridge?.drain();
      store?.close();
      store = hub = null;
    }
  };
}
