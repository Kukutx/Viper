// Builds what the plugin runs, into dist/:
// - view.html: the view, with its script and styles inlined, since hosts load a UI resource as one HTML document;
// - server.mjs: the server and its dependencies in one file that runs with Node alone, so hosts that install the
//   folder as a Claude Code plugin need no `npm install`;
// - THIRD_PARTY_LICENSES.txt: the licenses of the packages bundled into either, since both redistribute their code.
// `--view` builds only the view, which the tests and `npm run dev` need.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const viewOnly = process.argv.includes('--view');
fs.mkdirSync('dist', { recursive: true });

// 1. The view.
const view = await build({
  entryPoints: { app: 'src/view/app.ts', styles: 'src/view/app.css' },
  outdir: 'dist',
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
});
const output = (extension) => {
  const file = view.outputFiles.find((item) => item.path.endsWith(extension));
  if (!file) throw new Error(`esbuild wrote no ${extension} file for the view.`);
  return file.text;
};
// A literal "</script" inside the script would end the inline element early.
const script = output('.js').replaceAll('</script', '<\\/script');
const styles = output('.css');
const page = fs
  .readFileSync('src/view/index.html', 'utf8')
  .replace(/^\s*<!-- npm run build puts the bundled (?:styles|script) here -->\n/gm, '')
  .replace('<link rel="stylesheet" href="./app.css" />', () => `<style>${styles}</style>`)
  .replace('<script type="module" src="./app.ts"></script>', () => `<script type="module">${script}</script>`);
if (/\s(?:src|href)="\.\//.test(page)) throw new Error('src/view/index.html still links a local file: inline it in scripts/build.mjs.');
fs.writeFileSync('dist/view.html', page);
console.log(`dist/view.html: ${(Buffer.byteLength(page) / 1024).toFixed(0)} KB`);
if (viewOnly) process.exit(0);

// 2. The server.
const outfile = 'dist/server.mjs';
const server = await build({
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
console.log(`${outfile}: ${(fs.statSync(outfile).size / 1024).toFixed(0)} KB`);

// 3. The licenses of everything bundled.
/** The folder of each package whose files went into a bundle. */
const packages = new Map();
for (const input of [...Object.keys(view.metafile.inputs), ...Object.keys(server.metafile.inputs)]) {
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
  `dist/server.mjs and dist/view.html contain the following packages.\n\n${notices.join('\n')}`.replace(/\r\n/g, '\n'),
);
console.log(`dist/THIRD_PARTY_LICENSES.txt: ${packages.size} bundled packages`);
