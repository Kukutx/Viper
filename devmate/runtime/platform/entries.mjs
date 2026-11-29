import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { newerVersion } from '../version.mjs';

// Every way into DevMate that is installed on this computer, with its version: the command line (npm), the VS Code
// extension, the Obsidian plugin in each vault, and the browser extension. They share one runtime, and one that is
// older than the others is what makes a restart or a start fail or an update seem not to have happened. Looked up
// where each keeps itself; nothing is started but npm, asked where its global packages are.

const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const PACKAGE = 'devmate-agent', MARKETPLACE_ID = 'kukutx.devmate-agent', PLUGIN_ID = 'devmate';
const execute = (file, args) => new Promise(resolve => execFile(file, args, { windowsHide: true, timeout: 15000, encoding: 'utf8' }, (error, stdout) => resolve(error ? null : String(stdout).trim())));

/** npm itself, as the Node that runs this ships it: [node, npm-cli.js], or null. */
export function npmCommand(node = process.execPath, platform = process.platform) {
  const cli = platform === 'win32' ? path.join(path.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js') : path.join(path.dirname(node), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  return fs.existsSync(cli) ? [node, cli] : null;
}

// The command line: what npm installed globally (npm root -g, its prefix as the owner set it).
async function commandLine({ run, node, platform }) {
  const npm = npmCommand(node, platform);
  const root = npm ? await run(npm[0], [npm[1], 'root', '-g']) : null;
  if (!root) return [];
  const manifest = readJson(path.join(root, PACKAGE, 'package.json'));
  return manifest?.name === PACKAGE ? [{ kind: 'cli', label: 'the command line (npm)', version: String(manifest.version || ''), where: path.join(root, PACKAGE) }] : [];
}
// VS Code and VS Code Insiders: extensions.json in their extensions folder lists what is installed now (the folder of
// the version before stays until the editor restarts, and is not it).
function editors(home) {
  return [['VS Code', '.vscode'], ['VS Code Insiders', '.vscode-insiders']].flatMap(([label, folder]) => {
    const base = path.join(home, folder, 'extensions'), listed = readJson(path.join(base, 'extensions.json'));
    return (Array.isArray(listed) ? listed : []).filter(item => String(item?.identifier?.id || '').toLowerCase() === MARKETPLACE_ID)
      .map(item => ({ kind: 'vscode', label, version: String(item.version || ''), where: path.join(base, String(item.relativeLocation || '')) }));
  });
}
// Obsidian: the vaults it knows (obsidian.json in its own folder), and the plugin in each.
function vaults({ home, platform, env }) {
  const folder = platform === 'win32' ? path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'obsidian')
    : platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'obsidian') : path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'obsidian');
  const known = Object.values(readJson(path.join(folder, 'obsidian.json'))?.vaults || {}).map(vault => vault?.path).filter(where => typeof where === 'string' && path.isAbsolute(where));
  return known.flatMap(vault => {
    const manifest = readJson(path.join(vault, '.obsidian', 'plugins', PLUGIN_ID, 'manifest.json'));
    return manifest?.id === PLUGIN_ID ? [{ kind: 'obsidian', label: 'Obsidian (vault ' + path.basename(vault) + ')', version: String(manifest.version || ''), where: vault }] : [];
  });
}

/**
 * What is installed. browser: the extension a browser that is connected has (its version, as the link said), where
 * one is connected. instanceRoot: where the extension a browser is given to load is kept.
 */
export async function findEntries({ home = os.homedir(), platform = process.platform, env = process.env, node = process.execPath, run = execute, browser = null, instanceRoot } = {}) {
  const found = [...await commandLine({ run, node, platform }), ...editors(home), ...vaults({ home, platform, env })];
  if (browser?.connected && browser.extension) found.push({ kind: 'chrome', label: 'the browser extension in ' + (browser.browser || 'the browser'), version: String(browser.extension) });
  else if (instanceRoot) {
    const kept = readJson(path.join(instanceRoot, 'chrome', 'extension', 'manifest.json'));
    if (kept?.version) found.push({ kind: 'chrome', label: 'the browser extension (as DevMate keeps it for the browser)', version: String(kept.version) });
  }
  return found;
}

const FIX = {
  cli: () => 'devmate update',
  vscode: () => 'in VS Code: Extensions, DevMate, Update (the Marketplace updates it by itself; reload the window when it asks)',
  obsidian: entry => 'in Obsidian: Settings, Community plugins, Check for updates; or put main.js, manifest.json and styles.css of the release (github.com/Kukutx/DevMate/releases) into ' + path.join(entry.where || '<vault>', '.obsidian', 'plugins', PLUGIN_ID),
  chrome: () => 'at chrome://extensions switch on Developer mode and reload DevMate (with Developer mode on it reloads itself within two minutes of an update)'
};
// How the runtime is started again by the newest entry there is.
const RESTART = { cli: 'devmate restart', vscode: '"DevMate: Restart DevMate Runtime" in VS Code', obsidian: '"DevMate: Restart shared runtime" in Obsidian' };

/** One doctor check of the versions: { status, detail, fix }. runtime: the version that runs, or null. */
export function entriesCheck(entries, { runtime = null } = {}) {
  const versions = [...entries.map(entry => entry.version), ...(runtime ? [runtime] : [])].filter(Boolean);
  if (!entries.length) return { status: 'info', detail: 'No DevMate entry was found where the command line (npm), VS Code, Obsidian and the browser keep theirs' + (runtime ? '; the runtime runs ' + runtime : '') + '.' };
  const newest = versions.reduce((best, version) => newerVersion(version, best) ? version : best, versions[0]);
  const listed = entries.map(entry => entry.label + ' ' + entry.version).join(', ') + (runtime ? '; the runtime runs ' + runtime : '');
  const behind = entries.filter(entry => newerVersion(newest, entry.version));
  const runtimeBehind = runtime && newerVersion(newest, runtime), restarter = entries.find(entry => entry.version === newest && RESTART[entry.kind]);
  if (!behind.length && !runtimeBehind) return { status: 'ok', detail: 'Every entry is ' + newest + ': ' + listed + '.' };
  return { status: 'warn', detail: 'The entries of this computer are not all the same version (' + listed + '). An older one that starts or restarts the runtime starts its own older copy, and what the newer ones wrote may be refused by it.',
    fix: [...behind.map(entry => entry.label + ' (' + entry.version + ' to ' + newest + '): ' + FIX[entry.kind](entry)),
      ...(runtimeBehind ? ['the runtime (' + runtime + '): start it again from ' + (restarter ? restarter.label + ': ' + RESTART[restarter.kind] : 'the newest entry') + (behind.length ? ', once the entries are updated' : '')] : [])].join('; ') + '.' };
}
