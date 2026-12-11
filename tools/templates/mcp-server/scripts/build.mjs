// Bundles the server and its dependencies into dist/server.mjs, one file that runs with Node alone: hosts that
// install the folder as a Claude Code plugin get no `npm install`. The licenses of the bundled packages go next to
// it in dist/THIRD_PARTY_LICENSES.txt, since the bundle redistributes their code.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const outfile = 'dist/server.mjs';
const result = await build({
  entryPoints: ['src/main.ts'],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
  // Bundled CommonJS packages may call require(); give them one.
  banner: {
    js: [
      '#!/usr/bin/env node',
      "import { createRequire as __createRequire } from 'node:module';",
      'const require = __createRequire(import.meta.url);',
    ].join('\n'),
  },
});
fs.chmodSync(outfile, 0o755);

/** The folder of each package whose files went into the bundle. */
const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input.replaceAll('\\', '/'));
  if (!match) continue;
  const folder = match[1];
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  packages.set(`${manifest.name}@${manifest.version}`, { folder, manifest });
}
const notices = [...packages.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([id, { folder, manifest }]) => {
    const file = fs.readdirSync(folder).find((name) => /^(licen[cs]e|copying)(\.|$)/i.test(name));
    const text = file ? fs.readFileSync(path.join(folder, file), 'utf8').trim() : `License: ${manifest.license ?? 'unknown'}`;
    return `${id}\n${'-'.repeat(id.length)}\n${text}\n`;
  });
fs.writeFileSync(
  'dist/THIRD_PARTY_LICENSES.txt',
  `${outfile} contains the following packages.\n\n${notices.join('\n')}`.replace(/\r\n/g, '\n'),
);
console.log(`${outfile}: ${(fs.statSync(outfile).size / 1024).toFixed(0)} KB, ${packages.size} bundled packages`);
