import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DomainError } from '../store.mjs';

// The Hub's own database, mesh.sqlite in the instance directory, apart from DevMate's state: the connectors and their
// credentials (a hash of each), the targets the owner registered, the tasks connectors sent and the attempts the bridge
// made of them, what goes back to each connector, the receipts of repeated calls, and the audit. Only the runtime
// that holds the instance lock opens it. Every write is synchronous and every change of state is one transaction.
// 2: targets carry versions, attempts the version they were asked about, tasks a withheld note, notifications whether
// they were handed out. A database of 1 (the first build of the Mesh, before any release) is not taken over: it is refused.
// 3: messages that connectors send to this computer (what this computer sends a connector is a notification of its
// inbox), and the owner's rules that allow a target's tasks without asking. A database of 2 is taken over as it is:
// the tables are added to it, in one transaction with the new number.
// 4: a task that waits for a usage limit of the account to reset (quota_until) and the short reason of its end that a
// connector is told (detail); an attempt that tries a task again after such a limit (retry_of), which is not another
// start of the day. A database of 2 or 3 is taken over: the columns are added, in the same transaction.
export const MESH_FORMAT = 4;
const UPGRADABLE = new Set([2, 3]);
const ADDED_IN_4 = [['tasks', 'quota_until', 'INTEGER'], ['tasks', 'detail', 'TEXT'], ['attempts', 'retry_of', 'TEXT']];

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS connectors (id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, allowed_targets TEXT NOT NULL CHECK(json_valid(allowed_targets)),',
  '  created_at INTEGER NOT NULL, revoked_at INTEGER, last_seq INTEGER NOT NULL DEFAULT 0);',
  'CREATE TABLE IF NOT EXISTS targets (id TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL, project_id TEXT NOT NULL, isolation TEXT NOT NULL,',
  '  description TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 0, gate TEXT CHECK(gate IS NULL OR json_valid(gate)), version INTEGER NOT NULL DEFAULT 1,',
  '  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);',
  'CREATE TABLE IF NOT EXISTS tasks (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, requester TEXT NOT NULL, target TEXT NOT NULL, title TEXT NOT NULL,',
  '  instruction TEXT NOT NULL, state TEXT NOT NULL, deadline INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, cancel_at INTEGER, cancel_reason TEXT,',
  '  reason TEXT, result TEXT CHECK(result IS NULL OR json_valid(result)), note TEXT, note_withheld INTEGER NOT NULL DEFAULT 0, current_attempt TEXT, quota_until INTEGER, detail TEXT);',
  'CREATE INDEX IF NOT EXISTS tasks_by_state ON tasks(state, seq);',
  'CREATE INDEX IF NOT EXISTS tasks_by_requester ON tasks(requester, seq);',
  'CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), target_version INTEGER NOT NULL, phase TEXT NOT NULL, decision TEXT, decided_by TEXT,',
  '  claimed_at INTEGER NOT NULL, decided_at INTEGER, granted_at INTEGER, grant_day TEXT, mapped_at INTEGER, started_at INTEGER, ended_at INTEGER, outcome TEXT, reason TEXT,',
  '  stop_confirmed INTEGER NOT NULL DEFAULT 0, slot_held INTEGER NOT NULL DEFAULT 0, slot_released INTEGER NOT NULL DEFAULT 0, retry_of TEXT);',
  'CREATE INDEX IF NOT EXISTS attempts_by_task ON attempts(task_id);',
  'CREATE INDEX IF NOT EXISTS attempts_by_phase ON attempts(phase);',
  'CREATE INDEX IF NOT EXISTS attempts_by_day ON attempts(grant_day);',
  'CREATE TABLE IF NOT EXISTS notifications (recipient TEXT NOT NULL, seq INTEGER NOT NULL, task_id TEXT NOT NULL, event TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)),',
  '  created_at INTEGER NOT NULL, delivered_at INTEGER, acked_at INTEGER, PRIMARY KEY (recipient, seq));',
  'CREATE TABLE IF NOT EXISTS receipts (connector TEXT NOT NULL, operation TEXT NOT NULL, key TEXT NOT NULL, fingerprint TEXT NOT NULL, result TEXT NOT NULL CHECK(json_valid(result)),',
  '  created_at INTEGER NOT NULL, PRIMARY KEY (connector, operation, key));',
  'CREATE TABLE IF NOT EXISTS audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, operation TEXT NOT NULL, object TEXT, ok INTEGER NOT NULL, code TEXT);',
  'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL CHECK(json_valid(value)));',
  // What a connector sends this computer (mesh_message_send), for the owner to read at its terminal. day: the local date
  // it came on, for the daily limit of its sender.
  'CREATE TABLE IF NOT EXISTS messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, sender TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL,',
  '  body TEXT NOT NULL, reply_to TEXT, created_at INTEGER NOT NULL, day TEXT NOT NULL, acked_at INTEGER);',
  'CREATE INDEX IF NOT EXISTS messages_by_sender ON messages(sender, day);',
  // The owner's rules that allow a task of a target without asking (MESH_DESIGN.md 22.11, 22.12), in their order, with
  // the version of the target they were set for. How many tasks a rule allowed on a day is counted from the attempts it
  // decided (decided_by), not kept here.
  'CREATE TABLE IF NOT EXISTS policies (target TEXT NOT NULL, position INTEGER NOT NULL, id TEXT NOT NULL, connectors TEXT NOT NULL CHECK(json_valid(connectors)),',
  '  daily_limit INTEGER NOT NULL, max_instruction_bytes INTEGER, target_version INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (target, id));',
  'CREATE INDEX IF NOT EXISTS attempts_by_decider ON attempts(decided_by, decided_at);',
  // Phones the owner paired with the approval page (MESH_DESIGN.md 22.11, 22.12): the hash of each one's credential, the
  // public address it was given on, and the code that has to be typed at this computer before it counts (pending until
  // then). And the one-time links a phone is paired with, by the hash of their secret.
  'CREATE TABLE IF NOT EXISTS phones (id TEXT PRIMARY KEY, name TEXT NOT NULL, credential_hash TEXT NOT NULL UNIQUE, origin TEXT NOT NULL, state TEXT NOT NULL,',
  '  code TEXT, code_expires_at INTEGER, user_agent TEXT, created_at INTEGER NOT NULL, confirmed_at INTEGER, last_used_at INTEGER, revoked_at INTEGER);',
  'CREATE TABLE IF NOT EXISTS pairings (id TEXT PRIMARY KEY, secret_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, origin TEXT NOT NULL, created_at INTEGER NOT NULL,',
  '  expires_at INTEGER NOT NULL, used_at INTEGER);'
].join('\n');

const TASK = { seq: 'seq', id: 'id', requester: 'requester', target: 'target', title: 'title', instruction: 'instruction', state: 'state', deadline: 'deadline',
  createdAt: 'created_at', updatedAt: 'updated_at', cancelAt: 'cancel_at', cancelReason: 'cancel_reason', reason: 'reason', result: 'result', note: 'note', noteWithheld: 'note_withheld', currentAttempt: 'current_attempt',
  quotaUntil: 'quota_until', detail: 'detail' };
const ATTEMPT = { id: 'id', taskId: 'task_id', targetVersion: 'target_version', phase: 'phase', decision: 'decision', decidedBy: 'decided_by', claimedAt: 'claimed_at', decidedAt: 'decided_at', grantedAt: 'granted_at',
  grantDay: 'grant_day', mappedAt: 'mapped_at', startedAt: 'started_at', endedAt: 'ended_at', outcome: 'outcome', reason: 'reason',
  stopConfirmed: 'stop_confirmed', slotHeld: 'slot_held', slotReleased: 'slot_released', retryOf: 'retry_of' };
const TARGET = { id: 'id', provider: 'provider', model: 'model', projectId: 'project_id', isolation: 'isolation', description: 'description', paused: 'paused',
  enabled: 'enabled', gate: 'gate', version: 'version', createdAt: 'created_at', updatedAt: 'updated_at' };
const CONNECTOR = { id: 'id', name: 'name', tokenHash: 'token_hash', allowedTargets: 'allowed_targets', createdAt: 'created_at', revokedAt: 'revoked_at', lastSeq: 'last_seq' };
const PHONE = { id: 'id', name: 'name', credentialHash: 'credential_hash', origin: 'origin', state: 'state', code: 'code', codeExpiresAt: 'code_expires_at', userAgent: 'user_agent',
  createdAt: 'created_at', confirmedAt: 'confirmed_at', lastUsedAt: 'last_used_at', revokedAt: 'revoked_at' };
const PAIRING = { id: 'id', secretHash: 'secret_hash', name: 'name', origin: 'origin', createdAt: 'created_at', expiresAt: 'expires_at', usedAt: 'used_at' };
// Whether the agent of an attempt may still run: an attempt that has not ended, and one that ended without its process
// seen to end, which still holds its place in the budget (liveAttempts and unconfirmed, as the Hub's status counts them).
export const mayStillRun = attempt => attempt.phase !== 'ended' || (attempt.slotHeld === true && attempt.slotReleased !== true);
const JSON_COLUMNS = new Set(['result', 'gate', 'allowed_targets']);
const FLAGS = new Set(['stop_confirmed', 'slot_held', 'slot_released', 'paused', 'enabled', 'note_withheld']);

// A row as the Hub speaks of it: camelCase, JSON taken apart, flags as booleans.
function shaped(columns, row) {
  if (!row) return null;
  const value = {};
  for (const [name, column] of Object.entries(columns)) {
    const raw = row[column];
    value[name] = raw === null || raw === undefined ? null : JSON_COLUMNS.has(column) ? JSON.parse(raw) : FLAGS.has(column) ? raw === 1 : raw;
  }
  return value;
}
function messageRow(row) {
  return row ? { seq: row.seq, id: row.id, from: row.sender, kind: row.kind, subject: row.subject, body: row.body, ...(row.reply_to ? { replyTo: row.reply_to } : {}),
    createdAt: new Date(row.created_at).toISOString(), acknowledged: row.acked_at !== null } : null;
}
function assignments(columns, patch) {
  const sets = [], values = [];
  for (const [name, value] of Object.entries(patch)) {
    const column = columns[name];
    if (!column) throw new TypeError('Unknown Mesh field: ' + name);
    sets.push(column + '=?');
    values.push(value === null || value === undefined ? null : JSON_COLUMNS.has(column) ? JSON.stringify(value) : FLAGS.has(column) ? (value ? 1 : 0) : value);
  }
  return { sets: sets.join(','), values };
}

export class MeshStore {
  constructor(file) {
    this.file = file;
    this.db = new DatabaseSync(file);
    // Whatever goes wrong while opening, the file is released.
    try { this.open(); }
    catch (error) {
      try { this.db.close(); } catch { /* the error that matters is the first */ }
      if (error instanceof DomainError) throw error;
      throw new DomainError('mesh_state_unreadable', 'The Mesh state in ' + file + ' cannot be opened (' + error.message + '). Move the file away to start the Mesh with no connectors, targets or tasks.');
    }
    this.inTransaction = false;
  }

  open() {
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    const version = this.db.prepare('PRAGMA user_version').get().user_version;
    if (version !== 0 && version !== MESH_FORMAT && !UPGRADABLE.has(version)) throw new DomainError('mesh_state_version', 'The Mesh state in ' + this.file + ' has format ' + version + ', which this DevMate does not read (it reads ' + MESH_FORMAT + '). ' +
      (version < MESH_FORMAT ? 'It was written by a build of the Mesh before any release, and is not carried over: stop DevMate, delete ' + this.file + ' (the Mesh of this instance starts anew, without connectors, targets or tasks), and start DevMate again.'
        : 'Update DevMate, or move the file away.'));
    // (A new database, or one of 2 or 3: what it lacks and the new number, in one transaction.)
    this.db.exec('BEGIN IMMEDIATE');
    try {
      // (The columns of 4 are added to the tables there are; a table that is not there yet is made with them.)
      if (UPGRADABLE.has(version)) for (const [table, column, type] of ADDED_IN_4) {
        const columns = this.db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(row => row.name);
        if (columns.length && !columns.includes(column)) this.db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + type + ';');
      }
      this.db.exec(SCHEMA + '\nPRAGMA user_version=' + MESH_FORMAT + ';');
      this.openEpoch();
      this.db.exec('COMMIT');
    }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
    this.markEpoch();
  }
  // The epoch of the Hub (MESH.md): a number that changes where this database is not the one the Hub last wrote, as
  // after the file was put back from a copy (its audit is behind what was written down beside it, mesh-epoch.json) or
  // made anew. Tasks sent before it began are not here any more: a connector that asks for one is told so
  // (task_epoch_void), not merely that there is no such task. since: when it began, by this computer's clock.
  openEpoch() {
    let kept = null;
    try { kept = JSON.parse(fs.readFileSync(this.epochFile, 'utf8')); } catch { /* none written yet, or unreadable: nothing to compare with */ }
    const epoch = this.setting('epoch'), seq = this.lastAuditSeq();
    if (!epoch || (Number.isInteger(kept?.n) && (kept.n !== epoch.n || seq < kept.seq))) this.setting('epoch', { n: Math.max(kept?.n || 0, epoch?.n || 0) + 1, since: Date.now() });
    this.epochSeq = null;
  }
  get epochFile() { return path.join(path.dirname(this.file), 'mesh-epoch.json'); }
  lastAuditSeq() { return this.db.prepare('SELECT coalesce(max(seq),0) AS seq FROM audit').get().seq; }
  // What was written down beside the database after a commit that added to the audit: the epoch and how far the audit
  // went. (A write that fails is tried again after the next commit.)
  markEpoch() {
    const seq = this.lastAuditSeq();
    if (seq === this.epochSeq) return;
    try { fs.writeFileSync(this.epochFile, JSON.stringify({ ...this.setting('epoch'), seq }) + '\n'); this.epochSeq = seq; } catch { /* tried again */ }
  }

  transaction(fn) {
    if (this.inTransaction) return fn();
    this.db.exec('BEGIN IMMEDIATE');
    this.inTransaction = true;
    let result;
    try {
      result = fn();
      if (result?.then) throw new TypeError('Mesh transactions must not await external work.');
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    } finally { this.inTransaction = false; }
    this.markEpoch();
    return result;
  }

  setting(key, value) {
    if (value === undefined) {
      const row = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key);
      return row ? JSON.parse(row.value) : undefined;
    }
    this.db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
    return value;
  }

  // Connectors.
  insertConnector({ id, name, tokenHash, allowedTargets, createdAt }) {
    this.db.prepare('INSERT INTO connectors(id,name,token_hash,allowed_targets,created_at) VALUES(?,?,?,?,?)').run(id, name, tokenHash, JSON.stringify(allowedTargets), createdAt);
  }
  connector(id) { return shaped(CONNECTOR, this.db.prepare('SELECT * FROM connectors WHERE id=?').get(id)); }
  connectorByHash(hash) { return shaped(CONNECTOR, this.db.prepare('SELECT * FROM connectors WHERE token_hash=?').get(hash)); }
  connectors() { return this.db.prepare('SELECT * FROM connectors ORDER BY created_at, id').all().map(row => shaped(CONNECTOR, row)); }
  updateConnector(id, patch) { const { sets, values } = assignments(CONNECTOR, patch); this.db.prepare('UPDATE connectors SET ' + sets + ' WHERE id=?').run(...values, id); }
  // The next number in one connector's inbox. Kept on the connector, not taken from the notifications that are left:
  // those that were acknowledged long ago are cleaned up, and a number is never given twice.
  nextSeq(connectorId) {
    this.db.prepare('UPDATE connectors SET last_seq=last_seq+1 WHERE id=?').run(connectorId);
    return this.db.prepare('SELECT last_seq FROM connectors WHERE id=?').get(connectorId).last_seq;
  }

  // Targets.
  // Registered anew, a target is another version of itself: what was approved for the one before is not for it.
  upsertTarget(target) {
    this.db.prepare('INSERT INTO targets(id,provider,model,project_id,isolation,description,paused,enabled,gate,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ' +
      'ON CONFLICT(id) DO UPDATE SET provider=excluded.provider, model=excluded.model, project_id=excluded.project_id, isolation=excluded.isolation, description=excluded.description, ' +
      'enabled=excluded.enabled, gate=excluded.gate, updated_at=excluded.updated_at, version=version+1')
      .run(target.id, target.provider, target.model, target.projectId, target.isolation, target.description, 0, target.enabled ? 1 : 0, JSON.stringify(target.gate), target.createdAt, target.updatedAt);
  }
  target(id) { return shaped(TARGET, this.db.prepare('SELECT * FROM targets WHERE id=?').get(id)); }
  targets() { return this.db.prepare('SELECT * FROM targets ORDER BY id').all().map(row => shaped(TARGET, row)); }
  updateTarget(id, patch) { const { sets, values } = assignments(TARGET, patch); this.db.prepare('UPDATE targets SET ' + sets + ' WHERE id=?').run(...values, id); }

  // Tasks.
  insertTask(task) {
    this.db.prepare('INSERT INTO tasks(id,requester,target,title,instruction,state,deadline,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(task.id, task.requester, task.target, task.title, task.instruction, task.state, task.deadline, task.createdAt, task.updatedAt);
  }
  task(id) { return shaped(TASK, this.db.prepare('SELECT * FROM tasks WHERE id=?').get(id)); }
  updateTask(id, patch) { const { sets, values } = assignments(TASK, patch); this.db.prepare('UPDATE tasks SET ' + sets + ' WHERE id=?').run(...values, id); }
  // In the order they were sent. requester narrows to one connector's, states to some states; after is a task id.
  tasks({ requester, states, after, limit = 50 } = {}) {
    const clauses = [], args = [];
    if (requester) { clauses.push('requester=?'); args.push(requester); }
    if (states?.length) { clauses.push('state IN (' + states.map(() => '?').join(',') + ')'); args.push(...states); }
    // (A cursor is a task of the same requester: another's names no place in this list.)
    if (after) { clauses.push('seq > coalesce((SELECT seq FROM tasks WHERE id=?' + (requester ? ' AND requester=?' : '') + '), 9223372036854775807)'); args.push(after, ...(requester ? [requester] : [])); }
    args.push(limit);
    return this.db.prepare('SELECT * FROM tasks' + (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '') + ' ORDER BY seq LIMIT ?').all(...args).map(row => shaped(TASK, row));
  }
  countTasks(states, target) {
    return this.db.prepare('SELECT COUNT(*) AS total FROM tasks WHERE state IN (' + states.map(() => '?').join(',') + ')' + (target ? ' AND target=?' : '')).get(...states, ...(target ? [target] : [])).total;
  }
  // Tasks that have not ended whose deadline has passed and that nobody asked to cancel yet.
  overdue(now) {
    return this.db.prepare("SELECT * FROM tasks WHERE deadline<=? AND cancel_at IS NULL AND state IN ('submitted','awaiting-approval','awaiting-quota','working') ORDER BY seq").all(now).map(row => shaped(TASK, row));
  }

  // Attempts.
  insertAttempt({ id, taskId, targetVersion, claimedAt }) {
    this.db.prepare("INSERT INTO attempts(id,task_id,target_version,phase,claimed_at) VALUES(?,?,?,'claimed',?)").run(id, taskId, targetVersion, claimedAt);
  }
  // The attempt that tries a task again once a usage limit reset: approved as the one before it was, by whom it was.
  insertRetry({ id, taskId, targetVersion, claimedAt, decidedBy, decidedAt, retryOf }) {
    this.db.prepare("INSERT INTO attempts(id,task_id,target_version,phase,decision,decided_by,claimed_at,decided_at,retry_of) VALUES(?,?,?,'approved','approved',?,?,?,?)")
      .run(id, taskId, targetVersion, decidedBy, claimedAt, decidedAt, retryOf);
  }
  attempt(id) { return shaped(ATTEMPT, this.db.prepare('SELECT * FROM attempts WHERE id=?').get(id)); }
  updateAttempt(id, patch) { const { sets, values } = assignments(ATTEMPT, patch); this.db.prepare('UPDATE attempts SET ' + sets + ' WHERE id=?').run(...values, id); }
  attemptsOfTask(taskId) { return this.db.prepare('SELECT * FROM attempts WHERE task_id=? ORDER BY claimed_at, id').all(taskId).map(row => shaped(ATTEMPT, row)); }
  // Attempts that have not ended, oldest first.
  liveAttempts() { return this.db.prepare("SELECT * FROM attempts WHERE phase<>'ended' ORDER BY claimed_at, id").all().map(row => shaped(ATTEMPT, row)); }
  // Attempts that ended and still hold their place, their process not seen to end: what may still run (mayStillRun).
  unconfirmed() { return this.db.prepare("SELECT * FROM attempts WHERE phase='ended' AND slot_held=1 AND slot_released=0 ORDER BY claimed_at, id").all().map(row => shaped(ATTEMPT, row)); }
  slotsInUse() { return this.db.prepare('SELECT COUNT(*) AS total FROM attempts WHERE slot_held=1 AND slot_released=0').get().total; }
  // (An attempt that tries a task again after a usage limit was given no day: its task's start was counted once.)
  startsOn(day) { return this.db.prepare('SELECT COUNT(*) AS total FROM attempts WHERE grant_day=?').get(day).total; }

  // Notifications.
  insertNotification({ recipient, seq, taskId, event, body, createdAt }) {
    this.db.prepare('INSERT INTO notifications(recipient,seq,task_id,event,body,created_at) VALUES(?,?,?,?,?,?)').run(recipient, seq, taskId, event, JSON.stringify(body), createdAt);
  }
  // (A message from this computer is a notification too: its task_id is the message's id, and it says so as messageId.)
  unacknowledged(recipient, after, limit) {
    return this.db.prepare('SELECT seq, task_id, event, body FROM notifications WHERE recipient=? AND acked_at IS NULL AND seq>? ORDER BY seq LIMIT ?').all(recipient, after, limit)
      .map(row => row.event === 'message' ? { seq: row.seq, event: row.event, ...JSON.parse(row.body) } : { seq: row.seq, taskId: row.task_id, event: row.event, ...JSON.parse(row.body) });
  }
  // Messages from this computer that a connector has not acknowledged, and whether one has the id given.
  pendingMessagesTo(recipient) { return this.db.prepare("SELECT COUNT(*) AS total FROM notifications WHERE recipient=? AND event='message' AND acked_at IS NULL").get(recipient).total; }
  sentMessage(recipient, id) { return !!this.db.prepare("SELECT 1 FROM notifications WHERE recipient=? AND event='message' AND task_id=?").get(recipient, id); }

  // Messages from connectors, to this computer.
  insertMessage({ id, sender, kind, subject, body, replyTo, createdAt, day }) {
    this.db.prepare('INSERT INTO messages(id,sender,kind,subject,body,reply_to,created_at,day) VALUES(?,?,?,?,?,?,?,?)').run(id, sender, kind, subject, body, replyTo ?? null, createdAt, day);
  }
  message(id) { return messageRow(this.db.prepare('SELECT * FROM messages WHERE id=?').get(id)); }
  messagesFrom(sender, day) { return this.db.prepare('SELECT COUNT(*) AS total FROM messages WHERE sender=? AND day=?').get(sender, day).total; }
  unreadFrom(sender) { return this.db.prepare('SELECT COUNT(*) AS total FROM messages WHERE sender=? AND acked_at IS NULL').get(sender).total; }
  // What has not been acknowledged, by number, from after on.
  unreadMessages(after, limit) { return this.db.prepare('SELECT * FROM messages WHERE acked_at IS NULL AND seq>? ORDER BY seq LIMIT ?').all(after, limit).map(messageRow); }
  acknowledgeMessages(upTo, at) { return Number(this.db.prepare('UPDATE messages SET acked_at=? WHERE seq<=? AND acked_at IS NULL').run(at, upTo).changes); }
  // Handed out to the connector: from then on it may be acknowledged.
  delivered(recipient, seqs, at) {
    for (const seq of seqs) this.db.prepare('UPDATE notifications SET delivered_at=? WHERE recipient=? AND seq=? AND delivered_at IS NULL').run(at, recipient, seq);
  }
  // The highest number of a notification that was handed out, or 0.
  lastDelivered(recipient) { return this.db.prepare('SELECT coalesce(max(seq),0) AS seq FROM notifications WHERE recipient=? AND delivered_at IS NOT NULL').get(recipient).seq; }
  // What was handed out, up to a number: what was not is not acknowledged in advance.
  acknowledge(recipient, upTo, at) {
    return Number(this.db.prepare('UPDATE notifications SET acked_at=? WHERE recipient=? AND seq<=? AND acked_at IS NULL AND delivered_at IS NOT NULL').run(at, recipient, upTo).changes);
  }

  // The rules of a target, in their order, and the number of tasks one of them (by: policy:<target>/<rule>) allowed
  // between two times.
  policies(target) {
    return this.db.prepare('SELECT * FROM policies WHERE target=? ORDER BY position').all(target).map(row => ({ id: row.id, connectors: JSON.parse(row.connectors), limit: row.daily_limit,
      maxInstructionBytes: row.max_instruction_bytes, targetVersion: row.target_version, createdAt: row.created_at }));
  }
  replacePolicies(target, rules, targetVersion, createdAt) {
    this.db.prepare('DELETE FROM policies WHERE target=?').run(target);
    rules.forEach((rule, position) => this.db.prepare('INSERT INTO policies(target,position,id,connectors,daily_limit,max_instruction_bytes,target_version,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(target, position, rule.id, JSON.stringify(rule.connectors), rule.limit, rule.maxInstructionBytes ?? null, targetVersion, createdAt));
  }
  // (An attempt that tries a task again after a usage limit carries the decision of the first: it is not counted again.)
  policyUses(by, from, to) { return this.db.prepare("SELECT COUNT(*) AS total FROM attempts WHERE decided_by=? AND decision='approved' AND retry_of IS NULL AND decided_at>=? AND decided_at<?").get(by, from, to).total; }
  // What a rule allowed between two times, newest first.
  allowedByRules(from, to) { return this.db.prepare("SELECT * FROM attempts WHERE decided_by LIKE 'policy:%' AND decision='approved' AND retry_of IS NULL AND decided_at>=? AND decided_at<? ORDER BY decided_at DESC").all(from, to).map(row => shaped(ATTEMPT, row)); }

  // Phones and the links they are paired with.
  insertPairing({ id, secretHash, name, origin, createdAt, expiresAt }) {
    this.db.prepare('INSERT INTO pairings(id,secret_hash,name,origin,created_at,expires_at) VALUES(?,?,?,?,?,?)').run(id, secretHash, name, origin, createdAt, expiresAt);
  }
  pairingByHash(hash) { return shaped(PAIRING, this.db.prepare('SELECT * FROM pairings WHERE secret_hash=?').get(hash)); }
  // (A link that was not used is of no use once a newer one was made, or once it expired.)
  dropPairings() { this.db.prepare('DELETE FROM pairings WHERE used_at IS NULL').run(); }
  usePairing(id, at) { return Number(this.db.prepare('UPDATE pairings SET used_at=? WHERE id=? AND used_at IS NULL').run(at, id).changes) === 1; }
  insertPhone(phone) {
    this.db.prepare('INSERT INTO phones(id,name,credential_hash,origin,state,code,code_expires_at,user_agent,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(phone.id, phone.name, phone.credentialHash, phone.origin, phone.state, phone.code, phone.codeExpiresAt, phone.userAgent, phone.createdAt);
  }
  phone(id) { return shaped(PHONE, this.db.prepare('SELECT * FROM phones WHERE id=?').get(id)); }
  phoneByHash(hash) { return shaped(PHONE, this.db.prepare('SELECT * FROM phones WHERE credential_hash=?').get(hash)); }
  phones() { return this.db.prepare('SELECT * FROM phones ORDER BY created_at, id').all().map(row => shaped(PHONE, row)); }
  updatePhone(id, patch) { const { sets, values } = assignments(PHONE, patch); this.db.prepare('UPDATE phones SET ' + sets + ' WHERE id=?').run(...values, id); }
  // Pending phones whose code expired, and all pending ones where too many wrong codes were typed.
  dropPendingPhones(before) { return Number(this.db.prepare("DELETE FROM phones WHERE state='pending' AND (? IS NULL OR code_expires_at<=?)").run(before ?? null, before ?? null).changes); }

  // Receipts of calls that may be repeated.
  receipt(connector, operation, key) {
    const row = this.db.prepare('SELECT fingerprint, result, created_at FROM receipts WHERE connector=? AND operation=? AND key=?').get(connector, operation, key);
    return row ? { fingerprint: row.fingerprint, result: JSON.parse(row.result), createdAt: row.created_at } : null;
  }
  saveReceipt(connector, operation, key, fingerprint, result, createdAt) {
    this.db.prepare('INSERT INTO receipts(connector,operation,key,fingerprint,result,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(connector,operation,key) DO UPDATE SET ' +
      'fingerprint=excluded.fingerprint, result=excluded.result, created_at=excluded.created_at').run(connector, operation, key, fingerprint, JSON.stringify(result), createdAt);
  }

  // The audit: one line for every call that changes something, whoever made it.
  audit({ at, actor, operation, object = null, ok, code = null }) {
    this.db.prepare('INSERT INTO audit(at,actor,operation,object,ok,code) VALUES(?,?,?,?,?,?)').run(at, actor, operation, object, ok ? 1 : 0, code);
  }
  auditLines({ after = 0, limit = 100, latest = false } = {}) {
    const rows = latest ? this.db.prepare('SELECT * FROM audit ORDER BY seq DESC LIMIT ?').all(limit).reverse() : this.db.prepare('SELECT * FROM audit WHERE seq>? ORDER BY seq LIMIT ?').all(after, limit);
    return rows.map(row => ({ seq: row.seq, at: new Date(row.at).toISOString(), actor: row.actor, operation: row.operation, object: row.object, ok: row.ok === 1, ...(row.code ? { code: row.code } : {}) }));
  }

  // What only grows: receipts older than their keeping time (a key that comes again after that is a new call), and
  // notifications that were acknowledged long enough ago.
  prune({ now, receiptMs, acknowledgedMs }) {
    const receipts = Number(this.db.prepare('DELETE FROM receipts WHERE created_at<?').run(now - receiptMs).changes);
    const notifications = Number(this.db.prepare('DELETE FROM notifications WHERE acked_at IS NOT NULL AND acked_at<?').run(now - acknowledgedMs).changes);
    const messages = Number(this.db.prepare('DELETE FROM messages WHERE acked_at IS NOT NULL AND acked_at<?').run(now - acknowledgedMs).changes);
    return { receipts, notifications, messages };
  }

  close() { this.db.close(); }
}
