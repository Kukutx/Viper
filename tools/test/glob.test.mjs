import assert from 'node:assert/strict';
import { test } from 'node:test';
import { globToRegExp, matchesAny, validatePattern } from '../lib/glob.mjs';

test('* stays within one folder and ** crosses folders', () => {
  assert.ok(matchesAny(['devmate/**'], 'devmate/a/b/c.js'));
  assert.ok(!matchesAny(['devmate/**'], 'devmate2/a.js'));
  assert.ok(matchesAny(['*.md'], 'README.md'));
  assert.ok(!matchesAny(['*.md'], 'docs/README.md'));
  assert.ok(matchesAny(['**/*.md'], 'README.md'));
  assert.ok(matchesAny(['**/*.md'], 'a/b/README.md'));
  assert.ok(matchesAny(['.github/workflows/superskills*.yml'], '.github/workflows/superskills-release.yml'));
  assert.ok(!matchesAny(['.github/workflows/superskills*.yml'], '.github/workflows/xuanshu.yml'));
});

test('dots and other regular expression characters are literal', () => {
  assert.ok(matchesAny(['manifest.json'], 'manifest.json'));
  assert.ok(!matchesAny(['manifest.json'], 'manifestXjson'));
  assert.ok(globToRegExp('a(b)').test('a(b)'));
});

test('character classes and negation follow GitHub', () => {
  assert.ok(matchesAny(['v[0-9].txt'], 'v1.txt'));
  assert.ok(!matchesAny(['v[0-9].txt'], 'va.txt'));
  assert.ok(!matchesAny(['docs/**', '!docs/**/*.png'], 'docs/a/b.png'));
  assert.ok(matchesAny(['docs/**', '!docs/**/*.png', 'docs/keep.png'], 'docs/keep.png'));
});

test('patterns GitHub would read differently are rejected', () => {
  assert.match(validatePattern('file?.txt') ?? '', /\?/);
  assert.match(validatePattern('/abs/**') ?? '', /relative/);
  assert.match(validatePattern('a\\b') ?? '', /separator/);
  assert.match(validatePattern('a[b') ?? '', /unclosed/);
  assert.equal(validatePattern('devmate/**'), null);
});
