import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { relaySettings, relayScript, relayRemovalScript } from '../runtime/relay.mjs';

// Where devmate relay setup takes Caddy from (runtime-relay.test.mjs has the rest of the relay): a file of its own, as
// its stand-in servers run the setup script eighteen times, which a file of the other relay tests could not keep within the
// time a file is given.
const key = 'k'.repeat(32);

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
