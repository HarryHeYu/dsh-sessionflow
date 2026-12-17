/**
 * Real-Core compatibility contract.
 *
 * Opt in from CI with SESSIONFLOW_CORE_CONTRACT=1.  The normal `npm test`
 * suite skips it so an ordinary contributor does not need a installed Core.
 * Each lane passes its own expectation via env; the same assertions run for
 * released Core v1.8.1 and for Core main.
 */

// FIRST: redirect HOME/USERPROFILE/APPDATA/LOCALAPPDATA at a throwaway dir.
import './isolate.ts';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
const EXPECTED_VERSION = process.env['EXPECTED_CORE_VERSION'] ?? '1.8.1';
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

const SEED_R35 = `
import json, sys
from pathlib import Path
from voyager.store import Store
from voyager.model import new_session, new_event
from voyager.checkpoint import init_checkpoint_schema, checkpoint_create
from voyager.delta import build_frontier

db = Path(sys.argv[1])
src = db.parent / "s.jsonl"
src.write_text("{}\\n", encoding="utf-8")
store = Store(db)
repo = str(db.parent / "repo")
Path(repo).mkdir(parents=True, exist_ok=True)
for sid, provider, native, marker in (
    ("codex:r35-real-a", "codex", "r35-real-a", "ALPHA-ONLY-TOKEN"),
    ("claude:r35-real-b", "claude", "r35-real-b", "BETA-ONLY-TOKEN"),
):
    sess = new_session(id=sid, provider=provider, native_session_id=native,
                       title="fixture " + native, started_at=1000.0, updated_at=2000.0,
                       cwd=repo, repo_root=repo, message_count=1, can_resume=True,
                       resume_cmd=provider + " resume " + native,
                       metadata={}, raw_metadata={})
    store.replace_session(sess, [new_event(sid=sid, ts=1000.0, seq=1, kind="user",
                                           content="needle shared " + marker)], provider, src)
tid_a = store.thread_create(repo_root=repo, title="alpha", goal="alpha goal")
tid_b = store.thread_create(repo_root=repo, title="beta", goal="beta goal")
store.thread_attach(tid_a, "codex:r35-real-a")
store.thread_attach(tid_b, "claude:r35-real-b")
init_checkpoint_schema(store)
state = {"goal": "alpha goal",
         "decisions": [{"text": "D1", "source": "explicit", "source_session_id": None,
                        "source_event_id": None, "source_event_seq": None,
                        "source_digest": None}],
         "constraints": [], "todo": [], "blockers": [], "notes": [],
         "files": {"mentioned": [], "touched": [], "git_changed": []},
         "runtime": {}, "git": {}, "members": [],
         "latest_activity": 2000.0, "through_ts": 2000.0}
frontier = build_frontier(store, tid_a)
checkpoint_create(store, tid_a, "alpha goal", state=state, through_ts=2000.0,
                  frontier=frontier)
store.close()
print(json.dumps({"tid": tid_a, "other": tid_b}))
`;

test('R35 real Core contract: capability tokens, delta continuation, thread-scoped search',
  { skip: !RUN }, async () => {
    const opts = { python: PYTHON, timeoutMs: 120_000 };
    const info = await integrationInfo(opts);
    for (const cap of ['continue_context.delta', 'current_work.delta', 'search.thread_id']) {
      assert.ok(Array.isArray(info.capabilities) && info.capabilities.includes(cap),
        `Core must advertise the ${cap} capability`);
    }

    const db = join(spaceDir('sf-r35-contract'), 'index.db');
    const seeded = spawnSync(PYTHON, ['-c', SEED_R35, db], {
      encoding: 'utf8',
      env: { ...process.env, VOYAGER_NO_SYNC: '1' },
    });
    assert.equal(seeded.status, 0, seeded.stderr);
    const ids = JSON.parse(seeded.stdout.trim().split('\n').pop() ?? '{}') as
      { tid: string; other: string };
    assert.ok(ids.tid, 'seed script must return the thread id');
    // Point the bridge at the seeded index (the tool has no db parameter).
    const dbOpts = {
      ...opts,
      voyagerBin: PYTHON,
      voyagerArgs: ['-m', 'voyager.cli', '--db', db],
    };

    const cont = await continueTool(dbOpts).execute(
      { thread_id: ids.tid, delta: true }, {} as never) as {
        bundle: string; plan: Record<string, unknown>;
      };
    assert.equal(cont.plan['requested_context_mode'], 'delta');
    assert.equal(cont.plan['effective_context_mode'], 'delta');
    assert.equal(cont.plan['delta_available'], true);
    assert.equal(cont.plan['checkpoint_available'], true);
    assert.match(cont.bundle, /## Current Task State/);

    const scoped = await searchTool(dbOpts).execute(
      { query: 'needle', thread_id: ids.tid }, {} as never) as
      { count: number; results: Array<{ id: string }> };
    assert.ok(scoped.results.length > 0);
    assert.ok(scoped.results.every((r) => r.id === 'codex:r35-real-a'),
      'thread-scoped search must not return the other thread');
    const leaked = await searchTool(dbOpts).execute(
      { query: 'BETA-ONLY-TOKEN', thread_id: ids.tid }, {} as never) as { count: number };
    assert.equal(leaked.count, 0, 'a marker from the other thread must not leak');
  });
