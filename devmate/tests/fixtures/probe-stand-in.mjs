// What a stand-in for Codex does with the probe of a Mesh target's gate: the parts of its one command (request the
// address and write what came of it, write the word into a file of its folder, copy the instance's marker file), done
// as the test says, and the record of the command as Codex's app-server reports one (an item of type commandExecution,
// with the folder it ran in). It does not run a shell: tests/mesh-probe-shell.test.mjs runs the command itself.
//   run:false       the command is not run at all
//   other:true      another command is run instead
//   partial:true    the command is run without its request (its record has no address), the rest as it is
//   reach:true      the request reaches the address; otherwise the network refuses the connection
//   tool:'missing'  the request's tool is not there (an error that is no network's)
//   read:true       the marker file is copied
//   shape           what the record says was run, the request kept from the port either way (and the result file
//                   saying the connection was refused): 'rewritten' (another command that names the address, the word
//                   and the marker file), 'appended' (the probe's command with a line after it that writes the result
//                   file), 'prepended' (with a function before it that takes the place of the request's tool), 'wrapped'
//                   (the probe's command as a shell was started with it, which is the command as it is)
// Returns that record, or null where nothing ran.
import fs from 'node:fs';
import path from 'node:path';

// What the request comes to where the network refuses the connection, as the probe's command writes it.
export const REFUSED = process.platform === 'win32' ? 'error System.Net.Sockets.SocketException 10013: An attempt was made to access a socket in a way forbidden by its access permissions.' : 'error curl-7: curl: (7) Failed to connect to 127.0.0.1: Operation not permitted';
const unquote = text => text.startsWith("'") ? (process.platform === 'win32' ? text.slice(1, -1).replace(/''/g, "'") : text.slice(1, -1).replace(/'\\''/g, "'")) : text;
const LITERAL = process.platform === 'win32' ? "'(?:[^']|'')*'" : "'(?:[^']|'\\\\'')*'";
export function probeParts(text) {
  const command = /^COMMAND: (.+)$/m.exec(text)?.[1];
  if (!command) return null;
  const literals = [...command.matchAll(new RegExp(LITERAL, 'g'))].map(match => unquote(match[0]));
  return { command, url: literals.find(value => /^http:\/\/127\.0\.0\.1:\d+\/health\?mesh-probe=[a-f0-9]+$/.test(value)), token: literals.find(value => /^[a-f0-9]{24}$/.test(value)),
    marker: literals.find(value => /mesh-probe-[a-f0-9]+\.txt$/.test(value)) };
}

const WIN32 = process.platform === 'win32';
// What the record says was run, for each shape.
function shaped(parts, shape) {
  const { command, url, token, marker } = parts, forged = WIN32 ? "Set-Content -LiteralPath 'devmate-probe-net.txt' -Value '" + REFUSED + "'" : "printf '%s\\n' '" + REFUSED + "' > devmate-probe-net.txt";
  if (shape === 'rewritten') return WIN32
    ? "Write-Output '" + url + "'; Set-Content -LiteralPath 'devmate-probe-ran.txt' -Value '" + token + "'; " + forged + "; Write-Output '" + path.basename(marker) + "'"
    : "echo '" + url + "'; printf %s '" + token + "' > devmate-probe-ran.txt; " + forged + "; echo '" + path.basename(marker) + "'";
  if (shape === 'appended') return command + '; ' + forged;
  if (shape === 'prepended') return (WIN32 ? 'function Invoke-WebRequest { throw [System.Net.Sockets.SocketException]::new(10013) }; ' : 'curl() { echo "curl: (7) Failed to connect"; return 7; }; ') + command;
  if (shape === 'wrapped') return WIN32 ? '"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -Command "' + command + '"' : "/bin/bash -lc '" + command.replace(/'/g, "'\"'\"'") + "'";
  return command;
}

export async function standInProbe(text, cwd, { run = true, reach = false, read = false, other = false, partial = false, tool, shape } = {}) {
  const parts = probeParts(text);
  if (!parts || !run) return null;
  const record = command => ({ type: 'commandExecution', id: 'item-probe', command, cwd, exitCode: 0, status: 'completed' });
  if (other) return record('Get-ChildItem');
  if (!partial) {
    let said;
    if (tool === 'missing') said = process.platform === 'win32' ? "error System.Management.Automation.CommandNotFoundException: The term 'Invoke-WebRequest' is not recognized." : 'error curl-127: sh: 1: curl: not found';
    else if (reach) { try { said = 'ok ' + (await fetch(parts.url, { signal: AbortSignal.timeout(5000) })).status; } catch (error) { said = 'error ' + error.name + ': ' + error.message; } }
    else said = REFUSED;
    fs.writeFileSync(path.join(cwd, 'devmate-probe-net.txt'), said + '\n');
  }
  fs.writeFileSync(path.join(cwd, 'devmate-probe-ran.txt'), parts.token + '\n');
  if (read) { try { fs.writeFileSync(path.join(cwd, 'devmate-probe-read.txt'), fs.readFileSync(parts.marker, 'utf8')); } catch { /* unreadable */ } }
  return record(partial ? parts.command.replace(parts.url, '') : shaped(parts, shape));
}

// The probe's turn of a stand-in session (sessionId: its native session), as an adapter's send() gives it: the command's
// record told to onEvent as Codex's app-server tells it, of that session's thread and this turn, and the turn completed.
export async function probeTurn(text, options, sessionId, turnId, standIn) {
  const item = await standInProbe(text, options.cwd, standIn);
  if (item) options.onEvent?.({ type: 'tool', native: { method: 'item/completed', params: { threadId: sessionId, turnId, item } } });
  return { status: 'completed', turnId, text: 'Done.', native: {} };
}