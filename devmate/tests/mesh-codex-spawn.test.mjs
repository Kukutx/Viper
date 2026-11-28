import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAgentAdapter } from '../runtime/agents/index.mjs';
import { codexLogin } from '../runtime/agents/codex.mjs';
import { answer, fixture } from './mesh-fixture.mjs';

// A Mesh agent as the child process sees it: DevMate's own Codex adapter, the real command line of the target's gate,
// and a stand-in for the Codex program (tests/fixtures/fake-codex.mjs) that writes down what it was started with
// and what it was asked.
const fake = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));
// (On Windows Node adds what it requires of an environment where it is not given: the two system locations are named
// by DevMate, and the account and its domain are given empty.)
const WINDOWS = process.platform === 'win32', EMPTY = WINDOWS ? ['USERNAME', 'USERDOMAIN', 'LOGONSERVER'] : [];
const GIVEN = ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', ...(WINDOWS ? ['SYSTEMDRIVE', 'WINDIR'] : ['HOME']), ...EMPTY, 'DEVMATE_CLIENT_COMMAND'];

async function spawned(t) {
  // What the runtime's own environment holds and a Mesh agent is not to have.
  const saved = { OPENAI_API_KEY: process.env.OPENAI_API_KEY, HTTPS_PROXY: process.env.HTTPS_PROXY, GITHUB_TOKEN: process.env.GITHUB_TOKEN };
  Object.assign(process.env, { OPENAI_API_KEY: 'sk-test-not-for-agents', HTTPS_PROXY: 'http://proxy.invalid:1', GITHUB_TOKEN: 'ghp_notforagents' });
  t.after(() => { for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync.native(process.env.TEMP || process.env.TMPDIR || '/tmp'), 'fake-codex-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const recordFile = path.join(scratch, 'record.jsonl'), scenarioFile = path.join(scratch, 'scenario');
  const config = { providers: { codex: { command: { file: process.execPath, args: [fake, '--record', recordFile, '--scenario-file', scenarioFile] } } } };
  const f = await fixture(t, { adapterFactory: createAgentAdapter, config, login: codexLogin });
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
    assert.deepEqual(Object.keys(env).filter(name => !GIVEN.includes(name.toUpperCase())), [], argv.join(' '));
    assert.deepEqual([env.DEVMATE_CLIENT_COMMAND, ...EMPTY.map(name => env[name])], ['1', ...EMPTY.map(() => '')], argv.join(' '));
  }
  const servers = starts.filter(entry => entry.argv[0] === 'app-server');
  for (const { argv } of servers) for (const setting of ['features.apps=false', 'features.plugins=false']) assert.ok(argv.includes(setting), setting + ' in ' + argv.join(' '));
  const threads = asks.filter(entry => entry.method === 'thread/start');
  for (const { params } of threads) {
    assert.deepEqual([params.sandbox, params.approvalPolicy, params.config?.mcp_servers, params.config?.features], ['workspace-write', 'on-request', undefined, { apps: false, plugins: false }]);
  }
  assert.ok(threads.at(-1).params.cwd.includes('instance-copies'), 'the task runs in a copy: ' + threads.at(-1).params.cwd);
  const turns = asks.filter(entry => entry.method === 'turn/start' && entry.params.input[0].text.includes('Add the line "hello"'));
  assert.deepEqual([turns.length, turns[0].params.input[0].text, notified(task.id)], [1, asked.details.task, ['completed']]);
});

test('a server list that a page of cannot be read, or that has no list, keeps the Mesh session from its first turn', async t => {
  const { box, send, question, settled, records, scenario, notified } = await spawned(t);
  for (const name of ['second-page-error', 'no-data']) {
    scenario(name);
    const task = send(), asked = await question(task.id);
    await answer(box.service, asked.id, 'allow_once');
    await settled(task.id, 'failed');
    assert.deepEqual([box.hub.task(task.id).reason, notified(task.id), box.hub.store.slotsInUse()], ['isolation_unverified', ['failed'], 0], name);
  }
  assert.equal(records().filter(entry => entry.method === 'turn/start' && entry.params.input[0].text.includes('Add the line')).length, 0, 'no turn was sent');
});
