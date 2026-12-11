#!/usr/bin/env node
// Root tooling of the Viper monorepo. Run `node tools/viper.mjs help` for the commands.
// `list`, `changed` and `readme` need nothing but Node; `check` and `new` need `npm ci` in tools/ first.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_ROOT, readRegistry } from './lib/registry.mjs';
import { changedProjects, parseFileList } from './lib/changed.mjs';
import { renderTable, withTable } from './lib/readme.mjs';

const HELP = `Usage: node tools/viper.mjs <command> [options]

Commands
  list                         The registered projects, one per line.
  check [--fix]                Check that the repository agrees with tools/projects.json and the root conventions.
                               --fix rewrites what is generated (the README project table) instead of failing on it.
  changed --files <file|->     For files changed by a pull request, one path per line, print <project>=true|false
                               for every project, in the format of $GITHUB_OUTPUT.
  readme [--write]             Print the README project table, or write it into README.md.
  new <folder> [options]       Create a project from a template and wire it into the repository.
      --template <name>        Template in tools/templates (default: mcp-server).
      --name <text>            Display name (default: from the folder name).
      --description <text>     One-line summary for the README table and the package.
      --marketplace            Also list it in the Claude Code marketplace (.claude-plugin/marketplace.json).
  templates                    The templates that new can use.

Options
  --root <dir>                 Work on another checkout of the repository (default: the one this file is in).`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    root: { type: 'string' },
    fix: { type: 'boolean', default: false },
    write: { type: 'boolean', default: false },
    files: { type: 'string' },
    template: { type: 'string', default: 'mcp-server' },
    name: { type: 'string' },
    description: { type: 'string' },
    marketplace: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const root = path.resolve(values.root ?? DEFAULT_ROOT);
const [command = 'help', ...rest] = positionals;
const annotate = process.env.GITHUB_ACTIONS === 'true';

/** @param {string} message */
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
      for (const project of readRegistry(root).projects) {
        console.log(`${project.id.padEnd(16)} ${project.name} (${project.stack}; ${project.license})`);
      }
      return;
    }
    case 'changed': {
      if (!values.files) fail('changed needs --files <file>, or --files - to read standard input.');
      const text = values.files === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(values.files, 'utf8');
      for (const [id, changed] of changedProjects(readRegistry(root), parseFileList(text))) {
        console.log(`${id}=${changed}`);
      }
      return;
    }
    case 'readme': {
      const registry = readRegistry(root);
      const file = path.join(root, 'README.md');
      const updated = withTable(fs.readFileSync(file, 'utf8'), registry);
      if (updated === null) fail('README.md has no project table markers.');
      if (values.write) {
        fs.writeFileSync(file, updated);
        console.log('README.md: project table written from tools/projects.json.');
      } else {
        console.log(renderTable(registry));
      }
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
      const [id] = rest;
      if (!id) fail('new needs a folder name, for example: node tools/viper.mjs new weather-mcp');
      const { scaffold, readTemplate } = await import('./lib/scaffold.mjs');
      const { created, changed } = scaffold(root, {
        id,
        template: values.template,
        name: values.name,
        description: values.description,
        marketplace: values.marketplace,
      });
      console.log(`Created ${id}/ from the ${values.template} template.\n`);
      console.log(`New files: ${created.length} (${created.filter((file) => !file.startsWith(`${id}/`)).join(', ')} and ${id}/)`);
      console.log(`Updated: ${changed.join(', ')}\n`);
      console.log('Next:');
      for (const step of readTemplate(root, values.template).next ?? []) console.log(`  ${step.replaceAll('{{id}}', id)}`);
      console.log('  node tools/viper.mjs check');
      return;
    }
    default:
      fail(`Unknown command ${command}.\n\n${HELP}`);
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
