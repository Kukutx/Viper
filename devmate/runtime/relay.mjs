import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { spawn } from 'node:child_process';
import { DomainError } from './store.mjs';
import { sshEnvironment } from './ssh-connection.mjs';

// A relay of the owner's own: a public Linux machine they control, on which Caddy terminates TLS for an address that
// stays and forwards what arrives to a loopback port; this computer holds that port open from the inside with an
// OpenSSH remote forward. Nothing in between belongs to a third party, and nothing in between counts requests,
// buffers streams or hands out a new address. DevMate writes no tunnel protocol and no certificate client of its
// own: both jobs are done by programs that do nothing else (OpenSSH, Caddy).
//
// The relay answers only under a path nobody can guess, and by default only to the addresses ChatGPT and Claude
// connect from, plus the address this computer last connected from (so that the route can be checked from here).

const fault = (code, message) => new DomainError(code, message);
// Where Claude's connectors connect from (Anthropic's published range) and where ChatGPT's list is published.
export const ANTHROPIC_RANGES = ['160.79.104.0/21'];
export const OPENAI_RANGES_URL = 'https://openai.com/chatgpt-connectors.json';
const HOST = /^[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/;
const USER = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;

export function relayTarget(value) {
  const [user, host, ...rest] = String(value || '').split('@');
  if (rest.length || !USER.test(user || '') || !(isIP(host || '') === 4 || HOST.test(host || ''))) throw fault('invalid_input', 'Name the server as user@host, for example root@203.0.113.7 or deploy@relay.example.com.');
  return { user, host };
}
export function relaySettings({ target, domain, key = randomBytes(24).toString('base64url'), remotePort = 18443, allowList = true }) {
  const { user, host } = relayTarget(target);
  if (domain !== undefined && !(HOST.test(domain) && domain.includes('.') && !isIP(domain))) throw fault('invalid_input', '--domain is a host name whose DNS record points at the server, for example devmate.example.com.');
  // Without a name of its own the relay is reached by the server's address, which then has to be an address.
  if (!domain && isIP(host) !== 4) throw fault('invalid_input', 'The server is named by a host name: say with --domain which name the relay answers under (it may be the same one).');
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(key)) throw fault('invalid_input', 'The key of a relay is 32 to 64 URL-safe characters.');
  if (!Number.isInteger(remotePort) || remotePort < 1024 || remotePort > 65535) throw fault('invalid_input', 'The forwarded port is outside its allowed range.');
  const site = domain || host;
  return { user, host, site, byAddress: !domain, key, remotePort, allowList, publicUrl: 'https://' + site + '/mcp/' + key };
}

// The server's own firewall, where setup let 80 and 443 through it (its rules carry the mark devmate-relay): saved so that
// a restart keeps them, by netfilter-persistent where the server has it. Where it has not, they are written into
// /etc/iptables/rules.v4 all the same (where netfilter-persistent, once installed, takes them from), but nothing loads
// that file when the server starts: that is said, with what keeps them. That file is replaced whole, by rules that were
// read whole: where iptables-save fails, or the file cannot be written, the one there before stays as it was, that is
// said, and the setup goes on. Under DEVMATE_RELAY_ROOT it is looked at only where DEVMATE_RELAY_FIREWALL says so, so
// that trying the script out never touches the firewall of the machine it is tried on.
const FIREWALL = String.raw`firewall() { [ -z "$ROOT" ] || [ -n "${'$'}{DEVMATE_RELAY_FIREWALL:-}" ]; }
save_firewall() {
  if command -v netfilter-persistent >/dev/null 2>&1; then
    $AS_ROOT netfilter-persistent save >/dev/null 2>&1 || say 'warning: the firewall rules could not be saved: a restart of the server may take 80 and 443 away again'
    return 0
  fi
  KEEP='To keep it, install netfilter-persistent (Debian, Ubuntu: apt install iptables-persistent), then run this again.'
  NEW="$ROOT/etc/iptables/rules.v4.devmate-new"
  if ! SAVED="$($AS_ROOT iptables-save 2>/dev/null)" || [ -z "$SAVED" ]; then
    say "warning: this server has no netfilter-persistent, and its firewall rules could not be read (iptables-save failed): /etc/iptables/rules.v4 is left as it was, and what was changed in its firewall holds until it restarts. $KEEP"
  # (mv would put the new file into a folder of that name: such a one is not written.)
  elif { [ ! -d "$ROOT/etc/iptables/rules.v4" ] && $AS_ROOT mkdir -p "$ROOT/etc/iptables" && printf '%s\n' "$SAVED" | $AS_ROOT tee "$NEW" >/dev/null && $AS_ROOT mv -f "$NEW" "$ROOT/etc/iptables/rules.v4"; } 2>/dev/null; then
    say "warning: this server has no netfilter-persistent, which loads /etc/iptables/rules.v4 when it starts: what was changed in its firewall holds until it restarts (it is written in that file). $KEEP"
  else
    $AS_ROOT rm -f "$NEW" 2>/dev/null
    say "warning: this server has no netfilter-persistent, and its firewall rules could not be written into /etc/iptables/rules.v4 either (the file there before is left as it was): what was changed in its firewall holds until it restarts. $KEEP"
  fi
}`;

// A relay reached by its address, and the global options of the main Caddyfile. A client that connects by an address
// names no host (it sends no SNI, RFC 6066), and Caddy then looks for a certificate for the address the connection came
// in on: behind the 1:1 NAT of a cloud server (Oracle, AWS, GCP) that is the server's private address, for which it has
// none, and the handshake ends with an alert. default_sni names the certificate such a client is given. Setup puts it
// into a block of the relay's own, first in the file, where there is no global block, and as one line into the owner's
// where there is one (both marked devmate-relay); a default_sni of another value is the owner's and is not written over.
// Removal takes away only what setup added.
const SNI_NOTE = '# Global options: default_sni, set by devmate relay setup for a relay reached by its address (devmate-relay)';
const SNI_SETUP = String.raw`NOTE='${SNI_NOTE}'
SNI="$(awk '
  !started && /^[[:space:]]*(#|$)/ { next }
  !started { started = 1; if ($0 ~ /^[[:space:]]*[{][[:space:]]*(#.*)?$/) { depth = 1; next } exit }
  { line = $0; sub(/(^|[[:space:]])#.*$/, "", line) }
  depth == 1 && line ~ /^[[:space:]]*default_sni[[:space:]]/ { split(line, word); print word[2]; exit }
  { depth += gsub(/[{]/, "{", line) - gsub(/[}]/, "}", line); if (depth <= 0) exit }
' "$MAIN")"
GLOBAL="$(awk '!/^[[:space:]]*(#|$)/ { if ($0 ~ /^[[:space:]]*[{][[:space:]]*(#.*)?$/) print "yes"; else print "no"; found = 1; exit } END { if (!found) print "no" }' "$MAIN")"
if [ -n "$SNI" ] && [ "$SNI" != "$SITE" ]; then
  say "error: the main Caddyfile ($MAIN) sets default_sni $SNI. A relay reached by its address needs default_sni $SITE: a client that connects by an address names no host, and Caddy gives it the certificate default_sni names. It was left as it is: set it to $SITE there, or give the relay a name with --domain."; exit 8
fi
if [ -z "$SNI" ]; then
  if [ "$GLOBAL" = yes ]; then
    awk -v sni="$SITE" '!done && /^[[:space:]]*[{][[:space:]]*(#.*)?$/ { print; printf "\tdefault_sni %s # devmate-relay\n", sni; done = 1; next } { print }' "$MAIN" | $AS_ROOT tee "$MAIN.devmate-next" >/dev/null
  else
    { printf '%s\n{\n\tdefault_sni %s # devmate-relay\n}\n\n' "$NOTE" "$SITE"; cat "$MAIN"; } | $AS_ROOT tee "$MAIN.devmate-next" >/dev/null
  fi
  $AS_ROOT mv "$MAIN.devmate-next" "$MAIN"
  say "set default_sni $SITE in the global options of Caddy: a client that connects by the address names no host"
fi
`;
const SNI_REMOVAL = String.raw`NOTE='${SNI_NOTE}'
if [ -f "$MAIN" ] && grep -q 'devmate-relay' "$MAIN"; then
  awk -v note="$NOTE" '{ line[NR] = $0 } END {
    for (at = 1; at <= NR; at++) {
      if (line[at] == note && line[at + 1] ~ /^[{][[:space:]]*$/ && line[at + 2] ~ /^[[:space:]]*default_sni .* # devmate-relay$/ && line[at + 3] ~ /^[}][[:space:]]*$/) { at += 3; if (line[at + 1] == "") at++; continue }
      if (line[at] == note || line[at] ~ /^[[:space:]]*default_sni .* # devmate-relay$/) continue
      print line[at]
    }
  }' "$MAIN" | $AS_ROOT tee "$MAIN.devmate-next" >/dev/null && $AS_ROOT mv "$MAIN.devmate-next" "$MAIN"
fi
`;

// The SSH server of the relay lets go of the session that holds the relay's port soon after the computer behind it is
// gone (its network changed, it slept, it was switched off): sshd asks the client every 15 seconds and ends the session
// after three questions without an answer. Without that (ClientAliveInterval 0, the default of OpenSSH and of Ubuntu's
// sshd_config) such a session keeps the forwarded port for as long as TCP takes to notice, two hours by default, and
// every new forward of this computer fails on that port until then: the relay times out. Only for the relay's own
// login (a Match block of its own in sshd_config.d, marked devmate-relay), only where sshd reads that folder, checked
// with sshd -t and with what sshd says it applies to that login; otherwise it is taken out again and that is said.
// Sessions that are open keep what they had; the next one has it.
const SSHD_FILE = '60-devmate-relay.conf';
const SSHD_KEEPALIVE = String.raw`# 2b. The SSH server ends a session of the relay's login soon after its computer is gone, so that the port is free again.
SSHD_MAIN="$ROOT/etc/ssh/sshd_config"
SSHD_OWN="$ROOT/etc/ssh/sshd_config.d/${SSHD_FILE}"
SSHD_WANT="$(printf '# Written by devmate relay setup (devmate-relay): the session that holds the relay'"'"'s port ends soon after its computer is gone.\nMatch User %s\n\tClientAliveInterval 15\n\tClientAliveCountMax 3\n' "$LOGIN")"
if [ ! -f "$SSHD_MAIN" ]; then
  [ -n "$ROOT" ] || say "warning: no /etc/ssh/sshd_config here, so the SSH server was not told to end a session whose computer is gone (ClientAliveInterval 15, ClientAliveCountMax 3 for $LOGIN): until it notices by itself, a forward that broke keeps the relay's port"
elif ! grep -qiE '^[[:space:]]*Include[[:space:]]+/etc/ssh/sshd_config\.d/\*\.conf' "$SSHD_MAIN"; then
  say "warning: the SSH server here does not read /etc/ssh/sshd_config.d, so it was not told to end a session whose computer is gone. Add to the end of /etc/ssh/sshd_config: Match User $LOGIN, ClientAliveInterval 15, ClientAliveCountMax 3 (one per line), then reload ssh"
elif [ "$(cat "$SSHD_OWN" 2>/dev/null)" != "$SSHD_WANT" ]; then
  $AS_ROOT mkdir -p "$(dirname "$SSHD_OWN")"
  printf '%s\n' "$SSHD_WANT" | $AS_ROOT tee "$SSHD_OWN.devmate-next" >/dev/null && $AS_ROOT mv "$SSHD_OWN.devmate-next" "$SSHD_OWN"
  if [ -z "$ROOT" ]; then
    # (Both values as sshd applies them to that login: one an earlier file of the folder sets is the one it takes, and
    # a count of 0 would end no session at all.)
    APPLIED="$($AS_ROOT sshd -T -C "user=$LOGIN,host=devmate-relay,addr=192.0.2.1" 2>/dev/null | awk '$1 == "clientaliveinterval" { i = $2 } $1 == "clientalivecountmax" { c = $2 } END { print i "/" c }')"
    if $AS_ROOT sshd -t 2>/dev/null && [ "$APPLIED" = 15/3 ]; then
      if { $AS_ROOT systemctl reload ssh || $AS_ROOT systemctl reload sshd; } >/dev/null 2>&1; then
        say "the SSH server ends a session of $LOGIN within about 45 seconds of its computer being gone, so that the relay's port is free again"
      else
        # (Taken out again, so that the next setup writes it and reloads once more: a file that stays unapplied would be
        # taken for one that was.)
        $AS_ROOT rm -f "$SSHD_OWN"
        say "warning: the SSH server could not be reloaded (systemctl reload ssh), so the keepalive of the relay's login was not applied and was taken out again: run devmate relay setup again once it can be reloaded"
      fi
    else
      $AS_ROOT rm -f "$SSHD_OWN"
      say "warning: the SSH server did not take the keepalive of the relay's login (sshd -t, or what it applies to $LOGIN: $APPLIED, not 15/3), so it was taken out again: until it notices by itself, a forward that broke keeps the relay's port"
    fi
  fi
fi`;
const SSHD_REMOVAL = String.raw`if [ -f "$ROOT/etc/ssh/sshd_config.d/${SSHD_FILE}" ] && grep -q 'devmate-relay' "$ROOT/etc/ssh/sshd_config.d/${SSHD_FILE}"; then
  $AS_ROOT rm -f "$ROOT/etc/ssh/sshd_config.d/${SSHD_FILE}"
  if [ -z "$ROOT" ]; then { $AS_ROOT systemctl reload ssh || $AS_ROOT systemctl reload sshd; } >/dev/null 2>&1 || true; fi
fi
`;

// The server's side, as one POSIX shell script that can be run again at any time and leaves the same result. It is
// fed to "sh -s" over SSH. DEVMATE_RELAY_ROOT moves every path it writes under another directory, for trying it
// out without being root.
export function relayScript({ site, byAddress, key, remotePort, allowList, user }) {
  const lines = String.raw`#!/bin/sh
set -eu
ROOT="${'$'}{DEVMATE_RELAY_ROOT:-}"
SITE='${site}'
KEY='${key}'
PORT='${remotePort}'
LOGIN='${user}'
ALLOW_LIST='${allowList ? 'yes' : 'no'}'
DIR="$ROOT/etc/caddy/devmate"
LIB="$ROOT/usr/local/lib/devmate"
say() { printf 'devmate-relay: %s\n' "$*"; }
if [ "$(id -u)" -eq 0 ] || [ -n "$ROOT" ]; then AS_ROOT=''; else AS_ROOT='sudo -n'; fi
if [ -n "$AS_ROOT" ] && ! $AS_ROOT true 2>/dev/null; then
  say "error: this needs root. Log in as root, or give $LOGIN sudo without a password."; exit 3
fi

# 1. Caddy: on a system with apt or dnf from the package repository of Caddy itself, the steps of
#    caddyserver.com/docs/install. The system's own packages carry one that is years old (Ubuntu 24.04 and 26.04, Debian
#    12 and 13: 2.6.2, of 2022), which Caddy no longer supports and the system mends by rebuilds only; the relay is a
#    server on the internet. From the system's packages where that repository cannot be reached, and on a system with apk.
APT='env DEBIAN_FRONTEND=noninteractive apt-get'
KEYRING="$ROOT/usr/share/keyrings/caddy-stable-archive-keyring.gpg"
SOURCE="$ROOT/etc/apt/sources.list.d/caddy-stable.list"
if command -v apt-get >/dev/null 2>&1; then
  STEPS="apt install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg && curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg && curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | tee /etc/apt/sources.list.d/caddy-stable.list && apt update && apt install -y caddy"
elif command -v dnf >/dev/null 2>&1; then STEPS='dnf install -y dnf-plugins-core && dnf copr enable -y @caddy/caddy && dnf install -y caddy'
else STEPS=''
fi
from_system() {
  if command -v apt-get >/dev/null 2>&1; then $AS_ROOT $APT update -qq && $AS_ROOT $APT install -y -qq caddy
  elif command -v dnf >/dev/null 2>&1; then $AS_ROOT dnf install -y -q caddy
  elif command -v apk >/dev/null 2>&1; then $AS_ROOT apk add --quiet caddy
  else return 1
  fi
}
# (The package lists are read first: a fresh server may have none, and then not even the repository's prerequisites are
# found. What this adds, it takes away again where Caddy did not come of it, so that the system's own package is what
# the fallback gets: with the repository still listed, its newer package that failed would be chosen again.)
from_caddy() {
  [ -n "$STEPS" ] || return 1
  if command -v apt-get >/dev/null 2>&1; then
    ADDED_SOURCE=''; ADDED_KEYRING=''; ADDED=''
    [ -e "$SOURCE" ] || { ADDED_SOURCE="$SOURCE"; ADDED='source'; }; [ -e "$KEYRING" ] || { ADDED_KEYRING="$KEYRING"; ADDED="$ADDED keyring"; }
    key() { curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | $AS_ROOT gpg --batch --yes --dearmor -o "$KEYRING" && [ -s "$KEYRING" ] && $AS_ROOT chmod o+r "$KEYRING"; }
    # (A missing key comes first where curl and gpg are here already: a source of Caddy's that is listed without its key
    # makes every update fail. A key or a source that is there already is the owner's, or an earlier setup's, and is not
    # written over.)
    if [ -n "$ADDED_KEYRING" ] && command -v curl >/dev/null 2>&1 && command -v gpg >/dev/null 2>&1; then
      { $AS_ROOT mkdir -p "$(dirname "$KEYRING")" && key; } || $AS_ROOT rm -f "$KEYRING"
    fi
    $AS_ROOT $APT update -qq && $AS_ROOT $APT install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg &&
      $AS_ROOT mkdir -p "$(dirname "$KEYRING")" "$(dirname "$SOURCE")" &&
      { [ -z "$ADDED_KEYRING" ] || [ -s "$KEYRING" ] || key; } &&
      { [ -z "$ADDED_SOURCE" ] || { curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | $AS_ROOT tee "$SOURCE" >/dev/null && [ -s "$SOURCE" ] && $AS_ROOT chmod o+r "$SOURCE"; }; } &&
      $AS_ROOT $APT update -qq && $AS_ROOT $APT install -y -qq caddy ||
      { [ -z "$ADDED_SOURCE" ] || $AS_ROOT rm -f "$ADDED_SOURCE"; [ -z "$ADDED_KEYRING" ] || $AS_ROOT rm -f "$ADDED_KEYRING"; return 1; }
  else
    # (Enabled, not only there: dnf5's copr disable keeps the file and switches it off.)
    ENABLED=''; ADDED='copr'; grep -qs '^enabled=1' "$ROOT"/etc/yum.repos.d/*caddy* && { ENABLED=yes; ADDED=''; }
    { $AS_ROOT dnf install -y -q dnf5-plugins 2>/dev/null || $AS_ROOT dnf install -y -q dnf-plugins-core; } && $AS_ROOT dnf copr enable -y @caddy/caddy && $AS_ROOT dnf install -y -q caddy ||
      { [ -n "$ENABLED" ] || $AS_ROOT dnf copr disable -y @caddy/caddy >/dev/null 2>&1; return 1; }
  fi
  # What this added, and only that, relay remove takes away again: one word a line (source, keyring, copr). A
  # repository that was configured before is the owner's. (An empty mark is an earlier release's, which had added
  # all of it; it is left as it is.)
  MARK="$ROOT/etc/caddy/.repository-by-devmate"
  if [ -n "$ADDED" ] && { [ ! -e "$MARK" ] || [ -s "$MARK" ]; }; then
    $AS_ROOT mkdir -p "$ROOT/etc/caddy" && printf '%s\n' $ADDED | $AS_ROOT tee -a "$MARK" >/dev/null
  fi
}
version() { caddy version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+' | head -n 1; }
recent() { case "$(version)" in 2.1[0-9]|2.[2-9][0-9]|[3-9].*) return 0;; *) return 1;; esac; }
INSTALLED_NOW=''
if ! command -v caddy >/dev/null 2>&1; then
  if ! command -v apt-get >/dev/null 2>&1 && ! command -v dnf >/dev/null 2>&1 && ! command -v apk >/dev/null 2>&1; then
    say 'error: no caddy and no apt-get, dnf or apk to install it with. Install Caddy 2, then run this again.'; exit 4
  fi
  if ! { from_caddy && command -v caddy >/dev/null 2>&1; }; then
    [ -z "$STEPS" ] || say 'Caddy could not be installed from the package repository of Caddy itself: taking it from the packages of this system'
    from_system && command -v caddy >/dev/null 2>&1 || { say 'error: Caddy could not be installed, neither from the repository of Caddy itself nor from the packages of this system. Install Caddy 2 (https://caddyserver.com/docs/install), then run this again.'; exit 4; }
  fi
  $AS_ROOT mkdir -p "$ROOT/etc/caddy" && $AS_ROOT touch "$ROOT/etc/caddy/.installed-by-devmate"
  INSTALLED_NOW=yes
fi
# A Caddy this script installed before from the system's packages (as earlier releases did for a relay with a name) is
# brought up to date the same way. One that was here before is the owner's and stays.
if [ -z "$INSTALLED_NOW" ] && ! recent && [ -f "$ROOT/etc/caddy/.installed-by-devmate" ] && [ -n "$STEPS" ]; then
  say "this server has Caddy $(version), which an earlier setup took from the packages of this system: taking the current one from the package repository of Caddy itself"
  from_caddy || true
fi
$AS_ROOT mkdir -p "$DIR" "$LIB"
${byAddress ? String.raw`# A certificate for an address instead of a name is something only a recent Caddy can ask for.
if ! recent; then
  if [ ! -f "$ROOT/etc/caddy/.installed-by-devmate" ] && [ -n "$STEPS" ]; then
    say "error: this server has Caddy $(version), which cannot get a certificate for an IP address (2.10 or newer can). It was here before, so it is left as it is. To replace it with the current one, run on the server as root: $STEPS . Or give the relay a name with --domain."
  else
    say "error: this server has Caddy $(version), which cannot get a certificate for an IP address (2.10 or newer can), and a newer one could not be installed here. Give the relay a name with --domain, or install a current Caddy (https://caddyserver.com/docs/install)."
  fi
  exit 6
fi
` : ''}
# 2. Who may reach the relay: ChatGPT's and Claude's own addresses, and the computer behind it.
#    The published list is kept when it cannot be fetched; a list that is empty or malformed never replaces a good one.
$AS_ROOT tee "$LIB/refresh-allow" >/dev/null <<'REFRESH'
#!/bin/sh
set -eu
DIR="${'$'}{DEVMATE_RELAY_ROOT:-}/etc/caddy/devmate"
NEXT="$(mktemp)"
trap 'rm -f "$NEXT"' EXIT
if curl -fsS --max-time 30 '${OPENAI_RANGES_URL}' | grep -oE '"ipv4Prefix"[[:space:]]*:[[:space:]]*"[0-9./]+"' | grep -oE '[0-9]+(\.[0-9]+){3}/[0-9]+' | sort -u > "$NEXT" && [ "$(wc -l < "$NEXT")" -ge 20 ]; then
  { printf 'remote_ip'; while read -r range; do printf ' %s' "$range"; done < "$NEXT"; printf '\n'; } > "$DIR/openai.ranges"
  # (Tried out under DEVMATE_RELAY_ROOT, no Caddy is reloaded: one that runs on the machine would take the trial's configuration.)
  if [ -z "${'$'}{DEVMATE_RELAY_ROOT:-}" ] && command -v caddy >/dev/null 2>&1 && [ -f "$DIR/site.caddy" ]; then caddy reload --config "${'$'}{DEVMATE_RELAY_ROOT:-}/etc/caddy/Caddyfile" >/dev/null 2>&1 || true; fi
  echo "refreshed: $(wc -l < "$NEXT") ranges"
else
  echo 'kept the previous list: the published one could not be read' >&2
fi
REFRESH
# Run by this computer each time it connects: its own address may change, and the route is checked from there.
$AS_ROOT tee "$LIB/allow-owner" >/dev/null <<'OWNER'
#!/bin/sh
set -eu
DIR="${'$'}{DEVMATE_RELAY_ROOT:-}/etc/caddy/devmate"
ADDRESS="${'$'}{1:-${'$'}{SSH_CLIENT%% *}}"
case "$ADDRESS" in ''|*[!0-9.]*) echo 'no IPv4 client address' >&2; exit 0;; esac
[ "$(cat "$DIR/owner.ranges" 2>/dev/null)" = "remote_ip $ADDRESS" ] && exit 0
printf 'remote_ip %s\n' "$ADDRESS" > "$DIR/owner.ranges"
# (Tried out under DEVMATE_RELAY_ROOT, no Caddy is reloaded: one that runs on the machine would take the trial's configuration.)
if [ -z "${'$'}{DEVMATE_RELAY_ROOT:-}" ] && command -v caddy >/dev/null 2>&1; then caddy reload --config "${'$'}{DEVMATE_RELAY_ROOT:-}/etc/caddy/Caddyfile" >/dev/null 2>&1 || true; fi
OWNER
$AS_ROOT chmod 755 "$LIB/refresh-allow" "$LIB/allow-owner"
[ -f "$DIR/openai.ranges" ] || printf 'remote_ip 192.0.2.0/32\n' | $AS_ROOT tee "$DIR/openai.ranges" >/dev/null
[ -f "$DIR/owner.ranges" ] || printf 'remote_ip 192.0.2.1/32\n' | $AS_ROOT tee "$DIR/owner.ranges" >/dev/null
printf 'remote_ip ${ANTHROPIC_RANGES.join(' ')}\n' | $AS_ROOT tee "$DIR/anthropic.ranges" >/dev/null
# The login that holds the tunnel keeps its own address current; it needs to write that one file.
$AS_ROOT chown "$LOGIN" "$DIR/owner.ranges" 2>/dev/null || true

${SSHD_KEEPALIVE}

# 3. What may stop the setup is done before the site is written: a setup that stops leaves a relay set up before as it
#    was, with the key its computer still uses (a later refresh of the list reloads Caddy, and would take the new one).
MAIN="$ROOT/etc/caddy/Caddyfile"
[ -f "$MAIN" ] || $AS_ROOT touch "$MAIN"
${byAddress ? SNI_SETUP : ''}
# The server's own firewall. Some images end the INPUT chain with a rule that rejects or drops what no rule before it
# let through, and let only SSH through (Oracle's Ubuntu: 22, then REJECT): Caddy can then neither get its certificate
# nor answer. Where that is so and 80 or 443 is not let through before that rule, it is, just before it, and the rules
# are saved. Run again, it finds them and changes nothing. A firewall of the cloud itself (a security list, a security
# group) is not on the server: that one is the owner's to open.
${FIREWALL}
OPENED=''
if firewall && command -v iptables >/dev/null 2>&1 && RULES="$($AS_ROOT iptables -S INPUT 2>/dev/null)"; then
  AT="$(printf '%s\n' "$RULES" | grep -E '^-A INPUT ' | grep -nE -- '-j (REJECT|DROP)( |$)' | head -n 1 | cut -d: -f1)"
  if [ -n "$AT" ]; then
    # (An ACCEPT before it for that TCP port that asks nothing else of a connection: one of its own, or the owner's. A
    # rule is taken for that only where all it says is known here: TCP, its ports, new connections among the states, a
    # comment, and -j ACCEPT. One for UDP, for what is established only, for a source, a destination, an interface, a
    # source port, a range, a rate, with a negation, or without a target, lets no one in for certain. What is printed of
    # such a rule is the ports it names, as ,443, or ,80,443, : a port is looked for among those, never in the text of
    # the rule, where a comment may say anything.)
    BEFORE="$(printf '%s\n' "$RULES" | grep -E '^-A INPUT ' | head -n "$AT" | awk '{
      ok = 1; tcp = 0; accept = 0; ports = ""; n = split($0, w, " ")
      for (i = 3; i <= n; i++) {
        t = w[i]
        if (t == "-p") { if (w[++i] == "tcp") tcp = 1; else ok = 0 }
        else if (t == "-m") { if (w[++i] !~ /^(tcp|multiport|state|conntrack|comment)$/) ok = 0 }
        else if (t == "--dport" || t == "--dports") { i++; ports = ports "," w[i] }
        else if (t == "--state" || t == "--ctstate") { if (w[++i] !~ /(^|,)NEW(,|$)/) ok = 0 }
        else if (t == "--comment") { i++; if (w[i] ~ /^"/) while (w[i] !~ /"$/ && i < n) i++ }
        else if (t == "-j") { if (w[++i] == "ACCEPT") accept = 1; else ok = 0 }
        else ok = 0
      }
      if (ok && tcp && accept && ports != "") print ports ","
    }' || true)"
    for P in 443 80; do
      printf '%s\n' "$BEFORE" | grep -qF -- ",$P," && continue
      $AS_ROOT iptables -I INPUT "$AT" -p tcp --dport "$P" -m comment --comment devmate-relay -j ACCEPT ||
        { say "error: TCP $P could not be let through this server's own firewall (iptables), whose INPUT chain turns it away. Let 80 and 443 through it, then run this again."; exit 7; }
      OPENED="$P $OPENED"
    done
  fi
fi
if [ -n "$OPENED" ]; then save_firewall; say "opened TCP $(echo $OPENED) in this server's own firewall (iptables), before the rule that turned them away"
# (Its rules there from before: saved again, where an earlier save may not have kept them.)
elif printf '%s\n' "${'$'}{RULES:-}" | grep -q -- '--comment devmate-relay'; then save_firewall
fi

# 4. The site: DevMate's path (with its key, behind the address list), the Mesh's /mesh/mcp (its own credential is the
# door, from any address) and the page of the owner's paired phone (/mesh/phone, whose credential is the door, from any
# address: a phone on a mobile network has none the list knows) are forwarded, unbuffered; everything else does not exist. It replaces the site of a relay
# set up before only once Caddy accepts it; where Caddy does not, that one is put back.
if [ "$ALLOW_LIST" = yes ]; then
  GATE="@stranger {
			not {
				import $DIR/openai.ranges
			}
			not {
				import $DIR/anthropic.ranges
			}
			not {
				import $DIR/owner.ranges
			}
		}
		respond @stranger \"devmate-relay: this address is not on the list\" 403"
else GATE='# every address may try: the path is the key'
fi
PREVIOUS=''
if [ -f "$DIR/site.caddy" ]; then PREVIOUS="$DIR/site.caddy.devmate-previous"; $AS_ROOT cp "$DIR/site.caddy" "$PREVIOUS"; fi
$AS_ROOT tee "$DIR/site.caddy" >/dev/null <<SITE
# Written by "devmate relay setup". Changes here are replaced the next time it runs.
$SITE {
${byAddress ? '\ttls {\n\t\tissuer acme {\n\t\t\tprofile shortlived\n\t\t}\n\t}\n' : ''}	handle /mcp/$KEY {
		$GATE
		reverse_proxy 127.0.0.1:$PORT {
			flush_interval -1
		}
	}
	handle /mesh/mcp {
		reverse_proxy 127.0.0.1:$PORT {
			flush_interval -1
		}
	}
	handle /mesh/phone* {
		reverse_proxy 127.0.0.1:$PORT
	}
	handle {
		respond 404
	}
}
SITE
grep -qF 'import devmate/site.caddy' "$MAIN" || printf '\nimport devmate/site.caddy\n' | $AS_ROOT tee -a "$MAIN" >/dev/null
# (Checking a configuration starts nothing: it is done under DEVMATE_RELAY_ROOT as well.)
if ! $AS_ROOT caddy validate --config "$MAIN" >/dev/null 2>&1; then
  say 'error: Caddy does not accept the configuration:'; $AS_ROOT caddy validate --config "$MAIN" 2>&1 | tail -n 5
  if [ -n "$PREVIOUS" ]; then $AS_ROOT mv "$PREVIOUS" "$DIR/site.caddy"; say 'the site of the relay set up before is in place again, with its key'; fi
  exit 5
fi
[ -z "$PREVIOUS" ] || $AS_ROOT rm -f "$PREVIOUS"

# 5. Keep the list current, and start.
if [ "$ALLOW_LIST" = yes ]; then
  $AS_ROOT "$LIB/refresh-allow" || true
  if [ -z "$ROOT" ] && command -v systemctl >/dev/null 2>&1; then
    printf '[Unit]\nDescription=Refresh the addresses the DevMate relay answers to\n[Service]\nType=oneshot\nExecStart=%s\n' "$LIB/refresh-allow" | $AS_ROOT tee /etc/systemd/system/devmate-relay-allow.service >/dev/null
    printf '[Unit]\nDescription=Refresh the DevMate relay allow list\n[Timer]\nOnBootSec=2min\nOnUnitActiveSec=6h\nPersistent=true\n[Install]\nWantedBy=timers.target\n' | $AS_ROOT tee /etc/systemd/system/devmate-relay-allow.timer >/dev/null
    $AS_ROOT systemctl daemon-reload && $AS_ROOT systemctl enable --now devmate-relay-allow.timer >/dev/null 2>&1 || say 'warning: the timer that refreshes the list could not be started'
  fi
fi
"$LIB/allow-owner" || true
if [ -z "$ROOT" ]; then
  if command -v systemctl >/dev/null 2>&1; then $AS_ROOT systemctl enable caddy >/dev/null 2>&1 || true; $AS_ROOT systemctl reload caddy 2>/dev/null || $AS_ROOT systemctl restart caddy
  else $AS_ROOT caddy reload --config "$MAIN" 2>/dev/null || $AS_ROOT caddy start --config "$MAIN"
  fi
fi
say "ready: https://$SITE/mcp/<key> forwards to 127.0.0.1:$PORT ($(caddy version 2>/dev/null | head -n 1 || echo 'caddy'))"
`;
  return lines.replace(/\r\n/g, '\n');
}

// Taking the relay off a server again: what setup wrote, and Caddy itself only when setup was what installed it.
export function relayRemovalScript() {
  return String.raw`#!/bin/sh
set -eu
ROOT="${'$'}{DEVMATE_RELAY_ROOT:-}"
say() { printf 'devmate-relay: %s\n' "$*"; }
if [ "$(id -u)" -eq 0 ] || [ -n "$ROOT" ]; then AS_ROOT=''; else AS_ROOT='sudo -n'; fi
if [ -n "$AS_ROOT" ] && ! $AS_ROOT true 2>/dev/null; then say 'error: this needs root.'; exit 3; fi
MAIN="$ROOT/etc/caddy/Caddyfile"
if [ -f "$MAIN" ]; then grep -vF 'import devmate/site.caddy' "$MAIN" | $AS_ROOT tee "$MAIN.devmate-next" >/dev/null && $AS_ROOT mv "$MAIN.devmate-next" "$MAIN"; fi
${SNI_REMOVAL}${SSHD_REMOVAL}$AS_ROOT rm -rf "$ROOT/etc/caddy/devmate" "$ROOT/usr/local/lib/devmate"
# What setup let through the server's own firewall (its rules carry the mark devmate-relay), and nothing else.
${FIREWALL}
if firewall && command -v iptables >/dev/null 2>&1; then
  MARKED="$($AS_ROOT iptables -S INPUT 2>/dev/null | grep -F -- '--comment devmate-relay' || true)"
  if [ -n "$MARKED" ]; then
    printf '%s\n' "$MARKED" | sed 's/^-A /-D /' | while read -r RULE; do $AS_ROOT iptables $RULE || say "warning: a rule of the relay stays in the firewall: $RULE"; done
    save_firewall
    say "closed again what the relay had opened in this server's own firewall"
  fi
fi
if [ -z "$ROOT" ] && command -v systemctl >/dev/null 2>&1; then
  $AS_ROOT systemctl disable --now devmate-relay-allow.timer >/dev/null 2>&1 || true
  $AS_ROOT rm -f /etc/systemd/system/devmate-relay-allow.service /etc/systemd/system/devmate-relay-allow.timer
  $AS_ROOT systemctl daemon-reload || true
fi
# The package repository of Caddy itself, as far as setup added it: what its mark names (an empty mark, of an earlier
# release, stands for all of it). What was configured before setup is the owner's and stays.
MARK="$ROOT/etc/caddy/.repository-by-devmate"
if [ -f "$MARK" ]; then
  if [ -s "$MARK" ]; then ADDED="$(cat "$MARK")"; else ADDED='source keyring copr'; fi
  for item in $ADDED; do
    case "$item" in
      source) $AS_ROOT rm -f "$ROOT/etc/apt/sources.list.d/caddy-stable.list";;
      keyring) $AS_ROOT rm -f "$ROOT/usr/share/keyrings/caddy-stable-archive-keyring.gpg";;
      copr) if [ -z "$ROOT" ] && command -v dnf >/dev/null 2>&1; then $AS_ROOT dnf copr disable -y @caddy/caddy >/dev/null 2>&1 || true; fi;;
    esac
  done
  $AS_ROOT rm -f "$MARK"
fi
if [ -f "$ROOT/etc/caddy/.installed-by-devmate" ]; then
  $AS_ROOT rm -f "$ROOT/etc/caddy/.installed-by-devmate"
  if [ -z "$ROOT" ]; then
    if command -v apt-get >/dev/null 2>&1; then $AS_ROOT env DEBIAN_FRONTEND=noninteractive apt-get remove -y -qq caddy || true
    elif command -v dnf >/dev/null 2>&1; then $AS_ROOT dnf remove -y -q caddy || true
    elif command -v apk >/dev/null 2>&1; then $AS_ROOT apk del --quiet caddy || true
    fi
  fi
  say 'removed: the relay, and Caddy, which this had installed'
else
  if [ -z "$ROOT" ] && command -v caddy >/dev/null 2>&1; then $AS_ROOT systemctl reload caddy 2>/dev/null || $AS_ROOT caddy reload --config "$MAIN" 2>/dev/null || true; fi
  say 'removed: the relay. Caddy was here before and stays.'
fi
`.replace(/\r\n/g, '\n');
}

// Run a script on the server through the system's own OpenSSH. Authentication is whatever the owner's SSH already
// uses (agent or key file); a password is never asked for and never handled here.
export function sshOptions({ user, sshPort = 22, identityFile, acceptNewHostKey = false }) {
  return ['-T', '-a', '-F', 'none', '-S', 'none', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15',
    // The first contact of a setup records the server's key; every later connection insists on that key.
    '-o', 'StrictHostKeyChecking=' + (acceptNewHostKey ? 'accept-new' : 'yes'),
    '-p', String(sshPort), '-l', user, ...(identityFile ? ['-i', identityFile, '-o', 'IdentitiesOnly=yes'] : [])];
}
export function runOverSsh({ executable, host, options, script, command = 'sh -s', spawnImpl = spawn, timeoutMs = 300000, env = process.env }) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(executable, [...options, host, command], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: sshEnvironment(env) });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill?.(); reject(fault('relay_timeout', 'The server did not finish within ' + Math.round(timeoutMs / 1000) + ' seconds.')); }, timeoutMs);
    child.stdout?.on('data', chunk => { stdout = (stdout + chunk).slice(-64000); });
    child.stderr?.on('data', chunk => { stderr = (stderr + chunk).slice(-16000); });
    child.once('error', error => { clearTimeout(timer); reject(fault('ssh_not_started', 'OpenSSH could not be started: ' + error.message)); });
    child.once('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    child.stdin?.on('error', () => {});
    child.stdin?.end(script || '');
  });
}

export async function setupRelay({ target, domain, sshPort = 22, identityFile, executable, allowList = true, key, run = runOverSsh }) {
  const settings = relaySettings({ target, domain, allowList, ...(key ? { key } : {}) });
  const options = sshOptions({ user: settings.user, sshPort, identityFile, acceptNewHostKey: true });
  const result = await run({ executable, host: settings.host, options, script: relayScript(settings) });
  const said = result.stdout.split(/\r?\n/).filter(line => line.startsWith('devmate-relay: ')).map(line => line.slice(15));
  if (result.code !== 0 || !said.some(line => line.startsWith('ready: '))) {
    const reason = said.findLast(line => line.startsWith('error: '))?.slice(7) || result.stderr.trim().split(/\r?\n/).slice(-3).join(' | ') || 'the server script ended with code ' + result.code;
    // OpenSSH ends with 255 where it could not connect or log in, and says why; where it says nothing at all, it did not
    // start or connect, and that is what is said, not that the login wants a password.
    if (result.code === 255 && !result.stderr.trim() && !said.length) throw fault('ssh_failed', 'OpenSSH did not start or did not connect to ' + settings.user + '@' + settings.host + ', and said nothing (ssh exit code 255). Check that this OpenSSH runs (' + executable + ' -V) and reaches the server (ssh -i <key> ' + settings.user + '@' + settings.host + ').');
    throw fault(result.code === 255 ? 'ssh_failed' : 'relay_setup_failed', result.code === 255
      ? 'Could not log in to ' + settings.user + '@' + settings.host + ' without a password: ' + reason + '. Set up key login first (ssh-copy-id, or add your public key to ~/.ssh/authorized_keys on the server). Where it is set up already: DevMate does not read ~/.ssh/config, so a key file under a name of its own is named with --identity <file> and another port with --ssh-port <number>; a key with a passphrase needs a running ssh-agent that holds it (on Windows the service "OpenSSH Authentication Agent", which is off until it is switched on).'
      : 'The relay was not set up: ' + reason);
  }
  return { ...settings, notes: said, connection: { kind: 'ssh', publicUrl: settings.publicUrl, executable, host: settings.host, user: settings.user, sshPort, remotePort: settings.remotePort,
    ...(identityFile ? { identityFile } : {}) } };
}
export async function removeRelay({ target, sshPort = 22, identityFile, executable, run = runOverSsh }) {
  const { user, host } = relayTarget(target);
  const result = await run({ executable, host, options: sshOptions({ user, sshPort, identityFile }), script: relayRemovalScript() });
  const said = result.stdout.split(/\r?\n/).filter(line => line.startsWith('devmate-relay: ')).map(line => line.slice(15));
  if (result.code !== 0) throw fault('relay_removal_failed', 'The relay was not removed: ' + (said.findLast(line => line.startsWith('error: '))?.slice(7) || result.stderr.trim().split(/\r?\n/).slice(-3).join(' | ') || 'code ' + result.code));
  return { removed: true, notes: said };
}
