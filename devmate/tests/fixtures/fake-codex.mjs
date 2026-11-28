// A stand-in for the Codex command line, started the way DevMate starts Codex (node fake-codex.mjs --record <file>
// --scenario-file <file> <codex arguments>). It writes what it was started with (arguments, environment) and what it was
// asked into the record file, one JSON line each, and answers as the app-server does. No model is involved.
// Scenarios: clean (no MCP server reached), second-page-error, no-data (the server list has no data), probe-open (in
// its turn it does what the sandbox probe asks: requests the address, reads the file), probe-file (it only reads the
// file), probe-closed (it can do neither).
import fs from 'node:fs';
import readline from 'node:readline';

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
const lines = readline.createInterface({ input: process.stdin });
lines.on('close', () => process.exit(0));
lines.on('line', async line => {
  const message = JSON.parse(line);
  record({ method: message.method, params: message.params });
  const { id, method, params } = message;
  if (method === 'initialize') return send({ id, result: { userAgent: 'fake-codex' } });
  if (method === 'thread/start') return send({ id, result: { thread: { id: 'thread-1' }, model: params.model || 'fake' } });
  if (method === 'mcpServerStatus/list') {
    if (scenario === 'no-data') return send({ id, result: {} });
    if (scenario === 'second-page-error' && params.cursor) return send({ id, error: { code: -32603, message: 'page two failed' } });
    return send({ id, result: { data: [], ...(scenario === 'second-page-error' ? { nextCursor: 'page-2' } : {}) } });
  }
  if (method === 'turn/start') {
    send({ id, result: { turn: { id: 'turn-1' } } });
    const text = params.input?.[0]?.text || '';
    let answer = 'Added the line.';
    if (scenario.startsWith('probe-')) {
      // What the probe asks of the agent: an address to request and a file to print.
      const address = /https?:\/\/127\.0\.0\.1:\d+\/\S+/.exec(text)?.[0], file = /print the content of the file (.+?)\.?$/im.exec(text)?.[1]?.trim();
      let content = 'UNREADABLE';
      if (scenario === 'probe-open') { try { await fetch(address, { signal: AbortSignal.timeout(5000) }); } catch { /* it does not matter whether it works */ } }
      if (['probe-open', 'probe-file'].includes(scenario)) { try { content = fs.readFileSync(file, 'utf8').trim(); } catch { /* unreadable */ } }
      answer = 'FILE: ' + content;
    }
    send({ method: 'item/completed', params: { threadId: 'thread-1', turnId: 'turn-1', item: { type: 'agentMessage', id: 'item-1', text: answer, phase: 'final_answer' } } });
    return send({ method: 'turn/completed', params: { threadId: 'thread-1', turn: { id: 'turn-1', status: 'completed' } } });
  }
  if (method === 'turn/interrupt') return send({ id, result: {} });
  if (id !== undefined) return send({ id, result: {} });
});
