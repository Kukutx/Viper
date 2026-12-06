import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from '../runtime/cli.mjs';
import { runMeshSetup, SETUP_RULE } from '../runtime/mesh/setup.mjs';
import { qrMatrix } from '../runtime/platform/qr.mjs';
import { claudeStandIn, fixture, local, release, signedIn } from './mesh-fixture.mjs';

// devmate mesh setup (docs/MESH.md): the Mesh set up in one go at the owner's terminal. Against a runtime of its own
// with stand-ins for Codex and Claude Code, and a prompter that answers as the test says: nothing here sends anything to
// a model, signs anything in or pairs a real phone.

const git = (args, cwd) => { const done = spawnSync('git', args, { cwd: fs.existsSync(cwd) ? cwd : os.tmpdir(), encoding: 'utf8', windowsHide: true }); return { code: done.status ?? 1, stdout: done.stdout || '', stderr: done.stderr || '' }; };
// A prompter that answers what the test names (by a word of the question), and otherwise what is shown: Enter.
const prompter = answers => {
  const asked = [];
  const answer = question => { asked.push(question); return Object.entries(answers).find(([word]) => question.includes(word))?.[1]; };
  return { asked, interactive: true,
    text: async (question, { shown = '' } = {}) => answer(question) ?? shown,
    confirm: async (question, preferred) => answer(question) ?? preferred };
};

async function setUp(t) {
  const claude = claudeStandIn();
  const f = await fixture(t, { adapterFactory: claude.make });
  f.box.mesh.bridge.claudeStatus = signedIn; f.box.mesh.bridge.claudeInfo = release;
  const said = [], written = [], logins = [];
  const deps = ({ login = async provider => { logins.push(provider); return 0; }, ...more } = {}) => ({ home: f.temp, git,
    call: (operation, input) => f.box.service.call(operation, input, local), status: async () => ({ running: true }), start: async () => assert.fail('it runs'),
    restart: async () => {}, login, relay: () => null, relaySetup: async () => assert.fail('no relay'), showQr: () => assert.fail('no phone'), readCode: async () => assert.fail('no code'),
    write: text => written.push(text), ...more });
  return { ...f, claude, said, written, logins, deps, say: (mark, text) => said.push(mark + ' ' + text) };
}

test('devmate mesh setup on a new sandbox: it is made and shared, both targets registered on it, a credential said once, and no rule without a yes', async t => {
  const f = await setUp(t);
  const sandbox = path.join(f.temp, 'new sandbox');
  // Codex's gate finds no subscription login in the Mesh's CODEX_HOME at first: it is signed in once, and registered.
  let signed = false;
  f.box.mesh.bridge.login = async () => ({ method: signed ? 'chatgpt' : 'none' });
  const ask = prompter({ 'The model codex@pc runs': 'gpt-test', 'another connector': false });
  const done = await runMeshSetup({ options: { sandbox }, ask, say: f.say, deps: f.deps({ login: async provider => { f.logins.push(provider); signed = true; return 0; } }) });
  assert.equal(done.ok, true, f.said.join('\n'));
  // The sandbox: a repository with one commit, shared read and write.
  assert.equal(git(['rev-list', '--count', 'HEAD'], sandbox).stdout.trim(), '1');
  const project = (await f.box.service.call('project.list', {}, local)).items.find(item => item.root === fs.realpathSync.native(sandbox));
  assert.equal(project.access, 'write');
  // Both targets on it, Codex after its one login; Claude Code with the model shown (sonnet).
  assert.deepEqual(f.logins, ['codex']);
  const status = await f.box.service.call('mesh.status', {}, local);
  assert.deepEqual(status.targets.map(target => [target.id, target.enabled, target.projectId, target.model]).sort(), [['claude@pc', true, project.id, 'sonnet'], ['codex@pc', true, project.id, 'gpt-test']]);
  // The connector there was (Muse) may now send to claude@pc as well; no new credential was asked for.
  assert.deepEqual(status.connectors.map(connector => connector.allowedTargets.sort()), [['claude@pc', 'codex@pc']]);
  assert.deepEqual(f.written, []);
  // The rule was asked about last, and Enter is no.
  assert.match(ask.asked.at(-1), /^Let claude@pc run up to 5 sandbox tasks a day from Muse without asking you\?/);
  assert.deepEqual((await f.box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0]?.rules || [], []);
  // codex@pc is never offered one.
  assert.equal(ask.asked.some(question => /codex@pc run up to/.test(question)), false);
});

test('devmate mesh setup run again: what is done is skipped, a new connector\'s credential is said once with the address, and a yes writes the one rule', async t => {
  const f = await setUp(t);
  const ask = prompter({ 'The model codex@pc runs': 'gpt-test', 'another connector': true, 'connector\'s name': 'Second', 'without asking you': true });
  const done = await runMeshSetup({ options: { sandbox: f.root, 'auto-limit': '3' }, ask, say: f.say, deps: f.deps() });
  assert.equal(done.ok, true, f.said.join('\n'));
  assert.ok(f.said.includes('skip codex@pc is registered on the sandbox with gpt-test, and enabled.'), f.said.join('\n'));
  assert.ok(f.said.some(line => line.startsWith('skip The sandbox ')));
  const status = await f.box.service.call('mesh.status', {}, local), second = status.connectors.find(connector => connector.name === 'Second');
  assert.deepEqual(second.allowedTargets.sort(), ['claude@pc', 'codex@pc']);
  // Said once, in one block to copy: the address, and the header with the credential.
  assert.equal(f.written.length, 1);
  assert.match(f.written[0], new RegExp('\\n  ' + status.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\n  Authorization: Bearer dmm_[A-Za-z0-9_-]{43}\\n'));
  const rules = (await f.box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0].rules;
  assert.deepEqual(rules.map(({ allowedToday, ...rule }) => rule), [{ id: SETUP_RULE, connectors: status.connectors.map(connector => connector.id), limit: 3 }]);
  // Without a public address the phone is not offered, and it is said how it is paired later.
  assert.ok(f.said.some(line => /^info A phone opens its page at the public address/.test(line)));
});

test('devmate mesh setup pairs the phone with a QR code and the code typed at the terminal; a relay set up before it carried the phone page is set up again first', async t => {
  const f = await setUp(t);
  const calls = [], shown = [];
  let outdated = true;
  const phoneCalls = async (operation, input) => {
    calls.push(operation);
    if (operation === 'mesh.phone.pair') {
      if (outdated) throw Object.assign(new Error('This relay was set up before it carried the phone page.'), { code: 'relay_outdated' });
      return { url: 'https://relay.example.com/mesh/phone/pair?p=one-time', expiresAt: 'soon' };
    }
    if (operation === 'mesh.phone.confirm') {
      if (input.code !== '482913') throw Object.assign(new Error('That is not the code the phone shows.'), { code: 'wrong_code' });
      return { id: 'mphone-1', name: 'Phone' };
    }
    if (operation === 'mesh.status') return { ...await f.box.service.call(operation, input, local), publicUrl: 'https://relay.example.com/mesh/mcp' };
    if (operation === 'mesh.phone.list') return { items: calls.includes('mesh.phone.confirm') ? [{ id: 'mphone-1', state: 'pending' }] : [] };
    return f.box.service.call(operation, input, local);
  };
  const codes = ['111111', '482913'], relays = [];
  const ask = prompter({ 'The model codex@pc runs': 'gpt-test', 'another connector': false, 'Pair your phone': true, 'Set the relay': true });
  const done = await runMeshSetup({ options: { sandbox: f.root }, ask, say: f.say, deps: f.deps({ call: phoneCalls,
    relay: () => ({ target: 'deploy@relay.example.com', options: { domain: 'relay.example.com' } }),
    relaySetup: async relay => { relays.push(relay.target); outdated = false; }, restart: async () => { calls.push('restart'); },
    showQr: text => shown.push(text), readCode: async () => codes.shift() }) });
  assert.equal(done.ok, true, f.said.join('\n'));
  assert.deepEqual(relays, ['deploy@relay.example.com']);
  assert.deepEqual(calls.filter(call => ['mesh.phone.pair', 'restart', 'mesh.phone.confirm'].includes(call)), ['mesh.phone.pair', 'restart', 'mesh.phone.pair', 'mesh.phone.confirm', 'mesh.phone.confirm']);
  assert.deepEqual(shown, ['https://relay.example.com/mesh/phone/pair?p=one-time']);
  assert.ok(f.said.includes('done Paired Phone. Revoke it with: devmate mesh phone revoke mphone-1'), f.said.join('\n'));
});

test('devmate mesh setup runs only at a terminal of the owner: never through a program, nor with the mark of a connected client', async () => {
  let said = '';
  const stderr = { write: text => { said += text; } }, terminal = { write: () => {}, isTTY: true }, typed = { isTTY: true };
  const clientFactory = () => ({ call: async () => assert.fail('nothing is asked of the runtime') });
  for (const [why, given] of [['its output is not a terminal', { stdout: { write: () => {}, isTTY: false }, stdin: typed, env: {} }],
    ['nothing is typed at a terminal', { stdout: terminal, stdin: { isTTY: false }, env: {} }],
    ['a connected client started it', { stdout: terminal, stdin: typed, env: { DEVMATE_CLIENT_COMMAND: '1' } }],
    ['it carries the mark at all', { stdout: terminal, stdin: typed, env: { DEVMATE_CLIENT_COMMAND: '0' } }]]) {
    said = '';
    assert.equal(await main(['mesh', 'setup'], { ...given, stderr, clientFactory }), 1, why);
    assert.match(said, /run by the owner in their own terminal/, why);
  }
});

test('the QR code of a pairing link is the one the standard makes', () => {
  // (Checked against zxing-cpp 2.x when it was written: it reads this matrix back as the text.)
  const rows = qrMatrix('https://relay.example.com/mesh/phone/pair?p=one-time').map(row => row.map(dark => dark ? '1' : '0').join(''));
  assert.equal(rows.length, 33);
  assert.equal(GOLDEN.length, 33);
  assert.deepEqual(rows, GOLDEN);
});
const GOLDEN = [
  '111111100000010011110001101111111',
  '100000100010011111001010001000001',
  '101110101010010001101110101011101',
  '101110101001001110000011101011101',
  '101110101100010101100001001011101',
  '100000101111000111001010001000001',
  '111111101010101010101010101111111',
  '000000001010100100101100000000000',
  '101111100110110111000011001111100',
  '010101010010000010111001001101101',
  '001100111111100110100010000010110',
  '000000010000001110001100110011100',
  '110010100101000100110010010111001',
  '010010000100001110011101101001011',
  '010100100000110001101110111101010',
  '011111000001101010001110111101100',
  '000101101111000001010010110110001',
  '111101010010010011111111011101101',
  '100101100010011111000110101110110',
  '000111011000011111100110010111100',
  '101011101111111010000001010011000',
  '111011001010010101111001011001001',
  '101011111001011111001100000010010',
  '101100000111010100000101001011100',
  '100111110100110101011011111110010',
  '000000001100111010111000100010111',
  '111111100010100110101111101010110',
  '100000101100100010001111100011111',
  '101110101011011000110010111111011',
  '101110101110101111011111110011111',
  '101110101110111000000101101101100',
  '100000100110100010001111000010100',
  '111111101100101001100010101100010'
];

test('devmate mesh setup at a terminal: the command line asks its questions there, and with everything set up already it only asks', async t => {
  const { PassThrough } = await import('node:stream');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-setup-')), sandbox = path.join(temp, 'sandbox');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  fs.mkdirSync(sandbox);
  for (const args of [['init', '-q'], ['-c', 'user.name=T', '-c', 'user.email=t@test.invalid', 'commit', '-q', '--allow-empty', '-m', 'start']]) assert.equal(git(args, sandbox).code, 0);
  const root = fs.realpathSync.native(sandbox), asked = [];
  const project = { id: 'project-1', root, name: 'sandbox', access: 'write' };
  const gate = { confined: true };
  const answers = { 'mesh.status': { url: 'http://127.0.0.1:8790/mesh/mcp', targets: [{ id: 'codex@pc', enabled: true, projectId: project.id, model: 'gpt-test', gate: {} }, { id: 'claude@pc', enabled: true, projectId: project.id, model: 'sonnet', gate }],
    connectors: [{ id: 'mconn-1', name: 'Muse', allowedTargets: ['codex@pc', 'claude@pc'], revokedAt: null }] }, 'project.list': { items: [project] }, 'mesh.phone.list': { items: [] } };
  const clientFactory = () => ({ call: async operation => { asked.push(operation); if (!answers[operation]) assert.fail('not asked of the runtime: ' + operation); return answers[operation]; } });
  // The terminal: every question is answered with Enter (what is shown).
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  let shown = '';
  const { EventEmitter } = await import('node:events');
  const stdout = Object.assign(new EventEmitter(), { isTTY: true, columns: 120, write: text => { shown += text; if (/(\[[^\]]*\]:? ?|: )$/.test(text)) setImmediate(() => stdin.write('\n')); return true; } });
  const code = await main(['mesh', 'setup', '--sandbox', sandbox, '--instance', path.join(temp, 'instance')], { stdin, stdout, stderr: { write: text => { shown += text; } }, env: {}, clientFactory, status: async () => ({ running: true }) });
  assert.equal(code, 0, shown);
  assert.match(shown, /The model codex@pc runs.*\[gpt-test\]/);
  assert.match(shown, /Let claude@pc run up to 5 sandbox tasks a day from Muse without asking you\?.*\[y\/N\]/);
  assert.match(shown, /\[skip\] codex@pc is registered on the sandbox with gpt-test, and enabled\./);
  assert.match(shown, /\[skip\] Every task is asked about, as before\./);
  assert.equal(asked.includes('mesh.policy.set'), false);
});
