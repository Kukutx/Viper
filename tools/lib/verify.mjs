// `node tools/viper.mjs verify`: run the local checks that tools/projects.json lists for each project, in its folder,
// for the projects a branch changed or for the ones named. The same commands appear in the root README.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { changedProjects } from './changed.mjs';

/** @typedef {import('./registry.mjs').Registry} Registry */
/** @typedef {import('./registry.mjs').Project} Project */
/** @typedef {{ id: string, ok: boolean, failed?: string, seconds: number }} Outcome */

/** @param {string} root @param {string[]} args */
function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * Files changed on this branch since it left `base`, committed or not, including new files Git does not ignore.
 * @param {string} root @param {string} base
 */
export function changedFiles(root, base) {
  let mergeBase;
  try {
    mergeBase = git(root, ['merge-base', base, 'HEAD']).trim();
  } catch {
    throw new Error(`Git cannot find ${base}. Fetch it first (git fetch origin main), or pass --base <ref>.`);
  }
  // -z keeps names as they are (no quoting of non-ASCII names); --no-renames lists both sides of a move, as the pull
  // request routing does with previous_filename.
  /** @param {string} output */
  const names = (output) => output.split('\0').filter(Boolean);
  const files = new Set([
    ...names(git(root, ['diff', '--name-only', '--no-renames', '-z', mergeBase])),
    ...names(git(root, ['ls-files', '--others', '--exclude-standard', '-z'])),
  ]);
  return [...files].sort();
}

/**
 * The projects to verify: the ones named, every project, or those the branch changed.
 * @param {Registry} registry @param {{ ids: string[], all: boolean, files: () => string[] }} choice
 * @returns {Project[]}
 */
export function selectProjects(registry, { ids, all, files }) {
  if (all) return registry.projects;
  if (ids.length) {
    const unknown = ids.filter((id) => !registry.projects.some((project) => project.id === id));
    if (unknown.length) {
      throw new Error(`Not a registered project: ${unknown.join(', ')}. Projects: ${registry.projects.map((p) => p.id).join(', ')}.`);
    }
    return registry.projects.filter((project) => ids.includes(project.id));
  }
  const changed = changedProjects(registry, files());
  return registry.projects.filter((project) => changed.get(project.id));
}

/**
 * Runs each project's commands in its folder, stopping a project at its first failing command and going on with the
 * next project.
 * @param {string} root @param {Project[]} projects @param {{ dryRun?: boolean, log?: (line: string) => void }} [options]
 * @returns {Outcome[]}
 */
export function runVerify(root, projects, { dryRun = false, log = console.log } = {}) {
  /** @type {Outcome[]} */
  const outcomes = [];
  for (const project of projects) {
    const started = performance.now();
    /** @type {Outcome} */
    const outcome = { id: project.id, ok: true, seconds: 0 };
    for (const command of project.verify) {
      log(`\n▶ ${project.id}: ${command}`);
      if (dryRun) continue;
      const result = spawnSync(command, { cwd: path.join(root, project.id), stdio: 'inherit', shell: true });
      if (result.status !== 0) {
        outcome.ok = false;
        outcome.failed = command;
        break;
      }
    }
    outcome.seconds = Math.round((performance.now() - started) / 100) / 10;
    outcomes.push(outcome);
  }
  return outcomes;
}

/** @param {Outcome[]} outcomes */
export function summarize(outcomes) {
  const width = Math.max(...outcomes.map((outcome) => outcome.id.length));
  return outcomes
    .map(({ id, ok, failed, seconds }) => `${ok ? '✓' : '✗'} ${id.padEnd(width)}  ${ok ? `passed in ${seconds}s` : `failed at: ${failed}`}`)
    .join('\n');
}
