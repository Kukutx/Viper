import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { markdownAnchors, runChecks } from '../lib/check.mjs';
import { DEFAULT_ROOT } from '../lib/registry.mjs';
import { copyRepository, edit } from './helpers.mjs';

/** @param {string} root */
const messages = (root) => runChecks(root).problems.map(({ file, message }) => `${file}: ${message}`).join('\n');

test('this repository passes its own checks', () => {
  assert.equal(messages(DEFAULT_ROOT), '');
});

/** @type {ReturnType<typeof copyRepository>} */
let scratch;
before(() => {
  scratch = copyRepository();
});
after(() => scratch.remove());

test('the scratch copy passes too, so each test below fails for its own change only', () => {
  assert.equal(messages(scratch.root), '');
});

test('each kind of drift is reported against the file to change', () => {
  const { root } = scratch;
  edit(root, '.github/workflows/viper.yml', (text) => text.replace(/\n {2}xuanshu:\n(?: {4}.*\n)+/, '\n'));
  edit(root, '.github/workflows/tradepilot212.yml', (text) => text.replace("'.claude-plugin/**', ", ''));
  edit(root, '.github/dependabot.yml', (text) => text.replace('package-ecosystem: pip', 'package-ecosystem: uv'));
  edit(root, '.github/workflows/xuanshu.yml', (text) => text.replace(/actions\/checkout@[0-9a-f]{40}/, 'actions/checkout@v7'));
  edit(root, 'AGENTS.md', (text) => `${text}\nSee [the guide](docs/missing.md).  \n`);
  edit(root, '.github/zizmor.yml', (text) => `${text}# trailing   \n`);
  edit(root, 'README.md', (text) => text.replace('**DevMate**', '**DevMate 2**'));
  fs.mkdirSync(path.join(root, 'newthing'));

  const found = messages(root);
  for (const expected of [
    '.github/workflows/viper.yml: has no job xuanshu',
    '.github/workflows/tradepilot212.yml: on.push.paths must be exactly the paths in tools/projects.json',
    '.github/dependabot.yml: has no pip update for /xuanshu',
    '.github/workflows/xuanshu.yml: job python: pin actions/checkout@v7 to a full commit SHA',
    'AGENTS.md: links to docs/missing.md, which does not exist',
    '.github/zizmor.yml: line',
    'README.md: the project table is out of date',
    'tools/projects.json: the folder newthing/ is not a registered project',
  ]) {
    assert.ok(found.includes(expected), `expected "${expected}" in:\n${found}`);
  }
});

test('Dependabot updates in a project sub-folder are tied to the registry and to a manifest', () => {
  const copy = copyRepository();
  try {
    edit(copy.root, 'tools/projects.json', (text) => text.replace(/("id": "superskills"[\s\S]*?"dependabot": )\[[^\]]*\]/, '$1[]'));
    edit(copy.root, '.github/dependabot.yml', (text) => text.replace('directory: /tradepilot212\n', 'directory: /tradepilot212/mcp\n'));
    const found = messages(copy.root);
    for (const expected of [
      'tools/projects.json: .github/dependabot.yml updates pip in /superskills/tools; add "pip" to the dependabot list of superskills',
      '.github/dependabot.yml: has no npm update for /tradepilot212',
    ]) {
      assert.ok(found.includes(expected), `expected "${expected}" in:\n${found}`);
    }
  } finally {
    copy.remove();
  }
});

test('templates are checked against their schema, their files and the templates README', () => {
  const copy = copyRepository();
  try {
    edit(copy.root, 'tools/templates/mcp-server.template.json', (text) =>
      text.replace('"stack": "TypeScript, Node.js"', '"stack": ""').replace('"verify": [', '"colour": "green",\n  "verify": ['));
    edit(copy.root, 'tools/templates/mcp-app.template.json', (text) => text.replace(/"name": "[^"]+"/, '"name": "No Such Name"'));
    edit(copy.root, 'tools/templates/README.md', (text) => text.replace('[`mcp-server-python`](mcp-server-python/README.md)', '`mcp-server-python`'));
    fs.mkdirSync(path.join(copy.root, 'tools/templates/stray'));
    fs.writeFileSync(path.join(copy.root, 'tools/templates/stray/README.md'), '# Stray\n');
    const found = messages(copy.root);
    for (const expected of [
      'tools/templates/mcp-server.template.json: stack must not be empty',
      'tools/templates/mcp-server.template.json: the file has an unknown field colour',
      'tools/templates/mcp-app.template.json: placeholders.name "No Such Name" occurs nowhere in tools/templates/mcp-app/',
      'tools/templates/README.md: does not list the mcp-server-python template',
      'tools/templates/stray: has no stray.template.json, so new cannot use it',
    ]) {
      assert.ok(found.includes(expected), `expected "${expected}" in:\n${found}`);
    }
  } finally {
    copy.remove();
  }
});

test('heading anchors follow GitHub: lower case, punctuation dropped, spaces as hyphens, repeats numbered', () => {
  const anchors = markdownAnchors([
    '# Bringing in an existing repository',
    "## What's new? (2026)",
    '## **DevMate**: `devmate update` and [links](x.md)',
    '### 玄枢 XuanShu',
    '## C++ & Rust',
    '## snake_case and _emphasis_',
    '## Notes',
    '## Notes',
    '```md',
    '# Not a heading',
    '```',
    '<a id="Custom-Anchor"></a>',
  ].join('\n'));
  assert.deepEqual([...anchors], [
    'bringing-in-an-existing-repository',
    'whats-new-2026',
    'devmate-devmate-update-and-links',
    '玄枢-xuanshu',
    'c--rust',
    'snake_case-and-emphasis',
    'notes',
    'notes-1',
    'custom-anchor',
  ]);
});

test('a link to a heading that does not exist is reported', () => {
  const copy = copyRepository();
  try {
    edit(copy.root, 'README.md', (text) => text.replace('CONTRIBUTING.md#bringing-in-an-existing-repository', 'CONTRIBUTING.md#bringing-in-a-repository'));
    edit(copy.root, 'CONTRIBUTING.md', (text) => `${text}\nSee [the rules](#no-such-section) and [the start](#contributing-to-viper).\n`);
    const found = messages(copy.root);
    for (const expected of [
      'README.md: links to CONTRIBUTING.md#bringing-in-a-repository, but CONTRIBUTING.md has no heading or anchor #bringing-in-a-repository',
      'CONTRIBUTING.md: links to #no-such-section, but CONTRIBUTING.md has no heading or anchor #no-such-section',
    ]) {
      assert.ok(found.includes(expected), `expected "${expected}" in:\n${found}`);
    }
    assert.ok(!found.includes('#contributing-to-viper'), found);
  } finally {
    copy.remove();
  }
});

test('--fix rewrites the generated README table and nothing else', () => {
  const copy = copyRepository();
  try {
    edit(copy.root, 'README.md', (text) => text.replace('**DevMate**', '**DevMate 2**'));
    const { problems, fixed } = runChecks(copy.root, { fix: true });
    assert.deepEqual(problems, []);
    assert.deepEqual(fixed, ['README.md: regenerated the project table']);
    assert.ok(fs.readFileSync(path.join(copy.root, 'README.md'), 'utf8').includes('**DevMate**'));
  } finally {
    copy.remove();
  }
});
