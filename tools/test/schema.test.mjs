import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { DEFAULT_ROOT, ECOSYSTEMS, REGISTRY_PATH, REGISTRY_SCHEMA } from '../lib/registry.mjs';
import { validate } from '../lib/schema.mjs';
import { TEMPLATE_SCHEMA } from '../lib/scaffold.mjs';

/** @param {object} schema @param {Record<string, object>} [others] files next to it, by name */
function withSchema(schema, others = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'viper-schema-'));
  for (const [name, content] of Object.entries({ 'main.json': schema, ...others })) {
    fs.writeFileSync(path.join(folder, name), JSON.stringify(content));
  }
  return { file: path.join(folder, 'main.json'), remove: () => fs.rmSync(folder, { recursive: true, force: true }) };
}

test('the keywords the repository schemas use', () => {
  const schema = withSchema(
    {
      type: 'object',
      required: ['name', 'tags'],
      additionalProperties: false,
      properties: {
        name: { type: 'string', minLength: 1, pattern: '^[a-z]+$' },
        tags: { type: 'array', minItems: 1, uniqueItems: true, items: { $ref: 'shared.json#/$defs/tag' } },
        count: { type: 'integer' },
      },
    },
    { 'shared.json': { $defs: { tag: { enum: ['a', 'b'] } } } },
  );
  try {
    assert.deepEqual(validate(schema.file, { name: 'ok', tags: ['a', 'b'], count: 2 }), []);
    assert.deepEqual(validate(schema.file, { name: 'Not OK', tags: ['a', 'a', 'c'], count: 1.5, extra: true }), [
      'name does not match ^[a-z]+$',
      'tags lists an item twice',
      'tags[2] must be one of "a", "b"',
      'count must be integer, not number',
      'the file has an unknown field extra',
    ]);
    assert.deepEqual(validate(schema.file, { name: '', tags: [] }), ['name must not be empty', 'name does not match ^[a-z]+$', 'tags must not be empty']);
    assert.deepEqual(validate(schema.file, []), ['the file must be object, not array']);
    assert.deepEqual(validate(schema.file, {}), ['the file has no name', 'the file has no tags']);
  } finally {
    schema.remove();
  }
});

test('the registry and every template manifest follow their schemas, which share the list of ecosystems', () => {
  const registry = JSON.parse(fs.readFileSync(path.join(DEFAULT_ROOT, REGISTRY_PATH), 'utf8'));
  assert.deepEqual(validate(path.join(DEFAULT_ROOT, REGISTRY_SCHEMA), registry), []);
  const templates = path.join(DEFAULT_ROOT, 'tools/templates');
  for (const name of fs.readdirSync(templates).filter((file) => file.endsWith('.template.json'))) {
    const manifest = JSON.parse(fs.readFileSync(path.join(templates, name), 'utf8'));
    assert.deepEqual(validate(path.join(DEFAULT_ROOT, TEMPLATE_SCHEMA), manifest), [], name);
    assert.deepEqual(validate(path.join(DEFAULT_ROOT, TEMPLATE_SCHEMA), { ...manifest, dependabot: ['not-an-ecosystem'] }), [
      `dependabot[0] must be one of ${[...ECOSYSTEMS].map((e) => JSON.stringify(e)).join(', ')}`,
    ]);
  }
});
