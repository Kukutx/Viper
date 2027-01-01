import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { execFile, spawn } from 'node:child_process';
import { CONNECTION_CHOICES, connectionCommand, connectionQuestions, signInPossible, whereItGoes } from './connection-choices.mjs';
import { keyless } from './public-address.mjs';
import { newerVersion } from './version.mjs';
import { findCloudflared, findOnPath, resolveTool, startable, UTF8_OUTPUT } from './platform/tools.mjs';
import userPath from './platform/user-path.cjs';

// devmate setup: the first use of DevMate, in one command. It checks what DevMate needs on this computer (and installs
// what is missing, where the owner says yes), starts the runtime, shares a folder, sets up how clients in the cloud
// reach it, starts it again with that, waits until that way in works, puts the address into the clipboard (it is not
// printed: whoever has it works on this computer as the owner) and says where it goes in ChatGPT and Claude, and on
// the owner's word registers the browser and the coding agents on this computer. Every step looks first whether it is
// done already, so running it again does only what is missing. It does what the commands it names do (devmate start,
// project add, connect, relay setup, restart, chrome install, client add), by the same code.

const run = (file, args, options = {}) => new Promise(resolve => execFile(file, args, { windowsHide: true, timeout: 900000, maxBuffer: 8 << 20, encoding: 'utf8', ...options },
  (error, stdout, stderr) => resolve({ code: !error ? 0 : typeof error.code === 'number' ? error.code : -1, stdout: String(stdout || ''), stderr: String(stderr || '') || (error && typeof error.code !== 'number' ? String(error.message) : '') })));

/** What DevMate uses from the computer, and how each system installs it. */
export const TOOLS = Object.freeze({
  git: { label: 'Git', why: 'the Git tools', winget: 'Git.Git', brew: 'git', apt: 'git', dnf: 'git' },
  rg: { label: 'ripgrep', why: 'finding files and searching in them', winget: 'BurntSushi.ripgrep.MSVC', brew: 'ripgrep', apt: 'ripgrep', dnf: 'ripgrep' },
  pwsh: { label: 'PowerShell 7', why: 'the commands models write with && and ||, which the PowerShell 5.1 of Windows does not know', winget: 'Microsoft.PowerShell', windowsOnly: true, recommended: true },
  cloudflared: { label: 'cloudflared', why: 'the quick tunnel', winget: 'Cloudflare.cloudflared', brew: 'cloudflared', manual: 'Cloudflare\'s packages: https://pkg.cloudflare.com/ (or the release at https://github.com/cloudflare/cloudflared/releases)' }
});

/** How this system installs a tool: { file, args, text } to run, or { manual } to say. */
export function installCommand(name, { platform = process.platform, find = findOnPath, exists = startable, root = typeof process.getuid === 'function' && process.getuid() === 0 } = {}) {
  const tool = TOOLS[name];
  if (platform === 'win32') {
    const winget = find('winget');
    if (!winget) return { manual: 'winget, which installs it, is not on this computer (it comes with the App Installer from the Microsoft Store). Install ' + tool.label + ' yourself, or the App Installer first.' };
    const args = ['install', '--id', tool.winget, '--exact', '--source', 'winget', '--accept-source-agreements', '--accept-package-agreements'];
    return { file: winget, args, text: 'winget ' + args.join(' ') };
  }
  if (platform === 'darwin') {
    const brew = find('brew') || ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find(exists);
    if (!brew || !tool.brew) return { manual: tool.brew ? 'Homebrew, which installs it, is not on this computer: https://brew.sh. Then: brew install ' + tool.brew : 'Install ' + tool.label + ': ' + tool.manual };
    return { file: brew, args: ['install', tool.brew], text: 'brew install ' + tool.brew };
  }
  for (const [manager, field] of [['apt-get', 'apt'], ['dnf', 'dnf']]) {
    const found = find(manager);
    if (!found || !tool[field]) continue;
    const sudo = root ? null : find('sudo');
    if (!root && !sudo) return { manual: 'Install it as root: ' + manager + ' install -y ' + tool[field] };
    const args = [...(root ? [] : [found]), 'install', '-y', tool[field]];
    return { file: root ? found : sudo, args, text: (root ? '' : 'sudo ') + manager + ' install -y ' + tool[field] };
  }
  return { manual: 'Install ' + tool.label + (tool.manual ? ': ' + tool.manual : ' with the package manager of this system.') };
}

/** The PATH a new terminal would have, for this process: what an installer just added is then found. */
export async function freshPath({ platform = process.platform, env = process.env, execute = run } = {}) {
  if (platform !== 'win32') { const completed = userPath.completePath(env, { platform }); env.PATH = completed.PATH; return env.PATH; }
  const powershell = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const read = await execute(powershell, ['-NoProfile', '-NonInteractive', '-Command', UTF8_OUTPUT + '[Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")']);
  if (read.code !== 0) return env.PATH;
  const seen = new Set(), merged = [];
  for (const part of [...read.stdout.trim().split(';'), ...String(env.PATH || env.Path || '').split(';')]) { const clean = part.trim(); if (clean && !seen.has(clean.toLowerCase())) { seen.add(clean.toLowerCase()); merged.push(clean); } }
  env.PATH = merged.join(';');
  return env.PATH;
}

/** Put text into the clipboard of this computer, without it showing anywhere. False where there is no clipboard here. */
export function copyToClipboard(text, { platform = process.platform, env = process.env, find = name => findOnPath(name, env), spawnImpl = spawn, exists = startable } = {}) {
  const program = platform === 'win32' ? [path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'clip.exe'), []]
    : platform === 'darwin' ? ['/usr/bin/pbcopy', []]
      : env.WAYLAND_DISPLAY && find('wl-copy') ? [find('wl-copy'), []] : env.DISPLAY && find('xclip') ? [find('xclip'), ['-selection', 'clipboard']] : env.DISPLAY && find('xsel') ? [find('xsel'), ['--clipboard', '--input']] : null;
  if (!program || !exists(program[0])) return Promise.resolve(false);
  return new Promise(resolve => {
    const child = spawnImpl(program[0], program[1], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, shell: false });
    child.once('error', () => resolve(false));
    child.once('close', code => resolve(code === 0));
    child.stdin.on('error', () => {});
    child.stdin.end(text);
  });
}

/** Questions in a terminal: a line for an answer, Enter for what is shown in brackets, hidden typing for a secret. */
export function terminalPrompter({ stdin, stdout, hidden }) {
  const line = question => new Promise(resolve => {
    const reading = readline.createInterface({ input: stdin, output: stdout, terminal: !!stdin.isTTY });
    reading.question(question, answer => { reading.close(); resolve(answer); });
  });
  return {
    interactive: true,
    async choose(question, choices, preferred = 0) {
      stdout.write(question + '\n' + choices.map((choice, index) => '  ' + (index + 1) + '. ' + choice.label + (choice.description ? ' — ' + choice.description : '')).join('\n') + '\n');
      for (;;) {
        const answer = (await line('Choose 1-' + choices.length + ' [' + (preferred + 1) + ']: ')).trim();
        if (!answer) return choices[preferred];
        if (/^\d+$/.test(answer) && Number(answer) >= 1 && Number(answer) <= choices.length) return choices[Number(answer) - 1];
      }
    },
    async text(question, { shown = '', check = () => null, optional = false } = {}) {
      for (;;) {
        const answer = (await line(question + (shown ? ' [' + shown + ']' : '') + ': ')).trim() || shown;
        if (!answer && optional) return '';
        const wrong = answer ? check(answer) : 'An answer is needed here';
        if (!wrong) return answer;
        stdout.write('  ' + wrong + '\n');
      }
    },
    secret: question => hidden(question),
    async confirm(question, preferred = true) {
      for (;;) {
        const answer = (await line(question + (preferred ? ' [Y/n] ' : ' [y/N] '))).trim().toLowerCase();
        if (!answer) return preferred;
        if (['y', 'yes', 's', 'si', 'sì', 'j', 'ja', 'o', 'oui', '是', '好'].includes(answer)) return true;
        if (['n', 'no', 'nein', 'non', '否', '不'].includes(answer)) return false;
      }
    }
  };
}

/** No questions (devmate setup --yes): every answer is what was given on the command line, or what is shown. */
export function scriptedPrompter() {
  const refuse = question => { throw Object.assign(new Error('devmate setup --yes asks nothing, and this needs an answer: ' + question), { code: 'setup_needs_answer' }); };
  return {
    interactive: false,
    choose: async (question, choices, preferred = 0) => choices[preferred],
    text: async (question, { shown = '', optional = false } = {}) => shown || (optional ? '' : refuse(question)),
    secret: async () => '',
    confirm: async (question, preferred = false) => preferred
  };
}

// The options of devmate setup that answer a question of the connection, by the name of the question.
const ANSWERED_BY = { executable: 'executable', target: 'relay', domain: 'domain', 'ssh-port': 'ssh-port', identity: 'identity', 'tunnel-id': 'tunnel-id', host: 'host', url: 'url', user: 'user' };
const same = (one, other) => { const [a, b] = [one, other].map(value => path.resolve(String(value))); return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b; };
const real = value => { try { return fs.realpathSync.native(value); } catch { return path.resolve(value); } };

/**
 * The steps. ask: a prompter (terminalPrompter or scriptedPrompter); say(mark, text) writes one line for the owner.
 * deps are the commands' own code: status(), start(), restart(), call(operation, input, options), connect(args) (devmate
 * connect or relay setup with these arguments), storeSecret(name, value), readConfig(), chrome(), clients(), copy(text),
 * install({ file, args }), freshPath(), and where things are: platform, home, cwd, instanceRoot.
 * Answers { ok, steps } where every step is { step, outcome: done | skipped | failed | left, detail }.
 */
export async function runSetup({ options = {}, ask, say, deps, version }) {
  const { platform = process.platform, home = os.homedir(), cwd = process.cwd(), instanceRoot } = deps;
  const steps = [], note = (step, outcome, detail, mark = { done: 'done', skipped: 'skip', failed: 'FAIL', left: 'info' }[outcome]) => { steps.push({ step, outcome, detail }); say(mark, detail); };
  const willInstall = async (name, why) => {
    const command = installCommand(name, { platform, find: deps.find || findOnPath, ...(deps.root !== undefined ? { root: deps.root } : {}), ...(deps.exists ? { exists: deps.exists } : {}) });
    if (command.manual) { say('info', TOOLS[name].label + ' is needed for ' + why + '. ' + command.manual); return false; }
    // (Without questions only with --install: a program is installed on the owner's word.)
    const yes = options.install === true || (ask.interactive && await ask.confirm(TOOLS[name].label + ' is not on this computer; DevMate uses it for ' + why + '. Install it now with: ' + command.text + '?', true));
    if (!yes) { say('info', 'To install it later: ' + command.text); return false; }
    say('info', 'Running: ' + command.text);
    const done = await deps.install(command);
    if (done.code !== 0) { say('warn', command.text + ' ended with code ' + done.code + (done.said ? ': ' + done.said : '') + '.'); return false; }
    await deps.freshPath();
    return true;
  };

  // 1. What DevMate needs from the computer.
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 24) { note('node', 'failed', 'Node.js ' + process.versions.node + ' is older than DevMate needs (24 or newer). Install the current one from https://nodejs.org' + (platform === 'win32' ? ' (or: winget install --id OpenJS.NodeJS.LTS --exact)' : platform === 'darwin' ? ' (or: brew install node)' : '') + ', then run devmate setup again.'); return { ok: false, steps }; }
  say('ok', 'Node.js ' + process.versions.node);
  const present = name => name === 'pwsh' ? (deps.find || findOnPath)('pwsh') : (() => { try { return deps.resolve ? deps.resolve(name) : resolveTool(name); } catch { return null; } })();
  for (const name of ['git', 'rg', ...(platform === 'win32' ? ['pwsh'] : [])]) {
    const tool = TOOLS[name];
    let found = present(name);
    if (!found && await willInstall(name, tool.why)) found = present(name);
    if (found) say('ok', tool.label + ': ' + found);
    else note(name, 'left', tool.label + ' is not there: ' + (tool.recommended ? 'DevMate works without it, and uses it once it is installed.' : 'what needs it (' + tool.why + ') does not work until it is installed. devmate doctor says so too.'));
  }

  // 2. The runtime.
  let current = await deps.status();
  const olderThanThis = record => !!(version && record?.version && newerVersion(version, record.version));
  if (current.running && olderThanThis(current.record)) note('runtime', 'skipped', 'The runtime runs already (DevMate ' + current.record.version + '); it is started again below with this DevMate ' + version + '.');
  else if (current.running && version && current.record?.version && newerVersion(current.record.version, version)) note('runtime', 'skipped', 'The runtime runs already, DevMate ' + current.record.version + ', newer than this command line (' + version + '). Update this one: devmate update');
  else if (current.running) note('runtime', 'skipped', 'The runtime runs already (port ' + current.record?.port + ').');
  else { const started = await deps.start(); note('runtime', 'done', 'Started the runtime (port ' + started.record?.port + ').'); current = await deps.status(); }

  // 3. A folder for the clients to work in.
  const unsuitable = folder => same(folder, home) || path.parse(path.resolve(folder)).root === path.resolve(folder) || real(folder).startsWith(real(instanceRoot));
  let folder = options.project ? path.resolve(cwd, options.project) : unsuitable(cwd) ? null : cwd;
  if (!folder && ask.interactive) { const answer = await ask.text('Which folder should AI clients work in? (empty: none for now)', { optional: true, check: value => fs.statSync(path.resolve(cwd, value), { throwIfNoEntry: false })?.isDirectory() ? null : 'That is not a folder' }); folder = answer ? path.resolve(cwd, answer) : null; }
  if (!folder) note('project', 'left', 'No folder is shared yet' + (unsuitable(cwd) && !options.project ? ' (this is ' + (same(cwd, home) ? 'your home folder' : 'not a project folder') + ')' : '') + '. Share one with: devmate project add <folder>');
  else {
    const projects = (await deps.call('project.list', {})).items || [], wanted = real(folder);
    const shared = projects.find(item => same(item.root, wanted));
    if (shared) note('project', 'skipped', '"' + shared.name + '" is shared already (' + shared.access + ').');
    else { const made = await deps.call('project.create', { root: wanted, ...(options['read-only'] ? { access: 'read' } : {}) }); note('project', 'done', 'Shared "' + (made.name || path.basename(wanted)) + '" (' + (made.access || (options['read-only'] ? 'read' : 'write')) + '): ' + wanted); }
  }

  // 4. How clients in the cloud reach it.
  // (Chosen before: the settings name a connection, local only among them. Not chosen yet: nothing does.)
  const saved = deps.readConfig().connection, chosen = deps.connectionChosen();
  // storedSecret: a credential was stored just now. The settings may be the same as before, and the connector that runs
  // was given the credential it had when it started: it is started again with the new one.
  let kind = options.connection || null, connected = true, storedSecret = false;
  const savedKind = CONNECTION_CHOICES.find(choice => choice.saved === saved.kind && (saved.kind !== 'ssh' || !!saved.relay === (choice.kind === 'relay')))?.kind || saved.kind;
  if (!kind && (chosen || saved.kind !== 'local')) note('connection', 'skipped', (saved.kind === 'local' ? 'DevMate is for clients on this computer only' : 'Clients in the cloud reach DevMate by ' + (CONNECTION_CHOICES.find(choice => choice.kind === savedKind)?.label || saved.kind)) + ', as set up before (another way: devmate setup --connection <kind>).');
  else {
    if (!kind) kind = (await ask.choose('How should clients in the cloud, such as ChatGPT and Claude.ai, reach DevMate?', CONNECTION_CHOICES, 0)).kind;
    const choice = CONNECTION_CHOICES.find(item => item.kind === kind);
    if (!choice) throw Object.assign(new Error('--connection is one of: ' + CONNECTION_CHOICES.map(item => item.kind).join(', ')), { code: 'invalid_input' });
    // cloudflared: as given, as the saved connection names it (where it is still there), or where its installers put it.
    const exists = deps.exists || startable;
    let cloudflared = options.executable || (['cloudflare-quick', 'cloudflare'].includes(saved.kind) && saved.executable && exists(saved.executable) ? saved.executable : null) || (deps.findCloudflared || findCloudflared)();
    if (['quick', 'cloudflare'].includes(kind) && !cloudflared && await willInstall('cloudflared', TOOLS.cloudflared.why)) cloudflared = (deps.findCloudflared || findCloudflared)();
    // (One that is somewhere else: its place can be said.)
    if (['quick', 'cloudflare'].includes(kind) && !cloudflared && ask.interactive) cloudflared = await ask.text('Where is cloudflared, if it is on this computer? Its absolute path (empty: it is not)', { optional: true, check: value => exists(value) ? null : 'There is no program at that path' }) || null;
    if (['quick', 'cloudflare'].includes(kind) && !cloudflared) { note('connection', 'failed', choice.label + ' needs cloudflared, which is not on this computer. Install it, then run devmate setup again.'); connected = false; }
    else {
      const answers = {};
      for (const question of connectionQuestions(kind, { at: saved, found: { cloudflared, ssh: (deps.find || findOnPath)('ssh') }, exists })) {
        const given = ANSWERED_BY[question.name] && options[ANSWERED_BY[question.name]];
        if (question.secret) { answers[question.name] = ask.interactive ? await ask.secret(question.prompt) : ''; continue; }
        if (given) { const wrong = question.check?.(given); if (wrong) throw Object.assign(new Error('--' + ANSWERED_BY[question.name] + ': ' + wrong), { code: 'invalid_input' }); answers[question.name] = String(given); continue; }
        if (kind === 'quick' && question.name === 'executable' && cloudflared) { answers.executable = cloudflared; continue; }
        try { answers[question.name] = await ask.text(question.prompt, { shown: question.shown, check: question.check, optional: question.optional }); }
        catch (error) { if (error.code === 'setup_needs_answer' && ANSWERED_BY[question.name]) error.message += ' (give it with --' + ANSWERED_BY[question.name] + ')'; throw error; }
      }
      // Sign-in: as given; asked, with what is set now first (Enter keeps it, as in VS Code, also for another way in);
      // without questions and not given, left as it is (devmate connect keeps it where the address stays, and drops it
      // where the address changes).
      const signedIn = deps.readConfig().auth?.mode === 'oauth';
      const auth = !signInPossible(kind) ? undefined : options.auth || (ask.interactive ? (await ask.choose('Who may use this address?' + (signedIn ? ' Sign-in is required now.' : ''),
        [{ label: 'Only me, no sign-in', description: 'Whoever has the address acts as you: keep it private', auth: 'none' }, { label: 'Require sign-in', description: 'Each client authorizes once with a one-time code from DevMate (OAuth)', auth: 'oauth' }], signedIn ? 1 : 0)).auth : undefined);
      const { args, secret } = connectionCommand(kind, answers, { auth });
      try {
        const answer = await deps.connect(args);
        // (What the relay's server said while it was set up: a warning there is the owner's to read.)
        for (const line of answer?.said || []) if (!/^ready: /.test(line)) say('info', 'The server: ' + line);
        if (secret) { await deps.storeSecret(secret[0], secret[1]); storedSecret = true; }
        note('connection', 'done', 'Clients in the cloud reach DevMate by ' + choice.label + (kind === 'relay' ? ' on ' + answers.target : '') + '.');
        const needs = connectionQuestions(kind).find(question => question.secret);
        if (needs && !secret && !(await deps.hasSecret(needs.secret))) say('info', 'It needs its credential, which is not stored yet: devmate secret set ' + needs.secret + ' (then devmate setup again).');
      } catch (error) { note('connection', 'failed', choice.label + ' was not set up: ' + keyless(String(error.message || error))); connected = false; }
    }
  }

  // 5. The runtime with what was saved, and the way in checked end to end.
  let route = null;
  if (connected) {
    current = await deps.status();
    const settings = await deps.call('settings.read', {});
    if (settings.restartRequired || storedSecret || olderThanThis(current.record) || current.health?.filesGone) {
      const restarted = await deps.restart();
      note('restart', 'done', 'Started the runtime again with what was set up' + (restarted?.note ? '. ' + restarted.note : '.'));
    }
    route = await deps.call('connection.status', {});
    // A connector that could not start for want of its credential (stored since with devmate secret set, the settings
    // unchanged) is started again with what is stored now.
    const wantsCredential = () => [route.error?.code, route.startError?.code].includes('missing_credential');
    if (wantsCredential()) {
      await deps.call('connection.restart', {}).catch(() => null);
      route = await deps.call('connection.status', {});
    }
    if (route.kind !== 'local') {
      const deadline = Date.now() + (Number(options.wait) > 0 ? Number(options.wait) * 1000 : 180000);
      say('info', 'Waiting until the way in reaches this computer (up to ' + Math.round((deadline - Date.now()) / 1000) + ' seconds)…');
      for (;;) {
        const address = route.tunnelId || route.publicUrl || route.url;
        if (route.kind === 'openai-tunnel' ? route.phase === 'connected' : address && route.remoteMcpVerified === true) break;
        if (wantsCredential()) break;
        if (Date.now() >= deadline) break;
        if (address && route.kind !== 'openai-tunnel') await deps.call('connection.verify', {}).catch(() => null);
        await new Promise(resolve => setTimeout(resolve, deps.pollMs ?? 3000));
        route = await deps.call('connection.status', {});
      }
      const address = route.tunnelId || route.publicUrl || route.url, works = route.kind === 'openai-tunnel' ? route.phase === 'connected' : route.remoteMcpVerified === true;
      if (works) note('route', 'done', (route.tunnelId ? 'OpenAI\'s tunnel ' + route.tunnelId + ' is connected.' : 'The address ' + keyless(address) + ' reaches this computer, checked end to end.'));
      else note('route', 'failed', 'The way in does not work yet' + ((route.error || route.startError)?.message ? ': ' + keyless((route.error || route.startError).message) : '') + '. devmate doctor says why and what to do; devmate setup again goes on from here.');
      if (address) {
        const copied = await deps.copy(address);
        say(copied ? 'done' : 'info', copied ? 'The ' + (route.tunnelId ? 'tunnel ID' : 'address') + ' is in your clipboard (it is not shown here: whoever has it works on this computer as you). Paste it only into your own client.'
          : 'This computer has no clipboard DevMate can use: devmate mcp-url prints the ' + (route.tunnelId ? 'tunnel ID' : 'address') + '. Paste it only into your own client.');
        for (const line of whereItGoes({ tunnel: !!route.tunnelId, signIn: deps.readConfig().auth?.mode === 'oauth' })) say('next', line);
      }
    }
  }

  // 6. The browser, on the owner's word.
  const registration = await deps.chrome();
  const browser = await registration.status();
  if (browser.supported !== false) {
    if (browser.registered && !browser.stale) note('chrome', 'skipped', 'Chrome and Edge can reach DevMate already (' + browser.browsers.join(', ') + ').');
    else if (options.chrome === true || (ask.interactive && await ask.confirm('Let the DevMate extension in Chrome and Edge reach DevMate (bookmarks, tabs, history, downloads and the page in front)?', true))) {
      const installed = await registration.install();
      note('chrome', 'done', 'Registered DevMate with ' + installed.browsers.join(', ') + '.');
      if (installed.folder) say('next', 'In the browser open chrome://extensions (Edge: edge://extensions), switch on "Developer mode", choose "Load unpacked" and pick ' + installed.folder + '. Leave Developer mode on: the extension loads itself again when DevMate is updated.');
    } else note('chrome', 'left', 'The browser is not registered (later: devmate chrome install).');
  }

  // 7. The coding agents and apps on this computer, on the owner's word.
  const clients = deps.clients(), known = clients.status().clients;
  // Installed: on PATH (as a program, or as the command npm writes for one on Windows), or where it keeps its settings.
  const onPath = name => (deps.find || findOnPath)(name) || (platform === 'win32' && String(deps.env?.PATH ?? process.env.PATH ?? '').split(';').some(folder => folder && fs.existsSync(path.join(folder.replace(/^"|"$/g, ''), name + '.cmd'))));
  const detected = name => name === 'claude-code' ? onPath('claude') || fs.existsSync(path.join(home, '.claude.json'))
    : name === 'codex' ? onPath('codex') || fs.existsSync(path.join(home, '.codex')) : fs.existsSync(path.dirname(known.find(item => item.client === name)?.file || ''));
  const named = String(options.clients || '').split(',').map(word => word.trim()).filter(Boolean);
  const APPS = { 'claude-code': 'Claude Code', codex: 'Codex', 'claude-desktop': 'Claude Desktop' };
  for (const item of known) {
    const app = APPS[item.client];
    if (item.registered && !item.stale) { note('client ' + item.client, 'skipped', 'DevMate is one of ' + app + '\'s MCP servers already.'); continue; }
    if (!detected(item.client) && !named.includes(item.client)) continue;
    const wanted = named.includes('none') ? false : named.length ? named.includes(item.client) || named.includes('detected') : ask.interactive && await ask.confirm(app + ' is on this computer. Make DevMate one of its MCP servers (with a credential of its own)?', true);
    if (!wanted) { note('client ' + item.client, 'left', app + ': not added (later: devmate client add ' + item.client + ').'); continue; }
    try { clients.add(item.client); note('client ' + item.client, 'done', 'Added DevMate to ' + app + ': start a new ' + app + ' session' + (item.client === 'claude-desktop' ? ' (quit it and open it again)' : '') + ' and it is one of its MCP servers, named devmate.'); }
    catch (error) { note('client ' + item.client, 'failed', app + ': ' + error.message); }
  }

  const ok = !steps.some(item => item.outcome === 'failed');
  say(ok ? 'done' : 'warn', ok ? 'DevMate is set up. devmate doctor checks everything at any time; devmate setup again does only what is missing.'
    : 'Not everything is set up: see the FAIL lines above. devmate setup again does only what is still missing.');
  return { ok, steps };
}
