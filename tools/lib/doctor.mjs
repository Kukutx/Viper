// `node tools/viper.mjs doctor`: whether this machine has the tools each project needs, in the versions it asks for.
// What a project needs is read from what it already declares: package.json engines and packageManager, lockfiles,
// pyproject.toml requires-python, a Dockerfile, and the commands of its `verify` list in tools/projects.json.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** @typedef {import('./registry.mjs').Registry} Registry */
/** @typedef {'npm' | 'pep440'} Dialect */
/** @typedef {{ range?: string, dialect?: Dialect, source: string }} Need */
/**
 * @typedef {{ tool: string, optional: boolean, needs: Map<string, Need>, callsPython?: boolean }} Requirement needs are
 *   keyed by who needs it; callsPython when a verify command starts with `python` itself
 */
/** @typedef {{ tool: string, version: string | null, command: string | null }} Found */
/** @typedef {{ tool: string, optional: boolean, wanted: string, users: string[], found: Found, ok: boolean, problems: string[] }} Row */

/** Commands that start a verify step, and the tool each one needs. */
const COMMAND_TOOLS = new Map([
  ['node', 'node'],
  ['npm', 'npm'],
  ['npx', 'npm'],
  ['pnpm', 'pnpm'],
  ['corepack', 'node'],
  ['python', 'python'],
  ['python3', 'python'],
  ['py', 'python'],
  ['uv', 'uv'],
  ['uvx', 'uv'],
  ['docker', 'docker'],
  ['git', 'git'],
]);

/** How to ask each tool for its version; python is tried under the names projects use for it. */
const PROBES = {
  node: [['node', '--version']],
  npm: [['npm', '--version']],
  pnpm: [['pnpm', '--version']],
  python: [
    ['python', '--version'],
    ['python3', '--version'],
    ['py', '--version'],
  ],
  uv: [['uv', '--version']],
  docker: [['docker', '--version']],
  git: [['git', '--version']],
};

const HINTS = {
  node: 'install Node.js from https://nodejs.org (the active LTS release)',
  npm: 'npm comes with Node.js',
  pnpm:
    process.platform === 'win32'
      ? 'run corepack enable in a terminal opened as administrator; it installs the pnpm version the project names in packageManager'
      : 'run corepack enable, which installs the pnpm version the project names in packageManager',
  python: 'install Python from https://www.python.org, or use uv python install',
  uv: 'install uv: https://docs.astral.sh/uv/getting-started/installation/',
  docker: 'only needed to build container images: https://docs.docker.com/get-started/get-docker/',
  git: 'install Git from https://git-scm.com',
};

// ---------------------------------------------------------------------------------------------------------------
// Versions and ranges

/** The first version number in a tool's output: `v26.1.0`, `Python 3.12.3`, `uv 0.9.2 (abc 2026-01-01)`. */
export function parseVersion(/** @type {string} */ text) {
  const match = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(text);
  return match ? [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)] : null;
}

/** @param {number[]} a @param {number[]} b */
function compare(a, b) {
  for (let i = 0; i < 3; i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

/**
 * One comparator against a version: `>=1.2`, `<4`, `^24.1.0`, `~1.2.3`, `1.x`, `==3.12.*`, `~=3.12`, `!=3.13`.
 * @param {number[]} version @param {string} comparator @param {Dialect} dialect
 */
function meets(version, comparator, dialect) {
  const match = /^(\^|~=|~|>=|<=|>|<|===|==|!=|=)?\s*v?([\d.x*]+)$/.exec(comparator.trim());
  if (!match) throw new Error(`cannot read the version requirement "${comparator}"`);
  const operator = match[1] ?? (dialect === 'npm' ? '=' : '==');
  const text = match[2] ?? '';
  const parts = text.split('.').filter((part) => part !== 'x' && part !== '*').map(Number);
  const target = [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  const wildcard = parts.length < text.split('.').length || (dialect === 'npm' && parts.length < 3 && (operator === '=' || operator === '=='));
  /** Same leading parts as the target, for `1.x`, `==3.12.*` and npm's bare `1.2`. */
  const prefix = () => parts.every((part, index) => version[index] === part);
  switch (operator) {
    case '>=':
      return compare(version, target) >= 0;
    case '>':
      return compare(version, target) > 0;
    case '<=':
      return compare(version, target) <= 0;
    case '<':
      return compare(version, target) < 0;
    case '!=':
      return wildcard ? !prefix() : compare(version, target) !== 0;
    case '^': {
      if (compare(version, target) < 0) return false;
      const significant = target.findIndex((part) => part !== 0);
      const keep = significant === -1 ? parts.length : significant + 1;
      return target.slice(0, keep).every((part, index) => version[index] === part);
    }
    case '~':
      return compare(version, target) >= 0 && version[0] === target[0] && (parts.length < 2 || version[1] === target[1]);
    case '~=': {
      // PEP 440: ~=3.12 means >=3.12, ==3.*; ~=3.12.1 means >=3.12.1, ==3.12.*.
      const fixed = parts.slice(0, Math.max(1, parts.length - 1));
      return compare(version, target) >= 0 && fixed.every((part, index) => version[index] === part);
    }
    default:
      return wildcard ? prefix() : compare(version, target) === 0;
  }
}

/**
 * Whether a version satisfies a requirement: an npm range (`>=22.18`, `^11.7.0`, `>=20 <23 || >=24`) or a PEP 440
 * specifier set (`>=3.11`, `>=3.11,<4`, `~=3.12`).
 * @param {string} version @param {string} range @param {Dialect} dialect
 */
export function satisfies(version, range, dialect) {
  const parsed = parseVersion(version);
  if (!parsed) return false;
  if (dialect === 'pep440') return range.split(',').every((part) => !part.trim() || meets(parsed, part, 'pep440'));
  return range.split('||').some((alternative) => {
    // `>= 1.2` is one comparator: join an operator to the version that follows it.
    const comparators = alternative.trim().replace(/([<>=^~]+)\s+/g, '$1').split(/\s+/).filter(Boolean);
    return comparators.length === 0 || comparators.every((comparator) => comparator === '*' || meets(parsed, comparator, 'npm'));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// What the projects need

/** @param {string} root @param {string} file */
function readText(root, file) {
  const full = path.join(root, file);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
}

/**
 * @param {string} root
 * @param {Registry} registry
 * @param {string[]} ids the projects to look at; the root tooling is always included
 * @returns {Requirement[]}
 */
export function collectRequirements(root, registry, ids) {
  /** @type {Map<string, Requirement>} */
  const requirements = new Map();
  /** @param {string} tool @param {string} user @param {Omit<Need, 'source'> & { source: string }} need @param {boolean} [optional] */
  const add = (tool, user, need, optional = false) => {
    const entry = requirements.get(tool) ?? { tool, optional, needs: new Map() };
    entry.optional &&= optional;
    const previous = entry.needs.get(user);
    if (!previous?.range) entry.needs.set(user, need);
    requirements.set(tool, entry);
  };

  /** @param {string} user @param {string} folder @param {string[]} commands */
  const fromFolder = (user, folder, commands) => {
    const packageText = readText(root, `${folder}/package.json`);
    if (packageText) {
      const manifest = JSON.parse(packageText);
      add('node', user, { range: manifest.engines?.node, dialect: 'npm', source: `${folder}/package.json engines.node` });
      // corepack may append the archive's hash: pnpm@11.7.0+sha512.<hex>.
      const manager = /^(npm|pnpm)@(\d[\w.-]*)(?:\+.*)?$/.exec(manifest.packageManager ?? '');
      if (manager?.[1] && manager[2]) {
        add(manager[1], user, { range: `^${manager[2]}`, dialect: 'npm', source: `${folder}/package.json packageManager` });
      }
    }
    if (readText(root, `${folder}/package-lock.json`) !== null) add('npm', user, { source: `${folder}/package-lock.json` });
    if (readText(root, `${folder}/pnpm-lock.yaml`) !== null) add('pnpm', user, { source: `${folder}/pnpm-lock.yaml` });
    const pyproject = readText(root, `${folder}/pyproject.toml`);
    if (pyproject) {
      const requiresPython = /^requires-python\s*=\s*["']([^"']+)["']/m.exec(pyproject)?.[1];
      add('python', user, { range: requiresPython, dialect: 'pep440', source: `${folder}/pyproject.toml requires-python` });
    }
    if (readText(root, `${folder}/uv.lock`) !== null) add('uv', user, { source: `${folder}/uv.lock` });
    if (readText(root, `${folder}/Dockerfile`) !== null) add('docker', user, { source: `${folder}/Dockerfile` }, true);
    for (const command of commands) {
      const first = command.trim().split(/\s+/).find((word) => !/^\w+=/.test(word)) ?? '';
      const tool = COMMAND_TOOLS.get(first);
      if (tool) add(tool, user, { source: `verify: ${command}` });
      if (first === 'python') {
        const entry = requirements.get('python');
        if (entry) entry.callsPython = true;
      }
    }
  };

  fromFolder('tools', 'tools', []);
  add('git', 'tools', { source: 'the root tooling reads the repository with Git' });
  for (const project of registry.projects.filter((candidate) => ids.includes(candidate.id))) {
    fromFolder(project.id, project.id, project.verify);
  }
  return [...requirements.values()];
}

// ---------------------------------------------------------------------------------------------------------------
// What this machine has

/** @param {string} tool @returns {Found} */
export function probe(tool) {
  for (const [command, ...args] of PROBES[/** @type {keyof typeof PROBES} */ (tool)] ?? [[tool, '--version']]) {
    if (!command) continue;
    try {
      const output = execFileSync(command, args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 15_000,
        // npm and pnpm are .cmd files on Windows, which only a shell runs.
        shell: process.platform === 'win32',
      });
      const version = parseVersion(output);
      if (version) return { tool, version: version.join('.'), command };
    } catch {
      // Not installed under this name; try the next.
    }
  }
  return { tool, version: null, command: null };
}

/**
 * @param {Requirement[]} requirements
 * @param {(tool: string) => Found} [find] how to look a tool up, replaceable in tests
 * @returns {Row[]}
 */
export function diagnose(requirements, find = probe) {
  return requirements.map(({ tool, optional, needs, callsPython }) => {
    const found = find(tool);
    const ranges = [...needs.entries()].filter(([, need]) => need.range);
    /** @type {string[]} */
    const problems = [];
    if (!found.version) {
      if (!optional) problems.push(`not found: ${HINTS[/** @type {keyof typeof HINTS} */ (tool)] ?? `install ${tool}`}`);
    } else {
      for (const [user, need] of ranges) {
        if (need.range && !satisfies(found.version, need.range, need.dialect ?? 'npm')) {
          problems.push(`${user} wants ${need.range} (${need.source})`);
        }
      }
      // A verify command that calls `python` fails where only `python3` (most macOS and Linux systems) or only the
      // py launcher (Windows) answers.
      if (tool === 'python' && callsPython && found.command !== 'python') {
        problems.push(
          found.command === 'py'
            ? 'verify commands call python, but only the py launcher answers: reinstall Python with "Add python.exe to PATH" ticked, or turn off the python app execution alias that opens the Microsoft Store'
            : `verify commands call python, but only ${found.command} is installed: activate a virtual environment, or alias python to ${found.command}`,
        );
      }
    }
    return {
      tool,
      optional,
      wanted: [...new Set(ranges.map(([, need]) => need.range))].join(' and ') || 'any',
      users: [...needs.keys()],
      found,
      ok: problems.length === 0,
      problems,
    };
  });
}

/** @param {Row[]} rows */
export function formatReport(rows) {
  const table = [['', 'Tool', 'Needed by', 'Wants', 'Found']];
  for (const row of rows) {
    const mark = row.ok ? (row.found.version ? '✓' : '·') : '✗';
    const found = row.found.version ? `${row.found.version}${row.found.command && row.found.command !== row.tool ? ` (${row.found.command})` : ''}` : row.optional ? 'not installed (optional)' : 'not installed';
    table.push([mark, row.tool, row.users.join(', '), row.wanted, found]);
  }
  const widths = (table[0] ?? []).map((_, column) => Math.max(...table.map((line) => (line[column] ?? '').length)));
  const lines = table.map((line) => line.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('  ').trimEnd());
  const problems = rows.flatMap((row) => row.problems.map((problem) => `  ${row.tool}: ${problem}`));
  return [...lines, ...(problems.length ? ['', 'To fix:', ...problems] : [])].join('\n');
}
