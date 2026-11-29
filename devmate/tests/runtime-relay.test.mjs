import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { relaySettings, relayScript, relayRemovalScript, setupRelay, removeRelay, relayTarget } from '../runtime/relay.mjs';
import { normalizeSshConfig, sshArguments, ownerAddressArguments, createSshConnection } from '../runtime/ssh-connection.mjs';
import { verifyPublicMcp } from '../runtime/connection-verify.mjs';
import { startRuntime } from '../runtime/main.mjs';
import { main as cli } from '../runtime/cli.mjs';
import { normalizeConfig } from '../runtime/config.mjs';

const key = 'k'.repeat(32);
const output = () => { const sink = { text: '', write(value) { sink.text += value; } }; return sink; };

test('a relay is a server of the owner\'s own, named as user@host, with an address that stays', () => {
  assert.deepEqual(relayTarget('deploy@relay.example.com'), { user: 'deploy', host: 'relay.example.com' });
  for (const bad of ['relay.example.com', 'a@b@c', '@host', 'user@', 'us er@host', 'user@-x', 'root@::1']) assert.throws(() => relayTarget(bad), { code: 'invalid_input' }, bad);
  const named = relaySettings({ target: 'deploy@203.0.113.7', domain: 'devmate.example.com', key });
  assert.deepEqual([named.site, named.byAddress, named.publicUrl, named.remotePort, named.allowList], ['devmate.example.com', false, 'https://devmate.example.com/mcp/' + key, 18443, true]);
  // Without a name the relay is reached by the server's address, which then has to be one.
  assert.deepEqual([relaySettings({ target: 'root@203.0.113.7', key }).site, relaySettings({ target: 'root@203.0.113.7', key }).byAddress], ['203.0.113.7', true]);
  assert.throws(() => relaySettings({ target: 'root@relay.example.com', key }), { code: 'invalid_input', message: /--domain/ });
  assert.throws(() => relaySettings({ target: 'root@203.0.113.7', domain: '203.0.113.7', key }), { code: 'invalid_input' });
  assert.throws(() => relaySettings({ target: 'root@203.0.113.7', key: 'short' }), { code: 'invalid_input' });
  // A key that nobody chose is 24 random bytes, new for every relay.
  const fresh = [relaySettings({ target: 'root@203.0.113.7' }).key, relaySettings({ target: 'root@203.0.113.7' }).key];
  assert.match(fresh[0], /^[A-Za-z0-9_-]{32}$/); assert.notEqual(fresh[0], fresh[1]);
});

test('the server script forwards one unguessable path, unbuffered, and by default only to ChatGPT, Claude and the owner', () => {
  const script = relayScript(relaySettings({ target: 'deploy@203.0.113.7', domain: 'devmate.example.com', key }));
  assert.match(script, /^#!\/bin\/sh\nset -eu\n/); assert.ok(!script.includes('\r'));
  assert.match(script, /handle \/mcp\/\$KEY \{/); assert.match(script, /reverse_proxy 127\.0\.0\.1:\$PORT \{\n\t\t\tflush_interval -1/); assert.match(script, /handle \{\n\t\trespond 404/);
  assert.match(script, /respond @stranger \\"devmate-relay: this address is not on the list\\" 403/); assert.match(script, /remote_ip 160\.79\.104\.0\/21/); assert.match(script, /openai\.com\/chatgpt-connectors\.json/);
  // What it says back never carries the key, and the key is on no command line.
  assert.match(script, /say "ready: https:\/\/\$SITE\/mcp\/<key> forwards/); assert.equal(script.split(key).length - 1, 1, 'the key is written once, into a variable');
  // A name of its own gets an ordinary certificate; an address needs the short-lived kind and a Caddy that knows it.
  assert.ok(!script.includes('profile shortlived'));
  const byAddress = relayScript(relaySettings({ target: 'root@203.0.113.7', key }));
  assert.match(byAddress, /profile shortlived/); assert.match(byAddress, /cannot get a certificate for an IP address/);
  // A client that connects by an address names no host: the script for an address sets default_sni, one for a name does not.
  assert.match(byAddress, /default_sni %s # devmate-relay/); assert.ok(!script.includes('default_sni'));
  assert.match(relayRemovalScript(), /default_sni \.\* # devmate-relay/);
  // Where that Caddy comes from when the system's own is too old: Caddy's own repository, by the steps Caddy publishes.
  assert.match(byAddress, /dl\.cloudsmith\.io\/public\/caddy\/stable\/gpg\.key/); assert.match(byAddress, /dnf copr enable -y @caddy\/caddy/); assert.match(byAddress, /It was here before, so it is left as it is/);
  assert.match(relayScript(relaySettings({ target: 'root@203.0.113.7', key, allowList: false })), /ALLOW_LIST='no'/);
  assert.match(relayRemovalScript(), /Caddy was here before and stays/);
  // Tried out under DEVMATE_RELAY_ROOT, the helpers that keep the lists current reload no Caddy: one that runs on the
  // machine would take the trial's configuration. In a real setup (no DEVMATE_RELAY_ROOT) they reload it as before.
  for (const helper of ['REFRESH', 'OWNER']) {
    const body = new RegExp("<<'" + helper + "'\\n([\\s\\S]*?)\\n" + helper + '\\n').exec(script)[1];
    assert.match(body, /\n(?: {2})?if \[ -z "\$\{DEVMATE_RELAY_ROOT:-\}" \] && command -v caddy >\/dev\/null 2>&1[^\n]*; then caddy reload/, helper);
    assert.equal(body.match(/caddy reload/g).length, 1, helper);
  }
});

test('the server script really runs: it writes the site, keeps a good list, is the same when run again, and is removed without a trace',
  { skip: process.platform === 'win32' && 'a POSIX shell script; run on Linux and macOS' }, t => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-')), root = path.join(work, 'root'), bin = path.join(work, 'bin'), calls = path.join(work, 'calls.log');
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, 'etc', 'caddy'), { recursive: true }); fs.mkdirSync(bin);
    fs.writeFileSync(path.join(root, 'etc', 'caddy', 'Caddyfile'), '# what the distribution ships\n:80 {\n\tfile_server\n}\n');
    // Stand-ins for what needs root or a network. The list is in the shape OpenAI publishes it.
    const list = JSON.stringify({ creationTime: '2026-10-06T23:18:01', prefixes: Array.from({ length: 40 }, (_, index) => ({ ipv4Prefix: '198.18.' + index + '.0/28' })) });
    fs.writeFileSync(path.join(work, 'list.json'), list);
    const stand = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho "' + name + ' $*" >> "' + calls + '"\n' + body + '\n', { mode: 0o755 });
    stand('caddy', 'if [ "${1:-}" = version ]; then echo "v2.10.2 stand-in"; fi');
    stand('systemctl', ''); stand('curl', 'if [ -n "${CURL_FAILS:-}" ]; then exit 22; fi\ncat "' + path.join(work, 'list.json') + '"');
    const run = (script, env = {}, args = []) => {
      const file = path.join(work, 'script.sh'); fs.writeFileSync(file, script);
      const result = spawnSync('sh', [file, ...args], { encoding: 'utf8', env: { PATH: bin + ':/usr/bin:/bin', DEVMATE_RELAY_ROOT: root, SSH_CLIENT: '198.51.100.7 51234 22', ...env } });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return result.stdout;
    };
    const devmate = path.join(root, 'etc', 'caddy', 'devmate'), read = name => fs.readFileSync(path.join(devmate, name), 'utf8');
    const script = relayScript(relaySettings({ target: 'deploy@203.0.113.7', domain: 'devmate.example.com', key }));
    assert.match(run(script), /devmate-relay: ready: https:\/\/devmate\.example\.com\/mcp\/<key> forwards to 127\.0\.0\.1:18443/);
    assert.match(read('site.caddy'), /^# Written by "devmate relay setup"[^\n]*\ndevmate\.example\.com \{\n\thandle \/mcp\/k{32} \{\n\t\t@stranger \{/);
    assert.match(read('site.caddy'), new RegExp('import ' + devmate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/owner\\.ranges'));
    // The Mesh's two paths are forwarded from any address, outside the list: their own credentials are the door.
    assert.match(read('site.caddy'), /\n\t\}\n\thandle \/mesh\/mcp \{\n\t\treverse_proxy 127\.0\.0\.1:18443 \{\n\t\t\tflush_interval -1\n\t\t\}\n\t\}\n\thandle \/mesh\/phone\* \{\n\t\treverse_proxy 127\.0\.0\.1:18443\n\t\}\n\thandle \{\n\t\trespond 404\n/);
    assert.equal(read('openai.ranges').trim().split(' ').length, 41, 'the forty published ranges after the directive'); assert.equal(read('anthropic.ranges'), 'remote_ip 160.79.104.0/21\n');
    assert.equal(read('owner.ranges'), 'remote_ip 198.51.100.7\n', 'the address this computer connected from');
    const main = () => fs.readFileSync(path.join(root, 'etc', 'caddy', 'Caddyfile'), 'utf8');
    assert.match(main(), /^# what the distribution ships\n:80 \{\n\tfile_server\n\}\n\nimport devmate\/site\.caddy\n$/);
    // Run again: the same files, the import line once.
    const before = [read('site.caddy'), read('openai.ranges'), main()];
    run(script);
    assert.deepEqual([read('site.caddy'), read('openai.ranges'), main()], before);
    // This computer's address changed: its helper replaces that one entry.
    run(fs.readFileSync(path.join(root, 'usr', 'local', 'lib', 'devmate', 'allow-owner'), 'utf8'), { SSH_CLIENT: '203.0.113.44 4000 22' });
    assert.equal(read('owner.ranges'), 'remote_ip 203.0.113.44\n');
    // The published list cannot be read, or is suddenly almost empty: the good one stays.
    const refresh = fs.readFileSync(path.join(root, 'usr', 'local', 'lib', 'devmate', 'refresh-allow'), 'utf8');
    run(refresh, { CURL_FAILS: '1' }); assert.equal(read('openai.ranges'), before[1]);
    fs.writeFileSync(path.join(work, 'list.json'), JSON.stringify({ prefixes: [{ ipv4Prefix: '198.18.0.0/28' }] }));
    run(refresh); assert.equal(read('openai.ranges'), before[1]);
    // All of it under DEVMATE_RELAY_ROOT (setup twice, a list refreshed, an address changed): no Caddy was reloaded.
    assert.doesNotMatch(fs.readFileSync(calls, 'utf8'), /^caddy reload/m);
    // Removal takes away what setup wrote and leaves a Caddy that was there before.
    assert.match(run(relayRemovalScript()), /removed: the relay\. Caddy was here before and stays\./);
    assert.equal(fs.existsSync(devmate), false); assert.equal(fs.existsSync(path.join(root, 'usr', 'local', 'lib', 'devmate')), false);
    assert.equal(main(), '# what the distribution ships\n:80 {\n\tfile_server\n}\n\n');
  });

// Oracle's Ubuntu, as it comes: SSH is let through, and the INPUT chain ends with a REJECT.
const ORACLE = ['-P INPUT ACCEPT', '-A INPUT -m state --state RELATED,ESTABLISHED -j ACCEPT', '-A INPUT -p icmp -j ACCEPT', '-A INPUT -i lo -j ACCEPT',
  '-A INPUT -p udp -m udp --sport 123 -j ACCEPT', '-A INPUT -p tcp -m state --state NEW -m tcp --dport 22 -j ACCEPT', '-A INPUT -j REJECT --reject-with icmp-host-prohibited'];
// A server for the relay script, as stand-ins: Caddy 2.10, iptables with its INPUT chain in a file, netfilter-persistent.
// saveFails: its iptables-save ends with an error, after it began to print the rules.
function standInServer(work, rules, { persistent = true, saveFails = false } = {}) {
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

test('where the server\'s own firewall turns 80 and 443 away, they are let through before that rule and saved; run again it changes nothing, and removal takes only its own away',
  { skip: process.platform === 'win32' && 'a POSIX shell script; run on Linux and macOS' }, t => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-firewall-'));
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    const script = relayScript(relaySettings({ target: 'ubuntu@203.0.113.7', domain: 'devmate.example.com', key, allowList: false }));
    const ours = port => '-A INPUT -p tcp --dport ' + port + ' -m comment --comment devmate-relay -j ACCEPT';
    const saves = said => said.split('\n').filter(line => line.startsWith('netfilter-persistent save')).length;
    const oracle = standInServer(path.join(work, 'oracle'), ORACLE);
    assert.match(oracle.run(script), /devmate-relay: opened TCP 80 443 in this server's own firewall \(iptables\), before the rule that turned them away/);
    assert.deepEqual(oracle.rules(), [...ORACLE.slice(0, 6), ours(80), ours(443), ORACLE[6]]);
    assert.equal(saves(oracle.called()), 1);
    // Run again: found, and nothing is added; they are saved again (where an earlier save did not keep them, this one does).
    assert.doesNotMatch(oracle.run(script), /opened TCP/);
    assert.deepEqual([oracle.rules(), saves(oracle.called())], [[...ORACLE.slice(0, 6), ours(80), ours(443), ORACLE[6]], 2]);
    // Removal takes its own two away again, and saves that.
    assert.match(oracle.run(relayRemovalScript()), /closed again what the relay had opened in this server's own firewall/);
    assert.deepEqual([oracle.rules(), saves(oracle.called())], [ORACLE, 3]);

    // Let through by hand already (as on the first real relay): nothing is added, and removal leaves the owner's rules.
    const byHand = [...ORACLE.slice(0, 6), '-A INPUT -p tcp -m state --state NEW -m tcp --dport 80 -j ACCEPT', '-A INPUT -p tcp -m state --state NEW -m tcp --dport 443 -j ACCEPT', ORACLE[6]];
    const owners = standInServer(path.join(work, 'by-hand'), byHand);
    assert.doesNotMatch(owners.run(script), /opened TCP/);
    owners.run(relayRemovalScript());
    assert.deepEqual([owners.rules(), saves(owners.called())], [byHand, 0]);
    // One port by hand, as a list (multiport), the other not; and a DROP instead of a REJECT.
    const half = [...ORACLE.slice(0, 6), '-A INPUT -p tcp -m multiport --dports 22,443 -j ACCEPT', '-A INPUT -j DROP'];
    const partly = standInServer(path.join(work, 'half'), half);
    assert.match(partly.run(script), /opened TCP 80 in/);
    assert.deepEqual(partly.rules(), [...half.slice(0, 7), ours(80), half[7]]);
    // Without netfilter-persistent the rules are written into /etc/iptables/rules.v4, which nothing there loads when the
    // server starts: that a restart takes 80 and 443 away again is said, with what keeps them.
    const plain = standInServer(path.join(work, 'plain'), ORACLE, { persistent: false });
    assert.match(plain.run(script), /devmate-relay: warning: this server has no netfilter-persistent, which loads \/etc\/iptables\/rules\.v4 when it starts: .*restart.*netfilter-persistent/);
    assert.equal(fs.readFileSync(path.join(plain.root, 'etc', 'iptables', 'rules.v4'), 'utf8').trim().split('\n').filter(line => line.includes('devmate-relay')).length, 2);
    // Run again with its rules in place: saved again, and said again.
    fs.rmSync(path.join(plain.root, 'etc', 'iptables', 'rules.v4'));
    assert.match(plain.run(script), /devmate-relay: warning: this server has no netfilter-persistent/);
    assert.equal(fs.readFileSync(path.join(plain.root, 'etc', 'iptables', 'rules.v4'), 'utf8').trim().split('\n').filter(line => line.includes('devmate-relay')).length, 2);
    // Where that file cannot be written either, that is what is said.
    const unwritable = standInServer(path.join(work, 'unwritable'), ORACLE, { persistent: false });
    fs.mkdirSync(path.join(unwritable.root, 'etc', 'iptables', 'rules.v4'), { recursive: true });
    const notWritten = unwritable.run(script);
    assert.match(notWritten, /devmate-relay: warning: this server has no netfilter-persistent, and its firewall rules could not be written into \/etc\/iptables\/rules\.v4 either/);
    assert.doesNotMatch(notWritten, /it is written in that file/);
    // What lets another protocol through, or only what is established, or only from somewhere, is no way in for TCP:
    // the relay's own rule is added all the same.
    for (const other of ['-A INPUT -p udp -m udp --dport 443 -j ACCEPT', '-A INPUT -p tcp -m conntrack --ctstate RELATED,ESTABLISHED -m tcp --dport 443 -j ACCEPT', '-A INPUT -d 10.0.0.5/32 -p tcp -m tcp --dport 443 -j ACCEPT',
      '-A INPUT -p tcp -m tcp --sport 12345 --dport 443 -j ACCEPT', '-A INPUT -p tcp -m iprange --src-range 10.0.0.1-10.0.0.9 -m tcp --dport 443 -j ACCEPT', '-A INPUT -p tcp -m tcp --dport 443 -m limit --limit 5/min -j ACCEPT']) {
      const rules = [...ORACLE.slice(0, 6), other, ORACLE[6]], server = standInServer(path.join(work, 'other-' + rules.length + '-' + other.length), rules);
      assert.match(server.run(script), /opened TCP 80 443 in/, other);
      assert.deepEqual(server.rules(), [...rules.slice(0, 7), ours(80), ours(443), ORACLE[6]], other);
    }
    // Nothing turns anything away (no REJECT, no DROP): nothing is added.
    const open = standInServer(path.join(work, 'open'), ORACLE.slice(0, 6));
    assert.doesNotMatch(open.run(script), /opened TCP/); assert.deepEqual(open.rules(), ORACLE.slice(0, 6));
    // Tried out under DEVMATE_RELAY_ROOT without DEVMATE_RELAY_FIREWALL: the firewall is not looked at at all.
    const untouched = standInServer(path.join(work, 'untouched'), ORACLE);
    untouched.run(script, { DEVMATE_RELAY_FIREWALL: '' });
    assert.deepEqual([untouched.rules(), untouched.called().includes('iptables')], [ORACLE, false]);
  });
test('a rule before the one that turns them away lets a port through only by the ports it names and only where it accepts: not by what its comment says, nor without -j ACCEPT',
  { skip: process.platform === 'win32' && 'a POSIX shell script; run on Linux and macOS' }, t => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-rules-'));
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    const script = relayScript(relaySettings({ target: 'ubuntu@203.0.113.7', domain: 'devmate.example.com', key, allowList: false }));
    const ours = port => '-A INPUT -p tcp --dport ' + port + ' -m comment --comment devmate-relay -j ACCEPT';
    // A rule with no target does nothing to what it matches; a comment is only words; a range is not looked into.
    const others = ['-A INPUT -p tcp -m tcp --dport 443', '-A INPUT -p tcp -m multiport --dports 80,443', '-A INPUT -p tcp -m tcp --dport 22 -m comment --comment "was --dport 443 once" -j ACCEPT',
      '-A INPUT -p tcp -m comment --comment "--dports 80,443 " -m tcp --dport 22 -j ACCEPT', '-A INPUT -p tcp -m multiport --dports 400:500 -j ACCEPT'];
    // (Each is looked at, whatever the one before it did.)
    const found = others.map((other, index) => {
      const rules = [...ORACLE.slice(0, 6), other, ORACLE[6]], server = standInServer(path.join(work, 'other-' + index), rules), said = server.run(script);
      return [other, /opened TCP 80 443 in/.test(said) ? 'both opened' : said.match(/opened TCP [0-9 ]+ in/)?.[0] || 'none opened', JSON.stringify(server.rules()) === JSON.stringify([...rules.slice(0, 7), ours(80), ours(443), ORACLE[6]])];
    });
    assert.deepEqual(found, others.map(other => [other, 'both opened', true]));
    // One that accepts them, with a comment of its own: nothing is added.
    const named = [...ORACLE.slice(0, 6), '-A INPUT -p tcp -m multiport --dports 80,443 -m comment --comment "web, by hand" -j ACCEPT', ORACLE[6]];
    const owners = standInServer(path.join(work, 'named'), named);
    assert.doesNotMatch(owners.run(script), /opened TCP/);
    assert.deepEqual(owners.rules(), named);
  });
test('without netfilter-persistent, where the rules cannot be read (iptables-save fails), /etc/iptables/rules.v4 stays as it was, that is said, and the setup goes on',
  { skip: process.platform === 'win32' && 'a POSIX shell script; run on Linux and macOS' }, t => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-save-'));
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    const script = relayScript(relaySettings({ target: 'ubuntu@203.0.113.7', domain: 'devmate.example.com', key, allowList: false }));
    const server = standInServer(path.join(work, 'server'), ORACLE, { persistent: false, saveFails: true }), saved = path.join(server.root, 'etc', 'iptables', 'rules.v4');
    fs.mkdirSync(path.dirname(saved), { recursive: true }); fs.writeFileSync(saved, '# the owner\'s rules\n*filter\n:INPUT ACCEPT [0:0]\nCOMMIT\n');
    const said = server.run(script);
    assert.equal(fs.readFileSync(saved, 'utf8'), '# the owner\'s rules\n*filter\n:INPUT ACCEPT [0:0]\nCOMMIT\n');
    assert.deepEqual(fs.readdirSync(path.dirname(saved)), ['rules.v4'], 'nothing else is left there');
    assert.match(said, /devmate-relay: warning: this server has no netfilter-persistent, and its firewall rules could not be read \(iptables-save failed\): \/etc\/iptables\/rules\.v4 is left as it was/);
    assert.doesNotMatch(said, /it is written in that file/);
    // It went on: 80 and 443 are let through, and the site is written.
    assert.match(said, /opened TCP 80 443 in/);
    assert.match(fs.readFileSync(path.join(server.root, 'etc', 'caddy', 'devmate', 'site.caddy'), 'utf8'), /^# Written by "devmate relay setup"/);
  });
// Ubuntu's own Caddyfile, as its package ships it: no global options.
const UBUNTU = '# The Caddyfile is an easy way to configure your Caddy web server.\n#\n# Unless the file starts with a global options block, the first\n# uncommented line is always the address of your site.\n:80 {\n\troot * /usr/share/caddy\n\tfile_server\n}\n';
test('a relay reached by its address gives Caddy default_sni of that address: a global block of its own, or one line in the owner\'s, never over another; run again it changes nothing, and removal takes only its own away',
  { skip: process.platform === 'win32' && 'a POSIX shell script; run on Linux and macOS' }, t => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-sni-'));
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    const byAddress = relayScript(relaySettings({ target: 'ubuntu@203.0.113.7', key, allowList: false })), removal = relayRemovalScript();
    const imported = '\nimport devmate/site.caddy\n', line = '\tdefault_sni 203.0.113.7 # devmate-relay\n';
    const block = '# Global options: default_sni, set by devmate relay setup for a relay reached by its address (devmate-relay)\n{\n' + line + '}\n\n';
    // No global block (Ubuntu's own file): a block of the relay's own, first in the file.
    const plain = standInServer(path.join(work, 'plain'), ORACLE.slice(0, 6)); plain.caddyfile(UBUNTU);
    assert.match(plain.run(byAddress), /devmate-relay: set default_sni 203\.0\.113\.7 in the global options of Caddy/);
    assert.equal(plain.caddyfile(), block + UBUNTU + imported);
    assert.doesNotMatch(plain.run(byAddress), /set default_sni/); assert.equal(plain.caddyfile(), block + UBUNTU + imported, 'run again: the same');
    plain.run(removal); assert.equal(plain.caddyfile(), UBUNTU + '\n');
    // A global block of the owner's: one line in it, first, and the rest as it was (a block within it too).
    const options = '{\n\temail ops@example.com\n\tservers {\n\t\tprotocols h1 h2\n\t}\n}\n\n';
    const owned = standInServer(path.join(work, 'owned'), ORACLE.slice(0, 6)); owned.caddyfile('# mine\n' + options + UBUNTU);
    owned.run(byAddress);
    assert.equal(owned.caddyfile(), '# mine\n{\n' + line + options.slice(2) + UBUNTU + imported);
    owned.run(byAddress); assert.equal(owned.caddyfile(), '# mine\n{\n' + line + options.slice(2) + UBUNTU + imported, 'run again: the same');
    owned.run(removal); assert.equal(owned.caddyfile(), '# mine\n' + options + UBUNTU + '\n');
    // A default_sni of another value is the owner's: not written over, and setup stops and says so, with nothing written:
    // the site of a relay set up before (its key, which the runtime still uses) stays as it was.
    const elsewhere = '{\n\tdefault_sni 198.51.100.9\n}\n\n' + UBUNTU;
    const clash = standInServer(path.join(work, 'clash'), ORACLE.slice(0, 6)); clash.caddyfile(elsewhere);
    const site = path.join(clash.root, 'etc', 'caddy', 'devmate', 'site.caddy'), before = '# the site of a relay set up before, with its key\n';
    fs.mkdirSync(path.dirname(site), { recursive: true }); fs.writeFileSync(site, before);
    const refused = clash.attempt(byAddress);
    assert.equal(refused.status, 8, refused.stdout + refused.stderr);
    assert.match(refused.stdout, /devmate-relay: error: the main Caddyfile \(.*Caddyfile\) sets default_sni 198\.51\.100\.9\. A relay reached by its address needs default_sni 203\.0\.113\.7/);
    assert.equal(clash.caddyfile(), elsewhere);
    assert.equal(fs.readFileSync(site, 'utf8'), before);
    // So does it where the server's own firewall cannot be opened.
    const shut = standInServer(path.join(work, 'shut'), ORACLE); shut.caddyfile(UBUNTU);
    const shutSite = path.join(shut.root, 'etc', 'caddy', 'devmate', 'site.caddy');
    fs.mkdirSync(path.dirname(shutSite), { recursive: true }); fs.writeFileSync(shutSite, before);
    fs.writeFileSync(path.join(path.dirname(shut.root), 'bin', 'iptables'), '#!/bin/sh\n[ "$1" = -S ] && printf \'%s\\n\' ' + ORACLE.map(rule => "'" + rule + "'").join(' ') + ' && exit 0\nexit 1\n', { mode: 0o755 });
    const unopened = shut.attempt(byAddress, { DEVMATE_RELAY_FIREWALL: '1' });
    assert.equal(unopened.status, 7, unopened.stdout + unopened.stderr);
    assert.equal(fs.readFileSync(shutSite, 'utf8'), before);
    // And where Caddy does not accept what the setup wrote: the site that was there before is put back.
    const refusing = standInServer(path.join(work, 'refusing'), ORACLE.slice(0, 6)); refusing.caddyfile(UBUNTU);
    const refusingSite = path.join(refusing.root, 'etc', 'caddy', 'devmate', 'site.caddy');
    fs.mkdirSync(path.dirname(refusingSite), { recursive: true }); fs.writeFileSync(refusingSite, before);
    fs.writeFileSync(path.join(path.dirname(refusing.root), 'bin', 'caddy'), '#!/bin/sh\ncase "${1:-}" in version) echo "v2.10.2 stand-in";; validate) echo "Error: adapting config: stand-in refuses"; exit 1;; esac\n', { mode: 0o755 });
    const invalid = refusing.attempt(byAddress);
    assert.equal(invalid.status, 5, invalid.stdout + invalid.stderr);
    assert.match(invalid.stdout, /devmate-relay: error: Caddy does not accept the configuration/);
    assert.equal(fs.readFileSync(refusingSite, 'utf8'), before);
    assert.equal(fs.readdirSync(path.dirname(refusingSite)).some(name => name.includes('devmate-previous')), false, 'nothing of the attempt is left beside it');
    // The same value set by the owner already: nothing is added, and removal leaves it.
    const already = '{\n\tdefault_sni 203.0.113.7\n}\n\n' + UBUNTU;
    const same = standInServer(path.join(work, 'same'), ORACLE.slice(0, 6)); same.caddyfile(already);
    assert.doesNotMatch(same.run(byAddress), /set default_sni/); assert.equal(same.caddyfile(), already + imported);
    same.run(removal); assert.equal(same.caddyfile(), already + '\n');
    // A relay with a name of its own: its clients name it, and nothing is added.
    const named = standInServer(path.join(work, 'named'), ORACLE.slice(0, 6)); named.caddyfile(UBUNTU);
    named.run(relayScript(relaySettings({ target: 'ubuntu@203.0.113.7', domain: 'devmate.example.com', key, allowList: false })));
    assert.equal(named.caddyfile(), UBUNTU + imported);
  });
test('a relay gets a current Caddy from Caddy\'s own repository, by its address or with a name, and one this script took from the system before is brought up to date; the owner\'s is left alone',
  { skip: process.platform === 'win32' ? 'a POSIX shell script; run on Linux and macOS' : spawnSync('sh', ['-c', 'command -v caddy'], { env: { PATH: '/usr/bin:/bin' } }).status === 0 && 'this machine has a Caddy of its own' }, t => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-caddy-'));
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    // A server, as stand-ins: its package manager installs Caddy 2.6 from the system's packages (or none at all), and
    // 2.10 once Caddy's own repository is on the list, which cannot be reached where reachable is false and whose
    // package does not download where downloadable is false. A server that is not listed has read no package lists
    // yet: it finds nothing to install before apt-get update; a source of Caddy's without its key makes the update fail,
    // as an unsigned repository does. With manager dnf it has dnf and no apt (the programs of this machine but those),
    // and Caddy's COPR in the file dnf keeps for it. Nothing here reaches a network or needs root.
    const sys = path.join(work, 'sys');
    const server = (name, { caddy, packaged = true, reachable = true, downloadable = true, listed = true, manager = 'apt' } = {}) => {
      const root = path.join(work, name, 'root'), bin = path.join(work, name, 'bin'), calls = path.join(work, name, 'calls.log'), lists = path.join(work, name, 'lists');
      fs.mkdirSync(path.join(root, 'etc', 'caddy'), { recursive: true }); fs.mkdirSync(bin); fs.writeFileSync(calls, '');
      if (listed) fs.writeFileSync(lists, '');
      const stand = (tool, body) => fs.writeFileSync(path.join(bin, tool), '#!/bin/sh\necho "' + tool + ' $*" >> "' + calls + '"\n' + body + '\n', { mode: 0o755 });
      const installed = version => '#!/bin/sh\nif [ "${1:-}" = version ]; then echo "' + version + ' stand-in"; fi\n';
      if (caddy) fs.writeFileSync(path.join(bin, 'caddy'), installed(caddy), { mode: 0o755 });
      const source = path.join(root, 'etc', 'apt', 'sources.list.d', 'caddy-stable.list'), keyring = path.join(root, 'usr', 'share', 'keyrings', 'caddy-stable-archive-keyring.gpg');
      const copr = path.join(root, 'etc', 'yum.repos.d', '_copr:copr.fedorainfracloud.org:group_caddy:caddy.repo');
      const give = String.raw`printf '#!/bin/sh\nif [ "$1" = version ]; then echo "%s stand-in"; fi\n' "$VERSION" > "${path.join(bin, 'caddy')}"; chmod 755 "${path.join(bin, 'caddy')}"`;
      if (manager === 'dnf') stand('dnf', String.raw`case "$*" in
*"copr enable"*) mkdir -p "${path.dirname(copr)}"; printf '[copr:copr.fedorainfracloud.org:group_caddy:caddy]\nenabled=1\n' > "${copr}";;
*" caddy") if grep -qs '^enabled=1' "${copr}"; then VERSION=v2.10.2; else VERSION=v2.6.2; fi; ${give};;
esac`);
      else stand('apt-get', String.raw`case "$*" in
*update*) if [ -s "${source}" ] && [ ! -s "${keyring}" ]; then echo "E: The repository of Caddy is not signed." >&2; exit 100; fi; : > "${lists}"; exit 0;;
esac
[ -e "${lists}" ] || { echo "E: Unable to locate package" >&2; exit 100; }
case "$*" in
*" caddy")
  if [ -s "${source}" ]; then [ "${downloadable}" = true ] || { echo "E: Failed to fetch caddy_2.10.2_arm64.deb" >&2; exit 100; }; VERSION=v2.10.2
  elif [ "${packaged}" = true ]; then VERSION=v2.6.2; else echo "E: Unable to locate package caddy" >&2; exit 100; fi
  ${give};;
esac`);
      // (Without apt: this machine's programs, but not its package managers, after the stand-ins.)
      if (manager === 'dnf' && !fs.existsSync(sys)) {
        fs.mkdirSync(sys);
        for (const dir of ['/usr/bin', '/bin']) for (const entry of fs.readdirSync(dir)) {
          if (['apt', 'apt-get', 'apt-cache', 'dpkg', 'dnf', 'yum', 'apk', 'caddy'].includes(entry) || fs.existsSync(path.join(sys, entry))) continue;
          try { fs.symlinkSync(path.join(dir, entry), path.join(sys, entry)); } catch { /* one that cannot be linked is not needed here */ }
        }
      }
      stand('curl', reachable ? 'echo "deb [signed-by=/usr/share/keyrings/caddy-stable-archive-keyring.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main"' : 'echo "curl: (6) Could not resolve host: dl.cloudsmith.io" >&2; exit 6');
      stand('gpg', 'while [ $# -gt 0 ]; do if [ "$1" = -o ]; then cat > "$2"; fi; shift; done');
      const run = script => { const file = path.join(work, name, 'script.sh'); fs.writeFileSync(file, script);
        return spawnSync('sh', [file], { encoding: 'utf8', env: { PATH: bin + ':' + (manager === 'dnf' ? sys : '/usr/bin:/bin'), DEVMATE_RELAY_ROOT: root, SSH_CLIENT: '198.51.100.7 51234 22' } }); };
      // (Tried out under DEVMATE_RELAY_ROOT, removal uninstalls no package: uninstalled is what apt-get remove leaves.)
      const uninstalled = () => fs.rmSync(path.join(bin, 'caddy'), { force: true });
      return { root, run, source, keyring, copr, uninstalled, called: () => fs.readFileSync(calls, 'utf8'), has: (...parts) => fs.existsSync(path.join(root, ...parts)),
        mark: () => { const file = path.join(root, 'etc', 'caddy', '.repository-by-devmate'); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null; } };
    };
    const byAddress = relayScript(relaySettings({ target: 'root@203.0.113.7', key })), named = relayScript(relaySettings({ target: 'root@203.0.113.7', domain: 'devmate.example.com', key }));
    // (The package lists are read before the repository's prerequisites are installed, and again once its source is there.)
    const fromCaddy = /(^|\n)apt-get update -qq\napt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg\n(.*\n)*apt-get update -qq\napt-get install -y -qq caddy\n/;

    // Nothing installed: Caddy comes from its own repository at once; the system's old one is not installed first.
    const fresh = server('fresh'), first = fresh.run(byAddress);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.match(first.stdout, /devmate-relay: ready: https:\/\/203\.0\.113\.7\/mcp\/<key> forwards to 127\.0\.0\.1:18443 \(v2\.10\.2 stand-in\)/);
    assert.match(fresh.called(), fromCaddy); assert.doesNotMatch(first.stdout, /packages of this system/);
    assert.match(fresh.called(), /gpg --batch --yes --dearmor -o .*caddy-stable-archive-keyring\.gpg/);
    assert.match(fs.readFileSync(fresh.source, 'utf8'), /^deb \[signed-by=/); assert.ok(fresh.has('usr', 'share', 'keyrings', 'caddy-stable-archive-keyring.gpg'));
    assert.ok(fresh.has('etc', 'caddy', '.installed-by-devmate') && fresh.has('etc', 'caddy', '.repository-by-devmate'));
    assert.match(fs.readFileSync(path.join(fresh.root, 'etc', 'caddy', 'devmate', 'site.caddy'), 'utf8'), /profile shortlived/);
    // Taking the relay off takes the repository off as well: the server is as it was.
    assert.match(fresh.run(relayRemovalScript()).stdout, /removed: the relay, and Caddy, which this had installed/);
    assert.ok(!fs.existsSync(fresh.source) && !fresh.has('usr', 'share', 'keyrings', 'caddy-stable-archive-keyring.gpg') && !fresh.has('etc', 'caddy', '.repository-by-devmate') && !fresh.has('etc', 'caddy', '.installed-by-devmate'));
    // Set up again after that with a name: the current Caddy again, not the system's (the 2.11.9 that became 2.6.2).
    fresh.uninstalled(); fs.writeFileSync(path.join(work, 'fresh', 'calls.log'), '');
    const again = fresh.run(named);
    assert.match(fresh.called(), fromCaddy, 'Caddy was installed again, from its repository');
    assert.equal(again.status, 0, again.stdout + again.stderr); assert.match(again.stdout, /ready: https:\/\/devmate\.example\.com\/mcp\/<key> forwards to 127\.0\.0\.1:18443 \(v2\.10\.2 stand-in\)/);
    assert.equal(fs.readFileSync(path.join(fresh.root, 'etc', 'caddy', '.repository-by-devmate'), 'utf8'), 'source\nkeyring\n', 'the mark names what setup added');

    // Caddy's repository configured by the owner already, Caddy not installed: setup installs Caddy from it, and
    // taking the relay off takes Caddy away again but leaves the owner's repository as it was.
    const ownSource = 'deb [signed-by=/usr/share/keyrings/caddy-stable-archive-keyring.gpg arch=arm64] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main\n';
    const configured = server('configured'); fs.mkdirSync(path.dirname(configured.source), { recursive: true }); fs.writeFileSync(configured.source, ownSource);
    const ownKeyring = path.join(configured.root, 'usr', 'share', 'keyrings', 'caddy-stable-archive-keyring.gpg'); fs.mkdirSync(path.dirname(ownKeyring), { recursive: true }); fs.writeFileSync(ownKeyring, 'the owner\'s key');
    const onTheirs = configured.run(named);
    assert.equal(onTheirs.status, 0, onTheirs.stdout + onTheirs.stderr); assert.match(onTheirs.stdout, /\(v2\.10\.2 stand-in\)/); assert.ok(!configured.has('etc', 'caddy', '.repository-by-devmate'));
    assert.match(configured.run(relayRemovalScript()).stdout, /removed: the relay, and Caddy, which this had installed/);
    assert.deepEqual([fs.readFileSync(configured.source, 'utf8'), fs.readFileSync(ownKeyring, 'utf8')], [ownSource, 'the owner\'s key'], 'the owner\'s repository stays as it was: neither written over nor taken away');
    // An empty mark, as earlier releases wrote it when they had added the repository: all of it is taken away.
    const older = server('older'); fs.mkdirSync(path.dirname(older.source), { recursive: true }); fs.writeFileSync(older.source, 'deb x\n');
    fs.mkdirSync(path.join(older.root, 'usr', 'share', 'keyrings'), { recursive: true }); fs.writeFileSync(path.join(older.root, 'usr', 'share', 'keyrings', 'caddy-stable-archive-keyring.gpg'), 'k');
    fs.writeFileSync(path.join(older.root, 'etc', 'caddy', '.repository-by-devmate'), '');
    older.run(relayRemovalScript());
    assert.ok(!fs.existsSync(older.source) && !older.has('usr', 'share', 'keyrings', 'caddy-stable-archive-keyring.gpg') && !older.has('etc', 'caddy', '.repository-by-devmate'));
    // The owner's source of Caddy's repository, its key gone: every update fails on it until the key is there. The key
    // comes first, the source stays as it was, and only the key is setup's.
    const keyless = server('keyless'); fs.mkdirSync(path.dirname(keyless.source), { recursive: true }); fs.writeFileSync(keyless.source, ownSource);
    const signed = keyless.run(named);
    assert.equal(signed.status, 0, signed.stdout + signed.stderr); assert.match(signed.stdout, /\(v2\.10\.2 stand-in\)/);
    assert.deepEqual([fs.readFileSync(keyless.source, 'utf8'), fs.existsSync(keyless.keyring), keyless.mark()], [ownSource, true, 'keyring\n']);

    // dnf: Caddy's COPR is setup's where setup switched it on, also from a file that dnf5 keeps for a COPR switched off
    // (enabled=0); one that was on already is the owner's.
    const switchedOff = server('dnf-off', { manager: 'dnf' }); fs.mkdirSync(path.dirname(switchedOff.copr), { recursive: true });
    fs.writeFileSync(switchedOff.copr, '[copr:copr.fedorainfracloud.org:group_caddy:caddy]\nenabled=0\n');
    const onAgain = switchedOff.run(named);
    assert.equal(onAgain.status, 0, onAgain.stdout + onAgain.stderr); assert.match(onAgain.stdout, /\(v2\.10\.2 stand-in\)/); assert.equal(switchedOff.mark(), 'copr\n');
    const switchedOn = server('dnf-on', { manager: 'dnf' }); fs.mkdirSync(path.dirname(switchedOn.copr), { recursive: true });
    fs.writeFileSync(switchedOn.copr, '[copr:copr.fedorainfracloud.org:group_caddy:caddy]\nenabled=1\n');
    const onTheirsDnf = switchedOn.run(named);
    assert.equal(onTheirsDnf.status, 0, onTheirsDnf.stdout + onTheirsDnf.stderr); assert.equal(switchedOn.mark(), null);

    // A Caddy an earlier setup took from the system's packages, for a relay with a name: brought up to date.
    const earlier = server('earlier', { caddy: 'v2.6.2' }); fs.writeFileSync(path.join(earlier.root, 'etc', 'caddy', '.installed-by-devmate'), '');
    const updated = earlier.run(named);
    assert.equal(updated.status, 0, updated.stdout + updated.stderr);
    assert.match(updated.stdout, /devmate-relay: this server has Caddy 2\.6, which an earlier setup took from the packages of this system: taking the current one from the package repository of Caddy itself/);
    assert.match(updated.stdout, /\(v2\.10\.2 stand-in\)/); assert.match(earlier.called(), fromCaddy); assert.ok(earlier.has('etc', 'caddy', '.repository-by-devmate'));

    // A fresh server that has read no package lists yet: they are read first, and Caddy comes from its repository.
    const unlisted = server('unlisted', { listed: false }), read = unlisted.run(named);
    assert.equal(read.status, 0, read.stdout + read.stderr); assert.match(read.stdout, /\(v2\.10\.2 stand-in\)/); assert.match(unlisted.called(), fromCaddy);

    // Caddy's repository cannot be reached: the system's Caddy, said as that. Enough for a name, not for an address.
    const offline = server('offline', { reachable: false }), fallback = offline.run(named);
    assert.equal(fallback.status, 0, fallback.stdout + fallback.stderr);
    assert.match(fallback.stdout, /devmate-relay: Caddy could not be installed from the package repository of Caddy itself: taking it from the packages of this system/); assert.match(fallback.stdout, /\(v2\.6\.2 stand-in\)/);
    assert.ok(offline.has('etc', 'caddy', '.installed-by-devmate') && !offline.has('etc', 'caddy', '.repository-by-devmate'));
    assert.ok(!fs.existsSync(offline.source) && !offline.has('usr', 'share', 'keyrings', 'caddy-stable-archive-keyring.gpg'), 'what the attempt added is taken away again');
    // Its lists come down but its package does not: the repository is taken off again, so that the system's is chosen.
    const broken = server('broken', { downloadable: false }), instead = broken.run(named);
    assert.equal(instead.status, 0, instead.stdout + instead.stderr); assert.match(instead.stdout, /\(v2\.6\.2 stand-in\)/);
    assert.ok(!fs.existsSync(broken.source) && !broken.has('etc', 'caddy', '.repository-by-devmate'));
    const offlineAddress = server('offline-address', { reachable: false }), stopped = offlineAddress.run(byAddress);
    assert.equal(stopped.status, 6, stopped.stdout + stopped.stderr);
    assert.match(stopped.stdout, /error: this server has Caddy 2\.6, which cannot get a certificate for an IP address \(2\.10 or newer can\), and a newer one could not be installed here/);

    // A Caddy that was on the server before is the owner's: it is not replaced, and the way to do that is spelled out.
    const theirs = server('theirs', { caddy: 'v2.6.2' }), refused = theirs.run(byAddress);
    assert.equal(refused.status, 6, refused.stdout + refused.stderr);
    assert.match(refused.stdout, /devmate-relay: error: this server has Caddy 2\.6, which cannot get a certificate for an IP address \(2\.10 or newer can\)\. It was here before, so it is left as it is\. To replace it with the current one, run on the server as root: apt install -y debian-keyring .* && apt install -y caddy \. Or give the relay a name with --domain\./);
    assert.equal(theirs.called(), '', 'nothing was installed or fetched'); assert.ok(!fs.existsSync(theirs.source) && !theirs.has('etc', 'caddy', 'devmate', 'site.caddy'));
    // The same server and a name instead of an address: any Caddy 2 will do, and it stays as it is.
    assert.equal(theirs.run(relayScript(relaySettings({ target: 'root@203.0.113.7', domain: 'devmate.example.com', key }))).status, 0); assert.ok(!theirs.called().includes('apt-get'));

    // A system that packages no Caddy at all gets it from Caddy's repository as well; with that out of reach too, it stops.
    const bare = server('bare', { packaged: false }), third = bare.run(named);
    assert.equal(third.status, 0, third.stdout + third.stderr); assert.match(third.stdout, /ready: https:\/\/devmate\.example\.com\/mcp\/<key>/);
    assert.ok(bare.has('etc', 'caddy', '.repository-by-devmate') && bare.has('etc', 'caddy', '.installed-by-devmate'));
    const nowhere = server('nowhere', { packaged: false, reachable: false }).run(named);
    assert.equal(nowhere.status, 4, nowhere.stdout + nowhere.stderr);
    assert.match(nowhere.stdout, /error: Caddy could not be installed, neither from the repository of Caddy itself nor from the packages of this system/);
  });

test('setting a relay up runs that script over the owner\'s own SSH, and says plainly what went wrong', async () => {
  const runs = [];
  const answering = (code, stdout, stderr = '') => async request => { runs.push(request); return { code, stdout, stderr }; };
  const done = await setupRelay({ target: 'deploy@203.0.113.7', domain: 'devmate.example.com', executable: '/usr/bin/ssh', identityFile: '/home/me/.ssh/id_ed25519', key,
    run: answering(0, 'refreshed: 283 ranges\ndevmate-relay: ready: https://devmate.example.com/mcp/<key> forwards to 127.0.0.1:18443 (v2.10.2)\n') });
  assert.deepEqual(done.connection, { kind: 'ssh', publicUrl: 'https://devmate.example.com/mcp/' + key, executable: '/usr/bin/ssh', host: '203.0.113.7', user: 'deploy', sshPort: 22, remotePort: 18443, identityFile: '/home/me/.ssh/id_ed25519' });
  assert.deepEqual(done.notes, ['ready: https://devmate.example.com/mcp/<key> forwards to 127.0.0.1:18443 (v2.10.2)']);
  // No password is ever asked for; the first contact records the server's key, and the script travels on standard input.
  const { options, host, script } = runs[0];
  assert.equal(host, '203.0.113.7'); assert.ok(options.includes('BatchMode=yes')); assert.ok(options.includes('StrictHostKeyChecking=accept-new'));
  assert.deepEqual(options.slice(options.indexOf('-i'), options.indexOf('-i') + 4), ['-i', '/home/me/.ssh/id_ed25519', '-o', 'IdentitiesOnly=yes']); assert.match(script, /^#!\/bin\/sh/);
  assert.ok(!options.join(' ').includes(key), 'the key is not on the command line');
  await assert.rejects(setupRelay({ target: 'deploy@203.0.113.7', domain: 'devmate.example.com', executable: '/usr/bin/ssh', run: answering(255, '', 'deploy@203.0.113.7: Permission denied (publickey).\n') }),
    { code: 'ssh_failed', message: /without a password: .*Permission denied.*Set up key login first/ });
  await assert.rejects(setupRelay({ target: 'deploy@203.0.113.7', domain: 'devmate.example.com', executable: '/usr/bin/ssh', run: answering(3, 'devmate-relay: error: this needs root. Log in as root, or give deploy sudo without a password.\n') }),
    { code: 'relay_setup_failed', message: /this needs root/ });
  // OpenSSH that ends with 255 and says nothing did not start or connect: that is said, with its code, and not that the
  // login wants a password.
  const silent = await setupRelay({ target: 'deploy@203.0.113.7', domain: 'devmate.example.com', executable: '/usr/bin/ssh', run: answering(255, '', '') }).catch(error => error);
  assert.equal(silent.code, 'ssh_failed');
  assert.match(silent.message, /^OpenSSH did not start or did not connect to deploy@203\.0\.113\.7, and said nothing \(ssh exit code 255\)/);
  assert.doesNotMatch(silent.message, /without a password|Set up key login/);
  // Removing insists on the server key it already knows.
  runs.length = 0;
  assert.deepEqual(await removeRelay({ target: 'deploy@203.0.113.7', executable: '/usr/bin/ssh', run: answering(0, 'devmate-relay: removed: the relay. Caddy was here before and stays.\n') }),
    { removed: true, notes: ['removed: the relay. Caddy was here before and stays.'] });
  assert.ok(runs[0].options.includes('StrictHostKeyChecking=yes'));
});

test('devmate relay setup makes that server how this computer is reached, keeps its address when run again, and is the owner\'s to run', async t => {
  const instance = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-cli-'));
  t.after(() => fs.rmSync(instance, { recursive: true, force: true }));
  const asked = [];
  const run = async (args, extra = {}) => {
    const stdout = output(), stderr = output();
    const code = await cli([...args, '--instance', instance, '--executable', process.execPath], { stdout, stderr, env: {},
      setup: async options => { asked.push(options); const relay = relaySettings({ target: options.target, domain: options.domain, allowList: options.allowList, ...(options.key ? { key: options.key } : {}) });
        return { ...relay, notes: ['ready'], connection: { kind: 'ssh', publicUrl: relay.publicUrl, executable: options.executable, host: relay.host, user: relay.user, sshPort: options.sshPort, remotePort: relay.remotePort } }; },
      remove: async () => ({ removed: true, notes: ['removed'] }), ...extra });
    return { code, stdout: stdout.text, stderr: stderr.text };
  };
  const saved = () => JSON.parse(fs.readFileSync(path.join(instance, 'config.json'), 'utf8'));
  const first = await run(['relay', 'setup', 'deploy@203.0.113.7', '--domain', 'devmate.example.com']);
  assert.equal(first.code, 0, first.stderr);
  const address = saved().connection.publicUrl;
  assert.match(address, /^https:\/\/devmate\.example\.com\/mcp\/[A-Za-z0-9_-]{32}$/); assert.equal(saved().connection.relay, true); assert.deepEqual(saved().auth, { mode: 'none' });
  // What is printed can be pasted anywhere: the address is there without its key.
  assert.match(first.stdout, /"relay": "https:\/\/devmate\.example\.com\/mcp\/<key>"/); assert.ok(!first.stdout.includes(address.split('/').pop())); assert.match(first.stdout, /devmate mcp-url/);
  assert.equal(asked[0].allowList, true); assert.equal(asked[0].key, undefined);
  // The doctor of a runtime that is not running reads the saved settings: it too prints the address without its key.
  const stopped = await run(['doctor']);
  assert.match(stopped.stdout, /\[ ok \] settings: connection: ssh, auth: none, public URL: https:\/\/devmate\.example\.com\/mcp\/<key>\n/); assert.ok(!stopped.stdout.includes(address.split('/').pop()));
  assert.ok(!(await run(['doctor', '--report'])).stdout.includes(address.split('/').pop()), 'nor does the report for a bug report');
  // Again, for the same server: the client's address must not change.
  await run(['relay', 'setup', 'deploy@203.0.113.7', '--domain', 'devmate.example.com', '--any-address']);
  assert.equal(saved().connection.publicUrl, address); assert.equal(asked[1].key, address.split('/').pop()); assert.equal(asked[1].allowList, false);
  // Through a connected client the command is refused: it changes how this computer is reached.
  const refused = await cli(['relay', 'setup', 'deploy@203.0.113.7'], { stdout: output(), stderr: output(), env: { DEVMATE_CLIENT_COMMAND: '1' } });
  assert.notEqual(refused, 0); assert.equal(saved().connection.publicUrl, address);
  // An option of another command is not passed over in silence, and nothing is done on the server for it.
  const optioned = await run(['relay', 'setup', 'deploy@203.0.113.7', '--openai-tunnel', 'tunnel_abc123']);
  assert.notEqual(optioned.code, 0); assert.match(optioned.stderr, /relay setup does not take --openai-tunnel\..* then: devmate connect beside --openai-tunnel tunnel_abc123/); assert.equal(asked.length, 2);
  // OpenAI's tunnel is put beside the relay without the relay being named again, and nothing of its address is printed.
  // (That command takes nothing that names a connection, the program of one included: it is run as it is written.)
  const plainly = async args => { const stdout = output(), stderr = output(); return { code: await cli([...args, '--instance', instance], { stdout, stderr, env: {} }), stdout: stdout.text, stderr: stderr.text }; };
  assert.match((await run(['connect', 'beside', '--openai-tunnel', 'tunnel_abc123'])).stderr, /takes only --openai-tunnel and --organization \(given: --executable\)/);
  const beside = await plainly(['connect', 'beside', '--openai-tunnel', 'tunnel_abc123']);
  assert.equal(beside.code, 0, beside.stderr); assert.equal(saved().connection.publicUrl, address); assert.equal(saved().openaiTunnel.tunnelId, 'tunnel_abc123');
  assert.deepEqual(JSON.parse(beside.stdout).saved.connection, { kind: 'ssh', relay: true }); assert.ok(!beside.stdout.includes(address.split('/').pop())); assert.equal(beside.stdout.split('devmate.example.com').length, 1, 'the public host is nowhere in the answer');
  // It stays beside the relay when the relay is set up again, which is said.
  const again = await run(['relay', 'setup', 'deploy@203.0.113.7', '--domain', 'devmate.example.com']);
  assert.equal(saved().openaiTunnel.tunnelId, 'tunnel_abc123'); assert.match(again.stdout, /"openaiTunnel": "tunnel_abc123 stays beside it"/); assert.doesNotMatch(again.stdout, /no longer used/);
  assert.equal((await plainly(['connect', 'beside', '--openai-tunnel', 'none'])).code, 0); assert.equal(saved().openaiTunnel, undefined); assert.equal(saved().connection.publicUrl, address);
  // Taking the relay away takes it out of this computer's settings as well.
  const removed = await run(['relay', 'remove', 'deploy@203.0.113.7']);
  assert.equal(removed.code, 0, removed.stderr); assert.deepEqual(saved().connection, { kind: 'local' });
  assert.notEqual((await run(['relay', 'setup'])).code, 0);
  // A relay set up where OpenAI's tunnel was the connection takes its place. That the tunnel is no longer used is said,
  // with the one command that puts it beside the relay.
  assert.equal(await cli(['connect', 'openai-tunnel', '--tunnel-id', 'tunnel_abc123', '--organization', 'org-abc', '--instance', instance], { stdout: output(), stderr: output(), env: {} }), 0);
  const over = await run(['relay', 'setup', 'deploy@203.0.113.7']);
  assert.equal(saved().connection.kind, 'ssh'); assert.equal(saved().openaiTunnel, undefined);
  assert.match(over.stdout, /"OpenAI's tunnel tunnel_abc123 is no longer used\. To run it beside the relay: devmate connect beside --openai-tunnel tunnel_abc123 --organization org-abc"/);
});

test('the SSH route carries the relay\'s path, tells the relay this computer\'s address first, and the ingress answers only under that path', async t => {
  const config = { kind: 'ssh', publicUrl: 'https://devmate.example.com/mcp/' + key, executable: process.execPath, host: '203.0.113.7', user: 'deploy', relay: true };
  assert.deepEqual(normalizeSshConfig(config), { ...config, sshPort: 22, remotePort: 18443 });
  for (const bad of ['https://devmate.example.com/mcp/short', 'https://devmate.example.com/other/' + key, 'https://devmate.example.com/mcp/' + key + '/x']) {
    assert.throws(() => normalizeSshConfig({ ...config, publicUrl: bad }), { code: 'invalid_connection' }, bad);
  }
  assert.throws(() => normalizeSshConfig({ ...config, relay: 'yes' }), { code: 'invalid_connection' });
  // A relay forwards one path and no sign-in pages: the two together are refused when they are set, not found out later.
  const issuer = 'https://devmate.example.com';
  assert.throws(() => normalizeConfig({ connection: config, auth: { mode: 'oauth', issuer } }), { code: 'invalid_issuer', message: /forwards that one path only, so nobody can sign in through it/ });
  assert.equal(normalizeConfig({ connection: { kind: 'ssh', publicUrl: issuer + '/mcp', executable: process.execPath, host: '203.0.113.7', user: 'deploy' }, auth: { mode: 'oauth', issuer } }).auth.mode, 'oauth');
  const forward = sshArguments(normalizeSshConfig(config), 'http://127.0.0.1:8789/mcp/' + key);
  assert.deepEqual(forward.slice(-3), ['-R', '127.0.0.1:18443:127.0.0.1:8789', '203.0.113.7']); assert.ok(forward.includes('StrictHostKeyChecking=yes')); assert.ok(!forward.join(' ').includes(key));
  assert.deepEqual(ownerAddressArguments(normalizeSshConfig(config)).slice(-2), ['203.0.113.7', '/usr/local/lib/devmate/allow-owner']);
  // Starting the connection: first the relay is told, then the forward is held open. An ordinary SSH route is told nothing.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-ssh-'));
  // The runtime closes first; only then can its directory be removed.
  let runtime;
  t.after(async () => { await runtime?.stop(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const spawned = [];
  const spawnImpl = (file, args) => {
    const child = new EventEmitter(); child.pid = 7000 + spawned.length; child.exitCode = null; child.signalCode = null; child.stderr = new EventEmitter();
    spawned.push(args);
    queueMicrotask(() => { child.emit('spawn'); if (args.at(-1) === '/usr/local/lib/devmate/allow-owner') { child.exitCode = 0; child.emit('exit', 0, null); } });
    return child;
  };
  const terminateImpl = async child => { child.exitCode = 0; child.emit('exit', 0, null); return { exitConfirmed: true }; };
  const connection = createSshConnection({ config, localMcpUrl: 'http://127.0.0.1:8789/mcp/' + key, instanceRoot: temp, env: { PATH: 'x' }, spawnImpl, terminateImpl });
  assert.equal((await connection.start()).phase, 'process-running');
  assert.deepEqual(spawned.map(args => args.at(-1)), ['/usr/local/lib/devmate/allow-owner', '203.0.113.7']);
  await connection.stop();
  spawned.length = 0;
  const plain = createSshConnection({ config: { ...config, relay: undefined, publicUrl: 'https://devmate.example.com/mcp' }, localMcpUrl: 'http://127.0.0.1:8789/mcp', instanceRoot: temp, env: { PATH: 'x' }, spawnImpl, terminateImpl });
  await plain.start(); assert.equal(spawned.length, 1); await plain.stop();
  // A relay that does not answer is waited for a moment and no longer: the forward is started all the same, the log
  // says why, and the login that is still on its way is ended at its own limit, not by the start.
  spawned.length = 0;
  const said = [], killed = [];
  const silent = (file, args) => {
    const child = new EventEmitter(); child.pid = 7100 + spawned.length; child.exitCode = null; child.signalCode = null; child.stderr = new EventEmitter(); child.kill = () => killed.push(args.at(-1));
    spawned.push(args);
    queueMicrotask(() => { child.emit('spawn'); });
    return child;
  };
  const unanswered = createSshConnection({ config, localMcpUrl: 'http://127.0.0.1:8789/mcp/' + key, instanceRoot: temp, env: { PATH: 'x' }, spawnImpl: silent, terminateImpl, tellWaitMs: 40, note: line => said.push(line) });
  const began = Date.now();
  assert.equal((await unanswered.start()).phase, 'process-running');
  assert.ok(Date.now() - began < 5000, 'the start did not wait for the login to give up');
  assert.deepEqual(spawned.map(args => args.at(-1)), ['/usr/local/lib/devmate/allow-owner', '203.0.113.7']);
  assert.equal(said.length, 1); assert.match(said[0], /^the relay at 203\.0\.113\.7 has not answered for 0 seconds; the start goes on without it\./); assert.ok(!said[0].includes(key));
  assert.deepEqual(killed, [], 'the login is left to its own limit');
  // It stays the connection's own: a stop ends it, so that a restart leaves no login behind.
  await unanswered.stop();
  assert.deepEqual(killed, ['/usr/local/lib/devmate/allow-owner']);
  // And how a late one ended is written down where its being late was.
  for (const [ending, words] of [[child => { child.exitCode = 0; child.emit('exit', 0, null); }, /^the relay at 203\.0\.113\.7 has been told this computer's address after all\.$/],
    [child => { child.exitCode = 255; child.emit('exit', 255, null); }, /^the relay at 203\.0\.113\.7 was not told this computer's address \(the login ended with code 255\)\.$/]]) {
    spawned.length = 0; said.length = 0;
    const logins = [];
    const later = (file, args) => { const child = silent(file, args); if (args.at(-1) === '/usr/local/lib/devmate/allow-owner') logins.push(child); return child; };
    const slow = createSshConnection({ config, localMcpUrl: 'http://127.0.0.1:8789/mcp/' + key, instanceRoot: temp, env: { PATH: 'x' }, spawnImpl: later, terminateImpl, tellWaitMs: 40, note: line => said.push(line) });
    await slow.start();
    ending(logins[0]);
    assert.equal(said.length, 2); assert.match(said[1], words);
    await slow.stop();
  }

  // The runtime behind the relay: the configured path opens it, /mcp alone does not exist.
  const instanceRoot = path.join(temp, 'instance'); fs.mkdirSync(instanceRoot);
  fs.writeFileSync(path.join(instanceRoot, 'config.json'), JSON.stringify({ connection: config }));
  runtime = await startRuntime({ instanceRoot, port: 0, connectionFactory: () => ({ async start() {}, async stop() {}, status() { return { kind: 'ssh', phase: 'process-running', publicUrl: config.publicUrl, remoteMcpVerified: false }; } }) });
  const ask = pathname => new Promise((resolve, reject) => { const req = http.request({ hostname: '127.0.0.1', port: runtime.ingressPort, path: pathname, method: 'OPTIONS', headers: { host: 'devmate.example.com' } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); }); req.once('error', reject); req.end(); });
  assert.deepEqual([await ask('/mcp/' + key), await ask('/mcp'), await ask('/mcp/' + 'A'.repeat(32))], [204, 404, 404]);
  // Through a relay answers may stream again: only the quick tunnel is held to plain JSON.
  const doctor = await runtime.service.call('runtime.doctor', {}, { id: 'owner', surface: 'local' });
  assert.ok(!JSON.stringify(doctor).includes(key), 'the doctor prints the address without its key');
  // What keeps strangers out of a relay is said as it is; sign-in, which it cannot have, is not what the doctor advises.
  const security = doctor.checks.find(item => item.id === 'security');
  assert.equal(security.status, 'warn'); assert.match(security.detail, /^The relay has no sign-in and cannot have one: it forwards only the path its address ends in \(and, set up by this release, the Mesh's \/mesh\/mcp, which asks for a Mesh credential of its own, and its \/mesh\/phone, which only a phone you paired at this computer can use\)\./); assert.doesNotMatch(security.fix, /sign-in|oauth/i);
});

test('a relay that does not list this computer is told apart from a route that does not work', async () => {
  const url = 'https://devmate.example.com/mcp/' + key;
  const failing = () => ({ async connect() { throw new Error('HTTP 403'); }, async close() {} });
  const refused = await verifyPublicMcp({ url, clientFactory: failing, transportFactory: () => ({}), lookup: async () => ({ address: '203.0.113.7', family: 4 }),
    fetchImpl: async () => new Response('devmate-relay: this address is not on the list', { status: 403 }) });
  assert.deepEqual([refused.verified, refused.reachable, refused.pending], [false, true, 'not-listed']); assert.match(refused.reason, /ChatGPT and Claude are on the list/);
  // Any other refusal is what it is.
  const broken = await verifyPublicMcp({ url, clientFactory: failing, transportFactory: () => ({}), lookup: async () => ({ address: '203.0.113.7', family: 4 }),
    fetchImpl: async () => new Response('Forbidden', { status: 403 }) });
  assert.deepEqual([broken.verified, broken.reachable, broken.pending], [false, false, undefined]);
});

// OpenSSH for Windows needs ProgramData (where it keeps its own settings): without it, it ends with 255 at once and says
// nothing, ssh -V included. What it is started with is the few variables it needs, that one among them.
const sshAt = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe') : '/usr/bin/ssh';
test('the system\'s OpenSSH is started with ProgramData and nothing of the rest of the environment', async t => {
  const env = { PATH: 'C:\\bin', SystemRoot: 'C:\\Windows', ProgramData: 'C:\\ProgramData', USERPROFILE: 'C:\\Users\\me', SSH_AUTH_SOCK: '\\\\.\\pipe\\openssh-ssh-agent', OPENAI_API_KEY: 'sk-not-for-ssh', HTTPS_PROXY: 'http://proxy.invalid:1' };
  const given = [];
  const spawnImpl = (file, args, options) => { given.push(options.env); const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = { on() {}, end() {} }; child.kill = () => {}; setImmediate(() => child.emit('close', 0)); return child; };
  await (await import('../runtime/relay.mjs')).runOverSsh({ executable: sshAt, host: '203.0.113.7', options: [], script: '', spawnImpl, env });
  const connection = createSshConnection({ config: { kind: 'ssh', publicUrl: 'https://devmate.example.com/mcp/' + key, executable: process.execPath, host: '203.0.113.7', user: 'deploy', relay: true },
    // (The login that tells the relay ends at once; the tunnel runs until it is stopped, by a stand-in that ends no real process.)
    localMcpUrl: 'http://127.0.0.1:8789/mcp', env, owned: null, terminateImpl: async () => ({ exitConfirmed: true }),
    spawnImpl: (file, args, options) => { given.push(options.env); const child = new EventEmitter(); child.stderr = new EventEmitter(); setImmediate(() => { child.emit('spawn'); if (args.at(-1).endsWith('allow-owner')) child.emit('exit', 0); }); return child; } });
  t.after(() => connection.stop().catch(() => {}));
  await connection.start();
  assert.ok(given.length >= 3, 'the relay\'s script, the login that tells the relay this computer\'s address, the tunnel');
  for (const environment of given) assert.deepEqual(Object.keys(environment).sort(), ['PATH', 'ProgramData', 'SSH_AUTH_SOCK', 'SystemRoot', 'USERPROFILE']);
});

test('the real OpenSSH for Windows starts with what DevMate gives it', { skip: (process.platform !== 'win32' || !fs.existsSync(sshAt)) && 'OpenSSH for Windows' }, async () => {
  // ssh -V prints its version and ends: it reaches no server, and ends with 255 where ProgramData is missing.
  const result = await (await import('../runtime/relay.mjs')).runOverSsh({ executable: sshAt, host: 'example.invalid', options: ['-V'], script: '', timeoutMs: 30000 });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stderr, /OpenSSH_for_Windows/);
});
test('the relay\'s SSH server ends a session of the relay\'s login soon after its computer is gone; run again it changes nothing, removal takes it away, and a server that cannot take it says so',
  { skip: process.platform === 'win32' && 'a POSIX shell script; run on Linux and macOS' }, t => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-sshd-'));
    t.after(() => fs.rmSync(work, { recursive: true, force: true }));
    const server = standInServer(work, ORACLE), sshd = path.join(server.root, 'etc', 'ssh');
    const script = relayScript(relaySettings({ target: 'deploy@203.0.113.7', domain: 'devmate.example.com', key }));
    // Ubuntu's sshd_config, as it reads its folder of drop-ins first.
    fs.mkdirSync(path.join(sshd, 'sshd_config.d'), { recursive: true });
    fs.writeFileSync(path.join(sshd, 'sshd_config'), 'Include /etc/ssh/sshd_config.d/*.conf\n#ClientAliveInterval 0\n');
    server.run(script);
    const own = path.join(sshd, 'sshd_config.d', '60-devmate-relay.conf');
    assert.equal(fs.readFileSync(own, 'utf8'), '# Written by devmate relay setup (devmate-relay): the session that holds the relay\'s port ends soon after its computer is gone.\nMatch User deploy\n\tClientAliveInterval 15\n\tClientAliveCountMax 3\n');
    assert.equal(fs.readFileSync(path.join(sshd, 'sshd_config'), 'utf8'), 'Include /etc/ssh/sshd_config.d/*.conf\n#ClientAliveInterval 0\n', 'the owner\'s sshd_config as it was');
    const written = fs.statSync(own).mtimeMs;
    server.run(script); assert.equal(fs.statSync(own).mtimeMs, written, 'run again it writes nothing');
    // (Tried out under DEVMATE_RELAY_ROOT no SSH server is asked or reloaded.)
    assert.doesNotMatch(server.called(), /^(sshd|systemctl reload ssh)/m);
    server.run(relayRemovalScript()); assert.equal(fs.existsSync(own), false);
    // An sshd_config that does not read the folder: nothing is written into it, and what to add is said.
    fs.writeFileSync(path.join(sshd, 'sshd_config'), 'PasswordAuthentication no\n');
    assert.match(server.run(script), /devmate-relay: warning: the SSH server here does not read \/etc\/ssh\/sshd_config\.d, so it was not told to end a session whose computer is gone\. Add to the end of \/etc\/ssh\/sshd_config: Match User deploy, ClientAliveInterval 15, ClientAliveCountMax 3/);
    assert.equal(fs.existsSync(own), false); assert.equal(fs.readFileSync(path.join(sshd, 'sshd_config'), 'utf8'), 'PasswordAuthentication no\n');
  });

test('the forward to the relay writes down every end nobody asked for, why, when it is started again, and that it was; and tells the relay this computer\'s address again while it runs', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-log-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const config = { kind: 'ssh', publicUrl: 'https://devmate.example.com/mcp/' + key, executable: process.execPath, host: '203.0.113.7', user: 'deploy', relay: true };
  const spawned = [], forwards = [];
  const spawnImpl = (file, args) => {
    const child = new EventEmitter(); child.pid = 7200 + spawned.length; child.exitCode = null; child.signalCode = null; child.stderr = new EventEmitter();
    spawned.push(args.at(-1));
    queueMicrotask(() => { child.emit('spawn'); if (args.at(-1) === '/usr/local/lib/devmate/allow-owner') { child.exitCode = 0; child.emit('exit', 0, null); } else forwards.push(child); });
    return child;
  };
  const terminateImpl = async child => { child.exitCode = 0; child.emit('exit', 0, null); return { exitConfirmed: true }; };
  const said = [];
  const connection = createSshConnection({ config, localMcpUrl: 'http://127.0.0.1:8789/mcp/' + key, instanceRoot: temp, env: { PATH: 'x' }, spawnImpl, terminateImpl, tellWaitMs: 1000, retellMs: 60, note: line => said.push(line) });
  await connection.start();
  // The server ended the session: what OpenSSH said last is why.
  forwards[0].stderr.emit('data', 'Warning: remote port forwarding failed for listen port 18443\n');
  forwards[0].exitCode = 255; forwards[0].emit('exit', 255, null);
  assert.deepEqual(said, ['the forward to the relay at 203.0.113.7 ended by itself (code 255): Warning: remote port forwarding failed for listen port 18443.', 'the forward to the relay at 203.0.113.7 is started again in 1 s (attempt 1).']);
  for (const end = Date.now() + 5000; Date.now() < end && said.length < 3;) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(said[2], 'the forward to the relay at 203.0.113.7 was started again.');
  // While it runs the relay is told the address again now and then, and at once where the check of the route asks.
  const told = () => spawned.filter(command => command === '/usr/local/lib/devmate/allow-owner').length, before = told();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.ok(told() > before, 'told again while it ran');
  assert.equal(await connection.tellAddress(), true);
  await connection.stop();
  const stopped = told(); await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(told(), stopped, 'nothing is told once it was stopped'); assert.equal(await connection.tellAddress(), false);
  assert.ok(!said.join('\n').includes(key), 'the key is in no line');
});

test('a check of the route that finds this computer\'s address missing on the relay\'s list tells the relay at once and checks again', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-relay-told-')), { DevMateService } = await import('../runtime/service.mjs'), { Store } = await import('../runtime/store.mjs');
  const store = new Store(temp);
  t.after(() => { store.close(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const answers = [{ verified: false, reachable: true, pending: 'not-listed', reason: 'not on the list' }, { verified: true, reachable: true, tools: 37 }];
  let told = 0;
  const service = new DevMateService({ instanceRoot: temp, store, endpoint: '', config: { connection: { kind: 'ssh', publicUrl: 'https://devmate.example.com/mcp/' + key, executable: process.execPath, host: '203.0.113.7', user: 'deploy', relay: true } },
    connection: { status: () => ({ kind: 'ssh' }), tellAddress: async () => { told++; return true; }, publicUrl: () => 'https://devmate.example.com/mcp/' + key }, verifier: async () => answers.shift() });
  const result = await service.verifyConnection();
  assert.deepEqual([told, result.verified], [1, true]);
});
