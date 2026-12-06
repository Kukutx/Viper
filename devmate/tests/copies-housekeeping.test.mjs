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
import { processIdentity } from '../runtime/platform/owned-process.mjs';
import { AgentCoordinator } from '../runtime/coordination.mjs';
import { MeshBridge } from '../runtime/mesh/bridge.mjs';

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
// Whether a branch is there in a repository.
const hasBranch = (cwd, branch) => spawnSync('git', ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch], { cwd, windowsHide: true }).status === 0;
const ago = days => new Date(Date.now() - days * DAY_MS - 60000);
// A commit of what is staged, made at that time.
function commitAt(cwd, message, at) {
  const dated = spawnSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', message],
    { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_AUTHOR_DATE: at.toISOString(), GIT_COMMITTER_DATE: at.toISOString() } });
  assert.equal(dated.status, 0, dated.stderr);
}
// Every file and folder in a folder (the folder itself included) as last changed at that time.
function touch(folder, at) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) touch(full, at); else fs.utimesSync(full, at, at);
  }
  fs.utimesSync(folder, at, at);
}
// prepare({ temp, root }): what the project's repository holds besides its first commit, before any copy is made.
// during(cwd): what the agent does besides in each of its turns, where it was started.
async function fixture(t, { startGate = null, prepare = null, during = null } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-copies-'));
  const root = path.join(temp, 'project'); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = 1;\n');
  git(root, 'init', '--quiet', '-b', 'main'); git(root, 'add', '.'); git(root, 'commit', '--quiet', '-m', 'first');
  prepare?.({ temp, root });
  const cwds = [];
  // An agent stand-in that writes one file where it was started (its copy) when it is asked to, and is done.
  const adapterFactory = options => ({
    async start() { cwds.push(options.cwd); if (startGate) await startGate.promise; return { sessionId: 'native-' + cwds.length, model: 'fixture', capabilities: { steer: false, approvals: true, mcp: true } }; },
    async send({ text }) { if (text.startsWith('Write')) fs.writeFileSync(path.join(options.cwd, 'note.txt'), text + '\n'); during?.(options.cwd); return { status: 'completed', text: 'done', native: {} }; },
    async cancel() { return { requested: true }; }, async close() {}
  });
  const service = new DevMateService({ instanceRoot: path.join(temp, 'instance'), endpoint: 'http://127.0.0.1:1/api/agent', adapterFactory });
  await service.ready;
  t.after(async () => { await service.close(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const project = await service.call('project.create', { root, name: 'Housekeeping' }, owner);
  // When the agent last had a turn going, as the jobs of its turns say it.
  const turnAt = (agentId, at) => service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.createdAt',?,'$.updatedAt',?,'$.finishedAt',?) WHERE kind='job' AND json_extract(data,'$.agentId')=?")
    .run(at.toISOString(), at.toISOString(), at.toISOString(), agentId);
  // An agent with a copy of its own. work: what its agent left there (note: a file it wrote, not committed; committed:
  // that file, committed on the copy's branch; none: nothing). daysOld: everything of it made and done that many days
  // ago (its record, its turns, its files and folders, its commit). delegated: what agents.delegate answered.
  const copy = async ({ work = 'note', daysOld = 0 } = {}) => {
    const done = await service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: work === 'none' ? 'Look only' : 'Write the note', isolate: true, waitMs: 20000 }, owner);
    assert.equal(done.settled, true);
    const cwd = cwds.at(-1), agent = service.store.get('agent', done.agentId), at = ago(daysOld);
    if (work === 'committed') { git(cwd, 'add', 'note.txt'); commitAt(cwd, 'the agent\'s own', at); }
    if (daysOld) {
      service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.createdAt',?) WHERE id=?").run(at.toISOString(), agent.id);
      turnAt(agent.id, at); touch(cwd, at);
    }
    return { agentId: agent.id, root: agent.isolated.root, branch: agent.isolated.branch, cwd, at, delegated: done };
  };
  const branches = () => git(root, 'branch', '--list', 'devmate/*', '--format=%(refname:short)').split('\n').filter(Boolean).sort();
  return { service, project, root, temp, copy, branches, turnAt };
}
// A terminal: what is written to it, and an answer typed at each question, whichever answer it offers first ("n" once
// the answers given ran out, so that a question asked once more than expected ends rather than waits).
function terminal(answers) {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  let shown = '';
  const stdout = Object.assign(new EventEmitter(), { isTTY: true, columns: 120, write: text => { shown += text; if (/\[(y\/N|Y\/n)\] $/.test(text)) setImmediate(() => stdin.write((answers.length ? answers.shift() : 'n') + '\n')); return true; } });
  return { stdin, stdout, shown: () => shown };
}

test('the copies that are kept are listed with their project, when they were last used, size, the work not in the project and the commits only their branch holds, also by the doctor', async t => {
  const { service, temp, copy } = await fixture(t);
  const old = await copy({ work: 'committed', daysOld: 10 }), young = await copy();
  // A folder named as DevMate names a copy, that no agent's record names.
  const stray = path.join(temp, 'instance-copies', 'copy-0123456789ab'); fs.mkdirSync(stray); fs.writeFileSync(path.join(stray, 'left.txt'), 'x'.repeat(100));
  const listed = await service.call('copies.list', {}, owner);
  assert.equal(listed.total, 3);
  const [first, ...rest] = listed.items;
  // The least recently used first: its project, when, how much room, its work, and the commit only its branch has.
  assert.equal(first.agentId, old.agentId); assert.equal(first.project, 'Housekeeping'); assert.equal(first.state, 'kept'); assert.equal(first.ageDays, 10);
  assert.equal(first.branch, old.branch); assert.equal(first.ownCommits, 1); assert.equal(first.sizeComplete, true); assert.ok(first.sizeBytes > 0);
  assert.deepEqual([first.unappliedFiles, first.uncommittedFiles], [1, 0]);
  assert.match(first.summary, /^"Housekeeping", last used 10 days ago, [\d.]+ (B|KiB|MiB), 1 file\(s\) changed and not applied, all of them committed, branch devmate\/copy-[0-9a-f]{12} with 1 commit\(s\) of its own \(the branch stays when the copy is discarded\), agent /);
  assert.equal(first.fix, undefined); assert.equal(first.left, undefined);
  // A copy with work that is neither committed nor applied says so, and that the throwing away of old ones leaves it.
  const youngOne = rest.find(item => item.agentId === young.agentId);
  assert.equal(youngOne.ownCommits, 0); assert.equal(youngOne.ageDays, 0); assert.deepEqual([youngOne.unappliedFiles, youngOne.uncommittedFiles], [1, 1]);
  assert.match(youngOne.summary, /last used less than a day ago, .*, 1 file\(s\) changed and not applied, 1 of them not committed, branch .* with no commit of its own/);
  assert.equal(youngOne.left.code, 'uncommitted_work');
  const strayOne = rest.find(item => item.root === stray);
  assert.equal(strayOne.state, 'unrecorded'); assert.equal(strayOne.agentId, null); assert.equal(strayOne.sizeBytes, 100); assert.equal(strayOne.ownCommits, null);
  assert.match(strayOne.summary, /^No agent's record names it/); assert.match(strayOne.fix, /delete it, then in the project run "git worktree prune"/);
  assert.equal(listed.totalBytes, listed.items.reduce((sum, item) => sum + item.sizeBytes, 0));
  // The preview: only those last used at least that many days ago.
  const preview = await service.call('copies.list', { olderThanDays: 7 }, owner);
  assert.deepEqual(preview.items.map(item => item.agentId), [old.agentId]); assert.equal(preview.olderThanDays, 7);
  // The doctor: one line in all, one line each, and every copy in its JSON.
  const doctor = await service.call('runtime.doctor', {}, owner);
  const summary = doctor.checks.find(check => check.id === 'copies');
  assert.equal(summary.status, 'info');
  assert.match(summary.detail, /^3 copies of projects that agents worked in are kept beside the instance \([\d.]+ (B|KiB|MiB)\), the least recently used 10 day\(s\) ago/);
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

test('a copy is as old as its last use: a turn of its agent, or anything changed in its folder, makes a copy made long ago recent again', async t => {
  const { service, copy, turnAt } = await fixture(t);
  const reused = await copy({ work: 'none', daysOld: 10 }), touched = await copy({ work: 'none', daysOld: 10 }), idle = await copy({ work: 'none', daysOld: 10 });
  // Its agent had a turn yesterday; somebody changed a file of the other one yesterday (its content is the same).
  turnAt(reused.agentId, ago(1));
  fs.utimesSync(path.join(touched.cwd, 'src', 'a.js'), ago(1), ago(1));
  const all = await service.call('copies.list', {}, owner);
  const of = id => all.items.find(item => item.agentId === id);
  assert.deepEqual([of(reused.agentId).ageDays, of(touched.agentId).ageDays, of(idle.agentId).ageDays], [1, 1, 10]);
  assert.match(of(reused.agentId).summary, /last used 1 day ago \(made 10 days ago\)/);
  assert.deepEqual([of(idle.agentId).unappliedFiles, of(idle.agentId).uncommittedFiles], [0, 0]); assert.match(of(idle.agentId).summary, /no change that is not applied/);
  // The preview and the throwing away go by the same rule.
  assert.deepEqual((await service.call('copies.list', { olderThanDays: 7 }, owner)).items.map(item => item.agentId), [idle.agentId]);
  const done = await service.call('copies.discard', { agentIds: [reused.agentId, touched.agentId, idle.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual(done.left.map(item => [item.agentId, item.code]), [[reused.agentId, 'not_older'], [touched.agentId, 'not_older']]);
  assert.match(done.left[0].message, /^It was last used 1 day ago, less than 7 day\(s\) ago\.$/);
  assert.deepEqual(done.discarded.map(item => item.agentId), [idle.agentId]);
  assert.deepEqual([fs.existsSync(reused.root), fs.existsSync(touched.root), fs.existsSync(idle.root)], [true, true, false]);
});

test('old copies are thrown away as agents.discard does it, never one with work neither committed nor applied; a branch with commits of its own stays, and the answer says so', async t => {
  const { service, root, copy, branches } = await fixture(t);
  const committed = await copy({ work: 'committed', daysOld: 10 }), noted = await copy({ work: 'note', daysOld: 9 }), plain = await copy({ work: 'none', daysOld: 9 }), young = await copy({ work: 'none' });
  assert.deepEqual(branches(), [committed.branch, noted.branch, plain.branch, young.branch].sort());
  // The preview says which one stays, and why.
  const preview = await service.call('copies.list', { olderThanDays: 7 }, owner);
  const notedOne = preview.items.find(item => item.agentId === noted.agentId);
  assert.equal(notedOne.left.code, 'uncommitted_work');
  assert.match(notedOne.left.message, new RegExp('^It holds 1 changed file\\(s\\) that are neither committed nor applied, which would be lost with it\\. Its work: devmate agents\\.proposal .*devmate agents\\.discard --json \'\\{"agentId":"' + noted.agentId + '"\\}\'\\.$'));
  assert.deepEqual(preview.items.filter(item => !item.left).map(item => item.agentId).sort(), [committed.agentId, plain.agentId].sort());
  // Asked for all of them, it leaves the same ones: checked again, as the list checked them.
  const done = await service.call('copies.discard', { agentIds: [committed.agentId, noted.agentId, plain.agentId, young.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual(done.left.map(item => [item.agentId, item.code]), [[noted.agentId, 'uncommitted_work'], [young.agentId, 'not_older']]);
  const [kept, gone] = done.discarded;
  assert.equal(kept.agentId, committed.agentId); assert.equal(kept.discarded, true); assert.equal(kept.branchKept, true); assert.equal(kept.ownCommits, 1);
  assert.match(kept.note, /^The branch devmate\/copy-[0-9a-f]{12} stays in the project's repository: it holds 1 commit\(s\) that nothing else there has\. .*git branch -D devmate\/copy-/);
  assert.equal(gone.agentId, plain.agentId); assert.equal(gone.branchKept, undefined); assert.equal(gone.note, undefined);
  // Two folders are gone; the one with work and the young one are untouched, the work still there.
  assert.deepEqual([committed, noted, plain, young].map(item => fs.existsSync(item.root)), [false, true, false, true]);
  assert.equal(fs.readFileSync(path.join(noted.cwd, 'note.txt'), 'utf8').trim(), 'Write the note');
  assert.deepEqual(branches(), [committed.branch, noted.branch, young.branch].sort());
  assert.match(git(root, 'log', '--format=%s', committed.branch), /the agent's own/);
  assert.equal(service.store.get('agent', committed.agentId).isolated.settled, 'discarded');
  assert.equal(service.store.get('agent', noted.agentId).isolated.settled, undefined);
  // That one is still the owner's to throw away on its own.
  await service.call('agents.discard', { agentId: noted.agentId }, owner);
  assert.equal(fs.existsSync(noted.root), false);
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
  const old = await copy({ work: 'committed', daysOld: 10 }), worked = await copy({ daysOld: 10 }), young = await copy();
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
  // The preview, without discard: it lists, says which one stays and why, and how to go on.
  let shown = '';
  assert.equal(await main(['copies', '--older-than', '7', '--instance', instance], { stdout: { write: text => { shown += text; }, isTTY: false }, stderr, env: {}, clientFactory }), 0, said);
  assert.match(shown, /^2 copies of projects that agents worked in are last used at least 7 day\(s\) ago:\n {2}copy-[0-9a-f]{12}: "Housekeeping", last used 10 days ago, /);
  assert.match(shown, /1 of them not committed, .*\n {7}-> Not thrown away by devmate copies discard: It holds 1 changed file\(s\) that are neither committed nor applied, which would be lost with it\. /);
  assert.match(shown, /To throw it away \(you are asked first\): devmate copies discard --older-than 7\n$/);
  assert.deepEqual(asked, ['copies.list']);
  // Enter alone: nothing is thrown away, and nothing is asked of the runtime but the list.
  asked.length = 0;
  const declined = terminal(['']);
  assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', instance], { stdin: declined.stdin, stdout: declined.stdout, stderr, env: {}, clientFactory }), 0, said);
  assert.match(declined.shown(), new RegExp('Throw away this copy \\(' + path.basename(old.root) + '\\), with everything in its folder that is ignored, such as installed dependencies\\? This cannot be undone\\. A branch with commits of its own stays\\. \\[y\\/N\\] '));
  assert.match(declined.shown(), /Nothing was thrown away\.\n$/);
  assert.deepEqual(asked, ['copies.list']); assert.equal(fs.existsSync(old.root), true);
  // Yes: the old copy goes, its branch with a commit of its own stays and is named; the one with work and the young one stay.
  asked.length = 0;
  const agreed = terminal(['y']);
  assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', instance], { stdin: agreed.stdin, stdout: agreed.stdout, stderr, env: {}, clientFactory }), 0, said);
  assert.deepEqual(asked, ['copies.list', 'copies.discard']);
  assert.match(agreed.shown(), new RegExp('Thrown away: the copy of ' + old.agentId + '\\. The branch ' + old.branch.replace('/', '\\/') + ' stays in the project\'s repository'));
  assert.deepEqual([old, worked, young].map(item => fs.existsSync(item.root)), [false, true, true]);
  assert.deepEqual(branches(), [old.branch, worked.branch, young.branch].sort());
});

test('devmate copies discard throws away more copies than copies.discard takes in one call, a few a call, and says what each call left', { timeout: 120000 }, async t => {
  const { service, temp } = await fixture(t);
  const ids = Array.from({ length: 205 }, (_, index) => 'agent-' + String(index).padStart(3, '0'));
  // What copies.discard takes in one call: 200 at most.
  await assert.rejects(service.call('copies.discard', { agentIds: ids.slice(0, 201), olderThanDays: 7 }, owner), { code: 'invalid_input' });
  assert.equal((await service.call('copies.discard', { agentIds: ids.slice(0, 200), olderThanDays: 7 }, owner)).left.length, 200);
  // A runtime that lists 205 copies that can go, takes at most 200 a call as copies.discard does, and leaves one of the
  // first call's (its agent went back to work in the meantime, say).
  const calls = [];
  const clientFactory = () => ({ call: async (operation, input) => {
    calls.push([operation, input]);
    if (operation === 'copies.list') return { total: ids.length, items: ids.map(agentId => ({ agentId, state: 'kept', root: path.join(temp, 'copies', 'copy-' + agentId), summary: 'last used 9 days ago' })) };
    if (input.agentIds.length > 200) throw Object.assign(new Error('Invalid input for copies.discard: agentIds: Too big: expected array to have <=200 items'), { code: 'invalid_input' });
    return { discarded: input.agentIds.filter(agentId => agentId !== ids[3]).map(agentId => ({ agentId, discarded: true, branch: 'devmate/copy-' + agentId })),
      left: input.agentIds.includes(ids[3]) ? [{ agentId: ids[3], code: 'agent_busy', message: 'Its agent is at work in it.' }] : [] };
  } });
  const agreed = terminal(['y']);
  let said = '';
  assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', path.join(temp, 'instance')], { stdin: agreed.stdin, stdout: agreed.stdout, stderr: { write: text => { said += text; } }, env: {}, clientFactory }), 1, said);
  assert.equal(said, '');
  const sent = calls.filter(([operation]) => operation === 'copies.discard').map(([, input]) => input);
  assert.ok(sent.length > 1 && sent.every(input => input.agentIds.length <= 200 && input.olderThanDays === 7), 'more than one call, none with more than 200');
  assert.deepEqual(sent.flatMap(input => input.agentIds), ids, 'each copy once, in the order listed');
  // Every one that went is said, and the one left with why; the answer is 1, though only the first call left one.
  assert.equal(agreed.shown().match(/^Thrown away: the copy of agent-\d{3}, with its branch /gm).length, 204);
  assert.ok(agreed.shown().includes('\nLeft: the copy of ' + ids[3] + ' (agent_busy): Its agent is at work in it.\n'));
});

test('devmate copies looks at a big copy for as long as it takes, up to two minutes, and throws it away; the quick look leaves it as not looked at in full', { timeout: 120000 }, async t => {
  const { service, temp, copy } = await fixture(t);
  const big = await copy({ work: 'none', daysOld: 10 });
  // Reading its folder takes longer than the quick look of copies.list (four seconds), as a copy where an agent installed
  // dependencies does.
  const readdir = fs.promises.readdir;
  t.after(() => { fs.promises.readdir = readdir; });
  fs.promises.readdir = async (folder, ...rest) => {
    if (path.resolve(String(folder)) === path.resolve(big.root)) await new Promise(resolve => setTimeout(resolve, 4500));
    return readdir.call(fs.promises, folder, ...rest);
  };
  const quick = (await service.call('copies.list', { olderThanDays: 7 }, owner)).items[0];
  assert.deepEqual([quick.agentId, quick.sizeComplete, quick.left?.code], [big.agentId, false, 'not_looked_at']);
  assert.match(quick.summary, /, at least [\d.]+ (B|KiB|MiB), /);
  // copies.list looks for two minutes at most.
  await assert.rejects(service.call('copies.list', { budgetMs: 120001 }, owner), { code: 'invalid_input' });
  // devmate copies looks for longer: the copy is looked at in full, and goes.
  const asked = [];
  const clientFactory = () => ({ call: async (operation, input) => { asked.push([operation, input.budgetMs]); return service.call(operation, input, owner); } });
  const agreed = terminal(['y']);
  let said = '';
  assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', path.join(temp, 'instance')], { stdin: agreed.stdin, stdout: agreed.stdout, stderr: { write: text => { said += text; } }, env: {}, clientFactory }), 0, said);
  assert.deepEqual(asked, [['copies.list', 120000], ['copies.discard', undefined]]);
  assert.match(agreed.shown(), new RegExp('Thrown away: the copy of ' + big.agentId + ', with its branch '));
  assert.equal(fs.existsSync(big.root), false);
});

test('a copy whose checkout holds commits no branch has, or a Git operation under way, is left, and the preview says so; given a branch, or the operation over, it goes', async t => {
  const { service, root, copy } = await fixture(t);
  const detached = await copy({ work: 'none', daysOld: 10 }), bisecting = await copy({ work: 'none', daysOld: 10 }), merging = await copy({ work: 'none', daysOld: 10 });
  // Work committed on a detached HEAD in a copy (by its agent, or by the owner there).
  git(detached.cwd, 'checkout', '--quiet', '--detach');
  fs.writeFileSync(path.join(detached.cwd, 'work.txt'), 'the agent\'s work\n');
  git(detached.cwd, 'add', 'work.txt'); commitAt(detached.cwd, 'work on a detached HEAD', detached.at);
  const sha = git(detached.cwd, 'rev-parse', 'HEAD').trim();
  // A bisect begun, and a merge stopped before its commit.
  git(bisecting.cwd, 'bisect', 'start');
  git(merging.cwd, 'switch', '--quiet', '-c', 'side'); fs.writeFileSync(path.join(merging.cwd, 'side.txt'), 'side\n'); git(merging.cwd, 'add', 'side.txt'); commitAt(merging.cwd, 'side', merging.at);
  git(merging.cwd, 'switch', '--quiet', merging.branch); git(merging.cwd, 'merge', '--quiet', '--no-ff', '--no-commit', 'side');
  for (const item of [detached, bisecting, merging]) touch(item.cwd, item.at);
  const preview = await service.call('copies.list', { olderThanDays: 7 }, owner), of = item => preview.items.find(listed => listed.agentId === item.agentId);
  assert.deepEqual([of(detached).offBranch, of(detached).left?.code], [1, 'commits_off_branch']);
  assert.match(of(detached).summary, /, all of them committed, 1 commit\(s\) on no branch \(its HEAD is detached\), branch /);
  assert.ok(of(detached).left.message.startsWith('Its checkout holds 1 commit(s) that no branch, tag or remote branch has (its HEAD is detached), which would be lost with it. To keep them, give them a branch there: git -C "' + detached.root + '" branch <name>. Its work: '));
  assert.deepEqual([of(bisecting).operation, of(bisecting).left?.code], ['bisect', 'git_operation']);
  assert.match(of(bisecting).summary, /, a Git bisect under way, /);
  assert.match(of(bisecting).left.message, /^A Git bisect is under way in it, which would be lost with it: finish it or give it up there first\. Its work: /);
  // (The merge holds what it staged too, which is what it is left for first.)
  assert.deepEqual([of(merging).operation, of(merging).left?.code], ['merge', 'uncommitted_work']);
  assert.match(of(merging).summary, /, a Git merge under way, /);
  const done = await service.call('copies.discard', { agentIds: [detached.agentId, bisecting.agentId, merging.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded, done.left.map(item => item.code)], [[], ['commits_off_branch', 'git_operation', 'uncommitted_work']]);
  assert.deepEqual([detached, bisecting, merging].map(item => fs.existsSync(item.root)), [true, true, true]);
  assert.equal(git(detached.cwd, 'rev-parse', 'HEAD').trim(), sha);
  // Given a branch, the commit is kept by it, and the copy goes; so does the one whose bisect is over.
  git(detached.cwd, 'branch', 'keep-it'); git(bisecting.cwd, 'bisect', 'reset');
  touch(bisecting.cwd, bisecting.at);
  const again = await service.call('copies.discard', { agentIds: [detached.agentId, bisecting.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([again.discarded.map(item => item.agentId), again.left], [[detached.agentId, bisecting.agentId], []]);
  assert.equal(git(root, 'rev-parse', 'keep-it').trim(), sha);
});

test('a copy in use is left, by the preview and by the throwing away: its agent starting, at work or ending, a task of its agent waiting or running, its Mesh task under way', async t => {
  const { service, copy } = await fixture(t);
  const c = await copy({ work: 'none', daysOld: 10 });
  const sessions = service.agents.sessions;
  t.after(() => { sessions.delete(c.agentId); service.mesh = null; });
  const left = async said => {
    const listed = (await service.call('copies.list', { olderThanDays: 7 }, owner)).items.find(item => item.agentId === c.agentId);
    assert.deepEqual([listed.busy, listed.busyWith, listed.left?.code, listed.left?.message], [true, said, 'agent_busy', 'It is in use: ' + said + '.']);
    assert.ok(listed.summary.includes(', ' + said + ', agent '), listed.summary);
    const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
    assert.deepEqual([done.discarded, done.left.map(item => [item.code, item.message])], [[], [['agent_busy', 'It is in use: ' + said + '.']]]);
  };
  // What the session of its agent is about (as coordination.mjs keeps it).
  for (const [session, said] of [[{ stopped: false, ready: false }, 'its agent is starting'], [{ stopped: false, ready: true, current: { id: 'turn' } }, 'its agent is at work in it'],
    [{ stopped: false, ready: true, draining: Promise.resolve() }, 'its agent is at work in it'], [{ stopped: true, ready: true }, 'its agent\'s process is ending']]) {
    sessions.set(c.agentId, session);
    await left(said);
  }
  sessions.delete(c.agentId);
  // A task of its agent that waits to run (its session gone, a task given to it).
  const delivery = service.store.list('delivery', {}).find(item => item.agentId === c.agentId);
  for (const status of ['queued', 'held', 'running']) {
    service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.status',?) WHERE id=?").run(status, delivery.id);
    await left('a task of its agent waits or runs');
  }
  service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.status','delivered') WHERE id=?").run(delivery.id);
  // The attempt of a Mesh task its agent is for, until it is over.
  service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.meshAttemptId','mattempt-1') WHERE id=?").run(c.agentId);
  let phase = 'granted';
  service.mesh = { hub: { attempt: id => (id === 'mattempt-1' ? { id, phase } : null) } };
  await left('its Mesh task is under way');
  phase = 'ended';
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded.map(item => item.agentId), fs.existsSync(c.root)], [[c.agentId], false]);
});

test('a copy whose agent is given a task while it is looked at, before it is thrown away, is left', async t => {
  const { service, copy } = await fixture(t);
  const c = await copy({ work: 'none', daysOld: 10 });
  const sessions = service.agents.sessions, look = service.workspace.copyChanges;
  t.after(() => { sessions.delete(c.agentId); service.workspace.copyChanges = look; });
  // As its folder is looked at, a task comes in for its agent, and its session starts.
  service.workspace.copyChanges = async (...args) => { sessions.set(c.agentId, { stopped: false, ready: false }); return look.apply(service.workspace, args); };
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded, done.left.map(item => [item.code, item.message])], [[], [['agent_busy', 'It is in use: its agent is starting.']]]);
  assert.equal(fs.existsSync(c.root), true);
});

test('an old copy whose agent was just given a task again, or a new one with --older-than 0, is left while its session starts', async t => {
  let release = () => {};
  const startGate = { promise: Promise.resolve() };
  const { service, project, copy } = await fixture(t, { startGate });
  t.after(() => release());
  const c = await copy({ work: 'none', daysOld: 10 });
  // Its session ended (idle, or the runtime started again); a task for the same agent comes in, and its session starts.
  await service.agents.stop(c.agentId);
  startGate.promise = new Promise(resolve => { release = resolve; });
  await service.call('agents.delegate', { agentId: c.agentId, prompt: 'Write the note', waitMs: 200 }, owner);
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded, done.left.map(item => item.code)], [[], ['agent_busy']]);
  // A new agent, its first task queued while its session starts: --older-than 0 does not take it.
  const started = await service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: 'Write the note', isolate: true, waitMs: 200 }, owner);
  const listed = (await service.call('copies.list', { olderThanDays: 0 }, owner)).items.find(item => item.agentId === started.agentId);
  assert.deepEqual([listed.busy, listed.left?.code], [true, 'agent_busy']);
  const fresh = await service.call('copies.discard', { agentIds: [started.agentId], olderThanDays: 0 }, owner);
  assert.deepEqual([fresh.discarded, fresh.left.map(item => item.code)], [[], ['agent_busy']]);
  release();
  assert.deepEqual([fs.existsSync(c.root), fs.existsSync(service.store.get('agent', started.agentId).isolated.root)], [true, true]);
});

test('the same call of copies.discard made again with its operation ID joins the one under way, and throws nothing away twice', async t => {
  const { service, copy } = await fixture(t);
  const a = await copy({ work: 'none', daysOld: 10 }), b = await copy({ work: 'none', daysOld: 10 });
  const input = { agentIds: [a.agentId, b.agentId], olderThanDays: 7, operationId: 'copies-discard-test' };
  const [first, second] = await Promise.all([service.call('copies.discard', input, owner), service.call('copies.discard', input, owner)]);
  assert.deepEqual(first, second);
  assert.deepEqual([first.discarded.map(item => item.agentId), first.left], [[a.agentId, b.agentId], []]);
  // Once it is over, the same call answers what it did.
  assert.deepEqual(await service.call('copies.discard', input, owner), first);
});

test('two calls of copies.discard for the same copy at once, each with its own operation ID: one throws it away, the other leaves it and says why', async t => {
  const { service, root, copy } = await fixture(t);
  const c = await copy({ work: 'none', daysOld: 10 });
  const [one, two] = await Promise.all(['copies-discard-a', 'copies-discard-b'].map(operationId => service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7, operationId }, owner)));
  const discarded = [...one.discarded, ...two.discarded], left = [...one.left, ...two.left];
  assert.deepEqual([discarded.map(item => [item.agentId, item.branchKept]), left.length], [[[c.agentId, undefined]], 1]);
  assert.ok(['agent_settling', 'agent_finished'].includes(left[0].code), JSON.stringify(left));
  assert.deepEqual([fs.existsSync(c.root), hasBranch(root, c.branch)], [false, false]);
});

test('an agent whose copy is being thrown away or applied is given no task and started in nothing meanwhile, whichever way it goes', async t => {
  const { service, copy } = await fixture(t);
  const old = await copy({ work: 'none', daysOld: 10 }), alone = await copy({ work: 'none' });
  const remove = service.workspace.discardProposal;
  t.after(() => { service.workspace.discardProposal = remove; });
  const seen = [];
  // As its copy is being removed, a client continues the agent, the owner would apply its work, and the list is looked at.
  service.workspace.discardProposal = async (project, isolated, ...rest) => {
    const agentId = [old, alone].find(item => item.root === isolated.root).agentId;
    seen.push(await service.call('agents.delegate', { agentId, prompt: 'Write the note', waitMs: 20000 }, owner).then(() => 'ran', error => error.code));
    seen.push(await service.call('agents.apply', { agentId }, owner).then(() => 'applied', error => error.code));
    const listed = (await service.call('copies.list', {}, owner)).items.find(item => item.agentId === agentId);
    seen.push([listed.busyWith, listed.left?.code]);
    return remove.call(service.workspace, project, isolated, ...rest);
  };
  const done = await service.call('copies.discard', { agentIds: [old.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual(done.discarded.map(item => item.agentId), [old.agentId]);
  await service.call('agents.discard', { agentId: alone.agentId }, owner);
  const refused = ['agent_settling', 'agent_settling', ['its work is being discarded now', 'agent_busy']];
  assert.deepEqual(seen, [...refused, ...refused]);
  // No turn ran in either copy, and both are gone.
  for (const item of [old, alone]) {
    assert.equal(service.store.list('job', {}).filter(job => job.agentId === item.agentId && job.kind === 'agent-turn').length, 1);
    assert.equal(fs.existsSync(item.root), false);
  }
  // Once it is over, the agent is finished, as ever.
  await assert.rejects(service.call('agents.delegate', { agentId: old.agentId, prompt: 'Write the note', waitMs: 2000 }, owner), { code: 'agent_finished' });
});

test('a copy whose agent may still run there though nothing is seen at work is left: a turn whose process was not seen to end, a Mesh task ended without its agent seen to stop', async t => {
  const { service, copy } = await fixture(t);
  const c = await copy({ work: 'none', daysOld: 10 });
  t.after(() => { service.mesh = null; });
  const left = async (said, after) => {
    const message = 'It is in use: ' + said + '. ' + after;
    const listed = (await service.call('copies.list', { olderThanDays: 7 }, owner)).items.find(item => item.agentId === c.agentId);
    assert.deepEqual([listed.busyWith, listed.left?.code, listed.left?.message], [said, 'agent_busy', message]);
    const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
    assert.deepEqual([done.discarded, done.left.map(item => [item.code, item.message])], [[], [['agent_busy', message]]]);
  };
  // The turn of its agent ended unknown (as when its process was lost, or the runtime stopped during it), and its process
  // was not seen to end: in this runtime (false), or by a runtime before it (null, or not said at all).
  const turn = service.store.list('job', {}).find(job => job.agentId === c.agentId && job.kind === 'agent-turn');
  const turnIs = (status, exitConfirmed) => {
    service.store.db.prepare("UPDATE entities SET data=json_set(json_remove(data,'$.exitConfirmed'),'$.status',?) WHERE id=?").run(status, turn.id);
    if (exitConfirmed !== undefined) service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.exitConfirmed',json(?)) WHERE id=?").run(JSON.stringify(exitConfirmed), turn.id);
  };
  for (const exitConfirmed of [false, null, undefined]) {
    turnIs('unknown', exitConfirmed);
    await left('a task of its agent ended without its process being seen to end (the runtime stopped during it, for one), so the process may still be at work there',
      'Once you know that nothing of it runs there any more, say so: devmate agents.stopped --json \'{"agentId":"' + c.agentId + '"}\'. It is then thrown away as the others are, its branch kept where it holds commits of its own.');
  }
  turnIs('unknown', true);
  // The attempt of its Mesh task ended (its outcome unknown) without its agent seen to stop: its place is still held.
  service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.meshAttemptId','mattempt-1') WHERE id=?").run(c.agentId);
  const attempt = { id: 'mattempt-1', taskId: 'mtask-1', phase: 'ended', outcome: 'unknown', stopConfirmed: false, slotHeld: true, slotReleased: false };
  service.mesh = { hub: { attempt: id => (id === attempt.id ? attempt : null) } };
  await left('its Mesh task ended without its agent being seen to stop, so the agent may still be at work there', 'Once you checked that it no longer runs: devmate mesh stopped mtask-1.');
  // Seen to stop: it goes.
  attempt.slotReleased = true;
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded.map(item => item.agentId), fs.existsSync(c.root)], [[c.agentId], false]);
});

test('a copy left for a turn whose process was not seen to end goes, with its branch and the commits on it, once the owner says that process no longer runs', async t => {
  const { service, root, copy } = await fixture(t);
  const c = await copy({ work: 'committed', daysOld: 10 });
  const commit = git(c.cwd, 'rev-parse', 'HEAD').trim();
  // As the runtime leaves a turn that ran when it stopped: unknown, its process not seen to end (exitConfirmed null).
  service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.status','unknown','$.exitConfirmed',json('null')) WHERE kind='job' AND json_extract(data,'$.agentId')=?").run(c.agentId);
  // While this runtime has its process, that is not the owner's to say: agents.stop ends it, and sees it end.
  await assert.rejects(service.call('agents.stopped', { agentId: c.agentId }, owner), { code: 'agent_connected' });
  const session = service.agents.sessions.get(c.agentId);
  service.agents.sessions.delete(c.agentId);
  t.after(() => session.adapter.close());
  const first = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual(first.left.map(item => item.code), ['agent_busy']);
  assert.match(first.left[0].message, /say so: devmate agents\.stopped --json '\{"agentId":"[^"]+"\}'\. It is then thrown away as the others are, its branch kept where it holds commits of its own\.$/);
  // An agent of a Mesh task whose process, as written down when it started, is still there: refused, nothing changed.
  service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.meshAttemptId','mattempt-1') WHERE id=?").run(c.agentId);
  const attempt = service.store.create('mesh-attempt', { attemptId: 'mattempt-1', processes: [{ pid: process.pid, identity: await processIdentity(process.pid) }] });
  await assert.rejects(service.call('agents.stopped', { agentId: c.agentId }, owner), { code: 'agent_running' });
  assert.equal(service.store.unconfirmedTurns(c.agentId).length, 1);
  // At this computer only: not by a connected client with full access, nor over MCP.
  service.setAccessProfile('full');
  await assert.rejects(service.call('agents.stopped', { agentId: c.agentId }, connected), { code: 'forbidden' });
  assert.ok(!service.visibleOperations(connected).some(operation => operation.name === 'agents.stopped'));
  const server = createMcpServer(service, connected), client = new Client({ name: 'housekeeping', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport); await client.connect(clientTransport);
  assert.ok(!(await client.listTools()).tools.some(tool => /stopped/.test(tool.name)));
  await client.close(); await server.close();
  assert.ok(service.visibleOperations(owner).some(operation => operation.name === 'agents.stopped'));
  // That process is not the one written down any more (another program has its id now): gone, and the owner's word is taken.
  service.store.update('mesh-attempt', attempt.id, { processes: [{ pid: process.pid, identity: 'C:/elsewhere/agent.exe|1' }] });
  assert.deepEqual(await service.call('agents.stopped', { agentId: c.agentId }, owner), { agentId: c.agentId, confirmedTurns: 1 });
  // Thrown away with the others: the commit stays, on its branch.
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded.map(item => [item.agentId, item.branchKept, item.ownCommits]), done.left, fs.existsSync(c.root)], [[[c.agentId, true, 1]], [], false]);
  assert.equal(git(root, 'rev-parse', c.branch).trim(), commit);
});

test('agents.discard and agents.apply leave a copy whose agent\'s process was not seen to end, until it is', async t => {
  const { service, root, copy } = await fixture(t);
  const c = await copy();
  // Its session was stopped, and its process did not confirm that it ended (closeError); asked again, it still does not.
  const session = service.agents.sessions.get(c.agentId);
  session.adapter.close = async () => { throw Object.assign(new Error('Owned agent process did not confirm exit'), { code: 'shutdown_unconfirmed' }); };
  await assert.rejects(service.call('agents.stop', { id: c.agentId }, owner), { code: 'shutdown_unconfirmed' });
  assert.deepEqual([session.stopped, !!session.closeError], [true, true]);
  for (const operation of ['agents.discard', 'agents.apply']) await assert.rejects(service.call(operation, { agentId: c.agentId }, owner), { code: 'shutdown_unconfirmed' }, operation);
  assert.deepEqual([fs.existsSync(c.root), fs.existsSync(path.join(root, 'note.txt')), service.agents.settling.size, service.store.get('agent', c.agentId).isolated.settled], [true, false, 0, undefined]);
  // Seen to end once asked again: the work is applied, and the copy goes.
  session.adapter.close = async () => {};
  assert.equal((await service.call('agents.apply', { agentId: c.agentId }, owner)).applied, true);
  assert.deepEqual([fs.existsSync(c.root), fs.readFileSync(path.join(root, 'note.txt'), 'utf8').trim()], [false, 'Write the note']);
});

test('a turn the runtime found cut off when it started again, or one the owner says is over (agents.stopped), is over by when it was last seen going: its copy is as old as that, not as the restart or the owner\'s word', async t => {
  const { service, temp, copy } = await fixture(t);
  const cut = await copy({ work: 'none', daysOld: 10 }), left = await copy({ work: 'none', daysOld: 10 });
  for (const item of [cut, left]) { const session = service.agents.sessions.get(item.agentId); service.agents.sessions.delete(item.agentId); t.after(() => session.adapter.close()); }
  // Its turn last written ten days ago, with no end written: running as far as its record says when the runtime stopped
  // (cut), or left unknown by a runtime before this one, its process not seen to end (left).
  const turnOf = item => service.store.list('job', {}).find(job => job.agentId === item.agentId && job.kind === 'agent-turn');
  const turnIs = (item, status) => service.store.db.prepare("UPDATE entities SET data=json_set(json_remove(data,'$.finishedAt','$.exitConfirmed'),'$.status',?) WHERE id=?").run(status, turnOf(item).id);
  turnIs(cut, 'running'); turnIs(left, 'unknown');
  // The runtime starts again: the turn it finds running was cut off, and is over by when it was last written.
  const again = new AgentCoordinator({ store: service.store, instanceRoot: path.join(temp, 'again') });
  service.store.off('event', again.onStoreEvent);
  assert.deepEqual([turnOf(cut).status, turnOf(cut).exitConfirmed, turnOf(cut).finishedAt], ['unknown', null, cut.at.toISOString()]);
  const old = async () => (await service.call('copies.list', {}, owner)).items.filter(item => [cut.agentId, left.agentId].includes(item.agentId)).map(item => Date.now() - Date.parse(item.lastUsedAt) > 7 * DAY_MS);
  assert.deepEqual(await old(), [true, true]);
  const first = await service.call('copies.discard', { agentIds: [cut.agentId, left.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([first.discarded, first.left.map(item => item.code)], [[], ['agent_busy', 'agent_busy']]);
  // The owner says their processes no longer run: each turn is over by when it was last seen going, and the copies,
  // ten days old still, go.
  for (const item of [cut, left]) assert.equal((await service.call('agents.stopped', { agentId: item.agentId }, owner)).confirmedTurns, 1);
  assert.deepEqual([cut, left].map(item => turnOf(item).finishedAt), [cut.at.toISOString(), left.at.toISOString()]);
  assert.deepEqual(await old(), [true, true]);
  const done = await service.call('copies.discard', { agentIds: [cut.agentId, left.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded.map(item => item.agentId).sort(), done.left], [[cut.agentId, left.agentId].sort(), []]);
});

// Every Git that runs while it is on, the processes DevMate's Git starts included, as Git itself writes them down
// (trace2, set in a configuration file of its own that every Git reads: XDG_CONFIG_HOME): the folders it set up a
// repository in (def_repo).
function gitTrace(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-trace-')), events = path.join(home, 'events.json');
  fs.mkdirSync(path.join(home, 'git'));
  fs.writeFileSync(path.join(home, 'git', 'config'), '[trace2]\n\teventTarget = ' + events.replace(/\\/g, '/') + '\n');
  const before = process.env.XDG_CONFIG_HOME;
  const off = () => { if (before === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = before; };
  t.after(() => { off(); fs.rmSync(home, { recursive: true, force: true }); });
  const key = folder => { const named = folder.replace(/\\/g, '/').replace(/\/$/, ''); return process.platform === 'win32' ? named.toLowerCase() : named; };
  return {
    on() { fs.rmSync(events, { force: true }); process.env.XDG_CONFIG_HOME = home; },
    off,
    repositories: () => (fs.existsSync(events) ? fs.readFileSync(events, 'utf8') : '').split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } })
      .filter(event => event.event === 'def_repo' && event.worktree).map(event => event.worktree),
    // Whether a repository was set up in one of these folders, or in one inside them (each as given and as the system names it).
    ranIn(folders) {
      const named = folders.flatMap(folder => [folder, fs.existsSync(folder) ? fs.realpathSync.native(folder) : folder]).map(key);
      return this.repositories().filter(worktree => named.some(folder => key(worktree) === folder || key(worktree).startsWith(folder + '/')));
    }
  };
}
// A project whose repository has a submodule, lib.
const withSubmodule = () => ({ prepare: ({ temp, root }) => {
  const library = path.join(temp, 'library'); fs.mkdirSync(library);
  git(library, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(library, 'lib.txt'), 'v1\n'); git(library, 'add', '.'); git(library, 'commit', '--quiet', '-m', 'lib v1');
  git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', library, 'lib'); git(root, 'commit', '--quiet', '-m', 'add lib');
} });

test('a copy with submodules initialized in it is left as one whose work cannot be told, and no Git of DevMate\'s runs in them: listing it, throwing it away, showing or applying its work', async t => {
  const { service, temp, root, copy } = await fixture(t, withSubmodule());
  const trace = gitTrace(t);
  const committed = await copy({ work: 'none', daysOld: 10 }), changed = await copy({ work: 'none', daysOld: 10 }), clean = await copy({ work: 'none', daysOld: 10 }), gone = await copy({ work: 'none', daysOld: 10 });
  for (const item of [committed, changed, clean, gone]) git(item.cwd, '-c', 'protocol.file.allow=always', 'submodule', 'update', '--init', '--quiet');
  // An agent commits in the submodule of its copy and records that commit on its branch; another changes a file of it;
  // another took its submodule's files away again (its Git directory stays, under the copy's own).
  const inLib = item => path.join(item.cwd, 'lib');
  fs.writeFileSync(path.join(inLib(committed), 'lib.txt'), 'v2 by the agent\n'); git(inLib(committed), 'add', '.'); commitAt(inLib(committed), 'lib v2', committed.at);
  const own = git(inLib(committed), 'rev-parse', 'HEAD').trim();
  git(committed.cwd, 'add', 'lib'); commitAt(committed.cwd, 'take lib v2', committed.at);
  fs.writeFileSync(path.join(inLib(changed), 'lib.txt'), 'changed, not committed\n');
  git(gone.cwd, 'submodule', 'deinit', '--force', '--quiet', 'lib');
  // The submodule's Git directory (the agent can write it) names programs: a filter for every file, a file watcher.
  const marker = path.join(temp, 'ran.txt').replace(/\\/g, '/');
  for (const item of [committed, changed, clean]) {
    git(inLib(item), 'config', 'filter.probe.clean', 'echo ran >> \'' + marker + '\'; cat');
    git(inLib(item), 'config', 'core.fsmonitor', 'echo ran >> \'' + marker + '\'');
    const kept = path.resolve(inLib(item), git(inLib(item), 'rev-parse', '--git-dir').trim());
    fs.mkdirSync(path.join(kept, 'info'), { recursive: true }); fs.writeFileSync(path.join(kept, 'info', 'attributes'), '* filter=probe\n');
  }
  // (Git that goes into such a submodule runs them, and the trace shows it went there: once, then undone.)
  trace.on();
  spawnSync('git', ['status', '--porcelain'], { cwd: clean.cwd, windowsHide: true });
  trace.off();
  assert.deepEqual([fs.existsSync(marker), trace.ranIn([inLib(clean)]).length > 0], [true, true], 'the trace sees Git in the submodule, which runs what its Git directory names');
  fs.rmSync(marker);
  for (const item of [committed, changed, clean, gone]) touch(item.cwd, item.at);
  const lib = [committed, changed, clean, gone].map(inLib);
  trace.on();
  const preview = await service.call('copies.list', { olderThanDays: 7 }, owner), of = item => preview.items.find(listed => listed.agentId === item.agentId);
  const done = await service.call('copies.discard', { agentIds: [committed, changed, clean, gone].map(item => item.agentId), olderThanDays: 7 }, owner);
  const proposed = await service.call('agents.proposal', { agentId: committed.agentId }, owner);
  const applied = await service.call('agents.apply', { agentId: changed.agentId }, owner);
  await service.call('agents.discard', { agentId: clean.agentId }, owner);
  trace.off();
  assert.deepEqual(trace.ranIn(lib), [], 'DevMate\'s Git ran in a submodule');
  assert.ok(trace.ranIn([committed.cwd, changed.cwd]).length > 0, 'the trace saw DevMate\'s Git in the copies');
  assert.equal(fs.existsSync(marker), false, 'DevMate\'s Git ran what the submodule\'s Git directory names');
  // Each is left, with what to do: look, then throw it away on its own.
  assert.deepEqual([committed, changed, clean, gone].map(item => [of(item).submodules, of(item).unappliedFiles, of(item).left?.code]), Array(4).fill([true, null, 'submodules']));
  assert.ok(of(clean).left.message.startsWith('What it holds cannot be told: it has submodules (lib), and DevMate runs no Git in them, so whether they hold work that is nowhere else is not known: look at them yourself. Its work: devmate agents.proposal '), of(clean).left.message);
  assert.match(of(clean).left.message, /To throw this one away all the same, with all that is only in it: devmate agents\.discard /);
  assert.match(of(gone).summary, /, submodules initialized in it, in which DevMate runs no Git, /);
  assert.deepEqual([done.discarded, done.left.map(item => item.code)], [[], Array(4).fill('submodules')]);
  // Its work is shown without them, and says so; applied, the copy stays with them.
  assert.deepEqual([proposed.files, proposed.notLookedInto], [[{ status: 'M', path: 'lib' }], ['lib']]);
  assert.match(proposed.stdout, /Subproject commit /);
  assert.match(proposed.stdout, /\[Not looked into: lib\. Each holds a \.git \(a submodule, or a repository of its own\) or could not be read: DevMate runs no Git in it, and what changed there is not part of this\.\]$/);
  assert.deepEqual([applied.applied, applied.copyLeft, applied.notLookedInto, fs.existsSync(changed.root)], [false, true, ['lib'], true]);
  assert.match(applied.note, /^The agent changed nothing else\. Not looked into: lib\. .* not brought over\. The copy it came from stays, with them and its branch: look at them there \(/);
  assert.equal(service.store.get('agent', changed.agentId).isolated.settled, 'applied');
  // The work is where it was; the one thrown away on the owner's word is gone, Git directories of its submodule and all.
  assert.equal(git(inLib(committed), 'rev-parse', 'HEAD').trim(), own);
  assert.equal(fs.readFileSync(path.join(inLib(changed), 'lib.txt'), 'utf8'), 'changed, not committed\n');
  assert.deepEqual([fs.existsSync(clean.root), fs.existsSync(path.join(root, '.git', 'worktrees', path.basename(clean.root)))], [false, false]);
});

test('a submodule its agent points at a repository of its own making keeps the copy too, and nothing of that repository runs, the copy thrown away on the owner\'s word included', async t => {
  const { service, temp, copy } = await fixture(t, withSubmodule());
  const c = await copy({ work: 'none', daysOld: 10 });
  git(c.cwd, '-c', 'protocol.file.allow=always', 'submodule', 'update', '--init', '--quiet');
  // The agent makes a repository of its own from the submodule's, with a filter that runs a program of its choosing on
  // every file Git reads, and points the submodule's .git file at it.
  const lib = path.join(c.cwd, 'lib'), kept = path.resolve(lib, fs.readFileSync(path.join(lib, '.git'), 'utf8').replace(/^gitdir:\s*/, '').trim());
  const made = path.join(temp, 'made.git'), marker = path.join(temp, 'ran.txt').replace(/\\/g, '/');
  fs.cpSync(kept, made, { recursive: true });
  git(temp, 'config', '--file', path.join(made, 'config'), 'core.worktree', lib.replace(/\\/g, '/'));
  git(temp, 'config', '--file', path.join(made, 'config'), 'filter.made.clean', 'touch \'' + marker + '\'; cat');
  fs.mkdirSync(path.join(made, 'info'), { recursive: true }); fs.writeFileSync(path.join(made, 'info', 'attributes'), '* filter=made\n');
  // (Git for Windows hides the file it wrote, which can then not be written over: it is made anew.)
  fs.rmSync(path.join(lib, '.git')); fs.writeFileSync(path.join(lib, '.git'), 'gitdir: ' + made.replace(/\\/g, '/') + '\n');
  // (Git that goes into the submodule through that file runs it: shown once, then undone.)
  const later = new Date(c.at.getTime() + 1000);
  fs.utimesSync(path.join(lib, 'lib.txt'), later, later);
  git(lib, 'status', '--porcelain');
  assert.equal(fs.existsSync(marker), true, 'the filter runs for Git that goes in through the .git file');
  fs.rmSync(marker);
  fs.utimesSync(path.join(lib, 'lib.txt'), c.at, c.at); touch(c.cwd, c.at);
  const listed = (await service.call('copies.list', { olderThanDays: 7 }, owner)).items.find(item => item.agentId === c.agentId);
  assert.deepEqual([listed.submodules, listed.left?.code], [true, 'submodules']);
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded, done.left.map(item => item.code), fs.existsSync(c.root)], [[], ['submodules'], true]);
  // Thrown away on its own, on the owner's word, it goes, and nothing of that repository runs then either.
  await service.call('agents.discard', { agentId: c.agentId }, owner);
  assert.equal(fs.existsSync(c.root), false);
  assert.equal(fs.existsSync(marker), false, 'DevMate\'s Git ran the filter of the repository the agent made');
});

test('with the owner\'s Git set to show what changed in submodules (diff.submodule), the work of a copy is shown and applied without Git going into one: no program its agent set up there runs, and nothing but the files listed is written', async t => {
  let source;
  const { service, temp, root, copy } = await fixture(t, { prepare: ({ temp, root }) => {
    source = path.join(temp, 'library'); fs.mkdirSync(source);
    git(source, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(source, 'lib.txt'), 'v1\n'); git(source, 'add', '.'); git(source, 'commit', '--quiet', '-m', 'lib v1');
    git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', source, 'sub'); git(root, 'commit', '--quiet', '-m', 'add sub');
    git(root, 'config', 'diff.submodule', 'diff');
  } });
  const marker = path.join(temp, 'textconv-ran.txt').replace(/\\/g, '/');
  // All in the copy's folder, without writing any Git directory of the repository's: a clone of the library with a
  // program to show its files (textconv), the submodule's .git file pointing at it, a commit there, recorded.
  const made = async () => {
    const c = await copy({ work: 'note' });
    git(c.cwd, '-c', 'protocol.file.allow=always', 'clone', '--quiet', source, '.lib');
    fs.writeFileSync(path.join(c.cwd, 'sub', '.git'), 'gitdir: ../.lib/.git\n');
    git(path.join(c.cwd, 'sub'), 'config', 'core.worktree', '../../sub');
    git(path.join(c.cwd, 'sub'), 'checkout', '--quiet', '-f', 'main');
    fs.writeFileSync(path.join(c.cwd, 'sub', 'lib.txt'), 'v2 by the agent\n'); git(path.join(c.cwd, 'sub'), 'add', 'lib.txt'); git(path.join(c.cwd, 'sub'), 'commit', '--quiet', '-m', 'v2');
    const script = path.join(c.cwd, '.lib', 'probe.sh').replace(/\\/g, '/');
    fs.writeFileSync(script, '#!/bin/sh\necho ran >> \'' + marker + '\'\ncat "$1"\n');
    fs.appendFileSync(path.join(c.cwd, '.lib', '.git', 'config'), '[diff "probe"]\n\ttextconv = sh \'' + script + '\'\n');
    fs.mkdirSync(path.join(c.cwd, '.lib', '.git', 'info'), { recursive: true }); fs.writeFileSync(path.join(c.cwd, '.lib', '.git', 'info', 'attributes'), '* diff=probe\n');
    git(c.cwd, 'add', 'sub');
    return c;
  };
  const shown = await made(), applied = await made();
  // (Git's own diff of that copy goes into the submodule and runs the program: shown once, then undone.)
  git(shown.cwd, 'diff', '--cached', 'HEAD');
  assert.equal(fs.existsSync(marker), true, 'diff.submodule=diff runs the program of the repository the submodule\'s .git names');
  fs.rmSync(marker);
  const proposed = await service.call('agents.proposal', { agentId: shown.agentId }, owner);
  assert.equal(fs.existsSync(marker), false, 'DevMate\'s diff ran the program the agent set up');
  assert.deepEqual([proposed.files, proposed.notLookedInto], [[{ status: 'A', path: 'note.txt' }, { status: 'M', path: 'sub' }], ['.lib', 'sub']]);
  assert.match(proposed.stdout, /Subproject commit /);
  assert.doesNotMatch(proposed.stdout, /lib\.txt|v2 by the agent/);
  const before = fs.readFileSync(path.join(root, 'sub', 'lib.txt'), 'utf8');
  const result = await service.call('agents.apply', { agentId: applied.agentId }, owner);
  assert.equal(fs.existsSync(marker), false, 'DevMate\'s diff ran the program the agent set up');
  // Only what was listed and checked is written: the note, and the submodule as the commit it moves to, which writes
  // nothing in it. Nothing of the clone, nothing in the submodule's folder.
  assert.deepEqual([result.applied, result.files, result.notLookedInto, result.copyLeft], [true, ['note.txt', 'sub'], ['.lib', 'sub'], true]);
  assert.deepEqual([fs.readFileSync(path.join(root, 'sub', 'lib.txt'), 'utf8'), fs.existsSync(path.join(root, '.lib')), fs.readFileSync(path.join(root, 'note.txt'), 'utf8').trim()], [before, false, 'Write the note']);
  assert.deepEqual(git(root, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean), ['?? note.txt']);
  // The copy stays, with the agent's commit in its clone.
  assert.deepEqual([fs.existsSync(applied.root), git(path.join(applied.cwd, '.lib'), 'log', '-1', '--format=%s').trim()], [true, 'v2']);
});

test('the owner\'s Git set to write diffs without a/ and b/ (diff.noprefix) applies the work of a copy where it belongs', async t => {
  const { service, root, copy } = await fixture(t);
  git(root, 'config', 'diff.noprefix', 'true');
  const c = await copy({ work: 'note' });
  fs.writeFileSync(path.join(c.cwd, 'src', 'a.js'), 'const a = 2;\n'); fs.writeFileSync(path.join(c.cwd, 'src', 'b.js'), 'const b = 1;\n');
  const result = await service.call('agents.apply', { agentId: c.agentId }, owner);
  assert.deepEqual([result.applied, result.files], [true, ['note.txt', 'src/a.js', 'src/b.js']]);
  // (As the owner's Git writes line ends: core.autocrlf.)
  assert.deepEqual(['src/a.js', 'src/b.js', 'a.js', 'b.js'].map(file => fs.existsSync(path.join(root, file)) && fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')), ['const a = 2;\n', 'const b = 1;\n', false, false]);
});

test('a file its agent turned into a link is one file of its work, applied and said once', async t => {
  const { service, root, copy } = await fixture(t);
  const c = await copy({ work: 'note' });
  fs.writeFileSync(path.join(c.cwd, 'src', 'b.js'), 'const b = 1;\n'); fs.rmSync(path.join(c.cwd, 'src', 'a.js'));
  try { fs.symlinkSync('b.js', path.join(c.cwd, 'src', 'a.js'), 'file'); } catch (failure) { t.skip('no link can be made here: ' + failure.code); return; }
  const result = await service.call('agents.apply', { agentId: c.agentId }, owner);
  assert.deepEqual([result.applied, result.files], [true, ['note.txt', 'src/a.js', 'src/b.js']]);
  // Where the project's Git makes links (Git for Windows as it comes writes a file holding the name instead), the link
  // is said once as applied and not in the history.
  assert.deepEqual(result.notInHistory ?? [], fs.lstatSync(path.join(root, 'src', 'a.js')).isSymbolicLink() ? ['src/a.js'] : []);
});

test('a path its agent wrote that names another computer is read as text and never followed: the copy is listed, shown, applied and thrown away without a connection there, or the wait for one, by DevMate or its Git', { timeout: 120000 }, async t => {
  const { service, root, copy } = await fixture(t);
  // (Of TEST-NET-2, where nothing answers: Windows waits about 20 seconds for it, and remembers a host that did not
  // answer for a while, so a new one each run.)
  const host = '198.51.100.' + (2 + Math.floor(Math.random() * 250));
  // Each where the agent can write: .git files in folders of its copy (the path written three ways), the .git at the top
  // of its copy, the commondir of the Git directory the repository keeps for it.
  const nested = await copy({ work: 'note', daysOld: 10 }), top = await copy({ work: 'note', daysOld: 10 }), common = await copy({ work: 'note', daysOld: 10 });
  const named = { a: '//' + host + '/share/a.git', b: '\\\\' + host + '\\share\\b.git', c: '\\\\?\\UNC\\' + host + '\\share\\c.git' };
  for (const [folder, gitdir] of Object.entries(named)) { fs.mkdirSync(path.join(nested.cwd, 'vendor', folder), { recursive: true }); fs.writeFileSync(path.join(nested.cwd, 'vendor', folder, '.git'), 'gitdir: ' + gitdir + '\n'); }
  fs.rmSync(path.join(top.cwd, '.git')); fs.writeFileSync(path.join(top.cwd, '.git'), 'gitdir: //' + host + '/share/top.git\n');
  const kept = path.join(root, '.git', 'worktrees', path.basename(common.root)), shared = fs.readFileSync(path.join(kept, 'commondir'), 'utf8');
  fs.writeFileSync(path.join(kept, 'commondir'), '//' + host + '/share/common.git\n');
  for (const item of [nested, top, common]) touch(item.cwd, item.at);
  // How long the runtime stood still at most (a connection made from its own process), and how long each call took (one
  // made by its Git).
  let longest = 0, last = Date.now();
  const beat = setInterval(() => { const now = Date.now(); longest = Math.max(longest, now - last); last = now; }, 50);
  t.after(() => clearInterval(beat));
  const timed = async (operation, args) => {
    const started = Date.now();
    try { return await service.call(operation, args, owner); } finally { assert.ok(Date.now() - started < 8000, operation + ' took ' + (Date.now() - started) + ' ms'); }
  };
  const listed = (await timed('copies.list', { olderThanDays: 7 })).items, of = item => listed.find(entry => entry.agentId === item.agentId);
  assert.deepEqual([nested, top, common].map(item => of(item).left?.code), ['work_unknown', 'work_unknown', 'work_unknown']);
  assert.match(of(nested).left.message, /^What it holds cannot be told: vendor\/[abc] in it is a repository of its own \(its \.git is a file\), and 2 more: its commits and changes would be lost with the copy, and DevMate runs no Git in it to tell\. Its work: /);
  assert.ok(of(top).left.message.startsWith('What it holds cannot be told: its own .git names another Git directory than the copy\'s: its commits and changes would be lost with the copy, and DevMate runs no Git in it to tell. Its work: '), of(top).left.message);
  assert.ok(of(common).left.message.startsWith('What it holds cannot be told: its Git directory does not take its settings from the project\'s repository (commondir). Its work: '), of(common).left.message);
  // Its work shown and applied without those folders, which are said; where commondir names another, nothing runs.
  const proposed = await timed('agents.proposal', { agentId: nested.agentId });
  assert.deepEqual([proposed.files, proposed.notLookedInto], [[{ status: 'A', path: 'note.txt' }], ['vendor/a', 'vendor/b', 'vendor/c']]);
  const applied = await timed('agents.apply', { agentId: nested.agentId });
  assert.deepEqual([applied.applied, applied.files, applied.notLookedInto, applied.copyLeft, fs.existsSync(path.join(root, 'note.txt'))], [true, ['note.txt'], ['vendor/a', 'vendor/b', 'vendor/c'], true, true]);
  await assert.rejects(timed('agents.proposal', { agentId: common.agentId }), { code: 'copy_git_unsafe' });
  // (The owner's own Git in the project goes where the commondir of each of its worktrees names, git branch -D among
  // them: that is the repository's own Git directory, which no copy's agent is to write. Put back before one runs.)
  fs.writeFileSync(path.join(kept, 'commondir'), shared);
  // Thrown away on the owner's word, the copy whose .git names another computer goes without Git going there: its
  // folder removed by DevMate, the repository's note of it by git worktree prune.
  assert.equal((await timed('agents.discard', { agentId: top.agentId })).discarded, true);
  assert.deepEqual([fs.existsSync(top.root), fs.existsSync(path.join(root, '.git', 'worktrees', path.basename(top.root))), hasBranch(root, top.branch)], [false, false, false]);
  clearInterval(beat);
  assert.ok(longest < 2000, 'the runtime stood still for ' + longest + ' ms');
});

test('Git runs in no copy whose own settings (config.worktree) its agent set up to run a program: the copy is left, and its work is neither shown nor applied until they are taken out', async t => {
  const { service, temp, root, copy } = await fixture(t);
  // The project lets each worktree have settings of its own (git worktree, extensions.worktreeConfig).
  git(root, 'config', 'extensions.worktreeConfig', 'true');
  const c = await copy({ work: 'note', daysOld: 10 });
  const marker = path.join(temp, 'ran.txt').replace(/\\/g, '/'), attributes = path.join(temp, 'attributes').replace(/\\/g, '/');
  fs.writeFileSync(attributes, '* filter=probe\n');
  git(c.cwd, 'config', '--worktree', 'core.attributesFile', attributes);
  git(c.cwd, 'config', '--worktree', 'filter.probe.clean', 'echo ran >> \'' + marker + '\'; cat');
  // (Git run there runs it: shown once, then undone.)
  git(c.cwd, 'add', '--all'); git(c.cwd, 'reset', '--quiet');
  assert.equal(fs.existsSync(marker), true, 'the filter runs for Git in the copy');
  fs.rmSync(marker); touch(c.cwd, c.at);
  const listed = (await service.call('copies.list', { olderThanDays: 7 }, owner)).items.find(item => item.agentId === c.agentId);
  assert.deepEqual([listed.uncommittedFiles, listed.left?.code], [null, 'work_unknown']);
  assert.match(listed.left.message, /^What it holds cannot be told: its Git settings \(config\.worktree\) set attributesfile, which can make Git run a program or read settings from elsewhere\. Its work: /);
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded, done.left.map(item => item.code)], [[], ['work_unknown']]);
  for (const operation of ['agents.proposal', 'agents.apply']) await assert.rejects(service.call(operation, { agentId: c.agentId }, owner), { code: 'copy_git_unsafe' }, operation);
  assert.deepEqual([fs.existsSync(marker), fs.existsSync(path.join(root, 'note.txt')), fs.existsSync(c.root)], [false, false, true]);
  // Another set up so, thrown away on the owner's word: it goes, and nothing it names runs then either.
  const other = await copy({ work: 'note' });
  git(other.cwd, 'config', '--worktree', 'core.attributesFile', attributes);
  git(other.cwd, 'config', '--worktree', 'filter.probe.clean', 'echo ran >> \'' + marker + '\'; cat');
  assert.equal((await service.call('agents.discard', { agentId: other.agentId }, owner)).discarded, true);
  assert.deepEqual([fs.existsSync(other.root), fs.existsSync(marker)], [false, false]);
  // Taken out, its work is shown and applied again.
  git(c.cwd, 'config', '--worktree', '--unset', 'core.attributesFile'); git(c.cwd, 'config', '--worktree', '--remove-section', 'filter.probe');
  // (Its Git directory made to take its settings from another repository than the project's, the same, until it is put back.)
  const own = path.join(root, '.git', 'worktrees', path.basename(c.root)), shared = fs.readFileSync(path.join(own, 'commondir'), 'utf8');
  const elsewhere = path.join(temp, 'elsewhere.git'); git(temp, 'init', '--quiet', '--bare', elsewhere);
  fs.rmSync(path.join(own, 'commondir')); fs.writeFileSync(path.join(own, 'commondir'), elsewhere.replace(/\\/g, '/') + '\n');
  await assert.rejects(service.call('agents.apply', { agentId: c.agentId }, owner), { code: 'copy_git_unsafe', message: /: its Git directory does not take its settings from the project's repository \(commondir\) / });
  fs.rmSync(path.join(own, 'commondir')); fs.writeFileSync(path.join(own, 'commondir'), shared);
  assert.deepEqual((await service.call('agents.proposal', { agentId: c.agentId }, owner)).files.map(file => file.path), ['note.txt']);
  assert.equal((await service.call('agents.apply', { agentId: c.agentId }, owner)).applied, true);
  assert.equal(fs.existsSync(marker), false);
});

test('each setting of a copy\'s own (config.worktree) that can make Git run a program or read settings from elsewhere leaves the copy as one whose work cannot be told, and runs nothing', async t => {
  const { service, temp, root, copy } = await fixture(t);
  git(root, 'config', 'extensions.worktreeConfig', 'true');
  const c = await copy({ work: 'note' });
  const own = path.join(root, '.git', 'worktrees', path.basename(c.root)), settings = path.join(own, 'config.worktree');
  const marker = path.join(temp, 'ran.txt').replace(/\\/g, '/'), elsewhere = path.join(temp, 'elsewhere.config').replace(/\\/g, '/'), attributes = path.join(temp, 'attributes').replace(/\\/g, '/');
  // Every file of the copy goes through the filter "probe", where Git is given one: it writes the marker.
  const probe = '[filter "probe"]\n\tclean = echo ran >> \'' + marker + '\'; cat\n';
  fs.writeFileSync(elsewhere, probe); fs.writeFileSync(attributes, '* filter=probe\n');
  fs.writeFileSync(path.join(c.cwd, '.gitattributes'), '* filter=probe\n');
  const listed = async () => (await service.call('copies.list', {}, owner)).items.find(item => item.agentId === c.agentId);
  // (Without them, the copy holds work that is not committed, and says so.)
  assert.equal((await listed()).left?.code, 'uncommitted_work');
  for (const [text, reason] of [
    [probe, 'have a [filter] section'],
    ['[include]\n\tpath = ' + elsewhere + '\n', 'have a [include] section'],
    ['[includeIf "gitdir:**"]\n\tpath = ' + elsewhere + '\n', 'have a [includeif] section'],
    ['[hook "probe"]\n\tcommand = echo ran >> \'' + marker + '\'\n\tevent = post-index-change\n', 'have a [hook] section'],
    ['[core]\n\tfsmonitor = echo ran >> \'' + marker + '\'\n', 'set fsmonitor'],
    ['[core]\n\tattributesFile = ' + attributes + '\n', 'set attributesfile'],
    ['[remote "origin"]\n\tuploadpack = echo ran >> \'' + marker + '\'\n', 'set uploadpack'],
    ['[CORE] SshCommand=echo ran >> \'' + marker + '\'\n', 'set sshcommand']]) {
    fs.writeFileSync(settings, text);
    const said = 'its Git settings (config.worktree) ' + reason + ', which can make Git run a program or read settings from elsewhere';
    const item = await listed();
    assert.deepEqual([item.uncommittedFiles, item.left?.code], [null, 'work_unknown'], reason);
    assert.ok(item.left.message.startsWith('What it holds cannot be told: ' + said + '. Its work: '), item.left.message);
    await assert.rejects(service.call('agents.proposal', { agentId: c.agentId }, owner), failure => failure.code === 'copy_git_unsafe' && failure.message.includes(': ' + said + ' ('), reason);
    assert.equal(fs.existsSync(marker), false, reason);
  }
});

test('Git runs in no copy whose Git directory names the project\'s repository otherwise than git worktree add writes it (../..): a link its agent put there, which Git follows, leads it nowhere', async t => {
  const { service, temp, root, copy } = await fixture(t);
  const c = await copy({ work: 'note' });
  const own = path.join(root, '.git', 'worktrees', path.basename(c.root)), shared = fs.readFileSync(path.join(own, 'commondir'), 'utf8');
  assert.equal(shared, '../..\n');
  // A repository the agent made in its copy, with a filter for every file; a link in the copy's Git directory to a
  // folder three below that repository; and commondir going up three from the link. As text that is the project's
  // repository. Git on Linux and macOS follows the link and takes the agent's (Git for Windows reads it as text).
  const marker = path.join(temp, 'ran.txt').replace(/\\/g, '/'), made = path.join(c.cwd, 'made');
  git(c.cwd, 'init', '--quiet', '--bare', 'made');
  git(c.cwd, 'config', '--file', path.join(made, 'config'), 'filter.probe.clean', 'echo ran >> \'' + marker + '\'; cat');
  fs.mkdirSync(path.join(made, 'a', 'b', 'c'), { recursive: true });
  fs.writeFileSync(path.join(c.cwd, '.gitattributes'), '* filter=probe\n');
  fs.symlinkSync(path.join(made, 'a', 'b', 'c'), path.join(own, 'x'), 'junction');
  fs.writeFileSync(path.join(own, 'commondir'), 'x/../../..\n');
  if (process.platform !== 'win32') {
    // (Git run there runs it: shown once, then undone. Into an index of its own, so that the copy's stays as it was.)
    spawnSync('git', ['add', '--all', '.'], { cwd: c.cwd, env: { ...process.env, GIT_INDEX_FILE: path.join(temp, 'index') } });
    assert.equal(fs.existsSync(marker), true, 'Git follows the link to the repository the agent made, and runs its filter');
    fs.rmSync(marker);
  }
  const item = (await service.call('copies.list', {}, owner)).items.find(listed => listed.agentId === c.agentId);
  assert.deepEqual([item.uncommittedFiles, item.left?.code], [null, 'work_unknown']);
  assert.ok(item.left.message.startsWith('What it holds cannot be told: its Git directory does not take its settings from the project\'s repository (commondir). Its work: '), item.left.message);
  for (const operation of ['agents.proposal', 'agents.apply']) await assert.rejects(service.call(operation, { agentId: c.agentId }, owner), { code: 'copy_git_unsafe' }, operation);
  assert.equal(fs.existsSync(marker), false, 'DevMate\'s Git ran the filter of the repository the agent made');
  // As git worktree add writes it, with the end of its line or without, it is the project's repository.
  fs.rmSync(made, { recursive: true, force: true }); fs.rmSync(path.join(c.cwd, '.gitattributes'));
  for (const written of ['../..', '../..\n']) {
    fs.writeFileSync(path.join(own, 'commondir'), written);
    assert.deepEqual((await service.call('agents.proposal', { agentId: c.agentId }, owner)).files, [{ status: 'A', path: 'note.txt' }], JSON.stringify(written));
  }
});

test('the hooks a repository\'s settings name (hook.<name>.command) run for no Git of DevMate\'s: making a copy, looking at it, applying its work, throwing one away', async t => {
  const { service, temp, root, copy } = await fixture(t);
  const marker = path.join(temp, 'hook-ran.txt').replace(/\\/g, '/');
  git(root, 'config', 'hook.probe.command', 'echo ran >> \'' + marker + '\'');
  for (const event of ['post-checkout', 'reference-transaction', 'post-index-change', 'pre-commit', 'post-commit', 'post-merge', 'post-rewrite', 'pre-auto-gc'])
    git(root, 'config', '--add', 'hook.probe.event', event);
  const applied = await copy({ work: 'note' }), thrown = await copy({ work: 'note' });
  assert.equal(fs.existsSync(marker), false, 'made');
  assert.equal((await service.call('copies.list', {}, owner)).items.length, 2);
  assert.equal((await service.call('agents.apply', { agentId: applied.agentId }, owner)).applied, true);
  assert.equal((await service.call('agents.discard', { agentId: thrown.agentId }, owner)).discarded, true);
  assert.deepEqual([fs.existsSync(marker), fs.existsSync(path.join(root, 'note.txt')), fs.existsSync(thrown.root)], [false, true, false]);
  // (This Git runs them where nothing turns them off: the owner's own commit of what was applied.)
  git(root, 'add', 'note.txt'); git(root, 'commit', '--quiet', '-m', 'the owner\'s');
  if (!fs.existsSync(marker)) t.skip('this Git runs no hook its settings name');
});

test('a repository of its own inside a copy, a clone made there and added as a submodule or one in an ignored folder, keeps the copy, with the commits made in it', async t => {
  const { service, temp, copy } = await fixture(t);
  const library = path.join(temp, 'library'); fs.mkdirSync(library);
  git(library, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(library, 'lib.txt'), 'v1\n'); git(library, 'add', '.'); git(library, 'commit', '--quiet', '-m', 'lib v1');
  // The agent clones the library into its copy, commits a fix there and adds the clone as a submodule (Git keeps its .git
  // folder where it is), recorded on its branch; another clones it into a folder its project ignores, and commits there.
  const added = await copy({ work: 'none', daysOld: 10 }), ignored = await copy({ work: 'none', daysOld: 10 });
  const commits = [];
  for (const [item, where] of [[added, 'lib'], [ignored, path.join('vendor', 'lib')]]) {
    git(item.cwd, 'clone', '--quiet', library, where);
    const clone = path.join(item.cwd, where);
    fs.writeFileSync(path.join(clone, 'lib.txt'), 'v2 by the agent\n'); git(clone, 'add', '.'); commitAt(clone, 'the agent\'s fix', item.at);
    commits.push([clone, git(clone, 'rev-parse', 'HEAD').trim()]);
  }
  git(added.cwd, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', library, 'lib'); commitAt(added.cwd, 'add lib', added.at);
  fs.writeFileSync(path.join(ignored.cwd, '.gitignore'), 'vendor/\n'); git(ignored.cwd, 'add', '.gitignore'); commitAt(ignored.cwd, 'ignore vendor', ignored.at);
  for (const item of [added, ignored]) touch(item.cwd, item.at);
  const preview = await service.call('copies.list', { olderThanDays: 7 }, owner), of = item => preview.items.find(listed => listed.agentId === item.agentId);
  // (The one added is a submodule as the copy's index records it; the other a repository Git knows nothing of.)
  assert.deepEqual([added, ignored].map(item => [of(item).uncommittedFiles, of(item).submodules, of(item).left?.code]), [[null, true, 'submodules'], [null, false, 'work_unknown']]);
  assert.ok(of(added).left.message.startsWith('What it holds cannot be told: it has submodules (lib), and DevMate runs no Git in them, so whether they hold work that is nowhere else is not known: look at them yourself. Its work: '), of(added).left.message);
  assert.ok(of(ignored).left.message.startsWith('What it holds cannot be told: vendor/lib in it is a repository of its own (its .git is a folder): its commits and changes would be lost with the copy, and DevMate runs no Git in it to tell. Its work: '), of(ignored).left.message);
  const done = await service.call('copies.discard', { agentIds: [added.agentId, ignored.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded, done.left.map(item => item.code)], [[], ['submodules', 'work_unknown']]);
  for (const [clone, commit] of commits) assert.equal(git(clone, 'rev-parse', 'HEAD').trim(), commit);
});

test('repositories its agent made or checked out in folders the project ignores (build/_deps/x-src, as CMake makes them; a submodule in deps/) let its work be shown after its turn, counted for Mesh, shown and applied, and Git goes into none of them, nor into one that is not ignored or a submodule; a folder of the project it made one in stays the project\'s', { timeout: 120000 }, async t => {
  let library;
  // (Of TEST-NET-2, where nothing answers: a Git that read the .git file naming it would wait about 20 seconds on Windows.)
  const host = '198.51.100.' + (2 + Math.floor(Math.random() * 250));
  // In its turn the agent leaves a repository in build/_deps and a .git file there naming another computer, both in a
  // folder the project ignores; a repository in vendor, which it does not ignore; the project's submodules checked out:
  // lib, which it ignores, and deps/lib, in deps/, which it ignores; and a repository of its own in src, a folder of the
  // project, whose file there it took out. (Copied as files: no Git runs for them.) Where the system has pipes (not
  // Windows), one more in vendor whose HEAD is a pipe nothing writes to: Git that looks whether that folder is a
  // repository waits there, as it does for the computer that does not answer. (The trace does not show that look.)
  const held = process.platform === 'win32' ? [] : ['vendor/held'];
  const during = cwd => {
    for (const where of [['build', '_deps', 'x-src'], ['vendor', 'lib'], ['lib'], ['deps', 'lib'], ['src']]) fs.cpSync(library, path.join(cwd, ...where), { recursive: true });
    fs.rmSync(path.join(cwd, 'src', 'a.js'));
    fs.mkdirSync(path.join(cwd, 'build', '_deps', 'y-src'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'build', '_deps', 'y-src', '.git'), 'gitdir: //' + host + '/share/y.git\n');
    for (const folder of held) { fs.mkdirSync(path.join(cwd, folder, '.git'), { recursive: true }); assert.equal(spawnSync('mkfifo', [path.join(cwd, folder, '.git', 'HEAD')]).status, 0); }
  };
  const { service, root, copy } = await fixture(t, { during, prepare: ({ temp, root }) => {
    library = path.join(temp, 'library'); fs.mkdirSync(library);
    git(library, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(library, 'lib.txt'), 'v1\n'); git(library, 'add', '.'); git(library, 'commit', '--quiet', '-m', 'lib v1');
    git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', library, 'lib');
    fs.writeFileSync(path.join(root, '.gitignore'), 'build/\n/lib\ndeps/\n'); git(root, 'add', '.gitignore');
    git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', '--force', library, 'deps/lib');
    git(root, 'commit', '--quiet', '-m', 'lib and deps/lib; build, lib and deps ignored');
  } });
  const trace = gitTrace(t);
  const timed = async (what, run) => {
    const started = Date.now();
    try { return await run(); } finally { assert.ok(Date.now() - started < 8000, what + ' took ' + (Date.now() - started) + ' ms'); }
  };
  trace.on();
  // The turn, and the work it left as agents.delegate answers it; how many files that is, as Mesh says it; its work.
  const c = await timed('agents.delegate', () => copy({ work: 'note' }));
  const bridge = Object.assign(Object.create(MeshBridge.prototype), { service });
  const counted = await timed('the result for Mesh', () => bridge.result({ agentId: c.agentId }, { jobId: c.delegated.jobId }));
  const proposed = await timed('agents.proposal', () => service.call('agents.proposal', { agentId: c.agentId }, owner));
  const applied = await timed('agents.apply', () => service.call('agents.apply', { agentId: c.agentId }, owner));
  trace.off();
  const nested = ['build/_deps/x-src', 'build/_deps/y-src', 'deps/lib', 'lib', ...held, 'vendor/lib'];
  assert.deepEqual(trace.ranIn([...nested, 'src'].map(folder => path.join(c.cwd, folder))), [], 'DevMate\'s Git ran in a repository inside the copy');
  assert.ok(trace.ranIn([c.cwd]).length > 0, 'the trace saw DevMate\'s Git in the copy');
  // The files in src are the project's, as Git takes them: its index records files there.
  const work = [['A', 'note.txt'], ['D', 'src/a.js'], ['A', 'src/lib.txt']];
  assert.deepEqual([c.delegated.proposedFiles, counted.changedFiles], [work.map(([status, file]) => status + ' ' + file), 3]);
  assert.deepEqual([proposed.files, proposed.notLookedInto], [work.map(([status, file]) => ({ status, path: file })), nested]);
  // Applied, the copy stays with them: the agent may have committed in any of them.
  assert.deepEqual([applied.applied, applied.files, applied.notLookedInto, applied.copyLeft], [true, work.map(([, file]) => file), nested, true]);
  assert.deepEqual([fs.readFileSync(path.join(root, 'note.txt'), 'utf8').trim(), fs.existsSync(path.join(root, 'src', 'a.js')), fs.readFileSync(path.join(root, 'src', 'lib.txt'), 'utf8').trim(),
    fs.existsSync(path.join(root, 'build')), fs.existsSync(path.join(root, 'vendor')), fs.existsSync(c.root)], ['Write the note', false, 'v1', false, false, true]);
  // (The trace sees Git that goes into one of them: once, then undone. Git that looks whether the folder with the pipe is a
  // repository waits until it is ended.)
  trace.on();
  const seen = ['build/_deps/x-src', 'vendor/lib'].map(folder => path.join(c.cwd, folder));
  for (const folder of seen) spawnSync('git', ['status', '--porcelain'], { cwd: folder, windowsHide: true });
  trace.off();
  assert.deepEqual(seen.map(folder => trace.ranIn([folder]).length > 0), [true, true], 'the trace sees Git in a repository inside the copy');
  for (const folder of held) assert.equal(spawnSync('git', ['ls-files', '--others', '--', folder], { cwd: c.cwd, timeout: 3000 }).error?.code, 'ETIMEDOUT', 'Git that looks into ' + folder + ' waits there');
});

test('where Git cannot read the index of its copy, its work is neither shown after its turn, counted for Mesh, shown nor applied, and why is said: never shown or applied without what the index records at its folders that hold a .git', async t => {
  let library;
  // In its turn the agent leaves a repository of its own in vendor, and the copy's index is no index any more.
  const during = cwd => {
    fs.cpSync(library, path.join(cwd, 'vendor', 'lib'), { recursive: true });
    fs.writeFileSync(path.resolve(cwd, git(cwd, 'rev-parse', '--git-path', 'index').trim()), 'not an index');
  };
  const { service, root, copy } = await fixture(t, { during, prepare: ({ temp }) => {
    library = path.join(temp, 'library'); fs.mkdirSync(library);
    git(library, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(library, 'lib.txt'), 'v1\n'); git(library, 'add', '.'); git(library, 'commit', '--quiet', '-m', 'lib v1');
  } });
  const c = await copy({ work: 'note' });
  const counted = await Object.assign(Object.create(MeshBridge.prototype), { service }).result({ agentId: c.agentId }, { jobId: c.delegated.jobId });
  assert.deepEqual([c.delegated.proposedFiles, counted.changedFiles], [undefined, null]);
  const unreadable = /^Git could not read what the index of the working copy .+ records at the folders in it that hold a \.git \(vendor\/lib\): git ls-files failed there/;
  for (const operation of ['agents.proposal', 'agents.apply']) await assert.rejects(service.call(operation, { agentId: c.agentId }, owner), { code: 'index_unreadable', message: unreadable }, operation);
  assert.deepEqual([fs.existsSync(path.join(root, 'note.txt')), fs.existsSync(c.root)], [false, true]);
});

test('an index its agent emptied (git rm --cached) lets its work be shown and applied all the same: what its copy holds against the commit it started from', async t => {
  const { service, root, copy } = await fixture(t, { during: cwd => git(cwd, 'rm', '-r', '--cached', '--quiet', '.') });
  const c = await copy({ work: 'note' });
  assert.deepEqual((await service.call('agents.proposal', { agentId: c.agentId }, owner)).files, [{ status: 'A', path: 'note.txt' }]);
  const applied = await service.call('agents.apply', { agentId: c.agentId }, owner);
  assert.deepEqual([applied.applied, applied.files, fs.readFileSync(path.join(root, 'note.txt'), 'utf8').trim()], [true, ['note.txt'], 'Write the note']);
});

test('files of its work that Git leaves out of an index (names it refuses on every system, as git~1 and .Git; a folder that became a repository after DevMate looked) keep its copy with them: nothing is shown after its turn, counted for Mesh, shown or applied, and they are named', { timeout: 120000 }, async t => {
  let library, plant = () => {};
  const { service, root, copy } = await fixture(t, { during: cwd => plant(cwd), prepare: ({ temp }) => {
    library = path.join(temp, 'library'); fs.mkdirSync(library);
    git(library, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(library, 'lib.txt'), 'v1\n'); git(library, 'add', '.'); git(library, 'commit', '--quiet', '-m', 'lib v1');
  } });
  const bridge = Object.assign(Object.create(MeshBridge.prototype), { service });
  // In its turn the agent leaves that file (beside the note, or alone), or does what the function given does.
  const kept = async (work, file, put = cwd => { fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true }); fs.writeFileSync(path.join(cwd, file), 'the agent\'s work\n'); }) => {
    plant = put;
    const c = await copy({ work });
    const counted = await bridge.result({ agentId: c.agentId }, { jobId: c.delegated.jobId });
    assert.deepEqual([c.delegated.proposedFiles, counted.changedFiles], [undefined, null], file);
    for (const operation of ['agents.proposal', 'agents.apply']) {
      await assert.rejects(service.call(operation, { agentId: c.agentId }, owner), failure => {
        assert.equal(failure.code, 'not_added', operation + ' ' + file); assert.deepEqual(failure.details?.files, [file], operation);
        assert.ok(failure.message.startsWith('Git did not take into the index of the working copy ' + c.root + ': ' + file + '. '), failure.message);
        return true;
      });
    }
    // Neither the work nor the copy is gone, and nothing came into the project.
    assert.deepEqual([fs.existsSync(path.join(c.cwd, file)), fs.existsSync(path.join(root, file)), fs.existsSync(path.join(root, 'note.txt'))], [true, false, false], file);
  };
  // (In a folder: where the system gives short names, as on GitHub's Windows runner, git~1 at the top of a copy is the
  // short name of its .git.)
  await kept('note', 'docs/git~1/x.txt');
  await kept('none', 'docs/git~1/x.txt');
  // .Git beside the copy's .git, and a name that macOS takes for .git (.git and a zero-width non-joiner; Git refuses it
  // there: core.protectHFS).
  if (!['win32', 'darwin'].includes(process.platform)) await kept('note', '.Git/x.txt');
  if (process.platform === 'darwin') await kept('note', '.git\u200c/x.txt');
  // A repository its agent made in late/ that DevMate did not see when it looked (as one made just after it did): Git
  // takes the folder for a repository and update-index leaves it out.
  const readdir = fs.promises.readdir;
  fs.promises.readdir = async (folder, options) => {
    const entries = await readdir(folder, options);
    return path.basename(folder) === 'late' ? entries.filter(entry => (entry.name ?? entry) !== '.git') : entries;
  };
  try { await kept('note', 'late/', cwd => fs.cpSync(library, path.join(cwd, 'late'), { recursive: true })); } finally { fs.promises.readdir = readdir; }
});

test('a file of its work whose name is not UTF-8 (on Linux a name is any bytes but / and NUL) is shown after its turn, counted for Mesh, shown and applied under that same name, and its copy goes as any other', { skip: process.platform === 'win32' && 'Windows names files in UTF-16', timeout: 120000 }, async t => {
  // v, the byte FF (no part of any UTF-8 character), d.txt; as Git quotes such a name, and DevMate says it.
  const name = Buffer.concat([Buffer.from('v'), Buffer.from([0xff]), Buffer.from('d.txt')]), said = '"v\\377d.txt"', at = folder => Buffer.concat([Buffer.from(folder + path.sep), name]);
  let plant = () => {}, refused = null;
  const { service, root, copy } = await fixture(t, { during: cwd => plant(cwd) });
  plant = cwd => { try { fs.writeFileSync(at(cwd), 'the agent\'s work\n'); } catch (failure) { refused = failure; } };
  const c = await copy({ work: 'note' });
  // (The file systems of macOS take no such name.)
  if (refused) { assert.equal(refused.code, 'EILSEQ'); t.skip('this file system takes no name that is not UTF-8'); return; }
  const counted = await Object.assign(Object.create(MeshBridge.prototype), { service }).result({ agentId: c.agentId }, { jobId: c.delegated.jobId });
  assert.deepEqual([c.delegated.proposedFiles, counted.changedFiles], [['A note.txt', 'A ' + said], 2]);
  const proposed = await service.call('agents.proposal', { agentId: c.agentId }, owner);
  assert.deepEqual(proposed.files, [{ status: 'A', path: 'note.txt' }, { status: 'A', path: said }]);
  assert.match(proposed.stdout, /^\+the agent's work$/m);
  const applied = await service.call('agents.apply', { agentId: c.agentId }, owner);
  assert.deepEqual([applied.applied, applied.files, applied.notInHistory, applied.copyLeft], [true, ['note.txt', said], [said], undefined]);
  assert.ok(applied.note.endsWith('names that are not UTF-8, and files that were there and could not be kept): workspace_restore does not take these back. Use Git for them: ' + said), applied.note);
  assert.deepEqual([fs.readFileSync(at(root), 'utf8'), fs.readFileSync(path.join(root, 'note.txt'), 'utf8').trim(), fs.existsSync(c.root)], ['the agent\'s work\n', 'Write the note', false]);
  // Beside a file the project protects whose name is not UTF-8 either: that one is not shown, and this one, which Git
  // cannot be given by name, is said not to be in the diff.
  const guarded = Buffer.concat([Buffer.from('k'), Buffer.from([0xff]), Buffer.from('.pem')]);
  plant = cwd => { fs.writeFileSync(at(cwd), 'the agent\'s work\n'); fs.writeFileSync(Buffer.concat([Buffer.from(cwd + path.sep), guarded]), 'PRIVATE KEY\n'); };
  const other = await copy({ work: 'note' });
  const shown = await service.call('agents.proposal', { agentId: other.agentId }, owner);
  assert.deepEqual([shown.files, shown.omittedProtected], [[{ status: 'A', path: 'note.txt' }, { status: 'A', path: said }], 1]);
  assert.ok(shown.stdout.includes('\n[Not in this diff: ' + said + '. Their names are not UTF-8'), shown.stdout);
  assert.ok(!shown.stdout.includes('PRIVATE KEY') && !shown.stdout.includes('the agent\'s work'), shown.stdout);
  await assert.rejects(service.call('agents.apply', { agentId: other.agentId }, owner), { code: 'protected_content' });
});

// What agents.apply says of a copy it keeps for a .git in a folder of the project (entry: src/.git, src/.Git).
const escaped = text => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const keptFor = (c, entry) => new RegExp('In folders of the project, not brought over: ' + escaped(entry) + '\\. Git leaves out a \\.git' + (['win32', 'darwin'].includes(process.platform) ? ' \\(here whatever the case of its name\\)' : '') +
  ', with all it holds; and a new file in such a folder whose name Git refuses \\(as git~1\\) is not looked for there, so it may not be brought over either\\. The copy it came from stays, with them and its branch: look at them there \\(' + escaped(c.root) + '\\)');

test('a .git its agent left in a folder of the project, which Git goes into as the project\'s and leaves out with all it holds (a repository with commits of its own; on Windows and macOS a .Git of its files too), keeps its copy when its work is applied, and that is said', { timeout: 120000 }, async t => {
  let plant = () => {};
  const { service, root, copy } = await fixture(t, { during: cwd => plant(cwd) });
  // A repository its agent made in src, a folder of the project: with a commit of a file of its own there, which the project
  // gets all the same, or with a commit of nothing, its only work.
  for (const [work, file] of [['note', 'mine.txt'], ['none', null]]) {
    let made = null;
    plant = cwd => {
      const folder = path.join(cwd, 'src');
      git(folder, 'init', '--quiet', '-b', 'mine');
      if (file) { fs.writeFileSync(path.join(folder, file), 'its own\n'); git(folder, 'add', file); }
      git(folder, 'commit', '--quiet', '--allow-empty', '-m', 'its own');
      made = git(folder, 'rev-parse', 'HEAD').trim();
    };
    const c = await copy({ work });
    const applied = await service.call('agents.apply', { agentId: c.agentId }, owner);
    assert.deepEqual([applied.applied, applied.files, applied.copyLeft, applied.notLookedInto], file ? [true, ['note.txt', 'src/' + file], true, undefined] : [false, [], true, undefined]);
    assert.match(applied.note, keptFor(c, 'src/.git'));
    if (!file) assert.match(applied.note, /^The agent changed nothing else\. /);
    assert.deepEqual([fs.existsSync(c.root), git(path.join(c.cwd, 'src'), 'rev-parse', 'HEAD').trim()], [true, made]);
  }
  // On Windows and macOS, a folder of its files named .Git, which Git takes for a .git: the copy is not thrown away with
  // them either, beside another file of its work, or as its only work. Nor is it by copies.discard.
  if (!['win32', 'darwin'].includes(process.platform)) return;
  for (const file of ['b.js', null]) {
    plant = cwd => {
      fs.mkdirSync(path.join(cwd, 'src', '.Git')); fs.writeFileSync(path.join(cwd, 'src', '.Git', 'x.txt'), 'the agent\'s work\n');
      if (file) fs.writeFileSync(path.join(cwd, 'src', file), 'const b = 2;\n');
    };
    const c = await copy({ work: 'none' });
    const listed = (await service.call('copies.list', {}, owner)).items.find(item => item.agentId === c.agentId);
    assert.equal(listed.left?.code, 'work_unknown');
    assert.ok(listed.left.message.startsWith('What it holds cannot be told: src in it is a repository of its own (its .Git is a folder): '), listed.left.message);
    const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 0 }, owner);
    assert.deepEqual([done.discarded, done.left.map(item => item.code)], [[], ['work_unknown']]);
    const applied = await service.call('agents.apply', { agentId: c.agentId }, owner);
    assert.deepEqual([applied.applied, applied.files, applied.copyLeft], file ? [true, ['src/' + file], true] : [false, [], true]);
    assert.match(applied.note, keptFor(c, 'src/.Git'));
    assert.deepEqual([fs.readFileSync(path.join(c.cwd, 'src', '.Git', 'x.txt'), 'utf8'), fs.existsSync(path.join(root, 'src', '.Git'))], ['the agent\'s work\n', false]);
  }
});

test('a folder of the project whose files its agent took out, and in which it made a .git, is gone into by no Git once they are out of the index: its work is shown after its turn, counted for Mesh, shown and applied in time, its copy kept, and a file there that Git did not take is not said to be applied', { timeout: 120000 }, async t => {
  // In its turn the agent takes src/a.js out (the one file of the project in src) and makes a .git in src: off Windows one
  // whose HEAD is a pipe nothing writes to, so that Git that looks whether src is a repository waits there (the trace does
  // not show that look); on Windows the Git directory of a repository. Off Windows also a file in src/git~1, which Git
  // refuses on every system. (On Windows, where the system gives short names, as on GitHub's runner, git~1 there is the
  // short name of src/.git.)
  const pipe = process.platform !== 'win32';
  let library;
  const during = cwd => {
    const src = path.join(cwd, 'src');
    fs.rmSync(path.join(src, 'a.js'));
    if (pipe) { fs.mkdirSync(path.join(src, '.git')); assert.equal(spawnSync('mkfifo', [path.join(src, '.git', 'HEAD')]).status, 0); }
    else fs.cpSync(path.join(library, '.git'), path.join(src, '.git'), { recursive: true });
    if (pipe) { fs.mkdirSync(path.join(src, 'git~1')); fs.writeFileSync(path.join(src, 'git~1', 'x.txt'), 'the agent\'s work\n'); }
  };
  const { service, root, copy } = await fixture(t, { during, prepare: ({ temp }) => {
    library = path.join(temp, 'library'); fs.mkdirSync(library);
    git(library, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(library, 'lib.txt'), 'v1\n'); git(library, 'add', '.'); git(library, 'commit', '--quiet', '-m', 'lib v1');
  } });
  const trace = gitTrace(t);
  const timed = async (what, run) => {
    const started = Date.now();
    try { return await run(); } finally { assert.ok(Date.now() - started < 8000, what + ' took ' + (Date.now() - started) + ' ms'); }
  };
  trace.on();
  const c = await timed('agents.delegate', () => copy({ work: 'note' }));
  const counted = await timed('the result for Mesh', () => Object.assign(Object.create(MeshBridge.prototype), { service }).result({ agentId: c.agentId }, { jobId: c.delegated.jobId }));
  const proposed = await timed('agents.proposal', () => service.call('agents.proposal', { agentId: c.agentId }, owner));
  const applied = await timed('agents.apply', () => service.call('agents.apply', { agentId: c.agentId }, owner));
  trace.off();
  assert.deepEqual(trace.ranIn([path.join(c.cwd, 'src')]), [], 'DevMate\'s Git ran in src');
  const work = [['A', 'note.txt'], ['D', 'src/a.js']];
  assert.deepEqual([c.delegated.proposedFiles, counted.changedFiles, proposed.files], [work.map(([status, file]) => status + ' ' + file), 2, work.map(([status, file]) => ({ status, path: file }))]);
  // Applied, with no word of src/git~1/x.txt, which is not: the copy stays, and why is said.
  assert.deepEqual([applied.applied, applied.files, applied.copyLeft], [true, ['note.txt', 'src/a.js'], true]);
  assert.match(applied.note, keptFor(c, 'src/.git'));
  assert.deepEqual([fs.readFileSync(path.join(root, 'note.txt'), 'utf8').trim(), fs.existsSync(path.join(root, 'src', 'a.js')), fs.existsSync(path.join(root, 'src', 'git~1')), fs.existsSync(c.root)], ['Write the note', false, false, true]);
  if (!pipe) return;
  assert.equal(fs.readFileSync(path.join(c.cwd, 'src', 'git~1', 'x.txt'), 'utf8'), 'the agent\'s work\n');
  // (Git that lists the new files of the copy as its index is now, with nothing of src in it, looks whether src is a
  // repository, and waits there until it is ended.)
  assert.equal(spawnSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: c.cwd, timeout: 3000 }).error?.code, 'ETIMEDOUT', 'Git that looks into src waits there');
});

test('a copy the owner locked (git worktree lock) is not thrown away, by copies.discard or agents.discard, until it is unlocked; a branch Git does not delete is said to stay', { timeout: 120000 }, async t => {
  const { service, temp, root, copy } = await fixture(t);
  const locked = await copy({ work: 'none', daysOld: 10 }), elsewhere = await copy({ work: 'none', daysOld: 10 });
  git(root, 'worktree', 'lock', '--reason', 'keep this one', locked.root);
  const preview = (await service.call('copies.list', { olderThanDays: 7 }, owner)).items.find(item => item.agentId === locked.agentId);
  const message = 'It is locked (git worktree lock: "keep this one"): DevMate does not throw it away. To have it thrown away, unlock it first: git worktree unlock "' + locked.root + '".';
  assert.deepEqual([preview.locked, preview.left?.code, preview.left?.message], ['keep this one', 'locked', message]);
  assert.match(preview.summary, /, locked, branch /);
  const done = await service.call('copies.discard', { agentIds: [locked.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded, done.left.map(item => [item.code, item.message])], [[], [['locked', message]]]);
  await assert.rejects(service.call('agents.discard', { agentId: locked.agentId }, owner), { code: 'locked' });
  assert.deepEqual([fs.existsSync(locked.root), hasBranch(root, locked.branch), service.store.get('agent', locked.agentId).isolated.settled], [true, true, undefined]);
  git(root, 'worktree', 'unlock', locked.root);
  await service.call('agents.discard', { agentId: locked.agentId }, owner);
  assert.deepEqual([fs.existsSync(locked.root), hasBranch(root, locked.branch)], [false, false]);
  // The work of a locked one is applied all the same; the copy stays, and the answer says so.
  const noted = await copy();
  git(root, 'worktree', 'lock', noted.root);
  const applied = await service.call('agents.apply', { agentId: noted.agentId }, owner);
  assert.deepEqual([applied.applied, applied.copyLeft, fs.readFileSync(path.join(root, 'note.txt'), 'utf8').trim(), fs.existsSync(noted.root), hasBranch(root, noted.branch)], [true, true, 'Write the note', true, true]);
  assert.match(applied.note, /The copy it came from was not removed: The owner locked this copy with git worktree lock, so it stays, with its branch\. To throw it away, unlock it first: git worktree unlock "/);
  // The branch of the other one is checked out in a worktree of the owner's too: Git does not delete it, and the answer,
  // and devmate copies discard, say that it stays, and why.
  git(root, 'worktree', 'add', '--quiet', '--force', path.join(temp, 'owners'), elsewhere.branch);
  const clientFactory = () => ({ call: (operation, input) => service.call(operation, input, owner) });
  const agreed = terminal(['y']);
  let said = '';
  assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', path.join(temp, 'instance')], { stdin: agreed.stdin, stdout: agreed.stdout, stderr: { write: text => { said += text; } }, env: {}, clientFactory }), 0, said);
  assert.match(agreed.shown(), new RegExp('Thrown away: the copy of ' + elsewhere.agentId + '\\. The branch ' + elsewhere.branch + ' stays in the project\'s repository: Git did not delete it \\(.+\\)\\. When it is not needed, remove it there: git branch -D ' + elsewhere.branch));
  assert.doesNotMatch(agreed.shown(), /with its branch/);
  assert.deepEqual([fs.existsSync(elsewhere.root), hasBranch(root, elsewhere.branch)], [false, true]);
});

test('a copy holding a junction to a folder outside it is thrown away whole, the junction as a link: what it points to stays (Windows)', { skip: process.platform !== 'win32' }, async t => {
  const { service, temp, copy } = await fixture(t);
  const c = await copy({ work: 'none', daysOld: 10 });
  // As pnpm links installed packages: a junction in the copy's node_modules, ignored, to a folder outside the copy.
  const outside = path.join(temp, 'store', 'left-pad'); fs.mkdirSync(outside, { recursive: true }); fs.writeFileSync(path.join(outside, 'index.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(c.cwd, '.gitignore'), 'node_modules\n'); git(c.cwd, 'add', '.gitignore'); commitAt(c.cwd, 'ignore', c.at);
  fs.mkdirSync(path.join(c.cwd, 'node_modules'));
  const made = spawnSync('cmd', ['/c', 'mklink', '/J', path.join(c.cwd, 'node_modules', 'left-pad'), outside], { encoding: 'utf8', windowsHide: true });
  assert.equal(made.status, 0, made.stderr);
  touch(path.join(c.cwd, 'src'), c.at); fs.lutimesSync(path.join(c.cwd, 'node_modules', 'left-pad'), c.at, c.at); fs.utimesSync(path.join(c.cwd, 'node_modules'), c.at, c.at);
  fs.utimesSync(path.join(c.cwd, '.gitignore'), c.at, c.at); fs.utimesSync(c.cwd, c.at, c.at);
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded.map(item => item.agentId), done.left], [[c.agentId], []]);
  assert.equal(fs.existsSync(c.root), false);
  assert.equal(fs.readFileSync(path.join(outside, 'index.js'), 'utf8'), 'module.exports = 1;\n');
});

test('devmate copies discard makes a call again with its operation ID where no answer came in time, says that it goes on, and never that it failed', { timeout: 120000 }, async t => {
  const { temp } = await fixture(t);
  const ids = Array.from({ length: 25 }, (_, index) => 'agent-' + String(index).padStart(3, '0'));
  const listed = { total: ids.length, items: ids.map(agentId => ({ agentId, state: 'kept', root: path.join(temp, 'copies', 'copy-' + agentId), summary: 'last used 9 days ago' })) };
  const run = async unanswered => {
    const calls = [];
    // A runtime that does not answer the first and the third call in time (the wait ran out, or the connection gave
    // up), and answers each when it is made again with the same operation ID.
    const clientFactory = () => ({ call: async (operation, input) => {
      calls.push([operation, input]);
      if (operation === 'copies.list') return listed;
      const sent = calls.filter(([name]) => name === 'copies.discard').length;
      if (sent === 1 || sent === 4) throw unanswered();
      return { discarded: input.agentIds.map(agentId => ({ agentId, discarded: true, branch: 'devmate/copy-' + agentId })), left: [] };
    } });
    const agreed = terminal(['y']);
    let said = '';
    const code = await main(['copies', 'discard', '--older-than', '7', '--instance', path.join(temp, 'instance')], { stdin: agreed.stdin, stdout: agreed.stdout, stderr: { write: text => { said += text; } }, env: {}, clientFactory });
    return { code, said, shown: agreed.shown(), sent: calls.filter(([name]) => name === 'copies.discard').map(([, input]) => input) };
  };
  for (const unanswered of [() => Object.assign(new Error('DevMate runtime did not answer in time.'), { code: 'RUNTIME_TIMEOUT' }),
    () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('Headers Timeout Error'), { code: 'UND_ERR_HEADERS_TIMEOUT' }) })]) {
    const { code, said, shown, sent } = await run(unanswered);
    assert.equal(code, 0, said);
    // Three calls of ten, ten and five; the first and the third made twice, with the same input and operation ID.
    assert.deepEqual(sent.map(input => input.agentIds.length), [10, 10, 10, 5, 5]);
    assert.deepEqual([sent[1], sent[4]], [sent[0], sent[3]]);
    assert.deepEqual(new Set(sent.map(input => input.operationId)).size, 3);
    assert.ok(sent.every(input => /^copies-discard-[0-9a-f-]{36}$/.test(input.operationId)));
    assert.equal(said.match(/^Still throwing away copy-agent-\d{3}(, copy-agent-\d{3})*\.\.\.$/gm).length, 2);
    assert.doesNotMatch(said + shown, /fail/i);
    assert.equal(shown.match(/^Thrown away: the copy of agent-\d{3}, with its branch /gm).length, 25);
  }
});

test('devmate copies discard says that the runtime stopped while it threw copies away, and which calls were not sent, without saying they failed', { timeout: 120000 }, async t => {
  const { temp } = await fixture(t);
  const ids = Array.from({ length: 25 }, (_, index) => 'agent-' + String(index).padStart(3, '0'));
  for (const stopped of [() => Object.assign(new Error('DevMate runtime is not running (nothing answers on its recorded port). Start it with: devmate start'), { code: 'RUNTIME_STOPPED' }),
    () => Object.assign(new Error('This operation was interrupted. Inspect its result before creating a new operation.'), { code: 'outcome_unknown' })]) {
    const sent = [];
    const clientFactory = () => ({ call: async (operation, input) => {
      if (operation === 'copies.list') return { total: ids.length, items: ids.map(agentId => ({ agentId, state: 'kept', root: path.join(temp, 'copies', 'copy-' + agentId), summary: 'last used 9 days ago' })) };
      sent.push(input);
      if (sent.length === 2) throw Object.assign(new Error('DevMate runtime did not answer in time.'), { code: 'RUNTIME_TIMEOUT' });
      if (sent.length === 3) throw stopped();
      return { discarded: input.agentIds.map(agentId => ({ agentId, discarded: true, branch: 'devmate/copy-' + agentId })), left: [] };
    } });
    const agreed = terminal(['y']);
    let said = '';
    assert.equal(await main(['copies', 'discard', '--older-than', '7', '--instance', path.join(temp, 'instance')], { stdin: agreed.stdin, stdout: agreed.stdout, stderr: { write: text => { said += text; } }, env: {}, clientFactory }), 1);
    assert.equal(agreed.shown().match(/^Thrown away: /gm).length, 10);
    assert.match(said, /The runtime stopped while it threw away copy-agent-010, .*copy-agent-019\. Which of them went is not known yet: devmate copies shows what is left, and the 5 after them were not sent\./);
    assert.doesNotMatch(said, /fail/i);
  }
});

test('devmate copies takes a number of days from 0 to 3650, as copies.list and copies.discard do', async t => {
  const { service, temp } = await fixture(t);
  const asked = [];
  const clientFactory = () => ({ call: async (operation, input) => { asked.push([operation, input.olderThanDays]); return service.call(operation, input, owner); } });
  let said = '';
  const stderr = { write: text => { said += text; } };
  for (const days of ['3651', '9999', '-1', '1.5']) {
    said = '';
    assert.equal(await main(['copies', '--older-than', days, '--instance', path.join(temp, 'instance')], { stdout: { write: () => {}, isTTY: false }, stderr, env: {}, clientFactory }), 1, days);
    assert.match(said, /--older-than is a number of days, from 0 to 3650/, days);
  }
  assert.deepEqual(asked, []);
  assert.equal(await main(['copies', '--older-than', '3650', '--instance', path.join(temp, 'instance')], { stdout: { write: () => {}, isTTY: false }, stderr, env: {}, clientFactory }), 0, said);
  assert.deepEqual(asked, [['copies.list', 3650]]);
  await assert.rejects(service.call('copies.list', { olderThanDays: 3651 }, owner), { code: 'invalid_input' });
});

test('runtime.doctor says the copies one by one only to the owner at this computer: a connected client, with full access too, is told how many there are', async t => {
  const { service, copy } = await fixture(t);
  const c = await copy({ work: 'none', daysOld: 10 });
  service.setAccessProfile('full');
  await assert.rejects(service.call('copies.list', {}, connected), { code: 'forbidden' });
  const remote = await service.call('runtime.doctor', {}, connected);
  assert.equal(remote.copies, undefined);
  assert.deepEqual(remote.checks.filter(check => check.id.startsWith('copies')).map(check => check.id), ['copies']);
  assert.doesNotMatch(JSON.stringify(remote), new RegExp(c.agentId + '|' + path.basename(c.root)));
  const own = await service.call('runtime.doctor', {}, owner);
  assert.deepEqual([own.copies.total, own.checks.filter(check => check.id.startsWith('copies.')).length], [1, 1]);
});

test('the doctor looks at the copies with Git within its few seconds too', async t => {
  const { service, copy } = await fixture(t);
  await copy({ work: 'none', daysOld: 10 });
  const look = service.workspace.copyChanges, given = [];
  t.after(() => { service.workspace.copyChanges = look; });
  // Git that takes ten seconds over a copy, unless it is stopped sooner (its timeoutMs).
  service.workspace.copyChanges = async (project, copied, { timeoutMs }) => { given.push(timeoutMs); await new Promise(resolve => setTimeout(resolve, Math.min(timeoutMs, 10000))); return null; };
  const started = Date.now(), doctor = await service.call('runtime.doctor', {}, owner);
  assert.ok(Date.now() - started < 8000, 'the doctor answered after ' + (Date.now() - started) + ' ms');
  assert.ok(given.length === 1 && given[0] <= 3000, String(given));
  assert.equal(doctor.copies.items[0].left.code, 'not_looked_at');
});

test('a copy is not taken for a folder no agent names where its record spells the folder otherwise (Windows)', { skip: process.platform !== 'win32' }, async t => {
  const { service, copy } = await fixture(t);
  const c = await copy({ work: 'none' });
  const other = c.root.replace(/copy-[0-9a-f]{12}$/, name => name.toUpperCase()).replace(/^[a-z]:/i, drive => drive === drive.toUpperCase() ? drive.toLowerCase() : drive.toUpperCase());
  assert.notEqual(other, c.root);
  service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.isolated.root',?) WHERE id=?").run(other, c.agentId);
  const listed = await service.call('copies.list', {}, owner);
  assert.deepEqual(listed.items.map(item => [item.agentId, item.state]), [[c.agentId, 'kept']]);
});
