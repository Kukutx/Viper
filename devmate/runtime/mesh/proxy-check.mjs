import path from 'node:path';
import { execFile } from 'node:child_process';
import { environmentProxy, windowsSystemProxy } from '../platform/proxy.mjs';

// Whether this computer is set to send requests through a proxy, for the gate of a Mesh target on Windows. A proxy that
// listens on this computer forwards what a sandbox sends it as the owner's account, and nothing in a request it
// forwards says that it came from the sandbox: where one is set, the target is not enabled (system_proxy). "Set" is one
// that is switched on: WinINet's proxy or proxy script (windowsSystemProxy), WinINet's automatic detection (WPAD),
// WinHTTP's proxy, or the proxy variables of the runtime's environment. One that is written down and switched off is
// not, whatever listens on its port now: a program that forwards on its own, like ssh -D, cannot be seen from here at
// all (docs/MESH.md, the risks).
const INTERNET = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings\\Connections';
const WINHTTP = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Internet Settings\\Connections';
function readBinary(key, name) {
  return new Promise(resolve => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', key, '/v', name],
    { encoding: 'utf8', windowsHide: true, timeout: 5000 }, (failure, stdout) => {
      const hex = failure ? null : /REG_BINARY\s+([0-9A-Fa-f]*)/.exec(stdout)?.[1];
      resolve(hex ? Buffer.from(hex, 'hex') : null);
    }));
}
/**
 * The proxy this computer is set to use, as { kind, detail }, or null. kind: environment, wininet, pac, wpad, winhttp.
 * (The flags of DefaultConnectionSettings are its ninth byte, 0x08 automatic detection; those of WinHttpSettings too,
 * 0x02 a named proxy.)
 */
export async function configuredProxy({ env = process.env, platform = process.platform, wininet = windowsSystemProxy, binary = readBinary } = {}) {
  if (environmentProxy(env)) return { kind: 'environment', detail: 'HTTPS_PROXY, HTTP_PROXY or ALL_PROXY is set for DevMate' };
  if (platform !== 'win32') return null;
  const system = await wininet();
  if (system) return system.script ? { kind: 'pac', detail: 'a proxy script is set for this account (WinINet)' } : { kind: 'wininet', detail: 'a proxy is switched on for this account (WinINet)' };
  const connection = await binary(INTERNET, 'DefaultConnectionSettings');
  if (connection?.length > 8 && (connection[8] & 0x08)) return { kind: 'wpad', detail: 'automatic proxy detection (WPAD) is switched on for this account' };
  const winhttp = await binary(WINHTTP, 'WinHttpSettings');
  if (winhttp?.length > 8 && (winhttp[8] & 0x02)) return { kind: 'winhttp', detail: 'a WinHTTP proxy is set for this computer (netsh winhttp show proxy)' };
  return null;
}
