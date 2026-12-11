// A small JSON Schema validator for the repository's own schemas (tools/projects.schema.json,
// tools/templates/template.schema.json), so the schema an editor uses for completion is also the one the tools
// enforce. It knows the keywords those schemas use: type, required, properties, additionalProperties: false,
// items, minItems, uniqueItems, minLength, pattern, enum and $ref (to a JSON pointer in the same or a relative file).
import fs from 'node:fs';
import path from 'node:path';

/**
 * @typedef {{ [keyword: string]: any }} Schema
 * @typedef {{ file: string, schema: Schema }} Located
 */

/** @param {string} file @returns {Schema} */
export function readSchema(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Every way value breaks the schema in file, as "where: what" lines; empty when it is valid.
 * @param {string} file absolute path of the schema
 * @param {unknown} value
 * @returns {string[]}
 */
export function validate(file, value) {
  /** @type {string[]} */
  const problems = [];
  /** @type {Map<string, Schema>} */
  const cache = new Map();
  /** @param {string} name */
  const load = (name) => {
    let schema = cache.get(name);
    if (!schema) cache.set(name, (schema = readSchema(name)));
    return schema;
  };
  walk({ file, schema: load(file) }, value, '', problems, load);
  return problems;
}

/** @param {Located} at @param {(file: string) => Schema} load @returns {Located} */
function resolve(at, load) {
  const ref = at.schema.$ref;
  if (typeof ref !== 'string') return at;
  const [target = '', pointer = ''] = ref.split('#');
  const file = target ? path.resolve(path.dirname(at.file), target) : at.file;
  /** @type {any} */
  let schema = load(file);
  for (const part of pointer.split('/').filter(Boolean)) {
    schema = schema?.[part.replaceAll('~1', '/').replaceAll('~0', '~')];
  }
  if (!schema || typeof schema !== 'object') throw new Error(`${at.file}: $ref ${ref} points at nothing`);
  return resolve({ file, schema }, load);
}

/** @param {unknown} value */
function typeOf(value) {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

/**
 * @param {Located} located @param {unknown} value @param {string} where @param {string[]} problems
 * @param {(file: string) => Schema} load
 */
function walk(located, value, where, problems, load) {
  const at = resolve(located, load);
  const { schema } = at;
  const here = where || 'the file';
  /** @param {string} message */
  const report = (message) => problems.push(`${here} ${message}`);

  if (schema.type !== undefined) {
    const types = [schema.type].flat();
    const actual = typeOf(value);
    if (!types.includes(actual) && !(actual === 'integer' && types.includes('number'))) {
      report(`must be ${types.join(' or ')}, not ${actual}`);
      return;
    }
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((option) => option === value)) {
    report(`must be one of ${schema.enum.map((option) => JSON.stringify(option)).join(', ')}`);
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      report(schema.minLength === 1 ? 'must not be empty' : `must be at least ${schema.minLength} characters`);
    }
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern, 'u').test(value)) {
      report(`does not match ${schema.pattern}`);
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      report(schema.minItems === 1 ? 'must not be empty' : `must have at least ${schema.minItems} items`);
    }
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) {
      report('lists an item twice');
    }
    if (schema.items) {
      value.forEach((item, index) => walk({ file: at.file, schema: schema.items }, item, `${where}[${index}]`, problems, load));
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const object = /** @type {Record<string, unknown>} */ (value);
    const properties = schema.properties ?? {};
    for (const name of schema.required ?? []) {
      if (object[name] === undefined) report(`has no ${name}`);
    }
    for (const [name, item] of Object.entries(object)) {
      const child = where ? `${where}.${name}` : name;
      if (properties[name]) walk({ file: at.file, schema: properties[name] }, item, child, problems, load);
      else if (schema.additionalProperties === false) report(`has an unknown field ${name}`);
    }
  }
}
