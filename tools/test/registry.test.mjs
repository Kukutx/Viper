import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRegistry, validateRegistry } from '../lib/registry.mjs';

/** A copy of the registry that the tests may break; typed loosely, since breaking it is the point. @returns {any} */
const valid = () => structuredClone(readRegistry());

test('the registry of this repository is valid', () => {
  assert.deepEqual(validateRegistry(valid()), []);
});

test('mistakes are named', () => {
  const registry = valid();
  registry.projects[1].id = registry.projects[0].id;
  registry.projects[0].paths = ['elsewhere/**'];
  registry.projects[0].dependabot = ['npm', 'npm', 'leftpad'];
  registry.projects[0].extra = true;
  registry.projects[1].verify = [];
  registry.projects[2].verify = ['npm test\nrm -rf /'];
  registry.projects.push({ ...registry.projects[2], id: 'tools', workflow: registry.projects[2].workflow, summary: 'a | b' });
  const problems = validateRegistry(registry).join('\n');
  assert.match(problems, /repeats the id/);
  assert.match(problems, /paths must include "devmate\/\*\*"/);
  assert.match(problems, /ecosystem "leftpad" is not known/);
  assert.match(problems, /lists an ecosystem twice/);
  assert.match(problems, /unknown field extra/);
  assert.match(problems, /reserved/);
  assert.match(problems, /shares the workflow/);
  assert.match(problems, /one table cell/);
  assert.match(problems, /verify must be a non-empty list of commands/);
  assert.match(problems, /verify commands must be one-line/);
});
