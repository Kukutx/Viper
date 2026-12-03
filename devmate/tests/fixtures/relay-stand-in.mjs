import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// A server for the relay script (runtime-relay*.test.mjs), as stand-ins, with Oracle's firewall as it comes.
// Oracle's Ubuntu, as it comes: SSH is let through, and the INPUT chain ends with a REJECT.
export const ORACLE = ['-P INPUT ACCEPT', '-A INPUT -m state --state RELATED,ESTABLISHED -j ACCEPT', '-A INPUT -p icmp -j ACCEPT', '-A INPUT -i lo -j ACCEPT',
  '-A INPUT -p udp -m udp --sport 123 -j ACCEPT', '-A INPUT -p tcp -m state --state NEW -m tcp --dport 22 -j ACCEPT', '-A INPUT -j REJECT --reject-with icmp-host-prohibited'];
// A server for the relay script, as stand-ins: Caddy 2.10, iptables with its INPUT chain in a file, netfilter-persistent.
// saveFails: its iptables-save ends with an error, after it began to print the rules.
export function standInServer(work, rules, { persistent = true, saveFails = false } = {}) {
  const root = path.join(work, 'root'), bin = path.join(work, 'bin'), calls = path.join(work, 'calls.log'), file = path.join(work, 'rules');
  fs.mkdirSync(path.join(root, 'etc', 'caddy'), { recursive: true }); fs.mkdirSync(bin, { recursive: true }); fs.writeFileSync(calls, '');
  fs.writeFileSync(file, rules.join('\n') + '\n');
  const stand = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho "' + name + ' $*" >> "' + calls + '"\n' + body + '\n', { mode: 0o755 });
  stand('caddy', 'if [ "${1:-}" = version ]; then echo "v2.10.2 stand-in"; fi');
  // A stand-in for iptables that keeps its INPUT chain in a file: -S, -I at a place among the rules, -D by the rule.
  stand('iptables', String.raw`F="${file}"
case "$1" in
  -S) cat "$F";;
  -I) shift 2; N="$1"; shift; R="-A INPUT $*"; awk -v n="$N" -v r="$R" '/^-A /{c++; if (c == n) print r} {print} END {if (c < n) print r}' "$F" > "$F.next" && mv "$F.next" "$F";;
  -D) shift 2; R="-A INPUT $*"; grep -vxF -- "$R" "$F" > "$F.next" || true; mv "$F.next" "$F";;
  *) exit 2;;
esac`);
  stand('iptables-save', saveFails ? 'echo "*filter"; exit 1' : 'cat "' + file + '"');
  if (persistent) stand('netfilter-persistent', '');
  const attempt = (script, env = {}) => {
    const at = path.join(work, 'script.sh'); fs.writeFileSync(at, script);
    return spawnSync('sh', [at], { encoding: 'utf8', env: { PATH: bin + ':/usr/bin:/bin', DEVMATE_RELAY_ROOT: root, DEVMATE_RELAY_FIREWALL: '1', SSH_CLIENT: '198.51.100.7 51234 22', ...env } });
  };
  const run = (script, env = {}) => { const result = attempt(script, env); assert.equal(result.status, 0, result.stdout + result.stderr); return result.stdout; };
  // The main Caddyfile: written where text is given, and read.
  const caddyfile = text => { const file = path.join(root, 'etc', 'caddy', 'Caddyfile'); if (text !== undefined) fs.writeFileSync(file, text); return fs.readFileSync(file, 'utf8'); };
  return { root, run, attempt, caddyfile, rules: () => fs.readFileSync(file, 'utf8').trim().split('\n'), called: () => fs.readFileSync(calls, 'utf8') };
}
