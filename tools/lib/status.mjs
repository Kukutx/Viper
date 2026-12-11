// `node tools/viper.mjs status`: what needs attention in each project, from GitHub: the last run of its checks on
// main, its latest release tag, the open pull requests that touch it and its open security alerts. It reads GitHub
// through the GitHub CLI (`gh api`), so it uses whoever `gh auth login` signed in, and changes nothing.
import { execFileSync } from 'node:child_process';
import { matchesAny } from './glob.mjs';

/**
 * @typedef {import('./registry.mjs').Registry} Registry
 * @typedef {import('./registry.mjs').Project} Project
 * @typedef {(endpoint: string) => any} Api parsed JSON of `GET endpoint`; throws an ApiError when GitHub refuses
 * @typedef {{ conclusion: string, url: string, at: string }} Run
 * @typedef {{ number: number, title: string, draft: boolean, author: string, url: string, projects: string[] }} Pull
 *   an open pull request and the projects whose own paths it changes (none: only root files)
 * @typedef {object} ProjectStatus
 * @property {string} id
 * @property {string} name
 * @property {Run | null} main the latest run of its workflow on main, or null when it has none
 * @property {string | null} release its highest release tag, or null when it has none
 * @property {number} pulls how many open pull requests change its paths
 * @property {number | null} alerts open Dependabot and code scanning alerts in its folder; null when the token
 *   may not read them
 */

export class ApiError extends Error {
  /** @param {string} message @param {number} status */
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** An Api over `gh api`, for repository owner/name. @returns {Api} */
export function ghApi() {
  return (endpoint) => {
    let output;
    try {
      output = execFileSync('gh', ['api', '-H', 'Accept: application/vnd.github+json', endpoint], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      });
    } catch (error) {
      const failure = /** @type {NodeJS.ErrnoException & { stdout?: string, stderr?: string }} */ (error);
      if (failure.code === 'ENOENT') {
        throw new ApiError('status needs the GitHub CLI: install it from https://cli.github.com and run gh auth login.', 0);
      }
      const status = Number(/"status":\s*"?(\d{3})/.exec(failure.stdout ?? '')?.[1] ?? /HTTP (\d{3})/.exec(failure.stderr ?? '')?.[1] ?? 0);
      throw new ApiError(`gh api ${endpoint}: ${(failure.stderr ?? '').trim() || failure.message}`, status);
    }
    return JSON.parse(output);
  };
}

/** Every page of a list endpoint, 100 items at a time. @param {Api} api @param {string} endpoint @param {number} [limit] */
function all(api, endpoint, limit = 10) {
  /** @type {any[]} */
  const items = [];
  for (let page = 1; page <= limit; page += 1) {
    const batch = api(`${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    const list = Array.isArray(batch) ? batch : [];
    items.push(...list);
    if (list.length < 100) break;
  }
  return items;
}

/** The project a release tag belongs to: `<prefix><major>.<minor>.<patch>`. @param {Project} project */
export function tagPrefix(project) {
  return project.tagPrefix ?? `${project.id}/v`;
}

/** @param {string} a @param {string} b version strings like 1.10.2 */
function compareVersions(a, b) {
  const left = a.split(/[.+-]/).map(Number);
  const right = b.split(/[.+-]/).map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

/** The highest tag of a project among tag names. @param {Project} project @param {string[]} tags */
export function latestTag(project, tags) {
  const prefix = tagPrefix(project);
  const versions = tags
    .filter((tag) => tag.startsWith(prefix) && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(tag.slice(prefix.length)))
    .map((tag) => ({ tag, version: tag.slice(prefix.length) }))
    .filter(({ version }) => !version.includes('-'));
  versions.sort((a, b) => compareVersions(b.version, a.version));
  return versions[0]?.tag ?? null;
}

/**
 * @param {Registry} registry
 * @param {Api} api
 * @param {string[]} [ids] only these projects (default: every project)
 * @returns {{ projects: ProjectStatus[], pulls: Pull[], warnings: string[] }}
 */
export function collectStatus(registry, api, ids = []) {
  const repo = registry.repository;
  const projects = ids.length ? registry.projects.filter((project) => ids.includes(project.id)) : registry.projects;
  /** @type {string[]} */
  const warnings = [];

  const tags = all(api, `repos/${repo}/tags`).map((tag) => String(tag.name));

  // A pull request belongs to the projects whose own paths it changes. Shared paths run every project's checks, but
  // a pull request that changes only them is about the repository, not about each project.
  /** @param {string[]} files */
  const owners = (files) => projects.filter((project) => files.some((file) => matchesAny(project.paths, file))).map((project) => project.id);
  /** @type {Pull[]} */
  const pulls = [];
  for (const pull of all(api, `repos/${repo}/pulls?state=open`, 3)) {
    const files = all(api, `repos/${repo}/pulls/${pull.number}/files`, 30).flatMap((file) => [file.filename, file.previous_filename].filter(Boolean));
    const touched = owners(files);
    if (ids.length && !touched.length) continue;
    pulls.push({ number: pull.number, title: pull.title, draft: Boolean(pull.draft), author: pull.user?.login ?? '', url: pull.html_url, projects: touched });
  }

  // Each kind of alert is read on its own: code scanning answers 404 where it was never set up, which says nothing
  // about Dependabot alerts.
  /** @type {string[]} */
  const alertPaths = [];
  let alertsReadable = false;
  for (const [kind, endpoint, pathOf] of /** @type {[string, string, (alert: any) => string][]} */ ([
    ['Dependabot', `repos/${repo}/dependabot/alerts?state=open`, (alert) => alert.dependency?.manifest_path ?? ''],
    ['code scanning', `repos/${repo}/code-scanning/alerts?state=open`, (alert) => alert.most_recent_instance?.location?.path ?? ''],
  ])) {
    try {
      alertPaths.push(...all(api, endpoint).map(pathOf));
      alertsReadable = true;
    } catch (error) {
      if (!(error instanceof ApiError) || ![403, 404].includes(error.status)) throw error;
      warnings.push(
        error.status === 404
          ? `${kind} alerts are not counted: they are not enabled for this repository.`
          : `${kind} alerts are not counted: this GitHub token may not read them (gh auth refresh -s security_events).`,
      );
    }
  }
  /** @type {Map<string, number> | null} */
  const alertsBy = alertsReadable ? new Map(projects.map((project) => [project.id, alertPaths.filter((file) => matchesAny(project.paths, file)).length])) : null;

  return {
    warnings,
    pulls,
    projects: projects.map((project) => {
      const run = api(`repos/${repo}/actions/workflows/${project.workflow}/runs?branch=main&event=push&per_page=1`).workflow_runs?.[0];
      return {
        id: project.id,
        name: project.name,
        main: run ? { conclusion: run.conclusion ?? run.status, url: run.html_url, at: run.created_at } : null,
        release: latestTag(project, tags),
        pulls: pulls.filter((pull) => pull.projects.includes(project.id)).length,
        alerts: alertsBy ? alertsBy.get(project.id) ?? 0 : null,
      };
    }),
  };
}

/** How long ago an ISO time was, in the largest whole unit. @param {string} iso @param {Date} now */
export function ago(iso, now = new Date()) {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

const MARK = { success: '✓', failure: '✗', cancelled: '✗', timed_out: '✗', startup_failure: '✗', action_required: '!', in_progress: '…', queued: '…' };

/** @param {ProjectStatus[]} projects @param {Pull[]} pulls @param {Date} [now] */
export function formatStatus(projects, pulls, now = new Date()) {
  const rows = projects.map((project) => [
    project.id,
    project.main ? `${MARK[/** @type {keyof typeof MARK} */ (project.main.conclusion)] ?? '·'} ${project.main.conclusion}, ${ago(project.main.at, now)}` : '· never ran',
    project.release ?? '-',
    String(project.pulls),
    project.alerts === null ? 'n/a' : String(project.alerts),
  ]);
  const header = ['Project', 'Checks on main', 'Latest tag', 'Open PRs', 'Alerts'];
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => (row[column] ?? '').length)));
  const line = (/** @type {string[]} */ cells) => cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('  ').trimEnd();
  const lines = [line(header), ...rows.map(line)];

  /** @type {string[]} */
  const attention = [];
  for (const project of projects) {
    if (project.main && !['success', 'in_progress', 'queued'].includes(project.main.conclusion)) {
      attention.push(`${project.id}: the checks on main ended in ${project.main.conclusion}: ${project.main.url}`);
    }
    if (project.alerts) attention.push(`${project.id}: ${project.alerts} open security alert${project.alerts === 1 ? '' : 's'}`);
  }
  if (attention.length) lines.push('', 'Needs attention', ...attention.map((item) => `  ${item}`));
  if (pulls.length) {
    lines.push('', 'Open pull requests');
    for (const pull of pulls) {
      const where = pull.projects.length ? pull.projects.join(', ') : 'repository';
      lines.push(`  #${pull.number}  ${where}: ${pull.title}${pull.draft ? ' (draft)' : ''}, by ${pull.author}`, `         ${pull.url}`);
    }
  }
  if (!attention.length && !pulls.length) lines.push('', 'Nothing needs attention.');
  return lines.join('\n');
}
