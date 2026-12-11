import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECTIONS, renderCommands, renderTable, withGenerated } from '../lib/readme.mjs';
import { readRegistry } from '../lib/registry.mjs';

const registry = readRegistry();
const [table, commands] = SECTIONS;

test('one row per project, in registry order, with its checks badge', () => {
  const rows = renderTable(registry).split('\n').slice(2);
  assert.equal(rows.length, registry.projects.length);
  registry.projects.forEach((project, index) => {
    assert.ok(rows[index]?.startsWith(`| [\`${project.id}/\`](${project.id}) | **${project.name}**`));
    assert.ok(rows[index]?.includes(`/actions/workflows/${project.workflow}/badge.svg`));
  });
});

test('one aligned command line per project, from its verify list', () => {
  const lines = renderCommands(registry).split('\n');
  assert.equal(lines[0], '```text');
  assert.equal(lines.at(-1), '```');
  const body = lines.slice(1, -1);
  assert.equal(body.length, registry.projects.length);
  const column = body[0]?.indexOf(' && ') ?? 0;
  registry.projects.forEach((project, index) => {
    assert.equal(body[index], `cd ${project.id.padEnd(column - 3)} && ${project.verify.join(' && ')}`);
  });
});

test('only the text between the markers changes, and missing markers are named', () => {
  assert.ok(table && commands);
  const readme = `# Title\n\n${table.start}\nold table\n${table.end}\n\nMiddle.\n\n${commands.start}\nold\n${commands.end}\nRest.\n`;
  const first = withGenerated(readme, registry);
  assert.deepEqual(first.missing, []);
  assert.deepEqual(first.changed, ['project table', 'project commands']);
  assert.ok(first.text.startsWith(`# Title\n\n${table.start}\n| Folder |`));
  assert.ok(first.text.includes(`|\n${table.end}\n\nMiddle.\n\n${commands.start}\n\`\`\`text\ncd `));
  assert.ok(first.text.endsWith(`\`\`\`\n${commands.end}\nRest.\n`));
  const again = withGenerated(first.text, registry);
  assert.equal(again.text, first.text);
  assert.deepEqual(again.changed, []);
  assert.deepEqual(withGenerated('# No markers\n', registry).missing, ['project table', 'project commands']);
});
