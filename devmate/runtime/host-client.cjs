'use strict';

const { resolveNodeRuntime } = require('./platform/node-runtime.js');
const { nodeFetch } = require('./platform/node-fetch.cjs');

function wait(ms, signal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function newer(mine, running) {
  const parts = value => String(value || '0').split(/[.+-]/).slice(0, 3).map(part => Number(part) || 0);
  const [a, b] = [parts(mine), parts(running)];
  for (let index = 0; index < 3; index++) if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) > (b[index] || 0);
  return false;
}

/**
 * What an editor host (VS Code, Obsidian) uses to reach the one shared runtime
 * of an instance. Any number of hosts and the CLI use the same runtime at once;
 * starting from several of them at the same moment still yields exactly one.
 */
function createHostClient(options = {}) {
  let clientPromise, versionPromise;
  const subscriptions = new Set();
  // Every request of a host goes through Node's HTTP client: the same in a Node extension host and in an Electron window.
  const settings = { fetchImpl: nodeFetch, ...options };
  const factory = () => import('./client.mjs').then(module => overrides => module.createRuntimeClient({ ...settings, ...overrides }));
  const client = () => clientPromise ||= factory().then(create => create());
  const version = () => versionPromise ||= import('./version.mjs');
  // The port a start from this entry asks for. An entry passes one only where the owner set it in its settings, and
  // then it is their word, whatever number it is (the usual one too: that is how they go back to it). Otherwise none
  // is named, and the launcher takes the port the instance ran on last: the runtime may have been started elsewhere
  // (a terminal, another entry) on a port this entry's settings do not name, and a start or a restart from here moved
  // it, away from the clients on this computer and the route of a tunnel set to it.
  const startPort = () => options.port;
  // An editor's own executable is Electron, not Node: use the configured Node, else the one on PATH.
  const nodeRuntime = () => {
    try { return (options.resolveNode || resolveNodeRuntime)({ preferredExecutable: options.nodePath || '', processExecutable: '' }); }
    catch (cause) {
      // What each try said: a Node that is there but too old, or too slow to answer, is not one that is missing.
      const said = reason => /ENOENT/.test(reason) ? 'not found' : /ETIMEDOUT/.test(reason) ? 'did not answer in time' : String(reason || 'not usable').slice(0, 120);
      const tried = (cause.attempts || []).filter(item => item.source !== 'host').map(item => (item.source === 'configured' ? 'the one in the settings' : 'node on PATH') + ': ' + said(item.reason)).join('; ');
      const error = new Error('DevMate needs Node.js 24 or newer and did not find one it can use' + (tried ? ' (' + tried + ')' : '') + '. Install it from https://nodejs.org, or enter the path of the Node executable in the DevMate settings of this editor.');
      error.code = 'NODE_REQUIRED';
      error.cause = cause;
      throw error;
    }
  };
  // This host's own copy of DevMate is put in the list that the programs a browser or a client starts read (once, when
  // the host first asks how the runtime is): where the copy the runtime was started from is removed by an update, they
  // run this one (./platform/launch-list.mjs). Only where something was registered: the list is there then.
  let noted = false;
  const note = async () => {
    if (noted) return;
    noted = true;
    try { const [{ noteEntry }, { VERSION }] = await Promise.all([import('./platform/launch-list.mjs'), version()]); noteEntry(options.instanceRoot, { cli: require('node:path').join(__dirname, 'cli.mjs'), version: VERSION }); }
    catch { /* the next start of the runtime writes the list */ }
  };
  return {
    async start() {
      const node = nodeRuntime();
      // (launcher: a test's own, to see what a start asks for.)
      const launcher = options.launcher || await import('./launcher.mjs');
      return launcher.startRuntime({ ...options, port: startPort(), nodePath: node.executable, clientFactory: await factory() });
    },
    // Stopped to be started at once: from this host's copy, or from the files of a newer runtime that runs, which an
    // older host does not replace with its own (launcher.restartPlan). generation: only the runtime the host saw.
    async restart({ generation } = {}) {
      const node = nodeRuntime();
      const launcher = options.launcher || await import('./launcher.mjs');
      const { VERSION } = await version();
      return launcher.restartRuntime({ ...options, port: startPort(), nodePath: node.executable, version: VERSION, clientFactory: await factory(), updateHint: 'update the DevMate extension of this editor',
        ...(generation ? { generation } : {}) });
    },
    // What a stop or a restart would end, in a sentence for the owner: agents at work (one between two turns loses
    // nothing) and commands and jobs that run, in any project. '' where nothing runs. A runtime that does not say is
    // taken as one at work.
    async underway() {
      let now;
      try { now = await this.call('runtime.now', {}, { scoped: false }); } catch { return 'DevMate did not say what runs in it.'; }
      const agents = now.agents.items.filter(agent => agent.status !== 'ready').length;
      const commands = now.commands.total + now.jobs.items.filter(job => !job.processId && !job.agentId).length;
      const said = [agents ? agents + (agents === 1 ? ' agent is at work' : ' agents are at work') : '', commands ? commands + (commands === 1 ? ' command runs' : ' commands run') : ''].filter(Boolean);
      return said.length ? said.join(' and ').replace(/^./, first => first.toUpperCase()) + '.' : '';
    },
    // DevMate's own command line, run with that Node: for what is the owner's to do at this computer and is no
    // operation of the runtime (adding DevMate to a client on this computer, a new address for the quick tunnel). What
    // it prints is its answer; what it says when it fails is the error. (run: a test's own.)
    // (timeoutMs: longer for what logs in to a server and installs there, devmate relay setup.)
    command(args, { run = require('node:child_process').execFile, timeoutMs = 60000 } = {}) {
      const node = nodeRuntime(), cli = require('node:path').join(__dirname, 'cli.mjs');
      const instance = options.instanceRoot ? ['--instance', options.instanceRoot] : [];
      return new Promise((resolve, reject) => run(node.executable, [cli, ...args, ...instance], { windowsHide: true, timeout: timeoutMs, encoding: 'utf8' }, (error, stdout, stderr) => {
        if (error) return reject(new Error(String(stderr || '').trim().replace(/^Error:\s*/, '') || error.message));
        try { resolve(JSON.parse(stdout)); } catch { resolve({ text: String(stdout).trim() }); }
      }));
    },
    // again: stopped in order to be started at once (a restart): what lives on between two runtimes stays.
    async stop({ again = false } = {}) {
      const launcher = options.launcher || await import('./launcher.mjs');
      return launcher.stopRuntime({ ...options, again, clientFactory: await factory() });
    },
    async status() {
      const launcher = await import('./launcher.mjs');
      void note();
      const status = await launcher.runtimeStatus({ ...options, clientFactory: await factory() });
      // The runtime keeps serving the code it was started from. When this host ships a newer
      // version, say so; an older host leaves a newer runtime alone, so two hosts never take turns.
      const { BUILD_ID, VERSION } = await version();
      return { ...status, host: { buildId: BUILD_ID, version: VERSION },
        outdated: status.running === true && newer(VERSION, status.record.version) };
    },
    async snapshot() { return (await client()).snapshot(); },
    async operations() { return (await client()).operations(); },
    async call(operation, input = {}, overrides = {}) { return (await client()).call(operation, input, overrides); },
    /** A single-use link that signs the user's browser in to the workbench. */
    async workbenchUrl() { return (await client()).signInUrl(); },
    async mcpUrl() { return (await client()).origin() + '/mcp'; },
    // The local MCP address and the credential of a client of this host by its name (an editor's own language-model
    // features: vscode), issued where it has none, and given only to the DevMate that proves it is this one.
    async mcpServer(name) {
      const runtime = await client(), { issueCredential } = await import('./platform/client-credentials.mjs');
      return runtime.mcp({ credential: issueCredential(runtime.instanceRoot, name).secret });
    },
    subscribe(listener, onError = () => {}, onConnected = () => {}, { scoped = true } = {}) {
      const abort = new AbortController();
      subscriptions.add(abort);
      const done = (async () => {
        let cursor, instanceId, backoff = 250, reported = false;
        while (!abort.signal.aborted) {
          try {
            const status = await this.status();
            if (!status.running) {
              await wait(1500, abort.signal);
              continue;
            }
            if (instanceId !== status.record.instanceId) {
              cursor = undefined;
              instanceId = status.record.instanceId;
            }
            let received = false;
            for await (const event of (await client()).events({
              signal: abort.signal,
              after: cursor,
              scoped,
              onConnect: handshake => {
                if (cursor === undefined && Number.isSafeInteger(handshake?.cursor)) cursor = handshake.cursor;
                reported = false;
                onConnected(handshake);
              }
            })) {
              if (abort.signal.aborted) break;
              const next = Number(event.id);
              if (event.id !== undefined && Number.isSafeInteger(next) && next >= 0) cursor = next;
              received = true;
              listener(event);
            }
            if (received) backoff = 250;
          } catch (error) {
            if (error.code === 'EVENT_CURSOR_AHEAD') {
              cursor = undefined;
              reported = false;
              continue;
            }
            if (!abort.signal.aborted && !reported) {
              reported = true;
              onError(error);
            }
          }
          if (abort.signal.aborted) break;
          await wait(backoff, abort.signal);
          backoff = Math.min(backoff * 2, 5000);
        }
      })().finally(() => { subscriptions.delete(abort); });
      return { dispose: () => abort.abort(), done };
    },
    dispose() {
      for (const abort of subscriptions) abort.abort();
      subscriptions.clear();
    }
  };
}

module.exports = { createHostClient };
