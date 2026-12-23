# Release v1.5.0 — Delta, thread-scoped search, strict context authority and Core storage operations

This is the release note for Plugin `v1.5.0`, the companion of Core `v1.9.0`.
It adds two optional parameters and makes one behaviour change, stated first.
Bridge schema stays `1`; there are still seven tools; no tool gained a required
parameter. The cumulative Core `v1.9.0` release also adds storage operations
(data directory, read-only diagnostics, watcher reliability and opt-in Codex
diff writes); the Plugin surface is unchanged by those additions.

Install this Plugin **before or together with** Core `v1.9.0`. A new Plugin on
an older Core refuses what that Core cannot do; an old Plugin on the new Core
would still return a default thread's context for an ambiguous request.

## Changed

### An ambiguous request returns no default context

When a repository has more than one active WorkThread and the caller names
neither a thread nor a session, `sessionflow_continue` and
`sessionflow_current_work` answer with:

```json
{
  "context_authority": "DISAMBIGUATION",
  "thread_ambiguous": true,
  "thread_candidates": [{"id": "thr_…", "title": "…", "updated_at": "…", "goal": "…"}],
  "thread_default_reason": "2 active WorkThreads in scope; …",
  "plan": {"effective_action": "refused", "refusal_reason": "thread_ambiguous"}
}
```

No bundle, no continuation, no checkpoint summary and no default thread.

In v1.4.1 the same request also returned the most recently active thread's
context, labelled as a default: `sessionflow_current_work` carried
`continuation` plus `thread`, `members` and `lease`, and
`sessionflow_continue` carried a `bundle`.

**Migration.** Read `thread_candidates` and call again with the thread you
mean:

```json
{"thread_id": "thr_…"}
```

Explicit selectors, an invalid selector (still an error, never a fallback) and
unambiguous calls are unchanged.

### Other changes

- `sessionflow_current_work` declares the additive Core metadata
  `checkpoint_summary` and `plan`; `sessionflow_continue` declares `plan`.
  Values are passed through verbatim.
- Verification claims in the READMEs are bounded to what was run: synthetic and
  real-format fixtures, and the WorkBuddy A→B/C runs.

## Added

- **`delta: true`** on `sessionflow_continue` and `sessionflow_current_work`:
  the context is compiled from the thread's last checkpoint instead of its
  whole history. The Core's `plan` reports the requested and effective mode and
  any fallback reason; a thread without a checkpoint falls back to the full
  context and says so.
- **`thread_id`** on `sessionflow_search`: only the sessions attached to that
  WorkThread are searched. An unknown thread matches nothing.

Both are optional. The plugin sends the parameter only after
`integration_info` advertises its capability token.

## Fixed

- A missing optional capability names the Core version that has it, instead of
  recommending an install that would fail the same check again.
- Install hints name the `sessionflow` distribution. Modern pip rejects
  `voyager[all] @ git+…` and falls through to an unrelated package on PyPI.

## Compatibility

| Plugin | Core | Behaviour |
|---|---|---|
| 1.5.0 | v1.9.0 | all parameters available |
| 1.5.0 | v1.8.0, v1.8.1 | ordinary calls work; `delta` and `thread_id` are refused with the missing token named |
| 1.5.0 | a Core built from main before v1.9.0 | `delta` is refused although that Core would honour it: the plugin gates on what is advertised |
| 1.4.1 | v1.9.0 | works; no authority refusal, no new parameters |

Bridge schema stays `1`.

## Verification

- Full Plugin suite from a clean build of this source: 199 tests, 199 passed,
  0 failed, 0 skipped.
- The real-Core contract, run against the final Core v1.9.0 tree: 2/2 passed.
  The compatibility lanes also cover released Core v1.8.0 and v1.8.1, and the
  published Plugin v1.4.1 against the v1.9.0 tree.
- An isolated DSH `sdk-minimal` host, with no model, exercised plugin loading,
  tool discovery, current work, full and delta continuation, thread-scoped
  search, the ambiguous refusal, an invalid selector and the no-checkpoint
  fallback on a synthetic database.
- **Not verified:** whether a real model completes more work with the context
  these tools return. L3 real-model evaluation has not been run.

## Install

```sh
dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0
```

The Core it needs for the new parameters:

```sh
pipx install "sessionflow[all] @ git+https://github.com/HarryHeYu/sessionFlow.git@v1.9.0"
```

## Upgrade from v1.4.1

Add the new version under the same profile; no configuration changes. Prompts
or skills that read `bundle` or `continuation` from an ambiguous reply must
handle `context_authority: "DISAMBIGUATION"` as shown above.
