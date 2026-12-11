import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DEFAULT_ROOT } from '../lib/registry.mjs';

const viper = path.join(DEFAULT_ROOT, 'tools/viper.mjs');
/** @param {string[]} args */
const run = (args) => execFileSync(process.execPath, [viper, ...args], { encoding: 'utf8' });

test('tools/README.md documents every command the help lists, and no other', () => {
  const help = run(['help']);
  const commands = [...help.matchAll(/^ {2}([a-z]+)\b/gm)].map((match) => match[1]);
  const readme = fs.readFileSync(path.join(DEFAULT_ROOT, 'tools/README.md'), 'utf8');
  const table = readme.slice(readme.indexOf('## Commands'), readme.indexOf('\n## ', readme.indexOf('## Commands') + 1));
  const documented = [...table.matchAll(/^\| `([a-z]+)\b/gm)].map((match) => match[1]);
  assert.ok(commands.length > 5, help);
  assert.deepEqual([...documented].sort(), [...commands].sort());
});

test('an unknown command fails with the help', () => {
  assert.throws(() => execFileSync(process.execPath, [viper, 'no-such-command'], { encoding: 'utf8', stdio: 'pipe' }), (error) => {
    const failure = /** @type {{ status: number, stderr: string }} */ (error);
    return failure.status === 1 && failure.stderr.includes('Unknown command no-such-command') && failure.stderr.includes('Commands');
  });
});

test('list --json prints the registry', () => {
  const projects = JSON.parse(run(['list', '--json']));
  assert.ok(projects.length > 0 && projects.every((/** @type {{ id: string }} */ project) => typeof project.id === 'string'));
});
