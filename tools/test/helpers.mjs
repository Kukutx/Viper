import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { DEFAULT_ROOT, readRegistry } from '../lib/registry.mjs';

/**
 * A scratch copy of the repository, small enough for tests: every root file, and of each project only what the
 * root checks read (its top-level files, its plugin manifests, its Markdown, which root documents link to, and the
 * files of the folders that Dependabot updates).
 * It is not a Git checkout.
 */
export function copyRepository() {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'viper-test-'));
  const projects = new Set(readRegistry().projects.map((project) => project.id));
  const updated = new Set(
    (parse(fs.readFileSync(path.join(DEFAULT_ROOT, '.github/dependabot.yml'), 'utf8')).updates ?? [])
      .flatMap((/** @type {{ directory?: string, directories?: string[] }} */ update) => [update.directory, ...(update.directories ?? [])])
      .filter(Boolean)
      .map((/** @type {string} */ directory) => String(directory).replace(/^\/+|\/+$/g, '')),
  );
  const skip = new Set(['.git', 'node_modules', 'dist', '.venv', '__pycache__', '.pytest_cache', '.ruff_cache', '.mypy_cache']);
  /** @param {string} relative */
  const walk = (relative) => {
    for (const entry of fs.readdirSync(path.join(DEFAULT_ROOT, relative), { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      const [top = ''] = child.split('/');
      const inProject = projects.has(top);
      if (entry.isDirectory()) {
        walk(child);
        continue;
      }
      const depth = child.split('/').length;
      const needed =
        depth <= 2 ||
        updated.has(relative) ||
        child.includes('/.claude-plugin/') ||
        entry.name === 'plugin.json' ||
        entry.name.endsWith('.md');
      if (inProject && !needed) continue;
      fs.mkdirSync(path.join(target, relative), { recursive: true });
      fs.copyFileSync(path.join(DEFAULT_ROOT, child), path.join(target, child));
    }
  };
  walk('');
  return { root: target, remove: () => fs.rmSync(target, { recursive: true, force: true }) };
}

/** @param {string} root @param {string} file @param {(text: string) => string} change */
export function edit(root, file, change) {
  const full = path.join(root, file);
  fs.writeFileSync(full, change(fs.readFileSync(full, 'utf8')));
}
