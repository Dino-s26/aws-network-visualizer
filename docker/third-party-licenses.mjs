// Collects the licence and NOTICE files of every runtime package into one text file,
// so the image ships them next to the built bundle. Runs in the build stage.
//
//   node third-party-licenses.mjs <app dir> <output file> [extra dev package ...]
//
// The package list comes from package-lock.json (everything not marked as dev), plus the
// named dev packages whose code still ends up in the bundle. No dependencies.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [appDir, outFile, ...extra] = process.argv.slice(2);
if (!appDir || !outFile) throw new Error('usage: third-party-licenses.mjs <app dir> <output file> [extra ...]');

const lock = JSON.parse(readFileSync(join(appDir, 'package-lock.json'), 'utf8'));
const extraPaths = new Set(extra.map((name) => `node_modules/${name}`));
for (const path of extraPaths) {
  if (!lock.packages[path]) throw new Error(`not in package-lock.json: ${path}`);
}

const isNoticeFile = (name) => /^(licen[cs]e|copying|notice)/i.test(name) && !/\.([cm]?[jt]sx?|json)$/i.test(name);

const packages = [];
const withoutFile = [];
const texts = new Map(); // text -> the packages that ship it, so each text is printed once

for (const [path, meta] of Object.entries(lock.packages).sort(([a], [b]) => a.localeCompare(b))) {
  if (!path.startsWith('node_modules/') || (meta.dev && !extraPaths.has(path))) continue;
  const dir = join(appDir, path);
  if (!existsSync(dir)) {
    if (meta.optional || meta.devOptional) continue; // e.g. a package for another platform
    throw new Error(`${path} is not installed: run npm ci first`);
  }
  const id = `${path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)}@${meta.version}`;
  packages.push(`${id}  ${meta.license ?? 'no licence declared'}`);

  const files = readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && isNoticeFile(f.name))
    .map((f) => f.name)
    .sort();
  if (files.length === 0) withoutFile.push(id);
  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim();
    texts.set(text, [...(texts.get(text) ?? []), `${id} (${file})`]);
  }
}

const rule = '='.repeat(72);
const out = [
  'Third-party software in Network Visualizer for AWS',
  '',
  ...packages,
  ...(withoutFile.length
    ? ['', 'No licence file in the published package (the licence listed above applies):', ...withoutFile]
    : []),
  ...[...texts].flatMap(([text, users]) => ['', rule, ...users, rule, '', text]),
  '',
].join('\n');
writeFileSync(outFile, out);

console.log(
  `third-party licences: ${packages.length} packages, ${texts.size} texts, ` +
    `${Math.ceil(Buffer.byteLength(out) / 1024)} KB`,
);
if (withoutFile.length) console.log(`without a licence file: ${withoutFile.join(', ')}`);
