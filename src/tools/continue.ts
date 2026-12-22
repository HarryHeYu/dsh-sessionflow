import { defineTool } from '@deepseek-ai/dsh-tools';
import { callOp, requireCapability, type BridgeOptions } from '../bridge.js';
import { guarded, jsonOutput } from './common.js';

interface ContinueContext {
  bundle?: string;
  /**
   * R34-B: ambiguous actionable requests are refused instead of exposing the
   * default WorkThread's content under any bundle field.
   */
  context_authority?: 'DISAMBIGUATION';
  context_authority_reason?: string;
  estimated_tokens?: number;
  budget?: number;
  dropped?: string[];
  trimmed?: string[];
  scope?: string[];
  error?: string;
  thread_requested?: string;
  thread_not_found?: boolean;
  /**
   * Additive ambiguity metadata from the core, passed through verbatim.
   * The plugin reads only the boolean to refuse the actionable request; it does
   * not recompute candidates or reinterpret which thread should be used.
   */
  thread_ambiguous?: boolean;
  thread_candidates?: unknown[];
  candidates_truncated?: boolean;
  thread_default_reason?: string;
  /**
   * Additive R30 planner projection from the core, passed through verbatim.
   * The plugin does not compute, shorten or reinterpret it; old cores omit it.
   */
  plan?: Record<string, unknown>;
}

/**
 * Refuse an ambiguous actionable continuation request.
 *
 * Core's `continue_context` still compiles a read-only default preview when a
 * repo has several active WorkThreads and the caller named neither a thread
 * nor a session. That preview is useful for an explicit human preview, but it
 * must not be handed to an Agent as actionable context. Return only the
 * candidate selection metadata and the canonical refused plan. Explicit
 * selectors, unambiguous replies and invalid-selector errors stay untouched.
 */
function projectContextAuthority(
  result: ContinueContext,
  explicitSelector: boolean,
): ContinueContext {
  if (explicitSelector || result.thread_ambiguous !== true) {
    return result;
  }
  const projected: ContinueContext = {
    thread_ambiguous: true,
    context_authority: 'DISAMBIGUATION',
    context_authority_reason:
      'thread_ambiguous: no explicit thread_id or session_id was supplied; ' +
      'no default WorkThread context is returned. Select a specific thread_id ' +
      'or session_id, then retry.',
  };
  if (result.thread_candidates !== undefined) {
    projected.thread_candidates = result.thread_candidates;
  }
  if (result.candidates_truncated !== undefined) {
    projected.candidates_truncated = result.candidates_truncated;
  }
  if (result.thread_default_reason !== undefined) {
    projected.thread_default_reason = result.thread_default_reason;
  }
  if (result.plan !== undefined) {
    projected.plan = result.plan;
  }
  return projected;
}

export function continueTool(bridge: BridgeOptions) {
  return defineTool({
    name: 'sessionflow_continue',
    description:
      'Get the continuation context for work the user wants to pick back up. ' +
      'Scope is chosen the same way `voyager continue` chooses it: an explicit ' +
      'session, a WorkThread, or the newest active work for the repo — so the ' +
      'user never has to paste a session id. Additive read-only plan metadata ' +
      'is passed through when the core provides it. Pass `delta: true` to ' +
      'request checkpoint-based incremental context (only evidence after the ' +
      'checkpoint): the core compiles it and its plan reports the requested and ' +
      'effective context mode plus any fallback reason; an older core that does ' +
      'not support delta is refused with a clear capability error rather than ' +
      'silently returning full context. When several WorkThreads are active ' +
      'and no thread or session was named, the result is refused with ' +
      'context_authority DISAMBIGUATION: it lists candidates and asks for a ' +
      'thread_id or session_id instead of exposing a default context. Call it ' +
      'when the user says "continue", "keep going", or "pick this up".',
    parameters: {
      session_id: { type: 'string', description: 'Explicit session id or prefix.' },
      thread_id: { type: 'string', description: 'Explicit WorkThread id.' },
      repo: { type: 'string', description: 'Scope to a repo/cwd path substring.' },
      goal: { type: 'string', description: 'What the next work is for (shapes the context).' },
      budget: { type: 'string', description: 'compact | balanced | full | auto | 12k | <int>.' },
      delta: {
        type: 'boolean',
        description:
          'Use checkpoint-based incremental context (evidence after the checkpoint). ' +
          'Requires a core that advertises the continue_context.delta capability.',
      },
    },
    output: jsonOutput(),
    async execute(args) {
      const explicitSelector = Boolean(args.thread_id || args.session_id);
      const delta = args.delta === true;
      return await guarded(async () => {
        if (delta) {
          await requireCapability('continue_context.delta', 'delta continuation', bridge);
        }
        return projectContextAuthority(
          await callOp<ContinueContext>('continue_context', {
            session_refs: args.session_id ? [args.session_id] : null,
            thread_id: args.thread_id ?? null,
            repo: args.repo ?? null,
            goal: args.goal ?? null,
            budget: args.budget ?? null,
            ...(delta ? { delta: true } : {}),
          }, bridge),
          explicitSelector,
        );
      });
    },
  });
}
