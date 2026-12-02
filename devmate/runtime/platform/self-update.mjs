import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { DomainError } from '../store.mjs';
import { VERSION } from '../version.mjs';
import { findOnPath } from './tools.mjs';
import { npmCommand } from './entries.mjs';

// devmate update: the command line updates itself from the GitHub release, where every release publishes it
// (devmate-cli-<version>.tgz) with SHA256SUMS and the build provenance of the workflow that built it. The file is
// taken only where its hash is the one SHA256SUMS of that release names, and, where GitHub's own command line is on
// this computer, only where GitHub's attestation for it holds (gh attestation verify). Then npm installs it where this
// command line was installed. Nothing else is downloaded, and nothing runs that the release did not publish.

export const REPOSITORY = 'Kukutx/Viper';
// Viper holds other projects too, and their releases are tagged <folder>/v<version>; GitHub's single "latest release"
// may be one of theirs. DevMate's releases are the ones tagged with a bare version, so the newest of those is taken.
export const RELEASES = 'https://api.github.com/repos/' + REPOSITORY + '/releases?per_page=100';
const MAX_PACKAGE_BYTES = 64 * 1024 * 1024;
const fault = (code, message) => new DomainError(code, message);
const execute = (file, args, options = {}) => new Promise(resolve => execFile(file, args, { windowsHide: true, timeout: 300000, maxBuffer: 8 << 20, encoding: 'utf8', ...options },
  (error, stdout, stderr) => resolve({ code: !error ? 0 : typeof error.code === 'number' ? error.code : -1, stdout: String(stdout || ''), stderr: String(stderr || '') || (error && typeof error.code !== 'number' ? String(error.message) : '') })));

/** The latest DevMate release: its version, its page, and where its command line package and SHA256SUMS are. */
export async function latestRelease({ fetchImpl = globalThis.fetch, url = RELEASES, timeoutMs = 15000, pages = 10 } = {}) {
  const parts = tag => tag.split('.').map(Number);
  const newer = (a, b) => { const [x, y] = [parts(a.tag_name), parts(b.tag_name)]; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
  // GitHub lists the newest first, so the first page that has a DevMate release has the newest one.
  let release = null;
  for (let page = 1; page <= pages && !release; page++) {
    let response;
    try { response = await fetchImpl(url + '&page=' + page, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'DevMate/' + VERSION }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) }); }
    catch (error) { throw fault('update_unreachable', 'GitHub could not be reached to ask for the latest release (' + (error?.cause?.code || error?.name || error?.message || error) + ').'); }
    if (!response.ok) throw fault('update_unreachable', 'GitHub did not list the releases (HTTP ' + response.status + ').');
    const listed = await response.json();
    if (!Array.isArray(listed) || !listed.length) break;
    release = listed.filter(item => item && !item.draft && !item.prerelease && /^\d+\.\d+\.\d+$/.test(String(item.tag_name || '')))
      .reduce((best, item) => !best || newer(item, best) ? item : best, null);
  }
  if (!release) throw fault('update_unreadable', 'GitHub lists no DevMate release (one tagged with a bare version such as 4.2.0).');
  const version = String(release.tag_name);
  const name = 'devmate-cli-' + version + '.tgz', asset = wanted => (release.assets || []).find(item => item?.name === wanted)?.browser_download_url || null;
  return { version, page: String(release.html_url || 'https://github.com/' + REPOSITORY + '/releases/tag/' + version), name, package: asset(name), sums: asset('SHA256SUMS') };
}

/** Where npm installed this command line: { prefix, folder }, or null where it is no global npm package. */
export function npmInstallation(cli, platform = process.platform) {
  let real;
  try { real = fs.realpathSync(cli); } catch { return null; }
  const folder = path.dirname(path.dirname(real)), modules = path.dirname(folder);
  if (path.basename(path.dirname(real)) !== 'runtime' || path.basename(folder) !== 'devmate-agent' || path.basename(modules) !== 'node_modules') return null;
  // Global packages are in <prefix>\node_modules on Windows and in <prefix>/lib/node_modules elsewhere, and their command
  // is in <prefix> (Windows) or <prefix>/bin: a project's own node_modules has its command in node_modules/.bin instead.
  const prefix = platform === 'win32' ? path.dirname(modules) : path.basename(path.dirname(modules)) === 'lib' ? path.dirname(path.dirname(modules)) : null;
  const command = prefix && (platform === 'win32' ? ['devmate.cmd', 'devmate.ps1', 'devmate'].map(name => path.join(prefix, name)) : [path.join(prefix, 'bin', 'devmate')]);
  return command && command.some(file => fs.existsSync(file)) ? { prefix, folder } : null;
}

async function bytesOf(fetchImpl, url, what, limit) {
  let response;
  try { response = await fetchImpl(url, { headers: { 'User-Agent': 'DevMate/' + VERSION }, redirect: 'follow', signal: AbortSignal.timeout(120000) }); }
  catch (error) { throw fault('update_unreachable', what + ' could not be downloaded (' + (error?.cause?.code || error?.name || error) + ').'); }
  if (!response.ok) throw fault('update_unreachable', what + ' could not be downloaded (HTTP ' + response.status + ').');
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > limit) throw fault('update_unreadable', what + ' is larger than a release of DevMate is.');
  return data;
}

/**
 * The package of a release, downloaded into directory and proven: its SHA-256 is the one SHA256SUMS of the release
 * names, and where gh is on this computer, GitHub's attestation that this repository's workflow built it holds.
 * attested: true, or false where gh is not here or not signed in (said, not taken for a proof).
 */
export async function downloadRelease(release, { directory, fetchImpl = globalThis.fetch, run = execute, gh = findOnPath('gh') } = {}) {
  if (!release.package || !release.sums) throw fault('update_unreadable', 'The release ' + release.version + ' has no ' + (release.package ? 'SHA256SUMS' : release.name) + ': it is not updated from (' + release.page + ').');
  const sums = (await bytesOf(fetchImpl, release.sums, 'SHA256SUMS of ' + release.version, 1 << 20)).toString('utf8');
  const expected = sums.split(/\r?\n/).map(line => /^([0-9a-f]{64}) [ *]?(\S+)$/i.exec(line.trim())).find(found => found?.[2] === release.name)?.[1]?.toLowerCase();
  if (!expected) throw fault('update_unverified', 'SHA256SUMS of ' + release.version + ' names no hash for ' + release.name + ': nothing was installed.');
  const data = await bytesOf(fetchImpl, release.package, release.name, MAX_PACKAGE_BYTES);
  const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  if (sha256 !== expected) throw fault('update_unverified', release.name + ' as downloaded has the SHA-256 ' + sha256 + ', and SHA256SUMS of the release says ' + expected + ': nothing was installed. Try again; where it stays so, tell the maintainers (' + release.page + ').');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, release.name);
  fs.writeFileSync(file, data, { mode: 0o600 });
  if (!gh) return { file, sha256, attested: false, attestation: 'GitHub\'s command line (gh) is not on this computer: the build provenance was not checked, the hash in SHA256SUMS was.' };
  // Built by the release workflow, from the tag of this version: an attestation of another workflow of the repository,
  // or of the same workflow run on a branch, is no proof of the release.
  const proof = await run(gh, ['attestation', 'verify', file, '--repo', REPOSITORY, '--signer-workflow', REPOSITORY + '/.github/workflows/devmate-release.yml', '--source-ref', 'refs/tags/' + release.version], { timeout: 120000 });
  if (proof.code === 0) return { file, sha256, attested: true, attestation: 'GitHub confirms that the release workflow of ' + REPOSITORY + ' built it from the tag ' + release.version + '.' };
  const said = (proof.stderr || proof.stdout).trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300);
  // gh that is not signed in, or too old to know what is asked, cannot ask; that is no failed proof. Anything else is
  // one, and nothing is installed.
  if (/gh auth login|not logged in|authentication|GH_TOKEN|HTTP 401/i.test(said)) return { file, sha256, attested: false, attestation: 'gh is not signed in, so GitHub\'s build provenance was not checked (gh auth login, then devmate update again, checks it); the hash in SHA256SUMS was.' };
  if (/unknown (flag|command)/i.test(said)) return { file, sha256, attested: false, attestation: 'This gh is too old to check which workflow built a file (' + said.slice(0, 120) + '): the build provenance was not checked, the hash in SHA256SUMS was. Update gh, then devmate update again checks it.' };
  fs.rmSync(file, { force: true });
  throw fault('update_unverified', 'GitHub\'s attestation for ' + release.name + ' does not hold (' + said + '): nothing was installed.');
}

/** npm installs the package where this command line is: the same prefix, so that the devmate on PATH is the new one. */
export async function installPackage(file, { prefix, node = process.execPath, run = execute, npm = npmCommand(node) } = {}) {
  if (!npm) throw fault('npm_missing', 'npm was not found beside ' + node + ': install it with: npm install -g "' + file + '" --prefix "' + prefix + '"');
  const done = await run(npm[0], [npm[1], 'install', '-g', file, '--prefix', prefix, '--no-audit', '--no-fund'], { timeout: 600000 });
  if (done.code !== 0) throw fault('update_failed', 'npm could not install ' + path.basename(file) + ' (code ' + done.code + '): ' + (done.stderr || done.stdout).trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 600));
  return done;
}

export const downloadsDirectory = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devmate-update-'));
