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
// A binary value of a key: its bytes, or null where the key has no such value. Where the key could not be read, it is
// not known (it throws): reg lists the values of a key that is there, in any language, and fails otherwise.
function readBinary(key, name) {
  return new Promise((resolve, reject) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', key],
    { encoding: 'utf8', windowsHide: true, timeout: 5000 }, (failure, stdout) => {
      if (failure) return reject(Object.assign(new Error('reg could not read ' + key), { code: 'registry_unreadable' }));
      const line = String(stdout).split(/\r?\n/).map(item => /^\s+(\S+)\s+REG_BINARY\s+([0-9A-Fa-f]*)\s*$/.exec(item)).find(match => match?.[1] === name);
      resolve(line ? Buffer.from(line[2], 'hex') : null);
    }));
}
// An IPv4 address written as IPv6 (::ffff:127.0.0.1, which URL writes as ::ffff:7f00:1) is that IPv4 address.
const unmapped = name => {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(name);
  if (dotted) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(name);
  if (!hex) return name;
  const [high, low] = [Number.parseInt(hex[1], 16), Number.parseInt(hex[2], 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
};
// The host of each address a proxy setting names: "host:port", "http=host:port;https=host:port", a URL, a list.
const hostsOf = value => String(value || '').split(/[;\s]+/).map(item => item.replace(/^[a-z]+=/i, '').trim()).filter(Boolean).map(item => {
  try { return unmapped(new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(item) ? item : 'http://' + item).hostname.replace(/^\[|\]$/g, '').toLowerCase()); } catch { return null; }
}).filter(Boolean);
/** A proxy address as it may be shown: whatever names an account in it (user:password@) left out. */
export const shownProxy = value => String(value || '').replace(/(^|[\s;=]|:\/\/)[^\s;=@/]*@/g, '$1');
/** Whether a host is this computer: loopback, one of its own addresses, its name. */
export function onThisComputer(host, { interfaces = os.networkInterfaces(), hostname = os.hostname() } = {}) {
  const name = unmapped(String(host || '').toLowerCase());
  if (name === 'localhost' || name.endsWith('.localhost') || /^127\./.test(name) || name === '::1' || name === '0.0.0.0' || name === '::') return true;
  if (name === String(hostname).toLowerCase()) return true;
  return Object.values(interfaces).flat().some(item => item?.address?.toLowerCase() === name);
}
/**
 * The proxy on this computer that is set to be used, as { kind, detail }, or null. kind: environment, wininet, pac,
 * winhttp, or unknown: what is set could not be read (a proxy that may be set is taken as one). (WinHttpSettings: its
 * ninth byte holds the flags, 0x02 a named proxy; the length of the proxy list is at 12, the list from 16.)
 */
export async function configuredProxy({ env = process.env, platform = process.platform, internet = readInternetSettings, binary = readBinary, local = onThisComputer } = {}) {
  const here = value => hostsOf(value).some(host => local(host));
  const variables = environmentProxy(env);
  if (variables && (here(variables.https) || here(variables.http))) return { kind: 'environment', detail: 'HTTPS_PROXY, HTTP_PROXY or ALL_PROXY of DevMate\'s environment names a proxy on this computer' };
  if (platform !== 'win32') return null;
  let values;
  try { values = registryValues(await internet()); } catch { return { kind: 'unknown', detail: 'the proxy settings of this account (WinINet) could not be read' }; }
  if (parseInt(values.ProxyEnable, 16) === 1 && here(values.ProxyServer)) return { kind: 'wininet', detail: 'the proxy of this account (WinINet) is switched on and is on this computer (' + shownProxy(values.ProxyServer) + ')' };
  if (values.AutoConfigURL && here(values.AutoConfigURL)) return { kind: 'pac', detail: 'the proxy script of this account (WinINet) is served by this computer' };
  let winhttp;
  try { winhttp = await binary(WINHTTP, 'WinHttpSettings'); } catch { return { kind: 'unknown', detail: 'the WinHTTP proxy of this computer could not be read' }; }
  if (winhttp?.length > 16 && (winhttp[8] & 0x02)) {
    const list = winhttp.subarray(16, 16 + winhttp.readUInt32LE(12)).toString('latin1');
    if (here(list)) return { kind: 'winhttp', detail: 'the WinHTTP proxy of this computer is on this computer (netsh winhttp show proxy)' };
  }
  return null;
}
/** Whether this account has WinINet's automatic proxy detection (WPAD) switched on: said by the doctor, not a fault. */
export async function proxyAutoDetect({ binary = readBinary } = {}) {
  const settings = await binary(CONNECTIONS, 'DefaultConnectionSettings').catch(() => null);
  return !!(settings?.length > 8 && (settings[8] & 0x08));
}
