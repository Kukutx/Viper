// The project table of the root README.md, generated from tools/projects.json between two markers.
export const START = '<!-- projects:start (generated from tools/projects.json by `node tools/viper.mjs readme --write`) -->';
export const END = '<!-- projects:end -->';

/** @param {import('./registry.mjs').Registry} registry */
export function renderTable(registry) {
  const base = `https://github.com/${registry.repository}/actions/workflows`;
  const rows = registry.projects.map((project) => {
    const badge = `[![${project.id}](${base}/${project.workflow}/badge.svg?branch=main&event=push)](${base}/${project.workflow}?query=branch%3Amain)`;
    return `| [\`${project.id}/\`](${project.id}) | **${project.name}**: ${project.summary} | ${project.stack} | ${project.license} | ${badge} |`;
  });
  return ['| Folder | Project | Stack | License | Checks on main |', '| --- | --- | --- | --- | --- |', ...rows].join('\n');
}

/**
 * The README with its table replaced, or null when the markers are missing.
 * @param {string} readme
 * @param {import('./registry.mjs').Registry} registry
 */
export function withTable(readme, registry) {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start === -1 || end === -1 || end < start) return null;
  return `${readme.slice(0, start + START.length)}\n${renderTable(registry)}\n${readme.slice(end)}`;
}
