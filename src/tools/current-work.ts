import { defineTool } from '@deepseek-ai/dsh-tools';
import { callOp, requireCapability, type BridgeOptions } from '../bridge.js';
import { guarded, jsonOutput } from './common.js';

interface CurrentWork {
  repo: string | null;
  has_thread: boolean;
  thread?: { id: string; title: string | null; repo_root: string | null;
             status: string; goal: string | null; members: number | null;
             updated_at: number | null };
  /**
   * Present only when the repo has more than one active WorkThread.  `thread`
   * is then the most recently active candidate — a *default*, not a choice the
   * user made — and every candidate is listed so the caller can ask.
   */
  thread_ambiguous?: boolean;
  thread_candidates?: Array<{ id: string; title: string | null;
                              updated_at: number | null;
                              goal: string | null;
                              repo_root: string | null }>;
  candidates_truncated?: boolean;
  /** Why `thread` was picked, phrased so it cannot be mistaken for intent. */
  thread_default_reason?: string;
  /** Set when the caller named a `thread_id`. */
  thread_requested?: string;
  thread_not_found?: boolean;
  thread_out_of_scope?: boolean;
  members?: Array<{ id: string; provider: string; title: string | null;
                    updated_at: number | null; source_state: string | null }>;
  lease?: { held: boolean; expired: boolean; why: string | null;
            holder: string | null; pid: number | null };
  session?: Record<string, unknown>;
  scope?: string[];
  continuation?: { bundle: string; estimated_tokens: number } | { error: string };
  /**
   * Additive R30 metadata from the core. Both are passed through verbatim:
   * the plugin never recomputes or reinterprets them. Old cores simply omit
   * them, so every field is optional.
   */
  checkpoint_summary?: Record<string, unknown>;
  plan?: Record<string, unknown>;
  /**
   * R34-B: ambiguous current_work is refused as an actionable source of
   * default-thread state; only candidate selection metadata is projected.
   */
  context_authority?: 'DISAMBIGUATION';
  context_authority_reason?: string;
}

/**
 * Refuse an ambiguous current_work result as a source of default-thread state.
 *
 * Core already omits `continuation` when ambiguous, but its response still
 * carries display fields for the recency-default thread (including
 * `checkpoint_summary`, `members`, `lease` and `scope`). An Agent-facing tool
 * must not hand those back as if the default had been selected. Keep only the
 * repo/has_thread facts, candidate list, default reason and canonical plan.
 */
function projectCurrentWork(result: CurrentWork): CurrentWork {
  if (result.thread_ambiguous !== true) {
    return result;
  }
  const projected: CurrentWork = {
    repo: result.repo,
    has_thread: result.has_thread,
    thread_ambiguous: true,
    context_authority: 'DISAMBIGUATION',
    context_authority_reason:
      'thread_ambiguous: several active WorkThreads match this repo; no ' +
      'default WorkThread context or checkpoint state is returned. Select a ' +
      'specific thread_id or session_id, then retry.',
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

export function currentWorkTool(bridge: BridgeOptions) {
  return defineTool({
    name: 'sessionflow_current_work',
    description:
      'Answer "where did I leave off on this project?" for the current ' +
      'workspace: the active WorkThread, its member sessions, who holds the ' +
      'write lease, and a continuation context — all in one call. Additive ' +
      'checkpoint and read-only plan metadata is passed through when the core ' +
      'provides it. Pass `delta: true` to compile the continuation context as ' +
      'checkpoint-based incremental evidence; the core reports the requested ' +
      'and effective context mode and any fallback reason, and an older core ' +
      'without the capability is refused clearly. When several WorkThreads are ' +
      'active, the result is refused with context_authority DISAMBIGUATION: it ' +
      'lists candidates instead of returning default-thread checkpoint state. ' +
      'Prefer this whenever the user asks about the current project without ' +
      'naming a session; it needs no session id.',
    parameters: {
      repo: {
        type: 'string',
        description: 'Repo/cwd path to scope to (default: the DSH workspace).',
      },
      budget: {
        type: 'string',
        description: 'Context budget for the continuation preview.',
      },
      delta: {
        type: 'boolean',
        description:
          'Compile the continuation preview from checkpoint delta evidence. ' +
          'Requires a core that advertises the current_work.delta capability.',
      },
    },
    output: jsonOutput(),
    async execute(args) {
      // DSH runs from the workspace root (the invoking directory is the
      // default workspace root), so process.cwd() is the right default scope.
      const repo = args.repo ?? process.cwd();
      const delta = args.delta === true;
      return await guarded(async () => {
        if (delta) {
          await requireCapability('current_work.delta', 'delta continuation', bridge);
        }
        return projectCurrentWork(
          await callOp<CurrentWork>('current_work', {
            repo,
            budget: args.budget ?? null,
            ...(delta ? { delta: true } : {}),
          }, bridge),
        );
      });
    },
  });
}
