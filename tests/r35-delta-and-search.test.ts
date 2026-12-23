/**
 * R35 — DSH delta continuation + thread-scoped search.
 *
 * Core already supports `continue_context(delta=True)` / `current_work(delta=True)`
 * and a `thread_id` search filter. The plugin stays a thin pass-through:
 *  - `delta` / `thread_id` are optional; when absent the wire params are
 *    identical to before (no new key);
 *  - when requested, the plugin first checks the core's param-level capability
 *    token and fails clearly on an older core instead of sending an unknown
 *    kwarg;
 *  - the ambiguous `DISAMBIGUATION` projection still wins over a delta request;
 *  - the tool count (seven) and required parameters do not change.
 */
import './isolate.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resetBridgeCache } from '../lib/bridge.js';
import { apply, continueTool, currentWorkTool, searchTool } from '../lib/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const STUB = {
  voyagerBin: process.execPath,
  voyagerArgs: [join(HERE, 'fixtures', 'stub-r35.mjs')],
};

const DELTA_RESULT = {
  bundle: '## Current Task State\n\nCheckpoint: chk_1\n\n## Delta\n\n- NEW-EVIDENCE',
  estimated_tokens: 31,
  scope: ['codex:a'],
  plan: {
    requested_context_mode: 'delta',
    effective_context_mode: 'delta',
    delta_available: true,
    delta_event_count: 2,
    fallback_reason: null,
    checkpoint_available: true,
  },
};

const AMBIGUOUS = {
  bundle: 'Goal B: migration\nBETA-ONLY-SENTINEL',
  scope: ['codex:b'],
  thread_ambiguous: true,
  thread_candidates: [
    { id: 'thr_alpha', title: 'Alpha', updated_at: 300, goal: 'fix parser' },
    { id: 'thr_beta', title: 'Beta', updated_at: 200, goal: 'migrate schema' },
  ],
  thread_default_reason: '2 active WorkThreads in scope; thread is a default',
  plan: {
    requested_context_mode: 'delta',
    effective_context_mode: 'full',
    refusal_reason: 'thread_ambiguous',
    checkpoint_available: null,
  },
};

const SEARCH_RESULT = { query: 'needle', count: 0, results: [] };

async function runTool(
  tool: ReturnType<typeof continueTool> | ReturnType<typeof currentWorkTool> | ReturnType<typeof searchTool>,
  args: Record<string, unknown>,
  result: unknown,
  capabilities: string[],
): Promise<{ calls: string[]; value: any; error: unknown }> {
  const root = process.env['SESSIONFLOW_R35_TMPDIR']
    || process.env['SESSIONFLOW_TEST_TMPDIR']
    || tmpdir();
  const dir = mkdtempSync(join(root, 'sfr35-'));
  const record = join(dir, 'calls.txt');
  const resultFile = join(dir, 'result.json');
  writeFileSync(record, '');
  writeFileSync(resultFile, JSON.stringify(result));
  const prev = {
    record: process.env['SESSIONFLOW_R30_RECORD'],
    result: process.env['SESSIONFLOW_R30_RESULT_FILE'],
    caps: process.env['SESSIONFLOW_R35_CAPABILITIES'],
  };
  process.env['SESSIONFLOW_R30_RECORD'] = record;
  process.env['SESSIONFLOW_R30_RESULT_FILE'] = resultFile;
  process.env['SESSIONFLOW_R35_CAPABILITIES'] = JSON.stringify(capabilities);
  resetBridgeCache();
  let value: unknown;
  let error: unknown;
  try {
    value = await tool.execute(args, {} as never);
  } catch (e) {
    error = e;
  } finally {
    for (const [key, old] of [
      ['SESSIONFLOW_R30_RECORD', prev.record],
      ['SESSIONFLOW_R30_RESULT_FILE', prev.result],
      ['SESSIONFLOW_R35_CAPABILITIES', prev.caps],
    ] as const) {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    }
    resetBridgeCache();
  }
  const calls = readFileSync(record, 'utf8').split('\n').filter((line) => line.trim());
  rmSync(dir, { recursive: true, force: true });
  return { calls, value, error };
}

function parseCall(call: string): { op: string; params: Record<string, unknown> } {
  const idx = call.indexOf('|');
  return { op: call.slice(0, idx), params: JSON.parse(call.slice(idx + 1)) };
}

test('R35: continue delta:true forwards delta and passes the plan through verbatim', async () => {
  const { calls, value, error } = await runTool(
    continueTool(STUB), { thread_id: 'thr_alpha', delta: true }, DELTA_RESULT,
    ['continue_context.delta']);
  assert.equal(error, undefined);
  assert.deepEqual(value, DELTA_RESULT);
  assert.equal(calls.length, 1);
  const { op, params } = parseCall(calls[0]!);
  assert.equal(op, 'continue_context');
  assert.equal(params.delta, true);
  assert.equal(params.thread_id, 'thr_alpha');
});

test('R35: continue without delta keeps the old wire shape (no delta key)', async () => {
  const { calls, error } = await runTool(
    continueTool(STUB), { thread_id: 'thr_alpha' }, DELTA_RESULT, []);
  assert.equal(error, undefined);
  assert.equal(calls.length, 1);
  const { op, params } = parseCall(calls[0]!);
  assert.equal(op, 'continue_context');
  assert.equal('delta' in params, false);
});

test('R35: continue delta on an old core fails clearly before any op call', async () => {
  const { calls, error } = await runTool(
    continueTool(STUB), { thread_id: 'thr_alpha', delta: true }, DELTA_RESULT, []);
  assert.ok(error instanceof Error, 'expected a capability error');
  assert.match(String(error.message), /does not support delta continuation/i);
  assert.match(String(error.message), /continue_context\.delta/);
  assert.match(String(error.message), /needs sessionFlow Core v1\.9\.0 or newer/i);
  assert.match(String(error.message), /omit the parameter/i);
  assert.equal(String(error.message).includes('sessionflow[all] @ git+'), false,
    'a capability gap must not tell the caller to install a release that lacks it');
  assert.equal(calls.filter((c) => c.startsWith('continue_context|')).length, 0);
});

test('R35: ambiguous continue with delta still returns DISAMBIGUATION, no bundle', async () => {
  const { calls, value, error } = await runTool(
    continueTool(STUB), { repo: 'E:/proj/demo', delta: true }, AMBIGUOUS,
    ['continue_context.delta']);
  assert.equal(error, undefined);
  assert.equal(value.context_authority, 'DISAMBIGUATION');
  assert.equal('bundle' in value, false);
  assert.equal('preview_bundle' in value, false);
  assert.equal(value.thread_ambiguous, true);
  assert.deepEqual(value.thread_candidates, AMBIGUOUS.thread_candidates);
  assert.equal(JSON.stringify(value).includes('BETA-ONLY-SENTINEL'), false);
  assert.equal(parseCall(calls[0]!).params.delta, true);
});

test('R35: current_work delta:true forwards delta; absent keeps old wire shape', async () => {
  const withDelta = await runTool(
    currentWorkTool(STUB), { repo: 'E:/proj/demo', delta: true },
    { repo: 'E:/proj/demo', has_thread: true, scope: ['codex:a'], plan: DELTA_RESULT.plan },
    ['current_work.delta']);
  assert.equal(withDelta.error, undefined);
  assert.equal(parseCall(withDelta.calls[0]!).op, 'current_work');
  assert.equal(parseCall(withDelta.calls[0]!).params.delta, true);

  const plain = await runTool(
    currentWorkTool(STUB), { repo: 'E:/proj/demo' },
    { repo: 'E:/proj/demo', has_thread: true }, []);
  assert.equal(plain.error, undefined);
  assert.equal('delta' in parseCall(plain.calls[0]!).params, false);
});

test('R35: current_work delta on an old core fails clearly', async () => {
  const { calls, error } = await runTool(
    currentWorkTool(STUB), { repo: 'E:/proj/demo', delta: true },
    { repo: 'E:/proj/demo', has_thread: true }, []);
  assert.ok(error instanceof Error);
  assert.match(String(error.message), /does not support delta continuation/i);
  assert.match(String(error.message), /current_work\.delta/);
  assert.equal(calls.filter((c) => c.startsWith('current_work|')).length, 0);
});

test('R35: search thread_id forwards only when provided and is capability-gated', async () => {
  const scoped = await runTool(
    searchTool(STUB), { query: 'needle', thread_id: 'thr_alpha' }, SEARCH_RESULT,
    ['search.thread_id']);
  assert.equal(scoped.error, undefined);
  assert.equal(scoped.calls.length, 1);
  const { op, params } = parseCall(scoped.calls[0]!);
  assert.equal(op, 'search');
  assert.equal(params.thread_id, 'thr_alpha');
  assert.equal(params.query, 'needle');

  const plain = await runTool(searchTool(STUB), { query: 'needle' }, SEARCH_RESULT, []);
  assert.equal(plain.error, undefined);
  const plainParams = parseCall(plain.calls[0]!).params;
  assert.equal('thread_id' in plainParams, false);
  assert.equal(plainParams.provider, null);

  const oldCore = await runTool(
    searchTool(STUB), { query: 'needle', thread_id: 'thr_alpha' }, SEARCH_RESULT, []);
  assert.ok(oldCore.error instanceof Error);
  assert.match(String(oldCore.error.message), /does not support thread-scoped search/i);
  assert.match(String(oldCore.error.message), /search\.thread_id/);
  assert.match(String(oldCore.error.message), /needs sessionFlow Core v1\.9\.0 or newer/i);
  assert.equal(String(oldCore.error.message).includes('sessionflow[all] @ git+'), false);
  assert.equal(oldCore.calls.filter((c) => c.startsWith('search|')).length, 0);
});

test('R35: still exactly seven tools; delta/thread_id are optional parameters', () => {
  const registered: Array<{ name: string; parameters?: Record<string, unknown> }> = [];
  const ctx = {
    tools: {
      register(definition: { name: string; parameters?: Record<string, unknown> }) {
        registered.push(definition);
        return () => undefined;
      },
    },
    effect(body: () => () => void): () => void {
      return body();
    },
    logger: { warn: (): void => undefined, info: (): void => undefined },
  };
  apply(ctx as never, STUB);
  assert.equal(registered.length, 7);
  const cont = registered.find((t) => t.name === 'sessionflow_continue');
  const current = registered.find((t) => t.name === 'sessionflow_current_work');
  const search = registered.find((t) => t.name === 'sessionflow_search');
  const props = (t: { parameters?: Record<string, unknown> } | undefined) =>
    ((t?.parameters ?? {}) as { properties?: Record<string, { required?: boolean }> }).properties ?? {};
  assert.ok(props(cont).delta, 'continue must declare optional delta');
  assert.notEqual(props(cont).delta.required, true);
  assert.ok(props(current).delta, 'current_work must declare optional delta');
  assert.notEqual(props(current).delta.required, true);
  assert.ok(props(search).thread_id, 'search must declare optional thread_id');
  assert.notEqual(props(search).thread_id.required, true);
});

test('R35: install hint names the sessionflow distribution and current release', () => {
  const source = readFileSync(join(HERE, '..', 'src', 'bridge.ts'), 'utf8');
  assert.match(source, /RELEASED_CORE_TAG = 'v1\.8\.1'/);
  assert.match(source, /sessionflow\[all\] @/);
  assert.equal(source.includes('"voyager[all] @'), false);
});
