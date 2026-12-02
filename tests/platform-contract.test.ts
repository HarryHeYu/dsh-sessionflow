/**
 * Cross-platform subprocess/argv/UTF-8/failure contract.
 *
 * Every case drives the real bridge against deterministic Node stubs placed in
 * a temp directory whose path contains spaces.  No shell is involved: the
 * bridge must pass argv arrays exactly, decode UTF-8, and map failures to the
 * same Plugin-facing categories on Windows and POSIX.
 */

// FIRST: isolate user config/home before any child spawn.
import './isolate.ts';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { VoyagerError, callOp, resetBridgeCache, runJson } from '../lib/bridge.js';

const base = process.env['SESSIONFLOW_TEST_TMPDIR'] ?? tmpdir();
const ROOT = mkdtempSync(join(base, 'session flow test '));
after(() => {
  try { rmSync(ROOT, { recursive: true, force: true }); } catch { /* best effort */ }
});

const PROBE_STUB = `
if (process.argv[2] === 'integration-info') {
  process.stdout.write(JSON.stringify({
    name: 'sessionFlow', package: 'voyager', version: '1.6.3', schema_version: 1,
    ops: ['integration_info', 'search', 'evidence_verify'], capabilities: []
  }) + '\\n');
  process.exit(0);
}
`;

function stub(name: string, body: string) {
  const file = join(ROOT, name);
  writeFileSync(file, PROBE_STUB + body, 'utf8');
  return {
    voyagerBin: process.execPath,
    voyagerArgs: [file],
    cwd: ROOT,
    timeoutMs: 120_000,
  };
}

function envelope(code: string, message: string): string {
  const payload = JSON.stringify({
    ok: false,
    error: `[${code}] ${message}`,
    error_code: code,
  });
  return `process.stdout.write(${JSON.stringify(payload + '\n')}); process.exit(2);\n`;
}

const INFO_STUB = `
const info = {
  name: 'sessionFlow', package: 'voyager', version: '1.6.3', schema_version: 1,
  ops: ['integration_info', 'search', 'evidence_verify'], capabilities: []
};
if (process.argv[2] === 'integration-info') {
  process.stdout.write(JSON.stringify(info) + '\\n');
  process.exit(0);
}
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const req = JSON.parse(input);
  const result = {
    query: req.params?.query ?? '',
    cwd: process.cwd(),
    marker: '中文 😀 session flow test',
  };
  process.stdout.write(JSON.stringify({ result }) + '\\n');
});
`;

test('argv array and spaces path round-trip UTF-8 without mojibake', async () => {
  resetBridgeCache();
  const opts = stub('stub-info-path.mjs', INFO_STUB);
  const info = await runJson<{ name: string; version: string; schema_version: number }>(
    ['integration-info'], opts);
  assert.equal(info.name, 'sessionFlow');
  assert.equal(info.version, '1.6.3');
  assert.equal(info.schema_version, 1);

  const query = '中文 😀 with spaces';
  const result = await callOp<{ query: string; cwd: string; marker: string }>(
    'search', { query }, opts);
  assert.equal(result.query, query);
  assert.equal(result.cwd, resolve(ROOT), 'cwd with spaces must reach the child unchanged');
  assert.equal(result.marker, '中文 😀 session flow test');
});

for (const [code, message] of [
  ['DB_READ_ONLY', 'index is read-only 中文 😀'],
  ['DB_LOCKED', 'index is locked 中文 😀'],
  ['CLI_FAILED', 'generic failure 中文 😀'],
] as const) {
  test(`structured failure ${code} keeps its Plugin-facing category`, async () => {
    resetBridgeCache();
    const opts = stub(`stub-${code.toLowerCase()}.mjs`, envelope(code, message));
    await assert.rejects(
      () => runJson(['stats'], opts),
      (e: unknown) => {
        assert.ok(e instanceof VoyagerError);
        assert.equal(e.code, 'CLI_FAILED');
        assert.match(e.detail ?? '', new RegExp(code));
        assert.match(e.detail ?? '', /中文 😀/);
        assert.doesNotMatch(e.detail ?? '', /Traceback/);
        return true;
      });
  });
}

test('stderr-only failure preserves UTF-8 detail', async () => {
  resetBridgeCache();
  const opts = stub('stub-stderr.mjs',
    "process.stderr.write('中文 😀 stderr-only failure\\n'); process.exit(2);\n");
  await assert.rejects(
    () => runJson(['stats'], opts),
    (e: unknown) => {
      assert.ok(e instanceof VoyagerError);
      assert.equal(e.code, 'CLI_FAILED');
      assert.match(e.detail ?? '', /中文 😀 stderr-only failure/);
      return true;
    });
});

test('malformed stdout on a successful exit becomes BAD_JSON', async () => {
  resetBridgeCache();
  const opts = stub('stub-malformed.mjs',
    "process.stdout.write('not json 中文 😀\\n'); process.exit(0);\n");
  await assert.rejects(
    () => runJson(['stats'], opts),
    (e: unknown) => e instanceof VoyagerError && e.code === 'BAD_JSON');
});

test('malformed stdout from the api op becomes BAD_JSON, not a parse crash', async () => {
  resetBridgeCache();
  const opts = stub('stub-api-malformed.mjs', `
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  process.stdout.write('not json 中文 😀\\n');
});
`);
  await assert.rejects(
    () => callOp('search', { query: 'x' }, opts),
    (e: unknown) => e instanceof VoyagerError && e.code === 'BAD_JSON');
});

test('empty stdout is NO_OUTPUT for callOp and BAD_JSON for runJson', async () => {
  const empty = stub('stub-empty.mjs', 'process.exit(0);\n');
  resetBridgeCache();
  await assert.rejects(
    () => callOp('search', { query: 'x' }, empty),
    (e: unknown) => e instanceof VoyagerError && e.code === 'NO_OUTPUT');
  resetBridgeCache();
  await assert.rejects(
    () => runJson(['stats'], empty),
    (e: unknown) => e instanceof VoyagerError && e.code === 'BAD_JSON');
});

test('a timed-out stub child is killed and does not leak', async () => {
  const pidFile = join(ROOT, 'timed-out-child.pid');
  const hang = stub('stub-hang-pid.mjs', `
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(pidFile)}, String(process.pid) + '\\n');
setInterval(() => {}, 1000);
`);
  resetBridgeCache();
  await assert.rejects(
    () => callOp('search', { query: 'x' }, { ...hang, timeoutMs: 1500 }),
    (e: unknown) => e instanceof VoyagerError && e.code === 'TIMEOUT');

  let pid = NaN;
  for (let i = 0; i < 40 && !Number.isInteger(pid); i += 1) {
    try {
      const line = readFileSync(pidFile, 'utf8').split(/\r?\n/).find((s) => s.trim());
      const candidate = Number(line?.trim() ?? '');
      if (Number.isInteger(candidate) && candidate > 0) pid = candidate;
    } catch { /* the child may still be starting */ }
    if (!Number.isInteger(pid)) await new Promise((done) => setTimeout(done, 50));
  }
  assert.ok(Number.isInteger(pid) && pid > 0, 'the stub must record its PID');
  let alive = true;
  for (let i = 0; i < 40 && alive; i += 1) {
    try {
      process.kill(pid, 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESRCH') alive = false;
      // EPERM means the process exists; keep polling.
    }
    if (alive) await new Promise((done) => setTimeout(done, 50));
  }
  assert.equal(alive, false, `timed-out child ${pid} was not cleaned up`);
});
