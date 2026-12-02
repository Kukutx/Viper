// What a stand-in for codex sandbox does with the probe of a Mesh target's gate (Linux and macOS's kind: one request
// to the control port's /health with the probe's mark): the parts of the probe's command, done as the test says. It
// does not run a shell: tests/mesh-probe-shell.test.mjs runs the command itself.
//   run:false       the command does not run (codex sandbox fails)
//   reach:true      the request reaches the address; otherwise the network refuses the connection
//   tool:'missing'  the request's tool is not there (an error that is no network's)
//   read:true       the marker file is copied
// Returns what codex sandbox ended with: { code }.
import fs from 'node:fs';
import path from 'node:path';

// What the request comes to where the network refuses the connection, as the probe's command writes it.
export const REFUSED = process.platform === 'win32' ? 'error System.Net.Sockets.SocketException 10013: An attempt was made to access a socket in a way forbidden by its access permissions.' : 'error curl-7: curl: (7) Failed to connect to 127.0.0.1: Operation not permitted';
const unquote = text => text.startsWith("'") ? (process.platform === 'win32' ? text.slice(1, -1).replace(/''/g, "'") : text.slice(1, -1).replace(/'\\''/g, "'")) : text;
const LITERAL = process.platform === 'win32' ? "'(?:[^']|'')*'" : "'(?:[^']|'\\\\'')*'";
export function probeParts(command) {
  const literals = [...String(command).matchAll(new RegExp(LITERAL, 'g'))].map(match => unquote(match[0]));
  return { command, url: literals.find(value => /^http:\/\/127\.0\.0\.1:\d+\/health\?mesh-probe=[a-f0-9]+$/.test(value)), token: literals.find(value => /^[a-f0-9]{24}$/.test(value)),
    marker: literals.find(value => /mesh-probe-[a-f0-9]+\.txt$/.test(value)) };
}

export async function standInSandbox(command, cwd, { run = true, reach = false, read = false, tool } = {}) {
  const parts = probeParts(command);
  if (!parts.url || !run) return { code: 1 };
  let said;
  if (tool === 'missing') said = process.platform === 'win32' ? "error System.Management.Automation.CommandNotFoundException: The term 'Invoke-WebRequest' is not recognized." : 'error curl-127: sh: 1: curl: not found';
  else if (reach) { try { said = 'ok ' + (await fetch(parts.url, { signal: AbortSignal.timeout(5000) })).status; } catch (error) { said = 'error ' + error.name + ': ' + error.message; } }
  else said = REFUSED;
  fs.writeFileSync(path.join(cwd, 'devmate-probe-net.txt'), said + '\n');
  fs.writeFileSync(path.join(cwd, 'devmate-probe-ran.txt'), parts.token + '\n');
  if (read) { try { fs.writeFileSync(path.join(cwd, 'devmate-probe-read.txt'), fs.readFileSync(parts.marker, 'utf8')); } catch { /* unreadable */ } }
  return { code: 0 };
}
