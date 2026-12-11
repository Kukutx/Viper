// `node tools/viper.mjs check`: everything at the root of the repository that has to agree with tools/projects.json,
// and the conventions that keep root files and workflows consistent. Each problem names the file to change.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import YAML from 'yaml';
import { matchesAny } from './glob.mjs';
import { readRegistry, ROOT_FOLDERS, REGISTRY_PATH, REGISTRY_SCHEMA } from './registry.mjs';
import { SECTIONS, withGenerated } from './readme.mjs';
import { listTemplates, validateTemplate, TEMPLATES } from './scaffold.mjs';
import { validate } from './schema.mjs';

/** @typedef {{ file: string, message: string }} Problem */
/** @typedef {import('./registry.mjs').Registry} Registry */
/** @typedef {(file: string, message: string) => void} Report */

const WORKFLOWS = '.github/workflows';
const ISSUE_TEMPLATES = '.github/ISSUE_TEMPLATE';
const PINNED = /@[0-9a-f]{40}$/;

/** Text a LICENSE file starts with, by SPDX identifier. Identifiers not listed here are not checked. @type {[RegExp, RegExp][]} */
const LICENSE_TEXT = [
  [/^MIT$/, /^\s*MIT License/],
  [/^AGPL-3\.0/, /GNU AFFERO GENERAL PUBLIC LICENSE/],
  [/^GPL-3\.0/, /GNU GENERAL PUBLIC LICENSE/],
  [/^LGPL-3\.0/, /GNU LESSER GENERAL PUBLIC LICENSE/],
  [/^Apache-2\.0$/, /Apache License/],
  [/^MPL-2\.0$/, /Mozilla Public License/],
  [/^BSD-[23]-Clause$/, /Redistribution and use in source and binary forms/],
  [/^ISC$/, /^\s*ISC License/],
];

/** Manifests at the top of a folder, and the Dependabot ecosystem that keeps each up to date. @type {[string | RegExp, string][]} */
const MANIFESTS = [
  ['package.json', 'npm'],
  ['uv.lock', 'uv'],
  ['pyproject.toml', 'pip'],
  [/^requirements[^/]*\.txt$/, 'pip'],
  ['setup.py', 'pip'],
  ['Dockerfile', 'docker'],
  ['Cargo.toml', 'cargo'],
  ['go.mod', 'gomod'],
  ['composer.json', 'composer'],
  ['Gemfile', 'bundler'],
];

/** Byte copies of files that live in a project (see tools/obsidian-manifest.mjs); their format is the project's. */
const COPIED_FROM_PROJECTS = new Set(['manifest.json', 'versions.json']);
const TEXT_FILE = /(\.(md|ya?ml|json|jsonc|mjs|cjs|js|ts|mts|toml|txt|sh|ps1|cmd|bat|html|css|svg)|^LICENSE|^\.(gitignore|gitattributes|editorconfig|npmrc|nvmrc))$/;

/**
 * @param {string} root
 * @param {{ fix?: boolean }} [options]
 * @returns {{ problems: Problem[], fixed: string[] }}
 */
export function runChecks(root, { fix = false } = {}) {
  /** @type {Problem[]} */
  const problems = [];
  /** @type {string[]} */
  const fixed = [];
  /** @type {Report} */
  const report = (file, message) => {
    problems.push({ file, message });
  };

  let registry;
  try {
    registry = readRegistry(root);
  } catch (error) {
    report(REGISTRY_PATH, error instanceof Error ? error.message : String(error));
    return { problems, fixed };
  }
  const files = listFiles(root);
  const rootFiles = files.filter((file) => !registry.projects.some((project) => file.startsWith(`${project.id}/`)));

  for (const problem of validate(path.join(root, REGISTRY_SCHEMA), registry)) report(REGISTRY_PATH, problem);
  checkFolders(root, registry, report);
  checkTemplates(root, rootFiles, report);
  checkReadme(root, registry, report, fix, fixed);
  checkProjectWorkflows(root, registry, report);
  checkRouting(root, registry, report);
  checkDependabot(root, registry, files, rootFiles, report);
  checkIssueTemplates(root, registry, report);
  checkMarketplaces(root, registry, report);
  checkWorkflowHygiene(root, files, report);
  checkTextHygiene(root, rootFiles, report);
  checkMarkdownLinks(root, registry, rootFiles, report);
  return { problems, fixed };
}

// ---------------------------------------------------------------------------------------------------------------

/** Files of the working tree that Git does not ignore, relative to root and with / separators. @param {string} root */
export function listFiles(root) {
  try {
    const output = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
    return output.split('\0').filter((file) => file && fs.existsSync(path.join(root, file)));
  } catch {
    /** @type {string[]} */
    const result = [];
    /** @param {string} dir */
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        if (['.git', 'node_modules', 'dist', '.venv', '__pycache__'].includes(entry.name)) continue;
        const relative = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(relative);
        else result.push(relative);
      }
    };
    walk('');
    return result;
  }
}

/** @param {string} root @param {string} file */
function readYaml(root, file) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const document = YAML.parseDocument(text, { uniqueKeys: true });
  const [first] = document.errors;
  if (first) throw new Error(first.message);
  return document.toJS();
}

/** @param {string} root @param {string} file */
function exists(root, file) {
  return fs.existsSync(path.join(root, file));
}

/** @param {unknown} error */
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

/** @param {unknown} value @returns {any[]} */
const list = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

/** `${{ expr }}` or `expr`, without the braces and surrounding spaces. @param {unknown} value */
const expression = (value) => String(value ?? '').replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '').trim();

/** @param {Set<string>|string[]} a @param {Set<string>|string[]} b */
function sameSet(a, b) {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((item) => right.has(item));
}

// ---------------------------------------------------------------------------------------------------------------

/** @param {string} root @param {Registry} registry @param {(file: string, message: string) => void} report */
function checkFolders(root, registry, report) {
  const ids = new Set(registry.projects.map((project) => project.id));
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    if (!ids.has(entry.name) && !ROOT_FOLDERS.has(entry.name)) {
      report(REGISTRY_PATH, `the folder ${entry.name}/ is not a registered project; add it, or run node tools/viper.mjs new`);
    }
  }
  for (const project of registry.projects) {
    if (!exists(root, project.id)) {
      report(REGISTRY_PATH, `${project.id} is registered but the folder ${project.id}/ does not exist`);
      continue;
    }
    for (const required of ['README.md', 'LICENSE']) {
      if (!exists(root, `${project.id}/${required}`)) report(`${project.id}/${required}`, 'every project needs this file');
    }
    if (exists(root, `${project.id}/LICENSE`)) {
      const text = fs.readFileSync(path.join(root, project.id, 'LICENSE'), 'utf8');
      const known = LICENSE_TEXT.find(([id]) => id.test(project.license));
      if (known && !known[1].test(text.slice(0, 2000))) {
        report(`${project.id}/LICENSE`, `does not read as ${project.license}, the license tools/projects.json gives`);
      }
    }
    const packageJson = `${project.id}/package.json`;
    if (exists(root, packageJson)) {
      const license = JSON.parse(fs.readFileSync(path.join(root, packageJson), 'utf8')).license;
      if (license && license !== project.license) {
        report(packageJson, `license is ${license}, tools/projects.json says ${project.license}`);
      }
    }
    const pyproject = `${project.id}/pyproject.toml`;
    if (exists(root, pyproject)) {
      const match = /^license\s*=\s*(?:"([^"]+)"|\{\s*text\s*=\s*"([^"]+)"\s*\})/m.exec(
        fs.readFileSync(path.join(root, pyproject), 'utf8'),
      );
      const license = match?.[1] ?? match?.[2];
      if (license && license !== project.license) {
        report(pyproject, `license is ${license}, tools/projects.json says ${project.license}`);
      }
    }
  }
}

/**
 * Every template has its manifest, folder and workflow, and is listed in the templates README; its manifest follows
 * template.schema.json, and each placeholder still occurs in the template, so `new` replaces something.
 * @param {string} root @param {string[]} rootFiles @param {Report} report
 */
function checkTemplates(root, rootFiles, report) {
  const index = `${TEMPLATES}/README.md`;
  const readme = exists(root, index) ? fs.readFileSync(path.join(root, index), 'utf8') : '';
  const names = listTemplates(root);
  for (const name of names) {
    const file = `${TEMPLATES}/${name}.template.json`;
    /** @type {any} */
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    } catch (error) {
      report(file, `is not valid JSON: ${messageOf(error)}`);
      continue;
    }
    const problems = validateTemplate(root, manifest);
    for (const problem of problems) report(file, problem);
    const own = rootFiles.filter((other) => other.startsWith(`${TEMPLATES}/${name}/`));
    if (!own.length) report(file, `has no template folder ${TEMPLATES}/${name}/`);
    if (!exists(root, `${TEMPLATES}/${name}.workflow.yml`)) report(file, `has no workflow ${TEMPLATES}/${name}.workflow.yml`);
    if (manifest?.claudePlugin && !own.includes(`${TEMPLATES}/${name}/.claude-plugin/plugin.json`)) {
      report(file, `says claudePlugin, but ${TEMPLATES}/${name}/.claude-plugin/plugin.json is missing`);
    }
    if (!readme.includes(`[\`${name}\`](${name}/README.md)`)) report(index, `does not list the ${name} template`);
    if (problems.length || !own.length) continue;
    const texts = own.filter((other) => TEXT_FILE.test(path.posix.basename(other))).map((other) => `${other}\n${fs.readFileSync(path.join(root, other), 'utf8')}`);
    for (const [key, value] of Object.entries(manifest.placeholders)) {
      const needle = key === 'year' ? `Copyright (c) ${value}` : String(value);
      if (!texts.some((text) => text.includes(needle))) report(file, `placeholders.${key} "${needle}" occurs nowhere in ${TEMPLATES}/${name}/`);
    }
  }
  const folders = new Set(rootFiles.filter((other) => other.split('/').length > 3 && other.startsWith(`${TEMPLATES}/`)).map((other) => other.split('/')[2]));
  for (const folder of folders) {
    if (folder && !names.includes(folder)) report(`${TEMPLATES}/${folder}`, `has no ${folder}.template.json, so new cannot use it`);
  }
}

/** @param {string} root @param {Registry} registry @param {Report} report @param {boolean} fix @param {string[]} fixed */
function checkReadme(root, registry, report, fix, fixed) {
  const file = 'README.md';
  const readme = fs.readFileSync(path.join(root, file), 'utf8');
  const { text, missing, changed } = withGenerated(readme, registry);
  for (const name of missing) {
    const section = SECTIONS.find((candidate) => candidate.name === name);
    report(file, `the ${name} markers are missing (${section?.start.replace(/ \(.*/, ' ... -->')} and ${section?.end})`);
  }
  if (changed.length === 0) return;
  if (fix) {
    fs.writeFileSync(path.join(root, file), text);
    fixed.push(`${file}: regenerated the ${changed.join(' and ')}`);
  } else {
    for (const name of changed) report(file, `the ${name} is out of date; run node tools/viper.mjs readme --write`);
  }
}

/**
 * A workflow's triggers as an object keyed by event, whichever form `on:` takes: `push`, `[push, workflow_call]`
 * or a map.
 * @param {any} workflow
 * @returns {Record<string, any>}
 */
function triggers(workflow) {
  const on = workflow?.on;
  if (typeof on === 'string') return { [on]: null };
  if (Array.isArray(on)) return Object.fromEntries(on.map((event) => [String(event), null]));
  return on && typeof on === 'object' ? on : {};
}

/** @param {string} root @param {Registry} registry @param {Report} report */
function checkProjectWorkflows(root, registry, report) {
  for (const project of registry.projects) {
    const file = `${WORKFLOWS}/${project.workflow}`;
    if (!exists(root, file)) {
      report(file, `${project.id}'s checks are missing`);
      continue;
    }
    let workflow;
    try {
      workflow = readYaml(root, file);
    } catch (error) {
      report(file, `is not valid YAML: ${messageOf(error)}`);
      continue;
    }
    const on = triggers(workflow);
    if (!('workflow_call' in on)) {
      report(file, 'needs a workflow_call trigger: viper.yml calls it for pull requests');
    }
    if ('pull_request' in on) {
      report(file, 'must not run on pull_request itself; viper.yml calls it, and only when the project changed');
    }
    if (!list(on.push?.branches).includes('main')) report(file, 'must run on pushes to main');
    const paths = list(on.push?.paths).map(String);
    if (!sameSet(paths, project.paths)) {
      report(file, `on.push.paths must be exactly the paths in tools/projects.json: ${JSON.stringify(project.paths)}`);
    }
    if (!matchesAny(project.paths, file)) {
      report(REGISTRY_PATH, `${project.id}'s paths do not include its own workflow ${file}`);
    }
    if (workflow?.defaults?.run?.['working-directory'] !== project.id) {
      report(file, `defaults.run.working-directory must be ${project.id}`);
    }
  }
}

/** @param {string} root @param {Registry} registry @param {Report} report */
function checkRouting(root, registry, report) {
  const file = `${WORKFLOWS}/viper.yml`;
  let workflow;
  try {
    workflow = readYaml(root, file);
  } catch (error) {
    report(file, `cannot be read: ${messageOf(error)}`);
    return;
  }
  if (!('pull_request' in triggers(workflow))) report(file, 'must run on pull requests');
  const jobs = workflow?.jobs ?? {};
  const ids = registry.projects.map((project) => project.id);
  const outputs = Object.keys(jobs.changes?.outputs ?? {});
  if (!sameSet(outputs, ids)) {
    report(file, `jobs.changes.outputs must name every project, and only them: ${ids.join(', ')}`);
  }
  if (jobs.repository?.uses !== `./${WORKFLOWS}/repository.yml`) {
    report(file, `jobs.repository must call ./${WORKFLOWS}/repository.yml on every pull request`);
  } else if (jobs.repository.if !== undefined) {
    report(file, 'jobs.repository must not have a condition: the repository checks run on every pull request');
  }
  for (const project of registry.projects) {
    const job = jobs[project.id];
    if (!job) {
      report(file, `has no job ${project.id}`);
      continue;
    }
    if (job.uses !== `./${WORKFLOWS}/${project.workflow}`) {
      report(file, `jobs.${project.id} must call ./${WORKFLOWS}/${project.workflow}`);
    }
    if (!list(job.needs).includes('changes')) report(file, `jobs.${project.id} must need changes`);
    if (expression(job.if) !== `needs.changes.outputs.${project.id} == 'true'`) {
      report(file, `jobs.${project.id} must run if: needs.changes.outputs.${project.id} == 'true'`);
    }
  }
  const gateId = Object.keys(jobs).find((id) => jobs[id]?.name === 'Validation Gate');
  if (!gateId) {
    report(file, 'has no job named Validation Gate, the check that branch protection requires');
  } else {
    const missing = ['changes', 'repository', ...ids].filter((id) => !list(jobs[gateId].needs).includes(id));
    if (missing.length) report(file, `the Validation Gate must need ${missing.join(', ')}`);
    if (expression(jobs[gateId].if) !== 'always()') report(file, 'the Validation Gate must run if: always()');
  }
  const known = new Set(['changes', 'repository', gateId, ...ids]);
  for (const id of Object.keys(jobs)) {
    if (!known.has(id)) report(file, `job ${id} is not a registered project; register it in tools/projects.json`);
  }
}

/** @param {string} root @param {Registry} registry @param {string[]} files @param {string[]} rootFiles @param {Report} report */
function checkDependabot(root, registry, files, rootFiles, report) {
  const file = '.github/dependabot.yml';
  let config;
  try {
    config = readYaml(root, file);
  } catch (error) {
    report(file, `cannot be read: ${messageOf(error)}`);
    return;
  }
  const updates = list(config?.updates);
  /** @param {string} ecosystem @param {string} directory */
  const covered = (ecosystem, directory) =>
    updates.some(
      (update) =>
        update['package-ecosystem'] === ecosystem &&
        [...list(update.directory), ...list(update.directories)].includes(directory),
    );

  /** File names by folder, to find the manifests that sit directly in one. */
  /** @type {Map<string, string[]>} */
  const namesIn = new Map();
  for (const name of files) {
    const directory = path.posix.dirname(name);
    const names = namesIn.get(directory) ?? [];
    names.push(path.posix.basename(name));
    namesIn.set(directory, names);
  }
  /** Ecosystems with a manifest directly in a folder; uv replaces pip when a lockfile is there. @param {string} directory */
  const ecosystemsIn = (directory) => {
    /** @type {string[]} */
    const names = namesIn.get(directory) ?? [];
    const found = new Set(
      MANIFESTS.filter(([pattern]) => names.some((name) => (typeof pattern === 'string' ? name === pattern : pattern.test(name)))).map(
        ([, ecosystem]) => ecosystem,
      ),
    );
    if (found.has('uv')) found.delete('pip');
    return found;
  };
  /** Directories of the updates for one ecosystem, without the leading slash. @param {string} ecosystem @returns {string[]} */
  const directoriesOf = (ecosystem) =>
    updates
      .filter((update) => update['package-ecosystem'] === ecosystem)
      .flatMap((update) => [...list(update.directory), ...list(update.directories)])
      .map((directory) => String(directory).replace(/^\/+|\/+$/g, ''));

  for (const project of registry.projects) {
    // Manifests at the project root must be listed and updated there.
    for (const ecosystem of ecosystemsIn(project.id)) {
      if (!project.dependabot.includes(ecosystem)) {
        report(REGISTRY_PATH, `${project.id} has a ${ecosystem} manifest; add "${ecosystem}" to its dependabot list`);
      } else if (!covered(ecosystem, `/${project.id}`)) {
        report(file, `has no ${ecosystem} update for /${project.id}`);
      }
    }
    // Every listed ecosystem is updated somewhere in the project, and only where it has a manifest.
    for (const ecosystem of project.dependabot) {
      const inside = directoriesOf(ecosystem).filter((directory) => directory === project.id || directory.startsWith(`${project.id}/`));
      if (!inside.length) report(file, `has no ${ecosystem} update for /${project.id} or a folder inside it`);
      for (const directory of inside) {
        if (!ecosystemsIn(directory).has(ecosystem)) {
          report(file, `the ${ecosystem} update for /${directory} finds no ${ecosystem} manifest there`);
        }
      }
    }
    for (const ecosystem of ['npm', 'pip', 'uv', 'docker', 'cargo', 'gomod', 'composer', 'bundler']) {
      if (project.dependabot.includes(ecosystem)) continue;
      const stray = directoriesOf(ecosystem).find((directory) => directory === project.id || directory.startsWith(`${project.id}/`));
      if (stray) report(REGISTRY_PATH, `.github/dependabot.yml updates ${ecosystem} in /${stray}; add "${ecosystem}" to the dependabot list of ${project.id}`);
    }
  }
  // The repository's own tooling and the project templates.
  const toolDirectories = new Set(rootFiles.filter((name) => name.startsWith('tools/')).map((name) => path.posix.dirname(name)));
  for (const directory of toolDirectories) {
    for (const ecosystem of ecosystemsIn(directory)) {
      if (!covered(ecosystem, `/${directory}`)) report(file, `has no ${ecosystem} update for /${directory}`);
    }
  }
  if (!covered('github-actions', '/')) report(file, 'has no github-actions update for /');

  const ids = new Set(registry.projects.map((project) => project.id));
  for (const [index, update] of updates.entries()) {
    const where = `updates[${index}] (${update['package-ecosystem']} ${list(update.directory).join(' ')})`;
    if (!update.schedule?.interval) report(file, `${where} has no schedule.interval`);
    if (!update.cooldown) report(file, `${where} has no cooldown: new releases wait before they are proposed`);
    for (const directory of [...list(update.directory), ...list(update.directories)]) {
      const top = String(directory).split('/')[1] ?? '';
      if (directory !== '/' && !ids.has(top) && !ROOT_FOLDERS.has(top)) {
        report(file, `${where} points at ${directory}, which is not a registered project`);
      } else if (!exists(root, String(directory).slice(1) || '.')) {
        report(file, `${where} points at ${directory}, which does not exist`);
      }
    }
  }
}

/** @param {string} root @param {Registry} registry @param {Report} report */
function checkIssueTemplates(root, registry, report) {
  if (!exists(root, ISSUE_TEMPLATES)) {
    report(ISSUE_TEMPLATES, 'is missing');
    return;
  }
  const ids = new Set(registry.projects.map((project) => project.id));
  const names = fs.readdirSync(path.join(root, ISSUE_TEMPLATES));
  for (const project of registry.projects) {
    if (!names.includes(`${project.id}-bug.yml`)) {
      report(`${ISSUE_TEMPLATES}/${project.id}-bug.yml`, `${project.id} has no bug report form`);
    }
  }
  for (const name of names) {
    const file = `${ISSUE_TEMPLATES}/${name}`;
    if (!/\.ya?ml$/.test(name)) continue;
    let form;
    try {
      form = readYaml(root, file);
    } catch (error) {
      report(file, `is not valid YAML: ${messageOf(error)}`);
      continue;
    }
    if (name === 'config.yml') continue;
    const owner = /^(.+)-(bug|feature|request)\.ya?ml$/.exec(name)?.[1];
    if (owner && !ids.has(owner) && owner !== 'repository') {
      report(file, `belongs to ${owner}, which is not a registered project (repository-* forms are for the root)`);
    }
    for (const field of ['name', 'description', 'body']) {
      if (!form?.[field]) report(file, `has no ${field}`);
    }
  }
}

/** @param {string} root @param {Registry} registry @param {Report} report */
function checkMarketplaces(root, registry, report) {
  /** @param {string} source */
  const owner = (source) => registry.projects.find((project) => source.startsWith(`${project.id}/`) || source === project.id);
  /** @type {[string, (plugin: any) => unknown][]} */
  const marketplaces = [
    ['.claude-plugin/marketplace.json', (plugin) => plugin.source],
    ['.agents/plugins/marketplace.json', (plugin) => plugin.source?.path],
  ];
  for (const [file, sourceOf] of marketplaces) {
    if (!exists(root, file)) continue;
    let marketplace;
    try {
      marketplace = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    } catch (error) {
      report(file, `is not valid JSON: ${messageOf(error)}`);
      continue;
    }
    const seen = new Set();
    for (const plugin of list(marketplace.plugins)) {
      if (seen.has(plugin.name)) report(file, `lists the plugin ${plugin.name} twice`);
      seen.add(plugin.name);
      const source = sourceOf(plugin);
      if (typeof source !== 'string' || !source.startsWith('./')) {
        report(file, `${plugin.name}: the source must be a path inside this repository, starting with ./`);
        continue;
      }
      const folder = path.posix.normalize(source.slice(2)).replace(/\/$/, '');
      if (!exists(root, folder)) {
        report(file, `${plugin.name}: ${source} does not exist`);
        continue;
      }
      if (!owner(folder)) report(file, `${plugin.name}: ${source} is not inside a registered project`);
      if (file.startsWith('.claude-plugin') && plugin.strict !== false) {
        const manifest = `${folder}/.claude-plugin/plugin.json`;
        if (!exists(root, manifest)) {
          report(file, `${plugin.name}: ${manifest} is missing (or mark the entry "strict": false)`);
        } else {
          const name = JSON.parse(fs.readFileSync(path.join(root, manifest), 'utf8')).name;
          if (name !== plugin.name) report(manifest, `name is ${name}, the marketplace lists ${plugin.name}`);
        }
      }
    }
  }
}

/** @param {string} root @param {string[]} files @param {Report} report */
function checkWorkflowHygiene(root, files, report) {
  const workflows = files.filter((file) => file.startsWith(`${WORKFLOWS}/`) && /\.ya?ml$/.test(file));
  for (const file of workflows) {
    let workflow;
    try {
      workflow = readYaml(root, file);
    } catch (error) {
      report(file, `is not valid YAML: ${messageOf(error)}`);
      continue;
    }
    if (workflow?.permissions === undefined) {
      report(file, 'sets no top-level permissions; give the token only what the workflow needs');
    }
    for (const [id, job] of Object.entries(workflow?.jobs ?? {})) {
      if (job?.steps && job['timeout-minutes'] === undefined) {
        report(file, `job ${id} has no timeout-minutes; a hung job would otherwise run for six hours`);
      }
      const uses = [job?.uses, ...list(job?.steps).map((step) => step?.uses)].filter(Boolean).map(String);
      for (const action of uses) {
        if (action.startsWith('./') || action.startsWith('docker://')) continue;
        if (!PINNED.test(action)) report(file, `job ${id}: pin ${action} to a full commit SHA, with the version as a comment`);
      }
    }
  }
}

/** @param {string} root @param {string[]} rootFiles @param {Report} report */
function checkTextHygiene(root, rootFiles, report) {
  for (const file of rootFiles) {
    const base = path.posix.basename(file);
    if (COPIED_FROM_PROJECTS.has(file) || !TEXT_FILE.test(base)) continue;
    const bytes = fs.readFileSync(path.join(root, file));
    if (bytes.length === 0) continue;
    const text = bytes.toString('utf8');
    if (text.charCodeAt(0) === 0xfeff) report(file, 'starts with a byte order mark; save it as UTF-8 without BOM');
    if (/\.(cmd|bat)$/.test(base)) continue;
    if (text.includes('\r')) report(file, 'has CRLF line endings; this repository uses LF');
    if (!text.endsWith('\n')) report(file, 'does not end with a newline');
    if (!file.endsWith('.md')) {
      const line = text.split('\n').findIndex((content) => /[ \t]+$/.test(content));
      if (line !== -1) report(file, `line ${line + 1} ends with whitespace`);
    }
    if (/\.ya?ml$/.test(base)) {
      const line = text.split('\n').findIndex((content) => /^\s*\t/.test(content));
      if (line !== -1) report(file, `line ${line + 1} is indented with a tab, which YAML does not allow`);
    }
  }
}

/**
 * Relative links in root Markdown files, and links to this repository's own files on github.com, in those files and
 * in the issue forms' contact links, point at files that exist and at headings those files have.
 * @param {string} root @param {Registry} registry @param {string[]} rootFiles @param {Report} report
 */
function checkMarkdownLinks(root, registry, rootFiles, report) {
  const check = linkChecker(root, registry);
  for (const file of rootFiles.filter((name) => name.endsWith('.md'))) {
    const text = withoutCode(fs.readFileSync(path.join(root, file), 'utf8'));
    for (const match of text.matchAll(/!?\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      const problem = check(file, match[1] ?? '');
      if (problem) report(file, problem);
    }
  }
  const config = `${ISSUE_TEMPLATES}/config.yml`;
  if (!exists(root, config)) return;
  let links = [];
  try {
    links = readYaml(root, config)?.contact_links ?? [];
  } catch {
    return; // checkIssueTemplates reports the YAML error.
  }
  for (const link of Array.isArray(links) ? links : []) {
    if (typeof link?.url !== 'string') continue;
    const problem = check(config, link.url);
    if (problem) report(config, problem);
  }
}

/**
 * Why a link from a file is broken, or null. Links elsewhere on the web are not followed; a link to this repository
 * on github.com (https://github.com/<owner>/<name>/blob/main/<path> or /tree/main/<path>) is checked like a relative one.
 * @param {string} root @param {Registry} registry
 * @returns {(from: string, target: string) => string | null}
 */
function linkChecker(root, registry) {
  const realRoot = path.resolve(root);
  const ownPages = new RegExp(`^https://github\\.com/${registry.repository.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(?:blob|tree)/main/`, 'i');
  /** @type {Map<string, Set<string>>} */
  const anchorsOf = new Map();
  /** @param {string} file absolute path of a Markdown file */
  const anchors = (file) => {
    let found = anchorsOf.get(file);
    if (!found) anchorsOf.set(file, (found = markdownAnchors(fs.readFileSync(file, 'utf8'))));
    return found;
  };
  return (from, target) => {
    const own = ownPages.exec(target);
    const local = own ? `/${target.slice(own[0].length)}` : target;
    if (/^[a-z][a-z0-9+.-]*:/i.test(local)) return null;
    const [address = '', fragment] = local.split('#');
    const clean = decoded(address.replace(/\?.*$/, ''));
    let resolved = path.join(realRoot, from);
    if (clean) {
      resolved = clean.startsWith('/') ? path.join(realRoot, clean) : path.resolve(realRoot, path.dirname(from), clean);
      // Links such as ../../releases leave the repository on purpose: GitHub resolves them against its own pages.
      if (!resolved.startsWith(realRoot + path.sep) && resolved !== realRoot) return null;
      if (!fs.existsSync(resolved)) return `links to ${target}, which does not exist`;
    }
    if (!fragment) return null;
    // GitHub shows a folder's README.md, so a fragment on a folder link points into it.
    if (fs.statSync(resolved).isDirectory()) resolved = path.join(resolved, 'README.md');
    if (!resolved.endsWith('.md') || !fs.existsSync(resolved)) return null;
    if (anchors(resolved).has(decoded(fragment).toLowerCase())) return null;
    return `links to ${target}, but ${path.relative(realRoot, resolved).split(path.sep).join('/')} has no heading or anchor #${fragment}`;
  };
}

/** A percent-encoded part of a link, or the text as written when it is not valid encoding (50%.md). @param {string} text */
function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Markdown without fenced code blocks and inline code, whose brackets are not links. @param {string} text */
function withoutCode(text) {
  return text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');
}

/**
 * The fragments GitHub gives a Markdown file: one per heading (its text in lower case, punctuation removed, spaces as
 * hyphens, -1, -2 ... for repeats) and the id or name of every HTML element.
 * @param {string} markdown
 */
export function markdownAnchors(markdown) {
  /** @type {Set<string>} */
  const found = new Set();
  /** @type {Map<string, number>} */
  const seen = new Map();
  const text = markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, '');
  for (const match of text.matchAll(/^ {0,3}#{1,6}[ \t]+(.+?)[ \t#]*$/gm)) {
    // The slug is made from the heading's rendered text: link text without its address, no HTML tags, no emphasis.
    let heading = (match[1] ?? '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
    for (let previous = ''; previous !== heading; ) {
      previous = heading;
      heading = heading.replace(/<[^<>]*>/g, '');
    }
    heading = heading.replace(/[`*~]|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '');
    const slug = heading.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    found.add(count ? `${slug}-${count}` : slug);
  }
  for (const match of text.matchAll(/<[a-z][^>]*\s(?:id|name)=["']([^"']+)["']/gi)) found.add((match[1] ?? '').toLowerCase());
  return found;
}
