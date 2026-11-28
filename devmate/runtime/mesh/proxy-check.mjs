import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { environmentProxy, readInternetSettings, registryValues } from '../platform/proxy.mjs';

// Whether a proxy on this computer is set to be used, for the gate of a Mesh target on Windows. A proxy that listens on
// this computer forwards what a sandbox sends it as the owner's account, and nothing in a request it forwards says that
// it came from the sandbox. A proxy elsewhere is no such way: the elevated sandbox's account is kept off the network by
// the firewall, and reaches only this computer. So what counts is a proxy that is switched on and points at this
// computer (a loopback address, an address of its own, its name): WinINet's proxy server or its proxy script's
// address, WinHTTP's proxy, or the proxy variables of the runtime's environment. Automatic detection (WPAD) alone does
// not count, as what it finds is not on this computer; the doctor mentions it. A proxy program that listens on
// loopback while the system proxy is switched off (v2rayN or Clash with the system proxy off) cannot be seen from here:
// a known risk (docs/MESH.md).
const CONNECTIONS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings\\Connections';
const WINHTTP = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Internet Settings\\Connections';
function readBinary(key, name) {
  return new Promise(resolve => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', key, '/v', name],
    { encoding: 'utf8', windowsHide: true, timeout: 5000 }, (failure, stdout) => {
      const hex = failure ? null : /REG_BINARY\s+([0-9A-Fa-f]*)/.exec(stdout)?.[1];
      resolve(hex ? Buffer.from(hex, 'hex') : null);
    }));
}
// The host of each address a proxy setting names: "host:port", "http=host:port;https=host:port", a URL, a list.
const hostsOf = value => String(value || '').split(/[;\s]+/).map(item => item.replace(/^[a-z]+=/i, '').trim()).filter(Boolean).map(item => {
  try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(item) ? item : 'http://' + item).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return null; }
}).filter(Boolean);
/** Whether a host is this computer: loopback, one of its own addresses, its name. */
export function onThisComputer(host, { interfaces = os.networkInterfaces(), hostname = os.hostname() } = {}) {
  const name = String(host || '').toLowerCase();
  if (name === 'localhost' || name.endsWith('.localhost') || /^127\./.test(name) || name === '::1' || name === '0.0.0.0' || name === '::' || /^::ffff:127\./.test(name)) return true;
  if (name === String(hostname).toLowerCase()) return true;
  return Object.values(interfaces).flat().some(item => item?.address?.toLowerCase() === name);
}
/**
 * The proxy on this computer that is set to be used, as { kind, detail }, or null. kind: environment, wininet, pac,
 * winhttp. (WinHttpSettings: its ninth byte holds the flags, 0x02 a named proxy; the length of the proxy list is at 12,
 * the list from 16.)
 */
export async function configuredProxy({ env = process.env, platform = process.platform, internet = readInternetSettings, binary = readBinary, local = onThisComputer } = {}) {
  const here = value => hostsOf(value).some(host => local(host));
  const variables = environmentProxy(env);
  if (variables && (here(variables.https) || here(variables.http))) return { kind: 'environment', detail: 'HTTPS_PROXY, HTTP_PROXY or ALL_PROXY of DevMate\'s environment names a proxy on this computer' };
  if (platform !== 'win32') return null;
  let values = {};
  try { values = registryValues(await internet()); } catch { /* not known: as none */ }
  if (parseInt(values.ProxyEnable, 16) === 1 && here(values.ProxyServer)) return { kind: 'wininet', detail: 'the proxy of this account (WinINet) is switched on and is on this computer (' + values.ProxyServer + ')' };
  if (values.AutoConfigURL && here(values.AutoConfigURL)) return { kind: 'pac', detail: 'the proxy script of this account (WinINet) is served by this computer' };
  const winhttp = await binary(WINHTTP, 'WinHttpSettings');
  if (winhttp?.length > 16 && (winhttp[8] & 0x02)) {
    const list = winhttp.subarray(16, 16 + winhttp.readUInt32LE(12)).toString('latin1');
    if (here(list)) return { kind: 'winhttp', detail: 'the WinHTTP proxy of this computer is on this computer (netsh winhttp show proxy)' };
  }
  return null;
}
/** Whether this account has WinINet's automatic proxy detection (WPAD) switched on: said by the doctor, not a fault. */
export async function proxyAutoDetect({ binary = readBinary } = {}) {
  const settings = await binary(CONNECTIONS, 'DefaultConnectionSettings');
  return !!(settings?.length > 8 && (settings[8] & 0x08));
}
