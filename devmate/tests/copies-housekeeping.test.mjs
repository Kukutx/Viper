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
async function fixture(t, { startGate = null, prepare = null } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-copies-'));
  const root = path.join(temp, 'project'); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = 1;\n');
  git(root, 'init', '--quiet', '-b', 'main'); git(root, 'add', '.'); git(root, 'commit', '--quiet', '-m', 'first');
  prepare?.({ temp, root });
  const cwds = [];
  // An agent stand-in that writes one file where it was started (its copy) when it is asked to, and is done.
  const adapterFactory = options => ({
    async start() { cwds.push(options.cwd); if (startGate) await startGate.promise; return { sessionId: 'native-' + cwds.length, model: 'fixture', capabilities: { steer: false, approvals: true, mcp: true } }; },
    async send({ text }) { if (text.startsWith('Write')) fs.writeFileSync(path.join(options.cwd, 'note.txt'), text + '\n'); return { status: 'completed', text: 'done', native: {} }; },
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
  // ago (its record, its turns, its files and folders, its commit).
  const copy = async ({ work = 'note', daysOld = 0 } = {}) => {
    const done = await service.call('agents.delegate', { projectId: project.id, provider: 'codex', prompt: work === 'none' ? 'Look only' : 'Write the note', isolate: true, waitMs: 20000 }, owner);
    assert.equal(done.settled, true);
    const cwd = cwds.at(-1), agent = service.store.get('agent', done.agentId), at = ago(daysOld);
    if (work === 'committed') { git(cwd, 'add', 'note.txt'); commitAt(cwd, 'the agent\'s own', at); }
    if (daysOld) {
      service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.createdAt',?) WHERE id=?").run(at.toISOString(), agent.id);
      turnAt(agent.id, at); touch(cwd, at);
    }
    return { agentId: agent.id, root: agent.isolated.root, branch: agent.isolated.branch, cwd, at };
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
      'Once you know that nothing of it runs there any more, throw it away on its own: devmate agents.discard --json \'{"agentId":"' + c.agentId + '"}\'.');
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

test('a copy with submodules initialized in it is left while one of them holds commits none of its remote branches has, or changes not committed, whatever the repository says to ignore', async t => {
  let library;
  const { service, root, copy } = await fixture(t, { prepare: ({ temp, root }) => {
    library = path.join(temp, 'library'); fs.mkdirSync(library);
    git(library, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(library, 'lib.txt'), 'v1\n'); git(library, 'add', '.'); git(library, 'commit', '--quiet', '-m', 'lib v1');
    git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', library, 'lib'); git(root, 'commit', '--quiet', '-m', 'add lib');
  } });
  const committed = await copy({ work: 'none', daysOld: 10 }), changed = await copy({ work: 'none', daysOld: 10 }), clean = await copy({ work: 'none', daysOld: 10 });
  for (const item of [committed, changed, clean]) git(item.cwd, '-c', 'protocol.file.allow=always', 'submodule', 'update', '--init', '--quiet');
  // An agent commits in the submodule of its copy and records that commit on its branch; another changes a file of it
  // and the repository is told to ignore all of the submodule's changes.
  const inLib = item => path.join(item.cwd, 'lib');
  fs.writeFileSync(path.join(inLib(committed), 'lib.txt'), 'v2 by the agent\n'); git(inLib(committed), 'add', '.'); commitAt(inLib(committed), 'lib v2', committed.at);
  const own = git(inLib(committed), 'rev-parse', 'HEAD').trim();
  git(committed.cwd, 'add', 'lib'); commitAt(committed.cwd, 'take lib v2', committed.at);
  fs.writeFileSync(path.join(inLib(changed), 'lib.txt'), 'changed, not committed\n');
  git(root, 'config', 'submodule.lib.ignore', 'all');
  for (const item of [committed, changed, clean]) touch(item.cwd, item.at);
  const preview = await service.call('copies.list', { olderThanDays: 7 }, owner), of = item => preview.items.find(listed => listed.agentId === item.agentId);
  assert.deepEqual([committed, changed, clean].map(item => [of(item).submoduleWork, of(item).left?.code]), [[1, 'submodule_work'], [1, 'submodule_work'], [0, undefined]]);
  assert.match(of(committed).summary, /, 1 submodule\(s\) with work that is nowhere else, /);
  assert.ok(of(changed).left.message.startsWith('1 submodule(s) initialized in it hold commits that none of their remote branches has, or changes not committed: they would be lost with it, Git directories and all. Its work: '));
  const done = await service.call('copies.discard', { agentIds: [committed.agentId, changed.agentId, clean.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded.map(item => item.agentId), done.left.map(item => [item.agentId, item.code])], [[clean.agentId], [[committed.agentId, 'submodule_work'], [changed.agentId, 'submodule_work']]]);
  // The work is where it was; the clean one is gone, Git directories of its submodule and all.
  assert.equal(git(inLib(committed), 'rev-parse', 'HEAD').trim(), own);
  assert.equal(fs.readFileSync(path.join(inLib(changed), 'lib.txt'), 'utf8'), 'changed, not committed\n');
  assert.deepEqual([fs.existsSync(clean.root), fs.existsSync(path.join(root, '.git', 'worktrees', path.basename(clean.root)))], [false, false]);
});

test('a submodule of a copy is looked at only through the Git directory the project keeps for it: one its agent points at a repository of its own making runs nothing of that repository', async t => {
  let library;
  const { service, temp, copy } = await fixture(t, { prepare: ({ temp, root }) => {
    library = path.join(temp, 'library'); fs.mkdirSync(library);
    git(library, 'init', '--quiet', '-b', 'main'); fs.writeFileSync(path.join(library, 'lib.txt'), 'v1\n'); git(library, 'add', '.'); git(library, 'commit', '--quiet', '-m', 'lib v1');
    git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', library, 'lib'); git(root, 'commit', '--quiet', '-m', 'add lib');
  } });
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
  assert.deepEqual([listed.submoduleWork, listed.left], [0, undefined]);
  const done = await service.call('copies.discard', { agentIds: [c.agentId], olderThanDays: 7 }, owner);
  assert.deepEqual([done.discarded.map(item => item.agentId), fs.existsSync(c.root)], [[c.agentId], false]);
  assert.equal(fs.existsSync(marker), false, 'DevMate\'s Git ran the filter of the repository the agent made');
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
