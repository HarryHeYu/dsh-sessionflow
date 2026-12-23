/**
 * Real-Core compatibility contract.
 *
 * Opt in from CI with SESSIONFLOW_CORE_CONTRACT=1.  The normal `npm test`
 * suite skips it so an ordinary contributor does not need a installed Core.
 * Each lane passes its own expectation via env; the same assertions run for
 * a released Core and for Core main.
 *
 * The R35 lane below branches on what the Core *advertises*, never on its
 * version: a Core without the optional capability tokens must refuse the
 * optional parameter and keep the ordinary request working, which is the
 * "new Plugin, old Core" cell of the compatibility matrix and is what the
 * released-Core and Core-main lanes measure until Core ships the tokens.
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
# A second repo with exactly one thread, so current_work(repo=...) is
# unambiguous there (the plugin's current_work has no thread_id parameter).
repo_g = str(db.parent / "repo-gamma")
Path(repo_g).mkdir(parents=True, exist_ok=True)
sid_g = "codex:r35-real-g"
sess_g = new_session(id=sid_g, provider="codex", native_session_id="r35-real-g",
                     title="fixture r35-real-g", started_at=1000.0, updated_at=2000.0,
                     cwd=repo_g, repo_root=repo_g, message_count=1, can_resume=True,
                     resume_cmd="codex resume r35-real-g", metadata={}, raw_metadata={})
store.replace_session(sess_g, [new_event(sid=sid_g, ts=1000.0, seq=1, kind="user",
                                         content="GAMMA-ONLY-TOKEN")], "codex", src)
tid_g = store.thread_create(repo_root=repo_g, title="gamma", goal="gamma goal")
store.thread_attach(tid_g, sid_g)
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
print(json.dumps({"tid": tid_a, "other": tid_b, "gamma_repo": repo_g}))
`;

/** What this Core says it can do.  The only input to the branching below. */
function advertised(info: { capabilities?: unknown }): (cap: string) => boolean {
  const caps = Array.isArray(info.capabilities) ? info.capabilities as string[] : [];
  return (cap: string) => caps.includes(cap);
}

/** The refusal an optional parameter must meet on a Core without the token. */
function refusalMentions(cap: string): (e: unknown) => boolean {
  return (e: unknown) => e instanceof Error &&
    /does not support/.test(e.message) && e.message.includes(cap);
}

test('R35 real Core contract: optional parameters follow the advertised capabilities',
  { skip: !RUN }, async () => {
    const opts = { python: PYTHON, timeoutMs: 120_000 };
    const info = await integrationInfo(opts);
    const has = advertised(info);

    const db = join(spaceDir('sf-r35-contract'), 'index.db');
    const seeded = spawnSync(PYTHON, ['-c', SEED_R35, db], {
      encoding: 'utf8',
      env: { ...process.env, VOYAGER_NO_SYNC: '1' },
    });
    assert.equal(seeded.status, 0, seeded.stderr);
    const ids = JSON.parse(seeded.stdout.trim().split('\n').pop() ?? '{}') as
      { tid: string; other: string; gamma_repo: string };
    assert.ok(ids.tid && ids.gamma_repo, 'seed script must return the thread and repo ids');
    // Point the bridge at the seeded index (the tool has no db parameter).
    const dbOpts = {
      ...opts,
      voyagerBin: PYTHON,
      voyagerArgs: ['-m', 'voyager.cli', '--db', db],
    };
    type Planned = { bundle: string; plan?: Record<string, unknown> };

    // --- delta continuation on an explicit thread ---------------------------
    if (has('continue_context.delta')) {
      const cont = await continueTool(dbOpts).execute(
        { thread_id: ids.tid, delta: true }, {} as never) as Planned;
      assert.equal(cont.plan?.['requested_context_mode'], 'delta');
      assert.equal(cont.plan?.['effective_context_mode'], 'delta');
      assert.equal(cont.plan?.['delta_available'], true);
      assert.equal(cont.plan?.['checkpoint_available'], true);
      assert.match(cont.bundle, /## Current Task State/);
    } else {
      // Refused before any op is sent, naming the token, with no install
      // command for a Core that would fail the same check again.
      await assert.rejects(
        continueTool(dbOpts).execute({ thread_id: ids.tid, delta: true }, {} as never),
        refusalMentions('continue_context.delta'));
    }
    const full = await continueTool(dbOpts).execute(
      { thread_id: ids.tid }, {} as never) as Planned;
    assert.match(full.bundle, /## Current Task State/,
      'omitting delta must keep the ordinary request on either Core');
    // Only a Core with the planner projection carries `plan`; an older Core
    // answers the same request without it, and that is not a regression.
    if (has('continue_context.delta')) {
      assert.equal(full.plan?.['effective_context_mode'], 'full');
    }

    // --- thread-scoped search ----------------------------------------------
    if (has('search.thread_id')) {
      const scoped = await searchTool(dbOpts).execute(
        { query: 'needle', thread_id: ids.tid }, {} as never) as
        { count: number; results: Array<{ id: string }> };
      assert.ok(scoped.results.length > 0);
      assert.ok(scoped.results.every((r) => r.id === 'codex:r35-real-a'),
        'thread-scoped search must not return the other thread');
      const leaked = await searchTool(dbOpts).execute(
        { query: 'BETA-ONLY-TOKEN', thread_id: ids.tid }, {} as never) as { count: number };
      assert.equal(leaked.count, 0, 'a marker from the other thread must not leak');
    } else {
      await assert.rejects(
        searchTool(dbOpts).execute({ query: 'needle', thread_id: ids.tid }, {} as never),
        refusalMentions('search.thread_id'));
    }
    const everyThread = await searchTool(dbOpts).execute(
      { query: 'BETA-ONLY-TOKEN' }, {} as never) as { count: number };
    assert.equal(everyThread.count, 1,
      'omitting thread_id must keep the ordinary search on either Core');

    // --- current_work delta on an unambiguous repo -------------------------
    if (has('current_work.delta')) {
      const work = await currentWorkTool(dbOpts).execute(
        { repo: ids.gamma_repo, delta: true }, {} as never) as Planned;
      assert.equal(work.plan?.['requested_context_mode'], 'delta');
      // No checkpoint was seeded for this thread, so an effective delta would
      // be a lie: the Core must report the fallback, not pretend.
      assert.equal(work.plan?.['effective_context_mode'], 'full');
      assert.equal(work.plan?.['delta_available'], false);
      assert.equal(work.plan?.['fallback_reason'], 'no_checkpoint');
    } else {
      await assert.rejects(
        currentWorkTool(dbOpts).execute({ repo: ids.gamma_repo, delta: true }, {} as never),
        refusalMentions('current_work.delta'));
    }
    const plain = await currentWorkTool(dbOpts).execute(
      { repo: ids.gamma_repo }, {} as never) as { has_thread: boolean };
    assert.equal(plain.has_thread, true,
      'omitting delta must keep the ordinary request on either Core');
  });
