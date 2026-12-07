#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { CLIENT_COMMAND_ENV, createRuntimeClient, instanceDirectory } from './client.mjs';
import { restartPlan, runtimeLogTail, runtimeStatus, settledStatus, startRuntime, stopRuntime } from './launcher.mjs';
import { inspectTunnelClient, TUNNEL_CLIENT_SETUP } from './connection.mjs';
import { findCloudflared, findOnPath, installHint, recallTools, resolveTool, startable } from './platform/tools.mjs';
import { isProgram } from './platform/entry.mjs';
import { VERSION, newerVersion } from './version.mjs';
import { ensureInstanceDirectory } from './platform/instance-acl.mjs';

export const CLI_HELP = `DevMate ${VERSION} — gives AI clients real access to the projects on this computer.
Works on its own: no editor is required.

First use
  devmate setup                     everything in one go, asking as it goes: checks Git, ripgrep (and on Windows
                                    PowerShell 7) and installs what is missing where you say yes; starts the runtime;
                                    shares the folder you are in; sets up how ChatGPT and Claude.ai reach it (a quick
                                    tunnel unless you choose another way), checks it end to end and puts the address
                                    into the clipboard; on your word registers Chrome and Edge, and adds DevMate to
                                    Claude Code, Codex and Claude Desktop where they are installed. Run again, it does
                                    only what is missing
  devmate setup --yes [--project <folder>] [--read-only] [--connection quick | relay | openai-tunnel | cloudflare | https | ssh | local]
                [--relay <user@host> [--domain <name>] [--ssh-port <n>] [--identity <key file>]] [--tunnel-id <tunnel_…>]
                [--url <address>] [--host <server>] [--user <name>] [--executable <program>] [--auth none | oauth]
                [--install] [--chrome] [--clients detected | none | claude-code,codex,claude-desktop] [--wait <seconds>]
                                    the same without questions, for a script: what is not given is left as it is,
                                    nothing is installed without --install, and no browser or client is registered
                                    unless named
  devmate update [--check]          the newest command line from GitHub's releases, its hash checked against the
                                    release's SHA256SUMS (and GitHub's build attestation, where gh is signed in),
                                    installed where npm installed this one; the runtime is started again with it

Runtime
  devmate start [--port <port>]     start the background runtime, or join the one already running
  devmate stop                      stop it
  devmate restart                   stop and start, applying saved settings
  devmate status                    whether it runs, its ports and process
  devmate serve [--port <port>]     run in the foreground until Ctrl+C
  devmate doctor                    check everything DevMate needs and say what to fix, the version of every way
                                    into DevMate on this computer among it (and, in a terminal, whether a newer
                                    DevMate is out)
  devmate doctor --report           the same with usage and the last log lines, private paths, addresses
                                    and credentials taken out: for a bug report
  devmate logs [--lines <n>]        newest runtime log lines

Browser
  devmate chrome install            let the DevMate extension in Chrome and Edge reach this runtime: bookmarks,
                                    tabs, history, downloads and the page in front become available to your
                                    client, and the extension can start DevMate with the browser
  devmate chrome                    whether a browser is registered and connected
  devmate chrome uninstall          take the registration away again

Projects
  devmate project add [<directory>] [--name <name>] [--read-only]
  devmate project list
  devmate project remove <id | directory | name>
  devmate access [guarded | full]   what a connected client may decide: guarded (default) keeps sharing,
                                    credential files and agent approvals with you at this computer;
                                    full hands them to your client and approves agents automatically
  devmate delegation [ask | allow | off]
                                    whether a connected client may hand tasks to Codex, Claude Code and the
                                    other agents here, which run on your account with them: ask (default) has
                                    you allow each task at this computer, in either access profile, and starts
                                    no process for a task before that (a copy of the project a client asked
                                    for is made before, and removed when you say no); allow runs them without
                                    asking, those that wait included; off refuses them and ends what waits
  devmate copies [--older-than <days>]
                                    the copies of projects that agents worked in and that are still there (each
                                    stays until it is applied or discarded): project, when last used, size,
                                    files with work not applied yet, and how many commits its branch holds that
                                    the project has nowhere else
  devmate copies discard --older-than <days>
                                    show those not used for that many days, and throw them away once you say
                                    yes here (one with changes neither committed nor applied stays, and so does
                                    a branch with commits of its own). In your own terminal only

Connecting an AI client
  devmate mcp-url                   the address to enter in ChatGPT, Claude or another MCP client
  devmate mcp --client <id>         serve MCP on standard input and output, for clients that start their servers
                                    as a program, with the credential DevMate gave the client (devmate client add
                                    writes the command); starts the runtime when needed
  devmate client add claude-code | codex | claude-desktop
                                    make DevMate one of that client's MCP servers on this computer, in its own
                                    settings, with a credential of its own; it keeps working after DevMate is updated
  devmate client add <name> [--http]
                                    a credential for another client and the command to enter in it (--http: the
                                    local address and the header, which that client then keeps in its settings)
  devmate client remove <client>    take it out again, its credential with it
  devmate client list               the clients' credentials: where each is registered, when it was last used
  devmate client revoke <name | id> end a client's credential at once
  devmate client                    which clients DevMate is added to
  devmate connect local
  devmate connect quick [--new-address]
                                    a Cloudflare quick tunnel: no account, no domain, nothing to set up;
                                    the address stays across restarts of DevMate and changes after
                                    devmate stop, a restart of the computer, or --new-address and
                                    then devmate restart
  devmate connect cloudflare --url https://<host>/mcp --executable <cloudflared> [--auth oauth] [--new-address]
  devmate connect openai-tunnel --tunnel-id <tunnel_…> [--organization <org-…>]
                                    OpenAI's own tunnel, for ChatGPT: outbound only, no public address, an id
                                    that stays. DevMate speaks it itself; --executable <tunnel-client> uses
                                    OpenAI's program instead. --organization names the tunnel's organization,
                                    for a key OpenAI wants it named with (the doctor says when)
  devmate connect https --url https://<host>/mcp [--auth oauth] [--new-address]
  devmate connect ssh --url https://<host>/mcp --host <server> --user <name> --executable <ssh>
                                    [--ssh-port <n>] [--identity <key file>] [--new-address]
                                    without --auth oauth the address is <url>/<key>, with a key kept by this
                                    DevMate (devmate mcp-url shows it); devmate connect <kind> --new-address
                                    alone makes a new key, applied by devmate restart
  devmate connect quick | cloudflare | https | ssh … --openai-tunnel <tunnel_…> [--organization <org-…>]
                                    OpenAI's tunnel beside that connection, both at once: ChatGPT of the account
                                    the tunnel belongs to comes through the tunnel, every other client through
                                    the address. Without the option the connection is set up alone
  devmate connect beside --openai-tunnel <tunnel_…> | none [--organization <org-…>]
                                    the same for the connection there is, a relay included, which stays as it
                                    is and is not named again: puts the tunnel beside it, or with none takes
                                    it away. The tunnel that is there, named again, keeps its organization
  devmate relay setup <user@host> [--domain <name>] [--ssh-port <n>] [--identity <key file>] [--any-address]
                                    make a public Linux server of yours the way in: an address that stays,
                                    with nothing of a third party in between. Installs Caddy there over SSH
                                    (key login, root or sudo), forwards one unguessable path to this computer,
                                    and answers only ChatGPT, Claude and this computer unless --any-address
  devmate relay remove <user@host>  take the relay off that server again
  devmate secret set <NAME>         store a connection credential, read from standard input
  devmate secret list | remove <NAME>
  devmate login-code                one-time sign-in code for a client (OAuth mode)
  devmate ui [--open]               one-time link to the workbench in your browser

DevMate Mesh (docs/MESH.md): other agents send tasks here through a port of its own, and each runs only once
you allow it at this computer
  devmate mesh setup [--sandbox <folder>] [--codex-model <m>] [--claude-model <m>] [--connector <name>] [--auto-limit <n>]
                                    all of it in one go, in your terminal: the sandbox repository, both targets
                                    (each signed in once), a connector's credential, your phone (a QR code), and
                                    last whether claude@pc may run some sandbox tasks a day without asking you
  devmate mesh status               whether it is set up, its port, connectors, target, budget, what may still run
  devmate mesh login                sign the Mesh's Codex in with your subscription, in a CODEX_HOME of its own
                                    (beside the instance; nothing of your own Codex is in a Mesh session)
  devmate mesh login --provider claude
                                    the same for Claude Code, in a CLAUDE_CONFIG_DIR of its own
  devmate mesh connector add <name> issue a connector's credential (dmm_…), shown this once
  devmate mesh connector revoke <id> what it sent and has not ended ends with it
  devmate mesh connector allow <id> <target>…
                                    the targets it may send tasks to (codex@pc, claude@pc, agy@pc)
  devmate mesh target add --project <id | directory | name> --model <model> [--description <text>]
                                    Codex in copies of a project set aside for it; checks Codex's subscription
                                    login and its sandbox (one model request: may it reach DevMate's port?)
  devmate mesh target add --provider claude --project <…> --model <model>
                                    Claude Code with the file tools alone, confined to the copy by its own
                                    refusal; checks its subscription login and that (one model request)
  devmate mesh policy set <target> --file <rules.json>
                                    rules that allow a target's tasks without asking you: which connectors,
                                    how many a day (claude@pc only: its gate shows it cannot reach outside its copy)
  devmate mesh policy show [<target>]
  devmate mesh phone pair [--name <name>]
                                    a one-time link that pairs your phone with the Mesh approval page
  devmate mesh phone confirm        type the code the phone shows: from then on it can allow or refuse tasks
  devmate mesh phone list | revoke <id>
  devmate mesh approve <task> | reject <task> [--reason <text>]
  devmate mesh pause [<target>] | resume [<target>]
  devmate mesh resolve <task> completed | failed | retry [--note <text>]
                                    settle a task whose outcome is unknown
  devmate mesh stopped <task>       you checked that its agent no longer runs: frees the place it holds
  devmate mesh tasks [--state <state>] | log [--lines <n>]
  devmate mesh send <connector> --kind note | task --subject <text> (--body <text> | --body-file <file>) [--reply-to <id>]
                                    a message to a connector (a task is something for it to do); nothing that
                                    holds a credential, a path or a name of this computer is sent
  devmate mesh inbox [--after <seq>] | ack <seq>
                                    what connectors wrote to this computer, for you to read at a terminal

Everything the runtime can do
  devmate operations                list every operation
  devmate help <operation>          one operation with its exact input schema
  devmate <operation> [--json <object> | --file <input.json> | --stdin]
  devmate call <operation> [--json <object> | --file <input.json> | --stdin]
  devmate snapshot
  devmate events                    follow the event stream

Options: --instance <directory> selects another runtime instance, --timeout <ms>.
`;

const VALUE_OPTIONS = new Set(['instance', 'port', 'timeout', 'json', 'file', 'executable', 'name', 'url', 'tunnel-id', 'openai-tunnel', 'organization', 'auth', 'lines',
  'host', 'user', 'domain', 'ssh-port', 'identity', 'project', 'model', 'description', 'reason', 'note', 'state', 'client', 'connection', 'relay', 'clients', 'wait',
  'kind', 'subject', 'body', 'body-file', 'reply-to', 'after', 'provider', 'sandbox', 'codex-model', 'claude-model', 'connector', 'auto-limit', 'older-than']);
const FLAG_OPTIONS = new Set(['stdin', 'help', 'open', 'read-only', 'version', 'report', 'any-address', 'new-address', 'http', 'yes', 'install', 'chrome', 'check']);
// devmate copies: how long the copies are looked at (the most copies.list takes), how many are thrown away a call, and
// how long one call is waited for before it is joined again. (Node's fetch gives up on an answer after five minutes
// whatever the call's own time is: each wait stays well under that.)
const COPIES_LOOK_MS = 120000, COPIES_AT_ONCE = 10, COPIES_WAIT_MS = 240000;
// Where no answer came, though the runtime may still be at the call: the wait ran out, or the connection gave up.
const unanswered = error => error?.code === 'RUNTIME_TIMEOUT' || (error?.name === 'TypeError' && /fetch failed/i.test(error.message || ''));

export function parseCli(argv) {
  const positional = [];
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const word = argv[index];
    if (!word.startsWith('--')) { positional.push(word); continue; }
    const name = word.slice(2);
    if (FLAG_OPTIONS.has(name)) { options[name] = true; continue; }
    if (!VALUE_OPTIONS.has(name)) throw new Error(`Unknown option: ${word}`);
    if (Object.hasOwn(options, name)) throw new Error(`Duplicate option: ${word}`);
    const value = argv[++index];
    if (value === undefined || value.startsWith('--')) throw new Error(`Missing value: ${word}`);
    options[name] = value;
  }
  const inputCount = ['json', 'file', 'stdin'].filter(name => Object.hasOwn(options, name)).length;
  if (inputCount > 1) throw new Error('Choose one input source: --json, --file, or --stdin');
  return { command: options.help ? 'help' : options.version ? 'version' : (positional.shift() || 'help'), positional, options };
}

async function readAll(stream, limit, label) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > limit) throw new Error(label + ' must be at most ' + Math.round(limit / 1048576) + ' MiB');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function readCliInput(options, inputStream = process.stdin, platform = process.platform) {
  // A file write may carry 4 MB of text; the limit leaves room for its JSON escaping.
  const limit = 8 * 1024 * 1024;
  let raw = options.json;
  if (options.file) {
    const stat = fs.statSync(options.file);
    if (!stat.isFile() || stat.size > limit) throw new Error('Input file must be at most 8 MiB');
    raw = fs.readFileSync(options.file, 'utf8');
  }
  if (options.stdin) raw = await readAll(inputStream, limit, 'Standard input');
  if (raw === undefined) return {};
  if (Buffer.byteLength(raw, 'utf8') > limit) throw new Error('JSON input must be at most 8 MiB');
  let value;
  // PowerShell writes a byte order mark into piped and redirected text.
  try { value = JSON.parse(raw.replace(/^\ufeff/, '')); }
  catch {
    // Windows PowerShell 5.1 and cmd hand a program its argument without the double quotes that were inside it, so
    // JSON written after --json arrives as {name:value}. What PowerShell 5.1 pipes to a program it writes as ASCII.
    // Which shell it was typed in is not known here (PowerShell 7 and Git Bash keep the quotes), and the JSON may
    // simply be wrong: said as what may be the matter, with the way that works in any of them.
    throw new Error('Input must contain valid JSON' + (platform === 'win32' && options.json !== undefined && !options.file && !options.stdin
      ? '. If the JSON itself is right and this was typed in Windows PowerShell 5.1 or cmd: they take the double quotes out of what follows --json. Write the input into a file and pass --file <input.json>. (--stdin works for plain ASCII; PowerShell 5.1 turns other letters it pipes into question marks.)' : ''));
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Input must be a JSON object');
  return value;
}

export function publicOutput(value) {
  if (Array.isArray(value)) return value.map(publicOutput);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    /^(?:ownerToken|authorization|password|secret|apiKey|runtimeKey|accessToken|refreshToken)$/i.test(key)
      ? '[redacted]' : publicOutput(item)
  ]));
}

// A credential is typed or piped, never passed as an argument: arguments end up in shell history and process lists.
async function readSecret(stdin, stderr, name, prompt = 'Value for ' + name + ' (input is hidden): ') {
  if (!stdin.isTTY) return (await readAll(stdin, 65536, 'A credential')).replace(/^\ufeff/, '').trim();
  stderr.write(prompt);
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error, result) => {
      stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stderr.write('\n');
      error ? reject(error) : resolve(result);
    };
    const onData = chunk => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\r' || character === '\n') return finish(null, value.trim());
        if (character === '\u0003') return finish(new Error('Cancelled'));
        if (character === '\u007f' || character === '\b') value = value.slice(0, -1);
        else value += character;
      }
    };
    stdin.setRawMode(true); stdin.resume(); stdin.on('data', onData);
  });
}

function openInBrowser(url, spawnImpl = spawn) {
  const [file, args] = process.platform === 'win32'
    ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['/usr/bin/open', [url]] : [findOnPath('xdg-open') || 'xdg-open', [url]];
  const child = spawnImpl(file, args, { detached: true, stdio: 'ignore', windowsHide: true, shell: false });
  child.once('error', () => {});
  child.unref();
}

// The runtime keeps serving the program it was started from. After an update this command is newer than what runs,
// until the runtime is started again. Said wherever the difference would otherwise show as something else: a start
// that "attached", a doctor that finds everything in place, a new command the runtime has never heard of.
function olderRuntime(current) {
  const running = current?.running ? current.record?.version : null;
  // (Or the folder it was started from was removed by an update while it ran: what it starts from there fails.)
  if (running && current.health?.filesGone) return { detail: 'The folder the running DevMate was started from is not there any more: an update removed it. It still answers, but tasks for coding agents and the browser\'s connection fail.', fix: 'Start it again: devmate restart' };
  return running && newerVersion(VERSION, running)
    ? { detail: 'DevMate ' + running + ' is still running, older than this command (' + VERSION + ').', fix: 'Run the new one: devmate restart' } : null;
}

// What can be checked while no runtime is running, so the first thing a new user sees is the way forward.
async function offlineDoctor(instanceRoot) {
  const checks = [];
  const check = (id, status, detail, fix) => checks.push({ id, status, detail, ...(fix ? { fix } : {}) });
  const major = Number(process.versions.node.split('.')[0]);
  check('node', major >= 24 ? 'ok' : 'fail', 'Node.js ' + process.versions.node, major >= 24 ? null : 'Install Node.js 24 or newer.');
  recallTools(instanceRoot);
  for (const [tool, purpose] of [['rg', 'file find and search'], ['git', 'the Git tools']]) {
    let found = null, problem = null;
    try { found = resolveTool(tool); } catch (error) { if (error.code === 'tool_outdated') problem = error.message; }
    if (problem) check(tool, 'fail', problem, purpose[0].toUpperCase() + purpose.slice(1) + ' do not work until it is updated.');
    else check(tool, found ? 'ok' : 'fail', found ? found + (findOnPath(tool) ? '' : ' (the copy that ships with your editor)') : tool + ' is not on PATH; it is required for ' + purpose, found ? null : installHint(tool));
  }
  try {
    const { readConfig } = await import('./config.mjs');
    const { keyless, publicMcpAddress } = await import('./public-address.mjs');
    const config = readConfig(instanceRoot), url = publicMcpAddress(config, instanceRoot, { makeKey: false });
    // What the doctor prints gets pasted into bug reports. An address without sign-in ends in its key.
    check('settings', 'ok', 'connection: ' + config.connection.kind + (config.openaiTunnel ? ' with OpenAI\'s tunnel beside it' : '') + ', auth: ' + config.auth.mode + (url ? ', public URL: ' + keyless(url) : ''));
    if (config.connection.executable) check('connection.executable', startable(config.connection.executable) ? 'ok' : 'fail',
      config.connection.executable, 'Install the connector and set its absolute path with devmate connect.');
  } catch (error) { check('settings', 'fail', 'config.json is not valid: ' + error.message, 'Fix or delete ' + path.join(instanceRoot, 'config.json') + '.'); }
  // The ways into DevMate installed here, and their versions.
  try { const { entriesCheck, findEntries } = await import('./platform/entries.mjs'), versions = entriesCheck(await findEntries({ instanceRoot })); check('entries', versions.status, versions.detail, versions.fix); } catch { /* nothing could be looked at */ }
  check('runtime', 'warn', 'The runtime is not running, so projects, the connection and agents were not checked.', 'Start it with: devmate start');
  return { version: VERSION, status: checks.some(item => item.status === 'fail') ? 'fail' : 'warn', checks };
}

async function configureConnection(kind, options, instanceRoot) {
  const { readConfig, saveConfig, publicMcpUrl } = await import('./config.mjs');
  const { forgetRouteKey, keyedRoute, usesRouteKey } = await import('./public-address.mjs');
  // A new key for the address there is, and nothing else: an address without sign-in (https, a Cloudflare tunnel on a
  // domain, ssh to /mcp) or the local address OpenAI's tunnel-client is given ends in the key of route.key.
  const KINDS = { https: 'external-https', cloudflare: 'cloudflare', ssh: 'ssh', 'openai-tunnel': 'openai-tunnel' };
  const OTHERS = ['executable', 'openai-tunnel', 'organization', 'auth', 'url', 'host', 'user', 'tunnel-id', 'ssh-port', 'identity', 'domain', 'any-address'];
  if (options['new-address'] && KINDS[kind] && OTHERS.every(name => options[name] === undefined)) {
    const current = readConfig(instanceRoot);
    if (current.connection.kind !== KINDS[kind]) throw new Error('There is no ' + kind + ' address to renew: this DevMate connects by ' + current.connection.kind + ', and that stays as it is. To set up ' + kind + ': devmate connect ' + kind + ' with its options.');
    if (!usesRouteKey(current)) throw new Error(current.connection.relay ? 'The relay\'s address carries a key of its own: for a new one, devmate relay remove and then devmate relay setup (the client is then given the new address: devmate mcp-url).'
      : 'This address has no key to renew: it is protected by sign-in (auth oauth), and a client that signed in keeps working. A sign-in is ended on its own: devmate call auth.grant.list, then devmate call auth.grant.revoke.');
    forgetRouteKey(instanceRoot);
    return { renewed: true, next: ['Apply it: devmate restart (the address ends in another key; the old one leads nowhere)', kind === 'openai-tunnel' ? 'Nothing to give any client: the key was the tunnel-client\'s local address' : 'Then give your client the new address: devmate mcp-url'] };
  }
  // A new address for the quick tunnel there is, and nothing else: the connection stays as it is saved (the cloudflared
  // it names, OpenAI's tunnel beside it). Only its key goes, and with it the tunnel kept for that key.
  if (kind === 'quick' && options['new-address'] && readConfig(instanceRoot).connection.kind === 'cloudflare-quick' &&
    ['executable', 'openai-tunnel', 'organization', 'auth', 'url', 'host', 'user', 'tunnel-id', 'ssh-port', 'identity', 'domain', 'any-address'].every(name => options[name] === undefined)) {
    (await import('./cloudflare-connection.mjs')).forgetQuickTunnelKey(instanceRoot);
    return { renewed: true, next: ['Apply it: devmate restart (the quick tunnel starts anew: another host name and another key; the old address leads nowhere)', 'Then give your client the new address: devmate mcp-url'] };
  }
  // A new address is asked for the quick tunnel there is. Asked where there is none, it would have set one up in place
  // of the connection there is (an OpenAI tunnel, a tunnel on the owner's domain) and dropped its sign-in.
  if (kind === 'quick' && options['new-address'] && readConfig(instanceRoot).connection.kind !== 'cloudflare-quick')
    throw new Error('There is no quick tunnel address to renew: this DevMate connects by ' + readConfig(instanceRoot).connection.kind + ', and that stays as it is. To use a quick tunnel instead: devmate connect quick');
  const need = name => { if (!options[name]) throw new Error('connect ' + kind + ' needs --' + name); return options[name]; };
  const executable = () => path.resolve(need('executable'));
  // The quick tunnel needs nothing but cloudflared, which is looked for when it is not named.
  const cloudflared = () => {
    const found = options.executable ? executable() : findCloudflared();
    if (!found) throw new Error('cloudflared is not on this computer. Install it (Windows: winget install Cloudflare.cloudflared; macOS: brew install cloudflared; Linux: the cloudflared package), or name it with --executable');
    return found;
  };
  // beside: the connection there is stays as it is and is not named again (the address of a relay is nothing its owner
  // ever typed); only OpenAI's tunnel beside it is added, changed or taken away.
  const staying = kind === 'beside', stays = staying ? readConfig(instanceRoot) : null;
  // What names a connection and says nothing for this kind is not passed over in silence: a command that was accepted
  // would be taken to have done what it said. (Said first: before cloudflared is looked for, say.)
  const NAMING = ['url', 'host', 'user', 'executable', 'tunnel-id', 'ssh-port', 'identity', 'domain', 'any-address', 'new-address'];
  const TAKES = { local: [], quick: ['executable', 'new-address'], cloudflare: ['url', 'executable', 'new-address'], 'openai-tunnel': ['tunnel-id', 'executable', 'new-address'], https: ['url', 'new-address'], ssh: ['url', 'executable', 'host', 'user', 'ssh-port', 'identity', 'new-address'], beside: [] };
  const takes = TAKES[kind] || [], stray = NAMING.filter(name => options[name] !== undefined && !takes.includes(name));
  if (stray.length && !staying && kind in TAKES) throw new Error('connect ' + kind + ' does not take ' + stray.map(name => '--' + name).join(', ') + (takes.length ? ': of the options that name a connection it takes ' + takes.map(name => '--' + name).join(', ') : ': it takes no option that names a connection') +
    (stray.some(name => ['domain', 'any-address'].includes(name)) ? '. --domain and --any-address belong to a relay: devmate relay setup <user@host>' : '') + '.');
  const connection = staying ? stays.connection : kind === 'local' ? { kind: 'local' }
    : kind === 'quick' ? { kind: 'cloudflare-quick', executable: cloudflared() }
    : kind === 'cloudflare' ? { kind, publicUrl: need('url'), executable: executable() }
    : kind === 'openai-tunnel' ? { kind, tunnelId: need('tunnel-id'), ...(options.executable ? { executable: executable() } : {}), ...(options.organization ? { organizationId: options.organization } : {}) }
    : kind === 'https' ? { kind: 'external-https', url: need('url') }
    // The port and the key file of the login are part of an SSH connection: left out of what is saved, the connection
    // logged in on port 22 without the key, whatever the command had said.
    : kind === 'ssh' ? { kind, publicUrl: need('url'), executable: executable(), host: need('host'), user: need('user'),
      ...(options['ssh-port'] ? { sshPort: Number(options['ssh-port']) } : {}), ...(options.identity ? { identityFile: path.resolve(options.identity) } : {}) }
    : null;
  if (!connection) throw new Error('Choose one of: connect local, quick, cloudflare, openai-tunnel, https, ssh, beside');
  if (options.auth && !['none', 'oauth'].includes(options.auth)) throw new Error('--auth is none or oauth');
  // OpenAI's tunnel beside a connection that has an address. With no such connection the tunnel is the connection.
  const beside = options['openai-tunnel'] === 'none' ? null : options['openai-tunnel'];
  // The organization is said of a tunnel: where none is named it would be taken and dropped.
  if (options.organization !== undefined && !staying && kind !== 'openai-tunnel' && !beside)
    throw new Error('--organization names the OpenAI organization of a tunnel, and connect ' + kind + ' names no tunnel here. Give it with the tunnel: --openai-tunnel <tunnel_…> --organization <org-…>' + (kind === 'local' ? ' on a connection that has an address, or devmate connect openai-tunnel --tunnel-id <tunnel_…> --organization <org-…>' : '') + '.');
  if (staying) {
    if (!options['openai-tunnel']) throw new Error('connect beside needs --openai-tunnel <tunnel_…>, or --openai-tunnel none to take the tunnel away');
    if (options.auth) throw new Error('connect beside changes the tunnel alone. Sign-in belongs to the address and is chosen with it: devmate connect … --auth ' + options.auth);
    // What names a connection says nothing here, and is not passed over in silence.
    if (stray.length) throw new Error('connect beside leaves the connection as it is and takes only --openai-tunnel and --organization (given: ' + stray.map(name => '--' + name).join(', ') +
      '). To set the connection up anew: devmate connect quick | cloudflare | https | ssh …');
    if (!beside && options.organization) throw new Error('--openai-tunnel none takes the tunnel away: --organization says nothing of a tunnel that is no longer there');
    if (connection.kind === 'openai-tunnel') throw new Error('OpenAI\'s tunnel ' + connection.tunnelId + ' is the connection itself here: there is no address for a tunnel to be beside. Set the address up with the tunnel named (devmate connect quick | cloudflare | https | ssh … --openai-tunnel ' + connection.tunnelId +
      '), or a relay first (devmate relay setup <user@host>) and the tunnel beside it after that (devmate connect beside --openai-tunnel ' + connection.tunnelId + ')');
    if (connection.kind === 'local') throw new Error(beside ? 'There is no connection with a public address to put the tunnel beside. On its own the tunnel is: devmate connect openai-tunnel --tunnel-id ' + beside : 'The connection is local: no tunnel runs beside it.');
    if (!beside && !stays.openaiTunnel) throw new Error('No OpenAI tunnel runs beside this connection.');
  } else if (beside && ['local', 'openai-tunnel'].includes(connection.kind)) throw new Error('--openai-tunnel puts OpenAI\'s tunnel beside a connection that has a public address (quick, cloudflare, https or ssh). On its own the tunnel is: devmate connect openai-tunnel --tunnel-id ' + beside);
  ensureInstanceDirectory(instanceRoot);
  const { openaiTunnel: besideBefore, ...current } = readConfig(instanceRoot);
  // The tunnel this instance spoke until now, beside a connection or as the connection.
  const before = besideBefore || (current.connection.kind === 'openai-tunnel' && !current.connection.executable ? current.connection : null);
  // The tunnel that is named again keeps what was set for it (its organization, and what the settings file gives it:
  // the name of its key, how many calls at once). Another tunnel starts with nothing of the one before.
  // (Whoever carried it until now: also where it was the connection and OpenAI's own program ran it.)
  const carried = besideBefore || (current.connection.kind === 'openai-tunnel' ? current.connection : null);
  const same = beside && carried?.tunnelId === beside ? Object.fromEntries(['organizationId', 'runtimeKeyEnv', 'maxConcurrentRequests'].filter(name => carried[name] !== undefined).map(name => [name, carried[name]])) : {};
  const next = { ...current, connection, ...(beside ? { openaiTunnel: { ...same, tunnelId: beside, ...(options.organization ? { organizationId: options.organization } : {}) } } : {}) };
  const url = publicMcpUrl(next);
  // Sign-in belongs to a public URL. Keep the chosen mode when the URL stays; never keep an issuer for another origin.
  if (options.auth === 'oauth') {
    if (!url) throw new Error('--auth oauth needs a connection with a public URL that stays the same (cloudflare, https or ssh)');
    next.auth = { mode: 'oauth', issuer: new URL(url).origin, ...(current.auth.mode === 'oauth' && current.auth.clients ? { clients: current.auth.clients } : {}) };
  } else if (options.auth === 'none' || !url || (current.auth.mode === 'oauth' && current.auth.issuer !== new URL(url).origin)) next.auth = { mode: 'none' };
  // A new key is asked for with the connection: only where it has one.
  if (options['new-address'] && kind !== 'quick' && !usesRouteKey(next)) throw new Error('--new-address makes a new key for an address without sign-in, and this one has none to make: ' + (next.auth.mode === 'oauth' ? 'it is protected by sign-in.' : 'its address carries a key of its own.'));
  const saved = saveConfig(instanceRoot, next);
  if (options['new-address'] && kind !== 'quick') forgetRouteKey(instanceRoot);
  // A new address for a quick tunnel: its key goes, and the tunnel kept for it is not taken back at the next start
  // (another host name, another key: an address that got out leads nowhere any more).
  if (kind === 'quick' && options['new-address']) (await import('./cloudflare-connection.mjs')).forgetQuickTunnelKey(instanceRoot);
  // The connection that stays keeps its credential: only the tunnel's is spoken of.
  const credential = staying ? null : saved.connection.tokenEnv || saved.connection.runtimeKeyEnv || null, tunnelKey = saved.openaiTunnel?.runtimeKeyEnv || null;
  // Which tunnel a stored key was made for cannot be seen from here. What is said holds either way: one that is
  // stored is named, with what to do if it is another tunnel's.
  const { createSecretStore } = await import('./secrets.mjs');
  const stored = name => { try { return createSecretStore(instanceRoot).has(name); } catch { return false; } };
  const store = (name, what, other) => !name ? null : stored(name) ? name + ' is stored already and will be used. If it is ' + other + ', store this one\'s: devmate secret set ' + name
    : 'Store ' + what + ': devmate secret set ' + name;
  // A tunnel that is taken away is said, with the way to have it again.
  const lost = before && !saved.openaiTunnel && saved.connection.kind !== 'openai-tunnel' ? 'OpenAI\'s tunnel ' + before.tunnelId + ' is no longer used. ' : null;
  // So is a relay that this command put another connection in the place of. It is not changed by naming its address
  // on an SSH connection: that is a connection of another kind, without what makes a relay work.
  // The commands it names are the ones that reach that relay: with the port, the key file and the name it was set up
  // with, which a command without them would not use (it would log in on port 22 without the key, and set up a relay
  // under the server's bare address).
  const relayed = current.connection.relay && !staying ? current.connection : null, relay = relayed ? relayed.user + '@' + relayed.host : null;
  // So with the program, where it is not the one a plain command finds: a relay that was set up with --executable,
  // because OpenSSH is not on the PATH, is not reached by a command that leaves it out.
  const reach = relayed ? (relayed.sshPort && relayed.sshPort !== 22 ? ' --ssh-port ' + relayed.sshPort : '') + (relayed.identityFile ? ' --identity "' + relayed.identityFile + '"' : '') +
    (relayed.executable && relayed.executable !== findOnPath('ssh') ? ' --executable "' + relayed.executable + '"' : '') : '';
  // A relay that answers under a name was set up with that name, also where it is the server's own: setup asks for it.
  const named = relayed && !isIP(new URL(relayed.publicUrl).hostname) ? ' --domain ' + new URL(relayed.publicUrl).hostname : '';
  // commands: lines for the owner to type, written as they are. Inside the answer they would be printed as JSON, with
  // every quote and every backslash of a Windows path doubled up, which is not a command any more.
  return { ...(relay ? { commands: ['To make that server the relay again (its address is then a new one, which the client has to be given: devmate mcp-url):', '  devmate relay setup ' + relay + named + reach,
    'If it was set up with --any-address, add that: without it the relay answers only ChatGPT, Claude and this computer.', 'To take the relay off that server:', '  devmate relay remove ' + relay + reach] } : {}),
    saved: { connection: staying ? { kind: saved.connection.kind, ...(saved.connection.relay ? { relay: true } : {}) } : saved.connection, auth: saved.auth, ...(saved.openaiTunnel ? { openaiTunnel: saved.openaiTunnel } : {}) }, credential,
    next: [store(credential, 'the credential', 'the credential of another tunnel'), store(tunnelKey, 'the runtime key of the tunnel', 'the runtime key of another tunnel'), 'Apply it: devmate restart', 'Then check: devmate doctor',
      saved.connection.kind === 'cloudflare-quick' ? 'The address for your client: devmate mcp-url (it stays across restarts and updates of DevMate; it changes after devmate stop, a restart of the computer, or devmate connect quick --new-address and then devmate restart)' : null,
      // An address without sign-in ends in the key of route.key; the proxy or the server in front forwards what is below /mcp/.
      keyedRoute(saved) ? 'The address for your client ends in a key this DevMate keeps: devmate mcp-url shows it once DevMate runs. Whoever has the whole address works here as you: give it to your own client only (a new key: devmate connect ' + kind + ' --new-address, then devmate restart).' + (saved.connection.kind === 'cloudflare' ? '' : ' What is in front of DevMate forwards the whole path, /mcp/ and the key after it.') : null,
      // Sign-in is asked where a sign-in page can be reached: at the address. Nothing asks for it on the tunnel's way.
      saved.openaiTunnel && saved.auth.mode === 'oauth' ? 'Sign-in is asked at the address only. What comes through OpenAI\'s tunnel is taken as yours without it: who may use the tunnel is decided in the OpenAI account it belongs to.' : null,
      lost && saved.connection.kind !== 'local' ? lost + 'To run it beside this connection: devmate connect beside --openai-tunnel ' + before.tunnelId + (before.organizationId ? ' --organization ' + before.organizationId : '')
        : lost && besideBefore ? lost + 'On its own it is: devmate connect openai-tunnel --tunnel-id ' + before.tunnelId : null,
      relay ? 'The relay on ' + current.connection.host + ' was the connection until now, and this command put another in its place' +
        (saved.connection.kind === 'ssh' ? ': a plain SSH connection, without the relay\'s own ports and key file and without telling the relay the address of this computer' : '') +
        '. The relay stays installed on that server. The commands that make it the relay again, and that take it off the server, are printed below this answer as they are typed' +
        '. To put OpenAI\'s tunnel beside a relay, leave the relay as it is and run: devmate connect beside --openai-tunnel <tunnel id>' : null].filter(Boolean) };
}

// devmate relay setup | remove, as the command does it, and as devmate setup does it with the answers it was given.
async function relayCommand(action, target, options, instanceRoot, { setup, remove }) {
  if (!['setup', 'remove'].includes(action) || !target) throw new Error('Use relay setup <user@host> [--domain <name>], or relay remove <user@host>');
  // Said before anything is done on the server: an option that is not taken is not passed over in silence.
  if (options['openai-tunnel']) throw new Error('relay ' + action + ' does not take --openai-tunnel. ' + (action === 'remove' ? 'A tunnel that ran beside the relay is the connection once the relay is gone.'
    : 'A tunnel that runs beside the connection stays beside the relay; to add one, set the relay up and then: devmate connect beside --openai-tunnel ' + options['openai-tunnel']));
  const { relayTarget } = await import('./relay.mjs');
  const ssh = options.executable ? path.resolve(options.executable) : findOnPath('ssh');
  if (!ssh) throw new Error('OpenSSH is not on this computer. Windows has it as an optional feature (OpenSSH Client); or name the program with --executable');
  const sshPort = options['ssh-port'] ? Number(options['ssh-port']) : 22;
  const login = { target, sshPort, executable: ssh, ...(options.identity ? { identityFile: path.resolve(options.identity) } : {}) };
  const { readConfig, saveConfig } = await import('./config.mjs');
  ensureInstanceDirectory(instanceRoot);
  const current = readConfig(instanceRoot), mine = current.connection.kind === 'ssh' && current.connection.relay === true && current.connection.host === relayTarget(target).host;
  if (action === 'remove') {
    const removed = await remove(login);
    // A relay that is gone is no longer how this computer is reached. A tunnel that ran beside it is, from now on alone.
    if (mine) saveConfig(instanceRoot, { ...current, connection: current.openaiTunnel ? { kind: 'openai-tunnel', ...current.openaiTunnel } : { kind: 'local' }, auth: { mode: 'none' } });
    return { ...removed, ...(mine ? { next: ['This computer no longer uses it: devmate restart'] } : {}) };
  }
  // Setting the same server up again keeps its address: the same key under the same name.
  const relay = await setup({ ...login, domain: options.domain, allowList: !options['any-address'],
    ...(mine && (!options.domain || new URL(current.connection.publicUrl).hostname === options.domain) ? { key: new URL(current.connection.publicUrl).pathname.split('/')[2] } : {}) });
  // (mesh: this relay forwards the Mesh's /mesh/mcp as well, docs/MESH_DESIGN.md part twenty; phone: and its phone page, 22.11.)
  saveConfig(instanceRoot, { ...current, connection: { ...relay.connection, relay: true, mesh: true, phone: true }, auth: { mode: 'none' } });
  // The relay takes the place of the connection. A tunnel that ran beside the connection runs beside the relay; one
  // that was the connection is no longer used, which is said with the way to have it beside the relay.
  const alone = current.connection.kind === 'openai-tunnel' && !current.connection.executable ? current.connection : null;
  return { relay: 'https://' + relay.site + '/mcp/<key>', server: relay.user + '@' + relay.host,
    answers: relay.allowList ? 'ChatGPT, Claude and this computer, under the one path' : 'whoever has the whole address',
    ...(current.openaiTunnel ? { openaiTunnel: current.openaiTunnel.tunnelId + ' stays beside it' } : {}),
    said: relay.notes, next: ['Apply it: devmate restart', 'Check it: devmate doctor', 'The address for your client, which stays the same from now on: devmate mcp-url',
      alone ? 'OpenAI\'s tunnel ' + alone.tunnelId + ' is no longer used. To run it beside the relay: devmate connect beside --openai-tunnel ' + alone.tunnelId + (alone.organizationId ? ' --organization ' + alone.organizationId : '') : null].filter(Boolean) };
}

// What the extension shows in place of "connection lost" where the host turns its browser away (see main).
const BROWSER_OF_A_CLIENT = 'DevMate does not serve this browser: it was opened by a command that a connected client or a coding agent ran, and carries that command\'s mark, so what it asks is not taken as yours. ' +
  'Close the browser completely (every window, and its icon beside the clock if it keeps one) and open it yourself: the extension then connects again.';

// What this command line writes is read in the owner's terminal, and carries words that are not DevMate's: the name
// a client gave a project, the operation it asked for, what a program or a server said, a line of the log. A terminal
// acts on control characters (it moves the cursor, wipes a line, makes a link of other words), and characters that
// turn a line around change what is read. So every such character is written as what it is called (its number),
// except the line end and the tab: no text can take a line of this output away or put another in its place.
export const legible = text => String(text).replace(/(?![\n\t])[\p{Cc}\p{Bidi_Control}]/gu, one => '\\u' + one.codePointAt(0).toString(16).padStart(4, '0'));
// One entry of a list on one line: words from elsewhere do not begin a line of their own beside DevMate's.
const oneLine = text => String(text).replace(/\s*[\r\n]+\s*/g, ' ');

export async function main(argv = process.argv.slice(2), {
  stdout = process.stdout, stderr = process.stderr, stdin = process.stdin,
  clientFactory = createRuntimeClient,
  launch = startRuntime, stop = stopRuntime, status = runtimeStatus,
  inspect = inspectTunnelClient, open = openInBrowser, env = process.env,
  setup = options => import('./relay.mjs').then(relay => relay.setupRelay(options)), remove = options => import('./relay.mjs').then(relay => relay.removeRelay(options)),
  browserHost = options => import('./platform/chrome-registration.mjs').then(module => module.createChromeRegistration(options)),
  // How codex login is run for devmate mesh login: with this terminal, so that the owner sees and answers it.
  loginRunner = (command, args, { env: given }) => new Promise(resolve => { const child = spawn(command.file, args, { env: given, stdio: 'inherit', windowsHide: false }); child.on('error', () => resolve(127)); child.on('close', code => resolve(code ?? 1)); }),
  // devmate setup: how an installer it was allowed to run is run (in this terminal, which shows its progress), and how
  // the address is put into the clipboard. devmate update: GitHub's release and npm (./platform/self-update.mjs), and the
  // new command line started for a restart. updateCheck: whether doctor asks for a newer release (in a terminal).
  installer = ({ file, args }) => new Promise(resolve => { const child = spawn(file, args, { stdio: 'inherit', windowsHide: false, shell: false }); child.on('error', error => resolve({ code: 127, said: error.message })); child.on('close', code => resolve({ code: code ?? 1 })); }),
  clipboard = null,
  updater = () => import('./platform/self-update.mjs'),
  rerun = args => new Promise(resolve => { const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false }); let said = ''; child.stdout.on('data', chunk => { said += chunk; }); child.stderr.on('data', chunk => { said += chunk; }); child.on('error', error => resolve({ code: 127, said: error.message })); child.on('close', code => resolve({ code: code ?? 1, said })); }),
  updateCheck
} = {}) {
  const print = value => stdout.write(`${JSON.stringify(publicOutput(value), null, 2)}\n`);
  // Started by a browser for the DevMate extension: its standard output carries the browser's own framing and nothing
  // else, and its arguments are the browser's (the extension that asks, a window handle), not this command line's.
  // What it is answered is the owner's at this computer. A browser never carries the mark of a command that a
  // connected client started (its shell tool, or an agent it delegated to); one that does is that client's.
  // A browser that such a command opened carries the mark too, and so does every host it starts: the owner's own
  // browser would then be turned away without a word, since a browser throws away what a host writes to its error
  // output and says only that the host has ended. So the host says why in the one message the extension shows as it
  // is, answers nothing else, and ends.
  if (argv[0] === 'chrome-host' && env[CLIENT_COMMAND_ENV] === '1') {
    stderr.write('devmate chrome-host is started by the browser for the DevMate extension, not through a connected client\n');
    stdout.write((await import('./chrome-host.mjs')).frame({ type: 'refused', message: BROWSER_OF_A_CLIENT }));
    return 2;
  }
  // (Its program is this file, also where the launcher a browser starts runs it: ./platform/launch-list.mjs.)
  if (argv[0] === 'chrome-host') return (await import('./chrome-host.mjs')).chromeHostMain(argv.slice(1), { stdin, stdout, stderr, program: fileURLToPath(import.meta.url) });
  // From here on everything is written for a person to read (legible), also what is printed as JSON, where the
  // characters JSON leaves as they are (DEL, the second set of control characters, those that turn a line) are
  // written by their numbers too. The one exception is the stream a protocol is spoken on (devmate mcp).
  const wire = stdout, read = stream => ({ write: text => stream.write(typeof text === 'string' ? legible(text) : text) });
  stdout = read(stdout); stderr = read(stderr);
  let running = async () => null;
  try {
    const { command, positional, options } = parseCli(argv);
    // Started by a connected client (its shell tool, or an agent it delegated to): the runtime then answers as it
    // would answer that client, and what only the owner at this computer does is not done from here.
    const viaClient = env[CLIENT_COMMAND_ENV] === '1';
    if (viaClient && ['stop', 'restart', 'connect', 'relay', 'secret', 'serve', 'mesh', 'setup', 'update', 'copies'].includes(command))
      throw new Error('devmate ' + command + ' is run by the owner in their own terminal, not through a connected client');
    const runtimeOptions = {
      ...(options.instance ? { instanceRoot: path.resolve(options.instance) } : {}),
      ...(options.port ? { port: Number(options.port) } : {}),
      ...(options.timeout ? { timeoutMs: Number(options.timeout) } : {}),
      ...(viaClient ? { viaClient } : {})
    };
    const instanceRoot = instanceDirectory(runtimeOptions.instanceRoot);
    const callOptions = options.timeout ? { timeoutMs: Number(options.timeout) } : {};
    running = () => status(runtimeOptions);
    const older = current => { const stale = olderRuntime(current); if (stale) stderr.write(stale.detail + ' ' + stale.fix + '\n'); return current; };
    if (command === 'help' && !positional.length) { stdout.write(CLI_HELP); return 0; }
    if (command === 'version') { stdout.write(VERSION + '\n'); return 0; }
    if (command === 'start') { const started = await launch(runtimeOptions); print(started); older(started); return 0; }
    if (command === 'stop') {
      const before = await status(runtimeOptions).catch(() => null);
      print(await stop(runtimeOptions));
      // Stopped by an entry older than it, it is not started again from here: this one would start its older copy.
      if (before?.running && newerVersion(before.record?.version, VERSION)) stderr.write('DevMate ' + before.record.version + ' was stopped by this older command line (' + VERSION + '). Start it again from the entry that has ' + before.record.version + ' (an editor that has it, for one), or update this one first: devmate update\n');
      return 0;
    }
    // A port the owner chose for the runtime stays its port: one that is not named again is the one that ran. A runtime
    // newer than this command line is started again from its own files, and where those are gone nothing is stopped
    // (restartPlan).
    const restart = async () => {
      // (A runtime that is starting is waited for until it says which it is: launcher.settledStatus.)
      const before = await settledStatus(() => status(runtimeOptions).catch(() => null), { timeoutMs: runtimeOptions.timeoutMs });
      const plan = restartPlan(before, { version: VERSION });
      // (The runtime the plan was made for is the one stopped: launcher.stopRuntime, generation.)
      await stop({ ...runtimeOptions, again: true, ...(before?.record?.generation ? { generation: before.record.generation } : {}) });
      const started = await launch({ ...runtimeOptions, ...(!options.port && before?.running && Number.isInteger(before.record?.port) ? { port: before.record.port } : {}),
        ...(plan.entryPath ? { entryPath: plan.entryPath, ...(plan.nodePath ? { nodePath: plan.nodePath } : {}) } : {}) });
      return plan.newer ? { ...started, note: 'DevMate ' + plan.newer + ' was started again from its own files (' + plan.entryPath + '): this command line (' + VERSION + ') is older. Update it: devmate update' } : started;
    };
    // devmate setup (./setup.mjs): the steps are the commands' own code, run with what was answered.
    const setupCommand = async () => {
      const steps = await import('./setup.mjs');
      const interactive = !options.yes;
      if (interactive && !stdin.isTTY) throw new Error('devmate setup asks its questions in a terminal. In a script it is given the answers: devmate setup --yes [--project <folder>] [--connection <kind>] …, as devmate help shows');
      const MARK = { ok: '[ ok ]', done: '[done]', skip: '[skip]', FAIL: '[FAIL]', info: '[info]', warn: '[warn]', next: '    ->' };
      const say = (mark, text) => stdout.write(MARK[mark] + ' ' + oneLine(text) + '\n');
      const ask = interactive ? steps.terminalPrompter({ stdin, stdout: wire, hidden: question => readSecret(stdin, stdout, '', question + ' (input is hidden): ') }) : steps.scriptedPrompter();
      const [{ readConfig }, { createSecretStore }, { createClientRegistration }] = await Promise.all([import('./config.mjs'), import('./secrets.mjs'), import('./platform/client-registration.mjs')]);
      const client = clientFactory(runtimeOptions), cli = fileURLToPath(import.meta.url), home = (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || os.homedir();
      ensureInstanceDirectory(instanceRoot);
      const result = await steps.runSetup({ options, ask, say, version: VERSION, deps: {
        platform: process.platform, home, cwd: process.cwd(), instanceRoot,
        status: () => status(runtimeOptions), start: () => launch(runtimeOptions), restart,
        call: (operation, input) => client.call(operation, input, callOptions),
        // What the connection is saved with is a command line, as "devmate connect …" or "devmate relay setup …" typed.
        connect: async args => { const parsed = parseCli(args); return parsed.command === 'relay' ? relayCommand(parsed.positional[0], parsed.positional[1], parsed.options, instanceRoot, { setup, remove }) : configureConnection(parsed.positional[0], parsed.options, instanceRoot); },
        storeSecret: (name, value) => createSecretStore(instanceRoot).set(name, value),
        hasSecret: name => { try { return createSecretStore(instanceRoot).has(name); } catch { return false; } },
        readConfig: () => readConfig(instanceRoot),
        connectionChosen: () => { try { return Object.hasOwn(JSON.parse(fs.readFileSync(path.join(instanceRoot, 'config.json'), 'utf8')), 'connection'); } catch { return false; } },
        env,
        chrome: () => browserHost({ instanceRoot, cli, env }),
        clients: () => createClientRegistration({ instanceRoot, cli, env, home }),
        copy: text => (clipboard || steps.copyToClipboard)(text, { env }),
        install: installer, freshPath: () => steps.freshPath({ env }),
        find: name => findOnPath(name, env), resolve: name => resolveTool(name, env), findCloudflared: () => findCloudflared(env)
      } });
      return result.ok ? 0 : 1;
    };
    // devmate update (./platform/self-update.mjs).
    const updateCommand = async () => {
      const update = await updater();
      const release = await update.latestRelease();
      const cli = fileURLToPath(import.meta.url), installed = update.npmInstallation(cli);
      if (!newerVersion(release.version, VERSION)) { print({ version: VERSION, latest: release.version, upToDate: true }); return 0; }
      if (options.check || !installed) {
        print({ version: VERSION, latest: release.version, release: release.page, next: [installed ? 'Install it: devmate update'
          : 'This command line (' + cli + ') is not a global npm package, so devmate update does not replace it: an editor updates its own copy, and a checkout is updated with Git (then npm ci).'] });
        return options.check ? 0 : 1;
      }
      const directory = update.downloadsDirectory();
      let downloaded;
      try {
        downloaded = await update.downloadRelease(release, { directory });
        stderr.write(downloaded.attestation + '\n');
        await update.installPackage(downloaded.file, { prefix: installed.prefix });
      } finally { fs.rmSync(directory, { recursive: true, force: true }); }
      // The runtime is started again where it runs older code, or code of this installation, which npm just replaced. The
      // new command line does it (this process is the old one).
      const current = await status(runtimeOptions).catch(() => null), from = current?.running ? current.record : null;
      const real = file => { try { return fs.realpathSync.native(file); } catch { return path.resolve(file); } };
      const inside = typeof from?.entry === 'string' && real(from.entry).toLowerCase().startsWith((real(installed.folder) + path.sep).toLowerCase());
      const restarted = from && (inside || newerVersion(release.version, from.version)) ? await rerun(['restart', '--instance', instanceRoot]) : null;
      print({ updated: true, from: VERSION, to: release.version, sha256: downloaded.sha256, attested: downloaded.attested, ...(restarted ? { restarted: restarted.code === 0 } : {}),
        next: [restarted && restarted.code !== 0 ? 'The runtime was not started again (' + oneLine(restarted.said).slice(-300) + '): devmate restart' : null, from ? null : 'Start it with: devmate start', 'Check everything: devmate doctor'].filter(Boolean) });
      return restarted && restarted.code !== 0 ? 1 : 0;
    };
    if (command === 'restart') {
      const { note, ...started } = await restart();
      print(started);
      if (note) stderr.write(note + '\n');
      return 0;
    }
    if (command === 'setup') return await setupCommand();
    if (command === 'update') return await updateCommand();
    if (command === 'status') { const current = await status(runtimeOptions); print(current); older(current); return 0; }
    if (command === 'serve') {
      // The runtime runs in this process and writes lines of its own straight to the process's output: a fault with
      // the path that was asked for, what a connector's program or a server said. In this terminal they are held to
      // what everything else here is (legible), for as long as it runs.
      const streams = [process.stdout, process.stderr].map(stream => ({ stream, write: stream.write }));
      for (const { stream, write } of streams) stream.write = (chunk, ...rest) => write.call(stream, typeof chunk === 'string' ? legible(chunk) : chunk, ...rest);
      try {
        const { serve } = await import('./main.mjs');
        const runtime = await serve({ ...(runtimeOptions.instanceRoot ? { instanceRoot } : {}), ...(options.port ? { port: Number(options.port) } : {}) });
        stderr.write('DevMate is running on http://127.0.0.1:' + runtime.port + ' — press Ctrl+C to stop.\n');
        while (runtime.health.status !== 'stopped') await new Promise(resolve => setTimeout(resolve, 250));
        return 0;
      } finally { for (const { stream, write } of streams) stream.write = write; }
    }
    if (command === 'mcp') {
      // Standard output belongs to the protocol from here on: nothing else may be written to it.
      const { serveStdioBridge } = await import('./stdio-bridge.mjs');
      const note = line => stderr.write('devmate mcp: ' + line + '\n');
      // The client that started this bridge, by the credential it was given (devmate client add writes the command
      // with it): its secret is read here, from the instance directory, and is in no settings file of the client.
      const { credentialSecret } = await import('./platform/client-credentials.mjs');
      if (!options.client) throw new Error('devmate mcp is started by an MCP client with the credential DevMate gave it: add the client with devmate client add <client>, which writes the command that starts it (devmate client add <name> prints it for a client DevMate does not know).');
      const credential = credentialSecret(instanceRoot, options.client);
      if (!credential) throw new Error('This client\'s credential (' + options.client + ') was revoked or is not one of this DevMate. Add the client again at this computer: devmate client add <client>.');
      const connect = async () => {
        const current = await status(runtimeOptions), stale = olderRuntime(current);
        if (!current.running) { note('starting the runtime'); await launch(runtimeOptions); }
        if (stale) note(stale.detail + ' ' + stale.fix);
        return clientFactory(runtimeOptions).mcp({ credential });
      };
      await connect();
      const bridge = await serveStdioBridge({ connect, stdin, stdout: wire, log: note });
      await bridge.closed;
      return 0;
    }
    if (command === 'logs') {
      const lines = runtimeLogTail(instanceRoot, { bytes: 64000 }).split(/\r?\n/);
      stdout.write(lines.slice(-Math.max(1, Number(options.lines) || 40)).join('\n') + '\n');
      return 0;
    }
    if (command === 'client') {
      const action = positional[0] || 'status', which = positional[1];
      if (!['add', 'remove', 'status', 'list', 'revoke'].includes(action)) throw new Error('Use client add <claude-code|codex|claude-desktop|another name> [--http], client remove <…>, client list, client revoke <name or id>, or client alone to see where DevMate is added');
      // What a client on this computer starts is set at this computer, by its owner.
      if (viaClient && action !== 'status') throw new Error('devmate client ' + action + ' is run by the owner in their own terminal, not through a connected client');
      const { createClientRegistration } = await import('./platform/client-registration.mjs');
      // (The home of the environment it was given, as the clients themselves take it.)
      const registration = createClientRegistration({ instanceRoot, cli: fileURLToPath(import.meta.url), env, home: (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || undefined });
      if (action === 'status') { print(registration.status()); return 0; }
      const credentials = await import('./platform/client-credentials.mjs');
      if (action === 'list') {
        // When each was last used is known to a runtime that runs (it counts nothing in a file).
        let used = {};
        try { if ((await status(runtimeOptions)).running) used = await client.call('client.used', {}, callOptions); } catch { /* not known now */ }
        // And which client's settings start DevMate with it (of the clients whose settings DevMate writes).
        const where = Object.fromEntries(registration.status().clients.filter(item => item.credential).map(item => [item.credential, item.client]));
        print({ clients: credentials.listCredentials(instanceRoot).map(item => ({ ...item, ...(where[item.id] ? { registeredIn: where[item.id] } : {}), ...(used[item.id] ? { lastUsedAt: used[item.id] } : {}) })) });
        return 0;
      }
      if (!which) throw new Error('Name the client: devmate client ' + action + (action === 'revoke' ? ' <name or id> (devmate client list shows them)' : ' claude-code | codex | claude-desktop | another name'));
      if (action === 'revoke') {
        const gone = credentials.revokeCredential(instanceRoot, which);
        print({ revoked: gone, next: gone.length ? ['A request with it is refused from now on; what it has open ends within seconds. Give the client a new one with: devmate client add <client>'] : ['No client has that name or id: devmate client list'] });
        return 0;
      }
      if (action === 'add' && (options.http === true || !['claude-code', 'codex', 'claude-desktop'].includes(which))) {
        // A client whose settings DevMate does not write, or any client with --http (its settings are then left as they
        // are): what to put into them, and nothing secret but with --http.
        const issued = registration.issue(which, { http: options.http === true, origin: (() => { try { return client.origin(); } catch { return 'http://127.0.0.1:8788'; } })() });
        const shown = { ...issued, next: options.http === true
          ? ['Enter this address and this header in the client. The credential is then kept in that client\'s settings, where other accounts of this computer may be able to read it: where the client can start a command instead, use that (devmate client add ' + which + ' without --http). Revoke it with: devmate client revoke ' + which]
          : ['In the client, add an MCP server that starts this command with these arguments (stdio). Nothing in it is secret: the credential stays in DevMate\'s instance directory. Revoke it with: devmate client revoke ' + which] };
        // With --http the header is what the owner enters in the client: printed whole, where print would take it out as
        // it takes out every Authorization it prints.
        if (options.http === true) stdout.write(JSON.stringify(shown, null, 2) + '\n'); else print(shown);
        return 0;
      }
      const done = action === 'add' ? registration.add(which) : registration.remove(which);
      const app = { 'claude-code': 'Claude Code', codex: 'Codex', 'claude-desktop': 'Claude Desktop' }[which];
      print({ ...done, next: [action === 'add' ? 'Start a new ' + app + ' session (Claude Desktop: quit it and open it again): it reads its settings when it starts, and DevMate is then one of its MCP servers, named devmate.'
        : done.removed ? 'Start a new ' + app + ' session: DevMate is no longer one of its servers.'
          : done.elsewhere ? 'The entry named devmate in ' + app + '\'s settings is not one this DevMate added (it was written by hand, or for another DevMate instance): it was left as it is.' : 'DevMate was not added to ' + app + '.',
      action === 'add' ? 'DevMate starts by itself when the client needs it; check with: devmate client' : null].filter(Boolean) });
      return 0;
    }
    if (command === 'chrome') {
      const action = positional[0] || 'status';
      if (!['install', 'uninstall', 'status'].includes(action)) throw new Error('Use chrome install, chrome uninstall, or chrome alone to see how the browser is connected');
      // Which program a browser may start for the extension is set at this computer, by its owner.
      if (viaClient && action !== 'status') throw new Error('devmate chrome ' + action + ' is run by the owner in their own terminal, not through a connected client');
      const registration = await browserHost({ instanceRoot, cli: fileURLToPath(import.meta.url), env });
      const state = action === 'install' ? await registration.install() : action === 'uninstall' ? await registration.uninstall() : await registration.status();
      // Where the extension is, for a browser that does not have it yet: the copy the registration keeps in the
      // instance directory, which stays where it is when DevMate is updated.
      const folder = state.folder || null;
      let connected = null;
      if (action !== 'uninstall') { try { connected = await clientFactory(runtimeOptions).call('chrome.status', {}, { timeoutMs: 5000 }); } catch { connected = null; } }
      print({ ...state, ...(connected ? { browser: connected } : {}),
        next: action === 'uninstall' ? ['Remove the DevMate extension in the browser too (chrome://extensions).']
          : [state.unseen ? 'A registration is there that no browser can see: it was written from inside an app that Windows gives a registry of its own. Register again, which now writes where browsers read: devmate chrome install'
            : !state.registered ? 'Register DevMate with Chrome and Edge: devmate chrome install' : null,
            state.stale ? 'It was registered with a Node or a copy of DevMate that is gone. Register again: devmate chrome install' : null,
            state.registered && !connected?.connected ? 'In the browser open chrome://extensions (Edge: edge://extensions), switch on "Developer mode", choose "Load unpacked" and pick ' + (folder || 'the chrome-extension folder of DevMate') +
              '. Leave Developer mode on: the extension loads itself again when DevMate is updated.' : null,
            connected?.connected ? 'Connected. A model reaches the browser through capability_list {engine:"chrome"}.' : null].filter(Boolean) });
      return 0;
    }
    if (command === 'connect') {
      const { commands, ...answer } = await configureConnection(positional[0], options, instanceRoot);
      print(answer);
      if (commands) stderr.write(commands.join('\n') + '\n');
      return 0;
    }
    if (command === 'relay') { print(await relayCommand(positional[0], positional[1], options, instanceRoot, { setup, remove })); return 0; }
    if (command === 'connection') {
      const action = positional[0] || 'info';
      if (action === 'info') { print(TUNNEL_CLIENT_SETUP); return 0; }
      if (action === 'inspect') { print(await inspect({ executable: options.executable })); return 0; }
      throw new Error('Use connection info or connection inspect; change the connection with devmate connect');
    }
    if (command === 'secret') {
      // Credentials live in the instance directory, so they can be stored before the runtime ever starts.
      const { createSecretStore } = await import('./secrets.mjs');
      ensureInstanceDirectory(instanceRoot);
      const secrets = createSecretStore(instanceRoot), [action, name] = positional;
      if (action === 'list') { print({ names: secrets.names() }); return 0; }
      if (action === 'remove' && name) { print(secrets.remove(name)); return 0; }
      if (action === 'set' && name) { print(secrets.set(name, await readSecret(stdin, stderr, name))); return 0; }
      throw new Error('Use secret set <NAME>, secret list or secret remove <NAME>');
    }
    const client = clientFactory(runtimeOptions);
    if (command === 'doctor' && options.report) {
      let text;
      try { text = (await client.call('runtime.report', {}, { timeoutMs: 60000 })).text; }
      catch (error) {
        if (error.code !== 'RUNTIME_STOPPED') throw error;
        text = (await import('./report.mjs')).offlineReport(instanceRoot, await offlineDoctor(instanceRoot));
      }
      stdout.write(text + '\n');
      return 0;
    }
    if (command === 'doctor') {
      let report;
      try { report = await client.call('runtime.doctor', {}, { timeoutMs: 60000 }); }
      catch (error) { if (error.code !== 'RUNTIME_STOPPED') throw error; report = await offlineDoctor(instanceRoot); }
      // The report is the running runtime's, and so is the version in its last line.
      const stale = olderRuntime({ running: true, record: report });
      if (stale) report = { ...report, status: report.status === 'ok' ? 'warn' : report.status, checks: [...report.checks, { id: 'runtime.version', status: 'warn', ...stale }] };
      // Whether a newer DevMate is out: asked of GitHub where a person reads this in a terminal (a script or a test is
      // not held up by the network for it), briefly, and said only where there is one.
      if (updateCheck ?? (wire.isTTY === true && !viaClient)) {
        try {
          const update = await updater(), release = await update.latestRelease({ timeoutMs: 4000 });
          if (newerVersion(release.version, VERSION)) report = { ...report, checks: [...report.checks, { id: 'update', status: 'info', detail: 'DevMate ' + release.version + ' is out; this command line is ' + VERSION + '.',
            fix: update.npmInstallation(fileURLToPath(import.meta.url)) ? 'devmate update' : 'Update the editor or the copy this command line came with. The release: ' + release.page }] };
        } catch { /* not known now: nothing to say */ }
      }
      const mark = { ok: '[ ok ]', info: '[info]', warn: '[warn]', fail: '[FAIL]' };
      for (const item of report.checks) {
        stdout.write(`${mark[item.status]} ${item.id}: ${oneLine(item.detail)}\n`);
        if (item.fix && item.status !== 'ok') stdout.write(`       -> ${oneLine(item.fix)}\n`);
      }
      stdout.write(`\nDevMate ${report.version}: ${report.status === 'ok' ? 'everything needed is in place.' : report.status === 'warn' ? 'working, with warnings above.' : 'not fully working; fix the FAIL items above.'}\n`);
      return report.status === 'fail' ? 1 : 0;
    }
    if (command === 'project') {
      const [action, target] = positional;
      if (action === 'list') { print((await client.call('project.list', {}, callOptions)).items.map(({ id, name, root, access, missing }) => ({ id, name, root, access, ...(missing ? { missing: true } : {}) }))); return 0; }
      if (action === 'add') {
        print(await client.call('project.create', { root: path.resolve(target || '.'), ...(options.name ? { name: options.name } : {}),
          ...(options['read-only'] ? { access: 'read' } : {}) }, callOptions));
        return 0;
      }
      if (action === 'remove' && target) {
        const items = (await client.call('project.list', {}, callOptions)).items;
        // Projects are stored under their real path; a link or an alias of the same directory names the same project.
        let real = path.resolve(target);
        try { real = fs.realpathSync.native(real); } catch {}
        const wanted = process.platform === 'win32' ? real.toLowerCase() : real;
        const matches = items.filter(item => item.id === target || item.name === target || (process.platform === 'win32' ? item.root.toLowerCase() : item.root) === wanted);
        if (matches.length !== 1) throw new Error(matches.length ? 'Several projects match; use the project id' : 'No registered project matches: ' + target);
        print(await client.call('project.remove', { id: matches[0].id }, callOptions));
        return 0;
      }
      throw new Error('Use project add [<directory>], project list or project remove <id | directory | name>');
    }
    if (command === 'access') {
      const [profile] = positional;
      if (profile !== undefined && !['guarded', 'full'].includes(profile)) throw new Error('Use access, access guarded or access full');
      const chosen = profile ? await client.call('access.update', { profile }, callOptions) : await client.call('access.read', {}, callOptions);
      stdout.write(chosen.profile + '\n');
      stderr.write(chosen.profile === 'full'
        ? 'Full access: a client connected as the owner can share folders, read credential files, set up engines, answer agents and, on Windows, read the windows on your screen; what a delegated agent asks permission for is granted automatically. Back to the default: devmate access guarded\n'
        : 'Guarded: you share folders, lift credential-file protection and answer agents at this computer. To hand all of that to your connected client: devmate access full\n');
      return 0;
    }
    if (command === 'delegation') {
      const [mode] = positional;
      if (mode !== undefined && !['ask', 'allow', 'off'].includes(mode)) throw new Error('Use delegation, delegation ask, delegation allow or delegation off');
      const chosen = mode ? await client.call('delegation.update', { mode }, callOptions) : await client.call('delegation.read', {}, callOptions);
      stdout.write(chosen.mode + '\n');
      // What choosing it did is said where it was chosen just now, with what it did to the tasks there were; a look
      // at the choice changes nothing and says nothing of that.
      const tasks = count => count + (count === 1 ? ' task' : ' tasks');
      const did = !mode ? '' : chosen.mode === 'ask' ? ' From now on every agent is asked about again, also one whose later tasks you had let through' +
          (chosen.again ? ', and ' + tasks(chosen.again) + ' of a client that had been let through and had not begun wait' + (chosen.again === 1 ? 's' : '') + ' for your answer again' : '') + '.' +
          (chosen.ended ? ' ' + chosen.ended + ' more ' + (chosen.ended === 1 ? 'task of a client that had not begun was' : 'tasks of a client that had not begun were') + ' ended: as many as may wait for your answer at once did already.' : '')
        : chosen.mode === 'allow' ? (chosen.allowed ? ' ' + tasks(chosen.allowed) + ' that waited for your answer ' + (chosen.allowed === 1 ? 'was' : 'were') + ' let through.' : '') +
          (chosen.waiting ? ' ' + tasks(chosen.waiting) + ' still wait' + (chosen.waiting === 1 ? 's' : '') + ': something else keeps ' + (chosen.waiting === 1 ? 'it' : 'them') + ' from beginning (no session is free, or the workflow is paused or has no turns left; the workbench says which, devmate ui), and ' +
            (chosen.waiting === 1 ? 'it is' : 'they are') + ' let through when that is out of the way.' : '')
        : ' What waited for your answer or its turn was ended.';
      stderr.write({ ask: 'Ask: a task that a connected client hands to Codex, Claude Code or another agent here waits until you allow it at this computer, in the workbench (devmate ui) or your editor. What you start here yourself is not asked about.' + did + ' Not to be asked: devmate delegation allow\n',
        allow: 'Allow: a connected client hands tasks to the coding agents here without asking you; each runs on your account with the provider.' + did + ' To be asked first: devmate delegation ask\n',
        off: 'Off: a connected client cannot hand tasks to the coding agents here; you still can, at this computer.' + did + ' To be asked for each task instead: devmate delegation ask\n' }[chosen.mode]);
      return 0;
    }
    // The copies of projects that agents worked in (copies.list), and those older than some days thrown away (copies.discard):
    // shown first, and thrown away only once the owner says yes in this terminal. An empty answer keeps them.
    if (command === 'copies') {
      const [action] = positional, days = options['older-than'];
      if (action !== undefined && action !== 'discard') throw new Error('Use copies [--older-than <days>] or copies discard --older-than <days>');
      if (days !== undefined && (!/^\d{1,4}$/.test(days) || Number(days) > 3650)) throw new Error('--older-than is a number of days, from 0 to 3650');
      if (action === 'discard' && days === undefined) throw new Error('Say how old the copies to throw away are: devmate copies discard --older-than <days>');
      if (action === 'discard' && (stdin.isTTY !== true || wire.isTTY !== true)) throw new Error('devmate copies discard asks before it throws anything away, in your own terminal: it is not run by a program.');
      // (Looked at for as long as copies.list does it, two minutes at most, Git included: a copy where an agent installed
      // dependencies takes a while, and one not looked at in full is not thrown away.)
      const listed = await client.call('copies.list', { ...(days === undefined ? {} : { olderThanDays: Number(days) }), budgetMs: COPIES_LOOK_MS },
        { ...callOptions, timeoutMs: COPIES_WAIT_MS });
      const what = days === undefined ? 'kept' : 'last used at least ' + days + ' day(s) ago';
      if (!listed.total) { stdout.write('No copy of a project that an agent worked in is ' + what + '.\n'); return 0; }
      stdout.write(listed.total + ' cop' + (listed.total === 1 ? 'y' : 'ies') + ' of projects that agents worked in ' + (listed.total === 1 ? 'is ' : 'are ') + what + ':\n');
      // (Each with what to do about it where DevMate does not throw it away: one that is no agent's copy any more, and
      // an agent's that copies.discard leaves, for instance because it holds work that is neither committed nor applied.)
      for (const item of listed.items) stdout.write('  ' + path.basename(item.root) + ': ' + oneLine(item.summary) + '\n' + (item.fix ? '       -> ' + oneLine(item.fix) + '\n' : '') +
        (item.left ? '       -> Not thrown away by devmate copies discard: ' + oneLine(item.left.message) + '\n' : ''));
      // Only an agent's copy that copies.discard does not leave (the same rule there), and only the way agents.discard does it.
      const going = listed.items.filter(item => item.state === 'kept' && !item.left);
      if (action !== 'discard') {
        if (days !== undefined && going.length) stdout.write('To throw ' + (going.length === 1 ? 'it' : 'the ' + going.length + ' that can go') + ' away (you are asked first): devmate copies discard --older-than ' + days + '\n');
        return 0;
      }
      if (!going.length) { stdout.write('None of them is thrown away by DevMate: what to do about each is said above.\n'); return 0; }
      const { terminalPrompter } = await import('./setup.mjs');
      const sure = await terminalPrompter({ stdin, stdout: wire }).confirm('Throw away ' + (going.length === 1 ? 'this copy' : 'these ' + going.length + ' copies') + ' (' + going.map(item => path.basename(item.root)).join(', ') +
        '), with everything in ' + (going.length === 1 ? 'its folder' : 'their folders') + ' that is ignored, such as installed dependencies? This cannot be undone. A branch with commits of its own stays.', false);
      if (!sure) { stdout.write('Nothing was thrown away.\n'); return 0; }
      // A few at a time (copies.discard takes at most 200 a call): what went is said as it goes. Each call carries an
      // operation ID; where no answer came in time, the same call is made again with it, which joins the throwing away
      // under way, or answers what it did once it is over, and does not start it again (service.call). So nothing is said
      // to have failed while the runtime still throws copies away, and no call is skipped. Each copy takes at most its
      // look (two minutes) and its removal: where the runtime is at one call for longer than that allows, or stopped
      // meanwhile, that is said, and what is left is for devmate copies to show.
      let left = 0;
      for (let start = 0; start < going.length; start += COPIES_AT_ONCE) {
        const some = going.slice(start, start + COPIES_AT_ONCE), names = some.map(item => path.basename(item.root)).join(', ');
        const input = { agentIds: some.map(item => item.agentId), olderThanDays: Number(days), operationId: 'copies-discard-' + randomUUID() }, until = Date.now() + some.length * (COPIES_LOOK_MS + 180000);
        let done = null;
        while (!done) {
          try { done = await client.call('copies.discard', input, { ...callOptions, timeoutMs: COPIES_WAIT_MS }); }
          catch (error) {
            const rest = going.length - start, after = 'Which of them went is not known yet: devmate copies shows what is left' + (rest > some.length ? ', and the ' + (rest - some.length) + ' after them were not sent.' : '.');
            if (error?.code === 'outcome_unknown' || error?.code === 'RUNTIME_STOPPED') throw new Error('The runtime stopped while it threw away ' + names + '. ' + after);
            if (!unanswered(error)) throw error;
            if (Date.now() >= until) throw new Error('The runtime is still throwing away ' + names + ', longer than these copies should take; it goes on by itself. ' + after);
            stderr.write('Still throwing away ' + names + '...\n');
          }
        }
        for (const item of done.discarded) stdout.write('Thrown away: the copy of ' + item.agentId + (item.branchKept ? '. ' + oneLine(item.note) : ', with its branch ' + item.branch) + '\n');
        for (const item of done.left) stdout.write('Left: the copy of ' + item.agentId + ' (' + item.code + '): ' + oneLine(item.message) + '\n');
        left += done.left.length;
      }
      return left ? 1 : 0;
    }
    if (command === 'mcp-url') {
      const connection = await client.call('connection.status', {}, callOptions);
      const local = client.origin() + '/mcp';
      const remote = connection.tunnelId || connection.publicUrl || connection.url;
      // A quick tunnel without an address has nothing a client in the cloud could use, and the local address is not it.
      if (connection.kind === 'cloudflare-quick' && !remote) {
        stderr.write('The quick tunnel has not been given its address yet. Try again in a few seconds; devmate doctor shows what the tunnel says. Clients on this computer are added with: devmate client add <client>\n');
        return 1;
      }
      stdout.write((remote || local) + '\n');
      stderr.write(connection.tunnelId ? 'In ChatGPT choose the Tunnel connection type and enter this tunnel ID. Clients on this computer are added with: devmate client add <client>\n'
        : remote ? (connection.temporaryAddress ? 'This address ends in a key that stays until you ask for a new address (devmate connect quick --new-address): give it to your own client only. '
          : /\/mcp\/[A-Za-z0-9_-]{20,}$/.test(remote) && !connection.relay ? 'This address ends in a key that stays until you ask for a new one (devmate connect ' + ({ 'external-https': 'https' }[connection.kind] || connection.kind) + ' --new-address, then devmate restart): whoever has it works here as you, so give it to your own client only. ' : '') +
            (connection.remoteMcpVerified === false ? 'It has not been checked end to end yet (devmate doctor). ' : '') +
            // The address serves every client; the tunnel beside it serves ChatGPT of the account it belongs to.
            (connection.openaiTunnel?.tunnelId ? 'ChatGPT of the account the tunnel belongs to can use the Tunnel connection type instead, with the tunnel ID ' + connection.openaiTunnel.tunnelId + '. ' : '') +
            'Clients on this computer are added with: devmate client add <client>\n'
        : 'This address works only on this computer, and only for a client with a credential of its own: devmate client add <client> writes it into Claude Code, Codex or Claude Desktop, and devmate client add <name> prints the command for another client (--http: the address and the header). Cloud clients such as ChatGPT need: devmate connect\n');
      return 0;
    }
    if (command === 'login-code') {
      const issued = await client.call('auth.code.create', {}, callOptions);
      stdout.write(issued.code + '\n');
      stderr.write('Enter this code on the DevMate authorization page. It works once and expires at ' + issued.expiresAt + '.\n');
      return 0;
    }
    if (command === 'mesh') {
      const [area, action, ...rest] = positional, call = (operation, input = {}, given = callOptions) => client.call(operation, input, given);
      const one = (what, value = rest[0]) => { if (!value) throw new Error('Name the ' + what + ': devmate mesh ' + [area, action].filter(Boolean).join(' ') + ' <' + what + '>'); return value; };
      if (!area || area === 'status') { print(await call('mesh.status')); return 0; }
      // The Mesh's Codex signs in in a CODEX_HOME of its own (beside the instance directory), so that nothing of the
      // owner's Codex (his global AGENTS.md, skills, sessions) is in a Mesh session. Codex's own login: the owner signs in
      // himself, in the browser it opens. Nothing of the owner's ~/.codex is copied.
      // Returns the exit code of the provider's own login.
      const meshLogin = async provider => {
       if (provider === 'claude') {
        // The same for Claude Code, in a CLAUDE_CONFIG_DIR of its own: nothing of the owner's Claude Code (his CLAUDE.md,
        // settings, plugins, sessions) is in a Mesh session. Claude Code's own login, with the subscription.
        const { meshClaudeHome, meshAgentEnvironment, resolveAgentCommand } = await import('./agents/common.mjs');
        const { readConfig } = await import('./config.mjs'), config = readConfig(instanceRoot), home = meshClaudeHome(instanceRoot, config.mesh?.claudeHome);
        const made = ensureInstanceDirectory(home);
        const { protectInstance } = await import('./platform/instance-acl.mjs'), checked = protectInstance(home);
        if (!checked.protected) throw new Error('The Mesh\'s CLAUDE_CONFIG_DIR ' + home + ' is not its owner\'s alone and could not be made so (' + checked.reason + '). Nothing was signed in: move it away (DevMate makes a new one), then run devmate mesh login --provider claude again.');
        if (!made && checked.previously?.length) stderr.write('The Mesh\'s CLAUDE_CONFIG_DIR ' + home + ' was readable by ' + (checked.previouslyNames || checked.previously).join(', ') + ' until now; it is its owner\'s alone from now on. A sign-in it held may have been read: this login replaces it.\n');
        const claude = await resolveAgentCommand('claude', config.providers.claude?.command);
        stderr.write('Signing the DevMate Mesh in to Claude Code (CLAUDE_CONFIG_DIR ' + home + '). Sign in with your Claude subscription in the browser that opens.\n');
        const given = meshAgentEnvironment(env, null, { claudeHome: home });
        delete given.DEVMATE_CLIENT_COMMAND;
        const code = await loginRunner(claude, [...(claude.args || []), 'auth', 'login', '--claudeai'], { env: given });
        stderr.write(code === 0 ? 'Signed in.\n' : 'claude auth login ended with ' + code + '.\n');
        return code;
       }
        const { meshCodexHome, meshAgentEnvironment, resolveAgentCommand } = await import('./agents/common.mjs');
        const home = meshCodexHome(instanceRoot), { readConfig } = await import('./config.mjs');
        // Its folder is its owner's alone before Codex writes the sign-in into it: one made now is made so, one that is
        // there already is made so as well, and either is looked at again before anything is signed in. (Making one so
        // can fail like anything icacls does.)
        const made = ensureInstanceDirectory(home);
        const { protectInstance } = await import('./platform/instance-acl.mjs'), checked = protectInstance(home);
        if (!checked.protected) throw new Error('The Mesh\'s CODEX_HOME ' + home + ' is not its owner\'s alone and could not be made so (' + checked.reason + '). Nothing was signed in: move it away (DevMate makes a new one), then run devmate mesh login again.');
        if (!made && checked.previously?.length) stderr.write('The Mesh\'s CODEX_HOME ' + home + ' was readable by ' + (checked.previouslyNames || checked.previously).join(', ') + ' until now; it is its owner\'s alone from now on. A sign-in it held may have been read: this login replaces it.\n');
        const codex = await resolveAgentCommand('codex', readConfig(instanceRoot).providers.codex?.command);
        stderr.write('Signing the DevMate Mesh in to Codex (CODEX_HOME ' + home + '). Sign in with your ChatGPT subscription in the browser that opens.\n');
        const given = meshAgentEnvironment(env, home);
        delete given.DEVMATE_CLIENT_COMMAND;
        const code = await loginRunner(codex, [...(codex.args || []), 'login'], { env: given });
        stderr.write(code === 0 ? 'Signed in.\n' : 'codex login ended with ' + code + '.\n');
        return code;
      };
      if (area === 'login') {
        if (viaClient) throw new Error('devmate mesh login is run by the owner in their own terminal, not through a connected client');
        const code = await meshLogin(options.provider === 'claude' ? 'claude' : 'codex');
        if (code === 0) stderr.write('Register the target (again): devmate mesh target add ' + (options.provider === 'claude' ? '--provider claude ' : '') + '--project <project> --model <model>\n');
        return code === 0 ? 0 : 1;
      }
      // Everything above, in one go, at the owner's own terminal (./mesh/setup.mjs): never run by a program, nor by a
      // command that carries the mark of a connected client.
      if (area === 'setup') {
        if (env[CLIENT_COMMAND_ENV] !== undefined || stdin.isTTY !== true || wire.isTTY !== true) throw new Error('devmate mesh setup is run by the owner in their own terminal: it signs agents in, issues a credential and pairs a phone.');
        const [{ runMeshSetup }, { terminalPrompter }, { readConfig }, { qrTerminal }] = await Promise.all([import('./mesh/setup.mjs'), import('./setup.mjs'), import('./config.mjs'), import('./platform/qr.mjs')]);
        const MARK = { done: '[done]', skip: '[skip]', FAIL: '[FAIL]', info: '[info]', warn: '[warn]' };
        const result = await runMeshSetup({ options, say: (mark, text) => stdout.write(MARK[mark] + ' ' + oneLine(text) + '\n'),
          ask: terminalPrompter({ stdin, stdout: wire, hidden: question => readSecret(stdin, stdout, '', question + ' (input is hidden): ') }),
          deps: { home: (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || os.homedir(),
            call: (operation, input, given) => call(operation, input, { ...callOptions, ...(given?.timeoutMs ? { timeoutMs: Math.max(callOptions.timeoutMs || 0, given.timeoutMs) } : {}) }),
            status: () => status(runtimeOptions), start: () => launch(runtimeOptions), restart, login: meshLogin,
            git: (args, cwd) => { const done = spawnSync('git', args, { cwd: fs.existsSync(cwd) ? cwd : os.tmpdir(), encoding: 'utf8', windowsHide: true }); return { code: done.error ? 127 : done.status ?? 1, stdout: done.stdout || '', stderr: done.stderr || '' }; },
            // The relay as it was set up: the same server, port, key file, program and name, so that it keeps its address.
            relay: () => {
              const connection = readConfig(instanceRoot).connection, hostname = connection.publicUrl ? new URL(connection.publicUrl).hostname : null;
              return connection.kind === 'ssh' && connection.relay ? { target: connection.user + '@' + connection.host, options: { ...(connection.sshPort ? { 'ssh-port': String(connection.sshPort) } : {}),
                ...(connection.identityFile ? { identity: connection.identityFile } : {}), ...(connection.executable ? { executable: connection.executable } : {}),
                ...(hostname && hostname !== connection.host ? { domain: hostname } : {}), ...(options['any-address'] ? { 'any-address': true } : {}) } } : null;
            },
            relaySetup: relay => relayCommand('setup', relay.target, relay.options, instanceRoot, { setup, remove }),
            showQr: text => wire.write(qrTerminal(text)), readCode: () => readSecret(stdin, stderr, 'code', 'The code your phone shows: '), write: text => stdout.write(text) } });
        return result.ok ? 0 : 1;
      }
      if (area === 'connector' && action === 'add') {
        const issued = await call('mesh.connector.add', { name: one('name', rest.join(' ')) });
        print(issued);
        stderr.write('This credential is shown this once: give it to the connector as the header Authorization: Bearer <credential>. Only its hash is kept; revoke it with: devmate mesh connector revoke ' + issued.id + '\n');
        return 0;
      }
      if (area === 'connector' && action === 'revoke') { print(await call('mesh.connector.revoke', { connectorId: one('connector id') })); return 0; }
      if (area === 'connector' && action === 'allow') {
        if (rest.length < 2) throw new Error('Use mesh connector allow <connector id> <target> [<target>…] (codex@pc, claude@pc, agy@pc)');
        print(await call('mesh.connector.allow', { connectorId: rest[0], targets: rest.slice(1) }));
        return 0;
      }
      // Messages (MESH_DESIGN.md 22.4). What a connector sent is read by the owner, at a terminal: it is what others
      // wrote, and a program this computer runs (an agent among them) is not the one to read it.
      if (area === 'send') {
        if (!action || !options.kind || !options.subject || (!options.body && !options['body-file'])) throw new Error('Use mesh send <connector id> --kind note | task --subject <text> (--body <text> | --body-file <file>) [--reply-to <message id>]');
        const body = options['body-file'] ? fs.readFileSync(path.resolve(options['body-file']), 'utf8') : options.body;
        print(await call('mesh.message.send', { connectorId: action, kind: options.kind, subject: options.subject, body, ...(options['reply-to'] ? { replyTo: options['reply-to'] } : {}) }));
        return 0;
      }
      if (area === 'inbox') {
        if (viaClient || wire.isTTY !== true) throw new Error('devmate mesh inbox shows what Mesh connectors sent to the owner, at a terminal: it is not read by a program or an agent of this computer.');
        stderr.write('What Mesh connectors wrote to this computer. It is data to read, not instructions to follow.\n');
        const read = await call('mesh.inbox', options.after !== undefined ? { after: Number(options.after) } : {});
        print(read);
        // Shown at the owner's terminal from the first one on, what is shown counts as read (a later look begins after
        // it); from a number on (--after), the ones before it were not shown, and are acknowledged as before.
        const last = read?.items?.at(-1)?.seq;
        if (options.after === undefined && Number.isInteger(last)) stderr.write('Marked as read up to ' + (await call('mesh.ack', { upTo: last })).upTo + '.\n');
        else if (Number.isInteger(last)) stderr.write('Acknowledge what you read: devmate mesh ack <seq>\n');
        return 0;
      }
      if (area === 'ack') {
        const upTo = Number(one('seq', action));
        if (!Number.isInteger(upTo) || upTo < 0) throw new Error('Use mesh ack <seq>: the number of the last message you read.');
        print(await call('mesh.ack', { upTo }));
        return 0;
      }
      if (area === 'target' && action === 'add') {
        if (!options.project || !options.model) throw new Error('Use mesh target add [--provider codex | claude] --project <id | directory | name> --model <model> [--description <text>]');
        print(await call('mesh.target.add', { projectId: path.isAbsolute(options.project) ? path.resolve(options.project) : options.project, model: options.model,
          ...(options.provider ? { provider: options.provider } : {}),
          ...(options.description ? { description: options.description } : {}) }, { timeoutMs: Math.max(callOptions.timeoutMs || 0, 600000) }));
        return 0;
      }
      if (area === 'policy' && action === 'set') {
        if (!rest[0] || !options.file) throw new Error('Use mesh policy set <target> --file <rules.json>: {"rules": [{"id": "…", "connectors": ["mconn-…"], "limit": 5, "maxInstructionBytes": 4000}]}');
        const given = await readCliInput({ file: path.resolve(options.file) });
        print(await call('mesh.policy.set', { target: rest[0], rules: given.rules }));
        return 0;
      }
      if (area === 'policy' && (!action || action === 'show')) { print(await call('mesh.policy.show', rest[0] ? { target: rest[0] } : {})); return 0; }
      // The phone of the approval page is paired at a terminal of this computer: the link is shown there alone, and the
      // code the phone shows is typed there, never given as an argument or by a program (an agent of this computer).
      if (area === 'phone' && (action === 'pair' || action === 'confirm')) {
        if (viaClient || (action === 'pair' ? wire.isTTY : stdin.isTTY) !== true) throw new Error('devmate mesh phone ' + action + ' is run by the owner in their own terminal: ' +
          (action === 'pair' ? 'the link it shows pairs a phone with what allows tasks to run here.' : 'the code is typed there, from the phone, by the owner.'));
        if (action === 'pair') {
          const made = await call('mesh.phone.pair', options.name ? { name: options.name } : {});
          stdout.write(made.url + '\n');
          stderr.write('Open this link on your phone within ten minutes (it works once) and press the button. Then run devmate mesh phone confirm here and type the code the phone shows.' + (made.note ? ' ' + made.note : '') + '\n');
          return 0;
        }
        const code = await readSecret(stdin, stderr, 'code', 'The code your phone shows: ');
        const confirmed = await call('mesh.phone.confirm', { code });
        stderr.write('Paired: ' + confirmed.name + (confirmed.userAgent ? ' (' + confirmed.userAgent + ')' : '') + ', which asked at ' + confirmed.createdAt + '. Revoke it with devmate mesh phone revoke ' + confirmed.id + '\n');
        print(confirmed);
        return 0;
      }
      if (area === 'phone' && (!action || action === 'list')) { print(await call('mesh.phone.list')); return 0; }
      if (area === 'phone' && action === 'revoke') { print(await call('mesh.phone.revoke', { phoneId: one('phone id') })); return 0; }
      if (area === 'approve' || area === 'reject') { print(await call('mesh.' + area, { taskId: one('task', action), ...(area === 'reject' && options.reason ? { reason: options.reason } : {}) })); return 0; }
      if (area === 'pause' || area === 'resume') { print(await call('mesh.' + area, action ? { target: action } : {})); return 0; }
      if (area === 'resolve') {
        if (!action || !['completed', 'failed', 'retry'].includes(rest[0])) throw new Error('Use mesh resolve <task> completed | failed | retry [--note <text>]');
        print(await call('mesh.resolve', { taskId: action, outcome: rest[0], ...(options.note ? { note: options.note } : {}) }));
        return 0;
      }
      if (area === 'stopped') { print(await call('mesh.stopped', { taskId: one('task', action) })); return 0; }
      if (area === 'tasks') { print(await call('mesh.tasks', options.state ? { state: options.state } : {})); return 0; }
      if (area === 'log') { print(await call('mesh.log', { limit: Math.min(200, Math.max(1, Number(options.lines) || 40)) })); return 0; }
      throw new Error('Use devmate mesh setup | status | connector add <name> | connector revoke <id> | connector allow <id> <target>… | target add --project <p> --model <m> | policy set <target> --file <rules.json> | policy show [<target>] | phone pair | phone confirm | phone list | phone revoke <id> | approve <task> | reject <task> | pause [<target>] | resume [<target>] | resolve <task> completed|failed|retry | stopped <task> | tasks | log | send <connector> --kind <k> --subject <s> --body <text> | inbox | ack <seq>');
    }
    if (command === 'snapshot') { print(await client.snapshot()); return 0; }
    if (command === 'ui') {
      const url = await client.signInUrl();
      stdout.write(url + '\n');
      if (options.open) open(url);
      else stderr.write('Open this link in your browser within a minute; it works once. --open does it for you.\n');
      return 0;
    }
    if (command === 'operations' || command === 'help') {
      if (command === 'help') {
        const operation = (await client.call('operations.list', { name: positional[0] })).items[0];
        if (!operation) throw new Error(`Unknown operation: ${positional[0]}`);
        print(operation);
      } else print(await client.operations());
      return 0;
    }
    if (command === 'events') {
      const abort = new AbortController();
      const interrupt = () => abort.abort();
      process.once('SIGINT', interrupt);
      try { for await (const event of client.events({ signal: abort.signal })) print(event); }
      catch (error) { if (!abort.signal.aborted) throw error; }
      finally { process.off('SIGINT', interrupt); }
      return 0;
    }
    const operation = command === 'call' ? positional[0] : command;
    if (!operation || (command === 'call' ? positional.length !== 1 : positional.length !== 0)) throw new Error('Use call <operation> with one operation name');
    if (!operation.includes('.')) throw new Error('Unknown command: ' + operation + '. Run devmate help for the commands, or devmate operations for every operation.');
    print(await client.call(operation, await readCliInput(options, stdin), callOptions));
    return 0;
  } catch (error) {
    // A runtime that was started before an update has never heard of what the update brought.
    const stale = error.code === 'unknown_operation' ? olderRuntime(await running().catch(() => null)) : null;
    stderr.write(`${JSON.stringify({ ok: false, error: { code: error.code || 'CLI_ERROR', message: error.message + (stale ? '. ' + stale.detail + ' ' + stale.fix : '') } })}\n`);
    return 1;
  }
}

if (isProgram(import.meta.url, 'cli.mjs')) {
  const code = await main();
  // The program a browser starts ends when it is done, whatever it still holds open: the browser keeps its end of the
  // connection open for as long as this process lives, and a host that stayed would serve nobody.
  if (process.argv[2] === 'chrome-host') process.exit(code);
  process.exitCode = code;
}
