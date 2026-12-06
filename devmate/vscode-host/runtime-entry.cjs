'use strict';

const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createHostClient } = require('../runtime/host-client.cjs');
// The ways in and what each asks are the command line's own (devmate setup asks the same), and what is answered is
// saved by its command: devmate connect, devmate relay setup.
const { CONNECTION_CHOICES, connectionCommand, connectionQuestions, signInPossible } = require('../runtime/connection-choices.mjs');
const { findCloudflared, findOnPath, startable } = require('../runtime/platform/tools.mjs');

const POLL_MS = 15_000;
const MAX_DIAGNOSTICS = 1000;
const DECLINED_KEY = 'devMate.declinedFolders';
const NOTIFIED_KEY = 'devMate.sharingNotified';
const ROUTE_KEY = 'devMate.announcedRoute';
const ROUTE_BROKEN = 'the public address does not reach this computer';
const ROUTE_WAITING = ['connecting', 'reconnecting', 'waiting for the new address to be known'];
// What devMate.shareFolders means for a folder nobody has decided about yet.
const SHARING = { readWrite: 'write', readOnly: 'read', ask: null, never: null };
const ACCESS_LABEL = { write: 'read and write', read: 'read only' };
const pathKey = value => process.platform === 'win32' ? value.toLowerCase() : value;
const samePath = (a, b) => pathKey(a) === pathKey(b);

// Every notification and every input box of this extension is shown through here. VS Code makes a link of
// "[label](address)" in the text of a notification, and a link that names a command runs it when it is clicked (its
// own code says so, and it was tried in 1.101). The text carries words that are not DevMate's: the first line of a
// task a client handed over, what an agent asks, the name of a folder or an agent, what a program or a server said.
// So no text that is shown can form such a link: a bracket that closes is never followed directly by one that
// opens. Everything else of a notification's text is shown as the characters it is.
// An input box reads what it asks, and what it says of an input, the same way (seen in the code of 1.101 and 1.133):
// both go through here as well, whatever they are made of today. A test holds every file of this folder to these
// functions (tests/repository-check.test.mjs).
function notifier(vscode) {
  const inert = text => typeof text === 'string' ? text.replace(/\]\(/g, '] (') : text;
  const notify = {};
  for (const name of ['showInformationMessage', 'showWarningMessage', 'showErrorMessage'])
    Object.defineProperty(notify, name, { get: () => typeof vscode.window[name] === 'function' ? (message, ...rest) => vscode.window[name](inert(message), ...rest) : undefined });
  const said = answer => typeof answer === 'string' ? inert(answer) : answer && typeof answer === 'object' ? { ...answer, message: inert(answer.message) } : answer;
  notify.showInputBox = (options = {}) => vscode.window.showInputBox({ ...options, ...(options.prompt === undefined ? {} : { prompt: inert(options.prompt) }),
    ...(typeof options.validateInput === 'function' ? { validateInput: async value => said(await options.validateInput(value)) } : {}) });
  return notify;
}

function createVscodeRuntimeEntry(vscode, { client: suppliedClient, clientFactory = createHostClient, clock = Date.now } = {}) {
  // This identity lives only inside one VS Code extension host (one editor
  // window). It never becomes a machine-wide "active workspace". Any number of
  // windows, other editors and the CLI share one runtime; each window keeps its
  // own folders and its own selected project.
  const windowId = randomUUID();
  let client, active = false, subscription, poll, refreshTimer, changes, output, statusBar, mcpChanged, memory;
  let refreshPromise, rerun = false, attachment = null, rememberedRoot = null, boundKey = '', boundGeneration = '', seenAt = 0;
  let state = { state: 'stopped', running: false }, contextTimer, publishedContext = '', asking = false, updating = false, servedMcp = '', pendingConnection = '', busy = false;
  const declined = new Set(), recoveries = [], announced = new Set();
  let route = null, routeFailingSince = 0, announcedRoute = '', shared = null;

  function folders() {
    const all = vscode.workspace.workspaceFolders || [];
    const trusted = vscode.workspace.isTrusted !== false && all.every(folder => folder.uri?.scheme === 'file');
    return { trusted, roots: trusted ? all.map(folder => ({
      root: folder.uri.fsPath, name: folder.name || folder.uri.fsPath
    })) : [] };
  }
  const settings = () => vscode.workspace.getConfiguration('devMate');
  // The local port where the owner set one (for the user, the workspace or the folder), else undefined.
  // (The setting has no number of its own: VS Code's Settings page drops a value equal to a default, so a default of
  // 8788 would make 8788 typed there no word at all. Empty, or null, is no port named.)
  const chosenPort = () => { const seen = settings().inspect?.('runtimePort'), set = [seen?.workspaceFolderValue, seen?.workspaceValue, seen?.globalValue].find(value => value !== undefined && value !== null); return set === undefined ? undefined : Number(set); };
  function treeItem(label, command, description = '', args) {
    const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
    item.description = description;
    if (command) item.command = { command, title: label, ...(args ? { arguments: args } : {}) };
    return item;
  }
  // How the route from the cloud is doing, as far as the runtime knows: first its connector, then the check that
  // goes out through the public address and must come back to this very runtime.
  const routeNote = () => {
    if (!route?.kind || route.kind === 'local') return '';
    const phase = route.phase || route.status;
    if (route.retryScheduled) return 'reconnecting';
    if (['starting', 'connecting'].includes(phase)) return 'connecting';
    if (phase && !['connected', 'relay-ready', 'configured', 'process-running'].includes(phase)) return 'connection ' + phase;
    const checked = route.verification;
    // A relay that does not list this computer's own address still serves the clients in the cloud: nothing to show.
    return !checked || checked.verified || checked.pending === 'not-listed' ? '' : checked.pending ? 'waiting for the new address to be known' : ROUTE_BROKEN;
  };
  // (Its own folder gone under it comes first: until it is started again, agents and the browser fail for no reason
  // that anything else would show.)
  const connectionNote = () => state.health?.filesGone ? 'its files were removed by an update, restart it' : state.health?.connection === 'failed' ? 'connection failed' : state.outdated ? 'older version running, restart to update'
    : pendingConnection && pendingConnection === state.record?.generation ? 'restart to apply the saved connection' : routeNote();
  const provider = {
    getTreeItem: item => item,
    getChildren() {
      // While nothing runs the view lists nothing, and the editor shows its welcome text with the Start button instead.
      // What can be done is in the title bar of the view and in the status bar menu, not in rows that pose as buttons.
      if (!state.running) return [];
      const items = [treeItem('Runtime', 'devMate.runtime.menu', [state.state, connectionNote()].filter(Boolean).join(', '))];
      for (const folder of attachment?.roots || []) {
        items.push(folder.projectId
          ? treeItem(folder.name, 'devMate.runtime.selectWorkspace', 'Shared, ' + (ACCESS_LABEL[folder.access] || 'shared') + (folder.projectId === attachment.selectedProjectId ? ' · this window' : ' · click to switch'), [folder.projectId])
          : treeItem(folder.name, 'devMate.runtime.registerFolder', folder.reason ? 'Not shared: ' + folder.reason : 'Not shared with DevMate — click to share', [folder.opened || folder.root]));
      }
      if (attachment?.roots.length) items.push(treeItem('Folder sharing…', 'devMate.runtime.registerFolder'));
      return items;
    }
  };
  let shownRunning;
  function report(error) { output?.appendLine(error?.message || String(error)); }
  const notify = notifier(vscode);
  async function showError(error) {
    report(error);
    const action = error?.code === 'NODE_REQUIRED' ? 'Open Settings' : error?.code === 'RUNTIME_STOPPED' ? 'Start DevMate'
      : /Port \d+ on 127\.0\.0\.1 is already used/.test(error?.message || '') ? 'Choose Another Port' : null;
    const picked = await notify.showErrorMessage(error?.message || String(error), ...(action ? [action] : []));
    if (picked === 'Open Settings') await vscode.commands.executeCommand?.('workbench.action.openSettings', 'devMate.nodeCommandPath');
    if (picked === 'Choose Another Port') await vscode.commands.executeCommand?.('workbench.action.openSettings', 'devMate.runtimePort');
    if (picked === 'Start DevMate') await vscode.commands.executeCommand?.('devMate.runtime.start');
  }
  function render() {
    if (statusBar) {
      const note = connectionNote();
      statusBar.text = (busy ? '$(sync~spin)' : state.running ? (ROUTE_WAITING.includes(note) ? '$(sync~spin)' : note ? '$(warning)' : '$(plug)') : state.crashed ? '$(warning)' : '$(circle-slash)') + ' DevMate';
      // (Said as what happened: a runtime that ended by itself is not one somebody stopped.)
      statusBar.tooltip = 'DevMate runtime: ' + (busy ? 'busy, it does not answer at the moment' : state.crashed ? 'stopped unexpectedly' : state.state) + (note ? ' (' + note + ')' : '') +
        (state.running && !note && route?.verification?.verified ? '\nReachable from the cloud: the public address was checked end to end' : '') +
        (state.running ? '\nPort ' + state.record?.port + (attachment?.selectedProjectId ? ''
          : attachment?.roots.some(folder => folder.projectId) ? '\nSeveral folders are shared: choose the one this window works in (DevMate: Select This Window Workspace)' : '\nThis window shares no folder') +
          '\nIt keeps running after this window closes, until you stop it' : '\nClick to start');
      statusBar.command = state.running ? 'devMate.runtime.menu' : 'devMate.runtime.start';
    }
    // The title bar of the view and its welcome text follow this.
    if (shownRunning !== state.running) { shownRunning = state.running; void Promise.resolve(vscode.commands.executeCommand?.('setContext', 'devMate.running', state.running === true)).catch(() => {}); }
    // Language-model features of the editor learn about the local MCP endpoint only while it exists.
    const serving = state.running ? String(state.record?.port) : '';
    if (serving !== servedMcp) { servedMcp = serving; mcpChanged?.fire(); }
    if (active) changes?.fire();
  }

  // What the user has in front of them: active file, selection, open files and
  // the diagnostics their language tooling already computed. Published to the
  // runtime on change so a connected model can see errors without running a build.
  function editorContext() {
    if (settings().get('shareEditorContext', true) === false) return { active: null, open: [], diagnostics: [] };
    const editor = vscode.window.activeTextEditor, document = editor?.document;
    const activeFile = document?.uri?.scheme === 'file' ? {
      file: document.uri.fsPath, languageId: document.languageId, dirty: document.isDirty === true, lineCount: document.lineCount,
      selection: { startLine: editor.selection.start.line, startCharacter: editor.selection.start.character,
        endLine: editor.selection.end.line, endCharacter: editor.selection.end.character },
      selectedText: editor.selection.isEmpty ? '' : document.getText(editor.selection).slice(0, 20001)
    } : null;
    const open = (vscode.workspace.textDocuments || []).filter(item => item.uri?.scheme === 'file' && !item.isClosed)
      .slice(0, 200).map(item => ({ file: item.uri.fsPath, dirty: item.isDirty === true }));
    // Each severity keeps its own share, so a flood of hints can never crowd out an error.
    const severities = ['error', 'warning', 'info', 'hint'], kept = { error: [], warning: [], info: [], hint: [] };
    for (const [uri, items] of vscode.languages?.getDiagnostics?.() || []) {
      if (uri.scheme !== 'file') continue;
      for (const item of items) {
        const severity = severities[item.severity] || 'info';
        if (kept[severity].length >= MAX_DIAGNOSTICS) continue;
        kept[severity].push({ file: uri.fsPath, severity, line: item.range.start.line,
          character: item.range.start.character, message: item.message, source: item.source,
          code: item.code && typeof item.code === 'object' ? item.code.value : item.code });
      }
    }
    // With several windows open, "the project in front of the user" is the one whose window has the focus.
    return { active: activeFile, open, diagnostics: severities.flatMap(severity => kept[severity]).slice(0, MAX_DIAGNOSTICS), focused: vscode.window.state?.focused !== false };
  }
  async function publishContext() {
    if (!active || !state.running || !attachment) return;
    const context = editorContext(), fingerprint = JSON.stringify(context);
    if (fingerprint === publishedContext) return;
    await client.call('window.context', { windowId, context });
    publishedContext = fingerprint;
  }
  function scheduleContext(delay = 400) {
    if (!active || contextTimer) return;
    contextTimer = setTimeout(() => { contextTimer = undefined; void publishContext().catch(report); }, delay);
  }
  function scheduleRefresh() {
    if (!active || refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      void refresh().catch(report);
    }, 75);
  }
  // An agent that waits for a decision is waiting for the person at this editor.
  function announce(event) {
    const data = event?.data, entity = data?.entity;
    // Sharing changed somewhere (the workbench, another window, the command line): show it now, not at the next poll.
    if (typeof data?.type === 'string' && data.type.startsWith('project.')) { seenAt = 0; scheduleRefresh(); return; }
    // The route from the cloud started or stopped working: the status bar says so now.
    if (data?.type === 'connection.verified') { scheduleRefresh(); return; }
    // The stream carries every project; only what happens in this window's own folders concerns the person at it. A
    // Mesh task, or a task a connected client hands over, is of no one window: see decideHere.
    const everywhere = data?.type === 'approval.created' && ['mesh', 'delegation'].includes(entity?.kind);
    if (!everywhere && !attachment?.roots.some(folder => folder.projectId && folder.projectId === data?.projectId)) return;
    if (!['approval.created', 'input.created'].includes(data?.type) || entity?.status !== 'pending' || announced.has(entity.id)) return;
    announced.add(entity.id);
    if (everywhere) { void decideHere(entity).catch(report); return; }
    // A task that a connected client handed to an agent has not begun: it is the task that waits, not an agent. Its
    // summary is the runtime's own sentence with every name in quotes that it closes: it is shown whole (it is short
    // by how it is made), where a cut could leave a name open.
    void Promise.resolve(notify.showInformationMessage?.(
      (data.type !== 'approval.created' ? 'An agent is asking you a question' : entity.kind === 'delegation' ? 'A connected client asks to run a task on your account' : 'An agent is waiting for your approval') +
        (typeof entity.summary === 'string' ? ': ' + entity.summary.slice(0, entity.kind === 'delegation' ? 600 : 200) : '.'), 'Open Workbench'))
      .then(picked => picked === 'Open Workbench' ? vscode.commands.executeCommand?.('devMate.runtime.open') : undefined).catch(report);
  }
  // A Mesh task, or a task a connected client hands over, waits for the owner wherever they are: every window hears of
  // it, and the one the runtime picks (the first to ask, a window in focus a moment before the others) shows it once,
  // with the answer in it. The summary is the runtime's own sentence, shown whole as above.
  async function decideHere(entity) {
    if (vscode.window.state?.focused === false) await new Promise(resolve => setTimeout(resolve, 1000));
    if (!active || !(await client.call('approval.notice', { id: entity.id }, { scoped: false }))?.show) return;
    const picked = await notify.showInformationMessage?.((entity.kind === 'mesh' ? 'A Mesh task waits for you' : 'A connected client asks to run a task on your account') +
      (typeof entity.summary === 'string' ? ': ' + entity.summary.slice(0, 600) : '.'), 'Run Once', 'Don\'t Run');
    if (picked !== 'Run Once' && picked !== 'Don\'t Run') return;
    try {
      await client.call('approval.resolve', { id: entity.id, optionId: picked === 'Run Once' ? 'allow_once' : 'deny' }, { scoped: false });
      vscode.window.setStatusBarMessage?.('DevMate: ' + (picked === 'Run Once' ? 'the task runs once' : 'the task does not run'), 5000);
    } catch (error) {
      // Answered meanwhile (in the workbench, another window), or no longer waiting: said, not thrown at the person.
      report(error);
      await notify.showInformationMessage?.('DevMate could not take that answer: ' + (error?.message || String(error)));
    }
  }
  function renewSubscription() {
    subscription?.dispose();
    subscription = client.subscribe(announce, error => {
      report(error);
      // The restarted service does not know this extension-host window yet.
      // Reattach on a bounded failure rather than waiting for the next poll.
      scheduleRefresh();
    }, scheduleRefresh, { scoped: false });
  }
  function adopt(next, fingerprint, generation) {
    attachment = next;
    rememberedRoot = selectedFolder(next);
    boundKey = fingerprint;
    boundGeneration = generation;
    seenAt = clock();
    // A new attachment starts without editor state; publish it again.
    publishedContext = '';
    scheduleContext(0);
    // A window with several shared folders has no selection until its user chooses, and still hears about every one of
    // them; a window that shares none still hears of what is of no one folder (announce).
    renewSubscription();
  }
  // The selected folder as this window spells it, which is how it is found again after a runtime restart.
  function selectedFolder(value) {
    const folder = value?.roots?.find(root => root.projectId && root.projectId === value.selectedProjectId);
    return folder ? folder.opened || folder.root : null;
  }
  // The editor ships its own ripgrep. Offering it to the runtime means that finding and
  // searching files works without installing anything; a ripgrep on PATH still comes first.
  function bundledTools() {
    const app = vscode.env?.appRoot;
    if (typeof app !== 'string' || !app) return {};
    // Newer editors keep one folder per platform and processor; only the one for this machine is right.
    const name = process.platform === 'win32' ? 'rg.exe' : 'rg', target = process.platform + '-' + process.arch;
    const rg = ['node_modules.asar.unpacked', 'node_modules'].flatMap(modules => [
      path.join(app, modules, '@vscode', 'ripgrep-universal', 'bin', target, name),
      path.join(app, modules, '@vscode', 'ripgrep', 'bin', name)
    ]).find(file => fs.statSync(file, { throwIfNoEntry: false })?.isFile());
    return rg ? { tools: { rg } } : {};
  }
  // chosen: the person at this window decided, as opposed to the default applying. Only that shares a folder taken out earlier.
  async function attach(info, register = {}, chosen = false) {
    const selectedRoot = rememberedRoot && info.roots.some(root => samePath(root.root, rememberedRoot)) ? rememberedRoot : undefined;
    return client.call('window.attach', { windowId, title: vscode.workspace.name || 'VS Code window', trusted: info.trusted,
      roots: info.roots.map(root => register[root.root] ? { ...root, register: register[root.root], ...(chosen ? { chosen: true } : {}) } : root),
      ...(selectedRoot ? { selectedRoot } : {}), ...bundledTools() });
  }
  // Folder sharing. By default a trusted folder opened in this editor is shared with
  // connected AI clients, read and write, and the window says so once. The owner can
  // change that for a folder at any time (read only, or not shared) and can change the
  // default with the devMate.shareFolders setting. An untrusted workspace is never shared.
  const sharingMode = () => { const mode = settings().get('shareFolders', 'readWrite'); return Object.hasOwn(SHARING, mode) ? mode : 'readWrite'; };
  const recalled = key => new Set(memory?.get(key, []) || []);
  const isDeclined = root => declined.has(pathKey(root)) || recalled(DECLINED_KEY).has(pathKey(root));
  async function decline(root, persist) {
    declined.add(pathKey(root));
    if (persist) await memory?.update(DECLINED_KEY, [...recalled(DECLINED_KEY).add(pathKey(root))]);
  }
  async function undecline(root) {
    declined.delete(pathKey(root));
    const kept = recalled(DECLINED_KEY);
    if (kept.delete(pathKey(root))) await memory?.update(DECLINED_KEY, [...kept]);
  }
  const spelled = folder => folder.opened || folder.root;
  async function bindWindow(generation) {
    const info = folders(), fingerprint = JSON.stringify(info);
    if (attachment && boundKey === fingerprint && boundGeneration === generation && clock() - seenAt < 60_000) return;
    if (attachment && boundKey === fingerprint && boundGeneration === generation) {
      try {
        // The answer carries what is shared now: access changed or a folder taken out elsewhere shows up here.
        const view = await client.call('window.heartbeat', {windowId});
        if (Array.isArray(view?.roots)) { attachment = view; rememberedRoot = selectedFolder(view) || rememberedRoot; }
        seenAt = clock();
        return;
      } catch (error) {
        if (error.code !== 'window_missing') throw error;
      }
    }
    // What this window shares on its own: every folder its owner has not taken out, at the default access.
    const access = SHARING[sharingMode()];
    const register = access ? Object.fromEntries(info.roots.filter(root => !isDeclined(root.root)).map(root => [root.root, access])) : {};
    adopt(await attach(info, register), fingerprint, generation);
    void settleSharing().catch(report);
  }
  async function shareFolder(root, access) {
    const info = folders();
    const folder = info.roots.find(item => samePath(item.root, root));
    if (!folder) throw new Error('This folder is not open in this window.');
    await undecline(folder.root);
    adopt(await attach(info, { [folder.root]: access }, true), JSON.stringify(info), boundGeneration);
    render();
  }
  async function settleSharing() {
    if (!active || !attachment || typeof notify.showInformationMessage !== 'function') return;
    if (sharingMode() === 'ask') return askSharing();
    // Sharing by default is never silent: each shared folder is named once, with the way to change it.
    const told = recalled(NOTIFIED_KEY);
    for (const folder of attachment.roots.filter(item => item.projectId && !told.has(pathKey(spelled(item))))) {
      // Said once, with the first folder: closing the editor does not end what was started here.
      const first = told.size === 0;
      told.add(pathKey(spelled(folder)));
      await memory?.update(NOTIFIED_KEY, [...told]);
      void Promise.resolve(notify.showInformationMessage('DevMate shares "' + folder.name + '" with connected AI clients (' + (ACCESS_LABEL[folder.access] || 'shared') + ').' +
        (first ? ' DevMate keeps running after you close this window, until you stop it (DevMate: Stop DevMate Runtime).' : ''), 'Change…'))
        .then(picked => picked === 'Change…' ? changeSharing(spelled(folder)) : undefined).catch(report);
    }
  }
  async function askSharing() {
    if (asking) return;
    const pending = attachment.roots.filter(folder => !folder.projectId && !isDeclined(spelled(folder)));
    if (!pending.length) return;
    asking = true;
    try {
      for (const folder of pending) {
        const answer = await notify.showInformationMessage(
          'Let AI clients connected to DevMate work in "' + folder.name + '"? They can then read its files' +
          ', and with write access change them and run commands.', 'Read and write', 'Read only', 'Don\'t share');
        if (!active) return;
        if (answer === 'Read and write' || answer === 'Read only') await shareFolder(spelled(folder), answer === 'Read only' ? 'read' : 'write');
        // "Don't share" is remembered for this workspace; closing the notification only postpones the question.
        else await decline(spelled(folder), answer === 'Don\'t share');
      }
    } finally { asking = false; }
  }
  // The owner's later word on one folder of this window: read and write, read only, or not shared.
  async function changeSharing(root) {
    if (!attachment) {
      if (state.running) await notify.showInformationMessage?.('DevMate could not read the folders of this window. The "DevMate Runtime" output channel has the reason.');
      else if (await notify.showInformationMessage?.('DevMate is not running.', 'Start DevMate') === 'Start DevMate') await vscode.commands.executeCommand?.('devMate.runtime.start');
      return;
    }
    // Decide on what is true now, not on what this window last saw.
    const live = await client.call('window.heartbeat', {windowId}).catch(() => null);
    if (Array.isArray(live?.roots)) attachment = live;
    let folder = root ? attachment.roots.find(item => samePath(spelled(item), root) || samePath(item.root, root)) : null;
    if (!folder) {
      if (!attachment.roots.length) { await notify.showInformationMessage?.('This window has no local folder open.'); return; }
      folder = attachment.roots.length === 1 ? attachment.roots[0] : (await vscode.window.showQuickPick(attachment.roots.map(item => (
        { label: item.name, description: item.projectId ? 'Shared, ' + (ACCESS_LABEL[item.access] || 'shared') : 'Not shared', folder: item })), { placeHolder: 'Which folder of this window?' }))?.folder;
      if (!folder) return;
    }
    const current = folder.projectId ? folder.access || 'write' : 'none';
    const choice = await vscode.window.showQuickPick([
      { label: 'Read and write', description: 'AI clients can read and change files and run commands', access: 'write' },
      { label: 'Read only', description: 'AI clients can read and search, nothing else', access: 'read' },
      { label: 'Do not share', description: 'AI clients cannot reach this folder', access: 'none' }
    ].map(item => item.access === current ? { ...item, description: item.description + ' — current' } : item),
    { placeHolder: 'What may connected AI clients do in "' + folder.name + '"?' });
    if (!choice || choice.access === current) return;
    if (choice.access === 'none') {
      const confirmed = await notify.showWarningMessage('Stop sharing "' + folder.name + '" with AI clients?',
        { modal: true, detail: 'Its files are not touched. DevMate\'s own records for this folder (tasks, agent sessions and the history of changes made through DevMate) are removed.' }, 'Stop sharing');
      if (confirmed !== 'Stop sharing') return;
      // A decision about sharing is the owner's, whichever project this window currently works on.
      await client.call('project.remove', { id: folder.projectId }, { scoped: false });
      await decline(spelled(folder), true);
    } else if (!folder.projectId) return shareFolder(spelled(folder), choice.access);
    else await client.call('project.update', { id: folder.projectId, access: choice.access }, { scoped: false });
    boundKey = '';
    await refresh();
  }
  // How much a client connected as the owner may decide: guarded (the default) or full access.
  async function accessProfile() {
    const current = (await client.call('access.read', {}, { scoped: false })).profile;
    const choice = await vscode.window.showQuickPick([
      { label: 'Guarded', description: 'You share folders, lift credential-file protection and answer agents at this computer', profile: 'guarded' },
      { label: 'Full access', description: 'Your connected AI client does all of that and, on Windows, reads the windows on your screen; agent permission requests are granted automatically', profile: 'full' }
    ].map(item => item.profile === current ? { ...item, description: item.description + ' — current' } : item),
    { placeHolder: 'What may an AI client connected as you decide?' });
    if (!choice || choice.profile === current) return current;
    if (choice.profile === 'full') {
      const confirmed = await notify.showWarningMessage('Give connected AI clients full access?',
        { modal: true, detail: 'A client connected as you can then share any folder of this computer, read credential files such as .env, set up capability engines and answer what a delegated agent asks. ' +
          'What a delegated agent asks permission for is granted automatically. Keep your MCP address private, or require sign-in. You can switch back at any time.' }, 'Switch on full access');
      if (confirmed !== 'Switch on full access') return current;
    }
    await client.call('access.update', { profile: choice.profile }, { scoped: false });
    vscode.window.setStatusBarMessage?.('DevMate: ' + (choice.profile === 'full' ? 'full access is on' : 'guarded profile'), 5000);
    return choice.profile;
  }
  // A runtime that vanished without a clean stop is started again when this
  // editor is set to keep it up. An explicit stop is respected: it leaves no trace to recover from.
  async function recover() {
    if (!state.crashed || !settings().get('autoStart', false) || !folders().roots.length) return;
    const now = clock();
    while (recoveries.length && now - recoveries[0] > 600_000) recoveries.shift();
    if (recoveries.length >= 3) return;
    recoveries.push(now);
    report(new Error('The DevMate runtime stopped unexpectedly; starting it again.'));
    await client.start();
    state = await client.status();
  }
  // A runtime older than this extension is restarted into this version by itself, at a moment nothing runs in it: until
  // then each look asks again, and the menu offers the restart. Several windows see it at once: each restarts only the
  // runtime it saw, and one that another window restarted already is left as it is.
  async function updateWhenIdle() {
    if (!state.outdated || updating) return;
    updating = true;
    try {
      const seen = state.record?.generation, from = state.record?.version;
      if (await client.underway()) return;
      await client.restart({ generation: seen });
      vscode.window.setStatusBarMessage?.('DevMate: the runtime was updated from ' + (from || 'an older version') + ' to ' + state.host?.version + '.', 8000);
      await refresh();
    } catch (error) { if (error.code !== 'RUNTIME_CHANGED') throw error; }
    finally { updating = false; }
  }
  // The moment a client in the cloud can connect is when a route was checked end to end under an address nobody was
  // told yet, and a quick tunnel has a new one after every start. It is said once, by the window that sees it first.
  // What is remembered is a fingerprint, never the address: the address of a quick tunnel ends in its key.
  async function announceRoute() {
    const checked = route?.verification, address = route?.publicUrl || route?.url;
    if (!address || !checked || checked.pending || typeof notify.showInformationMessage !== 'function') { routeFailingSince = 0; return; }
    if (checked.verified) routeFailingSince = 0;
    else {
      // A route is also checked while its connector is still starting: one failed check is not news yet.
      if (routeNote() !== ROUTE_BROKEN) { routeFailingSince = 0; return; }
      routeFailingSince ||= clock();
      if (clock() - routeFailingSince < 20_000) return;
    }
    const id = createHash('sha256').update(address).digest('hex').slice(0, 16), mark = id + (checked.verified ? ':verified' : ':failed');
    const before = shared?.get(ROUTE_KEY, '') || announcedRoute;
    if (before === mark || announcedRoute === mark) return;
    announcedRoute = mark;
    await shared?.update(ROUTE_KEY, mark);
    if (!checked.verified) {
      const picked = await notify.showWarningMessage('DevMate: ' + ROUTE_BROKEN + (checked.reason ? ' (' + String(checked.reason).slice(0, 200) + ')' : '') +
        // Where the check got no answer at all, that is what is known, and a client in the cloud comes another way.
        // Where it was answered (by another runtime, or with a refusal) the address is not this computer's for anyone.
        (checked.reachable ? '. Run the doctor for what to do.' : ', asked from this computer itself. A client in the cloud such as ChatGPT may still get through: try it there, or run the doctor.'), 'Run Doctor');
      if (picked === 'Run Doctor') await doctor();
    } else if (!before.startsWith(id + ':')) {
      // The same address working again is shown in the status bar and needs nothing from the person.
      const picked = await notify.showInformationMessage(route.temporaryAddress
        ? 'DevMate can be reached from the cloud at a new address. Give it to your client (ChatGPT, Claude). A quick tunnel keeps its address across restarts of DevMate; it gets a new one after a stop or a restart of the computer.'
        : 'DevMate can be reached from the cloud: its public address was checked end to end.', 'Copy Address');
      if (picked === 'Copy Address') await copyMcpUrl();
    }
  }
  async function refreshOnce() {
    if (!active) return state;
    const observed = await client.status();
    if (!active) return observed;
    // A runtime that holds its instance and did not answer within a moment is busy, not gone (a long step, a computer
    // under load). The window stays as it is until it answers again or its process is gone: taken for stopped, the
    // window let go of its folders and the editor's own tools lost the endpoint, for the length of one look.
    // (One that answers that it is stopping, or is still starting, is not busy: it says what it does.)
    busy = !observed.running && observed.processAlive === true && observed.state === 'unavailable' && state.running === true;
    if (busy) { render(); return state; }
    state = observed;
    if (!state.running) await recover().catch(report);
    route = state.running ? await client.call('connection.status', {}, { scoped: false }).catch(() => null) : null;
    if (state.running) {
      void announceRoute().catch(report);
      // A problem with this window's folders is reported, and the window still shows the runtime it is connected to.
      try { await bindWindow(state.record?.generation || 'injected-runtime'); }
      catch (error) { render(); throw error; }
      if (!subscription) renewSubscription();
      void updateWhenIdle().catch(report);
    } else {
      attachment = null;
      boundGeneration = '';
      boundKey = '';
      subscription?.dispose();
      subscription = null;
    }
    render();
    return state;
  }
  async function refresh() {
    if (refreshPromise) { rerun = true; return refreshPromise; }
    refreshPromise = (async () => {
      do { rerun = false; await refreshOnce(); } while (active && rerun);
      return state;
    })().finally(() => { refreshPromise = null; });
    return refreshPromise;
  }
  async function selectWorkspace(projectId) {
    if (!projectId) {
      const selected=await vscode.window.showQuickPick(
        (attachment?.roots||[]).filter(folder=>folder.projectId).map(folder=>({label:folder.name,description:folder.root,projectId:folder.projectId})),
        {placeHolder:'Choose this VS Code window workspace'});
      if (!selected) return;
      projectId=selected.projectId;
    }
    if (!attachment?.roots.some(folder => folder.projectId === projectId)) throw new Error('Select a folder belonging to this VS Code window.');
    attachment = await client.call('window.select', {windowId,projectId});
    rememberedRoot = selectedFolder(attachment);
    renewSubscription();
    await refresh();
  }
  async function showOperations(invoke) {
    const result = await client.operations();
    const selected = await vscode.window.showQuickPick(
      result.items.map(operation => ({label:operation.name,description:operation.description || '',operation})),
      { placeHolder: invoke ? 'Choose a DevMate operation' : 'Discover every DevMate operation' }
    );
    if (!selected) return;
    if (!invoke) {
      output.appendLine(JSON.stringify(selected.operation,null,2));output.show();return;
    }
    const raw = await notify.showInputBox({title:selected.label,prompt:'JSON object input',value:'{}'});
    if (raw === undefined) return;
    let input;
    try { input = JSON.parse(raw); } catch { throw new Error('The input is not valid JSON.'); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Input must be a JSON object');
    const value = await client.call(selected.label,input);
    output.appendLine(JSON.stringify(value,null,2));output.show();
    await refresh();
  }
  async function doctor() {
    const result = await client.call('runtime.doctor', {});
    output.appendLine('DevMate ' + result.version + ' — ' + result.status);
    for (const item of result.checks) {
      output.appendLine('[' + item.status + '] ' + item.id + ': ' + item.detail);
      if (item.fix && item.status !== 'ok') output.appendLine('    -> ' + item.fix);
    }
    output.show();
    return result;
  }
  async function copyMcpUrl() {
    const connection = await client.call('connection.status', {});
    // A quick tunnel without an address has nothing a client in the cloud could use, and the local address is not it.
    if (connection.kind === 'cloudflare-quick' && !connection.publicUrl) {
      await notify.showInformationMessage('The quick tunnel has not been given its address yet. Try again in a few seconds; "DevMate: Doctor" shows what the tunnel says.');
      return;
    }
    const value = connection.publicUrl || connection.url || connection.tunnelId || await client.mcpUrl();
    await vscode.env.clipboard.writeText(value);
    await notify.showInformationMessage(connection.tunnelId ? 'Copied the tunnel ID. In ChatGPT choose the Tunnel connection type.'
      : connection.publicUrl || connection.url ? 'Copied the public MCP URL.' + (connection.temporaryAddress ? ' It ends in a key that stays until you ask for a new address: give it to your own client only.' : '') +
          (connection.remoteMcpVerified === false ? ' It has not been checked end to end yet: "DevMate: Doctor" says whether it reaches this computer.' : '')
        // In a remote window the extension, and with it DevMate, runs on the remote computer.
        : 'Copied the local MCP URL' + (vscode.env.remoteName ? ' of the remote computer this window works on (' + vscode.env.remoteName + '); it answers there, not on this computer' : '') +
          '. A client on this computer is also given a credential of its own (the address alone is refused): "DevMate: Add to Claude Code, Codex or Claude Desktop" does both. Cloud clients need a public connection: run "DevMate: Configure Connection".');
    return value;
  }
  async function loginCode() {
    const configured = await client.call('settings.read', {});
    if ((configured.active || configured.saved)?.auth?.mode !== 'oauth') {
      const picked = await notify.showInformationMessage('Sign-in is off for this DevMate, so there is no code to copy. To require sign-in, configure the connection and choose "Require sign-in".', 'Configure Connection');
      if (picked === 'Configure Connection') await vscode.commands.executeCommand?.('devMate.runtime.configureConnection');
      return;
    }
    const issued = await client.call('auth.code.create', {});
    await vscode.env.clipboard.writeText(issued.code);
    await notify.showInformationMessage('Copied a one-time sign-in code. Paste it on the DevMate authorization page; it expires in 10 minutes.');
  }
  // DevMate as an MCP server of Claude Code, Codex or Claude Desktop on this computer, added or taken out here (what
  // `devmate client add|remove` does, run with the Node this window uses for DevMate).
  const CLIENT_APPS = { 'claude-code': 'Claude Code', codex: 'Codex', 'claude-desktop': 'Claude Desktop' };
  async function clients() {
    const { clients: found } = await client.command(['client']);
    const picked = await vscode.window.showQuickPick(found.map(item => {
      const remove = item.registered && !item.stale, app = CLIENT_APPS[item.client] || item.client;
      return { label: (remove ? 'Remove DevMate from ' : 'Add DevMate to ') + app + (item.stale ? ' again' : ''), detail: item.file, client: item.client, app, remove,
        description: item.stale ? 'added, but what starts it there is gone' : remove ? 'added' : item.elsewhere ? 'its devmate entry is not this DevMate\'s: it would be replaced' : item.problem ? 'its settings cannot be read' : '' };
    }), { placeHolder: 'DevMate as an MCP server of the AI clients on this computer', ignoreFocusOut: true });
    if (!picked) return;
    if (picked.remove && await notify.showWarningMessage('Remove DevMate from ' + picked.app + '?', { modal: true }, 'Remove') !== 'Remove') return;
    const done = await client.command(['client', picked.remove ? 'remove' : 'add', picked.client]);
    await notify.showInformationMessage((done.next || []).join(' ') || 'Done.');
    return done;
  }
  // A new address for the quick tunnel (what `devmate connect quick --new-address` and a restart do): for an address
  // that got out.
  async function newAddress() {
    if ((await client.call('settings.read', {})).saved?.connection?.kind !== 'cloudflare-quick') {
      await notify.showInformationMessage('DevMate does not use a Cloudflare quick tunnel, so there is no quick tunnel address to renew. "DevMate: Configure Connection" chooses how clients reach it.');
      return;
    }
    const sure = await notify.showWarningMessage('Give the quick tunnel a new address?', { modal: true,
      detail: 'The address your clients have stops working at once, and each of them has to be given the new one. Do this if the address got out. DevMate is restarted for it; other windows and connected clients reconnect.' }, 'New address');
    if (sure !== 'New address') return;
    await client.command(['connect', 'quick', '--new-address']);
    await restart();
    await notify.showInformationMessage('The quick tunnel is starting under a new address. Give it to your client in a few seconds: "DevMate: Copy MCP URL".');
  }
  // The windows of this computer: whether DevMate reads them, and the programs it may act in. The owner's to set, here.
  async function desktopWindows() {
    if (process.platform !== 'win32') { await notify.showInformationMessage('Reading the windows of the computer is there on Windows only, for now.'); return; }
    const { settings: current = {}, fullAccess } = (await client.call('capability.settings', { engine: 'desktop' })).items?.[0] || {};
    const reading = current.enabled === true || (current.enabled == null && fullAccess === true), apps = current.apps || [];
    const choice = await vscode.window.showQuickPick([
      reading ? { label: 'Stop reading the windows', description: 'Your client no longer sees what is open on this computer' + (fullAccess ? ', with full access neither' : ''), enabled: false }
        : { label: 'Read the windows', description: 'Your client can list the windows, read their controls (never a password) and take pictures of them', enabled: true },
      { label: 'Programs DevMate may act in…', description: apps.length ? apps.join(', ') : 'none: it only reads', apps: true }
    ], { placeHolder: 'The windows of this computer — ' + (reading ? 'read' : 'not read'), ignoreFocusOut: true });
    if (!choice) return;
    let settings;
    if (choice.apps) {
      const entered = await notify.showInputBox({ title: 'DevMate: Windows of This Computer', ignoreFocusOut: true, value: apps.join(', '), placeHolder: 'notepad, calc',
        prompt: 'The programs, by their name without .exe and separated by commas, in which DevMate may press, tick, choose or fill a control. Leave empty for none. Never a terminal, an editor, a browser or a password manager.' });
      if (entered === undefined) return;
      settings = { apps: entered.split(',').map(name => name.trim()).filter(Boolean) };
    } else settings = { enabled: choice.enabled };
    await client.call('capability.configure', { engine: 'desktop', settings });
    await notify.showInformationMessage(settings.apps ? (settings.apps.length ? 'DevMate may act in: ' + settings.apps.join(', ') + '.' : 'DevMate acts in no program.')
      : settings.enabled ? 'Your client can now read the windows of this computer.' : 'Your client no longer reads the windows of this computer.');
  }
  async function restart() {
    // (Stopped to be started at once: a quick tunnel and its address stay. A runtime newer than this extension is started
    // again from its own files, not replaced with this older one.)
    const restarted = await client.restart();
    if (restarted?.note) void Promise.resolve(notify.showInformationMessage(restarted.note)).catch(() => {});
    return refresh();
  }
  // Guided setup for the one decision that otherwise needs hand-edited JSON:
  // how cloud clients reach this computer, and whether they must sign in.
  async function configureConnection() {
    const saved = await connectionWizard();
    // Leaving the questions at any point changes nothing, and says so.
    if (saved === undefined) vscode.window.setStatusBarMessage?.('DevMate: connection unchanged', 4000);
    return saved;
  }
  async function connectionWizard() {
    const choice = await vscode.window.showQuickPick(CONNECTION_CHOICES.map(item => ({ label: item.label, description: item.description, kind: item.kind })),
      { placeHolder: 'How should cloud clients such as ChatGPT reach DevMate?', ignoreFocusOut: true });
    if (!choice) return;
    const current = (await client.call('settings.read', {})).saved?.connection || {};
    // What is filled in already: the saved connection, and the programs found on this computer.
    const found = { cloudflared: findCloudflared() || '', ssh: findOnPath('ssh') || (process.platform === 'win32' ? 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' : '/usr/bin/ssh') };
    const answers = {};
    for (const question of connectionQuestions(choice.kind, { at: current, found, exists: startable })) {
      const answer = await notify.showInputBox({ title: 'DevMate: Configure Connection', prompt: question.prompt, ignoreFocusOut: true, value: question.shown || '',
        ...(question.placeholder ? { placeHolder: question.placeholder } : {}), ...(question.secret ? { password: true } : {}),
        ...(question.check && !question.secret ? { validateInput: value => question.optional && !value.trim() ? null : question.check(value) } : {}) });
      if (answer === undefined || (!answer.trim() && !question.optional)) return;
      answers[question.name] = answer;
    }
    // Sign-in belongs to the public address. The current choice comes first, so Enter keeps it (also for another way in).
    let auth;
    if (signInPossible(choice.kind)) {
      const signedIn = (await client.call('settings.read', {})).saved?.auth?.mode === 'oauth';
      const options = [{ label: 'Only me, no sign-in', description: 'Whoever has the address acts as you: keep it private', auth: 'none' },
        { label: 'Require sign-in', description: 'Each client authorizes once with a one-time code from DevMate (OAuth)', auth: 'oauth' }];
      const protection = await vscode.window.showQuickPick(signedIn ? options.reverse() : options, { placeHolder: 'Who may use this address?' + (signedIn ? ' Sign-in is currently required.' : ''), ignoreFocusOut: true });
      if (!protection) return;
      auth = protection.auth;
    }
    // Saved by the command line's own command, which says what is wrong with an answer; a credential is stored only once
    // that was accepted: a rejected connection leaves none behind. (A relay is set up on the server first: that takes
    // minutes, not seconds.)
    const { args, secret } = connectionCommand(choice.kind, answers, { auth });
    await client.command(args, choice.kind === 'relay' ? { timeoutMs: 600000 } : {});
    if (secret) await client.call('secret.set', { name: secret[0], value: secret[1] });
    const config = (await client.call('settings.read', {})).saved;
    const ingress = state.record?.ingressPort || config.ingressPort || (state.record?.port || Number(settings().get('runtimePort') ?? 8788)) + 1;
    const where = choice.kind === 'cloudflare' ? 'In the Cloudflare dashboard, route the hostname to http://127.0.0.1:' + ingress + '.'
      : choice.kind === 'https' ? 'Point your proxy at http://127.0.0.1:' + ingress + '.' : '';
    // What is saved is put in effect at once, by a restart of the runtime; that is asked first only where it would end
    // work that runs.
    const running = await client.underway();
    if (running && await notify.showWarningMessage('Connection saved. Restart the shared DevMate runtime to apply it?',
      { modal: true, detail: running + ' The restart ends that; other windows and connected clients reconnect.' + (where ? ' ' + where : '') }, 'Restart now') !== 'Restart now') {
      // Saved is not active until the restart: the status says so for as long as this runtime keeps running.
      pendingConnection = state.record?.generation || ''; render();
      return config;
    }
    await restart(); await doctor();
    if (where) void Promise.resolve(notify.showInformationMessage('DevMate: the connection is in effect. ' + where)).catch(() => {});
    return config;
  }
  // The menu of the status bar: what is used every day, and the rest one step further (More…), where nothing is taken
  // away. A runtime older than this extension is offered its restart in the place of the usual one.
  async function menu() {
    const picked = await vscode.window.showQuickPick([
      { label: 'Open workbench', command: 'open' }, { label: 'Copy MCP URL', command: 'copyMcpUrl' }, { label: 'Folder sharing…', command: 'registerFolder' },
      { label: 'Doctor', command: 'doctor' },
      state.outdated ? { label: 'Restart to update the runtime', description: 'running ' + (state.record?.version || 'an older version') + ', this extension ships ' + state.host?.version, command: 'restart' }
        : { label: 'Restart shared runtime', command: 'restart' },
      { label: 'More…', command: 'more' }
    ], { placeHolder: 'DevMate — ' + state.state });
    if (picked) await vscode.commands.executeCommand?.('devMate.runtime.' + picked.command);
  }
  async function more() {
    const picked = await vscode.window.showQuickPick([
      { label: 'Configure connection…', command: 'configureConnection' }, { label: 'Copy one-time sign-in code', command: 'loginCode' },
      { label: 'Permission profile…', command: 'accessProfile' }, { label: 'Add to Claude Code, Codex or Claude Desktop…', command: 'clients' },
      { label: 'Stop shared runtime', command: 'stop' },
      // (What lets a client read and work the windows of this computer is there on Windows.)
      ...(process.platform === 'win32' ? [{ label: 'Advanced', kind: vscode.QuickPickItemKind.Separator }, { label: 'Windows of this computer…', command: 'desktopWindows' }] : [])
    ], { placeHolder: 'DevMate — more' });
    if (picked?.command) await vscode.commands.executeCommand?.('devMate.runtime.' + picked.command);
  }
  async function activate(context) {
    active = true;
    memory = context.workspaceState || null;
    shared = context.globalState || null;
    const connect = () => suppliedClient || clientFactory({
      instanceRoot: settings().get('runtimeInstanceDirectory',''),
      nodePath: settings().get('nodeCommandPath',''),
      // (Only a port the owner set, in any scope of the settings: one they left alone is not named, and a start takes
      // the port the runtime ran on last.)
      ...(chosenPort() !== undefined ? { port: chosenPort() } : {}),
      windowId
    });
    client = connect();
    changes = new vscode.EventEmitter();
    provider.onDidChangeTreeData = changes.event;
    output = vscode.window.createOutputChannel('DevMate Runtime');
    context.subscriptions.push(changes,output,vscode.window.registerTreeDataProvider('devMate.runtime',provider));
    if (typeof vscode.window.createStatusBarItem === 'function') {
      statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment?.Left ?? 1, 0);
      statusBar.name = 'DevMate';
      context.subscriptions.push(statusBar);
      statusBar.show();
    }
    // Editors with built-in MCP support get the local endpoint without any manual configuration.
    if (typeof vscode.lm?.registerMcpServerDefinitionProvider === 'function' && vscode.McpHttpServerDefinition) {
      mcpChanged = new vscode.EventEmitter();
      context.subscriptions.push(mcpChanged, vscode.lm.registerMcpServerDefinitionProvider('devMate.runtime', {
        onDidChangeMcpServerDefinitions: mcpChanged.event,
        provideMcpServerDefinitions: async () => state.running
          ? [new vscode.McpHttpServerDefinition('DevMate', vscode.Uri.parse(await client.mcpUrl()), {}, state.record?.version)] : [],
        // The editor's credential of its own (vscode) goes into the definition only as it starts: a definition the editor
        // keeps for later holds none. It stays valid across restarts of DevMate, until it is revoked.
        resolveMcpServerDefinition: async server => {
          const { url, headers } = await client.mcpServer('vscode');
          server.uri = vscode.Uri.parse(url); server.headers = { ...(server.headers || {}), ...headers };
          return server;
        }
      }));
    }
    const handlers = {
      start: async () => { await client.start(); return refresh(); },
      // The runtime every window and client shares is stopped or restarted at once; that is asked first only where it
      // would end work that runs (an agent at work, a command).
      stop: async () => {
        const running = await client.underway();
        if (running && await notify.showWarningMessage('Stop the shared DevMate runtime for every connected VS Code window, CLI and ChatGPT session?',
          { modal: true, detail: running + ' Stopping ends that.' }, 'Stop shared runtime') !== 'Stop shared runtime') return;
        await client.stop();
        return refresh();
      },
      restart: async () => {
        const running = await client.underway();
        if (running && await notify.showWarningMessage('Restart the shared DevMate runtime? Other windows and connected clients reconnect.',
          { modal: true, detail: running + ' The restart ends that.' }, 'Restart') !== 'Restart') return;
        return restart();
      },
      status: async () => { const value = await refresh(); output.appendLine(JSON.stringify(value,null,2));output.show();return value; },
      open: async () => vscode.env.openExternal(vscode.Uri.parse(await client.workbenchUrl())),
      operations: () => showOperations(false),
      call: () => showOperations(true),
      selectWorkspace, registerFolder: changeSharing, accessProfile, doctor, copyMcpUrl, loginCode, configureConnection, menu, more, clients, newAddress, desktopWindows
    };
    for (const [name,handler] of Object.entries(handlers)) {
      context.subscriptions.push(vscode.commands.registerCommand('devMate.runtime.'+name,async (...args) => {
        try { return await handler(...args); }
        catch (error) { await showError(error); }
      }));
    }
    // Auto-start happens once, when the editor comes up. A workspace that is not trusted yet has no folder to start
    // for; it is started when trust is granted. It never runs on any later occasion: a runtime its user stopped
    // stays stopped, whatever setting or folder changes afterwards.
    let startOnTrust = false;
    const autoStart = async () => {
      if (!settings().get('autoStart', false) || state.running) return;
      if (!folders().roots.length) { startOnTrust = vscode.workspace.isTrusted === false; return; }
      await handlers.start().catch(showError);
    };
    const rebind = () => { boundKey = ''; void refresh().catch(report); };
    const trusted = () => {
      boundKey = '';
      const due = startOnTrust; startOnTrust = false;
      void refresh().then(() => due ? autoStart() : undefined).catch(report);
    };
    if (typeof vscode.workspace.onDidChangeConfiguration === 'function') context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
      if (!active || !event.affectsConfiguration('devMate')) return;
      // Where the runtime is and which Node starts it belong to the client: a new one is made for the new values.
      if (!suppliedClient && ['runtimeInstanceDirectory', 'nodeCommandPath', 'runtimePort'].some(key => event.affectsConfiguration('devMate.' + key))) {
        subscription?.dispose(); subscription = null; client?.dispose();
        client = connect(); attachment = null; boundGeneration = '';
      }
      publishedContext = '';
      rebind();
    }));
    if (typeof vscode.workspace.onDidChangeWorkspaceFolders === 'function') context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(rebind));
    if (typeof vscode.workspace.onDidGrantWorkspaceTrust === 'function') context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(trusted));
    for (const [source, event, delay] of [
      [vscode.languages, 'onDidChangeDiagnostics', 600], [vscode.window, 'onDidChangeActiveTextEditor', 150],
      [vscode.window, 'onDidChangeTextEditorSelection', 600], [vscode.workspace, 'onDidOpenTextDocument', 600],
      [vscode.workspace, 'onDidCloseTextDocument', 600], [vscode.workspace, 'onDidSaveTextDocument', 300], [vscode.window, 'onDidChangeWindowState', 150]
    ]) if (typeof source?.[event] === 'function') context.subscriptions.push(source[event](() => scheduleContext(delay)));
    // Another window or the CLI may start, stop or restart the shared runtime at any time.
    poll = setInterval(() => { if (active) void refresh().catch(report); }, POLL_MS);
    poll.unref?.();
    await refresh().catch(report);
    // Opt-in: bring the shared runtime up with the editor so a cloud client can connect without a manual start.
    await autoStart();
    return { attached: state.running, windowId };
  }
  async function deactivate() {
    active = false;
    if (poll) clearInterval(poll);
    if (refreshTimer) clearTimeout(refreshTimer);
    if (contextTimer) clearTimeout(contextTimer);
    subscription?.dispose();
    subscription = null;
    try { if (client && attachment && state.running) await client.call('window.detach',{windowId}); }
    catch (error) { report(error); }
    finally { client?.dispose(); client = null; attachment = null; }
  }
  return {activate,deactivate,refresh,provider,get windowId(){return windowId;},get attachment(){return attachment;},get state(){return state;}};
}

let entry;
function activate(context) {
  entry = createVscodeRuntimeEntry(require('vscode'));
  return entry.activate(context);
}
function deactivate() {
  const existing = entry;
  entry = null;
  return existing?.deactivate();
}

module.exports = {activate,deactivate,createVscodeRuntimeEntry,notifier};
