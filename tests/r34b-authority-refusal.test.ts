/**
 * R34-B Phase E — Agent-facing authority refusal.
 *
 * An ambiguous actionable request must not expose a default WorkThread's
 * bundle, preview_bundle or checkpoint state. The Plugin projects only
 * disambiguation metadata (candidates, default reason, canonical plan) and
 * leaves explicit selectors and unambiguous replies untouched.
 */
import './isolate.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { apply, continueTool, currentWorkTool } from '../lib/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const STUB = {
  voyagerBin: process.execPath,
  voyagerArgs: [join(HERE, 'fixtures', 'stub-r30.mjs')],
};

const CANDIDATES = [
  { id: 'thr_alpha', title: 'Alpha parser fix', goal: 'fix parser', updated_at: 300 },
  { id: 'thr_beta', title: 'Beta migration', goal: 'migrate schema', updated_at: 200 },
];

const AMBIGUOUS_CONTINUE = {
  bundle: 'Goal B: migration\nBETA-ONLY\nTODO-B-29',
  estimated_tokens: 42,
  budget: 12000,
  dropped: [],
  trimmed: [],
  scope: ['codex:b'],
  thread_ambiguous: true,
  thread_candidates: CANDIDATES,
  candidates_truncated: true,
  thread_default_reason: '2 active WorkThreads in scope; thread is a default',
  plan: {
    requested_action: 'auto',
    effective_action: 'refused',
    refusal_reason: 'thread_ambiguous',
    checkpoint_available: null,
    side_effects: {
      scan: false, lease_write: false, pending_attach_write: false,
      bundle_write: false, transcript_write: false, provider_write: false,
      launch: false,
    },
  },
};

const AMBIGUOUS_CURRENT = {
  repo: 'E:/proj/demo',
  has_thread: true,
  thread: { id: 'thr_beta', title: 'Beta migration', goal: 'migrate schema' },
  thread_ambiguous: true,
  thread_candidates: CANDIDATES,
  candidates_truncated: true,
  thread_default_reason: '2 active WorkThreads in scope; thread is a default',
  members: [{ id: 'codex:b', provider: 'codex', title: 'B' }],
  lease: { held: false, expired: false, why: 'free', holder: null, pid: null },
  scope: ['codex:b'],
  checkpoint_summary: { goal: 'migrate schema', todo: ['TODO-B-29'] },
  plan: AMBIGUOUS_CONTINUE.plan,
};

const UNAMBIGUOUS_CONTINUE = {
  bundle: 'Goal A: parser fix\nALPHA-ONLY',
  estimated_tokens: 21,
  budget: 12000,
  dropped: [],
  trimmed: [],
  scope: ['codex:a'],
  plan: { requested_action: 'auto', effective_action: 'bundle' },
};

const UNAMBIGUOUS_CURRENT = {
  repo: 'E:/proj/demo',
  has_thread: true,
  thread: { id: 'thr_alpha', title: 'Alpha parser fix', goal: 'fix parser' },
  scope: ['codex:a'],
  continuation: { bundle: 'Goal A: parser fix\nALPHA-ONLY', estimated_tokens: 21 },
  checkpoint_summary: { goal: 'fix parser', decisions: ['keep parser'] },
  plan: { requested_action: 'auto', effective_action: 'bundle' },
};

async function runTool(
  tool: ReturnType<typeof continueTool> | ReturnType<typeof currentWorkTool>,
  args: Record<string, unknown>,
  result: unknown,
): Promise<{ calls: string[]; value: any; error: unknown }> {
  const root = process.env['SESSIONFLOW_R34B_TMPDIR']
    || process.env['SESSIONFLOW_TEST_TMPDIR']
    || tmpdir();
  const dir = mkdtempSync(join(root, 'sfr34b-'));
  const record = join(dir, 'calls.txt');
  const resultFile = join(dir, 'result.json');
  writeFileSync(record, '');
  writeFileSync(resultFile, JSON.stringify(result));
  const previousRecord = process.env['SESSIONFLOW_R30_RECORD'];
  const previousResult = process.env['SESSIONFLOW_R30_RESULT_FILE'];
  process.env['SESSIONFLOW_R30_RECORD'] = record;
  process.env['SESSIONFLOW_R30_RESULT_FILE'] = resultFile;
  let value: any;
  let error: unknown;
  try {
    value = await tool.execute(args, {} as never);
  } catch (e) {
    error = e;
  } finally {
    for (const [key, old] of [
      ['SESSIONFLOW_R30_RECORD', previousRecord],
      ['SESSIONFLOW_R30_RESULT_FILE', previousResult],
    ] as const) {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    }
  }
  const calls = readFileSync(record, 'utf8').split('\n').filter((line) => line.trim());
  rmSync(dir, { recursive: true, force: true });
  return { calls, value, error };
}

test('R34-B E1: two-thread ambiguous continue refuses default bundle', async () => {
  const { value, error, calls } = await runTool(
    continueTool(STUB), { repo: 'E:/proj/demo' }, AMBIGUOUS_CONTINUE);
  assert.equal(error, undefined);
  assert.equal(calls.length, 1);
  assert.equal('bundle' in value, false);
  assert.equal('preview_bundle' in value, false);
  assert.equal(value.context_authority, 'DISAMBIGUATION');
  assert.match(String(value.context_authority_reason || ''), /thread_id|session_id/);
  assert.deepEqual(value.thread_candidates, CANDIDATES);
  assert.equal(value.candidates_truncated, true);
  assert.equal(value.thread_ambiguous, true);
  assert.deepEqual(value.plan, AMBIGUOUS_CONTINUE.plan);
  for (const withheld of ['scope', 'estimated_tokens', 'budget', 'dropped', 'trimmed']) {
    assert.equal(withheld in value, false);
  }
});

test('R34-B E2: three similar candidates are all preserved in refusal', async () => {
  const candidates = [
    { id: 'thr_1', title: 'Parser fix A', goal: 'parser', updated_at: 3 },
    { id: 'thr_2', title: 'Parser fix B', goal: 'parser', updated_at: 2 },
    { id: 'thr_3', title: 'Parser fix C', goal: 'parser', updated_at: 1 },
  ];
  const { value, error } = await runTool(
    continueTool(STUB), { repo: 'E:/proj/demo' },
    { ...AMBIGUOUS_CONTINUE, thread_candidates: candidates });
  assert.equal(error, undefined);
  assert.equal(value.context_authority, 'DISAMBIGUATION');
  assert.deepEqual(value.thread_candidates, candidates);
  assert.equal('bundle' in value, false);
});

test('R34-B E3: current_work ambiguous refuses default checkpoint state', async () => {
  const { value, error } = await runTool(
    currentWorkTool(STUB), { repo: 'E:/proj/demo' }, AMBIGUOUS_CURRENT);
  assert.equal(error, undefined);
  assert.equal(value.repo, AMBIGUOUS_CURRENT.repo);
  assert.equal(value.has_thread, true);
  assert.equal(value.thread_ambiguous, true);
  assert.equal(value.context_authority, 'DISAMBIGUATION');
  assert.deepEqual(value.thread_candidates, CANDIDATES);
  assert.equal(value.candidates_truncated, true);
  assert.deepEqual(value.plan, AMBIGUOUS_CURRENT.plan);
  for (const withheld of ['continuation', 'checkpoint_summary', 'thread',
    'members', 'lease', 'scope', 'session']) {
    assert.equal(withheld in value, false, `${withheld} leaked default thread data`);
  }
});

test('R34-B E4: current_work ambiguous without checkpoint still refuses default thread', async () => {
  const { checkpoint_summary: _c, ...withoutSummary } = AMBIGUOUS_CURRENT;
  const { value, error } = await runTool(
    currentWorkTool(STUB), { repo: 'E:/proj/demo' }, withoutSummary);
  assert.equal(error, undefined);
  assert.equal(value.context_authority, 'DISAMBIGUATION');
  assert.equal('thread' in value, false);
  assert.equal('members' in value, false);
  assert.equal('lease' in value, false);
  assert.equal('scope' in value, false);
});

test('R34-B E5: explicit thread_id keeps the normal bundle path', async () => {
  const { value, error } = await runTool(
    continueTool(STUB), { thread_id: 'thr_beta' }, AMBIGUOUS_CONTINUE);
  assert.equal(error, undefined);
  assert.equal(value.bundle, AMBIGUOUS_CONTINUE.bundle);
  assert.equal('context_authority' in value, false);
  assert.equal('preview_bundle' in value, false);
});

test('R34-B E6: explicit session_id keeps the normal bundle path', async () => {
  const { value, error } = await runTool(
    continueTool(STUB), { session_id: 'codex:b' }, AMBIGUOUS_CONTINUE);
  assert.equal(error, undefined);
  assert.equal(value.bundle, AMBIGUOUS_CONTINUE.bundle);
  assert.equal('context_authority' in value, false);
});

test('R34-B E7: invalid explicit thread is passed through, never defaulted', async () => {
  const invalid = {
    error: 'no such WorkThread: thr_missing',
    thread_requested: 'thr_missing',
    thread_not_found: true,
  };
  const { value, error } = await runTool(
    continueTool(STUB), { thread_id: 'thr_missing' }, invalid);
  assert.equal(error, undefined);
  assert.deepEqual(value, invalid);
  assert.equal('bundle' in value, false);
  assert.equal('context_authority' in value, false);
});

test('R34-B E8: unambiguous continue passes through verbatim', async () => {
  const { value, error } = await runTool(
    continueTool(STUB), { repo: 'E:/proj/demo' }, UNAMBIGUOUS_CONTINUE);
  assert.equal(error, undefined);
  assert.deepEqual(value, UNAMBIGUOUS_CONTINUE);
});

test('R34-B E9: unambiguous current_work passes through verbatim', async () => {
  const { value, error } = await runTool(
    currentWorkTool(STUB), { repo: 'E:/proj/demo' }, UNAMBIGUOUS_CURRENT);
  assert.equal(error, undefined);
  assert.deepEqual(value, UNAMBIGUOUS_CURRENT);
});

test('R34-B E10: repeated ambiguous calls are stable', async () => {
  const first = await runTool(continueTool(STUB), { repo: 'E:/proj/demo' }, AMBIGUOUS_CONTINUE);
  const second = await runTool(continueTool(STUB), { repo: 'E:/proj/demo' }, AMBIGUOUS_CONTINUE);
  assert.equal(first.error, undefined);
  assert.equal(second.error, undefined);
  assert.deepEqual(first.value, second.value);
  assert.equal(first.calls.length, 1);
  assert.equal(second.calls.length, 1);
});

test('R34-B E11: old Core ambiguous shape is still refused when marker exists', async () => {
  const oldShape = {
    bundle: 'Goal B: migration\nBETA-ONLY',
    estimated_tokens: 42,
    thread_ambiguous: true,
    thread_candidates: CANDIDATES,
    thread_default_reason: 'newest active thread used as default',
  };
  const { value, error } = await runTool(
    continueTool(STUB), { repo: 'E:/proj/demo' }, oldShape);
  assert.equal(error, undefined);
  assert.equal(value.context_authority, 'DISAMBIGUATION');
  assert.equal('bundle' in value, false);
  assert.equal('preview_bundle' in value, false);
  assert.deepEqual(value.thread_candidates, CANDIDATES);
  assert.equal('plan' in value, false);
});

test('R34-B E12: no new tool, parameter, or bridge schema change', () => {
  const registered: Array<{ name: string; parameters?: { required?: unknown } }> = [];
  const ctx = {
    tools: {
      register(definition: { name: string; parameters?: { required?: unknown } }): () => void {
        registered.push(definition);
        return () => undefined;
      },
    },
    effect(body: () => () => void): () => void { return body(); },
    logger: { warn: (): void => undefined, info: (): void => undefined },
  };
  apply(ctx as never, STUB);
  assert.equal(registered.length, 7);
  for (const name of ['sessionflow_continue', 'sessionflow_current_work']) {
    const tool = registered.find((t) => t.name === name);
    assert.ok(tool);
    const required = tool.parameters?.required;
    assert.equal(Array.isArray(required) && required.length > 0, false);
  }
});
