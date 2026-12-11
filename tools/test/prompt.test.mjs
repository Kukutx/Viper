import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { askForNewProject } from '../lib/prompt.mjs';
import { DEFAULT_ROOT } from '../lib/registry.mjs';
import { listTemplates } from '../lib/scaffold.mjs';

/**
 * Answers the questions with the given lines and returns the result and everything that was printed.
 * @param {Parameters<typeof askForNewProject>[1]} given @param {string[]} lines
 */
async function answer(given, lines) {
  const input = new PassThrough();
  const output = new PassThrough();
  let printed = '';
  output.on('data', (chunk) => {
    printed += chunk;
  });
  input.end(lines.map((line) => `${line}\n`).join(''));
  const result = await askForNewProject(DEFAULT_ROOT, given, { input, output });
  return { result, printed };
}

test('asks for everything the command line left out, re-asking after a wrong answer', async () => {
  const templates = listTemplates(DEFAULT_ROOT);
  const python = templates.indexOf('mcp-server-python') + 1;
  const { result, printed } = await answer({}, ['Bad Name', 'devmate', 'weather-mcp', '99', String(python), '', 'a | b', 'Forecasts.', 'y', '']);
  assert.deepEqual(result, {
    id: 'weather-mcp',
    template: 'mcp-server-python',
    name: 'Weather Mcp',
    description: 'Forecasts.',
    marketplace: true,
  });
  assert.match(printed, /lower-case letters, digits and single hyphens/);
  assert.match(printed, /devmate is taken/);
  assert.match(printed, new RegExp(`Choose 1 to ${templates.length}`));
  assert.match(printed, /one line without \|/);
});

test('asks only for what is missing, and nothing is made when the answer at the end is no', async () => {
  const { result, printed } = await answer({ id: 'weather-mcp', template: 'mcp-server', description: 'Forecasts.', marketplace: false }, [
    'Weather',
    'n',
  ]);
  assert.equal(result, null);
  assert.doesNotMatch(printed, /Folder name|Templates:|description \[|marketplace of this/);
});

test('stops when the input ends before the questions do', async () => {
  await assert.rejects(answer({}, []), /standard input ended/);
});
