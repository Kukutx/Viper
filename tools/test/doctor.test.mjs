import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { collectRequirements, diagnose, formatReport, parseVersion, satisfies } from '../lib/doctor.mjs';
import { DEFAULT_ROOT, readRegistry } from '../lib/registry.mjs';

test('versions are read from what tools print', () => {
  assert.deepEqual(parseVersion('v26.15.0\n'), [26, 15, 0]);
  assert.deepEqual(parseVersion('Python 3.12.3'), [3, 12, 3]);
  assert.deepEqual(parseVersion('uv 0.9.2 (abc123 2026-01-01)'), [0, 9, 2]);
  assert.deepEqual(parseVersion('git version 2.43.0'), [2, 43, 0]);
  assert.equal(parseVersion('command not found'), null);
});

test('npm ranges', () => {
  /** @param {string} version @param {string} range */
  const yes = (version, range) => assert.ok(satisfies(version, range, 'npm'), `${version} satisfies ${range}`);
  /** @param {string} version @param {string} range */
  const no = (version, range) => assert.ok(!satisfies(version, range, 'npm'), `${version} does not satisfy ${range}`);
  yes('22.18.0', '>=22.18');
  no('22.17.9', '>=22.18');
  yes('24.0.0', '>= 24');
  yes('11.9.1', '^11.7.0');
  no('12.0.0', '^11.7.0');
  no('11.6.0', '^11.7.0');
  yes('0.2.9', '^0.2.3');
  no('0.3.0', '^0.2.3');
  yes('1.2.9', '~1.2.3');
  no('1.3.0', '~1.2.3');
  yes('20.5.0', '>=20 <21 || >=24');
  no('22.0.0', '>=20 <21 || >=24');
  yes('25.1.0', '>=24');
  yes('1.4.0', '1.x');
  no('2.0.0', '1.x');
  yes('3.0.0', '*');
  yes('3.0.0', '');
  assert.throws(() => satisfies('1.0.0', 'latest', 'npm'), /cannot read/);
});

test('PEP 440 specifiers', () => {
  /** @param {string} version @param {string} range */
  const yes = (version, range) => assert.ok(satisfies(version, range, 'pep440'), `${version} satisfies ${range}`);
  /** @param {string} version @param {string} range */
  const no = (version, range) => assert.ok(!satisfies(version, range, 'pep440'), `${version} does not satisfy ${range}`);
  yes('3.12.3', '>=3.11');
  no('3.10.14', '>=3.11');
  yes('3.13.0', '>=3.11,<4');
  no('4.0.0', '>=3.11, <4');
  yes('3.12.9', '~=3.12');
  yes('3.13.0', '~=3.12');
  no('4.0.0', '~=3.12');
  yes('3.12.4', '~=3.12.1');
  no('3.13.0', '~=3.12.1');
  yes('3.12.7', '==3.12.*');
  no('3.13.0', '==3.12.*');
  no('3.13.1', '!=3.13.*');
});

test("each project's needs come from what it declares", () => {
  const registry = readRegistry();
  const requirements = collectRequirements(DEFAULT_ROOT, registry, registry.projects.map((project) => project.id));
  const byTool = new Map(requirements.map((requirement) => [requirement.tool, requirement]));
  assert.equal(byTool.get('node')?.needs.get('tools')?.range, '>=22.18', 'the root tooling, from tools/package.json');
  assert.ok(byTool.get('git')?.needs.has('tools'));
  for (const project of registry.projects) {
    const first = project.verify[0]?.split(' ')[0];
    const tool = { npm: 'npm', pnpm: 'pnpm', python: 'python' }[first ?? ''];
    if (tool) assert.ok(byTool.get(tool)?.needs.has(project.id), `${project.id} needs ${tool} for "${project.verify[0]}"`);
  }
  const docker = byTool.get('docker');
  if (docker) assert.equal(docker.optional, true, 'a Dockerfile asks for Docker only to build images');
  // xuanshu declares requires-python and its verify list calls python: both are kept.
  const xuanshu = registry.projects.find((project) => project.id === 'xuanshu');
  if (xuanshu?.verify.some((command) => command.startsWith('python '))) {
    assert.ok(byTool.get('python')?.needs.get('xuanshu')?.range, 'the requires-python range');
    assert.equal(byTool.get('python')?.callsPython, true, 'a verify command calls python');
  }
});

test('a packageManager with corepack\'s hash is read as its version', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'viper-doctor-'));
  try {
    fs.mkdirSync(path.join(root, 'app'));
    fs.writeFileSync(path.join(root, 'app/package.json'), JSON.stringify({ packageManager: 'pnpm@11.7.0+sha512.0123abcd' }));
    /** @type {import('../lib/registry.mjs').Registry} */
    const registry = { repository: 'o/r', shared: [], projects: [{ id: 'app', name: 'App', summary: 's', stack: 's', license: 'MIT', workflow: 'app.yml', paths: ['app/**'], dependabot: [], verify: ['pnpm check'] }] };
    const pnpm = collectRequirements(root, registry, ['app']).find((requirement) => requirement.tool === 'pnpm');
    assert.equal(pnpm?.needs.get('app')?.range, '^11.7.0');
    const [row] = diagnose(pnpm ? [pnpm] : [], (tool) => ({ tool, version: '11.8.1', command: tool }));
    assert.equal(row?.ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the report names what is missing or too old, and how to fix it', () => {
  const requirements = [
    { tool: 'node', optional: false, needs: new Map([['tools', { range: '>=22.18', dialect: 'npm', source: 'tools/package.json engines.node' }], ['app', { range: '>=24', dialect: 'npm', source: 'app/package.json engines.node' }]]) },
    { tool: 'uv', optional: false, needs: new Map([['py', { source: 'py/uv.lock' }]]) },
    { tool: 'docker', optional: true, needs: new Map([['app', { source: 'app/Dockerfile' }]]) },
    { tool: 'python', optional: false, callsPython: true, needs: new Map([['py', { range: '>=3.12', dialect: 'pep440', source: 'py/pyproject.toml requires-python' }]]) },
  ];
  const found = { node: '22.20.0', python: '3.12.1' };
  const rows = diagnose(/** @type {any} */ (requirements), (tool) => ({
    tool,
    version: found[/** @type {keyof typeof found} */ (tool)] ?? null,
    command: tool === 'python' ? 'python3' : found[/** @type {keyof typeof found} */ (tool)] ? tool : null,
  }));
  assert.deepEqual(
    rows.map(({ tool, ok }) => [tool, ok]),
    [
      ['node', false],
      ['uv', false],
      ['docker', true],
      ['python', false],
    ],
  );
  const report = formatReport(rows);
  assert.match(report, /^✗ {2}node {4}tools, app {2}>=22\.18 and >=24 {2}22\.20\.0$/m);
  assert.match(report, /^· {2}docker .* not installed \(optional\)$/m);
  assert.match(report, /node: app wants >=24 \(app\/package\.json engines\.node\)/);
  assert.match(report, /uv: not found: install uv/);
  assert.match(report, /python: verify commands call python, but only python3 is installed/);
});
