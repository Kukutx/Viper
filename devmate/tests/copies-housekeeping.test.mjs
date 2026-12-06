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
const ago = days => new Date(Date.now() - days * DAY_MS - 60000);
// Every file and folder in a folder (the folder itself included) as last changed at that time.
function touch(folder, at) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) touch(full, at); else fs.utimesSync(full, at, at);
  }
  fs.utimesSync(folder, at, at);
}
async function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-copies-'));
  const root = path.join(temp, 'project'); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = 1;\n');
  git(root, 'init', '--quiet', '-b', 'main'); git(root, 'add', '.'); git(root, 'commit', '--quiet', '-m', 'first');
  const cwds = [];
  // An agent stand-in that writes one file where it was started (its copy) when it is asked to, and is done.
  const adapterFactory = options => ({
    async start() { cwds.push(options.cwd); return { sessionId: 'native-' + cwds.length, model: 'fixture', capabilities: { steer: false, approvals: true, mcp: true } }; },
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
    if (work === 'committed') {
      git(cwd, 'add', 'note.txt');
      const dated = spawnSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'the agent\'s own'],
        { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_AUTHOR_DATE: at.toISOString(), GIT_COMMITTER_DATE: at.toISOString() } });
      assert.equal(dated.status, 0, dated.stderr);
    }
    if (daysOld) {
      service.store.db.prepare("UPDATE entities SET data=json_set(data,'$.createdAt',?) WHERE id=?").run(at.toISOString(), agent.id);
      turnAt(agent.id, at); touch(cwd, at);
    }
    return { agentId: agent.id, root: agent.isolated.root, branch: agent.isolated.branch, cwd };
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
