// The parts of the root README.md generated from tools/projects.json, each between two markers: the project table
// and the commands that check each project locally.
/** @typedef {import('./registry.mjs').Registry} Registry */

const GENERATED_BY = 'generated from tools/projects.json by `node tools/viper.mjs readme --write`';

/**
 * @typedef {object} Section
 * @property {string} name
 * @property {string} start
 * @property {string} end
 * @property {(registry: Registry) => string} render
 */

/** @type {Section[]} */
export const SECTIONS = [
  {
    name: 'project table',
    start: `<!-- projects:start (${GENERATED_BY}) -->`,
    end: '<!-- projects:end -->',
    render: renderTable,
  },
  {
    name: 'project commands',
    start: `<!-- commands:start (${GENERATED_BY}) -->`,
    end: '<!-- commands:end -->',
    render: renderCommands,
  },
];

/** @param {Registry} registry */
export function renderTable(registry) {
  const base = `https://github.com/${registry.repository}/actions/workflows`;
  const rows = registry.projects.map((project) => {
    const badge = `[![${project.id}](${base}/${project.workflow}/badge.svg?branch=main&event=push)](${base}/${project.workflow}?query=branch%3Amain)`;
    return `| [\`${project.id}/\`](${project.id}) | **${project.name}**: ${project.summary} | ${project.stack} | ${project.license} | ${badge} |`;
  });
  return ['| Folder | Project | Stack | License | Checks on main |', '| --- | --- | --- | --- | --- |', ...rows].join('\n');
}

/** One line per project: `cd <folder> && <verify commands>`, aligned. @param {Registry} registry */
export function renderCommands(registry) {
  const width = Math.max(...registry.projects.map((project) => project.id.length));
  const lines = registry.projects.map((project) => `cd ${project.id.padEnd(width)} && ${project.verify.join(' && ')}`);
  return ['```text', ...lines, '```'].join('\n');
}

/**
 * The README with every generated section rewritten, the sections whose markers are missing and those that changed.
 * @param {string} readme
 * @param {Registry} registry
 * @returns {{ text: string, missing: string[], changed: string[] }}
 */
export function withGenerated(readme, registry) {
  let text = readme;
  /** @type {string[]} */
  const missing = [];
  /** @type {string[]} */
  const changed = [];
  for (const section of SECTIONS) {
    const start = text.indexOf(section.start);
    const end = text.indexOf(section.end);
    if (start === -1 || end === -1 || end < start) {
      missing.push(section.name);
      continue;
    }
    const updated = `${text.slice(0, start + section.start.length)}\n${section.render(registry)}\n${text.slice(end)}`;
    if (updated !== text) changed.push(section.name);
    text = updated;
  }
  return { text, missing, changed };
}
