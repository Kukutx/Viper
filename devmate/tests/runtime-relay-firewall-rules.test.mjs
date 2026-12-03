import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { relaySettings, relayScript } from '../runtime/relay.mjs';
import { ORACLE, standInServer } from './fixtures/relay-stand-in.mjs';

// How devmate relay setup reads the rules of the server's own firewall: which rule already lets a port through, and
// a server whose rules cannot be read or kept (runtime-relay-firewall.test.mjs has the rest of the firewall).
const key = 'k'.repeat(32);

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
