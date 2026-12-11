#!/usr/bin/env node
// CI (repository.yml): make a project from every template in this checkout, as `node tools/viper.mjs new` does for a
// person, then run the template's own verification in it. The checkout is thrown away afterwards; run this locally
// only in a scratch copy of the repository.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { DEFAULT_ROOT } from '../lib/registry.mjs';
import { listTemplates, readTemplate } from '../lib/scaffold.mjs';

const root = DEFAULT_ROOT;
const viper = path.join(root, 'tools/viper.mjs');
/** @param {string} title */
const group = (title) => process.env.GITHUB_ACTIONS === 'true' && console.log(`::group::${title}`);
const endGroup = () => process.env.GITHUB_ACTIONS === 'true' && console.log('::endgroup::');

const templates = listTemplates(root);
if (templates.length === 0) throw new Error('tools/templates has no templates.');
for (const template of templates) {
  const manifest = readTemplate(root, template);
  const id = `ci-${template}`;
  group(`${template}: node tools/viper.mjs new ${id}`);
  const args = [viper, 'new', id, '--template', template, '--description', `Made from the ${template} template in CI.`];
  if (manifest.claudePlugin) args.push('--marketplace');
  execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  endGroup();
  for (const command of manifest.verify ?? []) {
    group(`${template}: ${command}`);
    execFileSync(command, { cwd: path.join(root, id), stdio: 'inherit', shell: true });
    endGroup();
  }
  console.log(`${template}: a new project builds and passes its checks.`);
}
