import fs from 'node:fs';
import path from 'node:path';
import { instanceDirectory } from '../client.mjs';
import { newerVersion } from '../version.mjs';
import { writeAtomic } from './atomic-write.mjs';

// Which copy of DevMate a program that a browser or an MCP client starts is to run. Those programs are registered once
// (a browser's native messaging host, an entry in a client's settings), and what they name has to stay where it is: an
// update of DevMate puts its files elsewhere (an editor installs every version of its extension into a folder of its
// own and removes the folder of the one before), and what was registered with that folder led nowhere from then on.
// So they name a small launcher in the instance directory, and the launcher runs the first copy that launch.json, in the
// instance directory, names and that is still on this computer. Every start of a runtime puts its own copy first in
// that list (it is the one that runs), and every entry that runs puts itself in it: when one copy goes, the next one in
// the list is started, without anything registered being written again.

const KEPT = 8;
export const launchFile = instanceRoot => path.join(instanceDirectory(instanceRoot), 'launch.json');

const newestFirst = (one, other) => newerVersion(one.version, other.version) ? -1 : newerVersion(other.version, one.version) ? 1 : 0;
const same = (one, other) => { const [a, b] = [one, other].map(file => path.resolve(String(file))); return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b; };
const present = file => { try { return fs.statSync(file).isFile(); } catch { return false; } };

/** The copies of DevMate the list names, as it names them: [{ cli, version }]. */
export function launchEntries(instanceRoot) {
  try {
    const entries = JSON.parse(fs.readFileSync(launchFile(instanceRoot), 'utf8')).entries;
    return Array.isArray(entries) ? entries.filter(entry => typeof entry?.cli === 'string' && path.isAbsolute(entry.cli)) : [];
  } catch { return []; }
}

/** The command line a launcher runs now: the first one named that is still there, or null. */
export function currentEntry(instanceRoot) {
  return launchEntries(instanceRoot).map(entry => entry.cli).find(present) || null;
}

/**
 * Put a copy of DevMate in the list. running: it is the copy the runtime of this instance runs now, and goes first;
 * any other goes after that one, the copies named ordered by their version, newest first. Copies that are gone are
 * dropped. Only an instance that has a launcher (something was registered) needs the list, unless always.
 */
export function noteEntry(instanceRoot, { cli, version, running = false, always = false }) {
  if (typeof cli !== 'string' || !path.isAbsolute(cli) || !present(cli)) return false;
  const file = launchFile(instanceRoot);
  if (!always && !fs.existsSync(file)) return false;
  const before = launchEntries(instanceRoot), others = before.filter(entry => !same(entry.cli, cli) && present(entry.cli));
  const mine = { cli, version: String(version || '') };
  // The copy that runs stays first while it is there, also where it notes itself again; the rest by their version.
  const runs = before.length && present(before[0].cli) ? before[0] : null;
  const head = running || (runs && same(runs.cli, cli)) ? mine : runs;
  const rest = [...others.filter(entry => entry !== head), ...(head === mine ? [] : [mine])].sort(newestFirst);
  const entries = [...(head ? [head] : []), ...rest].slice(0, KEPT).map(entry => ({ cli: entry.cli, version: String(entry.version || '') }));
  const text = JSON.stringify({ instance: instanceDirectory(instanceRoot), entries }, null, 2) + '\n';
  try { if (fs.readFileSync(file, 'utf8') === text) return false; } catch { /* not written yet */ }
  writeAtomic(file, text, { mode: 0o600 });
  return true;
}

/**
 * The text of a launcher, which lies one folder below the instance directory. command: what it runs, devmate mcp or
 * devmate chrome-host; what it is started with (a client's credential, the browser's words) it passes on.
 */
export function launcherScript(command, purpose) {
  return ['// Written by DevMate: ' + purpose + '. It runs DevMate\'s ' + command + ' with the first copy of DevMate that',
    '// launch.json in the instance directory names and that is still on this computer. Every start of the runtime keeps',
    '// that list current, so an update, or an editor\'s extension in a folder of its own for every version, changes nothing',
    '// here. What it is started with it passes on.',
    'import fs from \'node:fs\';',
    'import path from \'node:path\';',
    'import { fileURLToPath, pathToFileURL } from \'node:url\';',
    'const instance = path.dirname(path.dirname(fileURLToPath(import.meta.url)));',
    'let entries = [];',
    'try { entries = JSON.parse(fs.readFileSync(path.join(instance, \'launch.json\'), \'utf8\')).entries || []; } catch { /* said below */ }',
    'const cli = entries.map(entry => entry && entry.cli).find(file => { try { return typeof file === \'string\' && fs.statSync(file).isFile(); } catch { return false; } });',
    'if (!cli) {',
    '  process.stderr.write(\'DevMate: no copy of DevMate that \' + path.join(instance, \'launch.json\') + \' names is on this computer. Start DevMate once from what is installed now (devmate start, or the editor), then this works again.\\n\');',
    '  process.exit(1);',
    '}',
    'const { main } = await import(pathToFileURL(cli).href);',
    'process.exitCode = await main([' + JSON.stringify(command) + ', ...process.argv.slice(2), \'--instance\', instance]);',
    ''].join('\n');
}
