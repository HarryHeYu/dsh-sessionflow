#!/usr/bin/env node
// Release-artifact README provenance gate.
//
// R21.3.1 found that a two-stage release could publish a tarball built from the
// prep candidate after the final pin patch had been tagged. The functional code
// was correct, but the packaged READMEs still described the previous release.
//
// This gate compares an extracted package directory with the final source tree
// it claims to come from. It is intentionally offline: run it after `npm pack`
// (extract the tarball to a package dir), or point it at any staged package dir.
// `npm test` exercises the gate with synthetic fixtures.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const README_FILES = ['README.md', 'README.zh-CN.md'];

function sha256(buf) {
  return `sha256:${createHash('sha256').update(buf).digest('hex')}`;
}

function normalizedJs(buf) {
  // CRLF/LF differences are not semantic for compiled JS; content differences
  // are. READMEs are compared byte-for-byte because their prose is the product.
  return Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function checkArtifact({ packageDir, repoRoot }) {
  const checks = [];
  const errors = [];

  for (const rel of README_FILES) {
    const packaged = join(packageDir, rel);
    const source = join(repoRoot, rel);
    if (!existsSync(packaged) || !existsSync(source)) {
      checks.push({ file: rel, status: 'MISSING' });
      errors.push(`${rel}: packaged or source file missing`);
      continue;
    }
    const a = readFileSync(packaged);
    const b = readFileSync(source);
    const ok = a.equals(b);
    checks.push({
      file: rel,
      status: ok ? 'MATCH' : 'MISMATCH',
      packageSha256: sha256(a),
      sourceSha256: sha256(b),
    });
    if (!ok) {
      errors.push(`${rel}: packaged README differs from final source README`);
    }
  }

  const pkgPath = join(packageDir, 'package.json');
  const srcPkgPath = join(repoRoot, 'package.json');
  if (!existsSync(pkgPath) || !existsSync(srcPkgPath)) {
    checks.push({ file: 'package.json', status: 'MISSING' });
    errors.push('package.json: packaged or source file missing');
  } else {
    const p = readJson(pkgPath);
    const s = readJson(srcPkgPath);
    const ok = p.name === s.name && p.version === s.version;
    checks.push({
      file: 'package.json',
      status: ok ? 'MATCH' : 'MISMATCH',
      packageVersion: p.version,
      sourceVersion: s.version,
    });
    if (!ok) {
      errors.push(`package.json: packaged ${p.name}@${p.version} != source ${s.name}@${s.version}`);
    }
  }

  const bridgeRel = join('lib', 'bridge.js');
  const packagedBridge = join(packageDir, bridgeRel);
  const sourceBridge = join(repoRoot, bridgeRel);
  if (!existsSync(packagedBridge) || !existsSync(sourceBridge)) {
    checks.push({ file: bridgeRel.replace(/\\/g, '/'), status: 'MISSING' });
    errors.push(`${bridgeRel.replace(/\\/g, '/')}: packaged or source file missing`);
  } else {
    const a = normalizedJs(readFileSync(packagedBridge));
    const b = normalizedJs(readFileSync(sourceBridge));
    const ok = a.equals(b);
    checks.push({
      file: bridgeRel.replace(/\\/g, '/'),
      status: ok ? 'MATCH' : 'MISMATCH',
      packageSha256: sha256(a),
      sourceSha256: sha256(b),
    });
    if (!ok) {
      errors.push(`${bridgeRel.replace(/\\/g, '/')}: packaged bridge differs from final source build`);
    }
  }

  return { ok: errors.length === 0, checks, errors };
}

function main() {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const packageDir = value('--package-dir');
  const repoRoot = value('--repo-root') ?? process.cwd();
  if (!packageDir) {
    process.stderr.write(
      'usage: check-release-artifact.mjs --package-dir <extracted-package> [--repo-root <source>]\n');
    process.exitCode = 2;
    return;
  }
  const report = checkArtifact({
    packageDir: resolve(packageDir),
    repoRoot: resolve(repoRoot),
  });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
