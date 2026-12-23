# dsh-sessionflow

[![cold-start](https://github.com/HarryHeYu/dsh-sessionflow/actions/workflows/cold-start.yml/badge.svg)](https://github.com/HarryHeYu/dsh-sessionflow/actions/workflows/cold-start.yml)
[![release](https://img.shields.io/github/v/release/HarryHeYu/dsh-sessionflow)](https://github.com/HarryHeYu/dsh-sessionflow/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](https://github.com/HarryHeYu/dsh-sessionflow/blob/main/LICENSE)

**Continue work across AI coding agents — directly inside DeepSeek Harness.**

Search, recover context, and continue work from Codex, Claude Code, and other
supported agents using [sessionFlow](https://github.com/HarryHeYu/sessionFlow).

This is the **DSH integration for sessionFlow**, not a separate session-management
project. The Core owns the local index and continuity engine; this plugin exposes
them as tools inside DSH.

|  |  |
|---|---|
| **What it is** | A thin DSH plugin that exposes the sessionFlow continuity layer as seven `sessionflow_*` tools. |
| **Why use it** | Work started in Codex, Claude Code, Grok or ZCode does not have to stop at the agent boundary — pick it back up inside DSH with the goal, files, commands and open items intact. |
| **Install** | `dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0` — [details](#install). Needs a working model provider **and** the sessionFlow core. |
| **Try it** | Ask in plain language: *"Continue the work I was doing in Claude Code on this repo."* Full walkthrough: [5-minute Quick Start](https://github.com/HarryHeYu/sessionFlow/blob/main/docs/QUICKSTART.md). Reproducible [continuity proof demo](https://github.com/HarryHeYu/sessionFlow/blob/main/examples/continuity-proof/README.md). |
| **Current release** | [v1.5.0](https://github.com/HarryHeYu/dsh-sessionflow/releases/tag/v1.5.0) · DSH 0.1.5-rc.3 / 0.2.0-rc.2 / 0.2.1-alpha.4 / 0.2.1-rc.5 / 0.2.2-alpha.2 (tool calls answered) · Node ≥ 22.19 · bridge schema 1 |
| **Privacy** | The core and plugin are local-only: no account, no telemetry, no plugin network calls. The DSH model provider you configure is a separate boundary — [details](#what-stays-local) |
| **Known limitation** | Native resume by an agent is **not verified** — see [verification status](#verification-status) |

> **Release:** Plugin 1.5.0 pairs with Core `v1.9.0`; ordinary calls remain compatible with Core `v1.8.1`, `v1.8.0`, `v1.7.0`, `v1.6.4`, `v1.6.3`, `v1.6.2`, `v1.6.1` and `v1.6.0`. The optional `delta` and `thread_id` parameters require Core `v1.9.0` and are refused with a named capability on older cores. The install commands below pin the published `v1.5.0` tag and the current Core `v1.9.0` release.

Not "yet another session manager" — sessionFlow's continuity layer, exposed to
DSH as seven tools.

```
User:  Continue the work I was doing in Claude Code on this repo.

DSH:   → sessionflow_current_work
       → sessionflow_continue

       [continues with the previous goal, files, commands and unresolved work]
```

**Say what you are looking for, not just "continue."** The tools fire far more
reliably on a lookup than on a bare action:

```
User:  What was I working on before? Continue from there.
User:  Continue the unfinished Codex work in this project.
User:  Find the previous Claude Code work on this repository.
```

A bare *"Continue the unfinished work in this project"* is the weakest phrasing:
with nothing in the repository marking what is left, the agent may read the files
and start writing instead of consulting history. It will not invent history, but it
can miss work only the earlier sessions record — exactly the case this plugin is
for. See the [Quick Start](https://github.com/HarryHeYu/sessionFlow/blob/main/docs/QUICKSTART.md).

```
Claude Code ─┐
Codex ───────┤
Grok ────────┤
ZCode ───────┼─ sessionFlow ─ DSH
DSH ─────────┤
Cursor ──────┤
Kiro ────────┘
```

---

## What it is

A thin DSH plugin that exposes [sessionFlow](https://github.com/HarryHeYu/sessionFlow)
(Voyager) as seven tools. sessionFlow indexes the session history of every AI
coding agent on your machine; this plugin lets a DSH agent *use* that history —
to find past work, to see what the current project was doing, and to pick it up.

**The core stays the single source of truth.** No session parsing, indexing,
search, WorkThread, ranking, merging or context compilation happens in this
plugin: every call is forwarded to the existing Voyager core over its stable
JSON interface.

## Continuation, not native resume

These are two different things, and this plugin only does the first. Worth
knowing before you expect the second:

| | What it is | Status |
|---|---|---|
| **Native resume** | Hand an agent back its *own* earlier session, so it continues with full native state (`claude --resume`, `codex resume`). | **Not verified.** The plugin can report the command and the core records it, but no scenario here has launched another agent's session — that spends your credentials and writes into your real environment. |
| **Cross-agent continuation** | Compile *other* agents' work — goal, files, commands, open items, provenance — into a context package or bundle, and hand it to whatever agent you are in now. | **Verified with boundaries.** Historical DSH real-model runs used synthetic and real-format provider session files; R16 verified WorkBuddy A→B/C through the real Core CLI. Native resume, current DSH seven-tool runtime calls and cross-vendor provider E2E are NOT VERIFIED. See the [canonical verification matrix](https://github.com/HarryHeYu/sessionFlow/blob/main/docs/verification-matrix.md) and [verification status](#verification-status). |

The second row is the point: it is what lets work cross an agent boundary at
all, including when the next agent has no way to resume the previous one.

## Requirements

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`)
  — verified on **0.1.5-rc.3** and **0.2.0-rc.2** (`next`), **with a working
  model provider**. A fresh `headless` profile has no LLM adapter and no
  credentials, and DSH stops with
  `MISSING_CREDENTIAL: … no credential for provider route "…"`. That is the
  host's configuration, not this plugin's: **this plugin does not provide model
  access** and cannot work around a missing provider. Set up the provider
  before installing anything here.
- [sessionFlow / Voyager](https://github.com/HarryHeYu/sessionFlow) — **a
  separate, standalone dependency**. This plugin is a thin DSH adapter and ships
  no Python core of its own. Without the core the seven tools still register, and
  every call fails with a message naming the install command.
- Node.js **22.19+**

So there are two independent dependencies: DSH needs a model provider to run at
all, and this plugin needs the sessionFlow core to answer anything. The plugin
adds no third one.

The core is not on PyPI: the `voyager` name there belongs to an unrelated
nearest-neighbour library, so a bare `pip install voyager` installs the wrong
project. Always keep the `@ git+…` part of the command in the quick install
below.

### Core compatibility

The plugin is tested against a specific core release. Newer cores should work;
an older one is refused by name rather than misbehaving silently.

| plugin | core | bridge schema |
|---|---|---|
| **1.5.0** | `v1.9.0`; ordinary calls also work on `v1.8.1`, `v1.8.0`, `v1.7.0`, `v1.6.4`, `v1.6.3`, `v1.6.2`, `v1.6.1`, `v1.6.0` | `1` |
| **1.4.1** | `v1.8.1`, `v1.8.0`, `v1.7.0`, `v1.6.4`, `v1.6.3`, `v1.6.2`, `v1.6.1`, `v1.6.0`, or `v1.5.0` without `repo` | `1` |
| **1.4.0** | `v1.6.2`, `v1.6.1`, `v1.6.0`, or `v1.5.0` without `repo` | `1` |
| 1.3.0 | `v1.5.0` | `1` |
| 1.2.0 | `v1.3.1` | `1` |
| 1.1.0 | `v1.3.0` | `1` |

**The two repos are versioned independently** — plugin `1.5.0` pairs with Core
`v1.9.0`; ordinary calls remain compatible with `v1.8.1`, `v1.8.0`, `v1.7.0`, `v1.6.4`, `v1.6.3`, `v1.6.2`,
`v1.6.1` and `v1.6.0`, while `delta` and `thread_id` require `v1.9.0`. The previous pairing was plugin `1.4.1` with Core `v1.8.1`. The
numbers are not meant to match.
Core `v1.5.0` is required for the seventh tool (it adds the `evidence_verify`
API op); the six older tools keep working on earlier cores. Bridge schema is
unchanged at `1` — the new op is additive, not a protocol bump.
What binds them is the **bridge schema**: `REQUIRED_SCHEMA_VERSION` in
`src/bridge.ts` is the value the plugin demands, and `voyager integration-info
--json` is where the core reports it.

What that compatibility rests on: the seven tools are verified by **non-model
contract tests** (input → bridge call → result formatting) against a real core
on a seeded index. Model-driven *selection* was observed in recorded real-model runs on the historical **six-tool** surface; the current seven-tool surface has
non-model verification but no real-agent visibility evidence, and there is
**no repeatable end-to-end suite** for it —
see [verification status](#verification-status) and the prompt-shape note at the
top. Do not read "the tools work" as "the model will always reach for them".

> **Core v1.9.0 is the current released Core and is what the install pin below uses.** The current
> pairing is plugin **v1.5.0** against core **v1.9.0**; the `repo` argument needs
> Core `v1.6.0` or newer. Plugin v1.5.0 remains compatible with Core v1.8.1, v1.8.0, v1.7.0, v1.6.4, v1.6.3, v1.6.2, v1.6.1 and v1.6.0 for ordinary calls; `delta` and `thread_id` require v1.9.0. The seventh tool needs Core `v1.5.0`'s `evidence_verify` op. If you run
> DSH `0.2.1-rc.5` (next) or `0.2.2-alpha.2` (alpha), 1.2.0 already admits
> them. Historical note: Core **v1.3.1** (additive over v1.3.0) added
> evidence references inside bundle text and the `voyager evidence`
> subcommand, and fixed three
> DSH-bridge correctness bugs: DSH 0.2.1-rc.3's renamed transcript
> (`session.v4.jsonl.zstd`) is now discovered, Windows writes stdout as UTF-8,
> and queries shorter than three characters return results. The plugin passes
> bundle text through and does not parse it.

## Install

Two pieces, two different channels — there is no single command, and one of them
is deliberately not on a package registry:

| | Where it comes from | Install |
|---|---|---|
| **Core** — sessionFlow | a **GitHub tag**; not on PyPI | `pipx install "sessionflow[all] @ git+…@v1.9.0"` |
| **Plugin** — this repo | **DSH's plugin mechanism**; not on npm | `dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0` |

Install the core first: without it the seven tools still register, but every call
fails with a message naming the missing binary.

Two things people get wrong here:

- **`pip install voyager` installs the wrong project.** That PyPI name belongs to
  an unrelated nearest-neighbour library. The core is not published to PyPI, so
  the `@ git+…` form below is the only correct one. `pipx` is the recommended
  runner because it keeps the CLI in its own environment — the tag install is
  what makes a reinstall reproducible.
- **The plugin is not an npm package.** `dsh plugin add dsh-sessionflow` finds
  nothing; use a `github:` specifier **pinned to the released tag** — a bare
  `github:HarryHeYu/dsh-sessionflow` resolves to `main` HEAD, which can contain
  unreleased changes even when its `package.json` still reports the old version.

### Quick install

The core first, pinned to the release this plugin version was tested against:

```sh
pipx install "sessionflow[all] @ git+https://github.com/HarryHeYu/sessionFlow.git@v1.9.0"
voyager --version     # must print 1.9.0
voyager scan          # build the index from your real agent history
voyager doctor        # confirm the core runs and reports bridge schema 1
```

No `pipx`? `python -m pip install "sessionflow[all] @ git+https://github.com/HarryHeYu/sessionFlow.git@v1.9.0"`
works too. `python -m pip` is deliberate: on Windows `pip` is often not on `PATH`
while `python` is.

Then the plugin, pinned to the released tag:

```sh
dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0
dsh --profile web
```

The `#v1.5.0` suffix matters. DSH passes the specifier to pnpm unchanged, and
pnpm resolves a bare `github:owner/repo` to the repository's **default branch
HEAD** (`main`), not to the newest tag or Release. Verified with pnpm 11.22.0:
a bare `github:` specifier follows `main`, `#<tag>` resolves to that tag's peeled
commit, and `#<sha>` resolves to the exact commit. A reinstall from the lockfile
reproduces the resolved commit; a fresh bare `add` floats to current `main`.

To install unreleased `main` deliberately (developers only), say so explicitly:

```sh
dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#main
```

The install is non-editable and pinned, so reinstalling reproduces the same
build — which a `git clone` plus `pip install -e .` does not.

### Working on the core itself

Developing against a checkout instead of an installed core:

```sh
git clone https://github.com/HarryHeYu/sessionFlow
cd sessionFlow && pip install -e .
voyager scan
```

That is a developer path. It is not what the quick install does, and it is not
what the plugin's error messages recommend.

pnpm blocks build scripts for git-hosted packages until you allow them, so the
first `add` will stop and print the exact key it wants. Put that key in the
profile's `pnpm-workspace.yaml` and run the same `add` again:

```yaml
# <profile>/pnpm-workspace.yaml — the key is printed by the failing `add`
allowBuilds:
  dsh-sessionflow@git+https://github.com/HarryHeYu/dsh-sessionflow.git#<sha>: true
```

The plugin needs that build step: it is TypeScript, and `prepare` compiles
`lib/` on install.

### From a local checkout

Working on the plugin itself? Use a `file:` specifier:

```sh
git clone https://github.com/HarryHeYu/dsh-sessionflow
cd dsh-sessionflow && npm install && npm run build
dsh plugin --profile web add file:$PWD
```

Use `file:`, not a bare path. A bare path becomes a pnpm `link:` dependency,
and DSH's `nodeLinker: hoisted` does not create the symlink for those — the
install looks like it worked, but the profile never sees `dsh.bundle` and the
plugin does not load. `file:` copies instead, which works.

### Verify

```sh
dsh --profile web --dump-config | grep dsh-sessionflow
```

You should see `- id: dsh-sessionflow`. If the core is missing, the tools still
register but every call fails with a clear message naming the `voyager` binary —
see [Troubleshooting](#troubleshooting).

## Tools

| Tool | What it answers |
|---|---|
| `sessionflow_search` | "Find the session where I fixed the parser." |
| `sessionflow_recent` | "What have I been doing this week?" |
| `sessionflow_session` | "Show me what that one session was about." |
| `sessionflow_current_work` | "Where did I leave off on *this* project?" |
| `sessionflow_continue` | "Pick the work back up." |
| `sessionflow_merge` | "Put these sessions together and let me continue." |
| `sessionflow_evidence_verify` | "Is this cited Evidence Reference (session · seq · #digest) still the same indexed event?" |


All seven share the `sessionflow_*` prefix — there is no second `voyager_*` set.
Every tool returns structured data and a model-readable rendering.

When the Core provides them, `sessionflow_current_work` also passes through additive `checkpoint_summary` and `plan` fields, and `sessionflow_continue` passes through `plan`. These are read-only canonical Core projections; the plugin never recomputes them. Bridge schema stays `1`, the tool count stays seven, and no Plugin version is bumped for the additive fields.

R35 adds two optional, capability-gated parameters on the existing tools (no new tool, no required parameter, Bridge schema still `1`):

- `sessionflow_continue` and `sessionflow_current_work` accept `delta: true` to ask the Core for checkpoint-based incremental context. The plugin forwards `delta: true` only when requested and only after the Core advertises the `continue_context.delta` / `current_work.delta` capability in `integration-info`; an older Core is refused with a clear `INCOMPATIBLE` error instead of a raw Python keyword error. The Core's `plan` still owns the requested/effective context mode and fallback reason — a delta request that cannot use a frontier returns full context with the reason, never a silent claim that delta succeeded.
- `sessionflow_search` accepts `thread_id` to search only the sessions attached to that WorkThread (capability `search.thread_id`). An unknown thread matches nothing; it is a filter, not a selector.

When `delta` or `thread_id` is not supplied, the request parameters sent to the Core are byte-for-byte the previous shape.

When a repo contains several active WorkThreads and `sessionflow_continue` is called without `thread_id` or `session_id`, the Plugin refuses the actionable request with `context_authority: "DISAMBIGUATION"`. It returns only candidate selection metadata (`thread_candidates`, optional `candidates_truncated`, `thread_default_reason`) and the Core's canonical refused `plan`; no `bundle`, `preview_bundle`, or withheld bundle metadata is returned. An ambiguous `sessionflow_current_work` likewise returns `context_authority: "DISAMBIGUATION"` with `repo`, `has_thread`, candidates and plan, and drops the default thread's `continuation`, `checkpoint_summary`, `thread`, `members`, `lease`, `scope` and `session`. Name `thread_id` or `session_id` to receive the normal context. The Core API's own read-only preview contract is unchanged; explicit preview surfaces remain available. This is a structured exposure boundary, not proof that a model will always obey the refusal text.

### The seventh tool: `sessionflow_evidence_verify`

Added in v1.3.0 (Core `v1.5.0` provides the additive `evidence_verify`
API op; the plugin stays a thin `callOp()` pass-through). It answers one
question: *is the event an Evidence Reference (`seq N · #digest`) points at
still the event it was made from?* The Core returns five verdicts by name —
`MATCH`, `MISMATCH`, `NOT_FOUND`, `UNVERIFIABLE`, `INVALID_REFERENCE` — and the
tool hands that dict back verbatim.

Two things this does **not** claim:

- **`MATCH` is not "the claim is true."** It means the indexed event matches the
  recorded digest; it says nothing about the truth of what that event says.
- **`INVALID_REFERENCE` is a Core state, not a missing one.** The Core can emit
  it (a non-integer `seq` or a malformed `digest`). This tool refuses those two
  malformed references *before spawning*, so through this tool that verdict
  cannot occur — it is preserved verbatim by the pass-through, and remains
  reachable for any caller that sends such a reference straight to the Core.
  Pre-rejecting locally is not the same as the Core lacking the state.

### When a repo has more than one WorkThread

A project can carry several active WorkThreads at once (two lines of work, or a
thread that was reopened after being closed). The tools will **not** choose
between them for you:

* `sessionflow_current_work` answers with `thread_ambiguous: true` and `context_authority: "DISAMBIGUATION"`, lists every candidate under `thread_candidates` (`id`, `title`, `updated_at`, `goal`), and returns the canonical refused `plan`; it does not return the recency-default thread's `checkpoint_summary`, `thread`, `members`, `lease`, `scope` or `continuation`;
* `sessionflow_continue` refuses an ambiguous actionable call the same way: candidates, `thread_default_reason` and the refused `plan`, with no default `bundle` or `preview_bundle`;
* `sessionflow_continue` and `sessionflow_merge` accept `thread_id`, so the
  agent can pass the one you pick;
* with exactly one thread nothing extra is added, and a `thread_id` that does
  not exist is reported rather than quietly replaced by another thread.

Ask the agent which thread you mean, or name the id yourself. The same rule
holds outside DSH: `voyager continue` / `voyager switch` refuse with the
candidate list instead of guessing, and `voyager status` reports `AMBIGUOUS`
rather than `NO_THREAD`.

## Configuration

The plugin finds the core by trying, in order: a configured `voyagerBin`, then
`voyager` on `PATH` (and `voyager.exe` on Windows), then `py` / `python` /
`python3` running `-m voyager.cli`. Each candidate is proven with a version
probe, so a machine with several Python installs picks the one that actually
has the package.

Override it in the profile patch:

```yaml
# cordis.patch.yml
- id: dsh-sessionflow
  config:
    voyagerBin: 'C:/path/to/voyager.exe'   # optional
    timeoutMs: 30000                        # optional, per call
```

If the core is missing, the tools fail with an actionable message rather than
an empty result.

## DSH host compatibility

Stated per channel, and at the level actually reached. The peer ranges admit the
`0.1.5` / `0.1.6` / `0.1.7` and `0.2.x` prerelease lines; how far each was taken
is a separate question:

| Plugin | DSH | bridge schema | install resolves | DSH loads it | tool call answered |
|---|---|---|---|---|---|
| 1.1.0 | `0.1.5-rc.3` | 1 | yes | yes | yes |
| 1.1.0 | `0.1.7-rc.2` | 1 | yes | not run | not run |
| 1.1.0 | `0.2.0-rc.2` (`next`) | 1 | yes | yes | yes |
| 1.1.0 | `0.2.1-alpha.4` (`alpha`) | 1 | yes | yes | yes |
| 1.2.0 | `0.2.1-rc.5` (`next`) | 1 | yes | yes | yes |
| 1.2.0 | `0.2.2-alpha.2` (`alpha`) | 1 | yes | yes | yes |

"Not run" is not a euphemism for "probably fine" — `0.1.7-rc.2` is admitted so
that a user on it is not blocked by an install error, and nothing more is
claimed. The `latest` dist-tag is a stale `0.0.1-rc.1` upstream and is
deliberately **not** admitted: there is no evidence the plugin works on the
first release candidate, and claiming it so an install would succeed is the same
mistake in the other direction.

DSH is in Developer Preview and does move. The plugin declares the bridge
`schema_version` it needs and fails clearly against an older core; it does not
claim to support "all future versions". `tests/peer-range.test.ts` pins this
table, so widening a range forces a decision about the new row's status instead
of silently admitting it.

## Verification status

Stated at the level actually reached — nothing below is promoted.

Unless a row is explicitly marked `PASS` or `INSTALL VERIFIED`, `LIVE VERIFIED` below refers to the dated historical six-tool real-agent runs recorded in [`docs/live-verification.md`](docs/live-verification.md); it is not a current seven-tool live rerun.

| Capability | Status | Evidence |
|---|---|---|
| Bridge mechanics: resolution, deadline, malformed JSON, non-zero exit, schema gate | **PASS (unit)** | `tests/bridge.test.ts`, stub executables |
| JSON round-trip against the real core | **PASS (integration)** | `tests/bridge.test.ts`, real `voyager` on a seeded index |
| Seven tools register through the real `defineTool` | **PASS (unit)** | `tests/plugin.test.ts` |
| DSH bundle discovery | **LIVE VERIFIED** | `dsh plugin --profile … install` added `dsh-sessionflow` to `dsh.profile.bundles` |
| DSH composition tree | **LIVE VERIFIED** | `dsh --profile … --dump-config` shows `- id: dsh-sessionflow` |
| Plugin module imported and applied by DSH | **INSTALL VERIFIED (Linux CI)** | the boot reaches the credential gate with no import error; `--dump-config` alone cannot prove this, it never imports the plugin |
| `github:` install on a clean machine | **INSTALL VERIFIED (Linux CI)** | `dsh plugin add github:HarryHeYu/dsh-sessionflow`, with the `allowBuilds` key pnpm prints |
| `file:` install on a clean machine | **INSTALL VERIFIED (Linux CI)** | `dsh plugin add file:<checkout>` |
| Tool registration visible to a real agent | **LIVE VERIFIED (historical, six-tool surface)** | Historical request header contained all six schemas; no all-seven request-header evidence exists |
| Natural-language autonomous tool selection | **LIVE VERIFIED (historical, six-tool surface)** | In the historical prior-work prompt the agent's first action was `sessionflow_current_work`. Current seven-tool visibility is NOT VERIFIED; R16 re-verification was BLOCKED by missing DSH credentials |
| Real agent tool invocation | **LIVE VERIFIED (historical, six-tool surface)** | 4 `tool/call` records in the historical DSH session log |
| sessionFlow bridge execution | **LIVE VERIFIED** | results carried real index data (266 sessions / 150,089 events / 8 providers) |
| Cross-agent context retrieval | **LIVE VERIFIED** | the returned WorkThread's members span `claude` and `zcode`; search hits span `zcode`/`claude`/`grok` |
| Continuation context used to pick up another agent's work | **LIVE VERIFIED (historical, synthetic/real-format fixtures)** | Six synthetic scenarios, real model, seeded/real-format index — see [`docs/p8-live-verification.md`](https://github.com/HarryHeYu/dsh-sessionflow/blob/main/docs/p8-live-verification.md); R16 WorkBuddy A→B/C is a separate LIVE-R16 result |
| Autonomous selection with a deliberately misleading handoff | **LIVE VERIFIED** | the fixture's sessions claim work the checkout does not contain; the agent checked the files and refused to repeat the claim |
| Ambiguous repo: two active WorkThreads | **LIVE VERIFIED** | the agent listed both, refused to pick the newer one, and said why "newest" is not a verdict |
| Continuation from **real provider session files** (discovery → parse → index → agent) | **LIVE VERIFIED** | 3 real Codex rollouts + 3 real Claude Code sessions copied into an isolated HOME, scanned by the real adapters, then continued by a real agent — see [`docs/p9-live-verification.md`](https://github.com/HarryHeYu/dsh-sessionflow/blob/main/docs/p9-live-verification.md) |
| `sessionflow_merge` callable and semantically correct | **LIVE VERIFIED** | real `voyager merge --json` in the integration suite (both sources, provenance, conflict kept, deterministic), and a live turn that called it with both ids |
| `sessionflow_merge` chosen *without being named* | **NOT VERIFIED** | the autonomous turn answered correctly via `current_work` + `recent` + `search` + `session` and never called `merge` |
| Multi-thread ambiguity handled, not guessed | **LIVE VERIFIED** | two active WorkThreads in one repo: the agent listed both, refused to take the newer one, and said recency is not a decision |
| Native resume by an agent | **NOT VERIFIED** | no scenario launched another agent's session; retained/`SOURCE_MISSING` sessions were correctly described as context-only. `claude`/`codex` are installed, but a real resume would spend the user's credentials and create a session in their real environment |
| `dsh plugin add <bare local path>` | **DOCUMENTED LIMITATION** | a bare path becomes a pnpm `link:` dependency, and DSH's `nodeLinker: hoisted` does not create the symlink, so the package's `dsh.bundle` is never read. Use `file:` or `github:` — both verified on Linux CI. See [Troubleshooting](#troubleshooting) |

The Linux cold-start jobs run on every push:
[`.github/workflows/cold-start.yml`](.github/workflows/cold-start.yml) drives
`scripts/cold-start.sh` over both install paths in a throwaway `DSH_HOME`, with
the host toolchain pinned (dsh 0.1.5-rc.3 and 0.2.0-rc.2, pnpm 11.22.0,
Node 22.22.2, Python
3.13).  They need no model: the boot stops at the credential gate, which is the
evidence that the plugin loaded.

Full transcript and tool-call records: [`docs/live-verification.md`](docs/live-verification.md).

### The end-to-end demo

[`docs/p12-dsh-cross-agent-demo.md`](docs/p12-dsh-cross-agent-demo.md) is the
short version: a real DSH agent, a real model, a scratch project whose test
suite is *green* because the unfinished case has no test — so the only way to
find the remaining work is to recover the prior sessions. It records both
scenarios (Codex → DSH, and Codex + Claude → DSH), the bundle the agent was
given, the diff it produced, and the tests passing 8 → 9.

It also records the run that **failed**: on a bare "continue the unfinished
work" prompt the agent called none of the six tools and invented a scope instead.
The tools were offered to the model in that run; the prompt just did not ask the
question they answer.

### Automated compatibility (O6.5 consumer closure, 2026-10-06)

The six tools were re-verified as a thin adapter against a pinned core —
input → bridge call → result formatting, nothing else:

| Pinned | SHA |
|---|---|
| sessionFlow core | `3b98bcd` |
| Bridge schema | `1` (no request/response shape change → no bump) |
| dsh-sessionflow | `37e4317` |

Verification for this closure is **automated contract tests only**
(`npm test`: 23 passed at the time; the suite is 54 today, `npm run build`:
clean).  The LIVE VERIFIED rows above are the historical real-agent run and are
*not* re-claimed by this closure; a live DSH rerun was not required because no
public contract changed since that run.

Environment used: `@deepseek-ai/dsh` 0.1.5-rc.3, `@deepseek-ai/cordis` 4.0.2,
Node 22.22.2, Windows.

## Troubleshooting

**The tools are registered but every call fails.**
The core is missing or not on `PATH`. Check it directly:

```sh
voyager --version
```

If that fails, install the core (see [Install](#install)) and make
sure the interpreter that provides the `voyager` entry point is the one DSH
inherits. The error text names the binary it tried to run.

**`pip install voyager` installed the wrong thing.**
It did — the `voyager` name on PyPI is an unrelated nearest-neighbour library.
Uninstall it and install from the sessionFlow repository instead.

**`dsh plugin add dsh-sessionflow` cannot find the package.**
The plugin is not on npm. Use the GitHub specifier instead:

```sh
dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0
```

**`add` fails with `ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED`.**
pnpm will not run a git-hosted package's build script until you allow it. The
error prints the exact key — put it under `allowBuilds` in the profile's
`pnpm-workspace.yaml` and run the same `add` again. The plugin cannot skip this:
it ships TypeScript, and `prepare` is what compiles `lib/`.

Use the key exactly as printed, including the resolved commit. With pnpm 11 the
short form (`dsh-sessionflow: true`) is *not* enough — it still fails with the
same error. Measured against pnpm 11.22.0.

**`add` reported `declares no dsh.bundle`, and `node_modules` is empty.**
You added a bare local path. pnpm turns that into a `link:` dependency, and with
DSH's `nodeLinker: hoisted` no symlink is created, so the profile cannot read the
package's `dsh.bundle`. Use `file:` instead:

```sh
dsh plugin --profile web add file:$PWD
```

The same warning with a `github:` or `file:` specifier means something else —
check that `lib/` exists in the package, since DSH reads the manifest from the
installed copy.

**The plugin loads but a profile shows no `dsh-sessionflow` line.**
Run `dsh --profile <p> --dump-config` and look for `- id: dsh-sessionflow`.
If it is absent, the bundle was not discovered — see the two entries above.

## What stays local

The sessionFlow core and this plugin are local-only. The model provider you use
inside DSH is a separate network boundary; this section does not claim that the
whole workflow is offline.

- **No account, no telemetry, no analytics in sessionFlow or this plugin.** The
  plugin makes no network calls of its own — not even a version check.
  (`grep -rE 'fetch\(|https?://' src/` finds one string, in a help message.)
- **It does not read your session files.** It reads the index sessionFlow already
  built. Scanning provider directories — `~/.codex`, `~/.claude`, and the rest —
  is the core's job, and it is what `voyager scan` does; the plugin never opens
  those files, never copies them and never uploads them.
- **The only write is `voyager merge`**, which persists a WorkThread in your own
  local index. Every other call is read-only.
- **No shell string is ever built.** Arguments reach `spawn` as an argv array, so
  a query containing `;`, `"`, or CJK text is data, not syntax. There is no
  path by which a search query becomes a command.
- **The model sees what you would expect it to see.** Continuation context is
  assembled locally and then passed to your configured model provider — that
  provider is the only place any of it goes, and that is your provider choice,
  not this plugin's.

## Development

```sh
npm install
npm run build     # tsc -> lib/
npm test          # build, then node --test — 60 tests (bridge mechanics + live core)
```

`tests/bridge.test.ts` covers resolution, timeouts, malformed JSON, non-zero
exits and the compatibility gate against stub executables, then runs the real
JSON round-trip against the installed core on a seeded temporary index. Those
indexes are created under the OS temp directory and **removed when the suite
exits**; set `SESSIONFLOW_TEST_TMPDIR` to put them somewhere else.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first — it states the boundary that
matters most: this repo registers tools and validates arguments, the
[sessionFlow core](https://github.com/HarryHeYu/sessionFlow) implements what the
data means. Core behaviour is never re-implemented here.

[ROADMAP.md](ROADMAP.md) lists what is planned and which items are small enough
to pick up, each with its scope and acceptance criteria. Issues are labelled
`help wanted` and `good first issue` where they apply. Work flow: issue
discussion → fork/branch → draft PR → CI and review → merge. No fixed dates.

## License

MIT. See [LICENSE](LICENSE).

---

**Also from the same author:** [dsh-figcraft](https://github.com/HarryHeYu/figcraft) —
PaperCanvas as a DSH plugin: agents create and incrementally patch scientific
figures (true-vector SVG / PDF / PPTX) with seven `papercanvas_*` tools. Same
cold-start verification discipline, same channels.

[中文说明](README.zh-CN.md) · [sessionFlow](https://github.com/HarryHeYu/sessionFlow)
