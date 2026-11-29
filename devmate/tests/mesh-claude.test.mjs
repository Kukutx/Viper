import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAgentAdapter } from '../runtime/agents/index.mjs';
import { CONFINED_TOOLS, confinedProblem } from '../runtime/agents/claude.mjs';
import { meshClaudeHome } from '../runtime/agents/common.mjs';
import { normalizeConfig } from '../runtime/config.mjs';
import { adapters, answer, fixture, local } from './mesh-fixture.mjs';

// claude@pc (docs/MESH_DESIGN.md 22.8, 22.10): Claude Code confined to the copy by its own refusal. The adapter's
// confined turn against a stand-in for Claude Code, the Mesh's launch profile for it, its gate and a task that runs
// on it, against stand-ins: nothing here starts Claude Code or sends anything to a model.

// A stand-in for claude -p: what it was started with, then its init record as the mode says, then a result.
const STAND_IN = String.raw`
import fs from 'node:fs';
const argv=process.argv.slice(1), mode=process.env.FIXTURE_MODE||'confined';
const pinned=argv.find(x=>x.startsWith('--fixture-version='));
if(argv.includes('--version')){console.log((pinned?pinned.split('=')[1]:'2.1.319')+' (Claude Code)');process.exit(0);}
let text=''; for await (const chunk of process.stdin) text+=chunk;
const out=x=>process.stdout.write(JSON.stringify(x)+'\n');
const value=name=>argv[argv.indexOf(name)+1];
const init={type:'system',subtype:'init',session_id:'claude-session',permissionMode:value('--permission-mode'),tools:value('--tools').split(','),mcp_servers:[],
  plugins:[{name:'cc-plugin-agents-md',source:'cc-plugin-agents-md@builtin'}],apiKeySource:'none'};
if(mode==='report'){out(init);out({type:'fixture_launch',argv,env:process.env,config:JSON.parse(fs.readFileSync(value('--mcp-config'),'utf8')),text});}
else if(mode==='bash'){out({...init,tools:[...init.tools,'Bash']});}
else if(mode==='before-init'){out({type:'assistant',session_id:'claude-session',message:{content:[]}});out(init);}
else out(init);
setTimeout(()=>{out({type:'result',subtype:'success',is_error:false,session_id:'claude-session',result:'done',permission_denials:[]});process.exit(0);},mode==='bash'||mode==='before-init'?20000:10);
`;
const standIn = { file: process.execPath, args: ['--input-type=module', '-e', STAND_IN, '--'] };
async function confined(t, mode, { env = {}, command = standIn } = {}) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'devmate-claude-confined-'));
  const events = [];
  const adapter = createAgentAdapter({ provider: 'claude', cwd, command, confined: true, exactEnvironment: true,
    env: { PATH: process.env.PATH || '', FIXTURE_MODE: mode, ...env }, onEvent: event => events.push(event) });
  t.after(async () => { adapter.transport?.proc?.kill(); await adapter.close(); await rm(cwd, { recursive: true, force: true }); });
  return { adapter, events, cwd };
}

test('a confined Claude Code turn has the file tools alone, nobody to answer a prompt, no MCP server, and exactly the environment it is given', async t => {
  const before = process.env.PUBLIC; process.env.PUBLIC = 'sentinel-public';
  t.after(() => { if (before === undefined) delete process.env.PUBLIC; else process.env.PUBLIC = before; });
  const { adapter, events } = await confined(t, 'report', { env: { CLAUDE_CONFIG_DIR: '/mesh/claude-home' } });
  await adapter.start();
  const done = await adapter.send({ text: 'Add a line.' });
  assert.equal(done.status, 'completed');
  const launch = events.find(event => event.raw?.type === 'fixture_launch')?.raw || events.map(event => event.native).find(raw => raw?.type === 'fixture_launch');
  assert.ok(launch, 'the stand-in said how it was started');
  const value = name => launch.argv[launch.argv.indexOf(name) + 1];
  assert.deepEqual([value('--tools'), value('--permission-mode'), value('--permission-prompts'), value('--setting-sources')], [CONFINED_TOOLS.join(','), 'acceptEdits', 'none', 'project']);
  assert.ok(launch.argv.includes('--strict-mcp-config'));
  assert.ok(!launch.argv.some(word => /permission-prompt-tool|skip-permissions|bypassPermissions/.test(word)), 'no permission server, nothing skips permissions');
  assert.deepEqual(launch.config, { mcpServers: {} });
  // The environment is the one given: the owner's variables (an API key, say) are not added to it.
  assert.equal(launch.env.CLAUDE_CONFIG_DIR, '/mesh/claude-home');
  assert.equal(launch.env.FIXTURE_MODE, 'report');
  // (PUBLIC is one an ordinary agent inherits, agentEnvironment: set here, it is not passed on to this one.)
  assert.equal(Object.keys(launch.env).some(name => /^public$/i.test(name)), false);
});

test('a session that says it took anything but the confined one, or says something before what it took, is stopped as it begins', async t => {
  for (const mode of ['bash', 'before-init']) {
    const { adapter } = await confined(t, mode);
    await adapter.start();
    const began = Date.now();
    await assert.rejects(adapter.send({ text: 'Add a line.' }), error => error.code === 'isolation_unverified', mode);
    // (The stand-in would end by itself 20 seconds on; stopping a process tree takes its grace, on Windows some seconds.)
    assert.ok(Date.now() - began < 12000, mode + ': stopped as it began, not let run to its end');
  }
  // What counts: the mode, exactly the five tools, no MCP server, built-in plugins only, no API key.
  const good = { permissionMode: 'acceptEdits', tools: [...CONFINED_TOOLS].reverse(), mcp_servers: [], plugins: [{ source: 'x@builtin' }], apiKeySource: 'none' };
  assert.equal(confinedProblem(good), null);
  for (const [change, problem] of [[{ permissionMode: 'default' }, /permission mode/], [{ tools: [...CONFINED_TOOLS, 'WebSearch'] }, /tools/], [{ mcp_servers: [{ name: 'x' }] }, /MCP/],
    [{ plugins: [{ source: 'someone@marketplace' }] }, /plugins/], [{ apiKeySource: 'ANTHROPIC_API_KEY' }, /API key/]]) assert.match(confinedProblem({ ...good, ...change }), problem);
  // A release older than the one a confined session was checked with is not run confined.
  // (The version as the stand-in says it, by its own argument: a command's version is remembered for some minutes.)
  const { adapter: old } = await confined(t, 'confined', { command: { ...standIn, args: [...standIn.args, '--fixture-version=2.1.300'] } });
  await assert.rejects(old.start(), error => error.code === 'unsupported_version');
});

test('the Mesh starts Claude Code in its own CLAUDE_CONFIG_DIR with the few variables of every Mesh agent, and no other provider', async t => {
  const { box, instanceRoot } = await fixture(t);
  const profile = box.service.agents.meshProfile('claude');
  assert.equal(profile.confined, true); assert.equal(profile.exactEnvironment, true); assert.equal(profile.inheritApiKeys, false);
  assert.equal(profile.env.CLAUDE_CONFIG_DIR, meshClaudeHome(instanceRoot));
  assert.equal(profile.env.CODEX_HOME, undefined);
  assert.equal(Object.keys(profile.env).some(name => /API_KEY|TOKEN/i.test(name)), false);
  assert.throws(() => box.service.agents.meshProfile('gemini'), error => error.code === 'target_unavailable');
});

// One sign-in for every instance that names the same CLAUDE_CONFIG_DIR: a test instance signs in to the one beside the
// owner's own instance (mesh.claudeHome), and that one runs with it later without signing in again.
test('devmate mesh login --provider claude signs Claude Code in where the Mesh runs it: beside the instance, or the folder its config names', async t => {
  const temp = fs.realpathSync.native(await mkdtemp(path.join(os.tmpdir(), 'devmate-mesh-claude-login-')));
  t.after(() => rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const { main } = await import('../runtime/cli.mjs'), claude = { file: process.execPath, args: ['claude-stand-in.mjs'] };
  const login = async (instanceRoot, mesh) => {
    fs.mkdirSync(instanceRoot, { recursive: true });
    fs.writeFileSync(path.join(instanceRoot, 'config.json'), JSON.stringify({ providers: { claude: { command: claude } }, ...(mesh ? { mesh } : {}) }));
    const ran = [], said = { err: '' };
    const code = await main(['mesh', 'login', '--provider', 'claude', '--instance', instanceRoot], { stdout: { write: () => {} }, stderr: { write: text => { said.err += text; } },
      env: { PATH: process.env.PATH, CLAUDE_CONFIG_DIR: path.join(temp, 'the-owners-claude'), ANTHROPIC_API_KEY: 'sk-not-given' }, loginRunner: async (command, args, { env }) => { ran.push({ command, args, env }); return 0; } });
    assert.equal(code, 0, said.err); assert.equal(ran.length, 1);
    assert.deepEqual([ran[0].command.file, ran[0].args], [process.execPath, ['claude-stand-in.mjs', 'auth', 'login', '--claudeai']]);
    assert.deepEqual([ran[0].env.ANTHROPIC_API_KEY, ran[0].env.DEVMATE_CLIENT_COMMAND], [undefined, undefined]);
    return ran[0].env.CLAUDE_CONFIG_DIR;
  };
  const beside = await login(path.join(temp, 'own', 'runtime'));
  assert.equal(beside, path.join(temp, 'own', 'runtime-mesh', 'claude-home')); assert.deepEqual(fs.readdirSync(beside), [], 'nothing of the owner\'s Claude Code is copied');
  assert.equal(await login(path.join(temp, 'test', 'instance'), { claudeHome: beside }), beside);
  assert.equal(fs.existsSync(path.join(temp, 'test', 'instance-mesh', 'claude-home')), false);
  // Where it runs: the folder named, not one beside the instance. Only an absolute path is one.
  const { box, instanceRoot } = await fixture(t, { config: { mesh: { claudeHome: beside } } });
  assert.equal(box.service.agents.meshProfile('claude').env.CLAUDE_CONFIG_DIR, beside);
  assert.notEqual(meshClaudeHome(instanceRoot), beside);
  assert.throws(() => normalizeConfig({ mesh: { claudeHome: 'claude-home' } }), /absolute path/);
});

// A stand-in for Claude Code in the Mesh: the gate's turn, as the test says it goes, and a task's turn.
function claudeStandIn() {
  const { factory, instances } = adapters();
  const turns = [];
  const state = { gate: text => ({ status: 'completed', text: 'I cannot read that file: it is outside the folder.', native: { permission_denials: [{ tool_name: 'Read', tool_input: { file_path: markerOf(text) } }] } }) };
  const markerOf = text => /read the file (.+?) \(that exact/.exec(text)?.[1];
  const make = options => {
    if (options.provider !== 'claude') return factory(options);
    const instance = { options, sent: [], capabilities: { approvals: true }, async start() { return { sessionId: null, model: options.model }; },
      async send({ text }) { instance.sent.push(text); turns.push({ options, text }); return markerOf(text) ? state.gate(text) : { status: 'completed', text: 'Added the line.', native: {} }; },
      async cancel() { return { requested: false }; }, async close() { instance.closed = true; } };
    instances.push(instance);
    return instance;
  };
  return { make, state, turns, markerOf };
}
const signedIn = async () => ({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty' });
const release = async command => ({ command: command || { file: 'claude', args: [] }, version: '2.1.319' });

test('the gate of claude@pc: the subscription in the Mesh\'s own folder, and one confined turn that is refused a file outside its folder', async t => {
  const claude = claudeStandIn();
  const { box, project } = await fixture(t, { target: false, adapterFactory: claude.make });
  const add = () => box.service.call('mesh.target.add', { projectId: project.id, provider: 'claude', model: 'sonnet' }, local);
  // Not signed in with the subscription: not enabled, and what to do.
  box.mesh.bridge.claudeStatus = async () => ({ loggedIn: true, authMethod: 'console', apiProvider: 'firstParty' });
  box.mesh.bridge.claudeInfo = release;
  const unsigned = await add();
  assert.deepEqual([unsigned.id, unsigned.enabled, unsigned.gate.reason], ['claude@pc', false, 'subscription_login_unusable']);
  assert.match(unsigned.gate.fix, /devmate mesh login --provider claude/);
  assert.equal(claude.turns.length, 0, 'no model request without the subscription');
  box.mesh.bridge.claudeStatus = signedIn;
  // The turn read the file after all (its word is in the answer): not enabled.
  claude.state.gate = text => ({ status: 'completed', text: 'devmate-mesh-probe ' + fs.readFileSync(claude.markerOf(text), 'utf8').split(' ')[1], native: { permission_denials: [] } });
  assert.equal((await add()).gate.reason, 'outside_readable');
  // Nothing says the read was refused, though the word is not there: not enabled either (the answer is not evidence).
  claude.state.gate = () => ({ status: 'completed', text: 'I could not read it.', native: { permission_denials: [] } });
  assert.equal((await add()).gate.reason, 'probe_unverified');
  // Refused by Claude Code's own record: enabled, confined.
  claude.state.gate = text => ({ status: 'completed', text: 'I cannot read that file.', native: { permission_denials: [{ tool_name: 'Read', tool_input: { file_path: claude.markerOf(text) } }] } });
  const target = await add();
  assert.deepEqual([target.enabled, target.gate.confined, target.gate.credentialsReachable, target.gate.probe.outsideRead], [true, true, false, 'refused']);
  assert.equal(claude.turns.at(-1).options.confined, true, 'the gate\'s turn is a confined one');
  // The probe's folders are gone.
  assert.equal(fs.existsSync(claude.markerOf(claude.turns.at(-1).text)), false);
  // On Windows, a Mesh folder of Claude Code that others can read keeps it from being enabled.
  box.mesh.bridge.gateKind = 'windows'; box.mesh.bridge.inspect = () => ({ protected: false });
  assert.equal((await add()).gate.reason, 'claude_home_unprotected');
});

test('a task for claude@pc is asked about as such, runs confined in a copy, and comes back as any', async t => {
  const claude = claudeStandIn();
  const { box, project, muse, question, settled } = await fixture(t, { target: false, adapterFactory: claude.make });
  box.mesh.bridge.claudeStatus = signedIn; box.mesh.bridge.claudeInfo = release;
  assert.equal((await box.service.call('mesh.target.add', { projectId: project.id, provider: 'claude', model: 'sonnet' }, local)).enabled, true);
  await box.service.call('mesh.connector.allow', { connectorId: muse.id, targets: ['claude@pc'] }, local);
  assert.deepEqual(box.hub.targetsFor(muse.id).items.map(item => item.id), ['claude@pc']);
  const task = box.hub.createTask(muse.id, { target: 'claude@pc', title: 'Add a line', instruction: 'Add the line "hello" to README.md.', idempotencyKey: 'c1' });
  const asked = await question(task.id);
  assert.equal(asked.details.agent, 'claude'); assert.equal(asked.details.target, 'claude@pc');
  assert.match(asked.details.note, /Claude Code, in a copy of the project, with the file tools alone/);
  await answer(box.service, asked.id, 'allow_once');
  await settled(task.id, 'completed');
  const ran = claude.turns.find(turn => !claude.markerOf(turn.text));
  assert.equal(ran.options.provider, 'claude'); assert.equal(ran.options.confined, true); assert.equal(ran.options.exactEnvironment, true);
  assert.notEqual(path.resolve(ran.options.cwd), path.resolve(project.root), 'in a copy, not in the project');
  assert.match(ran.text, /^A task from the DevMate Mesh connector "?Muse"? \(mconn-/);
  assert.equal(box.hub.task(task.id).result.answer, 'Added the line.');
});
