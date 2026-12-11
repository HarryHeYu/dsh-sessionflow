/**
 * Real-Core compatibility contract.
 *
 * Opt in from CI with SESSIONFLOW_CORE_CONTRACT=1.  The normal `npm test`
 * suite skips it so an ordinary contributor does not need a installed Core.
 * Each lane passes its own expectation via env; the same assertions run for
 * released Core v1.8.0 and for Core main.
 */

// FIRST: redirect HOME/USERPROFILE/APPDATA/LOCALAPPDATA at a throwaway dir.
import './isolate.ts';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REQUIRED_SCHEMA_VERSION, callOp, integrationInfo } from '../lib/bridge.js';
import {
  searchTool, recentTool, sessionTool, currentWorkTool, continueTool, mergeTool,
  evidenceVerifyTool,
} from '../lib/index.js';

const RUN = process.env['SESSIONFLOW_CORE_CONTRACT'] === '1';
const LANE = process.env['CORE_LANE'] ?? 'released';
const EXPECTED_VERSION = process.env['EXPECTED_CORE_VERSION'] ?? '1.8.0';
const EXPECTED_SCHEMA = Number(process.env['EXPECTED_SCHEMA'] ?? '1');
const PYTHON = process.env['VOYAGER_PYTHON'] ?? 'python';

const dirs: string[] = [];
function spaceDir(prefix: string): string {
  const base = process.env['SESSIONFLOW_TEST_TMPDIR'] ?? tmpdir();
  const dir = mkdtempSync(join(base, `${prefix} with spaces `));
  dirs.push(dir);
  return dir;
}
after(() => {
  for (const dir of dirs) {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

function versionParts(v: string): number[] {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
  if (!m) throw new Error(`unparseable Core version: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function atLeast(actual: string, floor: string): boolean {
  const a = versionParts(actual);
  const b = versionParts(floor);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

test('real Core contract: schema, version, ops, seven tools, two read calls',
  { skip: !RUN }, async () => {
    const opts = { python: PYTHON, timeoutMs: 120_000 };
    const info = await integrationInfo(opts);

    assert.equal(info.package, 'voyager', 'integration-info must describe the Core package');
    assert.equal(info.schema_version, REQUIRED_SCHEMA_VERSION,
      'Bridge schema must remain 1');
    assert.equal(info.schema_version, EXPECTED_SCHEMA,
      'the lane schema expectation must match the running Core');

    if (LANE === 'released') {
      assert.equal(info.version, EXPECTED_VERSION,
        'released-core lane must run the exact published Core');
    } else {
      assert.ok(atLeast(info.version, EXPECTED_VERSION),
        `Core main ${info.version} regressed below the ${EXPECTED_VERSION} floor`);
    }

    for (const op of ['search', 'overview', 'current_work', 'continue_context',
                      'bundle_preview', 'evidence_verify', 'integration_info']) {
      assert.ok(info.ops.includes(op), `Core is missing the ${op} op`);
    }

    const factories = [searchTool, recentTool, sessionTool, currentWorkTool,
                       continueTool, mergeTool, evidenceVerifyTool];
    const names = factories.map((factory) => factory({}).name);
    assert.equal(names.length, 7);
    assert.equal(new Set(names).size, 7);
    assert.deepEqual(names.sort(), [
      'sessionflow_continue', 'sessionflow_current_work', 'sessionflow_evidence_verify',
      'sessionflow_merge', 'sessionflow_recent', 'sessionflow_search', 'sessionflow_session',
    ]);

    const db = join(spaceDir('sf-core-contract'), 'index.db');
    const query = 'definitely-not-present-zzz 中文 😀';
    const found = await callOp<{ query: string; count: number }>(
      'search', { query, db }, opts);
    assert.equal(found.query, query, 'a UTF-8 query with spaces must round-trip');
    assert.equal(found.count, 0, 'an empty index must answer zero, not fail');

    const empty = await callOp<{ error?: string }>(
      'continue_context', { db: join(spaceDir('sf-core-contract'), 'empty.db') }, opts);
    assert.match(empty.error ?? '', /no sessions/,
      'structured op-level failure must remain stable');
  });
