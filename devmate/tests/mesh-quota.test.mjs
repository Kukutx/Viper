import test from 'node:test';
import assert from 'node:assert/strict';
import { fail } from '../runtime/agents/common.mjs';
import { CodexAdapter } from '../runtime/agents/codex.mjs';
import { ClaudeAdapter } from '../runtime/agents/claude.mjs';
import { dayBounds, localDay, policyBy } from '../runtime/mesh/core.mjs';
import { answer, claudeStandIn, fixture, local, pending, release, signedIn, until } from './mesh-fixture.mjs';

// A turn that a usage limit of the owner's account refused is no failure of the task (MESH.md): it waits for the
// limit to reset and runs then, by itself, as it was allowed; only where that is past its deadline does it end, as
// quota_exhausted with when the limit resets. Other failures end at once, with a sentence the connector understands.
// Against the stand-in: nothing here sends anything to a model.

const HOUR = 3600000;
// A first turn the usage limit refuses (resetsAt: when it resets, null where the provider did not say), then turns that
// complete.
const refusedOnce = (factory, resetsAt) => {
  let refused = false;
  factory.during = () => { if (!refused) { refused = true; throw fail('usage_limit', 'You have hit your usage limit.', { quota: { resetsAt, limit: 'seven_day' } }); } };
};
async function allowed(f, extra = {}) {
  const task = f.send(extra), asked = await f.question(task.id);
  await answer(f.box.service, asked.id, 'allow_once');
  return task;
}

test('a turn the usage limit refused waits for the limit to reset and then runs by itself: not asked again, not another start of the day', async t => {
  const f = await fixture(t), { box, clock, factory, settled, turns, notified } = f;
  refusedOnce(factory, clock.now + 2 * HOUR);
  const task = await allowed(f);
  await settled(task.id, 'awaiting-quota');
  const waiting = box.hub.getTask(f.muse.id, task.id);
  assert.deepEqual([waiting.reason, waiting.quotaResetsAt], ['usage_limit', new Date(clock.now + 2 * HOUR).toISOString()]);
  assert.match(waiting.detail, /usage limit .* runs again by itself/);
  assert.deepEqual(notified(task.id), ['awaiting-quota']);
  // Its place is freed once its session ended; nothing starts before the limit resets.
  await until(() => box.hub.store.slotsInUse() === 0, 'the session of the refused turn to end');
  box.mesh.bridge.kick();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.deepEqual([box.hub.task(task.id).state, turns().length], ['awaiting-quota', 1]);
  assert.deepEqual(box.hub.status().quota, { 'codex@pc': new Date(clock.now + 2 * HOUR).toISOString() });
  // The limit resets: the task runs, without a question, as the start that was counted already.
  clock.now += 2 * HOUR + 1000;
  box.mesh.bridge.kick();
  await settled(task.id, 'completed');
  assert.equal(pending(box, task.id).length, 0, 'the owner was not asked again');
  assert.equal(turns().length, 2);
  const attempts = box.hub.ownerTask(task.id).attempts;
  assert.deepEqual(attempts.map(item => [item.decision, item.decidedBy, item.outcome]), [['approved', 'owner', 'failed'], ['approved', 'owner', 'completed']]);
  assert.equal(box.hub.store.attempt(attempts[1].id).retryOf, attempts[0].id);
  // (Counted on the day its first attempt started, which the moved clock may have left.)
  assert.deepEqual(box.hub.store.db.prepare('SELECT grant_day FROM attempts WHERE grant_day IS NOT NULL').all().length, 1, 'the task was counted as one start');
  assert.deepEqual(notified(task.id), ['awaiting-quota', 'completed']);
  assert.equal(box.hub.getTask(f.muse.id, task.id).detail, undefined);
});

test('a limit that resets after the deadline ends the task at once as quota_exhausted, with when it resets; a wait past the deadline ends so too', async t => {
  const f = await fixture(t), { box, clock, factory, settled } = f;
  refusedOnce(factory, clock.now + 30 * HOUR);
  const late = await allowed(f, { deadline: new Date(clock.now + 5 * HOUR).toISOString() });
  await settled(late.id, 'failed');
  const ended = box.hub.getTask(f.muse.id, late.id);
  assert.deepEqual([ended.reason, ended.quotaResetsAt], ['quota_exhausted', new Date(clock.now + 30 * HOUR).toISOString()]);
  assert.match(ended.detail, /does not reset before the deadline/);
  // A limit that does not say when it resets is tried again in half an hour; the deadline comes first.
  await until(() => box.hub.store.slotsInUse() === 0, 'the session to end');
  clock.now += 30 * HOUR;
  refusedOnce(factory, null);
  const next = await allowed(f, { deadline: new Date(clock.now + HOUR).toISOString() });
  await settled(next.id, 'awaiting-quota');
  assert.equal(box.hub.task(next.id).quotaUntil, box.hub.quotaUntil('codex@pc'));
  clock.now += 2 * HOUR;
  box.mesh.bridge.kick();
  await settled(next.id, 'failed');
  assert.equal(box.hub.getTask(f.muse.id, next.id).reason, 'quota_exhausted');
});

test('any other failure ends the task at once, with a short reason the connector understands and nothing of this computer', async t => {
  const f = await fixture(t), { box, factory, settled, turns, notified } = f;
  factory.during = () => { throw fail('turn_failed', 'stream disconnected before completion'); };
  const task = await allowed(f);
  await settled(task.id, 'failed');
  const ended = box.hub.getTask(f.muse.id, task.id);
  assert.deepEqual([ended.reason, ended.detail, ended.quotaResetsAt], ['turn_failed', 'The agent\'s turn failed: stream disconnected before completion', undefined]);
  assert.deepEqual([turns().length, notified(task.id)], [1, ['failed']]);
  // What the agent said that names this computer stays here: DevMate's sentence alone goes out.
  await until(() => box.hub.store.slotsInUse() === 0, 'the session to end');
  factory.during = () => { throw fail('turn_failed', 'could not open C:\\Users\\someone\\secret.txt'); };
  const other = await allowed(f);
  await settled(other.id, 'failed');
  assert.equal(box.hub.getTask(f.muse.id, other.id).detail, 'The agent\'s turn failed.');
  assert.equal(box.hub.quotaUntil('codex@pc'), 0, 'no limit is waited for');
});

// The last time this computer's clock showed hour:minute, in whatever time zone it keeps (UTC on CI): the Mesh's clock
// starts there, so what a test says of "today" does not depend on the hour it runs at, and the clock is never ahead of
// this computer's.
function lastLocal(hour, minute, now = Date.now()) {
  const day = new Date(now), today = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
  return today <= now ? today : new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, hour, minute).getTime();
}

// A rule's tasks are counted on the day it allowed them (the date of the owner's computer); the task it allowed that
// runs once the limit resets is not counted again, on that day or on the next. now: when the Mesh's clock starts; the
// limit resets an hour later.
async function rulesAfterLimit(t, now) {
  const claude = claudeStandIn();
  const f = await fixture(t, { adapterFactory: claude.make, now }), { box, clock, muse, settled } = f;
  box.mesh.bridge.claudeStatus = signedIn; box.mesh.bridge.claudeInfo = release;
  await box.service.call('mesh.target.add', { projectId: f.project.id, provider: 'claude', model: 'sonnet' }, local);
  await box.service.call('mesh.connector.allow', { connectorId: muse.id, targets: ['codex@pc', 'claude@pc'] }, local);
  await box.service.call('mesh.policy.set', { target: 'claude@pc', rules: [{ id: 'muse', connectors: [muse.id], limit: 5 }] }, local);
  const allowedToday = async () => (await box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0].rules[0].allowedToday;
  let keys = 0;
  const sendClaude = () => box.hub.createTask(muse.id, { target: 'claude@pc', title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'q' + (++keys) });
  claude.state.task = () => { throw fail('usage_limit', 'You have hit your weekly limit.', { quota: { resetsAt: clock.now + HOUR, limit: 'seven_day' } }); };
  const first = sendClaude();
  await settled(first.id, 'awaiting-quota');
  const allowed = box.hub.store.attempt(box.hub.ownerTask(first.id).attempts[0].id);
  assert.equal(allowed.decidedBy, 'policy:claude@pc/muse');
  assert.equal(await allowedToday(), 1);
  // Another task that day is asked about, though the rule would allow it.
  const second = sendClaude();
  await until(() => pending(box, second.id).length === 1, 'the owner to be asked about the second task');
  assert.equal(box.hub.ownerTask(second.id).attempts[0].decision, null);
  // The limit resets: the task the rule allowed runs, as the rule's one task of the day it allowed it.
  claude.state.task = null;
  clock.now += HOUR + 1000;
  box.mesh.bridge.kick();
  await settled(first.id, 'completed');
  const { from, to } = dayBounds(allowed.decidedAt);
  assert.equal(box.hub.store.policyUses(policyBy('claude@pc', 'muse'), from, to), 1, 'one task of the day it was allowed');
  return { allowedToday: await allowedToday(), nextDay: localDay(clock.now) !== localDay(allowed.decidedAt) };
}

test('the rules allow nothing more on a day a usage limit refused a task of the target, and a task they allowed runs once it resets', async t => {
  const after = await rulesAfterLimit(t, lastLocal(12, 0));
  assert.deepEqual(after, { allowedToday: 1, nextDay: false }, 'the rule\'s one task of the day');
});

test('a limit that resets after midnight: the task the rule allowed counts on the day it was allowed, and the next day starts at none', async t => {
  const after = await rulesAfterLimit(t, lastLocal(23, 30));
  assert.deepEqual(after, { allowedToday: 0, nextDay: true }, 'nothing allowed yet on the day the limit reset');
});

// What each provider says of a usage limit, as the adapters read it.
test('the adapters tell a turn a usage limit refused, with when it resets, from any other failed turn', async () => {
  const codex = new CodexAdapter({ provider: 'codex', cwd: process.cwd() });
  // (Codex answers the limits as they are when it is asked.)
  let limits = { primary: { usedPercent: 40, resetsAt: 1000 }, secondary: { usedPercent: 100, resetsAt: 2000 } }, asked = 0;
  codex.transport = { request: async () => { asked++; return { rateLimits: limits }; } };
  codex.assertOpen = () => {};
  codex.setState = () => {}; codex.abortApprovals = () => {}; codex.emit = () => {};
  const turn = async error => {
    codex.active = { reject: null, resolve: null };
    const done = new Promise((resolve, reject) => { codex.active.reject = reject; codex.active.resolve = resolve; });
    codex.turnId = 't1';
    await codex.handle({ method: 'turn/completed', params: { turn: { id: 't1', status: 'failed', error } } });
    return done.catch(caught => caught);
  };
  const limited = await turn({ message: 'You\'ve hit your usage limit.', codexErrorInfo: 'usageLimitExceeded' });
  assert.deepEqual([limited.code, limited.details.quota, asked], ['usage_limit', { resetsAt: 2000000 }, 1]);
  // What Codex said during the session is taken first: the turn asks nothing (the update that says another window is
  // used up had Codex asked for the limits at once, and the answer decides).
  limits = { primary: { usedPercent: 100, resetsAt: 3000 }, secondary: { usedPercent: 100, resetsAt: 2000 } };
  await codex.handle({ method: 'account/rateLimits/updated', params: { rateLimits: { primary: { usedPercent: 100, resetsAt: 3000 } } } });
  await codex.limitsAsked;
  assert.equal(asked, 2);
  assert.deepEqual((await turn({ message: 'limit', codexErrorInfo: 'usageLimitExceeded' })).details.quota, { resetsAt: 3000000 });
  assert.equal(asked, 2);
  assert.equal((await turn({ message: 'boom', codexErrorInfo: 'serverOverloaded' })).code, 'turn_failed');

  const claude = new ClaudeAdapter({ provider: 'claude', cwd: process.cwd() });
  claude.emit = () => {};
  claude.handle({ type: 'assistant', error: 'rate_limit', api_error: 'usage_limit_reached', api_error_params: { rate_limit_info: { status: 'rejected', resetsAt: 4000, rateLimitType: 'seven_day' } } });
  claude.handle({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'You\'ve hit your weekly limit' });
  assert.deepEqual([claude.failed().code, claude.failed().details.quota], ['usage_limit', { resetsAt: 4000000, limit: 'seven_day' }]);
  claude.quota = null;
  claude.handle({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 5000, rateLimitType: 'five_hour' } });
  claude.handle({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Something else' });
  assert.equal(claude.failed().code, 'turn_failed');
  claude.handle({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 5000, rateLimitType: 'five_hour' } });
  assert.deepEqual(claude.failed().details.quota, { resetsAt: 5000000, limit: 'five_hour' });
  // A request that went through after the limit said no (an answer, a limit that allows again): the turn was not kept
  // from going on by it, and fails for what its result says.
  claude.handle({ type: 'assistant', message: { content: [{ type: 'text', text: 'Going on.' }] } });
  assert.equal(claude.failed().code, 'turn_failed');
  claude.handle({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 5000, rateLimitType: 'five_hour' } });
  claude.handle({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: 6000, rateLimitType: 'five_hour' } });
  assert.equal(claude.failed().code, 'turn_failed');
});

test('a limit that says it reset already (a clock ahead of the provider\'s, a stale reading) keeps the task waiting a few minutes, not trying again at once', async t => {
  const f = await fixture(t), { box, clock, factory, settled, turns } = f;
  refusedOnce(factory, clock.now - HOUR);
  const task = await allowed(f);
  await settled(task.id, 'awaiting-quota');
  assert.equal(box.hub.task(task.id).quotaUntil, clock.now + 5 * 60000);
  await until(() => box.hub.store.slotsInUse() === 0, 'the session of the refused turn to end');
  box.mesh.bridge.kick();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.deepEqual([box.hub.task(task.id).state, turns().length], ['awaiting-quota', 1], 'not tried again at once');
  clock.now += 5 * 60000 + 1000;
  box.mesh.bridge.kick();
  await settled(task.id, 'completed');
});
