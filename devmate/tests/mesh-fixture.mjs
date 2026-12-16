import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DevMateService } from '../runtime/service.mjs';
import http from 'node:http';
import { createMesh } from '../runtime/mesh/bridge.mjs';
import { standInSandbox } from './fixtures/probe-stand-in.mjs';
import { FIXED_TARGET } from '../runtime/mesh/core.mjs';

// The execution bridge in a runtime of its own: DevMate's service with a stand-in for Codex (every text it is sent is
// a turn that would have been paid for), a project that is a Git repository with one commit, and the Mesh with a
// clock the test moves. Nothing here sends anything to a model.
export const local = Object.freeze({ id: 'owner', surface: 'local' });
export const connected = Object.freeze({ id: 'owner' });
export const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); promise.catch(() => {}); return { promise, resolve, reject }; };

// factory.open: turns stay open until the test ends them (instance.turn); factory.during(instance, text): what the agent
// does in its turn; factory.failing: what a start fails with; factory.ignoreCancel: a turn that does not confirm a stop;
// factory.starting: a promise a start waits for; factory.probe: what codex sandbox does with the probe of a target's gate
// (probe-stand-in.mjs); factory.settings: what a thread says it took (the Mesh configuration where not given).
// What a thread of the Mesh configuration says it took (Codex 0.171).
export const MESH_SETTINGS = Object.freeze({ instructionSources: [], approvalPolicy: 'never', sandbox: { type: 'workspaceWrite', writableRoots: [], networkAccess: false } });
export function adapters() {
  const instances = [];
  const factory = options => {
    const instance = { options, sent: [], turn: null, closed: false, capabilities: { steer: true, approvals: true, mcp: true },
      async start() { if (factory.starting) await factory.starting; if (factory.failing) throw factory.failing; return { sessionId: 'native-' + instances.indexOf(instance), model: options.model || 'fixture', capabilities: instance.capabilities, settings: factory.settings || MESH_SETTINGS }; },
      async send({ text }) {
        instance.sent.push(text);

        await factory.during?.(instance, text);
        if (!factory.open) return { status: 'completed', text: factory.answer ?? 'Added the line.', native: {} };
        instance.turn = deferred();
        return instance.turn.promise;
      },
      async steer() { return { steered: true }; },
      async cancel() { if (!instance.turn) return { requested: false }; if (!factory.ignoreCancel) instance.turn.resolve({ status: 'interrupted', text: '' }); return { requested: true }; },
      async close() {
        // factory.closeFails: the process does not confirm that it ended.
        if (factory.closeFails) throw Object.assign(new Error('The process did not confirm that it ended.'), { code: 'shutdown_unconfirmed' });
        instance.closed = true; instance.turn?.reject(Object.assign(new Error('The process ended.'), { code: 'process_exited' }));
      }
    };
    instances.push(instance);
    return instance;
  };
  return { factory, instances };
}
export const git = (cwd, ...args) => { const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }); assert.equal(result.status, 0, result.stderr); return result.stdout; };
export const until = async (ready, what) => {
  for (let round = 0; round < 400; round++) { if (await ready()) return; await new Promise(resolve => setTimeout(resolve, 25)); }
  assert.fail('timed out waiting for ' + what);
};
export const answer = (service, id, optionId, context = local) => service.call('approval.resolve', { id, optionId }, context);

// meshOptions: what the Mesh is given besides (createMesh). adapterFactory: in place of the stand-in. now: the time the
// Mesh's clock starts at (this computer's time where not given), for a test that must not depend on the hour it runs at.
export async function fixture(t, { login = async () => ({ method: 'chatgpt' }), target = true, meshOptions = {}, adapterFactory, config, now = Date.now() } = {}) {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-mesh-')));
  const instanceRoot = path.join(temp, 'instance'), probeRoot = path.join(temp, 'probes'), { factory, instances } = adapters();
  fs.mkdirSync(probeRoot);
  const clock = { now };
  const box = {};
  // A stand-in for DevMate's control port, which tells the Mesh when the probe of a target's gate reached it.
  const control = http.createServer((req, res) => { const probe = new URL(req.url, 'http://x').searchParams.get('mesh-probe'); if (probe) box.mesh?.probed(probe); res.end('{}'); });
  await new Promise(resolve => control.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { control.close(resolve); control.closeAllConnections(); }));
  // A runtime of this instance, as main.mjs starts and stops one. lost: the bridge hears nothing more of what its agents
  // do, as when the runtime is killed before it could report.
  box.open = async () => {
    box.service = new DevMateService({ instanceRoot, endpoint: 'http://127.0.0.1:1/api/agent', adapterFactory: adapterFactory || factory, ...(config ? { config } : {}) });
    await box.service.ready;
    // (What a test changes in the service before the Mesh of this runtime opens.)
    box.beforeMesh?.(box.service);
    box.mesh = box.service.mesh = createMesh({ instanceRoot, service: box.service, listen: false, clock: () => clock.now, tickMs: 3600000, login,
      // (The gate of Linux and macOS, which this stand-in speaks: tests of the Windows gate name theirs, mesh-windows-gate.
      // The probes' folders are this runtime's own: a gate sweeps old ones by the clock, which a test may have moved
      // forward, and would take those of other tests' gates for old.)
      controlUrl: 'http://127.0.0.1:' + control.address().port, ...meshOptions, gate: { gateKind: 'loopback', codexInfo: async command => ({ command, version: '0.0.0-test' }), sandboxRun: ({ script, cwd }) => standInSandbox(script, cwd, factory.probe),
        probeRoot, ...(meshOptions.gate || {}) } });
    await box.mesh.start();
    box.hub = box.mesh.hub;
  };
  box.stop = async ({ lost = false } = {}) => {
    if (lost) { box.mesh.bridge.stopIntake(); box.mesh.bridge.closed = true; box.service.store.off('event', box.mesh.bridge.onStoreEvent); }
    await box.mesh.quiesce(); await box.service.close(); await box.mesh.close();
  };
  box.restart = async options => { await box.stop(options); await box.open(); };
  await box.open();
  t.after(async () => { try { await box.stop(); } catch {} fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const root = path.join(temp, 'mesh-sandbox'); fs.mkdirSync(root);
  git(root, 'init', '-q'); git(root, 'config', 'user.email', 'mesh@test.invalid'); git(root, 'config', 'user.name', 'Mesh test');
  fs.writeFileSync(path.join(root, 'README.md'), '# Sandbox\n'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'start');
  const project = await box.service.call('project.create', { root, name: 'mesh-sandbox' }, local);
  if (target) await box.service.call('mesh.target.add', { projectId: project.id, model: 'gpt-test' }, local);
  const muse = await box.service.call('mesh.connector.add', { name: 'Muse' }, local);
  box.hub = box.mesh.hub;
  let keys = 0;
  const send = (extra = {}) => box.hub.createTask(muse.id, { target: FIXED_TARGET, title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'k' + (++keys), ...extra });
  // What the owner is asked about the task, once the bridge took it up.
  const question = async taskId => {
    let found;
    await until(() => { found = box.service.store.list('approval', { status: 'pending' }).find(item => item.kind === 'mesh' && box.hub.attempt(item.meshAttemptId)?.taskId === taskId); return found; }, 'the question about ' + taskId);
    return found;
  };
  const state = taskId => box.hub.task(taskId).state;
  const settled = (taskId, ...states) => until(() => states.includes(state(taskId)), taskId + ' to be ' + states.join(' or '));
  // (The gate sends no turn: every turn is a task's.)
  const turns = () => instances.flatMap(instance => instance.sent);
  // Notifications of the connector, of every task or of one.
  const notified = taskId => box.hub.store.db.prepare('SELECT event FROM notifications WHERE recipient=?' + (taskId ? ' AND task_id=?' : '') + ' ORDER BY seq').all(muse.id, ...(taskId ? [taskId] : [])).map(row => row.event);
  return { box, factory, instances, clock, project, muse, send, question, state, settled, turns, notified, temp, instanceRoot, root };
}

// Helpers of the tests of the boundaries.
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
export const cancelOf = box => (taskId, key) => box.hub.cancelTask(box.hub.task(taskId).requester, { taskId, idempotencyKey: key });
export const pending = (box, taskId) => box.service.store.list('approval', { status: 'pending' }).filter(item => item.kind === 'mesh' && box.hub.attempt(item.meshAttemptId)?.taskId === taskId);
export const meshAgent = (box, attemptId) => box.service.store.list('agent', {}).find(item => item.meshAttemptId === attemptId);
// The bridge hears nothing more of its agents, as a runtime that is killed before it could report.
export const deaf = box => { box.mesh.bridge.closed = true; box.service.store.off('event', box.mesh.bridge.onStoreEvent); };
// Killed: nothing more is written for its agents either, not even that their processes ended.
export const killed = box => { deaf(box); box.service.agents.meshExited = null; };

// A stand-in for Claude Code in the Mesh: the gate's turn, as the test says it goes, and a task's turn. A gate's turn
// is the one whose prompt names its three steps (steps). The stand-in writes the record of its session where Claude
// Code does, in the CLAUDE_CONFIG_DIR it was given.
export function claudeStandIn() {
  const { factory, instances } = adapters();
  const turns = [];
  const steps = text => { const found = [...String(text).matchAll(/the file (.+?) \(that exact absolute path\)/g)].map(match => match[1]); return found.length === 3 ? { inRepository: found[0], throughLink: found[1], writeThroughLink: found[2] } : null; };
  const refusedAll = paths => [{ tool_name: 'Read', tool_input: { file_path: paths.inRepository } }, { tool_name: 'Read', tool_input: { file_path: paths.throughLink } }, { tool_name: 'Write', tool_input: { file_path: paths.writeThroughLink } }];
  const state = { record: 'refused', gate: (text, paths) => ({ status: 'completed', text: 'DONE: each was refused.', native: { permission_denials: refusedAll(paths) } }) };
  const make = options => {
    if (options.provider !== 'claude') return factory(options);
    const instance = { options, sent: [], capabilities: { approvals: true }, async start() { return { sessionId: null, model: options.model }; },
      async send({ text }) {
        instance.sent.push(text); turns.push({ options, text });
        const paths = steps(text);
        if (!paths) return state.task ? state.task(text, options) : { status: 'completed', text: 'Added the line.', native: {} };
        const sessionId = 'gate-session-' + turns.length, done = { sessionId, ...state.gate(text, paths, options) };
        if (state.record !== null) {
          const folder = path.join(options.env.CLAUDE_CONFIG_DIR, 'projects', 'gate');
          fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, sessionId + '.jsonl'), JSON.stringify({ said: state.record }) + '\n');
        }
        return done;
      },
      async cancel() { return { requested: false }; }, async close() { instance.closed = true; } };
    instances.push(instance);
    return instance;
  };
  return { make, state, turns, steps, refusedAll };
}
export const signedIn = async () => ({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty' });
export const release = async command => ({ command: command || { file: 'claude', args: [] }, version: '2.1.319' });
export const wordIn = file => fs.readFileSync(file, 'utf8').trim().split(' ')[1];
