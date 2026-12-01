// Release-artifact provenance gate.
//
// The gate compares an extracted package directory with the final source tree
// it claims to come from. These tests use synthetic fixtures only: no real
// DSH_HOME, credential, profile, session index, or network access is involved.
// Every directory is created under SESSIONFLOW_TEST_TMPDIR when set, and is
// removed when this file finishes.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/check-release-artifact.mjs', import.meta.url));
const TMP_BASE = process.env.SESSIONFLOW_TEST_TMPDIR
  ? mkdtempSync(join(resolve(process.env.SESSIONFLOW_TEST_TMPDIR), 'sf-artifact-'))
  : mkdtempSync(join(tmpdir(), 'sf-artifact-'));

after(() => {
  rmSync(TMP_BASE, { recursive: true, force: true });
});

function fixture() {
  const dir = mkdtempSync(join(TMP_BASE, 'case-'));
  const src = join(dir, 'source');
  const pkg = join(dir, 'package');
  mkdirSync(join(src, 'lib'), { recursive: true });
  mkdirSync(join(pkg, 'lib'), { recursive: true });

  const README = '# dsh-sessionflow\n\nCurrent release v1.4.1 / Core v1.6.3\n';
  const README_ZH = '# dsh-sessionflow\n\n当前版本 v1.4.1 / Core v1.6.3\n';
  const PKG = JSON.stringify({ name: 'dsh-sessionflow', version: '1.4.1' }, null, 2) + '\n';
  const BRIDGE = 'export const REQUIRED_SCHEMA_VERSION = 1;\n';

  for (const root of [src, pkg]) {
    writeFileSync(join(root, 'README.md'), README);
    writeFileSync(join(root, 'README.zh-CN.md'), README_ZH);
    writeFileSync(join(root, 'package.json'), PKG);
    writeFileSync(join(root, 'lib', 'bridge.js'), BRIDGE);
  }
  return { src, pkg };
}

function run(pkg: string, src: string) {
  const r = spawnSync(process.execPath, [SCRIPT, '--package-dir', pkg, '--repo-root', src], {
    encoding: 'utf8',
  });
  assert.ok(r.stdout, `gate produced no stdout: ${r.stderr}`);
  return { status: r.status, report: JSON.parse(r.stdout) };
}

test('release artifact gate passes when packaged docs and code match final source', () => {
  const { src, pkg } = fixture();
  const { status, report } = run(pkg, src);
  assert.equal(status, 0);
  assert.equal(report.ok, true);
  assert.deepEqual(report.checks.map((c: { status: string }) => c.status),
    ['MATCH', 'MATCH', 'MATCH', 'MATCH']);
});

test('release artifact gate rejects a prep-candidate README in the packaged artifact', () => {
  const { src, pkg } = fixture();
  writeFileSync(join(pkg, 'README.md'),
    '# dsh-sessionflow\n\nCurrent release v1.4.0 / Core v1.6.2\n');
  const { status, report } = run(pkg, src);
  assert.equal(status, 1);
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /README\.md: packaged README differs/);
});

test('release artifact gate rejects a packaged version mismatch', () => {
  const { src, pkg } = fixture();
  writeFileSync(join(pkg, 'package.json'),
    JSON.stringify({ name: 'dsh-sessionflow', version: '1.4.0' }, null, 2) + '\n');
  const { status, report } = run(pkg, src);
  assert.equal(status, 1);
  assert.match(report.errors.join('\n'), /package\.json: packaged .* != source/);
});

test('release artifact gate rejects stale compiled bridge code', () => {
  const { src, pkg } = fixture();
  writeFileSync(join(pkg, 'lib', 'bridge.js'),
    'export const REQUIRED_SCHEMA_VERSION = 0;\n');
  const { status, report } = run(pkg, src);
  assert.equal(status, 1);
  assert.match(report.errors.join('\n'), /lib\/bridge\.js: packaged bridge differs/);
});
