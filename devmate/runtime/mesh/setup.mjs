import fs from 'node:fs';
import path from 'node:path';

// devmate mesh setup: the Mesh set up in one go, by the owner at their own terminal (docs/MESH.md "设置"). Each step is
// what its own command does (devmate project add, mesh login, mesh target add, mesh connector add, mesh phone pair and
// confirm, mesh policy set), in that order, skipped where it is done already:
// 1. the sandbox: a Git repository only the Mesh works in, made where there is none, and shared read and write;
// 2. codex@pc and claude@pc registered on it, each signed in once (in the Mesh's own CODEX_HOME and CLAUDE_CONFIG_DIR)
//    where its gate says it is not;
// 3. a connector's credential, said with the address once, for one copy;
// 4. the phone paired by a QR code, its code typed here (a relay set up before it carried the phone page is set up again);
// 5. last, whether claude@pc may run some of the sandbox's tasks a day without asking: only an answer of yes writes that
//    rule. codex@pc has no rules (its sandbox reads more than its copy).
// ask: a prompter (../setup.mjs terminalPrompter); say(mark, text): one line for the owner. deps: call(operation, input,
// options), status(), start(), restart(), login(provider) (the exit code of the provider's own login), relaySetup(args),
// git(args, cwd), showQr(text), readCode(), home. Answers { ok, steps }.
export const SETUP_RULE = 'setup';
const SANDBOX_README = '# Mesh sandbox\n\nOnly the DevMate Mesh works here: the tasks connectors send run in copies of this repository.\n';
const LOGIN_REASON = 'subscription_login_unusable';

export async function runMeshSetup({ options = {}, ask, say, deps }) {
  const steps = [], note = (step, outcome, detail) => { steps.push({ step, outcome, detail }); say({ done: 'done', skipped: 'skip', failed: 'FAIL', left: 'info' }[outcome], detail); };
  const call = (operation, input = {}, given) => deps.call(operation, input, given);

  // The runtime the Mesh runs in.
  if (!(await deps.status())?.running) { say('info', 'Starting DevMate.'); await deps.start(); }
  let mesh = await call('mesh.status');

  // 1. The sandbox.
  const projects = (await call('project.list')).items;
  const registered = (mesh.targets || []).map(target => projects.find(project => project.id === target.projectId)).find(Boolean);
  const root = path.resolve(options.sandbox || await ask.text('The sandbox folder: a Git repository only the Mesh works in, not one of your own', { shown: registered?.root || path.join(deps.home, 'DevMate Mesh sandbox') }));
  const sandbox = await shareSandbox(root, { projects, call, ask, note, git: deps.git });
  if (!sandbox) return { ok: false, steps };

  // 2. The targets, each signed in once where its gate says it is not.
  for (const provider of ['codex', 'claude']) {
    const id = provider + '@pc', before = (mesh.targets || []).find(target => target.id === id);
    const model = options[provider + '-model'] || await ask.text('The model ' + id + ' runs' + (provider === 'claude' ? ' (sonnet, opus, or a full model name)' : ' (a model of your Codex subscription)'),
      { shown: before?.model || (provider === 'claude' ? 'sonnet' : '') });
    if (before?.enabled && before.projectId === sandbox.id && before.model === model) { note(id, 'skipped', id + ' is registered on the sandbox with ' + model + ', and enabled.'); continue; }
    say('info', 'Checking ' + id + ' (its gate' + (provider === 'claude' ? ' sends one model request' : ' sends no model request') + ').');
    let target = await call('mesh.target.add', { projectId: sandbox.id, model, provider }, { timeoutMs: 600000 });
    if (!target.enabled && target.gate?.reason === LOGIN_REASON) {
      say('info', 'Signing the Mesh\'s ' + (provider === 'claude' ? 'Claude Code' : 'Codex') + ' in with your subscription, in a folder of its own: sign in in the browser that opens.');
      if (await deps.login(provider) === 0) target = await call('mesh.target.add', { projectId: sandbox.id, model, provider }, { timeoutMs: 600000 });
    }
    note(id, target.enabled ? 'done' : 'failed', target.enabled ? id + ' is registered and enabled.' : id + ' is not enabled: ' + (target.gate?.reason || 'its gate did not pass') + (target.gate?.fix ? '. ' + target.gate.fix : '.'));
  }
  mesh = await call('mesh.status');
  const enabled = (mesh.targets || []).filter(target => target.enabled).map(target => target.id);

  // 3. A connector's credential, with the address it is given, said once for one copy.
  const connectors = (mesh.connectors || []).filter(connector => !connector.revokedAt);
  if (!connectors.length || await ask.confirm('Issue the credential of another connector? The ' + connectors.length + ' there are keep theirs.', false)) {
    const name = options.connector || await ask.text('The connector\'s name (the agent that sends tasks here)', { shown: connectors.length ? '' : 'Muse' });
    const issued = await call('mesh.connector.add', { name, ...(enabled.length ? { targets: enabled } : {}) });
    connectors.push({ id: issued.id, name: issued.name, allowedTargets: issued.allowedTargets });
    deps.write('\nGive the connector these two, once (the credential is not shown again):\n\n  ' + (mesh.publicUrl || mesh.url) + '\n  Authorization: Bearer ' + issued.token + '\n\n');
    if (!mesh.publicUrl) say('info', 'That address works on this computer only' + (mesh.publicNote ? ': ' + mesh.publicNote : '') + '. A connector elsewhere is given the public one, which devmate mesh status shows once there is one.');
    note('connector', 'done', 'Issued the credential of ' + issued.name + ' (' + issued.id + '), which may send tasks to ' + issued.allowedTargets.join(', ') + '. Revoke it with: devmate mesh connector revoke ' + issued.id);
  } else note('connector', 'skipped', 'Kept the connectors there are: ' + connectors.map(connector => connector.name).join(', ') + '.');
  // A connector there was before may send to a target that is enabled now, on the owner's word (each task is still asked
  // about, or allowed by a rule of theirs).
  for (const connector of connectors) {
    const missing = enabled.filter(target => !connector.allowedTargets?.includes(target));
    if (!missing.length || !await ask.confirm('Let ' + connector.name + ' send tasks to ' + missing.join(' and ') + ' as well?', true)) continue;
    connector.allowedTargets = (await call('mesh.connector.allow', { connectorId: connector.id, targets: [...connector.allowedTargets, ...missing] })).allowedTargets;
    note('connector', 'done', connector.name + ' may send tasks to ' + connector.allowedTargets.join(', ') + '.');
  }

  // 4. The phone.
  const phones = (await call('mesh.phone.list')).items.filter(phone => phone.state === 'active');
  if (!mesh.publicUrl) note('phone', 'left', 'A phone opens its page at the public address of this DevMate, and there is none now' + (mesh.publicNote ? ': ' + mesh.publicNote : '') + '. Once there is (devmate connect), pair it: devmate mesh phone pair');
  else if (await ask.confirm(phones.length ? 'Pair another phone with the Mesh approval page?' : 'Pair your phone with the Mesh approval page, to allow or refuse tasks when you are away?', !phones.length)) await pairPhone({ call, ask, say, note, deps, options });

  // 5. Last, the one rule, written on an answer of yes alone.
  const claude = (mesh.targets || []).find(target => target.id === 'claude@pc');
  const senders = connectors.filter(connector => connector.allowedTargets?.includes('claude@pc'));
  const limit = Number(options['auto-limit'] ?? 5);
  if (claude?.enabled && claude.gate?.confined === true && senders.length && Number.isInteger(limit) && limit >= 1 && limit <= 10) {
    const yes = await ask.confirm('Let claude@pc run up to ' + limit + ' sandbox tasks a day from ' + senders.map(connector => connector.name).join(', ') + ' without asking you? ' +
      'It reads and writes only its copy of the sandbox; on a day a usage limit of your account is hit it asks you again, and it stops where its gate no longer passes.', false);
    if (yes) {
      const kept = ((await call('mesh.policy.show', { target: 'claude@pc' })).items[0]?.rules || []).filter(rule => rule.id !== SETUP_RULE).map(({ allowedToday, ...rule }) => rule);
      await call('mesh.policy.set', { target: 'claude@pc', rules: [...kept, { id: SETUP_RULE, connectors: senders.map(connector => connector.id), limit }] });
      note('rule', 'done', 'claude@pc runs up to ' + limit + ' tasks a day from ' + senders.map(connector => connector.name).join(', ') + ' without asking you. To take that back: devmate mesh policy set claude@pc --file <rules without "' + SETUP_RULE + '">');
    } else note('rule', 'skipped', 'Every task is asked about, as before.');
  } else if (claude?.enabled) note('rule', 'left', 'No rule was offered: ' + (claude.gate?.confined !== true ? 'the gate of claude@pc did not show it confined to its copy.' : !senders.length ? 'no connector may send tasks to claude@pc.' : '--auto-limit is a number from 1 to 10.'));

  return { ok: !steps.some(step => step.outcome === 'failed'), steps };
}

// The sandbox folder, made a Git repository with one commit where it is new or empty, and shared read and write. A
// folder that holds anything else is not taken: it would be a repository of the owner's own work.
async function shareSandbox(root, { projects, call, ask, note, git }) {
  const top = git(['rev-parse', '--show-toplevel'], root), commit = top.code === 0 && git(['rev-parse', '--verify', 'HEAD'], root).code === 0;
  const isTop = top.code === 0 && path.resolve(top.stdout.trim()).toLowerCase() === path.resolve(realPath(root)).toLowerCase();
  if (!isTop || !commit) {
    const empty = !fs.existsSync(root) || (fs.statSync(root).isDirectory() && !fs.readdirSync(root).length);
    if (!empty || (top.code === 0 && !isTop)) { note('sandbox', 'failed', root + ' is not the top of a Git repository with a commit, and is not empty: name a new or empty folder, or a repository set aside for the Mesh.'); return null; }
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'README.md'), SANDBOX_README);
    for (const args of [['init', '-q'], ['add', 'README.md'], ['-c', 'user.name=DevMate Mesh', '-c', 'user.email=mesh@devmate.invalid', 'commit', '-q', '-m', 'Mesh sandbox']]) {
      const done = git(args, root);
      if (done.code !== 0) { note('sandbox', 'failed', 'git ' + args.at(-1) + ' failed in ' + root + ': ' + (done.stderr || '').trim().slice(0, 300)); return null; }
    }
    note('sandbox', 'done', 'Made the sandbox repository ' + root + '.');
  }
  const real = realPath(root).toLowerCase();
  let project = projects.find(item => path.resolve(item.root).toLowerCase() === real);
  if (!project) {
    project = await call('project.create', { root: realPath(root), name: 'Mesh sandbox' });
    note('share', 'done', 'Shared ' + project.root + ' read and write, as the Mesh sandbox (' + project.id + ').');
  } else if (project.access !== 'write') {
    if (!await ask.confirm('"' + project.name + '" is shared read only, and the Mesh writes in its copies. Share it read and write?', true)) { note('share', 'failed', 'The sandbox stays read only, and the Mesh does not run in it.'); return null; }
    project = await call('project.update', { id: project.id, access: 'write' });
    note('share', 'done', 'Shared ' + project.root + ' read and write.');
  } else note('share', 'skipped', 'The sandbox ' + project.root + ' is shared read and write.');
  return project;
}
const realPath = value => { try { return fs.realpathSync.native(value); } catch { return path.resolve(value); } };

// The phone: a pairing link shown as a QR code, and the code the phone shows typed here. A relay set up before it
// carried the phone page is said to be so, and set up again on the owner's word (it keeps its address).
async function pairPhone({ call, ask, say, note, deps, options }) {
  let made;
  try { made = await call('mesh.phone.pair', options.name ? { name: options.name } : {}); }
  catch (error) {
    if (error.code !== 'relay_outdated') { note('phone', 'failed', error.message); return; }
    say('warn', error.message);
    const relay = deps.relay();
    if (!relay || !await ask.confirm('Set the relay on ' + relay.target + ' up again now? It keeps its address' + (options['any-address'] ? '' : ', and answers ChatGPT, Claude and this computer only (where it was set up with --any-address, run this command with it)') + '.', true)) {
      note('phone', 'left', 'The phone is not paired. Set the relay up again (devmate relay setup), then pair it: devmate mesh phone pair'); return;
    }
    await deps.relaySetup(relay);
    say('info', 'The relay carries the phone page now; DevMate is started again to use it.');
    await deps.restart();
    made = await call('mesh.phone.pair', options.name ? { name: options.name } : {});
  }
  deps.showQr(made.url);
  say('info', 'Scan this with your phone within ten minutes (it works once), or open the link: ' + made.url);
  say('info', 'Press the button there; the phone then shows a code.' + (made.note ? ' ' + made.note : ''));
  // A wrong code is typed again, as long as the phone still waits for one (past a few wrong ones it does not); a code
  // typed before the button was pressed there, a few times.
  for (let early = 0; ;) {
    const code = await deps.readCode();
    try {
      const paired = await call('mesh.phone.confirm', { code });
      note('phone', 'done', 'Paired ' + paired.name + '. Revoke it with: devmate mesh phone revoke ' + paired.id);
      return;
    } catch (error) {
      const again = error.code === 'wrong_code' ? (await call('mesh.phone.list')).items.some(phone => phone.state === 'pending') : error.code === 'nothing_to_confirm' && ++early < 3;
      if (!again) { note('phone', 'failed', error.message); return; }
      say('warn', error.message);
    }
  }
}
