import { defineTool } from '@deepseek-ai/dsh-tools';
import { callOp, type BridgeOptions } from '../bridge.js';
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
  scope: string[];
  continuation?: { bundle: string; estimated_tokens: number } | { error: string };
  /**
   * Additive R30 metadata from the core. Both are passed through verbatim:
   * the plugin never recomputes or reinterprets them. Old cores simply omit
   * them, so every field is optional.
   */
  checkpoint_summary?: Record<string, unknown>;
  plan?: Record<string, unknown>;
}

export function currentWorkTool(bridge: BridgeOptions) {
  return defineTool({
    name: 'sessionflow_current_work',
    description:
      'Answer "where did I leave off on this project?" for the current ' +
      'workspace: the active WorkThread, its member sessions, who holds the ' +
      'write lease, and a continuation context — all in one call. Additive ' +
      'checkpoint and read-only plan metadata is passed through when the core ' +
      'provides it. Prefer this whenever the user asks about the current ' +
      'project without naming a session; it needs no session id.',
    parameters: {
      repo: {
        type: 'string',
        description: 'Repo/cwd path to scope to (default: the DSH workspace).',
      },
      budget: {
        type: 'string',
        description: 'Context budget for the continuation preview.',
      },
    },
    output: jsonOutput(),
    async execute(args) {
      // DSH runs from the workspace root (the invoking directory is the
      // default workspace root), so process.cwd() is the right default scope.
      const repo = args.repo ?? process.cwd();
      return await guarded(() => callOp<CurrentWork>('current_work', {
        repo,
        budget: args.budget ?? null,
      }, bridge));
    },
  });
}
