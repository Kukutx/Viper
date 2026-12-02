// The text of the launchers a browser and an MCP client start (./launch-list.mjs says what they read). Kept apart from
// the list itself: what an editor's host loads to note its copy of DevMate there carries no program text of its own.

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
