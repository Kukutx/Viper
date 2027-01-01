import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import YAML from 'yaml';
import { changedProjects } from '../lib/changed.mjs';
import { runChecks } from '../lib/check.mjs';
import { DEFAULT_ROOT, readRegistry } from '../lib/registry.mjs';
import { actionPins, listTemplates, scaffold } from '../lib/scaffold.mjs';
import { copyRepository } from './helpers.mjs';

/** @param {string} root @param {string} file */
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');

test('the templates are listed', () => {
  assert.ok(listTemplates(DEFAULT_ROOT).includes('mcp-server'));
});

test('a new project is wired into everything the repository checks', () => {
  const { root, remove } = copyRepository();
  try {
    const { created, changed } = scaffold(root, {
      id: 'weather-mcp',
      template: 'mcp-server',
      description: 'Forecasts for any city over MCP.',
      marketplace: true,
    });
    assert.ok(created.includes('.github/workflows/weather-mcp.yml'));
    assert.ok(created.includes('weather-mcp/src/server.ts'));
    assert.ok(!created.some((file) => file.includes('node_modules') || file.startsWith('weather-mcp/dist/')));
    for (const file of ['tools/projects.json', 'README.md', '.github/workflows/viper.yml', '.github/dependabot.yml']) {
      assert.ok(changed.includes(file), `${file} is updated`);
    }

    assert.deepEqual(runChecks(root).problems, []);

    const registry = readRegistry(root);
    const project = registry.projects.at(-1);
    assert.ok(project);
    assert.equal(project.name, 'Weather Mcp');
    assert.equal(project.summary, 'Forecasts for any city over MCP.');
    assert.deepEqual(project.verify, ['npm ci', 'npm run check', 'npm test', 'npm run build', 'npm run smoke']);
    assert.ok(read(root, 'README.md').includes('cd weather-mcp   && npm ci && npm run check'));
    assert.deepEqual(changedProjects(registry, ['weather-mcp/src/server.ts']).get('weather-mcp'), true);
    assert.deepEqual(changedProjects(registry, ['xuanshu/app.py']).get('weather-mcp'), false);

    const pkg = JSON.parse(read(root, 'weather-mcp/package.json'));
    assert.equal(pkg.name, 'weather-mcp');
    assert.equal(pkg.description, 'Forecasts for any city over MCP.');
    assert.ok(!read(root, 'weather-mcp/README.md').includes('mcp-server-template'));
    assert.ok(read(root, 'weather-mcp/LICENSE').includes(`Copyright (c) ${new Date().getFullYear()}`));
    assert.equal(JSON.parse(read(root, 'weather-mcp/package-lock.json')).name, 'weather-mcp');

    const marketplace = JSON.parse(read(root, '.claude-plugin/marketplace.json')).plugins.map((/** @type {{ name: string }} */ plugin) => plugin.name);
    assert.ok(marketplace.indexOf('weather-mcp') < marketplace.findIndex((/** @type {string} */ name) => name.startsWith('superskills-')));

    const pins = actionPins(root);
    const workflow = read(root, '.github/workflows/weather-mcp.yml');
    for (const [action, pin] of pins) {
      if (workflow.includes(`uses: ${action}@`)) assert.ok(workflow.includes(`uses: ${action}@${pin}`), action);
    }
    const jobs = YAML.parse(read(root, '.github/workflows/viper.yml')).jobs;
    assert.equal(jobs['weather-mcp'].uses, './.github/workflows/weather-mcp.yml');
    assert.ok(jobs['validation-gate'].needs.includes('weather-mcp'));
  } finally {
    remove();
  }
});

test('the Python template renames its package folder and module after the project', () => {
  const { root, remove } = copyRepository();
  try {
    const { created } = scaffold(root, { id: 'notes-mcp', template: 'mcp-server-python' });
    assert.ok(created.includes('notes-mcp/src/notes_mcp/server.py'));
    assert.ok(!created.some((file) => file.includes('mcp_server_python_template') || file.includes('.venv')));
    const pyproject = read(root, 'notes-mcp/pyproject.toml');
    assert.match(pyproject, /^name = "notes-mcp"$/m);
    assert.match(pyproject, /^notes-mcp = "notes_mcp.__main__:main"$/m);
    assert.match(read(root, 'notes-mcp/uv.lock'), /^name = "notes-mcp"$/m);
    assert.ok(read(root, 'notes-mcp/src/notes_mcp/__main__.py').includes('from notes_mcp.server import create_server'));
    assert.deepEqual(readRegistry(root).projects.at(-1)?.dependabot, ['uv']);
    assert.deepEqual(runChecks(root).problems, []);
  } finally {
    remove();
  }
});

test('names that are taken or malformed are refused before anything is written', () => {
  const { root, remove } = copyRepository();
  try {
    const before = read(root, 'tools/projects.json');
    assert.throws(() => scaffold(root, { id: 'xuanshu', template: 'mcp-server' }), /taken/);
    assert.throws(() => scaffold(root, { id: 'tools', template: 'mcp-server' }), /taken/);
    assert.throws(() => scaffold(root, { id: 'Bad_Name', template: 'mcp-server' }), /lower-case/);
    assert.throws(() => scaffold(root, { id: 'fine', template: 'nope' }), /no template nope/);
    assert.throws(() => scaffold(root, { id: 'fine', template: 'mcp-server', description: 'a | b' }), /one line/);
    assert.equal(read(root, 'tools/projects.json'), before);
    assert.ok(!fs.existsSync(path.join(root, 'fine')));
  } finally {
    remove();
  }
});

test('a workflow or issue form left under the new name is not overwritten', () => {
  const { root, remove } = copyRepository();
  try {
    const left = '.github/workflows/weather-mcp.yml';
    fs.writeFileSync(path.join(root, left), 'mine\n');
    assert.throws(() => scaffold(root, { id: 'weather-mcp', template: 'mcp-server' }), /not overwritten: \.github\/workflows\/weather-mcp\.yml/);
    assert.equal(read(root, left), 'mine\n');
    assert.ok(!fs.existsSync(path.join(root, 'weather-mcp')));
  } finally {
    remove();
  }
});
