import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const script = resolve(here, '../../../docker/third-party-licenses.mjs');
const dirs = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

// A throwaway app folder: a lock file plus the node_modules files it points at.
function fixture(packages, files) {
  const dir = mkdtempSync(join(tmpdir(), 'licences-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ packages }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

function run(dir, ...extra) {
  const out = join(dir, 'out.txt');
  const res = spawnSync(process.execPath, [script, dir, out, ...extra], { encoding: 'utf8' });
  return { status: res.status, log: res.stdout, err: res.stderr, text: res.status === 0 ? readFileSync(out, 'utf8') : '' };
}

describe('third-party-licenses.mjs', () => {
  const packages = {
    '': { name: 'app' },
    'node_modules/a': { version: '1.0.0', license: 'MIT' },
    'node_modules/@s/b': { version: '2.0.0', license: 'Apache-2.0' },
    'node_modules/bare': { version: '3.0.0', license: 'ISC' },
    'node_modules/tool': { version: '4.0.0', license: 'MIT', dev: true },
    'node_modules/css': { version: '5.0.0', license: 'MIT', dev: true },
    'node_modules/other-os': { version: '6.0.0', license: 'MIT', optional: true },
  };
  const files = {
    'node_modules/a/LICENSE': 'same text\n',
    'node_modules/a/license.js': 'code, not a licence',
    'node_modules/@s/b/LICENSE.md': 'same text\r\n',
    'node_modules/@s/b/NOTICE': 'notice of b',
    'node_modules/bare/index.js': '',
    'node_modules/tool/LICENSE': 'dev only text',
    'node_modules/css/LICENSE': 'css text',
  };

  it('collects runtime and named extra packages, printing each text once', () => {
    const r = run(fixture(packages, files), 'css');
    expect(r.status).toBe(0);
    expect(r.text.match(/same text/g)).toHaveLength(1);
    expect(r.text).toContain('a@1.0.0 (LICENSE)');
    expect(r.text).toContain('@s/b@2.0.0 (LICENSE.md)');
    expect(r.text).toContain('notice of b');
    expect(r.text).toContain('css text');
    expect(r.text).not.toContain('dev only text');
    expect(r.text).not.toContain('code, not a licence');
    expect(r.text).not.toContain('other-os');
    expect(r.log).toContain('without a licence file: bare@3.0.0');
  });

  it('fails when a runtime package is not installed', () => {
    const r = run(fixture({ 'node_modules/gone': { version: '1.0.0' } }, {}));
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('not installed');
  });

  it('fails when an extra package is not in the lock file', () => {
    const r = run(fixture({}, {}), 'nope');
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('not in package-lock.json');
  });
});
