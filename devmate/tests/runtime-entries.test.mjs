import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { currentEntry, launchEntries, noteEntry } from '../runtime/platform/launch-list.mjs';
import { restartPlan, restartRuntime } from '../runtime/launcher.mjs';
import { entriesCheck, findEntries } from '../runtime/platform/entries.mjs';
import { downloadRelease, latestRelease, npmInstallation } from '../runtime/platform/self-update.mjs';
import { main } from '../runtime/cli.mjs';
import { VERSION } from '../runtime/version.mjs';

const output = () => { let text = ''; return { write(value) { text += value; }, get text() { return text; } }; };
function place(t) {
  // (Its real path: where npm installed a copy is said by its real path, and the temporary folder of macOS lies behind a link.)
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-entries-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return root;
}
const copy = (root, name) => { const cli = path.join(root, name, 'runtime', 'cli.mjs'); fs.mkdirSync(path.dirname(cli), { recursive: true }); fs.writeFileSync(cli, ''); return cli; };

test('the list a launcher reads puts the copy that runs first and the others by version, and drops what is gone', t => {
  const root = place(t), instance = path.join(root, 'instance'); fs.mkdirSync(instance);
  const npm = copy(root, 'npm'), older = copy(root, 'editor-4.1.0'), newer = copy(root, 'editor-4.3.0');
  assert.equal(noteEntry(instance, { cli: npm, version: '4.2.0' }), false, 'no list is made where nothing was registered');
  noteEntry(instance, { cli: npm, version: '4.2.0', running: true, always: true });
  noteEntry(instance, { cli: older, version: '4.1.0' }); noteEntry(instance, { cli: newer, version: '4.3.0' });
  assert.deepEqual(launchEntries(instance).map(entry => entry.cli), [npm, newer, older], 'the runtime\'s copy first, then newest first');
  // The copy that runs notes itself again (a registration it writes): it stays first.
  noteEntry(instance, { cli: npm, version: '4.2.0' });
  assert.equal(currentEntry(instance), npm);
  // The runtime starts from another copy: that one first.
  noteEntry(instance, { cli: newer, version: '4.3.0', running: true });
  assert.deepEqual(launchEntries(instance).map(entry => entry.cli), [newer, npm, older]);
  // A copy that is removed (an editor removed the folder of an old version) is passed over, and dropped at the next note.
  fs.rmSync(path.join(root, 'editor-4.3.0'), { recursive: true });
  assert.equal(currentEntry(instance), npm);
  noteEntry(instance, { cli: older, version: '4.1.0' });
  assert.deepEqual(launchEntries(instance).map(entry => entry.cli), [npm, older]);
  assert.equal(noteEntry(instance, { cli: path.join(root, 'nothing', 'cli.mjs'), version: '9.0.0' }), false, 'a copy that is not there is not noted');
});

test('what was registered before there were launchers is moved to them at the next start of the runtime, and the clients\' settings are not touched for it', async t => {
  const root = place(t), instance = path.join(root, 'instance'), home = path.join(root, 'home'); fs.mkdirSync(instance); fs.mkdirSync(home);
  const before = copy(root, 'editor-4.1.0'), now = copy(root, 'npm'), node = process.execPath;
  const { createChromeRegistration } = await import('../runtime/platform/chrome-registration.mjs'), { createClientRegistration, clientFile } = await import('../runtime/platform/client-registration.mjs');
  // The browser's registration as an earlier release wrote it: a host that names its copy of DevMate itself.
  const chrome = path.join(instance, 'chrome'); fs.mkdirSync(chrome, { recursive: true });
  fs.writeFileSync(path.join(chrome, 'devmate-chrome-host'), '#!/bin/sh\nexec \'' + node + '\' \'' + before + '\' \'chrome-host\' \'--instance\' \'' + instance + '\' "$@"\n');
  fs.writeFileSync(path.join(chrome, 'io.github.kukutx.devmate.json'), '{}'); fs.writeFileSync(path.join(chrome, 'registration.json'), JSON.stringify({ node, cli: before }));
  // A client's bridge as an earlier release wrote it: its own launch.json beside it.
  const clients = path.join(instance, 'clients'); fs.mkdirSync(clients);
  fs.writeFileSync(path.join(clients, 'devmate-mcp.mjs'), '// the launcher of an earlier release\n'); fs.writeFileSync(path.join(clients, 'launch.json'), JSON.stringify({ cli: before, instance }));
  const env = { CODEX_HOME: path.join(home, '.codex') }, codex = clientFile('codex', { home, env }); fs.mkdirSync(path.dirname(codex), { recursive: true });
  const table = '[mcp_servers.devmate]\ncommand = ' + JSON.stringify(node) + '\nargs = [' + JSON.stringify(path.join(clients, 'devmate-mcp.mjs')) + ', "--client", "abc"]\n';
  fs.writeFileSync(codex, table);
  // The runtime of the copy installed now starts.
  const browser = createChromeRegistration({ instanceRoot: instance, cli: now, node, platform: 'linux', home, run: async () => { throw new Error('nothing is started'); } });
  assert.equal(browser.refresh().host, true, 'what the browser starts was written anew');
  assert.equal(fs.readFileSync(path.join(chrome, 'devmate-chrome-host'), 'utf8'), '#!/bin/sh\nexec \'' + node + '\' \'' + browser.files.launcher + '\' "$@"\n');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(chrome, 'registration.json'), 'utf8')), { node, launcher: browser.files.launcher });
  createClientRegistration({ instanceRoot: instance, cli: now, node, platform: 'linux', env, home }).refresh();
  assert.match(fs.readFileSync(path.join(clients, 'devmate-mcp.mjs'), 'utf8'), /launch\.json in the instance directory names/); assert.equal(fs.existsSync(path.join(clients, 'launch.json')), false);
  assert.equal(currentEntry(instance), now, 'the copy that runs now is the one both launchers run');
  assert.equal(fs.readFileSync(codex, 'utf8'), table, 'the client\'s settings stay as they were written');
});

test('a runtime run in the command line\'s own process (devmate serve) names the runtime file beside it as what starts it again, and nothing where there is none', { timeout: 60000 }, async t => {
  const root = place(t), { startRuntime } = await import('../runtime/main.mjs');
  const local = () => ({ async start() {}, async stop() {}, status() { return { kind: 'local', status: 'ready' }; } });
  const recorded = async (name, beside) => {
    const program = path.join(root, name, 'runtime', 'cli.mjs'), instance = path.join(root, name, 'instance');
    fs.mkdirSync(path.dirname(program), { recursive: true }); fs.writeFileSync(program, ''); if (beside) fs.writeFileSync(path.join(path.dirname(program), 'main.mjs'), '');
    const runtime = await startRuntime({ instanceRoot: instance, port: 0, connectionFactory: local, programFile: program });
    try { return JSON.parse(fs.readFileSync(path.join(instance, 'runtime.json'), 'utf8')); } finally { await runtime.stop(); }
  };
  const packaged = await recorded('package', true);
  assert.deepEqual([packaged.entry, packaged.node], [path.join(root, 'package', 'runtime', 'main.mjs'), process.execPath]);
  const alone = await recorded('built-in', false);
  assert.deepEqual([alone.entry, alone.node], [undefined, undefined], 'a program that is no runtime is not named');
});

test('a restart from an entry older than the runtime starts the runtime\'s own copy again, and stops nothing where that copy is gone', async t => {
  const root = place(t), entry = path.join(root, 'newer', 'runtime', 'main.mjs'), node = process.execPath;
  fs.mkdirSync(path.dirname(entry), { recursive: true }); fs.writeFileSync(entry, '');
  const newer = { running: true, record: { version: '99.0.0', port: 9300, entry, node } };
  assert.deepEqual(restartPlan(newer, { version: '4.2.0' }), { entryPath: entry, nodePath: node, newer: '99.0.0' });
  assert.deepEqual(restartPlan({ running: true, record: { version: '4.2.0', entry } }, { version: '4.2.0' }), {}, 'the same version: this entry\'s own copy');
  assert.deepEqual(restartPlan({ running: true, record: { version: '4.1.0', entry } }, { version: '4.2.0' }), {}, 'an older runtime: this entry\'s newer copy takes its place');
  assert.deepEqual(restartPlan({ running: false }, { version: '4.2.0' }), {});
  assert.throws(() => restartPlan({ running: true, record: { version: '99.0.0', entry: path.join(root, 'gone', 'main.mjs') } }, { version: '4.2.0' }),
    { code: 'RUNTIME_NEWER', message: /DevMate 99\.0\.0 runs here, newer than this DevMate \(4\.2\.0\), and the folder it was started from is not there any more.*Nothing was stopped\. Update this DevMate first \(the command line: devmate update/ });
  // The launcher's restart, as the hosts use it: stopped, then started from the newer copy, on its port.
  const asked = [];
  const started = await restartRuntime({ instanceRoot: root, version: '4.2.0', probe: async () => ({ alive: false }), stop: async options => { asked.push(['stop', options.again]); },
    start: async options => { asked.push(['start', options.entryPath, options.nodePath, options.port]); return { started: true }; }, clientFactory: () => ({}) }).catch(error => error);
  // (No runtime runs in this instance: the plan is this entry's own copy.)
  assert.deepEqual(asked, [['stop', true], ['start', undefined, undefined, undefined]]); assert.equal(started.started, true);
  // The command line: the same, and said; refused before anything is stopped.
  const run = async current => { const order = [], stderr = output(); let launched;
    const code = await main(['restart', '--instance', root], { stdout: output(), stderr, status: async () => { order.push('look'); return current; }, stop: async () => { order.push('stop'); }, launch: async options => { order.push('start'); launched = options; return { started: true }; } });
    return { code, order, launched, said: stderr.text }; };
  const kept = await run(newer);
  assert.deepEqual([kept.code, kept.order, kept.launched.entryPath, kept.launched.nodePath, kept.launched.port], [0, ['look', 'stop', 'start'], entry, node, 9300]);
  assert.match(kept.said, /DevMate 99\.0\.0 was started again from its own files .*this command line \(.*\) is older\. Update it: devmate update/);
  const refused = await run({ running: true, record: { version: '99.0.0', port: 9300, entry: path.join(root, 'gone', 'main.mjs') } });
  assert.deepEqual([refused.code, refused.order], [1, ['look']]); assert.match(refused.said, /Nothing was stopped/);
  // A stop by an older command line stops it, and says that this one would not start it again.
  const stopped = output();
  assert.equal(await main(['stop', '--instance', root], { stdout: output(), stderr: stopped, status: async () => newer, stop: async () => ({ stopped: true }) }), 0);
  assert.match(stopped.text, /DevMate 99\.0\.0 was stopped by this older command line .*update this one first: devmate update/);
});

test('the doctor finds every way into DevMate on this computer and its version, and says how to bring an older one up', async t => {
  const home = place(t);
  // VS Code lists what it has installed now; the folder of the version before is still there until it restarts.
  const extensions = path.join(home, '.vscode', 'extensions'); fs.mkdirSync(path.join(extensions, 'kukutx.devmate-agent-4.1.0'), { recursive: true });
  fs.writeFileSync(path.join(extensions, 'extensions.json'), JSON.stringify([{ identifier: { id: 'kukutx.devmate-agent' }, version: '4.3.0', relativeLocation: 'kukutx.devmate-agent-4.3.0' }, { identifier: { id: 'other.thing' }, version: '1.0.0' }]));
  // Obsidian knows two vaults; one has the plugin.
  const vault = path.join(home, 'Notes'), other = path.join(home, 'Empty');
  fs.mkdirSync(path.join(vault, '.obsidian', 'plugins', 'devmate'), { recursive: true }); fs.mkdirSync(other);
  fs.writeFileSync(path.join(vault, '.obsidian', 'plugins', 'devmate', 'manifest.json'), JSON.stringify({ id: 'devmate', version: '4.2.0' }));
  fs.mkdirSync(path.join(home, '.config', 'obsidian'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'obsidian', 'obsidian.json'), JSON.stringify({ vaults: { a: { path: vault }, b: { path: other } } }));
  // npm's global packages, as npm root -g names their folder.
  const modules = path.join(home, 'npm-global', 'lib', 'node_modules'); fs.mkdirSync(path.join(modules, 'devmate-agent'), { recursive: true });
  fs.writeFileSync(path.join(modules, 'devmate-agent', 'package.json'), JSON.stringify({ name: 'devmate-agent', version: '4.2.0' }));
  const node = path.join(home, 'node', 'bin', 'node'), npmCli = path.join(home, 'node', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  fs.mkdirSync(path.dirname(npmCli), { recursive: true }); fs.writeFileSync(npmCli, '');
  const run = async (file, args) => { assert.deepEqual([file, args], [node, [npmCli, 'root', '-g']]); return modules; };
  const found = await findEntries({ home, platform: 'linux', env: {}, node, run, browser: { connected: true, extension: '4.1.0', browser: 'Chrome' } });
  assert.deepEqual(found.map(entry => [entry.kind, entry.version]), [['cli', '4.2.0'], ['vscode', '4.3.0'], ['obsidian', '4.2.0'], ['chrome', '4.1.0']]);
  const check = entriesCheck(found, { runtime: '4.2.0' });
  assert.equal(check.status, 'warn');
  assert.match(check.detail, /^The entries of this computer are not all the same version \(the command line \(npm\) 4\.2\.0, VS Code 4\.3\.0, Obsidian \(vault Notes\) 4\.2\.0, the browser extension in Chrome 4\.1\.0; the runtime runs 4\.2\.0\)/);
  assert.match(check.fix, /the command line \(npm\) \(4\.2\.0 to 4\.3\.0\): devmate update/);
  assert.match(check.fix, /Obsidian \(vault Notes\) \(4\.2\.0 to 4\.3\.0\): in Obsidian: Settings, Community plugins, Check for updates/);
  assert.match(check.fix, /the browser extension in Chrome \(4\.1\.0 to 4\.3\.0\): at chrome:\/\/extensions switch on Developer mode/);
  assert.match(check.fix, /the runtime \(4\.2\.0\): start it again from VS Code: "DevMate: Restart DevMate Runtime" in VS Code, once the entries are updated/);
  assert.deepEqual(entriesCheck(found.map(entry => ({ ...entry, version: '4.3.0' })), { runtime: '4.3.0' }).status, 'ok');
  assert.equal(entriesCheck([], { runtime: '4.3.0' }).status, 'info');
});

test('devmate update takes the command line from the latest release only where its hash is the one SHA256SUMS names, and GitHub\'s attestation holds where gh can say', async t => {
  const root = place(t), data = Buffer.from('a release package'), sha = crypto.createHash('sha256').update(data).digest('hex');
  const releaseJson = { tag_name: '99.1.0', html_url: 'https://github.com/Kukutx/Viper/releases/tag/99.1.0', assets: [{ name: 'devmate-cli-99.1.0.tgz', browser_download_url: 'https://example.invalid/cli.tgz' }, { name: 'SHA256SUMS', browser_download_url: 'https://example.invalid/SHA256SUMS' }] };
  let sums = sha + '  devmate-cli-99.1.0.tgz\n' + 'f'.repeat(64) + '  devmate-99.1.0.vsix\n';
  // Viper also lists the releases of its other projects (tagged <folder>/v<version>), drafts and prereleases: none of them is DevMate's.
  const listed = [{ tag_name: 'tradepilot212/v9.0.0', assets: [] }, { tag_name: '99.2.0', draft: true, assets: [] }, { tag_name: '99.3.0', prerelease: true, assets: [] }, { tag_name: '98.9.9', assets: [] }, releaseJson, { tag_name: '99.0.10', assets: [] }];
  const fetchImpl = async url => url.includes('/releases?') ? new Response(JSON.stringify(listed)) : url.endsWith('SHA256SUMS') ? new Response(sums) : new Response(data);
  const release = await latestRelease({ fetchImpl });
  // A first page with only other projects' releases: the next page is asked; a page with nothing ends the search.
  const paged = await latestRelease({ fetchImpl: async url => new Response(JSON.stringify(url.endsWith('&page=1') ? [{ tag_name: 'xuanshu/v1.0.0' }] : url.endsWith('&page=2') ? [releaseJson] : [])) });
  assert.equal(paged.version, '99.1.0');
  await assert.rejects(latestRelease({ fetchImpl: async url => new Response(JSON.stringify(url.endsWith('&page=1') ? [{ tag_name: 'xuanshu/v1.0.0' }] : [])) }), { code: 'update_unreadable' });
  assert.deepEqual(release, { version: '99.1.0', page: releaseJson.html_url, name: 'devmate-cli-99.1.0.tgz', package: 'https://example.invalid/cli.tgz', sums: 'https://example.invalid/SHA256SUMS' });
  // Proven by the hash; gh says GitHub built it.
  const attested = await downloadRelease(release, { directory: path.join(root, 'a'), fetchImpl, gh: '/usr/bin/gh', run: async (file, args) => { assert.deepEqual(args, ['attestation', 'verify', path.join(root, 'a', 'devmate-cli-99.1.0.tgz'), '--repo', 'Kukutx/Viper', '--signer-workflow', 'Kukutx/Viper/.github/workflows/devmate-release.yml', '--source-ref', 'refs/tags/99.1.0']); return { code: 0, stdout: '', stderr: '' }; } });
  assert.deepEqual([attested.sha256, attested.attested, fs.readFileSync(attested.file, 'utf8')], [sha, true, 'a release package']);
  // gh that is not signed in cannot ask: said, the hash is the proof.
  const unsigned = await downloadRelease(release, { directory: path.join(root, 'b'), fetchImpl, gh: '/usr/bin/gh', run: async () => ({ code: 1, stdout: '', stderr: 'To get started with GitHub CLI, please run:  gh auth login' }) });
  assert.equal(unsigned.attested, false); assert.match(unsigned.attestation, /gh is not signed in/);
  // A gh too old to ask which workflow built it: said, the hash is the proof.
  const older = await downloadRelease(release, { directory: path.join(root, 'b2'), fetchImpl, gh: '/usr/bin/gh', run: async () => ({ code: 1, stdout: '', stderr: 'unknown flag: --signer-workflow' }) });
  assert.equal(older.attested, false); assert.match(older.attestation, /too old to check which workflow built a file/);
  // An attestation that does not hold, or a hash that is another: nothing is left to install.
  await assert.rejects(downloadRelease(release, { directory: path.join(root, 'c'), fetchImpl, gh: '/usr/bin/gh', run: async () => ({ code: 1, stdout: '', stderr: 'verification failed: no matching attestation' }) }), { code: 'update_unverified', message: /attestation .* does not hold/ });
  assert.equal(fs.existsSync(path.join(root, 'c', 'devmate-cli-99.1.0.tgz')), false);
  sums = 'e'.repeat(64) + '  devmate-cli-99.1.0.tgz\n';
  await assert.rejects(downloadRelease(release, { directory: path.join(root, 'd'), fetchImpl, gh: null }), { code: 'update_unverified', message: /has the SHA-256 [0-9a-f]{64}, and SHA256SUMS of the release says e{64}: nothing was installed/ });
  assert.equal(fs.existsSync(path.join(root, 'd')), false, 'nothing written');
  // Where npm installed this command line, on each system.
  const windows = path.join(root, 'prefix', 'node_modules', 'devmate-agent', 'runtime', 'cli.mjs'), posix = path.join(root, 'usr', 'lib', 'node_modules', 'devmate-agent', 'runtime', 'cli.mjs');
  for (const file of [windows, posix]) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, ''); }
  // (A global package has its command beside the prefix; a project's own has none there.)
  const local = path.join(root, 'project', 'node_modules', 'devmate-agent', 'runtime', 'cli.mjs'); fs.mkdirSync(path.dirname(local), { recursive: true }); fs.writeFileSync(local, '');
  assert.equal(npmInstallation(windows, 'win32'), null, 'no command of a global package beside it yet');
  fs.writeFileSync(path.join(root, 'prefix', 'devmate.cmd'), ''); fs.mkdirSync(path.join(root, 'usr', 'bin'), { recursive: true }); fs.writeFileSync(path.join(root, 'usr', 'bin', 'devmate'), '');
  assert.equal(npmInstallation(local, 'win32'), null, 'a project\'s own node_modules is no global installation');
  assert.deepEqual(npmInstallation(windows, 'win32'), { prefix: path.join(root, 'prefix'), folder: path.join(root, 'prefix', 'node_modules', 'devmate-agent') });
  assert.deepEqual(npmInstallation(posix, 'linux'), { prefix: path.join(root, 'usr'), folder: path.join(root, 'usr', 'lib', 'node_modules', 'devmate-agent') });
  assert.equal(npmInstallation(copy(root, 'checkout'), 'linux'), null);
});

test('devmate update: up to date is said; another install is not replaced; an update is installed where npm installed this one, and the runtime started again with it', async t => {
  const root = place(t), folder = path.join(root, 'npm', 'node_modules', 'devmate-agent');
  const release = { version: '99.1.0', page: 'https://github.com/Kukutx/Viper/releases/tag/99.1.0', name: 'devmate-cli-99.1.0.tgz', package: 'p', sums: 's' };
  const did = [];
  const updater = (installed, latest = release) => async () => ({
    latestRelease: async () => latest, npmInstallation: () => installed, downloadsDirectory: () => { const directory = path.join(root, 'download-' + did.length); fs.mkdirSync(directory); return directory; },
    downloadRelease: async (given, { directory }) => { did.push(['download', given.version]); fs.writeFileSync(path.join(directory, given.name), ''); return { file: path.join(directory, given.name), sha256: 'abc', attested: true, attestation: 'GitHub confirms it.' }; },
    installPackage: async (file, { prefix }) => { did.push(['install', path.basename(file), prefix]); } });
  const run = async (args, { installed = { prefix: path.join(root, 'npm'), folder }, latest, current = { running: false } } = {}) => {
    const stdout = output(), stderr = output();
    const code = await main(['update', ...args, '--instance', path.join(root, 'instance')], { stdout, stderr, updater: updater(installed, latest), status: async () => current, rerun: async rerunArgs => { did.push(['rerun', ...rerunArgs.slice(0, 1)]); return { code: 0, said: '' }; } });
    return { code, out: stdout.text ? JSON.parse(stdout.text) : null, err: stderr.text };
  };
  assert.deepEqual((await run([], { latest: { ...release, version: VERSION } })).out, { version: VERSION, latest: VERSION, upToDate: true });
  const checked = await run(['--check']);
  assert.deepEqual([checked.code, checked.out.latest, checked.out.next], [0, '99.1.0', ['Install it: devmate update']]); assert.deepEqual(did, [], '--check installs nothing');
  const elsewhere = await run([], { installed: null });
  assert.equal(elsewhere.code, 1); assert.match(elsewhere.out.next[0], /is not a global npm package, so devmate update does not replace it/);
  // The runtime ran from this installation: it is started again by the new command line.
  const updated = await run([], { current: { running: true, record: { version: VERSION, entry: path.join(folder, 'runtime', 'main.mjs') } } });
  assert.equal(updated.code, 0, updated.err);
  assert.deepEqual(did, [['download', '99.1.0'], ['install', 'devmate-cli-99.1.0.tgz', path.join(root, 'npm')], ['rerun', 'restart']]);
  assert.deepEqual([updated.out.updated, updated.out.to, updated.out.restarted, updated.out.attested], [true, '99.1.0', true, true]); assert.match(updated.err, /GitHub confirms it/);
  assert.equal(fs.readdirSync(root).filter(name => name.startsWith('download-')).every(name => !fs.existsSync(path.join(root, name, 'devmate-cli-99.1.0.tgz'))), true, 'the download is not kept');
  // A connected client cannot update the owner's command line.
  const refused = output();
  assert.equal(await main(['update', '--instance', root], { stdout: output(), stderr: refused, env: { DEVMATE_CLIENT_COMMAND: '1' } }), 1);
  assert.match(refused.text, /devmate update is run by the owner in their own terminal/);
});

test('the doctor in a terminal says when a newer DevMate is out, with the command that installs it', async t => {
  const root = place(t), stdout = output();
  const report = { version: VERSION, status: 'ok', checks: [{ id: 'node', status: 'ok', detail: 'Node.js' }] };
  const latest = version => async () => ({ latestRelease: async () => ({ version, page: 'https://github.com/Kukutx/Viper/releases/tag/' + version }), npmInstallation: () => ({ prefix: root }) });
  assert.equal(await main(['doctor', '--instance', root], { stdout, stderr: output(), updateCheck: true, updater: latest('99.2.0'), clientFactory: () => ({ call: async () => report }) }), 0);
  assert.match(stdout.text, /\[info\] update: DevMate 99\.2\.0 is out; this command line is .*\n {7}-> devmate update\n/);
  const same = output();
  await main(['doctor', '--instance', root], { stdout: same, stderr: output(), updateCheck: true, updater: latest(VERSION), clientFactory: () => ({ call: async () => report }) });
  assert.doesNotMatch(same.text, /update:/);
});

test('a newer runtime that is stopping is the one a restart plans for, and a stop ends only the runtime that was looked at', async t => {
  const root = place(t), entry = path.join(root, 'newer', 'runtime', 'main.mjs');
  fs.mkdirSync(path.dirname(entry), { recursive: true }); fs.writeFileSync(entry, '');
  // (Holding the instance, not ready: a stop under way, or one that failed.)
  assert.equal(restartPlan({ running: false, processAlive: true, state: 'stopping', record: { version: '99.0.0', entry } }, { version: '4.2.0' }).entryPath, entry);
  const { stopRuntime } = await import('../runtime/launcher.mjs');
  const record = { pid: 1, port: 9300, instanceId: 'i', generation: 'the-other-one', buildId: 'b', version: '4.2.0' };
  fs.writeFileSync(path.join(root, 'runtime.json'), JSON.stringify(record));
  const probe = async () => ({ alive: true, responsive: true, pid: 1, generation: 'the-other-one' });
  const clientFactory = () => ({ health: async () => ({ status: 'ready', name: 'DevMate', instanceId: 'i', generation: 'the-other-one', pid: 1, buildId: 'b' }), call: async () => { throw new Error('nothing is stopped'); } });
  await assert.rejects(stopRuntime({ instanceRoot: root, probe, clientFactory, again: true, generation: 'the-one-looked-at' }), { code: 'RUNTIME_CHANGED', message: /took this instance over while this one was being restarted; nothing was stopped/ });
});
test('a restart while a runtime is starting waits until it says which it is, plans for that one, and stops nothing where it does not say', async t => {
  const root = place(t), entry = path.join(root, 'newer', 'runtime', 'main.mjs');
  fs.mkdirSync(path.dirname(entry), { recursive: true }); fs.writeFileSync(entry, '');
  const ready = { state: 'ready', running: true, processAlive: true, record: { version: '99.0.0', port: 9300, generation: 'the-newer-one', entry } };
  const looks = () => { const seen = [{ state: 'starting', running: false, processAlive: true }, { state: 'starting', running: false, processAlive: true }, ready]; return async () => seen.length > 1 ? seen.shift() : seen[0]; };
  // The launcher's restart, as the hosts use it.
  const asked = [];
  await restartRuntime({ instanceRoot: root, version: '4.2.0', status: looks(), stop: async options => { asked.push(['stop', options.generation]); }, start: async options => { asked.push(['start', options.entryPath, options.port]); return { started: true }; } });
  assert.deepEqual(asked, [['stop', 'the-newer-one'], ['start', entry, 9300]], 'planned for the runtime that became ready, its stop bound to that one');
  // One that stays starting is not stopped.
  asked.length = 0;
  await assert.rejects(restartRuntime({ instanceRoot: root, version: '4.2.0', timeoutMs: 300, status: async () => ({ state: 'starting', running: false, processAlive: true }), stop: async () => { asked.push('stop'); }, start: async () => { asked.push('start'); } }),
    { code: 'RUNTIME_STARTING', message: /is starting in this instance and has not said yet which one it is; nothing was stopped/ });
  assert.deepEqual(asked, []);
  // The command line: the same.
  const order = [], next = looks();
  let launched, stopped;
  assert.equal(await main(['restart', '--instance', root], { stdout: output(), stderr: output(), status: async () => { order.push('look'); return next(); }, stop: async options => { order.push('stop'); stopped = options; }, launch: async options => { order.push('start'); launched = options; return { started: true }; } }), 0);
  assert.deepEqual([order, stopped.generation, launched.entryPath], [['look', 'look', 'look', 'stop', 'start'], 'the-newer-one', entry]);
});

test('a host that restarts the runtime by itself restarts only the one it saw: of two at once the first does it, and one that changed meanwhile is left', async t => {
  const root = place(t), seen = { state: 'ready', running: true, processAlive: true, record: { version: '4.1.0', port: 9300, generation: 'seen-one' } };
  const asked = [];
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const stop = async options => { asked.push(['stop', options.generation]); await held; }, start = async () => { asked.push('start'); return { started: true }; };
  const first = restartRuntime({ instanceRoot: root, version: '4.2.0', generation: 'seen-one', status: async () => seen, stop, start });
  while (!asked.length) await new Promise(resolve => setImmediate(resolve));
  // A second window that saw the same runtime, while the first restarts it: it stops nothing. (Its stop does not wait
  // for the first one's, so that a second restart shows as one, and does not wait on it.)
  await assert.rejects(restartRuntime({ instanceRoot: root, version: '4.2.0', generation: 'seen-one', status: async () => seen, start,
    stop: async options => { asked.push(['stop', options.generation]); } }), { code: 'RUNTIME_CHANGED', message: /restarted meanwhile; nothing was stopped/ });
  release(); await first;
  assert.deepEqual(asked, [['stop', 'seen-one'], 'start']);
  assert.deepEqual(fs.readdirSync(root).filter(name => name.startsWith('restart-')), [], 'the claim goes with the restart');
  // A window that looks only after it: another runtime is there, and is left as it is.
  asked.length = 0;
  const after = { ...seen, record: { ...seen.record, version: '4.2.0', generation: 'the-new-one' } };
  await assert.rejects(restartRuntime({ instanceRoot: root, version: '4.2.0', generation: 'seen-one', status: async () => after, stop, start }), { code: 'RUNTIME_CHANGED' });
  assert.deepEqual(asked, []);
  // The owner's own restart names no runtime and is done.
  await restartRuntime({ instanceRoot: root, version: '4.2.0', status: async () => after, stop, start });
  assert.deepEqual(asked, [['stop', 'the-new-one'], 'start']);
});

test('a file of an entry that is not JSON counts as not there, and takes nothing else found with it', async t => {
  const home = place(t);
  fs.mkdirSync(path.join(home, '.vscode', 'extensions'), { recursive: true });
  fs.writeFileSync(path.join(home, '.vscode', 'extensions', 'extensions.json'), '[{"identifier":{"id":"kukutx.devmate-agent"},"vers');
  const vault = path.join(home, 'Notes'); fs.mkdirSync(path.join(vault, '.obsidian', 'plugins', 'devmate'), { recursive: true });
  fs.writeFileSync(path.join(vault, '.obsidian', 'plugins', 'devmate', 'manifest.json'), JSON.stringify({ id: 'devmate', version: '4.2.0' }));
  fs.mkdirSync(path.join(home, '.config', 'obsidian'), { recursive: true }); fs.writeFileSync(path.join(home, '.config', 'obsidian', 'obsidian.json'), JSON.stringify({ vaults: { a: { path: vault } } }));
  const found = await findEntries({ home, platform: 'linux', env: {}, node: path.join(home, 'no-node'), run: async () => null });
  assert.deepEqual(found.map(entry => [entry.kind, entry.version]), [['obsidian', '4.2.0']]);
});