import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { relaySettings, relayScript, relayRemovalScript } from '../runtime/relay.mjs';
import { ORACLE, standInServer } from './fixtures/relay-stand-in.mjs';

// What devmate relay setup does to the server's own firewall (runtime-relay.test.mjs has the rest of the relay): a file of
// its own, as these stand-in servers run the setup script fifteen times, which one file of all the relay tests could
// not keep within the time a file is given on a Mac.
const key = 'k'.repeat(32);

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
