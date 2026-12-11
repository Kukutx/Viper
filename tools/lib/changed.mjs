// Which projects a set of changed files touches: the routing of viper.yml, which runs a project's checks on a pull
// request only when the pull request touches one of that project's paths.
import { matchesAny } from './glob.mjs';

/**
 * @param {import('./registry.mjs').Registry} registry
 * @param {string[]} files paths relative to the repository root
 * @returns {Map<string, boolean>}
 */
export function changedProjects(registry, files) {
  const everything = files.some((file) => matchesAny(registry.shared, file));
  return new Map(
    registry.projects.map((project) => [
      project.id,
      everything || files.some((file) => matchesAny(project.paths, file)),
    ]),
  );
}

/** One path per line, as `gh api .../pulls/N/files` and `git diff --name-only` print them. @param {string} text */
export function parseFileList(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
