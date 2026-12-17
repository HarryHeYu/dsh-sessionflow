import { defineTool } from '@deepseek-ai/dsh-tools';
import { callOp, requireCapability, type BridgeOptions } from '../bridge.js';
import { guarded, intArg, jsonOutput } from './common.js';

interface SearchHit {
  id: string;
  provider: string;
  native_session_id: string | null;
  title: string | null;
  repo: string | null;
  updated_at: number | null;
  matched_at: number | null;
  matched_kind: string | null;
  matched_tool: string | null;
  matched_file: string | null;
  excerpt: string;
}

interface SearchResult {
  query: string;
  count: number;
  results: SearchHit[];
}

export function searchTool(bridge: BridgeOptions) {
  return defineTool({
    name: 'sessionflow_search',
    description:
      'Search the history of every AI coding agent sessionFlow has indexed ' +
      '(Codex, Claude Code, DSH, Grok, ZCode, Cursor, Kiro, Antigravity, ' +
      'OpenCode, WorkBuddy). Call it whenever the user refers to earlier work — ' +
      '"find the session where I fixed the parser", "what did I do about the ' +
      'flaky test" — instead of guessing. Returns matching sessions with the ' +
      'matching turn. Pass `thread_id` to search only the sessions attached to ' +
      'one WorkThread; an unknown thread matches nothing (it is a filter, not ' +
      'a selector).',
    parameters: {
      query: {
        type: 'string',
        required: true,
        description: 'Text to search for. Plain substring, any language.',
      },
      provider: {
        type: 'string',
        description: 'Comma list to restrict providers, e.g. "codex,claude".',
      },
      repo: { type: 'string', description: 'Restrict to a repo/cwd path substring.' },
      since: { type: 'string', description: 'Lower time bound: 2026-09-30 or 7d.' },
      until: { type: 'string', description: 'Upper time bound, same forms as since.' },
      limit: { type: 'number', description: 'Maximum hits (default 20).' },
      thread_id: {
        type: 'string',
        description:
          'Restrict hits to the sessions attached to this WorkThread id ' +
          '(requires a core that advertises the search.thread_id capability).',
      },
    },
    output: jsonOutput(),
    async execute(args) {
      // Validated OUTSIDE `guarded` on purpose: a refusal must stay a
      // ParameterError rather than being flattened into the same generic
      // message every core failure produces.  Nothing has been spawned yet.
      // The core passes `limit` straight to SQLite, where a negative value
      // means "no cap" rather than "an error", and an unbounded result lands
      // in the model's context (measured: 1241 rows, ~480 KB of JSON).
      const limit = intArg('limit', args.limit,
        { min: 1, max: 200, fallback: 20, what: 'a whole number of hits' });
      const threadId = typeof args.thread_id === 'string' && args.thread_id.trim().length > 0
        ? args.thread_id : null;
      return await guarded(async () => {
        if (threadId) {
          await requireCapability('search.thread_id', 'thread-scoped search', bridge);
        }
        return await callOp<SearchResult>('search', {
          query: args.query,
          provider: args.provider ?? null,
          repo: args.repo ?? null,
          since: args.since ?? null,
          until: args.until ?? null,
          limit,
          ...(threadId ? { thread_id: threadId } : {}),
        }, bridge);
      });
    },
  });
}
