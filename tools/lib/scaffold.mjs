// `node tools/viper.mjs new <folder>`: a new project from a template in tools/templates, wired into everything the
// repository expects of a project (registry, README table, viper.yml, Dependabot, issue forms, its own workflow),
// so that `node tools/viper.mjs check` passes straight away.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { readRegistry, serializeRegistry, validateRegistry, ROOT_FOLDERS, REGISTRY_PATH } from './registry.mjs';
import { withGenerated } from './readme.mjs';
import { validate } from './schema.mjs';

export const TEMPLATES = 'tools/templates';
export const TEMPLATE_SCHEMA = `${TEMPLATES}/template.schema.json`;
const BINARY = /\.(png|jpe?g|gif|ico|webp|woff2?|zip|gz|vsix)$/i;

/**
 * The manifest <name>.template.json; tools/templates/template.schema.json describes it and is what is enforced.
 * @typedef {object} TemplateManifest
 * @property {string} description
 * @property {string} stack
 * @property {string} license
 * @property {string[]} dependabot
 * @property {{ id: string, name: string, description: string, module?: string, year?: string }} placeholders literal
 *   strings in the template's files and paths that become the new project's folder name, display name, description,
 *   module name (the folder name with _ for -, for languages whose identifiers cannot hold -) and copyright year
 * @property {string[]} [exclude] names that are never copied
 * @property {boolean} [claudePlugin] whether the template holds .claude-plugin/plugin.json
 * @property {string[]} verify commands, run in the new folder, that prove a project made from it works
 * @property {string[]} [next] what to do after `new`, printed for the user; {{id}} is the folder
 */

/** @param {string} root */
export function listTemplates(root) {
  const folder = path.join(root, TEMPLATES);
  if (!fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder)
    .filter((name) => name.endsWith('.template.json'))
    .map((name) => name.slice(0, -'.template.json'.length))
    .sort();
}

/** @param {string} root @param {string} template @returns {TemplateManifest} */
export function readTemplate(root, template) {
  const file = path.join(root, TEMPLATES, `${template}.template.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`There is no template ${template}. Templates: ${listTemplates(root).join(', ') || 'none'}.`);
  }
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const problems = validateTemplate(root, manifest);
  if (problems.length) throw new Error(`${TEMPLATES}/${template}.template.json is not valid:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  return manifest;
}

/** Why a template manifest breaks tools/templates/template.schema.json; empty when it does not. @param {string} root @param {unknown} manifest */
export function validateTemplate(root, manifest) {
  return validate(path.join(root, TEMPLATE_SCHEMA), manifest);
}

/**
 * Why a folder name cannot be used for a new project, or null when it can.
 * @param {string} root @param {string} id
 */
export function validateId(root, id) {
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) {
    return 'The folder name must be lower-case letters, digits and single hyphens, like weather-mcp.';
  }
  const taken = ROOT_FOLDERS.has(id) || fs.existsSync(path.join(root, id)) || readRegistry(root).projects.some((p) => p.id === id);
  return taken ? `${id} is taken: a folder or project with that name already exists.` : null;
}

/** The display name a folder name gives when none is chosen: weather-mcp → Weather Mcp. @param {string} id */
export function defaultName(id) {
  return id
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Why a description cannot be used, or null when it can. @param {string} description */
export function validateDescription(description) {
  return /[|\n]/.test(description) ? 'The description must be one line without |.' : null;
}

/**
 * @param {string} root
 * @param {{ id: string, template: string, name?: string, description?: string, marketplace?: boolean }} options
 * @returns {{ created: string[], changed: string[] }}
 */
export function scaffold(root, { id, template, name, description, marketplace = false }) {
  const manifest = readTemplate(root, template);
  const registry = readRegistry(root);
  const invalidId = validateId(root, id);
  if (invalidId) throw new Error(invalidId);
  if (marketplace && !manifest.claudePlugin) {
    throw new Error(`The ${template} template is not a Claude Code plugin, so it cannot join the marketplace.`);
  }
  const displayName = name?.trim() || defaultName(id);
  const summary = description?.trim() || manifest.description;
  const invalidDescription = validateDescription(summary);
  if (invalidDescription) throw new Error(invalidDescription);

  const { placeholders } = manifest;
  /** @type {[string, string][]} */
  const replacements = [
    [placeholders.description, summary],
    [placeholders.name, displayName],
    [placeholders.id, id],
  ];
  if (placeholders.module) replacements.push([placeholders.module, id.replaceAll('-', '_')]);
  if (placeholders.year) replacements.push([`Copyright (c) ${placeholders.year}`, `Copyright (c) ${new Date().getFullYear()}`]);
  replacements.sort((a, b) => b[0].length - a[0].length);
  /** @param {string} text */
  const fill = (text) => replacements.reduce((result, [from, to]) => result.split(from).join(to), text);

  /** @type {Map<string, string | Buffer>} every file to write, relative to root */
  const writes = new Map();
  /** @param {string} file */
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

  // 1. The project folder.
  const source = path.join(root, TEMPLATES, template);
  const exclude = new Set(manifest.exclude ?? ['node_modules', 'dist']);
  /** @param {string} relative */
  const copy = (relative) => {
    for (const entry of fs.readdirSync(path.join(source, relative), { withFileTypes: true })) {
      if (exclude.has(entry.name)) continue;
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) copy(child);
      else {
        const bytes = fs.readFileSync(path.join(source, child));
        writes.set(`${id}/${fill(child)}`, BINARY.test(entry.name) ? bytes : fill(bytes.toString('utf8')));
      }
    }
  };
  copy('');

  // 2. Its workflow and issue forms.
  const workflow = `.github/workflows/${id}.yml`;
  writes.set(workflow, withCurrentPins(fill(read(`${TEMPLATES}/${template}.workflow.yml`)), actionPins(root)));
  for (const kind of ['bug', 'feature']) {
    writes.set(`.github/ISSUE_TEMPLATE/${id}-${kind}.yml`, fill(read(`${TEMPLATES}/issue-${kind}.yml`)));
  }
  // The project is new, so these must be too: a file left there is somebody's.
  const taken = [...writes.keys()].filter((file) => file.startsWith('.github/') && fs.existsSync(path.join(root, file)));
  if (taken.length) throw new Error(`Already there, and not overwritten: ${taken.join(', ')}. Remove or rename before creating ${id}.`);

  // 3. The registry and the README table generated from it.
  registry.projects.push({
    id,
    name: displayName,
    summary,
    stack: manifest.stack,
    license: manifest.license,
    workflow: `${id}.yml`,
    paths: [`${id}/**`, workflow],
    dependabot: [...manifest.dependabot],
    verify: [...manifest.verify],
  });
  const invalid = validateRegistry(registry);
  if (invalid.length) throw new Error(`The new registry entry is not valid:\n${invalid.join('\n')}`);
  writes.set(REGISTRY_PATH, serializeRegistry(registry));
  const readme = withGenerated(read('README.md'), registry);
  if (readme.missing.length) throw new Error(`README.md has no markers for the ${readme.missing.join(' and ')}.`);
  writes.set('README.md', readme.text);

  // 4. Routing in viper.yml and Dependabot.
  writes.set('.github/workflows/viper.yml', addToRouting(read('.github/workflows/viper.yml'), id));
  writes.set('.github/dependabot.yml', addToDependabot(read('.github/dependabot.yml'), id, manifest.dependabot));

  // 5. Optionally, the Claude Code marketplace. Entries other than superskills-* are kept ahead of the generated ones.
  if (marketplace) {
    const file = '.claude-plugin/marketplace.json';
    const data = JSON.parse(read(file));
    const entry = { name: id, source: `./${id}`, description: summary };
    const firstGenerated = data.plugins.findIndex((/** @type {{ name: unknown }} */ plugin) => String(plugin.name).startsWith('superskills-'));
    data.plugins.splice(firstGenerated === -1 ? data.plugins.length : firstGenerated, 0, entry);
    writes.set(file, `${JSON.stringify(data, null, 2)}\n`);
  }

  /** @type {string[]} */
  const created = [];
  /** @type {string[]} */
  const changed = [];
  for (const [file, content] of writes) {
    const target = path.join(root, file);
    (fs.existsSync(target) ? changed : created).push(file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return { created, changed };
}

/**
 * The commit each action is pinned to in the repository's workflows, which Dependabot keeps current. A template's
 * workflow is not among them, so a new project takes its pins from here rather than from the template.
 * @param {string} root
 * @returns {Map<string, string>} action → `sha # comment` as most workflows write it
 */
export function actionPins(root) {
  const folder = path.join(root, '.github/workflows');
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const name of fs.readdirSync(folder).filter((file) => /\.ya?ml$/.test(file))) {
    for (const match of fs.readFileSync(path.join(folder, name), 'utf8').matchAll(/uses: ([\w.-]+\/[\w./-]+)@([0-9a-f]{40})( # \S+)?/g)) {
      const key = `${match[1]}\0${match[2]}${match[3] ?? ''}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  /** @type {Map<string, string>} */
  const best = new Map();
  for (const [key] of [...counts].sort((a, b) => b[1] - a[1])) {
    const [action = '', pin = ''] = key.split('\0');
    if (!best.has(action)) best.set(action, pin);
  }
  return best;
}

/** @param {string} text @param {Map<string, string>} pins */
export function withCurrentPins(text, pins) {
  return text.replace(/uses: ([\w.-]+\/[\w./-]+)@([0-9a-f]{40})( # \S+)?/g, (line, action) =>
    pins.has(action) ? `uses: ${action}@${pins.get(action)}` : line,
  );
}

/**
 * viper.yml with a project added to the changes outputs, the project jobs and the Validation Gate. The file is
 * edited as text, so that its comments and layout stay as they are, and parsed again to prove the result.
 * @param {string} text @param {string} id
 */
export function addToRouting(text, id) {
  const lines = text.split('\n');
  const outputsAt = lines.findIndex((line, index) => line === '    outputs:' && lines.slice(0, index).includes('  changes:'));
  if (outputsAt === -1) throw new Error('viper.yml: jobs.changes.outputs was not found.');
  let lastOutput = outputsAt;
  while (/^ {6}\S/.test(lines[lastOutput + 1] ?? '')) lastOutput += 1;
  lines.splice(lastOutput + 1, 0, `      ${id}: \${{ steps.match.outputs.${id} }}`);

  const gateAt = lines.indexOf('  validation-gate:');
  if (gateAt === -1) throw new Error('viper.yml: jobs.validation-gate was not found.');
  lines.splice(
    gateAt,
    0,
    `  ${id}:`,
    '    needs: changes',
    `    if: needs.changes.outputs.${id} == 'true'`,
    `    uses: ./.github/workflows/${id}.yml`,
    '',
  );
  const needsAt = lines.findIndex((line, index) => index > gateAt && /^ {4}needs: \[.*\]$/.test(line));
  if (needsAt === -1) throw new Error('viper.yml: the needs list of the Validation Gate was not found.');
  lines[needsAt] = (lines[needsAt] ?? '').replace(/\]$/, `, ${id}]`);

  const result = lines.join('\n');
  const jobs = YAML.parse(result).jobs;
  if (!jobs[id] || !jobs.changes.outputs[id] || !jobs['validation-gate'].needs.includes(id)) {
    throw new Error('viper.yml: adding the project did not give the expected jobs.');
  }
  return result;
}

/**
 * dependabot.yml with weekly, grouped updates for the project's ecosystems, inserted ahead of the GitHub Actions entry.
 * @param {string} text @param {string} id @param {string[]} ecosystems
 */
export function addToDependabot(text, id, ecosystems) {
  if (ecosystems.length === 0) return text;
  const blocks = ecosystems.map((ecosystem) =>
    [
      `  - package-ecosystem: ${ecosystem}`,
      `    directory: /${id}`,
      '    target-branch: main',
      '    schedule:',
      '      interval: weekly',
      '    open-pull-requests-limit: 5',
      '    cooldown:',
      '      default-days: 7',
      '    groups:',
      `      ${id}-${ecosystem}:`,
      '        patterns:',
      '          - "*"',
      '',
    ].join('\n'),
  );
  const anchor = text.search(/^ {2}- package-ecosystem: github-actions$/m);
  const result =
    anchor === -1
      ? `${text.replace(/\n*$/, '\n')}\n${blocks.join('\n')}`
      : `${text.slice(0, anchor)}${blocks.join('\n')}\n${text.slice(anchor)}`;
  const updates = YAML.parse(result).updates;
  if (!ecosystems.every((ecosystem) => updates.some((/** @type {Record<string, unknown>} */ u) => u['package-ecosystem'] === ecosystem && u.directory === `/${id}`))) {
    throw new Error('dependabot.yml: adding the project did not give the expected updates.');
  }
  return result.replace(/\n+$/, '\n');
}
