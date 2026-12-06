import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { DevMateService } from '../runtime/service.mjs';
import { createMcpServer } from '../runtime/mcp.mjs';
import { main } from '../runtime/cli.mjs';

// The copies of projects that agents worked in, as the owner sees them (devmate copies, devmate doctor) and throws the
// old ones away (devmate copies discard): only at this computer, after a look, the way agents.discard does it.
const owner = Object.freeze({ id: 'owner', surface: 'local' });
const connected = Object.freeze({ id: 'owner' });
const DAY_MS = 86400000;
const git = (cwd, ...args) => {
  const result = spawnSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, 'git ' + args.join(' ') + ': ' + result.stderr);
  return result.stdout;
};
async function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-copies-'));
  const root = path.join(temp, 'project'); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = 1;\n');
  git(root, 'init', '--quiet', '-b', 'main'); git(root, 'add', '.'); git(root, 'commit', '--quiet', '-m', 'first');
  const cwds = [];
  // An agent stand-in that writes one file where it was started (its copy) and is done.
  const adapterFactory = options => ({
    async start() { cwds.push(options.cwd); return { sessionId: 'native-' + cwds.length, model: 'fixture', capabilities: { steer: false, approvals: true, mcp: true } }; },
    async send({ text }) { fs.writeFileSync(path.join(options.cwd, 'note.txt'), text + '\n'); return { status: 'completed', text: 'done', native: {} }; },
    async cancel() { return { requested: true }; }, async close() {}
  });
  const service = new DevMateService({ instanceRoot: path.join(temp, 'instance'), endpoint: 'http://127.0.0.1:1/api/agent', adapterFactory });
  await service.ready;
  t.after(async () => { await service.close(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const project = await service.call('project.create', { root, name: 'Housekeeping' }, owner);
  // An agent with a copy of its own, made daysOld days ago; committed: its branch holds a commit of its own.
  const copy = async ({ daysOld = 0, committed = false } = {}) => {
    const done = await service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: 'Write the note', isolate: true, waitMs: 20000 }, owner);
    assert.equal(done.settled, true);
    const cwd = cwds.at(-1), agent = service.store.get('agent', done.agentId);
    if (committed) { git(cwd, 'add', 'note.txt'); git(cwd, 'commit', '--quiet', '-m', 'the agent\'s own'); }
    if (daysOld) service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.createdAt',?) WHERE id=?").run(new Date(Date.now() - daysOld * DAY_MS - 60000).toISOString(), agent.id);
    return { agentId: agent.id, root: agent.isolated.root, branch: agent.isolated.branch };
  };
  const branches = () => git(root, 'branch', '--list', 'devmate/*', '--format=%(refname:short)').split('\n').filter(Boolean).sort();
  return { service, project, root, temp, copy, branches };
}
// A terminal: what is written to it, and an answer typed at each question, whichever answer it offers first ("n" once
// the answers given ran out, so that a question asked once more than expected ends rather than waits).
function terminal(answers) {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  let shown = '';
  const stdout = Object.assign(new EventEmitter(), { isTTY: true, columns: 120, write: text => { shown += text; if (/\[(y\/N|Y\/n)\] $/.test(text)) setImmediate(() => stdin.write((answers.length ? answers.shift() : 'n') + '\n')); return true; } });
  return { stdin, stdout, shown: () => shown };
}

test('the copies that are kept are listed with their project, age, size and the commits only their branch holds, also by the doctor', async t => {
  const { service, temp, copy } = await fixture(t);
  const old = await copy({ daysOld: 10, committed: true }), young = await copy();
  // A folder named as DevMate names a copy, that no agent's record names.
  const stray = path.join(temp, 'instance-copies', 'copy-0123456789ab'); fs.mkdirSync(stray); fs.writeFileSync(path.join(stray, 'left.txt'), 'x'.repeat(100));
  const listed = await service.call('copies.list', {}, owner);
  assert.equal(listed.total, 3);
  const [first, ...rest] = listed.items;
  // The oldest first: its project, how old, how much room, and the commit only its branch has.
  assert.equal(first.agentId, old.agentId); assert.equal(first.project, 'Housekeeping'); assert.equal(first.state, 'kept'); assert.equal(first.ageDays, 10);
  assert.equal(first.branch, old.branch); assert.equal(first.ownCommits, 1); assert.equal(first.sizeComplete, true); assert.ok(first.sizeBytes > 0);
  assert.match(first.summary, /^"Housekeeping", 10 days old, [\d.]+ (B|KiB|MiB), branch devmate\/copy-[0-9a-f]{12} with 1 commit\(s\) of its own \(the branch stays when the copy is discarded\), agent /);
  assert.equal(first.fix, undefined);
  const youngOne = rest.find(item => item.agentId === young.agentId);
  assert.equal(youngOne.ownCommits, 0); assert.equal(youngOne.ageDays, 0); assert.match(youngOne.summary, /less than a day old, .* with no commit of its own/);
  const strayOne = rest.find(item => item.root === stray);
  assert.equal(strayOne.state, 'unrecorded'); assert.equal(strayOne.agentId, null); assert.equal(strayOne.sizeBytes, 100); assert.equal(strayOne.ownCommits, null);
  assert.match(strayOne.summary, /^No agent's record names it/); assert.match(strayOne.fix, /delete it, then in the project run "git worktree prune"/);
  assert.equal(listed.totalBytes, listed.items.reduce((sum, item) => sum + item.sizeBytes, 0));
  // The preview: only those at least that many days old.
  const preview = await service.call('copies.list', { olderThanDays: 7 }, owner);
  assert.deepEqual(preview.items.map(item => item.agentId), [old.agentId]); assert.equal(preview.olderThanDays, 7);
  // The doctor: one line in all, one line each, and every copy in its JSON.
  const doctor = await service.call('runtime.doctor', {}, owner);
  const summary = doctor.checks.find(check => check.id === 'copies');
  assert.equal(summary.status, 'info');
  assert.match(summary.detail, /^3 copies of projects that agents worked in are kept beside the instance \([\d.]+ (B|KiB|MiB)\), the oldest 10 day\(s\) old/);
  assert.match(summary.fix, /devmate copies discard --older-than <days>/);
  const lines = doctor.checks.filter(check => check.id.startsWith('copies.'));
  assert.deepEqual(lines.map(check => check.id), listed.items.map(item => 'copies.' + path.basename(item.root)));
  assert.equal(lines[0].detail, first.summary);
  assert.equal(doctor.copies.total, 3); assert.deepEqual(doctor.copies.items.map(item => item.root), listed.items.map(item => item.root));
});

test('the doctor says when no copy is kept', async t => {
  const { service } = await fixture(t);
  const doctor = await service.call('runtime.doctor', {}, owner);
  assert.deepEqual(doctor.checks.find(check => check.id === 'copies'), { id: 'copies', status: 'ok', detail: 'No copy of a project that an agent worked in is kept.' });
  assert.equal(doctor.copies.total, 0);
});

test('old copies are thrown away as agents.discard does it; a branch with commits of its own stays, and the answer says so', async t => {
  const { service, root, copy, branches } = await fixture(t);
  const committed = await copy({ daysOld: 10, committed: true }), plain = await copy({ daysOld: 9 }), young = await copy();
  assert.deepEqual(branches(), [committed.branch, plain.branch, young.branch].sort());
  const done = await service.call('copies.discard', { agentIds: [committed.agentId, plain.agentId, young.agentId], olderThanDays: 7 }, owner);
  // The young one is left, with why.
  assert.deepEqual(done.left, [{ agentId: young.agentId, code: 'not_older', message: 'This copy is not 7 days old.' }]);
  const [kept, gone] = done.discarded;
  assert.equal(kept.agentId, committed.agentId); assert.equal(kept.discarded, true); assert.equal(kept.branchKept, true); assert.equal(kept.ownCommits, 1);
  assert.match(kept.note, /^The branch devmate\/copy-[0-9a-f]{12} stays in the project's repository: it holds 1 commit\(s\) that nothing else there has\. .*git branch -D devmate\/copy-/);
  assert.equal(gone.agentId, plain.agentId); assert.equal(gone.branchKept, undefined); assert.equal(gone.note, undefined);
  // Both folders are gone; the branch with its own commit stays, the other one is deleted, the young copy is untouched.
  assert.equal(fs.existsSync(committed.root), false); assert.equal(fs.existsSync(plain.root), false); assert.equal(fs.existsSync(young.root), true);
  assert.deepEqual(branches(), [committed.branch, young.branch].sort());
  assert.match(git(root, 'log', '--format=%s', committed.branch), /the agent's own/);
  assert.equal(service.store.get('agent', committed.agentId).isolated.settled, 'discarded');
  assert.equal(service.store.get('agent', young.agentId).isolated.settled, undefined);
  // Each is said once: it is not an agent's copy any more.
  const again = await service.call('copies.discard', { agentIds: [plain.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual(again.discarded, []); assert.equal(again.left[0].code, 'agent_finished');
  assert.deepEqual((await service.call('copies.list', {}, owner)).items.map(item => item.agentId), [young.agentId]);
});

test('the copies are listed and thrown away only at this computer: never by a connected client, with full access either, nor over MCP', async t => {
  const { service, copy } = await fixture(t);
  const old = await copy({ daysOld: 10 });
  for (const profile of ['guarded', 'full']) {
    service.setAccessProfile(profile);
    await assert.rejects(service.call('copies.list', {}, connected), { code: 'forbidden' }, profile);
    await assert.rejects(service.call('copies.discard', { agentIds: [old.agentId], olderThanDays: 7 }, connected), { code: 'forbidden' }, profile);
    const offered = service.visibleOperations(connected).map(operation => operation.name);
    assert.ok(!offered.includes('copies.list') && !offered.includes('copies.discard'), profile);
    const server = createMcpServer(service, connected), client = new Client({ name: 'housekeeping', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport); await client.connect(clientTransport);
    const names = (await client.listTools()).tools.map(tool => tool.name);
    assert.ok(names.length > 0 && !names.some(name => name.startsWith('copies')), profile);
    const called = await client.callTool({ name: 'copies_discard', arguments: { agentIds: [old.agentId], olderThanDays: 7 } }).catch(error => ({ isError: true, error }));
    assert.equal(called.isError, true, profile);
    await client.close(); await server.close();
  }
  assert.equal(fs.existsSync(old.root), true);
  assert.equal(service.store.get('agent', old.agentId).isolated.settled, undefined);
  // The owner at this computer is offered them.
  const own = service.visibleOperations(owner).map(operation => operation.name);
  assert.ok(own.includes('copies.list') && own.includes('copies.discard'));
});

test('devmate copies discard shows what goes and throws it away only on a yes typed in the terminal; an empty answer keeps everything', { timeout: 120000 }, async t => {
  const { service, temp, copy, branches } = await fixture(t);
  const old = await copy({ daysOld: 10, committed: true }), young = await copy();
  const asked = [];
  const clientFactory = () => ({ call: async (operation, input) => { asked.push(operation); return service.call(operation, input, owner); } });
  const instance = path.join(temp, 'instance');
  let said = '';
  const stderr = { write: text => { said += text; } };
  // Run by a program (no terminal), or with the mark of a connected client: refused before anything is asked.
  assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', instance], { stdin: { isTTY: false }, stdout: { write: () => {}, isTTY: false }, stderr, env: {}, clientFactory }), 1);
  assert.match(said, /asks before it throws anything away, in your own terminal/);
  said = '';
  const typed = terminal([]);
  assert.equal(await main(['copies', '--instance', instance], { stdin: typed.stdin, stdout: typed.stdout, stderr, env: { DEVMATE_CLIENT_COMMAND: '1' }, clientFactory }), 1);
  assert.match(said, /devmate copies is run by the owner in their own terminal, not through a connected client/);
  assert.deepEqual(asked, []);
  // Without a number of days, discard throws nothing away.
  said = '';
  assert.equal(await main(['copies', 'discard', '--instance', instance], { stdin: typed.stdin, stdout: typed.stdout, stderr, env: {}, clientFactory }), 1);
  assert.match(said, /Say how old the copies to throw away are/); assert.deepEqual(asked, []);
  // The preview, without discard: it lists and says how to go on.
  let shown = '';
  assert.equal(await main(['copies', '--older-than', '7', '--instance', instance], { stdout: { write: text => { shown += text; }, isTTY: false }, stderr, env: {}, clientFactory }), 0, said);
  assert.match(shown, /^1 copy of projects that agents worked in is at least 7 day\(s\) old:\n {2}copy-[0-9a-f]{12}: "Housekeeping", 10 days old, /);
  assert.match(shown, /To throw it away \(you are asked first\): devmate copies discard --older-than 7\n$/);
  assert.deepEqual(asked, ['copies.list']);
  // Enter alone: nothing is thrown away, and nothing is asked of the runtime but the list.
  asked.length = 0;
  const declined = terminal(['']);
  assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', instance], { stdin: declined.stdin, stdout: declined.stdout, stderr, env: {}, clientFactory }), 0, said);
  assert.match(declined.shown(), /Throw away this copy and what was not committed in it\? This cannot be undone\. A branch with commits of its own stays\. \[y\/N\] /);
  assert.match(declined.shown(), /Nothing was thrown away\.\n$/);
  assert.deepEqual(asked, ['copies.list']); assert.equal(fs.existsSync(old.root), true);
  // Yes: the old copy goes, its branch with a commit of its own stays and is named; the young one stays.
  asked.length = 0;
  const agreed = terminal(['y']);
  assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', instance], { stdin: agreed.stdin, stdout: agreed.stdout, stderr, env: {}, clientFactory }), 0, said);
  assert.deepEqual(asked, ['copies.list', 'copies.discard']);
  assert.match(agreed.shown(), new RegExp('Thrown away: the copy of ' + old.agentId + '\\. The branch ' + old.branch.replace('/', '\\/') + ' stays in the project\'s repository'));
  assert.equal(fs.existsSync(old.root), false); assert.equal(fs.existsSync(young.root), true);
  assert.deepEqual(branches(), [old.branch, young.branch].sort());
});
