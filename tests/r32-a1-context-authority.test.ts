/**
 * R32-A.1 / R34-B — an unconfirmed default must not look like an actionable
 * bundle.
 *
 * Core keeps returning its read-only ambiguous preview. The DSH consumer must
 * refuse the actionable request: no default `bundle`, no `preview_bundle`, no
 * default checkpoint state. Explicit selectors and unambiguous replies stay
 * byte-for-byte compatible.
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

const AMBIGUOUS = {
  bundle: 'Goal B: migration\nuse BETA-ONLY; never ALPHA-ONLY\nTODO-B-29\nB-DELTA-EVIDENCE',
  estimated_tokens: 42,
  budget: 12000,
  dropped: [],
  trimmed: [],
  scope: ['codex:b-a1'],
  thread_ambiguous: true,
  thread_candidates: [
    { id: 'thr_739de8210d', title: 'Thread A' },
    { id: 'thr_ec45989c19', title: 'Thread B' },
  ],
  thread_default_reason: 'thread_ambiguous: newest active thread used as default',
  plan: {
    requested_action: 'continue',
    effective_action: 'refused',
    refusal_reason: 'thread_ambiguous',
  },
};

const UNAMBIGUOUS = {
  bundle: 'Goal A: parser fix\nuse ALPHA-ONLY; never BETA-ONLY\nTODO-A-17',
  estimated_tokens: 31,
  budget: 12000,
  dropped: [],
  trimmed: [],
  scope: ['codex:a-a1'],
  plan: { requested_action: 'continue', effective_action: 'bundle' },
};

interface RegisteredTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

function fakeContext(): { ctx: unknown; registered: RegisteredTool[] } {
  const registered: RegisteredTool[] = [];
  return {
    registered,
    ctx: {
      tools: {
        register(definition: RegisteredTool): () => void {
          registered.push(definition);
          return () => undefined;
        },
      },
      effect(body: () => () => void): () => void {
        return body();
      },
      logger: { warn: (): void => undefined, info: (): void => undefined },
    },
  };
}

async function runTool(
  tool: ReturnType<typeof continueTool> | ReturnType<typeof currentWorkTool>,
  args: Record<string, unknown>,
  result: unknown,
): Promise<{ calls: string[]; value: any; error: unknown }> {
  const root = process.env['SESSIONFLOW_R32A1_TMPDIR'] || tmpdir();
  const dir = mkdtempSync(join(root, 'sfra1-'));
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

test('R34-B C1: ambiguous continue is refused with candidates, not a bundle', async () => {
  const { value, error, calls } = await runTool(
    continueTool(STUB), { repo: 'E:/proj/demo' }, AMBIGUOUS);
  assert.equal(error, undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.split('|', 1)[0], 'continue_context');
  assert.equal('bundle' in value, false, 'ambiguous refusal must not expose a bundle field');
  assert.equal('preview_bundle' in value, false,
    'ambiguous refusal must not expose the default thread content as a preview');
  assert.equal(value.context_authority, 'DISAMBIGUATION');
  assert.match(String(value.context_authority_reason || ''), /thread_ambiguous/);
  assert.match(String(value.context_authority_reason || ''), /thread_id|session_id/);
  assert.equal(value.thread_ambiguous, true);
  assert.deepEqual(value.thread_candidates, AMBIGUOUS.thread_candidates);
  assert.equal(value.thread_default_reason, AMBIGUOUS.thread_default_reason);
  assert.deepEqual(value.plan, AMBIGUOUS.plan);
  for (const withheld of ['scope', 'estimated_tokens', 'budget', 'dropped', 'trimmed']) {
    assert.equal(withheld in value, false, `${withheld} belongs to the withheld bundle`);
  }
});

test('R32-A1 C2: explicit thread_id keeps the normal bundle result', async () => {
  const { value, error } = await runTool(
    continueTool(STUB), { thread_id: 'thr_ec45989c19', repo: 'E:/proj/demo' }, AMBIGUOUS);
  assert.equal(error, undefined);
  assert.equal(value.bundle, AMBIGUOUS.bundle);
  assert.equal('preview_bundle' in value, false);
  assert.equal('context_authority' in value, false);
});

test('R32-A1 C3: explicit session_id keeps the normal bundle result', async () => {
  const { value, error } = await runTool(
    continueTool(STUB), { session_id: 'codex:b-a1', repo: 'E:/proj/demo' }, AMBIGUOUS);
  assert.equal(error, undefined);
  assert.equal(value.bundle, AMBIGUOUS.bundle);
  assert.equal('preview_bundle' in value, false);
  assert.equal('context_authority' in value, false);
});

test('R32-A1 C4: an unambiguous reply is passed through verbatim', async () => {
  const { value, error } = await runTool(
    continueTool(STUB), { repo: 'E:/proj/demo' }, UNAMBIGUOUS);
  assert.equal(error, undefined);
  assert.deepEqual(value, UNAMBIGUOUS);
});

test('R34-B C5: current_work ambiguous refusal drops default state and keeps candidates', async () => {
  const current = {
    repo: 'E:/proj/demo',
    has_thread: true,
    thread: { id: 'thr_ec45989c19', title: 'Thread B', goal: 'Goal B' },
    thread_ambiguous: true,
    thread_candidates: AMBIGUOUS.thread_candidates,
    thread_default_reason: AMBIGUOUS.thread_default_reason,
    members: [{ id: 'codex:b-a1', provider: 'codex', title: 'B' }],
    lease: { held: false, expired: false, why: 'free' },
    checkpoint_summary: { goal: 'Goal B: migration', todo: ['TODO-B-29'] },
    scope: ['codex:b-a1'],
    plan: AMBIGUOUS.plan,
  };
  const { value, error } = await runTool(currentWorkTool(STUB), { repo: 'E:/proj/demo' }, current);
  assert.equal(error, undefined);
  assert.equal(value.context_authority, 'DISAMBIGUATION');
  assert.match(String(value.context_authority_reason || ''), /thread_ambiguous/);
  assert.equal(value.thread_ambiguous, true);
  assert.deepEqual(value.thread_candidates, AMBIGUOUS.thread_candidates);
  assert.equal(value.thread_default_reason, AMBIGUOUS.thread_default_reason);
  assert.deepEqual(value.plan, AMBIGUOUS.plan);
  for (const withheld of ['continuation', 'checkpoint_summary', 'thread', 'members',
    'lease', 'scope', 'session']) {
    assert.equal(withheld in value, false, `${withheld} must not expose the default thread`);
  }
});

test('R34-B C6: no tool parameter or count is added for the projection', () => {
  const { ctx, registered } = fakeContext();
  apply(ctx as never, STUB);
  assert.equal(registered.length, 7);
  continueTool;
  const source = readFileSync(join(HERE, '..', 'src', 'tools', 'continue.ts'), 'utf8');
  assert.match(source, /DISAMBIGUATION/);
  assert.equal(source.includes('preview_bundle'), false);
  assert.equal(source.includes('NON_AUTHORITATIVE_PREVIEW'), false);
  assert.equal(/"delta"/.test(source), false, 'DSH delta was not added to the public schema this round');
});
