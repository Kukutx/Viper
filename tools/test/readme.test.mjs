import assert from 'node:assert/strict';
import { test } from 'node:test';
import { END, START, renderTable, withTable } from '../lib/readme.mjs';
import { readRegistry } from '../lib/registry.mjs';

const registry = readRegistry();

test('one row per project, in registry order, with its checks badge', () => {
  const rows = renderTable(registry).split('\n').slice(2);
  assert.equal(rows.length, registry.projects.length);
  registry.projects.forEach((project, index) => {
    assert.ok(rows[index].startsWith(`| [\`${project.id}/\`](${project.id}) | **${project.name}**`));
    assert.ok(rows[index].includes(`/actions/workflows/${project.workflow}/badge.svg`));
  });
});

test('only the text between the markers changes', () => {
  const readme = `# Title\n\n${START}\nold table\n${END}\n\nRest.\n`;
  const updated = withTable(readme, registry);
  assert.ok(updated.startsWith(`# Title\n\n${START}\n| Folder |`));
  assert.ok(updated.endsWith(`|\n${END}\n\nRest.\n`));
  assert.equal(withTable(updated, registry), updated);
  assert.equal(withTable('# No markers\n', registry), null);
});
