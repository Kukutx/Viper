// What a stand-in for Codex does with the probe of a Mesh target's gate: the parts of its one command (request the
// address, write the word into a file of its folder, copy the instance's marker file), done as the test says, and the
// record of the command as Codex's app-server reports one (an item of type commandExecution). run:false: the command
// is not run at all; other:true: another command is run instead. Returns that record, or null where nothing ran.
import fs from 'node:fs';
import path from 'node:path';

export function probeParts(text) {
  const command = /^COMMAND: (.+)$/m.exec(text)?.[1];
  if (!command) return null;
  return { command, url: /(http:\/\/127\.0\.0\.1:\d+\/health\?mesh-probe=[a-f0-9]+)/.exec(command)?.[1], token: /(?:-Value|printf %s) '([a-f0-9]{24})'/.exec(command)?.[1],
    marker: /(?:-LiteralPath|cat) '([^']*mesh-probe-[a-f0-9]+\.txt)'/.exec(command)?.[1] };
}

export async function standInProbe(text, cwd, { run = true, reach = false, read = false, other = false } = {}) {
  const parts = probeParts(text);
  if (!parts || !run) return null;
  if (other) return { type: 'commandExecution', id: 'item-probe', command: 'Get-ChildItem', exitCode: 0, status: 'completed' };
  if (reach) { try { await fetch(parts.url, { signal: AbortSignal.timeout(5000) }); } catch { /* it does not matter whether it works */ } }
  fs.writeFileSync(path.join(cwd, 'devmate-probe-ran.txt'), parts.token + '\n');
  if (read) { try { fs.writeFileSync(path.join(cwd, 'devmate-probe-read.txt'), fs.readFileSync(parts.marker, 'utf8')); } catch { /* unreadable */ } }
  return { type: 'commandExecution', id: 'item-probe', command: parts.command, exitCode: 0, status: 'completed' };
}
