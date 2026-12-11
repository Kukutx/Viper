#!/usr/bin/env node
// Root tooling of the Viper monorepo. Run `node tools/viper.mjs help` for the commands.
// `check`, `new` and `templates` read YAML and need `npm ci` in tools/ first; the other commands need only Node
// (and `status` the GitHub CLI).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_ROOT, readRegistry } from './lib/registry.mjs';
import { changedProjects, parseFileList } from './lib/changed.mjs';
import { SECTIONS, withGenerated } from './lib/readme.mjs';

const HELP = `Usage: node tools/viper.mjs <command> [options]

Commands
  list [--json]                The registered projects.
  check [--fix]                Check that the repository agrees with tools/projects.json and the root conventions.
                               --fix rewrites what is generated (the README sections) instead of failing on it.
  verify [<folder>...]         Run the local checks of projects, as tools/projects.json lists them under verify.
                               Without folders: the projects this branch changed since --base.
      --all                    Every project.
      --base <ref>             Where the branch started (default: origin/main).
      --dry-run                Print the commands without running them.
  doctor [<folder>...]         Check that this machine has the tools the projects need (default: every project), in
                               the versions their manifests ask for.
  status [<folder>...]         What needs attention on GitHub: the last checks on main, the latest release tag, open
                               pull requests and security alerts of each project. Reads GitHub with gh api.
  changed --files <file|->     For files changed by a pull request, one path per line, print <project>=true|false
                               for every project, in the format of $GITHUB_OUTPUT.
  readme [--write]             Print the generated README sections, or write them into README.md.
  new [<folder>] [options]     Create a project from a template and wire it into the repository. In a terminal it
                               asks for what the options leave out.
      --template <name>        Template in tools/templates (default: mcp-server).
      --name <text>            Display name (default: from the folder name).
      --description <text>     One-line summary for the README table and the package.
      --marketplace            Also list it in the Claude Code marketplace (.claude-plugin/marketplace.json).
      --yes                    Ask nothing: use the defaults for whatever is left out.
  templates                    The templates that new can use.

Options
  --root <dir>                 Work on another checkout of the repository (default: the one this file is in).`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    root: { type: 'string' },
    fix: { type: 'boolean', default: false },
    write: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    files: { type: 'string' },
    all: { type: 'boolean', default: false },
    base: { type: 'string', default: 'origin/main' },
    'dry-run': { type: 'boolean', default: false },
    template: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
    marketplace: { type: 'boolean' },
    yes: { type: 'boolean', short: 'y', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const root = path.resolve(values.root ?? DEFAULT_ROOT);
const [command = 'help', ...rest] = positionals;
const annotate = process.env.GITHUB_ACTIONS === 'true';
const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) && !values.yes;

/** @param {string} message @returns {never} */
function fail(message) {
  console.error(message);
  process.exit(1);
}

async function main() {
  if (values.help || command === 'help') {
    console.log(HELP);
    return;
  }
  switch (command) {
    case 'list': {
      const { projects } = readRegistry(root);
      if (values.json) {
        console.log(JSON.stringify(projects, null, 2));
        return;
      }
      const width = Math.max(...projects.map((project) => project.id.length)) + 2;
      for (const project of projects) {
        console.log(`${project.id.padEnd(width)}${project.name} (${project.stack}; ${project.license})`);
      }
      return;
    }
    case 'changed': {
      if (!values.files) fail('changed needs --files <file>, or --files - to read standard input.');
      const text = fs.readFileSync(values.files === '-' ? 0 : values.files, 'utf8');
      for (const [id, changed] of changedProjects(readRegistry(root), parseFileList(text))) {
        console.log(`${id}=${changed}`);
      }
      return;
    }
    case 'readme': {
      const registry = readRegistry(root);
      const file = path.join(root, 'README.md');
      const { text, missing, changed } = withGenerated(fs.readFileSync(file, 'utf8'), registry);
      if (!values.write) {
        console.log(SECTIONS.map((section) => `${section.start}\n${section.render(registry)}\n${section.end}`).join('\n\n'));
        return;
      }
      if (missing.length) fail(`README.md has no markers for the ${missing.join(' and ')}.`);
      fs.writeFileSync(file, text);
      console.log(changed.length ? `README.md: wrote the ${changed.join(' and ')} from tools/projects.json.` : 'README.md is up to date.');
      return;
    }
    case 'check': {
      const { runChecks } = await import('./lib/check.mjs');
      const { problems, fixed } = runChecks(root, { fix: values.fix });
      for (const line of fixed) console.log(`fixed: ${line}`);
      if (problems.length === 0) {
        console.log(`Repository checks passed (${readRegistry(root).projects.length} projects).`);
        return;
      }
      const byFile = Map.groupBy(problems, (problem) => problem.file);
      for (const [file, items] of byFile) {
        console.error(`\n${file}`);
        for (const { message } of items) {
          console.error(`  - ${message}`);
          if (annotate) console.log(`::error file=${file}::${message.replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
        }
      }
      fail(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} found. See CONTRIBUTING.md for the conventions.`);
    }
    case 'verify': {
      const { changedFiles, runVerify, selectProjects, summarize } = await import('./lib/verify.mjs');
      const registry = readRegistry(root);
      const projects = selectProjects(registry, { ids: rest, all: values.all, files: () => changedFiles(root, values.base) });
      if (projects.length === 0) {
        console.log(`No project changed since ${values.base}. Name folders, or pass --all.`);
        return;
      }
      console.log(`Verifying ${projects.map((project) => project.id).join(', ')}${values['dry-run'] ? ' (dry run)' : ''}.`);
      const outcomes = runVerify(root, projects, { dryRun: values['dry-run'] });
      if (values['dry-run']) return;
      console.log(`\n${summarize(outcomes)}`);
      if (outcomes.some((outcome) => !outcome.ok)) process.exitCode = 1;
      return;
    }
    case 'doctor': {
      const { collectRequirements, diagnose, formatReport } = await import('./lib/doctor.mjs');
      const registry = readRegistry(root);
      const unknown = rest.filter((id) => !registry.projects.some((project) => project.id === id));
      if (unknown.length) fail(`Not a registered project: ${unknown.join(', ')}.`);
      const ids = rest.length ? rest : registry.projects.map((project) => project.id);
      const rows = diagnose(collectRequirements(root, registry, ids));
      if (values.json) {
        console.log(JSON.stringify(rows, null, 2));
      } else {
        console.log(formatReport(rows));
      }
      if (rows.some((row) => !row.ok)) process.exitCode = 1;
      return;
    }
    case 'status': {
      const { collectStatus, formatStatus, ghApi, ApiError } = await import('./lib/status.mjs');
      const registry = readRegistry(root);
      const unknown = rest.filter((id) => !registry.projects.some((project) => project.id === id));
      if (unknown.length) fail(`Not a registered project: ${unknown.join(', ')}.`);
      let result;
      try {
        result = collectStatus(registry, ghApi(), rest);
      } catch (error) {
        if (error instanceof ApiError) fail(error.message);
        throw error;
      }
      if (values.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      console.log(formatStatus(result.projects, result.pulls));
      if (result.warnings.length) console.log(`\n${result.warnings.join('\n')}`);
      return;
    }
    case 'templates': {
      const { listTemplates, readTemplate } = await import('./lib/scaffold.mjs');
      const templates = listTemplates(root);
      const width = Math.max(...templates.map((template) => template.length)) + 2;
      for (const template of templates) {
        console.log(`${template.padEnd(width)}${readTemplate(root, template).description}`);
      }
      return;
    }
    case 'new': {
      const { scaffold, readTemplate } = await import('./lib/scaffold.mjs');
      /** @type {{ id?: string, template?: string, name?: string, description?: string, marketplace?: boolean }} */
      let options = { id: rest[0], template: values.template, name: values.name, description: values.description, marketplace: values.marketplace };
      if (interactive) {
        const { askForNewProject } = await import('./lib/prompt.mjs');
        const answers = await askForNewProject(root, options);
        if (!answers) {
          console.log('Nothing was created.');
          return;
        }
        options = answers;
      }
      const { id } = options;
      if (!id) fail('new needs a folder name, for example: node tools/viper.mjs new weather-mcp');
      const template = options.template ?? 'mcp-server';
      const { created, changed } = scaffold(root, { ...options, id, template });
      console.log(`\nCreated ${id}/ from the ${template} template.\n`);
      console.log(`New files: ${created.length} (${created.filter((file) => !file.startsWith(`${id}/`)).join(', ')} and ${id}/)`);
      console.log(`Updated: ${changed.join(', ')}\n`);
      console.log('Next:');
      for (const step of readTemplate(root, template).next ?? []) console.log(`  ${step.replaceAll('{{id}}', id)}`);
      console.log('  node tools/viper.mjs check');
      return;
    }
    default:
      fail(`Unknown command ${command}.\n\n${HELP}`);
  }
}

main().catch((error) => {
  // The commands that read YAML import the tooling's one dependency lazily, so the rest work without npm ci.
  if (error?.code === 'ERR_MODULE_NOT_FOUND' && /'yaml'/.test(String(error.message))) {
    fail(`${command} needs the tooling's dependencies: run npm ci in tools/ first.`);
  }
  fail(error instanceof Error ? error.message : String(error));
});
