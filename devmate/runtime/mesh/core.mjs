import { createHash, randomBytes, randomInt } from 'node:crypto';
import { DomainError } from '../store.mjs';

// The rules of the Mesh Hub, as functions of what is stored and of the time they are given (the clock is injected):
// which task states and attempt phases there are, who may do what, when an attempt may start, what a call that comes
// again is answered, and what is counted against the budget. MeshHub applies them to the store, one transaction for
// every change.

// awaiting-quota: allowed, but a usage limit of the owner's account with the provider refused it when it was tried, or
// was known to be used up before it started (holdForQuota); it runs by itself once the limit resets (MESH.md).
export const TASK_STATES = Object.freeze(['submitted', 'awaiting-approval', 'awaiting-quota', 'working', 'completed', 'failed', 'rejected', 'canceled', 'unknown']);
// A task in one of these has no attempt that runs, and nothing a connector does changes it.
export const ENDED = new Set(['completed', 'failed', 'rejected', 'canceled', 'unknown']);
export const OUTCOMES = Object.freeze(['completed', 'failed', 'canceled', 'rejected', 'revoked', 'unknown']);
// The one target of the first phase, and the provider it runs.
export const FIXED_TARGET = 'codex@pc';
// The target of a provider on this computer.
export const targetOf = provider => provider + '@pc';
export const LIMITS = Object.freeze({
  // The owner is shown at most 20,000 characters of a task where they are asked about it: an instruction of at most
  // this many bytes, with the line that says where it comes from, is always shown whole.
  instructionBytes: 16384, titleChars: 200, answerBytes: 16384, reasonChars: 64,
  defaultDeadlineMs: 24 * 3600000, maxDeadlineMs: 7 * 24 * 3600000,
  // How long a turn that was told to stop has to confirm that it did, before its outcome is called unknown.
  cancelConfirmMs: 10 * 60000,
  receiptMs: 7 * 24 * 3600000, acknowledgedMs: 30 * 24 * 3600000,
  // Messages, both ways (MESH_DESIGN.md 22.4): what one may hold, how many a connector sends this computer a day, and
  // how many may wait unacknowledged on either side.
  subjectChars: 200, messageBytes: 16384, messagesPerDay: 50, unreadMessages: 200,
  // Rules that allow tasks without asking (MESH_DESIGN.md 22.12): at most this many for a target, each allowing at most
  // this many tasks a day (and never more than the starts of a day).
  policyRules: 10, policyDailyLimit: 10,
  // The paired phones (MESH_DESIGN.md 22.11, 22.12): how many may count at once, how long a link and a code are good for,
  // how long a phone that is not used keeps counting, and how many wrong codes end every pairing that waits for one.
  phones: 3, pairingMs: 10 * 60000, phoneIdleMs: 30 * 24 * 3600000, wrongCodes: 5,
  // How long a task waits to be tried again where a usage limit refused it without saying when it resets, and at least,
  // where the time it says is past or at hand (a clock of this computer ahead of the provider's, a stale reading).
  quotaRetryMs: 30 * 60000, quotaLeastMs: 5 * 60000
});
// note: something to know; task: something to do, answered by a message that names it as replyTo.
export const MESSAGE_KINDS = Object.freeze(['note', 'task']);
// Where a message from a connector goes, and what sends one to a connector: the owner's side of this computer.
export const PC = 'pc';
// The target names a connector may be allowed. devmate mesh target add registers codex@pc and claude@pc; agy@pc is a
// name held for the Antigravity target of MESH_DESIGN.md 22.3, which cannot be registered yet.
export const TARGET_ID = /^(codex|claude|agy)@pc$/;
export const DEFAULT_BUDGET = Object.freeze({ concurrency: 1, dailyStarts: 10, backlog: 5 });
// What every tool says, in one sentence: nothing runs without the owner, at their computer.
export const APPROVAL_NOTE = 'A task sent here runs on the owner\'s computer only once the owner allows it: at that computer, on a phone they paired with it, or by a rule they set there for that target.';
// What a rule of the owner's is called (lowercase letters, digits and dashes), and who decided what it allowed.
export const POLICY_RULE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const policyBy = (targetId, ruleId) => 'policy:' + targetId + '/' + ruleId;
// The local day a time falls on, as the times it begins and the next one begins.
export function dayBounds(ms) {
  const day = new Date(ms);
  return { from: new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime(), to: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() };
}

const TOKEN = /^dmm_[A-Za-z0-9_-]{43}$/;
export const newToken = () => 'dmm_' + randomBytes(32).toString('base64url');
export const tokenHash = token => createHash('sha256').update(token).digest('hex');
// A connector credential, as it stands in an Authorization header. Anything else is no credential.
export function presentedToken(header) {
  const match = /^Bearer (\S+)$/i.exec(typeof header === 'string' ? header.trim() : '');
  return match && TOKEN.test(match[1]) ? match[1] : null;
}
// What the Authorization headers of a request (every value, as sent) say on DevMate's own MCP: a Mesh credential among
// them is refused, whether it is valid, revoked or made up; several are refused as saying two things. null: neither.
// The two refusals are passed on as themselves wherever DevMate's MCP is reached through (OpenAI's tunnel among them).
export const OWNER_ROUTE_REFUSALS = Object.freeze({
  mesh_credential_on_owner_route: Object.freeze({ status: 401, message: 'This is a DevMate Mesh credential, which is accepted on the Mesh port (/mesh/mcp) only.' }),
  ambiguous_authorization: Object.freeze({ status: 400, message: 'This request has more than one Authorization header. Send one.' })
});
export function ownerRouteRefusal(values) {
  const code = values.some(value => /^\s*bearer\s+dmm_/i.test(String(value))) ? 'mesh_credential_on_owner_route' : values.length > 1 ? 'ambiguous_authorization' : null;
  return code ? { code, ...OWNER_ROUTE_REFUSALS[code] } : null;
}
export const newId = prefix => prefix + '-' + Date.now().toString(36).padStart(9, '0') + randomBytes(6).toString('hex');
// The date of the owner's computer, where the day of a start is counted.
export function localDay(ms) {
  const date = new Date(ms), pad = value => String(value).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}
const stable = value => Array.isArray(value) ? '[' + value.map(stable).join(',') + ']' : value && typeof value === 'object'
  ? '{' + Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}' : JSON.stringify(value ?? null);
export const fingerprint = value => createHash('sha256').update(stable(value)).digest('hex');
export const fault = (code, message) => new DomainError(code, message);

// The deadline of a new task: a day from now, or the time the connector asked for, at most a week from now.
export function deadlineFor(now, requested) {
  if (requested === undefined || requested === null) return now + LIMITS.defaultDeadlineMs;
  const at = Date.parse(requested);
  if (!Number.isFinite(at)) throw fault('invalid_input', 'deadline must be a date and time (ISO 8601), for example 2026-12-01T18:00:00Z.');
  if (at <= now) throw fault('invalid_input', 'deadline has passed already.');
  if (at - now > LIMITS.maxDeadlineMs) throw fault('invalid_input', 'deadline may be at most 7 days from now.');
  return at;
}
export function checkTask({ title, instruction }) {
  if (typeof title !== 'string' || !title.trim() || title.length > LIMITS.titleChars) throw fault('invalid_input', 'title is required, at most ' + LIMITS.titleChars + ' characters.');
  if (typeof instruction !== 'string' || !instruction.trim()) throw fault('invalid_input', 'instruction is required.');
  if (Buffer.byteLength(instruction, 'utf8') > LIMITS.instructionBytes) throw fault('instruction_too_long', 'instruction may be at most ' + LIMITS.instructionBytes + ' bytes (UTF-8), so that the owner is shown all of it.');
}
export function checkMessage({ kind, subject, body }) {
  if (!MESSAGE_KINDS.includes(kind)) throw fault('invalid_input', 'kind is note or task.');
  if (typeof subject !== 'string' || !subject.trim() || subject.length > LIMITS.subjectChars) throw fault('invalid_input', 'subject is required, at most ' + LIMITS.subjectChars + ' characters.');
  if (typeof body !== 'string' || !body.trim()) throw fault('invalid_input', 'body is required.');
  if (Buffer.byteLength(body, 'utf8') > LIMITS.messageBytes) throw fault('message_too_long', 'body may be at most ' + LIMITS.messageBytes + ' bytes (UTF-8).');
}
// A code that goes out with a result: DevMate's own words for why something ended, and nothing else.
export const reasonCode = value => typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : value ? 'agent_error' : null;
// The sentence a connector is told with such a code (detail): why the task ended, or waits, in words that need no
// knowledge of this computer. Nothing of the agent's own words, nothing of this computer.
const UNSETTLED = 'The owner\'s computer cannot tell whether the task ran (it stopped meanwhile): the owner settles it there.';
export const DETAILS = Object.freeze({
  owner: 'The owner did not allow this task.', delegation_off: 'The owner switched delegation off on their computer.',
  target_unavailable: 'The target cannot run tasks now: it is not enabled, or its project is not shared for writing.',
  deadline: 'The deadline passed before the task could run.', requested: 'Canceled as the connector asked.', connector_revoked: 'The credential of the connector was revoked.',
  usage_limit: 'The usage limit of the owner\'s account with the provider is used up: the task runs again by itself when it resets.',
  quota_exhausted: 'The usage limit of the owner\'s account with the provider is used up and does not reset before the deadline.',
  turn_failed: 'The agent\'s turn failed.', process_error: 'The agent\'s process failed.', process_exited: 'The agent\'s process ended before its turn did.',
  turn_timeout: 'The turn took longer than it may.', turn_stalled: 'The agent made no progress for too long.',
  isolation_unverified: 'The agent\'s session was not the confined one it has to be, so it was stopped.', local_write_failed: 'The owner\'s computer could not write the task down.',
  stopped_locally: 'The owner stopped it at their computer.', runtime_interrupted: UNSETTLED, outcome_unknown: UNSETTLED, start_interrupted: UNSETTLED, delivery_missing: UNSETTLED,
  local_record_missing: UNSETTLED, cancel_unconfirmed: 'The agent did not confirm that it stopped: the owner settles the task at their computer.'
});
// What a connector is told of an allowed task that was not started because the limit is known to be used up (holdForQuota).
export const HELD_FOR_QUOTA = 'The usage limit of the owner\'s account with the provider is used up: the task starts by itself when it resets.';
// When a task id was made (newId): the time it carries, or null for what is no task id.
export function idTime(id) {
  const match = /^mtask-([0-9a-z]{9})[0-9a-f]{12}$/.exec(String(id));
  return match ? parseInt(match[1], 36) : null;
}

// Why an attempt may not be given its start grant now, or null where it may. wait: the reason passes by itself
// (a pause, a full budget); otherwise the attempt cannot start at all.
// target: the target as it is now. The owner approved the target as it was when they were asked (its version): one
// registered anew since is asked about again (target_changed), one that is no longer enabled ends the attempt.
// quotaUntil: until when a usage limit of the owner's account keeps the target's tasks from starting. An attempt that
// tries a task again after such a limit (retryOf) is not another start of the day: its task's start was counted.
// recheck: the target's program changed since its gate, which runs again before anything of it starts (target_recheck).
export function grantRefusal({ task, attempt, target, now, paused, delegation, inUse, startsToday, budget, quotaUntil = null, recheck = null }) {
  if (!task || !attempt || task.currentAttempt !== attempt.id) return { code: 'not_current', wait: false };
  if (task.cancelAt) return { code: task.cancelReason === 'deadline' ? 'deadline' : 'canceled', wait: false };
  if (!['awaiting-approval', 'awaiting-quota'].includes(task.state) || attempt.phase !== 'approved') return { code: 'not_approved', wait: false };
  if (task.deadline <= now) return { code: 'deadline', wait: false };
  if (delegation === 'off') return { code: 'delegation_off', wait: false };
  if (!target?.enabled) return { code: 'target_unavailable', wait: false };
  if (target.version !== attempt.targetVersion) return { code: 'target_changed', wait: false };
  if (paused) return { code: 'paused', wait: true };
  if (quotaUntil > now) return { code: 'quota_wait', wait: true };
  if (recheck) return { code: 'target_recheck', wait: true, why: recheck.why };
  if (inUse >= budget.concurrency) return { code: 'budget_concurrency', wait: true };
  if (startsToday >= budget.dailyStarts && !attempt.retryOf) return { code: 'budget_daily', wait: true };
  return null;
}
// The task state an attempt that ended leaves behind. A stop that was asked for ends as canceled, one that the
// deadline asked for as failed (deadline); a turn that finished first is what it was.
export function endState(outcome, cancelReason) {
  if (outcome === 'completed') return { state: 'completed' };
  if (outcome === 'rejected') return { state: 'rejected' };
  if (outcome === 'unknown') return { state: 'unknown' };
  if (outcome === 'canceled') return cancelReason === 'deadline' ? { state: 'failed', reason: 'deadline' } : { state: 'canceled' };
  return { state: 'failed' };
}
const iso = ms => ms === null || ms === undefined ? null : new Date(ms).toISOString();
// What a change returns where it changed nothing (the same decision given again): no line in the audit.
const UNCHANGED = new WeakSet();

// What a connector is told of a task: its own words back (title and target), where it stands, and the checked result.
// The instruction, the attempts and every id of this computer stay here.
export function taskView(task) {
  return { id: task.id, target: task.target, title: task.title, state: task.state, createdAt: iso(task.createdAt), updatedAt: iso(task.updatedAt), deadline: iso(task.deadline),
    ...(task.cancelAt ? { cancel: { requestedAt: iso(task.cancelAt), reason: task.cancelReason } } : {}),
    ...(task.reason ? { reason: task.reason } : {}), ...(task.detail ? { detail: task.detail } : {}), ...(task.quotaUntil ? { quotaResetsAt: iso(task.quotaUntil) } : {}),
    ...(task.result ? { result: task.result } : {}),
    // The owner's note where they settled the task, where it passed the check of what leaves this computer.
    ...(task.note && !task.noteWithheld ? { note: task.note } : {}), ...(task.noteWithheld ? { noteWithheld: true } : {}) };
}
// The same for the owner, with what is theirs to see.
const ownerView = (task, attempts) => ({ ...taskView(task), requester: task.requester, instruction: task.instruction, ...(task.note ? { ownerNote: task.note } : {}),
  attempts: attempts.map(attempt => ({ id: attempt.id, phase: attempt.phase, decision: attempt.decision, ...(attempt.decidedBy ? { decidedBy: attempt.decidedBy } : {}), outcome: attempt.outcome, reason: attempt.reason,
    claimedAt: iso(attempt.claimedAt), grantedAt: iso(attempt.grantedAt), endedAt: iso(attempt.endedAt), stopConfirmed: attempt.stopConfirmed, slotHeld: attempt.slotHeld && !attempt.slotReleased })) });

export class MeshHub {
  // clock: the time it is, in milliseconds. onChange: told after every commit that may give the bridge work. usage: what
  // the providers said of the usage limits of the owner's account, by target (UsageReadings, in memory: ./usage.mjs).
  constructor({ store, clock = () => Date.now(), budget = DEFAULT_BUDGET, onChange = () => {}, usage = null }) {
    Object.assign(this, { store, clock, budget: { ...DEFAULT_BUDGET, ...budget }, onChange, usage });
  }

  // One change, its audit line and what it tells the bridge, committed together. A refusal is audited too.
  change(actor, operation, object, work) {
    const at = this.clock();
    let result, unchanged = false;
    try {
      result = this.store.transaction(() => {
        const value = work(at);
        unchanged = !!value && typeof value === 'object' && UNCHANGED.has(value);
        if (!unchanged) this.store.audit({ at, actor, operation, object: typeof object === 'function' ? object(value) : object, ok: true });
        return value;
      });
    }
    catch (error) {
      if (error instanceof DomainError) { try { this.store.audit({ at, actor, operation, object: typeof object === 'function' ? null : object, ok: false, code: error.code }); } catch { /* the refusal is what matters */ } }
      throw error;
    }
    // (What changed nothing gives the bridge nothing to do.)
    if (!unchanged) { try { this.onChange(); } catch { /* the bridge looks again on its own */ } }
    return result;
  }
  notify(task, event, at, extra = {}) {
    const fresh = this.store.task(task.id);
    const body = { taskId: task.id, event, state: fresh.state, ...(fresh.reason ? { reason: fresh.reason } : {}), ...(fresh.detail ? { detail: fresh.detail } : {}),
      ...(fresh.quotaUntil ? { quotaResetsAt: iso(fresh.quotaUntil) } : {}), ...(fresh.result ? { result: fresh.result } : {}), ...extra };
    this.store.insertNotification({ recipient: task.requester, seq: this.store.nextSeq(task.requester), taskId: task.id, event, body, createdAt: at });
  }
  paused(targetId) { return this.store.setting('paused') === true || this.store.target(targetId)?.paused === true; }

  // ----- connectors -----

  // The connector a request comes from, looked up anew for every request: a revoked one is nobody at once.
  authenticate(header) {
    const token = presentedToken(header);
    if (!token) return null;
    const connector = this.store.connectorByHash(tokenHash(token));
    return connector && !connector.revokedAt ? connector : null;
  }
  live(connectorId) {
    const connector = this.store.connector(connectorId);
    if (!connector || connector.revokedAt) throw fault('unauthorized', 'This connector credential was revoked.');
    return connector;
  }
  targetsFor(connectorId) {
    const connector = this.live(connectorId);
    return { items: connector.allowedTargets.map(id => this.store.target(id)).filter(target => target?.enabled)
      .map(target => ({ id: target.id, description: target.description, paused: this.paused(target.id) })), epoch: this.epoch() };
  }
  // The number of the Hub's epoch (MeshStore.openEpoch): where it is another than a connector saw, the tasks it sent
  // before are not here any more.
  epoch() { return this.store.setting('epoch')?.n ?? null; }
  // A call that may come again (its answer may have been lost) is answered the first time's way: by its key, for as
  // long as the receipt is kept. The same key with other arguments is a mistake of the caller's.
  repeated(connectorId, operation, key, args, at) {
    const receipt = this.store.receipt(connectorId, operation, key);
    if (!receipt || at - receipt.createdAt > LIMITS.receiptMs) return null;
    if (receipt.fingerprint !== fingerprint(args)) throw fault('idempotency_conflict', 'This idempotencyKey was used before with other arguments. Use a new key for a new request.');
    return receipt.result;
  }
  createTask(connectorId, { target, title, instruction, deadline, idempotencyKey }) {
    const args = { target, title, instruction, deadline: deadline ?? null };
    return this.change('connector:' + connectorId, 'mesh_task_create', value => value?.id || null, at => {
      const connector = this.live(connectorId);
      const again = this.repeated(connectorId, 'mesh_task_create', idempotencyKey, args, at);
      if (again) return again;
      if (!connector.allowedTargets.includes(target)) throw fault('target_not_allowed', 'This connector may not send tasks to ' + target + '. mesh_targets lists the ones it may.');
      const registered = this.store.target(target);
      if (!registered?.enabled) throw fault('target_unavailable', 'The target ' + target + ' is not enabled on the owner\'s computer.');
      checkTask({ title, instruction });
      const due = deadlineFor(at, deadline);
      // What waits, counted in the same commit: a pause does not make room.
      const waiting = this.store.countTasks(['submitted', 'awaiting-approval']);
      if (waiting >= this.budget.backlog) throw fault('backlog_full', waiting + ' tasks already wait to be taken up or approved (at most ' + this.budget.backlog + '). Send this one again once some have been answered.');
      const task = { id: newId('mtask'), requester: connector.id, target, title, instruction, state: 'submitted', deadline: due, createdAt: at, updatedAt: at };
      this.store.insertTask(task);
      const view = taskView(this.store.task(task.id));
      this.store.saveReceipt(connectorId, 'mesh_task_create', idempotencyKey, fingerprint(args), view, at);
      return view;
    });
  }
  own(connectorId, taskId) {
    const task = this.store.task(taskId), epoch = this.store.setting('epoch'), made = idTime(taskId);
    // A task id made before this epoch began whose task is not here was lost when the Hub's file was put back from a
    // copy or made anew: said as that, so that the connector knows to send it again.
    if (!task && made !== null && epoch && made < epoch.since) throw fault('task_epoch_void', 'The task ' + String(taskId).slice(0, 80) + ' was sent before the Mesh of the owner\'s computer was restored from a copy or set up anew (epoch ' + epoch.n + '): it is not there any more. Send it again if it is still wanted.');
    // Another connector's task is not said to exist.
    if (!task || task.requester !== connectorId) throw fault('not_found', 'No task of this connector has the id ' + String(taskId).slice(0, 80) + '.');
    return task;
  }
  getTask(connectorId, taskId) { this.live(connectorId); return taskView(this.own(connectorId, taskId)); }
  listTasks(connectorId, { state, after, limit = 50 }) {
    this.live(connectorId);
    if (after && this.store.task(after)?.requester !== connectorId) throw fault('invalid_cursor', 'after is not a task of this connector: give the nextAfter of the page before.');
    const items = this.store.tasks({ requester: connectorId, states: state ? [state] : null, after, limit: limit + 1 });
    return { items: items.slice(0, limit).map(taskView), ...(items.length > limit ? { nextAfter: items[limit - 1].id } : {}) };
  }
  cancelTask(connectorId, { taskId, idempotencyKey }) {
    const args = { taskId };
    return this.change('connector:' + connectorId, 'mesh_task_cancel', taskId, at => {
      this.live(connectorId);
      const again = this.repeated(connectorId, 'mesh_task_cancel', idempotencyKey, args, at);
      if (again) return again;
      this.own(connectorId, taskId);
      this.requestCancel(taskId, 'requested', at);
      const view = taskView(this.store.task(taskId));
      this.store.saveReceipt(connectorId, 'mesh_task_cancel', idempotencyKey, fingerprint(args), view, at);
      return view;
    });
  }
  // A cancel request, of the connector or of the deadline, is written on the task first. What has not begun ends at
  // once; an attempt that waits for the owner ends with it (the bridge takes the question back); one that has its
  // start grant is ended by the bridge, at the step it has come to. A task that ended stays as it is.
  requestCancel(taskId, reason, at) {
    const task = this.store.task(taskId);
    if (!task || ENDED.has(task.state) || task.cancelAt) return task;
    this.store.updateTask(taskId, { cancelAt: at, cancelReason: reason, updatedAt: at });
    if (['submitted', 'awaiting-approval', 'awaiting-quota'].includes(task.state)) {
      // (A task that waited for a usage limit past its deadline ends with that, and with when the limit resets.)
      const why = reason === 'deadline' && task.state === 'awaiting-quota' ? 'quota_exhausted' : reason;
      if (task.currentAttempt) this.store.updateAttempt(task.currentAttempt, { phase: 'ended', outcome: 'revoked', reason: why, endedAt: at });
      const end = endState('canceled', reason), ended = why === 'quota_exhausted' ? why : end.reason || reason;
      this.store.updateTask(taskId, { state: end.state, reason: ended, detail: DETAILS[ended] || null, currentAttempt: null, updatedAt: at });
      this.notify(task, end.state === 'failed' ? 'failed' : 'canceled', at);
    }
    return this.store.task(taskId);
  }
  // Unacknowledged notifications by number, from after on: one that is not acknowledged is handed out again. What is
  // handed out is noted, so that only that can be acknowledged.
  inbox(connectorId, { after = 0, limit = 50 }) {
    this.live(connectorId);
    return this.store.transaction(() => {
      const items = this.store.unacknowledged(connectorId, after, limit + 1).slice(0, limit + 1), page = items.slice(0, limit);
      this.store.delivered(connectorId, page.map(item => item.seq), this.clock());
      return { items: page, ...(items.length > limit ? { nextAfter: items[limit - 1].seq } : {}), epoch: this.epoch() };
    });
  }
  // Up to a number, of what was handed out: one that has not been is not acknowledged in advance.
  ack(connectorId, { upTo }) {
    return this.change('connector:' + connectorId, 'mesh_ack', null, at => {
      this.live(connectorId);
      const upToSeq = Math.min(upTo, this.store.lastDelivered(connectorId));
      return { acknowledged: this.store.acknowledge(connectorId, upToSeq, at), upTo: upToSeq };
    });
  }

  // ----- the bridge (in this process) -----

  task(id) { return this.store.task(id); }
  attempt(id) { return this.store.attempt(id); }
  liveAttempts() { return this.store.liveAttempts(); }
  unconfirmed() { return this.store.unconfirmed(); }
  // What the bridge may take up now: the oldest tasks that wait for a target that is enabled and not paused.
  claimable(limit = 20) {
    if (this.store.setting('paused') === true) return [];
    const usable = new Set(this.store.targets().filter(target => target.enabled && !target.paused).map(target => target.id));
    return this.store.tasks({ states: ['submitted'], limit: 200 }).filter(task => usable.has(task.target) && !task.cancelAt).slice(0, limit);
  }
  overdue() { return this.store.overdue(this.clock()); }
  expire(taskId) { return this.change('bridge', 'deadline', taskId, at => this.requestCancel(taskId, 'deadline', at)); }
  claim(taskId) {
    return this.change('bridge', 'claim', taskId, at => {
      const task = this.store.task(taskId);
      const target = task ? this.store.target(task.target) : null;
      if (task?.state !== 'submitted' || task.cancelAt || this.paused(task.target) || !target?.enabled) throw fault('not_claimable', 'This task is not waiting to be taken up.');
      // What the owner is asked about is the target as it is now: this version of it.
      const attempt = { id: newId('mattempt'), taskId, targetVersion: target.version, claimedAt: at };
      this.store.insertAttempt(attempt);
      this.store.updateTask(taskId, { state: 'awaiting-approval', currentAttempt: attempt.id, updatedAt: at });
      return this.store.attempt(attempt.id);
    });
  }
  // The owner's decision about one attempt, from wherever they gave it (the approval in the workbench or devmate mesh
  // approve|reject: by owner; their paired phone: phone:<id>; a rule of theirs, decideByPolicy): one transaction, and the
  // only thing that decides. by is who the audit says decided. A refusal writes the end of the attempt and of the task,
  // and the notification; an approval starts nothing. The same decision a second time is no change.
  decide(attemptId, decision, by, reason) {
    return this.change(by, decision === 'approved' ? 'approve' : 'reject', attemptId, at => this.decideNow(at, attemptId, decision, by, reason));
  }
  decideNow(at, attemptId, decision, by, reason) {
    const attempt = this.store.attempt(attemptId);
    const task = attempt ? this.store.task(attempt.taskId) : null;
    if (attempt?.decision === decision && (decision === 'rejected' || attempt.phase !== 'claimed')) { UNCHANGED.add(attempt); return attempt; }
    if (!attempt || !task || task.currentAttempt !== attemptId || attempt.phase !== 'claimed') throw fault('not_awaiting_approval', 'This attempt does not wait for a decision any more' + (task && ENDED.has(task.state) ? ': its task is ' + task.state + '.' : '.'));
    if (task.cancelAt) throw fault('canceled', 'The task was canceled before this decision.');
    if (task.deadline <= at) throw fault('deadline', 'The deadline of this task has passed.');
    if (decision === 'approved') { this.store.updateAttempt(attemptId, { phase: 'approved', decision, decidedBy: by, decidedAt: at }); return this.store.attempt(attemptId); }
    // (What the owner wrote as their reason stays with the attempt, for them: the connector is told that the owner refused.)
    this.store.updateAttempt(attemptId, { phase: 'ended', decision, decidedBy: by, decidedAt: at, outcome: 'rejected', reason: reason || 'owner', endedAt: at });
    this.store.updateTask(task.id, { state: 'rejected', reason: 'owner', currentAttempt: null, updatedAt: at });
    this.notify(task, 'rejected', at);
    return this.store.attempt(attemptId);
  }

  // ----- the owner's rules that allow tasks without asking (MESH_DESIGN.md 22.11, 22.12) -----

  // Why the rules of a target allow nothing now, or null: a target that is not enabled, or whose gate did not show that
  // nothing outside its copy can be read or written (confined); rules the runtime switched off (policyOff: the program
  // the gate checked is another one now, the project holds committed credentials, the Mesh's CLAUDE_CONFIG_DIR holds
  // settings), until the owner sets them again; rules set for the target as it was before it was registered anew.
  policyInactive(target) {
    if (!target?.enabled) return 'target_unavailable';
    if (target.gate?.confined !== true) return 'not_confined';
    const off = this.store.setting('policy-off:' + target.id);
    if (off) return off;
    const rules = this.store.policies(target.id);
    if (rules.length && rules[0].targetVersion !== target.version) return 'target_changed';
    return null;
  }
  // The rule that allows an attempt without asking now, or null. The first rule that names the task's connector and
  // whose bound on the instruction it keeps decides; one that allowed its number of tasks today allows no more (the
  // owner is asked). The connector is one that may still send to the target.
  policyRule(attempt, task, at = this.clock()) {
    const target = task ? this.store.target(task.target) : null;
    if (!attempt || !task || task.currentAttempt !== attempt.id || attempt.phase !== 'claimed' || this.policyInactive(target)) return null;
    // (On a day a usage limit refused a task of the target, and while its limit is known to be used up (heldUntil: the
    // provider said so, or its tasks wait for it), the rules allow nothing more: the owner is asked, and no rule's count
    // of the day goes to tasks that would only wait.)
    if (this.store.setting('quota:' + target.id)?.day === localDay(at) || this.heldUntil(target.id) > at) return null;
    const connector = this.store.connector(task.requester);
    if (!connector || connector.revokedAt || !connector.allowedTargets.includes(target.id)) return null;
    const bytes = Buffer.byteLength(task.instruction), rule = this.store.policies(target.id).find(item => item.connectors.includes(connector.id) && (item.maxInstructionBytes === null || bytes <= item.maxInstructionBytes));
    if (!rule) return null;
    const { from, to } = dayBounds(at);
    return this.store.policyUses(policyBy(target.id, rule.id), from, to) < rule.limit ? rule : null;
  }
  // An attempt allowed by a rule: the same decision as the owner's, with the rule as who decided, looked at again in the
  // commit that writes it. Returns the attempt, or null where no rule allows it.
  decideByPolicy(attemptId) {
    const attempt = this.store.attempt(attemptId), task = attempt ? this.store.task(attempt.taskId) : null, rule = this.policyRule(attempt, task);
    if (!rule) return null;
    const by = policyBy(task.target, rule.id);
    return this.change(by, 'approve', attemptId, at => {
      if (this.policyRule(this.store.attempt(attemptId), this.store.task(task.id), at)?.id !== rule.id) throw fault('policy_changed', 'The rule no longer allows this task.');
      return this.decideNow(at, attemptId, 'approved', by);
    });
  }
  // Whether the rule that allowed an attempt would allow it still, as its start grant is about to be given: the rule is
  // there, for the target as it is, names the connector, which may still send to the target, and the rules are not
  // switched off. (Its count was taken when it allowed it.)
  policyHolds(attempt, task) {
    const target = this.store.target(task.target), prefix = policyBy(task.target, '');
    if (this.policyInactive(target) || !attempt.decidedBy.startsWith(prefix)) return false;
    const rule = this.store.policies(target.id).find(item => item.id === attempt.decidedBy.slice(prefix.length)), connector = this.store.connector(task.requester);
    return !!rule && rule.connectors.includes(task.requester) && !!connector && !connector.revokedAt && connector.allowedTargets.includes(target.id);
  }
  // The rules of a target, said anew by the owner: all of them at once (none: there are none). Rules that allow anything
  // are only for a target whose gate showed that nothing outside its copy can be read or written, and not for a project
  // that has committed files that look like credentials (credentials: those, found by the caller).
  setPolicy(targetId, rules, { credentials = [] } = {}) {
    return this.change('owner', 'policy_set', targetId, at => {
      const target = this.store.target(targetId);
      if (!target) throw fault('not_found', 'No target has the id ' + targetId + '.');
      if (rules.length && (!target.enabled || target.gate?.confined !== true)) throw fault('policy_needs_confined_target', targetId + ' is not a target whose gate showed that nothing outside its copy can be read or written (claude@pc, once its gate passed): its tasks are allowed one at a time.');
      if (rules.length && credentials.length) throw fault('policy_project_protected_files', 'The project of ' + targetId + ' has committed files that look like credentials (' + credentials.slice(0, 5).join(', ') + (credentials.length > 5 ? ', …' : '') +
        '): a task a rule allows could read them with nobody looking. Take them out of the repository, then set the rules again.');
      if (rules.length > LIMITS.policyRules) throw fault('invalid_input', 'At most ' + LIMITS.policyRules + ' rules for a target.');
      const most = Math.min(LIMITS.policyDailyLimit, this.budget.dailyStarts), ids = new Set();
      for (const rule of rules) {
        if (!POLICY_RULE_ID.test(String(rule.id)) || ids.has(rule.id)) throw fault('invalid_input', 'Each rule has an id of its own, of lowercase letters, digits and dashes (at most 40): ' + String(rule.id).slice(0, 60));
        ids.add(rule.id);
        if (!Array.isArray(rule.connectors) || !rule.connectors.length) throw fault('invalid_input', 'The rule ' + rule.id + ' names no connector: it names each connector it allows (devmate mesh status shows their ids).');
        for (const id of rule.connectors) {
          const connector = this.store.connector(id);
          if (!connector || connector.revokedAt) throw fault('not_found', 'The rule ' + rule.id + ' names ' + String(id).slice(0, 100) + ', which is no connector with a credential that holds.');
          if (!connector.allowedTargets.includes(targetId)) throw fault('invalid_input', 'The rule ' + rule.id + ' names the connector ' + id + ', which may not send tasks to ' + targetId + ' (devmate mesh connector allow).');
        }
        if (!Number.isInteger(rule.limit) || rule.limit < 1 || rule.limit > most) throw fault('invalid_input', 'The rule ' + rule.id + ': limit is how many tasks it allows a day, 1 to ' + most + ' (and no more than the starts of a day).');
        if (rule.maxInstructionBytes !== undefined && (!Number.isInteger(rule.maxInstructionBytes) || rule.maxInstructionBytes < 1 || rule.maxInstructionBytes > LIMITS.instructionBytes))
          throw fault('invalid_input', 'The rule ' + rule.id + ': maxInstructionBytes is 1 to ' + LIMITS.instructionBytes + '.');
      }
      this.store.replacePolicies(targetId, rules, target.version, at);
      this.store.setting('policy-off:' + targetId, null);
      return this.policies(targetId).items[0];
    });
  }
  // ----- the phones the owner paired with the approval page (MESH_DESIGN.md 22.11, 22.12) -----

  // A phone counts while it was confirmed at this computer, is not revoked, and was used in the last 30 days.
  phoneCounts(phone, at) { return phone?.state === 'active' && !phone.revokedAt && at - (phone.lastUsedAt ?? phone.confirmedAt) < LIMITS.phoneIdleMs; }
  // A one-time link a phone is paired with, given at the public address it works on (origin). Only the latest one
  // works; its secret is said this once, and only its hash is kept.
  pairPhone({ name, origin }) {
    const secret = randomBytes(32).toString('base64url'), id = newId('mpair');
    return this.change('owner', 'phone_pair', id, at => {
      if (this.store.phones().filter(phone => this.phoneCounts(phone, at)).length >= LIMITS.phones) throw fault('phone_limit', 'Already ' + LIMITS.phones + ' phones are paired: revoke one first (devmate mesh phone list, devmate mesh phone revoke <id>).');
      this.store.dropPairings();
      this.store.insertPairing({ id, secretHash: tokenHash(secret), name, origin, createdAt: at, expiresAt: at + LIMITS.pairingMs });
      return { pairingId: id, secret, expiresAt: iso(at + LIMITS.pairingMs) };
    });
  }
  // The link of a secret, where it still pairs a phone at this address.
  pairing(secret, origin, at = this.clock()) {
    const pairing = typeof secret === 'string' && secret.length <= 200 ? this.store.pairingByHash(tokenHash(secret)) : null;
    return pairing && !pairing.usedAt && pairing.expiresAt > at && pairing.origin === origin ? pairing : null;
  }
  // The phone that opened a link and asked to be paired: it gets its credential, which counts once the code it shows
  // is typed at this computer (confirmPhone). The link is used up.
  claimPairing(secret, origin, userAgent) {
    return this.change('phone', 'phone_claim', null, at => {
      const pairing = this.pairing(secret, origin, at);
      if (!pairing || !this.store.usePairing(pairing.id, at)) throw fault('pairing_unusable', 'This pairing link has expired or was used. Make a new one at your computer: devmate mesh phone pair');
      this.store.dropPendingPhones(at);
      const credential = randomBytes(32).toString('base64url'), code = String(randomInt(0, 1000000)).padStart(6, '0'), id = newId('mphone');
      this.store.insertPhone({ id, name: pairing.name, credentialHash: tokenHash(credential), origin, state: 'pending', code, codeExpiresAt: at + LIMITS.pairingMs,
        userAgent: String(userAgent || '').replace(/[^\x20-\x7e]/g, '').slice(0, 200), createdAt: at });
      return { phoneId: id, credential, code, expiresAt: iso(at + LIMITS.pairingMs) };
    });
  }
  // The owner typed the code a phone shows: that phone counts from now on. Wrong codes are counted, and that count is
  // kept although the confirmation is refused (it is written with the refusal, not taken back with it); past a few,
  // every phone that waits for its code is dropped (paired again with a new link).
  confirmPhone(code) {
    const at = this.clock();
    const outcome = this.store.transaction(() => {
      this.store.dropPendingPhones(at);
      const waiting = this.store.phones().filter(phone => phone.state === 'pending'), phone = waiting.find(item => item.code === code);
      let refusal = null;
      if (!waiting.length) refusal = fault('nothing_to_confirm', 'No phone waits for its code: open a pairing link on the phone first (devmate mesh phone pair).');
      else if (!phone) {
        const wrong = (this.store.setting('phone-wrong-codes') || 0) + 1, exhausted = wrong >= LIMITS.wrongCodes;
        if (exhausted) this.store.dropPendingPhones(null);
        this.store.setting('phone-wrong-codes', exhausted ? 0 : wrong);
        refusal = fault('wrong_code', exhausted ? 'That is not the code, again: no phone that waited for its code is paired. Pair it anew (devmate mesh phone pair).' : 'That is not the code the phone shows.');
      } else if (this.store.phones().filter(item => this.phoneCounts(item, at)).length >= LIMITS.phones) refusal = fault('phone_limit', 'Already ' + LIMITS.phones + ' phones are paired: revoke one first.');
      if (refusal) { this.store.audit({ at, actor: 'owner', operation: 'phone_confirm', object: null, ok: false, code: refusal.code }); return { refusal }; }
      this.store.updatePhone(phone.id, { state: 'active', code: null, codeExpiresAt: null, confirmedAt: at, lastUsedAt: at });
      this.store.setting('phone-wrong-codes', 0);
      this.store.audit({ at, actor: 'owner', operation: 'phone_confirm', object: phone.id, ok: true });
      return { phone: this.phoneView(this.store.phone(phone.id), at) };
    });
    if (outcome.refusal) throw outcome.refusal;
    return outcome.phone;
  }
  // The phone a credential belongs to, where it counts, at the address it was given on; its use is noted.
  phoneOf(credential, origin) {
    const at = this.clock(), phone = typeof credential === 'string' && credential.length <= 200 ? this.store.phoneByHash(tokenHash(credential)) : null;
    if (!this.phoneCounts(phone, at) || phone.origin !== origin) return null;
    this.store.updatePhone(phone.id, { lastUsedAt: at });
    return this.store.phone(phone.id);
  }
  phoneView(phone, at = this.clock()) {
    return { id: phone.id, name: phone.name, state: phone.revokedAt ? 'revoked' : phone.state === 'active' && !this.phoneCounts(phone, at) ? 'expired' : phone.state, origin: phone.origin,
      ...(phone.userAgent ? { userAgent: phone.userAgent } : {}), createdAt: iso(phone.createdAt), confirmedAt: iso(phone.confirmedAt), lastUsedAt: iso(phone.lastUsedAt), revokedAt: iso(phone.revokedAt) };
  }
  phones() { const at = this.clock(); return { items: this.store.phones().map(phone => this.phoneView(phone, at)) }; }
  // by: the owner at this computer, or the phone itself.
  revokePhone(id, by = 'owner') {
    return this.change(by, 'phone_revoke', id, at => {
      const phone = this.store.phone(id);
      if (!phone) throw fault('not_found', 'No phone has the id ' + id + '.');
      if (!phone.revokedAt) this.store.updatePhone(id, { revokedAt: at });
      return this.phoneView(this.store.phone(id), at);
    });
  }
  // What a rule allowed today, for the phone page: newest first.
  allowedToday() {
    const { from, to } = dayBounds(this.clock());
    return this.store.allowedByRules(from, to).map(attempt => {
      const task = this.store.task(attempt.taskId), connector = task ? this.store.connector(task.requester) : null;
      return { taskId: attempt.taskId, title: task?.title || '', target: task?.target || '', connector: connector?.name || task?.requester || '', state: task?.state || '', decidedBy: attempt.decidedBy, decidedAt: iso(attempt.decidedAt) };
    });
  }

  // The rules of a target switched off by the runtime, with why, until the owner sets them again.
  policyOff(targetId, reason) {
    return this.change('runtime', 'policy_off', targetId, () => {
      if (this.store.setting('policy-off:' + targetId) === reason) { const same = { target: targetId, inactive: reason }; UNCHANGED.add(same); return same; }
      this.store.setting('policy-off:' + targetId, reason);
      return { target: targetId, inactive: reason };
    });
  }
  // The rules of every target (or of one): whether they allow anything now, and how many tasks each allowed today.
  policies(targetId) {
    const { from, to } = dayBounds(this.clock());
    const targets = this.store.targets().filter(target => !targetId || target.id === targetId);
    if (targetId && !targets.length) throw fault('not_found', 'No target has the id ' + targetId + '.');
    return { items: targets.map(target => {
      const rules = this.store.policies(target.id), inactive = rules.length ? this.policyInactive(target) : null;
      return { target: target.id, active: rules.length > 0 && !inactive, ...(inactive ? { inactive } : {}),
        rules: rules.map(rule => ({ id: rule.id, connectors: rule.connectors, limit: rule.limit, ...(rule.maxInstructionBytes !== null ? { maxInstructionBytes: rule.maxInstructionBytes } : {}),
          allowedToday: this.store.policyUses(policyBy(target.id, rule.id), from, to) })) };
    }) };
  }
  // The one write that lets something start: checked and taken in one transaction, with a place in the budget and
  // a start of the day. delegation: the owner's delegation setting of DevMate as the bridge sees it now.
  grant(attemptId, { delegation }) {
    const at = this.clock();
    return this.store.transaction(() => {
      const attempt = this.store.attempt(attemptId), task = attempt ? this.store.task(attempt.taskId) : null;
      const refusal = this.refusal(attempt, task, at, delegation);
      if (refusal) {
        if (!refusal.wait) this.store.audit({ at, actor: 'bridge', operation: 'grant', object: attemptId, ok: false, code: refusal.code });
        return { granted: false, ...refusal };
      }
      this.store.updateAttempt(attemptId, { phase: 'granted', grantedAt: at, grantDay: attempt.retryOf ? null : localDay(at), slotHeld: true });
      this.store.updateTask(task.id, { state: 'working', quotaUntil: null, detail: null, updatedAt: at });
      this.store.audit({ at, actor: 'bridge', operation: 'grant', object: attemptId, ok: true });
      return { granted: true, attempt: this.store.attempt(attemptId) };
    });
  }
  // Why grant() would not give an attempt its grant now, or null where it would: nothing is written. Asked first, so
  // that only an attempt that would be granted waits for the check of the environment before it.
  grantable(attemptId, { delegation }) {
    const attempt = this.store.attempt(attemptId), task = attempt ? this.store.task(attempt.taskId) : null;
    return this.refusal(attempt, task, this.clock(), delegation);
  }
  // (A task a rule allowed is started only while that rule would still allow it: otherwise it is asked about anew,
  // policy_changed.)
  refusal(attempt, task, at, delegation) {
    const refused = grantRefusal({ task, attempt, target: task ? this.store.target(task.target) : null, now: at, paused: task ? this.paused(task.target) : false, delegation,
      inUse: this.store.slotsInUse(), startsToday: this.store.startsOn(localDay(at)), budget: this.budget, quotaUntil: task ? this.quotaHold(task) : null, recheck: task ? this.rechecking(task.target) : null });
    if (refused || !attempt.decidedBy?.startsWith('policy:')) return refused;
    return this.policyHolds(attempt, task) ? null : { code: 'policy_changed', wait: false };
  }  // How far an attempt with its grant has come: what this computer keeps for it (mapped), and its task queued (started).
  advance(attemptId, phase) {
    return this.change('bridge', phase, attemptId, at => {
      const attempt = this.store.attempt(attemptId);
      if (attempt?.phase === 'ended') return attempt;
      this.store.updateAttempt(attemptId, phase === 'mapped' ? { phase, mappedAt: at } : { phase, startedAt: at });
      return this.store.attempt(attemptId);
    });
  }
  releaseSlot(attempt) {
    if (attempt.slotHeld && !attempt.slotReleased) this.store.updateAttempt(attempt.id, { slotReleased: true });
  }
  // The end of an attempt as this computer saw it. Only the current attempt of a task that has not ended changes the
  // task, and only once: what arrives later is kept in the audit, and of it only that the process was seen to stop.
  // revoked: nothing ran, and the task goes back to wait to be taken up (resubmit), or ends as the cancel request said.
  // unstarted: what this computer has shows that nothing was mapped to an agent for an attempt with its grant.
  // quota: a usage limit of the owner's account refused the turn (when it resets: resetsAt, null where not said), which
  // is not the task's failure: see waitForQuota. detail: the sentence the connector is told (DETAILS where not given).
  finish(attemptId, { outcome, reason = null, result = null, stopConfirmed = false, unstarted = false, quota = null, detail = null }) {
    return this.change('bridge', 'finish', attemptId, at => {
      const attempt = this.store.attempt(attemptId), task = attempt ? this.store.task(attempt.taskId) : null;
      if (!attempt || !task) throw fault('not_found', 'No such attempt.');
      if (attempt.phase === 'ended' || task.currentAttempt !== attemptId || (ENDED.has(task.state) && task.state !== 'unknown')) {
        if (stopConfirmed) this.confirmed(attempt);
        this.store.audit({ at, actor: 'bridge', operation: 'late_report', object: attemptId, ok: true, code: outcome });
        return { late: true, attempt: this.store.attempt(attemptId) };
      }
      this.store.updateAttempt(attemptId, { phase: 'ended', outcome, reason: reasonCode(reason), endedAt: at, ...(stopConfirmed ? { stopConfirmed: true } : {}) });
      // A place in the budget is freed by evidence that the attempt's process ended (stopConfirmed, or confirmStopped
      // later), not by its outcome: a turn that ended may still have its process. One without its grant had none (the
      // grant is what lets anything start). Of one with its grant, it is what this computer has that shows whether an
      // agent was mapped to it (unstarted), not the phase the Hub was told: the Hub may not have been told. One whose
      // outcome nobody knows may have started half.
      if (stopConfirmed || (outcome !== 'unknown' && (['claimed', 'approved'].includes(attempt.phase) || unstarted))) this.releaseSlot(attempt);
      if (outcome === 'revoked' && !task.cancelAt) {
        this.store.updateTask(task.id, { state: 'submitted', currentAttempt: null, updatedAt: at });
        return { late: false, attempt: this.store.attempt(attemptId) };
      }
      if (quota && outcome === 'failed' && !task.cancelAt) return this.waitForQuota(task, this.store.attempt(attemptId), quota, result, at);
      const end = endState(outcome === 'revoked' ? 'canceled' : outcome, task.cancelAt ? task.cancelReason : null), why = end.reason || reasonCode(reason);
      this.store.updateTask(task.id, { state: end.state, reason: why, detail: end.state === 'completed' ? null : detail || DETAILS[why] || null, result, currentAttempt: outcome === 'unknown' ? attemptId : null, updatedAt: at });
      this.notify(task, end.state === 'canceled' ? 'canceled' : end.state, at);
      return { late: false, attempt: this.store.attempt(attemptId) };
    });
  }
  // A turn a usage limit of the owner's account refused: the target starts nothing until the limit resets (half an hour
  // on where the provider did not say when), and the rules allow nothing more that day. The task is tried again then,
  // by itself, as it was allowed (an attempt approved as the one before, by whom it was, and not another start of the
  // day), where that is before its deadline: awaiting-quota meanwhile. Otherwise it ends: quota_exhausted, with when
  // the limit resets.
  waitForQuota(task, attempt, quota, result, at) {
    const until = Math.max(at + LIMITS.quotaLeastMs, quota.resetsAt ?? at + LIMITS.quotaRetryMs);
    this.store.setting('quota:' + task.target, { until, day: localDay(at), ...(quota.limit ? { limit: quota.limit } : {}) });
    if (until >= task.deadline) {
      this.store.updateTask(task.id, { state: 'failed', reason: 'quota_exhausted', detail: DETAILS.quota_exhausted, quotaUntil: quota.resetsAt ?? null, result, currentAttempt: null, updatedAt: at });
      this.notify(task, 'failed', at);
      return { late: false, attempt };
    }
    const retry = { id: newId('mattempt'), taskId: task.id, targetVersion: attempt.targetVersion, claimedAt: at, decidedBy: attempt.decidedBy, decidedAt: at, retryOf: attempt.retryOf || attempt.id };
    this.store.insertRetry(retry);
    this.store.updateTask(task.id, { state: 'awaiting-quota', reason: 'usage_limit', detail: DETAILS.usage_limit, quotaUntil: until, currentAttempt: retry.id, updatedAt: at });
    this.notify(task, 'awaiting-quota', at);
    return { late: false, attempt };
  }
  // Until when a usage limit that refused a turn or a gate keeps a target's tasks from starting (0: it does not).
  quotaUntil(targetId) { return this.store.setting('quota:' + targetId)?.until ?? 0; }
  // The same, with what the provider said of its limits since (usage): one it said is used up keeps them from starting
  // too. What it said is in this runtime's memory only: where nothing it said holds now (a runtime started again), a task
  // that waits for a limit (task: its quotaUntil, in the Mesh's file) waits until then, and only that task. Where the
  // provider said something since, that decides: a limit it says is not reached any more, or that extra usage or credits
  // carry turns on past, lets it run before. One it says is reached without saying when it resets holds for half an
  // hour from then, and the task no less than it waits already.
  heldUntil(targetId, task = null) {
    const usage = this.usage, waited = task?.state === 'awaiting-quota' ? task.quotaUntil ?? 0 : 0;
    const said = !usage?.knows(targetId) ? waited : usage.untimed(targetId) ? Math.max(usage.usedUpUntil(targetId), waited) : usage.usedUpUntil(targetId);
    return Math.max(this.quotaUntil(targetId), said);
  }
  // Until when an allowed task waits for a usage limit before its attempt is started (heldUntil; 0: it does not). What
  // the provider said, with no turn of the target refused (quotaUntil), holds it only while the limit resets before the
  // task's deadline: where it says the limit resets later, waiting cannot help, and the attempt is started all the same.
  // Only a turn the limit refuses ends a task before its deadline (waitForQuota), so a limit said wrongly (one whose
  // bucket the target's turns do not count against) costs waiting, and never the task.
  quotaHold(task) {
    const refused = this.quotaUntil(task.target), until = this.heldUntil(task.target, task);
    return until >= task.deadline && refused < task.deadline ? refused : until;
  }
  // An attempt allowed for a target whose usage limit is known to be used up (quotaHold): nothing of it is started, its
  // task waits for the limit to reset, awaiting-quota, and is told so once; the same attempt is granted then, as the
  // start of the day it would have been (no attempt is spent on a turn that would be refused). Where a limit that refused
  // a turn of the target resets only after the task's deadline, the task ends now, quota_exhausted, as waitForQuota ends
  // one.
  holdForQuota(attemptId) {
    return this.change('bridge', 'quota_hold', attemptId, at => {
      const attempt = this.store.attempt(attemptId), task = attempt ? this.store.task(attempt.taskId) : null, until = task ? this.quotaHold(task) : 0;
      if (!task || task.currentAttempt !== attemptId || attempt.phase !== 'approved' || task.cancelAt || !['awaiting-approval', 'awaiting-quota'].includes(task.state) || until <= at ||
          (task.state === 'awaiting-quota' && task.quotaUntil >= until)) { const same = { held: task?.state === 'awaiting-quota' }; UNCHANGED.add(same); return same; }
      if (until >= task.deadline) {
        this.store.updateAttempt(attemptId, { phase: 'ended', outcome: 'revoked', reason: 'quota_exhausted', endedAt: at });
        this.store.updateTask(task.id, { state: 'failed', reason: 'quota_exhausted', detail: DETAILS.quota_exhausted, quotaUntil: until, currentAttempt: null, updatedAt: at });
        this.notify(task, 'failed', at);
        return { held: false, ended: 'quota_exhausted' };
      }
      // (One that waits already, a turn of it refused or held before, waits longer: said in its quotaResetsAt.)
      if (task.state === 'awaiting-quota') this.store.updateTask(task.id, { quotaUntil: until, updatedAt: at });
      else {
        this.store.updateTask(task.id, { state: 'awaiting-quota', reason: 'usage_limit', detail: HELD_FOR_QUOTA, quotaUntil: until, updatedAt: at });
        this.notify(task, 'awaiting-quota', at);
      }
      return { held: true, until: iso(until) };
    });
  }
  confirmed(attempt) {
    this.store.updateAttempt(attempt.id, { stopConfirmed: true });
    this.releaseSlot(this.store.attempt(attempt.id));
  }
  // The process of an attempt was seen to stop: its place in the budget is free, once, whatever its outcome.
  confirmStopped(attemptId) {
    return this.change('bridge', 'stop_confirmed', attemptId, () => {
      const attempt = this.store.attempt(attemptId);
      if (!attempt) throw fault('not_found', 'No such attempt.');
      if (!attempt.stopConfirmed || (attempt.slotHeld && !attempt.slotReleased)) this.confirmed(attempt);
      return this.store.attempt(attemptId);
    });
  }

  // ----- the owner (at this computer) -----

  addConnector({ name, allowedTargets = [FIXED_TARGET] }) {
    const token = newToken(), id = newId('mconn');
    const connector = this.change('owner', 'connector_add', id, at => {
      this.store.insertConnector({ id, name, tokenHash: tokenHash(token), allowedTargets, createdAt: at });
      return this.store.connector(id);
    });
    // The credential is said this once, and only its hash is kept.
    return { id: connector.id, name: connector.name, allowedTargets: connector.allowedTargets, token };
  }
  // A credential is revoked mostly because it got out: what it sent and has not ended ends with it, in the same commit
  // (what waits ends at once, what runs is stopped as any canceled task is, connector_revoked).
  revokeConnector(id) {
    return this.change('owner', 'connector_revoke', id, at => {
      const connector = this.store.connector(id);
      if (!connector) throw fault('not_found', 'No connector has the id ' + id + '.');
      if (!connector.revokedAt) this.store.updateConnector(id, { revokedAt: at });
      const open = this.store.tasks({ requester: id, states: ['submitted', 'awaiting-approval', 'awaiting-quota', 'working'], limit: 10000 });
      for (const task of open) this.requestCancel(task.id, 'connector_revoked', at);
      return { id, revokedAt: iso(this.store.connector(id).revokedAt), tasksCanceled: open.filter(task => !task.cancelAt).length };
    });
  }
  // The targets a connector may send tasks to, said anew by the owner (what it sent before stays as it was).
  allowConnector(id, allowedTargets) {
    return this.change('owner', 'connector_allow', id, () => {
      const connector = this.store.connector(id);
      if (!connector) throw fault('not_found', 'No connector has the id ' + id + '.');
      if (connector.revokedAt) throw fault('connector_revoked', 'This connector\'s credential was revoked: issue a new one (devmate mesh connector add).');
      const wrong = allowedTargets.find(target => !TARGET_ID.test(target));
      if (wrong) throw fault('invalid_input', String(wrong).slice(0, 100) + ' is not a target this computer can register (codex@pc, claude@pc).');
      this.store.updateConnector(id, { allowedTargets: [...new Set(allowedTargets)] });
      const now = this.store.connector(id);
      return { id: now.id, name: now.name, allowedTargets: now.allowedTargets };
    });
  }

  // ----- messages (MESH_DESIGN.md 22.4) -----

  // From this computer to a connector: a notification of its inbox (event message), which it acknowledges as any.
  // What it says was checked before (what leaves this computer); nothing on this computer acts on it.
  messageToConnector(connectorId, { kind, subject, body, replyTo }) {
    return this.change('owner', 'message_send', connectorId, at => {
      const connector = this.live(connectorId);
      checkMessage({ kind, subject, body });
      if (replyTo && this.store.message(replyTo)?.from !== connector.id) throw fault('not_found', 'replyTo names no message of this connector (devmate mesh inbox).');
      const pending = this.store.pendingMessagesTo(connector.id);
      if (pending >= LIMITS.unreadMessages) throw fault('messages_waiting', pending + ' messages to this connector wait to be acknowledged (at most ' + LIMITS.unreadMessages + ').');
      const id = newId('mmsg');
      const message = { messageId: id, from: PC, kind, subject, body, ...(replyTo ? { replyTo } : {}), sentAt: iso(at) };
      const seq = this.store.nextSeq(connector.id);
      this.store.insertNotification({ recipient: connector.id, seq, taskId: id, event: 'message', body: message, createdAt: at });
      return { messageId: id, to: connector.id, seq };
    });
  }
  // From a connector to this computer (mesh_message_send): kept for the owner to read at its terminal (devmate mesh
  // inbox). It wakes nothing and starts nothing; what this computer's agents do comes through tasks alone.
  messageFromConnector(connectorId, { to, kind, subject, body, replyTo, idempotencyKey }) {
    const args = { to, kind, subject, body, replyTo: replyTo ?? null };
    return this.change('connector:' + connectorId, 'mesh_message_send', value => value?.messageId || null, at => {
      const connector = this.live(connectorId);
      const again = this.repeated(connectorId, 'mesh_message_send', idempotencyKey, args, at);
      if (again) return again;
      if (to !== PC) throw fault('invalid_input', 'to is pc: messages go to the owner\'s computer.');
      checkMessage({ kind, subject, body });
      if (replyTo && !this.store.sentMessage(connector.id, replyTo)) throw fault('not_found', 'replyTo names no message sent to this connector.');
      const day = localDay(at), today = this.store.messagesFrom(connector.id, day);
      if (today >= LIMITS.messagesPerDay) throw fault('messages_daily', 'This connector sent ' + today + ' messages today (at most ' + LIMITS.messagesPerDay + ').');
      const unread = this.store.unreadFrom(connector.id);
      if (unread >= LIMITS.unreadMessages) throw fault('messages_waiting', unread + ' messages of this connector wait to be read (at most ' + LIMITS.unreadMessages + ').');
      const id = newId('mmsg');
      this.store.insertMessage({ id, sender: connector.id, kind, subject, body, replyTo, createdAt: at, day });
      const view = { messageId: id, to: PC, sentAt: iso(at) };
      this.store.saveReceipt(connectorId, 'mesh_message_send', idempotencyKey, fingerprint(args), view, at);
      return view;
    });
  }
  // What connectors sent this computer and the owner has not acknowledged, by number.
  pcInbox({ after = 0, limit = 50 } = {}) {
    const items = this.store.unreadMessages(after, limit + 1).map(item => ({ ...item, fromName: this.store.connector(item.from)?.name || null }));
    return { items: items.slice(0, limit), ...(items.length > limit ? { nextAfter: items[limit - 1].seq } : {}) };
  }
  pcAck(upTo) { return this.change('owner', 'message_ack', null, at => ({ acknowledged: this.store.acknowledgeMessages(upTo, at), upTo })); }
  // A target is its provider on this computer (codex@pc, claude@pc): registered, or registered anew, by the owner, with
  // what its gate found.
  setTarget({ provider = 'codex', projectId, model, description, gate }) {
    const id = targetOf(provider);
    if (!TARGET_ID.test(id)) throw fault('invalid_input', 'A Mesh target runs codex or claude.');
    return this.change('owner', 'target_add', id, at => {
      const before = this.store.target(id);
      this.store.upsertTarget({ id, provider, model, projectId, isolation: 'worktree', description, enabled: gate.enabled === true, gate,
        createdAt: before?.createdAt || at, updatedAt: at });
      this.store.setting('recheck:' + id, null);
      return this.store.target(id);
    });
  }
  // A target whose gate may not hold any more (its program is another one now, its gate of an earlier version): its gate
  // is run again (the bridge, recheckTarget), and nothing of it is granted meanwhile. why: what changed.
  markRecheck(id, why) {
    return this.change('runtime', 'target_recheck_due', id, at => {
      const due = this.store.setting('recheck:' + id);
      if (due?.why === why) { UNCHANGED.add(due); return due; }
      return this.store.setting('recheck:' + id, { why, since: at });
    });
  }
  rechecking(id) { return this.store.setting('recheck:' + id) ?? null; }
  // What the gate run again found: the same target, enabled again where it passed (the owner's approvals and rules for it
  // hold: what they rest on was checked anew), not enabled with why where it did not. Rules the runtime switched off
  // because the program changed hold again with it.
  recheckTarget(id, gate) {
    return this.change('runtime', gate.enabled === true ? 'target_rechecked' : 'target_disable', id, at => {
      if (!this.store.target(id)) throw fault('not_found', 'No target has the id ' + id + '.');
      this.store.updateTarget(id, { enabled: gate.enabled === true, gate, updatedAt: at });
      this.store.setting('recheck:' + id, null);
      if (gate.enabled === true && ['claude_changed', 'codex_changed', 'gate_outdated'].includes(this.store.setting('policy-off:' + id))) this.store.setting('policy-off:' + id, null);
      return this.store.target(id);
    });
  }
  // A usage limit that refused the gate of an enabled target, run again: its tasks wait until it resets (as waitForQuota).
  targetQuota(id, resetsAt) {
    return this.change('runtime', 'target_quota', id, at => this.store.setting('quota:' + id, { until: Math.max(at + LIMITS.quotaLeastMs, resetsAt ?? at + LIMITS.quotaRetryMs), day: localDay(at) }));
  }
  target(id) { return this.store.target(id); }
  // Of everything, or of one target. Nothing is taken up or granted meanwhile; what has its grant runs on.
  // by: who paused it (owner, or phone:<id>: the paired phone pauses, and never resumes).
  pause(targetId, paused, by = 'owner') {
    return this.change(by, paused ? 'pause' : 'resume', targetId || '*', () => {
      if (!targetId) this.store.setting('paused', paused);
      else if (!this.store.target(targetId)) throw fault('not_found', 'No target has the id ' + targetId + '.');
      else this.store.updateTarget(targetId, { paused });
      return { target: targetId || null, paused };
    });
  }
  // The task whose outcome nobody knows, settled by the owner: done (with what they say of it), failed, or sent
  // again as a new attempt that is asked about anew. That says what came of the task, not that its agent stopped: the
  // place an attempt of it holds is freed by evidence that it stopped, or by the owner saying so (stopped).
  // noteWithheld: the note did not pass the check of what leaves this computer, and is the owner's alone.
  resolve(taskId, outcome, note, { noteWithheld = false } = {}) {
    return this.change('owner', 'resolve', taskId, at => {
      const task = this.store.task(taskId);
      if (!task) throw fault('not_found', 'No task has the id ' + taskId + '.');
      if (task.state !== 'unknown') throw fault('not_unknown', 'Only a task whose outcome is unknown is resolved; this one is ' + task.state + '.');
      const patch = outcome === 'retry' ? { state: 'submitted', reason: null, detail: null, result: null, cancelAt: null, cancelReason: null }
        : { state: outcome, reason: outcome === 'failed' ? 'owner' : null, note: note || null, noteWithheld: !!note && noteWithheld };
      this.store.updateTask(taskId, { ...patch, currentAttempt: null, updatedAt: at, ...(outcome === 'retry' ? { deadline: Math.max(task.deadline, at + LIMITS.defaultDeadlineMs) } : {}) });
      this.notify(task, 'resolved', at);
      return this.ownerTask(taskId);
    });
  }
  // The owner says that no agent of this task runs any more (they looked, at their computer): the places its ended
  // attempts still hold are freed. An attempt that has not ended is stopped by canceling the task instead.
  ownerStopped(taskId) {
    return this.change('owner', 'stopped', taskId, () => {
      if (!this.store.task(taskId)) throw fault('not_found', 'No task has the id ' + taskId + '.');
      const held = this.store.attemptsOfTask(taskId).filter(attempt => attempt.phase === 'ended' && attempt.slotHeld && !attempt.slotReleased);
      if (!held.length) throw fault('nothing_held', 'No attempt of this task holds a place in the budget.');
      for (const attempt of held) this.confirmed(attempt);
      return this.ownerTask(taskId);
    });
  }
  ownerTask(id) { const task = this.store.task(id); return task ? ownerView(task, this.store.attemptsOfTask(id)) : null; }
  allTasks({ state, after, limit = 50 } = {}) {
    const items = this.store.tasks({ states: state ? [state] : null, after, limit: limit + 1 });
    return { items: items.slice(0, limit).map(task => ownerView(task, this.store.attemptsOfTask(task.id))), ...(items.length > limit ? { nextAfter: items[limit - 1].id } : {}) };
  }
  status() {
    const at = this.clock();
    return { paused: this.store.setting('paused') === true, epoch: this.store.setting('epoch') ?? null,
      // Targets a usage limit keeps from starting anything, and until when; targets whose gate is run again, and why.
      quota: Object.fromEntries(this.store.targets().filter(target => this.heldUntil(target.id) > at).map(target => [target.id, iso(this.heldUntil(target.id))])),
      rechecking: Object.fromEntries(this.store.targets().filter(target => this.rechecking(target.id)).map(target => [target.id, this.rechecking(target.id).why])),
      connectors: this.store.connectors().map(({ id, name, allowedTargets, createdAt, revokedAt, lastSeq }) => ({ id, name, allowedTargets, createdAt: iso(createdAt), revokedAt: iso(revokedAt), notifications: lastSeq })),
      // (usage: what its provider said of the usage limits of the account, as this runtime heard it.)
      targets: this.store.targets().map(target => ({ ...target, createdAt: iso(target.createdAt), updatedAt: iso(target.updatedAt), ...(this.usage ? { usage: this.usage.view(target.id) } : {}) })),
      budget: { ...this.budget, inUse: this.store.slotsInUse(), startsToday: this.store.startsOn(localDay(at)), waiting: this.store.countTasks(['submitted', 'awaiting-approval']) },
      tasks: Object.fromEntries(TASK_STATES.map(state => [state, this.store.countTasks([state])])),
      // What may still run: attempts with their grant that have not ended, and those that ended unknown and were not seen to stop.
      running: [...this.store.liveAttempts().filter(attempt => ['granted', 'mapped', 'started'].includes(attempt.phase)), ...this.store.unconfirmed()]
        .map(attempt => ({ attemptId: attempt.id, taskId: attempt.taskId, phase: attempt.phase, outcome: attempt.outcome, grantedAt: iso(attempt.grantedAt), stopConfirmed: attempt.stopConfirmed })) };
  }
  audit(options) { return { items: this.store.auditLines(options) }; }
  prune() { return this.store.prune({ now: this.clock(), receiptMs: LIMITS.receiptMs, acknowledgedMs: LIMITS.acknowledgedMs }); }
}
