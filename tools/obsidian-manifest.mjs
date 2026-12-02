#!/usr/bin/env node
// Obsidian reads a community plugin's manifest.json and versions.json from the root of the repository the plugin is
// registered with. DevMate's are in devmate/; the copies at the root of Viper must be the same files.
// node tools/obsidian-manifest.mjs           fails when a root copy differs from devmate/
// node tools/obsidian-manifest.mjs --write   copies them from devmate/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const write = process.argv.includes('--write');
const stale = [];
for (const name of ['manifest.json', 'versions.json']) {
  const source = fs.readFileSync(path.join(root, 'devmate', name));
  const target = path.join(root, name);
  if (fs.existsSync(target) && fs.readFileSync(target).equals(source)) continue;
  if (write) fs.writeFileSync(target, source);
  else stale.push(name);
}
if (stale.length) {
  console.error(`${stale.join(' and ')} at the repository root differ from devmate/. Run: node tools/obsidian-manifest.mjs --write`);
  process.exit(1);
}
console.log(write ? 'The root copies match devmate/.' : 'The root manifest.json and versions.json match devmate/.');
