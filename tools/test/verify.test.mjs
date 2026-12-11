import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readRegistry } from '../lib/registry.mjs';
import { changedFiles, runVerify, selectProjects, summarize } from '../lib/verify.mjs';

const registry = readRegistry();
/** @param {{ id: string }[]} projects */
const ids = (projects) => projects.map((project) => project.id);

test('projects are chosen by name, all at once, or by the files a branch changed', () => {
  const never = () => assert.fail('the changed files are not needed');
  assert.deepEqual(ids(selectProjects(registry, { ids: ['xuanshu'], all: false, files: never })), ['xuanshu']);
  assert.deepEqual(ids(selectProjects(registry, { ids: [], all: true, files: never })), ids(registry.projects));
  assert.deepEqual(ids(selectProjects(registry, { ids: [], all: false, files: () => ['tradepilot212/src/a.ts', 'docs.md'] })), [
    'tradepilot212',
  ]);
  assert.deepEqual(ids(selectProjects(registry, { ids: [], all: false, files: () => ['.github/workflows/viper.yml'] })), ids(registry.projects));
  assert.throws(() => selectProjects(registry, { ids: ['nope'], all: false, files: never }), /Not a registered project: nope/);
});

test('each project runs in its folder and stops at its first failing command', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'viper-verify-'));
  try {
    for (const id of ['good', 'bad']) fs.mkdirSync(path.join(root, id));
    const node = JSON.stringify(process.execPath);
    const projects = [
      { id: 'good', verify: [`${node} -e "require('fs').writeFileSync('ran', process.cwd())"`] },
      { id: 'bad', verify: [`${node} -e "process.exit(3)"`, `${node} -e "require('fs').writeFileSync('ran', '')"`] },
    ];
    const outcomes = runVerify(root, /** @type {any} */ (projects), { log: () => {} });
    assert.equal(fs.readFileSync(path.join(root, 'good', 'ran'), 'utf8'), path.join(root, 'good'));
    assert.equal(fs.existsSync(path.join(root, 'bad', 'ran')), false);
    assert.deepEqual(
      outcomes.map(({ id, ok, failed }) => ({ id, ok, failed })),
      [
        { id: 'good', ok: true, failed: undefined },
        { id: 'bad', ok: false, failed: projects[1]?.verify[0] },
      ],
    );
    assert.match(summarize(outcomes), /✓ good {2}passed in [\d.]+s\n✗ bad {3}failed at: /);

    /** @type {string[]} */
    const lines = [];
    runVerify(root, /** @type {any} */ (projects), { dryRun: true, log: (line) => lines.push(line) });
    assert.equal(lines.length, 3);
    assert.equal(fs.readdirSync(path.join(root, 'bad')).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('changed files include commits since the merge base, uncommitted edits and new files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'viper-git-'));
  /** @param {string[]} args */
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'user.name', 'Test');
    git('config', 'commit.gpgsign', 'false');
    fs.writeFileSync(path.join(root, 'base.txt'), 'base\n');
    fs.mkdirSync(path.join(root, 'superskills'));
    fs.writeFileSync(path.join(root, 'superskills', 'moved.py'), 'a module long enough for Git to see the move\n'.repeat(5));
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('switch', '-q', '-c', 'work');
    fs.mkdirSync(path.join(root, 'xuanshu'));
    fs.writeFileSync(path.join(root, 'xuanshu', 'committed.py'), '\n');
    git('mv', 'superskills/moved.py', 'xuanshu/moved.py');
    git('add', '.');
    git('commit', '-q', '-m', 'work');
    fs.writeFileSync(path.join(root, 'base.txt'), 'edited\n');
    fs.writeFileSync(path.join(root, 'new.txt'), 'new\n');
    fs.writeFileSync(path.join(root, 'xuanshu', '玄枢.md'), '# 玄枢\n');
    // Both sides of a move, and a name Git would otherwise quote.
    assert.deepEqual(changedFiles(root, 'main'), ['base.txt', 'new.txt', 'superskills/moved.py', 'xuanshu/committed.py', 'xuanshu/moved.py', 'xuanshu/玄枢.md']);
    assert.throws(() => changedFiles(root, 'origin/nowhere'), /Git cannot find origin\/nowhere/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
