import test from 'node:test';
import assert from 'node:assert/strict';
import { fail } from '../runtime/agents/common.mjs';
import { CodexAdapter, codexUsage } from '../runtime/agents/codex.mjs';
import { ClaudeAdapter, claudeUsage } from '../runtime/agents/claude.mjs';
import { HELD_FOR_QUOTA } from '../runtime/mesh/core.mjs';
import { UsageReadings, shortTime } from '../runtime/mesh/usage.mjs';
import { answer, claudeStandIn, fixture, local, pending, release, signedIn, until } from './mesh-fixture.mjs';

// What the providers say of the usage limits of the owner's account, as the Mesh hears it (runtime/mesh/usage.mjs): shown
// before a task is allowed, and a task of a target whose limit is known to be used up waits for it without anything of it
// being started. Against stand-ins and messages as the providers send them: nothing here reaches a model.

const HOUR = 3600000;
// What Codex sends as the account's limits change (app-server, account/rateLimits/updated: a sparse RateLimitSnapshot
// of one bucket, by its limitId; the fields of RateLimitWindow as codex-cli 0.174 names them: usedPercent,
// windowDurationMins, resetsAt in seconds), and what it answers when asked (account/rateLimits/read): the bucket it shows
// as its own (rateLimits) and each bucket by its limitId, one of them a model alias's, used up.
const codexUpdated = rateLimits => ({ method: 'account/rateLimits/updated', params: { rateLimits } });
const SPARK = { limitId: 'spark', normalModelSlug: 'gpt-spark', primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1765039999 } };
const codexRead = (own, rest = {}) => ({ rateLimits: own, rateLimitsByLimitId: { codex: own, spark: SPARK }, ...rest });
// What Claude Code 2.1.319 sends of a limit as a request goes (stream-json rate_limit_event).
const claudeEvent = (status, rateLimitType, resetsAt, more = {}) => ({ type: 'rate_limit_event', rate_limit_info: { status, rateLimitType, resetsAt, ...more }, session_id: 's1' });

test('the adapters tell what the provider said of the limits of the account, and nothing else, to whoever asked for it', async () => {
  const heard = [], asked = [];
  const five = { usedPercent: 40, windowDurationMins: 300, resetsAt: 1765036800 }, seven = { usedPercent: 100, windowDurationMins: 10080, resetsAt: 1765400000 };
  let answered = codexRead({ limitId: 'codex', primary: five, secondary: seven, credits: { hasCredits: false, unlimited: false, balance: null } });
  const codex = new CodexAdapter({ provider: 'codex', cwd: process.cwd(), onUsage: reading => heard.push(reading) });
  codex.emit = () => {}; codex.assertOpen = () => {};
  codex.transport = { request: async (method, params, timeout) => { asked.push([method, params, timeout]); return answered; } };
  // A rolling update before the session read the limits: the snapshot it updates is asked for (which asks no model), as
  // the protocol says to, and told whole.
  codex.handle(codexUpdated({ limitId: 'codex', primary: { ...five, usedPercent: 41 } }));
  await codex.limitsAsked;
  assert.deepEqual(asked, [['account/rateLimits/read', {}, 10000]]);
  const windows = [{ id: 'primary', usedPercent: 40, minutes: 300, resetsAt: 1765036800000 }, { id: 'secondary', usedPercent: 100, minutes: 10080, resetsAt: 1765400000000 }];
  assert.deepEqual(heard.splice(0), [{ provider: 'codex', whole: true, goesOn: null, windows }]);
  // Later ones are merged into it: what one leaves out or gives as null stays as it was said (the protocol: it "does not
  // clear a previously observed value"), of a window too.
  await codex.handle(codexUpdated({ limitId: 'codex', primary: { usedPercent: 43, windowDurationMins: null, resetsAt: null }, secondary: null, credits: null, rateLimitReachedType: null }));
  assert.deepEqual(heard.splice(0), [{ provider: 'codex', whole: true, goesOn: null, windows: [{ ...windows[0], usedPercent: 43 }, windows[1]] }]);
  // One of another bucket is kept apart and decides nothing, and one whose bucket it does not say cannot be merged.
  await codex.handle(codexUpdated({ limitId: 'spark', primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1765039999 } }));
  await codex.handle(codexUpdated({ primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1765039999 } }));
  assert.deepEqual([heard.length, asked.length], [0, 1]);
  // Asked (account/rateLimits/read): the snapshot takes the place of the merged one, with the limit Codex says was
  // reached, whether included usage is allowed now, and what carries turns on past them.
  answered = codexRead({ limitId: 'codex', primary: { usedPercent: 3, windowDurationMins: 300, resetsAt: 1765040000 }, secondary: null, rateLimitReachedType: 'rate_limit_reached',
    credits: { hasCredits: true, unlimited: false, balance: '12' }, spendControlReached: false }, { ordinaryUsageAllowed: false });
  const read = await codex.readUsage();
  assert.deepEqual(asked.at(-1), ['account/rateLimits/read', {}, 5000]);
  assert.deepEqual(read, { whole: true, goesOn: 'credits available', windows: [{ id: 'primary', usedPercent: 3, minutes: 300, resetsAt: 1765040000000 }, { id: 'rate_limit_reached', status: 'rejected' }, { id: 'ordinary_usage', status: 'rejected' }] });
  assert.deepEqual(heard.splice(0), [{ provider: 'codex', ...read }]);
  // What carries turns on, as Codex says it: included usage it allows (whatever the rest says), or credits that no
  // spending limit and no limit of the workspace stops. Nothing else does.
  const goesOn = (limits, ordinaryUsageAllowed) => codexUsage(limits, { ordinaryUsageAllowed }).goesOn, credits = { hasCredits: true, unlimited: false, balance: '5' };
  assert.deepEqual([goesOn({}, true), goesOn({ credits, spendControlReached: true }, true), goesOn({ credits }), goesOn({ credits: { ...credits, hasCredits: false, unlimited: true } }),
    goesOn({ credits, spendControlReached: true }), goesOn({ credits, rateLimitReachedType: 'workspace_member_credits_depleted' }), goesOn({ credits, rateLimitReachedType: 'workspace_owner_usage_limit_reached' }),
    goesOn({ credits: { ...credits, hasCredits: false } }), goesOn({}), goesOn({}, false)],
    ['included usage allowed', 'included usage allowed', 'credits available', 'credits available', null, null, null, null, null, null]);
  // A window without its numbers says only what it has.
  assert.deepEqual(codexUsage({ primary: { usedPercent: 'x' } }), { whole: true, goesOn: null, windows: [{ id: 'primary' }] });
  // Without anyone asking for it, nothing is told (and nothing fails, not even asking without a session).
  const quiet = new CodexAdapter({ provider: 'codex', cwd: process.cwd() });
  quiet.emit = () => {};
  quiet.handle(codexUpdated({ limitId: 'codex', primary: { usedPercent: 1, windowDurationMins: 300, resetsAt: 1 } }));
  assert.equal(await quiet.limitsAsked, null);

  const claudeHeard = [];
  const claude = new ClaudeAdapter({ provider: 'claude', cwd: process.cwd(), onUsage: reading => claudeHeard.push(reading) });
  claude.emit = () => {};
  claude.handle(claudeEvent('allowed', 'five_hour', 1765036800));
  claude.handle(claudeEvent('allowed_warning', 'seven_day', 1765400000));
  // Past the weekly limit on extra usage, as Claude Code 2.1.319 says it: in use, or allowed. Its requests go through:
  // a turn that fails then failed for something else.
  claude.handle(claudeEvent('rejected', 'seven_day', 1765400000, { isUsingOverage: true, overageStatus: 'allowed' }));
  claude.handle(claudeEvent('rejected', 'seven_day', 1765400000, { isUsingOverage: false, overageStatus: 'allowed_warning' }));
  claude.handle({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Something else' });
  assert.equal(claude.failed().code, 'turn_failed');
  // The error of a request a limit refused: refused, whatever else it says.
  claude.handle({ type: 'assistant', error: 'rate_limit', api_error: 'usage_limit_reached', api_error_params: { rate_limit_info: { resetsAt: 1765500000, rateLimitType: 'seven_day_opus', overageStatus: 'allowed' } } });
  assert.equal(claude.failed().code, 'usage_limit');
  // A status Claude Code does not have, and an answer without an error, say nothing of the limits.
  claude.handle(claudeEvent('maybe', 'five_hour', 1));
  claude.handle({ type: 'assistant', message: { content: [{ type: 'text', text: 'Going on.' }] } });
  const seventh = { id: 'seven_day', status: 'rejected', resetsAt: 1765400000000 };
  assert.deepEqual(claudeHeard, [
    { provider: 'claude', whole: false, goesOn: null, windows: [{ id: 'five_hour', status: 'allowed', resetsAt: 1765036800000 }] },
    { provider: 'claude', whole: false, goesOn: null, windows: [{ id: 'seven_day', status: 'allowed_warning', resetsAt: 1765400000000 }] },
    { provider: 'claude', whole: false, goesOn: 'using extra usage', windows: [seventh] },
    { provider: 'claude', whole: false, goesOn: 'extra usage allowed', windows: [seventh] },
    { provider: 'claude', whole: false, goesOn: null, windows: [{ id: 'seven_day_opus', status: 'rejected', resetsAt: 1765500000000 }] }]);
  // (How much of a limit is used is not taken from Claude Code: not seen in what it sends.)
  assert.deepEqual(claudeUsage({ status: 'allowed', utilization: 0.5, resetsAt: 10 }), { whole: false, goesOn: null, windows: [{ id: 'limit', status: 'allowed', resetsAt: 10000 }] });
});

test('what was heard is shown as it was said and when, until the limit resets, with no name of the account', () => {
  const clock = { now: new Date(2026, 11, 6, 13, 5).getTime() }, readings = new UsageReadings(() => clock.now);
  assert.deepEqual(readings.view('codex@pc').windows, []);
  assert.match(readings.view('codex@pc').text, /^Not known: nothing was heard of it since DevMate started/);
  readings.heard('codex@pc', { whole: true, windows: [{ id: 'primary', usedPercent: 41.6, minutes: 300, resetsAt: clock.now + HOUR }, { id: 'secondary', usedPercent: 100, minutes: 10080, resetsAt: clock.now + 50 * HOUR }] });
  const view = readings.view('codex@pc');
  assert.equal(view.text, '5-hour: 42% used, resets 14:05; 7-day: used up, resets ' + shortTime(clock.now + 50 * HOUR, clock.now) + ' (as of 13:05). A task allowed now waits until ' + shortTime(clock.now + 50 * HOUR, clock.now) + '.');
  assert.match(shortTime(clock.now + 50 * HOUR, clock.now), /^Tue 8 Dec 15:05$/);
  assert.deepEqual(view.windows[1], { window: '7-day', id: 'secondary', usedPercent: 100, minutes: 10080, resetsAt: new Date(clock.now + 50 * HOUR).toISOString(), asOf: new Date(clock.now).toISOString() });
  assert.equal(view.usedUpUntil, new Date(clock.now + 50 * HOUR).toISOString());
  assert.equal(readings.usedUpUntil('codex@pc'), clock.now + 50 * HOUR);
  // A whole reading takes the place of what was heard: the account is not used up any more.
  readings.heard('codex@pc', { whole: true, windows: [{ id: 'primary', usedPercent: 0, minutes: 300, resetsAt: clock.now + 5 * HOUR }] });
  assert.deepEqual([readings.usedUpUntil('codex@pc'), readings.view('codex@pc').windows.length], [0, 1]);
  // A window is shown until it resets.
  clock.now += 5 * HOUR;
  assert.deepEqual(readings.view('codex@pc').windows, []);
  // A whole reading that names no window (a read whose windows are null) says nothing of them: nothing is known now, and
  // what decides then is what waits already (MeshHub.heldUntil).
  readings.heard('codex@pc', { whole: true, windows: [{ id: 'primary', usedPercent: 100, minutes: 300, resetsAt: clock.now + 3 * HOUR }] });
  assert.equal(readings.usedUpUntil('codex@pc'), clock.now + 3 * HOUR);
  readings.heard('codex@pc', codexUsage({ primary: null, secondary: null }));
  assert.deepEqual([readings.usedUpUntil('codex@pc'), readings.knows('codex@pc'), readings.view('codex@pc')], [0, false, { windows: [], text: 'Not known: nothing that was heard of it holds now (a session of this target says it again).' }]);
  assert.equal(readings.knows('gemini@pc'), false);
  // A window used up that credits carry turns on past, or included usage Codex says is allowed, keeps nothing waiting.
  readings.heard('codex@pc', codexUsage({ primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: (clock.now + 3 * HOUR) / 1000 }, credits: { hasCredits: true, unlimited: false, balance: '5' } }));
  assert.deepEqual([readings.usedUpUntil('codex@pc'), readings.knows('codex@pc')], [0, true]);
  assert.deepEqual(readings.view('codex@pc'), { windows: [{ window: '5-hour', id: 'primary', usedPercent: 100, minutes: 300, resetsAt: new Date(clock.now + 3 * HOUR).toISOString(), asOf: new Date(clock.now).toISOString() }],
    goesOn: 'credits available', text: '5-hour: used up (credits available), resets 21:05 (as of 18:05)' });
  readings.heard('codex@pc', codexUsage({}, { ordinaryUsageAllowed: true }));
  assert.deepEqual([readings.usedUpUntil('codex@pc'), readings.view('codex@pc').text], [0, 'Included usage allowed (as of 18:05)']);
  // What Codex says was reached, or is not allowed now, is shown as it says it.
  readings.heard('codex@pc', codexUsage({ rateLimitReachedType: 'workspace_member_credits_depleted' }, { ordinaryUsageAllowed: false }));
  assert.equal(readings.view('codex@pc').text, 'your credits in the workspace: used up; included usage: not allowed now (as of 18:05). A task allowed now waits at least until 18:35: when it resets was not said.');

  // Claude Code says one limit at a time, each with when it was said; one that lets a request through says none refuses now.
  readings.heard('claude@pc', { whole: false, windows: [{ id: 'seven_day', status: 'rejected', resetsAt: clock.now + 30 * HOUR }] });
  clock.now += 60000;
  readings.heard('claude@pc', { whole: false, windows: [{ id: 'seven_day_sonnet', status: 'rejected', resetsAt: clock.now + 2 * HOUR }] });
  assert.equal(readings.usedUpUntil('claude@pc'), clock.now - 60000 + 30 * HOUR);
  assert.match(readings.view('claude@pc').text, /^7-day: reached, resets .* \(as of 18:05\); 7-day \(Sonnet\): reached, resets 20:06 \(as of 18:06\)\. A task allowed now waits until /);
  // One that is not whole and says no limit says nothing: what was said stays.
  readings.heard('claude@pc', { whole: false, windows: [] });
  assert.equal(readings.usedUpUntil('claude@pc'), clock.now - 60000 + 30 * HOUR);
  readings.heard('claude@pc', { whole: false, windows: [{ id: 'five_hour', status: 'allowed_warning', resetsAt: clock.now + HOUR }] });
  assert.equal(readings.usedUpUntil('claude@pc'), 0);
  assert.equal(readings.view('claude@pc').text, '5-hour: nearly reached, resets 19:06 (as of 18:06)');
  // A limit said to be reached without when it resets holds for half an hour from then: how long is not known.
  readings.heard('claude@pc', { whole: false, windows: [{ id: 'overage', status: 'rejected' }] });
  assert.deepEqual([readings.usedUpUntil('claude@pc'), readings.untimed('claude@pc'), readings.view('claude@pc').windows.map(window => window.window)], [clock.now + 30 * 60000, true, ['5-hour', 'extra usage']]);
  assert.match(readings.view('claude@pc').text, /\. A task allowed now waits at least until 18:36: when it resets was not said\.$/);
  clock.now += 30 * 60000;
  assert.deepEqual([readings.usedUpUntil('claude@pc'), readings.untimed('claude@pc'), readings.view('claude@pc').windows.map(window => window.window)], [0, false, ['5-hour']]);
  // Past a limit on extra usage, as Claude Code says it: shown so, and nothing waits for it.
  readings.heard('claude@pc', claudeUsage({ status: 'rejected', rateLimitType: 'seven_day', resetsAt: (clock.now + 72 * HOUR) / 1000, isUsingOverage: true, overageStatus: 'allowed' }));
  assert.deepEqual([readings.usedUpUntil('claude@pc'), readings.knows('claude@pc'), readings.view('claude@pc').goesOn], [0, true, 'using extra usage']);
  assert.match(readings.view('claude@pc').text, /^5-hour: nearly reached, resets 19:06 \(as of 18:06\); 7-day: reached \(using extra usage\), resets .+ \(as of 18:36\)$/);
  // A request refused after it: extra usage did not carry that one.
  readings.heard('claude@pc', claudeUsage({ status: 'rejected', rateLimitType: 'seven_day', resetsAt: (clock.now + 72 * HOUR) / 1000, overageStatus: 'allowed' }, { refused: true }));
  assert.deepEqual([readings.usedUpUntil('claude@pc'), readings.view('claude@pc').goesOn], [clock.now + 72 * HOUR, undefined]);
});

// A turn of a task of codex@pc whose Codex says, as it goes, that the 7-day limit is used up (whole: as Codex says it).
const usedUp = (clock, resetsAt) => instance => instance.options.onUsage?.({ provider: 'codex', ...codexUsage({ primary: { usedPercent: 20, windowDurationMins: 300, resetsAt: (clock.now + HOUR) / 1000 }, secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: resetsAt / 1000 } }) });

// (The providers say times in whole seconds: the test's clock is put on one.)
const onSecond = clock => { clock.now += 1000 - clock.now % 1000; };

test('a task allowed for a target whose limit is known to be used up waits for it as awaiting-quota: nothing starts, no attempt is spent, and it runs once the limit reset', async t => {
  const f = await fixture(t), { box, clock, factory, settled, turns, notified, muse } = f;
  onSecond(clock);
  // Nothing was heard yet: said so.
  const first = (await box.service.call('mesh.status', {}, local)).targets[0];
  assert.deepEqual([first.id, first.usage.windows], ['codex@pc', []]);
  const reset = clock.now + 2 * HOUR;
  factory.during = usedUp(clock, reset);
  const one = f.send(), asked = await f.question(one.id);
  await answer(box.service, asked.id, 'allow_once');
  await settled(one.id, 'completed');
  factory.during = null;
  // What Codex said in that turn is in the status, as it said it, and the target waits until it resets.
  const status = await box.service.call('mesh.status', {}, local);
  assert.deepEqual(status.targets[0].usage.windows.map(window => [window.window, window.usedPercent, window.resetsAt]), [['5-hour', 20, new Date(clock.now + HOUR).toISOString()], ['7-day', 100, new Date(reset).toISOString()]]);
  assert.equal(status.targets[0].usage.usedUpUntil, new Date(reset).toISOString());
  assert.deepEqual(status.quota, { 'codex@pc': new Date(reset).toISOString() });
  assert.doesNotMatch(JSON.stringify(status.targets[0].usage), /@|chatgpt|plan/i, 'nothing of the account');
  await until(() => box.hub.store.slotsInUse() === 0, 'the session of the first task to end');

  // The next task is asked about as ever; allowed, it waits for the limit, and nothing of it starts.
  const two = f.send(), second = await f.question(two.id);
  assert.equal(box.hub.task(two.id).state, 'awaiting-approval', 'asked about first, as every task');
  await answer(box.service, second.id, 'allow_once');
  await settled(two.id, 'awaiting-quota');
  const waiting = box.hub.getTask(muse.id, two.id);
  assert.deepEqual([waiting.reason, waiting.detail, waiting.quotaResetsAt], ['usage_limit', HELD_FOR_QUOTA, new Date(reset).toISOString()]);
  assert.deepEqual(notified(two.id), ['awaiting-quota']);
  for (let i = 0; i < 3; i++) { box.mesh.bridge.kick(); await new Promise(resolve => setTimeout(resolve, 60)); }
  const attempts = () => box.hub.ownerTask(two.id).attempts;
  assert.deepEqual([turns().length, attempts().length, attempts()[0].phase, attempts()[0].grantedAt], [1, 1, 'approved', null], 'no turn, one attempt, no grant');
  assert.equal(box.hub.store.db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE grant_day IS NOT NULL').get().n, 1, 'no start of the day counted for it');
  assert.deepEqual(notified(two.id), ['awaiting-quota'], 'told once');
  assert.equal(box.hub.audit({ latest: true, limit: 500 }).items.filter(line => line.operation === 'quota_hold').length, 1, 'one line in the audit');
  // The limit resets: the same attempt is granted, without asking again.
  clock.now = reset + 1000;
  box.mesh.bridge.kick();
  await settled(two.id, 'completed');
  assert.deepEqual([turns().length, attempts().length, attempts()[0].decidedBy, pending(box, two.id).length], [2, 1, 'owner', 0]);
  assert.deepEqual(notified(two.id), ['awaiting-quota', 'completed']);
  assert.equal(box.hub.getTask(muse.id, two.id).detail, undefined);
});

test('a limit known to reset only after the task\'s deadline ends the allowed task at once as quota_exhausted, with nothing started', async t => {
  const f = await fixture(t), { box, clock, factory, settled, turns, notified, muse } = f;
  onSecond(clock);
  const reset = clock.now + 30 * HOUR;
  factory.during = usedUp(clock, reset);
  const one = f.send();
  await answer(box.service, (await f.question(one.id)).id, 'allow_once');
  await settled(one.id, 'completed');
  factory.during = null;
  const late = f.send({ deadline: new Date(clock.now + 5 * HOUR).toISOString() });
  await answer(box.service, (await f.question(late.id)).id, 'allow_once');
  await settled(late.id, 'failed');
  const ended = box.hub.getTask(muse.id, late.id);
  assert.deepEqual([ended.reason, ended.quotaResetsAt], ['quota_exhausted', new Date(reset).toISOString()]);
  assert.deepEqual([turns().length, notified(late.id), box.hub.ownerTask(late.id).attempts.map(item => [item.outcome, item.reason, item.grantedAt])], [1, ['failed'], [['revoked', 'quota_exhausted', null]]]);
});

test('the gate of codex@pc asks Codex for the limits of the account (no model), and a reading that says it is not used up any more lets what waits run', async t => {
  const f = await fixture(t), { box, clock, factory, settled, instances } = f;
  onSecond(clock);
  // (The stand-in of the gate's session answers what Codex answers when it is asked.)
  const reset = clock.now + 3 * HOUR;
  const before = factory;
  box.service.agents.adapterFactory = options => Object.assign(before(options), { readUsage: async () => options.onUsage({ provider: 'codex', ...codexUsage({ secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: reset / 1000 } }) }) });
  await box.service.call('mesh.target.add', { projectId: f.project.id, model: 'gpt-test' }, local);
  const status = await box.service.call('mesh.status', {}, local);
  assert.deepEqual([status.targets[0].usage.usedUpUntil, status.targets[0].usage.windows[0].window], [new Date(reset).toISOString(), '7-day']);
  assert.equal(instances.at(-1).sent.length, 0, 'the gate sent no turn');
  const task = f.send();
  await answer(box.service, (await f.question(task.id)).id, 'allow_once');
  await settled(task.id, 'awaiting-quota');
  // A session of the target says the limit is not used up any more (the owner's plan changed, say): it runs now.
  box.mesh.bridge.heard({ provider: 'codex', ...codexUsage({ secondary: { usedPercent: 10, windowDurationMins: 10080, resetsAt: reset / 1000 } }) });
  await settled(task.id, 'completed');
});

test('a task held for a limit stays held when the runtime starts again before it resets, though what the provider said went with the runtime', async t => {
  const f = await fixture(t), { box, clock, factory, settled, turns } = f;
  onSecond(clock);
  const reset = clock.now + 2 * HOUR;
  factory.during = usedUp(clock, reset);
  const one = f.send();
  await answer(box.service, (await f.question(one.id)).id, 'allow_once');
  await settled(one.id, 'completed');
  factory.during = null;
  await until(() => box.hub.store.slotsInUse() === 0, 'the session of the first task to end');
  const two = f.send();
  await answer(box.service, (await f.question(two.id)).id, 'allow_once');
  await settled(two.id, 'awaiting-quota');
  await box.restart();
  // Nothing Codex said is known any more; the task that waits still holds the target, and says until when.
  const status = await box.service.call('mesh.status', {}, local);
  assert.deepEqual(status.targets[0].usage.windows, []);
  assert.deepEqual(status.quota, { 'codex@pc': new Date(reset).toISOString() });
  for (let i = 0; i < 3; i++) { box.mesh.bridge.kick(); await new Promise(resolve => setTimeout(resolve, 100)); }
  const attempts = () => box.hub.ownerTask(two.id).attempts;
  assert.deepEqual([box.hub.task(two.id).state, turns().length, attempts().length, attempts()[0].grantedAt], ['awaiting-quota', 1, 1, null], 'no turn the provider would refuse');
  // It runs once the limit reset, as it was allowed.
  clock.now = reset + 1000;
  box.mesh.bridge.kick();
  await settled(two.id, 'completed');
  assert.deepEqual([turns().length, attempts().length], [2, 1]);
});

// What Codex answers when asked where it names no window (account/rateLimits/read, both windows null), as the Mesh hears
// it: what it says of them is not known.
const noWindow = () => ({ provider: 'codex', ...codexUsage({ primary: null, secondary: null }) });

test('a read that names no window, or that says a window is used up without when it resets, lets no task held for a limit go before it resets; one that says included usage is allowed does', async t => {
  const f = await fixture(t), { box, clock, settled, turns } = f;
  onSecond(clock);
  const reset = clock.now + 3 * HOUR;
  box.mesh.bridge.heard({ provider: 'codex', ...codexUsage({ primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: reset / 1000 } }) });
  const task = f.send();
  await answer(box.service, (await f.question(task.id)).id, 'allow_once');
  await settled(task.id, 'awaiting-quota');
  assert.deepEqual([box.hub.store.task(task.id).quotaUntil, turns().length], [reset, 0]);
  const looked = async () => { for (let i = 0; i < 3; i++) { box.mesh.bridge.kick(); await new Promise(resolve => setTimeout(resolve, 60)); } return [box.hub.task(task.id).state, turns().length, box.hub.status().quota]; };
  box.mesh.bridge.heard(noWindow());
  assert.deepEqual(await looked(), ['awaiting-quota', 0, { 'codex@pc': new Date(reset).toISOString() }]);
  // Used up still, its reset not said this time: held for half an hour from now, and not for less than it waits already.
  box.mesh.bridge.heard({ provider: 'codex', ...codexUsage({ primary: { usedPercent: 100, windowDurationMins: 300 } }) });
  assert.deepEqual(await looked(), ['awaiting-quota', 0, { 'codex@pc': new Date(reset).toISOString() }]);
  // Codex says included usage is allowed: the task runs now, before the window it said would reset.
  box.mesh.bridge.heard({ provider: 'codex', ...codexUsage({ primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: reset / 1000 } }, { ordinaryUsageAllowed: true }) });
  await settled(task.id, 'completed');
  assert.ok(clock.now < reset, 'before the limit it said would have reset');
  const status = await box.service.call('mesh.status', {}, local);
  assert.deepEqual([status.quota, status.targets[0].usage.goesOn, turns().length], [{}, 'included usage allowed', 1]);
});

test('a limit said to be used up without when it resets holds what is allowed then for half an hour from when it was said, then lets it run', async t => {
  const f = await fixture(t), { box, clock, settled, turns } = f;
  onSecond(clock);
  const said = clock.now;
  box.mesh.bridge.heard({ provider: 'codex', ...codexUsage({ primary: { usedPercent: 100, windowDurationMins: 300 } }) });
  const task = f.send();
  await answer(box.service, (await f.question(task.id)).id, 'allow_once');
  await settled(task.id, 'awaiting-quota');
  assert.deepEqual([box.hub.store.task(task.id).quotaUntil, turns().length], [said + 30 * 60000, 0]);
  clock.now = said + 30 * 60000 + 1000;
  box.mesh.bridge.kick();
  await settled(task.id, 'completed');
  assert.equal(turns().length, 1);
});

test('a limit that refused a turn still holds the target after a read that names no window', async t => {
  const f = await fixture(t), { box, clock, factory, settled, turns } = f;
  onSecond(clock);
  const reset = clock.now + 2 * HOUR;
  let refused = false;
  factory.during = () => { if (!refused) { refused = true; throw fail('usage_limit', 'You have hit your usage limit.', { quota: { resetsAt: reset, limit: 'seven_day' } }); } };
  const task = f.send();
  await answer(box.service, (await f.question(task.id)).id, 'allow_once');
  await settled(task.id, 'awaiting-quota');
  await until(() => box.hub.store.slotsInUse() === 0, 'the session of the refused turn to end');
  box.mesh.bridge.heard(noWindow());
  for (let i = 0; i < 3; i++) { box.mesh.bridge.kick(); await new Promise(resolve => setTimeout(resolve, 60)); }
  assert.deepEqual([box.hub.task(task.id).state, turns().length], ['awaiting-quota', 1]);
  assert.deepEqual(box.hub.status().quota, { 'codex@pc': new Date(reset).toISOString() });
  clock.now = reset + 1000;
  box.mesh.bridge.kick();
  await settled(task.id, 'completed');
  assert.equal(turns().length, 2);
});

test('a task of claude@pc runs while Claude Code says extra usage carries requests past its plan limit, and the status says so', async t => {
  const claude = claudeStandIn();
  const f = await fixture(t, { adapterFactory: claude.make }), { box, clock, muse, settled } = f;
  onSecond(clock);
  box.mesh.bridge.claudeStatus = signedIn; box.mesh.bridge.claudeInfo = release;
  await box.service.call('mesh.target.add', { projectId: f.project.id, provider: 'claude', model: 'sonnet' }, local);
  await box.service.call('mesh.connector.allow', { connectorId: muse.id, targets: ['codex@pc', 'claude@pc'] }, local);
  // What Claude Code 2.1.319 sends while it runs on extra usage past the weekly plan limit.
  box.mesh.bridge.heard({ provider: 'claude', ...claudeUsage({ status: 'rejected', isUsingOverage: true, overageStatus: 'allowed', rateLimitType: 'seven_day', resetsAt: (clock.now + 72 * HOUR) / 1000 }) });
  const task = box.hub.createTask(muse.id, { target: 'claude@pc', title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'x1' });
  await until(() => pending(box, task.id).length === 1, 'the question');
  await answer(box.service, pending(box, task.id)[0].id, 'allow_once');
  await settled(task.id, 'completed');
  const status = await box.service.call('mesh.status', {}, local), usage = status.targets.find(target => target.id === 'claude@pc').usage;
  assert.deepEqual([status.quota, usage.goesOn], [{}, 'using extra usage']);
  assert.match(usage.text, /^7-day: reached \(using extra usage\), resets /);
});

test('the rules allow nothing while the target\'s limit is known to be used up: the owner is asked, and no task of the rule\'s day goes to waiting', async t => {
  const claude = claudeStandIn();
  const f = await fixture(t, { adapterFactory: claude.make }), { box, clock, muse, settled } = f;
  onSecond(clock);
  box.mesh.bridge.claudeStatus = signedIn; box.mesh.bridge.claudeInfo = release;
  await box.service.call('mesh.target.add', { projectId: f.project.id, provider: 'claude', model: 'sonnet' }, local);
  await box.service.call('mesh.connector.allow', { connectorId: muse.id, targets: ['codex@pc', 'claude@pc'] }, local);
  await box.service.call('mesh.policy.set', { target: 'claude@pc', rules: [{ id: 'muse', connectors: [muse.id], limit: 5 }] }, local);
  let keys = 0;
  const sendClaude = () => box.hub.createTask(muse.id, { target: 'claude@pc', title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'u' + (++keys) });
  // Claude Code said its weekly limit refused a request (as a session of the target does): no turn of the target was
  // refused, so no day was marked, and the limit is known to be used up for an hour.
  box.mesh.bridge.heard({ provider: 'claude', ...claudeUsage({ status: 'rejected', rateLimitType: 'seven_day', resetsAt: (clock.now + HOUR) / 1000 }) });
  assert.equal(box.hub.quotaUntil('claude@pc'), 0);
  const first = sendClaude();
  await until(() => pending(box, first.id).length === 1, 'the owner to be asked, though the rule would allow it');
  assert.equal(box.hub.ownerTask(first.id).attempts[0].decision, null);
  assert.equal((await box.service.call('mesh.policy.show', { target: 'claude@pc' }, local)).items[0].rules[0].allowedToday, 0);
  // Once it reset, the rule allows again.
  clock.now += HOUR + 1000;
  const second = sendClaude();
  await settled(second.id, 'completed');
  assert.equal(box.hub.ownerTask(second.id).attempts[0].decidedBy, 'policy:claude@pc/muse');
});
