import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { copyToClipboard, freshPath, installCommand, runSetup, scriptedPrompter, TOOLS } from '../runtime/setup.mjs';
import { CONNECTION_CHOICES, connectionCommand, connectionQuestions, whereItGoes } from '../runtime/connection-choices.mjs';
import { main } from '../runtime/cli.mjs';
import { acl, accountNames } from '../runtime/platform/instance-acl.mjs';
import { UTF8_OUTPUT } from '../runtime/platform/tools.mjs';

const output = () => { let text = ''; return { write(value) { text += value; }, get text() { return text; } }; };
function place(t) {
  // (Its real path: a folder is shared under that, and the temporary folder of macOS lies behind a link.)
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-setup-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const home = path.join(root, 'home'), instance = path.join(root, 'instance'), project = path.join(root, 'project');
  for (const folder of [home, instance, project]) fs.mkdirSync(folder, { recursive: true });
  return { root, home, instance, project };
}
// A computer as the setup sees it: a runtime that starts, projects, a saved connection, a route that is verified after a
// look or two, a browser registration and the clients' registration, each doing what its command does.
function computer({ home, instance, project }, { tools = { git: '/usr/bin/git', rg: '/usr/bin/rg', pwsh: null, cloudflared: '/usr/bin/cloudflared', claude: '/usr/bin/claude' } } = {}) {
  const state = { running: false, version: '9.9.9', projects: [], connection: { kind: 'local' }, chosen: false, active: { kind: 'local' }, verified: 0, chrome: false, clients: {}, copied: [], did: [] };
  const deps = {
    // (Not root, and no installer anywhere but where find says: whoever runs the tests.)
    platform: 'linux', home, cwd: project, instanceRoot: instance, pollMs: 1, root: false, exists: () => false,
    find: name => tools[name] || null, resolve: name => { if (!tools[name]) throw new Error('missing'); return tools[name]; }, findCloudflared: () => tools.cloudflared,
    status: async () => state.running ? { running: true, record: { version: state.version, port: 9100 } } : { running: false },
    start: async () => { state.did.push('start'); state.running = true; return { started: true, record: { port: 9100 } }; },
    restart: async () => { state.did.push('restart'); state.active = state.connection; return { started: true }; },
    call: async (operation, input) => {
      if (operation === 'project.list') return { items: state.projects };
      if (operation === 'project.create') { state.did.push('share ' + input.root); const made = { name: path.basename(input.root), root: input.root, access: input.access || 'write' }; state.projects.push(made); return made; }
      if (operation === 'settings.read') return { restartRequired: JSON.stringify(state.active) !== JSON.stringify(state.connection) };
      if (operation === 'connection.verify') { state.verified++; return {}; }
      if (operation === 'connection.status') return state.active.kind === 'local' ? { kind: 'local' } : { kind: state.active.kind, publicUrl: 'https://quick-fixture.trycloudflare.com/mcp/' + 'k'.repeat(40), remoteMcpVerified: state.verified >= 2 };
      throw new Error('not expected: ' + operation);
    },
    connect: async args => { state.did.push(args.join(' ')); state.chosen = true; state.connection = { kind: args[1] === 'quick' ? 'cloudflare-quick' : args[1] }; },
    storeSecret: async (name) => { state.did.push('secret ' + name); }, hasSecret: async () => false,
    readConfig: () => ({ connection: state.connection }), connectionChosen: () => state.chosen,
    chrome: async () => ({ status: async () => ({ supported: true, registered: state.chrome, browsers: state.chrome ? ['Chrome'] : [] }), install: async () => { state.chrome = true; state.did.push('chrome'); return { registered: true, browsers: ['Chrome', 'Edge'], folder: path.join(instance, 'chrome', 'extension') }; } }),
    clients: () => ({ status: () => ({ clients: ['claude-code', 'codex', 'claude-desktop'].map(client => ({ client, registered: !!state.clients[client], file: path.join(home, client, 'settings.json') })) }),
      add: client => { state.clients[client] = true; state.did.push('client ' + client); } }),
    copy: async text => { state.copied.push(text); return true; },
    install: async command => { state.did.push('install ' + command.text); return { code: 0 }; }, freshPath: async () => {}
  };
  return { state, deps };
}
const lines = () => { const said = []; return { said, say: (mark, text) => said.push('[' + mark + '] ' + text) }; };

test('devmate setup does the first use in one go, and run again does only what is missing', async t => {
  const where = place(t), { state, deps } = computer(where), first = lines();
  const done = await runSetup({ options: { yes: true, chrome: true, clients: 'detected' }, ask: scriptedPrompter(), say: first.say, deps, version: '9.9.9' });
  assert.equal(done.ok, true, first.said.join('\n'));
  // Started, the folder it is run in shared, a quick tunnel (the default), started again with it, checked end to end.
  assert.deepEqual(state.did, ['start', 'share ' + where.project, 'connect quick --executable /usr/bin/cloudflared', 'restart', 'chrome', 'client claude-code']);
  assert.ok(state.verified >= 2, 'the route was checked until it was verified');
  // The address goes into the clipboard and is never shown: the lines say where it goes, without its key.
  assert.deepEqual(state.copied, ['https://quick-fixture.trycloudflare.com/mcp/' + 'k'.repeat(40)]);
  assert.ok(!first.said.join('\n').includes('k'.repeat(40)), 'the key is not printed'); assert.ok(first.said.some(line => /quick-fixture\.trycloudflare\.com\/mcp\/<key> reaches this computer/.test(line)));
  assert.ok(first.said.some(line => /^\[next\] ChatGPT: open chatgpt\.com\/plugins/.test(line))); assert.ok(first.said.some(line => /^\[next\] Claude\.ai: Settings, Connectors/.test(line)));
  assert.ok(first.said.some(line => line.includes('"Load unpacked" and pick ' + path.join(where.instance, 'chrome', 'extension'))));
  // Again: everything is there, and nothing is done twice. (Codex and Claude Desktop are not on this computer.)
  state.did.length = 0; state.copied.length = 0;
  const again = lines();
  assert.equal((await runSetup({ options: { yes: true, chrome: true, clients: 'detected' }, ask: scriptedPrompter(), say: again.say, deps, version: '9.9.9' })).ok, true);
  assert.deepEqual(state.did, [], again.said.join('\n'));
  for (const words of [/runtime runs already/, /is shared already/, /as set up before/, /can reach DevMate already/, /one of Claude Code's MCP servers already/]) assert.ok(again.said.some(line => words.test(line)), String(words));
});

test('devmate setup without questions leaves alone what it is not told to do, and says how to do it later', async t => {
  const { state, deps } = computer(place(t));
  // Run in the home folder: no project is shared without --project; local only was chosen before and stays.
  deps.cwd = deps.home; state.chosen = true;
  const said = lines();
  const done = await runSetup({ options: { yes: true }, ask: scriptedPrompter(), say: said.say, deps, version: '9.9.9' });
  assert.equal(done.ok, true);
  assert.deepEqual(state.did, ['start'], 'nothing but the start');
  for (const words of [/No folder is shared yet \(this is your home folder\)\. Share one with: devmate project add <folder>/, /for clients on this computer only, as set up before/,
    /The browser is not registered \(later: devmate chrome install\)/, /Claude Code: not added \(later: devmate client add claude-code\)/]) assert.ok(said.said.some(line => words.test(line)), String(words) + '\n' + said.said.join('\n'));
  // What a relay needs and was not given is asked for by its option.
  const relay = computer(place(t));
  await assert.rejects(runSetup({ options: { yes: true, connection: 'relay' }, ask: scriptedPrompter(), say: () => {}, deps: relay.deps, version: '9.9.9' }), /asks nothing, and this needs an answer: The server and its login.*\(give it with --relay\)/);
  // An answer that is wrong is refused before anything is done with it.
  await assert.rejects(runSetup({ options: { yes: true, connection: 'relay', relay: 'not a server' }, ask: scriptedPrompter(), say: () => {}, deps: computer(place(t)).deps, version: '9.9.9' }), /--relay: Enter the login and the server as user@host/);
});

test('what is missing is installed only on the owner\'s word, with the system\'s own installer, and a tunnel without cloudflared is not set up', async t => {
  const tools = { git: null, rg: '/usr/bin/rg', cloudflared: null, 'apt-get': '/usr/bin/apt-get', sudo: '/usr/bin/sudo' };
  const where = place(t), { state, deps } = computer(where, { tools });
  const said = lines();
  // Not allowed (--yes without --install): the command is said, nothing runs, and the quick tunnel cannot be set up.
  const done = await runSetup({ options: { yes: true }, ask: scriptedPrompter(), say: said.say, deps, version: '9.9.9' });
  assert.equal(done.ok, false);
  assert.ok(!state.did.some(step => step.startsWith('install')), state.did.join(', '));
  assert.ok(said.said.includes('[info] To install it later: sudo apt-get install -y git'), said.said.join('\n'));
  assert.ok(said.said.some(line => /^\[FAIL\] Cloudflare quick tunnel needs cloudflared, which is not on this computer/.test(line)));
  // Allowed (--install): run as the system installs it; cloudflared, which no package manager here has, is said where to get.
  state.did.length = 0;
  await runSetup({ options: { yes: true, install: true }, ask: scriptedPrompter(), say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual(state.did.filter(step => step.startsWith('install')), ['install sudo apt-get install -y git']);
  // How each system installs each tool.
  const find = name => ({ winget: 'C:\\winget.exe', brew: '/opt/homebrew/bin/brew' })[name] || null;
  assert.deepEqual(installCommand('cloudflared', { platform: 'win32', find }).args, ['install', '--id', 'Cloudflare.cloudflared', '--exact', '--source', 'winget', '--accept-source-agreements', '--accept-package-agreements']);
  assert.equal(installCommand('pwsh', { platform: 'win32', find }).text, 'winget install --id Microsoft.PowerShell --exact --source winget --accept-source-agreements --accept-package-agreements');
  assert.equal(installCommand('cloudflared', { platform: 'darwin', find }).text, 'brew install cloudflared');
  assert.match(installCommand('cloudflared', { platform: 'linux', find: name => name === 'apt-get' ? '/usr/bin/apt-get' : null }).manual, /pkg\.cloudflare\.com/);
  // (Homebrew where its installer puts it is looked for too: none here, whatever the computer that runs this has.)
  assert.match(installCommand('git', { platform: 'darwin', find: () => null, exists: () => false }).manual, /Homebrew.*https:\/\/brew\.sh.*brew install git/);
  assert.equal(installCommand('git', { platform: 'darwin', find: () => null, exists: file => file === '/opt/homebrew/bin/brew' }).text, 'brew install git');
  assert.match(installCommand('git', { platform: 'win32', find: () => null }).manual, /winget, which installs it, is not on this computer/);
  assert.deepEqual(Object.keys(TOOLS), ['git', 'rg', 'pwsh', 'cloudflared']);
});

test('a credential stored by setup is put to use at once, and so is one stored since with devmate secret set', async t => {
  const where = place(t), { state, deps } = computer(where);
  // OpenAI's tunnel, saved before and running: setup is asked for it again with a new runtime key, typed hidden.
  state.running = true; state.chosen = true; state.connection = state.active = { kind: 'openai-tunnel' };
  const ask = { interactive: true, choose: async (question, choices, preferred = 0) => choices[preferred], text: async (question, { shown }) => question.startsWith('Tunnel ID') ? 'tunnel_abc' : shown || '', secret: async () => 'the-new-key', confirm: async () => false };
  const calls = [], call = deps.call;
  deps.call = async (operation, input) => { calls.push(operation); if (operation === 'connection.status') return { kind: 'openai-tunnel', tunnelId: 'tunnel_abc', phase: 'connected' }; return call(operation, input); };
  deps.connect = async args => { state.did.push(args.join(' ')); };
  await runSetup({ options: { connection: 'openai-tunnel' }, ask, say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual(state.did.filter(step => !step.startsWith('share')), ['connect openai-tunnel --tunnel-id tunnel_abc', 'secret CONTROL_PLANE_API_KEY', 'restart'], 'the settings are the same: the runtime is started again for the key');
  // Stored by hand since (devmate secret set), the connection unchanged: the connector that wanted it is started again.
  state.did.length = 0; calls.length = 0;
  let wanted = true;
  deps.call = async (operation, input) => { calls.push(operation); if (operation === 'connection.restart') { wanted = false; return {}; }
    if (operation === 'connection.status') return wanted ? { kind: 'openai-tunnel', tunnelId: 'tunnel_abc', phase: 'stopped', startError: { code: 'missing_credential', message: 'Missing CONTROL_PLANE_API_KEY' } } : { kind: 'openai-tunnel', tunnelId: 'tunnel_abc', phase: 'connected' };
    return call(operation, input); };
  const said = lines();
  assert.equal((await runSetup({ options: { yes: true }, ask: scriptedPrompter(), say: said.say, deps, version: '9.9.9' })).ok, true, said.said.join('\n'));
  assert.ok(calls.includes('connection.restart')); assert.ok(said.said.some(line => /OpenAI's tunnel tunnel_abc is connected/.test(line)));
});

test('the ways in, what each asks and the command that saves them are one list, for devmate setup and for the editor', () => {
  assert.deepEqual(CONNECTION_CHOICES.map(choice => choice.kind), ['quick', 'relay', 'openai-tunnel', 'cloudflare', 'https', 'ssh', 'local']);
  assert.deepEqual(connectionCommand('relay', { target: 'root@203.0.113.7', domain: 'relay.example.com', 'ssh-port': '2222', identity: '/home/me/.ssh/relay' }).args,
    ['relay', 'setup', 'root@203.0.113.7', '--domain', 'relay.example.com', '--ssh-port', '2222', '--identity', '/home/me/.ssh/relay']);
  assert.deepEqual(connectionCommand('relay', { target: 'root@203.0.113.7', executable: '/opt/openssh/bin/ssh' }).args, ['relay', 'setup', 'root@203.0.113.7', '--executable', '/opt/openssh/bin/ssh']);
  assert.throws(() => connectionCommand('relay', { target: 'root@203.0.113.7', executable: 'ssh.exe' }), /Enter the absolute path of the program/);
  assert.deepEqual(connectionCommand('cloudflare', { host: 'https://devmate.example.com/x', executable: '/usr/bin/cloudflared', token: 'cf' }, { auth: 'oauth' }),
    { args: ['connect', 'cloudflare', '--url', 'https://devmate.example.com/mcp', '--executable', '/usr/bin/cloudflared', '--auth', 'oauth'], secret: ['CLOUDFLARE_TUNNEL_TOKEN', 'cf'] });
  assert.deepEqual(connectionCommand('openai-tunnel', { 'tunnel-id': 'tunnel_abc', executable: '', key: '' }), { args: ['connect', 'openai-tunnel', '--tunnel-id', 'tunnel_abc'], secret: null });
  // An SSH route keeps the port and the key file of its login: they are asked, filled in from what was saved.
  const ssh = { kind: 'ssh', publicUrl: 'https://devmate.example.com/mcp', host: 'server.example.com', user: 'me', executable: '/usr/bin/ssh', sshPort: 2222, identityFile: '/home/me/.ssh/devmate' };
  const asked = Object.fromEntries(connectionQuestions('ssh', { at: ssh }).map(question => [question.name, question.shown]));
  assert.deepEqual(asked, { url: ssh.publicUrl, host: ssh.host, user: ssh.user, executable: ssh.executable, 'ssh-port': '2222', identity: ssh.identityFile });
  assert.deepEqual(connectionCommand('ssh', asked, { auth: 'none' }).args, ['connect', 'ssh', '--url', ssh.publicUrl, '--host', ssh.host, '--user', ssh.user, '--executable', ssh.executable, '--ssh-port', '2222', '--identity', ssh.identityFile, '--auth', 'none']);
  assert.throws(() => connectionCommand('openai-tunnel', { 'tunnel-id': 'abc' }), /The tunnel id begins with tunnel_/);
  assert.throws(() => connectionCommand('quick', { executable: 'cloudflared.exe' }), /Enter the absolute path of the program/);
  // What was saved is what is filled in: the relay's own name, not the server's address.
  const questions = connectionQuestions('relay', { at: { kind: 'ssh', relay: true, user: 'root', host: '203.0.113.7', publicUrl: 'https://relay.example.com/mcp/' + 'k'.repeat(32), sshPort: 2222 } });
  assert.deepEqual(questions.map(question => [question.name, question.shown]), [['target', 'root@203.0.113.7'], ['domain', 'relay.example.com'], ['ssh-port', '2222'], ['identity', ''], ['executable', '']]);
  assert.match(whereItGoes({ tunnel: true })[0], /connection type "Tunnel", paste the tunnel ID/); assert.match(whereItGoes({ tunnel: true })[1], /Claude\.ai cannot use OpenAI's tunnel/);
});

test('the address goes into the clipboard by the system\'s own program and nowhere else; without a clipboard that is said', async () => {
  const given = [];
  const spawnImpl = (file, args, options) => { const child = new EventEmitter(); child.stdin = { on() {}, end: text => { given.push([file, args, text, options.shell]); setImmediate(() => child.emit('close', 0)); } }; return child; };
  const exists = () => true, find = name => name === 'xclip' ? '/usr/bin/xclip' : null;
  assert.equal(await copyToClipboard('https://a/mcp/key', { platform: 'linux', env: { DISPLAY: ':0' }, find, spawnImpl, exists }), true);
  assert.equal(await copyToClipboard('https://b/mcp/key', { platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, find, spawnImpl, exists }), true);
  assert.equal(await copyToClipboard('https://c/mcp/key', { platform: 'darwin', env: {}, find, spawnImpl, exists }), true);
  assert.deepEqual(given, [['/usr/bin/xclip', ['-selection', 'clipboard'], 'https://a/mcp/key', false], ['C:\\Windows\\System32\\clip.exe', [], 'https://b/mcp/key', false], ['/usr/bin/pbcopy', [], 'https://c/mcp/key', false]],
    'the text goes to the program\'s input, not into its arguments, and no shell is started');
  assert.equal(await copyToClipboard('x', { platform: 'linux', env: {}, find, spawnImpl, exists }), false, 'no display, no clipboard');
  assert.equal(given.length, 3);
});

test('devmate setup asks in a terminal, and in a script only with --yes; a connected client cannot run it', async t => {
  const { instance } = place(t);
  const stdout = output(), stderr = output();
  assert.equal(await main(['setup', '--instance', instance], { stdout, stderr, stdin: Object.assign(new EventEmitter(), { isTTY: false }) }), 1);
  assert.match(stderr.text, /devmate setup asks its questions in a terminal\. In a script it is given the answers: devmate setup --yes/);
  const refused = output();
  assert.equal(await main(['setup', '--yes', '--instance', instance], { stdout: output(), stderr: refused, env: { DEVMATE_CLIENT_COMMAND: '1' } }), 1);
  assert.match(refused.text, /devmate setup is run by the owner in their own terminal/);
});

test('with sign-in required the clients are told to sign in with a code, and a cloudflared the saved connection names is used where it is', async t => {
  assert.match(whereItGoes({ signIn: true })[0], /choose OAuth for authentication.*one-time code, which devmate login-code gives you/);
  assert.match(whereItGoes({ signIn: true })[1], /code from devmate login-code/);
  const where = place(t), { state, deps } = computer(where, { tools: { git: '/usr/bin/git', rg: '/usr/bin/rg' } });
  // cloudflared is on no PATH here, and is where the quick tunnel was saved with it before.
  state.connection = { kind: 'cloudflare-quick', executable: '/opt/tools/cloudflared' }; deps.exists = file => file === '/opt/tools/cloudflared';
  await runSetup({ options: { yes: true, connection: 'quick' }, ask: scriptedPrompter(), say: () => {}, deps, version: '9.9.9' });
  assert.ok(state.did.includes('connect quick --executable /opt/tools/cloudflared'), state.did.join(', '));
});
test('a cloudflared the saved connection names and that is gone is not offered again: the one given in its place is what is saved', async t => {
  // What is filled in: a saved path only where it is still there.
  const at = { kind: 'cloudflare', publicUrl: 'https://devmate.example.com/mcp', executable: '/gone/cloudflared' };
  assert.equal(connectionQuestions('cloudflare', { at, found: { cloudflared: '/opt/new/cloudflared' }, exists: () => false })[1].shown, '/opt/new/cloudflared');
  assert.equal(connectionQuestions('cloudflare', { at, found: { cloudflared: '/opt/new/cloudflared' }, exists: () => true })[1].shown, '/gone/cloudflared');
  // devmate setup with questions: the saved one is gone, none is found, its new place is given and saved.
  const where = place(t), { state, deps } = computer(where, { tools: { git: '/usr/bin/git', rg: '/usr/bin/rg' } });
  state.chosen = true; state.connection = at; deps.exists = file => file === '/opt/new/cloudflared';
  const answers = { 'Where is cloudflared': '/opt/new/cloudflared', 'Public hostname': 'devmate.example.com', 'Absolute path of cloudflared': null };
  const ask = { interactive: true, choose: async (question, choices, preferred = 0) => choices[preferred], secret: async () => '', confirm: async () => false,
    text: async (question, { shown, check }) => { const key = Object.keys(answers).find(start => question.startsWith(start)); const answer = key && answers[key] !== null ? answers[key] : shown; assert.equal(check?.(answer) ?? null, null, question + ': ' + answer); return answer; } };
  await runSetup({ options: { connection: 'cloudflare' }, ask, say: () => {}, deps, version: '9.9.9' });
  assert.ok(state.did.some(step => step.startsWith('connect cloudflare --url https://devmate.example.com/mcp --executable /opt/new/cloudflared')), state.did.join(', '));
});
test('a relay is set up with the ssh program given where OpenSSH is not on the PATH, and set up again with the one it was set up with', async t => {
  const where = place(t), { state, deps } = computer(where, { tools: { git: '/usr/bin/git', rg: '/usr/bin/rg' } });
  const relay = { yes: true, connection: 'relay', relay: 'root@203.0.113.7' }, did = () => state.did.filter(step => step.startsWith('relay '));
  await runSetup({ options: { ...relay, executable: '/opt/openssh/bin/ssh' }, ask: scriptedPrompter(), say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual(did(), ['relay setup root@203.0.113.7 --executable /opt/openssh/bin/ssh']);
  // Again without it: the program the relay was set up with, where it is still there; the one on the PATH where it is not.
  const saved = { kind: 'ssh', relay: true, user: 'root', host: '203.0.113.7', publicUrl: 'https://203.0.113.7/mcp/' + 'k'.repeat(32), executable: '/opt/openssh/bin/ssh' };
  state.connection = saved; state.did.length = 0; deps.exists = file => file === '/opt/openssh/bin/ssh';
  await runSetup({ options: relay, ask: scriptedPrompter(), say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual(did(), ['relay setup root@203.0.113.7 --executable /opt/openssh/bin/ssh']);
  state.connection = saved; state.did.length = 0; deps.exists = () => false;
  await runSetup({ options: relay, ask: scriptedPrompter(), say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual(did(), ['relay setup root@203.0.113.7']);
});
test('sign-in that is required now stays so unless setup is told otherwise, and is what Enter keeps where it asks', async t => {
  const where = place(t), { state, deps } = computer(where, { tools: { git: '/usr/bin/git', rg: '/usr/bin/rg' } });
  state.running = true; state.chosen = true; state.connection = state.active = { kind: 'external-https', url: 'https://devmate.example.com/mcp' };
  deps.readConfig = () => ({ connection: state.connection, auth: { mode: 'oauth', issuer: 'https://devmate.example.com' } });
  deps.connect = async args => { state.did.push(args.join(' ')); };
  const https = { connection: 'https', url: 'https://devmate.example.com/mcp' }, did = () => state.did.filter(step => step.startsWith('connect '));
  // Without questions and without --auth: none is passed, and devmate connect keeps the sign-in of an address that stays.
  await runSetup({ options: { yes: true, ...https }, ask: scriptedPrompter(), say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual(did(), ['connect https --url https://devmate.example.com/mcp']);
  state.did.length = 0;
  await runSetup({ options: { yes: true, ...https, auth: 'none' }, ask: scriptedPrompter(), say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual(did(), ['connect https --url https://devmate.example.com/mcp --auth none'], 'as given');
  // With questions: sign-in, as it is now, comes first.
  state.did.length = 0;
  const offered = [], ask = { interactive: true, choose: async (question, choices, preferred = 0) => { offered.push([question, choices[preferred].auth]); return choices[preferred]; },
    text: async (question, { shown }) => shown || '', secret: async () => '', confirm: async () => false };
  await runSetup({ options: { connection: 'https' }, ask, say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual([did(), offered], [['connect https --url https://devmate.example.com/mcp --auth oauth'], [['Who may use this address? Sign-in is required now.', 'oauth']]]);
  // Also for another way in: a Cloudflare tunnel with sign-in, set up again as a proxy of one's own.
  state.did.length = 0; offered.length = 0; state.connection = { kind: 'cloudflare', publicUrl: 'https://devmate.example.com/mcp', executable: '/usr/bin/cloudflared' };
  await runSetup({ options: { connection: 'https', url: 'https://proxy.example.com/mcp' }, ask, say: () => {}, deps, version: '9.9.9' });
  assert.deepEqual([did(), offered], [['connect https --url https://proxy.example.com/mcp --auth oauth'], [['Who may use this address? Sign-in is required now.', 'oauth']]]);
});
test('what PowerShell is asked for names and folders is written in UTF-8', async t => {
  let asked;
  await freshPath({ platform: 'win32', env: {}, execute: async (file, args) => { asked = args.at(-1); return { code: 0, stdout: 'C:\\Users\\Zoë\\bin' }; } });
  assert.ok(asked.startsWith(UTF8_OUTPUT), asked);
  if (process.platform !== 'win32') return;
  const run = t.mock.method(acl, 'run', () => ({ ok: true, said: 'name\n' }));
  accountNames(['S-1-1-0']);
  assert.ok(run.mock.calls[0].arguments[1].at(-1).startsWith(UTF8_OUTPUT));
});
