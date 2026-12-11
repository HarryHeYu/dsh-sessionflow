/**
 * R30 — additive continuation metadata stays additive.
 *
 * The plugin must forward the core's canonical projection verbatim. It must
 * not grow a planner, a checkpoint compiler, a required parameter, or an
 * eighth tool. These are source/wire contract tests, not behaviour rewrites.
 */
import './isolate.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { apply, currentWorkTool, continueTool } from '../lib/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const STUB = {
  voyagerBin: process.execPath,
  voyagerArgs: [join(HERE, 'fixtures', 'stub-r30.mjs')],
};

const ADDITIVE = {
  repo: 'E:/proj/demo',
  has_thread: true,
  checkpoint_summary: {
    id: 'chk_1',
    goal: 'ship additive continuation metadata',
    decisions: ['reuse the canonical planner'],
  },
  plan: {
    plan_version: 1,
    requested_action: 'auto',
    effective_action: 'bundle',
    requested_context_mode: 'delta',
    effective_context_mode: 'full',
    fallback_reason: 'no_checkpoint',
    warnings: [{ code: 'INDEX_MAY_BE_STALE', message: 'stub' }],
    side_effects: {
      scan: false,
      lease_write: false,
      pending_attach_write: false,
      bundle_write: false,
      transcript_write: false,
      provider_write: false,
      launch: false,
    },
  },
  scope: ['codex:r30'],
  continuation: { bundle: 'stub bundle', estimated_tokens: 12 },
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

function scratch(): { dir: string; record: string; result: string; done: () => void } {
  const root = process.env['SESSIONFLOW_R30_TMPDIR'] || tmpdir();
  const dir = mkdtempSync(join(root, 'sfr30-'));
  const record = join(dir, 'calls.txt');
  const result = join(dir, 'result.json');
  writeFileSync(record, '');
  writeFileSync(result, JSON.stringify(ADDITIVE));
  return {
    dir,
    record,
    result,
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

async function passthrough(tool: ReturnType<typeof currentWorkTool>, args: Record<string, unknown>) {
  const s = scratch();
  const prevRecord = process.env['SESSIONFLOW_R30_RECORD'];
  const prevResult = process.env['SESSIONFLOW_R30_RESULT_FILE'];
  process.env['SESSIONFLOW_R30_RECORD'] = s.record;
  process.env['SESSIONFLOW_R30_RESULT_FILE'] = s.result;
  let value: unknown;
  let error: unknown;
  try {
    value = await tool.execute(args, {} as never);
  } catch (e) {
    error = e;
  } finally {
    for (const [key, old] of [
      ['SESSIONFLOW_R30_RECORD', prevRecord],
      ['SESSIONFLOW_R30_RESULT_FILE', prevResult],
    ] as const) {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    }
  }
  const calls = readFileSync(s.record, 'utf8').split('\n').filter((line) => line.trim());
  s.done();
  return { calls, value, error };
}

test('R30 T8a: the tool surface is still exactly seven sessionflow_* tools', () => {
  const { ctx, registered } = fakeContext();
  apply(ctx as never, STUB);
  assert.deepEqual(registered.map((t) => t.name).sort(), [
    'sessionflow_continue',
    'sessionflow_current_work',
    'sessionflow_evidence_verify',
    'sessionflow_merge',
    'sessionflow_recent',
    'sessionflow_search',
    'sessionflow_session',
  ]);
});

test('R30 T8b: additive fields are declared optional in the tool contracts', () => {
  const current = readFileSync(join(HERE, '..', 'src', 'tools', 'current-work.ts'), 'utf8');
  const cont = readFileSync(join(HERE, '..', 'src', 'tools', 'continue.ts'), 'utf8');
  assert.match(current, /plan\?\s*:/, 'current_work must type plan as optional');
  assert.match(current, /checkpoint_summary\?\s*:/,
    'current_work must type checkpoint_summary as optional');
  assert.match(cont, /plan\?\s*:/, 'continue must type plan as optional');
});

test('R30 T8c: no planner/checkpoint logic is reimplemented in the plugin source', () => {
  const forbidden = [
    'plan_continuation',
    'SwitchPlan',
    'requested_context_mode',
    'effective_context_mode',
    'fallback_reason',
    'side_effects',
    'checkpoint_create',
  ];
  const files = [
    'src/index.ts',
    'src/bridge.ts',
    'src/tools/current-work.ts',
    'src/tools/continue.ts',
  ];
  for (const rel of files) {
    const text = readFileSync(join(HERE, '..', rel), 'utf8');
    for (const token of forbidden) {
      assert.equal(text.includes(token), false,
        `${rel} must not reimplement or reinterpret '${token}'`);
    }
  }
});

test('R30 T8d: additive fields do not become required parameters', () => {
  const { ctx, registered } = fakeContext();
  apply(ctx as never, STUB);
  for (const name of ['sessionflow_current_work', 'sessionflow_continue']) {
    const tool = registered.find((t) => t.name === name);
    const schema = (tool?.parameters ?? {}) as { required?: unknown };
    assert.equal(Array.isArray(schema.required) && schema.required.length > 0,
      false, `${name} gained a required parameter`);
  }
});

test('R30 passthrough: current_work forwards the core projection verbatim', async () => {
  const { calls, value, error } = await passthrough(currentWorkTool(STUB), { repo: 'E:/proj/demo' });
  assert.equal(error, undefined);
  assert.deepEqual(value, ADDITIVE);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.split('|', 1)[0], 'current_work');
});

test('R30 passthrough: continue forwards the core projection verbatim', async () => {
  const { calls, value, error } = await passthrough(continueTool(STUB), { repo: 'E:/proj/demo' });
  assert.equal(error, undefined);
  assert.deepEqual(value, ADDITIVE);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.split('|', 1)[0], 'continue_context');
});
