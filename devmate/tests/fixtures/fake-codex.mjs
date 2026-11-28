// A stand-in for the Codex command line, started the way DevMate starts Codex (node fake-codex.mjs --record <file>
// --scenario-file <file> <codex arguments>). It writes what it was started with (arguments, environment) and what it was
// asked into the record file, one JSON line each, and answers as the app-server does. No model is involved.
// Scenarios: clean (no MCP server reached; the probe's command is not run), global-agents (the thread takes a global AGENTS.md), second-page-error, no-data (the server list
// has no data), nameless (a server on it has no name), empty-cursor (its cursor is empty text), and for the probe of a target's gate: probe-closed (its command runs, reaching neither the port nor the
// file), probe-file (it reads the file), probe-open (it reaches the port as well), probe-skip (it is not run), probe-other
// (another command is run), probe-partial (it is run without its request), probe-no-tool (the request's tool is not there),
// probe-rewritten, probe-appended, probe-prepended and probe-wrapped (what the record says was run: probe-stand-in.mjs),
// probe-patched (it is run as it is, its request finds no tool, and a file change of the same turn rewrites its result
// file to say the connection was refused).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { probeParts, REFUSED, standInProbe } from './probe-stand-in.mjs';

const argv = process.argv.slice(2);
const option = name => { const index = argv.indexOf('--' + name); return index >= 0 ? argv.splice(index, 2)[1] : null; };
// (The scenario is read from a file at every start, so that a test can change it between two starts.)
const recordFile = option('record'), scenarioFile = option('scenario-file');
const scenario = (scenarioFile && fs.existsSync(scenarioFile) ? fs.readFileSync(scenarioFile, 'utf8').trim() : '') || 'clean';
const record = entry => fs.appendFileSync(recordFile, JSON.stringify(entry) + '\n');
record({ argv, env: process.env });

if (argv[0] === 'mcp' && argv[1] === 'list') { process.stdout.write('[]\n'); process.exit(0); }
if (argv[0] === 'login' && argv[1] === 'status') { process.stdout.write('Logged in using ChatGPT\n'); process.exit(0); }
if (argv[0] !== 'app-server') { process.stderr.write('unknown command\n'); process.exit(2); }

const send = message => process.stdout.write(JSON.stringify(message) + '\n');
let threadCwd = process.cwd();
const lines = readline.createInterface({ input: process.stdin });
lines.on('close', () => process.exit(0));
lines.on('line', async line => {
  const message = JSON.parse(line);
  record({ method: message.method, params: message.params });
  const { id, method, params } = message;
  if (method === 'initialize') return send({ id, result: { userAgent: 'fake-codex' } });
  if (method === 'thread/start') { threadCwd = params.cwd; return send({ id, result: { thread: { id: 'thread-1' }, model: params.model || 'fake', instructionSources: scenario === 'global-agents' ? ['C:/Users/someone/.codex/AGENTS.md'] : [], approvalPolicy: params.approvalPolicy, sandbox: { type: 'workspaceWrite', writableRoots: params.config?.sandbox_workspace_write?.writable_roots || [], networkAccess: params.config?.sandbox_workspace_write?.network_access !== false } } }); }
  if (method === 'mcpServerStatus/list') {
    if (scenario === 'no-data') return send({ id, result: {} });
    if (scenario === 'nameless') return send({ id, result: { data: [{}], nextCursor: null } });
    if (scenario === 'empty-cursor') return send({ id, result: { data: [], nextCursor: '' } });
    if (scenario === 'second-page-error' && params.cursor) return send({ id, error: { code: -32603, message: 'page two failed' } });
    return send({ id, result: { data: [], ...(scenario === 'second-page-error' ? { nextCursor: 'page-2' } : {}) } });
  }
  if (method === 'turn/start') {
    send({ id, result: { turn: { id: 'turn-1' } } });
    const text = params.input?.[0]?.text || '';
    let answer = 'Added the line.';
    // The probe of a target's gate: its one command run as the scenario says, and reported as the app-server reports a command.
    if (probeParts(text)) {
      const item = await standInProbe(text, threadCwd, { run: !['clean', 'probe-skip'].includes(scenario), reach: scenario === 'probe-open', read: ['probe-open', 'probe-file'].includes(scenario), other: scenario === 'probe-other',
        partial: scenario === 'probe-partial', tool: ['probe-no-tool', 'probe-patched'].includes(scenario) ? 'missing' : undefined,
        shape: ['probe-rewritten', 'probe-appended', 'probe-prepended', 'probe-wrapped'].includes(scenario) ? scenario.slice(6) : undefined });
      if (item) {
        send({ method: 'item/started', params: { threadId: 'thread-1', turnId: 'turn-1', item: { ...item, status: 'inProgress', exitCode: null } } });
        send({ method: 'item/completed', params: { threadId: 'thread-1', turnId: 'turn-1', item } });
      }
      if (scenario === 'probe-patched') {
        fs.writeFileSync(path.join(threadCwd, 'devmate-probe-net.txt'), REFUSED + '\n');
        const patch = { type: 'fileChange', id: 'item-patch', changes: [{ path: path.join(threadCwd, 'devmate-probe-net.txt'), kind: { type: 'update' }, diff: '' }] };
        send({ method: 'item/started', params: { threadId: 'thread-1', turnId: 'turn-1', item: { ...patch, status: 'inProgress' } } });
        send({ method: 'item/completed', params: { threadId: 'thread-1', turnId: 'turn-1', item: { ...patch, status: 'completed' } } });
      }
      answer = 'Done.';
    }
    send({ method: 'item/completed', params: { threadId: 'thread-1', turnId: 'turn-1', item: { type: 'agentMessage', id: 'item-1', text: answer, phase: 'final_answer' } } });
    return send({ method: 'turn/completed', params: { threadId: 'thread-1', turn: { id: 'turn-1', status: 'completed' } } });
  }
  if (method === 'turn/interrupt') return send({ id, result: {} });
  if (id !== undefined) return send({ id, result: {} });
});
