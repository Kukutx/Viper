// The questions `node tools/viper.mjs new` asks in a terminal for whatever the command line left out.
import readline from 'node:readline/promises';
import { defaultName, listTemplates, readTemplate, validateDescription, validateId } from './scaffold.mjs';

/**
 * @typedef {object} NewProject
 * @property {string} id
 * @property {string} template
 * @property {string} [name]
 * @property {string} [description]
 * @property {boolean} marketplace
 */

/**
 * @param {string} root
 * @param {{ id?: string, template?: string, name?: string, description?: string, marketplace?: boolean }} given
 * @param {{ input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream }} [streams]
 * @returns {Promise<NewProject | null>} the answers, or null when the person declines at the end
 */
export async function askForNewProject(root, given, { input = process.stdin, output = process.stdout } = {}) {
  const rl = readline.createInterface({ input, output, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  /** @param {string} question @param {string} [fallback] */
  const ask = async (question, fallback = '') => {
    output.write(`${question}${fallback ? ` [${fallback}]` : ''}: `);
    const { value, done } = await lines.next();
    if (done) throw new Error('No answer: standard input ended.');
    return String(value).trim() || fallback;
  };
  /** @param {string} line */
  const say = (line) => output.write(`${line}\n`);

  try {
    let id = given.id ?? '';
    for (let problem = id ? validateId(root, id) : 'none yet'; problem; problem = validateId(root, id)) {
      if (id) say(`  ${problem}`);
      id = await ask('Folder name, lower-case with hyphens (for example weather-mcp)');
    }

    const templates = listTemplates(root);
    let template = given.template ?? '';
    if (!template) {
      say('\nTemplates:');
      templates.forEach((name, index) => say(`  ${index + 1}. ${name.padEnd(20)} ${readTemplate(root, name).description}`));
      while (!templates.includes(template)) {
        const answer = await ask('Template, by number or name', String(templates.indexOf('mcp-server') + 1 || 1));
        template = /^\d+$/.test(answer) ? (templates[Number(answer) - 1] ?? '') : answer;
        if (!templates.includes(template)) say(`  Choose 1 to ${templates.length}, or one of: ${templates.join(', ')}.`);
      }
    }
    const manifest = readTemplate(root, template);

    const name = given.name ?? (await ask('\nDisplay name', defaultName(id)));
    let description = given.description ?? '';
    if (!given.description) {
      for (;;) {
        description = await ask('One-line description', manifest.description);
        const problem = validateDescription(description);
        if (!problem) break;
        say(`  ${problem}`);
      }
    }
    let marketplace = Boolean(given.marketplace);
    if (manifest.claudePlugin && given.marketplace === undefined) {
      marketplace = /^y(es)?$/i.test(await ask('List it in the Claude Code marketplace of this repository? y/N', 'N'));
    }

    say(`\n  folder       ${id}/\n  template     ${template}\n  name         ${name}\n  description  ${description}`);
    if (manifest.claudePlugin) say(`  marketplace  ${marketplace ? 'yes' : 'no'}`);
    const go = await ask('Create it? Y/n', 'Y');
    if (!/^y(es)?$/i.test(go)) return null;
    return { id, template, name, description, marketplace };
  } finally {
    rl.close();
  }
}
