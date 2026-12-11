import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedProjects, parseFileList } from '../lib/changed.mjs';
import { readRegistry } from '../lib/registry.mjs';

const registry = readRegistry();
/** @param {string[]} files */
const touched = (...files) => [...changedProjects(registry, files)].filter(([, changed]) => changed).map(([id]) => id);

test('a file inside a project runs only that project', () => {
  assert.deepEqual(touched('xuanshu/app/main.py'), ['xuanshu']);
  assert.deepEqual(touched('devmate/package.json', 'tradepilot212/src/a.ts'), ['devmate', 'tradepilot212']);
});

test('shared files run every project that reads them', () => {
  assert.deepEqual(touched('.claude-plugin/marketplace.json'), ['tradepilot212', 'superskills']);
  assert.deepEqual(touched('.agents/plugins/marketplace.json'), ['superskills']);
  assert.deepEqual(touched('manifest.json'), ['devmate']);
  assert.deepEqual(touched('tools/obsidian-manifest.mjs'), ['devmate']);
  assert.deepEqual(touched('.github/workflows/superskills-release.yml'), ['superskills']);
});

test('a change to viper.yml runs every project', () => {
  assert.deepEqual(touched('.github/workflows/viper.yml'), registry.projects.map((project) => project.id));
});

test('root files that no project reads run no project', () => {
  assert.deepEqual(touched('README.md', 'tools/projects.json', '.github/dependabot.yml', '.github/workflows/devmate-release.yml'), []);
});

// The routing viper.yml used before tools/projects.json, kept here to show that moving to the registry changed nothing.
test('the registry routes exactly as the former regular expressions did', () => {
  const former = {
    devmate: /^(devmate\/|manifest\.json$|versions\.json$|tools\/obsidian-manifest\.mjs$|\.github\/workflows\/(devmate|viper)\.yml$)/,
    tradepilot212: /^(tradepilot212\/|\.claude-plugin\/|\.github\/workflows\/(tradepilot212|viper)\.yml$)/,
    xuanshu: /^(xuanshu\/|\.github\/workflows\/(xuanshu|viper)\.yml$)/,
    superskills: /^(superskills\/|\.claude-plugin\/|\.agents\/|\.github\/workflows\/(superskills[^/]*|viper)\.yml$)/,
  };
  const files = [
    'devmate/a.js', 'devmate/x/y/z.md', 'manifest.json', 'versions.json', 'tools/obsidian-manifest.mjs', 'tools/viper.mjs',
    '.github/workflows/devmate.yml', '.github/workflows/devmate-release.yml', '.github/workflows/devmate-audit.yml',
    'tradepilot212/package.json', '.claude-plugin/marketplace.json', '.github/workflows/tradepilot212.yml',
    'xuanshu/app/x.py', '.github/workflows/xuanshu.yml', 'superskills/plugins/a/plugin.json', '.agents/plugins/marketplace.json',
    '.github/workflows/superskills.yml', '.github/workflows/superskills-freshness.yml', '.github/workflows/viper.yml',
    'README.md', 'AGENTS.md', '.github/dependabot.yml', 'devmate2/a', 'xuanshu-v.0.1.0.zip',
  ];
  for (const file of files) {
    for (const [id, pattern] of Object.entries(former)) {
      assert.equal(changedProjects(registry, [file]).get(id), pattern.test(file), `${id} for ${file}`);
    }
  }
});

test('file lists accept blank lines and CRLF', () => {
  assert.deepEqual(parseFileList('a\r\n\r\n b \nc'), ['a', 'b', 'c']);
});
