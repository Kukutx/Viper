import { AdapterBase, JsonProcess, agentEnvironment, deferred, fail, modelName, optionalString, resolveAgentCommand, runCommand, summarize, textInput, usageLimit } from './common.mjs';
import { VERSION } from '../version.mjs';

// When the limit that is used up resets (seconds, as Codex says it): the latest reset of a window used up whole, or,
// where Codex says the limit was reached without saying which window, of any window. null where it did not say.
const resetOf = limits => {
  const windows = [limits?.primary, limits?.secondary].filter(window => Number.isFinite(window?.resetsAt));
  const spent = windows.filter(window => window.usedPercent >= 100);
  const chosen = spent.length ? spent : limits?.rateLimitReachedType ? windows : [];
  return chosen.length ? Math.max(...chosen.map(window => window.resetsAt)) : null;
};
// Why Codex says a limit was reached (RateLimitReachedType) where credits do not carry the account past it: the
// workspace's credits are used up, or a usage limit of the workspace is reached.
const NOT_BY_CREDITS = new Set(['workspace_owner_credits_depleted', 'workspace_member_credits_depleted', 'workspace_owner_usage_limit_reached', 'workspace_member_usage_limit_reached']);
// The limits of the account as Codex says them (RateLimitSnapshot), as a reading: its primary and secondary window (how
// much of each is used, how many minutes it spans and when it resets, in milliseconds; nothing it did not say), the
// limit it says was reached (rateLimitReachedType), and included usage it says the account may not use now
// (ordinaryUsageAllowed false, of account/rateLimits/read), each of these as a limit reached; and what carries turns on
// past a limit reached (goesOn): included usage Codex says is allowed (which it says is to be believed over percentages
// and reset times), or credits the account has (credits) that no spending limit (spendControlReached) and no limit of the
// workspace stops. null: nothing said so. whole: the windows as they are now (a snapshot: what account/rateLimits/read
// answers, with what Codex said since merged into it).
export function codexUsage(limits, { ordinaryUsageAllowed = null } = {}) {
  const windows = ['primary', 'secondary'].flatMap(id => {
    const window = limits?.[id];
    if (!window || typeof window !== 'object') return [];
    const used = Number(window.usedPercent), minutes = Number(window.windowDurationMins), { resetsAt } = usageLimit(window.resetsAt);
    return [{ id, ...(window.usedPercent != null && Number.isFinite(used) ? { usedPercent: Math.min(100, Math.max(0, used)) } : {}),
      ...(Number.isInteger(minutes) && minutes > 0 ? { minutes } : {}), ...(resetsAt ? { resetsAt } : {}) }];
  });
  const reached = typeof limits?.rateLimitReachedType === 'string' ? limits.rateLimitReachedType : null, credits = limits?.credits;
  if (reached) windows.push({ id: reached, status: 'rejected' });
  if (ordinaryUsageAllowed === false) windows.push({ id: 'ordinary_usage', status: 'rejected' });
  const goesOn = ordinaryUsageAllowed === true ? 'included usage allowed'
    : (credits?.hasCredits === true || credits?.unlimited === true) && limits.spendControlReached !== true && !NOT_BY_CREDITS.has(reached) ? 'credits available' : null;
  return { windows, whole: true, goesOn };
}
// A rolling update (account/rateLimits/updated) merged into the snapshot it updates: as the protocol has it, a value it
// leaves out or gives as null is not known to it and does not clear what was said before, of a window too. Of a window
// whose reset has passed (now: milliseconds), what was said is of the one before it, and is not kept: how much of the
// window is used, and when it resets.
const WINDOWS = new Set(['primary', 'secondary']);
const given = value => Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null && field !== undefined));
const over = (window, now) => Number.isFinite(window?.resetsAt) && window.resetsAt * 1000 <= now;
const current = (window, now) => { if (!over(window, now)) return window; const { usedPercent: _used, resetsAt: _reset, ...rest } = window; return rest; };
const merged = (snapshot, update, now) => {
  const next = { ...snapshot };
  for (const [key, value] of Object.entries(given(update))) next[key] = WINDOWS.has(key) && snapshot?.[key] && typeof value === 'object' ? { ...current(snapshot[key], now), ...given(value) } : value;
  return next;
};
// Whether a rolling update may change whether a limit is reached, which only a snapshot says (then it is asked for
// again, and decides: the protocol has percentages and reset times not taken as recovery, and what an update leaves null
// does not clear what was said): it says a limit is reached that the snapshot does not; a window that was not used up
// whole is now; or one that was used up has reset since, or it says less of it is used, or another reset.
const mayChange = (snapshot, update, now) => {
  if (typeof update.rateLimitReachedType === 'string' && update.rateLimitReachedType !== snapshot?.rateLimitReachedType) return true;
  return [...WINDOWS].some(id => {
    const was = snapshot?.[id], is = update[id] && typeof update[id] === 'object' ? update[id] : {};
    if (!(Number(was?.usedPercent) >= 100)) return Number(is.usedPercent) >= 100;
    return over(was, now) || (is.usedPercent != null && Number(is.usedPercent) < 100) || (is.resetsAt != null && is.resetsAt !== was.resetsAt);
  });
};

// CommandExecutionApprovalDecision and FileChangeApprovalDecision values of the stable
// app-server protocol. The server only lists per-request decisions (availableDecisions)
// for clients that opt into its experimental API, which this adapter does not. (Its cancel, a refusal that also ends the
// turn, is not offered as an answer of its own: every request of an agent has Cancel turn beside its answers.)
const DECISIONS = [['accept', 'Allow once'], ['acceptForSession', 'Allow for this session'], ['decline', 'Deny']]
  .map(([optionId, name]) => ({ optionId, name }));
const MCP_NAME = /^[A-Za-z0-9_-]+$/;
const INHERIT_HINT = 'To let delegated Codex sessions use the owner\'s MCP servers: providers.configure {provider:"codex", settings:{inheritMcpServers:true}}.';
const MAX_TRACKED_ITEMS = 200;

export class CodexAdapter extends AdapterBase {
  constructor(options) {
    super(options, { protocol: 'codex-app-server', process: 'session', resume: true, steer: true, approvals: true, input: true, mcp: true,
      nativeMultiAgent: true });
    this.childThreads = new Map();
    this.childTurns = new Map();
    this.finishedChildTurns = new Set();
    this.items = new Map();
    this.cancelling = false;
    // When the account's own limit resets (seconds) as the updates said that a read overruled, or null (see readUsage).
    this.saidReset = null;
  }
  async start({ sessionId, model } = {}) {
    if (this.state !== 'new') throw fail('already_started', 'Adapter already started');
    optionalString(sessionId, 'sessionId'); modelName(model);
    this.setState('starting');
    try {
      const command = await resolveAgentCommand('codex', this.options.command);
      this.assertOpen();
      // exactEnvironment: the environment is the one given, as it is (an agent of a Mesh task, meshAgentEnvironment).
      const env = this.options.exactEnvironment === true ? { ...this.options.env } : agentEnvironment('codex', this.options);
      const inherit = this.options.inheritMcpServers === true;
      const own = new Set((this.options.mcpServers || []).map(server => server.name));
      const args = ['app-server'];
      // What a delegated session is not to have of the owner's Codex, as configuration: its MCP servers, each
      // switched off by name (`mcp_servers={}` leaves configured servers in place), and the two features that bring
      // further ones. apps adds the account's connectors as one more server; plugins carry servers of their own,
      // which `codex mcp list` does not show.
      const withheld = { mcp_servers: {}, features: { apps: false, plugins: false } };
      if (!inherit) {
        const configured = await this.configuredMcpServers(command, env);
        // A server of the same name in Codex's own configuration would be merged with the one passed here, key by key.
        const clash = configured.find(name => own.has(name));
        if (clash) throw fail('mcp_isolation_failed', 'Codex has its own MCP server named "' + clash + '", the name of a server DevMate passes to a delegated session. Rename or remove it in Codex (codex mcp remove ' + clash + ').', { servers: [clash] });
        for (const name of configured) { args.push('-c', 'mcp_servers.' + name + '.enabled=false'); withheld.mcp_servers[name] = { enabled: false }; }
        for (const [feature, value] of Object.entries(withheld.features)) args.push('-c', 'features.' + feature + '=' + value);
        this.assertOpen();
      }
      // sandboxNetwork false (an agent of a Mesh task): the workspace sandbox is asked for no network. On Windows that does
      // not keep it from this computer's loopback (the Mesh gate checks what it reaches there). writableRoots: the only
      // folders it may write besides its working folder (none for a Mesh agent). windowsSandbox: the sandbox of Windows
      // (elevated: an account of its own). Each is said to the process, and to the thread, whose configuration takes the
      // place of the process's.
      const offline = this.options.sandboxNetwork === false, roots = this.options.writableRoots, windows = this.options.windowsSandbox;
      for (const value of sandboxOverrides(this.options)) args.push('-c', value);
      // ownContext false (an agent of a Mesh task): what the owner keeps for his own sessions stays out of this one: the
      // project's AGENTS.md (project_doc_max_bytes 0), the catalog of skills and the skills bundled with Codex, and the
      // tools and instructions of several agents. What the owner approved is all the agent is given. (Codex's global
      // AGENTS.md in CODEX_HOME has no switch: the thread says which instruction files it took, and a strict session
      // with any refuses to begin, below.)
      const withheldContext = this.options.ownContext === false ? { project_doc_max_bytes: 0, skills: { include_instructions: false, bundled: { enabled: false } }, agents: { enabled: false } } : null;
      if (withheldContext) args.push('-c', 'project_doc_max_bytes=0', '-c', 'skills.include_instructions=false', '-c', 'skills.bundled.enabled=false', '-c', 'agents.enabled=false', '-c', 'features.multi_agent=false');
      // approvalPolicy (an agent of a Mesh task: never): what the session may ask permission for. Never, it can ask for
      // nothing beyond its sandbox, so the sandbox's bounds hold for the whole task.
      const approvals = this.options.approvalPolicy || 'on-request';
      if (this.options.approvalPolicy) args.push('-c', 'approval_policy="' + approvals + '"');
      this.transport = new JsonProcess({ command, args, cwd: this.cwd, env, jsonrpc: false,
        onMessage: message => this.handle(message), onSpawn: pid => this.options.onProcess?.(pid),
        onDiagnostic: text => this.emit('diagnostic', { nativeMethod: 'stderr', text, delta: true }),
        onExit: result => {
          this.active?.reject(result.error || fail('process_exited', 'Codex exited before completion', { code: result.code, signal: result.signal }));
          this.exited(result);
        }
      });
      await this.transport.start();
      this.assertOpen();
      await this.request('initialize', { clientInfo: { name: 'devmate', title: 'DevMate', version: VERSION } });
      this.transport.notify('initialized', {});
      // The thread is told the same again. What a thread is given as configuration takes the place of what the
      // process was started with, table by table: with DevMate's own server named here and nothing else, Codex
      // 0.161.0 had every server that was switched off on the command line back and connected.
      const workspace = { ...(offline ? { network_access: false } : {}), ...(Array.isArray(roots) ? { writable_roots: roots } : {}) };
      const features = { ...(inherit ? {} : withheld.features), ...(withheldContext ? { multi_agent: false } : {}) };
      const config = { ...(Object.keys(features).length ? { features } : {}), ...(Object.keys(workspace).length ? { sandbox_workspace_write: workspace } : {}), ...(windows ? { windows: { sandbox: windows } } : {}), ...(withheldContext || {}) };
      const servers = { ...(inherit ? {} : withheld.mcp_servers), ...Object.fromEntries((this.options.mcpServers || []).map(server => [server.name, {
        command: server.command, args: server.args || [], enabled: true, ...(server.env ? { env: server.env } : {})
      }])) };
      if (Object.keys(servers).length) config.mcp_servers = servers;
      const params = { cwd: this.cwd, approvalPolicy: approvals, approvalsReviewer: 'user', sandbox: 'workspace-write',
        ...(model ? { model } : {}), ...(Object.keys(config).length ? { config } : {}) };
      // excludeTurns: a resumed thread returns its metadata, not its whole history on one line.
      const result = await this.request(sessionId ? 'thread/resume' : 'thread/start', sessionId ? { ...params, threadId: sessionId, excludeTurns: true } : params);
      this.sessionId = textInput(result?.thread?.id, 'thread.id');
      this.model = result.model || model || null;
      // What the thread says it took (Codex 0.171: instructionSources, approvalPolicy, sandbox): kept for whoever started it.
      this.settings = { instructionSources: result.instructionSources, approvalPolicy: result.approvalPolicy, sandbox: result.sandbox, multiAgentMode: result.multiAgentMode };
      if (withheldContext && this.options.strictIsolation === true && (!Array.isArray(result.instructionSources) || result.instructionSources.length))
        throw fail('instructions_loaded', Array.isArray(result.instructionSources) ? 'Codex gives this session instructions of its own (' + result.instructionSources.map(file => String(file).split(/[\\/]/).slice(-2).join('/')).join(', ') + '), which the owner did not approve, so it does not begin. A global AGENTS.md in CODEX_HOME has no switch to leave it out.' : 'Codex did not say which instruction files this session takes, so it does not begin.');
      // strictIsolation (an agent of a Mesh task, the gate's session): what the thread says it took is what it was given,
      // or it does not begin, before its first turn: approval, the sandbox, its network, the folders it may write.
      const loose = this.options.strictIsolation === true ? settingsProblem(this.settings, this.options) : null;
      if (loose) throw fail('session_settings', 'Codex did not take the settings this session was given (' + loose + '), so it does not begin.');
      if (!inherit) await this.assertMcpIsolation(own);
      this.assertOpen();
      this.setState('ready');
      return { sessionId: this.sessionId, model: this.model, capabilities: this.capabilities, settings: this.settings };
    } catch (error) { await this.close(); throw error; }
  }
  async configuredMcpServers(command, env) {
    const result = await runCommand(command, ['mcp', 'list', '--json'], { cwd: this.cwd, env, timeoutMs: this.options.requestTimeoutMs ?? 30000 });
    let servers;
    try { servers = JSON.parse(result.stdout); } catch {}
    if (result.code !== 0 || !Array.isArray(servers)) throw fail('mcp_isolation_failed',
      'Codex did not list its configured MCP servers, so they cannot be withheld from a delegated session. ' + INHERIT_HINT,
      { code: result.code, stderr: result.stderr.slice(-2000) });
    const names = servers.filter(server => server?.enabled !== false).map(server => server?.name);
    const unusable = names.find(name => typeof name !== 'string' || !MCP_NAME.test(name));
    if (unusable !== undefined) throw fail('mcp_isolation_failed', 'Codex MCP server ' + JSON.stringify(unusable) + ' cannot be switched off by name. ' + INHERIT_HINT);
    return names;
  }
  // What the started thread can actually reach, as the app-server itself reports it. strictIsolation (an agent of a
  // Mesh task): a session that cannot be checked completely does not begin, whether a page was refused or there were
  // more pages than are read.
  async assertMcpIsolation(own) {
    const reachable = [], strict = this.options.strictIsolation === true;
    const unverified = why => fail('isolation_unverified', 'It could not be confirmed which MCP servers this Codex session reaches (' + why + '), so it does not begin.');
    try {
      let cursor = null;
      for (let page = 0; page < 20; page++) {
        const result = await this.request('mcpServerStatus/list', { threadId: this.sessionId, detail: 'toolsAndAuthOnly', limit: 100, ...(cursor ? { cursor } : {}) });
        // A page that is not a list of servers (no data, an entry that names no server, a cursor that is neither null
        // nor text, an empty one, which ends nothing clearly) says nothing of what the session reaches.
        if (strict && (!Array.isArray(result?.data) || !(result.nextCursor == null || (typeof result.nextCursor === 'string' && result.nextCursor)))) throw unverified('Codex answered with a page that is not a list of servers');
        if (strict && result.data.some(server => !server || typeof server !== 'object' || typeof server.name !== 'string' || !server.name)) throw unverified('a server on the list has no name');
        for (const server of result?.data || []) {
          const usable = ['connected', 'starting'].includes(server.runtimeStatus) || Object.keys(server.tools || {}).length > 0;
          if (usable && !own.has(server.name)) reachable.push(server.name);
        }
        cursor = result?.nextCursor || null;
        if (!cursor) break;
      }
      if (cursor && strict) throw unverified('more than 20 pages');
    } catch (error) {
      if (strict && error.code !== 'isolation_unverified') throw unverified(error.code === 'request_timeout' ? 'Codex did not answer in time' : error.code === 'rpc_error' ? 'Codex refused the question: ' + String(error.message).slice(0, 200) : error.message);
      // Codex answers once every server of the session has started or failed. One that has not answered in time
      // leaves it unknown what the session reaches: said as that, not as a request that timed out.
      if (error.code === 'request_timeout') throw fail('mcp_isolation_failed', 'Codex did not say in time which MCP servers this session reaches (it answers once all of them have started), so it is not known that the owner\'s own servers are kept out of it. ' + INHERIT_HINT);
      // An app-server that does not answer this method cannot be asked; the overrides above still apply.
      if (error.code !== 'rpc_error') throw error;
      this.emit('diagnostic', { nativeMethod: 'mcpServerStatus/list', text: 'MCP isolation could not be verified: ' + error.message, delta: true });
      return;
    }
    if (reachable.length) throw fail('mcp_isolation_failed',
      'Codex still exposes MCP servers that DevMate did not provide: ' + reachable.join(', ') + '. ' + INHERIT_HINT, { servers: reachable });
  }
  request(method, params, timeout = this.options.requestTimeoutMs ?? 30000) { this.assertOpen(); return this.transport.request(method, params, timeout); }
  // The limits of the account as Codex says them when asked (account/rateLimits/read, which asks no model: all of them as
  // they are now): the snapshot the rolling updates are merged into from then on, told as a reading (usage). Returns it;
  // fails where Codex did not answer, or named no limit. One read at a time: asked while one is under way, its answer is
  // this one's too, and the rolling updates that come meanwhile wait for it, all of them together (causes: the ones it was
  // asked for). Answered: those are taken as they came, on top of it (takeLimits), and where any of them may change what
  // it says (mayChange), it is asked for once more, for all of those at once: however many come while it is asked, one
  // read follows. Not answered: what the limits are now is not known, and nothing is told for that: what was told stands,
  // and holds no longer than it said (a turn the limit refuses holds the target then, as ever). The updates are merged
  // into what is kept all the same (a turn the limit refuses takes when it resets from there), and the next one of the
  // account's own bucket asks again (unread).
  // (Where Codex answers below a limit that an update said was reached, its answer decides, and the update is not merged:
  // were the answer behind, the target is not held, and its next turn is tried. The limit refuses that turn
  // (usage_limit), which holds the target until the limit resets: that turn is what this costs. When it resets, as the
  // update said it (saidReset), is kept for that: a refused turn whose snapshot says no reset takes it from there, so
  // that the target is held until then, not for the Hub's default of 30 minutes, which can outlast a task's deadline.)
  readUsage(timeout = 5000, causes = []) {
    if (this.limitsAsked) return this.limitsAsked;
    const pending = this.limitsPending = [];
    this.limitsAsked = (async () => {
      await null;
      let reading = null;
      try { reading = this.readLimits(await this.request('account/rateLimits/read', {}, timeout)); }
      finally {
        this.limitsAsked = this.limitsPending = null;
        if (!reading) this.unread([...causes, ...pending]);
        else {
          const said = causes.filter(update => this.bucketOf(update) === this.limits.own).map(resetOf).filter(Number.isFinite);
          if (said.length) this.saidReset = Math.max(...said);
          const again = pending.filter(update => !this.takeLimits(update));
          if (again.length) this.readUsage(10000, again).catch(() => {});
        }
      }
      if (!reading) throw fail('usage_unknown', 'Codex named no usage limit of the account.');
      return reading;
    })();
    return this.limitsAsked;
  }
  // (Before any read was answered, the account's own bucket is taken to be the one Codex names "codex".)
  unread(updates) {
    this.limits = { ...(this.limits || { buckets: new Map(), own: 'codex', ordinaryUsageAllowed: null }), unread: true };
    for (const update of updates) {
      const id = this.bucketOf(update);
      if (id !== undefined) this.limits.buckets.set(id, merged(this.limits.buckets.get(id), update, Date.now()));
    }
  }
  // The limits of the account are counted in buckets (rateLimitsByLimitId, by limitId: "codex" for one). Its rateLimits
  // is the bucket Codex has always shown as its own (the protocol: "Backward-compatible single-bucket view; mirrors the
  // historical payload"), and that one is taken as what the target's turns count against. The others are quota aliases
  // of models (normalModelSlug), and the protocol does not say which of them a turn of the target's model falls under:
  // they are kept apart and decide nothing. Were one of them the bucket that counts, a turn it refuses is still refused,
  // and holds the target by its own error (usage_limit), which is what this costs; holding the target for a bucket its
  // turns do not count against could keep its tasks waiting until their deadline.
  readLimits(read) {
    const own = read?.rateLimits;
    if (!own || typeof own !== 'object') return null;
    const buckets = new Map(Object.entries(read.rateLimitsByLimitId && typeof read.rateLimitsByLimitId === 'object' ? read.rateLimitsByLimitId : {}).filter(([, snapshot]) => snapshot && typeof snapshot === 'object'));
    const id = own.limitId ?? (buckets.has('codex') ? 'codex' : null);
    buckets.set(id, own);
    this.limits = { buckets, own: id, ordinaryUsageAllowed: typeof read.ordinaryUsageAllowed === 'boolean' ? read.ordinaryUsageAllowed : null };
    return this.toldLimits();
  }
  toldLimits() {
    const reading = codexUsage(this.limits.buckets.get(this.limits.own), { ordinaryUsageAllowed: this.limits.ordinaryUsageAllowed });
    this.usage(reading);
    return reading;
  }
  // A rolling update of the limits (account/rateLimits/updated): merged into the latest account/rateLimits/read of this
  // session and told. The snapshot is asked for again instead (as the protocol says to do), and decides, before there is
  // one, where the last one was not answered, and where the update may change whether the account's own bucket is
  // reached (mayChange). One that comes while a read is under way waits for it (readUsage). One whose bucket is not known
  // (its limitId not given, where the read's has one) cannot be merged and is left out; one of another bucket is merged
  // and decides nothing.
  updatedLimits(update) {
    if (this.limitsAsked) { this.limitsPending.push(update); return; }
    if (!this.takeLimits(update)) this.readUsage(10000, [update]).catch(() => {});
  }
  // One update merged and told where it can be: false where the snapshot is to be asked for instead (see updatedLimits).
  takeLimits(update) {
    const id = this.limits ? this.bucketOf(update) : null, now = Date.now();
    if (id === undefined) return true;
    if (!this.limits || (id === this.limits.own && (this.limits.unread || mayChange(this.limits.buckets.get(id), update, now)))) return false;
    this.limits.buckets.set(id, merged(this.limits.buckets.get(id), update, now));
    if (id === this.limits.own) this.toldLimits();
    return true;
  }
  bucketOf(update) { return update.limitId ?? (this.limits.own === null ? null : undefined); }
  forgetTurn() {
    this.childThreads.clear(); this.childTurns.clear(); this.finishedChildTurns.clear(); this.items.clear();
  }
  async send({ text }) {
    this.requireReady(); textInput(text);
    this.cancelling = false;
    this.forgetTurn();
    this.finalAnswer = this.lastMessage = undefined;
    const wait = this.active = deferred(); this.setState('running');
    this.startingTurn = this.request('turn/start', { threadId: this.sessionId, input: [{ type: 'text', text }] });
    try {
      const response = await this.startingTurn;
      if (this.active === wait) this.turnId = textInput(response?.turn?.id, 'turn.id');
      return await wait.promise;
    } catch (error) {
      if (this.active === wait) {
        this.active = null; this.turnId = null; this.abortApprovals(); this.forgetTurn();
        if (error.code === 'rpc_error' && !this.transport.ended) this.setState('ready');
        else { this.setState('disconnected'); await this.transport.close(); }
      }
      throw error;
    } finally { this.startingTurn = null; }
  }
  async steer({ text }) {
    textInput(text); if (!this.active) throw fail('agent_not_running', 'No active turn');
    if (this.startingTurn) await this.startingTurn;
    return this.request('turn/steer', { threadId: this.sessionId, expectedTurnId: this.turnId, input: [{ type: 'text', text }] });
  }
  async cancel() {
    if (!this.active) return { requested: false };
    this.cancelling = true;
    this.abortApprovals();
    if (this.startingTurn) await this.startingTurn;
    if (!this.active) return { requested: false };
    await this.request('turn/interrupt', { threadId: this.sessionId, turnId: this.turnId });
    return { requested: true };
  }
  // What a started item is about, kept until its approval request names it by id.
  track(item) {
    const about = item?.type === 'commandExecution' ? { command: item.command }
      : item?.type === 'fileChange' && Array.isArray(item.changes) ? { paths: item.changes.map(change => change?.path).filter(path => typeof path === 'string') } : null;
    if (!about || typeof item.id !== 'string') return;
    if (this.items.size >= MAX_TRACKED_ITEMS) this.items.delete(this.items.keys().next().value);
    this.items.set(item.id, about);
  }
  describe(method, params) {
    const item = this.items.get(params.itemId) || {};
    const reason = params.reason ? '— ' + params.reason : '';
    if (method === 'item/commandExecution/requestApproval') {
      const command = params.command || item.command;
      return summarize(command ? 'Run: ' + command : params.networkApprovalContext?.host ? 'Network access to ' + params.networkApprovalContext.host : 'Run a command',
        params.cwd ? '(in ' + params.cwd + ')' : '', reason);
    }
    if (method === 'item/fileChange/requestApproval') {
      const paths = item.paths || [];
      return summarize('Change ' + (paths.length ? paths.slice(0, 3).join(', ') + (paths.length > 3 ? ' and ' + (paths.length - 3) + ' more' : '') : 'files'),
        params.grantRoot ? '(write access under ' + params.grantRoot + ')' : '', reason);
    }
    if (method === 'item/permissions/requestApproval') return summarize('Grant additional permissions', params.cwd ? '(in ' + params.cwd + ')' : '', reason);
    if (method === 'item/tool/requestUserInput') return summarize(params.questions?.[0]?.question || 'The agent asks a question',
      params.questions?.length > 1 ? '(and ' + (params.questions.length - 1) + ' more)' : '');
    return summarize(params.serverName ? params.serverName + ':' : '', params.message || 'An MCP server asks for input');
  }
  async handle(message) {
    const { method, params = {}, id } = message;
    // Native spawnAgent tool items are a second, published source of lineage
    // (CollabAgentToolCallThreadItem). Some app-server versions report the
    // tool before thread/started. Trust only a spawn emitted by an already
    // bound parent during the current root turn; ordinary sendMessage/list
    // tools cannot claim or register another thread.
    const collab = params.item;
    const collabFromRoot = collab?.senderThreadId === this.sessionId;
    const collabTurn = collabFromRoot ? this.turnId : this.childTurns.get(collab?.senderThreadId);
    if (this.active && !this.cancelling && ['item/started', 'item/completed'].includes(method) &&
        collab?.type === 'collabAgentToolCall' && collab.tool === 'spawnAgent' &&
        ['inProgress', 'completed'].includes(collab.status) &&
        params.threadId === collab.senderThreadId && collabTurn &&
        params.turnId === collabTurn &&
        (collabFromRoot || (this.childThreads.has(collab.senderThreadId) &&
           !this.finishedChildTurns.has(collab.senderThreadId))) &&
        Array.isArray(collab.receiverThreadIds)) {
      for (const childId of collab.receiverThreadIds) {
        if (typeof childId !== 'string' || !childId || childId === this.sessionId ||
            childId === collab.senderThreadId || (this.childThreads.has(childId) &&
            this.childThreads.get(childId) !== collab.senderThreadId)) continue;
        this.childThreads.set(childId, collab.senderThreadId);
      }
    }
    // Codex 0.161.0 App Server v2: thread/started carries thread.id and
    // thread.parentThreadId. It is the public native proof that this child
    // belongs to the bound root; neither a shared process nor a claimed
    // threadId alone grants a foreign thread access to DevMate approvals.
    if (method === 'thread/started' && this.active && !this.cancelling && this.sessionId) {
      const child = params.thread?.id;
      const parent = params.thread?.parentThreadId;
      if (child && child !== this.sessionId) {
        if (!parent || (parent !== this.sessionId && !this.childThreads.has(parent)) ||
            (this.childThreads.has(child) && this.childThreads.get(child) !== parent)) return;
        this.childThreads.set(child, parent);
      }
    }
    const nativeThreadId = params.threadId || (method === 'thread/started' ? params.thread?.id : null);
    if (nativeThreadId && this.sessionId && nativeThreadId !== this.sessionId && !this.childThreads.has(nativeThreadId)) {
      if (id !== undefined) this.transport.respondError(id, -32602, 'Request is outside this bound thread tree');
      return;
    }
    if (nativeThreadId && nativeThreadId !== this.sessionId) {
      if (method === 'thread/closed') {
        const descendants = new Set([nativeThreadId]);
        for (let grew = true; grew;) {
          grew = false;
          for (const [child,parent] of this.childThreads) {
            if (descendants.has(parent) && !descendants.has(child)) {
              descendants.add(child); grew = true;
            }
          }
        }
        for (const child of descendants) {
          this.childThreads.delete(child);
          this.childTurns.delete(child);
          this.finishedChildTurns.delete(child);
        }
      } else if (method === 'turn/completed') {
        this.finishedChildTurns.add(nativeThreadId);
      } else if (method === 'turn/started' && typeof params.turn?.id === 'string') {
        this.childTurns.set(nativeThreadId, params.turn.id);
        this.finishedChildTurns.delete(nativeThreadId);
      }
    }
    if (id !== undefined && method) return this.handleRequest(message);
    const isRoot = !nativeThreadId || nativeThreadId === this.sessionId;
    if (method === 'item/started') this.track(params.item);
    // ThreadItem.agentMessage carries the whole message and, when the provider says so, its phase.
    if (isRoot && this.active && method === 'item/completed' && params.item?.type === 'agentMessage' && typeof params.item.text === 'string' &&
        (!this.turnId || !params.turnId || params.turnId === this.turnId)) {
      this.lastMessage = params.item.text;
      if (params.item.phase === 'final_answer') this.finalAnswer = params.item.text;
    }
    const type = method === 'item/agentMessage/delta' ? 'message' : method?.startsWith('item/reasoning/') ? 'reasoning'
      : method?.startsWith('item/') ? 'tool' : method === 'error' ? 'error' : 'state';
    const itemId = params.itemId || params.item?.id, status = params.turn?.status || params.item?.status;
    this.emit(type, { nativeMethod: method, ...(nativeThreadId && !isRoot
      ? { nativeThreadId, nativeParentThreadId: this.childThreads.get(nativeThreadId), nativeSubagent: true } : {}),
      ...(typeof itemId === 'string' ? { itemId } : {}), ...(typeof params.item?.type === 'string' ? { itemType: params.item.type } : {}),
      ...(typeof status === 'string' ? { status } : {}),
      ...(method === 'error' ? { message: params.error?.message, willRetry: params.willRetry === true } : {}),
      ...(typeof params.delta === 'string' ? { text: params.delta, delta: true } : {}) }, message);
    if (isRoot && method === 'turn/started') this.turnId = params.turn?.id || this.turnId;
    if (method === 'account/rateLimits/updated' && params.rateLimits && typeof params.rateLimits === 'object') this.updatedLimits(params.rateLimits);
    if (isRoot && method === 'turn/completed' && this.active) {
      if (this.turnId && params.turn?.id !== this.turnId) return;
      const wait = this.active; this.active = null; this.abortApprovals(); this.forgetTurn();
      // The final answer of the turn; without a phase, its last assistant message.
      const text = this.finalAnswer ?? this.lastMessage;
      const result = { sessionId: this.sessionId, turnId: params.turn?.id, status: params.turn?.status, ...(typeof text === 'string' ? { text } : {}), native: params };
      this.turnId = null; this.setState('ready');
      // (The limits asked for as the turn went are told before it is over, so that they count for what comes next: an
      // update that came meanwhile can ask once more.)
      while (this.limitsAsked) await this.limitsAsked.catch(() => {});
      // A turn the usage limit of the account refused says so (usage_limit), with when that limit resets: as the limits
      // Codex said during the session have it, or as it says them when asked (which asks no model), or else as an update
      // said it that a read overruled (saidReset), where that is still to come.
      if (params.turn?.status === 'failed' && params.turn.error?.codexErrorInfo === 'usageLimitExceeded') {
        const own = () => this.limits?.buckets.get(this.limits.own);
        if (!resetOf(own())) await this.readUsage(10000).catch(() => null);
        const reset = resetOf(own()) ?? (this.saidReset !== null && this.saidReset * 1000 > Date.now() ? this.saidReset : null);
        wait.reject(fail('usage_limit', params.turn.error.message || 'Codex reached the usage limit of the account.', { ...result, quota: usageLimit(reset) }));
      } else if (params.turn?.status === 'failed') wait.reject(fail('turn_failed', params.turn.error?.message || 'Codex turn failed', result));
      else wait.resolve(result);
    }
  }
  async handleRequest(message) {
    const { method, params, id } = message;
    if (this.cancelling || !this.active || this.finishedChildTurns.has(params.threadId)) {
      // Never allow an approval without an active native turn. Codex may
      // deliver late requests after completion or cancellation.
      if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval')
        return this.transport.respond(id, { decision: 'decline' });
      if (method === 'item/permissions/requestApproval')
        return this.transport.respond(id, { permissions: {}, scope: 'turn' });
      if (method === 'item/tool/requestUserInput')
        return this.transport.respond(id, { answers: {} });
      if (method === 'mcpServer/elicitation/request')
        return this.transport.respond(id, { action: 'cancel', content: null });
      return this.transport.respondError(id, -32602, 'Turn was cancelled');
    }
    const isRoot = !params.threadId || params.threadId === this.sessionId;
    if (isRoot && params.turnId && params.turnId !== this.turnId)
      return this.transport.respondError(id, -32602, 'Stale root turn request');
    if (!isRoot && (!this.childTurns.has(params.threadId) ||
        this.childTurns.get(params.threadId) !== params.turnId))
      return this.transport.respondError(id, -32602, 'Unverified or stale native child turn');
    const request = { id: String(id), kind: method, summary: this.describe(method, params), details: params, native: message,
      threadId: params.threadId || this.sessionId, turnId: params.turnId || this.turnId };
    if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') {
      const choice = await this.decide({ ...request, options: DECISIONS });
      return this.transport.respond(id, { decision: choice?.optionId || 'decline' });
    }
    if (method === 'item/permissions/requestApproval') {
      const choice = await this.decide({ ...request,
        options: [{ optionId: 'allow', name: 'Allow requested permissions this turn' }, { optionId: 'deny', name: 'Deny' }] });
      return this.transport.respond(id, { permissions: choice?.optionId === 'allow' ? params.permissions : {}, scope: 'turn' });
    }
    if (method === 'item/tool/requestUserInput' || method === 'mcpServer/elicitation/request') {
      const response = await this.ask(request);
      if (method === 'mcpServer/elicitation/request') {
        const action = ['accept', 'decline', 'cancel'].includes(response?.action) ? response.action : 'cancel';
        return this.transport.respond(id, { action, content: action === 'accept' ? response.content : null });
      }
      // Codex takes the answers keyed by question id, each a list.
      const questions = Array.isArray(params.questions) ? params.questions : [], picked = AdapterBase.answersFor(questions, response);
      return this.transport.respond(id, { answers: picked ? Object.fromEntries(questions.map((question, index) => [question.id, { answers: picked[index] }]).filter(([, answer]) => answer.answers.length)) : {} });
    }
    this.transport.respondError(id, -32601, 'Unsupported Codex server request: ' + method);
  }
}

// How Codex is signed in with the environment it is given, as `codex login status` says: chatgpt (the subscription),
// api-key, or none. Nothing is sent to a model. What it printed is not kept: it can name part of a key.
/**
 * How what a thread says it took (thread/start: approvalPolicy, sandbox) differs from what it was given, or null where
 * it does not: its approval policy, the workspace sandbox, no network where none was given, and no folder to write
 * besides those it was given.
 */
export function settingsProblem(settings, options) {
  const sandbox = settings?.sandbox || {}, wanted = options.approvalPolicy || 'on-request';
  if (settings?.approvalPolicy !== wanted) return 'its approval policy is ' + JSON.stringify(settings?.approvalPolicy ?? null) + ', not ' + wanted;
  if (sandbox.type !== 'workspaceWrite') return 'its sandbox is ' + JSON.stringify(sandbox.type ?? null) + ', not the workspace sandbox';
  if (options.sandboxNetwork === false && sandbox.networkAccess !== false) return 'its sandbox may reach the network';
  if (Array.isArray(options.writableRoots)) {
    const given = new Set(options.writableRoots.map(String));
    if (!Array.isArray(sandbox.writableRoots) || sandbox.writableRoots.length !== given.size || sandbox.writableRoots.some(root => !given.has(String(root)))) return 'it may write in folders besides those it was given';
  }
  return null;
}// What a session's sandbox is given as configuration (-c): no network, no folder to write besides its own, the sandbox of
// Windows. The same for a Mesh session and for codex sandbox, which runs the Mesh gate's probe in that very sandbox.
export function sandboxOverrides(options) {
  return [...(options.sandboxNetwork === false ? ['sandbox_workspace_write.network_access=false'] : []),
    ...(Array.isArray(options.writableRoots) ? ['sandbox_workspace_write.writable_roots=' + JSON.stringify(options.writableRoots)] : []),
    ...(options.windowsSandbox ? ['windows.sandbox=' + JSON.stringify(options.windowsSandbox)] : [])];
}
export async function codexLogin({ command: override, env }) {
  const command = await resolveAgentCommand('codex', override);
  const result = await runCommand(command, ['login', 'status'], { env, timeoutMs: 30000 });
  const said = result.stdout + '\n' + result.stderr;
  return { method: result.code === 0 && /chatgpt/i.test(said) ? 'chatgpt' : result.code === 0 && /api key/i.test(said) ? 'api-key' : 'none' };
}
