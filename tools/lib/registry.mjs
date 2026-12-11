// tools/projects.json is the one list of the projects in this repository. The README table is generated from it,
// pull requests are routed to project workflows with it, and `node tools/viper.mjs check` fails wherever the
// workflows, Dependabot or the issue templates disagree with it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePattern } from './glob.mjs';
import { readSchema } from './schema.mjs';

export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REGISTRY_PATH = 'tools/projects.json';
export const REGISTRY_SCHEMA = 'tools/projects.schema.json';

/** Folders at the top of the repository that are not projects. */
export const ROOT_FOLDERS = new Set(['tools']);

/** The fields of a project, as tools/projects.schema.json defines them (it is the source of both lists below). */
const PROJECT_SCHEMA = readSchema(path.join(DEFAULT_ROOT, REGISTRY_SCHEMA)).properties.projects.items;
const FIELDS = Object.keys(PROJECT_SCHEMA.properties);
/** @type {string[]} */
const REQUIRED = PROJECT_SCHEMA.required;

/** Dependabot ecosystems the registry accepts, by their `package-ecosystem` name. @type {Set<string>} */
export const ECOSYSTEMS = new Set(PROJECT_SCHEMA.properties.dependabot.items.enum);

const ID = new RegExp(PROJECT_SCHEMA.properties.id.pattern);

/**
 * @typedef {object} Project
 * @property {string} id         folder name, also the job id in viper.yml and the prefix of its issue templates
 * @property {string} name       display name
 * @property {string} summary    one sentence for the README table, Markdown allowed
 * @property {string} stack      languages and platforms, for the README table
 * @property {string} license    SPDX identifier of the folder's LICENSE
 * @property {string} workflow   file name of its checks in .github/workflows
 * @property {string[]} paths    the `on.push.paths` of that workflow; the same patterns route pull requests to it
 * @property {string[]} dependabot package ecosystems Dependabot keeps up to date in the folder
 * @property {string[]} verify   shell commands, run in the folder one after another, that check the project locally;
 *   the README's "Working on a project" block and `node tools/viper.mjs verify` use them
 * @property {string} [tagPrefix] what comes before the version in its release tags (default `<id>/v`; empty for
 *   bare X.Y.Z tags)
 *
 * @typedef {object} Registry
 * @property {string} repository owner/name on GitHub
 * @property {string[]} shared   paths whose change runs every project
 * @property {Project[]} projects
 */

/** @param {string} root */
export function readRegistry(root = DEFAULT_ROOT) {
  const file = path.join(root, REGISTRY_PATH);
  /** @type {Registry} */
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'));
  const problems = validateRegistry(registry);
  if (problems.length) {
    throw new Error(`${REGISTRY_PATH} is not valid:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  return registry;
}

/** @param {any} registry @returns {string[]} */
export function validateRegistry(registry) {
  /** @type {string[]} */
  const problems = [];
  if (!registry || typeof registry !== 'object') return ['the registry must be a JSON object'];
  if (typeof registry.repository !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(registry.repository)) {
    problems.push('repository must be "owner/name"');
  }
  if (!Array.isArray(registry.shared)) problems.push('shared must be a list of path patterns');
  for (const pattern of registry.shared ?? []) {
    const problem = validatePattern(String(pattern));
    if (problem) problems.push(`shared pattern "${pattern}" ${problem}`);
  }
  if (!Array.isArray(registry.projects) || registry.projects.length === 0) {
    problems.push('projects must be a non-empty list');
    return problems;
  }
  const seen = new Set();
  const workflows = new Set();
  for (const [index, project] of registry.projects.entries()) {
    const where = `projects[${index}]${project?.id ? ` (${project.id})` : ''}`;
    for (const field of REQUIRED) {
      if (project?.[field] === undefined) problems.push(`${where} has no ${field}`);
    }
    for (const field of Object.keys(project ?? {})) {
      if (!FIELDS.includes(field)) problems.push(`${where} has an unknown field ${field}`);
    }
    if (typeof project?.id !== 'string' || !ID.test(project.id)) {
      problems.push(`${where} id must be lower-case letters, digits and single hyphens`);
    } else if (ROOT_FOLDERS.has(project.id)) {
      problems.push(`${where} id ${project.id} is reserved for the repository's own tooling`);
    } else if (seen.has(project.id)) {
      problems.push(`${where} repeats the id ${project.id}`);
    }
    seen.add(project?.id);
    for (const field of ['name', 'summary', 'stack', 'license']) {
      if (project?.[field] !== undefined && (typeof project[field] !== 'string' || !project[field].trim())) {
        problems.push(`${where} ${field} must be a non-empty string`);
      }
    }
    if (typeof project?.summary === 'string' && /[|\n]/.test(project.summary)) {
      problems.push(`${where} summary must fit in one table cell: no | and no line breaks`);
    }
    if (typeof project?.workflow === 'string') {
      if (!/^[a-z0-9][a-z0-9-]*\.yml$/.test(project.workflow)) {
        problems.push(`${where} workflow must be a file name like ${project.id}.yml`);
      } else if (workflows.has(project.workflow)) {
        problems.push(`${where} shares the workflow ${project.workflow} with another project`);
      }
      workflows.add(project.workflow);
    }
    if (!Array.isArray(project?.paths) || project.paths.length === 0) {
      problems.push(`${where} paths must be a non-empty list`);
    } else {
      for (const pattern of project.paths) {
        const problem = validatePattern(String(pattern));
        if (problem) problems.push(`${where} path "${pattern}" ${problem}`);
      }
      if (typeof project.id === 'string' && !project.paths.includes(`${project.id}/**`)) {
        problems.push(`${where} paths must include "${project.id}/**"`);
      }
    }
    if (!Array.isArray(project?.dependabot)) {
      problems.push(`${where} dependabot must be a list of package ecosystems (it may be empty)`);
    } else {
      for (const ecosystem of project.dependabot) {
        if (!ECOSYSTEMS.has(ecosystem)) problems.push(`${where} dependabot ecosystem "${ecosystem}" is not known`);
      }
      if (new Set(project.dependabot).size !== project.dependabot.length) {
        problems.push(`${where} dependabot lists an ecosystem twice`);
      }
    }
    if (!Array.isArray(project?.verify) || project.verify.length === 0) {
      problems.push(`${where} verify must be a non-empty list of commands`);
    } else {
      for (const command of project.verify) {
        if (typeof command !== 'string' || !command.trim() || /[\n\r]/.test(command)) {
          problems.push(`${where} verify commands must be one-line, non-empty strings`);
        }
      }
    }
  }
  return problems;
}

/** The registry as it is written to disk. @param {Registry} registry */
export function serializeRegistry(registry) {
  return `${JSON.stringify(registry, null, 2)}\n`;
}
