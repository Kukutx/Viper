import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { AGENT_PROVIDERS } from '../agents/index.mjs';
import { DomainError } from '../store.mjs';
import { mayStillRun } from '../mesh/store.mjs';
import { anyStillThere } from '../platform/owned-process.mjs';
import { CANNOT_TELL, folderSize, resolveProjectPath } from '../workspace.mjs';
import { actor, id, listOptions, mutation, named as quoted, ownerCommand, projectPath, projectScope, text, waitMs, workflowScope } from './shared.mjs';

// Handing a task to a coding agent, up to the point where it is handed over (waiting for it is the caller's): the
// project and its folder, the checks that refuse it before anything is made, the copy of the project it asked for,
// and the task. agents.delegate comes this way for the owner and for a connected client (sender), and so does the
// Mesh bridge for an attempt that holds its start grant (mesh: the attempt; mesh.before(step) looks once more whether
// its task was canceled, before the copy is made and before the agent is). A copy that was made for a task that could
// not be handed over is removed again. Returns what was started and the copy.
export async function submitDelegation(service, args, sender, { mesh } = {}) {
  const project = service.project(args.projectId, { write: true });
  // Before a workflow, an agent or a question to the owner is made for it: a folder that is not there.
  resolveProjectPath(project);
  const { waitMs: _wait, operationId: _operation, isolate, ...task } = args;
  if (args.agentId && service.store.get('agent', args.agentId).isolated?.settled) throw new DomainError('agent_finished', 'The work of this agent was ' + service.store.get('agent', args.agentId).isolated.settled + ' and its copy is gone. Start a new agent for the next task.');
  if (isolate && args.agentId) throw new DomainError('invalid_input', 'isolate is chosen when an agent is started. An agent that continues keeps working where it started.');
  // Refused before a copy is made for it: where delegation is off, and where the owner already has as many tasks
  // to answer as may wait. (A copy that was made for a task the owner then does not allow is removed with it.)
  service.agents.offered(sender);
  if (isolate && service.agents.asks(null, sender)) service.agents.backlog(1);
  mesh?.before('copy');
  const isolated = isolate ? await service.workspace.isolate(project, 'copy-' + randomBytes(6).toString('hex')) : null;
  // The task is handed over first; waiting for it is separate, so giving up on the wait never withdraws the task.
  let started;
  try {
    mesh?.before('start');
    started = await service.agents.delegate({ ...task, waitMs: 0, ...(isolated ? { isolated: { root: isolated.root, branch: isolated.branch, base: isolated.base } } : {}) }, sender, { mesh });
  } catch (error) { if (isolated) await service.workspace.discardProposal(project, isolated).catch(() => {}); throw error; }
  return { started, isolated };
}

const DAY_MS = 86400000;
// The longest the copies are looked at: by copies.list all at once (budgetMs, up to this), and by copies.discard each
// before it goes. A copy where an agent installed dependencies takes a while; one not looked at in full by then is left.
const LOOK_MS = 120000;
// A size as a person reads it.
export const bytesText = bytes => bytes < 1024 ? bytes + ' B' : bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : bytes < 1073741824 ? (bytes / 1048576).toFixed(1) + ' MiB' : (bytes / 1073741824).toFixed(1) + ' GiB';
const agoText = ms => ms < DAY_MS ? 'less than a day ago' : Math.floor(ms / DAY_MS) + (ms < 2 * DAY_MS ? ' day ago' : ' days ago');
const LEFT_FIX = 'DevMate has no agent that works in it any more, and does not remove it: when no program uses the folder, delete it, then in the project run "git worktree prune" and, where its branch is not needed, "git branch -D <branch>".';
// What the owner does with one copy that the throwing away of old ones leaves: look at its work, then apply or discard it.
const ONE_BY_ONE = id => 'Its work: devmate agents.proposal --json \'{"agentId":"' + id + '"}\'. To throw this one away all the same, with all that is only in it: devmate agents.discard --json \'{"agentId":"' + id + '"}\'.';
const COPY = Symbol('copy');
const projectOf = (service, projectId) => { try { return service.project(projectId); } catch { return null; } };
// A folder as it is told apart from others: on Windows two spellings of one folder are one folder (as Git's worktree
// records are compared, workspace.mjs copyGitDir).
const folderKey = folder => { const resolved = path.resolve(folder); return process.platform === 'win32' ? resolved.toLowerCase() : resolved; };
// What keeps an agent's copy in use now, or null: its work being applied or thrown away; its agent's session starting,
// at a task, or ending (its process not yet seen to end); a task of the agent that waits to run, for the owner's word,
// or runs; a turn of it whose outcome is not known and whose process was not seen to end (store.unconfirmedTurns: the
// runtime stopped during it, for one); the attempt of a Mesh task the agent is for, while its agent may still run (as the
// Mesh counts it, mayStillRun: not over, or over without its process seen to stop). An agent that is idle, its process
// up, does not: the copy goes the way agents.discard ends it. why: what it is; after: what the owner does about it where
// only they can tell that it is over (agents.stopped, mesh stopped), after which the copy goes as any other: its branch
// stays where it holds commits of its own.
function busyWith(service, agent) {
  const settling = service.agents.settling.get(agent.id);
  if (settling) return { why: 'its work is being ' + settling + ' now' };
  const session = service.agents.sessions.get(agent.id);
  if (session?.current || session?.draining) return { why: 'its agent is at work in it' };
  if (session?.stopped) return { why: 'its agent\'s process is ending' };
  if (session && !session.ready) return { why: 'its agent is starting' };
  if (service.store.openDeliveries(agent.id)) return { why: 'a task of its agent waits or runs' };
  if (service.store.unconfirmedTurns(agent.id).length) return { why: 'a task of its agent ended without its process being seen to end (the runtime stopped during it, for one), so the process may still be at work there',
    after: 'Once you know that nothing of it runs there any more, say so: devmate agents.stopped --json \'{"agentId":"' + agent.id + '"}\'. It is then thrown away as the others are, its branch kept where it holds commits of its own.' };
  const attempt = agent.meshAttemptId ? service.mesh?.hub?.attempt(agent.meshAttemptId) : null;
  if (attempt && mayStillRun(attempt)) return attempt.phase !== 'ended' ? { why: 'its Mesh task is under way' }
    : { why: 'its Mesh task ended without its agent being seen to stop, so the agent may still be at work there', after: 'Once you checked that it no longer runs: devmate mesh stopped ' + attempt.taskId + '.' };
  return null;
}
// A copy as an agent's record has it, before it is looked at.
function copyItem(service, agent) {
  return inUse(service, agent, { agentId: agent.id, projectId: agent.projectId, root: agent.isolated.root, branch: agent.isolated.branch, createdAt: agent.createdAt, lastTurnAt: service.store.lastTurnOf(agent.id),
    state: agent.isolated.settled ? 'left' : 'kept', ...(agent.isolated.settled ? { settled: agent.isolated.settled } : {}), mesh: !!agent.meshAttemptId,
    missing: !fs.existsSync(agent.isolated.root), [COPY]: agent.isolated });
}
// What uses it now (busyWith), said of it: busy, busyWith, and what the owner does about it (AFTER).
const AFTER = Symbol('after');
function inUse(service, agent, item) {
  const busy = busyWith(service, agent);
  delete item.busyWith;
  return Object.assign(item, { busy: !!busy, ...(busy ? { busyWith: busy.why } : {}), [AFTER]: busy?.after ?? null });
}
// A copy looked at, all of it by until: its folder (how much room it takes, and when anything in it was last changed:
// sizeOf) and, beside that, Git (lookWithGit). What was not looked at in full by then is said so (sizeComplete,
// gitComplete) and not taken as known.
const sizeOf = async (item, until) => item.missing ? { sizeBytes: 0, sizeComplete: true, newestMs: null } : folderSize(item.root, until);
// With Git, each call bounded by until: whose project it is, the commits only its branch holds (ownCommits), and what of
// its work is not in the project (copyChanges: files changed and not applied, of those not committed, commits on no
// branch, a Git operation under way, when its latest commit was made).
async function lookWithGit(service, item, until) {
  const project = item.projectId ? projectOf(service, item.projectId) : null;
  item.project = project?.name ?? null;
  const time = () => Math.floor(until - Date.now()), bounded = () => ({ timeoutMs: Math.max(1, Math.min(30000, time())) });
  const wanted = project && item.state === 'kept' && !item.missing;
  if (project && time() <= 0) { item.ownCommits = null; item.gitComplete = !wanted; return null; }
  const [own, changes] = await Promise.all([project ? service.workspace.ownCommits(project, item.branch, bounded()) : null,
    wanted ? service.workspace.copyChanges(project, item[COPY], { ...bounded(), until }) : null]);
  item.ownCommits = own;
  // (A Git call stopped at its time ends a few milliseconds either side of it: one that said nothing then ran out of it.)
  if (wanted) item.gitComplete = changes !== null || Date.now() < until - 25;
  return changes;
}
// When it was last used (lastUsedAt) is the latest of: when it was made, when its agent last had a turn going (the jobs
// of its turns: what the runtime records of each turn, which a restart of the runtime leaves as it was), when anything in
// its folder was last changed (its files and folders, however they were changed: by its agent, by the owner or by a
// program left running there), and when its latest commit was made. olderThan, of copies.list and copies.discard alike,
// goes by it.
function lookedAt(item, size, changes) {
  Object.assign(item, size);
  if (item.state === 'kept') Object.assign(item, { unappliedFiles: changes?.unappliedFiles ?? null, uncommittedFiles: changes?.uncommittedFiles ?? null, offBranch: changes?.offBranch ?? null,
    operation: changes?.operation ?? null, submodules: changes?.submodules ?? null, locked: changes?.locked ?? null, [CANNOT_TELL]: changes?.[CANNOT_TELL] ?? null });
  const used = Math.max(...[Date.parse(item.createdAt), Date.parse(item.lastTurnAt), item.newestMs, changes?.committedAt].filter(Number.isFinite));
  item.lastUsedAt = new Date(used).toISOString();
  delete item.newestMs;
  return item;
}
async function lookAt(service, item, until) {
  const [size, changes] = await Promise.all([sizeOf(item, until), lookWithGit(service, item, until)]);
  return lookedAt(item, size, changes);
}
// Whether the throwing away of old copies (copies.discard) leaves a kept copy, and why: the same rule for the list the
// owner sees first and for the throwing away. What would be lost with the folder keeps it: changes not committed,
// commits on no branch, a Git operation under way; so does not knowing that, as of a copy with submodules initialized in
// it (DevMate runs no Git in them). So does a lock the owner put on it. Each such copy is still the owner's to look at
// and discard on its own (ONE_BY_ONE).
function leftBecause(item, olderThanDays, now = Date.now()) {
  const why = (code, message) => ({ code, message: message + (['not_older', 'agent_busy', 'locked'].includes(code) ? '' : ' ' + ONE_BY_ONE(item.agentId)) });
  if (item.missing) return { code: 'copy_missing', message: 'Its folder is not there (on a drive that is not connected?): once it is back, it can be thrown away.' };
  if (item.busy) return why('agent_busy', 'It is in use: ' + item.busyWith + '.' + (item[AFTER] ? ' ' + item[AFTER] : ''));
  if (item.locked !== null && item.locked !== undefined) return why('locked', 'It is locked (git worktree lock' + (item.locked ? ': "' + item.locked.slice(0, 200) + '"' : '') + '): DevMate does not throw it away. To have it thrown away, unlock it first: git worktree unlock "' + item.root + '".');
  if (!item.sizeComplete || item.gitComplete === false) return why('not_looked_at', 'It could not be looked at in full in time, so when it was last used and what it holds are not known.');
  // (What DevMate would not run Git to tell is said with why: CANNOT_TELL.)
  const untold = () => why('work_unknown', 'What it holds cannot be told: ' + (item[CANNOT_TELL] ?? 'Git could not say') + '.');
  if (item.submodules) return why('submodules', 'What it holds cannot be told: ' + item[CANNOT_TELL] + '.');
  if (item.uncommittedFiles === null) return item[CANNOT_TELL] ? untold() : why('work_unknown', 'Whether it holds changes that are not committed could not be told.');
  if (item.uncommittedFiles > 0) return why('uncommitted_work', 'It holds ' + item.uncommittedFiles + ' changed file(s) that are neither committed nor applied, which would be lost with it.');
  if (item.offBranch > 0) return why('commits_off_branch', 'Its checkout holds ' + item.offBranch + ' commit(s) that no branch, tag or remote branch has (its HEAD is detached), which would be lost with it. To keep them, give them a branch there: git -C "' + item.root + '" branch <name>.');
  if (item.operation) return why('git_operation', 'A Git ' + item.operation + ' is under way in it, which would be lost with it: finish it or give it up there first.');
  if (olderThanDays !== undefined && now - Date.parse(item.lastUsedAt) < olderThanDays * DAY_MS) return why('not_older', 'It was last used ' + agoText(now - Date.parse(item.lastUsedAt)) + ', less than ' + olderThanDays + ' day(s) ago.');
  return null;
}
/**
 * The copies of projects that agents were given (agents_delegate with isolate, every Mesh task) and that are still there,
 * least recently used first: whose project, when it was last used (lastUsedAt, ageDays: see lookedAt), how much room each
 * takes, how many of its files hold work that is not in the project (unappliedFiles, and uncommittedFiles of those: lost
 * with the folder; null where Git could not say), commits only its checkout holds (offBranch), a Git operation under
 * way in it (operation), whether submodules are initialized in it (submodules: DevMate runs no Git in them), whether the owner
 * locked it (locked: the reason given, or null), and how many commits its branch holds that the project's repository has
 * nowhere else (ownCommits: lost with the branch). state: kept (an agent's, until it is applied or discarded), left (applied or
 * discarded, but its folder could not be removed then), or unrecorded (a folder beside them that no agent's record
 * names). busy, busyWith: what uses it now. olderThanDays: only those last used at least that long ago. A kept copy that
 * copies.discard would leave says why (left). All of it is looked at until budgetMs has passed: the folders all at once,
 * and beside that Git, four copies at a time.
 */
export async function listCopies(service, { olderThanDays, budgetMs = 4000 } = {}) {
  const now = Date.now(), until = now + budgetMs, items = [], named = new Set();
  for (const agent of service.store.scan('agent')) {
    if (!agent.isolated?.root) continue;
    named.add(folderKey(agent.isolated.root));
    if (agent.isolated.settled && !fs.existsSync(agent.isolated.root)) continue;
    items.push(copyItem(service, agent));
  }
  // (A folder named as DevMate names a copy, that no agent's record names.)
  const beside = service.workspace.copiesRoot({ controlRoot: service.instanceRoot });
  let entries = [];
  try { entries = fs.readdirSync(beside, { withFileTypes: true }); } catch { /* none were made */ }
  for (const entry of entries) {
    const root = path.join(beside, entry.name);
    if (!entry.isDirectory() || !/^copy-[0-9a-f]{12}$/.test(entry.name) || named.has(folderKey(root))) continue;
    let made = null;
    try { const stat = fs.statSync(root); made = new Date(stat.birthtimeMs || stat.mtimeMs).toISOString(); } catch { continue; }
    items.push({ agentId: null, projectId: null, root, branch: 'devmate/' + entry.name, createdAt: made, lastTurnAt: null, state: 'unrecorded', mesh: false, busy: false, missing: false });
  }
  const sizes = [], changes = [];
  await Promise.all([Promise.all(items.map(async (item, index) => { sizes[index] = await sizeOf(item, until); })),
    (async () => { for (let start = 0; start < items.length; start += 4) await Promise.all(items.slice(start, start + 4).map(async (item, offset) => { changes[start + offset] = await lookWithGit(service, item, until); })); })()]);
  items.forEach((item, index) => lookedAt(item, sizes[index], changes[index]));
  const age = item => now - Date.parse(item.lastUsedAt);
  const chosen = items.filter(item => olderThanDays === undefined || age(item) >= olderThanDays * DAY_MS).sort((a, b) => Date.parse(a.lastUsedAt) - Date.parse(b.lastUsedAt));
  for (const item of chosen) {
    item.ageDays = Math.floor(age(item) / DAY_MS);
    const kept = item.state === 'kept' ? ' (the branch stays when the copy is discarded)' : '';
    const made = now - Date.parse(item.createdAt);
    item.summary = [item.project !== null ? quoted(item.project) : item.state === 'unrecorded' ? 'No agent\'s record names it' : 'Its project is not on the list any more',
      'last used ' + agoText(age(item)) + (Math.floor(made / DAY_MS) !== item.ageDays ? ' (made ' + agoText(made) + ')' : ''),
      item.missing ? 'its folder is not there' : (item.sizeComplete ? '' : 'at least ') + bytesText(item.sizeBytes),
      item.state !== 'kept' || item.missing ? '' : item.unappliedFiles === null ? 'whether it holds work that is not applied could not be told' : !item.unappliedFiles ? 'no change that is not applied'
        : item.unappliedFiles + ' file(s) changed and not applied' + (item.uncommittedFiles ? ', ' + item.uncommittedFiles + ' of them not committed' : ', all of them committed'),
      item.offBranch ? item.offBranch + ' commit(s) on no branch (its HEAD is detached)' : '', item.operation ? 'a Git ' + item.operation + ' under way' : '',
      item.submodules ? 'submodules initialized in it, in which DevMate runs no Git' : '', typeof item.locked === 'string' ? 'locked' : '',
      'branch ' + item.branch + (item.ownCommits === null ? ', whose own commits could not be counted' + kept : item.ownCommits ? ' with ' + item.ownCommits + ' commit(s) of its own' + kept : ' with no commit of its own'),
      item.state === 'left' ? 'its work was ' + item.settled + ', but the folder stayed' : '', item.mesh ? 'a Mesh task\'s' : '', item.busy ? item.busyWith : '',
      item.agentId ? 'agent ' + item.agentId : ''].filter(Boolean).join(', ');
    if (item.state !== 'kept') item.fix = LEFT_FIX.replace('<branch>', item.branch);
    else { const left = leftBecause(item, olderThanDays, now); if (left) item.left = left; }
  }
  return { items: chosen, total: chosen.length, totalBytes: chosen.reduce((sum, item) => sum + item.sizeBytes, 0), ...(olderThanDays !== undefined ? { olderThanDays } : {}) };
}

// Coding agents installed on this computer: one-call delegation for a connected
// model, and the finer session operations the workbench uses.
export function defineAgentOperations(service, add) {
  const model = z.string().max(200).optional();
  add('providers.list', {}, true, 'List the coding agents installed on this computer that agents_delegate can hand a task to (Codex, Claude Code, Gemini CLI, Grok CLI), with their versions. Nothing is started.', () => service.discoverProviders());

  // How an agent is run names programs and credentials on this computer and decides how much may run at once: the
  // owner sets it there, or their client does when they chose full access. It needs no restart.
  const OWNER_SETS_AGENTS = 'Coding agents are set up by the owner on their own computer (' + ownerCommand('providers.configure', '{"provider":"codex","settings":{…}}') + '), or by their connected client when they chose the full access profile.';
  add('providers.settings', { provider: z.enum(AGENT_PROVIDERS).optional() }, true,
    'Read how each coding agent is run: the sessions allowed at once (maxSessions), the time limits of a turn (turnTimeoutMs, turnIdleTimeoutMs, sessionIdleMs), whether it gets the owner\'s MCP servers and API keys (inheritMcpServers, inheritApiKeys), and what was changed while DevMate runs.',
    args => ({ items: AGENT_PROVIDERS.filter(name => !args.provider || name === args.provider).map(name => ({ provider: name,
      settings: { ...service.agents.limits(name), ...(service.agents.providerSettings[name] || {}) }, changed: (service.store.setting('providers.live') || {})[name] || {} })) }),
    { ownerDecision: OWNER_SETS_AGENTS });
  add('providers.configure', { provider: z.enum(AGENT_PROVIDERS), settings: z.record(z.string(), z.unknown()), ...mutation }, false,
    'Change how one coding agent is run, without a restart: maxSessions, turnTimeoutMs, turnIdleTimeoutMs, sessionIdleMs, inheritMcpServers, inheritApiKeys and the other provider settings (providers.settings shows them). A null value takes a change back. Sessions started afterwards use it.',
    args => service.configureProvider(args.provider, args.settings), { ownerDecision: OWNER_SETS_AGENTS, idempotent: true });

  const waiting = result => [result.approvals.length ? result.approvals.length + ' approval(s)' : null, result.inputs.length ? result.inputs.length + ' question(s)' : null].filter(Boolean).join(' and ');
  const follow = result => 'call agents_result agentId:' + result.agentId + (result.jobId ? ' jobId:' + result.jobId : result.deliveryId ? ' deliveryId:' + result.deliveryId : '') + ' to wait for this task';
  const unasked = result => result.approvals.find(item => item.delegation)?.waits;
  // What the agent wrote and which files it changed are given as they are; the rest is DevMate's own words (own).
  const turnText = (result, own = text => text) => (result.output ||(result.error ? '[' + result.error.message + ']' : result.settled ? '[the agent produced no text]' : '[no result yet]')) +
    (result.outputTruncated ? '\n[earlier output omitted; job.read id:' + result.jobId + ' has all of it]' : '') +
    (result.changedFiles?.length ? '\nWorking tree after this task (git status):\n' + result.changedFiles.map(entry => '  ' + entry).join('\n') : '') +
    (result.proposedFiles ? '\nThe agent worked in a copy of its own: the project is unchanged.' + (result.proposedFiles.length ? ' It proposes:\n' + result.proposedFiles.map(entry => '  ' + entry).join('\n') : ' It proposes no changes.') +
      '\n' + own('Read the diff with operations_query {operation:"agents.proposal", input:{agentId:"' + result.agentId + '"}}. Bring it into the project with operations_call {operation:"agents.apply", input:{agentId:"' + result.agentId + '"}}, or drop it with agents.discard.') : '') +
    (result.copyNote ? '\n[' + own(result.copyNote) + ']' : '') + own(turnStatus(result));
  const turnStatus = result =>
    // An agent that a connected client had written down, and that no allowed task has started yet, is said as that.
    // Where the owner chose not to be asked, a task that still waits does so for something else (unasked), and
    // that is said instead of what the owner has long done.
    '\n[agent ' + (result.status === 'unstarted' ? 'not started (it starts ' + (unasked(result) ? 'with the first task of it that begins' : 'when the owner allows a task of it') + ')' : result.status) +
    // A task that waits for the owner's word has not begun, and is not the client's to allow in either access profile.
    (result.approvals.some(item => item.delegation) ? '; nothing has run yet: ' + (unasked(result)
      ? 'the owner chose not to be asked about tasks, and this one has not begun because of something else. ' + unasked(result) + ' It is let through when that is out of the way. Then '
      : 'the owner has to allow this task at their computer first, because it runs on their account with ' + result.provider +
        '. Ask them to answer it in the DevMate workbench there (devmate ui) or in their editor; devmate delegation allow, run there, ends the asking. Then ') + follow(result)
    : (result.settled ? '' : '; ' + follow(result)) + (waiting(result) ? '; ' + waiting(result) + (service.fullAccess()
      ? ' await an answer: from the user in the DevMate workbench, or from the owner\'s client after asking them, with operations_call (approval.resolve {id, optionId}; input.respond {id, response:"<the answer>"}); operations_query input.list shows the question'
      : ' await the user in the DevMate workbench') : '')) + ']';
  const turnMeta = ['agentId', 'workflowId', 'status', 'settled', 'deliveryId', 'jobId', 'approvals', 'inputs', 'error'];
  // What the agent left behind in the project, for the model that asked for the work.
  const withChanges = async outcome => {
    if (!outcome.settled) return outcome;
    const agent = service.store.get('agent', outcome.agentId), project = service.project(agent.projectId);
    // An agent with a copy of its own left the project alone: what it did is what its copy proposes.
    if (agent.isolated) {
      if (agent.isolated.settled) return outcome;
      try { return { ...outcome, proposedFiles: (await service.workspace.proposal(project, agent.isolated, { namesOnly: true })).files.slice(0, 60).map(file => file.status + ' ' + file.path) }; }
      catch { return outcome; }
    }
    if (!service.workspace.isRepository(project)) return outcome;
    try { return { ...outcome, changedFiles: (await service.workspace.gitStatus(project)).items.slice(0, 60).map(item => item.status + ' ' + item.path) }; }
    catch { return outcome; }
  };
  add('agents.delegate', { ...projectScope, provider: z.enum(AGENT_PROVIDERS).optional(), prompt: text.min(1), agentId: id.optional(),
    workflowId: id.optional(), model, waitMs,
    isolate: z.boolean().optional().describe('For a new agent: work in a copy of the project (a Git worktree of the last commit). Nothing in the project changes until agents.apply.'), ...mutation }, false,
    'Hand a whole task to a coding agent installed on this computer (' + AGENT_PROVIDERS.join(', ') + '; providers_list says which are installed). Use it when the user asks for delegation or for work in parallel; otherwise do the work yourself. ' +
    'It runs on the owner\'s account with that agent\'s provider: unless they chose otherwise, the owner allows each task at their computer before it runs, and the answer says when one waits for that. With isolate:true the agent works in a copy whose changes are reviewed (agents.proposal) and then applied or discarded. ' +
    'Without agentId a new session starts; with agentId the task continues that session. Returns the result when it finishes within waitMs (default 30s, at most 50s), otherwise follow with agents_result.',
    async (args, context) => {
      const { started, isolated } = await submitDelegation(service, args, actor(context));
      const outcome = await withChanges(await service.agents.outcome(started.agentId, { deliveryId: started.deliveryId, waitMs: args.waitMs ?? 30000, signal: service.waitSignal(context), announce: true }));
      // What a copy lacks decides whether the agent can check its own work there: said every time one is made.
      return isolated ? { ...outcome, copyNote: 'The agent\'s copy holds what is committed' + (isolated.uncommitted ? ': ' + isolated.uncommitted + ' uncommitted change(s) of the project are not in it, and neither are' : ', not') +
        ' ignored files such as installed dependencies and build output. To run tests there the agent has to install what it needs first; say so in the task.' } : outcome;
    }, { present: turnText, meta: turnMeta, destructive: true, openWorld: true, delegates: true });
  const named = args => { const agent = args.agentId || args.id; if (!agent) throw new DomainError('invalid_input', 'agentId is required: the one agents_delegate returned.'); return agent; };
  // What an agent of a Mesh task answered goes to the connector that sent the task, checked before it leaves (and kept
  // back where it names a credential or a path of this computer), and its copy is the owner's at this computer: neither
  // is a connected client's to read.
  const meshOwnedRead = (args, context) => {
    if (context?.surface !== 'local' && service.store.get('agent', named(args)).meshAttemptId) throw new DomainError('mesh_owned', 'This agent belongs to a DevMate Mesh task: what it answered goes to the connector that sent the task, and the owner reads it and its copy at this computer.');
  };
  add('agents.result', { agentId: id.optional(), id: id.optional().describe('Same as agentId.'), jobId: id.optional(), deliveryId: id.optional(), waitMs }, true,
    'Read the result of a task given to an agent (agentId, as returned by agents_delegate): the task named by jobId or deliveryId, otherwise its most recent one. Waits up to waitMs for it to finish or to need a decision from the user.',
    async (args, context) => { meshOwnedRead(args, context); return withChanges(await service.agents.outcome(named(args), { jobId: args.jobId, deliveryId: args.deliveryId, waitMs: args.waitMs ?? 0, signal: service.waitSignal(context) })); },
    { present: turnText, meta: turnMeta, projectOf: args => service.store.get('agent', named(args)).projectId });

  // The work of an agent that has a copy of its own: read it, bring it into the project, or drop it. The copy of an
  // agent of a Mesh task is the owner's to do that with, at this computer: no connected client's.
  const copyOf = (args, context) => {
    const agent = service.store.get('agent', named(args));
    if (agent.meshAttemptId && context?.surface !== 'local') throw new DomainError('mesh_owned', 'This agent belongs to a DevMate Mesh task: what it did in its copy is read, applied or discarded by the owner at this computer.');
    if (!agent.isolated) throw new DomainError('not_isolated', 'This agent works in the project itself, not in a copy of its own: there is nothing to review, apply or discard.');
    if (agent.isolated.settled) throw new DomainError('agent_finished', 'The work of this agent was already ' + agent.isolated.settled + '.');
    service.agents.notSettling(agent.id);
    return agent;
  };
  // The agent's process stands in its copy; the copy cannot go while it does, and not while a task still runs there.
  // From before it is stopped until its copy was applied or thrown away, the agent is settling: it is given no task and
  // started in nothing (AgentCoordinator.notSettling), and the same is not done twice at once (agent, as copyOf gave it
  // just before, with nothing awaited between). A session already stopped is stopped once more: its ending may still be
  // under way, or may have failed (closeError), its process not seen to end; stop waits for it, or asks it to end again,
  // and where it is still not seen to end, nothing is applied or removed (shutdown_unconfirmed).
  const settle = async (agent, how, work) => {
    const session = service.agents.sessions.get(agent.id);
    if (session && !session.stopped && session.current) throw new DomainError('agent_busy', 'The agent is still working on a task. Wait for it with agents_result, or cancel it with agents.cancel.');
    service.agents.settling.set(agent.id, how);
    try {
      if (session) await service.agents.stop(agent.id);
      const result = await work();
      service.store.transaction(() => {
        service.store.update('agent', agent.id, { isolated: { ...agent.isolated, settled: how } });
        service.agents.copyCleared(agent.id);
        // A task of it that still waited for the owner's word has nowhere to run any more: the question ends with the copy.
        service.agents.abandonHeld(agent.id, 'cancelled', { code: 'agent_finished', message: 'The work of this agent was ' + how + ' before the owner allowed this task.' });
      });
      return { agentId: agent.id, ...result };
    } finally { service.agents.settling.delete(agent.id); }
  };
  const projectOfAgent = args => service.store.get('agent', named(args)).projectId;
  add('agents.proposal', { agentId: id, paths: z.array(projectPath).max(100).optional() }, true,
    'Read what an agent that works in a copy of its own (agents_delegate with isolate:true) proposes: the files it changed and the diff against the commit it started from. paths narrows the diff to some of them.',
    (args, context) => { const agent = copyOf(args, context); return service.workspace.proposal(service.project(agent.projectId), agent.isolated, { paths: args.paths }); },
    { present: result => (result.files.map(file => file.status + ' ' + file.path).join('\n') || 'The agent changed nothing.') + (result.stdout ? '\n\n' + result.stdout : ''), meta: ['branch', 'base', 'truncated'], projectOf: projectOfAgent });
  add('agents.apply', { agentId: id, ...mutation }, false,
    'Bring the work of an agent that has a copy of its own into the project, as changes in the working tree (not a commit): all of it, or none of it when the project changed in the same places meanwhile. The agent is stopped and its copy removed. The changes are in workspace_history like any other, so workspace_restore with since takes them back.',
    (args, context) => { const agent = copyOf(args, context); return settle(agent, 'applied', () => service.workspace.applyProposal(service.project(agent.projectId, { write: true }), agent.isolated)); },
    { destructive: true, projectOf: projectOfAgent });
  add('agents.discard', { agentId: id, ...mutation }, false, 'Throw away the copy of an agent and everything it did there. The project is not touched.',
    (args, context) => { const agent = copyOf(args, context); return settle(agent, 'discarded', () => service.workspace.discardProposal(service.project(agent.projectId), agent.isolated)); },
    { destructive: true, idempotent: false, projectOf: projectOfAgent });
  // The copies that are kept (each until it is applied or discarded), and those older than some days thrown away after
  // the owner saw them (devmate copies). Only at this computer: never by itself, and never through a connected client,
  // MCP or the Mesh's phone page. Each goes the way agents.discard takes it; a branch with commits of its own stays.
  const olderThanDays = z.number().int().min(0).max(3650);
  add('copies.list', { olderThanDays: olderThanDays.optional(), budgetMs: z.number().int().min(1000).max(LOOK_MS).optional() }, true,
    'List the copies of projects that agents worked in (agents_delegate with isolate, Mesh tasks) and that are still there, least recently used first. Each with its project; when it was last used (lastUsedAt and ageDays; the latest of when it was made, its agent\'s last turn, the last change of anything in its folder and its last own commit); how much room it takes; how many of its files hold changes not applied to the project (unappliedFiles) and how many of those are not committed (uncommittedFiles), lost with the folder, as are commits only its checkout holds (offBranch: a detached HEAD), a Git operation under way in it (operation); whether submodules are initialized in it (submodules: DevMate runs no Git in them, so such a copy is left, to be looked at and discarded on its own); whether it is locked (locked: git worktree lock); how many commits its branch holds that the project has nowhere else (ownCommits); and what uses it now (busy, busyWith). With olderThanDays: only those last used at least that many days ago. A kept copy that copies.discard would leave says why (left: code and message), for instance one in use or one that holds work that would be lost with it. budgetMs: how long the copies are looked at, all at once, Git included (default 4000, at most 120000); one not looked at in full by then shows its size as "at least" and is left.',
    args => listCopies(service, args), { localOnly: true });
  add('copies.discard', { agentIds: z.array(id).min(1).max(200), olderThanDays, ...mutation }, false,
    'Throw away the copies of these agents (at most 200 a call), as copies.list {olderThanDays} named them: each as agents.discard does (the agent is stopped, the copy removed, the project not touched). Each is looked at again first, for up to two minutes, by the rule of copies.list, and left, with why (code and message), where its folder is not there, it is in use (its work being applied or thrown away, its agent starting, at work or ending, a task of its agent waiting or running, or ended without its process seen to end, its Mesh task under way or its agent not seen to stop), it is locked (git worktree lock), it could not be looked at in full in that time, it holds changes neither committed nor applied (or that cannot be told), commits on no branch or a Git operation under way, it has submodules initialized in it (DevMate runs no Git in them), it was last used less than olderThanDays ago, or it is not an agent\'s copy (agents.discard still throws such a one away on its own). A copy whose branch holds commits of its own keeps that branch, and says so, as does one whose branch Git did not delete. At this computer only.',
    async (args, context) => {
      const discarded = [], left = [];
      for (const agentId of [...new Set(args.agentIds)]) {
        try {
          const item = await lookAt(service, copyItem(service, copyOf({ agentId }, context)), Date.now() + LOOK_MS);
          // (What uses it is asked again once it was looked at, which can take a while: a task given meanwhile keeps it.)
          const agent = copyOf({ agentId }, context);
          const why = leftBecause(inUse(service, agent, item), args.olderThanDays);
          if (why) throw new DomainError(why.code, why.message);
          discarded.push(await settle(agent, 'discarded', () => service.workspace.discardProposal(service.project(agent.projectId), agent.isolated, { keepCommitted: true })));
        } catch (error) { left.push({ agentId, code: error.code || 'discard_failed', message: error.message }); }
      }
      return { discarded, left };
    }, { localOnly: true, destructive: true, idempotent: false });

  // A process of an agent that this runtime did not see end (a turn of it ran when the runtime stopped, for one: its
  // outcome unknown, store.unconfirmedTurns): the owner says that it no longer runs, at this computer. Where its processes
  // were written down as they started (an agent of a Mesh task), each is looked for first, and one that still runs is
  // said instead. Its copy is then no longer in use for them (busyWith), and goes as any other: its branch stays where
  // it holds commits of its own. A process this runtime has is ended by agents.stop, which sees it end.
  add('agents.stopped', { agentId: id, ...mutation }, false,
    'Say that the process of an agent no longer runs (you looked at this computer): its tasks that ended without its process being seen to end (the runtime stopped during one, say) are taken as over, so that its copy is no longer in use for them. Where DevMate wrote its processes down as they started (an agent of a Mesh task), it looks for them first, and refuses while one still runs. At this computer only.',
    async args => {
      const agent = service.store.get('agent', args.agentId);
      if (service.agents.sessions.has(agent.id)) throw new DomainError('agent_connected', 'This runtime has the process of this agent: agents.stop ends it, and sees it end.');
      const processes = agent.meshAttemptId ? service.store.one('mesh-attempt', 'attemptId', agent.meshAttemptId)?.processes ?? [] : [];
      let runs = false;
      try { runs = processes.length > 0 && await anyStillThere(processes); }
      catch (error) { throw new DomainError('identity_unknown', error.message + ' Nothing was changed: say so again once you know.'); }
      if (runs) throw new DomainError('agent_running', 'A process of this agent still runs: one of those written down as they started (process ' + processes.map(item => item.pid).join(', ') + ') is there. Nothing was changed.');
      const confirmed = service.store.transaction(() => {
        const turns = service.store.unconfirmedTurns(agent.id);
        // Each over by when it was last seen going, where no end of it was written: saying so now is no use of the copy.
        for (const job of turns) service.store.update('job', job.id, { exitConfirmed: true, finishedAt: job.finishedAt || job.updatedAt || job.createdAt });
        return turns.length;
      });
      return { agentId: agent.id, confirmedTurns: confirmed };
    }, { localOnly: true });
  add('agents.list', listOptions, true, 'List native agent sessions.', (args, context) => service.list('agent', args, context));
  add('agents.start', { ...workflowScope, provider: z.enum(AGENT_PROVIDERS), model,
    name: z.string().max(200).optional(), title: z.string().max(200).optional(), prompt: text.optional(), sessionId: z.string().max(200).optional(), ...mutation }, false,
    'Start or explicitly resume a native provider session for this workflow. Where the owner is asked about a connected client\'s tasks (delegation.read), a client\'s agent is only written down: its process starts with the first task the owner allows.',
    (args, context) => {
      resolveProjectPath(service.project(args.projectId, { write: true }));
      const agent = service.agents.start(args, actor(context));
      // Said with the answer too, where nothing was started: its status alone is a word. A prompt that came with the
      // start is a task the owner is already asked about, named so that it is followed and not handed over again.
      return agent.status !== 'unstarted' ? agent : { ...agent, note: 'This agent is written down and not started. ' + (agent.deliveryId
        ? 'The owner is being asked at their computer about the task that came with it (the prompt), and its process starts when they allow that. Follow it with agents_result {agentId:"' + agent.id + '", deliveryId:"' + agent.deliveryId + '"}; do not hand the task over again.'
        : 'Its process starts when the owner allows the first task that is handed to it (agents_delegate with agentId, or agents.send): they are asked at their computer.') };
    }, { openWorld: true, delegates: true });
  for (const action of ['stop', 'cancel']) add('agents.' + action, { id, ...mutation }, false,
    action + ' a native agent session.' + (action === 'cancel' ? ' Where no task runs, the tasks of it that still wait for the owner to allow them are taken back.' : ''), args => service.agents[action](args.id));
  // Starting a process again, and putting more into a task that runs, are a connected client's to do only where its
  // tasks for that agent need no asking (delegation.read): both are otherwise done by handing the agent a task.
  add('agents.resume', { id, ...mutation }, false, 'resume a native agent session.', (args, context) => service.agents.resume(args.id, actor(context)), { delegates: true });
  add('agents.steer', { id, body: text.min(1), ...mutation }, false, 'Steer a running turn when the provider supports it. It adds to the task without the owner being asked: where they are asked about a connected client\'s tasks, a client steers only an agent whose later tasks the owner allowed.',
    (args, context) => service.agents.steer(args.id, args.body, actor(context)), { openWorld: true, delegates: true });
  add('agents.send', { id, body: text.min(1), ...mutation }, false, 'Queue a native turn for an agent.', (args, context) => {
    const agent = service.store.get('agent', args.id);
    return service.agents.send({ projectId: agent.projectId, workflowId: agent.workflowId, recipientIds: [args.id], body: args.body }, actor(context));
  }, { openWorld: true, delegates: true });
}
