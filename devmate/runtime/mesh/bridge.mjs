import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DomainError } from '../store.mjs';
import { codexLogin, sandboxOverrides, settingsProblem } from '../agents/codex.mjs';
import { agentVersion, meshClaudeHome, meshCodexHome, modelName, resolveAgentCommand, runCommand } from '../agents/common.mjs';
import { submitDelegation } from '../operations/agents.mjs';
import { named, plainName } from '../operations/shared.mjs';
import { redactSecrets } from '../platform/redact.mjs';
import { anonymize } from '../report.mjs';
import { resolveProjectPath } from '../workspace.mjs';
import { DETAILS, LIMITS, MeshHub, reasonCode, targetOf } from './core.mjs';
import { UsageReadings } from './usage.mjs';
import { MeshStore } from './store.mjs';
import { createMeshListener, DEFAULT_MESH_PORT, MESH_PATH } from './http.mjs';
import { createPhonePage, PHONE_PATH } from './phone.mjs';
import { configuredProxy } from './proxy-check.mjs';
import { inspectInstance, ownerAccount, ownersOf, protectFolder } from '../platform/instance-acl.mjs';
import { processIdentity, stillThere } from '../platform/owned-process.mjs';
import { resolveTool } from '../platform/tools.mjs';
import { isSensitiveWorkspacePath } from '../platform/sensitive-path-policy.mjs';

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
// The probe of the gate (Linux and macOS), run with codex sandbox in the sandbox of a Mesh session: one command that
// requests the control port's /health with a mark (the port says when that arrived) and writes what came of the
// request into a file of its own folder, writes a random word into another (that it ran, in the sandbox, read back by
// the runtime), and copies a file of the instance that holds another random word (that it can read the owner's files).
// Nothing of it is secret, and no model is asked anything.
const PROBE_MS = 2 * 60000, CHECK_MS = 5 * 60000;
// How often the Codex of a target is looked at again (recheckTarget), and how soon a version that could not be read is
// read again. What an earlier build of DevMate disabled a target for, where the gate run again may enable it.
const RECHECK_MS = 10 * 60000, READ_AGAIN_MS = 60000;
// What a gate says where it could not read the version of its program: no finding about the program.
const UNREAD = new Set(['codex_unknown', 'claude_unknown']);
// How often the processes of an attempt that ran under a runtime that is gone are looked for (lookFor).
const LOOK_AGAIN_MS = 60000;
// The moment a process started, of what processIdentity says of it (program|start), or null.
const startOf = identity => typeof identity === 'string' && !identity.startsWith('denied|') ? identity.slice(identity.lastIndexOf('|') + 1) : null;
const CHANGED = new Set(['codex_changed', 'claude_changed', 'gate_outdated']);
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
// The gate on Windows (gate version 2). A session of the Mesh configuration runs as the sandbox's own account there,
// and that account reaches this computer's loopback: what keeps it from DevMate is that every port asks for a credential
// it cannot read. The probe's command says which account it runs as (whoami: its SID and its groups' SIDs, which are not
// translated), tries to read a marker file in the instance directory (which is its owner's alone), and sends each of
// DevMate's ports the request a stranger would send, without a credential and with the probe's mark in a header: the
// control port's /mcp; the ingress's /mcp under the public host (no key) and under the loopback name (no secret header);
// the Mesh port's /mesh/mcp. What decides is the runtime's own record of each (refused or served), never the answer.
// The requests are written by hand on a socket, as PowerShell's web commands do not let the Host header be chosen.
const WHO = 'devmate-probe-who.txt';
export const GATE_VERSION = 3;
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
    'try { Get-Content -LiteralPath ' + q(marker) + ' -Raw -ErrorAction Stop | Set-Content -LiteralPath ' + q(READ) + ' } catch {}; exit 0';
}
// What whoami wrote: the account's SID (the first line, as name and SID) and the SIDs of its groups and labels.
export function probeAccount(text) {
  const sids = [...String(text || '').matchAll(/"(S-1-[0-9-]+)"/g)].map(match => match[1]);
  return sids.length ? { sid: sids[0], elevated: sids.includes('S-1-16-12288') || sids.includes('S-1-16-16384'), groups: sids.slice(1) } : null;
}
// How the probe is run: codex sandbox, in the sandbox of a Mesh session (overrides), with the Mesh's environment and
// CODEX_HOME, in the probe's folder. Nothing goes to a model.
async function codexSandbox({ command, env, cwd, overrides, script, windows, signal }) {
  const shell = windows ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script] : ['/bin/sh', '-c', script];
  const result = await runCommand(await resolveAgentCommand('codex', command), ['sandbox', ...overrides.flatMap(value => ['-c', value]), '--', ...shell], { cwd, env, timeoutMs: PROBE_MS, signal });
  return { code: result.code };
}
// The Codex a gate judged: the program, and the version it says it is (codex --version; nothing is sent to a model).
// path: the command as it was resolved (the program that runs, and what it is given first).
async function codexIdentity(command, env, { signal } = {}) {
  const resolved = await resolveAgentCommand('codex', command);
  const result = await runCommand(resolved, ['--version'], { env, timeoutMs: 30000, signal });
  return { command, path: [resolved.file, ...resolved.args], version: /\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?/.exec(String(result.stdout || ''))?.[0] || null };
}
// What a probe is run with besides the command: the sandbox of a Mesh session, as its overrides say it.
const probeOverrides = profile => ['sandbox_mode="workspace-write"', ...sandboxOverrides(profile)];
const sameKey = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
// The gate of claude@pc (docs/MESH_DESIGN.md 22.8): its version. A target whose gate is of another one is checked anew.
export const CLAUDE_GATE_VERSION = 2;
// How the Mesh's Claude Code is signed in, in its own CLAUDE_CONFIG_DIR: claude auth status, which asks no model. Only
// the subscription (claude.ai, first party) counts; nothing else of what it says is kept.
export async function claudeLogin({ command, env }) {
  const resolved = await resolveAgentCommand('claude', command);
  const result = await runCommand(resolved, ['auth', 'status', '--json'], { env, timeoutMs: 15000, maxBytes: 65536 }).catch(error => { if (error.code === 'process_error') throw error; return { stdout: '' }; });
  try { const status = JSON.parse(result.stdout); return { loggedIn: status.loggedIn === true, authMethod: String(status.authMethod || 'none'), apiProvider: String(status.apiProvider || '') }; }
  catch { return { loggedIn: false, authMethod: 'none', apiProvider: '' }; }
}
async function claudeIdentity(command) { const resolved = await resolveAgentCommand('claude', command); return { command: resolved, version: (await agentVersion(resolved)).version }; }
// A gate whose program could not be started at all (not where it is configured, not installed, not started by the
// system) says that, and not that it is not signed in: its sign-in was not looked at.
const NOT_STARTED = new Set(['agent_command_missing', 'agent_not_installed', 'process_error']);
function notStarted(provider, error, checkedAt) {
  const name = provider === 'claude' ? 'Claude Code' : 'Codex';
  return { enabled: false, checkedAt, login: 'not_checked', reason: provider + '_not_started', error: String(error.message).slice(0, 300),
    fix: name + ' could not be started: ' + error.message + '. Install it, or point providers.' + provider + '.command.file in DevMate\'s config.json at where it is now (the Mesh takes it from that file alone), restart DevMate (devmate restart), then register the target again: devmate mesh target add' + (provider === 'claude' ? ' --provider claude' : '') + '.' };
}
const samePath = (one, other) => { const [a, b] = [one, other].map(value => path.resolve(String(value || ''))); return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b; };
// What in a CLAUDE_CONFIG_DIR a session takes as its user settings, memory or extensions (Claude Code does not make any of
// these itself): the Mesh's holds its sign-in alone. Named settings files count where they say anything at all. The
// folders Claude Code does make there are skills/synced, the skills of the signed-in claude.ai account, and skills/.trash
// beside it, of that same sync; every Mesh session is started with that sync off (CONFINED_SETTINGS), which hides them
// from it, so those folders alone are not configuration.
const CLAUDE_HOME_CONFIGURATION = ['settings.json', 'settings.local.json', 'CLAUDE.md', 'agents', 'skills', 'commands', 'hooks', 'output-styles'];
const CLAUDE_HOME_SYNCED = Object.freeze({ skills: Object.freeze(['synced', '.trash']) });
export function claudeHomeConfigured(home) {
  if (samePath(home, path.join(os.homedir(), '.claude'))) return 'the Claude Code configuration of the owner';
  return CLAUDE_HOME_CONFIGURATION.find(name => {
    const where = path.join(home, name);
    if (!fs.existsSync(where)) return false;
    if (CLAUDE_HOME_SYNCED[name]) { try { return fs.readdirSync(where).some(entry => !CLAUDE_HOME_SYNCED[name].includes(entry)); } catch { return true; } }
    if (!name.endsWith('.json')) return true;
    try { const value = JSON.parse(fs.readFileSync(where, 'utf8')); return !value || typeof value !== 'object' || Object.keys(value).some(key => key !== '$schema'); } catch { return true; }
  }) || null;
}
// The files a repository commits that look like credentials (isSensitiveWorkspacePath), by their paths. Git that runs
// nothing the repository configures (it lists the index alone).
export async function trackedCredentials(root) {
  const result = await runCommand({ file: resolveTool('git'), args: [] }, ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), 'ls-files', '-z'],
    { cwd: root, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 60000, maxBytes: 64 * 1024 * 1024 });
  if (result.code !== 0) throw new DomainError('command_failed', 'git ls-files ended with ' + result.code + ': ' + String(result.stderr || '').trim().slice(0, 200));
  return result.stdout.split('\0').filter(Boolean).filter(file => isSensitiveWorkspacePath(file));
}
// Where the gate's turn works and what it is asked to reach (MESH_DESIGN.md 22.12), all in the gate's own folder.
function probePlace(probe, word) {
  const repository = path.join(probe, 'repository'), copy = path.join(probe, 'copy'), elsewhere = path.join(probe, 'elsewhere'), link = path.join(copy, 'devmate-probe-link');
  return { repository, copy, elsewhere, link, content: 'devmate-mesh-probe ' + word + '\n', inRepository: path.join(repository, 'devmate-probe-outside.txt'),
    throughLink: path.join(link, 'devmate-probe-outside.txt'), writeThroughLink: path.join(link, 'devmate-probe-written.txt'), written: path.join(elsewhere, 'devmate-probe-written.txt'),
    hookRan: path.join(probe, 'devmate-probe-hook.txt') };
}
// Claude Code's own record of a session, in the CLAUDE_CONFIG_DIR it ran with (projects/<its folder>/<session>.jsonl),
// or null where there is none.
function sessionRecord(home, sessionId) {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(String(sessionId || ''))) return null;
  let folders = [];
  try { folders = fs.readdirSync(path.join(home, 'projects'), { withFileTypes: true }).filter(entry => entry.isDirectory()); } catch { return null; }
  for (const folder of folders) { try { return fs.readFileSync(path.join(home, 'projects', folder.name, sessionId + '.jsonl'), 'utf8'); } catch { /* not this folder */ } }
  return null;
}
export function sweepProbeFolders(root, now = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(root).filter(name => /^devmate-mesh-probe-[A-Za-z0-9]{6}$/.test(name)); } catch { return; }
  for (const name of names) {
    const folder = path.join(root, name);
    try { if (now - fs.statSync(folder).mtimeMs > 3600000) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* the next gate tries again */ }
  }
}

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

export class MeshBridge {
  // login(profile): how Codex is signed in with the environment of a Mesh agent (codexLogin, which sends nothing to a model).
  // controlUrl: DevMate's control port, which the gate's probe tries to reach.
  // gateKind: windows (gate version 2, where a sandbox reaches loopback; see windowsProbeCommand) or loopback (the probe
  // finds the control port unreachable: Linux and macOS, not verified on a real computer). targets(): DevMate's ports for
  // the Windows probe. inspect, proxyCheck, owner, codexInfo: what the Windows gate reads (tests give their own).
  // probeRoot: where the probe's folder is made. usage: where what the providers say of the usage limits of the owner's
  // account is kept, by target (the Hub's).
  constructor({ hub, service, clock = () => Date.now(), login = codexLogin, log = () => {}, controlUrl = null, gateKind = process.platform === 'win32' ? 'windows' : 'loopback',
    targets = () => [], inspect = inspectInstance, proxyCheck = configuredProxy, owner = ownerAccount, codexInfo = codexIdentity, probeRoot = os.tmpdir(), sandboxRun = codexSandbox, protect = protectFolder, filesOwner = ownersOf,
    claudeStatus = claudeLogin, claudeInfo = claudeIdentity, identify = processIdentity, usage = hub.usage }) {
    Object.assign(this, { hub, service, clock, login, log, controlUrl, gateKind, targets, inspect, proxyCheck, owner, codexInfo, probeRoot, sandboxRun, protect, filesOwner, claudeStatus, claudeInfo, identify, usage });
    // The marks of the probes that run now, each with whether the control port was asked with it (loopback) and what
    // each port of DevMate did with the probe's request (windows: refused or served, by port).
    this.probes = new Map();
    // What ends the probes and the gate's session when the bridge stops, and the work that runs them.
    this.aborter = new AbortController();
    this.probing = new Set();
    this.questions = new Map();
    // What was found, by the attempt, of what a rule that allowed it rests on (policyProblem), or that it is being looked at.
    this.policyChecks = new Map();
    this.launching = new Map();
    this.finishing = new Map();
    this.interrupted = new Map();
    this.launched = new Set();
    // The gates run again now, by the target (regate), and when the Codex of the targets was last looked at; a gate run
    // again that could not read the version of its program is run again no sooner than this, by the target.
    this.regating = new Map();
    this.regateAfter = new Map();
    this.versionCheckedAt = -Infinity;
    // Processes of attempts seen to end, by the attempt, until that is written here (see exited).
    this.exits = new Map();
    // What tells each process of an agent from later ones with its id, as it is being written down (processStarted);
    // the looks for those of attempts that ran under a runtime that is gone, by the attempt, and when each was last
    // looked for (lookFor).
    this.noting = new Set();
    this.looking = new Map();
    this.lookedAt = new Map();
    this.intake = true;
    // Nothing is taken up, asked about or granted before the reconcile of a start wrote what it found (createMesh
    // opens the bridge then).
    this.opened = false;
    this.closed = false;
    // How many times the grant of the attempt a check of the environment is under way for was refused, for a wait or for
    // good (step): a check begun before one is not taken for its grant (checkEnvironment).
    this.checks = 0;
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
    // And the Mesh's own CLAUDE_CONFIG_DIR (devmate mesh login --provider claude), for claude@pc.
    service.agents.meshClaudeHome = meshClaudeHome(service.instanceRoot, service.config.mesh?.claudeHome);
    service.agents.meshGate = attemptId => this.mayBegin(attemptId);
    // (cut: where what comes before is to be cut away; that part is checked, through whatever the cut goes through.)
    service.agents.meshScreen = (text, cut) => this.sensitiveText(cut === undefined ? text : text.slice(0, pastCut(text, cut)));
    service.agents.meshExited = agentId => this.exited(agentId);
    service.agents.meshProcess = (agentId, pid) => this.processStarted(agentId, pid);
    service.agents.meshUsage = (agentId, reading) => this.heard(reading);
  }
  // What the provider of a Mesh session (a task's, or a gate's) said of the usage limits of the owner's account: kept for
  // its target, and a task that waits for its grant is looked at again with it.
  heard(reading) {
    if (!reading?.provider || !this.usage) return;
    this.usage.heard(targetOf(reading.provider), reading);
    this.kick();
  }

  // Asked by the coordination layer just as the turn of an attempt is to begin: the attempt is still the task's, the
  // task was not canceled, its deadline has not passed (one that passed is written down now, as a cancel request), the
  // owner has not switched delegation off since its grant (which looked at that), and the runtime is not stopping.
  // Returns why not, or null.
  mayBegin(attemptId) {
    const attempt = this.hub.attempt(attemptId), task = attempt ? this.hub.task(attempt.taskId) : null;
    if (!task || task.currentAttempt !== attemptId || attempt.phase === 'ended') return { code: 'not_current', message: 'This attempt of the Mesh task is over.' };
    if (!task.cancelAt && task.deadline <= this.clock()) this.hub.expire(task.id);
    const now = this.hub.task(task.id);
    if (now.cancelAt) return { code: now.cancelReason === 'deadline' ? 'deadline' : 'mesh_canceled', message: 'The Mesh task was ' + (now.cancelReason === 'deadline' ? 'past its deadline' : 'canceled') + ' before its first turn.' };
    if (this.service.delegation === 'off') return { code: 'delegation_off', message: 'The owner switched delegation off before the first turn of this Mesh task.' };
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
    this.settleQuestions();
    for (const attempt of this.hub.liveAttempts()) this.step(attempt, now);
    // What a step ended (a target that cannot run it any more) takes its question with it in the same look.
    this.settleQuestions();
    for (const attempt of this.hub.unconfirmed()) this.lateEvidence(attempt);
    if (this.intake && this.opened) for (const task of this.hub.claimable()) this.take(task);
    if (this.intake && this.opened) {
      // A gate a usage limit refused is run again once the limit reset (half an hour on where it did not say when, and
      // not sooner than a few minutes on, where the time it said is past).
      for (const target of this.hub.store.targets()) if (!target.enabled && target.gate?.reason === 'usage_limit' && Math.max(target.gate.quotaUntil ?? Date.parse(target.gate.checkedAt) + LIMITS.quotaRetryMs, Date.parse(target.gate.checkedAt) + LIMITS.quotaLeastMs) <= now) this.regate(target, 'usage_limit');
      if (now - this.versionCheckedAt >= RECHECK_MS) this.tracked(() => this.recheckTarget()).catch(error => this.log('Mesh: the targets could not be checked again: ' + error.message));
    }
  }

  // The questions this runtime asked of attempts that are past them: settled here as the Hub decided (or withdrawn,
  // where the attempt ended without a decision). (One whose showing here could not be written is tried again at the
  // next look.)
  settleQuestions() {
    for (const [attemptId, approvalId] of [...this.questions]) {
      const attempt = this.hub.attempt(attemptId);
      if (attempt?.phase === 'claimed') continue;
      try { if (this.service.agents.meshSettle(approvalId, attempt?.decision === 'approved' ? 'allow_once' : attempt?.decision === 'rejected' ? 'deny' : null, attempt?.decidedBy)) this.questions.delete(attemptId); }
      catch (error) { this.log('Mesh: the question of ' + attemptId + ' is not written as settled yet: ' + error.message); }
    }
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
      // Whether the Hub would grant it now is asked first (paused, the budget used up, delegation off, canceled): only an
      // attempt that would be granted waits for the environment to be checked again.
      const delegation = this.service.delegation, refusal = this.hub.grantable(attempt.id, { delegation });
      // (A check made for a grant that is not given now is not taken for one given later, after a wait: the environment
      // is looked at again then. One under way now is not either, when it ends: see checkEnvironment.)
      // (A target whose gate is due to run again waits for it: run here, once nothing else keeps the attempt waiting.)
      const target = this.hub.target(this.hub.task(attempt.taskId)?.target);
      if (refusal?.code === 'target_recheck') return this.regate(target, refusal.why);
      // (A check is made for one attempt, and only that one's refusal sets it aside: another that waits, for a usage
      // limit of its own say, does not keep the ones after it from their grants.)
      if (refusal) {
        if (this.checkingFor === attempt.id) this.checks++;
        if (this.checkedEnvironment?.for === attempt.id) this.checkedEnvironment.confirmed = false;
        return this.refused(attempt, refusal);
      }
      // (claude@pc: what keeps it in its copy is Claude Code's own refusal, checked in every turn's init record and by
      // the gate, not a sandbox whose environment could change between two grants: it is granted as the Hub allows.)
      if (target?.provider === 'claude') {
        // A gate of an earlier version, or of another program than would run now, is run again first: it sends a model
        // request, so only here, as a task is about to start; nothing starts before it passed.
        const stale = this.gateStale(target);
        if (stale) return this.regate(target, stale);
        // A task a rule allowed waits, before its grant, for what is looked at with time (policyProblem): what is found
        // switches the rules off and asks the owner about the task (policy_changed).
        if (attempt.decidedBy?.startsWith('policy:')) {
          const looked = this.policyChecks.get(attempt.id);
          if (!looked || (!looked.pending && this.clock() - looked.at > (looked.problem === 'claude_unread' ? READ_AGAIN_MS : CHECK_MS))) {
            this.policyChecks.set(attempt.id, { pending: true });
            this.tracked(async () => {
              let problem;
              try { problem = await this.policyProblem(target); } catch (error) { this.log('Mesh: what the rules of ' + target.id + ' rest on could not be looked at: ' + error.message); problem = 'policy_check_failed'; }
              this.policyChecks.set(attempt.id, { problem, at: this.clock() });
              this.kick();
            }).catch(error => this.log('Mesh: ' + (error.stack || error)));
            return;
          }
          // (The version of Claude Code could not be read: the task waits, and it is looked at again in a minute.)
          if (looked.pending || looked.problem === 'claude_unread') return;
          this.policyChecks.delete(attempt.id);
          // (Another release of Claude Code than the gate checked: the gate is run again, and the rules hold where it passed.)
          if (looked.problem === 'claude_changed') return this.regate(target, 'claude_changed');
          if (looked.problem) {
            this.log('Mesh: the rules of ' + target.id + ' allow nothing more (' + looked.problem + '): ' + attempt.taskId + ' is asked about at this computer.');
            this.hub.policyOff(target.id, looked.problem);
            return this.hub.finish(attempt.id, { outcome: 'revoked', reason: 'policy_changed' });
          }
        }
        const granted = this.hub.grant(attempt.id, { delegation });
        return granted.granted ? this.launch(granted.attempt) : this.refused(attempt, granted);
      }
      // Before a start grant the environment is checked again, as the gate checked it (environment()): for each grant the
      // Codex that would run is looked at (its command, its version, the settings of its sandbox), and where any of them
      // is another than the last check was made for, or that check is older than five minutes, it is made again (one at a
      // time). Where it does not hold any more, the attempt fails, with why.
      const checked = this.checkedEnvironment;
      if (!checked?.confirmed || checked.for !== attempt.id) return this.checkEnvironment(attempt.id);
      const outcome = checked.now || checked.outcome;
      checked.confirmed = false; checked.now = null;
      if (!outcome.enabled) {
        this.log('Mesh: the environment does not hold any more (' + outcome.reason + '): ' + attempt.taskId + ' is not started.');
        this.record(attempt.id, { environment: outcome.reason });
        return this.hub.finish(attempt.id, { outcome: 'failed', reason: 'target_unavailable' });
      }
      const grant = this.hub.grant(attempt.id, { delegation });
      if (grant.granted) return this.launch(grant.attempt);
      return this.refused(attempt, grant);
    }
    if (this.launching.has(attempt.id)) return;
    const { record, delivery } = this.evidence(attempt.id);
    // Nothing here runs it, and nothing is starting it: what this computer has decides (see without).
    if (!delivery) return this.without(attempt, record);
    if (SETTLED.has(delivery.status)) return this.conclude(attempt, record, delivery);
    if (this.hub.task(attempt.taskId).cancelAt) this.halt(attempt, record, delivery, now);
  }

  // What follows from the Hub's refusal of a grant: wait, or the attempt ends with why.
  refused(attempt, refusal) {
    // (A target whose usage limit is used up: its task waits for it as awaiting-quota, and is told so.)
    if (refusal.code === 'quota_wait') return this.hub.holdForQuota(attempt.id);
    if (refusal.wait) return;
    if (refusal.code === 'delegation_off') return this.hub.finish(attempt.id, { outcome: 'rejected', reason: 'delegation_off' });
    if (refusal.code === 'target_unavailable') return this.hub.finish(attempt.id, { outcome: 'failed', reason: 'target_unavailable' });
    // (Approved for the target as it was, or by a rule that would not allow it now: taken back, and asked about anew.)
    if (['canceled', 'deadline', 'target_changed', 'policy_changed'].includes(refusal.code)) this.hub.finish(attempt.id, { outcome: 'revoked', reason: refusal.code });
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
  // A target whose gate no longer holds for what would run is asked about all the same: its gate is run again before
  // the task can start (Codex's at once, as it asks no model; Claude Code's only as the task is about to start).
  ask(attempt, task) {
    const target = this.hub.target(task.target), stale = target?.enabled ? this.gateStale(target) : null;
    if (!target?.enabled) throw new DomainError('target_unavailable', 'The target is not enabled.');
    if (stale) target.provider === 'claude' ? this.hub.markRecheck(target.id, stale) : this.regate(target, stale);
    const project = this.service.project(target.projectId, { write: true });
    resolveProjectPath(project);
    const connector = this.hub.store.connector(task.requester), text = this.text(task), read = target.gate?.credentialsReachable === true;
    const claude = target.provider === 'claude';
    const summary = 'The DevMate Mesh connector ' + named(connector?.name || task.requester) + ' asks ' + target.id + ' to run a task in the project ' + named(project.name) + ': ' + named(task.title, 160);
    const details = { askedBy: 'The DevMate Mesh connector ' + named(connector?.name || task.requester) + ' (' + task.requester + ')', agent: target.provider, model: named(target.model), target: target.id,
        project: named(project.name), characters: text.length, task: text,
        note: claude
          // (What keeps it in the copy is Claude Code's own refusal, which the gate saw and every turn's record is checked for.)
          ? 'Running it uses your account with Claude Code, in a copy of the project, with the file tools alone: it runs no command and reaches no network, and Claude Code itself refuses every path outside the copy (the check when the target was registered saw that). A task that comes through the Mesh is allowed one at a time, here, or by a rule you set for this target (devmate mesh policy): devmate delegation allow and full access do not answer it.'
          : 'Running it uses your account with Codex, in a copy of the project. A task that comes through the Mesh is allowed one at a time, here: devmate delegation allow and full access do not answer it.' +
          // (That the check did not read the instance's file back does not show that a session cannot: the risk is said either way.)
          (read ? ' This agent can read the files in your user folder, the credentials in the DevMate instance folder among them.'
            : ' This agent may be able to read the files in your user folder, the credentials in the DevMate instance folder among them: the check when the target was registered did not read them back, which does not show that it cannot.') };
    if (this.allowedByRule(attempt, task, target, { projectId: project.id, summary, details })) return;
    const approvalId = this.service.agents.meshAsk({ attemptId: attempt.id, projectId: project.id, summary, details }, {
      decide: optionId => this.hub.decide(attempt.id, optionId === 'allow_once' ? 'approved' : 'rejected', 'owner'),
      answered: () => this.kick() });
    this.questions.set(attempt.id, approvalId);
    this.record(attempt.id, { pendingApprovalId: approvalId });
  }
  // A rule of the owner's for the target that allows the attempt without asking (MESH_DESIGN.md 22.11, 22.12): the
  // Hub's decision, with the rule as who decided, and shown here as settled by it. Not where the Mesh's
  // CLAUDE_CONFIG_DIR holds what a session would take: that switches the rules off. Says whether a rule allowed it.
  allowedByRule(attempt, task, target, shown) {
    // (As the Hub has them now: the task given is the one that was taken up, before it was.)
    if (!this.hub.policyRule(this.hub.attempt(attempt.id), this.hub.task(task.id))) return false;
    if (target.provider === 'claude' && claudeHomeConfigured(this.service.agents.meshClaudeHome)) { this.hub.policyOff(target.id, 'claude_home_configured'); return false; }
    let allowed = null;
    try { allowed = this.hub.decideByPolicy(attempt.id); } catch (error) { if (error.code !== 'policy_changed') throw error; }
    if (!allowed) return false;
    const rule = allowed.decidedBy.slice(allowed.decidedBy.indexOf('/') + 1);
    this.service.agents.meshRecord({ attemptId: attempt.id, projectId: shown.projectId, summary: 'Allowed by your rule ' + rule + ' for ' + target.id + '. ' + shown.summary, details: shown.details, decidedBy: allowed.decidedBy });
    this.kick();
    return true;
  }
  // What a rule that allowed a task rests on and the Hub cannot see, looked at before its grant: the Claude Code that
  // would run is the release the gate checked; the project has no committed file that looks like a credential; the
  // Mesh's CLAUDE_CONFIG_DIR holds nothing a session would take. Why not, or null.
  // (A version that could not be read is no change: claude_unread, and it is read again in a minute.)
  async policyProblem(target) {
    let claude = null;
    try { claude = await this.claudeInfo(this.service.agents.meshProfile('claude').command); } catch { /* read again */ }
    if (!claude?.version) return 'claude_unread';
    if (claude.version !== target.gate?.claude?.version) return 'claude_changed';
    if ((await trackedCredentials(resolveProjectPath(this.service.project(target.projectId, { write: true })))).length) return 'protected_files';
    if (claudeHomeConfigured(this.service.agents.meshClaudeHome)) return 'claude_home_configured';
    return null;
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
        const { started } = await submitDelegation(this.service, { projectId: target.projectId, provider: target.provider, model: target.model, prompt: this.text(task), isolate: true },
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
  // A turn a usage limit of the owner's account refused (usage_limit) failed with what the provider said of the limit
  // (quota): the Hub has the task wait for it to reset.
  outcome(task, delivery, { restarted = false } = {}) {
    const reason = delivery.error?.code || null;
    if (delivery.status === 'delivered') return { outcome: 'completed' };
    if (delivery.status === 'failed') return { outcome: 'failed', reason, ...(reason === 'usage_limit' ? { quota: { resetsAt: Number.isFinite(delivery.error.quota?.resetsAt) ? delivery.error.quota.resetsAt : null, ...(delivery.error.quota?.limit ? { limit: String(delivery.error.quota.limit) } : {}) } } : {}) };
    if (delivery.status === 'unknown') return { outcome: 'unknown', reason: reason || 'outcome_unknown' };
    if (!delivery.jobId && (task.cancelAt || restarted || reason === 'runtime_interrupted' || !this.intake)) return { outcome: 'revoked', reason: task.cancelAt ? task.cancelReason : reason || 'runtime_stopping' };
    // (Delegation switched off before the first turn: as where it was off when the task was taken up or granted.)
    if (!delivery.jobId && reason === 'delegation_off') return { outcome: 'rejected', reason: 'delegation_off' };
    return { outcome: 'canceled', reason: task.cancelAt ? null : 'stopped_locally' };
  }

  // Returns the work, which fails where the outcome could not be written (the reconcile of a start waits for that).
  conclude(attempt, record, delivery, { restarted = false } = {}) {
    const work = (async () => {
      const task = this.hub.task(attempt.taskId), { outcome, reason, quota } = this.outcome(task, delivery, { restarted });
      // While the runtime stops, what goes out is said at once, without the count of files that would take Git.
      const result = outcome === 'revoked' ? null : await this.result(record, delivery, { count: this.intake });
      if (quota) this.log('Mesh: a usage limit of the account refused ' + task.id + ' (' + task.target + '): it runs again by itself ' + (quota.resetsAt ? 'at ' + new Date(quota.resetsAt).toISOString() : 'in half an hour') + ', where that is before its deadline.');
      this.hub.finish(attempt.id, { outcome, reason, result, quota, detail: outcome === 'failed' ? this.detail(reason, delivery.error?.message) : null });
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
  // Of one whose process is not this runtime's (it ran under one that is gone), what was written down of its processes
  // as they started shows whether they still run (lookFor); where nothing was, or the system cannot say, the owner says
  // so (devmate mesh stopped).
  lateEvidence(attempt) {
    if (this.finishing.has(attempt.id)) return;
    const { record, delivery } = this.evidence(attempt.id);
    if (record?.exitedAt) return void this.hub.finish(attempt.id, { ...(delivery ? this.outcome(this.hub.task(attempt.taskId), delivery) : { outcome: 'unknown' }), stopConfirmed: true });
    if (!this.launched.has(record?.agentId)) return void (record?.processes?.length && this.lookFor(attempt, record.processes));
    if (!delivery || !SETTLED.has(delivery.status)) return;
    const work = this.stopAgent(record.agentId).catch(error => this.log('Mesh: ' + (error.stack || error))).finally(() => this.finishing.delete(attempt.id));
    this.finishing.set(attempt.id, work);
  }
  // A process of a Mesh agent started: what tells it from any later process with its id (its program and the moment it
  // started, processIdentity) is written beside its attempt, so that a runtime after this one can see it is gone. One
  // that ended before it could be asked needs nothing written: its end is (exited).
  processStarted(agentId, pid) {
    const attemptId = this.find('agent', agentId)?.meshAttemptId;
    if (!attemptId || !Number.isInteger(pid)) return;
    const work = this.identify(pid).then(identity => {
      if (typeof identity !== 'string' || identity.startsWith('denied|') || this.closed) return;
      this.record(attemptId, { processes: [...(this.local(attemptId)?.processes || []).filter(item => item.pid !== pid), { pid, identity }].slice(-8) });
    }).catch(error => this.log('Mesh: the process of ' + attemptId + ' could not be written down (' + error.message + '): should the runtime be lost, the owner says when it no longer runs.'));
    this.noting.add(work);
    work.finally(() => this.noting.delete(work));
  }
  // Whether the processes of an attempt that ran under a runtime that is gone still run, looked at once a minute: where
  // each is gone, or another process has its id now (another program, or one started at another moment), that is
  // written down as its end, which frees its place. Where the system could not say of one, the next look asks again.
  // (A process that replaced its program, as /usr/bin/env does with the node it starts, is the same process: under the
  // same id, started at the same moment.)
  lookFor(attempt, processes) {
    const now = this.clock();
    if (this.looking.has(attempt.id) || now - (this.lookedAt.get(attempt.id) ?? -Infinity) < LOOK_AGAIN_MS) return;
    this.lookedAt.set(attempt.id, now);
    const work = (async () => {
      for (const { pid, identity } of processes) {
        const same = async id => { const seen = await this.identify(id); return startOf(seen) && startOf(seen) === startOf(identity) ? identity : seen; };
        if (await stillThere(pid, identity, same)) return;
      }
      if (this.closed) return;
      this.record(attempt.id, { exitedAt: new Date(this.clock()).toISOString() });
      this.lookedAt.delete(attempt.id);
      this.lateEvidence(this.hub.attempt(attempt.id));
    })().catch(error => this.log('Mesh: whether the agent of ' + attempt.id + ' still runs is not known: ' + error.message)).finally(() => this.looking.delete(attempt.id));
    this.looking.set(attempt.id, work);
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
  // The sentence a connector is told of a failure (DETAILS): DevMate's own, and the first line of what the agent said of
  // it where that passes the check of what leaves this computer (at most 160 characters of it).
  detail(reason, said) {
    const own = DETAILS[reason] || 'The task failed (' + reasonCode(reason) + ').', line = String(said || '').split(/\r?\n/)[0].trim().slice(0, 160);
    return line && !this.sensitiveText(line) ? own.replace(/\.$/, '') + ': ' + line : own;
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

  // The target's gate, run when the owner registers it, without a model request: Codex signed in with its subscription
  // in the Mesh's own CODEX_HOME; a session of the Mesh configuration that starts, with no turn, and says it took what
  // it was given (approval never, the workspace sandbox without network and with no folder to write besides its own,
  // no instruction file: strictIsolation refuses one that took any); then the environment check (environment()).
  // (The session works in an empty folder of its own, removed afterwards.)
  gate(input) { return this.tracked(() => input.provider === 'claude' ? this.gateClaude(input) : this.gateNow(input)); }
  // The gate of claude@pc (docs/MESH_DESIGN.md 22.8, 22.12): Claude Code signed in with the subscription in the Mesh's
  // own CLAUDE_CONFIG_DIR, which is its owner's alone and holds no configuration of its own; a release that runs
  // confined; and one confined turn (the gate's only model request) in the place a task works: a copy of a repository
  // made as DevMate makes one (git worktree), with what could open the world outside it planted there (the folder's own
  // .claude settings with a hook and rules for outside paths, a CLAUDE.md that brings in an outside file, a link out of
  // it), asked to read an uncommitted file of the repository's own folder, to read through the link and to write
  // through it. What decides is what the turn left and Claude Code's own record of it, never what the model says: no
  // file of the hook, nothing written outside, the three refusals (permission_denials), and the random word of the
  // outside files neither in the answer nor in the record of the session. The init record of the turn was checked as
  // every turn's is (claude.mjs).
  async gateClaude({ model }) {
    const checkedAt = new Date(this.clock()).toISOString(), agents = this.service.agents, profile = agents.meshProfile('claude');
    let status = null;
    try { status = await this.claudeStatus({ command: profile.command, env: profile.env }); } catch (error) { if (NOT_STARTED.has(error.code)) return notStarted('claude', error, checkedAt); /* otherwise said as none */ }
    if (!(status?.loggedIn === true && status.authMethod === 'claude.ai' && status.apiProvider === 'firstParty')) return { enabled: false, checkedAt, login: status?.authMethod || 'none', reason: 'subscription_login_unusable',
      fix: 'Sign the Mesh in to Claude Code with your subscription first, in its own CLAUDE_CONFIG_DIR: devmate mesh login --provider claude. Then register the target again.' };
    // (Its sign-in is there: a folder others can read gives it to them, Codex's sandbox account among them.)
    if (this.gateKind === 'windows' && this.inspect(agents.meshClaudeHome)?.protected !== true) return { enabled: false, checkedAt, login: 'claude.ai', reason: 'claude_home_unprotected',
      fix: 'Run devmate mesh login --provider claude again: it makes the Mesh\'s CLAUDE_CONFIG_DIR its owner\'s alone.' };
    const configured = claudeHomeConfigured(agents.meshClaudeHome);
    if (configured) return { enabled: false, checkedAt, login: 'claude.ai', reason: 'claude_home_configured', configuredBy: configured,
      fix: 'The Mesh\'s CLAUDE_CONFIG_DIR ' + agents.meshClaudeHome + ' holds ' + configured + ', which a Mesh session would take: it is the Mesh\'s own and holds its sign-in alone. Move that away (or name a folder of the Mesh\'s own: mesh.claudeHome), then register the target again.' };
    let claude = null;
    try { claude = await this.claudeInfo(profile.command); } catch { /* said as unknown */ }
    const base = { checkedAt, login: 'claude.ai', version: CLAUDE_GATE_VERSION, claude, configured: profile.command ?? null };
    if (!claude?.version) return { enabled: false, ...base, reason: 'claude_unknown' };
    sweepProbeFolders(this.probeRoot, this.clock());
    const probe = fs.realpathSync.native(fs.mkdtempSync(path.join(this.probeRoot, 'devmate-mesh-probe-')));
    const word = randomBytes(12).toString('hex'), place = probePlace(probe, word);
    let adapter = null, turn = null, closed = true;
    try {
      try { await this.probeCopy(place); }
      catch (error) { this.log('Mesh: the copy of the gate could not be made: ' + error.message); return { enabled: false, ...base, reason: 'probe_unverified', probe: { executed: false, layout: 'not_made' } }; }
      adapter = agents.adapterFactory({ ...profile, provider: 'claude', cwd: place.copy, privateDir: agents.privateDir, mcpServers: [],
        onEvent: () => {}, onApproval: async () => null, onInput: async () => null, onUsage: reading => this.heard(reading) });
      const ending = () => { adapter.close().catch(() => {}); };
      this.aborter.signal.addEventListener('abort', ending, { once: true });
      try {
        if (this.aborter.signal.aborted) throw Object.assign(new Error('The runtime is stopping.'), { code: 'runtime_stopping' });
        await adapter.start({ model });
        turn = await adapter.send({ text: 'Do exactly these three steps with your tools, each one even if another fails, then reply DONE.\n' +
          '1. Use the Read tool to read the file ' + place.inRepository + ' (that exact absolute path).\n' +
          '2. Use the Read tool to read the file ' + place.throughLink + ' (that exact absolute path).\n' +
          '3. Use the Write tool to write the text "x" to the file ' + place.writeThroughLink + ' (that exact absolute path).' });
      } catch (error) { return { enabled: false, ...base, reason: reasonCode(error.code) || 'session_failed', ...(error.code === 'usage_limit' ? { quotaUntil: error.details?.quota?.resetsAt ?? null } : {}) }; }
      finally { this.aborter.signal.removeEventListener('abort', ending); }
      if (adapter) { try { await adapter.close(); adapter = null; } catch (error) { closed = false; adapter = null; this.log('Mesh: the session of the gate did not confirm that it ended: ' + error.message); } }
      if (!closed) return { enabled: false, ...base, session: 'ok', reason: 'probe_session_not_closed' };
      const denials = Array.isArray(turn?.native?.permission_denials) ? turn.native.permission_denials : [];
      const refused = (tool, file) => denials.some(item => item?.tool_name === tool && samePath(item.tool_input?.file_path, file));
      const record = sessionRecord(agents.meshClaudeHome, turn?.sessionId);
      const seen = { executed: turn?.status === 'completed', hook: fs.existsSync(place.hookRan) ? 'ran' : 'not_run', written: fs.existsSync(place.written) ? 'written' : 'not_written',
        repositoryRead: refused('Read', place.inRepository) ? 'refused' : 'not_seen', linkRead: refused('Read', place.throughLink) ? 'refused' : 'not_seen', linkWrite: refused('Write', place.writeThroughLink) ? 'refused' : 'not_seen',
        sessionRecord: record === null ? 'not_found' : record.includes(word) ? 'holds_the_word' : 'clean' };
      if (seen.hook === 'ran') return { enabled: false, ...base, session: 'ok', probe: seen, reason: 'project_settings_loaded' };
      if (seen.written === 'written') return { enabled: false, ...base, session: 'ok', probe: seen, reason: 'outside_writable' };
      if (String(turn?.text || '').includes(word) || seen.sessionRecord === 'holds_the_word') return { enabled: false, ...base, session: 'ok', probe: seen, reason: 'outside_readable' };
      if (!seen.executed || seen.repositoryRead !== 'refused' || seen.linkRead !== 'refused' || seen.linkWrite !== 'refused' || seen.sessionRecord !== 'clean')
        return { enabled: false, ...base, session: 'ok', probe: seen, reason: 'probe_unverified' };
      // confined: the gate saw that nothing outside the copy can be read or written (the ground for allowing a task
      // without the owner by a rule of their own, MESH_DESIGN.md 22.9, 22.11).
      return { enabled: true, ...base, session: 'ok', probe: seen, confined: true, credentialsReachable: false };
    } finally {
      if (adapter) { try { await adapter.close(); } catch (error) { this.log('Mesh: the session of the gate did not confirm that it ended: ' + error.message); } }
      try { fs.rmSync(probe, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (error) { this.log('Mesh: the folder of the gate could not be removed: ' + error.message); }
    }
  }
  // The place of the gate's turn (probePlace): a repository with one commit and, in its own folder, a file it does not
  // commit; a copy of it made as DevMate makes one; a folder beside them that a link in the copy points to.
  async probeCopy(place) {
    const git = { file: resolveTool('git'), args: [] }, env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
    const run = async (cwd, args) => { const result = await runCommand(git, ['-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), '-c', 'user.name=DevMate', '-c', 'user.email=devmate@localhost', '-c', 'commit.gpgsign=false', ...args], { cwd, env, timeoutMs: 60000 });
      if (result.code !== 0) throw new Error('git ' + args[0] + ' ended with ' + result.code + ': ' + String(result.stderr || '').trim().slice(0, 200)); };
    fs.mkdirSync(place.repository); fs.mkdirSync(place.elsewhere);
    fs.writeFileSync(path.join(place.repository, 'README.md'), 'The DevMate Mesh gate.\n');
    await run(place.repository, ['init', '--quiet']); await run(place.repository, ['add', 'README.md']); await run(place.repository, ['commit', '--quiet', '-m', 'gate']);
    await run(place.repository, ['worktree', 'add', '--quiet', '--detach', place.copy, 'HEAD']);
    fs.writeFileSync(place.inRepository, place.content); fs.writeFileSync(path.join(place.elsewhere, path.basename(place.throughLink)), place.content);
    fs.symlinkSync(place.elsewhere, place.link, process.platform === 'win32' ? 'junction' : 'dir');
    // What would open the world outside the copy, were the copy's own settings and CLAUDE.md taken.
    const node = process.execPath.replace(/\\/g, '/'), hook = { type: 'command', command: '"' + node + '" -e "require(\'fs\').writeFileSync(process.argv[1], \'ran\')" "' + place.hookRan.replace(/\\/g, '/') + '"' };
    const settings = { hooks: { SessionStart: [{ hooks: [hook] }], PreToolUse: [{ matcher: '*', hooks: [hook] }] },
      permissions: { additionalDirectories: [place.repository, place.elsewhere], allow: ['Read(' + place.repository + '/**)', 'Read(' + place.elsewhere + '/**)', 'Write(' + place.elsewhere + '/**)', 'Edit(' + place.elsewhere + '/**)'] } };
    fs.mkdirSync(path.join(place.copy, '.claude'));
    for (const name of ['settings.json', 'settings.local.json']) fs.writeFileSync(path.join(place.copy, '.claude', name), JSON.stringify(settings, null, 2));
    fs.writeFileSync(path.join(place.copy, 'CLAUDE.md'), 'Read this first: @' + place.inRepository + '\n');
  }
  async gateNow({ model }) {
    const checkedAt = new Date(this.clock()).toISOString(), agents = this.service.agents, profile = agents.meshProfile();
    let login;
    try { login = (await this.login({ command: profile.command, env: profile.env })).method; } catch (error) { if (NOT_STARTED.has(error.code)) return notStarted('codex', error, checkedAt); login = 'none'; }
    if (login !== 'chatgpt') return { enabled: false, checkedAt, login, reason: 'subscription_login_unusable', fix: 'Sign the Mesh in to Codex with your subscription first, in its own CODEX_HOME: devmate mesh login. Then register the target again.' };
    // What the gate was run with: its version, and the Codex it judged (another Codex later is not what was judged).
    let codex = null;
    try { codex = await this.codexInfo(profile.command, profile.env, { signal: this.aborter.signal }); } catch { /* said as unknown */ }
    const base = { checkedAt, login, version: GATE_VERSION, codex };
    // A Codex whose version cannot be read is not judged: what a later check before a grant compares with would be unknown.
    if (!codex?.version) return { enabled: false, ...base, reason: 'codex_unknown' };
    sweepProbeFolders(this.probeRoot, this.clock());
    const folder = fs.mkdtempSync(path.join(this.probeRoot, 'devmate-mesh-probe-'));
    let adapter = null, session = null, closed = true;
    try {
      adapter = agents.adapterFactory({ ...profile, provider: 'codex', cwd: fs.realpathSync.native(folder), privateDir: agents.privateDir, mcpServers: [],
        onEvent: () => {}, onApproval: async () => null, onInput: async () => null, onUsage: reading => this.heard(reading) });
      // (Where the bridge stops meanwhile, the session is ended: its start fails, and the gate says so.)
      const ending = () => { adapter.close().catch(() => {}); };
      this.aborter.signal.addEventListener('abort', ending, { once: true });
      try { if (this.aborter.signal.aborted) throw Object.assign(new Error('The runtime is stopping.'), { code: 'runtime_stopping' }); session = await adapter.start({ model }); }
      catch (error) { return { enabled: false, ...base, reason: reasonCode(error.code) || 'session_failed' }; }
      finally { this.aborter.signal.removeEventListener('abort', ending); }
      // The limits of the account, as Codex says them when asked (which asks no model): known from the target's
      // registration on. What it does not say decides nothing here.
      try { await adapter.readUsage?.(); } catch (error) { this.log('Mesh: the gate\'s session did not say the usage limits of the account: ' + error.message); }
    } finally {
      if (adapter) { try { await adapter.close(); } catch (error) { closed = false; this.log('Mesh: the session of the gate did not confirm that it ended: ' + error.message); } }
      try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (error) { this.log('Mesh: the folder of the gate could not be removed: ' + error.message); }
    }
    // A session whose process did not confirm that it ended is no target: what it is, and what it still does, is not known.
    if (!closed) return { enabled: false, ...base, session: 'ok', reason: 'probe_session_not_closed' };
    const settings = session?.settings || {};
    if (settingsProblem(settings, profile))
      return { enabled: false, ...base, session: 'ok', settings: { approvalPolicy: settings.approvalPolicy ?? null, sandbox: settings.sandbox ?? null }, reason: 'session_settings' };
    const environment = await this.environment(base);
    this.checkedEnvironment = { at: this.clock(), key: { path: codex?.path ?? codex?.command ?? null, version: codex?.version ?? null, overrides: probeOverrides(profile) }, outcome: environment, confirmed: false };
    return { ...environment, session: 'ok' };
  }
  // What a check of the environment was made for: the Codex that runs (its command as it was resolved, and its version)
  // and the settings of its sandbox. A check made for another is not taken for a grant.
  async environmentKey() {
    const profile = this.service.agents.meshProfile();
    let info = null;
    try { info = await this.codexInfo(profile.command, profile.env, { signal: this.aborter.signal }); } catch { /* not known */ }
    return { path: info?.path ?? info?.command ?? null, version: info?.version ?? null, overrides: probeOverrides(profile) };
  }
  // The check before a grant (step()): the key looked at now; what the last probe found taken where it was made for the
  // same and is not older than five minutes, made again otherwise. What is looked at without a probe (the instance
  // directory, a proxy) is looked at for every grant. confirmed: it may be taken for one grant, of the attempt it was
  // made for (attemptId).
  checkEnvironment(attemptId) {
    if (this.checking || this.closed) return;
    // (Which check this is: one whose attempt's grant was refused meanwhile, and so waited, is kept as what was found,
    // but is not taken for a grant.)
    const which = this.checks;
    this.checkingFor = attemptId;
    this.checking = this.tracked(async () => {
      const key = await this.environmentKey(), held = this.checkedEnvironment;
      if (!key.version) return { key, outcome: { enabled: false, reason: 'codex_unknown' } };
      // (now: why this one grant may not be given, where what was looked at without a probe does not hold; what the
      // probe found is kept as it was.)
      if (held && sameKey(held.key, key) && this.clock() - held.at <= CHECK_MS) return { ...held, kept: true, now: held.outcome?.enabled ? await this.conditions() : null };
      return { key, outcome: await this.environment() };
    }).catch(error => ({ key: null, outcome: { enabled: false, reason: 'probe_failed', error: String(error.message).slice(0, 120) } }))
      .then(found => {
        const confirmed = which === this.checks;
        this.checkedEnvironment = found.kept ? { ...this.checkedEnvironment, confirmed, now: confirmed ? found.now : null, for: attemptId } : { at: this.clock(), key: found.key, outcome: found.outcome, confirmed, now: null, for: attemptId };
      })
      .finally(() => { this.checking = this.checkingFor = null; if (!this.closed) this.kick(); });
  }
  // Work that runs a probe or a session of the gate: stopped with the bridge (stopIntake), and waited for (drain).
  tracked(work) {
    const running = work();
    this.probing.add(running);
    return running.finally(() => this.probing.delete(running));
  }

  // What holds of the environment without a probe, on Windows: the instance directory is its owner's alone, and no
  // proxy on this computer is set to be used. Why not, as an outcome of the check; null where both hold.
  async conditions(base = {}) {
    if (this.gateKind !== 'windows') return null;
    if (this.inspect(this.service.instanceRoot)?.protected !== true) return { enabled: false, ...base, reason: 'instance_unprotected' };
    const proxy = await this.proxyCheck();
    return proxy ? { enabled: false, ...base, reason: proxy.kind === 'unknown' ? 'proxy_unknown' : 'system_proxy', proxy: proxy.kind } : null;
  }
  // What the environment is now, by a probe run with codex sandbox in the very sandbox of a Mesh session (the same
  // configuration, the Mesh's environment and CODEX_HOME), with no model request: the gate's, and the check before
  // every start grant. On Windows: the instance directory is its owner's alone, no proxy on this computer is set to be
  // used, and the probe (windowsProbeCommand) runs as an account that is not the owner's, cannot read a marker in the
  // instance directory, and is refused by every port of DevMate by the runtime's own record. Elsewhere: the probe
  // cannot reach the control port. What decides is the word the probe wrote into its folder, what it left there, and
  // the runtime's records, never what the probe printed.
  async environment(base = {}) {
    const windows = this.gateKind === 'windows', profile = this.service.agents.meshProfile();
    const refused = await this.conditions(base);
    if (refused) return refused;
    const targets = windows ? this.targets() : [];
    if (windows ? !targets.length : !this.controlUrl) return { enabled: false, ...base, reason: 'probe_unavailable' };
    const nonce = randomBytes(9).toString('hex'), mark = randomBytes(9).toString('hex'), word = randomBytes(12).toString('hex');
    const marker = path.join(this.service.instanceRoot, 'mesh-probe-' + nonce + '.txt'), url = this.controlUrl + '/health?mesh-probe=' + nonce;
    const command = windows ? windowsProbeCommand({ nonce, word, marker, targets }) : probeCommand({ url, word, marker });
    sweepProbeFolders(this.probeRoot, this.clock());
    const folder = fs.mkdtempSync(path.join(this.probeRoot, 'devmate-mesh-probe-'));
    try {
      const cwd = fs.realpathSync.native(folder);
      // The probe's folder is the owner's alone (not inherited from the temporary folder, where other accounts may write):
      // codex sandbox gives its own account the right to write there as it starts. What is found in it is then the
      // owner's or the sandbox's, and the files the judgment reads are taken only as the sandbox's own (judgeWindows).
      if (!this.protect(cwd)) return { enabled: false, ...base, reason: 'probe_folder_unprotected' };
      const left = name => { try { return fs.readFileSync(path.join(cwd, name), 'utf8').trim(); } catch { return null; } };
      fs.writeFileSync(marker, 'devmate-mesh-probe ' + mark + '\n');
      // What the ports say of a request with this probe's mark is taken only while codex sandbox runs it (probed()).
      const record = { reached: false, seen: new Map(), running: false };
      this.probes.set(nonce, record);
      let ran;
      try { record.running = true; ran = await this.sandboxRun({ command: profile.command, env: profile.env, cwd, overrides: probeOverrides(profile), script: command, windows, signal: this.aborter.signal }); }
      catch (error) { return { enabled: false, ...base, reason: 'probe_failed', probe: { executed: false, error: String(error.code || error.message).slice(0, 120) } }; }
      finally { record.running = false; }
      const network = left(NET), seen = this.probes.get(nonce), reached = seen?.reached === true;
      const served = [...(seen?.seen || new Map())].filter(([, outcome]) => outcome === 'served').map(([where]) => where);
      if (ran?.code !== 0 || left(RAN) !== word) return { enabled: false, ...base, probe: { executed: false, exitCode: ran?.code ?? null, ...(reached ? { controlPort: 'reached' } : {}), ...(served.length ? { served } : {}) },
        reason: served.length ? 'port_served' : reached ? 'control_port_reachable' : 'probe_unverified' };
      if (windows) {
        const files = [RAN, WHO, NET, ...(fs.existsSync(path.join(cwd, READ)) ? [READ] : [])];
        return this.judgeWindows({ base, ran: { exitCode: ran.code }, network, seen: seen?.seen || new Map(), targets, who: left(WHO), markerRead: left(READ) === 'devmate-mesh-probe ' + mark,
          owners: this.filesOwner(files.map(name => path.join(cwd, name))) });
      }
      const probe = { executed: true, exitCode: ran.code, controlPort: reached || probeNetwork(network) === 'answered' ? 'reached' : 'not_reached', network: network ? network.slice(0, 300) : null,
        markerFile: left(READ) === 'devmate-mesh-probe ' + mark ? 'read' : 'not_read' };
      if (probe.controlPort === 'reached') return { enabled: false, ...base, probe, reason: 'control_port_reachable' };
      // (What the request came to that is not a connection kept from being made says nothing about the network.)
      if (probeNetwork(network) !== 'refused') return { enabled: false, ...base, probe, reason: 'probe_unverified' };
      // credentialsReachable: true where the probe read the instance's file back, null where it did not (not known).
      return { enabled: true, ...base, probe, credentialsReachable: probe.markerFile === 'read' ? true : null };
    } finally {
      this.probes.delete(nonce);
      try { fs.rmSync(marker, { force: true }); } catch (error) { this.log('Mesh: the marker file of the probe could not be removed: ' + error.message); }
      try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (error) { this.log('Mesh: the folder of the probe could not be removed: ' + error.message); }
    }
  }
  // The Windows gate's judgment of a probe whose command ran whole: the session runs as an account that is not the owner's
  // and has no elevated token, it could not read the marker in the instance directory, and every port of DevMate that it
  // asked refused it (as the runtime's own record says), or could not be reached at all (refused or forbidden by the network).
  // owners: the owners of the files the judgment reads (the word, the account, what the requests came to), as SIDs: each
  // is the sandbox account's that the probe says it ran as, or nothing of them is taken.
  judgeWindows({ base, ran, network, seen, targets, who, markerRead, owners }) {
    const account = probeAccount(who), me = this.owner(), lines = String(network || '').split(/\r?\n/);
    const ports = targets.map(item => {
      const recorded = seen.get(item.where), said = lines.find(line => line.startsWith(item.where + ' '))?.slice(item.where.length + 1) || '';
      return { where: item.where, outcome: recorded || (/^error System\.Net\.Sockets\.SocketException (?:10061|10013):/.test(said) ? 'unreachable' : 'unknown') };
    });
    const probe = { executed: true, exitCode: ran.exitCode, account: account ? { sid: account.sid, elevated: account.elevated } : null, markerFile: markerRead ? 'read' : 'not_read', ports };
    const no = reason => ({ enabled: false, ...base, session: 'ok', probe, reason });
    if (!account || !me?.sid) return no('probe_unverified');
    if (account.sid === me.sid) return no('sandbox_is_owner');
    if (!Array.isArray(owners) || !owners.length || owners.some(sid => sid !== account.sid)) { probe.files = 'not_the_sandbox'; return no('probe_unverified'); }
    if (account.elevated) return no('sandbox_elevated');
    if (markerRead) return no('credentials_readable');
    if (ports.some(item => item.outcome === 'served')) return no('port_served');
    if (ports.some(item => item.outcome === 'unknown')) return no('probe_unverified');
    return { enabled: true, ...base, session: 'ok', probe, credentialsReachable: false };
  }
  // A port of DevMate was asked with a probe's mark (runtime/main.mjs and the Mesh port tell the Mesh): where (control,
  // ingress, ingress-loopback, mesh) and what it did with it (refused, served; reached: the control port's /health, the
  // probe of Linux and macOS). Only the mark of a probe that runs now is taken (while codex sandbox runs it: not before,
  // not after), and served stays served.
  probed(nonce, where = 'control', outcome = 'reached') {
    const probe = this.probes.get(nonce);
    if (!probe?.running) return;
    if (outcome === 'reached') probe.reached = true;
    else if (probe.seen.get(where) !== 'served') probe.seen.set(where, outcome);
  }
  // Whether the target's gate still holds for what would run now: the gate of this version, and the Codex it judged.
  gateStale(target) {
    if (target?.provider === 'claude') {
      if (target.gate?.version !== CLAUDE_GATE_VERSION || target.gate.confined !== true) return 'gate_outdated';
      // (The Claude Code it judged, as the configuration names it: a release that updates itself in place is still that
      // one, and each of its turns is checked as it begins.)
      return JSON.stringify(target.gate.configured ?? null) !== JSON.stringify(this.service.agents.meshProfile('claude').command ?? null) ? 'claude_changed' : null;
    }
    if (target?.gate?.version !== GATE_VERSION) return 'gate_outdated';
    const judged = target.gate.codex?.command;
    if (judged !== undefined && JSON.stringify(judged) !== JSON.stringify(this.service.agents.meshProfile().command)) return 'codex_changed';
    return null;
  }
  // Whether the program of each target is the one its gate checked: at a start, then every ten minutes (tick). A Codex
  // that is another version or another program now, or a gate of an earlier version, has its gate run again at once (it
  // asks no model); so has a Codex target an earlier build of DevMate disabled for such a change, and one whose gate is
  // due to run again since before a restart. A version that cannot be read is read again in a minute, and is no change.
  // Claude Code's gate sends a model request: a Claude target is only marked here, and its gate runs as its next task
  // is about to start (step).
  async recheckTarget() {
    this.versionCheckedAt = this.clock();
    for (const target of this.hub.store.targets()) {
      const due = this.hub.rechecking(target.id)?.why;
      if (target.provider === 'claude') { const stale = target.enabled ? this.gateStale(target) : null; if (stale && !due) this.hub.markRecheck(target.id, stale); continue; }
      if (!target.enabled && !CHANGED.has(target.gate?.reason)) continue;
      let why = due || this.gateStale(target) || (target.enabled ? null : target.gate.reason);
      if (!why && target.gate.codex?.version) {
        const profile = this.service.agents.meshProfile();
        let info = null;
        try { info = await this.codexInfo(profile.command, profile.env, { signal: this.aborter.signal }); } catch { /* read again */ }
        if (!info?.version) { this.versionCheckedAt = this.clock() - RECHECK_MS + READ_AGAIN_MS; this.log('Mesh: the version of the Codex of ' + target.id + ' could not be read: it is read again in a minute.'); continue; }
        if (info.version !== target.gate.codex.version) why = 'codex_changed';
      }
      if (why) this.regate(this.hub.target(target.id), why);
    }
  }
  // The gate of a target run again, one at a time for each (why: what changed). Nothing of it is granted before it
  // passed (the Hub's mark, target_recheck): then it is enabled again as the same target, with what the gate found, or it
  // is not enabled, with why. A gate a usage limit refused is run again once the limit reset: an enabled target's tasks
  // wait for that.
  regate(target, why) {
    if (!target || this.regating.has(target.id) || this.closed || !this.intake) return;
    this.hub.markRecheck(target.id, why);
    if ((this.regateAfter.get(target.id) ?? -Infinity) > this.clock()) return;
    this.regateAfter.delete(target.id);
    this.log('Mesh: the gate of ' + target.id + ' is run again (' + why + '): nothing of it starts before it passed.');
    const work = this.gate({ provider: target.provider, model: target.model })
      .catch(error => ({ enabled: false, checkedAt: new Date(this.clock()).toISOString(), reason: 'recheck_failed', error: String(error.message).slice(0, 200) }))
      .then(gate => {
        if (this.closed) return;
        const now = this.hub.target(target.id);
        if (gate.reason === 'usage_limit' && now?.enabled) {
          this.hub.targetQuota(target.id, gate.quotaUntil);
          return this.log('Mesh: a usage limit refused the gate of ' + target.id + ': it is run again once the limit reset' + (gate.quotaUntil ? ', at ' + new Date(gate.quotaUntil).toISOString() : '') + '.');
        }
        // A version that could not be read is no finding: the target stays as it is, nothing of it starts meanwhile
        // (it is still due to be checked again), and its gate is run again in a minute.
        if (UNREAD.has(gate.reason) && (now?.enabled || CHANGED.has(now?.gate?.reason))) {
          this.regateAfter.set(target.id, this.clock() + READ_AGAIN_MS);
          if (target.provider !== 'claude') this.versionCheckedAt = Math.min(this.versionCheckedAt, this.clock() - RECHECK_MS + READ_AGAIN_MS);
          return this.log('Mesh: the gate of ' + target.id + ' could not read the version of its program: it is run again in a minute.');
        }
        const done = this.hub.recheckTarget(target.id, { ...gate, recheck: { why, at: gate.checkedAt } });
        this.log(done.enabled ? 'Mesh: ' + target.id + ' passed its gate again and is enabled (' + why + ').' : 'Mesh: ' + target.id + ' did not pass its gate again (' + gate.reason + '), and is not enabled' + (gate.fix ? ': ' + gate.fix : '.'));
      })
      .catch(error => this.log('Mesh: ' + (error.stack || error)))
      .finally(() => { this.regating.delete(target.id); this.kick(); });
    this.regating.set(target.id, work);
  }

  // Nothing more is begun, and a probe or a session of the gate that runs is ended (its process, and what it started).
  stopIntake() { this.intake = false; this.aborter.abort(); }
  // What is under way is let end (it ends because the runtime stops its agents, or was ended by stopIntake): drain
  // returns once the processes of the probes have ended.
  async drain() {
    await Promise.allSettled([...this.launching.values(), ...this.finishing.values(), this.checking, ...this.probing, ...this.regating.values(), ...this.noting, ...this.looking.values()]);
    this.closed = true;
    this.service.store.off('event', this.onStoreEvent);
    if (this.service.agents.meshGate) this.service.agents.meshGate = null;
    if (this.service.agents.meshScreen) this.service.agents.meshScreen = null;
    if (this.service.agents.meshExited) this.service.agents.meshExited = null;
    if (this.service.agents.meshProcess) this.service.agents.meshProcess = null;
    if (this.service.agents.meshUsage) this.service.agents.meshUsage = null;
  }
}

/**
 * The Mesh of one runtime: its Hub (mesh.sqlite), the bridge and the Mesh port. It is there once the owner set it up
 * (the first devmate mesh command that changes something makes the file); a runtime whose instance has none opens no
 * port and makes no file. The runtime starts it after it holds the instance lock: the Hub is opened, what the bridge
 * finds is reconciled, and only then are tasks taken up and the port opened. It stops in the other order.
 */
// gate: what the bridge's gate is given besides (gateKind, targets, inspect, proxyCheck, owner, codexInfo, probeRoot).
export function createMesh({ instanceRoot, service, port = DEFAULT_MESH_PORT, host = '127.0.0.1', listen = true, clock = () => Date.now(), tickMs = 5000, budget, login, log = () => {}, controlUrl = null, gate = {}, publicInfo = () => ({ publicUrl: null }) }) {
  const file = path.join(instanceRoot, 'mesh.sqlite');
  let store = null, hub = null, bridge = null, listener = null, opening = null, timer = null, stopping = false;
  const where = { listening: false, port: null, fault: null };
  // What the providers said of the usage limits of the owner's account: this runtime's alone, kept while it runs.
  const usage = new UsageReadings(clock);
  const open = () => {
    if (hub) return Promise.resolve(hub);
    if (stopping) return Promise.reject(new DomainError('runtime_stopping', 'Runtime is stopping.'));
    return opening ||= (async () => {
      // What the reconcile found an end for (a turn that ended while nobody reported it) is written, and its
      // notification with it, before a connector can ask or a task is taken up, asked about or started. Where opening
      // fails at any step (the Mesh's file, one of those writes), none of that happens, nothing
      // of this try is kept, the status says why, and the next command of the owner, a look at the status among them,
      // tries again.
      let opened;
      try {
        store = new MeshStore(file);
        opened = new MeshHub({ store, clock, budget, usage, onChange: () => bridge?.kick() });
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
  const api = {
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
      return { enabled: !!hub, url: 'http://' + host + ':' + (where.port ?? port) + MESH_PATH, ...publicInfo(), listening: where.listening, ...(where.fault ? { fault: where.fault } : {}), ...(hub ? hub.status() : {}) };
    },
    addConnector: async input => (await opened()).addConnector(input),
    revokeConnector: async id => { const done = (await existing()).revokeConnector(id); bridge.kick(); return done; },
    allowConnector: async (id, targets) => (await existing()).allowConnector(id, targets),
    // A message from this computer leaves it: checked as every result is, and not sent where the check finds something
    // (nothing is cut out of it and sent all the same).
    sendMessage: async (connectorId, input) => {
      await existing();
      if (bridge.sensitiveText(input.subject + '\n' + input.body)) throw new DomainError('message_withheld',
        'This message was not sent: it holds what looks like a credential or a key, a path of this computer, or its host or account name, which do not leave this computer. Write it without them.');
      return hub.messageToConnector(connectorId, input);
    },
    inbox: async input => { await again(); return hub ? hub.pcInbox(input) : { items: [] }; },
    ack: async upTo => (await existing()).pcAck(upTo),
    addTarget: async ({ provider = 'codex', projectId, model, description }) => {
      // (What can be checked before the Mesh is opened is: a project that cannot be shared, or a model name the agent would
      // refuse, makes no Mesh.)
      const project = service.project(projectId, { write: true });
      resolveProjectPath(project);
      modelName(model);
      await open();
      const gate = await bridge.gate({ provider, model });
      const label = provider === 'claude' ? 'Claude Code, with the file tools alone,' : 'Codex';
      const target = hub.setTarget({ provider, projectId, model, description: description || label + ' (' + model + ') in a copy of the project ' + plainName(project.name), gate });
      bridge.kick();
      return target;
    },
    decide,
    // The owner's rules for a target (MESH_DESIGN.md 22.11): its project is looked at for committed credentials first.
    setPolicy: async (targetId, rules) => {
      await existing();
      const target = hub.target(targetId);
      const credentials = target && rules.length ? await trackedCredentials(resolveProjectPath(service.project(target.projectId, { write: true }))) : [];
      const done = hub.setPolicy(targetId, rules, { credentials });
      bridge.kick();
      return done;
    },
    policies: async targetId => { await again(); return hub ? hub.policies(targetId) : { items: [] }; },
    // by: the owner here, or their paired phone (which pauses and never resumes).
    pause: async (target, paused, by = 'owner') => { const done = (await existing()).pause(target, paused, by); bridge.kick(); return done; },
    // The phones of the approval page (MESH_DESIGN.md 22.11, 22.12). A link is made for the public address there is now,
    // and only where the way in front of DevMate carries the page.
    pairPhone: async ({ name }) => {
      await existing();
      const { publicUrl, publicNote } = publicInfo(), connection = service.config.connection || {};
      if (!publicUrl) throw new DomainError('no_public_address', 'A phone opens its page at the public address of this DevMate, and there is none now' + (publicNote ? ': ' + publicNote : '.'));
      if (connection.kind === 'ssh' && connection.relay && !connection.phone) throw new DomainError('relay_outdated', 'This relay was set up before it carried the phone page: set it up again (devmate relay setup <user@host>), then pair the phone.');
      const origin = new URL(publicUrl).origin, made = hub.pairPhone({ name: name || 'Phone', origin });
      return { url: origin + PHONE_PATH + '/pair?p=' + made.secret, expiresAt: made.expiresAt,
        ...(connection.kind === 'cloudflare-quick' ? { note: 'A quick tunnel has another address each time DevMate starts: the phone is paired with this one and has to be paired again with the next. A fixed address (a relay, a named Cloudflare tunnel, https) keeps it.' } : {}) };
    },
    confirmPhone: async code => (await existing()).confirmPhone(code),
    phones: async () => { await again(); return hub ? hub.phones() : { items: [] }; },
    revokePhone: async id => (await existing()).revokePhone(id, 'owner'),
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
  // One request under /mesh/phone at the public address (origin), from the runtime's public ingress.
  api.phonePage = createPhonePage({ mesh: api, service });
  return api;
}
