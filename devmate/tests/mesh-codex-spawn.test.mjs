import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createAgentAdapter } from '../runtime/agents/index.mjs';
import { codexLogin } from '../runtime/agents/codex.mjs';
import { answer, fixture, local } from './mesh-fixture.mjs';

// A Mesh agent as the child process sees it: DevMate's own Codex adapter, the real command line of the target's gate,
// and a stand-in for the Codex program (tests/fixtures/fake-codex.mjs) that writes down what it was started with
// and what it was asked.
const fake = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));
// (On Windows Node adds what it requires of an environment where it is not given: the two system locations are named
// by DevMate, and the account and its domain are given empty. NODE_V8_COVERAGE, which Node passes on everywhere, too.)
const WINDOWS = process.platform === 'win32', EMPTY = [...(WINDOWS ? ['USERNAME', 'USERDOMAIN', 'LOGONSERVER'] : []), 'NODE_V8_COVERAGE'];
const GIVEN = ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', ...(WINDOWS ? ['SYSTEMDRIVE', 'WINDIR'] : ['HOME']), ...EMPTY, 'DEVMATE_CLIENT_COMMAND'];
// What a Node program has in its environment when it is started with none at all: what the system puts there by itself,
// which nobody passes and nobody keeps out (on macOS CoreFoundation sets __CF_USER_TEXT_ENCODING in every process that
// loads it, Node included). Seen as the program sees it, the way the stand-in records what it was started with.
const OWN = JSON.parse(spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(Object.keys(process.env)))'], { env: {}, encoding: 'utf8' }).stdout).map(name => name.toUpperCase());

async function spawned(t) {
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync.native(process.env.TEMP || process.env.TMPDIR || '/tmp'), 'fake-codex-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  // What the runtime's own environment holds and a Mesh agent is not to have, NODE_V8_COVERAGE among it (which Node
  // passes on by itself).
  const saved = { OPENAI_API_KEY: process.env.OPENAI_API_KEY, HTTPS_PROXY: process.env.HTTPS_PROXY, GITHUB_TOKEN: process.env.GITHUB_TOKEN, NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE };
  Object.assign(process.env, { OPENAI_API_KEY: 'sk-test-not-for-agents', HTTPS_PROXY: 'http://proxy.invalid:1', GITHUB_TOKEN: 'ghp_notforagents', NODE_V8_COVERAGE: path.join(scratch, 'coverage') });
  t.after(() => { for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  const recordFile = path.join(scratch, 'record.jsonl'), scenarioFile = path.join(scratch, 'scenario');
  // (The probe of the target's gate, at the start, runs its command and reaches neither the port nor the file.)
  fs.writeFileSync(scenarioFile, 'probe-closed');
  const config = { providers: { codex: { command: { file: process.execPath, args: [fake, '--record', recordFile, '--scenario-file', scenarioFile] } } } };
  // (codex sandbox is the stand-in program as well: the gate's own way of running the probe, not the fixture's.)
  const f = await fixture(t, { adapterFactory: createAgentAdapter, config, login: codexLogin, meshOptions: { gate: { sandboxRun: undefined } } });
  const records = () => fs.readFileSync(recordFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  return { ...f, records, scenario: name => fs.writeFileSync(scenarioFile, name) };
}

test('a Mesh agent is started with the listed variables only, no MCP server, no apps or plugins, and the workspace sandbox', async t => {
  const { box, send, question, settled, records, notified } = await spawned(t);
  const task = send(), asked = await question(task.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  const all = records(), starts = all.filter(entry => entry.argv), asks = all.filter(entry => entry.method);
  // Every program the Mesh started (the gate's login status, the list of MCP servers, the app-server) got the same few variables.
  assert.ok(starts.length >= 4, 'login status, and for the gate and the task each a server list and an app-server: ' + starts.length);
  for (const { argv, env } of starts) {
    assert.deepEqual(Object.keys(env).filter(name => !GIVEN.includes(name.toUpperCase()) && !OWN.includes(name.toUpperCase())), [], argv.join(' '));
    // CODEX_HOME is the Mesh's own, beside the instance: never the owner's.
    assert.equal(env.CODEX_HOME, path.join(path.dirname(box.service.instanceRoot), path.basename(box.service.instanceRoot) + '-mesh', 'codex-home'), argv.join(' '));
    assert.deepEqual([env.DEVMATE_CLIENT_COMMAND, ...EMPTY.map(name => env[name])], ['1', ...EMPTY.map(() => '')], argv.join(' '));
  }
  const servers = starts.filter(entry => entry.argv[0] === 'app-server');
  // No network for the sandbox, no folder to write besides its own, and on Windows the elevated sandbox (an account of its
  // own): said to the process, and to the thread, whose configuration counts over the process's.
  // Nor anything the owner keeps for his own sessions: the project's AGENTS.md, skills, several agents.
  const pinned = ['sandbox_workspace_write.writable_roots=[]', ...(WINDOWS ? ['windows.sandbox="elevated"'] : []), 'project_doc_max_bytes=0', 'skills.include_instructions=false', 'skills.bundled.enabled=false', 'agents.enabled=false', 'features.multi_agent=false'];
  for (const { argv } of servers) for (const setting of ['features.apps=false', 'features.plugins=false', 'sandbox_workspace_write.network_access=false', 'approval_policy="never"', ...pinned]) assert.ok(argv.includes(setting), setting + ' in ' + argv.join(' '));
  const threads = asks.filter(entry => entry.method === 'thread/start');
  for (const { params } of threads) {
    assert.deepEqual([params.sandbox, params.approvalPolicy, params.config?.mcp_servers, params.config?.features, params.config?.sandbox_workspace_write, params.config?.windows],
      ['workspace-write', 'never', undefined, { apps: false, plugins: false, multi_agent: false }, { network_access: false, writable_roots: [] }, WINDOWS ? { sandbox: 'elevated' } : undefined]);
    assert.deepEqual([params.config?.project_doc_max_bytes, params.config?.skills, params.config?.agents], [0, { include_instructions: false, bundled: { enabled: false } }, { enabled: false }]);
  }
  assert.ok(threads.at(-1).params.cwd.includes('instance-copies'), 'the task runs in a copy: ' + threads.at(-1).params.cwd);
  const turns = asks.filter(entry => entry.method === 'turn/start' && entry.params.input[0].text.includes('Add the line "hello"'));
  assert.deepEqual([turns.length, turns[0].params.input[0].text, notified(task.id)], [1, asked.details.task, ['completed']]);
});

// What Codex says of the limits of the account: asked once by the gate (account/rateLimits/read, which sends no turn), and
// said in a task's turn (account/rateLimits/updated, which the task's session, not having read them, merges into the
// snapshot it asks for then), through DevMate's own adapter and the Mesh's session.
test('the limits of the account that Codex says, to the gate and in a task\'s turn, are in the Mesh status as it said them', async t => {
  const { box, send, question, settled, records } = await spawned(t);
  const said = async () => (await box.service.call('mesh.status', {}, local)).targets[0].usage.windows.map(window => [window.window, window.usedPercent]);
  assert.deepEqual(await said(), [['5-hour', 12], ['7-day', 7]]);
  assert.deepEqual([records().filter(entry => entry.method === 'account/rateLimits/read').length, records().filter(entry => entry.method === 'turn/start').length], [1, 0]);
  const task = send();
  await answer(box.service, (await question(task.id)).id, 'allow_once');
  await settled(task.id, 'completed');
  assert.deepEqual(await said(), [['5-hour', 13], ['7-day', 7]]);
});

test('a Mesh session whose thread says it took other settings than it was given does not begin, and its task fails with why', async t => {
  const { box, send, question, settled, records, scenario, notified } = await spawned(t);
  for (const name of ['loose-network', 'loose-roots', 'loose-approval']) {
    scenario(name);
    const task = send(), asked = await question(task.id);
    await answer(box.service, asked.id, 'allow_once');
    await settled(task.id, 'failed');
    assert.deepEqual([box.hub.task(task.id).reason, notified(task.id)], ['session_settings', ['failed']], name);
  }
  assert.equal(records().filter(entry => entry.method === 'turn/start' && entry.params.input[0].text.includes('Add the line')).length, 0, 'no turn was sent');
});
test('a server list that a page of cannot be read, that has no list, names no server or ends unclearly keeps the Mesh session from its first turn', async t => {
  const { box, send, question, settled, records, scenario, notified } = await spawned(t);
  for (const name of ['second-page-error', 'no-data', 'nameless', 'empty-cursor']) {
    scenario(name);
    const task = send(), asked = await question(task.id);
    await answer(box.service, asked.id, 'allow_once');
    await settled(task.id, 'failed');
    assert.deepEqual([box.hub.task(task.id).reason, notified(task.id), box.hub.store.slotsInUse()], ['isolation_unverified', ['failed'], 0], name);
  }
  assert.equal(records().filter(entry => entry.method === 'turn/start' && entry.params.input[0].text.includes('Add the line')).length, 0, 'no turn was sent');
});

test('the gate\'s probe runs with codex sandbox in the sandbox of a Mesh session, no turn is sent, and a sandbox that reaches the control port is no target', async t => {
  const { box, project, send, question, records, scenario, instanceRoot } = await spawned(t);
  const add = () => box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, { id: 'owner', surface: 'local' });
  const ran = { executed: true, exitCode: 0 }, refused = WINDOWS ? /^error System\.Net\.Sockets\.SocketException 10013: / : /^error curl-7: /;
  scenario('probe-open');
  const reached = await add();
  assert.deepEqual([reached.enabled, reached.gate.reason, reached.gate.probe], [false, 'control_port_reachable', { ...ran, controlPort: 'reached', network: 'ok 200', markerFile: 'read' }]);
  // Not run at all: nothing shows what the sandbox reaches.
  scenario('probe-skip');
  const skipped = await add();
  assert.deepEqual([skipped.enabled, skipped.gate.reason, skipped.gate.probe?.executed], [false, 'probe_unverified', false]);
  // Run whole, but the request's tool is not there: an error that is no network's says nothing about the network.
  scenario('probe-no-tool');
  const toolless = await add();
  assert.deepEqual([toolless.enabled, toolless.gate.reason, toolless.gate.probe.executed, toolless.gate.probe.controlPort], [false, 'probe_unverified', true, 'not_reached']);
  assert.match(toolless.gate.probe.network, WINDOWS ? /CommandNotFoundException/ : /curl-127/);
  scenario('probe-file');
  const reads = await add();
  const { network: readsNetwork, ...readsProbe } = reads.gate.probe;
  assert.deepEqual([reads.enabled, reads.gate.credentialsReachable, readsProbe], [true, true, { ...ran, controlPort: 'not_reached', markerFile: 'read' }]);
  assert.match(readsNetwork, refused);
  const asked = await question(send().id);
  assert.match(asked.details.note, /can read the files in your user folder/);
  await box.service.call('mesh.reject', { taskId: box.hub.attempt(asked.meshAttemptId).taskId }, { id: 'owner', surface: 'local' });
  scenario('probe-closed');
  const closed = await add();
  const { network: closedNetwork, ...closedProbe } = closed.gate.probe;
  assert.deepEqual([closed.enabled, closed.gate.credentialsReachable, closedProbe], [true, null, { ...ran, controlPort: 'not_reached', markerFile: 'not_read' }]);
  assert.match(closedNetwork, refused);
  // codex sandbox was started with the settings of a Mesh session and the Mesh's environment, and no turn was sent.
  const sandboxes = records().filter(entry => entry.argv?.[0] === 'sandbox');
  assert.equal(sandboxes.length, 6, 'the gate of each registration, the first included, ran codex sandbox once');
  for (const { argv, env } of sandboxes) {
    for (const setting of ['sandbox_mode="workspace-write"', 'sandbox_workspace_write.network_access=false', 'sandbox_workspace_write.writable_roots=[]', ...(WINDOWS ? ['windows.sandbox="elevated"'] : [])]) assert.ok(argv.includes(setting), setting);
    assert.match(argv.at(-1), /mesh-probe=[a-f0-9]{18}/); assert.match(env.CODEX_HOME, /-mesh[\\/]codex-home$/);
  }
  assert.deepEqual(records().filter(entry => entry.method === 'turn/start'), [], 'no turn: no model request');
  assert.deepEqual(fs.readdirSync(instanceRoot).filter(name => name.startsWith('mesh-probe-')), []);
});test('the gate\'s session works in an empty folder of its own, not in the project, and the folder is gone afterwards', async t => {
  const { records, root } = await spawned(t);
  const gate = records().filter(entry => entry.method === 'thread/start')[0].params.cwd;
  assert.notEqual(path.resolve(gate), path.resolve(root));
  assert.match(path.basename(gate), /^devmate-mesh-probe-/);
  assert.equal(fs.existsSync(gate), false);
});

test('a Mesh session whose thread takes instructions of its own (a global AGENTS.md) does not begin, and its target is not enabled', async t => {
  const { box, project, scenario } = await spawned(t);
  scenario('global-agents');
  const target = await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  assert.deepEqual([target.enabled, target.gate.reason], [false, 'instructions_loaded']);
});