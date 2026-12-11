import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, ago, collectStatus, formatStatus, latestTag } from '../lib/status.mjs';

/** @type {import('../lib/registry.mjs').Registry} */
const registry = {
  repository: 'owner/repo',
  shared: ['.github/workflows/viper.yml'],
  projects: [
    { id: 'alpha', name: 'Alpha', summary: 's', stack: 's', license: 'MIT', workflow: 'alpha.yml', paths: ['alpha/**'], dependabot: [], verify: ['true'], tagPrefix: '' },
    { id: 'beta', name: 'Beta', summary: 's', stack: 's', license: 'MIT', workflow: 'beta.yml', paths: ['beta/**', 'shared.txt'], dependabot: [], verify: ['true'] },
  ],
};

test('release tags belong to a project by prefix; bare versions only where the prefix is empty', () => {
  const [alpha, beta] = /** @type {[import('../lib/registry.mjs').Project, import('../lib/registry.mjs').Project]} */ (registry.projects);
  const tags = ['1.2.0', '1.10.0', 'v3.8.2', '2.0.0-rc.1', 'beta/v0.9.0', 'beta/v0.10.1', 'gamma/v9.0.0'];
  assert.equal(latestTag(alpha, tags), '1.10.0');
  assert.equal(latestTag(beta, tags), 'beta/v0.10.1');
  assert.equal(latestTag(beta, ['1.0.0']), null);
});

/** @param {Record<string, unknown>} responses by endpoint prefix @param {Set<string>} [refused] */
function fakeApi(responses, refused = new Set()) {
  /** @param {string} endpoint */
  return (endpoint) => {
    for (const prefix of refused) if (endpoint.startsWith(prefix)) throw new ApiError('refused', 403);
    const key = Object.keys(responses).find((prefix) => endpoint.startsWith(prefix));
    if (!key) throw new Error(`unexpected ${endpoint}`);
    return responses[key];
  };
}

const responses = {
  'repos/owner/repo/tags': [{ name: '1.0.0' }, { name: 'beta/v0.2.0' }],
  'repos/owner/repo/pulls?state=open': [
    { number: 7, title: 'Fix beta', draft: false, user: { login: 'someone' }, html_url: 'https://example.test/7' },
    { number: 8, title: 'Root only', draft: true, user: { login: 'someone' }, html_url: 'https://example.test/8' },
  ],
  'repos/owner/repo/pulls/7/files': [{ filename: 'shared.txt' }],
  'repos/owner/repo/pulls/8/files': [{ filename: '.github/workflows/viper.yml' }],
  'repos/owner/repo/dependabot/alerts': [{ dependency: { manifest_path: 'alpha/package-lock.json' } }],
  'repos/owner/repo/code-scanning/alerts': [{ most_recent_instance: { location: { path: 'alpha/src/a.ts' } } }],
  'repos/owner/repo/actions/workflows/alpha.yml/runs': { workflow_runs: [{ conclusion: 'failure', html_url: 'https://example.test/run', created_at: '2026-01-01T10:00:00Z' }] },
  'repos/owner/repo/actions/workflows/beta.yml/runs': { workflow_runs: [] },
};

test('status groups pull requests by the projects whose own paths they change, and counts alerts by folder', () => {
  const { projects, pulls, warnings } = collectStatus(registry, fakeApi(responses));
  assert.deepEqual(warnings, []);
  assert.deepEqual(projects.map(({ id, main, release, pulls: count, alerts }) => ({ id, main: main?.conclusion ?? null, release, count, alerts })), [
    { id: 'alpha', main: 'failure', release: '1.0.0', count: 0, alerts: 2 },
    { id: 'beta', main: null, release: 'beta/v0.2.0', count: 1, alerts: 0 },
  ]);
  assert.deepEqual(pulls.map((pull) => [pull.number, pull.projects]), [[7, ['beta']], [8, []]]);
  assert.deepEqual(collectStatus(registry, fakeApi(responses), ['beta']).pulls.map((pull) => pull.number), [7]);

  const text = formatStatus(projects, pulls, new Date('2026-01-01T13:00:00Z'));
  assert.match(text, /alpha +✗ failure, 3 h ago +1\.0\.0 +0 +2/);
  assert.match(text, /beta +· never ran +beta\/v0\.2\.0 +1 +0/);
  assert.match(text, /alpha: the checks on main ended in failure: https:\/\/example\.test\/run/);
  assert.match(text, /alpha: 2 open security alerts/);
  assert.match(text, /#8 {2}repository: Root only \(draft\), by someone/);
});

test('alerts the token may not read are reported as unavailable, not as zero', () => {
  const refused = new Set(['repos/owner/repo/dependabot', 'repos/owner/repo/code-scanning']);
  const { projects, warnings } = collectStatus(registry, fakeApi(responses, refused));
  assert.deepEqual(projects.map((project) => project.alerts), [null, null]);
  assert.equal(warnings.length, 2);
  assert.match(formatStatus(projects, []), /n\/a/);
});

test('one kind of alert that cannot be read leaves the other counted', () => {
  const { projects, warnings } = collectStatus(registry, fakeApi(responses, new Set(['repos/owner/repo/code-scanning'])));
  assert.deepEqual(projects.map((project) => project.alerts), [1, 0]);
  assert.deepEqual(warnings, ['code scanning alerts are not counted: this GitHub token may not read them (gh auth refresh -s security_events).']);
});

test('ago uses the largest whole unit', () => {
  const now = new Date('2026-01-10T00:00:00Z');
  assert.equal(ago('2026-01-09T23:30:00Z', now), '30 min ago');
  assert.equal(ago('2026-01-09T00:00:00Z', now), '24 h ago');
  assert.equal(ago('2026-01-01T00:00:00Z', now), '9 days ago');
});
