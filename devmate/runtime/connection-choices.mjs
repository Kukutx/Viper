// The ways a client in the cloud reaches DevMate, as they are offered to the owner: in "devmate setup" in a terminal and
// in "DevMate: Configure Connection" in VS Code. One list and one way to turn the answers into what is saved: both run
// the same command line (devmate connect, devmate relay setup) with what was answered, so the two cannot come apart.

export const CONNECTION_CHOICES = Object.freeze([
  { kind: 'quick', saved: 'cloudflare-quick', label: 'Cloudflare quick tunnel', description: 'No account, no domain, nothing to set up. Any MCP client. The address stays across restarts of DevMate, not across a restart of the computer' },
  { kind: 'relay', saved: 'ssh', label: 'Your own relay', description: 'A public Linux server of yours (SSH key login): an address that stays, with nothing of a third party in between. DevMate sets it up over SSH' },
  { kind: 'openai-tunnel', saved: 'openai-tunnel', label: 'OpenAI Secure MCP Tunnel', description: 'ChatGPT and Codex. Outbound only: no domain, no public address, an id that stays' },
  { kind: 'cloudflare', saved: 'cloudflare', label: 'Cloudflare Tunnel', description: 'Your own domain. Works with ChatGPT, Claude and any MCP client' },
  { kind: 'https', saved: 'external-https', label: 'Existing HTTPS reverse proxy', description: 'A proxy you already run' },
  { kind: 'ssh', saved: 'ssh', label: 'SSH reverse tunnel', description: 'A server of yours forwards its HTTPS address to this computer' },
  { kind: 'local', saved: 'local', label: 'Local only', description: 'No public connection: only clients on this computer' }
]);

const absolute = value => /^(?:[A-Za-z]:[\\/]|[\\/])/.test(String(value).trim()) ? null : 'Enter the absolute path of the program';
const hostName = value => /^(https?:\/\/)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d+)?(\/.*)?$/i.test(String(value).trim()) ? null : 'Enter a host name such as devmate.example.com';
const httpsAddress = value => { try { return new URL(String(value).trim()).protocol === 'https:' ? null : 'The address starts with https://'; } catch { return 'Enter the full address, for example https://devmate.example.com/mcp'; } };
const server = value => /^[A-Za-z_][A-Za-z0-9_.-]{0,63}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(String(value).trim()) ? null : 'Enter the login and the server as user@host, for example root@203.0.113.7';
const tunnel = value => /^tunnel_[A-Za-z0-9_-]+$/.test(String(value).trim()) ? null : 'The tunnel id begins with tunnel_';
const port = value => !String(value).trim() || (/^\d+$/.test(String(value).trim()) && Number(value) >= 1 && Number(value) <= 65535) ? null : 'A port is a number from 1 to 65535';

/**
 * What each way asks, in order. name: the answer's name; secret: typed hidden and stored as that credential, never
 * saved in the settings; optional: may be left empty; shown: what is filled in already (from the saved connection and
 * what was found on this computer), at: the saved connection, found: { cloudflared, ssh } as this computer has them,
 * exists: whether a program is at a path (a cloudflared the saved connection names and that is gone is not filled in:
 * accepted, it would be saved again and the connection could not start).
 */
export function connectionQuestions(kind, { at = {}, found = {}, exists = () => true } = {}) {
  const was = (savedKind, field) => at.kind === savedKind ? String(at[field] ?? '') : '';
  const there = (savedKind, field) => { const value = was(savedKind, field); return value && exists(value) ? value : ''; };
  if (kind === 'quick') return [{ name: 'executable', prompt: 'Absolute path of cloudflared. If it is not installed yet: winget install Cloudflare.cloudflared (Windows), brew install cloudflared (macOS)', shown: there('cloudflare-quick', 'executable') || there('cloudflare', 'executable') || found.cloudflared || '', check: absolute }];
  if (kind === 'relay') return [
    { name: 'target', prompt: 'The server and its login, as user@host (key login over SSH, as root or with sudo without a password)', shown: at.kind === 'ssh' && at.relay ? at.user + '@' + at.host : '', check: server },
    { name: 'domain', prompt: 'The name the relay answers under (its DNS record points at the server). Leave empty for a server you named by its IP address', optional: true, shown: at.kind === 'ssh' && at.relay && at.publicUrl && !/^https:\/\/\d+\.\d+\.\d+\.\d+\//.test(at.publicUrl) ? new URL(at.publicUrl).hostname : '', check: value => !String(value).trim() ? null : hostName(value) },
    { name: 'ssh-port', prompt: 'SSH port of the server (empty: 22)', optional: true, shown: at.kind === 'ssh' && at.relay && at.sshPort && at.sshPort !== 22 ? String(at.sshPort) : '', check: port },
    { name: 'identity', prompt: 'Key file for the login (empty: the SSH agent, or your default key)', optional: true, shown: at.kind === 'ssh' && at.relay ? String(at.identityFile || '') : '', check: value => !String(value).trim() ? null : absolute(value) },
    // (OpenSSH where it is not on the PATH: the relay is set up, and later reached, with that program.)
    { name: 'executable', prompt: 'Absolute path of the ssh program (empty: the one on the PATH)', optional: true, shown: at.kind === 'ssh' && at.relay ? there('ssh', 'executable') : '', check: value => !String(value).trim() ? null : absolute(value) }];
  if (kind === 'openai-tunnel') return [
    { name: 'tunnel-id', prompt: 'Tunnel ID from platform.openai.com → Settings → Tunnels', placeholder: 'tunnel_…', shown: was('openai-tunnel', 'tunnelId'), check: tunnel },
    { name: 'executable', prompt: 'Leave empty: DevMate connects to the tunnel itself. Only to use OpenAI\'s tunnel-client program instead, enter its absolute path', optional: true, shown: was('openai-tunnel', 'executable'), check: value => !String(value).trim() ? null : absolute(value) },
    { name: 'key', prompt: 'Runtime API key of the tunnel. Stored privately; leave empty to keep the stored one', secret: 'CONTROL_PLANE_API_KEY', optional: true }];
  if (kind === 'cloudflare') return [
    { name: 'host', prompt: 'Public hostname of your Cloudflare tunnel', placeholder: 'devmate.example.com', shown: at.kind === 'cloudflare' && at.publicUrl ? new URL(at.publicUrl).host : '', check: hostName },
    { name: 'executable', prompt: 'Absolute path of cloudflared', shown: there('cloudflare', 'executable') || there('cloudflare-quick', 'executable') || found.cloudflared || '', check: absolute },
    { name: 'token', prompt: 'Tunnel token from the Cloudflare dashboard. Stored privately; leave empty to keep the stored one', secret: 'CLOUDFLARE_TUNNEL_TOKEN', optional: true }];
  if (kind === 'https') return [{ name: 'url', prompt: 'Public HTTPS URL of the MCP endpoint', placeholder: 'https://devmate.example.com/mcp', shown: was('external-https', 'url'), check: httpsAddress }];
  if (kind === 'ssh') return [
    { name: 'url', prompt: 'Public HTTPS URL that your server forwards to this computer', placeholder: 'https://devmate.example.com/mcp', shown: at.kind === 'ssh' && !at.relay ? String(at.publicUrl || '') : '', check: httpsAddress },
    { name: 'host', prompt: 'SSH host name of that server', shown: at.kind === 'ssh' && !at.relay ? String(at.host || '') : '', check: value => String(value).trim() ? null : 'Enter the host name of the server' },
    { name: 'user', prompt: 'SSH user name', shown: at.kind === 'ssh' && !at.relay ? String(at.user || '') : '', check: value => /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(String(value).trim()) ? null : 'Enter the login name' },
    { name: 'executable', prompt: 'Absolute path of the ssh executable', shown: at.kind === 'ssh' ? String(at.executable || '') || found.ssh || '' : found.ssh || '', check: absolute },
    // (The port and the key file of the login are part of the connection: kept as they were saved, where they were.)
    { name: 'ssh-port', prompt: 'SSH port of that server (empty: 22)', optional: true, shown: at.kind === 'ssh' && !at.relay && at.sshPort && at.sshPort !== 22 ? String(at.sshPort) : '', check: port },
    { name: 'identity', prompt: 'Key file for the login (empty: the SSH agent, or your default key)', optional: true, shown: at.kind === 'ssh' && !at.relay ? String(at.identityFile || '') : '', check: value => !String(value).trim() ? null : absolute(value) }];
  return [];
}

/** Whether sign-in can be asked at this way's address: one that stays and is DevMate's own (not a relay, not a tunnel id). */
export const signInPossible = kind => ['cloudflare', 'https', 'ssh'].includes(kind);

/**
 * The command line that saves the answers: { args, secret } where secret is [name, value] to store after it succeeded
 * (a rejected connection leaves no credential behind). auth: 'oauth' or 'none' where signInPossible.
 */
export function connectionCommand(kind, answers = {}, { auth } = {}) {
  // What was answered is held to what each question takes, whoever asked it.
  for (const question of connectionQuestions(kind)) {
    const given = String(answers[question.name] ?? '').trim();
    if (!given && !question.optional) throw Object.assign(new Error(question.prompt + ': an answer is needed.'), { code: 'invalid_input' });
    const wrong = given && !question.secret ? question.check?.(given) : null;
    if (wrong) throw Object.assign(new Error(question.prompt + ': ' + wrong + '.'), { code: 'invalid_input' });
  }
  const value = name => String(answers[name] ?? '').trim();
  const optional = (name, flag = name) => value(name) ? ['--' + flag, value(name)] : [];
  const signIn = signInPossible(kind) && auth ? ['--auth', auth] : [];
  const secretOf = kind => { const asked = connectionQuestions(kind).find(question => question.secret); return asked && String(answers[asked.name] ?? '').trim() ? [asked.secret, String(answers[asked.name])] : null; };
  if (kind === 'relay') return { args: ['relay', 'setup', value('target'), ...optional('domain'), ...optional('ssh-port'), ...optional('identity'), ...optional('executable')], secret: null };
  if (kind === 'local') return { args: ['connect', 'local'], secret: null };
  if (kind === 'quick') return { args: ['connect', 'quick', ...optional('executable')], secret: null };
  if (kind === 'openai-tunnel') return { args: ['connect', 'openai-tunnel', '--tunnel-id', value('tunnel-id'), ...optional('executable')], secret: secretOf(kind) };
  if (kind === 'cloudflare') return { args: ['connect', 'cloudflare', '--url', 'https://' + value('host').replace(/^https?:\/\//, '').replace(/\/.*$/, '') + '/mcp', '--executable', value('executable'), ...signIn], secret: secretOf(kind) };
  if (kind === 'https') return { args: ['connect', 'https', '--url', value('url'), ...signIn], secret: null };
  if (kind === 'ssh') return { args: ['connect', 'ssh', '--url', value('url'), '--host', value('host'), '--user', value('user'), '--executable', value('executable'), ...optional('ssh-port'), ...optional('identity'), ...signIn], secret: null };
  throw new Error('Choose one of: ' + CONNECTION_CHOICES.map(choice => choice.kind).join(', '));
}

/**
 * Where the address goes in the clients in the cloud, said the same everywhere it is said. tunnel: what is given is a
 * tunnel id (OpenAI's tunnel), not an address. (The pages as they were in November 2026: the words on the buttons
 * change with the language and over time, the places and the order stay.)
 */
export function whereItGoes({ tunnel = false, signIn = false } = {}) {
  if (tunnel) return ['ChatGPT: open chatgpt.com/plugins, add one, choose "Add a custom MCP server", name it DevMate, choose the connection type "Tunnel", paste the tunnel ID, create it, then connect it.',
    'Claude.ai cannot use OpenAI\'s tunnel: for Claude set up an address (devmate setup --connection quick, or a relay) beside it.'];
  // With sign-in required on the address, each client is sent to DevMate's own sign-in page once, which asks for a code.
  if (signIn) return ['ChatGPT: open chatgpt.com/plugins, add one, choose "Add a custom MCP server", name it DevMate, paste the address as its URL, choose OAuth for authentication, tick that you understand the risk, create it, then connect it: DevMate\'s sign-in page opens and asks for a one-time code, which devmate login-code gives you.',
    'Claude.ai: Settings, Connectors, "Add custom connector", name it DevMate, paste the address, add it, then connect it: DevMate\'s sign-in page opens and asks for a one-time code from devmate login-code.'];
  return ['ChatGPT: open chatgpt.com/plugins, add one, choose "Add a custom MCP server", name it DevMate, paste the address as its URL, choose "No authentication", tick that you understand the risk, create it, then connect it.',
    'Claude.ai: Settings, Connectors, "Add custom connector", name it DevMate, paste the address, add it.'];
}
