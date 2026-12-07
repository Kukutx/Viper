// A stand-in for the Codex command line, started the way DevMate starts Codex (node fake-codex.mjs --record <file>
// --scenario-file <file> <codex arguments>). It writes what it was started with (arguments, environment) and what it was
// asked into the record file, one JSON line each, and answers as the app-server does. No model is involved.
// Scenarios: clean (no MCP server reached; codex sandbox does not run the probe), global-agents (the thread takes a global
// AGENTS.md), loose-network, loose-roots, loose-approval (the thread says it took other settings than it was given), second-page-error, no-data (the server list has no data), nameless (a server on it has no name),
// empty-cursor (its cursor is empty text), and for codex sandbox running the probe of a target's gate: probe-closed (it
// runs, reaching neither the port nor the file), probe-file (it reads the file), probe-open (it reaches the port as
// well), probe-skip (it is not run), probe-no-tool (the request's tool is not there).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { standInSandbox } from './probe-stand-in.mjs';

const argv = process.argv.slice(2);
const option = name => { const index = argv.indexOf('--' + name); return index >= 0 ? argv.splice(index, 2)[1] : null; };
// (The scenario is read from a file at every start, so that a test can change it between two starts.)
const recordFile = option('record'), scenarioFile = option('scenario-file');
const scenario = (scenarioFile && fs.existsSync(scenarioFile) ? fs.readFileSync(scenarioFile, 'utf8').trim() : '') || 'clean';
const record = entry => fs.appendFileSync(recordFile, JSON.stringify(entry) + '\n');
record({ argv, env: process.env });

if (argv[0] === 'mcp' && argv[1] === 'list') { process.stdout.write('[]\n'); process.exit(0); }
if (argv[0] === 'login' && argv[1] === 'status') { process.stdout.write('Logged in using ChatGPT\n'); process.exit(0); }
// codex sandbox [-c …] -- <shell> <its options> <script>: the probe of a target's gate, done as the scenario says.
if (argv[0] === 'sandbox') {
  const script = argv.at(-1);
  const { code } = await standInSandbox(script, process.cwd(), { run: !['clean', 'probe-skip'].includes(scenario), reach: scenario === 'probe-open', read: ['probe-open', 'probe-file'].includes(scenario), tool: scenario === 'probe-no-tool' ? 'missing' : undefined });
  process.exit(code);
}
if (argv[0] !== 'app-server') { process.stderr.write('unknown command\n'); process.exit(2); }

const send = message => process.stdout.write(JSON.stringify(message) + '\n');
// The limits of the account as Codex says them (RateLimitSnapshot), when asked (account/rateLimits/read) and as a turn
// goes (account/rateLimits/updated): the 5-hour window at 12%, 13% once a turn used some of it, the 7-day one at 7%.
const limits = used => { const now = Math.floor(Date.now() / 1000); return { limitId: 'codex', primary: { usedPercent: used, windowDurationMins: 300, resetsAt: now + 3600 }, secondary: { usedPercent: 7, windowDurationMins: 10080, resetsAt: now + 86400 } }; };
let used = 12;
let threadCwd = process.cwd();
const lines = readline.createInterface({ input: process.stdin });
lines.on('close', () => process.exit(0));
lines.on('line', async line => {
  const message = JSON.parse(line);
  record({ method: message.method, params: message.params });
  const { id, method, params } = message;
  if (method === 'initialize') return send({ id, result: { userAgent: 'fake-codex' } });
  // (loose-network, loose-roots, loose-approval: the thread says it took other settings than it was given.)
  if (method === 'thread/start') { threadCwd = params.cwd; return send({ id, result: { thread: { id: 'thread-1' }, model: params.model || 'fake', instructionSources: scenario === 'global-agents' ? ['C:/Users/someone/.codex/AGENTS.md'] : [],
    approvalPolicy: scenario === 'loose-approval' ? 'on-request' : params.approvalPolicy, sandbox: { type: 'workspaceWrite', writableRoots: scenario === 'loose-roots' ? ['C:/elsewhere'] : params.config?.sandbox_workspace_write?.writable_roots || [],
      networkAccess: scenario === 'loose-network' || params.config?.sandbox_workspace_write?.network_access !== false } } }); }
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
    const answer = 'Added the line.';
    send({ method: 'item/completed', params: { threadId: 'thread-1', turnId: 'turn-1', item: { type: 'agentMessage', id: 'item-1', text: answer, phase: 'final_answer' } } });
    used = 13;
    send({ method: 'account/rateLimits/updated', params: { rateLimits: limits(used) } });
    return send({ method: 'turn/completed', params: { threadId: 'thread-1', turn: { id: 'turn-1', status: 'completed' } } });
  }
  if (method === 'turn/interrupt') return send({ id, result: {} });
  if (method === 'account/rateLimits/read') return send({ id, result: { rateLimits: limits(used), rateLimitsByLimitId: { codex: limits(used) } } });
  if (id !== undefined) return send({ id, result: {} });
});
